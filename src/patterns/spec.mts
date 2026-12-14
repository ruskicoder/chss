// The detectors CHSS has, and the thresholds each one reads from patterns/motifs.json.
// Shared by the build check (scripts/patterns-config.mts) and the app. Names, phrases,
// on/off and threshold values live in the data file, not here.

export interface ThresholdSpec {
  min: number;
  max: number;
  /** Whole numbers only. */
  int?: boolean;
}

/** Detector id -> the thresholds it reads. The key order is the order the README lists them in. */
export const DETECTORS = {
  smotheredMate: { maxPlies: { min: 1, max: 15, int: true } },
  backRankMate: { maxPlies: { min: 1, max: 15, int: true } },
  anastasiaMate: { maxPlies: { min: 1, max: 15, int: true } },
  arabianMate: { maxPlies: { min: 1, max: 15, int: true } },
  bodenMate: { maxPlies: { min: 1, max: 15, int: true } },
  doubleBishopMate: { maxPlies: { min: 1, max: 15, int: true } },
  dovetailMate: { maxPlies: { min: 1, max: 15, int: true } },
  epauletteMate: { maxPlies: { min: 1, max: 15, int: true } },
  doubleCheck: {},
  discoveredCheck: {},
  greekGift: {},
  queenSacrifice: { minGain: { min: 1, max: 9 } },
  exchangeSacrifice: {},
  fork: { minValue: { min: 1, max: 9 }, minGain: { min: 1, max: 9 } },
  skewer: { minValue: { min: 1, max: 9 }, minGain: { min: 1, max: 9 } },
  pin: { minValue: { min: 1, max: 9 }, minGain: { min: 1, max: 9 } },
  discoveredAttack: { minValue: { min: 1, max: 9 }, minGain: { min: 1, max: 9 } },
  removingDefender: { minValue: { min: 1, max: 9 }, minGain: { min: 1, max: 9 } },
  backRankThreat: {},
  lucena: {},
  philidor: {},
  opposition: {},
  enPassant: {},
  underPromotion: {},
  promotion: {},
  castling: {},
} as const satisfies Record<string, Record<string, ThresholdSpec>>;

export type DetectorId = keyof typeof DETECTORS;
export const DETECTOR_IDS = Object.keys(DETECTORS) as DetectorId[];

/** The mate patterns: named on a mating move, or on a move whose engine line ends in that mate. */
export const MATE_IDS = [
  'smotheredMate',
  'backRankMate',
  'anastasiaMate',
  'arabianMate',
  'bodenMate',
  'doubleBishopMate',
  'dovetailMate',
  'epauletteMate',
] as const satisfies readonly DetectorId[];
export type MateId = (typeof MATE_IDS)[number];

/** One detector's entry in motifs.json, after checking. */
export interface MotifConfig {
  on: boolean;
  /** Shown in brackets, in the Analysis tab and on the arrow tag, e.g. "fork". */
  name: string;
  /** Used in sentences, e.g. "a fork". */
  phrase: string;
  /** Threshold values, by name (only those in DETECTORS for this id). */
  [threshold: string]: number | string | boolean;
}

export type OpeningKind = 'opening' | 'trap';

/** Everything the app needs from patterns/, compiled by the build. */
export interface PatternData {
  maxNames: number;
  /** Detector ids in priority order, as in motifs.json. */
  order: DetectorId[];
  motifs: Record<DetectorId, MotifConfig>;
  /** Extra names by position key (FEN without the move counters). */
  extra: Record<string, { kind: OpeningKind; name: string }>;
  /** Book name -> name to show instead. */
  alias: Record<string, string>;
  /** Word replacements for every shown name, in file order. */
  spell: [string, string][];
}

export const LIMITS = { name: 40, phrase: 60, maxNames: { min: 1, max: 4 } } as const;
