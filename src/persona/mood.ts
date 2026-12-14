// Moods, for a bot with "moods" in bots/bots.json. It starts calm, grows uneasy as the game drags
// on or when the player plays well, and turns evil when it is losing badly, when it blunders, and
// for the rest of the game after the player's first blunder. The numbers come from bots.json.
import type { Mood, MoodRules } from './profile';
import type { MoveQuality } from './types';

/**
 * Mood after a move. First match wins:
 * 1. evil once the player has blundered this game (pass userHasBlundered), or if the last player move was a blunder;
 * 2. evil if the bot's win chance is at or below rules.evilAt;
 * 3. uneasy if the bot's win chance is below rules.uneasyBelow, from move rules.uneasyFromMove on,
 *    or after a brilliant or great player move;
 * 4. calm otherwise.
 * The commentator tracks userHasBlundered (reset on game-start, kept through undo) and also shows
 * the evil face for the moment the bot itself blunders.
 */
export function moodOf(
  rules: MoodRules,
  moveNumber: number,
  botWinChance: number,
  lastUserQuality?: MoveQuality,
  userHasBlundered = false,
): Mood {
  if (userHasBlundered || lastUserQuality === 'blunder') return 'evil';
  if (botWinChance <= rules.evilAt) return 'evil';
  if (botWinChance < rules.uneasyBelow || moveNumber >= rules.uneasyFromMove) return 'uneasy';
  if (lastUserQuality === 'brilliant' || lastUserQuality === 'great') return 'uneasy';
  return 'calm';
}

/** True for a quiet move: no capture, check, mate, promotion or castling. */
export function isQuietSan(san: string | undefined): boolean {
  return !!san && !/[x+#=]/.test(san) && !san.startsWith('O-O');
}
