import { describe, expect, it } from 'vitest';
import { Chess, SQUARES } from 'chess.js';
import { legalDests } from '../src/ui/board';

/** The destinations by the public chess.js API, as the board computed them before. */
function slowDests(fen: string): Map<string, string[]> {
  const c = new Chess(fen);
  const out = new Map<string, string[]>();
  for (const sq of SQUARES) {
    const ms = c.moves({ square: sq, verbose: true });
    if (ms.length) out.set(sq, [...new Set(ms.map((m) => m.to))].sort());
  }
  return out;
}

const sorted = (d: Map<string, string[]>) => new Map([...d].map(([k, v]) => [k, [...v].sort()]));

const POSITIONS = {
  start: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
  middlegame: 'r1bq1rk1/pp2bppp/2n1pn2/3p4/2PP4/2N1PN2/PP2BPPP/R2QKB1R w KQ - 2 9',
  castling: 'r3k2r/pppqbppp/2np1n2/4p3/4P3/2NP1N2/PPPQBPPP/R3K2R b KQkq - 4 9',
  enPassant: 'rnbqkbnr/ppp1p1pp/8/3pPp2/8/8/PPPP1PPP/RNBQKBNR w KQkq f6 0 3',
  promotion: '8/1P3k2/8/8/8/8/5Kp1/8 b - - 0 1',
  promotionCapture: 'r3k3/1P6/8/8/8/8/8/4K3 w q - 0 1',
  check: 'rnb1kbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR w KQkq - 1 3',
  pinned: '4k3/4r3/8/8/8/8/4N3/4K3 w - - 0 1',
  stalemate: '7k/5Q2/6K1/8/8/8/8/8 b - - 0 1',
};

describe('legalDests', () => {
  for (const [name, fen] of Object.entries(POSITIONS)) {
    it(`matches the public chess.js moves: ${name}`, () => {
      expect(sorted(legalDests(fen))).toEqual(slowDests(fen));
    });
  }

  it('castles the king to its castling square', () => {
    const d = legalDests(POSITIONS.castling);
    expect(d.get('e8')).toEqual(expect.arrayContaining(['c8', 'g8']));
  });

  it('lists a promotion square once', () => {
    expect(legalDests(POSITIONS.promotion).get('g2')).toEqual(['g1']);
  });

  it('gives each call its own copy of a cached position', () => {
    const a = legalDests(POSITIONS.start);
    a.get('e2')!.push('e5');
    a.delete('g1');
    const b = legalDests(POSITIONS.start);
    expect(b.get('e2')!.sort()).toEqual(['e3', 'e4']);
    expect(b.get('g1')!.sort()).toEqual(['f3', 'h3']);
  });

  it('returns no moves for a broken FEN', () => {
    expect(legalDests('not a fen').size).toBe(0);
  });
});
