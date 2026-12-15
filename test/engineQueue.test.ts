import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EngineQueue, EngineStuckError, searchCap } from '../src/engine/stockfish';

// A UCI engine in a fake Worker: `go depth N` and `go movetime M` end after
// `ms(go)` of fake time, `go infinite` and stuck searches only on `stop`.
class FakeEngine {
  static all: FakeEngine[] = [];
  /** How long a search takes; Infinity: only `stop` ends it. */
  static ms: (go: string) => number = () => 100;
  /** Ignore `stop` (a hung engine). */
  static deaf = false;
  onmessage: ((e: MessageEvent) => void) | null = null;
  onerror: ((e: ErrorEvent) => void) | null = null;
  sent: string[] = [];
  terminated = false;
  private search: { timer: ReturnType<typeof setTimeout> | null; depth: number } | null = null;

  constructor() {
    FakeEngine.all.push(this);
  }

  private say(line: string): void {
    queueMicrotask(() => this.onmessage?.({ data: line } as MessageEvent));
  }

  private finish(): void {
    if (!this.search) return;
    if (this.search.timer) clearTimeout(this.search.timer);
    const d = this.search.depth;
    this.search = null;
    this.say(`info depth ${d} seldepth ${d} multipv 1 score cp 20 nodes 1000 nps 10000 time 100 pv e2e4 e7e5`);
    this.say('bestmove e2e4 ponder e7e5');
  }

  postMessage(cmd: string): void {
    this.sent.push(cmd);
    if (cmd === 'uci') {
      this.say('option name UCI_Elo type spin default 1320 min 1320 max 3190');
      this.say('uciok');
    } else if (cmd === 'isready') this.say('readyok');
    else if (cmd === 'stop') {
      if (!FakeEngine.deaf) this.finish();
    } else if (cmd.startsWith('go')) {
      const ms = cmd === 'go infinite' ? Infinity : FakeEngine.ms(cmd);
      const depth = Number(/depth (\d+)/.exec(cmd)?.[1] ?? 10);
      this.search = { timer: null, depth };
      if (Number.isFinite(ms)) this.search.timer = setTimeout(() => this.finish(), ms);
    }
  }

  terminate(): void {
    this.terminated = true;
  }

  /** The `go` commands, with the position each was for. */
  gos(): string[] {
    const out: string[] = [];
    let pos = '';
    for (const c of this.sent) {
      if (c.startsWith('position fen ')) pos = c.slice(13, 20);
      if (c.startsWith('go')) out.push(`${pos} ${c}`);
    }
    return out;
  }
}

const FEN_A = 'aaaaaaa w - - 0 1';
const FEN_B = 'bbbbbbb w - - 0 1';
const FEN_C = 'ccccccc w - - 0 1';

beforeEach(() => {
  vi.useFakeTimers();
  FakeEngine.all = [];
  FakeEngine.ms = () => 100;
  FakeEngine.deaf = false;
  vi.stubGlobal('Worker', FakeEngine);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function started(): Promise<{ q: EngineQueue; sf: FakeEngine }> {
  const q = new EngineQueue('stockfish.js');
  const p = q.start();
  await vi.advanceTimersByTimeAsync(0);
  await p;
  return { q, sf: FakeEngine.all[0] };
}

describe('EngineQueue with one engine', () => {
  it('stops a running label search for a bot job, then runs the label again', async () => {
    FakeEngine.ms = (go) => (go.includes('depth 14') ? 60_000 : 200);
    const { q, sf } = await started();
    const order: string[] = [];
    const label = q.search('label', { fen: FEN_A, go: 'go depth 14', multiPv: 2 }).then(() => order.push('label'));
    await vi.advanceTimersByTimeAsync(50);
    const bot = q.search('bot', { fen: FEN_B, go: 'go movetime 200' }).then((r) => {
      order.push('bot');
      return r;
    });
    await vi.advanceTimersByTimeAsync(0);
    // `stop` went to the label search before the bot's `go`.
    expect(sf.sent.slice(sf.sent.indexOf('go depth 14'))).toContain('stop');
    expect(sf.sent.indexOf('stop')).toBeLessThan(sf.sent.indexOf('go movetime 200'));
    await vi.advanceTimersByTimeAsync(250);
    expect((await bot).best).toBe('e2e4');
    expect(order).toEqual(['bot']);
    // The label runs again after the bot's search.
    expect(sf.gos()).toEqual(['aaaaaaa go depth 14', 'bbbbbbb go movetime 200', 'aaaaaaa go depth 14']);
    await vi.advanceTimersByTimeAsync(60_000);
    await label;
    expect(order).toEqual(['bot', 'label']);
  });

  it('stops a threat search for a bot job too, and live analysis for anything', async () => {
    FakeEngine.ms = () => 1000;
    const { q, sf } = await started();
    q.analyse(FEN_C, 3, () => {});
    await vi.advanceTimersByTimeAsync(10);
    const threat = q.search('threat', { fen: FEN_A, go: 'go movetime 1000' });
    await vi.advanceTimersByTimeAsync(10);
    const bot = q.search('bot', { fen: FEN_B, go: 'go movetime 1000' });
    await vi.advanceTimersByTimeAsync(1010);
    await bot;
    await vi.advanceTimersByTimeAsync(1010);
    await threat;
    expect(sf.gos()).toEqual([
      'ccccccc go infinite',
      'aaaaaaa go movetime 1000',
      'bbbbbbb go movetime 1000',
      'aaaaaaa go movetime 1000',
      'ccccccc go infinite',
    ]);
  });

  it('runs a queued bot job before queued evaluations', async () => {
    const { q, sf } = await started();
    const done: string[] = [];
    void q.search('label', { fen: FEN_A, go: 'go depth 14' }).then(() => done.push('label A'));
    void q.search('label', { fen: FEN_C, go: 'go depth 14' }).then(() => done.push('label C'));
    void q.search('bot', { fen: FEN_B, go: 'go movetime 100' }).then(() => done.push('bot'));
    await vi.advanceTimersByTimeAsync(1000);
    expect(done).toEqual(['bot', 'label A', 'label C']);
    expect(sf.gos()[0]).toBe('aaaaaaa go depth 14');
  });
});

describe('EngineQueue watchdog', () => {
  it('reads the cap of a search from its movetime', () => {
    expect(searchCap('go depth 14 movetime 1000')).toBe(1000);
    expect(searchCap('go depth 10 movetime 1500 searchmoves e2e4 d2d4')).toBe(1500);
    expect(searchCap('go depth 14')).toBe(15_000);
  });

  it('stops a search that runs past its cap and keeps what it found', async () => {
    // An engine that ignores movetime: only `stop` ends its search.
    FakeEngine.ms = () => Infinity;
    const { q, sf } = await started();
    let result: unknown = null;
    void q.search('label', { fen: FEN_A, go: 'go depth 14 movetime 1000' }).then((r) => (result = r));
    await vi.advanceTimersByTimeAsync(1999);
    expect(sf.sent).not.toContain('stop');
    await vi.advanceTimersByTimeAsync(2);
    expect(sf.sent.at(-1)).toBe('stop');
    expect(result).toMatchObject({ best: 'e2e4', lines: [{ depth: 14 }] });
  });

  it('restarts an engine that does not answer stop and fails its search', async () => {
    FakeEngine.ms = () => Infinity;
    FakeEngine.deaf = true;
    const { q } = await started();
    const statuses: string[] = [];
    q.onStatus((st) => statuses.push(st));
    let err: unknown = null;
    void q.search('bot', { fen: FEN_B, go: 'go depth 20 movetime 1500' }).catch((e) => (err = e));
    await vi.advanceTimersByTimeAsync(2500 + 3999);
    expect(err).toBeNull();
    await vi.advanceTimersByTimeAsync(2);
    expect(err).toBeInstanceOf(EngineStuckError);
    expect((err as Error).message).toMatch(/restarted/);
    expect(FakeEngine.all).toHaveLength(2);
    expect(FakeEngine.all[0].terminated).toBe(true);
    // The new engine runs the next search.
    FakeEngine.deaf = false;
    FakeEngine.ms = () => 100;
    await vi.advanceTimersByTimeAsync(0);
    expect(statuses).toEqual(['starting', 'ready']);
    const r = await Promise.all([q.search('bot', { fen: FEN_C, go: 'go movetime 100' }), vi.advanceTimersByTimeAsync(200)]);
    expect(r[0].best).toBe('e2e4');
    expect(FakeEngine.all[1].gos()).toEqual(['ccccccc go movetime 100']);
  });

  it('restarts an engine whose live analysis does not stop, and runs the waiting search on the new one', async () => {
    FakeEngine.deaf = true;
    const { q, sf } = await started();
    q.analyse(FEN_C, 1, () => {});
    await vi.advanceTimersByTimeAsync(10);
    const label = q.search('label', { fen: FEN_A, go: 'go depth 14 movetime 1000' });
    await vi.advanceTimersByTimeAsync(10);
    expect(sf.sent.at(-1)).toBe('stop');
    FakeEngine.deaf = false;
    await vi.advanceTimersByTimeAsync(4000);
    expect(FakeEngine.all).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(200);
    expect((await label).best).toBe('e2e4');
    expect(FakeEngine.all[1].gos()).toEqual(['aaaaaaa go depth 14 movetime 1000', 'ccccccc go infinite']);
  });
});
