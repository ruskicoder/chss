// Speech bubble for the bot's live commentary, with a small log of recent lines.
import '../persona/persona.css';
import { avatarView } from '../persona/avatar';
import type { Persona } from '../persona/types';

const LOG_MAX = 20;
let uid = 0;

export interface ChatBubble {
  /** Shows a line. `avatar` is static markup for the avatar box; by default the bot's calm picture or placeholder. */
  say(text: string, persona: Persona, avatar?: string): void;
  clear(): void;
  setMuted(muted: boolean): void;
}

/** How long a line stays up: longer lines stay longer. */
function showMs(text: string): number {
  return Math.min(9000, Math.max(4000, 2500 + text.length * 55));
}

export function mountChatBubble(container: HTMLElement): ChatBubble {
  const logId = `pc-chat-log-${++uid}`;
  const root = document.createElement('div');
  root.className = 'pc-chat';
  root.innerHTML =
    '<div class="pc-chat-row">' +
    '<div class="pc-chat-av" aria-hidden="true"></div>' +
    '<div class="pc-chat-slot"><div class="pc-chat-bubble"><span class="pc-chat-name"></span><span class="pc-chat-text"></span></div></div>' +
    `<button type="button" class="pc-chat-logbtn" aria-expanded="false" aria-controls="${logId}">` +
    '<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M2 3h12v8H7l-3 3v-3H2z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/></svg>' +
    '<span class="pc-sr">Show recent comments</span></button>' +
    '</div>' +
    `<ol class="pc-chat-log" id="${logId}" aria-label="Recent comments" tabindex="-1" hidden></ol>` +
    '<div class="pc-sr" aria-live="polite" aria-atomic="true"></div>';
  container.appendChild(root);

  const q = <T extends Element>(sel: string) => root.querySelector(sel) as T;
  const av = q<HTMLElement>('.pc-chat-av');
  const bubble = q<HTMLElement>('.pc-chat-bubble');
  const nameEl = q<HTMLElement>('.pc-chat-name');
  const textEl = q<HTMLElement>('.pc-chat-text');
  const btn = q<HTMLButtonElement>('.pc-chat-logbtn');
  const btnLabel = q<HTMLElement>('.pc-chat-logbtn .pc-sr');
  const logEl = q<HTMLOListElement>('.pc-chat-log');
  const live = q<HTMLElement>('[aria-live]');

  const log: { name: string; color: string; text: string }[] = [];
  let avatarFor: string | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let muted = false;

  function hide(): void {
    clearTimeout(timer);
    timer = undefined;
    bubble.classList.remove('pc-show');
  }

  function renderLog(): void {
    logEl.textContent = '';
    if (!log.length) {
      const li = document.createElement('li');
      li.className = 'pc-empty';
      li.textContent = 'No comments yet.';
      logEl.appendChild(li);
      return;
    }
    for (let i = log.length - 1; i >= 0; i--) {
      const e = log[i];
      const li = document.createElement('li');
      const n = document.createElement('span');
      n.className = 'pc-log-name';
      n.style.color = e.color;
      n.textContent = `${e.name}:`;
      li.append(n, document.createTextNode(` ${e.text}`));
      logEl.appendChild(li);
    }
  }

  function setLogOpen(open: boolean): void {
    btn.setAttribute('aria-expanded', String(open));
    btnLabel.textContent = open ? 'Hide recent comments' : 'Show recent comments';
    logEl.hidden = !open;
    if (open) renderLog();
  }

  btn.addEventListener('click', () => setLogOpen(btn.getAttribute('aria-expanded') !== 'true'));
  root.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !logEl.hidden) {
      setLogOpen(false);
      btn.focus();
    }
  });

  return {
    say(text, persona, avatar = avatarView(persona).html) {
      if (muted || !text) return;
      root.style.setProperty('--pc-color', persona.color);
      if (avatarFor !== avatar) {
        av.innerHTML = avatar; // Static markup: the bot's picture or placeholder, or an <img> of a local blob URL.
        avatarFor = avatar;
      }
      nameEl.textContent = persona.name;
      textEl.textContent = text;
      bubble.title = text;
      log.push({ name: persona.name, color: persona.color, text });
      if (log.length > LOG_MAX) log.shift();
      if (!logEl.hidden) renderLog();
      bubble.classList.add('pc-show');
      clearTimeout(timer);
      timer = setTimeout(hide, showMs(text));
      live.textContent = `${persona.name} says: ${text}`;
    },
    clear() {
      hide();
      log.length = 0;
      live.textContent = '';
      textEl.textContent = '';
      if (!logEl.hidden) renderLog();
    },
    setMuted(m) {
      muted = m;
      root.classList.toggle('pc-muted', m);
      if (m) {
        hide();
        live.textContent = '';
      }
    },
  };
}
