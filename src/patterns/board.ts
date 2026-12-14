// A small board model for the pattern detectors: squares, attacks, rays and material.
// Squares are 0..63, a1 = 0, h1 = 7, a8 = 56. chess.js decides legality and mate; this
// file answers geometry questions (who attacks what, what stands behind what).

export type Color = 'w' | 'b';
export type PieceType = 'p' | 'n' | 'b' | 'r' | 'q' | 'k';
export interface Piece {
  type: PieceType;
  color: Color;
}
export type Grid = (Piece | null)[];

/** Piece values in pawns. The king's is high so that "worth more than" always holds for it. */
export const VALUE: Record<PieceType, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };

export const fileOf = (sq: number) => sq & 7;
export const rankOf = (sq: number) => sq >> 3;
export const sqName = (sq: number) => String.fromCharCode(97 + fileOf(sq)) + (rankOf(sq) + 1);
export const sqIndex = (name: string) => (name.charCodeAt(1) - 49) * 8 + (name.charCodeAt(0) - 97);
export const other = (c: Color): Color => (c === 'w' ? 'b' : 'w');
const at = (f: number, r: number) => (f >= 0 && f < 8 && r >= 0 && r < 8 ? r * 8 + f : -1);

export const ORTHO: [number, number][] = [[1, 0], [-1, 0], [0, 1], [0, -1]];
export const DIAG: [number, number][] = [[1, 1], [-1, -1], [1, -1], [-1, 1]];
const KNIGHT: [number, number][] = [[1, 2], [2, 1], [2, -1], [1, -2], [-1, -2], [-2, -1], [-2, 1], [-1, 2]];
const KING: [number, number][] = [...ORTHO, ...DIAG];

/** The placement field of a FEN as a grid. */
export function parseGrid(fen: string): Grid {
  const g: Grid = new Array(64).fill(null);
  const rows = fen.split(' ')[0].split('/');
  rows.forEach((row, i) => {
    let f = 0;
    for (const ch of row) {
      if (ch >= '1' && ch <= '8') f += +ch;
      else {
        const lower = ch.toLowerCase() as PieceType;
        g[(7 - i) * 8 + f] = { type: lower, color: ch === lower ? 'b' : 'w' };
        f++;
      }
    }
  });
  return g;
}

export function neighbours(sq: number): number[] {
  const out: number[] = [];
  for (const [df, dr] of KING) {
    const s = at(fileOf(sq) + df, rankOf(sq) + dr);
    if (s >= 0) out.push(s);
  }
  return out;
}

/** Squares the piece on `sq` attacks (for sliders, up to and including the first piece). */
export function attacksFrom(g: Grid, sq: number): number[] {
  const p = g[sq];
  if (!p) return [];
  const f = fileOf(sq);
  const r = rankOf(sq);
  const out: number[] = [];
  const steps = (list: [number, number][]) => {
    for (const [df, dr] of list) {
      const s = at(f + df, r + dr);
      if (s >= 0) out.push(s);
    }
  };
  const slide = (list: [number, number][]) => {
    for (const [df, dr] of list) {
      for (let k = 1; ; k++) {
        const s = at(f + df * k, r + dr * k);
        if (s < 0) break;
        out.push(s);
        if (g[s]) break;
      }
    }
  };
  switch (p.type) {
    case 'p':
      steps(p.color === 'w' ? [[1, 1], [-1, 1]] : [[1, -1], [-1, -1]]);
      break;
    case 'n':
      steps(KNIGHT);
      break;
    case 'k':
      steps(KING);
      break;
    case 'b':
      slide(DIAG);
      break;
    case 'r':
      slide(ORTHO);
      break;
    case 'q':
      slide([...ORTHO, ...DIAG]);
      break;
  }
  return out;
}

/** Squares of `color`'s pieces that attack `sq`. */
export function attackers(g: Grid, sq: number, color: Color): number[] {
  const out: number[] = [];
  for (let s = 0; s < 64; s++) if (g[s]?.color === color && attacksFrom(g, s).includes(sq)) out.push(s);
  return out;
}

export function kingSquare(g: Grid, color: Color): number {
  return g.findIndex((p) => p?.type === 'k' && p.color === color);
}

/** The squares from `sq` in direction (df, dr) to the edge of the board. */
export function ray(sq: number, df: number, dr: number): number[] {
  const out: number[] = [];
  for (let k = 1; ; k++) {
    const s = at(fileOf(sq) + df * k, rankOf(sq) + dr * k);
    if (s < 0) return out;
    out.push(s);
  }
}

/** Line directions a piece slides in. */
export function slideDirs(type: PieceType): [number, number][] {
  return type === 'b' ? DIAG : type === 'r' ? ORTHO : type === 'q' ? [...ORTHO, ...DIAG] : [];
}

/** The first two pieces met from `sq` along (df, dr), with their squares. */
export function firstTwo(g: Grid, sq: number, df: number, dr: number): number[] {
  const out: number[] = [];
  for (const s of ray(sq, df, dr)) {
    if (g[s]) {
      out.push(s);
      if (out.length === 2) break;
    }
  }
  return out;
}

/** Direction (unit step) from a to b if they share a file, rank or diagonal; null otherwise. */
export function direction(a: number, b: number): [number, number] | null {
  const df = fileOf(b) - fileOf(a);
  const dr = rankOf(b) - rankOf(a);
  if (df === 0 && dr === 0) return null;
  if (df !== 0 && dr !== 0 && Math.abs(df) !== Math.abs(dr)) return null;
  return [Math.sign(df), Math.sign(dr)];
}

/** Material of `color` minus the other side's, in pawns (kings not counted). */
export function material(g: Grid, color: Color): number {
  let t = 0;
  for (const p of g) if (p && p.type !== 'k') t += (p.color === color ? 1 : -1) * VALUE[p.type];
  return t;
}

/** The grid with the piece on `sq` removed (for x-ray coverage through a king). */
export function without(g: Grid, sq: number): Grid {
  const c = g.slice();
  c[sq] = null;
  return c;
}

/** Pieces other than kings, by colour and type, e.g. { w: 'rp', b: 'r' } sorted. */
export function pieceSets(g: Grid): Record<Color, string> {
  const out: Record<Color, string[]> = { w: [], b: [] };
  for (const p of g) if (p && p.type !== 'k') out[p.color].push(p.type);
  return { w: out.w.sort().join(''), b: out.b.sort().join('') };
}
