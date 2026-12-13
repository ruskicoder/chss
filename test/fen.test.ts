import { describe, expect, it } from 'vitest';
import { bookKey, editorProblem, nullMoveFen, possibleCastling, possibleEnPassant, START_FEN } from '../src/game/fen';

describe('nullMoveFen', () => {
  it('swaps the side to move', () => {
    expect(nullMoveFen(START_FEN)).toBe('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR b KQkq - 0 1');
  });
  it('clears the en passant square', () => {
    const fen = 'rnbqkbnr/ppp1p1pp/8/3pPp2/8/8/PPPP1PPP/RNBQKBNR w KQkq f6 0 3';
    expect(nullMoveFen(fen)).toBe('rnbqkbnr/ppp1p1pp/8/3pPp2/8/8/PPPP1PPP/RNBQKBNR b KQkq - 0 3');
  });
  it('is skipped when the side to move is in check', () => {
    // Black king on e8 in check from the queen on e2.
    expect(nullMoveFen('4k3/8/8/8/8/8/4Q3/4K3 b - - 0 1')).toBeNull();
  });
  it('returns null for an invalid FEN', () => {
    expect(nullMoveFen('garbage')).toBeNull();
  });
});

describe('bookKey', () => {
  it('drops the move counters', () => {
    expect(bookKey(START_FEN)).toBe('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq -');
  });
});

describe('editorProblem', () => {
  it('accepts legal positions', () => {
    expect(editorProblem(START_FEN)).toBeNull();
    expect(editorProblem('1K6/1P2k3/8/8/8/8/r7/3R4 w - - 0 1')).toBeNull();
  });
  it('names a missing king', () => {
    expect(editorProblem('8/8/8/8/8/8/8/4K3 w - - 0 1')).toBe('Black king is missing.');
    expect(editorProblem('4k3/8/8/8/8/8/8/8 w - - 0 1')).toBe('White king is missing.');
  });
  it('rejects pawns on the first or last rank', () => {
    expect(editorProblem('P3k3/8/8/8/8/8/8/4K3 w - - 0 1')).toMatch(/first or last rank/);
  });
  it('rejects both kings in check and the wrong side in check', () => {
    expect(editorProblem('r3k3/8/8/8/8/8/4R3/K7 w - - 0 1')).toBe('Both kings are in check.');
    expect(editorProblem('4k3/8/8/8/8/8/4R3/4K3 w - - 0 1')).toMatch(/black king is in check, but it is White to move/);
  });
  it('rejects castling rights without king and rook at home', () => {
    expect(editorProblem('4k3/8/8/8/8/8/8/4K3 w K - 0 1')).toMatch(/White O-O/);
    expect(possibleCastling('r3k2r/8/8/8/8/8/8/4K2R')).toBe('Kkq');
  });
  it('lists en passant squares', () => {
    expect(possibleEnPassant('4k3/8/8/3pP3/8/8/8/4K3', 'w')).toEqual(['d6']);
    expect(possibleEnPassant('4k3/8/8/8/3Pp3/8/8/4K3', 'b')).toEqual(['d3']);
  });
});
