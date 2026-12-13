// Setup tab: the board editor. Works on the main board in editor mode.

import type { Color, Key, Piece, Role } from 'chessground/types';
import { editorProblem, possibleCastling, possibleEnPassant, START_FEN } from '../game/fen';
import type { Board } from './board';

const ROLES: Role[] = ['king', 'queen', 'rook', 'bishop', 'knight', 'pawn'];
type Tool = { kind: 'move' } | { kind: 'erase' } | { kind: 'piece'; piece: Piece };

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

export class SetupEditor {
  private tool: Tool = { kind: 'move' };
  private turn: 'w' | 'b' = 'w';
  private castling = new Set<string>();
  private ep = '-';
  private initialFen = '';
  active = false;

  constructor(
    private board: Board,
    private apply: (fen: string) => void,
    private orientation: () => Color,
  ) {
    this.buildPalette();
    document.querySelectorAll<HTMLButtonElement>('[data-turn]').forEach((b) =>
      b.addEventListener('click', () => {
        this.turn = b.dataset.turn as 'w' | 'b';
        this.ep = '-';
        this.sync();
      }),
    );
    document.querySelectorAll<HTMLInputElement>('[data-castle]').forEach((c) =>
      c.addEventListener('change', () => {
        if (c.checked) this.castling.add(c.dataset.castle!);
        else this.castling.delete(c.dataset.castle!);
        this.sync();
      }),
    );
    $<HTMLSelectElement>('epSelect').addEventListener('change', (e) => {
      this.ep = (e.target as HTMLSelectElement).value;
      this.sync();
    });
    $('setupStart').addEventListener('click', () => this.loadFen(START_FEN, false));
    $('setupClear').addEventListener('click', () => this.loadFen('8/8/8/8/8/8/8/8 w - - 0 1', false));
    $('setupLoad').addEventListener('click', () => this.loadTyped());
    $<HTMLInputElement>('setupFen').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') this.loadTyped();
    });
    $('setupCopy').addEventListener('click', () => copyText(this.fen(), $('setupErr')));
  }

  private buildPalette(): void {
    const pal = $('palette');
    const add = (label: string, html: string, tool: Tool, cls: string) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = cls;
      b.setAttribute('aria-label', label);
      b.setAttribute('aria-pressed', String(tool.kind === 'move'));
      b.innerHTML = html;
      b.addEventListener('click', () => {
        this.tool = tool;
        pal.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
        this.board.setEditTool(tool.kind === 'move');
      });
      if (tool.kind === 'piece') {
        const start = (e: MouseEvent | TouchEvent) => {
          if (e instanceof MouseEvent && e.button !== 0) return;
          e.preventDefault();
          this.board.cg.dragNewPiece(tool.piece, e as never, true);
        };
        b.addEventListener('mousedown', start);
        b.addEventListener('touchstart', start, { passive: false });
      }
      pal.appendChild(b);
    };
    for (const color of ['white', 'black'] as Color[]) {
      for (const role of ROLES)
        add(`${color} ${role}`, `<piece class="${role} ${color}"></piece>`, { kind: 'piece', piece: { role, color } }, `pc pc-${color} cg-wrap`);
      if (color === 'white') add('Move pieces', '✋', { kind: 'move' }, 'pc tool');
      else add('Erase', '⌫', { kind: 'erase' }, 'pc tool');
    }
  }

  /** Enters the editor with the given position. */
  open(fen: string): void {
    this.active = true;
    this.initialFen = normalize(fen);
    const p = fen.split(/\s+/);
    this.turn = p[1] === 'b' ? 'b' : 'w';
    this.castling = new Set((p[2] ?? '-').replace('-', '').split(''));
    this.ep = p[3] ?? '-';
    this.board.startEditing(p[0], this.orientation(), {
      onChange: () => this.sync(),
      onSquare: (key) => this.onSquare(key),
    });
    this.board.setEditTool(this.tool.kind === 'move');
    $('setupErr').textContent = '';
    this.sync();
  }

  close(): void {
    this.active = false;
    this.board.stopEditing();
  }

  private onSquare(key: Key): void {
    if (this.tool.kind === 'piece') this.board.put(key, { ...this.tool.piece });
    else if (this.tool.kind === 'erase') this.board.put(key, undefined);
    this.sync();
  }

  fen(): string {
    const placement = this.board.editorPlacement();
    const allowed = possibleCastling(placement);
    const c = ['K', 'Q', 'k', 'q'].filter((r) => this.castling.has(r) && allowed.includes(r)).join('') || '-';
    const eps = possibleEnPassant(placement, this.turn);
    const ep = eps.includes(this.ep) ? this.ep : '-';
    return `${placement} ${this.turn} ${c} ${ep} 0 1`;
  }

  get changed(): boolean {
    return normalize(this.fen()) !== this.initialFen;
  }

  /** Updates the side controls from the board and current choices. */
  private sync(): void {
    if (!this.active) return;
    const placement = this.board.editorPlacement();
    const allowed = possibleCastling(placement);
    document.querySelectorAll<HTMLButtonElement>('[data-turn]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.turn === this.turn)));
    document.querySelectorAll<HTMLInputElement>('[data-castle]').forEach((c) => {
      const r = c.dataset.castle!;
      c.disabled = !allowed.includes(r);
      c.checked = this.castling.has(r) && allowed.includes(r);
    });
    const sel = $<HTMLSelectElement>('epSelect');
    const eps = possibleEnPassant(placement, this.turn);
    sel.innerHTML = '<option value="-">None</option>' + eps.map((s) => `<option value="${s}">${s}</option>`).join('');
    sel.value = eps.includes(this.ep) ? this.ep : '-';
    const fenInput = $<HTMLInputElement>('setupFen');
    if (document.activeElement !== fenInput) fenInput.value = this.fen();
  }

  private loadTyped(): void {
    const v = $<HTMLInputElement>('setupFen').value.trim();
    this.loadFen(v, true);
  }

  /** Loads a FEN into the editor. With applyNow, a legal FEN also starts the game from it. */
  loadFen(fen: string, applyNow: boolean): void {
    const parts = fen.trim().split(/\s+/);
    // Accept a FEN with only some fields; fill the rest.
    const full = [parts[0] ?? '', parts[1] ?? 'w', parts[2] ?? '-', parts[3] ?? '-', parts[4] ?? '0', parts[5] ?? '1'].join(' ');
    const err = $('setupErr');
    if (applyNow) {
      const problem = editorProblem(full);
      if (problem) {
        err.textContent = `This FEN was not loaded: ${problem}`;
        return;
      }
    } else if (!/^([pnbrqkPNBRQK1-8]+\/){7}[pnbrqkPNBRQK1-8]+$/.test(parts[0] ?? '')) {
      err.textContent = 'The piece placement is not valid.';
      return;
    }
    err.textContent = '';
    this.board.cg.set({ fen: parts[0] });
    this.turn = parts[1] === 'b' ? 'b' : 'w';
    this.castling = new Set((parts[2] ?? '-').replace('-', '').split(''));
    this.ep = parts[3] ?? '-';
    $<HTMLInputElement>('setupFen').value = this.fen();
    this.sync();
    if (applyNow) {
      this.apply(this.fen());
      this.initialFen = normalize(this.fen());
    }
  }

  /** Returns a problem sentence, or null if the position can be played. */
  problem(): string | null {
    return editorProblem(this.fen());
  }
}

function normalize(fen: string): string {
  return fen.trim().split(/\s+/).slice(0, 4).join(' ');
}

export function copyText(text: string, msgEl?: HTMLElement): void {
  const done = () => {
    if (msgEl) {
      msgEl.textContent = 'Copied.';
      setTimeout(() => {
        if (msgEl.textContent === 'Copied.') msgEl.textContent = '';
      }, 1500);
    }
  };
  if (navigator.clipboard?.writeText) navigator.clipboard.writeText(text).then(done, () => fallbackCopy(text, done));
  else fallbackCopy(text, done);
}

function fallbackCopy(text: string, done: () => void): void {
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.style.position = 'fixed';
  ta.style.opacity = '0';
  document.body.appendChild(ta);
  ta.select();
  try {
    document.execCommand('copy');
    done();
  } catch {
    // Nothing more to try.
  }
  ta.remove();
}
