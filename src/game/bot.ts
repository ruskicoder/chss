// BotController: picks the bot's move for each style.
//
// | Style    | Engine                | Rule                                                       | Delay       |
// | Human    | Maia at rating R      | Sample from the policy (temperature 1, top-p 0.95)         | 0.6 to 2 s  |
// | Balanced | Maia, then Stockfish  | Maia moves with p >= 0.05 (max 5), Stockfish picks the best | 0.6 to 2 s  |
// | Speed    | Maia at rating R      | The most likely move (temperature 0)                       | none        |
// | God      | Stockfish             | Best move, movetime 1500, rating ignored                   | none        |
//
// If Maia is not available the Maia styles fall back to Stockfish with
// UCI_LimitStrength at the chosen rating (or God, if the user picks it).

import { Chess, type Move, type Square } from 'chess.js';
import type { HumanEngine, HumanMove } from '../engine/human';
import { scoreValue } from '../engine/stableArrows';
import type { EngineQueue } from '../engine/stockfish';
import type { Line, Uci } from '../engine/uci';
import type { BotStyle } from '../settings';
import { forcedLoss, sacrifice, type MaterialLoss } from './coach';
import { bookKey, nullMoveFen } from './fen';

export type Fallback = 'limited' | 'god';

// The "chess" persona ------------------------------------------------------
//
// chess plays its own repertoire while the game is in it, then picks among
// Stockfish's top 5 lines the most forcing move within a margin of the best
// (1.0 pawn; 0.3 pawn and a full-strength search once the player has blundered).

/** Repertoire lines: the moves so far (SAN, from the start) and chess's reply. */
export const REPERTOIRE: [string, string][] = [
  // As White: 1.e4; the Vienna Gambit against 1...e5; the Fantasy Variation against the Caro-Kann.
  ['', 'e4'],
  ['e4 e5', 'Nc3'],
  ['e4 e5 Nc3 Nf6', 'f4'],
  ['e4 e5 Nc3 Nc6', 'f4'],
  ['e4 c6', 'd4'],
  ['e4 c6 d4 d5', 'f3'],
  // As Black: 1...e5 and the Stafford Gambit against 1.e4; the Englund Gambit against 1.d4.
  ['e4', 'e5'],
  ['e4 e5 Nf3', 'Nf6'],
  ['e4 e5 Nf3 Nf6 Nxe5', 'Nc6'],
  ['d4', 'e5'],
  ['d4 e5 dxe5', 'Nc6'],
  ['d4 e5 dxe5 Nc6 Nf3', 'Qe7'],
];

let repertoire: Map<string, Uci> | null = null;

/** chess's repertoire move for this position (any move order that reaches it), or null. */
export function chessBookMove(fen: string): Uci | null {
  if (!repertoire) {
    repertoire = new Map();
    for (const [line, reply] of REPERTOIRE) {
      const c = new Chess();
      for (const san of line.split(' ').filter(Boolean)) c.move(san);
      const m = c.move(reply);
      c.undo();
      repertoire.set(bookKey(c.fen()), m.from + m.to + (m.promotion ?? ''));
    }
  }
  return repertoire.get(bookKey(fen)) ?? null;
}

/** Candidate window in centipawns: 1.0 pawn, 0.3 once the player has blundered. */
export const CHESS_MARGIN = 100;
export const CHESS_MARGIN_FULL = 30;
/** From this score (side to move, centipawns) chess counts itself winning and prefers suffering. */
export const WINNING_CP = 200;
/** Below this score chess is losing and may repeat or stalemate. */
export const NOT_LOSING_CP = -50;

const PIECE_VALUE: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };

export interface ChessCandidate {
  uci: Uci;
  san: string;
  /** Stockfish's order, 0 = best. */
  rank: number;
  /** Engine score in centipawns (mates as large values), side to move's view. */
  value: number;
  score: number;
  reasons: string[];
  /** Repeats a position or stalemates while chess is not losing: only played if nothing else is left. */
  avoid: boolean;
}

export interface ChessPickOptions {
  margin: number;
  /** Positions (bookKey) already reached this game, for avoiding repetition. */
  seen?: Set<string>;
  /** Cached forced loss of the position, for the sacrifice test. */
  forced?: () => MaterialLoss;
}

const fileOf = (sq: string) => sq.charCodeAt(0) - 97;
const rankOf = (sq: string) => +sq[1];
const near = (a: string, b: string, d: number) => Math.max(Math.abs(fileOf(a) - fileOf(b)), Math.abs(rankOf(a) - rankOf(b))) <= d;

function kingSquare(c: Chess, color: 'w' | 'b'): string | null {
  for (const row of c.board()) for (const p of row) if (p && p.type === 'k' && p.color === color) return p.square;
  return null;
}

/** Own pieces (not pawns or the king) within two squares of the enemy king. */
function piecesNearKing(c: Chess, color: 'w' | 'b'): number {
  const k = kingSquare(c, color === 'w' ? 'b' : 'w');
  if (!k) return 0;
  let n = 0;
  for (const row of c.board()) for (const p of row) if (p && p.color === color && p.type !== 'p' && p.type !== 'k' && near(p.square, k, 2)) n++;
  return n;
}

/** True if the side that just moved could mate at once if it moved again. */
function threatensMate(after: Chess): boolean {
  const nf = nullMoveFen(after.fen());
  if (!nf) return false;
  try {
    return new Chess(nf).moves().some((san) => san.endsWith('#'));
  } catch {
    return false;
  }
}

/** Scores Stockfish's lines for chess. Candidates are the lines within `margin` of the best, best score first. */
export function scoreChessCandidates(fen: string, lines: Line[], opts: ChessPickOptions): ChessCandidate[] {
  const usable = lines.filter((l) => l && l.pv.length && !l.bound).sort((a, b) => a.multipv - b.multipv);
  if (!usable.length) return [];
  const best = scoreValue(usable[0]);
  const winning = best >= WINNING_CP;
  const notLosing = best >= NOT_LOSING_CP;
  const board = new Chess(fen);
  const me = board.turn();
  const them = me === 'w' ? 'b' : 'w';
  const enemyKing = kingSquare(board, them);
  const nearBefore = piecesNearKing(board, me);
  let forcedCache: MaterialLoss | undefined;
  const forced = opts.forced ?? (() => (forcedCache ??= forcedLoss(fen)));
  const out: ChessCandidate[] = [];
  usable.forEach((l, rank) => {
    const value = scoreValue(l);
    if (value < best - opts.margin) return;
    const uci = l.pv[0];
    let m: Move;
    const c = new Chess(fen);
    try {
      m = c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
    } catch {
      return;
    }
    let score = 0;
    const reasons: string[] = [];
    const add = (n: number, why: string) => {
      score += n;
      reasons.push(`${why} ${n > 0 ? '+' : ''}${n}`);
    };
    const check = /[+#]$/.test(m.san);
    if (check || (l.mate !== undefined && l.mate > 0) || threatensMate(c)) add(3, check ? 'check' : 'mate threat');
    if (m.captured) add(2, 'capture');
    if (sacrifice(fen, uci, l.pv.slice(1), { forcedLoss: forced }) > 0) add(m.piece === 'r' ? 4 : 3, m.piece === 'r' ? 'rook sacrifice' : 'sacrifice');
    if (enemyKing) {
      const zone: string[] = [];
      for (let df = -1; df <= 1; df++)
        for (let dr = -1; dr <= 1; dr++) {
          const f = fileOf(enemyKing) + df;
          const r = rankOf(enemyKing) + dr;
          if ((df || dr) && f >= 0 && f < 8 && r >= 1 && r <= 8) zone.push(String.fromCharCode(97 + f) + r);
        }
      if (zone.some((sq) => c.attackers(sq as Square, me).includes(m.to))) add(1, 'king zone');
      const kf = fileOf(enemyKing);
      const pf = fileOf(m.from);
      const flank = (kf <= 2 && pf <= 1) || (kf >= 5 && pf >= 6);
      if (m.piece === 'p' && !m.captured && flank) add(1, 'pawn storm');
    }
    const backward = me === 'w' ? rankOf(m.to) < rankOf(m.from) : rankOf(m.to) > rankOf(m.from);
    if (!m.captured && !check && m.piece !== 'p' && backward) add(-2, 'quiet retreat');
    if (winning) {
      // Suffering over clean wins: keep pieces near the king, do not trade down.
      if (m.captured && m.captured !== 'p' && PIECE_VALUE[m.captured] === PIECE_VALUE[m.piece]) add(-2, 'simplifying trade');
      if (piecesNearKing(c, me) > nearBefore) add(1, 'closer to the king');
    }
    const avoid = notLosing && ((opts.seen?.has(bookKey(c.fen())) ?? false) || c.isStalemate() || c.isDraw());
    out.push({ uci, san: m.san, rank, value, score, reasons, avoid });
  });
  return out;
}

/** chess's move: the highest score among the candidates (ties in Stockfish's order), avoiding repetition when not losing. */
export function chessPick(fen: string, lines: Line[], opts: ChessPickOptions): Uci | null {
  const cands = scoreChessCandidates(fen, lines, opts);
  if (!cands.length) return lines.find((l) => l.pv.length)?.pv[0] ?? null;
  const pool = cands.some((c) => !c.avoid) ? cands.filter((c) => !c.avoid) : cands;
  pool.sort((a, b) => b.score - a.score || a.rank - b.rank);
  return pool[0].uci;
}

export interface ChessMoveOptions {
  /** The player has blundered: full-strength search, narrow margin, no repertoire, no delay. */
  full: boolean;
  /** Positions reached this game. */
  seen: Set<string>;
}

export interface BotMove {
  uci: Uci;
  /** Which engine chose the move, for the status line. */
  source: 'maia' | 'stockfish' | 'stockfish-limited';
}

export class HumanUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'HumanUnavailableError';
  }
}

export const MAIA_STYLES: BotStyle[] = ['human', 'balanced', 'speed'];

/** Samples a move with top-p (nucleus) sampling at temperature 1. */
export function sampleTopP(moves: HumanMove[], topP: number, rand: () => number = Math.random): Uci {
  if (!moves.length) throw new Error('no moves');
  const sorted = [...moves].sort((a, b) => b.p - a.p);
  const pool: HumanMove[] = [];
  let mass = 0;
  for (const m of sorted) {
    pool.push(m);
    mass += m.p;
    if (mass >= topP) break;
  }
  let r = rand() * mass;
  for (const m of pool) {
    r -= m.p;
    if (r <= 0) return m.uci;
  }
  return pool[pool.length - 1].uci;
}

/** Candidates for the Balanced style: p >= 0.05, at most 5, at least the top move. */
export function balancedCandidates(moves: HumanMove[]): Uci[] {
  const sorted = [...moves].sort((a, b) => b.p - a.p);
  const c = sorted.filter((m) => m.p >= 0.05).slice(0, 5);
  return (c.length ? c : sorted.slice(0, 1)).map((m) => m.uci);
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new DOMException('aborted', 'AbortError'));
    const t = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => {
      clearTimeout(t);
      reject(new DOMException('aborted', 'AbortError'));
    });
  });
}

export class BotController {
  constructor(
    private sf: EngineQueue,
    private human: HumanEngine | null,
  ) {}

  /** Makes sure Maia is loaded. Rejects with HumanUnavailableError if it cannot be. */
  async ensureHuman(): Promise<HumanEngine> {
    const h = this.human;
    if (!h) throw new HumanUnavailableError('The human model is not part of this build.');
    if (h.status() === 'ready') return h;
    try {
      await h.load();
    } catch (e) {
      throw new HumanUnavailableError((e as Error)?.message || String(e));
    }
    return h;
  }

  /** The move of the "chess" persona (see chessPick). */
  async chessMove(fen: string, opts: ChessMoveOptions, signal?: AbortSignal): Promise<BotMove> {
    const t0 = Date.now();
    const thinkDelay = async () => {
      if (opts.full) return;
      const left = 600 + Math.random() * 1200 - (Date.now() - t0);
      if (left > 0) await sleep(left, signal);
    };
    const book = opts.full ? null : chessBookMove(fen);
    if (book) {
      await thinkDelay();
      return { uci: book, source: 'stockfish' };
    }
    const r = await this.sf.search('bot', { fen, go: opts.full ? 'go movetime 1500' : 'go depth 12', multiPv: 5 });
    if (signal?.aborted) throw new DOMException('aborted', 'AbortError');
    const uci = chessPick(fen, r.lines, { margin: opts.full ? CHESS_MARGIN_FULL : CHESS_MARGIN, seen: opts.seen }) ?? r.best;
    if (!uci) throw new Error('no legal move');
    await thinkDelay();
    return { uci, source: 'stockfish' };
  }

  async move(fen: string, style: BotStyle, rating: number, fallback: Fallback | null, signal?: AbortSignal): Promise<BotMove> {
    const t0 = Date.now();
    const thinkDelay = async () => {
      const target = 600 + Math.random() * 1400;
      const left = target - (Date.now() - t0);
      if (left > 0) await sleep(left, signal);
    };

    if (style === 'god' || (MAIA_STYLES.includes(style) && fallback === 'god')) {
      const r = await this.sf.search('bot', { fen, go: 'go movetime 1500', multiPv: 1 });
      if (!r.best) throw new Error('no legal move');
      return { uci: r.best, source: 'stockfish' };
    }

    if (fallback === 'limited') {
      const [lo, hi] = this.sf.eloRange;
      const elo = Math.max(lo, Math.min(hi, Math.round(rating)));
      const r = await this.sf.search('bot', {
        fen,
        go: 'go movetime 800',
        multiPv: 1,
        options: { UCI_LimitStrength: 'true', UCI_Elo: String(elo) },
      });
      if (!r.best) throw new Error('no legal move');
      await thinkDelay();
      return { uci: r.best, source: 'stockfish-limited' };
    }

    const h = await this.ensureHuman();
    const policy = await h.policy(fen, rating, rating);
    if (!policy.moves.length) throw new Error('no legal move');
    if (signal?.aborted) throw new DOMException('aborted', 'AbortError');

    if (style === 'speed') return { uci: policy.moves[0].uci, source: 'maia' };

    if (style === 'human') {
      const uci = sampleTopP(policy.moves, 0.95);
      await thinkDelay();
      return { uci, source: 'maia' };
    }

    // Balanced
    const cands = balancedCandidates(policy.moves);
    let uci = cands[0];
    if (cands.length > 1) {
      const r = await this.sf.search('bot', {
        fen,
        go: 'go depth 10 searchmoves ' + cands.join(' '),
        multiPv: cands.length,
      });
      const top = r.lines.find((l) => cands.includes(l.pv[0]));
      if (top) uci = top.pv[0];
      else if (r.best && cands.includes(r.best)) uci = r.best;
    }
    await thinkDelay();
    return { uci, source: 'maia' };
  }
}
