/**
 * CHSS Maia-3 worker: runs the Maia-3 ONNX model with ONNX Runtime Web
 * (plain WebAssembly build, one thread) off the main thread.
 *
 * Adapted from CSSLab/maia-platform-frontend, public/maia-worker.js
 * (GPL-3.0): the WebAssembly.Memory cap, the IndexedDB model cache with its
 * version check, the download with progress, the runtime warm-up and the
 * 'basic' graph optimisation level. CHSS is GPL-3.0 as well.
 *
 * Messages from the page:
 *   { type: 'load', modelUrl, modelVersion, expectedBytes }
 *   { type: 'inference', id, tokens, eloSelf, eloOppo }   (batch size 1)
 *
 * Messages to the page:
 *   { type: 'status', status: 'loading' | 'downloading' | 'ready', memoryBytes? }
 *   { type: 'progress', progress }            0..100 while downloading
 *   { type: 'store-failed', message }         works now, not saved for next time
 *   { type: 'error', message, kind, id? }     kind: 'download' | 'memory' | 'other'
 *   { type: 'inference-result', id, logitsMove, logitsValue }
 */

// ONNX Runtime asks for a shared WebAssembly memory that may grow to 4 GB,
// and a shared memory's maximum is reserved when it is created. Phones limit
// how much a tab can reserve, and a reloaded page's memory is held for a
// while, so Maia's site saw "RangeError: Out of memory" on iPhones. CHSS
// runs one position at a time (batch size 1). Measured: 111 MiB once the
// model is loaded (Chromium), 131 MiB after inference (Node, same runtime).
// The cap is 256 MiB, as on Maia's site, which leaves room to grow.
const MAX_MEMORY_PAGES = 4096 // of 64 KiB
const NativeMemory = WebAssembly.Memory
let ortMemory = null
WebAssembly.Memory = function Memory(descriptor) {
  const memory = new NativeMemory(
    descriptor && descriptor.shared && descriptor.maximum > MAX_MEMORY_PAGES
      ? { ...descriptor, maximum: MAX_MEMORY_PAGES }
      : descriptor,
  )
  if (descriptor && descriptor.shared) ortMemory = memory
  return memory
}
WebAssembly.Memory.prototype = NativeMemory.prototype

// ort/ sits next to this worker (public/ort/ in the repository).
const ORT_BASE = new URL('ort/', self.location.href).href
importScripts(ORT_BASE + 'ort.wasm.min.js')

const ORT = self.ort
ORT.env.wasm.wasmPaths = ORT_BASE
ORT.env.wasm.numThreads = 1
ORT.env.wasm.proxy = false

// A one-node model (y = Identity(x)) starts ORT's WebAssembly runtime while
// the real model is read from IndexedDB. Started only once a saved model is
// found, so a first visit does not fetch the 14.8 MB runtime before the
// model download has begun.
const RUNTIME_MODEL = Uint8Array.from(
  atob(
    'CAc6NwoQCgF4EgF5IghJZGVudGl0eRIBZ1oPCgF4EgoKCAgBEgQKAggBYg8KAXkSCgoICAESBAoCCAFCAhAN',
  ),
  (c) => c.charCodeAt(0),
)
let runtimeReady = null

function startRuntime() {
  if (!runtimeReady) {
    runtimeReady = ORT.InferenceSession.create(RUNTIME_MODEL)
      .then((s) => s.release())
      .catch(() => undefined)
  }
  return runtimeReady
}

// ── IndexedDB model cache ────────────────────────────────────────────────────

const DB_NAME = 'chss-maia'
const STORE_NAME = 'models'
const MODEL_KEY = 'maia3'

function openDB() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1)
    request.onerror = () => reject(request.error)
    request.onsuccess = () => resolve(request.result)
    request.onupgradeneeded = () => {
      const db = request.result
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' })
      }
    }
  })
}

// The saved model if it has the version asked for; an older one is deleted.
async function getCachedModel(modelVersion) {
  let db
  try {
    db = await openDB()
  } catch {
    return null // private mode or storage disabled: download instead
  }
  const data = await new Promise((resolve, reject) => {
    const req = db
      .transaction([STORE_NAME], 'readonly')
      .objectStore(STORE_NAME)
      .get(MODEL_KEY)
    req.onsuccess = () => resolve(req.result || null)
    req.onerror = () => reject(req.error)
  }).catch(() => null)
  if (!data) return null
  if (data.version !== modelVersion) {
    db.transaction([STORE_NAME], 'readwrite').objectStore(STORE_NAME).delete(MODEL_KEY)
    return null
  }
  startRuntime()
  // Saved as a Blob, or as the bytes themselves where the Blob was refused.
  return data.data instanceof Blob ? await data.data.arrayBuffer() : data.data
}

const describeError = (error) =>
  error ? `${error.name}: ${error.message}` : 'no error given'

// Resolves once the transaction completes: a full disk can still fail it
// after the request itself has succeeded.
function putModel(db, record) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction([STORE_NAME], 'readwrite')
    let requestError = null
    tx.oncomplete = () => resolve()
    tx.onabort = () => reject(requestError || tx.error)
    const req = tx.objectStore(STORE_NAME).put(record)
    req.onerror = () => {
      requestError = req.error
    }
  })
}

// Saves the model as a Blob, or as plain bytes where the Blob is refused
// (Safari can refuse a large Blob in IndexedDB but take the same bytes).
async function storeModel(modelUrl, modelVersion, buffer) {
  const db = await openDB()
  const record = {
    id: MODEL_KEY,
    url: modelUrl,
    version: modelVersion,
    timestamp: Date.now(),
    size: buffer.byteLength,
  }
  let blobError
  try {
    await putModel(db, { ...record, data: new Blob([buffer]) })
    return
  } catch (error) {
    blobError = describeError(error)
  }
  try {
    await putModel(db, { ...record, data: buffer })
  } catch (error) {
    throw new Error(`as a Blob: ${blobError}; as bytes: ${describeError(error)}`)
  }
}

// ── Download ─────────────────────────────────────────────────────────────────

class DownloadError extends Error {}

async function downloadModel(url, expectedBytes) {
  let response
  try {
    // 'no-cache' revalidates, so a model replaced at the same URL (with a
    // new modelVersion) is not served stale from the HTTP cache.
    response = await fetch(url, { cache: 'no-cache' })
  } catch (error) {
    throw new DownloadError(`fetch failed: ${describeError(error)}`)
  }
  if (!response.ok) throw new DownloadError(`HTTP ${response.status} for ${url}`)

  let buffer
  if (!response.body || typeof response.body.getReader !== 'function') {
    buffer = new Uint8Array(await response.arrayBuffer())
  } else {
    const reader = response.body.getReader()
    // A compressed response's length is not the file's: use the known size.
    const total = response.headers.get('Content-Encoding')
      ? expectedBytes || 0
      : +(response.headers.get('Content-Length') || 0) || expectedBytes || 0
    const chunks = []
    let received = 0
    let lastProgress = 0
    let lastAt = 0
    try {
      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        chunks.push(value)
        received += value.length
        if (total > 0) {
          const progress = Math.min(99, Math.floor((received / total) * 100))
          const now = Date.now()
          if (progress > lastProgress && now - lastAt >= 250) {
            postMessage({ type: 'progress', progress })
            lastProgress = progress
            lastAt = now
          }
        }
      }
    } catch (error) {
      throw new DownloadError(`download broke off: ${describeError(error)}`)
    }
    buffer = new Uint8Array(received)
    let offset = 0
    for (const chunk of chunks) {
      buffer.set(chunk, offset)
      offset += chunk.length
    }
  }
  if (expectedBytes && buffer.byteLength !== expectedBytes) {
    throw new DownloadError(
      `size mismatch: got ${buffer.byteLength} bytes, expected ${expectedBytes}`,
    )
  }
  return buffer
}

// ── Session ──────────────────────────────────────────────────────────────────

let session = null

// 'basic' graph optimisation: on Maia's tests it gave exactly the
// unoptimised model's outputs ('all' moved probabilities by up to 0.64
// points) and created the session sooner.
async function initSession(buffer) {
  await startRuntime()
  session = await ORT.InferenceSession.create(new Uint8Array(buffer), {
    graphOptimizationLevel: 'basic',
  })
}

const memoryBytes = () => (ortMemory ? ortMemory.buffer.byteLength : undefined)

const errorKind = (error) => {
  if (error instanceof DownloadError) return 'download'
  const text = `${error && error.name} ${error && error.message}`
  return /out of memory|initWasm|RangeError|allocation failed/i.test(text)
    ? 'memory'
    : 'other'
}

async function load({ modelUrl, modelVersion, expectedBytes }) {
  postMessage({ type: 'status', status: 'loading' })
  const cached = await getCachedModel(modelVersion)
  if (cached) {
    await initSession(cached)
  } else {
    postMessage({ type: 'status', status: 'downloading' })
    postMessage({ type: 'progress', progress: 0 })
    const buffer = await downloadModel(modelUrl, expectedBytes)
    // Saved before the runtime starts, so a retry after running out of
    // memory reads it from IndexedDB instead of downloading it again.
    try {
      await storeModel(modelUrl, modelVersion, buffer.buffer)
    } catch (error) {
      postMessage({
        type: 'store-failed',
        message: error instanceof Error ? error.message : String(error),
      })
    }
    postMessage({ type: 'progress', progress: 100 })
    postMessage({ type: 'status', status: 'loading' })
    await initSession(buffer.buffer)
  }
  postMessage({ type: 'status', status: 'ready', memoryBytes: memoryBytes() })
}

async function infer({ id, tokens, eloSelf, eloOppo }) {
  if (!session) throw new Error('Model not loaded')
  const feeds = {
    tokens: new ORT.Tensor('float32', new Float32Array(tokens), [1, 64, 12]),
    elo_self: new ORT.Tensor('float32', Float32Array.of(eloSelf), [1]),
    elo_oppo: new ORT.Tensor('float32', Float32Array.of(eloOppo), [1]),
  }
  const result = await session.run(feeds)
  const logitsMove = new Float32Array(result.logits_move.data)
  const logitsValue = new Float32Array(result.logits_value.data)
  postMessage(
    {
      type: 'inference-result',
      id,
      logitsMove: logitsMove.buffer,
      logitsValue: logitsValue.buffer,
      memoryBytes: memoryBytes(),
    },
    [logitsMove.buffer, logitsValue.buffer],
  )
}

self.onmessage = async (e) => {
  const msg = e.data
  try {
    if (msg.type === 'load') await load(msg)
    else if (msg.type === 'inference') await infer(msg)
  } catch (error) {
    postMessage({
      type: 'error',
      message: (error && error.message) || String(error) || 'Unknown worker error',
      kind: errorKind(error),
      id: msg.id,
    })
  }
}
