// The cast. Every value (names, titles, bios, styles, ratings, colours, pictures, credits, and
// how each bot behaves and what it says) lives in bots/, checked and turned into this module by
// scripts/vite-bots-plugin.mts. All characters are original. None of them is, or imitates, a real person.
import bots, { profiles } from 'virtual:chss-bots';
import type { BotProfile } from './profile';
import type { BotStyleId, Persona } from './types';

export const PERSONAS: Persona[] = bots;

/** Behaviour and lines of every bot, by id. */
export const PROFILES: ReadonlyMap<string, BotProfile> = new Map(profiles.map((p) => [p.id, p]));

/** The behaviour and lines of a bot. Throws for an id that is not in bots/bots.json. */
export function profileOf(id: string): BotProfile {
  const p = PROFILES.get(id);
  if (!p) throw new Error(`No bot with id "${id}" in bots/bots.json`);
  return p;
}

/** The default opponent: the first bot in bots/bots.json (the first card in the picker). */
export const DEFAULT_PERSONA_ID: string = PERSONAS[0].id;

export const STYLE_LABEL: Record<BotStyleId, string> = {
  human: 'Human',
  balanced: 'Balanced',
  speed: 'Speed',
  god: 'God',
};

/** Rating as shown in the UI: "max" for the full-strength engine, else the number. */
export function ratingLabel(p: Persona): string {
  return p.style === 'god' ? 'max' : String(p.rating);
}

export function personaById(id: string): Persona | undefined {
  return PERSONAS.find((p) => p.id === id);
}
