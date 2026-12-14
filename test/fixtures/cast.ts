// A fixture cast in test/fixtures/cast/bots/ (not in bots/), loaded the way the build loads bots/.
// Tests of the commentator, the moods and the bot's own moves use it, so they do not depend on
// whatever the real bots in bots/ are.
//   gambit-ghost: moods, extra sections, every-move talk, full strength after a blunder,
//                 forcing moves and a repertoire.
//   steady-sam:   talks "1 in 3", no moods, plain behaviour.
import { join } from 'node:path';
import { loadBotFiles } from '../../scripts/vite-bots-plugin.mts';
import type { BotProfile } from '../../src/persona/profile';
import type { Persona } from '../../src/persona/types';

export const CAST_DIR = join(__dirname, 'cast', 'bots');

const loaded = loadBotFiles(CAST_DIR);

/** The fixture bots as the app sees them (no pictures). */
export const CAST: Persona[] = loaded.bots.map((b) => ({
  id: b.id,
  name: b.name,
  title: b.title,
  bio: b.bio,
  style: b.style,
  rating: b.rating,
  color: b.color,
  credits: b.credits,
  avatar: null,
  avatarEvil: null,
}));

export function castPersona(id: string): Persona {
  const p = CAST.find((b) => b.id === id);
  if (!p) throw new Error(`No fixture bot "${id}" in ${CAST_DIR}`);
  return p;
}

export function castProfile(id: string): BotProfile {
  const p = loaded.profiles.find((b) => b.id === id);
  if (!p) throw new Error(`No fixture bot "${id}" in ${CAST_DIR}`);
  return p;
}
