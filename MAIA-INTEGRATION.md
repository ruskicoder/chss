# Maia-3 engine: integration notes

Branch `build/maia` adds the Maia-3 human-move engine behind the `HumanEngine` contract in `src/engine/human.ts`. This note says how `build/core` wires it in.

## Files

| File | What it is |
|---|---|
| `src/engine/human.ts` | The contract, byte-identical to the copy on `build/core`. |
| `src/engine/maia.ts` | `createMaiaEngine(baseUrl): HumanEngine`, the client for the worker. Replaces the stub. |
| `src/engine/maiaTensor.ts` | Input tokens, FEN and move mirroring, legal-move mask, output decoding. Ported from Maia's `tensor.ts` to chess.js 1.4.0. Loaded with a dynamic `import()` on the first `policy()` call, so its move tables (131 KB, 49 KB gzipped) stay out of the app shell. |
| `src/engine/data/all_moves_maia3*.json` | Maia-3's 4352-move tables, copied unchanged. |
| `src/engine/maiaTensor.test.ts` | Tensor tests (Maia's cases plus ours) and client tests against a fake worker. |
| `public/maia-worker.js` | Classic Web Worker, adapted from Maia's. Loads `ort/ort.wasm.min.js` with `importScripts`. |
| `public/ort/` | onnxruntime-web 1.31.1, plain WebAssembly build only. Copied by `npm run vendor:ort` (`scripts/vendor-ort.mjs`) and committed. |
| `public/maia3/maia3_simplified.onnx` | The model, 45,683,801 bytes, committed (plain git file, under GitHub's 100 MB limit). |
| `scripts/maia-smoke.mjs` | Node smoke test: real model, real runtime, start position and 1.e4 at Elo 1100 and 1900. |
| `package.json` | Minimal, written because `build/core` was not on the remote yet. See "Merging package.json". |

## Wiring

```ts
import { createMaiaEngine } from './engine/maia';

const maia = createMaiaEngine(import.meta.env.BASE_URL); // '/chss/' on GitHub Pages
maia.onStatus((status, progress, message) => { /* update the UI */ });

// When the user first picks Human, Balanced or Speed, or turns on the human-move arrow:
await maia.load(); // rejects on failure; offer the Stockfish fallback (Requirement 9.4)

const { moves, wdl } = await maia.policy(fen, rating, rating);
// moves: [{ uci: 'e7e5', p: 0.51 }, ...] legal moves only, from the real side to move, sorted high to low
// wdl: [loss, draw, win] for the side to move
```

- The base URL is resolved against `location.href`, so `'/chss/'`, `'./'` or a full URL all work. The engine fetches `${base}maia-worker.js`, `${base}ort/*` and `${base}maia3/maia3_simplified.onnx`.
- `policy()` calls `load()` itself if needed, so calling it first also works (and starts the download).
- Ratings are clamped to 600..2600 inside `policy()` (`clampMaiaElo`, `MAIA3_MIN_ELO`, `MAIA3_MAX_ELO` in `maiaTensor.ts`). The slider can import those constants.
- Requests run one at a time (ORT runs one `session.run` at once); concurrent calls queue.
- An invalid FEN rejects the `policy()` promise (chess.js validation). A position with no legal moves resolves with `moves: []` and a `wdl`.
- `dispose()` terminates the worker. That is also how to cancel a download in progress (the Flow Map's Cancel): dispose, then create a new engine for a later retry.

### Status events

`onStatus(cb)` receives `(status, progress?, message?)`. Repeated identical events are not passed on. A first visit gives:

```
loading
downloading 0, downloading 1 ... downloading 99 (at most every 250 ms), downloading 100
loading                      (runtime and session starting, about 1.5 s)
ready 100
```

A later visit, with the model in IndexedDB: `loading`, then `ready 100`.

`message` is a sentence for the user, from `MAIA_MESSAGES` in `maia.ts`:

| When | status | message |
|---|---|---|
| Download failed (network, HTTP error, size not 45,683,801 bytes) | `error` | "Couldn't download the human model (45.7 MB)." |
| Out of memory after 3 retries (1, 3, 8 s, each in a new worker) | `error` | "Not enough memory for the human model on this device." |
| Anything else (worker could not start, model invalid) | `error` | "The human model couldn't start." |
| IndexedDB refused the model (quota, private mode) | `ready` | "The human model works for this visit, but it won't be saved for offline use." |

During an out-of-memory retry the status goes back to `loading`; `load()` keeps waiting and only rejects once the retries are used up. After an `error`, calling `load()` again starts over in a new worker (the Retry button). Details go to the console with the `[chss]` prefix.

## Download size and timing

First use downloads (sizes on disk, gzip -9 in brackets, for servers that compress):

| File | Bytes |
|---|---|
| `maia3/maia3_simplified.onnx` | 45,683,801 (41.8 MB gzipped: weights barely compress) |
| `ort/ort-wasm-simd-threaded.wasm` | 14,848,852 (3.8 MB) |
| `ort/ort.wasm.min.js` | 53,796 (17 KB) |
| `ort/ort-wasm-simd-threaded.mjs` | 24,738 (9 KB) |
| `maia-worker.js` | 11,101 (4 KB) |
| `maiaTensor` chunk (Vite output) | about 131 KB (49 KB) |

Total about 60.8 MB on disk. Over the wire: the model is 45.7 MB either way, the runtime 3.8 MB if the server compresses `.wasm` and 14.8 MB if not. The progress events cover the model only; the runtime loads after it, during the second `loading`. Measured in headless Chromium on this container, from a local server: model in IndexedDB to `ready` about 1.5 s; one `policy()` call 150 to 300 ms (the first is slowest). Node with the same runtime: 140 to 350 ms per position over two runs.

## Memory

- WebAssembly heap: 111 MiB once the model is loaded (Chromium), 131 MiB after inference (Node, same runtime and model). The worker caps ORT's shared memory at 4096 pages (256 MiB), Maia's value, because the maximum is reserved up front and phones refuse large reservations.
- Node process RSS after the smoke test: 506 to 530 MiB, but that includes Node itself, the model file read into a Buffer and V8 heaps; a browser tab adds roughly the heap above plus the downloaded model buffer (about 46 MB, which can be garbage-collected once the session exists).
- Not measured on a real phone. The out-of-memory retry is covered by unit tests with a fake worker, not by a real failure.

## Cross-origin isolation

Not needed. ORT runs with `numThreads = 1` and `proxy = false`. The threaded build still creates a shared `WebAssembly.Memory`, which worked without isolation in the check below, while the `SharedArrayBuffer` global was hidden. ORT's own docs present this as the normal setup without isolation; other browsers are not checked here. Checked in headless Chromium with no COOP or COEP headers: `crossOriginIsolated` false, `typeof SharedArrayBuffer` `'undefined'`, model loads and answers.

## Offline and the service worker

- The model is stored in IndexedDB (database `chss-maia`, key `maia3`, with a version string `MAIA_MODEL_VERSION`). A new model file needs a new version string in `maia.ts`; the worker then deletes the old copy.
- The service worker should cache `maia-worker.js`, `ort/ort.wasm.min.js`, `ort/ort-wasm-simd-threaded.mjs`, `ort/ort-wasm-simd-threaded.wasm` and the `maiaTensor-*.js` chunk after first use. It should **not** cache `maia3/maia3_simplified.onnx` in Cache Storage: IndexedDB already holds it, and a second copy costs another 45.7 MB of quota. The worker fetches the model with `cache: 'no-cache'` and only when IndexedDB has no copy.
- Self-hosting needs `application/wasm` for `.wasm` and a JavaScript MIME type for `.mjs` (check the server's `mime.types` has `mjs`; ORT loads `ort-wasm-simd-threaded.mjs` with `import()`, which refuses a non-JavaScript type).

## TypeScript and Vite settings this module relies on

- `maiaTensor.ts` imports the JSON tables with `with { type: 'json' }` (so `node scripts/maia-smoke.mjs` can import the same file). tsconfig needs `"resolveJsonModule": true` and `"module": "ESNext"` (or `preserve`/`nodenext`), as with Vite's default template. Checked with TypeScript 7.0.2, strict, `moduleResolution: bundler`.
- Built with Vite 8.4.2 (the version vitest pulls in), `base: '/chss/'`: the page chunk using `maia.ts` was 6.5 KB, the lazy tensor chunk 131 KB. `public/` is copied as is.

## Merging package.json

This branch's `package.json` has only what this module needs:

- dependencies, pinned exactly: `chess.js` 1.4.0, `onnxruntime-web` 1.31.1 (only used by `vendor:ort` and the smoke test; the app bundle never imports it, so it could move to devDependencies)
- devDependencies: `typescript` 7.0.2, `vitest` 5.1.2
- scripts: `test` (`vitest run --no-file-parallelism`), `vendor:ort`, `smoke:maia`

Keep `build/core`'s file and add the two scripts and `onnxruntime-web`. No `package-lock.json` is committed from this branch.

## Elo range

Maia's frontend uses 600 to 2600 for Maia-3: `MAIA_MIN_RATING = 600` and `MAIA_MAX_RATING = 2600` in `src/constants/analysis.ts`, the analysis page asks for the 21 ratings 600, 700, ..., 2600 (`RATINGS` in `src/components/Analysis/movesByRatingLayout.ts`), and the About page says Maia "can target any rating level on the Lichess.org rating scale, from 600 to 2600". The code passes the rating as a raw float with no bucketing (Maia-2's 1100..2000 buckets are gone in Maia-3). I found no statement of the training data's rating range in the repository; the design's 600 to 2600 matches what Maia's own site offers.

## Open

1. Real-device checks: iPhone Safari (memory cap, Blob refusal in IndexedDB), Android Chrome, Firefox and Safari desktop. Only headless Chromium and Node were run here. ORT uses `import()` inside the classic worker, which older browsers (for example Firefox before about version 114) do not support; Maia's site uses the same setup.
2. Download progress covers the model, not the 3.8 MB runtime that follows; on a slow connection the second `loading` can take a few seconds. A combined progress would need the worker to fetch the runtime itself.
3. The model has a third output, `repr` (512 floats), which ORT computes and CHSS ignores.
4. `NOTICE.md` (on `build/core`) should list: Maia-3 model, worker and tensor code (GPL-3.0, CSSLab, CSSLab/maia-platform-frontend), onnxruntime-web 1.31.1 (MIT, Microsoft; its licence header is kept in `public/ort/ort.wasm.min.js`).
