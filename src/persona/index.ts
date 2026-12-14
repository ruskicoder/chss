// Persona and commentary module. See PERSONA-INTEGRATION.md for how the app uses it.
import { createCommentator } from './commentator';
import { PERSONAS } from './personas';
import type { PersonaModule } from './types';

export const personaModule: PersonaModule = {
  personas: PERSONAS,
  createCommentator,
};

export type * from './types';
export { createCommentator, type PersonaCommentator } from './commentator';
export { DEFAULT_PERSONA_ID, PERSONAS, PROFILES, STYLE_LABEL, personaById, profileOf, ratingLabel } from './personas';
export { isQuietSan, moodOf } from './mood';
export type * from './profile';
export { avatarView, creditsLine, imageHtml, initialOf, placeholderHtml, type AvatarView } from './avatar';
