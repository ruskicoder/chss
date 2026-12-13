// The protagonist, chess: a ruthless, unblinking bot that treats every game like a public execution.
// Starts deadpan and teacherly, grows uneasy as the game drags on or when the user plays well,
// and turns evil when it is losing badly, when it blunders, and for the rest of the game after
// the user's first blunder ("one blunder and the player is gone").
import { CHESS_CALM_SVG, CHESS_EVIL_SVG } from './avatars';
import type { MoveQuality } from './types';

export { CHESS_CALM_SVG, CHESS_EVIL_SVG };

export const CHESS_ID = 'chess';

export type ChessMood = 'calm' | 'uneasy' | 'evil';

/** The bot's win chance at or below this: evil (the user is beating it). */
export const EVIL_AT = 15;
/** The bot's win chance below this: uneasy. */
export const UNEASY_BELOW = 40;
/** From this move number on: uneasy, the game is dragging. */
export const UNEASY_FROM_MOVE = 25;

/** Move choice intent for the app; the full rule is in PERSONA-INTEGRATION.md. */
export const CHESS_PLAY_NOTES =
  'Always attacking. Among moves within about 1.0 pawn of the best, pick the most forcing: checks, then captures and sacrifices (rooks first), then moves toward the enemy king and flank pawn storms. Prefers suffering over clean simplification, never offers or accepts a draw, and plays full strength from the user\'s first blunder to the end of the game.';

/**
 * Mood after a move. First match wins:
 * 1. evil once the user has blundered this game (pass userHasBlundered), or if the last user move was a blunder;
 * 2. evil if the bot's win chance is at or below 15 (the user is beating it, or it blundered);
 * 3. uneasy if the bot's win chance is below 40, from move 25 on, or after a user brilliant or great move;
 * 4. calm otherwise.
 * The commentator tracks userHasBlundered (reset on game-start, kept through undo) and also shows
 * the evil face for the moment the bot itself blunders.
 */
export function chessMood(
  moveNumber: number,
  botWinChance: number,
  lastUserQuality?: MoveQuality,
  userHasBlundered = false,
): ChessMood {
  if (userHasBlundered || lastUserQuality === 'blunder') return 'evil';
  if (botWinChance <= EVIL_AT) return 'evil';
  if (botWinChance < UNEASY_BELOW || moveNumber >= UNEASY_FROM_MOVE) return 'uneasy';
  if (lastUserQuality === 'brilliant' || lastUserQuality === 'great') return 'uneasy';
  return 'calm';
}

/** The avatar markup for a mood: the evil face for 'evil', the calm one otherwise. */
export function chessAvatar(mood: ChessMood): string {
  return mood === 'evil' ? CHESS_EVIL_SVG : CHESS_CALM_SVG;
}

/** True for a quiet move: no capture, check, mate, promotion or castling. */
export function isQuietSan(san: string | undefined): boolean {
  return !!san && !/[x+#=]/.test(san) && !san.startsWith('O-O');
}
