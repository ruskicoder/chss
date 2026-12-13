// Builds public/openings.json from lichess-org/chess-openings a.tsv to e.tsv
// (CC0-1.0). Each line's moves are replayed with chess.js; the key is the FEN
// without the move counters. Run with network access: npm run openings.
// The output is committed, so a normal build needs no network.
//
// Output: { "source": ..., "names": [[eco, name], ...], "pos": { key: index } }
// Positions that end a named line get that line's name. Positions passed
// through on the way, without a name of their own, get the name of the
// nearest named position before them on the line (or, if there is none, of
// the shortest line through them).
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Chess } from 'chess.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const BASE = 'https://raw.githubusercontent.com/lichess-org/chess-openings/master/';
const key = (fen) => fen.split(' ').slice(0, 4).join(' ');

const rows = [];
for (const f of ['a', 'b', 'c', 'd', 'e']) {
  const res = await fetch(BASE + f + '.tsv');
  if (!res.ok) throw new Error(`${f}.tsv: HTTP ${res.status}`);
  const lines = (await res.text()).split('\n').filter((l) => l.trim());
  const head = lines.shift().split('\t');
  const [ie, in_, ip] = ['eco', 'name', 'pgn'].map((h) => head.indexOf(h));
  for (const l of lines) {
    const c = l.split('\t');
    rows.push({ eco: c[ie], name: c[in_], pgn: c[ip] });
  }
}

const names = [];
const exact = new Map();
const lines = rows.map((r) => {
  const idx = names.push([r.eco, r.name]) - 1;
  const chess = new Chess();
  const sans = r.pgn.replace(/\d+\.(\.\.)?/g, ' ').split(/\s+/).filter(Boolean);
  const keys = sans.map((san) => {
    chess.move(san);
    return key(chess.fen());
  });
  if (!exact.has(keys[keys.length - 1])) exact.set(keys[keys.length - 1], idx);
  return { idx, keys };
});
// Second pass: name the positions passed through.
const passed = new Map(); // key -> { idx, rank } (rank 0: named ancestor, else line length)
for (const { idx, keys } of lines) {
  let ancestor = -1;
  keys.slice(0, -1).forEach((k) => {
    if (exact.has(k)) {
      ancestor = exact.get(k);
      return;
    }
    const cand = ancestor >= 0 ? { idx: ancestor, rank: 0 } : { idx, rank: keys.length };
    const p = passed.get(k);
    if (!p || cand.rank < p.rank) passed.set(k, cand);
  });
}

// Keep only names that are used, and renumber.
const pos = {};
const used = new Map();
const out = [];
const ref = (i) => {
  if (!used.has(i)) used.set(i, out.push(names[i]) - 1);
  return used.get(i);
};
const keys = new Set([...exact.keys(), ...passed.keys()]);
for (const k of [...keys].sort()) pos[k] = ref(exact.has(k) ? exact.get(k) : passed.get(k).idx);

const json = JSON.stringify({ source: 'lichess-org/chess-openings (CC0-1.0)', names: out, pos });
writeFileSync(join(root, 'public', 'openings.json'), json);
console.log(`openings.json: ${rows.length} lines, ${Object.keys(pos).length} positions, ${out.length} names, ${json.length} bytes`);
