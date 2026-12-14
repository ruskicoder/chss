// Opening and trap names for played and suggested moves, transpositions, the feedback
// text, the out-of-book note and the option off.
import { readFileSync } from 'node:fs';
import { Chess } from 'chess.js';
import { describe, expect, it } from 'vitest';
import { Book, type BookData } from '../src/game/book';
import { feedbackText } from '../src/game/coach';
import type { MoveRecord } from '../src/game/store';
import { displayName, openingAt } from '../src/patterns/names';
import { Namer } from '../src/patterns/namer';
import { data, nameMove, namePosition } from '../src/patterns/library';

const book = new Book(JSON.parse(readFileSync(new URL('../public/openings.json', import.meta.url), 'utf8')) as BookData);
const after = (...sans: string[]) => {
  const c = new Chess();
  for (const s of sans) c.move(s);
  return c.fen();
};
const uciOf = (fen: string, san: string) => {
  const m = new Chess(fen).move(san);
  return m.from + m.to + (m.promotion ?? '');
};
const name = (fen: string, san: string, pv: string[] = []) => nameMove({ fen, uci: uciOf(fen, san), pv, sound: true }, book);

describe('opening names for moves', () => {
  it('names the move played and the suggested move from the book, with the spelling rules', () => {
    expect(name(after('e4'), 'e6').opening).toEqual({ name: 'French Defence', kind: 'book', eco: 'C00' });
    expect(name(after('d4', 'd5'), 'c4').opening?.name).toBe("Queen's Gambit");
    expect(name(after('e4', 'c5', 'Nf3', 'd6', 'd4', 'cxd4', 'Nxd4', 'Nf6', 'Nc3'), 'a6').opening?.name).toBe('Sicilian Defence, Najdorf Variation');
  });
  it('gives the same name to transpositions', () => {
    const a = name(after('Nf3', 'd5'), 'd4').opening;
    const b = name(after('d4', 'd5'), 'Nf3').opening;
    expect(a).toBeDefined();
    expect(a).toEqual(b);
    // Scholar's Mate by both move orders; the file lists both, and both reach one position.
    const s1 = name(after('e4', 'e5', 'Bc4', 'Nc6', 'Qh5', 'Nf6'), 'Qxf7#').opening;
    const s2 = name(after('e4', 'e5', 'Qh5', 'Nc6', 'Bc4', 'Nf6'), 'Qxf7#').opening;
    expect(s1).toEqual({ name: "Scholar's Mate", kind: 'trap' });
    expect(s2).toEqual(s1);
    // Fool's Mate: 1.g4 e6 2.f3 is not in the file but reaches the same position as 1.f3 e6 2.g4.
    expect(name(after('g4', 'e6', 'f3'), 'Qh4#').opening?.name).toBe("Fool's Mate");
  });
  it('names traps from the marked move on, before the book name', () => {
    const legal = after('e4', 'e5', 'Nf3', 'd6', 'Bc4', 'Bg4', 'Nc3', 'g6');
    expect(name(legal, 'Nxe5').opening).toEqual({ name: "Légal's Mate", kind: 'trap' });
    // Before the marked move the book's name stands.
    expect(name(after('e4', 'e5', 'Nf3'), 'd6').opening).toEqual({ name: 'Philidor Defence', kind: 'book', eco: 'C41' });
    // The alias replaces the book's name.
    expect(name(after('f3', 'e5', 'g4'), 'Qh4#').opening?.name).toBe("Fool's Mate");
  });
  it('a precise book name wins over an extra name for the same position', () => {
    const fen = after('e4', 'e6');
    const key = fen.split(' ').slice(0, 4).join(' ');
    const d = { ...data, extra: { ...data.extra, [key]: { kind: 'opening' as const, name: 'Something Generic' } } };
    expect(openingAt(fen, book, d)?.name).toBe('French Defence');
    // Off the book the extra name is used.
    expect(openingAt(fen, null, d)?.name).toBe('Something Generic');
  });
  it('names nothing outside the book', () => {
    expect(name(after('a3', 'h6', 'h3', 'a6'), 'Ra2').opening).toBeUndefined();
  });
  it('applies alias and spelling rules in order', () => {
    expect(displayName('Petrov\'s Defense: Stafford Gambit', { alias: {}, spell: [['Defense', 'Defence'], [':', ',']] })).toBe("Petrov's Defence, Stafford Gambit");
    expect(displayName('Defenses', { alias: {}, spell: [['Defense', 'Defence']] })).toBe('Defenses');
    expect(displayName('A', { alias: { A: 'B: C' }, spell: [[':', ',']] })).toBe('B, C');
  });
  it('names motifs with the opening, at most maxNames', () => {
    const fen = 'r3k3/8/8/1N6/8/8/8/6K1 w - - 0 1';
    const n = nameMove({ fen, uci: 'b5c7', pv: ['e8d7', 'c7a8'], sound: true }, book);
    expect(n.motifs.map((m) => [m.name, m.phrase])).toEqual([['fork', 'a fork']]);
    expect(namePosition('4k3/8/r7/4P3/4K3/8/8/1R6 b - - 0 1', book).motifs.map((m) => m.name)).toEqual(['Philidor position']);
  });
});

describe('feedback text with names', () => {
  const rec = (over: Partial<MoveRecord>): MoveRecord => ({ san: 'e6', uci: 'e7e6', color: 'black', fenBefore: '', fenAfter: '', ...over }) as MoveRecord;
  it('puts the played move\'s names in brackets and the better move\'s names in the sentence', () => {
    const fork = { motifs: [{ name: 'fork', phrase: 'a fork' }] };
    expect(feedbackText(rec({ san: 'Nf7+', label: 'best' }), { played: fork }).title).toBe('Nf7+ is the best move (fork).');
    const bad = rec({ san: 'h3', label: 'mistake', bestBefore: { uci: 'c3d5', san: 'Nd5', cp: 120 } });
    expect(feedbackText(bad, { best: fork }).detail).toBe('Best was Nd5, a fork, +1.20.');
    const qg = rec({ san: 'a3', label: 'inaccuracy', bestBefore: { uci: 'c2c4', san: 'c4', cp: 30 } });
    expect(feedbackText(qg, { best: { opening: { name: "Queen's Gambit" }, motifs: [] } }).detail).toBe("Best was c4 (Queen's Gambit), +0.30.");
    expect(feedbackText(rec({ label: 'best', evalAfter: { depth: 18, cp: 30 } }), { played: { opening: { name: 'French Defence', eco: 'C00' }, motifs: [] } }).title).toBe('e6 is the best move (French Defence).');
  });
  it('book moves use the shown name, and the first move out of book says so', () => {
    expect(feedbackText(rec({ label: 'book' }), { played: { opening: { name: 'French Defence', eco: 'C00' }, motifs: [] } })).toEqual({ title: 'e6 is a book move.', detail: 'French Defence (C00).' });
    const out = feedbackText(rec({ san: 'Qd2', label: 'good', evalAfter: { depth: 18, cp: 10 } }), { leftBook: 'Sicilian Defence, Najdorf Variation' });
    expect(out.detail).toBe('Evaluation +0.10. Sicilian Defence, Najdorf Variation: out of book.');
  });
  it('without names (option off) the text is as before', () => {
    const r = rec({ label: 'book', opening: { eco: 'C00', name: 'French Defense' } });
    expect(feedbackText(r)).toEqual({ title: 'e6 is a book move.', detail: 'French Defense (C00).' });
    const bad = rec({ san: 'h3', label: 'blunder', bestBefore: { uci: 'c3d5', san: 'Nd5', cp: 120 } });
    expect(feedbackText(bad).detail).toBe('Best was Nd5, +1.20.');
  });
});

describe('Namer', () => {
  const input = { fen: 'r3k3/8/8/1N6/8/8/8/6K1 w - - 0 1', uci: 'b5c7', pv: ['e8d7', 'c7a8'], sound: true };
  function make() {
    let loads = 0;
    const queue: (() => void)[] = [];
    const n = new Namer(
      () => {
        loads++;
        return import('../src/patterns/library');
      },
      (cb) => queue.push(cb),
    );
    const flush = () => {
      while (queue.length) queue.shift()!();
    };
    return { n, flush, loads: () => loads };
  }

  it('does nothing while the option is off: no download, no work, no names', async () => {
    const { n, loads } = make();
    let changes = 0;
    n.onChange = () => changes++;
    expect(n.move(input)).toBeUndefined();
    expect(n.position(input.fen)).toBeUndefined();
    expect(n.opening(input.fen)).toBeUndefined();
    await new Promise((r) => setTimeout(r, 20));
    expect(loads()).toBe(0);
    expect(changes).toBe(0);
    expect(n.stats.computed).toBe(0);
  });
  it('loads once, computes in idle time, then answers from the cache', async () => {
    const { n, flush, loads } = make();
    n.enabled = true;
    let changes = 0;
    n.onChange = () => changes++;
    expect(n.move(input)).toBeUndefined(); // not loaded yet: never blocks
    await new Promise((r) => setTimeout(r, 50));
    expect(loads()).toBe(1);
    flush();
    expect(n.move(input)?.motifs.map((m) => m.id)).toEqual(['fork']);
    expect(changes).toBeGreaterThanOrEqual(2); // loaded, then names ready
    const computed = n.stats.computed;
    n.move(input);
    expect(n.stats.computed).toBe(computed); // cache hit
    // A new line for the same move is a new entry.
    expect(n.move({ ...input, pv: ['e8d7', 'g1g2'] })).toBeUndefined();
    flush();
    expect(n.move({ ...input, pv: ['e8d7', 'g1g2'] })?.motifs).toEqual([]);
    // Turning the option off drops queued work.
    n.move({ ...input, pv: ['e8e7'] });
    n.enabled = false;
    flush();
    n.enabled = true;
    expect(n.stats.computed).toBe(computed + 1);
    expect(loads()).toBe(1);
  });
});
