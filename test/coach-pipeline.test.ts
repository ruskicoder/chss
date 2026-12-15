import { describe, expect, it } from 'vitest';
import type { Line } from '../src/engine/uci';
import { Coach, labelGo } from '../src/game/coach';
import { bookKey, START_FEN } from '../src/game/fen';
import { GameStore } from '../src/game/store';

const line = (multipv: number, depth: number, cp: number, pv: string[]): Line => ({ multipv, depth, cp, pv });

function setup() {
  const store = new GameStore();
  store.mode = 'manual';
  const requests: string[] = [];
  const coach = new Coach(store, async (fen) => {
    requests.push(fen);
  });
  return { store, coach, requests };
}

describe('Coach pipeline', () => {
  it('labels the engine move Best and firms it up at depth 14', () => {
    const { store, coach } = setup();
    coach.record(START_FEN, [line(1, 20, 30, ['e2e4', 'e7e5']), line(2, 20, 25, ['d2d4'])]);
    const rec = store.play('e2e4')!;
    coach.record(rec.fenAfter, [line(1, 8, -28, ['e7e5'])]);
    coach.update(rec.fenAfter);
    expect(rec.label).toBe('best');
    expect(rec.provisional).toBe(true);
    coach.record(rec.fenAfter, [line(1, 16, -30, ['e7e5'])]);
    coach.update(rec.fenAfter);
    expect(rec.provisional).toBe(false);
    expect(rec.evalAfter).toMatchObject({ cp: 30, depth: 16 });
  });

  it('names the better move for a blunder', () => {
    const { store, coach } = setup();
    coach.record(START_FEN, [line(1, 20, 30, ['e2e4']), line(2, 20, 25, ['d2d4'])]);
    const rec = store.play('f2f3')!;
    coach.record(rec.fenAfter, [line(1, 20, 400, ['e7e5'])]);
    coach.update(null);
    expect(rec.label).toBe('blunder');
    expect(rec.bestBefore).toMatchObject({ uci: 'e2e4', san: 'e4', cp: 30 });
  });

  it('uses the opening book while every earlier move was Book', () => {
    const { store, coach } = setup();
    const e4 = store.play('e2e4')!;
    coach.book = { lookup: (fen) => (bookKey(fen) === bookKey(e4.fenAfter) ? { eco: 'B00', name: "King's Pawn Game" } : undefined) };
    coach.update(null);
    expect(e4.label).toBe('book');
    expect(e4.opening?.name).toBe("King's Pawn Game");
  });

  it('caps label searches in time', () => {
    expect(labelGo(14)).toBe('go depth 14 movetime 1000');
    expect(labelGo(16)).toBe('go depth 16 movetime 1500');
  });

  it('fixes a label at the depth a capped search reached', async () => {
    const store = new GameStore();
    store.mode = 'manual';
    const pending: (() => void)[] = [];
    let searched = 0;
    const coach = new Coach(
      store,
      () => new Promise<void>((resolve) => pending.push(resolve)),
      () => searched++,
    );
    // A late-game position: the searches stop at their time cap at depth 11.
    coach.record(START_FEN, [line(1, 11, 30, ['e2e4', 'e7e5']), line(2, 11, 25, ['d2d4'])]);
    const rec = store.play('e2e4')!;
    coach.record(rec.fenAfter, [line(1, 11, -28, ['e7e5'])]);
    coach.update(null);
    expect(rec.label).toBe('best');
    expect(rec.provisional).toBe(true);
    expect(pending).toHaveLength(2);
    for (const done of pending) done();
    await Promise.resolve();
    expect(searched).toBe(2);
    coach.update(null);
    expect(rec.provisional).toBe(false);
  });

  it('requests a search for positions it has no evaluation for', () => {
    const { store, coach, requests } = setup();
    const rec = store.play('e2e4')!;
    coach.update(rec.fenAfter);
    expect(requests).toEqual([START_FEN]);
    coach.update(rec.fenAfter);
    expect(requests).toHaveLength(1);
  });

  it('labels a mating move from the game result', () => {
    const { store, coach } = setup();
    store.load('6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1');
    coach.record(store.fen, [{ multipv: 1, depth: 20, mate: 1, pv: ['d1d8'] }, line(2, 20, 50, ['g2g3'])]);
    const rec = store.play('d1d8')!;
    coach.update(null);
    expect(rec.label).toBe('great');
    expect(rec.provisional).toBe(false);
  });
});
