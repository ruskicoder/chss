// Maia-3 input preparation and output decoding.
//
// Ported from CSSLab/maia-platform-frontend, src/lib/engine/tensor.ts
// (boardToMaia3Tokens, mirrorFEN, mirrorMove, the legal-move mask and the
// recent-inputs cache) and src/lib/engine/maia.ts (processOutputsMaia3,
// maia3ValueSoftmax), from chess.ts to chess.js 1.4.0.
// Original: Copyright (C) CSSLab, licensed under the GNU General Public
// License v3.0. This port is part of CHSS and is under the same licence.
//
// The move tables in ./data (all_moves_maia3.json, all_moves_maia3_reversed.json)
// are copied unchanged from the same repository's src/lib/engine/data.

import { Chess } from 'chess.js';
import type { HumanMove, HumanPolicy } from './human';
import allMovesMaia3Dict from './data/all_moves_maia3.json' with { type: 'json' };
import allMovesMaia3ReversedDict from './data/all_moves_maia3_reversed.json' with { type: 'json' };

/** UCI move (from White's side, promotions to rank 8 only) to policy index. */
export const allMovesMaia3 = allMovesMaia3Dict as Record<string, number>;
/** Policy index to UCI move. */
export const allMovesMaia3Reversed = allMovesMaia3ReversedDict as Record<string, string>;

/** Size of the policy output (64 x 64 from-to pairs plus 256 promotions). */
export const MAIA3_MOVE_COUNT = Object.keys(allMovesMaia3).length;

/**
 * The ratings Maia's own site asks Maia-3 for: MAIA_MIN_RATING and
 * MAIA_MAX_RATING in Maia's src/constants/analysis.ts, and "any rating level
 * on the Lichess.org rating scale, from 600 to 2600" on its About page.
 */
export const MAIA3_MIN_ELO = 600;
export const MAIA3_MAX_ELO = 2600;

export function clampMaiaElo(elo: number): number {
  if (!Number.isFinite(elo)) return MAIA3_MIN_ELO;
  return Math.min(MAIA3_MAX_ELO, Math.max(MAIA3_MIN_ELO, elo));
}

/** Mirrors a square vertically: the file stays, the rank flips (e2 -> e7). */
export function mirrorSquare(square: string): string {
  return square.charAt(0) + String(9 - parseInt(square.charAt(1), 10));
}

/** Mirrors a UCI move vertically, keeping any promotion piece (e2e4 -> e7e5). */
export function mirrorMove(moveUci: string): string {
  const promotion = moveUci.length > 4 ? moveUci.substring(4) : '';
  return mirrorSquare(moveUci.substring(0, 2)) + mirrorSquare(moveUci.substring(2, 4)) + promotion;
}

function swapColorsInRank(rank: string): string {
  let out = '';
  for (const ch of rank) {
    if (ch >= 'A' && ch <= 'Z') out += ch.toLowerCase();
    else if (ch >= 'a' && ch <= 'z') out += ch.toUpperCase();
    else out += ch;
  }
  return out;
}

function swapCastlingRights(castling: string): string {
  if (castling === '-') return '-';
  let out = '';
  if (castling.includes('k')) out += 'K';
  if (castling.includes('q')) out += 'Q';
  if (castling.includes('K')) out += 'k';
  if (castling.includes('Q')) out += 'q';
  return out === '' ? '-' : out;
}

/**
 * Mirrors a FEN vertically and swaps the piece colours, so the side to move
 * changes colour. Castling rights and the en passant square follow.
 */
export function mirrorFEN(fen: string): string {
  const [position, activeColor, castling, enPassant, halfmove, fullmove] = fen.split(' ');
  const mirroredPosition = position.split('/').reverse().map(swapColorsInRank).join('/');
  const mirroredColor = activeColor === 'w' ? 'b' : 'w';
  const mirroredEnPassant = enPassant && enPassant !== '-' ? mirrorSquare(enPassant) : '-';
  return `${mirroredPosition} ${mirroredColor} ${swapCastlingRights(castling ?? '-')} ${mirroredEnPassant} ${halfmove ?? '0'} ${fullmove ?? '1'}`;
}

const PIECE_TYPES = ['P', 'N', 'B', 'R', 'Q', 'K', 'p', 'n', 'b', 'r', 'q', 'k'];

/**
 * The board as Maia-3 reads it: 64 squares (a1 = 0, b1 = 1, ..., h8 = 63)
 * times 12 piece channels (white P N B R Q K, then black p n b r q k),
 * flattened. Only the piece placement field of the FEN is read: the caller
 * mirrors the FEN first when Black is to move.
 */
export function boardToMaia3Tokens(fen: string): Float32Array {
  const tensor = new Float32Array(64 * 12);
  const rows = fen.split(' ')[0].split('/');
  for (let rank = 0; rank < 8; rank++) {
    const row = 7 - rank;
    let file = 0;
    for (const ch of rows[rank] ?? '') {
      const empty = parseInt(ch, 10);
      if (Number.isNaN(empty)) {
        const pieceIdx = PIECE_TYPES.indexOf(ch);
        if (pieceIdx >= 0) tensor[(row * 8 + file) * 12 + pieceIdx] = 1.0;
        file += 1;
      } else {
        file += empty;
      }
    }
  }
  return tensor;
}

export interface Maia3Inputs {
  /** 64 x 12 tokens of the board seen from the side to move (as White). */
  boardTokens: Float32Array;
  /** 1.0 at the policy index of every legal move (mirrored when Black is to move). */
  legalMoves: Float32Array;
  /** Policy indices of the legal moves, ascending. */
  legalIndices: number[];
  /** True when Black is to move and the board was mirrored. */
  mirrored: boolean;
}

function computeMaia3Inputs(fen: string): Maia3Inputs {
  // Throws on an invalid FEN.
  let board = new Chess(fen);
  const turn = fen.trim().split(/\s+/)[1];
  let mirrored = false;
  if (turn === 'b') {
    board = new Chess(mirrorFEN(board.fen()), { skipValidation: true });
    mirrored = true;
  } else if (turn !== 'w') {
    throw new Error(`Invalid FEN: ${fen}`);
  }

  const boardTokens = boardToMaia3Tokens(board.fen());
  const legalMoves = new Float32Array(MAIA3_MOVE_COUNT);
  const legalIndices: number[] = [];
  for (const move of board.moves({ verbose: true })) {
    const index = allMovesMaia3[move.from + move.to + (move.promotion ?? '')];
    if (index !== undefined && legalMoves[index] === 0) {
      legalMoves[index] = 1.0;
      legalIndices.push(index);
    }
  }
  legalIndices.sort((a, b) => a - b);
  return { boardTokens, legalMoves, legalIndices, mirrored };
}

/**
 * The last few positions' inputs are kept, since the bot and the human-move
 * arrow often ask for the same position. Callers must not modify them.
 */
const recentMaia3Inputs = new Map<string, Maia3Inputs>();
const RECENT_LIMIT = 8;

export function preprocessMaia3(fen: string): Maia3Inputs {
  const recent = recentMaia3Inputs.get(fen);
  if (recent) return recent;
  const inputs = computeMaia3Inputs(fen);
  recentMaia3Inputs.set(fen, inputs);
  if (recentMaia3Inputs.size > RECENT_LIMIT) {
    recentMaia3Inputs.delete(recentMaia3Inputs.keys().next().value as string);
  }
  return inputs;
}

/** Softmax over [loss, draw, win] value logits, for the side to move. */
export function maia3ValueSoftmax(logits: ArrayLike<number>): [number, number, number] {
  const m = Math.max(logits[0], logits[1], logits[2]);
  const e0 = Math.exp(logits[0] - m);
  const e1 = Math.exp(logits[1] - m);
  const e2 = Math.exp(logits[2] - m);
  const sum = e0 + e1 + e2;
  return [e0 / sum, e1 / sum, e2 / sum];
}

/**
 * Turns the model's outputs for one position into the HumanPolicy: illegal
 * moves masked, softmax over the legal ones, moves un-mirrored to the real
 * side to move's view and sorted by probability (ties by UCI, so the order
 * is stable).
 */
export function decodeMaia3(
  inputs: Pick<Maia3Inputs, 'legalIndices' | 'mirrored'>,
  logitsMove: ArrayLike<number>,
  logitsValue: ArrayLike<number>,
): HumanPolicy {
  const { legalIndices, mirrored } = inputs;
  const moves: HumanMove[] = [];
  if (legalIndices.length > 0) {
    let maxLogit = -Infinity;
    for (const idx of legalIndices) maxLogit = Math.max(maxLogit, logitsMove[idx]);
    let sum = 0;
    const exps = legalIndices.map((idx) => {
      const e = Math.exp(logitsMove[idx] - maxLogit);
      sum += e;
      return e;
    });
    legalIndices.forEach((idx, i) => {
      const uci = allMovesMaia3Reversed[idx];
      moves.push({ uci: mirrored ? mirrorMove(uci) : uci, p: exps[i] / sum });
    });
    moves.sort((a, b) => b.p - a.p || (a.uci < b.uci ? -1 : a.uci > b.uci ? 1 : 0));
  }
  return { moves, wdl: maia3ValueSoftmax(logitsValue) };
}
