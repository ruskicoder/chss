// Move label icons: symbol and colour, as HTML badges (history, feedback) and
// as SVG for the board's destination square.

import type { Label } from '../game/store';
import { LABEL_NAME } from '../game/coach';

export const LABEL_STYLE: Record<Label, { sym: string; color: string }> = {
  brilliant: { sym: '!!', color: '#1a9e8c' },
  great: { sym: '!', color: '#4f82ad' },
  best: { sym: '★', color: '#5f8f2f' },
  excellent: { sym: '✓', color: '#6f9a2a' },
  good: { sym: '✓', color: '#6f8a62' },
  book: { sym: 'book', color: '#93714d' },
  inaccuracy: { sym: '?!', color: '#c9961a' },
  mistake: { sym: '?', color: '#d0711a' },
  blunder: { sym: '??', color: '#c4302a' },
  miss: { sym: '✕', color: '#d24b3d' },
};

const BOOK_PATH = 'M2 3c2-1 4-1 6 .6C10 2 12 2 14 3v10c-2-1-4-1-6 .6C6 12 4 12 2 13z';

export function badgeHTML(label: Label, size = 18, provisional = false): string {
  const l = LABEL_STYLE[label];
  const inner =
    l.sym === 'book'
      ? `<svg viewBox="0 0 16 16" width="62%" height="62%" fill="#fff" aria-hidden="true"><path d="${BOOK_PATH}"/><path d="M8 3.6v10" stroke="${l.color}" stroke-width="1"/></svg>`
      : `<span aria-hidden="true">${l.sym}</span>`;
  const title = LABEL_NAME[label] + (provisional ? ' (checking)' : '');
  return `<span class="mv-badge${provisional ? ' prov' : ''}" role="img" aria-label="${title}" title="${title}" style="--bc:${l.color};--bs:${size}px">${inner}</span>`;
}

/** SVG for chessground's customSvg (viewBox 0 0 100 100 = one square). Drawn in the top-right corner. */
export function badgeSvg(label: Label): string {
  const l = LABEL_STYLE[label];
  const cx = 80;
  const cy = 20;
  const r = 19;
  // Dark outer ring keeps the badge visible on light squares, white ring on dark ones.
  const circle = `<circle cx="${cx}" cy="${cy}" r="${r + 2.5}" fill="rgba(0,0,0,.6)"/><circle cx="${cx}" cy="${cy}" r="${r}" fill="${l.color}" stroke="#fff" stroke-width="2.5"/>`;
  if (l.sym === 'book') {
    return `${circle}<g transform="translate(${cx - 12},${cy - 12}) scale(1.5)"><path d="${BOOK_PATH}" fill="#fff"/><path d="M8 3.6v10" stroke="${l.color}" stroke-width="1"/></g>`;
  }
  const fs = l.sym.length > 1 ? 21 : 25;
  return `${circle}<text x="${cx}" y="${cy + fs * 0.36}" text-anchor="middle" font-family="system-ui,sans-serif" font-weight="800" font-size="${fs}" fill="#fff">${l.sym}</text>`;
}
