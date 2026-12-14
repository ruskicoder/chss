// Detection cost per move, on positions from deterministic pseudo-random games with
// 8-ply lines (captures and checks first, as an engine line tends to have). The work runs
// in idle time (src/patterns/namer.ts), so this is about not hogging the main thread.
import { Chess } from 'chess.js';
import { describe, expect, it } from 'vitest';
import { nameMove } from '../src/patterns/library';

function rng(seed: number) {
  return () => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return seed / 0x7fffffff;
  };
}

function samples(games: number, plies: number): { fen: string; uci: string; pv: string[] }[] {
  const rand = rng(7);
  const out: { fen: string; uci: string; pv: string[] }[] = [];
  const pick = (c: Chess) => {
    const moves = c.moves({ verbose: true });
    const sharp = moves.filter((m) => m.captured || m.san.includes('+'));
    const pool = sharp.length && rand() < 0.7 ? sharp : moves;
    return pool[Math.floor(rand() * pool.length)];
  };
  for (let g = 0; g < games; g++) {
    const c = new Chess();
    for (let p = 0; p < plies && !c.isGameOver(); p++) {
      const fen = c.fen();
      const m = pick(c);
      const line = new Chess(fen);
      line.move(m);
      const pv: string[] = [];
      for (let k = 0; k < 8 && !line.isGameOver(); k++) {
        const r = pick(line);
        line.move(r);
        pv.push(r.from + r.to + (r.promotion ?? ''));
      }
      out.push({ fen, uci: m.from + m.to + (m.promotion ?? ''), pv });
      c.move(m);
    }
  }
  return out;
}

describe('detection timing', () => {
  it('names a move in a few milliseconds on average', { timeout: 30_000 }, () => {
    const list = samples(10, 50);
    for (const s of list.slice(0, 50)) nameMove({ ...s, sound: true }, null); // warm up
    const times: number[] = [];
    for (const s of list) {
      const t0 = performance.now();
      nameMove({ ...s, sound: true }, null);
      times.push(performance.now() - t0);
    }
    times.sort((a, b) => a - b);
    const avg = times.reduce((a, b) => a + b, 0) / times.length;
    const p95 = times[Math.floor(times.length * 0.95)];
    const max = times[times.length - 1];
    console.log(`[timing] ${times.length} moves: avg ${avg.toFixed(2)} ms, p95 ${p95.toFixed(2)} ms, max ${max.toFixed(2)} ms`);
    expect(avg).toBeLessThan(5);
    expect(p95).toBeLessThan(15);
  });
});
