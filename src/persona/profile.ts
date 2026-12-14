// What each bot says and how it behaves, as read from bots/ by scripts/vite-bots-plugin.mts:
// the behaviour fields of bots/bots.json, the lines in bots/lines/<id>.txt and the opening
// repertoire in bots/repertoire/. Types only; every value lives in those files.

/** Phrases by section name, as in the lines file: 'gameStart', 'user.blunder', 'end.draw', ... */
export type LineBank = Record<string, string[]>;

export type Mood = 'calm' | 'uneasy' | 'evil';

export interface BotLines {
  /** The normal sections ([gameStart], [user.any], ...). */
  base: LineBank;
  /** [uneasy ...] sections: tried before the normal ones in the uneasy mood. */
  uneasy: LineBank;
  /** [evil ...] sections: the only ones used in the evil mood. */
  evil: LineBank;
  /** [extra....] sections, without the "extra." prefix: tried first, in every mood. */
  extra: LineBank;
}

/** "moods" in bots.json. Win chances are the bot's, 0 to 100. */
export interface MoodRules {
  /** Evil when the bot's win chance is at or below this. */
  evilAt: number;
  /** Uneasy when the bot's win chance is below this. */
  uneasyBelow: number;
  /** Uneasy from this move number on. */
  uneasyFromMove: number;
}

/** Points added to a candidate move by the forcing-move scorer ("forcing.weights" in bots.json). */
export interface ForcingWeights {
  check: number;
  capture: number;
  sacrifice: number;
  rookSacrifice: number;
  kingZone: number;
  pawnStorm: number;
  quietRetreat: number;
  simplifyingTrade: number;
  closerToKing: number;
}

/** "forcing" in bots.json. Scores are in centipawns here (pawns in the file). */
export interface ForcingRules {
  /** Candidates: Stockfish's lines within this many centipawns of the best. */
  margin: number;
  /** The same once the bot plays at full strength. */
  marginAfterBlunder: number;
  /** From this score the bot counts itself winning: it avoids trades and keeps pieces near the king. */
  winningFrom: number;
  /** From this score the bot is not losing: it avoids repeating positions and stalemate. */
  notLosingFrom: number;
  /** Stockfish search depth for its normal moves. */
  depth: number;
  /** How many of Stockfish's best lines it looks at. */
  lines: number;
  /** Thinking pause in milliseconds, [shortest, longest]. None at full strength. */
  thinkMs: [number, number];
  weights: ForcingWeights;
}

/** "extraLines" in bots.json: the player's win chance, 0 to 100, for [extra.mate] and [extra.winning]. */
export interface ExtraLineRules {
  mateAt: number;
  winningAt: number;
}

/** One opening repertoire entry: the SAN moves from the start, and the bot's reply. */
export type RepertoireEntry = [moves: string[], reply: string];

export interface BotProfile {
  id: string;
  /** Speaks on 1 event in this many (1 = every move). Mandatory events always get a line. */
  talkEvery: number;
  moods: MoodRules | null;
  /** After the player's first blunder the bot plays at full strength until the game ends. */
  fullStrengthAfterBlunder: boolean;
  forcing: ForcingRules | null;
  repertoire: RepertoireEntry[];
  /** Shown in the Play tab instead of the style text while the bot plays its own way; '' for the style text. */
  info: string;
  /** Short tag after the rating in the player row ("1800 · <tag>"); '' for the style name. */
  tag: string;
  extraLines: ExtraLineRules;
  lines: BotLines;
}
