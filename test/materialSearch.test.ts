// The Coach's capture searches in a worker (materialSearch.ts): the move is
// labelled provisionally while they run, and finally once they answer.

import { describe, expect, it, vi } from 'vitest';
import type { Line } from '../src/engine/uci';
import { Coach, forcedLoss, staticLoss } from '../src/game/coach';
import { answerMaterial, WorkerMaterialSearch, type MaterialRequest } from '../src/game/materialSearch';
import { GameStore } from '../src/game/store';
import { CASES } from './fixtures/brilliant';
import recorded from './fixtures/brilliant-lines.json';

const LINES = recorded as Record<string, { before: Line[]; after: Line[] }>;

/** A Worker stand-in that answers with the worker's own code when flush() is called. */
function fakeWorker() {
  const queue: MaterialRequest[] = [];
  const w = {
    onmessage: null as ((e: MessageEvent) => void) | null,
    onerror: null as ((e: ErrorEvent) => void) | null,
    posted: 0,
    postMessage(req: MaterialRequest) {
      w.posted++;
      queue.push(req);
    },
    terminate() {},
    flush() {
      for (const req of queue.splice(0)) w.onmessage?.({ data: answerMaterial(req) } as MessageEvent);
    },
  };
  return w;
}

const tick = () => new Promise((r) => setTimeout(r, 0));

describe('WorkerMaterialSearch', () => {
  it('asks the worker once per position, answers from its cache, and calls back once per burst', async () => {
    const w = fakeWorker();
    const ready = vi.fn();
    const ms = new WorkerMaterialSearch(ready, () => w as unknown as Worker);
    const fen = 'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3';
    expect(ms.staticLoss(fen, 'f3e5')).toBeUndefined();
    expect(ms.staticLoss(fen, 'f3e5')).toBeUndefined();
    expect(ms.forcedLoss(fen)).toBeUndefined();
    expect(w.posted).toBe(2);
    w.flush();
    await tick();
    expect(ready).toHaveBeenCalledTimes(1);
    expect(ms.staticLoss(fen, 'f3e5')).toEqual(staticLoss(fen, 'f3e5'));
    expect(ms.forcedLoss(fen)).toEqual(forcedLoss(fen));
    // The same position with other move counters is the same search.
    expect(ms.forcedLoss(fen.replace(/ 2 3$/, ' 0 9'))).toEqual(forcedLoss(fen));
    expect(w.posted).toBe(2);
  });

  it('searches on the page when the worker fails', async () => {
    const w = fakeWorker();
    const ready = vi.fn();
    const ms = new WorkerMaterialSearch(ready, () => w as unknown as Worker);
    const fen = 'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3';
    expect(ms.forcedLoss(fen)).toBeUndefined();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    w.onerror?.({ message: 'boom' } as ErrorEvent);
    await tick();
    expect(ready).toHaveBeenCalled();
    expect(ms.forcedLoss(fen)).toEqual(forcedLoss(fen));
  });

  it('labels a Brilliant move provisionally while the searches run, then Brilliant', async () => {
    const c = CASES.find((x) => x.brilliant)!;
    const lines = LINES[c.fen + ' ' + c.uci];
    const w = fakeWorker();
    const store = new GameStore();
    store.mode = 'manual';
    store.load(c.fen);
    let coach: Coach;
    const ready = vi.fn(() => coach.update(null));
    coach = new Coach(store, async () => {}, () => {}, new WorkerMaterialSearch(ready, () => w as unknown as Worker));
    coach.record(c.fen, lines.before);
    const rec = store.play(c.uci)!;
    if (lines.after.length) coach.record(rec.fenAfter, lines.after);
    coach.update(null);
    expect(rec.label).toBeDefined();
    expect(rec.label).not.toBe('brilliant');
    expect(rec.provisional).toBe(true);
    // The static search answers first; the forced loss is asked for after it.
    for (let i = 0; i < 4 && rec.provisional; i++) {
      w.flush();
      await tick();
    }
    expect(ready).toHaveBeenCalled();
    expect(rec.provisional).toBe(false);
    expect(rec.label).toBe('brilliant');
  });
});
