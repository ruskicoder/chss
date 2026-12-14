// Pattern detectors. Each one is CHSS's own rule, written from the standard definition
// (see PATTERNS.md, section 2.4). A detector names a move only when its rule holds; for
// material-winning motifs the engine's line after the move must show the win. Names,
// on/off and thresholds come from patterns/motifs.json (PatternData).

import { Chess, type Move } from 'chess.js';
import {
  attackers,
  attacksFrom,
  direction,
  fileOf,
  firstTwo,
  kingSquare,
  material,
  neighbours,
  other,
  parseGrid,
  pieceSets,
  rankOf,
  slideDirs,
  sqIndex,
  VALUE,
  without,
  type Color,
  type Grid,
  type PieceType,
} from './board';
import { MATE_IDS, type DetectorId, type MateId, type MotifConfig, type PatternData } from './spec.mts';

export interface MoveInput {
  /** The position before the move. */
  fen: string;
  /** The move, in UCI. */
  uci: string;
  /** The engine's line after the move (the opponent's reply first); may be empty. */
  pv: string[];
  /** The move is an engine choice, or a played move the Coach did not call bad. Sacrifices need it. */
  sound: boolean;
}

interface Ply {
  move: Move;
  grid: Grid;
  check: boolean;
  mate: boolean;
}

/** The move and its engine line, replayed lazily. */
class Line {
  readonly before: Grid;
  readonly mover: Color;
  private chess: Chess;
  private plies: Ply[] = [];
  private ended = false;

  constructor(
    readonly fen: string,
    private ucis: string[],
  ) {
    this.chess = new Chess(fen);
    this.before = parseGrid(fen);
    this.mover = this.chess.turn();
  }

  /** Ply k (0 = the move itself), or undefined if the line is shorter or has an illegal move. */
  ply(k: number): Ply | undefined {
    while (this.plies.length <= k && !this.ended) {
      const u = this.ucis[this.plies.length];
      if (!u || this.chess.isGameOver()) {
        this.ended = true;
        break;
      }
      let move: Move;
      try {
        move = this.chess.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });
      } catch {
        this.ended = true;
        break;
      }
      this.plies.push({ move, grid: parseGrid(this.chess.fen()), check: this.chess.inCheck(), mate: this.chess.isCheckmate() });
    }
    return this.plies[k];
  }

  /** Index of the last ply that exists, up to `limit`. */
  last(limit: number): number {
    let k = -1;
    while (k < limit && this.ply(k + 1)) k++;
    return k;
  }

  fenAfterMove(): string {
    const c = new Chess(this.fen);
    c.move(this.ply(0)!.move.san);
    return c.fen();
  }

  /** Mover's material change from before the move to after ply k; a mate by the mover counts as a big win. */
  gain(k: number): number {
    for (let i = 0; i <= k; i++) {
      const p = this.ply(i);
      if (!p) break;
      if (p.mate) return i % 2 === 0 ? 100 : -100;
    }
    const p = this.ply(k);
    if (!p) return 0;
    return material(p.grid, this.mover) - material(this.before, this.mover);
  }
}

const sq = (name: string) => sqIndex(name);
const typeAfter = (m: Move): PieceType => (m.promotion ?? m.piece) as PieceType;
const backRank = (c: Color) => (c === 'w' ? 0 : 7);
/** Rank index counted from `c`'s own side (0 = its first rank). */
const relRank = (s: number, c: Color) => (c === 'w' ? rankOf(s) : 7 - rankOf(s));
const isCastle = (m: Move) => m.flags.includes('k') || m.flags.includes('q');

function num(cfg: MotifConfig, key: string, fallback: number): number {
  const v = cfg[key];
  return typeof v === 'number' ? v : fallback;
}

// Mate patterns -------------------------------------------------------------------------

/** Mate patterns of a checkmated position. `loser` is the side that is mated. */
export function matePatterns(g: Grid, loser: Color): MateId[] {
  const win = other(loser);
  const k = kingSquare(g, loser);
  if (k < 0) return [];
  const checkers = attackers(g, k, win);
  if (checkers.length !== 1) return [];
  const c = checkers[0];
  const ct = g[c]!.type;
  const own = (s: number) => g[s]?.color === loser;
  const open = without(g, k);
  const covered = (s: number) => attackers(open, s, win).length > 0;
  const nb = neighbours(k);
  const adjacent = nb.includes(c);
  const out: MateId[] = [];

  if (ct === 'n' && nb.every(own)) out.push('smotheredMate');

  if ((ct === 'r' || ct === 'q') && rankOf(k) === backRank(loser) && rankOf(c) === rankOf(k) && !adjacent) {
    const forward = nb.filter((s) => rankOf(s) !== rankOf(k));
    if (forward.every((s) => own(s) || covered(s)) && forward.some(own)) out.push('backRankMate');
  }

  if ((ct === 'r' || ct === 'q') && (fileOf(k) === 0 || fileOf(k) === 7) && fileOf(c) === fileOf(k)) {
    const side = nb.filter((s) => fileOf(s) !== fileOf(k));
    const byKnight = (s: number) => attackers(open, s, win).some((a) => g[a]!.type === 'n');
    if (side.every((s) => own(s) || byKnight(s)) && side.some(own) && side.some((s) => !own(s) && byKnight(s))) out.push('anastasiaMate');
  }

  const orthogonal = fileOf(c) === fileOf(k) || rankOf(c) === rankOf(k);
  if (ct === 'r' && [0, 7, 56, 63].includes(k) && adjacent && orthogonal) {
    const knights = attackers(g, c, win).filter((a) => g[a]!.type === 'n');
    const otherSide = nb.find((s) => s !== c && (fileOf(s) === fileOf(k) || rankOf(s) === rankOf(k)));
    if (otherSide !== undefined && knights.some((n) => attacksFrom(g, n).includes(otherSide))) out.push('arabianMate');
  }

  if (ct === 'b') {
    const family = (from: number, to: number) => {
      const d = direction(from, to)!;
      return d[0] * d[1];
    };
    const mine = family(c, k);
    for (let b2 = 0; b2 < 64; b2++) {
      if (b2 === c || g[b2]?.type !== 'b' || g[b2]!.color !== win) continue;
      const free = nb.filter((s) => !own(s));
      const bishopsCover = free.every((s) => {
        const a = attackers(open, s, win);
        return a.includes(c) || a.includes(b2);
      });
      const fams = new Set(free.filter((s) => attacksFrom(open, b2).includes(s)).map((s) => family(b2, s)));
      if (!bishopsCover || fams.size !== 1) continue;
      out.push(fams.has(mine) ? 'doubleBishopMate' : 'bodenMate');
      break;
    }
  }

  if (ct === 'q' && adjacent && fileOf(c) !== fileOf(k) && rankOf(c) !== rankOf(k)) {
    const dx = fileOf(c) - fileOf(k);
    const dy = rankOf(c) - rankOf(k);
    const a = fileOf(k) - dx >= 0 && fileOf(k) - dx < 8 ? k - dx : -1;
    const b = rankOf(k) - dy >= 0 && rankOf(k) - dy < 8 ? k - dy * 8 : -1;
    if (a >= 0 && b >= 0 && own(a) && own(b)) out.push('dovetailMate');
  }

  if (ct === 'q' && rankOf(k) === backRank(loser) && fileOf(c) === fileOf(k) && !adjacent) {
    const sides = nb.filter((s) => rankOf(s) === rankOf(k));
    if (sides.length === 2 && sides.every(own)) out.push('epauletteMate');
  }
  return out;
}

// Endgame positions ----------------------------------------------------------------------

/** The side with king, rook and pawn against king and rook, or null for any other material. */
function rookPawnSide(g: Grid): Color | null {
  const s = pieceSets(g);
  if (s.w === 'pr' && s.b === 'r') return 'w';
  if (s.b === 'pr' && s.w === 'r') return 'b';
  return null;
}

export function isLucena(g: Grid): boolean {
  const a = rookPawnSide(g);
  if (!a) return false;
  const d = other(a);
  const p = g.findIndex((x) => x?.type === 'p');
  const r = g.findIndex((x) => x?.type === 'r' && x.color === a);
  if (relRank(p, a) !== 6 || fileOf(p) === 0 || fileOf(p) === 7) return false;
  if (kingSquare(g, a) !== p + (a === 'w' ? 8 : -8)) return false;
  const dk = kingSquare(g, d);
  if (Math.abs(fileOf(dk) - fileOf(p)) < 2) return false;
  const lo = Math.min(fileOf(dk), fileOf(p));
  const hi = Math.max(fileOf(dk), fileOf(p));
  return fileOf(r) > lo && fileOf(r) < hi;
}

export function isPhilidor(g: Grid): boolean {
  const a = rookPawnSide(g);
  if (!a) return false;
  const d = other(a);
  const p = g.findIndex((x) => x?.type === 'p');
  const dr = g.findIndex((x) => x?.type === 'r' && x.color === d);
  const dk = kingSquare(g, d);
  return (
    relRank(p, a) <= 4 &&
    relRank(kingSquare(g, a), a) <= 4 &&
    Math.abs(fileOf(dk) - fileOf(p)) <= 1 &&
    relRank(dk, a) >= 6 &&
    relRank(dr, a) === 5
  );
}

// Back-rank threat ------------------------------------------------------------------------

/** True if the side to move in `fen` has a back-rank mate in one. */
function hasBackRankMate(fen: string): boolean {
  let c: Chess;
  try {
    c = new Chess(fen);
  } catch {
    return false;
  }
  const mover = c.turn();
  const loser = other(mover);
  const g = parseGrid(fen);
  const k = kingSquare(g, loser);
  if (k < 0 || rankOf(k) !== backRank(loser)) return false;
  for (const m of c.moves({ verbose: true })) {
    if ((m.piece !== 'r' && m.piece !== 'q') || rankOf(sq(m.to)) !== backRank(loser) || !m.san.endsWith('#')) continue;
    c.move(m);
    const mated = matePatterns(parseGrid(c.fen()), loser).includes('backRankMate');
    c.undo();
    if (mated) return true;
  }
  return false;
}

/** The position with the other side to move and no en passant square. */
function passTurn(fen: string): string {
  const p = fen.split(' ');
  p[1] = p[1] === 'w' ? 'b' : 'w';
  p[3] = '-';
  return p.join(' ');
}

// Move detectors -----------------------------------------------------------------------------

type Detector = (l: Line, cfg: MotifConfig, input: MoveInput) => boolean;

const defended = (g: Grid, s: number, by: Color) => attackers(g, s, by).length > 0;

const fork: Detector = (l, cfg) => {
  const m = l.ply(0)!.move;
  if (isCastle(m)) return false;
  const a = l.ply(0)!.grid;
  const to = sq(m.to);
  const t = typeAfter(m);
  const opp = other(l.mover);
  const minValue = num(cfg, 'minValue', 3);
  const targets = attacksFrom(a, to).filter((s) => {
    const p = a[s];
    if (!p || p.color !== opp) return false;
    if (p.type === 'k') return true;
    if (VALUE[p.type] < minValue) return false;
    return VALUE[p.type] > VALUE[t] || !defended(a, s, opp);
  });
  if (targets.length < 2) return false;
  const next = l.ply(2);
  if (!next || sq(next.move.from) !== to || !next.move.captured || !targets.includes(sq(next.move.to))) return false;
  return l.gain(l.last(3)) >= num(cfg, 'minGain', 2);
};

const skewer: Detector = (l, cfg) => {
  const m = l.ply(0)!.move;
  const a = l.ply(0)!.grid;
  const to = sq(m.to);
  const opp = other(l.mover);
  const minValue = num(cfg, 'minValue', 3);
  for (const [df, dr] of slideDirs(typeAfter(m))) {
    const [front, back] = firstTwo(a, to, df, dr);
    if (back === undefined || a[front]!.color !== opp || a[back]!.color !== opp) continue;
    const fv = VALUE[a[front]!.type];
    const bv = VALUE[a[back]!.type];
    if (fv <= bv || bv < minValue) continue;
    const r1 = l.ply(1);
    const r2 = l.ply(2);
    if (!r1 || !r2 || sq(r1.move.from) !== front || sq(r2.move.to) !== back || !r2.move.captured) continue;
    if (l.gain(l.last(3)) >= num(cfg, 'minGain', 2)) return true;
  }
  return false;
};

/** Squares of `opp` pieces worth `minValue` or more that a `by` line piece pins (to the king, or to a more valuable piece if `relative`). */
function pinned(g: Grid, by: Color, minValue: number, onlyFrom?: number): number[] {
  const out: number[] = [];
  for (let s = 0; s < 64; s++) {
    if (g[s]?.color !== by || (onlyFrom !== undefined && s !== onlyFrom)) continue;
    for (const [df, dr] of slideDirs(g[s]!.type)) {
      const [a, b] = firstTwo(g, s, df, dr);
      if (b === undefined || g[a]!.color === by || g[b]!.color === by) continue;
      const av = VALUE[g[a]!.type];
      if (g[a]!.type === 'k' || av < minValue) continue;
      const toKing = g[b]!.type === 'k';
      if (toKing || (onlyFrom !== undefined && VALUE[g[b]!.type] > av)) out.push(a);
    }
  }
  return out;
}

const pin: Detector = (l, cfg) => {
  const m = l.ply(0)!.move;
  if (isCastle(m)) return false;
  const a = l.ply(0)!.grid;
  const to = sq(m.to);
  const minValue = num(cfg, 'minValue', 3);
  // Pins the moved piece makes, and pieces pinned to their king that the moved piece now attacks.
  const made = pinned(a, l.mover, minValue, to);
  const exploited = pinned(a, l.mover, minValue).filter((s) => attacksFrom(a, to).includes(s) && !attacksFrom(l.before, sq(m.from)).includes(s));
  const targets = new Set([...made, ...exploited]);
  if (!targets.size) return false;
  for (const k of [2, 4]) {
    const p = l.ply(k);
    if (!p) break;
    if (p.move.captured && targets.has(sq(p.move.to))) return l.gain(l.last(k + 1)) >= num(cfg, 'minGain', 2);
  }
  return false;
};

const discoveredAttack: Detector = (l, cfg) => {
  const m = l.ply(0)!.move;
  if (isCastle(m)) return false;
  const a = l.ply(0)!.grid;
  const from = sq(m.from);
  const to = sq(m.to);
  const opp = other(l.mover);
  const minValue = num(cfg, 'minValue', 3);
  const targets: number[] = [];
  for (let d = 0; d < 64; d++) {
    if (d === to || a[d]?.color !== l.mover || !slideDirs(a[d]!.type).length) continue;
    for (const t of attacksFrom(a, d)) {
      const p = a[t];
      if (!p || p.color !== opp || p.type === 'k' || attacksFrom(l.before, d).includes(t)) continue;
      const dir = direction(d, t);
      const opened = dir && direction(d, from)?.join() === dir.join() && Math.max(Math.abs(fileOf(from) - fileOf(d)), Math.abs(rankOf(from) - rankOf(d))) < Math.max(Math.abs(fileOf(t) - fileOf(d)), Math.abs(rankOf(t) - rankOf(d)));
      if (!opened) continue;
      if (VALUE[p.type] > VALUE[a[d]!.type] || (VALUE[p.type] >= minValue && !defended(a, t, opp))) targets.push(t);
    }
  }
  if (!targets.length) return false;
  const next = l.ply(2);
  if (!next || !next.move.captured) return false;
  if (!targets.includes(sq(next.move.to)) && sq(next.move.from) !== to) return false;
  return l.gain(l.last(3)) >= num(cfg, 'minGain', 2);
};

const removingDefender: Detector = (l, cfg) => {
  const m = l.ply(0)!.move;
  if (!m.captured) return false;
  const b = l.before;
  const d = sq(m.to);
  const opp = other(l.mover);
  const minValue = num(cfg, 'minValue', 3);
  const next = l.ply(2);
  if (!next || !next.move.captured) return false;
  const t = sq(next.move.to);
  const p = b[t];
  if (t === d || !p || p.color !== opp || p.type === 'k' || VALUE[p.type] < minValue || next.move.captured !== p.type) return false;
  const defenders = attackers(b, t, opp);
  if (defenders.length !== 1 || defenders[0] !== d || !attackers(b, t, l.mover).length) return false;
  return l.gain(l.last(3)) >= num(cfg, 'minGain', 2);
};

const checkers = (l: Line) => {
  const a = l.ply(0)!.grid;
  return attackers(a, kingSquare(a, other(l.mover)), l.mover);
};

const doubleCheck: Detector = (l) => l.ply(0)!.check && checkers(l).length >= 2;

const discoveredCheck: Detector = (l) => {
  const m = l.ply(0)!.move;
  if (!l.ply(0)!.check || isCastle(m)) return false;
  const c = checkers(l);
  return c.length === 1 && c[0] !== sq(m.to);
};

const greekGift: Detector = (l, _cfg, input) => {
  const m = l.ply(0)!.move;
  if (!input.sound || m.piece !== 'b' || m.captured !== 'p' || !l.ply(0)!.check) return false;
  const white = l.mover === 'w';
  if (m.to !== (white ? 'h7' : 'h2')) return false;
  const a = l.ply(0)!.grid;
  return kingSquare(a, other(l.mover)) === sq(white ? 'g8' : 'g1') && !defended(a, sq(m.to), l.mover);
};

/** Pieces each side captured over plies 0..k (pawns as 'p'). */
function captures(l: Line, k: number): { gained: string; lost: string } {
  let gained = '';
  let lost = '';
  for (let i = 0; i <= k; i++) {
    const p = l.ply(i);
    if (!p) break;
    if (p.move.captured) {
      if (i % 2 === 0) gained += p.move.captured;
      else lost += p.move.captured;
    }
  }
  return { gained, lost };
}

const exchangeSacrifice: Detector = (l, _cfg, input) => {
  if (!input.sound) return false;
  const { gained, lost } = captures(l, 2);
  const pieces = (s: string) => s.replace(/p/g, '');
  const pawns = (s: string) => s.length - pieces(s).length;
  return pieces(lost) === 'r' && (pieces(gained) === 'n' || pieces(gained) === 'b') && pawns(gained) - pawns(lost) <= 1;
};

const queenSacrifice: Detector = (l, cfg, input) => {
  if (!input.sound) return false;
  for (const k of [1, 3]) {
    const p = l.ply(k);
    if (!p) return false;
    if (p.move.captured !== 'q') continue;
    if (captures(l, k + 1).gained.includes('q')) return false;
    const lastPly = l.last(40);
    if (l.ply(lastPly)?.mate && lastPly % 2 === 0) return true;
    return l.gain(l.last(k + 1)) <= -num(cfg, 'minGain', 4);
  }
  return false;
};

const backRankThreat: Detector = (l) => {
  if (l.ply(0)!.check) return false;
  const a = l.ply(0)!.grid;
  const loser = other(l.mover);
  const k = kingSquare(a, loser);
  if (rankOf(k) !== backRank(loser) || !a.some((p) => p && p.color === l.mover && (p.type === 'r' || p.type === 'q'))) return false;
  return hasBackRankMate(passTurn(l.fenAfterMove())) && !hasBackRankMate(l.fen);
};

const opposition: Detector = (l) => {
  const m = l.ply(0)!.move;
  if (m.piece !== 'k' || isCastle(m)) return false;
  const a = l.ply(0)!.grid;
  const s = pieceSets(a);
  if (/[^p]/.test(s.w + s.b) || !(s.w + s.b).length) return false;
  const wk = kingSquare(a, 'w');
  const bk = kingSquare(a, 'b');
  const df = Math.abs(fileOf(wk) - fileOf(bk));
  const dr = Math.abs(rankOf(wk) - rankOf(bk));
  return (df === 0 && [2, 4, 6].includes(dr)) || (dr === 0 && [2, 4, 6].includes(df)) || (df === 2 && dr === 2);
};

const lucena: Detector = (l) => isLucena(l.ply(0)!.grid) && !isLucena(l.before);
const philidor: Detector = (l) => isPhilidor(l.ply(0)!.grid) && !isPhilidor(l.before);
const enPassant: Detector = (l) => l.ply(0)!.move.flags.includes('e');
const underPromotion: Detector = (l) => ['n', 'b', 'r'].includes(l.ply(0)!.move.promotion ?? '');
const promotion: Detector = (l) => l.ply(0)!.move.promotion === 'q';
const castling: Detector = (l) => isCastle(l.ply(0)!.move);

const MOVE_DETECTORS: Record<Exclude<DetectorId, MateId>, Detector> = {
  doubleCheck,
  discoveredCheck,
  greekGift,
  queenSacrifice,
  exchangeSacrifice,
  fork,
  skewer,
  pin,
  discoveredAttack,
  removingDefender,
  backRankThreat,
  lucena,
  philidor,
  opposition,
  enPassant,
  underPromotion,
  promotion,
  castling,
};

const isMate = (id: DetectorId): id is MateId => (MATE_IDS as readonly string[]).includes(id);

/**
 * The detectors that match a move, in motifs.json order, only those switched on. A move
 * that mates, or whose engine line ends in a mate by the mover within the detector's
 * maxPlies, gets the pattern of that mate. Returns [] for an illegal move.
 */
export function detectMove(input: MoveInput, data: PatternData): DetectorId[] {
  let l: Line;
  try {
    l = new Line(input.fen, [input.uci, ...input.pv]);
  } catch {
    return [];
  }
  if (!l.ply(0)) return [];
  const on = data.order.filter((id) => data.motifs[id]?.on);
  const out: DetectorId[] = [];
  // The first mate by the mover in the line, within the longest maxPlies of the mate detectors that are on.
  const mateIds = on.filter(isMate);
  let mate: { ply: number; ids: MateId[] } | null = null;
  if (mateIds.length) {
    const limit = Math.max(...mateIds.map((id) => num(data.motifs[id], 'maxPlies', 1)));
    for (let k = 0; k < limit; k += 2) {
      const p = l.ply(k);
      if (!p) break;
      if (p.mate) {
        mate = { ply: k, ids: matePatterns(p.grid, other(l.mover)) };
        break;
      }
      if (!l.ply(k + 1) || l.ply(k + 1)!.mate) break;
    }
  }
  for (const id of on) {
    if (isMate(id)) {
      if (mate && mate.ids.includes(id) && mate.ply < num(data.motifs[id], 'maxPlies', 1)) out.push(id);
    } else if (MOVE_DETECTORS[id](l, data.motifs[id], input)) out.push(id);
  }
  return out;
}

/** Position patterns of the position itself (shown in the Analysis tab). */
export function detectPosition(fen: string, data: PatternData): DetectorId[] {
  const g = parseGrid(fen);
  const out: DetectorId[] = [];
  for (const id of data.order) {
    if (!data.motifs[id]?.on) continue;
    if (id === 'lucena' && isLucena(g)) out.push(id);
    if (id === 'philidor' && isPhilidor(g)) out.push(id);
  }
  return out;
}
