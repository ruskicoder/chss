import { readFileSync } from 'node:fs';
import { Chess } from 'chess.js';
import { describe, expect, it } from 'vitest';
import { Book, type BookData } from '../src/game/book';
import { START_FEN } from '../src/game/fen';
import { clampRating, RATING_DEFAULT, RATING_MAX, RATING_MIN, sanitize } from '../src/settings';

describe('opening book', () => {
  const data = JSON.parse(readFileSync(new URL('../public/openings.json', import.meta.url), 'utf8')) as BookData;
  const book = new Book(data);
  const after = (...sans: string[]) => {
    const c = new Chess();
    for (const s of sans) c.move(s);
    return c.fen();
  };

  it('has thousands of positions', () => {
    expect(book.size).toBeGreaterThan(5000);
  });
  it('finds named openings by position', () => {
    expect(book.lookup(after('e4', 'e5', 'Nf3', 'Nc6', 'Bc4'))).toEqual({ eco: 'C50', name: 'Italian Game' });
    expect(book.lookup(after('e4', 'c5'))?.name).toBe('Sicilian Defense');
    expect(book.lookup(after('d4', 'Nf6', 'c4', 'e6', 'Nc3', 'Bb4'))?.name).toMatch(/^Nimzo-Indian Defense/);
  });
  it('finds transpositions and ignores move counters', () => {
    const a = after('Nf3', 'd5', 'd4');
    const b = after('d4', 'd5', 'Nf3');
    expect(book.lookup(a)).toBeDefined();
    expect(book.lookup(a)).toEqual(book.lookup(b));
    expect(book.lookup(a.replace(/ \d+ \d+$/, ' 7 40'))).toEqual(book.lookup(a));
  });
  it('returns undefined outside the book', () => {
    expect(book.lookup(START_FEN)).toBeUndefined();
    expect(book.lookup(after('a3', 'h6', 'h3', 'a6', 'Ra2', 'Rh7'))).toBeUndefined();
  });
});

describe('rating clamp', () => {
  it('keeps ratings inside the range', () => {
    expect(clampRating(1500)).toBe(1500);
    expect(clampRating(100)).toBe(RATING_MIN);
    expect(clampRating(5000)).toBe(RATING_MAX);
    expect(clampRating(-20)).toBe(RATING_MIN);
  });
  it('rounds and parses typed text', () => {
    expect(clampRating('1834.6')).toBe(1835);
    expect(clampRating('2700')).toBe(2600);
  });
  it('falls back to the default for non-numbers', () => {
    expect(clampRating('')).toBe(RATING_DEFAULT);
    expect(clampRating('abc')).toBe(RATING_DEFAULT);
    expect(clampRating(NaN)).toBe(RATING_DEFAULT);
  });
  it('sanitizes stored settings', () => {
    const s = sanitize({ rating: 9999, style: 'bogus', multiPv: 9, theme: 'blue', help: { bot: { hint: true } } });
    expect(s.rating).toBe(2600);
    expect(s.style).toBe('human');
    expect(s.multiPv).toBe(3);
    expect(s.theme).toBe('blue');
    expect(s.help.bot).toEqual({ hint: true, threat: false, humanArrow: false, names: false });
    expect(s.help.manual).toEqual({ hint: true, threat: true, humanArrow: true, names: true });
  });

  it('starts new visitors with chess: human style at 1800, commentary on, the CHSS modern pieces', () => {
    const s = sanitize({});
    expect(s.persona).toBe('chess');
    expect(s.style).toBe('human');
    expect(s.rating).toBe(1800);
    expect(s.commentary).toBe(true);
    expect(s.pieces).toBe('chss-modern');
  });

  it('keeps known personas and piece sets, and drops unknown ones', () => {
    expect(sanitize({ persona: 'old-bertram', pieces: 'cburnett', commentary: false })).toMatchObject({ persona: 'old-bertram', pieces: 'cburnett', commentary: false });
    expect(sanitize({ persona: 'coach-vex', pieces: 'merida', commentary: 'no' })).toMatchObject({ persona: 'chess', pieces: 'chss-modern', commentary: true });
  });
});
