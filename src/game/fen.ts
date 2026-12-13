// FEN helpers: null-move position for the threat search, the opening book key
// and the board editor's legality checks.

import { Chess, validateFen } from 'chess.js';

export const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

/**
 * The position with the other side to move and no en passant square, used to
 * find the opponent's threat. Returns null when the side to move is in check:
 * the swapped position would let the opponent capture the king.
 */
export function nullMoveFen(fen: string): string | null {
  const parts = fen.trim().split(/\s+/);
  if (parts.length < 4) return null;
  let chess: Chess;
  try {
    chess = new Chess(fen);
  } catch {
    return null;
  }
  if (chess.inCheck()) return null;
  parts[1] = parts[1] === 'w' ? 'b' : 'w';
  parts[3] = '-';
  return parts.join(' ');
}

/** Opening book key: the FEN without the halfmove clock and move number. */
export function bookKey(fen: string): string {
  return fen.trim().split(/\s+/).slice(0, 4).join(' ');
}

export function sideToMove(fen: string): 'w' | 'b' {
  return fen.split(/\s+/)[1] === 'b' ? 'b' : 'w';
}

type Grid = (string | null)[][]; // [rank 8..1][file a..h], FEN letters

function parseBoard(placement: string): Grid | null {
  const rows = placement.split('/');
  if (rows.length !== 8) return null;
  const grid: Grid = [];
  for (const row of rows) {
    const r: (string | null)[] = [];
    for (const ch of row) {
      if (/[1-8]/.test(ch)) for (let i = 0; i < +ch; i++) r.push(null);
      else if (/[pnbrqkPNBRQK]/.test(ch)) r.push(ch);
      else return null;
    }
    if (r.length !== 8) return null;
    grid.push(r);
  }
  return grid;
}

/**
 * Checks a position built in the board editor. Returns null when it is legal
 * enough to play from, otherwise a sentence that says what is wrong.
 */
export function editorProblem(fen: string): string | null {
  const parts = fen.trim().split(/\s+/);
  if (parts.length !== 6) return 'The FEN needs six fields separated by spaces.';
  const grid = parseBoard(parts[0]);
  if (!grid) return 'The piece placement is not valid.';
  const count = (p: string) => grid.flat().filter((x) => x === p).length;
  if (count('K') === 0) return 'White king is missing.';
  if (count('k') === 0) return 'Black king is missing.';
  if (count('K') > 1) return 'There is more than one white king.';
  if (count('k') > 1) return 'There is more than one black king.';
  if (grid[0].some((x) => x === 'P' || x === 'p') || grid[7].some((x) => x === 'P' || x === 'p'))
    return 'Pawns cannot stand on the first or last rank.';
  if (count('P') > 8) return 'White has more than 8 pawns.';
  if (count('p') > 8) return 'Black has more than 8 pawns.';
  const white = grid.flat().filter((x) => x && x === x.toUpperCase()).length;
  const black = grid.flat().filter((x) => x && x === x.toLowerCase()).length;
  if (white > 16) return 'White has more than 16 pieces.';
  if (black > 16) return 'Black has more than 16 pieces.';
  if (parts[1] !== 'w' && parts[1] !== 'b') return 'Side to move must be w or b.';
  const v = validateFen(fen);
  if (!v.ok) return (v.error ?? 'Invalid FEN.').replace(/^Invalid FEN: /, '').replace(/^./, (c) => c.toUpperCase()) + '.';
  let chess: Chess;
  try {
    chess = new Chess(fen);
  } catch (e) {
    return String((e as Error).message);
  }
  const toMove = parts[1] as 'w' | 'b';
  const other = toMove === 'w' ? 'b' : 'w';
  const kingSq = (c: 'w' | 'b') => chess.findPiece({ type: 'k', color: c })[0];
  const whiteInCheck = chess.isAttacked(kingSq('w'), 'b');
  const blackInCheck = chess.isAttacked(kingSq('b'), 'w');
  if (whiteInCheck && blackInCheck) return 'Both kings are in check.';
  if (chess.isAttacked(kingSq(other), toMove))
    return `The ${other === 'w' ? 'white' : 'black'} king is in check, but it is ${toMove === 'w' ? 'White' : 'Black'} to move.`;
  const castling = castlingProblem(grid, parts[2]);
  if (castling) return castling;
  return null;
}

function castlingProblem(grid: Grid, rights: string): string | null {
  if (rights === '-') return null;
  const at = (sq: string) => grid[8 - +sq[1]][sq.charCodeAt(0) - 97];
  const need: Record<string, [string, string, string]> = {
    K: ['e1', 'h1', 'White O-O'],
    Q: ['e1', 'a1', 'White O-O-O'],
    k: ['e8', 'h8', 'Black O-O'],
    q: ['e8', 'a8', 'Black O-O-O'],
  };
  for (const r of rights) {
    const n = need[r];
    if (!n) return 'Castling rights are not valid.';
    const king = r === r.toUpperCase() ? 'K' : 'k';
    const rook = r === r.toUpperCase() ? 'R' : 'r';
    if (at(n[0]) !== king || at(n[1]) !== rook) return `${n[2]} needs the king and rook on their starting squares.`;
  }
  return null;
}

/** Castling rights that the current piece placement allows. */
export function possibleCastling(placement: string): string {
  const grid = parseBoard(placement);
  if (!grid) return '';
  let out = '';
  for (const r of ['K', 'Q', 'k', 'q']) if (!castlingProblem(grid, r)) out += r;
  return out;
}

/** En passant target squares that make sense for the placement and side to move. */
export function possibleEnPassant(placement: string, toMove: 'w' | 'b'): string[] {
  const grid = parseBoard(placement);
  if (!grid) return [];
  const out: string[] = [];
  // White to move: a black pawn just moved from rank 7 to rank 5; target on rank 6.
  const [pawnRow, targetRow, fromRow, pawn] = toMove === 'w' ? [3, 2, 1, 'p'] : [4, 5, 6, 'P'];
  for (let f = 0; f < 8; f++) {
    if (grid[pawnRow][f] === pawn && grid[targetRow][f] === null && grid[fromRow][f] === null) {
      out.push(String.fromCharCode(97 + f) + (8 - targetRow));
    }
  }
  return out;
}
