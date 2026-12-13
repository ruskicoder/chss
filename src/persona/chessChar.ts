// The protagonist, chess: a hooded coach who is always watching.
// Calm while the user plays well, playfully evil when the user slips or the bot takes over.
// The app uses chessMood() to swap the avatar; the commentator uses it to pick mood lines.
import { CHESS_CALM_SVG, CHESS_EVIL_SVG } from './avatars';
import type { CommentEvent } from './types';

export { CHESS_CALM_SVG, CHESS_EVIL_SVG };

export const CHESS_ID = 'chess';

export type ChessMood = 'calm' | 'evil';

/** The user's win chance falls to or below this: evil. */
export const EVIL_AT = 25;
/** The user's win chance climbs to or above this: calm again. */
export const CALM_AT = 50;

/**
 * Play style notes for chess. It plays the human style at 1500 today; when the app gains a way
 * to bias move choice, chess should prefer the sharpest, most attacking of the candidate moves.
 */
export const CHESS_PLAY_NOTES =
  'Attacking player: prefers checks, captures and threats against the king, happily sacrifices a pawn for the initiative, and keeps pieces pointed at the enemy king.';

function userWin(ev: CommentEvent): number | undefined {
  if (ev.winAfter === undefined) return undefined;
  return ev.by === 'user' ? ev.winAfter : 100 - ev.winAfter;
}

/**
 * The mood after an event, given the mood before it. Rules, first match wins:
 * game-start and undo reset to calm; game-end is evil only when the bot won;
 * a user mistake, blunder or miss turns evil; a user brilliant, great or best move calms it;
 * a bot mistake, blunder or miss calms it; otherwise the user's win chance decides
 * (at or below 25 evil, at or above 50 calm, in between the mood holds).
 */
export function chessMood(ev: CommentEvent, current: ChessMood = 'calm'): ChessMood {
  if (ev.kind === 'game-start' || ev.kind === 'undo') return 'calm';
  if (ev.kind === 'game-end') return ev.result === 'bot-won' ? 'evil' : 'calm';
  const q = ev.quality;
  if (ev.by === 'user' && (q === 'mistake' || q === 'blunder' || q === 'miss')) return 'evil';
  if (ev.by === 'user' && (q === 'brilliant' || q === 'great' || q === 'best')) return 'calm';
  if (ev.by === 'bot' && (q === 'mistake' || q === 'blunder' || q === 'miss')) return 'calm';
  const w = userWin(ev);
  if (w !== undefined) {
    if (w <= EVIL_AT) return 'evil';
    if (w >= CALM_AT) return 'calm';
  }
  return current;
}

/** The avatar markup for a mood. */
export function chessAvatar(mood: ChessMood): string {
  return mood === 'evil' ? CHESS_EVIL_SVG : CHESS_CALM_SVG;
}
