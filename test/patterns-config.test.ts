// The pattern library files: the real ones build, and every kind of mistake is reported
// with the file, the line and a plain description.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { bookOptions, compilePatterns, parseMotifs, parseOpeningsExtra, PatternConfigError } from '../scripts/patterns-config.mts';
import { loadPatterns } from '../scripts/vite-patterns-plugin.mts';
import { DETECTOR_IDS } from '../src/patterns/spec.mts';

const read = (f: string) => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const book = bookOptions(read('public/openings.json'));
const motifsText = read('patterns/motifs.json');

/** The messages thrown for `f()`, or [] if it does not throw. */
function problems(f: () => unknown): string[] {
  try {
    f();
    return [];
  } catch (e) {
    if (!(e instanceof PatternConfigError)) throw e;
    return e.problems.flatMap((p) => p.messages.map((m) => `${p.file}: ${m}`));
  }
}
const extra = (text: string) => problems(() => parseOpeningsExtra(text, book));
const motifs = (text: string) => problems(() => parseMotifs(text));

describe('the files in patterns/', () => {
  it('build without problems and without notes', () => {
    const { data, notes } = loadPatterns(new URL('..', import.meta.url).pathname);
    expect(notes).toEqual([]);
    expect([...data.order].sort()).toEqual([...DETECTOR_IDS].sort());
    expect(Object.keys(data.extra).length).toBeGreaterThan(20);
    expect(data.spell[0]).toEqual(['Defense', 'Defence']);
  });
  it('are small', () => {
    const { data } = compilePatterns(read('patterns/openings-extra.txt'), motifsText, book);
    expect(JSON.stringify(data).length).toBeLessThan(12_000);
  });
});

describe('openings-extra.txt checks', () => {
  it('accepts comments, empty lines, numbers or no numbers', () => {
    expect(extra('# a comment\n\nopening | Test Line | a3 a6 b3 b6 c3 c6\ntrap | T | 1.a3 a6 2.*b3 b6')).toEqual([]);
  });
  it('reports the wrong number of parts, unknown kinds and empty names', () => {
    expect(extra('\ntrap | only two parts')).toEqual(['patterns/openings-extra.txt: line 2: expected 3 parts separated by "|" (kind | name | moves), found 2.']);
    expect(extra('trapp | X | 1.e4')).toEqual(['patterns/openings-extra.txt: line 1: unknown kind "trapp". Use opening, trap, alias or spell.']);
    expect(extra('trap |  | 1.e4')).toEqual(['patterns/openings-extra.txt: line 1: the name (second part) is empty.']);
  });
  it('reports illegal moves and false check or mate marks', () => {
    expect(extra('# x\n# y\ntrap | X | 1.e4 e5 2.Nf3 Nc6 3.Bc4 Nd4 4.Nxe6')).toEqual(['patterns/openings-extra.txt: line 3: move 4.Nxe6 is not legal in that position.']);
    expect(extra('trap | X | 1.e4 e5 2.Qh5 Nc6 3.Qxe5#')).toEqual(['patterns/openings-extra.txt: line 1: move 3.Qxe5# is marked as mate, but it is not checkmate.']);
    expect(extra('trap | X | 1.e4 e5 2.Qh5 Nc6 3.Bc4 a6 4.Qxf7#')).toEqual([]);
    expect(extra('trap | X | 1.e4 e5 2.Nf3+')).toEqual(['patterns/openings-extra.txt: line 1: move 2.Nf3+ is marked as check, but it is not check.']);
    expect(extra('trap | X | 1.e4 e5 2.*Nf3 *Nc6')).toEqual(['patterns/openings-extra.txt: line 1: "*" may mark only one move, found 2.']);
  });
  it('reports two names for one position, and unknown alias targets', () => {
    expect(extra('trap | A | 1.a3 a6 2.b3\ntrap | B | 1.b3 a6 2.a3')).toEqual(['patterns/openings-extra.txt: line 2: a position in this line is already named "A" on line 1.']);
    expect(extra('alias | Nonexistent Opening | X')).toEqual([
      'patterns/openings-extra.txt: line 1: no opening in the book or in this file is called "Nonexistent Opening". Copy the name exactly as public/openings.json has it, without the ECO code.',
    ]);
    expect(extra('alias | French Defense | The French')).toEqual([]);
  });
  it('leaves the book name in place and says so when an extra opening repeats a book position', () => {
    const r = parseOpeningsExtra('opening | My French | 1.e4 e6', book);
    expect(r.extra).toEqual({});
    expect(r.notes).toEqual([
      'patterns/openings-extra.txt line 1: the opening book already names this position "French Defense"; the book\'s name is shown. Remove the line, or use alias to rename it.',
    ]);
  });
  it('lists every problem at once', () => {
    expect(extra('x | y\nfoo | a | b\ntrap | Z | e5')).toHaveLength(3);
  });
});

describe('motifs.json checks', () => {
  const edit = (f: (j: Record<string, any>) => void) => {
    const j = JSON.parse(motifsText);
    f(j);
    return JSON.stringify(j, null, 2);
  };
  it('reports invalid JSON with its line', () => {
    const broken = motifsText.replace('"maxNames": 2,', '"maxNames": 2,,');
    const p = motifs(broken);
    expect(p).toHaveLength(1);
    expect(p[0]).toMatch(/^patterns\/motifs\.json: line 3: this is not valid JSON/);
  });
  it('reports unknown and missing detectors', () => {
    const text = edit((j) => {
      j.motifs.forkk = j.motifs.fork;
      delete j.motifs.fork;
    });
    const p = motifs(text);
    expect(p[0]).toMatch(/^patterns\/motifs\.json: line \d+: unknown detector "forkk"\. Known detectors: smotheredMate, /);
    expect(p[1]).toMatch(/: detector "fork" is missing\. Add an entry for it \(with "on": false to switch it off\)\.$/);
  });
  it('reports wrong values with the detector and field', () => {
    const text = edit((j) => {
      j.motifs.fork.minGain = 0;
      j.motifs.skewer.on = 'yes';
      j.motifs.pin.name = '';
      j.motifs.fork.colour = 'red';
      delete j.motifs.discoveredAttack.minValue;
      j.motifs.smotheredMate.maxPlies = 2.5;
      j.maxNames = 9;
    });
    const line = (id: string) => text.split('\n').findIndex((l) => l.includes(`"${id}"`)) + 1;
    expect(motifs(text)).toEqual([
      'patterns/motifs.json: line 3: "maxNames" must be a whole number from 1 to 4, got 9.',
      `patterns/motifs.json: line ${line('smotheredMate')} ("smotheredMate"): "maxPlies" must be a whole number from 1 to 15 (no quotes), got 2.5.`,
      `patterns/motifs.json: line ${line('fork')} ("fork"): unknown field "colour". Allowed: "on", "name", "phrase", "minValue", "minGain".`,
      `patterns/motifs.json: line ${line('fork')} ("fork"): "minGain" must be a number from 1 to 9 (no quotes), got 0.`,
      `patterns/motifs.json: line ${line('skewer')} ("skewer"): "on" must be true or false (no quotes), got "yes".`,
      `patterns/motifs.json: line ${line('pin')} ("pin"): "name" must be text in quotes, got "".`,
      `patterns/motifs.json: line ${line('discoveredAttack')} ("discoveredAttack"): "minValue" is missing (a number from 1 to 9).`,
    ]);
  });
  it('keeps the file order as the priority order and ignores notes', () => {
    const text = edit((j) => {
      const { fork, ...rest } = j.motifs;
      j.motifs = { fork, _note: 'fork first', ...rest };
    });
    expect(parseMotifs(text).order[0]).toBe('fork');
  });
  it('reports problems in both files together', () => {
    const p = problems(() => compilePatterns('bad line', '{', book));
    expect(p.map((m) => m.split(':')[0])).toEqual(['patterns/openings-extra.txt', 'patterns/motifs.json']);
  });
});
