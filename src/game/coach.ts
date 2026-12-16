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
/**
 * Depth at which a label of a move that gives up material stops being
 * provisional. Sacrifices often look bad at shallow depth, so they are
 * checked deeper before the label is fixed.
 */
export const SAC_FIRM_DEPTH = 16;

/**
 * Time caps of the label searches (`go depth N movetime M`), so a label lands
 * within about a second on a phone even where depth 14 would take long (late
 * endgames). A capped search keeps the deepest result it reached, and its
 * label is then fixed at that depth. The deeper check of a sacrifice gets a
 * little longer.
 */
export const LABEL_MOVETIME_MS = 1000;
export const SAC_LABEL_MOVETIME_MS = 1500;

/** The `go` command of a label search to `depth`. */
export function labelGo(depth: number): string {
  return `go depth ${depth} movetime ${depth > FIRM_DEPTH ? SAC_LABEL_MOVETIME_MS : LABEL_MOVETIME_MS}`;
}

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
  /**
   * Mover's win chance with the best engine line that is not the move played,
   * i.e. how good the position was without this move. Undefined if unknown.
   */
  wAlt?: number;
  /** Material points the move gives up (see sacrifice). 0 when it gives up nothing. */
  sacrifice: number;
  /** Label of the opponent's previous move. */
  prevOpponent?: Label;
}

/** Brilliant needs the mover's win chance after the move at least this high (not losing, about -0.5 or better). */
export const BRILLIANT_MIN_AFTER = 45;
/** No Brilliant when the mover was already this far ahead without the move (about +6 or a mate). */
export const BRILLIANT_MAX_ALT = 90;

/** The label table from the design. First match wins. */
export function classify(i: ClassifyInput): Label {
  if (i.inBook) return 'book';
  const loss = Math.max(0, i.wBest - i.wAfter);
  const bestOrExcellent = i.playedBest || loss < 2;
  const before = i.wAlt ?? i.wBest;
  if (bestOrExcellent && i.sacrifice >= 2 && i.wAfter >= BRILLIANT_MIN_AFTER && before < BRILLIANT_MAX_ALT) return 'brilliant';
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

/** Material points of `color` minus the opponent's. */
function material(c: Chess, color: 'w' | 'b'): number {
  let total = 0;
  for (const row of c.board()) for (const p of row) if (p) total += (p.color === color ? 1 : -1) * VALUE[p.type];
  return total;
}

/** What the mover loses along a line of moves. */
export interface MaterialLoss {
  /** Net material points lost (negative when the mover gains). */
  total: number;
  /** Points of the mover's own pieces (not pawns) that the opponent captures. */
  ownPieces: number;
}

const NOTHING: MaterialLoss = { total: 0, ownPieces: 0 };

function newChess(fen: string): Chess | null {
  try {
    return new Chess(fen);
  } catch {
    return null;
  }
}

/** Plays a UCI move; returns the piece it captured ('' for none) or null if illegal. */
function play(c: Chess, uci: Uci): string | null {
  const m = parseUci(uci);
  if (!m) return null;
  try {
    return c.move(m).captured ?? '';
  } catch {
    return null;
  }
}

/** Follows `line` from `fenBefore` (the mover's move first) and measures the loss after each ply. */
function lossesAlong(fenBefore: string, line: Uci[]): MaterialLoss[] {
  const c = newChess(fenBefore);
  if (!c) return [];
  const mover = c.turn();
  const before = material(c, mover);
  let ownPieces = 0;
  const out: MaterialLoss[] = [];
  for (const uci of line) {
    const byOpponent = c.turn() !== mover;
    const captured = play(c, uci);
    if (captured === null) break;
    if (byOpponent && captured && captured !== 'p') ownPieces += VALUE[captured];
    out.push({ total: before - material(c, mover), ownPieces });
  }
  return out;
}

/**
 * Material the mover gives up by playing `uci` and following the engine line
 * `pv` (the line after the move) for up to 4 plies. Measured after the mover's
 * own replies (plies 2 and 4), keeping the best of those, so a plain exchange
 * counts as nothing. Returns 0 when nothing is given up.
 */
export function sacrificedMaterial(fenBefore: string, uci: Uci, pv: Uci[]): number {
  return Math.max(0, pvLoss(fenBefore, uci, pv).total);
}

/** The line version of sacrificedMaterial, with the mover's pieces lost. */
export function pvLoss(fenBefore: string, uci: Uci, pv: Uci[]): MaterialLoss {
  const points = lossesAlong(fenBefore, [uci, ...pv.slice(0, 4)]);
  if (!points.length) return NOTHING;
  // points[k] is the loss after ply k (0 = the move itself).
  const checkpoints = [2, 4].filter((k) => k < points.length).map((k) => points[k]);
  const pool = checkpoints.length ? checkpoints : [points[points.length - 1]];
  return pool.reduce((a, b) => (b.total < a.total ? b : a));
}

const MATE = 1000;

/**
 * Capture search for the side to move: captures and promotions only (every
 * legal move when in check), with stand-pat, to `depth` plies. Returns the
 * material score for the side to move and the line of moves that reaches it.
 */
function quiesce(c: Chess, depth: number, alpha: number, beta: number): { score: number; line: Uci[] } {
  const stand = material(c, c.turn());
  const inCheck = c.inCheck();
  let best = -Infinity;
  let line: Uci[] = [];
  if (!inCheck) {
    best = stand;
    if (stand >= beta) return { score: stand, line };
    if (stand > alpha) alpha = stand;
  }
  if (depth === 0) return { score: stand, line };
  let moves = c.moves({ verbose: true });
  if (inCheck && moves.length === 0) return { score: -MATE, line };
  if (!inCheck) moves = moves.filter((m) => m.captured || m.promotion);
  const gain = (m: (typeof moves)[number]) => VALUE[m.captured ?? 'k'] * 10 - VALUE[m.piece];
  moves.sort((a, b) => gain(b) - gain(a));
  for (const m of moves) {
    c.move(m);
    const r = quiesce(c, depth - 1, -beta, -alpha);
    c.undo();
    const s = -r.score;
    if (s > best) {
      best = s;
      line = [m.from + m.to + (m.promotion ?? ''), ...r.line];
    }
    if (s > alpha) alpha = s;
    if (alpha >= beta) break;
  }
  return { score: best, line };
}

const Q_DEPTH = 6;
/** Loss given to a move after which the capture line mates the opponent: a big gain, no pieces lost. */
const MATED: MaterialLoss = { total: -50, ownPieces: 0 };

/**
 * Material the move leaves en prise or gives up at once: the move is played,
 * then both sides capture as well as they can (either side may also stop).
 */
export function staticLoss(fenBefore: string, uci: Uci): MaterialLoss {
  const c = newChess(fenBefore);
  if (!c || play(c, uci) === null) return NOTHING;
  const r = quiesce(c, Q_DEPTH, -Infinity, Infinity);
  if (r.score <= -MATE) return MATED;
  const points = lossesAlong(fenBefore, [uci, ...r.line]);
  return points[points.length - 1] ?? NOTHING;
}

/**
 * The capture-search loss of the move that keeps the most material (fewest
 * own pieces lost on a tie). A sacrifice is measured against it: a loss every
 * move shares (a forked rook) is not the move's sacrifice, and a capture
 * every move could make (winning back a piece) is not its gain.
 */
export function forcedLoss(fenBefore: string): MaterialLoss {
  const c = newChess(fenBefore);
  if (!c) return NOTHING;
  let base: MaterialLoss | null = null;
  for (const m of c.moves({ verbose: true })) {
    const l = staticLoss(fenBefore, m.from + m.to + (m.promotion ?? ''));
    if (!base || l.total < base.total || (l.total === base.total && l.ownPieces < base.ownPieces)) base = l;
  }
  return base ?? NOTHING;
}

/**
 * Points of material the move sacrifices, compared with the move that keeps
 * the most material: what it leaves en prise or gives up (by the capture
 * search, or along the engine line `pv` after the move). It counts only when
 * the move gives up at least 2 points net and at least a minor piece of its
 * own (a knight, bishop, rook or queen; a rook for a minor piece is the
 * exchange), so pawn sacrifices, trades and recaptures give 0.
 */
export function sacrifice(
  fenBefore: string,
  uci: Uci,
  pv: Uci[],
  cached: { staticLoss?: () => MaterialLoss; forcedLoss?: () => MaterialLoss } = {},
): number {
  return (
    sacrificeFrom(
      cached.staticLoss ? cached.staticLoss() : staticLoss(fenBefore, uci),
      pvLoss(fenBefore, uci, pv),
      () => (cached.forcedLoss ? cached.forcedLoss() : forcedLoss(fenBefore)),
    ) ?? 0
  );
}

/**
 * sacrifice() from its parts. `forced` is asked for only when the move loses
 * pieces of its own; undefined from it (not worked out yet) makes the result
 * undefined.
 */
export function sacrificeFrom(stat: MaterialLoss, line: MaterialLoss, forced: () => MaterialLoss | undefined): number | undefined {
  const own = [stat, line].filter((l) => l.ownPieces >= 3);
  if (!own.length) return 0;
  const base = forced();
  if (!base) return undefined;
  let net = 0;
  for (const l of own) if (l.ownPieces - base.ownPieces >= 3) net = Math.max(net, l.total - base.total);
  return net >= 2 ? net : 0;
}

/**
 * The capture searches behind sacrifice(). They can take seconds in a busy
 * middlegame (forcedLoss searches after every legal move), so the app runs
 * them in a worker (materialSearch.ts): undefined means not worked out yet,
 * and the Coach labels the move provisionally until it is.
 */
export interface MaterialSearch {
  staticLoss(fenBefore: string, uci: Uci): MaterialLoss | undefined;
  forcedLoss(fenBefore: string): MaterialLoss | undefined;
  clear(): void;
}

/** MaterialSearch on the calling thread, cached per position. */
export class LocalMaterialSearch implements MaterialSearch {
  private statics = new Map<string, MaterialLoss>();
  private forced = new Map<string, MaterialLoss>();

  staticLoss(fenBefore: string, uci: Uci): MaterialLoss {
    const k = bookKey(fenBefore) + '|' + uci;
    let v = this.statics.get(k);
    if (!v) this.statics.set(k, (v = staticLoss(fenBefore, uci)));
    return v;
  }

  forcedLoss(fenBefore: string): MaterialLoss {
    const k = bookKey(fenBefore);
    let v = this.forced.get(k);
    if (!v) this.forced.set(k, (v = forcedLoss(fenBefore)));
    return v;
  }

  clear(): void {
    this.statics.clear();
    this.forced.clear();
  }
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
  /** Searches that have ended (at their depth, or at their time cap): what they found is final. */
  private searched = new Set<string>();
  book: OpeningBook | null = null;

  constructor(
    private store: GameStore,
    private request: EvalRequester,
    /** Called when one of the Coach's searches has ended (the labels can be updated). */
    private onSearched: () => void = () => {},
    /** Sacrifice inputs that need no engine: capture search per move, forced loss per position. */
    private material: MaterialSearch = new LocalMaterialSearch(),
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
    this.searched.clear();
    this.material.clear();
  }

  /** sacrifice() from the material searches; undefined while they are not worked out. */
  private sacrificeOf(fenBefore: string, uci: Uci, pv: Uci[]): number | undefined {
    const stat = this.material.staticLoss(fenBefore, uci);
    if (!stat) return undefined;
    return sacrificeFrom(stat, pvLoss(fenBefore, uci, pv), () => this.material.forcedLoss(fenBefore));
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

  /** True if the entry is deep enough and has the lines asked for (or every legal move). */
  private enough(e: EvalEntry | undefined, fen: string, multiPv: number, depth: number): boolean {
    return !!e && e.depth >= depth && (e.lines.length >= multiPv || e.lines.length >= legalCount(fen));
  }

  /**
   * True if the entry is final: deep enough, or the search for it ended at its
   * time cap (the deepest it reached is what there is).
   */
  private settled(e: EvalEntry | undefined, fen: string, multiPv: number, depth: number): boolean {
    if (this.enough(e, fen, multiPv, depth)) return true;
    return !!e && e.lines.length > 0 && this.searched.has(bookKey(fen) + '|' + multiPv + '|' + depth);
  }

  private entry(fen: string, liveFen: string | null, multiPv: number, depth = FIRM_DEPTH): EvalEntry | undefined {
    const e = this.evals.get(bookKey(fen));
    if (!this.enough(e, fen, multiPv, depth) && (!liveFen || bookKey(liveFen) !== bookKey(fen))) {
      const k = bookKey(fen) + '|' + multiPv + '|' + depth;
      if (!this.requested.has(k)) {
        this.requested.add(k);
        this.request(fen, depth, multiPv).then(
          () => {
            this.searched.add(k);
            this.onSearched();
          },
          () => this.requested.delete(k),
        );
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
    let after: EvalEntry | undefined;
    let pvAfter: Uci[] = [];
    if (res.over) {
      wAfter = res.reason === 'checkmate' ? 100 : 50;
      rec.evalAfter = res.reason === 'checkmate' ? { depth: 0, mate: 0 } : { depth: 0, cp: 0 };
    } else {
      after = this.entry(rec.fenAfter, liveFen, 1);
      if (!after || !after.lines.length) return false;
      wAfter = 100 - winChance(after.lines[0]);
      pvAfter = after.lines[0].pv;
      const whiteToMoveAfter = rec.color === 'black';
      rec.evalAfter = { depth: after.depth, ...toWhite(after.lines[0], whiteToMoveAfter) };
    }
    const best = before.lines[0];
    const second = before.lines.find((l) => l.multipv === 2);
    const alt = before.lines.find((l) => l.pv[0] !== rec.uci);
    // While the capture searches run (in a worker), the move is labelled as if it gave nothing up, provisionally.
    const sacKnown = this.sacrificeOf(rec.fenBefore, rec.uci, pvAfter);
    const sac = sacKnown ?? 0;
    const label = classify({
      inBook: false,
      playedBest: best.pv[0] === rec.uci,
      wBest: winChance(best),
      wAfter,
      wSecond: second ? winChance(second) : undefined,
      wAlt: alt ? winChance(alt) : undefined,
      sacrifice: sac,
      prevOpponent: i > 0 ? this.store.moves[i - 1].label : undefined,
    });
    // A move that gives up material is checked deeper before its label is fixed,
    // and every label waits for a second engine line (Great and Brilliant need it).
    const firm = sac >= 2 ? SAC_FIRM_DEPTH : FIRM_DEPTH;
    if (firm > FIRM_DEPTH) {
      this.entry(rec.fenBefore, liveFen, 2, firm);
      if (!res.over) this.entry(rec.fenAfter, liveFen, 1, firm);
    }
    // A search that ended at its time cap is final at the depth it reached.
    const provisional =
      sacKnown === undefined ||
      !this.settled(before, rec.fenBefore, 2, firm) ||
      (!!after && !this.settled(after, rec.fenAfter, 1, firm));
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
