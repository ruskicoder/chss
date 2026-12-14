// Picks what a bot says about each game event, from its lines file (bots/lines/<id>.txt) and the
// behaviour fields in bots/bots.json (see "Changing the bots" in README.md).
// Rules: always speak on game-start, game-end, brilliant, blunder, miss and swings of 20+ win
// chance points; speak on anything else 1 time in "talk" (every time for "every move"); one line
// per move (a mandatory event may still follow an optional line for the same move); never reuse
// one of the last 10 lines. Deterministic for a given seed.
import { isQuietSan, moodOf } from './mood';
import { profileOf } from './personas';
import type { BotProfile, LineBank, Mood } from './profile';
import type { CommentEvent, Commentator, MoveQuality, Persona } from './types';

export const RECENT = 10;
export const SWING = 20;
/** After this many quiet optional events in a row, the next one speaks. */
export const MAX_QUIET = 5;

const MUST_QUALITY = new Set<MoveQuality>(['brilliant', 'blunder', 'miss']);
const MOVE_KINDS = new Set(['move', 'capture', 'check', 'castle', 'promotion', 'eval-swing']);

/** Small seeded RNG (mulberry32). Returns floats in [0, 1). */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Change in the mover's win chance, if both numbers are known. */
export function swingOf(ev: CommentEvent): number | undefined {
  return ev.winBefore === undefined || ev.winAfter === undefined ? undefined : ev.winAfter - ev.winBefore;
}

/** True when the commentator must speak (unless the move already had a mandatory line). */
export function isMandatory(ev: CommentEvent): boolean {
  if (ev.kind === 'game-start' || ev.kind === 'game-end') return true;
  if (ev.quality && MUST_QUALITY.has(ev.quality)) return true;
  const s = swingOf(ev);
  return s !== undefined && Math.abs(s) >= SWING;
}

function userWin(ev: CommentEvent): number | undefined {
  if (ev.winAfter === undefined) return undefined;
  return ev.by === 'user' ? ev.winAfter : 100 - ev.winAfter;
}

function value(key: string, ev: CommentEvent): string | undefined {
  switch (key) {
    case 'san': return ev.san || undefined;
    case 'opening': return ev.opening || undefined;
    case 'move': return String(ev.moveNumber);
    case 'reason': return ev.reason || undefined;
    case 'win': {
      const w = userWin(ev);
      return w === undefined ? undefined : String(Math.round(w));
    }
    default: return undefined;
  }
}

/** Fills placeholders, or returns null when one has no value for this event. */
export function fillLine(template: string, ev: CommentEvent): string | null {
  let ok = true;
  const out = template.replace(/\{(\w+)\}/g, (_, k: string) => {
    const v = value(k, ev);
    if (v === undefined) ok = false;
    return v ?? '';
  });
  return ok ? out : null;
}

/** The section for a move of this quality by the event's side. */
function qualitySection(ev: CommentEvent, q: MoveQuality): string {
  if (ev.by === 'user') return `user.${q}`;
  if (q === 'brilliant' || q === 'great') return 'bot.strong';
  if (q === 'inaccuracy' || q === 'mistake' || q === 'blunder' || q === 'miss') return 'bot.bad';
  return 'bot.normal';
}

/** Sections to try for an event, best first; later ones are fallbacks. */
export function route(ev: CommentEvent): string[] {
  switch (ev.kind) {
    case 'game-start': return ['gameStart'];
    case 'game-end': return [`end.${ev.result ?? 'draw'}`];
    case 'undo': return ['undo'];
    case 'idle': return ['idle'];
  }
  const out: string[] = [];
  const q = ev.quality;
  if (q && MUST_QUALITY.has(q)) out.push(qualitySection(ev, q));
  const s = swingOf(ev);
  if (s !== undefined && (Math.abs(s) >= SWING || (ev.kind === 'eval-swing' && s !== 0))) {
    const userGain = ev.by === 'user' ? s : -s;
    out.push(userGain > 0 ? 'swing.up' : 'swing.down');
  }
  if (q && (q === 'great' || q === 'inaccuracy' || q === 'mistake')) out.push(qualitySection(ev, q));
  if (ev.kind === 'capture' || ev.kind === 'check' || ev.kind === 'castle' || ev.kind === 'promotion') out.push(ev.kind);
  if (q) out.push(qualitySection(ev, q));
  if (ev.by === 'user' && q && (q === 'blunder' || q === 'miss')) out.push('user.mistake');
  out.push(ev.by === 'user' ? 'user.any' : 'bot.normal');
  return out;
}

/** [extra....] sections to try first, in every mood (names without "extra."). */
export function extraRoute(ev: CommentEvent, firstBlunder: boolean, rules: BotProfile['extraLines']): string[] {
  const q = ev.quality;
  switch (ev.kind) {
    case 'game-start':
    case 'undo':
      return [];
    case 'idle':
      return ['hesitation'];
    case 'game-end':
      return ev.result === 'draw' ? ['draw'] : ev.result === 'bot-won' ? ['winning'] : [];
  }
  if (ev.by === 'user') {
    if (firstBlunder) return ['first-blunder'];
    if (q === 'blunder') return ['blunder-again'];
    if (ev.kind === 'move' && isQuietSan(ev.san) && (!q || q === 'good' || q === 'excellent' || q === 'inaccuracy')) return ['passive'];
    return [];
  }
  const out: string[] = [];
  if (q === 'brilliant') {
    if (ev.san?.startsWith('R')) out.push('rook-sacrifice');
    out.push('sacrifice');
  }
  const userWin = ev.winAfter === undefined ? undefined : 100 - ev.winAfter;
  if (ev.kind === 'check' || /[+#]/.test(ev.san ?? '') || (userWin !== undefined && userWin <= rules.mateAt)) out.push('mate');
  if (userWin !== undefined && userWin <= rules.winningAt) out.push('winning');
  return out;
}

export interface PersonaCommentator extends Commentator {
  /** Current mood: 'calm', 'uneasy' or 'evil' for a bot with moods, always 'calm' for the others. */
  readonly mood: Mood;
  /** The player has blundered this game. A bot with fullStrengthAfterBlunder plays at full strength from here to the end of the game. */
  readonly userBlundered: boolean;
}

/** A commentator for a bot. `profile` defaults to the bot's own, from bots/. */
export function createCommentator(persona: Persona, seed?: number, profile: BotProfile = profileOf(persona.id)): PersonaCommentator {
  const { lines, moods: rules } = profile;
  const chance = 1 / profile.talkEvery;
  const startSeed = seed ?? Math.floor(Math.random() * 2 ** 32);
  let rng = mulberry32(startSeed);
  let recentText: string[] = [];
  let recentTpl: string[] = [];
  let spoken = new Map<string, 'must' | 'optional'>();
  let quiet = 0;
  let mood: Mood = 'calm';
  // Game state, reset on game-start.
  let blundered = false;
  let firstBlunder = false;
  let lastUserQuality: MoveQuality | undefined;
  let botWin = 50;

  function update(ev: CommentEvent): void {
    firstBlunder = false;
    if (ev.kind === 'game-start') {
      blundered = false;
      lastUserQuality = undefined;
      botWin = 50;
    }
    if (ev.by === 'user' && ev.quality && ev.kind !== 'game-end' && ev.kind !== 'undo' && ev.kind !== 'idle') {
      lastUserQuality = ev.quality;
      if (ev.quality === 'blunder' && !blundered) {
        blundered = true;
        firstBlunder = true;
      }
    }
    if (!rules) return;
    if (ev.winAfter !== undefined) botWin = ev.by === 'bot' ? ev.winAfter : 100 - ev.winAfter;
    if (ev.kind === 'game-end') botWin = ev.result === 'user-won' ? 0 : ev.result === 'bot-won' ? 100 : 50;
    mood = moodOf(rules, ev.moveNumber, botWin, lastUserQuality, blundered);
    if (ev.by === 'bot' && ev.quality === 'blunder' && ev.kind !== 'game-end') mood = 'evil';
  }

  function pools(ev: CommentEvent): (string[] | undefined)[] {
    // Evil uses only the evil sections; uneasy tries its own sections, then the normal ones.
    const banks: LineBank[] = mood === 'evil' ? [lines.evil] : mood === 'uneasy' ? [lines.uneasy, lines.base] : [lines.base];
    const out: (string[] | undefined)[] = extraRoute(ev, firstBlunder, profile.extraLines).map((k) => lines.extra[k]);
    for (const key of route(ev)) for (const b of banks) out.push(b[key]);
    return out;
  }

  function pick(ev: CommentEvent): { text: string; tpl: string } | null {
    for (const pool of pools(ev)) {
      if (!pool?.length) continue;
      const cands: { text: string; tpl: string }[] = [];
      for (const tpl of pool) {
        const text = fillLine(tpl, ev);
        if (text !== null && !recentTpl.includes(tpl) && !recentText.includes(text)) cands.push({ text, tpl });
      }
      if (cands.length) return cands[Math.floor(rng() * cands.length)];
    }
    return null;
  }

  function remember(c: { text: string; tpl: string }): void {
    recentText.push(c.text);
    recentTpl.push(c.tpl);
    if (recentText.length > RECENT) recentText.shift();
    if (recentTpl.length > RECENT) recentTpl.shift();
  }

  return {
    get mood() {
      return mood;
    },
    get userBlundered() {
      return blundered;
    },
    comment(ev) {
      update(ev);
      if (ev.kind === 'game-start' || ev.kind === 'undo') spoken = new Map();
      const must = profile.talkEvery === 1 || isMandatory(ev);
      const key = MOVE_KINDS.has(ev.kind) ? `${ev.by}:${ev.moveNumber}` : null;
      if (key) {
        const prior = spoken.get(key);
        if (prior === 'must' || (prior === 'optional' && !must)) return null;
      }
      if (!must) {
        const roll = rng();
        if (roll >= chance && quiet < MAX_QUIET) {
          quiet++;
          return null;
        }
      }
      const c = pick(ev);
      if (!c) {
        if (!must) quiet++;
        return null;
      }
      quiet = 0;
      remember(c);
      if (key) spoken.set(key, must ? 'must' : 'optional');
      return c.text;
    },
    reset() {
      rng = mulberry32(startSeed);
      recentText = [];
      recentTpl = [];
      spoken = new Map();
      quiet = 0;
      mood = 'calm';
      blundered = false;
      firstBlunder = false;
      lastUserQuality = undefined;
      botWin = 50;
    },
  };
}
