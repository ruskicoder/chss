// Piece style picker: a radio group of cards, each with a king, queen, knight
// and pawn of that style on squares of the current board theme.
import { pieceClass, type PieceSetInfo } from './pieceSets';

const PREVIEW: [role: string, color: string][] = [
  ['king', 'white'],
  ['queen', 'black'],
  ['knight', 'white'],
  ['pawn', 'black'],
];

export function mountPiecePicker(
  container: HTMLElement,
  sets: readonly PieceSetInfo[],
  selectedId: string,
  onSelect: (s: PieceSetInfo) => void,
): { setSelected(id: string): void } {
  const grid = document.createElement('div');
  grid.className = 'pp-grid';
  grid.setAttribute('role', 'radiogroup');
  grid.setAttribute('aria-label', 'Piece style');
  container.appendChild(grid);

  const cards = sets.map((s, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'pp-card';
    b.setAttribute('role', 'radio');
    b.dataset.pieces = s.id;
    b.title = s.credit;
    const board = document.createElement('span');
    board.className = ['pp-board', 'cg-wrap', pieceClass(s.id)].filter(Boolean).join(' ');
    board.setAttribute('aria-hidden', 'true');
    for (const [role, color] of PREVIEW) {
      const sq = document.createElement('span');
      sq.className = 'pp-sq';
      const p = document.createElement('piece');
      p.className = `${role} ${color}`;
      sq.appendChild(p);
      board.appendChild(sq);
    }
    const name = document.createElement('span');
    name.className = 'pp-name';
    name.textContent = s.name;
    b.append(board, name);
    b.setAttribute('aria-label', `${s.name} pieces (${s.credit})`);
    b.addEventListener('click', () => choose(i, true));
    grid.appendChild(b);
    return b;
  });

  let current = Math.max(0, sets.findIndex((s) => s.id === selectedId));

  function render(): void {
    cards.forEach((c, i) => {
      c.setAttribute('aria-checked', String(i === current));
      c.tabIndex = i === current ? 0 : -1;
    });
  }

  function choose(i: number, notify: boolean): void {
    const changed = i !== current;
    current = i;
    render();
    if (notify && changed) onSelect(sets[i]);
  }

  grid.addEventListener('keydown', (e) => {
    const last = cards.length - 1;
    let next: number | null = null;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') next = current >= last ? 0 : current + 1;
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') next = current <= 0 ? last : current - 1;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = last;
    if (next === null) return;
    e.preventDefault();
    choose(next, true);
    cards[next].focus();
  });

  render();
  return {
    setSelected(id) {
      const i = sets.findIndex((s) => s.id === id);
      if (i >= 0) choose(i, false);
    },
  };
}
