// Engine speed in the Android app on a device or emulator: the old
// WebAssembly engines against the app's native ones, in the same WebView.
//
//   node scripts/bench-app.mjs --android io.github.ruskicoder.chss --wasm dir [--out dir]
//   node scripts/bench-app.mjs --url http://localhost:4173/ --wasm dir   (desktop Chromium,
//       an offline Android web build served at --url: the WebAssembly half only)
//
// --wasm: a folder with the site's WebAssembly engines, which the apps no
// longer contain: engine/stockfish-19-lite-single.{js,wasm} (from the
// stockfish npm package) and ort/ (public/ort/). They are passed into the
// app's page through the debugger and run from blob: URLs, so the offline
// app (no network) works. Needs the offline app (a debuggable build): the
// Maia model is read from its files.
//
// Stockfish: nodes per second at one fixed position, `go movetime 5000`, the
//   nps of the last info line: the WebAssembly engine (one thread, Hash 16 as
//   in the site) and the native engine (the app's default threads, Hash 64,
//   and again with one thread).
// Maia: one inference (batch 1) of a fixed position, the median of 20 runs
//   after one warm-up: ONNX Runtime Web (WebAssembly, one thread, in a worker)
//   and ONNX Runtime for Android (XNNPACK); for the native one also the time
//   seen by the page (the plugin call, base64 in and out). Also checks that
//   both give the same move logits.
//
// Prints a Markdown table and writes it to <out>/bench.md (and bench.json).
// Needs the playwright package (see scripts/e2e-app.mjs).

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { parseArgs } from 'node:util';

const { values: args } = parseArgs({
  options: {
    android: { type: 'string' },
    url: { type: 'string' },
    wasm: { type: 'string' },
    out: { type: 'string', default: 'e2e-out/bench' },
  },
});
if ((!args.android && !args.url) || !args.wasm) {
  console.error('usage: node scripts/bench-app.mjs --android <package> | --url <url> --wasm <dir> [--out dir]');
  process.exit(2);
}
mkdirSync(args.out, { recursive: true });

const { _android, chromium } = createRequire(import.meta.url)('playwright');

/** A middlegame (Kiwipete, from Stockfish's bench positions). */
const FEN = 'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 10';
const MOVETIME_MS = 5000;
const RUNS = 20;
/** Maia's input for 1.e4 e5 2.Nf3 Nc6 (src/engine/maiaTensor.ts): the indices of the ones in the 64x12 tokens. */
const MAIA_ONES = [3, 13, 26, 40, 53, 62, 87, 96, 108, 120, 132, 156, 168, 180, 253, 336, 438, 511, 582, 594, 606, 618, 642, 654, 666, 681, 704, 718, 731, 740, 751, 765];
const MAIA_MODEL = { path: '/maia3/maia3_simplified.onnx', bytes: 45_683_801 };

const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};

let page;
let model;
let abi;
let cores;
let close;
if (args.android) {
  const [device] = await _android.devices();
  if (!device) throw new Error('no Android device found over adb');
  await device.shell(`am force-stop ${args.android}`);
  await device.shell(`monkey -p ${args.android} -c android.intent.category.LAUNCHER 1`);
  const webview = await device.webView({ pkg: args.android }, { timeout: 120_000 });
  page = await webview.page();
  model = (await device.shell('getprop ro.product.model')).toString().trim();
  abi = (await device.shell('getprop ro.product.cpu.abi')).toString().trim();
  cores = (await device.shell('nproc')).toString().trim();
  close = () => device.close();
} else {
  const browser = await chromium.launch();
  page = await browser.newPage();
  await page.goto(args.url);
  model = 'desktop Chromium';
  abi = process.arch;
  cores = String((await import('node:os')).availableParallelism());
  close = () => browser.close();
}
await page.waitForSelector('#history', { timeout: 60_000 });
// Let the app start its own engine and settle.
await page.waitForTimeout(8000);
const native = await page.evaluate(() => !!window.Capacitor?.isNativePlatform?.());
const ua = await page.evaluate(() => navigator.userAgent);
console.log(`${model}, ${abi}, ${cores} cores; ${ua.match(/Chrome\/[\d.]+/)?.[0]}`);

/** Passes a file into the page as a blob: URL (window.__bench[name]). */
async function toPage(name, file, type) {
  const bytes = readFileSync(file);
  const CHUNK = 4 * 1024 * 1024;
  await page.evaluate((n) => {
    window.__bench ??= {};
    window.__benchParts = [];
  }, name);
  for (let i = 0; i < bytes.length; i += CHUNK) {
    const b64 = bytes.subarray(i, i + CHUNK).toString('base64');
    await page.evaluate((s) => {
      const bin = atob(s);
      const a = new Uint8Array(bin.length);
      for (let j = 0; j < bin.length; j++) a[j] = bin.charCodeAt(j);
      window.__benchParts.push(a);
    }, b64);
  }
  await page.evaluate(
    ({ n, t }) => {
      window.__bench[n] = URL.createObjectURL(new Blob(window.__benchParts, { type: t }));
      window.__benchParts = [];
    },
    { n: name, t: type },
  );
}

const results = { device: { model, abi, cores, webview: ua.match(/Chrome\/[\d.]+/)?.[0] }, fen: FEN };
let failed = false;

async function step(name, fn) {
  try {
    results[name] = await fn();
    console.log(`${name}: ${JSON.stringify(results[name])}`);
  } catch (error) {
    failed = true;
    results[name] = { error: String(error.message ?? error).split('\n')[0] };
    console.log(`${name}: FAILED ${results[name].error}`);
  }
}

// ── Stockfish ───────────────────────────────────────────────────────────────

await step('stockfishWasm', async () => {
  await toPage('sfJs', join(args.wasm, 'engine', 'stockfish-19-lite-single.js'), 'text/javascript');
  await toPage('sfWasm', join(args.wasm, 'engine', 'stockfish-19-lite-single.wasm'), 'application/wasm');
  return page.evaluate(
    ({ fen, ms }) =>
      new Promise((resolve, reject) => {
        // The engine reads its .wasm address from the worker URL's #hash.
        const w = new Worker(`${window.__bench.sfJs}#${encodeURIComponent(window.__bench.sfWasm)}`);
        const timer = setTimeout(() => reject(new Error('no bestmove in time')), ms + 60_000);
        let last = '';
        let phase = 'uci';
        w.onerror = (e) => reject(new Error(e.message || 'worker error'));
        w.onmessage = (e) => {
          const line = String(e.data);
          if (phase === 'uci' && line === 'uciok') {
            phase = 'ready';
            w.postMessage('setoption name Hash value 16');
            w.postMessage('isready');
          } else if (phase === 'ready' && line === 'readyok') {
            phase = 'go';
            w.postMessage('ucinewgame');
            w.postMessage(`position fen ${fen}`);
            w.postMessage(`go movetime ${ms}`);
          } else if (phase === 'go' && / nps \d+/.test(line)) last = line;
          else if (phase === 'go' && line.startsWith('bestmove')) {
            clearTimeout(timer);
            w.terminate();
            resolve({
              threads: 1,
              hash: 16,
              nps: Number(last.match(/ nps (\d+)/)[1]),
              nodes: Number(last.match(/ nodes (\d+)/)?.[1]),
              depth: Number(last.match(/ depth (\d+)/)?.[1]),
              bestmove: line.split(' ')[1],
            });
          }
        };
        w.postMessage('uci');
      }),
    { fen: FEN, ms: MOVETIME_MS },
  );
});

/**
 * The app's native engine, through the plugin. The app keeps its own analysis
 * running there (`go infinite`), and a new `go` would wait behind it, so the
 * engine is stopped and started again: a fresh session for the benchmark, with
 * the single engine's default threads and hash (the evaluation engine, where
 * the phone runs a second one, is stopped). The app's own session is gone afterwards;
 * this runs after the e2e test, and the app is uninstalled after it.
 */
async function nativeStockfish(threads) {
  return page.evaluate(
    async ({ fen, ms, threads }) => {
      const cap = window.Capacitor;
      const lines = [];
      // The app's evaluation engine (where the phone runs two) is stopped too: nothing else searches meanwhile.
      await cap.nativePromise('ChssEngines', 'stockfishStop', { engine: 'eval' });
      await cap.nativePromise('ChssEngines', 'stockfishStop', {});
      let session = -1;
      const early = [];
      // Batches of lines (lines[]); an older plugin sent one line per event.
      const take = (e) => lines.push(...(e.lines ?? [e.line]));
      const h = cap.addListener('ChssEngines', 'stockfishLine', (e) => {
        if ((e.engine ?? 'main') !== 'main') return;
        if (session < 0) early.push(e);
        else if (e.session === session) take(e);
      });
      const info = await cap.nativePromise('ChssEngines', 'stockfishStart', {});
      session = info.session;
      for (const e of early) if (e.session === session) take(e);
      const send = (line) => cap.nativePromise('ChssEngines', 'stockfishSend', { line });
      const waitFor = async (pred, timeout) => {
        const end = Date.now() + timeout;
        for (;;) {
          const hit = lines.find(pred);
          if (hit) return hit;
          if (Date.now() > end) throw new Error('timed out');
          await new Promise((r) => setTimeout(r, 50));
        }
      };
      try {
        await send(`setoption name Threads value ${threads ?? info.threads}`);
        await send('isready');
        await waitFor((l) => l === 'readyok', 30_000);
        lines.length = 0;
        await send('ucinewgame');
        await send(`position fen ${fen}`);
        await send(`go movetime ${ms}`);
        const best = await waitFor((l) => l.startsWith('bestmove'), ms + 60_000);
        const last = lines.filter((l) => / nps \d+/.test(l)).at(-1) ?? '';
        return {
          threads: threads ?? info.threads,
          hash: info.hash,
          library: info.library,
          nps: Number(last.match(/ nps (\d+)/)[1]),
          nodes: Number(last.match(/ nodes (\d+)/)?.[1]),
          depth: Number(last.match(/ depth (\d+)/)?.[1]),
          bestmove: best.split(' ')[1],
        };
      } finally {
        h.remove();
        await cap.nativePromise('ChssEngines', 'stockfishStop', {});
      }
    },
    { fen: FEN, ms: MOVETIME_MS, threads },
  );
}

if (native) {
  await step('stockfishNative', () => nativeStockfish(undefined));
  await step('stockfishNative1', () => nativeStockfish(1));
}

// ── Maia ────────────────────────────────────────────────────────────────────

let wasmLogits = null;
await step('maiaWasm', async () => {
  await toPage('ortJs', join(args.wasm, 'ort', 'ort.wasm.min.js'), 'text/javascript');
  await toPage('ortMjs', join(args.wasm, 'ort', 'ort-wasm-simd-threaded.mjs'), 'text/javascript');
  await toPage('ortWasm', join(args.wasm, 'ort', 'ort-wasm-simd-threaded.wasm'), 'application/wasm');
  const r = await page.evaluate(
    async ({ ones, runs, modelPath }) => {
      const model = await (await fetch(modelPath)).arrayBuffer();
      const src = `self.onmessage = async (e) => {
        try {
          const { ortJs, mjs, wasm, model, ones, runs } = e.data;
          importScripts(ortJs);
          ort.env.wasm.wasmPaths = { mjs, wasm };
          ort.env.wasm.numThreads = 1;
          ort.env.wasm.proxy = false;
          let t = performance.now();
          const s = await ort.InferenceSession.create(new Uint8Array(model), { graphOptimizationLevel: 'basic' });
          const createMs = performance.now() - t;
          const tokens = new Float32Array(768);
          for (const i of ones) tokens[i] = 1;
          const feeds = () => ({
            tokens: new ort.Tensor('float32', tokens.slice(), [1, 64, 12]),
            elo_self: new ort.Tensor('float32', Float32Array.of(1500), [1]),
            elo_oppo: new ort.Tensor('float32', Float32Array.of(1500), [1]),
          });
          await s.run(feeds());
          const times = [];
          let logits = null;
          for (let i = 0; i < runs; i++) {
            t = performance.now();
            const out = await s.run(feeds());
            times.push(performance.now() - t);
            logits ??= Array.from(out.logits_move.data);
          }
          postMessage({ createMs, times, logits });
        } catch (err) {
          postMessage({ error: String(err && err.message || err) });
        }
      };`;
      const w = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })));
      const B = window.__bench;
      const out = await new Promise((resolve) => {
        w.onmessage = (e) => resolve(e.data);
        w.onerror = (e) => resolve({ error: e.message || 'worker error' });
        w.postMessage({ ortJs: B.ortJs, mjs: B.ortMjs, wasm: B.ortWasm, model, ones, runs }, [model]);
      });
      w.terminate();
      return out;
    },
    { ones: MAIA_ONES, runs: RUNS, modelPath: MAIA_MODEL.path },
  );
  if (r.error) throw new Error(r.error);
  wasmLogits = r.logits;
  return { runtime: 'onnxruntime-web (WebAssembly, 1 thread)', sessionMs: Math.round(r.createMs), runMedianMs: median(r.times), runs: r.times.length };
});

let nativeLogits = null;
if (native) await step('maiaNative', async () => {
  const r = await page.evaluate(
    async ({ ones, runs, model }) => {
      const cap = window.Capacitor;
      const t0 = performance.now();
      const load = await cap.nativePromise('ChssEngines', 'maiaLoad', { asset: 'public' + model.path, bytes: model.bytes });
      const loadMs = performance.now() - t0;
      const tokens = new Float32Array(768);
      for (const i of ones) tokens[i] = 1;
      const bytes = new Uint8Array(tokens.buffer);
      let s = '';
      for (const b of bytes) s += String.fromCharCode(b);
      const b64 = btoa(s);
      const run = () => cap.nativePromise('ChssEngines', 'maiaRun', { tokens: b64, eloSelf: 1500, eloOppo: 1500 });
      await run();
      const pageMs = [];
      const native = [];
      let logits = null;
      for (let i = 0; i < runs; i++) {
        const t = performance.now();
        const r = await run();
        pageMs.push(performance.now() - t);
        native.push(r.ms);
        if (!logits) {
          const bin = atob(r.logitsMove);
          const a = new Uint8Array(bin.length);
          for (let j = 0; j < bin.length; j++) a[j] = bin.charCodeAt(j);
          logits = Array.from(new Float32Array(a.buffer));
        }
      }
      return { load, loadMs, pageMs, native, logits };
    },
    { ones: MAIA_ONES, runs: RUNS, model: MAIA_MODEL },
  );
  nativeLogits = r.logits;
  return {
    runtime: `onnxruntime-android ${r.load.ortVersion} (${r.load.provider}, ${r.load.threads} threads)`,
    sessionMs: Math.round(r.loadMs),
    runMedianMs: median(r.native),
    pageMedianMs: median(r.pageMs),
    runs: r.native.length,
  };
});

if (wasmLogits && nativeLogits) {
  const argmax = (a) => a.reduce((best, v, i) => (v > a[best] ? i : best), 0);
  let maxDiff = 0;
  for (let i = 0; i < wasmLogits.length; i++) maxDiff = Math.max(maxDiff, Math.abs(wasmLogits[i] - nativeLogits[i]));
  results.maiaAgreement = {
    sameLength: wasmLogits.length === nativeLogits.length,
    sameTopLogit: argmax(wasmLogits) === argmax(nativeLogits),
    maxAbsDiff: Number(maxDiff.toExponential(2)),
  };
  console.log(`maiaAgreement: ${JSON.stringify(results.maiaAgreement)}`);
  if (!results.maiaAgreement.sameLength || !results.maiaAgreement.sameTopLogit) failed = true;
}

// ── Report ──────────────────────────────────────────────────────────────────

const fmt = (n) => (typeof n === 'number' && Number.isFinite(n) ? n.toLocaleString('en-US') : 'n/a');
const ms = (n) => (typeof n === 'number' ? `${n.toFixed(1)} ms` : 'n/a');
const sw = results.stockfishWasm ?? {};
const sn = results.stockfishNative ?? {};
const sn1 = results.stockfishNative1 ?? {};
const mw = results.maiaWasm ?? {};
const mn = results.maiaNative ?? {};
const ratio = (a, b) => (a > 0 && b > 0 ? `${(a / b).toFixed(1)}x` : 'n/a');
const md = [
  `Device: ${model} (${abi}, ${cores} cores), WebView ${results.device.webview}.`,
  '',
  `**Stockfish**: nodes per second at \`${FEN}\`, \`go movetime ${MOVETIME_MS}\`.`,
  '',
  '| Engine | Threads | Hash | nps | depth | vs WebAssembly |',
  '| --- | ---: | ---: | ---: | ---: | ---: |',
  `| WebAssembly (stockfish-19-lite-single, old) | 1 | 16 MB | ${fmt(sw.nps)} | ${sw.depth ?? 'n/a'} | 1.0x |`,
  `| Native ${sn.library ?? ''} (new, app default) | ${sn.threads ?? 'n/a'} | ${sn.hash ?? '?'} MB | ${fmt(sn.nps)} | ${sn.depth ?? 'n/a'} | ${ratio(sn.nps, sw.nps)} |`,
  `| Native ${sn1.library ?? ''} (new, one thread) | 1 | ${sn1.hash ?? '?'} MB | ${fmt(sn1.nps)} | ${sn1.depth ?? 'n/a'} | ${ratio(sn1.nps, sw.nps)} |`,
  '',
  `**Maia**: one inference (batch 1), median of ${RUNS} runs after a warm-up.`,
  '',
  '| Runtime | Inference (median) | Seen by the page (median) | Session start | vs WebAssembly |',
  '| --- | ---: | ---: | ---: | ---: |',
  `| ${mw.runtime ?? 'onnxruntime-web'} (old) | ${ms(mw.runMedianMs)} | ${ms(mw.runMedianMs)} (in the worker) | ${fmt(mw.sessionMs)} ms | 1.0x |`,
  `| ${mn.runtime ?? 'onnxruntime-android'} (new) | ${ms(mn.runMedianMs)} | ${ms(mn.pageMedianMs)} | ${fmt(mn.sessionMs)} ms | ${ratio(mw.runMedianMs, mn.runMedianMs)} faster |`,
  '',
  results.maiaAgreement
    ? `Same move logits from both runtimes: top logit ${results.maiaAgreement.sameTopLogit ? 'the same' : 'DIFFERENT'}, largest difference ${results.maiaAgreement.maxAbsDiff}.`
    : 'Logits not compared (a run failed, or no native run).',
  ...Object.entries(results)
    .filter(([, v]) => v && v.error)
    .map(([k, v]) => `\n**${k} failed**: ${v.error}`),
].join('\n');
console.log(`\n${md}`);
writeFileSync(join(args.out, 'bench.md'), md + '\n');
writeFileSync(join(args.out, 'bench.json'), JSON.stringify(results, null, 2) + '\n');
await close();
console.log(failed ? 'bench: FAILED' : 'bench: done');
process.exit(failed ? 1 : 0);
