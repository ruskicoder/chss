import { describe, expect, it } from 'vitest';
import { classify, feedbackText, labelCounts, sacrificedMaterial, winChance, type ClassifyInput } from '../src/game/coach';
import type { MoveRecord } from '../src/game/store';

describe('winChance', () => {
  it('is 50 at equality and symmetric', () => {
    expect(winChance({ cp: 0 })).toBe(50);
    expect(winChance({ cp: 300 }) + winChance({ cp: -300 })).toBeCloseTo(100, 10);
  });
  it('matches the Lichess formula', () => {
    const w = (cp: number) => 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * cp)) - 1);
    for (const cp of [-1000, -250, -35, 30, 100, 500, 2000]) expect(winChance({ cp })).toBeCloseTo(w(cp), 10);
    expect(winChance({ cp: 100 })).toBeCloseTo(59.1, 1);
    expect(winChance({ cp: 300 })).toBeCloseTo(75.11, 1);
  });
  it('counts mate as 100 or 0', () => {
    expect(winChance({ mate: 3 })).toBe(100);
    expect(winChance({ mate: -1 })).toBe(0);
    expect(winChance({ mate: 0 })).toBe(0);
  });
});

const base: ClassifyInput = { inBook: false, playedBest: false, wBest: 60, wAfter: 60, sacrifice: 0 };
const c = (o: Partial<ClassifyInput>) => classify({ ...base, ...o });

describe('label table', () => {
  it('Book: position in book and every earlier move Book', () => {
    expect(c({ inBook: true, wAfter: 10 })).toBe('book');
  });

  it('Brilliant: best or excellent, sacrifice of 2+ points, W after >= 50, W before < 97', () => {
    expect(c({ playedBest: true, sacrifice: 3, wBest: 70, wAfter: 70 })).toBe('brilliant');
    expect(c({ playedBest: false, sacrifice: 2, wBest: 70, wAfter: 68.5 })).toBe('brilliant'); // excellent, loss 1.5
    expect(c({ playedBest: true, sacrifice: 1, wBest: 70, wAfter: 70 })).toBe('best'); // too little material
    expect(c({ playedBest: true, sacrifice: 3, wBest: 49, wAfter: 49 })).toBe('best'); // W after < 50
    expect(c({ playedBest: true, sacrifice: 3, wBest: 97, wAfter: 97 })).toBe('best'); // already winning
    expect(c({ playedBest: false, sacrifice: 5, wBest: 70, wAfter: 67 })).toBe('good'); // loss 3, not excellent
  });

  it('Great: played the best move and the second line is 10+ points worse', () => {
    expect(c({ playedBest: true, wBest: 60, wAfter: 60, wSecond: 50 })).toBe('great');
    expect(c({ playedBest: true, wBest: 60, wAfter: 60, wSecond: 50.5 })).toBe('best');
    expect(c({ playedBest: false, wBest: 60, wAfter: 59.9, wSecond: 30 })).toBe('best'); // not the engine move
  });

  it('Best: played the best move, or loss <= 0.5', () => {
    expect(c({ playedBest: true, wBest: 60, wAfter: 55 })).toBe('best');
    expect(c({ wBest: 60, wAfter: 59.5 })).toBe('best');
    expect(c({ wBest: 60, wAfter: 61 })).toBe('best'); // negative loss counts as 0
  });

  it("Miss: the opponent's previous move was a Mistake or Blunder and loss >= 10", () => {
    expect(c({ prevOpponent: 'blunder', wBest: 90, wAfter: 80 })).toBe('miss');
    expect(c({ prevOpponent: 'mistake', wBest: 90, wAfter: 60 })).toBe('miss');
    expect(c({ prevOpponent: 'inaccuracy', wBest: 90, wAfter: 80 })).toBe('mistake');
    expect(c({ prevOpponent: 'blunder', wBest: 90, wAfter: 81 })).toBe('inaccuracy'); // loss 9
  });

  it('Excellent / Good / Inaccuracy / Mistake / Blunder by loss', () => {
    expect(c({ wBest: 60, wAfter: 58.5 })).toBe('excellent'); // 1.5
    expect(c({ wBest: 60, wAfter: 58 })).toBe('good'); // 2
    expect(c({ wBest: 60, wAfter: 55.5 })).toBe('good'); // 4.5
    expect(c({ wBest: 60, wAfter: 55 })).toBe('inaccuracy'); // 5
    expect(c({ wBest: 60, wAfter: 50.5 })).toBe('inaccuracy'); // 9.5
    expect(c({ wBest: 60, wAfter: 50 })).toBe('mistake'); // 10
    expect(c({ wBest: 60, wAfter: 40.5 })).toBe('mistake'); // 19.5
    expect(c({ wBest: 60, wAfter: 40 })).toBe('blunder'); // 20
    expect(c({ wBest: 100, wAfter: 0 })).toBe('blunder');
  });
});

describe('sacrificedMaterial', () => {
  it('is 0 for a plain exchange', () => {
    // 1. e4 d5 2. exd5 Qxd5: White's capture is answered by a recapture.
    const fen = 'rnbqkbnr/ppp1pppp/8/3p4/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2';
    expect(sacrificedMaterial(fen, 'e4d5', ['d8d5', 'b1c3', 'd5a5'])).toBe(0);
  });
  it('counts a piece left en prise along the line', () => {
    // White plays Bxf7+; Black takes the bishop and the line does not win it back.
    const fen = 'r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 2 3';
    expect(sacrificedMaterial(fen, 'c4f7', ['e8f7', 'f3g5', 'f7g8', 'd2d3'])).toBe(2);
  });
});

describe('feedback', () => {
  const rec: MoveRecord = {
    uci: 'd1h5',
    san: 'Qh5',
    fenBefore: '',
    fenAfter: '',
    color: 'white',
    label: 'blunder',
    bestBefore: { uci: 'b1c3', san: 'Nc3', cp: 30 },
  };
  it('names the better move and its evaluation for bad moves', () => {
    expect(feedbackText(rec)).toEqual({ title: 'Qh5 is a blunder.', detail: 'Best was Nc3, +0.30.' });
  });
  it('names the opening for book moves', () => {
    expect(feedbackText({ ...rec, label: 'book', opening: { eco: 'C55', name: 'Italian Game: Two Knights Defense' } }).detail).toBe(
      'Italian Game: Two Knights Defense (C55).',
    );
  });
  it('counts labels per side', () => {
    const counts = labelCounts([rec, { ...rec, color: 'black', label: 'best' }, { ...rec }]);
    expect(counts).toEqual({ white: { blunder: 2 }, black: { best: 1 } });
  });
});
