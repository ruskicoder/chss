// Contract between the bot (src/game/bot.ts) and the Maia-3 engine (src/engine/maia.ts).
// Keep this file byte-identical on every branch.

export type HumanEngineStatus = 'idle' | 'downloading' | 'loading' | 'ready' | 'error';

export interface HumanMove {
  /** UCI move from the real side to move's point of view, e.g. e7e5, e7e8q. */
  uci: string;
  /** Probability after masking illegal moves and softmax, 0..1. Sorted high to low. */
  p: number;
}

export interface HumanPolicy {
  moves: HumanMove[];
  /** Loss, draw, win probabilities for the side to move. */
  wdl: [number, number, number];
}

export interface HumanEngine {
  status(): HumanEngineStatus;
  /** progress 0..100 while downloading; message set on error. */
  onStatus(cb: (status: HumanEngineStatus, progress?: number, message?: string) => void): void;
  /** Downloads (or reads from IndexedDB) and starts the model. Resolves when ready, rejects on failure. */
  load(): Promise<void>;
  policy(fen: string, eloSelf: number, eloOppo: number): Promise<HumanPolicy>;
  dispose(): void;
}
