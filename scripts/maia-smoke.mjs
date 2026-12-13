// Maia-3 smoke test in Node: loads public/maia3/maia3_simplified.onnx with
// onnxruntime-web (the WebAssembly runtime vendored in public/ort/, one
// thread, the worker's 256 MiB memory cap), runs the start position and a
// Black-to-move position at Elo 1100 and 1900 (self and opponent the same),
// and prints the top 5 moves with probabilities and the WDL.
// The inputs and outputs go through src/engine/maiaTensor.ts, as in the app.
// Usage: node scripts/maia-smoke.mjs   (Node 22.18 or later: it imports TypeScript)

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Chess } from 'chess.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

// The worker's memory cap (public/maia-worker.js), so a run here shows it is enough.
const MAX_MEMORY_PAGES = 4096;
const NativeMemory = WebAssembly.Memory;
let ortMemory = null;
WebAssembly.Memory = function Memory(descriptor) {
  const memory = new NativeMemory(
    descriptor && descriptor.shared && descriptor.maximum > MAX_MEMORY_PAGES
      ? { ...descriptor, maximum: MAX_MEMORY_PAGES }
      : descriptor,
  );
  if (descriptor && descriptor.shared) ortMemory = memory;
  return memory;
};
WebAssembly.Memory.prototype = NativeMemory.prototype;

const ort = await import('onnxruntime-web');
ort.env.wasm.numThreads = 1;
ort.env.wasm.wasmPaths = pathToFileURL(join(root, 'public', 'ort') + '/').href;

const { preprocessMaia3, decodeMaia3 } = await import(
  pathToFileURL(join(root, 'src', 'engine', 'maiaTensor.ts')).href
);

const modelPath = join(root, 'public', 'maia3', 'maia3_simplified.onnx');
const bytes = readFileSync(modelPath);
console.log(`model ${bytes.byteLength} bytes, onnxruntime-web ${ort.env.versions.web}`);
let t = performance.now();
const session = await ort.InferenceSession.create(bytes, { graphOptimizationLevel: 'basic' });
console.log(`session created in ${(performance.now() - t).toFixed(0)} ms`);
console.log(`inputs ${session.inputNames.join(', ')}; outputs ${session.outputNames.join(', ')}`);

async function policy(fen, elo) {
  const inputs = preprocessMaia3(fen);
  const feeds = {
    tokens: new ort.Tensor('float32', inputs.boardTokens.slice(), [1, 64, 12]),
    elo_self: new ort.Tensor('float32', Float32Array.of(elo), [1]),
    elo_oppo: new ort.Tensor('float32', Float32Array.of(elo), [1]),
  };
  const start = performance.now();
  const out = await session.run(feeds);
  const ms = performance.now() - start;
  if (out.logits_move.dims.join('x') !== '1x4352' || out.logits_value.dims.join('x') !== '1x3') {
    throw new Error(`unexpected output shapes ${out.logits_move.dims} ${out.logits_value.dims}`);
  }
  return { ...decodeMaia3(inputs, out.logits_move.data, out.logits_value.data), ms };
}

const positions = [
  ['start position', 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', ['e2e4', 'd2d4', 'g1f3', 'c2c4']],
  ['after 1.e4 (Black to move)', 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1', ['e7e5', 'c7c5', 'e7e6', 'c7c6', 'd7d5', 'd7d6', 'g8f6', 'b8c6']],
];

let failed = false;
const results = {};
for (const [name, fen, plausible] of positions) {
  const legal = new Set(new Chess(fen).moves({ verbose: true }).map((m) => m.from + m.to + (m.promotion ?? '')));
  for (const elo of [1100, 1900]) {
    const r = await policy(fen, elo);
    results[`${name}@${elo}`] = r;
    const chess = new Chess(fen);
    console.log(`\n${name}, Elo ${elo} (self and opponent), ${r.ms.toFixed(0)} ms`);
    for (const m of r.moves.slice(0, 5)) {
      const san = chess.move(m.uci).san;
      chess.undo();
      const ok = legal.has(m.uci);
      if (!ok) failed = true;
      console.log(`  ${m.uci.padEnd(6)} ${san.padEnd(5)} ${(m.p * 100).toFixed(1).padStart(5)}%${ok ? '' : '  ILLEGAL'}`);
    }
    const [l, d, w] = r.wdl;
    console.log(`  WDL (side to move): loss ${(l * 100).toFixed(1)}%  draw ${(d * 100).toFixed(1)}%  win ${(w * 100).toFixed(1)}%`);
    const total = r.moves.reduce((s, m) => s + m.p, 0);
    if (r.moves.length !== legal.size || Math.abs(total - 1) > 1e-5) {
      console.log(`  FAIL: ${r.moves.length} moves for ${legal.size} legal, sum ${total}`);
      failed = true;
    }
    if (!plausible.includes(r.moves[0].uci)) {
      console.log(`  FAIL: top move ${r.moves[0].uci} not among ${plausible.join(' ')}`);
      failed = true;
    }
  }
}

const a = results['start position@1100'].moves;
const b = results['start position@1900'].moves;
const pb = new Map(b.map((m) => [m.uci, m.p]));
const maxDiff = Math.max(...a.map((m) => Math.abs(m.p - pb.get(m.uci))));
console.log(`\nlargest probability difference, start position 1100 vs 1900: ${(maxDiff * 100).toFixed(2)} points`);
if (maxDiff < 0.005) {
  console.log('FAIL: ratings make no difference');
  failed = true;
}

console.log(
  `memory: WebAssembly heap ${ortMemory ? (ortMemory.buffer.byteLength / 2 ** 20).toFixed(0) + ' MiB' : 'not seen'}` +
    ` (cap ${MAX_MEMORY_PAGES * 64 / 1024} MiB), process RSS ${(process.memoryUsage().rss / 2 ** 20).toFixed(0)} MiB`,
);
await session.release();
console.log(failed ? '\nSMOKE FAILED' : '\nSMOKE OK');
process.exit(failed ? 1 : 0);
