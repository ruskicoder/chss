// Reads and checks the pattern library in patterns/ (see "Name patterns" in README.md and
// PATTERNS.md): openings-extra.txt (extra opening and trap names by move sequence, aliases,
// spellings) and motifs.json (name, phrase, on/off and thresholds of each detector).
// Used by the Vite plugin at dev and build time and by the tests. Every problem is reported
// as one plain sentence naming the file and the line.
import { Chess } from 'chess.js';
import { DETECTORS, DETECTOR_IDS, LIMITS, type DetectorId, type MotifConfig, type OpeningKind, type PatternData } from '../src/patterns/spec.mts';

export const EXTRA_FILE = 'patterns/openings-extra.txt';
export const MOTIFS_FILE = 'patterns/motifs.json';
const KINDS = ['opening', 'trap', 'alias', 'spell'] as const;

/** One or both files are invalid. `problems` holds one sentence per problem, by file. */
export class PatternConfigError extends Error {
  readonly problems: { file: string; messages: string[] }[];
  constructor(problems: { file: string; messages: string[] }[]) {
    super(
      problems
        .map(
          ({ file, messages }) =>
            `${file} has ${messages.length === 1 ? 'a problem' : `${messages.length} problems`}. ` +
            `Fix ${messages.length === 1 ? 'it' : 'them'} and build again:\n` +
            messages.map((m) => `  - ${m}`).join('\n'),
        )
        .join('\n'),
    );
    this.name = 'PatternConfigError';
    this.problems = problems;
  }
}

/** Position key: the FEN without the halfmove clock and move number (as the opening book). */
export const positionKey = (fen: string) => fen.split(' ').slice(0, 4).join(' ');

export interface ExtraResult {
  extra: PatternData['extra'];
  alias: PatternData['alias'];
  spell: PatternData['spell'];
  /** Things worth knowing that are not errors, e.g. an opening the book already names. */
  notes: string[];
}

export interface ExtraOptions {
  /** The book's name for a position key, if it has one. */
  bookName?: (key: string) => string | undefined;
  /** Every name in the book (for alias checks). */
  bookNames?: ReadonlySet<string>;
}

const show = (v: unknown) => JSON.stringify(v);

/** Parses and checks openings-extra.txt. Throws PatternConfigError listing every problem. */
export function parseOpeningsExtra(text: string, opts: ExtraOptions = {}): ExtraResult {
  const problems: string[] = [];
  const notes: string[] = [];
  const extra: PatternData['extra'] = {};
  const owner = new Map<string, { line: number; name: string }>();
  const alias: Record<string, string> = {};
  const aliasLines: { line: number; from: string }[] = [];
  const spell: [string, string][] = [];
  const names = new Set<string>();

  text.split(/\r?\n/).forEach((raw, i) => {
    const line = i + 1;
    const t = raw.trim();
    if (!t || t.startsWith('#')) return;
    const parts = t.split('|').map((p) => p.trim());
    if (parts.length !== 3) {
      problems.push(`line ${line}: expected 3 parts separated by "|" (kind | name | moves), found ${parts.length}.`);
      return;
    }
    const [kind, name, rest] = parts;
    if (!(KINDS as readonly string[]).includes(kind)) {
      problems.push(`line ${line}: unknown kind ${show(kind)}. Use opening, trap, alias or spell.`);
      return;
    }
    if (!name) {
      problems.push(`line ${line}: the name (second part) is empty.`);
      return;
    }
    if (!rest) {
      problems.push(`line ${line}: the third part is empty.`);
      return;
    }
    if (kind === 'spell') {
      spell.push([name, rest]);
      return;
    }
    if (kind === 'alias') {
      if (rest.length > 80) problems.push(`line ${line}: the new name is longer than 80 characters.`);
      alias[name] = rest;
      aliasLines.push({ line, from: name });
      return;
    }
    if (name.length > 80) {
      problems.push(`line ${line}: the name is longer than 80 characters.`);
      return;
    }
    names.add(name);
    const tokens = rest.split(/\s+/).map((tok) => tok.replace(/^\d+\.(\.\.)?/, '')).filter((tok) => tok && !/^\d+\.+$/.test(tok));
    const marks = tokens.filter((tok) => tok.startsWith('*')).length;
    if (marks > 1) {
      problems.push(`line ${line}: "*" may mark only one move, found ${marks}.`);
      return;
    }
    if (kind === 'opening' && marks) {
      problems.push(`line ${line}: "*" is only for traps; an opening names the position after its last move.`);
      return;
    }
    if (!tokens.length) {
      problems.push(`line ${line}: no moves found.`);
      return;
    }
    const chess = new Chess();
    const keys: string[] = [];
    let from = marks ? -1 : tokens.length - 1;
    for (let k = 0; k < tokens.length; k++) {
      let tok = tokens[k];
      if (tok.startsWith('*')) {
        from = k;
        tok = tok.slice(1);
      }
      const label = `${Math.floor(k / 2) + 1}${k % 2 ? '...' : '.'}${tok}`;
      try {
        chess.move(tok.replace(/[+#]+$/, ''));
      } catch {
        problems.push(`line ${line}: move ${label} is not legal in that position.`);
        return;
      }
      if (tok.endsWith('#') && !chess.isCheckmate()) {
        problems.push(`line ${line}: move ${label} is marked as mate, but it is not checkmate.`);
        return;
      }
      if (tok.endsWith('+') && !chess.inCheck()) {
        problems.push(`line ${line}: move ${label} is marked as check, but it is not check.`);
        return;
      }
      keys.push(positionKey(chess.fen()));
    }
    for (const key of keys.slice(from)) {
      const book = opts.bookName?.(key);
      if (kind === 'opening' && book) {
        notes.push(`${EXTRA_FILE} line ${line}: the opening book already names this position ${show(book)}; the book's name is shown. Remove the line, or use alias to rename it.`);
        continue;
      }
      const prev = owner.get(key);
      if (prev && prev.name !== name) {
        problems.push(`line ${line}: a position in this line is already named ${show(prev.name)} on line ${prev.line}.`);
        return;
      }
      owner.set(key, { line, name });
      extra[key] = { kind: kind as OpeningKind, name };
    }
  });

  for (const { line, from } of aliasLines) {
    if (opts.bookNames && !opts.bookNames.has(from) && !names.has(from))
      problems.push(`line ${line}: no opening in the book or in this file is called ${show(from)}. Copy the name exactly as public/openings.json has it, without the ECO code.`);
  }
  if (problems.length) throw new PatternConfigError([{ file: EXTRA_FILE, messages: problems }]);
  return { extra, alias, spell, notes };
}

/** Line (1-based) of the first match of `re` in `text`, or 1. */
function lineOf(text: string, re: RegExp): number {
  const m = re.exec(text);
  return m ? text.slice(0, m.index).split('\n').length : 1;
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Parses and checks motifs.json. Throws PatternConfigError listing every problem. */
export function parseMotifs(text: string): Pick<PatternData, 'maxNames' | 'order' | 'motifs'> {
  const problems: string[] = [];
  const fail = () => new PatternConfigError([{ file: MOTIFS_FILE, messages: problems }]);
  let root: unknown;
  try {
    root = JSON.parse(text);
  } catch (e) {
    const msg = (e as Error).message;
    const pos = /position (\d+)/.exec(msg);
    const lc = /line (\d+)/.exec(msg);
    const line = lc ? +lc[1] : pos ? text.slice(0, +pos[1]).split('\n').length : 1;
    problems.push(`line ${line}: this is not valid JSON (${msg.replace(/^.*?: /, '').replace(/\s*\(line.*$/, '')}). Check for a missing comma, quote or bracket, or a comma after the last entry.`);
    throw fail();
  }
  if (!root || typeof root !== 'object' || Array.isArray(root)) {
    problems.push('line 1: the file must be one JSON object with "maxNames" and "motifs".');
    throw fail();
  }
  const r = root as Record<string, unknown>;
  for (const k of Object.keys(r))
    if (k !== 'maxNames' && k !== 'motifs' && !k.startsWith('_')) problems.push(`line ${lineOf(text, new RegExp(`"${escapeRe(k)}"\\s*:`))}: unknown setting ${show(k)}. Allowed: "maxNames", "motifs" (and notes starting with "_").`);
  const mn = r.maxNames;
  if (typeof mn !== 'number' || !Number.isInteger(mn) || mn < LIMITS.maxNames.min || mn > LIMITS.maxNames.max)
    problems.push(`line ${lineOf(text, /"maxNames"\s*:/)}: "maxNames" must be a whole number from ${LIMITS.maxNames.min} to ${LIMITS.maxNames.max}, got ${show(mn ?? null)}.`);
  const motifsLine = lineOf(text, /"motifs"\s*:/);
  if (!r.motifs || typeof r.motifs !== 'object' || Array.isArray(r.motifs)) {
    problems.push(`line ${motifsLine}: "motifs" must be an object with one entry per detector.`);
    throw fail();
  }
  const m = r.motifs as Record<string, unknown>;
  const order: DetectorId[] = [];
  const motifs = {} as Record<DetectorId, MotifConfig>;
  for (const [id, v] of Object.entries(m)) {
    if (id.startsWith('_')) continue;
    const line = lineOf(text, new RegExp(`"${escapeRe(id)}"\\s*:`));
    const at = `line ${line} (${show(id)})`;
    if (!(id in DETECTORS)) {
      problems.push(`line ${line}: unknown detector ${show(id)}. Known detectors: ${DETECTOR_IDS.join(', ')}.`);
      continue;
    }
    if (!v || typeof v !== 'object' || Array.isArray(v)) {
      problems.push(`${at}: the entry must be an object like { "on": true, "name": "...", "phrase": "..." }.`);
      continue;
    }
    const e = v as Record<string, unknown>;
    const spec = DETECTORS[id as DetectorId] as Record<string, { min: number; max: number; int?: boolean }>;
    const allowed = ['on', 'name', 'phrase', ...Object.keys(spec)];
    for (const k of Object.keys(e))
      if (!allowed.includes(k) && !k.startsWith('_')) problems.push(`${at}: unknown field ${show(k)}. Allowed: ${allowed.map((a) => `"${a}"`).join(', ')}.`);
    if (typeof e.on !== 'boolean') problems.push(`${at}: "on" must be true or false (no quotes), got ${show(e.on ?? null)}.`);
    for (const [k, lim] of [['name', LIMITS.name], ['phrase', LIMITS.phrase]] as const) {
      const s = e[k];
      if (typeof s !== 'string' || !s.trim()) problems.push(`${at}: "${k}" must be text in quotes, got ${show(s ?? null)}.`);
      else if (s.length > lim) problems.push(`${at}: "${k}" is longer than ${lim} characters.`);
    }
    for (const [k, lim] of Object.entries(spec)) {
      const n = e[k];
      if (n === undefined) problems.push(`${at}: "${k}" is missing (a number from ${lim.min} to ${lim.max}).`);
      else if (typeof n !== 'number' || n < lim.min || n > lim.max || (lim.int && !Number.isInteger(n)))
        problems.push(`${at}: "${k}" must be a ${lim.int ? 'whole ' : ''}number from ${lim.min} to ${lim.max} (no quotes), got ${show(n)}.`);
    }
    order.push(id as DetectorId);
    motifs[id as DetectorId] = e as MotifConfig;
  }
  for (const id of DETECTOR_IDS)
    if (!(id in m)) problems.push(`line ${motifsLine}: detector ${show(id)} is missing. Add an entry for it (with "on": false to switch it off).`);
  if (problems.length) throw fail();
  return { maxNames: mn as number, order, motifs };
}

/** Both files together. Problems in both are reported together. */
export function compilePatterns(extraText: string, motifsText: string, opts: ExtraOptions = {}): { data: PatternData; notes: string[] } {
  const problems: { file: string; messages: string[] }[] = [];
  let ex: ExtraResult | null = null;
  let mo: ReturnType<typeof parseMotifs> | null = null;
  try {
    ex = parseOpeningsExtra(extraText, opts);
  } catch (e) {
    if (!(e instanceof PatternConfigError)) throw e;
    problems.push(...e.problems);
  }
  try {
    mo = parseMotifs(motifsText);
  } catch (e) {
    if (!(e instanceof PatternConfigError)) throw e;
    problems.push(...e.problems);
  }
  if (problems.length || !ex || !mo) throw new PatternConfigError(problems);
  return { data: { ...mo, extra: ex.extra, alias: ex.alias, spell: ex.spell }, notes: ex.notes };
}

/** Book lookups for the checks, from the text of public/openings.json. */
export function bookOptions(openingsJson: string): ExtraOptions {
  const d = JSON.parse(openingsJson) as { names: [string, string][]; pos: Record<string, number> };
  return {
    bookName: (key) => (d.pos[key] === undefined ? undefined : d.names[d.pos[key]][1]),
    bookNames: new Set(d.names.map((n) => n[1])),
  };
}
