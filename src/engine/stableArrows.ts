// Stable, ranked best-move arrows from live analysis.
//
// Live analysis reports new lines every few milliseconds, and the top move
// often flips between equal moves as the search deepens. Drawing the raw top
// line makes the arrow jump. The stabiliser keeps the arrows it shows until
// a change is well founded:
//
// - Nothing is shown before depth MIN_DEPTH (unless the search is complete).
// - Lines are looked at once per new depth, not on every info line.
// - A new rank-1 move is promoted only at depth >= MIN_DEPTH (or when the
//   search is complete) and only if it is clearly better than the shown move
//   (MARGIN_CP centipawns, or a change in mate status) or it has been the
//   engine's top move at HOLD_DEPTHS depths in a row.
// - Ranks 2 and 3 keep their order unless the lower one becomes clearly
//   better; moves that leave the engine's lines are replaced.

import type { Line, Score, Uci } from './uci';

export const MAX_ARROWS = 3;

export interface StableOptions {
  minDepth: number;
  marginCp: number;
  holdDepths: number;
}

export const DEFAULT_STABLE: StableOptions = { minDepth: 12, marginCp: 15, holdDepths: 2 };

export interface RankedMove {
  uci: Uci;
  /** 1 is the strongest. */
  rank: number;
}

/** A score as one number for comparisons, side to move's view. Mates beat any centipawn score; shorter mates are better. */
export function scoreValue(s: Score): number {
  if (s.mate !== undefined) {
    if (s.mate > 0) return 100000 - s.mate;
    return -100000 - s.mate; // mate 0 or being mated: the longer, the better
  }
  return s.cp ?? 0;
}

function mateKind(s: Score): number {
  if (s.mate === undefined) return 0;
  return s.mate > 0 ? 1 : -1;
}

export class ArrowStabilizer {
  private fen: string | null = null;
  private shown: Uci[] = [];
  private lastDepth = -1;
  private candidate: Uci | null = null;
  private candidateHolds = 0;
  private opts: StableOptions;

  constructor(opts: Partial<StableOptions> = {}) {
    this.opts = { ...DEFAULT_STABLE, ...opts };
  }

  /** Forgets everything; the next update starts afresh. */
  reset(fen: string | null = null): void {
    this.fen = fen;
    this.shown = [];
    this.lastDepth = -1;
    this.candidate = null;
    this.candidateHolds = 0;
  }

  /** The position the arrows belong to. */
  get position(): string | null {
    return this.fen;
  }

  /** The arrows to draw now, strongest first. */
  get arrows(): RankedMove[] {
    return this.shown.map((uci, i) => ({ uci, rank: i + 1 }));
  }

  /** Rank (1..3) of a move among the arrows, or 0. */
  rankOf(uci: Uci): number {
    const i = this.shown.indexOf(uci);
    return i < 0 ? 0 : i + 1;
  }

  /**
   * Feeds the latest lines for `fen` (MultiPV order, side to move's view).
   * `complete` means the search has finished. `max` limits the arrows (the
   * MultiPV setting), never more than MAX_ARROWS. Returns true if the arrows changed.
   */
  update(fen: string, lines: Line[], complete = false, max = MAX_ARROWS): boolean {
    if (fen !== this.fen) this.reset(fen);
    const usable = lines.filter((l) => l && l.pv.length > 0 && !l.bound);
    if (!usable.length || usable[0].multipv !== 1) return false;
    const limit = Math.max(1, Math.min(MAX_ARROWS, max));
    const depth = usable[0].depth;
    // Once per depth: a restarted search (same position) is ignored until it gets deeper than before.
    if (!complete && depth <= this.lastDepth) return false;
    this.lastDepth = Math.max(this.lastDepth, depth);
    const ready = complete || depth >= this.opts.minDepth;
    if (!ready) return false;

    const before = this.shown.join(' ');
    const top = usable[0].pv[0];
    const scoreOf = (uci: Uci) => usable.find((l) => l.pv[0] === uci);

    if (!this.shown.length) {
      this.shown = [top];
    } else if (top === this.shown[0]) {
      this.candidate = null;
      this.candidateHolds = 0;
    } else {
      if (this.candidate === top) this.candidateHolds++;
      else {
        this.candidate = top;
        this.candidateHolds = 1;
      }
      const cur = scoreOf(this.shown[0]);
      const challenger = usable[0];
      const clearlyBetter =
        !cur ||
        mateKind(challenger) !== mateKind(cur) ||
        (mateKind(challenger) === 0 && scoreValue(challenger) - scoreValue(cur) >= this.opts.marginCp);
      if (complete || clearlyBetter || this.candidateHolds >= this.opts.holdDepths) {
        this.shown = [top, ...this.shown.filter((u) => u !== top)];
        this.candidate = null;
        this.candidateHolds = 0;
      }
    }

    // Ranks 2 and 3: keep the shown order while those moves stay in the lines.
    const rank1 = this.shown[0];
    const others = usable.filter((l) => l.pv[0] !== rank1).map((l) => l.pv[0]);
    const kept = this.shown.slice(1).filter((u) => others.includes(u));
    const rest = [...kept, ...others.filter((u) => !kept.includes(u))].slice(0, limit - 1);
    for (let i = 0; i + 1 < rest.length; i++) {
      const a = scoreOf(rest[i]);
      const b = scoreOf(rest[i + 1]);
      if (a && b && scoreValue(b) - scoreValue(a) >= this.opts.marginCp) [rest[i], rest[i + 1]] = [rest[i + 1], rest[i]];
    }
    this.shown = [rank1, ...rest].slice(0, limit);
    return this.shown.join(' ') !== before;
  }
}
