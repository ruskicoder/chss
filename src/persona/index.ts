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
export { DEFAULT_PERSONA_ID, PERSONAS, STYLE_LABEL, personaById, ratingLabel } from './personas';
export { CHESS_ID, CHESS_PLAY_NOTES, chessMood, isQuietSan, type ChessMood } from './chessChar';
export { avatarView, creditsLine, imageHtml, initialOf, placeholderHtml, type AvatarView } from './avatar';
