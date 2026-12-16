// GameStore: the single source of truth for the game. Holds the start
// position, the move list and the cursor (the move whose resulting position is
// on the board; -1 means the start position).
//
// Nothing here replays the game: each move keeps the position key chess.js
// gives it (its Zobrist hash, the same one chess.js counts for threefold
// repetition), and the result of each position is computed once from its FEN
// and those keys, then cached until the moves after it change.

import { Chess, type Move } from 'chess.js';
import type { Score, Uci } from '../engine/uci';
import { START_FEN } from './fen';

export type Label =
  | 'book'
  | 'brilliant'
  | 'great'
  | 'best'
  | 'excellent'
  | 'good'
  | 'inaccuracy'
  | 'mistake'
  | 'blunder'
  | 'miss';

export type Color = 'white' | 'black';
export type Mode = 'bot' | 'manual';

export interface MoveRecord {
  uci: Uci;
  san: string;
  fenBefore: string;
  fenAfter: string;
  color: Color;
  label?: Label;
  provisional?: boolean;
  opening?: { eco: string; name: string };
  bestBefore?: Score & { uci: Uci; san: string };
  evalAfter?: Score & { depth: number };
}

export type GameResult =
  | { over: false }
  | { over: true; result: '1-0' | '0-1' | '1/2-1/2'; reason: 'checkmate' | 'stalemate' | 'threefold repetition' | 'fifty-move rule' | 'insufficient material' };

export interface GameSnapshot {
  startFen: string;
  moves: Uci[];
  cursor: number;
  mode: Mode;
  userColor: Color;
}

/** 'position': the board position or move list changed. 'annotation': labels or evals changed. */
export type StoreEvent = 'position' | 'annotation';

export function uciOf(m: Pick<Move, 'from' | 'to' | 'promotion'>): Uci {
  return m.from + m.to + (m.promotion ?? '');
}

export function parseUci(uci: string): { from: string; to: string; promotion?: string } | null {
  const m = /^([a-h][1-8])([a-h][1-8])([qrbn])?$/.exec(uci.trim().toLowerCase());
  if (!m) return null;
  return m[3] ? { from: m[1], to: m[2], promotion: m[3] } : { from: m[1], to: m[2] };
}

export class GameStore {
  startFen = START_FEN;
  moves: MoveRecord[] = [];
  cursor = -1;
  mode: Mode = 'bot';
  userColor: Color = 'white';
  /**
   * What the last 'position' event changed: 'step' when only the cursor moved
   * through the history (goto), 'moves' when the moves or the game changed.
   */
  lastChange: 'step' | 'moves' = 'moves';
  /** keys[i + 1] is the position key after moves[i]; keys[0] is the start position's. */
  private keys: string[] = [new Chess(START_FEN).hash()];
  /** results[i + 1] caches result(i). */
  private results: (GameResult | undefined)[] = [];
  private listeners: ((e: StoreEvent) => void)[] = [];

  on(cb: (e: StoreEvent) => void): () => void {
    this.listeners.push(cb);
    return () => {
      this.listeners = this.listeners.filter((l) => l !== cb);
    };
  }

  emit(e: StoreEvent): void {
    for (const l of this.listeners) l(e);
  }

  /** Emits 'position' for a change of the moves or the game (not a step through the history). */
  private changed(): void {
    this.lastChange = 'moves';
    this.emit('position');
  }

  /** FEN of the position on the board. */
  get fen(): string {
    return this.cursor < 0 ? this.startFen : this.moves[this.cursor].fenAfter;
  }

  get atEnd(): boolean {
    return this.cursor === this.moves.length - 1;
  }

  get current(): MoveRecord | undefined {
    return this.cursor < 0 ? undefined : this.moves[this.cursor];
  }

  /** FEN of the position after moves[index] (the start position for -1). */
  fenAt(index = this.cursor): string {
    const i = Math.max(-1, Math.min(this.moves.length - 1, index));
    return i < 0 ? this.startFen : this.moves[i].fenAfter;
  }

  /**
   * A chess.js game replayed up to the index, with its full history. It costs
   * a replay of the game, so the store itself never calls it.
   */
  chessAt(index = this.cursor): Chess {
    const c = new Chess(this.startFen);
    for (let i = 0; i <= index && i < this.moves.length; i++) c.move(parseUci(this.moves[i].uci)!);
    return c;
  }

  turn(): Color {
    return this.fen.split(' ')[1] === 'b' ? 'black' : 'white';
  }

  result(index = this.cursor): GameResult {
    const i = Math.max(-1, Math.min(this.moves.length - 1, index));
    const cached = this.results[i + 1];
    if (cached) return cached;
    const res = this.computeResult(i);
    this.results[i + 1] = res;
    return res;
  }

  private computeResult(i: number): GameResult {
    const c = new Chess(this.fenAt(i));
    if (c.isCheckmate()) return { over: true, result: c.turn() === 'w' ? '0-1' : '1-0', reason: 'checkmate' };
    if (c.isStalemate()) return { over: true, result: '1/2-1/2', reason: 'stalemate' };
    if (c.isInsufficientMaterial()) return { over: true, result: '1/2-1/2', reason: 'insufficient material' };
    const key = this.keys[i + 1];
    let seen = 0;
    // A position can only repeat with the same side to move, so every other key is enough.
    for (let k = i + 1; k >= 0 && seen < 3; k -= 2) if (this.keys[k] === key) seen++;
    if (seen >= 3) return { over: true, result: '1/2-1/2', reason: 'threefold repetition' };
    if (c.isDrawByFiftyMoves()) return { over: true, result: '1/2-1/2', reason: 'fifty-move rule' };
    return { over: false };
  }

  /** Drops the moves after index, with their keys and cached results. */
  private truncate(index: number): void {
    this.moves.length = index + 1;
    this.keys.length = index + 2;
    if (this.results.length > index + 2) this.results.length = index + 2;
  }

  /**
   * Plays a move (UCI) from the position at the cursor. Later moves are
   * replaced. Returns the new record, or null if the move is illegal or the
   * game is already over at the cursor.
   */
  play(uci: Uci): MoveRecord | null {
    const parsed = parseUci(uci);
    if (!parsed) return null;
    if (this.result().over) return null;
    const fenBefore = this.fen;
    const c = new Chess(fenBefore);
    let m: Move;
    try {
      m = c.move(parsed);
    } catch {
      return null;
    }
    const rec: MoveRecord = {
      uci: uciOf(m),
      san: m.san,
      fenBefore,
      fenAfter: c.fen(),
      color: m.color === 'w' ? 'white' : 'black',
    };
    this.truncate(this.cursor);
    this.moves.push(rec);
    this.keys.push(c.hash());
    this.cursor = this.moves.length - 1;
    this.changed();
    return rec;
  }

  /** Plays a move typed in SAN (Nf3, exd5, O-O, e8=Q) or UCI (g1f3). */
  playText(text: string): MoveRecord | null {
    const t = text.trim();
    if (!t) return null;
    if (parseUci(t)) {
      const r = this.play(t.toLowerCase());
      if (r) return r;
    }
    const c = new Chess(this.fen);
    try {
      const m = c.move(t.replace(/0/g, 'O'), { strict: false });
      return this.play(uciOf(m));
    } catch {
      return null;
    }
  }

  goto(index: number): void {
    const i = Math.max(-1, Math.min(this.moves.length - 1, index));
    if (i === this.cursor) return;
    this.cursor = i;
    this.lastChange = 'step';
    this.emit('position');
  }

  /**
   * Takes back moves from the end of the game. In Bot mode it takes back the
   * bot's last move and the user's last move, so it is the user's turn again.
   * In Manual mode it takes back one move.
   */
  undo(): void {
    if (this.moves.length === 0) return;
    if (this.mode === 'manual') {
      this.truncate(this.moves.length - 2);
    } else {
      if (!this.moves.some((m) => m.color === this.userColor)) return;
      let removedUserMove = false;
      while (this.moves.length > 0) {
        const m = this.moves[this.moves.length - 1];
        this.truncate(this.moves.length - 2);
        if (m.color === this.userColor) removedUserMove = true;
        const toMove = this.moves.length ? (this.moves[this.moves.length - 1].color === 'white' ? 'black' : 'white') : this.startTurn();
        if (removedUserMove && toMove === this.userColor) break;
      }
    }
    this.cursor = this.moves.length - 1;
    this.changed();
  }

  startTurn(): Color {
    return this.startFen.split(' ')[1] === 'b' ? 'black' : 'white';
  }

  /** Starts a new game from a FEN. Throws if chess.js rejects it. */
  load(fen: string): void {
    const c = new Chess(fen);
    this.startFen = fen;
    this.moves = [];
    this.keys = [c.hash()];
    this.results = [];
    this.cursor = -1;
    this.changed();
  }

  /** The game as plain data, to keep it across a page reload. */
  snapshot(): GameSnapshot {
    return { startFen: this.startFen, moves: this.moves.map((m) => m.uci), cursor: this.cursor, mode: this.mode, userColor: this.userColor };
  }

  /** Restores a snapshot. Returns false (and changes nothing) if it does not replay. */
  restore(snap: GameSnapshot): boolean {
    try {
      const c = new Chess(snap.startFen);
      const moves: MoveRecord[] = [];
      const keys = [c.hash()];
      for (const uci of snap.moves) {
        const fenBefore = c.fen();
        const m = c.move(parseUci(uci)!);
        moves.push({ uci: uciOf(m), san: m.san, fenBefore, fenAfter: c.fen(), color: m.color === 'w' ? 'white' : 'black' });
        keys.push(c.hash());
      }
      this.startFen = snap.startFen;
      this.moves = moves;
      this.keys = keys;
      this.results = [];
      this.cursor = Math.max(-1, Math.min(moves.length - 1, Math.trunc(snap.cursor)));
      this.mode = snap.mode === 'manual' ? 'manual' : 'bot';
      this.userColor = snap.userColor === 'black' ? 'black' : 'white';
    } catch {
      return false;
    }
    this.changed();
    return true;
  }

  reset(): void {
    this.load(START_FEN);
  }

  /** Moves before the cursor point here; used when an annotation changes. */
  annotate(): void {
    this.emit('annotation');
  }
}
