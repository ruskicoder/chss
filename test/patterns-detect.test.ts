// Every detector: positions that must match and positions that must not. Each position was
// built for CHSS and is checked by chess.js (legal move, check, mate) when the test runs.
import { readFileSync } from 'node:fs';
import { Chess } from 'chess.js';
import { describe, expect, it } from 'vitest';
import { compilePatterns } from '../scripts/patterns-config.mts';
import { detectMove, detectPosition, isLucena, isPhilidor, matePatterns, type MoveInput } from '../src/patterns/detect';
import { parseGrid } from '../src/patterns/board';
import type { DetectorId, PatternData } from '../src/patterns/spec.mts';

const read = (f: string) => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const { data } = compilePatterns(read('patterns/openings-extra.txt'), read('patterns/motifs.json'));
/** Every detector on, so the off-by-default ones are tested too. */
const all: PatternData = { ...data, motifs: Object.fromEntries(Object.entries(data.motifs).map(([k, v]) => [k, { ...v, on: true }])) as PatternData['motifs'] };

const detect = (fen: string, uci: string, pv: string[] = [], sound = true) => detectMove({ fen, uci, pv, sound } satisfies MoveInput, all);
const has = (fen: string, uci: string, pv: string[], id: DetectorId, sound = true) => detect(fen, uci, pv, sound).includes(id);

/** Plays the move and the line and says whether the line is legal (a guard on the test data). */
function legal(fen: string, ucis: string[]): Chess {
  const c = new Chess(fen);
  for (const u of ucis) c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });
  return c;
}

describe('mate patterns', () => {
  const cases: [DetectorId, string, string, string[]][] = [
    ['smotheredMate', '6rk/6pp/8/6N1/8/8/8/6K1 w - - 0 1', 'g5f7', []],
    ['backRankMate', '6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1', 'a1a8', []],
    ['anastasiaMate', '8/4N1pk/8/R7/8/8/8/6K1 w - - 0 1', 'a5h5', []],
    ['arabianMate', '7k/1R6/5N2/8/8/8/8/6K1 w - - 0 1', 'b7h7', []],
    ['bodenMate', '2kr4/3n4/8/8/5B2/8/8/5BK1 w - - 0 1', 'f1a6', []],
    ['doubleBishopMate', '7k/7p/8/8/2B5/8/8/2B3K1 w - - 0 1', 'c1b2', []],
    ['dovetailMate', '7Q/3p4/2pk4/8/3P4/8/8/6K1 w - - 0 1', 'h8e5', []],
    ['epauletteMate', '3rkr2/8/8/8/8/1Q6/8/6K1 w - - 0 1', 'b3e6', []],
  ];
  for (const [id, fen, uci, pv] of cases) {
    it(`names ${id}`, () => {
      expect(legal(fen, [uci, ...pv]).isCheckmate()).toBe(true);
      const found = detect(fen, uci, pv).filter((d) => d.endsWith('Mate'));
      expect(found).toEqual([id]);
    });
  }
  it('names the mate at the end of the engine line (Philidor legacy: queen sacrifice, then smothered mate)', () => {
    const fen = 'r6k/6pp/7N/3Q4/8/8/8/6K1 w - - 0 1';
    expect(legal(fen, ['d5g8', 'a8g8', 'h6f7']).isCheckmate()).toBe(true);
    expect(detect(fen, 'd5g8', ['a8g8', 'h6f7'])).toEqual(['smotheredMate', 'queenSacrifice']);
    // Without the line there is no mate to name, and the queen is just given.
    expect(detect(fen, 'd5g8', [])).toEqual([]);
  });
  it('does not name a check that is not mate, or a mate without the pattern', () => {
    expect(detect('7k/6pp/8/6N1/8/8/8/6K1 w - - 0 1', 'g5f7')).toEqual([]); // Kg8 escapes
    expect(detect('6k1/5p1p/6p1/8/8/8/8/R5K1 w - - 0 1', 'a1a8')).toEqual([]); // luft on g7
    expect(detect('7k/1R6/8/8/8/8/8/6K1 w - - 0 1', 'b7h7')).toEqual([]); // no knight: Kxh7
    // A supported queen mate in front of the king is mate, but none of the named patterns.
    const qmate = '6k1/5p1p/5PpQ/8/8/8/8/6K1 w - - 0 1';
    expect(legal(qmate, ['h6g7']).isCheckmate()).toBe(true);
    expect(detect(qmate, 'h6g7')).toEqual([]);
    // A mate in the line beyond maxPlies is not named.
    const far = { ...all, motifs: { ...all.motifs, smotheredMate: { ...all.motifs.smotheredMate, maxPlies: 1 } } };
    expect(detectMove({ fen: 'r6k/6pp/7N/3Q4/8/8/8/6K1 w - - 0 1', uci: 'd5g8', pv: ['a8g8', 'h6f7'], sound: true }, far)).not.toContain('smotheredMate');
  });
  it('reads a mated position directly', () => {
    expect(matePatterns(parseGrid('6Rk/5ppp/8/8/8/8/8/6K1'), 'b')).toEqual([]); // adjacent rook: not back-rank
    expect(matePatterns(parseGrid('R5k1/5ppp/8/8/8/8/8/6K1'), 'b')).toEqual(['backRankMate']);
  });
});

describe('checks', () => {
  it('double check', () => {
    expect(detect('4k3/8/8/8/4N3/8/8/4R1K1 w - - 0 1', 'e4d6')).toEqual(['doubleCheck']);
  });
  it('discovered check, and not for a plain check', () => {
    expect(detect('4k3/8/8/8/4N3/8/8/4R1K1 w - - 0 1', 'e4c3')).toEqual(['discoveredCheck']);
    expect(detect('4k3/8/8/8/8/8/8/R5K1 w - - 0 1', 'a1e1')).toEqual([]);
  });
});

describe('material-winning motifs need the engine line', () => {
  it('fork: knight on king and rook, won on the next move', () => {
    const fen = 'r3k3/8/8/1N6/8/8/8/6K1 w - - 0 1';
    legal(fen, ['b5c7', 'e8d7', 'c7a8']);
    expect(has(fen, 'b5c7', ['e8d7', 'c7a8'], 'fork')).toBe(true);
    expect(has(fen, 'b5c7', [], 'fork')).toBe(false); // no line: not sure
    expect(has(fen, 'b5c7', ['e8d7', 'c7e6'], 'fork')).toBe(false); // the rook is not taken
  });
  it('fork: pawn on knight and bishop', () => {
    const fen = '4k3/8/2n1b3/8/3P4/8/8/4K3 w - - 0 1';
    legal(fen, ['d4d5', 'c6e5', 'd5e6']);
    expect(has(fen, 'd4d5', ['c6e5', 'd5e6'], 'fork')).toBe(true);
  });
  it('no fork on two pawns, or when the line loses the forking piece', () => {
    expect(has('4k3/8/2p1p3/8/3P4/8/8/4K3 w - - 0 1', 'd4d5', ['e6d5', 'e1e2'], 'fork')).toBe(false);
  });
  it('skewer: bishop through the king to the rook', () => {
    const fen = '6r1/8/8/3k4/8/8/8/3B3K w - - 0 1';
    legal(fen, ['d1b3', 'd5e5', 'b3g8']);
    expect(has(fen, 'd1b3', ['d5e5', 'b3g8'], 'skewer')).toBe(true);
    expect(has(fen, 'd1b3', ['d5e5', 'h1g1'], 'skewer')).toBe(false);
  });
  it('pin: the pinned knight is won', () => {
    const fen = '4k3/3n3p/8/8/8/8/8/3R1BK1 w - - 0 1';
    legal(fen, ['f1b5', 'h7h6', 'd1d7', 'e8f8']);
    expect(has(fen, 'f1b5', ['h7h6', 'd1d7', 'e8f8'], 'pin')).toBe(true);
    // The same pin, but the line wins nothing: not named.
    expect(has(fen, 'f1b5', ['h7h6', 'g1f2'], 'pin')).toBe(false);
  });
  it('discovered attack: knight check uncovers the bishop on the queen', () => {
    const fen = '8/4k3/5q2/8/3N4/8/1B6/6K1 w - - 0 1';
    legal(fen, ['d4c6', 'e7e8', 'b2f6']);
    const found = detect(fen, 'd4c6', ['e7e8', 'b2f6']);
    expect(found).toContain('discoveredAttack');
    expect(found).not.toContain('fork');
    expect(found).not.toContain('discoveredCheck');
    expect(has(fen, 'd4c6', ['e7e8', 'g1g2'], 'discoveredAttack')).toBe(false);
  });
  it('removing the defender', () => {
    const fen = '7k/6p1/5n2/3b2B1/8/8/8/3R2K1 w - - 0 1';
    legal(fen, ['g5f6', 'g7f6', 'd1d5']);
    expect(has(fen, 'g5f6', ['g7f6', 'd1d5'], 'removingDefender')).toBe(true);
    expect(has(fen, 'g5f6', ['g7f6', 'g1g2'], 'removingDefender')).toBe(false);
  });
});

describe('sacrifices', () => {
  it('Greek gift: Bxh7+ with the king on g8 and the bishop undefended', () => {
    const fen = '6k1/5ppp/8/8/8/3B1N2/8/3Q2K1 w - - 0 1';
    expect(has(fen, 'd3h7', ['g8h7'], 'greekGift')).toBe(true);
    expect(has(fen, 'd3h7', ['g8h7'], 'greekGift', false)).toBe(false); // a bad move is not a sacrifice
    // With the queen on h5 the bishop is defended: just a pawn grab.
    expect(has('6k1/5ppp/8/7Q/8/3B4/8/6K1 w - - 0 1', 'd3h7', ['g8h8'], 'greekGift')).toBe(false);
  });
  it('exchange sacrifice: rook for knight', () => {
    const fen = '6k1/1p6/2n5/8/8/8/8/2R3K1 w - - 0 1';
    expect(has(fen, 'c1c6', ['b7c6'], 'exchangeSacrifice')).toBe(true);
    expect(has(fen, 'c1c6', ['g8h8'], 'exchangeSacrifice')).toBe(false); // the knight is simply won
    expect(has(fen, 'c1c6', ['b7c6'], 'exchangeSacrifice', false)).toBe(false);
  });
  it('queen sacrifice needs the queen to be given for less', () => {
    // A queen trade is not a sacrifice.
    const fen = '3qk3/8/8/8/8/8/8/3QK3 w - - 0 1';
    expect(has(fen, 'd1d8', ['e8d8'], 'queenSacrifice')).toBe(false);
  });
});

describe('threats, endgames and mechanisms', () => {
  it('back-rank weakness: a move that threatens back-rank mate', () => {
    expect(has('6k1/5ppp/8/8/8/8/B7/R5K1 w - - 0 1', 'a2b1', [], 'backRankThreat')).toBe(true);
    expect(has('6k1/5p1p/6p1/8/8/8/B7/R5K1 w - - 0 1', 'a2b1', [], 'backRankThreat')).toBe(false); // luft
    // The threat existed before the move: not created by it.
    expect(has('6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1', 'g1f1', [], 'backRankThreat')).toBe(false);
  });
  it('Lucena position', () => {
    expect(isLucena(parseGrid('3K4/3P1k2/8/8/8/8/r7/4R3'))).toBe(true);
    expect(has('3K4/3P1k2/8/8/8/8/r7/7R w - - 0 1', 'h1e1', [], 'lucena')).toBe(true);
    expect(isLucena(parseGrid('K7/P4k2/8/8/8/8/r7/4R3'))).toBe(false); // rook's pawn
    expect(isLucena(parseGrid('3K4/3P4/4k3/8/8/8/r7/4R3'))).toBe(false); // king not cut off
  });
  it('Philidor position', () => {
    expect(isPhilidor(parseGrid('4k3/8/r7/4P3/4K3/8/8/1R6'))).toBe(true);
    expect(has('4k3/8/8/4P3/4K3/8/r7/1R6 b - - 0 1', 'a2a6', [], 'philidor')).toBe(true);
    expect(isPhilidor(parseGrid('4k3/8/r3P3/8/4K3/8/8/1R6'))).toBe(false); // pawn on the sixth
    expect(detectPosition('4k3/8/r7/4P3/4K3/8/8/1R6 b - - 0 1', all)).toEqual(['philidor']);
  });
  it('opposition in a pawn ending only', () => {
    expect(has('8/4k3/8/8/4K3/4P3/8/8 w - - 0 1', 'e4e5', [], 'opposition')).toBe(true);
    expect(has('8/4k3/8/8/4K3/4P3/8/8 w - - 0 1', 'e4d5', [], 'opposition')).toBe(false);
    expect(has('8/4k3/8/8/4K3/4P3/8/7N w - - 0 1', 'e4e5', [], 'opposition')).toBe(false); // a knight
  });
  it('en passant, underpromotion, promotion and castling', () => {
    expect(detect('4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 1', 'e5d6')).toEqual(['enPassant']);
    expect(detect('8/4P3/8/8/8/8/k7/4K3 w - - 0 1', 'e7e8n')).toEqual(['underPromotion']);
    expect(detect('8/4P3/8/8/8/8/k7/4K3 w - - 0 1', 'e7e8q')).toEqual(['promotion']);
    expect(detect('4k3/8/8/8/8/8/8/4K2R w K - 0 1', 'e1g1')).toEqual(['castling']);
  });
  it('detectors that are off do not run', () => {
    // promotion and castling are off in patterns/motifs.json.
    expect(detectMove({ fen: '8/4P3/8/8/8/8/k7/4K3 w - - 0 1', uci: 'e7e8q', pv: [], sound: true }, data)).toEqual([]);
    expect(detectMove({ fen: '4k3/8/8/8/8/8/8/4K2R w K - 0 1', uci: 'e1g1', pv: [], sound: true }, data)).toEqual([]);
  });
  it('an illegal move or line gives nothing', () => {
    expect(detect('4k3/8/8/8/8/8/8/4K3 w - - 0 1', 'e1e5')).toEqual([]);
    expect(has('r3k3/8/8/1N6/8/8/8/6K1 w - - 0 1', 'b5c7', ['a1a2', 'c7a8'], 'fork')).toBe(false);
  });
});
