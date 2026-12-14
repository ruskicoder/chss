// Bot picker: a radio group of persona cards (avatar, name, title, rating, style).
import '../persona/persona.css';
import { avatarView } from '../persona/avatar';
import { STYLE_LABEL, ratingLabel } from '../persona/personas';
import type { Persona } from '../persona/types';

let uid = 0;

/** Optional per-card controls for the user's own picture. */
export interface AvatarControls {
  /** The user chose an image file for this persona. */
  onPick(p: Persona, file: File): void;
  /** Back to the bot's own picture (or placeholder). */
  onReset(p: Persona): void;
}

export interface BotPicker {
  setSelected(id: string): void;
  /** Shows the user's picture (static markup) on a card, or the bot's own picture or placeholder when null. */
  setAvatar(id: string, html: string | null): void;
}

export function mountBotPicker(
  container: HTMLElement,
  personas: Persona[],
  selectedId: string,
  onSelect: (p: Persona) => void,
  avatars?: AvatarControls,
): BotPicker {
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
    (b.querySelector('.pc-card-av') as HTMLElement).innerHTML = avatarView(p).html; // Static markup: the bot's picture or its placeholder.
    (b.querySelector('.pc-card-name') as HTMLElement).textContent = p.name;
    (b.querySelector('.pc-card-title') as HTMLElement).textContent = p.title;
    const r = ratingLabel(p);
    (b.querySelector('.pc-r') as HTMLElement).textContent = r;
    (b.querySelector('.pc-s') as HTMLElement).textContent = STYLE_LABEL[p.style];
    b.setAttribute('aria-label', `${p.name}, ${p.title}, rating ${r}, ${STYLE_LABEL[p.style]} style`);
    b.addEventListener('click', () => choose(i, true));
    const cell = document.createElement('div');
    cell.className = 'pc-cell';
    cell.dataset.id = p.id;
    cell.appendChild(b);
    if (avatars) {
      const own = document.createElement('div');
      own.className = 'pc-own';
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = 'image/png,image/jpeg,image/webp,image/gif,image/bmp,image/avif';
      input.hidden = true;
      input.tabIndex = -1;
      input.setAttribute('aria-hidden', 'true');
      const pick = document.createElement('button');
      pick.type = 'button';
      pick.className = 'pc-own-pick';
      pick.textContent = 'Use your own image';
      pick.setAttribute('aria-label', `Use your own image for ${p.name}`);
      const reset = document.createElement('button');
      reset.type = 'button';
      reset.className = 'pc-own-reset';
      reset.textContent = 'Reset to default';
      reset.setAttribute('aria-label', `Reset ${p.name} to the default picture`);
      reset.hidden = true;
      pick.addEventListener('click', () => input.click());
      input.addEventListener('change', () => {
        const f = input.files?.[0];
        input.value = '';
        if (f) avatars.onPick(p, f);
      });
      reset.addEventListener('click', () => avatars.onReset(p));
      own.append(pick, reset, input);
      cell.appendChild(own);
    }
    grid.appendChild(cell);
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
    if (!(e.target as HTMLElement).classList.contains('pc-card')) return;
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
    setAvatar(id, html) {
      const i = personas.findIndex((p) => p.id === id);
      if (i < 0) return;
      const av = cards[i].querySelector('.pc-card-av') as HTMLElement;
      av.innerHTML = html ?? avatarView(personas[i]).html; // Static markup: the bot's picture or placeholder, or an <img> of a local blob URL.
      av.classList.toggle('pc-card-av-own', !!html);
      const reset = cards[i].parentElement?.querySelector<HTMLElement>('.pc-own-reset');
      if (reset) reset.hidden = !html;
    },
  };
}
