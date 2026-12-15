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
import type { ForcingRules, RepertoireEntry } from '../persona/profile';
import type { BotStyle } from '../settings';
import { forcedLoss, sacrifice, type MaterialLoss } from './coach';
import { bookKey, nullMoveFen } from './fen';

export type Fallback = 'limited' | 'god';

// A bot's own way of playing ---------------------------------------------------
//
// Set per bot in bots/bots.json (see "Changing the bots" in README.md):
// - "repertoire": a file in bots/repertoire/; the bot plays its reply while the game is in it.
// - "forcing": among Stockfish's best lines, the bot picks the most forcing move within a margin of
//   the best (a narrower margin and a full-strength search once the player has blundered).
// - "fullStrengthAfterBlunder": after the player's first blunder, full strength to the end.

/**
 * The time budget of one bot search. A full-strength search uses all of it;
 * a search to a fixed depth stops at it (late in a game a depth can take far
 * longer than its budget), so the bot always replies within it.
 */
export const BOT_SEARCH_MS = 1500;

/** The search for a full-strength move: the same as the God style. */
const FULL_STRENGTH_GO = `go movetime ${BOT_SEARCH_MS}`;

const repertoires = new WeakMap<RepertoireEntry[], Map<string, Uci>>();

/** The bot's repertoire move for this position (any move order that reaches it), or null. */
export function repertoireMove(entries: RepertoireEntry[], fen: string): Uci | null {
  if (!entries.length) return null;
  let map = repertoires.get(entries);
  if (!map) {
    map = new Map();
    for (const [line, reply] of entries) {
      const c = new Chess();
      for (const san of line) c.move(san);
      const m = c.move(reply);
      c.undo();
      map.set(bookKey(c.fen()), m.from + m.to + (m.promotion ?? ''));
    }
    repertoires.set(entries, map);
  }
  return map.get(bookKey(fen)) ?? null;
}

const PIECE_VALUE: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };

export interface ForcingCandidate {
  uci: Uci;
  san: string;
  /** Stockfish's order, 0 = best. */
  rank: number;
  /** Engine score in centipawns (mates as large values), side to move's view. */
  value: number;
  score: number;
  reasons: string[];
  /** Repeats a position or stalemates while the bot is not losing: only played if nothing else is left. */
  avoid: boolean;
}

export interface ForcingPickOptions {
  /** Candidates: lines within this many centipawns of the best. */
  margin: number;
  /** The bot's forcing rules ("forcing" in bots.json): the weights and the winning and not-losing scores. */
  rules: ForcingRules;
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

/** Scores Stockfish's lines with the forcing rules. Candidates are the lines within `margin` of the best, best score first. */
export function scoreForcingCandidates(fen: string, lines: Line[], opts: ForcingPickOptions): ForcingCandidate[] {
  const usable = lines.filter((l) => l && l.pv.length && !l.bound).sort((a, b) => a.multipv - b.multipv);
  if (!usable.length) return [];
  const { weights: w, winningFrom, notLosingFrom } = opts.rules;
  const best = scoreValue(usable[0]);
  const winning = best >= winningFrom;
  const notLosing = best >= notLosingFrom;
  const board = new Chess(fen);
  const me = board.turn();
  const them = me === 'w' ? 'b' : 'w';
  const enemyKing = kingSquare(board, them);
  const nearBefore = piecesNearKing(board, me);
  let forcedCache: MaterialLoss | undefined;
  const forced = opts.forced ?? (() => (forcedCache ??= forcedLoss(fen)));
  const out: ForcingCandidate[] = [];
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
      if (!n) return;
      score += n;
      reasons.push(`${why} ${n > 0 ? '+' : ''}${n}`);
    };
    const check = /[+#]$/.test(m.san);
    if (check || (l.mate !== undefined && l.mate > 0) || threatensMate(c)) add(w.check, check ? 'check' : 'mate threat');
    if (m.captured) add(w.capture, 'capture');
    if ((w.sacrifice || w.rookSacrifice) && sacrifice(fen, uci, l.pv.slice(1), { forcedLoss: forced }) > 0)
      add(m.piece === 'r' ? w.rookSacrifice : w.sacrifice, m.piece === 'r' ? 'rook sacrifice' : 'sacrifice');
    if (enemyKing) {
      const zone: string[] = [];
      for (let df = -1; df <= 1; df++)
        for (let dr = -1; dr <= 1; dr++) {
          const f = fileOf(enemyKing) + df;
          const r = rankOf(enemyKing) + dr;
          if ((df || dr) && f >= 0 && f < 8 && r >= 1 && r <= 8) zone.push(String.fromCharCode(97 + f) + r);
        }
      if (zone.some((sq) => c.attackers(sq as Square, me).includes(m.to))) add(w.kingZone, 'king zone');
      const kf = fileOf(enemyKing);
      const pf = fileOf(m.from);
      const flank = (kf <= 2 && pf <= 1) || (kf >= 5 && pf >= 6);
      if (m.piece === 'p' && !m.captured && flank) add(w.pawnStorm, 'pawn storm');
    }
    const backward = me === 'w' ? rankOf(m.to) < rankOf(m.from) : rankOf(m.to) > rankOf(m.from);
    if (!m.captured && !check && m.piece !== 'p' && backward) add(w.quietRetreat, 'quiet retreat');
    if (winning) {
      // Suffering over clean wins: keep pieces near the king, do not trade down.
      if (m.captured && m.captured !== 'p' && PIECE_VALUE[m.captured] === PIECE_VALUE[m.piece]) add(w.simplifyingTrade, 'simplifying trade');
      if (piecesNearKing(c, me) > nearBefore) add(w.closerToKing, 'closer to the king');
    }
    const avoid = notLosing && ((opts.seen?.has(bookKey(c.fen())) ?? false) || c.isStalemate() || c.isDraw());
    out.push({ uci, san: m.san, rank, value, score, reasons, avoid });
  });
  return out;
}

/** The forcing move: the highest score among the candidates (ties in Stockfish's order), avoiding repetition when not losing. */
export function forcingPick(fen: string, lines: Line[], opts: ForcingPickOptions): Uci | null {
  const cands = scoreForcingCandidates(fen, lines, opts);
  if (!cands.length) return lines.find((l) => l.pv.length)?.pv[0] ?? null;
  const pool = cands.some((c) => !c.avoid) ? cands.filter((c) => !c.avoid) : cands;
  pool.sort((a, b) => b.score - a.score || a.rank - b.rank);
  return pool[0].uci;
}

/** How a bot plays its own way: from its profile (bots/bots.json and bots/repertoire/). */
export interface OwnPlay {
  forcing: ForcingRules | null;
  repertoire: RepertoireEntry[];
}

export interface OwnMoveOptions {
  /** The player has blundered: full strength, no repertoire, no thinking pause (and the narrow margin when forcing). */
  full: boolean;
  /** Positions reached this game. */
  seen: Set<string>;
  /** The style, rating and fallback for moves outside the repertoire when the bot has no forcing rules. */
  style: BotStyle;
  rating: number;
  fallback: Fallback | null;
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

/** Thinking pause of the Human, Balanced and limited styles, in milliseconds: [shortest, longest]. */
const HUMAN_THINK_MS = [600, 2000] as const;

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

  /**
   * A bot's move in its own way: its repertoire move if the game is still in it, else the forcing
   * move (forcingPick) if it has forcing rules, else full strength (God) or its usual style.
   */
  async ownMove(fen: string, play: OwnPlay, opts: OwnMoveOptions, signal?: AbortSignal): Promise<BotMove> {
    const t0 = Date.now();
    const f = play.forcing;
    // Forcing bots pause by their own think time; others as their style does (Speed and God: none).
    const pause = f ? f.thinkMs : opts.style === 'speed' || opts.style === 'god' ? null : HUMAN_THINK_MS;
    const thinkDelay = async () => {
      if (opts.full || !pause) return;
      const [lo, hi] = pause;
      const left = lo + Math.random() * (hi - lo) - (Date.now() - t0);
      if (left > 0) await sleep(left, signal);
    };
    const book = opts.full ? null : repertoireMove(play.repertoire, fen);
    if (book) {
      await thinkDelay();
      return { uci: book, source: 'stockfish' };
    }
    if (!f) return this.move(fen, opts.full ? 'god' : opts.style, opts.rating, opts.full ? null : opts.fallback, signal);
    const r = await this.sf.search('bot', { fen, go: opts.full ? FULL_STRENGTH_GO : `go depth ${f.depth} movetime ${BOT_SEARCH_MS}`, multiPv: f.lines });
    if (signal?.aborted) throw new DOMException('aborted', 'AbortError');
    const uci = forcingPick(fen, r.lines, { margin: opts.full ? f.marginAfterBlunder : f.margin, rules: f, seen: opts.seen }) ?? r.best;
    if (!uci) throw new Error('no legal move');
    await thinkDelay();
    return { uci, source: 'stockfish' };
  }

  async move(fen: string, style: BotStyle, rating: number, fallback: Fallback | null, signal?: AbortSignal): Promise<BotMove> {
    const t0 = Date.now();
    const thinkDelay = async () => {
      const target = HUMAN_THINK_MS[0] + Math.random() * (HUMAN_THINK_MS[1] - HUMAN_THINK_MS[0]);
      const left = target - (Date.now() - t0);
      if (left > 0) await sleep(left, signal);
    };

    if (style === 'god' || (MAIA_STYLES.includes(style) && fallback === 'god')) {
      const r = await this.sf.search('bot', { fen, go: FULL_STRENGTH_GO, multiPv: 1 });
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
        // movetime before searchmoves: Stockfish reads every word after searchmoves as a move.
        go: `go depth 10 movetime ${BOT_SEARCH_MS} searchmoves ` + cands.join(' '),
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
