// Piece styles. Each set is a folder of twelve SVGs (wK.svg ... bP.svg) under
// public/pieces/, except cburnett, which comes with chessground's CSS.
// Sources and licences: NOTICE.md. This module is plain data plus a CSS
// builder, so settings.ts can import it without touching the DOM.

export interface PieceSetInfo {
  id: string;
  name: string;
  /** Folder under public/pieces/. None for cburnett (chessground's own CSS). */
  dir?: string;
  /** True when the CSS for this set is a static file (src/ui/pieces-chss*.css) rather than generated. */
  staticCss?: boolean;
  /** Author and licence, shown as the card's tooltip. */
  credit: string;
}

export const PIECE_SETS: readonly PieceSetInfo[] = [
  { id: 'chss-modern', name: 'CHSS modern (default)', dir: 'chss-modern', staticCss: true, credit: "CHSS modern, the leader's drawings, GPL-3.0" },
  { id: 'chss-classic', name: 'CHSS classic', dir: 'chss', staticCss: true, credit: 'CHSS classic, original, GPL-3.0' },
  { id: 'chss-flat', name: 'CHSS Flat', dir: 'chss-flat', staticCss: true, credit: 'CHSS, original, GPL-3.0' },
  { id: 'chss-outline', name: 'CHSS Outline', dir: 'chss-outline', staticCss: true, credit: 'CHSS, original, GPL-3.0' },
  { id: 'cburnett', name: 'cburnett', credit: 'Colin M.L. Burnett, GPL-2.0-or-later' },
  { id: 'chessnut', name: 'Chessnut', dir: 'chessnut', credit: 'Alexis Luengas, Apache-2.0' },
  { id: 'fantasy', name: 'Fantasy', dir: 'fantasy', credit: 'Maurizio Monge, MIT' },
  { id: 'spatial', name: 'Spatial', dir: 'spatial', credit: 'Maurizio Monge, MIT' },
  { id: 'celtic', name: 'Celtic', dir: 'celtic', credit: 'Maurizio Monge, MIT' },
  { id: 'firi', name: 'Firi', dir: 'firi', credit: 'James Faure, CC BY 4.0' },
  { id: 'shapes', name: 'Shapes', dir: 'shapes', credit: 'flugsio, CC BY-SA 4.0' },
];

// The id 'chss' (the classic set when it was the only CHSS set) is no longer
// listed, so a stored 'chss' falls back to this default.
export const DEFAULT_PIECE_SET = 'chss-modern';

export function pieceSetById(id: string): PieceSetInfo | undefined {
  return PIECE_SETS.find((s) => s.id === id);
}

/** The class that switches an element (and everything inside it) to a set; none for cburnett. */
export function pieceClass(id: string): string | null {
  const s = pieceSetById(id);
  return s?.dir ? `pieces-${s.id}` : null;
}

const ROLES = { king: 'K', queen: 'Q', rook: 'R', bishop: 'B', knight: 'N', pawn: 'P' } as const;

/**
 * CSS for every set without a static stylesheet. Like pieces-chss-modern.css, a rule
 * applies under an ancestor with the set's class, or on a .cg-wrap that has it.
 */
export function pieceSetCss(base: string): string {
  const out: string[] = [];
  for (const s of PIECE_SETS) {
    if (!s.dir || s.staticCss) continue;
    const cls = `pieces-${s.id}`;
    for (const color of ['white', 'black'] as const)
      for (const [role, letter] of Object.entries(ROLES)) {
        const sel = `piece.${role}.${color}`;
        out.push(`.${cls} .cg-wrap ${sel},.${cls}.cg-wrap ${sel}{background-image:url('${base}pieces/${s.dir}/${color[0]}${letter}.svg')}`);
      }
  }
  return out.join('\n');
}
