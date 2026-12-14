// Reads and checks a lines file, bots/lines/<id>.txt: what a bot says. The format is explained at
// the top of every lines file and in "Changing the bots" in README.md. No Node imports.
import type { BotLines, LineBank } from '../src/persona/profile.ts';
import { BotConfigError } from './bots-config.mts';

/** The placeholders a phrase may use. */
export const PLACEHOLDERS = ['san', 'opening', 'move', 'reason', 'win'] as const;

export const QUALITY_SECTIONS = ['book', 'brilliant', 'great', 'best', 'excellent', 'good', 'inaccuracy', 'mistake', 'blunder', 'miss'] as const;

/** The event sections, in the order the files list them. */
export const SECTIONS: readonly string[] = [
  'gameStart',
  'user.any',
  ...QUALITY_SECTIONS.map((q) => `user.${q}`),
  'bot.normal',
  'bot.strong',
  'bot.bad',
  'capture',
  'check',
  'castle',
  'promotion',
  'swing.up',
  'swing.down',
  'end.user-won',
  'end.bot-won',
  'end.draw',
  'undo',
  'idle',
];

/** Every bot needs these; a bot with moods also needs them in the evil mood. */
export const REQUIRED_SECTIONS: readonly string[] = ['gameStart', 'user.any', 'bot.normal', 'end.user-won', 'end.bot-won', 'end.draw'];

/** Mood prefixes: [uneasy user.any], [evil user.any]. */
export const MOODS = ['uneasy', 'evil'] as const;

/** Extra sections, written [extra.<name>]. */
export const EXTRA_SECTIONS: readonly string[] = [
  'first-blunder',
  'blunder-again',
  'passive',
  'hesitation',
  'sacrifice',
  'rook-sacrifice',
  'mate',
  'winning',
  'draw',
];

const ALL_NAMES = [...SECTIONS, ...EXTRA_SECTIONS.map((s) => `extra.${s}`)];

function distance(a: string, b: string): number {
  const d = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = d[0];
    d[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const t = d[j];
      d[j] = Math.min(d[j] + 1, d[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = t;
    }
  }
  return d[b.length];
}

/** The closest section name, for "did you mean". */
function closest(name: string): string | undefined {
  let best: string | undefined;
  let bestD = Infinity;
  for (const s of ALL_NAMES) {
    const dd = distance(name.toLowerCase(), s.toLowerCase());
    if (dd < bestD) [best, bestD] = [s, dd];
  }
  return bestD <= Math.max(2, Math.floor(name.length / 4)) ? best : undefined;
}

export interface LinesCheckOptions {
  /** File name used in messages, e.g. bots/lines/flick.txt. */
  file?: string;
  /** The bot's id, for messages. */
  id?: string;
  /** The bot has moods in bots.json: [uneasy ...] and [evil ...] are allowed, and evil needs the required sections. */
  moods?: boolean;
}

/** Parses and checks a lines file. Throws BotConfigError listing every problem with its line number. */
export function parseLines(text: string, opts: LinesCheckOptions = {}): BotLines {
  const file = opts.file ?? 'lines file';
  const id = opts.id ?? 'this bot';
  const out: BotLines = { base: {}, uneasy: {}, evil: {}, extra: {} };
  const problems: string[] = [];
  const started = new Map<string, number>();
  /** The section being read. After a bad header, a throwaway one, so its phrases are still checked. */
  let current: { bank: LineBank; key: string; label: string; line: number; ok: boolean } | null = null;
  let strayReported = false;

  const close = () => {
    if (current?.ok && current.bank[current.key].length === 0)
      problems.push(`line ${current.line}: section [${current.label}] is empty. Write at least one phrase under it, or remove the header.`);
  };

  const rows = text.replace(/^﻿/, '').split(/\r?\n/);
  rows.forEach((raw, i) => {
    const n = i + 1;
    const line = raw.trim();
    if (!line || line.startsWith('#')) return;
    if (line.startsWith('[')) {
      close();
      current = { bank: { x: [] }, key: 'x', label: line, line: n, ok: false };
      if (!line.endsWith(']')) {
        problems.push(`line ${n}: "${line}" starts with [ but does not end with ]. A section name goes in [ ] on a line of its own, like [gameStart].`);
        return;
      }
      const label = line.slice(1, -1).trim().replace(/\s+/g, ' ');
      const parts = label.split(' ');
      let bank: LineBank;
      let key: string;
      if (parts.length === 2) {
        const [mood, name] = parts;
        if (!(MOODS as readonly string[]).includes(mood)) {
          problems.push(`line ${n}: [${label}]: "${mood}" is not a mood. The moods are uneasy and evil, as in [evil ${name}].`);
          return;
        }
        if (!SECTIONS.includes(name)) {
          const hint = name.startsWith('extra.') ? ' Extra sections have no mood: write them as [extra.<name>].' : didYouMean(name);
          problems.push(`line ${n}: [${label}]: unknown section "${name}".${hint}`);
          return;
        }
        if (!opts.moods) {
          problems.push(`line ${n}: [${label}] is a mood section, but ${id} has no moods. Add "moods" to ${id} in bots/bots.json, or remove this section.`);
          return;
        }
        bank = mood === 'uneasy' ? out.uneasy : out.evil;
        key = name;
      } else if (parts.length === 1 && label.startsWith('extra.') && EXTRA_SECTIONS.includes(label.slice(6))) {
        bank = out.extra;
        key = label.slice(6);
      } else if (parts.length === 1 && SECTIONS.includes(label)) {
        bank = out.base;
        key = label;
      } else {
        problems.push(`line ${n}: unknown section [${label}].${didYouMean(label)}`);
        return;
      }
      const prior = started.get(label);
      if (prior !== undefined) {
        problems.push(`line ${n}: section [${label}] is already used on line ${prior}. Put all its phrases under one header.`);
        return;
      }
      started.set(label, n);
      bank[key] = [];
      current = { bank, key, label, line: n, ok: true };
      return;
    }
    // A phrase.
    if (!current) {
      if (!strayReported && !started.size)
        problems.push(`line ${n}: this phrase is not under a section. Put a section name in [ ] above it, like [gameStart].`);
      strayReported = true;
      return;
    }
    for (const m of line.matchAll(/\{([^{}]*)\}/g)) {
      if (!(PLACEHOLDERS as readonly string[]).includes(m[1]))
        problems.push(`line ${n}: unknown placeholder {${m[1]}}. The placeholders are ${PLACEHOLDERS.map((p) => `{${p}}`).join(', ')}.`);
    }
    if (/[{}]/.test(line.replace(/\{[^{}]*\}/g, '')))
      problems.push(`line ${n}: a { or } that is not part of a placeholder. Placeholders look like {san}; other braces are not allowed.`);
    current.bank[current.key].push(line);
  });
  close();

  const missing = (bank: LineBank, prefix: string) =>
    REQUIRED_SECTIONS.filter((s) => !(s in bank)).forEach((s) =>
      problems.push(`the required section [${prefix}${s}] is missing. Every ${prefix ? 'bot with moods' : 'bot'} needs it; add it with at least one phrase.`),
    );
  missing(out.base, '');
  if (opts.moods) missing(out.evil, 'evil ');

  if (problems.length) throw new BotConfigError(file, problems);
  return out;
}

function didYouMean(name: string): string {
  const c = closest(name);
  return c ? ` Did you mean [${c}]? The sections are listed at the top of the file.` : ' The sections are listed at the top of the file.';
}
