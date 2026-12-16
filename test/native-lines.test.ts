// The Android plugin sends Stockfish output in batches ('stockfishLine' with
// lines[]); the fake Worker of src/engine/native.ts hands them on one by one.
import { describe, expect, it, vi } from 'vitest';

type Cb = (e: unknown) => void;
const listeners = new Map<string, Cb[]>();
let startSession = 7;
let resolveStart: (() => void) | null = null;
const plugin = {
  addListener: vi.fn(async (event: string, cb: Cb) => {
    listeners.set(event, [...(listeners.get(event) ?? []), cb]);
    return { remove: async () => listeners.set(event, (listeners.get(event) ?? []).filter((c) => c !== cb)) };
  }),
  stockfishStart: vi.fn(
    (o: { engine: string }) =>
      new Promise((res) => {
        resolveStart = () => res({ engine: o.engine, session: startSession, threads: 2, hash: 64, library: 'x', abi: 'arm64-v8a', net: 'n' });
      }),
  ),
  stockfishSend: vi.fn(async () => undefined),
  stockfishStop: vi.fn(async () => undefined),
};
vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => true },
  registerPlugin: () => plugin,
}));

const { nativeStockfishWorker, linesOf } = await import('../src/engine/native');

const fire = (e: unknown) => (listeners.get('stockfishLine') ?? []).forEach((cb) => cb(e));
const tick = () => new Promise((r) => setTimeout(r, 0));

describe('native Stockfish lines', () => {
  it('delivers batched lines in order, holds early ones until the session is known, drops other engines and sessions', async () => {
    const w = nativeStockfishWorker('eval');
    const got: string[] = [];
    w.onmessage = (e) => got.push(e.data as string);
    await tick();
    fire({ engine: 'eval', session: 7, lines: ['id name Stockfish', 'uciok'] });
    fire({ engine: 'eval', session: 6, lines: ['bestmove a2a3'] });
    resolveStart!();
    await tick();
    expect(got).toEqual(['id name Stockfish', 'uciok']);
    fire({ engine: 'main', session: 7, lines: ['info depth 1'] });
    fire({ engine: 'eval', session: 7, lines: ['info depth 1 score cp 20 pv e2e4', 'info depth 2 score cp 25 pv e2e4', 'bestmove e2e4'] });
    fire({ engine: 'eval', session: 7, line: 'readyok' });
    expect(got.slice(2)).toEqual(['info depth 1 score cp 20 pv e2e4', 'info depth 2 score cp 25 pv e2e4', 'bestmove e2e4', 'readyok']);
    w.terminate();
    fire({ engine: 'eval', session: 7, lines: ['info depth 3'] });
    expect(got).toHaveLength(6);
  });

  it('reads both event forms', () => {
    expect(linesOf({ session: 1, lines: ['a', 'b'] })).toEqual(['a', 'b']);
    expect(linesOf({ session: 1, line: 'a' })).toEqual(['a']);
    expect(linesOf({ session: 1 })).toEqual([]);
  });
});
