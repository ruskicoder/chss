// The Android app's native engines (android-plugins/chss-engines): Stockfish 19
// in a thread of the app and Maia-3 on ONNX Runtime for Android, in place of
// the WebAssembly engines the site runs in web workers.
//
// NATIVE_ENGINES is the one switch. It is false in the site's build (the
// flavour is a literal there, so this module's code is dropped from it) and
// true in the Android app. Where it is true, EngineQueue (stockfish.ts) and the
// Maia client (maia.ts) get the objects below instead of their web workers:
// each looks like a Worker and speaks that worker's messages, so the rest of
// the app is the same on both.

import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import { FLAVOUR } from '../flavour';

export const NATIVE_ENGINES: boolean = FLAVOUR !== 'web' && Capacitor.isNativePlatform();

/** 'main' runs in the app's process (the bot's engine); 'eval' in a process of its own (evaluations). */
export type NativeEngine = 'main' | 'eval';

export interface StockfishInfo {
  /** True if the phone has the memory and cores for a second engine, for evaluations. */
  twoEngines: boolean;
  bigCores: number;
  totalMemoryMb: number;
  lowRam: boolean;
  /** single: the one engine's threads; main and eval: each engine's, when there are two. */
  threads: { single: number; main: number; eval: number };
  /** MB */
  hash: { main: number; eval: number };
}

export interface StockfishStarted {
  engine: NativeEngine;
  /** Lines of this engine carry this number (a restarted engine has a new one). */
  session: number;
  threads: number;
  /** MB */
  hash: number;
  /** The library: chss_stockfish, or chss_stockfish_dotprod on CPUs with the Armv8.2 dot product. */
  library: string;
  abi: string;
  /** The network file, e.g. nn-1a298aa575a0.nnue. */
  net: string;
}

export type MaiaLoadOptions =
  | { asset: string; bytes: number }
  | { url: string; version: string; bytes: number };

export interface MaiaLoaded {
  ortVersion: string;
  /** XNNPACK, or CPU if XNNPACK could not be added. */
  provider: string;
  threads: number;
  downloaded: boolean;
  /** Works now, but could not be kept in app storage (older plugin; now the 'maiaNotSaved' event). */
  notSaved: boolean;
  ms: number;
  /** Of ms: reading the model from the app, or downloading it. */
  readMs?: number;
  /** Of ms: opening it in ONNX Runtime. */
  openMs?: number;
}

/** The plugin (ChssEnginesPlugin.java). Floats travel as base64 of little-endian float32. */
export interface ChssEnginesPlugin {
  stockfishInfo(): Promise<StockfishInfo>;
  stockfishStart(options?: { engine?: NativeEngine; threads?: number; hash?: number }): Promise<StockfishStarted>;
  stockfishSend(options: { engine?: NativeEngine; line: string }): Promise<void>;
  stockfishStop(options?: { engine?: NativeEngine }): Promise<void>;
  addListener(
    event: 'stockfishLine',
    /** lines: a batch of output lines (at most one event per 50 ms an engine); line: one line (older plugin). */
    cb: (e: StockfishLines) => void,
  ): Promise<PluginListenerHandle>;
  addListener(
    event: 'stockfishExit',
    cb: (e: { engine: NativeEngine; session: number; message: string }) => void,
  ): Promise<PluginListenerHandle>;
  maiaLoad(options: MaiaLoadOptions): Promise<MaiaLoaded>;
  maiaRun(options: { tokens: string; eloSelf: number; eloOppo: number }): Promise<{
    logitsMove: string;
    logitsValue: string;
    /** session.run time in ms */
    ms: number;
  }>;
  maiaDispose(): Promise<void>;
  addListener(event: 'maiaProgress', cb: (e: { progress: number }) => void): Promise<PluginListenerHandle>;
  /** A downloaded model, already open, could not be written to app storage. */
  addListener(event: 'maiaNotSaved', cb: (e: { message: string }) => void): Promise<PluginListenerHandle>;
}

export const ChssEngines = registerPlugin<ChssEnginesPlugin>('ChssEngines');

export function floatsToBase64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

export function base64ToBuffer(b64: string): ArrayBuffer {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out.buffer;
}

export interface StockfishLines {
  engine?: NativeEngine;
  session: number;
  lines?: string[];
  line?: string;
}

/** The lines of a 'stockfishLine' event. */
export function linesOf(e: StockfishLines): string[] {
  return e.lines ?? (e.line != null ? [e.line] : []);
}

interface FakeWorker {
  onmessage: ((e: MessageEvent) => void) | null;
  onerror: ((e: ErrorEvent) => void) | null;
  postMessage(msg: unknown, transfer?: unknown): void;
  terminate(): void;
}

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const errorCode = (e: unknown) => (e as { code?: unknown })?.code;

let info: Promise<StockfishInfo> | null = null;

/** How the phone runs its engines (asked once). */
export function nativeStockfishInfo(): Promise<StockfishInfo> {
  info ??= ChssEngines.stockfishInfo();
  return info;
}

/**
 * Stockfish as a Worker for EngineQueue: postMessage(uci command), one
 * message event per line of output (the plugin sends them in batches), terminate() stops the engine. If the
 * engine's process ends (only the 'eval' engine has one of its own), the
 * worker reports an error.
 */
export function nativeStockfishWorker(engine: NativeEngine = 'main', opts: { threads?: number; hash?: number } = {}): Worker {
  let dead = false;
  let session = -1;
  const early: StockfishLines[] = [];
  const w: FakeWorker = {
    onmessage: null,
    onerror: null,
    postMessage(cmd) {
      if (dead) return;
      // In order, after the engine has started.
      started.then(() => {
        if (!dead) void ChssEngines.stockfishSend({ engine, line: String(cmd) });
      }, () => undefined);
    },
    terminate() {
      if (dead) return;
      dead = true;
      void listener.then((h) => h.remove());
      void exitListener.then((h) => h.remove());
      void ChssEngines.stockfishStop({ engine });
    },
  };
  const deliver = (e: StockfishLines) => {
    for (const line of linesOf(e)) {
      if (dead) return;
      w.onmessage?.({ data: line } as MessageEvent);
    }
  };
  const listener = ChssEngines.addListener('stockfishLine', (e) => {
    if (dead || (e.engine ?? 'main') !== engine) return;
    if (session < 0) early.push(e);
    else if (e.session === session) deliver(e);
  });
  const exitListener = ChssEngines.addListener('stockfishExit', (e) => {
    if (dead || e.engine !== engine || e.session !== session) return;
    w.onerror?.({ message: e.message || 'the engine stopped' } as ErrorEvent);
  });
  const started = Promise.all([listener, exitListener])
    .then(() => ChssEngines.stockfishStart({ engine, ...opts }))
    .then(
      (r) => {
        session = r.session;
        console.info(
          `[chss] Stockfish native${engine === 'eval' ? ' (evaluations)' : ''}: ${r.library} (${r.abi}), ${r.threads} threads, hash ${r.hash} MB, net ${r.net}`,
        );
        for (const e of early.splice(0)) if (!dead && e.session === session) deliver(e);
      },
      (e) => {
        if (!dead) w.onerror?.({ message: errorText(e) } as ErrorEvent);
        throw e;
      },
    );
  started.catch(() => undefined);
  return w as unknown as Worker;
}

interface LoadMessage {
  modelUrl: string;
  modelVersion: string;
  expectedBytes: number;
  bundled?: boolean;
}

interface InferenceMessage {
  id: number;
  tokens: ArrayBuffer;
  eloSelf: number;
  eloOppo: number;
}

/**
 * Maia as a Worker for the Maia client: the messages of public/maia-worker.js
 * ('load' and 'inference' in; 'status', 'progress', 'store-failed', 'error'
 * and 'inference-result' out), answered by ONNX Runtime for Android.
 *   offline app: the model is a file of the app (assets/public/maia3/)
 *   lite app:    the model is downloaded once into app storage by the plugin
 *                (no longer IndexedDB, which the native side cannot read) and
 *                downloaded again if the app's data is cleared
 */
export function nativeMaiaWorker(): Worker {
  let dead = false;
  let progress: Promise<PluginListenerHandle> | null = null;
  const post = (data: unknown) => {
    if (!dead) w.onmessage?.({ data } as MessageEvent);
  };
  // The model is written to app storage after it has opened: a failure comes later than the load.
  const notSaved = ChssEngines.addListener('maiaNotSaved', (e) => post({ type: 'store-failed', message: e.message }));
  const kind = (e: unknown) => {
    const c = errorCode(e);
    return c === 'download' || c === 'memory' ? c : 'other';
  };

  async function load(msg: LoadMessage) {
    post({ type: 'status', status: 'loading' });
    let downloading = false;
    progress = ChssEngines.addListener('maiaProgress', (e) => {
      if (!downloading) {
        downloading = true;
        post({ type: 'status', status: 'downloading' });
      }
      post({ type: 'progress', progress: e.progress });
    });
    await progress;
    try {
      if (!msg.bundled) {
        // Lite apps before the native engines kept the model in IndexedDB; it now lives in app storage.
        try {
          indexedDB.deleteDatabase('chss-maia');
        } catch {
          // No IndexedDB: nothing to delete.
        }
      }
      const r = await ChssEngines.maiaLoad(
        msg.bundled
          ? { asset: 'public' + new URL(msg.modelUrl).pathname, bytes: msg.expectedBytes }
          : { url: msg.modelUrl, version: msg.modelVersion, bytes: msg.expectedBytes },
      );
      if (dead) return;
      if (downloading) post({ type: 'status', status: 'loading' });
      if (r.notSaved) post({ type: 'store-failed', message: 'could not be written to app storage' });
      const parts =
        r.openMs != null ? ` (${msg.bundled ? 'read' : r.downloaded ? 'downloaded' : 'from app storage'}${r.readMs ? ` ${r.readMs} ms` : ''}, opened ${r.openMs} ms)` : '';
      console.info(
        `[chss] Maia ready, native ONNX Runtime ${r.ortVersion} (${r.provider}, ${r.threads} threads), ` +
          `${r.downloaded ? 'downloaded and ' : ''}loaded in ${r.ms} ms${parts}`,
      );
      post({ type: 'status', status: 'ready' });
    } catch (e) {
      if (errorCode(e) !== 'cancelled') post({ type: 'error', message: errorText(e), kind: kind(e) });
    } finally {
      void progress.then((h) => h.remove());
    }
  }

  async function infer(msg: InferenceMessage) {
    try {
      const r = await ChssEngines.maiaRun({
        tokens: floatsToBase64(new Uint8Array(msg.tokens)),
        eloSelf: msg.eloSelf,
        eloOppo: msg.eloOppo,
      });
      post({
        type: 'inference-result',
        id: msg.id,
        logitsMove: base64ToBuffer(r.logitsMove),
        logitsValue: base64ToBuffer(r.logitsValue),
      });
    } catch (e) {
      post({ type: 'error', message: errorText(e), kind: kind(e), id: msg.id });
    }
  }

  const w: FakeWorker = {
    onmessage: null,
    onerror: null,
    postMessage(msg) {
      if (dead) return;
      const m = msg as { type: string };
      if (m.type === 'load') void load(msg as LoadMessage);
      else if (m.type === 'inference') void infer(msg as InferenceMessage);
    },
    terminate() {
      if (dead) return;
      dead = true;
      void progress?.then((h) => h.remove());
      void notSaved.then((h) => h.remove());
      // Also cancels a download in progress.
      void ChssEngines.maiaDispose();
    },
  };
  return w as unknown as Worker;
}
