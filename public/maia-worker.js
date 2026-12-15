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
 *   { type: 'load', modelUrl, modelVersion, expectedBytes, bundled?, ort? }
 *       bundled: the model and runtime are files of the app (the offline
 *         Android app): read where they are, never downloaded or saved
 *       ort: { base, version, files: [{ name, bytes }] }: ONNX Runtime is
 *         downloaded from base and saved in IndexedDB like the model (the
 *         lite Android app). Without it the runtime is in ort/ next to this
 *         worker.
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

// ort/ sits next to this worker (public/ort/ in the repository), except in
// the lite Android app, which downloads it (see startOrt).
const ORT_BASE = new URL('ort/', self.location.href).href
let ORT = null

// Loads ONNX Runtime from ort/ next to this worker, or from saved files
// ({ name: ArrayBuffer }) through blob: URLs.
function startOrt(files) {
  if (ORT) return
  if (files) {
    const url = (name, type) => URL.createObjectURL(new Blob([files[name]], { type }))
    importScripts(url('ort.wasm.min.js', 'text/javascript'))
    self.ort.env.wasm.wasmPaths = {
      mjs: url('ort-wasm-simd-threaded.mjs', 'text/javascript'),
      wasm: url('ort-wasm-simd-threaded.wasm', 'application/wasm'),
    }
  } else {
    importScripts(ORT_BASE + 'ort.wasm.min.js')
    self.ort.env.wasm.wasmPaths = ORT_BASE
  }
  ORT = self.ort
  ORT.env.wasm.numThreads = 1
  ORT.env.wasm.proxy = false
}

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
// The runtime starts as soon as a saved model is found.
async function getCachedModel(modelVersion) {
  const data = await getCached(MODEL_KEY, modelVersion)
  if (!data) return null
  startRuntime()
  return data
}

// A saved file (an ArrayBuffer) if it has the version asked for; an older one is deleted.
async function getCached(key, version) {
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
      .get(key)
    req.onsuccess = () => resolve(req.result || null)
    req.onerror = () => reject(req.error)
  }).catch(() => null)
  if (!data) return null
  if (data.version !== version) {
    db.transaction([STORE_NAME], 'readwrite').objectStore(STORE_NAME).delete(key)
    return null
  }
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
async function storeModel(modelUrl, modelVersion, buffer, key = MODEL_KEY) {
  const db = await openDB()
  const record = {
    id: key,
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

// Progress over one or more downloads of known total size, posted at most
// every 250 ms and below 100 until all of them are done.
function progressTracker(total) {
  let received = 0
  let lastProgress = 0
  let lastAt = 0
  return (bytes) => {
    received += bytes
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
}

async function downloadModel(url, expectedBytes, onBytes = progressTracker(expectedBytes)) {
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
    const chunks = []
    let received = 0
    try {
      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        chunks.push(value)
        received += value.length
        onBytes(value.length)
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

// The offline app: the model is a file of the app, read from the app's own
// local server like any other file. Not saved in IndexedDB (it is already on
// the device), and a failure is not a download error.
async function readBundled(url, expectedBytes) {
  const response = await fetch(url)
  if (!response.ok) throw new Error(`HTTP ${response.status} for ${url}`)
  const buffer = await response.arrayBuffer()
  if (expectedBytes && buffer.byteLength !== expectedBytes) {
    throw new Error(`size mismatch: got ${buffer.byteLength} bytes, expected ${expectedBytes}`)
  }
  return buffer
}

const reportStoreFailed = (error) =>
  postMessage({
    type: 'store-failed',
    message: error instanceof Error ? error.message : String(error),
  })

// The lite app: ONNX Runtime from IndexedDB ({ name: ArrayBuffer }), or null
// if any file is missing or of another version.
async function getCachedOrt(ort) {
  const files = {}
  for (const { name } of ort.files) {
    const data = await getCached(`ort/${name}`, ort.version)
    if (!data) return null
    files[name] = data
  }
  return files
}

async function load({ modelUrl, modelVersion, expectedBytes, bundled, ort }) {
  postMessage({ type: 'status', status: 'loading' })
  if (bundled) {
    startOrt()
    startRuntime()
    await initSession(await readBundled(modelUrl, expectedBytes))
    postMessage({ type: 'status', status: 'ready', memoryBytes: memoryBytes() })
    return
  }
  let ortFiles = null
  if (ort) {
    ortFiles = await getCachedOrt(ort)
    if (ortFiles) startOrt(ortFiles)
  } else {
    startOrt()
  }
  // Starts the runtime if a saved model is found and the runtime is here.
  let cached = ORT ? await getCachedModel(modelVersion) : await getCached(MODEL_KEY, modelVersion)
  if (cached && ORT) {
    await initSession(cached)
  } else {
    postMessage({ type: 'status', status: 'downloading' })
    postMessage({ type: 'progress', progress: 0 })
    const missingOrt = ort && !ortFiles ? ort.files : []
    const total = missingOrt.reduce((n, f) => n + f.bytes, 0) + (cached ? 0 : expectedBytes)
    const onBytes = progressTracker(total)
    // Saved before the runtime starts, so a retry after running out of
    // memory reads them from IndexedDB instead of downloading them again.
    let storeError = null
    if (missingOrt.length) {
      const files = {}
      for (const { name, bytes } of missingOrt) {
        files[name] = (await downloadModel(ort.base + name, bytes, onBytes)).buffer
      }
      for (const { name } of missingOrt) {
        try {
          await storeModel(ort.base + name, ort.version, files[name], `ort/${name}`)
        } catch (error) {
          storeError = storeError || error
        }
      }
      ortFiles = files
      startOrt(ortFiles)
    }
    if (!cached) {
      const buffer = await downloadModel(modelUrl, expectedBytes, onBytes)
      try {
        await storeModel(modelUrl, modelVersion, buffer.buffer)
      } catch (error) {
        storeError = storeError || error
      }
      cached = buffer.buffer
    }
    if (storeError) reportStoreFailed(storeError)
    postMessage({ type: 'progress', progress: 100 })
    postMessage({ type: 'status', status: 'loading' })
    await initSession(cached)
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
