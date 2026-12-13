// Bot picker: a radio group of persona cards (avatar, name, title, rating, style).
import '../persona/persona.css';
import { STYLE_LABEL, ratingLabel } from '../persona/personas';
import type { Persona } from '../persona/types';

let uid = 0;

export function mountBotPicker(
  container: HTMLElement,
  personas: Persona[],
  selectedId: string,
  onSelect: (p: Persona) => void,
): { setSelected(id: string): void } {
  const n = ++uid;
  const root = document.createElement('div');
  root.className = 'pc-picker';
  const grid = document.createElement('div');
  grid.className = 'pc-grid';
  grid.setAttribute('role', 'radiogroup');
  grid.setAttribute('aria-label', 'Choose your opponent');
  const bio = document.createElement('p');
  bio.className = 'pc-bio';
  bio.id = `pc-bio-${n}`;
  root.append(grid, bio);

  const cards = personas.map((p, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'pc-card';
    b.setAttribute('role', 'radio');
    b.dataset.id = p.id;
    b.style.setProperty('--pc-color', p.color);
    b.innerHTML =
      '<span class="pc-card-av" aria-hidden="true"></span>' +
      '<span class="pc-card-txt"><span class="pc-card-name"></span><span class="pc-card-title"></span>' +
      '<span class="pc-card-meta"><span class="pc-r"></span><span class="pc-s"></span></span></span>';
    (b.querySelector('.pc-card-av') as HTMLElement).innerHTML = p.avatarSvg; // Static markup from src/persona/avatars.ts.
    (b.querySelector('.pc-card-name') as HTMLElement).textContent = p.name;
    (b.querySelector('.pc-card-title') as HTMLElement).textContent = p.title;
    const r = ratingLabel(p);
    (b.querySelector('.pc-r') as HTMLElement).textContent = r;
    (b.querySelector('.pc-s') as HTMLElement).textContent = STYLE_LABEL[p.style];
    b.setAttribute('aria-label', `${p.name}, ${p.title}, rating ${r}, ${STYLE_LABEL[p.style]} style`);
    b.addEventListener('click', () => choose(i, true));
    grid.appendChild(b);
    return b;
  });

  let current = Math.max(0, personas.findIndex((p) => p.id === selectedId));

  function render(): void {
    cards.forEach((c, i) => {
      const on = i === current;
      c.setAttribute('aria-checked', String(on));
      c.tabIndex = on ? 0 : -1;
      if (on) c.setAttribute('aria-describedby', bio.id);
      else c.removeAttribute('aria-describedby');
    });
    const p = personas[current];
    bio.textContent = p ? p.bio : '';
    if (p) bio.style.setProperty('--pc-color', p.color);
  }

  function choose(i: number, notify: boolean): void {
    if (!personas.length) return;
    const changed = i !== current;
    current = i;
    render();
    if (notify && changed) onSelect(personas[i]);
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
  container.appendChild(root);

  return {
    setSelected(id) {
      const i = personas.findIndex((p) => p.id === id);
      if (i >= 0) choose(i, false);
    },
  };
}
