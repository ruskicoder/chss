// The cast. All characters are original. None of them is, or imitates, a real person.
import { AVATARS } from './avatars';
import type { BotStyleId, Persona } from './types';

/** The protagonist and default opponent: first card in the picker. */
export const DEFAULT_PERSONA_ID = 'chess';

export const PERSONAS: Persona[] = [
  {
    id: 'chess',
    name: 'chess',
    title: 'Your coach. Always watching.',
    bio: 'A quiet hooded figure who lives inside the board. Calm while you play well, a little sinister when you slip, and always hungry for an attack.',
    avatarSvg: AVATARS.chess,
    color: '#d4cbb8',
    style: 'human',
    rating: 1500,
  },
  {
    id: 'coach-rally',
    name: 'Coach Rally',
    title: 'Hype coach',
    bio: 'Loud, loving and allergic to hanging pieces. Cheers every good move and panics at every blunder, all in the name of teaching.',
    avatarSvg: AVATARS['coach-rally'],
    color: '#f08a24',
    style: 'human',
    rating: 1200,
  },
  {
    id: 'flick',
    name: 'Flick',
    title: 'Blitz specialist',
    bio: 'Moves before you finish blinking. Casual, a bit smug, and secretly impressed when you find something good.',
    avatarSvg: AVATARS.flick,
    color: '#3fc1e8',
    style: 'speed',
    rating: 2500,
  },
  {
    id: 'captain-confetti',
    name: 'Captain Confetti',
    title: 'Challenge host',
    bio: 'Every game is a stunt and every good move wins an imaginary prize. Bring your best, the confetti cannons are loaded.',
    avatarSvg: AVATARS['captain-confetti'],
    color: '#f06bb4',
    style: 'balanced',
    rating: 900,
  },
  {
    id: 'old-bertram',
    name: 'Old Bertram',
    title: 'Club veteran',
    bio: 'Fifty years at the local club and still grumbling about modern openings. Underneath the tweed, a soft heart.',
    avatarSvg: AVATARS['old-bertram'],
    color: '#c9a273',
    style: 'human',
    rating: 1700,
  },
  {
    id: 'sensei-juniper',
    name: 'Sensei Juniper',
    title: 'Calm teacher',
    bio: 'Patient and kind. Explains the idea behind each move and praises good play without fuss.',
    avatarSvg: AVATARS['sensei-juniper'],
    color: '#a593e0',
    style: 'balanced',
    rating: 1500,
  },
  {
    id: 'park-bench-pat',
    name: 'Park Bench Pat',
    title: 'Park hustler',
    bio: 'Twenty years on the same bench, a pigeon audience and endless cheeky banter. Never mean, always grinning.',
    avatarSvg: AVATARS['park-bench-pat'],
    color: '#e6b422',
    style: 'human',
    rating: 1900,
  },
  {
    id: 'the-machine',
    name: 'The Machine',
    title: 'Engine',
    bio: 'Full strength, zero small talk. Speaks in short status lines and calculates everything, including its greetings.',
    avatarSvg: AVATARS['the-machine'],
    color: '#8fa3b5',
    style: 'god',
    rating: 3200,
  },
];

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
