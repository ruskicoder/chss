import { existsSync, readFileSync, statSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { sanitize } from '../src/settings';
import { DEFAULT_PIECE_SET, PIECE_SETS, pieceClass, pieceSetCss } from '../src/ui/pieceSets';

const FILES = ['wK', 'wQ', 'wR', 'wB', 'wN', 'wP', 'bK', 'bQ', 'bR', 'bB', 'bN', 'bP'];

describe('piece styles', () => {
  it('offers CHSS modern first (the default), CHSS classic and its Flat and Outline styles, cburnett and the extra sets', () => {
    expect(DEFAULT_PIECE_SET).toBe('chss-modern');
    expect(PIECE_SETS[0]).toMatchObject({ id: 'chss-modern', name: 'CHSS modern (default)', dir: 'chss-modern' });
    expect(PIECE_SETS[1]).toMatchObject({ id: 'chss-classic', name: 'CHSS classic', dir: 'chss' });
    expect(PIECE_SETS.map((s) => s.id)).toEqual(['chss-modern', 'chss-classic', 'chss-flat', 'chss-outline', 'cburnett', 'chessnut', 'fantasy', 'spatial', 'celtic', 'firi', 'shapes']);
    expect(new Set(PIECE_SETS.map((s) => s.id)).size).toBe(PIECE_SETS.length);
  });

  it('remembers a known style and falls back to CHSS modern for anything else', () => {
    for (const s of PIECE_SETS) expect(sanitize({ pieces: s.id }).pieces).toBe(s.id);
    expect(sanitize({}).pieces).toBe('chss-modern');
    expect(sanitize({ pieces: 'merida' }).pieces).toBe('chss-modern');
    expect(sanitize({ pieces: 'mpchess' }).pieces).toBe('chss-modern');
    expect(sanitize({ pieces: 42 }).pieces).toBe('chss-modern');
    // 'chss' was the classic set's id while it was the default: it moves to the new default
    expect(sanitize({ pieces: 'chss' }).pieces).toBe('chss-modern');
  });

  it('ships twelve small SVGs with no scripts or external references for every set with a folder', () => {
    for (const s of PIECE_SETS) {
      if (!s.dir) continue;
      for (const f of FILES) {
        const p = `public/pieces/${s.dir}/${f}.svg`;
        expect(existsSync(p), p).toBe(true);
        expect(statSync(p).size, p).toBeLessThan(24 * 1024);
        const svg = readFileSync(p, 'utf8');
        expect(svg, p).not.toMatch(/<script|<image|href="(https?:)?\/\//i);
      }
    }
  });

  it('switches by class: none for cburnett, pieces-<id> otherwise', () => {
    expect(pieceClass('cburnett')).toBeNull();
    expect(pieceClass('chss-modern')).toBe('pieces-chss-modern');
    expect(pieceClass('chss-classic')).toBe('pieces-chss-classic');
    expect(pieceClass('chss')).toBeNull();
    expect(pieceClass('chss-flat')).toBe('pieces-chss-flat');
    expect(pieceClass('fantasy')).toBe('pieces-fantasy');
    expect(pieceClass('nope')).toBeNull();
  });

  it('generates rules for the sets without a static stylesheet, for both colours and all six pieces', () => {
    const css = pieceSetCss('/chss/');
    expect(css).toContain(".pieces-fantasy .cg-wrap piece.knight.black,.pieces-fantasy.cg-wrap piece.knight.black{background-image:url('/chss/pieces/fantasy/bN.svg')}");
    expect(css).not.toContain('pieces-chss');
    expect(css).not.toContain('cburnett');
    const generated = PIECE_SETS.filter((s) => s.dir && !s.staticCss).length;
    expect(css.split('\n')).toHaveLength(generated * 12);
  });

  it('has a static stylesheet for each CHSS style', () => {
    for (const s of PIECE_SETS.filter((x) => x.staticCss)) {
      const css = readFileSync(`src/ui/pieces-${s.id}.css`, 'utf8');
      expect(css).toContain(`.pieces-${s.id} .cg-wrap piece.king.white`);
    }
  });
});
