// User settings, kept in localStorage under chss.settings.v1.

import { DEFAULT_PERSONA_ID, PERSONAS, personaById } from './persona/personas';
import { DEFAULT_PIECE_SET, pieceSetById } from './ui/pieceSets';

export const RATING_MIN = 600;
export const RATING_MAX = 2600;
export const RATING_DEFAULT = 1500;

export type Theme = 'green' | 'blue';
export type BotStyle = 'human' | 'balanced' | 'speed' | 'god';
export type Mode = 'bot' | 'manual';
/** A piece style id from src/ui/pieceSets.ts. */
export type PieceSet = string;

/** Help toggles. They are kept per mode: off by default in Bot mode, on in Manual mode. */
export interface HelpToggles {
  hint: boolean;
  threat: boolean;
  humanArrow: boolean;
  /** Name patterns: openings, traps, tactics and endgames, from the library in patterns/. */
  names: boolean;
}

export interface Settings {
  theme: Theme;
  style: BotStyle;
  rating: number;
  mode: Mode;
  userColor: 'white' | 'black' | 'random';
  help: Record<Mode, HelpToggles>;
  dots: boolean;
  labels: boolean;
  evalBar: boolean;
  multiPv: number;
  alwaysQueen: boolean;
  /** Game sounds on or off (the mute button). */
  sound: boolean;
  /** Sound volume, 0..1. */
  volume: number;
  /** The bot's character (a persona id from src/persona). */
  persona: string;
  /** The bot's chat bubble on or off. */
  commentary: boolean;
  /** Piece style: an id from PIECE_SETS (CHSS modern by default). */
  pieces: PieceSet;
}

/** New visitors meet chess: its style and rating are the defaults. */
const DEFAULT_PERSONA = personaById(DEFAULT_PERSONA_ID) ?? PERSONAS[0];

export const DEFAULTS: Settings = {
  theme: 'green',
  style: DEFAULT_PERSONA.style,
  rating: clampRating(DEFAULT_PERSONA.rating),
  mode: 'bot',
  userColor: 'white',
  help: {
    bot: { hint: false, threat: false, humanArrow: false, names: false },
    manual: { hint: true, threat: true, humanArrow: true, names: true },
  },
  dots: true,
  labels: true,
  evalBar: true,
  multiPv: 3,
  alwaysQueen: false,
  sound: true,
  volume: 0.6,
  persona: DEFAULT_PERSONA.id,
  commentary: true,
  pieces: DEFAULT_PIECE_SET,
};

const KEY = 'chss.settings.v1';

/** Clamps a typed rating to the supported range. Non-numbers give the default. */
export function clampRating(value: unknown): number {
  const n = typeof value === 'number' ? value : parseFloat(String(value));
  if (!Number.isFinite(n)) return RATING_DEFAULT;
  return Math.min(RATING_MAX, Math.max(RATING_MIN, Math.round(n)));
}

function pick<T>(v: unknown, allowed: readonly T[], fallback: T): T {
  return allowed.includes(v as T) ? (v as T) : fallback;
}

function bool(v: unknown, fallback: boolean): boolean {
  return typeof v === 'boolean' ? v : fallback;
}

/** Merges stored values over the defaults, ignoring anything malformed. */
export function sanitize(raw: unknown): Settings {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const help = (r.help && typeof r.help === 'object' ? r.help : {}) as Record<string, Record<string, unknown>>;
  const toggles = (mode: Mode): HelpToggles => {
    const h = help[mode] ?? {};
    const d = DEFAULTS.help[mode];
    return {
      hint: bool(h.hint, d.hint),
      threat: bool(h.threat, d.threat),
      humanArrow: bool(h.humanArrow, d.humanArrow),
      names: bool(h.names, d.names),
    };
  };
  const mpv = Math.round(Number(r.multiPv));
  return {
    theme: pick(r.theme, ['green', 'blue'] as const, DEFAULTS.theme),
    style: pick(r.style, ['human', 'balanced', 'speed', 'god'] as const, DEFAULTS.style),
    rating: r.rating === undefined ? DEFAULTS.rating : clampRating(r.rating),
    mode: pick(r.mode, ['bot', 'manual'] as const, DEFAULTS.mode),
    userColor: pick(r.userColor, ['white', 'black', 'random'] as const, DEFAULTS.userColor),
    help: { bot: toggles('bot'), manual: toggles('manual') },
    dots: bool(r.dots, DEFAULTS.dots),
    labels: bool(r.labels, DEFAULTS.labels),
    evalBar: bool(r.evalBar, DEFAULTS.evalBar),
    multiPv: Number.isFinite(mpv) && mpv >= 1 && mpv <= 5 ? mpv : DEFAULTS.multiPv,
    alwaysQueen: bool(r.alwaysQueen, DEFAULTS.alwaysQueen),
    sound: bool(r.sound, DEFAULTS.sound),
    volume: typeof r.volume === 'number' && Number.isFinite(r.volume) ? Math.min(1, Math.max(0, r.volume)) : DEFAULTS.volume,
    persona: typeof r.persona === 'string' && personaById(r.persona) ? r.persona : DEFAULTS.persona,
    commentary: bool(r.commentary, DEFAULTS.commentary),
    pieces: typeof r.pieces === 'string' && pieceSetById(r.pieces) ? r.pieces : DEFAULTS.pieces,
  };
}

export function loadSettings(): Settings {
  try {
    const s = globalThis.localStorage?.getItem(KEY);
    return sanitize(s ? JSON.parse(s) : {});
  } catch {
    return sanitize({});
  }
}

export function saveSettings(s: Settings): void {
  try {
    globalThis.localStorage?.setItem(KEY, JSON.stringify(s));
  } catch {
    // Storage full or blocked: settings last for this visit only.
  }
}
