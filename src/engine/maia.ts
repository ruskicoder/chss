// Maia-3 human-move engine for CHSS: a client for public/maia-worker.js.
//
// The restart-after-out-of-memory pattern (a new worker after 1, 3 and 8 s)
// and the one-request-at-a-time queue follow CSSLab/maia-platform-frontend,
// src/lib/engine/maia.ts (GPL-3.0). CHSS is GPL-3.0 as well.

import { FLAVOUR, MAIA_REMOTE_BASE, ORT_FILES, ORT_VERSION } from '../flavour';
import type { HumanEngine, HumanEngineStatus, HumanPolicy } from './human';
import { NATIVE_ENGINES, nativeMaiaWorker } from './native';

/** Size of public/maia3/maia3_simplified.onnx, checked after download. */
export const MAIA_MODEL_BYTES = 45_683_801;
/** Bump when the model file changes, so saved copies are replaced. */
export const MAIA_MODEL_VERSION = 'maia3_simplified-45683801';
/** Delays before starting a new worker after running out of memory. */
export const MAIA_RESTART_DELAYS_MS = [1000, 3000, 8000];

/**
 * Where the model and ONNX Runtime come from:
 *   site     files of the site next to the worker; the model is saved in IndexedDB (web)
 *   bundled  files of the app, read where they are: nothing is downloaded or saved (offline app)
 *   remote   downloaded from another site: kept in IndexedDB by the worker (with ONNX Runtime if ortFiles
 *            names it), or in app storage by the Android app's native plugin (src/engine/native.ts)
 */
export type MaiaSource =
  | { kind: 'site' }
  | { kind: 'bundled' }
  | { kind: 'remote'; base: string; ortVersion: string; ortFiles: readonly { name: string; bytes: number }[] };

/** The source for this build (src/flavour.ts). */
export const MAIA_SOURCE: MaiaSource =
  FLAVOUR === 'offline'
    ? { kind: 'bundled' }
    : FLAVOUR === 'lite'
      ? { kind: 'remote', base: MAIA_REMOTE_BASE, ortVersion: ORT_VERSION, ortFiles: ORT_FILES }
      : { kind: 'site' };

/** What a first use downloads, in bytes: the model, and in the lite app ONNX Runtime too. */
export const MAIA_DOWNLOAD_BYTES =
  MAIA_MODEL_BYTES + (MAIA_SOURCE.kind === 'remote' ? MAIA_SOURCE.ortFiles.reduce((n, f) => n + f.bytes, 0) : 0);
/** MAIA_DOWNLOAD_BYTES for people, such as '45.7 MB'. */
export const MAIA_DOWNLOAD_SIZE = `${(MAIA_DOWNLOAD_BYTES / 1e6).toFixed(1)} MB`;

/** Messages passed to onStatus, shown to the user as they are. */
export const MAIA_MESSAGES = {
  download: `Couldn't download the human model (${MAIA_DOWNLOAD_SIZE}).`,
  memory: 'Not enough memory for the human model on this device.',
  other: "The human model couldn't start.",
  notSaved: "The human model works for this visit, but it won't be saved for offline use.",
} as const;

type ErrorKind = 'download' | 'memory' | 'other';

interface Pending {
  resolve: (policy: HumanPolicy) => void;
  reject: (error: Error) => void;
  decode: (logitsMove: Float32Array, logitsValue: Float32Array) => HumanPolicy;
}

type StatusListener = (status: HumanEngineStatus, progress?: number, message?: string) => void;

const log = (...args: unknown[]) => console.error('[chss]', ...args);

/** Resolves a site base such as '/chss/' or './' against the page's address. */
function resolveBase(baseUrl: string): URL {
  const base = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
  const here = typeof location !== 'undefined' ? location.href : 'file:///';
  return new URL(base, here);
}

export function createMaiaEngine(baseUrl: string, source: MaiaSource = MAIA_SOURCE): HumanEngine {
  const base = resolveBase(baseUrl);
  // The worker is a file of the site or app in every build.
  const workerUrl = new URL('maia-worker.js', base).href;
  const modelBase = source.kind === 'remote' ? new URL(source.base) : base;
  const modelUrl = new URL('maia3/maia3_simplified.onnx', modelBase).href;
  // Extra fields of the load message; the site's message has none.
  const loadExtra =
    source.kind === 'bundled'
      ? { bundled: true }
      : source.kind === 'remote'
        ? { ort: { base: new URL('ort/', modelBase).href, version: source.ortVersion, files: source.ortFiles } }
        : {};

  let status: HumanEngineStatus = 'idle';
  const listeners = new Set<StatusListener>();
  let worker: Worker | null = null;
  let loading: { promise: Promise<void>; resolve: () => void; reject: (e: Error) => void } | null =
    null;
  let restarts = 0;
  let restartTimer: ReturnType<typeof setTimeout> | null = null;
  let nextId = 0;
  const pending = new Map<number, Pending>();
  // Requests go to the worker one at a time: ORT runs one session.run at once.
  let queue: Promise<unknown> = Promise.resolve();
  let disposed = false;

  function makeDeferred() {
    let resolve!: () => void;
    let reject!: (e: Error) => void;
    const promise = new Promise<void>((res, rej) => {
      resolve = res;
      reject = rej;
    });
    // A caller that never awaits must not see an unhandled rejection.
    promise.catch(() => undefined);
    return { promise, resolve, reject };
  }

  let lastProgress: number | undefined;
  function emit(next: HumanEngineStatus, progress?: number, message?: string) {
    // Repeats (the page and the worker both say 'loading') are not passed on.
    if (next === status && progress === lastProgress && message === undefined && next !== 'error') return;
    status = next;
    lastProgress = progress;
    for (const cb of listeners) {
      try {
        cb(next, progress, message);
      } catch (error) {
        log('Maia status listener failed', error);
      }
    }
  }

  function rejectPending(error: Error) {
    for (const p of pending.values()) p.reject(error);
    pending.clear();
  }

  function fail(kind: ErrorKind, detail: string) {
    log(`Maia ${kind} error:`, detail);
    const message = MAIA_MESSAGES[kind];
    stopWorker();
    const error = new Error(message);
    rejectPending(error);
    emit('error', undefined, message);
    loading?.reject(error);
    loading = null;
  }

  function stopWorker() {
    if (restartTimer) clearTimeout(restartTimer);
    restartTimer = null;
    worker?.terminate();
    worker = null;
  }

  function handleWorkerError(kind: ErrorKind, detail: string, id?: number) {
    if (id !== undefined && pending.has(id)) {
      // A failed inference: the session is still usable.
      const p = pending.get(id)!;
      pending.delete(id);
      log('Maia inference failed:', detail);
      p.reject(new Error(detail));
      if (kind !== 'memory') return;
    }
    if (kind === 'memory' && restarts < MAIA_RESTART_DELAYS_MS.length) {
      const delay = MAIA_RESTART_DELAYS_MS[restarts++];
      log(`Maia ran out of memory (${detail}); starting again in ${delay / 1000} s`);
      stopWorker();
      rejectPending(new Error(MAIA_MESSAGES.memory));
      // Callers of load() and policy() wait for the new worker.
      if (!loading) loading = makeDeferred();
      emit('loading');
      restartTimer = setTimeout(() => {
        restartTimer = null;
        if (!disposed) startWorker();
      }, delay);
      return;
    }
    fail(kind, detail);
  }

  function startWorker() {
    let w: Worker;
    try {
      w = NATIVE_ENGINES ? nativeMaiaWorker() : new Worker(workerUrl);
    } catch (error) {
      fail('other', `could not create the worker: ${String(error)}`);
      return;
    }
    worker = w;
    let notSaved = false;

    w.onmessage = (e: MessageEvent) => {
      if (w !== worker) return;
      const msg = e.data;
      switch (msg.type) {
        case 'status':
          if (msg.status === 'ready') {
            restarts = 0;
            if (typeof msg.memoryBytes === 'number') {
              console.info(`[chss] Maia ready, WebAssembly memory ${(msg.memoryBytes / 2 ** 20).toFixed(0)} MiB`);
            }
            emit('ready', 100, notSaved ? MAIA_MESSAGES.notSaved : undefined);
            loading?.resolve();
            loading = null;
          } else if (msg.status === 'downloading') {
            emit('downloading', 0);
          } else {
            emit('loading');
          }
          break;
        case 'progress':
          if (status === 'downloading') emit('downloading', msg.progress);
          break;
        case 'store-failed':
          notSaved = true;
          console.warn('[chss] Maia model not saved in IndexedDB:', msg.message);
          break;
        case 'inference-result': {
          const p = pending.get(msg.id);
          if (!p) break;
          pending.delete(msg.id);
          try {
            p.resolve(p.decode(new Float32Array(msg.logitsMove), new Float32Array(msg.logitsValue)));
          } catch (error) {
            p.reject(error instanceof Error ? error : new Error(String(error)));
          }
          break;
        }
        case 'error':
          handleWorkerError(msg.kind ?? 'other', msg.message, msg.id);
          break;
      }
    };

    w.onerror = (e: ErrorEvent) => {
      if (w !== worker) return;
      e.preventDefault?.();
      const detail = e.message || 'worker crashed';
      handleWorkerError(/out of memory|RangeError|initWasm/i.test(detail) ? 'memory' : 'other', detail);
    };

    w.postMessage({
      type: 'load',
      modelUrl,
      modelVersion: MAIA_MODEL_VERSION,
      expectedBytes: MAIA_MODEL_BYTES,
      ...loadExtra,
    });
  }

  function load(): Promise<void> {
    if (disposed) return Promise.reject(new Error('Maia engine disposed'));
    if (status === 'ready' && worker) return Promise.resolve();
    if (loading) return loading.promise;
    loading = makeDeferred();
    restarts = 0;
    emit('loading');
    startWorker();
    return loading.promise;
  }

  async function policy(fen: string, eloSelf: number, eloOppo: number): Promise<HumanPolicy> {
    // The tensor code and its move tables (about 130 KB) load with Maia, not with the app.
    const tensor = await import('./maiaTensor');
    const inputs = tensor.preprocessMaia3(fen);
    const self = tensor.clampMaiaElo(eloSelf);
    const oppo = tensor.clampMaiaElo(eloOppo);

    const run = async (): Promise<HumanPolicy> => {
      await load();
      if (!worker) throw new Error('Maia engine not running');
      const id = nextId++;
      // A copy: the buffer is transferred, and the inputs are cached.
      const tokens = inputs.boardTokens.slice();
      return new Promise<HumanPolicy>((resolve, reject) => {
        pending.set(id, {
          resolve,
          reject,
          decode: (move, value) => tensor.decodeMaia3(inputs, move, value),
        });
        worker!.postMessage({ type: 'inference', id, tokens: tokens.buffer, eloSelf: self, eloOppo: oppo }, [
          tokens.buffer,
        ]);
      });
    };
    const result = queue.then(run, run);
    queue = result.catch(() => undefined);
    return result;
  }

  return {
    status: () => status,
    onStatus(cb) {
      listeners.add(cb);
    },
    load,
    policy,
    dispose() {
      disposed = true;
      stopWorker();
      const error = new Error('Maia engine disposed');
      rejectPending(error);
      loading?.reject(error);
      loading = null;
      status = 'idle';
      lastProgress = undefined;
      listeners.clear();
    },
  };
}
