// UCI output parsing. Scores are from the side to move's point of view, as
// Stockfish reports them.

export type Uci = string;

export interface Score {
  cp?: number;
  mate?: number;
}

export interface Line extends Score {
  multipv: number;
  depth: number;
  pv: Uci[];
  /** Set when the score is only a lower or upper bound (aspiration window). */
  bound?: 'lower' | 'upper';
}

/** Parses an `info` line that carries a score and a pv. Returns null for any other line. */
export function parseInfo(line: string): Line | null {
  if (!line.startsWith('info ')) return null;
  const t = line.split(/\s+/);
  let depth = -1;
  let multipv = 1;
  let cp: number | undefined;
  let mate: number | undefined;
  let bound: Line['bound'];
  let pv: Uci[] | null = null;
  for (let i = 1; i < t.length; i++) {
    switch (t[i]) {
      case 'depth':
        depth = parseInt(t[++i], 10);
        break;
      case 'multipv':
        multipv = parseInt(t[++i], 10);
        break;
      case 'score':
        if (t[i + 1] === 'cp') cp = parseInt(t[i + 2], 10);
        else if (t[i + 1] === 'mate') mate = parseInt(t[i + 2], 10);
        i += 2;
        if (t[i + 1] === 'lowerbound' || t[i + 1] === 'upperbound') {
          bound = t[++i] === 'lowerbound' ? 'lower' : 'upper';
        }
        break;
      case 'pv':
        pv = t.slice(i + 1).filter((m) => m.length > 0);
        i = t.length;
        break;
      case 'string':
        return null;
      default:
        break;
    }
  }
  if (depth < 0 || !pv || pv.length === 0 || (cp === undefined && mate === undefined)) return null;
  if (!Number.isFinite(depth) || !Number.isFinite(multipv)) return null;
  const out: Line = { multipv, depth, pv };
  if (cp !== undefined && Number.isFinite(cp)) out.cp = cp;
  if (mate !== undefined && Number.isFinite(mate)) out.mate = mate;
  if (out.cp === undefined && out.mate === undefined) return null;
  if (bound) out.bound = bound;
  return out;
}

/** Parses `bestmove e2e4 [ponder e7e5]`. Returns { best: null } for `bestmove (none)`. */
export function parseBestMove(line: string): { best: Uci | null; ponder?: Uci } | null {
  const m = /^bestmove\s+(\S+)(?:\s+ponder\s+(\S+))?/.exec(line);
  if (!m) return null;
  const best = m[1] === '(none)' || m[1] === '0000' ? null : m[1];
  return m[2] ? { best, ponder: m[2] } : { best };
}

/** Flips a side-to-move score to White's point of view. */
export function toWhite(s: Score, whiteToMove: boolean): Score {
  if (whiteToMove) return { ...s };
  const out: Score = {};
  if (s.cp !== undefined) out.cp = -s.cp;
  if (s.mate !== undefined) out.mate = -s.mate;
  return out;
}

/** Formats a White-view score: +0.45, -1.20, M3, -M2. */
export function formatScore(s: Score): string {
  if (s.mate !== undefined) {
    if (s.mate === 0) return '#';
    return (s.mate < 0 ? '-M' : 'M') + Math.abs(s.mate);
  }
  const cp = s.cp ?? 0;
  const v = cp / 100;
  return (v > 0 ? '+' : v < 0 ? '-' : '') + Math.abs(v).toFixed(2);
}
