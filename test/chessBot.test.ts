import { Chess } from 'chess.js';
import { describe, expect, it } from 'vitest';
import type { EngineQueue, SearchRequest } from '../src/engine/stockfish';
import type { Line } from '../src/engine/uci';
import { BotController, forcingPick, repertoireMove, scoreForcingCandidates, type ForcingPickOptions } from '../src/game/bot';
import { bookKey } from '../src/game/fen';
import { profileOf } from '../src/persona/personas';
import type { BotProfile } from '../src/persona/profile';

// chess's own numbers and repertoire, from bots/bots.json and bots/repertoire/chess.txt.
const chess = profileOf('chess');
const rules = chess.forcing!;
const CHESS_MARGIN = rules.margin;
const CHESS_MARGIN_FULL = rules.marginAfterBlunder;
const chessBookMove = (fen: string) => repertoireMove(chess.repertoire, fen);
const withRules = (o: Omit<ForcingPickOptions, 'rules'>): ForcingPickOptions => ({ rules, ...o });
const chessPick = (fen: string, lines: Line[], o: Omit<ForcingPickOptions, 'rules'>) => forcingPick(fen, lines, withRules(o));
const scoreChessCandidates = (fen: string, lines: Line[], o: Omit<ForcingPickOptions, 'rules'>) => scoreForcingCandidates(fen, lines, withRules(o));
const own = (full: boolean) => ({ full, seen: new Set<string>(), style: 'human' as const, rating: 1800, fallback: null });

const line = (multipv: number, uci: string, cp: number, rest: string[] = []): Line => ({ multipv, depth: 12, cp, pv: [uci, ...rest] });
const fenAfter = (sans: string) => {
  const c = new Chess();
  for (const s of sans.split(' ').filter(Boolean)) c.move(s);
  return c.fen();
};
const after = (fen: string, uci: string) => {
  const c = new Chess(fen);
  c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4) });
  return c.fen();
};

describe('chess repertoire', () => {
  it('opens 1.e4 and plays the Vienna Gambit against 1...e5', () => {
    expect(chessBookMove(fenAfter(''))).toBe('e2e4');
    expect(chessBookMove(fenAfter('e4 e5'))).toBe('b1c3');
    expect(chessBookMove(fenAfter('e4 e5 Nc3 Nf6'))).toBe('f2f4');
    expect(chessBookMove(fenAfter('e4 e5 Nc3 Nc6'))).toBe('f2f4');
  });
  it('plays the Fantasy Variation against the Caro-Kann', () => {
    expect(chessBookMove(fenAfter('e4 c6'))).toBe('d2d4');
    expect(chessBookMove(fenAfter('e4 c6 d4 d5'))).toBe('f2f3');
  });
  it('as Black plays the Stafford Gambit against 1.e4 and the Englund Gambit against 1.d4', () => {
    expect(chessBookMove(fenAfter('e4'))).toBe('e7e5');
    expect(chessBookMove(fenAfter('e4 e5 Nf3'))).toBe('g8f6');
    expect(chessBookMove(fenAfter('e4 e5 Nf3 Nf6 Nxe5'))).toBe('b8c6');
    expect(chessBookMove(fenAfter('d4'))).toBe('e7e5');
    expect(chessBookMove(fenAfter('d4 e5 dxe5'))).toBe('b8c6');
  });
  it('leaves the repertoire when the game does', () => {
    expect(chessBookMove(fenAfter('e4 e5 Nc3 Bc5'))).toBeNull();
    expect(chessBookMove(fenAfter('c4'))).toBeNull();
  });
  it('plays repertoire moves without asking the engine, and skips them at full strength', async () => {
    const calls: SearchRequest[] = [];
    const sf = {
      search: async (_k: string, req: SearchRequest) => {
        calls.push(req);
        return { best: 'd7d5', lines: [line(1, 'd7d5', 900)] };
      },
    } as unknown as EngineQueue;
    const bot = new BotController(sf, null);
    const fen = fenAfter('e4');
    expect((await bot.ownMove(fen, chess, own(false))).uci).toBe('e7e5');
    expect(calls).toHaveLength(0);
    expect((await bot.ownMove(fen, chess, own(true))).uci).toBe('d7d5');
    expect(calls[0]).toMatchObject({ go: 'go movetime 1500', multiPv: 5 });
    // Out of the repertoire: depth 12, the 5 best lines.
    await bot.ownMove(fenAfter('c4'), { ...chess, forcing: { ...rules, thinkMs: [0, 0] } }, own(false));
    expect(calls[1]).toMatchObject({ go: 'go depth 12', multiPv: 5 });
  });
});

describe('forcing-move scorer, with chess\'s numbers', () => {
  // Italian Game after 3...Nc6: Bxf7+ gives a bishop for a pawn with check.
  const italian = 'r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 2 3';
  const italianLines = [line(1, 'b1c3', 30), line(2, 'd2d3', 25), line(3, 'c4f7', -50, ['e8f7', 'f3g5'])];

  it('prefers a forcing move (check, capture, sacrifice) within 1.0 pawn of the best', () => {
    const cands = scoreChessCandidates(italian, italianLines, { margin: CHESS_MARGIN });
    const bxf7 = cands.find((c) => c.uci === 'c4f7')!;
    expect(bxf7.reasons).toEqual(expect.arrayContaining(['check +3', 'capture +2', 'sacrifice +3']));
    expect(chessPick(italian, italianLines, { margin: CHESS_MARGIN })).toBe('c4f7');
  });

  it('never plays a forcing move outside the margin', () => {
    const far = [line(1, 'b1c3', 30), line(2, 'c4f7', -120, ['e8f7'])];
    expect(chessPick(italian, far, { margin: CHESS_MARGIN })).toBe('b1c3');
  });

  it('narrows the margin to 0.3 pawn once the player has blundered', () => {
    expect(chessPick(italian, italianLines, { margin: CHESS_MARGIN_FULL })).toBe('b1c3');
  });

  it('gives a rook sacrifice +4, more than a minor piece sacrifice', () => {
    // Rxf6 gxf6 gives the exchange to open the king; Stockfish prefers the quiet Kf2.
    const fen = '6k1/5ppp/5n2/8/8/5R2/6PP/6K1 w - - 0 1';
    const lines = [line(1, 'g1f2', 0), line(2, 'f3f6', -50, ['g7f6'])];
    const cands = scoreChessCandidates(fen, lines, { margin: CHESS_MARGIN });
    expect(cands.find((c) => c.uci === 'f3f6')!.reasons).toContain('rook sacrifice +4');
    expect(chessPick(fen, lines, { margin: CHESS_MARGIN })).toBe('f3f6');
    // The bishop sacrifice in the Italian scores +3, not +4.
    const bxf7 = scoreChessCandidates(italian, italianLines, { margin: CHESS_MARGIN }).find((c) => c.uci === 'c4f7')!;
    expect(bxf7.reasons).toContain('sacrifice +3');
    expect(bxf7.reasons).not.toContain('rook sacrifice +4');
  });

  it('marks quiet retreats -2 and flank pawn storms toward a castled king +1', () => {
    // White king on g1; Black pushes the h-pawn or retreats the bishop.
    const fen = 'r1bqk2r/pppp1ppp/2n2n2/2b1p3/4P3/2NP1N2/PPP2PPP/R1BQ1RK1 b kq - 0 6';
    const lines = [line(1, 'c5b6', 20), line(2, 'h7h5', 0)];
    const cands = scoreChessCandidates(fen, lines, { margin: CHESS_MARGIN });
    expect(cands.find((c) => c.uci === 'c5b6')!.reasons).toContain('quiet retreat -2');
    expect(cands.find((c) => c.uci === 'h7h5')!.reasons).toContain('pawn storm +1');
    expect(chessPick(fen, lines, { margin: CHESS_MARGIN })).toBe('h7h5');
  });

  it('breaks ties in Stockfish order', () => {
    const fen = '4k3/8/8/8/8/8/8/4K2R w K - 0 1';
    expect(chessPick(fen, [line(1, 'e1d1', 500), line(2, 'e1f1', 500)], { margin: CHESS_MARGIN })).toBe('e1d1');
  });

  it('avoids repeating a position when not losing, but repeats when losing', () => {
    const fen = '3qk3/8/8/8/8/8/8/4K3 w - - 0 1';
    const seen = new Set([bookKey(after(fen, 'e1f2'))]);
    expect(chessPick(fen, [line(1, 'e1f2', 0), line(2, 'e1f1', -10)], { margin: CHESS_MARGIN, seen })).toBe('e1f1');
    expect(chessPick(fen, [line(1, 'e1f2', -900), line(2, 'e1f1', -905)], { margin: CHESS_MARGIN, seen })).toBe('e1f2');
  });

  it('prefers keeping pieces near the king to a simplifying trade when winning', () => {
    // White is a queen up. Nxd5 exd5 trades knights; Qe4 eyes h7 next to the king.
    const fen = '6k1/5pp1/4p2p/3n4/Q7/2N5/1P3PPP/6K1 w - - 0 1';
    const lines = [line(1, 'c3d5', 1000, ['e6d5']), line(2, 'a4e4', 950)];
    const cands = scoreChessCandidates(fen, lines, { margin: CHESS_MARGIN });
    expect(cands.find((c) => c.uci === 'c3d5')!.reasons).toContain('simplifying trade -2');
    expect(cands.find((c) => c.uci === 'a4e4')!.reasons).toContain('king zone +1');
    expect(chessPick(fen, lines, { margin: CHESS_MARGIN })).toBe('a4e4');
    // Not winning: the trade is not penalised and Stockfish's first choice stands.
    const level = [line(1, 'c3d5', 0, ['e6d5']), line(2, 'a4e4', -50)];
    expect(scoreChessCandidates(fen, level, { margin: CHESS_MARGIN })[0].reasons).not.toContain('simplifying trade -2');
  });
});

describe('forcing rules from config', () => {
  const italian = 'r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 2 3';
  const italianLines = [line(1, 'b1c3', 30), line(2, 'd2d3', 25), line(3, 'c4f7', -50, ['e8f7', 'f3g5'])];

  it('uses the weights from bots.json: a weight of 0 drops the reason, a negative one punishes it', () => {
    const calm = { ...rules, weights: { ...rules.weights, check: 0, capture: -5, sacrifice: 0 } };
    const bxf7 = scoreForcingCandidates(italian, italianLines, { margin: CHESS_MARGIN, rules: calm }).find((c) => c.uci === 'c4f7')!;
    expect(bxf7.reasons).toEqual(['capture -5']);
    expect(forcingPick(italian, italianLines, { margin: CHESS_MARGIN, rules: calm })).toBe('b1c3');
  });

  it('a bot with a repertoire but no forcing rules plays its book, then its usual style', async () => {
    const calls: SearchRequest[] = [];
    const sf = {
      search: async (_k: string, req: SearchRequest) => {
        calls.push(req);
        return { best: 'g1f3', lines: [line(1, 'g1f3', 20)] };
      },
    } as unknown as EngineQueue;
    const bot = new BotController(sf, null);
    const play: Pick<BotProfile, 'forcing' | 'repertoire'> = { forcing: null, repertoire: [[[], 'd4']] };
    const speed = { full: false, seen: new Set<string>(), style: 'god' as const, rating: 1500, fallback: null };
    expect((await bot.ownMove(fenAfter(''), play, speed)).uci).toBe('d2d4');
    expect(calls).toHaveLength(0);
    expect((await bot.ownMove(fenAfter('d4 d5'), play, speed)).uci).toBe('g1f3');
    expect(calls[0]).toMatchObject({ go: 'go movetime 1500', multiPv: 1 });
    // At full strength: no book, the God search.
    expect((await bot.ownMove(fenAfter(''), play, { ...speed, style: 'human', full: true })).uci).toBe('g1f3');
    expect(calls[1]).toMatchObject({ go: 'go movetime 1500', multiPv: 1 });
  });
});
