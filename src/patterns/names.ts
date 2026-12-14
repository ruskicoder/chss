// Opening names for positions: the trap names and extra names from patterns/openings-extra.txt
// and the opening book, with the file's aliases and spellings applied.

import { bookKey } from '../game/fen';
import type { PatternData } from './spec.mts';

export interface OpeningBookLike {
  lookup(fen: string): { eco: string; name: string } | undefined;
}

export interface OpeningName {
  /** The name to show (alias and spellings applied). */
  name: string;
  /** trap: from openings-extra.txt; book: the opening book; opening: an extra name from openings-extra.txt. */
  kind: 'trap' | 'book' | 'opening';
  /** ECO code, for book names. */
  eco?: string;
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** A name as shown: the alias if there is one, then every spelling rule in order. */
export function displayName(raw: string, data: Pick<PatternData, 'alias' | 'spell'>): string {
  let s = data.alias[raw] ?? raw;
  for (const [from, to] of data.spell) {
    // Whole words for words ("Defense" but not "Defenses"); plain text for punctuation.
    const re = /^\w+$/u.test(from) ? new RegExp(`\\b${escapeRe(from)}\\b`, 'gu') : new RegExp(escapeRe(from), 'g');
    s = s.replace(re, to);
  }
  return s;
}

/**
 * The opening name of a position: a trap name first, then the book's own (precise) name,
 * then an extra opening name from the file. Undefined when nothing names it.
 */
export function openingAt(fen: string, book: OpeningBookLike | null, data: PatternData): OpeningName | undefined {
  const extra = data.extra[bookKey(fen)];
  if (extra?.kind === 'trap') return { name: displayName(extra.name, data), kind: 'trap' };
  const b = book?.lookup(fen);
  if (b) return { name: displayName(b.name, data), kind: 'book', eco: b.eco };
  if (extra) return { name: displayName(extra.name, data), kind: 'opening' };
  return undefined;
}
