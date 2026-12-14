// Reads and checks bots/bots.json, the one config file for every bot (see "Changing the bots"
// in README.md). Used by the Vite plugin at dev and build time and by the tests. No Node imports:
// the caller says which picture files exist.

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
const ALLOWED: readonly string[] = [...REQUIRED, ...OPTIONAL];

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
  /** chess only: file name of the evil-mood picture, or ''. */
  avatarEvil: string;
  /** Who drew the picture(s), shown in Settings > About. '' when there is no picture or no credit yet. */
  credits: string;
}

export interface BotCheckOptions {
  /** True when bots/avatars/<file> exists. Leave out to skip the file check. */
  avatarExists?: (file: string) => boolean;
  /** Ids that have commentary lines in src/persona/lines.ts. Leave out to skip the check. */
  knownIds?: readonly string[];
  /** Ids allowed to have avatarEvil (chess). */
  evilIds?: readonly string[];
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
  const evilIds = opts.evilIds ?? ['chess'];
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
    if (id && opts.knownIds && !opts.knownIds.includes(id))
      bad('id', `"${id}" is not a known bot. Ids are tied to code (commentary lines in src/persona/lines.ts), so they must never be renamed; a new bot needs a developer to add its lines first. Known ids: ${opts.knownIds.join(', ')}.`);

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
    let avatarEvil = '';
    if (e.avatarEvil !== undefined && id && !evilIds.includes(id)) bad('avatarEvil', `only ${evilIds.join(', ')} has an evil mood; remove this field.`);
    else avatarEvil = picture('avatarEvil');

    out.push({ id, name, title, bio, style, rating, color, avatar, avatarEvil, credits });
  });

  if (problems.length) throw new BotConfigError(file, problems);
  return out;
}
