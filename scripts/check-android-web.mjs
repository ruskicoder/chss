// Checks the web part of an Android build (dist-android/ or the assets/public
// folder of an APK) for its flavour, and lists every http:// and https:// in it.
//
//   node scripts/check-android-web.mjs offline [dir]
//   node scripts/check-android-web.mjs lite [dir]
//
// Both: none of the WebAssembly engines (engine/, ort/, maia-worker.js): the
//   app runs Stockfish and Maia natively (android-plugins/chss-engines).
// offline: the Maia model is there (the native side reads it from the APK); no
//   file names the CHSS site or any other address the app could fetch: every
//   http(s) text must be one of KNOWN below (namespace names, licence and
//   source notes, messages).
// lite: the Maia model is not there; the CHSS site is named (the download
//   address); every other http(s) text must be one of KNOWN.
// Fails (exit 1) on anything else.

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

const [flavour, dir = 'dist-android'] = process.argv.slice(2);
if (flavour !== 'offline' && flavour !== 'lite') {
  console.error('usage: node scripts/check-android-web.mjs offline|lite [dir]');
  process.exit(2);
}

const SITE = 'https://ruskicoder.github.io/chss/';

/** Addresses that may appear, and why none of them is fetched. */
const KNOWN = [
  [/^https:\/\/github\.com\/ruskicoder\/chss$/, 'source code link in Settings, About (opened only if tapped)'],
  [/^http:\/\/www\.w3\.org\/(2000\/svg|1999\/xlink|1999\/02\/22-rdf-syntax-ns#)$/, 'XML namespace name in SVG'],
  [/^http:\/\/www\.w3\.org\/Graphics\/SVG\/1\.1\/DTD\/svg11\.dtd$/, 'SVG DOCTYPE identifier (never loaded)'],
  [/^http:\/\/(creativecommons\.org\/ns#|purl\.org\/dc\/elements\/1\.1\/|purl\.org\/dc\/dcmitype\/StillImage|www\.inkscape\.org\/namespaces\/inkscape|sodipodi\.sourceforge\.net\/DTD\/sodipodi-0\.dtd)$/, 'metadata namespace name in the Shapes piece SVGs'],
  [/^http:\/\/www\.inkscape\.org\/$/, 'editor note in the Shapes piece SVGs'],
  [/^http:\/\/creativecommons\.org\/licenses\/by-sa\/4\.0\/$/, 'licence of the Shapes pieces (SVG metadata)'],
  [/^https:\/\/github\.com\/(nmrugg\/stockfish\.js|official-stockfish\/Stockfish)$/, 'source note in the Stockfish engine header comment'],
  [/^https:\/\/tests\.stockfishchess\.org\/nns\?network_name=nn-[0-9a-f]+$/, 'network source note in the Stockfish engine header comment'],
  [/^https:\/\/github\.com\/official-stockfish\/nnue-pytorch$/, 'network description text inside the Stockfish engine'],
  [/^https:\/\/web\.dev\/cross-origin-isolation-guide\/$/, 'ONNX Runtime warning message text'],
  [/^https:\/\/(tinyurl\.com\/sudb9s96|docs\.nvidia\.com\/cuda\/cublas\/index\.html#cublasLtOrder_t|github\.com\/google\/re2\/wiki\/Syntax|ieeexplore\.ieee\.org\/document\/1163711|arxiv\.org\/abs\/[0-9.]+)$/, 'operator documentation text inside the ONNX Runtime WebAssembly'],
];

const MAIA = ['maia3/maia3_simplified.onnx'];
/** The WebAssembly engines of the site, which the apps replace with native ones. */
const WASM = ['engine', 'ort', 'maia-worker.js'];

function walk(d) {
  return readdirSync(d).flatMap((n) => {
    const p = join(d, n);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

if (!existsSync(join(dir, 'index.html'))) {
  console.error(`${dir}/index.html not found: build first (npm run build:android:${flavour})`);
  process.exit(2);
}

let failed = false;
const fail = (msg) => {
  failed = true;
  console.log(`FAIL ${msg}`);
};

for (const f of MAIA) {
  const there = existsSync(join(dir, f));
  if (flavour === 'offline' && !there) fail(`${f} is missing: the offline app must contain Maia`);
  if (flavour === 'lite' && there) fail(`${f} is there: the lite app must not contain Maia`);
}
if (flavour === 'offline' && !failed) console.log(`ok   the Maia model is inside (${MAIA.join(', ')})`);
if (flavour === 'lite' && !failed) console.log('ok   no Maia model inside');
const wasm = WASM.filter((f) => existsSync(join(dir, f)));
if (wasm.length) fail(`${wasm.join(', ')} there: the app runs its engines natively`);
else console.log(`ok   no WebAssembly engines inside (${WASM.join(', ')})`);
if (existsSync(join(dir, 'sw.js'))) fail('sw.js is there: the app has no service worker');
// With viewport-fit=cover Capacitor stops padding the WebView for the system
// bars on WebView 140 and later (see androidOutput in vite.config.mts).
const viewport = readFileSync(join(dir, 'index.html'), 'utf8').match(/<meta name="viewport" content="([^"]*)"/)?.[1] ?? '';
if (/viewport-fit\s*=\s*cover/.test(viewport)) fail(`index.html asks for viewport-fit=cover (${viewport}): the system bars would cover the app`);
else console.log(`ok   viewport without viewport-fit=cover: ${viewport}`);

// Every http:// and https:// in every file, text or binary (the .wasm files included).
const URL_RE = /https?:\/\/[A-Za-z0-9.\-_~:/?#@!$&+,;=%]+/g;
/** url -> the files it is in */
const hits = new Map();
let siteNamed = false;
for (const file of walk(dir)) {
  const name = relative(dir, file).split(sep).join('/');
  const text = readFileSync(file).toString('latin1');
  for (const m of text.matchAll(URL_RE)) {
    const url = m[0].replace(/[.,;:)]+$/, '');
    if (url.startsWith(SITE.slice(0, -1))) siteNamed = true;
    if (!hits.has(url)) hits.set(url, new Set());
    hits.get(url).add(name);
  }
}

console.log(`\nEvery http:// and https:// in ${dir} (${flavour}), with the files it is in:`);
for (const [url, files] of [...hits].sort()) {
  const known = KNOWN.find(([re]) => re.test(url));
  const why = flavour === 'lite' && url === SITE ? 'the CHSS site the lite app downloads Maia from' : known?.[1];
  const list = [...files].sort();
  const where = list.length > 3 ? `${list.slice(0, 2).join(', ')} and ${list.length - 2} more` : list.join(', ');
  console.log(`${why ? '  ' : '! '}${url}\n      in ${where}\n      ${why ?? 'UNKNOWN'}`);
  if (!why) fail(`unknown address ${url} in ${list.join(', ')}`);
}
if (flavour === 'offline' && siteNamed) fail(`the offline app names ${SITE}`);
if (flavour === 'lite' && !siteNamed) fail(`the lite app does not name ${SITE}, where it downloads Maia from`);

console.log(failed ? '\ncheck-android-web: FAILED' : `\ncheck-android-web: ${flavour} ok`);
process.exit(failed ? 1 : 0);
