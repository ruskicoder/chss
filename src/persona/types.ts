// Contract between the persona and commentary module (src/persona) and the app (src/ui/app.ts).
// Keep this file byte-identical on every branch.

export type MoveQuality =
  | 'book' | 'brilliant' | 'great' | 'best' | 'excellent'
  | 'good' | 'inaccuracy' | 'mistake' | 'blunder' | 'miss';

export type BotStyleId = 'human' | 'balanced' | 'speed' | 'god';

/** One bot picture, made by the build in several square sizes from bots/avatars/. */
export interface AvatarImage {
  /** URL of the 128 px WebP. */
  src: string;
  /** Every size, for the img srcset attribute ("<url> 64w, <url> 128w, <url> 256w"). */
  srcset: string;
}

export interface Persona {
  id: string;
  name: string;
  /** Short role line under the name, e.g. "Hype coach". */
  title: string;
  /** One or two sentences shown in the bot picker. */
  bio: string;
  /** The bot's picture (drawn by a human illustrator), or null: the UI then shows a placeholder. */
  avatar: AvatarImage | null;
  /** chess only: the picture for the evil mood, or null to use `avatar` with a red tint. */
  avatarEvil: AvatarImage | null;
  /** Who drew the picture(s); empty when there is no credit yet. */
  credits: string;
  /** Accent colour for the chat bubble and picker card. */
  color: string;
  style: BotStyleId;
  rating: number;
}

export type CommentEventKind =
  | 'game-start' | 'move' | 'capture' | 'check' | 'castle'
  | 'promotion' | 'eval-swing' | 'game-end' | 'undo' | 'idle';

export interface CommentEvent {
  kind: CommentEventKind;
  by: 'user' | 'bot';
  san?: string;
  quality?: MoveQuality;
  opening?: string;
  /** Mover's win chance before and after the move, 0..100. */
  winBefore?: number;
  winAfter?: number;
  moveNumber: number;
  result?: 'user-won' | 'bot-won' | 'draw';
  /** Game-end reason in plain words, e.g. "checkmate", "stalemate". */
  reason?: string;
}

export interface Commentator {
  /** A line to show now, or null to stay quiet. Never repeats one of its last 10 lines. */
  comment(ev: CommentEvent): string | null;
  reset(): void;
}

export interface PersonaModule {
  personas: Persona[];
  createCommentator(persona: Persona, seed?: number): Commentator;
}
