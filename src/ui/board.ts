// Board: a thin wrapper on chessground 9.2.1 with legal destinations, the
// promotion picker, engine arrows, label badges and the editor mode.

import { Chessground } from 'chessground';
import type { Api } from 'chessground/api';
import type { DrawShape } from 'chessground/draw';
import type { Color, Dests, Key, Piece, Role } from 'chessground/types';
import { Chess, SQUARES } from 'chess.js';

export const ARROW_COLORS = { best: '#4f9d2d', threat: '#d6402f', human: '#3a7bd5', user: '#e6a02a' };

const BRUSHES = {
  // Right-drag arrows drawn by the user (no modifier key gives 'green').
  green: { key: 'g', color: ARROW_COLORS.user, opacity: 0.9, lineWidth: 10 },
  red: { key: 'r', color: '#c33', opacity: 0.9, lineWidth: 10 },
  blue: { key: 'b', color: '#36c', opacity: 0.9, lineWidth: 10 },
  yellow: { key: 'y', color: '#e6c200', opacity: 0.9, lineWidth: 10 },
  // Engine best moves by rank: strongest is the most opaque and widest.
  best: { key: 'eb', color: ARROW_COLORS.best, opacity: 0.9, lineWidth: 12 },
  best2: { key: 'eb2', color: ARROW_COLORS.best, opacity: 0.55, lineWidth: 10 },
  best3: { key: 'eb3', color: ARROW_COLORS.best, opacity: 0.3, lineWidth: 7 },
  threat: { key: 'et', color: ARROW_COLORS.threat, opacity: 0.95, lineWidth: 9 },
  human: { key: 'eh', color: ARROW_COLORS.human, opacity: 0.9, lineWidth: 9 },
  // Dark edge drawn under engine arrows so they keep contrast on dark squares.
  // Lighter ranks get a lighter edge so the ranks stay easy to tell apart.
  edge: { key: 'ee', color: '#141414', opacity: 0.75, lineWidth: 15 },
  edge2: { key: 'ee2', color: '#141414', opacity: 0.4, lineWidth: 13 },
  edge3: { key: 'ee3', color: '#141414', opacity: 0.2, lineWidth: 10 },
};

type RawMove = { from: number; to: number };
type WithRawMoves = { _moves?: (o: { legal: boolean }) => RawMove[] };

/** A 0x88 square index as an algebraic square (a8 is 0, h1 is 119). */
const algebraic = (s: number): Key => ('abcdefgh'[s & 15] + (8 - (s >> 4))) as Key;

/**
 * The legal destinations by origin square. Uses chess.js's internal move
 * generator when it is there: the public `moves({ square, verbose })` builds
 * SAN and both FENs for every move, about 30 times the work, and the board
 * asks for this on every history step. Falls back to the public API.
 */
function computeDests(c: Chess): Dests {
  const dests: Dests = new Map();
  const raw = (c as unknown as WithRawMoves)._moves;
  if (typeof raw === 'function') {
    try {
      for (const m of raw.call(c, { legal: true })) {
        const from = algebraic(m.from);
        const to = algebraic(m.to);
        const list = dests.get(from);
        if (!list) dests.set(from, [to]);
        else if (!list.includes(to)) list.push(to);
      }
      return dests;
    } catch {
      dests.clear();
    }
  }
  for (const sq of SQUARES) {
    const ms = c.moves({ square: sq, verbose: true });
    if (ms.length) dests.set(sq as Key, [...new Set(ms.map((m) => m.to as Key))]);
  }
  return dests;
}

/** Recent positions' destinations: stepping back and forth asks for the same positions again. */
const destsCache = new Map<string, Dests>();
const DESTS_CACHE_SIZE = 64;

export function legalDests(fen: string, chess?: Chess): Dests {
  const hit = destsCache.get(fen);
  if (hit) {
    destsCache.delete(fen);
    destsCache.set(fen, hit);
    return copyDests(hit);
  }
  let c = chess;
  if (!c) {
    try {
      c = new Chess(fen);
    } catch {
      return new Map();
    }
  }
  const dests = computeDests(c);
  destsCache.set(fen, dests);
  if (destsCache.size > DESTS_CACHE_SIZE) destsCache.delete(destsCache.keys().next().value!);
  return copyDests(dests);
}

/** Chessground keeps the map it is given; callers get their own copy so the cache stays as computed. */
function copyDests(d: Dests): Dests {
  const out: Dests = new Map();
  for (const [k, v] of d) out.set(k, v.slice());
  return out;
}

export interface PositionView {
  fen: string;
  orientation: Color;
  lastMove?: [string, string];
  /** Colour the user may move, or undefined for no moves (view only). */
  movable?: Color | 'both';
  /** Colour the user may premove while the other side (the bot) is to move. */
  premove?: Color;
  showDests: boolean;
  /** Slide the pieces to the new position (default true). Off for quick history steps. */
  animate?: boolean;
}

export interface EditorHandlers {
  onChange(): void;
  onSquare(key: Key): void;
}

export class Board {
  readonly cg: Api;
  private onMoveCb: (uci: string) => void = () => {};
  private promoEl: HTMLElement;
  private fen = '';
  private editing: EditorHandlers | null = null;
  alwaysQueen = false;

  constructor(private el: HTMLElement) {
    this.cg = Chessground(el, {
      coordinates: true,
      animation: { enabled: true, duration: 160 },
      highlight: { lastMove: true, check: true },
      premovable: { enabled: false, showDests: true, castle: true },
      draggable: { enabled: true, showGhost: true },
      movable: { free: false, showDests: true, events: { after: (o, d, meta) => this.afterMove(o, d, !!meta?.premove) } },
      drawable: { enabled: true, eraseOnClick: true, brushes: BRUSHES },
      events: {
        change: () => this.editing?.onChange(),
        select: (key) => this.editing?.onSquare(key),
      },
    });
    this.promoEl = document.createElement('div');
    this.promoEl.className = 'promo';
    this.promoEl.hidden = true;
    el.parentElement!.appendChild(this.promoEl);
    // A right-click on the board cancels a premove (a tap that does not pick up a piece already does).
    el.addEventListener(
      'pointerdown',
      (e) => {
        if (e.button === 2) this.cancelPremove();
      },
      true,
    );
  }

  onMove(cb: (uci: string) => void): void {
    this.onMoveCb = cb;
  }

  set(v: PositionView): void {
    this.closePromo();
    this.fen = v.fen;
    const c = new Chess(v.fen);
    const turn: Color = c.turn() === 'w' ? 'white' : 'black';
    const canMove = v.movable === 'both' || v.movable === turn;
    const premove = !canMove && v.premove && v.premove !== turn ? v.premove : undefined;
    // A premove is kept while the user may premove or move; anything else (a view only position) drops it.
    if (!premove && !canMove) this.cancelPremove();
    this.cg.set({
      animation: { enabled: v.animate !== false },
      fen: v.fen,
      orientation: v.orientation,
      turnColor: turn,
      check: c.inCheck() ? turn : false,
      lastMove: v.lastMove as Key[] | undefined,
      viewOnly: false,
      movable: {
        free: false,
        color: canMove ? turn : premove,
        dests: canMove ? legalDests(v.fen, c) : new Map(),
        showDests: v.showDests,
      },
      premovable: { enabled: !!premove, showDests: v.showDests },
      draggable: { enabled: true, deleteOnDropOff: false },
      selectable: { enabled: true },
    });
  }

  private shapesKey = '';

  /** Sets the engine arrows and badges. Does nothing if they are the same as the ones drawn. */
  setShapes(shapes: DrawShape[]): void {
    const key = JSON.stringify(shapes);
    if (key === this.shapesKey && this.cg.state.drawable.autoShapes.length === shapes.length) return;
    this.shapesKey = key;
    this.cg.setAutoShapes(shapes);
  }

  /** The premove that is set, as [from, to], if any. */
  get premove(): [Key, Key] | undefined {
    const p = this.cg.state.premovable.current;
    return p ? [p[0], p[1]] : undefined;
  }

  /**
   * Plays the premove that is set, if it is legal in the position on the board
   * (call after set() with the user to move); an illegal premove is dropped.
   * Returns true if it was played.
   */
  playPremove(): boolean {
    if (!this.cg.state.premovable.current) return false;
    return this.cg.playPremove();
  }

  cancelPremove(): void {
    if (this.cg.state.premovable.current) this.cg.cancelPremove();
  }

  get orientation(): Color {
    return this.cg.state.orientation;
  }

  private afterMove(orig: Key, dest: Key, premove = false): void {
    if (this.editing) return;
    const c = new Chess(this.fen);
    const p = c.get(orig as never);
    const promotes = p?.type === 'p' && (dest[1] === '8' || dest[1] === '1');
    if (!promotes) {
      this.onMoveCb(orig + dest);
      return;
    }
    // A premove promotes to a queen: the picker would hold up the move it was set for.
    if (this.alwaysQueen || premove) {
      this.onMoveCb(orig + dest + 'q');
      return;
    }
    this.askPromotion(dest, p!.color === 'w' ? 'white' : 'black').then((role) => {
      if (role) this.onMoveCb(orig + dest + role);
      else this.cg.set({ fen: this.fen });
    });
  }

  get promoting(): boolean {
    return !this.promoEl.hidden;
  }

  private closePromo(): void {
    this.promoEl.hidden = true;
    this.promoEl.innerHTML = '';
  }

  /** Shows the four promotion pieces over the destination file. Resolves null on cancel. */
  askPromotion(dest: Key, color: Color): Promise<string | null> {
    return new Promise((resolve) => {
      const roles: [Role, string][] = [
        ['queen', 'q'],
        ['knight', 'n'],
        ['rook', 'r'],
        ['bishop', 'b'],
      ];
      const file = dest.charCodeAt(0) - 97;
      const x = this.orientation === 'white' ? file : 7 - file;
      const top = (this.orientation === 'white') === (dest[1] === '8');
      const el = this.promoEl;
      el.innerHTML = '';
      el.hidden = false;
      const box = document.createElement('div');
      box.className = 'promo-box cg-wrap';
      box.setAttribute('role', 'dialog');
      box.setAttribute('aria-label', 'Choose promotion piece');
      box.style.left = `${x * 12.5}%`;
      box.style[top ? 'top' : 'bottom'] = '0';
      let done = false;
      const finish = (v: string | null) => {
        if (done) return;
        done = true;
        document.removeEventListener('keydown', onKey, true);
        this.closePromo();
        resolve(v);
      };
      const onKey = (e: KeyboardEvent) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          finish(null);
        }
      };
      for (const [role, ch] of roles) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'promo-pc';
        b.setAttribute('aria-label', 'Promote to ' + role);
        b.innerHTML = `<piece class="${role} ${color}"></piece>`;
        b.addEventListener('click', (e) => {
          e.stopPropagation();
          finish(ch);
        });
        box.appendChild(b);
      }
      el.appendChild(box);
      el.onclick = () => finish(null);
      document.addEventListener('keydown', onKey, true);
      (box.firstElementChild as HTMLElement).focus();
    });
  }

  // Editor mode -------------------------------------------------------------

  startEditing(placementFen: string, orientation: Color, h: EditorHandlers): void {
    this.closePromo();
    this.cancelPremove();
    this.editing = h;
    this.cg.set({
      fen: placementFen,
      orientation,
      lastMove: undefined,
      check: false,
      movable: { free: true, color: 'both', dests: undefined, showDests: false },
      premovable: { enabled: false },
      draggable: { enabled: true, deleteOnDropOff: true },
    });
    this.cg.setAutoShapes([]);
    this.shapesKey = '';
    this.cg.setShapes([]);
  }

  /** In the editor: whether clicks drag pieces (move tool) or place/erase (other tools). */
  setEditTool(moveTool: boolean): void {
    this.cg.set({
      movable: { free: true, color: moveTool ? 'both' : undefined },
      draggable: { enabled: moveTool, deleteOnDropOff: true },
    });
  }

  stopEditing(): void {
    this.editing = null;
  }

  get isEditing(): boolean {
    return !!this.editing;
  }

  editorPlacement(): string {
    return this.cg.getFen();
  }

  put(key: Key, piece: Piece | undefined): void {
    const diff = new Map([[key, piece]]);
    this.cg.setPieces(diff);
    this.cg.selectSquare(null);
  }

  redraw(): void {
    this.cg.redrawAll();
  }

  get element(): HTMLElement {
    return this.el;
  }
}
