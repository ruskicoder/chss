// Copies the Stockfish 19 lite single-threaded engine from the stockfish npm
// package into public/engine/. Only these two files are shipped.
import { copyFileSync, mkdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = join(root, 'node_modules', 'stockfish', 'bin');
const out = join(root, 'public', 'engine');
const files = ['stockfish-19-lite-single.js', 'stockfish-19-lite-single.wasm'];

mkdirSync(out, { recursive: true });
for (const f of files) {
  copyFileSync(join(src, f), join(out, f));
  console.log(`engine: ${f} (${statSync(join(out, f)).size} bytes)`);
}
