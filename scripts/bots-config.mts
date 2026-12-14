// Reads and checks bots/bots.json, the one config file for every bot (see "Changing the bots"
// in README.md): who each bot is, and how it behaves (the behaviour fields). Used by the Vite
// plugin at dev and build time and by the tests. No Node imports: the caller says which files exist.
import type { ExtraLineRules, ForcingRules, ForcingWeights, MoodRules } from '../src/persona/profile.ts';

export const BOT_STYLES = ['human', 'balanced', 'speed', 'god'] as const;
export type BotStyle = (typeof BOT_STYLES)[number];

export const RATING_MIN = 600;
export const RATING_MAX = 2600;
/** Picture formats the leader may drop into bots/avatars/. */
export const AVATAR_EXTENSIONS = ['.png', '.jpg', '.jpeg', '.webp'];
/** The bubble and card background; accent colours must reach 4.5:1 against it. */
export const PANEL_BG = '#2e2b28';
export const MIN_CONTRAST = 4.5;
export const LIMITS = { name: 30, title: 60, bio: 400, credits: 200 } as const;

const REQUIRED = ['id', 'name', 'title', 'bio', 'style', 'rating', 'color', 'avatar'] as const;
const OPTIONAL = ['avatarEvil', 'credits'] as const;
/** Behaviour fields, all optional. */
const BEHAVIOUR = ['talk', 'moods', 'fullStrengthAfterBlunder', 'forcing', 'repertoire', 'info', 'tag', 'extraLines'] as const;
const ALLOWED: readonly string[] = [...REQUIRED, ...OPTIONAL, ...BEHAVIOUR];

/** "talk": "every move", or "1 in N" for N from 2 to TALK_MAX. */
export const TALK_MAX = 10;
export const DEFAULT_TALK = '1 in 3';
export const INFO_MAX = 300;
export const TAG_MAX = 24;

/** The values used for "moods": true, and for any number left out of "moods". */
export const DEFAULT_MOODS: MoodRules = { evilAt: 15, uneasyBelow: 40, uneasyFromMove: 25 };

/** The values used for "forcing": true, and for any number left out of "forcing" (scores in pawns, think in seconds). */
export const DEFAULT_FORCING_FILE = {
  margin: 1.0,
  marginAfterBlunder: 0.3,
  winningFrom: 2.0,
  notLosingFrom: -0.5,
  depth: 12,
  lines: 5,
  think: [0.6, 1.8] as [number, number],
};
export const DEFAULT_WEIGHTS: ForcingWeights = {
  check: 3,
  capture: 2,
  sacrifice: 3,
  rookSacrifice: 4,
  kingZone: 1,
  pawnStorm: 1,
  quietRetreat: -2,
  simplifyingTrade: -2,
  closerToKing: 1,
};
export const DEFAULT_EXTRA_LINES: ExtraLineRules = { mateAt: 10, winningAt: 30 };

/** One bot as written in bots.json, after checking. */
export interface BotEntry {
  id: string;
  name: string;
  title: string;
  bio: string;
  style: BotStyle;
  rating: number;
  /** Accent colour, lower case #rrggbb. */
  color: string;
  /** File name in bots/avatars/, or '' for no picture yet (the app shows a placeholder). */
  avatar: string;
  /** Bots with moods only: file name of the evil-mood picture, or ''. */
  avatarEvil: string;
  /** Who drew the picture(s), shown in Settings > About. '' when there is no picture or no credit yet. */
  credits: string;
  /** Speaks on 1 event in this many; 1 = every move. */
  talkEvery: number;
  moods: MoodRules | null;
  fullStrengthAfterBlunder: boolean;
  /** Scores in centipawns, think time in milliseconds. */
  forcing: ForcingRules | null;
  /** File name in bots/repertoire/, or ''. */
  repertoire: string;
  info: string;
  tag: string;
  extraLines: ExtraLineRules;
}

export interface BotCheckOptions {
  /** True when bots/avatars/<file> exists. Leave out to skip the file check. */
  avatarExists?: (file: string) => boolean;
  /** True when bots/lines/<id>.txt exists. Leave out to skip the check. */
  linesExist?: (id: string) => boolean;
  /** True when bots/repertoire/<file> exists. Leave out to skip the check. */
  repertoireExists?: (file: string) => boolean;
  /** File name used in messages. */
  file?: string;
}

/** bots.json is invalid. `problems` holds one plain sentence per problem. */
export class BotConfigError extends Error {
  constructor(
    readonly file: string,
    readonly problems: string[],
  ) {
    super(
      `${file} has ${problems.length === 1 ? 'a problem' : `${problems.length} problems`}. ` +
        `Fix ${problems.length === 1 ? 'it' : 'them'} and build again:\n` +
        problems.map((p) => `  - ${p}`).join('\n'),
    );
    this.name = 'BotConfigError';
  }
}

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5]
    .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio of two #rrggbb colours. */
export function contrastRatio(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
}

/** A "moods" value that is neither a boolean nor an object (already reported). */
const toggleIsBad = (v: unknown) => typeof v !== 'boolean' && !(v && typeof v === 'object' && !Array.isArray(v));

const show = (v: unknown) => (v === undefined ? 'nothing' : JSON.stringify(v));

/** Parses and checks the text of bots.json. Throws BotConfigError listing every problem found. */
export function parseBots(text: string, opts: BotCheckOptions = {}): BotEntry[] {
  const file = opts.file ?? 'bots/bots.json';
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch (e) {
    throw new BotConfigError(file, [`it is not valid JSON (${(e as Error).message}). Check for a missing comma, quote or bracket.`]);
  }
  return checkBots(data, { ...opts, file });
}

/** Checks parsed bots.json data. Throws BotConfigError listing every problem found. */
export function checkBots(data: unknown, opts: BotCheckOptions = {}): BotEntry[] {
  const file = opts.file ?? 'bots/bots.json';
  const problems: string[] = [];
  if (!Array.isArray(data)) throw new BotConfigError(file, ['it must be a list of bots: start with [ and end with ].']);
  if (data.length === 0) throw new BotConfigError(file, ['the list is empty: at least one bot is needed (the first one is the default).']);

  const out: BotEntry[] = [];
  const seen = new Map<string, number>();
  data.forEach((raw, i) => {
    const n = i + 1;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      problems.push(`entry ${n}: must be an object in { }, got ${show(raw)}.`);
      return;
    }
    const e = raw as Record<string, unknown>;
    const label = typeof e.id === 'string' && e.id ? `entry ${n} ("${e.id}")` : `entry ${n}`;
    const bad = (field: string, msg: string) => problems.push(`${label}, field "${field}": ${msg}`);

    for (const k of Object.keys(e)) {
      if (!ALLOWED.includes(k)) bad(k, `unknown field. Allowed fields: ${ALLOWED.join(', ')}.`);
    }
    for (const k of REQUIRED) {
      if (!(k in e)) bad(k, 'missing. Every bot needs this field.');
    }

    const text = (field: keyof typeof LIMITS | 'id', required: boolean): string => {
      const v = e[field];
      if (v === undefined) return '';
      if (typeof v !== 'string') {
        bad(field, `must be text in quotes, got ${show(v)}.`);
        return '';
      }
      if (required && !v.trim()) bad(field, 'must not be empty.');
      const max = field === 'id' ? 40 : LIMITS[field];
      if (v.length > max) bad(field, `is ${v.length} characters long; the most is ${max}.`);
      return v.trim();
    };

    const id = text('id', true);
    if (id && !/^[a-z][a-z0-9-]*$/.test(id)) bad('id', `"${id}" must use only lower-case letters, digits and hyphens, starting with a letter.`);
    if (id && seen.has(id)) bad('id', `"${id}" is already used by entry ${seen.get(id)}. Every id must be different.`);
    if (id && !seen.has(id)) seen.set(id, n);
    if (id && opts.linesExist && !opts.linesExist(id))
      problems.push(
        `${label}: its lines file bots/lines/${id}.txt is missing. Every bot needs one: copy another bot's file to bots/lines/${id}.txt and change the phrases. (If you renamed the id, rename the lines file too; players' saved choices use the old id.)`,
      );

    const name = text('name', true);
    const title = text('title', true);
    const bio = text('bio', true);
    const credits = text('credits', false);

    let style: BotStyle = 'human';
    if (e.style !== undefined) {
      if (typeof e.style === 'string' && (BOT_STYLES as readonly string[]).includes(e.style)) style = e.style as BotStyle;
      else bad('style', `must be one of ${BOT_STYLES.map((s) => `"${s}"`).join(', ')}, got ${show(e.style)}.`);
    }

    let rating = RATING_MIN;
    if (e.rating !== undefined) {
      if (typeof e.rating === 'number' && Number.isInteger(e.rating) && e.rating >= RATING_MIN && e.rating <= RATING_MAX) rating = e.rating;
      else bad('rating', `must be a whole number from ${RATING_MIN} to ${RATING_MAX} (no quotes), got ${show(e.rating)}.`);
    }

    let color = '#000000';
    if (e.color !== undefined) {
      if (typeof e.color !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(e.color)) {
        bad('color', `must be a colour written as # and six hex digits, like "#a9c23f", got ${show(e.color)}.`);
      } else {
        color = e.color.toLowerCase();
        const c = contrastRatio(color, PANEL_BG);
        if (c < MIN_CONTRAST)
          bad('color', `"${e.color}" is too dark to read on the app's dark panels (contrast ${c.toFixed(2)}:1, needs ${MIN_CONTRAST}:1). Pick a lighter colour.`);
      }
    }

    const picture = (field: 'avatar' | 'avatarEvil'): string => {
      const v = e[field];
      if (v === undefined || v === '') return '';
      if (typeof v !== 'string') {
        bad(field, `must be a file name in quotes, or "" for no picture, got ${show(v)}.`);
        return '';
      }
      if (/[/\\]/.test(v) || v.startsWith('.')) {
        bad(field, `"${v}" must be just the file name inside bots/avatars/, with no folder.`);
        return '';
      }
      const ext = v.slice(v.lastIndexOf('.')).toLowerCase();
      if (!v.includes('.') || !AVATAR_EXTENSIONS.includes(ext)) {
        bad(field, `"${v}" must be a PNG, JPG or WebP file (${AVATAR_EXTENSIONS.join(', ')}).`);
        return '';
      }
      if (opts.avatarExists && !opts.avatarExists(v)) {
        bad(field, `file not found: bots/avatars/${v}. Check the spelling and the upper and lower case letters.`);
        return '';
      }
      return v;
    };
    const avatar = picture('avatar');

    // Behaviour ---------------------------------------------------------------
    const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
    /** A number field inside an object field, checked against a range. */
    const num = (obj: Record<string, unknown>, path: string, key: string, dflt: number, min: number, max: number, whole = false): number => {
      const v = obj[key];
      if (v === undefined) return dflt;
      if (typeof v !== 'number' || !Number.isFinite(v) || v < min || v > max || (whole && !Number.isInteger(v))) {
        bad(`${path}.${key}`, `must be a ${whole ? 'whole ' : ''}number from ${min} to ${max} (no quotes), got ${show(v)}.`);
        return dflt;
      }
      return v;
    };
    const onlyKeys = (obj: Record<string, unknown>, path: string, keys: readonly string[]) => {
      for (const k of Object.keys(obj)) if (!keys.includes(k)) bad(`${path}.${k}`, `unknown field. Allowed fields in "${path}": ${keys.join(', ')}.`);
    };
    /** false/absent, true (all defaults) or an object; returns the object or null. */
    const toggle = (field: string, what: string): Record<string, unknown> | null => {
      const v = e[field];
      if (v === undefined || v === false) return null;
      if (v === true) return {};
      if (isObject(v)) return v;
      bad(field, `must be false (no ${what}), true (${what} with the default numbers) or { } with numbers, got ${show(v)}.`);
      return null;
    };

    let talkEvery = 3;
    if (e.talk !== undefined) {
      const m = typeof e.talk === 'string' ? /^\s*1\s+in\s+(\d+)\s*$/i.exec(e.talk) : null;
      if (typeof e.talk === 'string' && /^\s*every move\s*$/i.test(e.talk)) talkEvery = 1;
      else if (m && +m[1] >= 2 && +m[1] <= TALK_MAX) talkEvery = +m[1];
      else bad('talk', `must be "every move" or "1 in N" with N from 2 to ${TALK_MAX} (like "${DEFAULT_TALK}"), got ${show(e.talk)}.`);
    }

    let moods: MoodRules | null = null;
    const mo = toggle('moods', 'moods');
    if (mo) {
      onlyKeys(mo, 'moods', Object.keys(DEFAULT_MOODS));
      moods = {
        evilAt: num(mo, 'moods', 'evilAt', DEFAULT_MOODS.evilAt, 0, 100),
        uneasyBelow: num(mo, 'moods', 'uneasyBelow', DEFAULT_MOODS.uneasyBelow, 0, 100),
        uneasyFromMove: num(mo, 'moods', 'uneasyFromMove', DEFAULT_MOODS.uneasyFromMove, 1, 1000, true),
      };
    }

    let fullStrengthAfterBlunder = false;
    if (e.fullStrengthAfterBlunder !== undefined) {
      if (typeof e.fullStrengthAfterBlunder === 'boolean') fullStrengthAfterBlunder = e.fullStrengthAfterBlunder;
      else bad('fullStrengthAfterBlunder', `must be true or false (no quotes), got ${show(e.fullStrengthAfterBlunder)}.`);
    }

    let forcing: ForcingRules | null = null;
    const fo = toggle('forcing', 'forcing moves');
    if (fo) {
      const d = DEFAULT_FORCING_FILE;
      onlyKeys(fo, 'forcing', [...Object.keys(d), 'weights']);
      const cp = (key: keyof typeof d, min: number, max: number) => Math.round(num(fo, 'forcing', key, d[key] as number, min, max) * 100);
      let think = d.think;
      if (fo.think !== undefined) {
        const t = fo.think;
        if (Array.isArray(t) && t.length === 2 && t.every((x) => typeof x === 'number' && Number.isFinite(x) && x >= 0 && x <= 10) && t[0] <= t[1]) think = [t[0], t[1]];
        else bad('forcing.think', `must be [shortest, longest] in seconds, two numbers from 0 to 10 with the shortest first, like [0.6, 1.8], got ${show(t)}.`);
      }
      let weights = { ...DEFAULT_WEIGHTS };
      if (fo.weights !== undefined) {
        if (!isObject(fo.weights)) bad('forcing.weights', `must be { } with numbers, like { "check": 3 }, got ${show(fo.weights)}.`);
        else {
          const w = fo.weights;
          onlyKeys(w, 'forcing.weights', Object.keys(DEFAULT_WEIGHTS));
          weights = Object.fromEntries(
            Object.entries(DEFAULT_WEIGHTS).map(([k, v]) => [k, num(w, 'forcing.weights', k, v, -100, 100, true)]),
          ) as unknown as ForcingWeights;
        }
      }
      forcing = {
        margin: cp('margin', 0, 10),
        marginAfterBlunder: cp('marginAfterBlunder', 0, 10),
        winningFrom: cp('winningFrom', -100, 100),
        notLosingFrom: cp('notLosingFrom', -100, 100),
        depth: num(fo, 'forcing', 'depth', d.depth, 1, 30, true),
        lines: num(fo, 'forcing', 'lines', d.lines, 1, 10, true),
        thinkMs: [Math.round(think[0] * 1000), Math.round(think[1] * 1000)],
        weights,
      };
    }

    let repertoire = '';
    if (e.repertoire !== undefined && e.repertoire !== '') {
      const v = e.repertoire;
      if (typeof v !== 'string') bad('repertoire', `must be a file name in quotes, or "" for none, got ${show(v)}.`);
      else if (/[/\\]/.test(v) || v.startsWith('.')) bad('repertoire', `"${v}" must be just the file name inside bots/repertoire/, with no folder.`);
      else if (!v.toLowerCase().endsWith('.txt')) bad('repertoire', `"${v}" must be a .txt file in bots/repertoire/.`);
      else if (opts.repertoireExists && !opts.repertoireExists(v))
        bad('repertoire', `file not found: bots/repertoire/${v}. Check the spelling and the upper and lower case letters.`);
      else repertoire = v;
    }

    const plain = (field: 'info' | 'tag', max: number): string => {
      const v = e[field];
      if (v === undefined) return '';
      if (typeof v !== 'string') {
        bad(field, `must be text in quotes, or "" for none, got ${show(v)}.`);
        return '';
      }
      if (v.length > max) bad(field, `is ${v.length} characters long; the most is ${max}.`);
      return v.trim();
    };
    const info = plain('info', INFO_MAX);
    const tag = plain('tag', TAG_MAX);

    let extraLines = { ...DEFAULT_EXTRA_LINES };
    if (e.extraLines !== undefined) {
      if (!isObject(e.extraLines)) bad('extraLines', `must be { } with numbers, like { "mateAt": 10, "winningAt": 30 }, got ${show(e.extraLines)}.`);
      else {
        const x = e.extraLines;
        onlyKeys(x, 'extraLines', Object.keys(DEFAULT_EXTRA_LINES));
        extraLines = {
          mateAt: num(x, 'extraLines', 'mateAt', DEFAULT_EXTRA_LINES.mateAt, 0, 100),
          winningAt: num(x, 'extraLines', 'winningAt', DEFAULT_EXTRA_LINES.winningAt, 0, 100),
        };
      }
    }

    let avatarEvil = '';
    if (e.avatarEvil !== undefined && !moods && !(e.moods !== undefined && toggleIsBad(e.moods)))
      bad('avatarEvil', `only a bot with moods has an evil mood. Add "moods" to this bot, or remove this field.`);
    else avatarEvil = picture('avatarEvil');

    out.push({
      id, name, title, bio, style, rating, color, avatar, avatarEvil, credits,
      talkEvery, moods, fullStrengthAfterBlunder, forcing, repertoire, info, tag, extraLines,
    });
  });

  if (problems.length) throw new BotConfigError(file, problems);
  return out;
}
