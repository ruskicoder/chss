import { describe, expect, it } from 'vitest';
import { classify, feedbackText, forcedLoss, labelCounts, sacrifice, sacrificedMaterial, staticLoss, winChance, type ClassifyInput } from '../src/game/coach';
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

  it('Brilliant: best or excellent, sacrifice of 2+ points, W after >= 45, not already winning', () => {
    expect(c({ playedBest: true, sacrifice: 3, wBest: 70, wAfter: 70 })).toBe('brilliant');
    expect(c({ playedBest: false, sacrifice: 2, wBest: 70, wAfter: 68.5 })).toBe('brilliant'); // excellent, loss 1.5
    expect(c({ playedBest: true, sacrifice: 1, wBest: 70, wAfter: 70 })).toBe('best'); // too little material
    expect(c({ playedBest: true, sacrifice: 3, wBest: 44, wAfter: 44 })).toBe('best'); // losing after the move
    expect(c({ playedBest: true, sacrifice: 3, wBest: 47, wAfter: 47 })).toBe('brilliant'); // about -0.3 is not losing
    expect(c({ playedBest: false, sacrifice: 5, wBest: 70, wAfter: 67 })).toBe('good'); // loss 3, not excellent
  });

  it('Brilliant: a sacrifice that mates counts unless the mover was already winning without it', () => {
    expect(c({ playedBest: true, sacrifice: 9, wBest: 100, wAfter: 100, wAlt: 55, wSecond: 55 })).toBe('brilliant');
    expect(c({ playedBest: true, sacrifice: 9, wBest: 100, wAfter: 100, wAlt: 92, wSecond: 92 })).toBe('best'); // already winning
    expect(c({ playedBest: true, sacrifice: 3, wBest: 97, wAfter: 97 })).toBe('best'); // no other line known: W before 97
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

describe('sacrifice', () => {
  const italian = 'r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 2 3';
  it('finds a piece left en prise even when the engine line declines it', () => {
    // Bxf7+ with the line Kxf7 not played: the capture search still sees it.
    expect(staticLoss(italian, 'c4f7')).toEqual({ total: 2, ownPieces: 3 });
    expect(sacrifice(italian, 'c4f7', ['e8e7', 'f7b3'])).toBe(2);
  });
  it('gives 0 for trades, recaptures and pawn sacrifices', () => {
    // 4.Bxc6 dxc6 in the Ruy Lopez: bishop for knight.
    expect(sacrifice('r1bqkbnr/1ppp1ppp/p1n5/1B2p3/4P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 0 4', 'b5c6', ['d7c6'])).toBe(0);
    // 4...dxc6: the recapture.
    expect(sacrifice('r1bqkbnr/1ppp1ppp/p1B5/4p3/4P3/5N2/PPPP1PPP/RNBQK2R b KQkq - 0 4', 'd7c6', [])).toBe(0);
    // 2.d4 in the Scandinavian-like 1.e4 e5: a pawn left to be taken is not a piece sacrifice.
    expect(sacrifice('rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2', 'd2d4', ['e5d4'])).toBe(0);
    // The Danish 3.c3 dxc3 4.Bc4 cxb2: two pawns, still no piece.
    expect(sacrifice('rnbqkbnr/pppp1ppp/8/8/2B1P3/2p5/PP3PPP/RNBQK1NR b KQkq - 1 4', 'c3b2', [])).toBe(0);
  });
  it('does not count a loss every move shares (a forked rook)', () => {
    const fen = '4k3/8/8/8/8/8/2n5/R3K3 w - - 0 1';
    expect(forcedLoss(fen)).toEqual({ total: 5, ownPieces: 5 });
    expect(staticLoss(fen, 'e1d2')).toEqual({ total: 5, ownPieces: 5 });
    expect(sacrifice(fen, 'e1d2', ['c2a1'])).toBe(0);
  });
  it('measures against the best alternative, so winning back a piece is not a gain of the sacrifice', () => {
    // Lasker v Bauer 1889, 15.Bxh7+: Black has just taken the knight on h5. Qxh5 wins it back;
    // Bxh7+ Kxh7 Qxh5+ wins it back too but gives the bishop for a pawn.
    const fen = 'r4rk1/1b2bppp/ppq1p3/2ppB2n/5P2/1P1BP3/P1PPQ1PP/R4RK1 w - - 0 15';
    expect(staticLoss(fen, 'd3h7')).toEqual({ total: -1, ownPieces: 3 });
    expect(forcedLoss(fen)).toEqual({ total: -3, ownPieces: 0 });
    expect(sacrifice(fen, 'd3h7', ['h8h7'])).toBe(2);
  });
  it('does not count declining a free piece to play another move', () => {
    // Black's queen hangs on d5; a quiet move instead of Nxd5 gives up nothing of White's own.
    const fen = '4k3/8/8/3q4/8/2N5/8/4K3 w - - 0 1';
    expect(sacrifice(fen, 'e1f2', [])).toBe(0);
  });
  it('counts the exchange', () => {
    // Rxc6 bxc6 (rook for knight), the knight defended by the b7 pawn.
    const fen = '4k3/1p6/2n5/8/8/8/P7/2R1K3 w - - 0 1';
    expect(staticLoss(fen, 'c1c6')).toEqual({ total: 2, ownPieces: 5 });
    expect(sacrifice(fen, 'c1c6', [])).toBe(2);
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
