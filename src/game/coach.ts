// Coach: move labels and feedback. The pure functions at the top are unit
// tested; the Coach class wires them to the engine's evaluation cache.

import { Chess } from 'chess.js';
import type { Line, Score, Uci } from '../engine/uci';
import { formatScore, toWhite } from '../engine/uci';
import { bookKey } from './fen';
import type { GameStore, Label, MoveRecord } from './store';
import { parseUci } from './store';

/** Depth at which a label stops being provisional. */
export const FIRM_DEPTH = 14;

/** Win chance (0..100) for the side the score belongs to. Lichess formula; mate counts as 100 or 0. */
export function winChance(s: Score): number {
  if (s.mate !== undefined) return s.mate > 0 ? 100 : 0;
  const cp = s.cp ?? 0;
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * cp)) - 1);
}

export interface ClassifyInput {
  /** Position after the move is in the book and every earlier move was Book. */
  inBook: boolean;
  /** The move is the engine's first choice in the position before. */
  playedBest: boolean;
  /** Mover's win chance with the engine's best move. */
  wBest: number;
  /** Mover's win chance after the move played. */
  wAfter: number;
  /** Mover's win chance with the engine's second line; undefined if there is none. */
  wSecond?: number;
  /** Material points the mover gives up along the engine line (see sacrificedMaterial). */
  sacrifice: number;
  /** Label of the opponent's previous move. */
  prevOpponent?: Label;
}

/** The label table from the design. First match wins. */
export function classify(i: ClassifyInput): Label {
  if (i.inBook) return 'book';
  const loss = Math.max(0, i.wBest - i.wAfter);
  const bestOrExcellent = i.playedBest || loss < 2;
  if (bestOrExcellent && i.sacrifice >= 2 && i.wAfter >= 50 && i.wBest < 97) return 'brilliant';
  if (i.playedBest && i.wSecond !== undefined && i.wBest - i.wSecond >= 10) return 'great';
  if (i.playedBest || loss <= 0.5) return 'best';
  if ((i.prevOpponent === 'mistake' || i.prevOpponent === 'blunder') && loss >= 10) return 'miss';
  if (loss < 2) return 'excellent';
  if (loss < 5) return 'good';
  if (loss < 10) return 'inaccuracy';
  if (loss < 20) return 'mistake';
  return 'blunder';
}

const VALUE: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };

function balance(c: Chess, color: 'w' | 'b'): number {
  let s = 0;
  for (const row of c.board()) for (const p of row) if (p) s += (p.color === color ? 1 : -1) * VALUE[p.type];
  return s;
}

/**
 * Material the mover gives up by playing `uci` and following the engine line
 * `pv` (the line after the move) for up to 4 plies. Measured after the mover's
 * own replies (plies 2 and 4), keeping the best of those, so a plain exchange
 * counts as nothing. Returns 0 when nothing is given up.
 */
export function sacrificedMaterial(fenBefore: string, uci: Uci, pv: Uci[]): number {
  let c: Chess;
  try {
    c = new Chess(fenBefore);
  } catch {
    return 0;
  }
  const mover = c.turn();
  const before = balance(c, mover);
  const first = parseUci(uci);
  if (!first) return 0;
  try {
    c.move(first);
  } catch {
    return 0;
  }
  const points: number[] = [balance(c, mover)];
  for (let ply = 1; ply <= 4 && ply <= pv.length; ply++) {
    const m = parseUci(pv[ply - 1]);
    if (!m) break;
    try {
      c.move(m);
    } catch {
      break;
    }
    points.push(balance(c, mover));
  }
  // points[k] is the balance after ply k (0 = the move itself).
  const checkpoints = [2, 4].filter((k) => k < points.length).map((k) => points[k]);
  const reached = checkpoints.length ? Math.max(...checkpoints) : points[points.length - 1];
  return Math.max(0, before - reached);
}

export const LABEL_NAME: Record<Label, string> = {
  book: 'Book',
  brilliant: 'Brilliant',
  great: 'Great',
  best: 'Best',
  excellent: 'Excellent',
  good: 'Good',
  inaccuracy: 'Inaccuracy',
  mistake: 'Mistake',
  blunder: 'Blunder',
  miss: 'Miss',
};

const PHRASE: Record<Label, string> = {
  book: 'a book move',
  brilliant: 'brilliant',
  great: 'a great move',
  best: 'the best move',
  excellent: 'excellent',
  good: 'good',
  inaccuracy: 'an inaccuracy',
  mistake: 'a mistake',
  blunder: 'a blunder',
  miss: 'a miss',
};

export const BAD_LABELS: Label[] = ['inaccuracy', 'mistake', 'blunder', 'miss'];

/** Feedback text for a labelled move, e.g. "Qh5 is a blunder." and "Best was Nc3, +0.30." */
export function feedbackText(rec: MoveRecord): { title: string; detail: string } {
  if (!rec.label) return { title: `${rec.san} played`, detail: 'Analysing…' };
  const title = `${rec.san} is ${PHRASE[rec.label]}.`;
  let detail = '';
  if (rec.label === 'book') detail = rec.opening ? `${rec.opening.name} (${rec.opening.eco}).` : 'A known opening move.';
  else if (BAD_LABELS.includes(rec.label) && rec.bestBefore) {
    detail = `Best was ${rec.bestBefore.san}, ${formatScore(rec.bestBefore)}.`;
    if (rec.label === 'miss') detail = `The opponent's last move could be punished. ${detail}`;
  } else if (rec.evalAfter && rec.evalAfter.mate !== 0) detail = `Evaluation ${formatScore(rec.evalAfter)}.`;
  return { title, detail };
}

export type LabelCounts = Record<'white' | 'black', Partial<Record<Label, number>>>;

/** Count of each label per side, for the game summary. */
export function labelCounts(moves: MoveRecord[]): LabelCounts {
  const out: LabelCounts = { white: {}, black: {} };
  for (const m of moves) if (m.label) out[m.color][m.label] = (out[m.color][m.label] ?? 0) + 1;
  return out;
}

export interface EvalEntry {
  depth: number;
  lines: Line[];
}

export interface OpeningBook {
  lookup(fen: string): { eco: string; name: string } | undefined;
}

/** Search requests the Coach makes when it lacks an evaluation. Rejects if the search was dropped. */
export type EvalRequester = (fen: string, depth: number, multiPv: number) => Promise<void>;

function sanOf(fen: string, uci: Uci): string {
  try {
    const c = new Chess(fen);
    return c.move(parseUci(uci)!).san;
  } catch {
    return uci;
  }
}

export class Coach {
  /** Deepest complete evaluation seen per position (book key). */
  readonly evals = new Map<string, EvalEntry>();
  private requested = new Set<string>();
  book: OpeningBook | null = null;

  constructor(
    private store: GameStore,
    private request: EvalRequester,
  ) {}

  /** Records engine lines for a position; keeps the deepest. */
  record(fen: string, lines: Line[]): void {
    const usable = lines.filter((l) => l && !l.bound);
    if (!usable.length || usable[0].multipv !== 1) return;
    const depth = Math.min(...usable.map((l) => l.depth));
    const key = bookKey(fen);
    const old = this.evals.get(key);
    if (old && (old.depth > depth || (old.depth === depth && old.lines.length >= usable.length))) return;
    this.evals.set(key, { depth, lines: usable.map((l) => ({ ...l, pv: l.pv.slice() })) });
  }

  clear(): void {
    this.evals.clear();
    this.requested.clear();
  }

  /**
   * Labels every move it can. `liveFen` is the position the live analysis is
   * working on; no extra search is requested for it. Returns true if any
   * record changed.
   */
  update(liveFen: string | null): boolean {
    let changed = false;
    let allBook = true;
    const moves = this.store.moves;
    for (let i = 0; i < moves.length; i++) {
      const rec = moves[i];
      if (rec.label && !rec.provisional) {
        allBook = allBook && rec.label === 'book';
        continue;
      }
      const res = this.labelMove(i, allBook, liveFen);
      if (res) changed = true;
      allBook = allBook && rec.label === 'book';
    }
    return changed;
  }

  private entry(fen: string, liveFen: string | null, multiPv: number): EvalEntry | undefined {
    const e = this.evals.get(bookKey(fen));
    const enough = e && e.depth >= FIRM_DEPTH && (e.lines.length >= multiPv || e.lines.length >= legalCount(fen));
    if (!enough && (!liveFen || bookKey(liveFen) !== bookKey(fen))) {
      const k = bookKey(fen) + '|' + multiPv;
      if (!this.requested.has(k)) {
        this.requested.add(k);
        this.request(fen, FIRM_DEPTH, multiPv).catch(() => this.requested.delete(k));
      }
    }
    return e;
  }

  private labelMove(i: number, allBookBefore: boolean, liveFen: string | null): boolean {
    const rec = this.store.moves[i];
    const book = this.book?.lookup(rec.fenAfter);
    if (book) {
      rec.opening = book;
      if (allBookBefore) {
        rec.label = 'book';
        rec.provisional = false;
        return true;
      }
    }
    const before = this.entry(rec.fenBefore, liveFen, 2);
    if (!before || !before.lines.length) return false;
    const res = this.store.result(i);
    let wAfter: number;
    let afterDepth = 99;
    let pvAfter: Uci[] = [];
    if (res.over) {
      wAfter = res.reason === 'checkmate' ? 100 : 50;
      rec.evalAfter = res.reason === 'checkmate' ? { depth: 0, mate: 0 } : { depth: 0, cp: 0 };
    } else {
      const after = this.entry(rec.fenAfter, liveFen, 1);
      if (!after || !after.lines.length) return false;
      wAfter = 100 - winChance(after.lines[0]);
      afterDepth = after.depth;
      pvAfter = after.lines[0].pv;
      const whiteToMoveAfter = rec.color === 'black';
      rec.evalAfter = { depth: after.depth, ...toWhite(after.lines[0], whiteToMoveAfter) };
    }
    const best = before.lines[0];
    const second = before.lines.find((l) => l.multipv === 2);
    const label = classify({
      inBook: false,
      playedBest: best.pv[0] === rec.uci,
      wBest: winChance(best),
      wAfter,
      wSecond: second ? winChance(second) : undefined,
      sacrifice: sacrificedMaterial(rec.fenBefore, rec.uci, pvAfter),
      prevOpponent: i > 0 ? this.store.moves[i - 1].label : undefined,
    });
    const provisional = before.depth < FIRM_DEPTH || afterDepth < FIRM_DEPTH;
    const whiteToMoveBefore = rec.color === 'white';
    const bestBefore = { uci: best.pv[0], san: sanOf(rec.fenBefore, best.pv[0]), ...toWhite(best, whiteToMoveBefore) };
    rec.label = label;
    rec.provisional = provisional;
    rec.bestBefore = bestBefore;
    return true;
  }
}

function legalCount(fen: string): number {
  try {
    return new Chess(fen).moves().length;
  } catch {
    return 0;
  }
}
