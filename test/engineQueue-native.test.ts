import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The Android app's two engines, with the native plugin replaced by fake engines.
const engines: Record<string, FakeEngine[]> = { main: [], eval: [] };
let twoEngines = true;

class FakeEngine {
  onmessage: ((e: MessageEvent) => void) | null = null;
  onerror: ((e: ErrorEvent) => void) | null = null;
  sent: string[] = [];
  /** Ignores `stop` and never ends a search (a hung engine). */
  hung = false;
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(readonly opts: { threads?: number; hash?: number }) {}

  private say(line: string): void {
    queueMicrotask(() => this.onmessage?.({ data: line } as MessageEvent));
  }

  private finish(): void {
    if (!this.timer) return;
    clearTimeout(this.timer);
    this.timer = null;
    this.say('info depth 12 seldepth 12 multipv 1 score cp 20 nodes 1000 nps 10000 time 100 pv e2e4');
    this.say('bestmove e2e4');
  }

  postMessage(cmd: string): void {
    this.sent.push(cmd);
    if (cmd === 'uci') this.say('uciok');
    else if (cmd === 'isready') this.say('readyok');
    else if (cmd === 'stop') {
      if (!this.hung) this.finish();
    } else if (cmd.startsWith('go')) this.timer = setTimeout(() => this.finish(), cmd === 'go infinite' || this.hung ? 1e9 : 500);
  }

  terminate(): void {}

  /** The process of this engine ended. */
  die(): void {
    this.onerror?.({ message: 'the process ended' } as ErrorEvent);
  }

  gos(): string[] {
    return this.sent.filter((c) => c.startsWith('go'));
  }
}

// The web build (and the tests) alias ./native to native-web.ts (vite.config.mts).
vi.mock('../src/engine/native-web', () => ({
  NATIVE_ENGINES: true,
  nativeStockfishInfo: () =>
    Promise.resolve({
      twoEngines,
      bigCores: 6,
      totalMemoryMb: 12000,
      lowRam: false,
      threads: { single: 4, main: 3, eval: 2 },
      hash: { main: 64, eval: 32 },
    }),
  nativeStockfishWorker: (engine: 'main' | 'eval', opts: { threads?: number; hash?: number }) => {
    const e = new FakeEngine(opts);
    engines[engine].push(e);
    return e;
  },
}));

const { EngineQueue } = await import('../src/engine/stockfish');

beforeEach(() => {
  vi.useFakeTimers();
  engines.main = [];
  engines.eval = [];
  twoEngines = true;
});

afterEach(() => vi.useRealTimers());

async function started() {
  const q = new EngineQueue('');
  const p = q.start();
  await vi.advanceTimersByTimeAsync(0);
  await p;
  await vi.advanceTimersByTimeAsync(0);
  return q;
}

describe('EngineQueue with two native engines', () => {
  it('splits the threads and runs the bot beside the evaluations', async () => {
    const q = await started();
    expect(q.twoEngines).toBe(true);
    expect(engines.main[0].opts).toEqual({ threads: 3, hash: 64 });
    expect(engines.eval[0].opts).toEqual({ threads: 2, hash: 32 });
    q.analyse('fen-analysis', 3, () => {});
    const label = q.search('label', { fen: 'fen-label', go: 'go depth 14' });
    const bot = q.search('bot', { fen: 'fen-bot', go: 'go movetime 500' });
    await vi.advanceTimersByTimeAsync(0);
    // The bot's search starts at once on its own engine; the label stops the analysis on the other.
    expect(engines.main[0].gos()).toEqual(['go movetime 500']);
    expect(engines.eval[0].sent).toContain('stop');
    await vi.advanceTimersByTimeAsync(500);
    await Promise.all([bot, label]);
    expect(engines.eval[0].gos()).toEqual(['go infinite', 'go depth 14', 'go infinite']);
  });

  it('runs evaluations on the bot engine when the evaluation engine ends, and starts it again', async () => {
    const q = await started();
    const label = q.search('label', { fen: 'fen-label', go: 'go depth 14' });
    await vi.advanceTimersByTimeAsync(0);
    expect(engines.eval[0].gos()).toEqual(['go depth 14']);
    engines.eval[0].die();
    await vi.advanceTimersByTimeAsync(0);
    // The label goes to the bot's engine while the evaluation engine starts again.
    expect(engines.main[0].gos()).toEqual(['go depth 14']);
    expect(engines.eval).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(500);
    await label;
    expect(q.twoEngines).toBe(true);
  });

  it('restarts a hung evaluation engine and fails its search, while the bot plays on', async () => {
    const q = await started();
    engines.eval[0].hung = true;
    let err: unknown = null;
    void q.search('label', { fen: 'fen-label', go: 'go depth 14 movetime 1000' }).catch((e) => (err = e));
    await vi.advanceTimersByTimeAsync(0);
    const bot = q.search('bot', { fen: 'fen-bot', go: 'go movetime 500' });
    await vi.advanceTimersByTimeAsync(500);
    expect((await bot).best).toBe('e2e4');
    // Cap 1000 + margin 1000: stop; no bestmove within 4000: restart.
    await vi.advanceTimersByTimeAsync(1500);
    expect(engines.eval[0].sent.at(-1)).toBe('stop');
    await vi.advanceTimersByTimeAsync(4000);
    expect((err as Error)?.name).toBe('EngineStuckError');
    expect(engines.eval).toHaveLength(2);
    expect(q.twoEngines).toBe(true);
  });

  it('uses one engine where the phone has no room for two', async () => {
    twoEngines = false;
    const q = await started();
    expect(q.twoEngines).toBe(false);
    expect(engines.eval).toHaveLength(0);
    expect(engines.main[0].opts).toEqual({});
  });
});
