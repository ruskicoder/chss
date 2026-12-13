// Engine smoke test: runs public/engine/stockfish-19-lite-single.js in Node
// over stdin/stdout and checks that it returns a bestmove for a few positions.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const engine = join(root, 'public', 'engine', 'stockfish-19-lite-single.js');
if (!existsSync(engine)) {
  console.error('Engine missing. Run: npm run copy-engine');
  process.exit(1);
}

const cases = [
  { name: 'start position', fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', go: 'go depth 20' },
  { name: 'mate in 1', fen: '6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1', go: 'go depth 10', expect: 'd1d8' },
  { name: 'endgame (Lucena)', fen: '1K1k4/1P6/8/8/8/8/r7/2R5 w - - 0 1', go: 'go depth 18' },
  { name: 'stalemate', fen: '7k/5Q2/6K1/8/8/8/8/8 b - - 0 1', go: 'go depth 5', expect: '(none)' },
];

const sf = spawn(process.execPath, [engine], { stdio: ['pipe', 'pipe', 'inherit'] });
let buf = '';
let waiter = null;
sf.stdout.on('data', (d) => {
  buf += d.toString();
  let i;
  while ((i = buf.indexOf('\n')) >= 0) {
    const line = buf.slice(0, i).trim();
    buf = buf.slice(i + 1);
    if (waiter) waiter(line);
  }
});
const send = (cmd) => sf.stdin.write(cmd + '\n');
const until = (re, onLine) =>
  new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('timeout waiting for ' + re)), 60000);
    waiter = (line) => {
      onLine?.(line);
      if (re.test(line)) {
        clearTimeout(t);
        waiter = null;
        resolve(line);
      }
    };
  });

let failed = 0;
try {
  send('uci');
  const id = [];
  await until(/^uciok/, (l) => l.startsWith('id name') && id.push(l));
  console.log(id[0] ?? 'id name ?');
  send('setoption name Hash value 16');
  send('isready');
  await until(/^readyok/);
  for (const c of cases) {
    send('ucinewgame');
    send('position fen ' + c.fen);
    const t0 = Date.now();
    let last = '';
    send(c.go);
    const line = await until(/^bestmove/, (l) => {
      if (l.startsWith('info depth') && l.includes(' pv ')) last = l;
    });
    const best = line.split(' ')[1];
    const ms = Date.now() - t0;
    const score = (last.match(/score (cp|mate) -?\d+/) || ['no score'])[0];
    const depth = (last.match(/depth (\d+)/) || [, '-'])[1];
    const ok = c.expect ? best === c.expect : /^[a-h][1-8][a-h][1-8][qrbn]?$/.test(best);
    if (!ok) failed++;
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${c.name}: bestmove ${best} (depth ${depth}, ${score}, ${ms} ms)`);
  }
} catch (e) {
  console.error(e.message);
  failed++;
}
send('quit');
sf.kill();
process.exit(failed ? 1 : 0);
