// Copies the onnxruntime-web files the Maia worker needs into public/ort/:
// the plain WebAssembly build only (no WebGPU, JSEP, asyncify or JSPI).
//   ort.wasm.min.js               ONNX Runtime Web API, a classic script for importScripts
//   ort-wasm-simd-threaded.mjs    Emscripten loader, imported by the script above
//   ort-wasm-simd-threaded.wasm   the runtime (runs with numThreads = 1)
// onnxruntime-web is MIT licensed (Copyright (c) Microsoft Corporation).
// Run after `npm install`: npm run vendor:ort

import { copyFileSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const EXPECTED_VERSION = '1.31.1';
const FILES = ['ort.wasm.min.js', 'ort-wasm-simd-threaded.mjs', 'ort-wasm-simd-threaded.wasm'];

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const pkgDir = join(root, 'node_modules', 'onnxruntime-web');
const { version } = JSON.parse(readFileSync(join(pkgDir, 'package.json'), 'utf8'));
if (version !== EXPECTED_VERSION) {
  console.error(`onnxruntime-web is ${version}; the worker is tested with ${EXPECTED_VERSION}.`);
  process.exit(1);
}

const out = join(root, 'public', 'ort');
mkdirSync(out, { recursive: true });
for (const file of FILES) {
  copyFileSync(join(pkgDir, 'dist', file), join(out, file));
  console.log(`public/ort/${file}  ${statSync(join(out, file)).size} bytes`);
}
