// Page layout: keeps the board column inside the viewport, and in the narrow layouts turns
// the panel into a drawer opened from the bottom tab bar.
//
// src/style.css picks the layout with media queries and names it in --layout on <body>:
// "wide" (panel beside the board), "drawer" (portrait and narrow: panel in a bottom sheet)
// or "land" (landscape phones: board on the left, the rest and the drawer on the right).
// This module measures the height the header, player strips, history, nav and dock leave
// for the board and writes it to --fit-h; the CSS takes the smaller of that and the width.

type Layout = 'wide' | 'drawer' | 'land';

/** The smallest board, as --board-min in style.css. Below it the app area scrolls. */
const BOARD_MIN = 160;
/** Tabs whose content acts on the board: their sheet starts under the board and leaves it usable. */
const LOW_TABS = new Set(['tab-analysis', 'tab-setup']);

export function initLayout(): void {
  const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
  const body = document.body;
  const app = el('app');
  const topbar = app.querySelector<HTMLElement>('.topbar')!;
  const col = app.querySelector<HTMLElement>('.boardcol')!;
  const boardrow = col.querySelector<HTMLElement>('.boardrow')!;
  const wrap = col.querySelector<HTMLElement>('.boardwrap')!;
  const under = col.querySelector<HTMLElement>('.under')!;
  const panel = app.querySelector<HTMLElement>('.panel')!;
  const tablist = panel.querySelector<HTMLElement>('.tabs')!;
  const tabs = [...tablist.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
  const pfoot = panel.querySelector<HTMLElement>('.pfoot')!;
  const drawer = el('drawer');
  const scrim = el('drawerScrim');
  const feedback = el('feedback');
  const fbDock = el('fbDock');

  let layout: Layout | null = null;
  let open = false;
  const vars = new Map<string, string>();

  const readLayout = (): Layout => {
    const v = getComputedStyle(body).getPropertyValue('--layout').trim();
    return v === 'drawer' || v === 'land' ? v : 'wide';
  };
  const setVar = (name: string, px: number) => {
    const v = `${Math.round(px)}px`;
    if (vars.get(name) === v) return;
    vars.set(name, v);
    body.style.setProperty(name, v);
  };
  const selectedTab = () => tabs.find((b) => b.getAttribute('aria-selected') === 'true') ?? tabs[0];
  const px = (v: string) => parseFloat(v) || 0;

  // Board size ----------------------------------------------------------------

  function fit(): void {
    const now = readLayout();
    if (now !== layout) applyLayout(now);
    if (layout !== 'wide') setVar('--tabs-h', tablist.offsetHeight);
    const cs = getComputedStyle(app);
    const inner = app.clientHeight - px(cs.paddingTop) - px(cs.paddingBottom);
    if (layout === 'land') {
      // The board is sized by the CSS; the column on the right must fit too.
      app.classList.toggle('cramped', app.scrollHeight > app.clientHeight + 1);
    } else {
      const gap = px(cs.rowGap);
      let used = topbar.offsetHeight + gap + col.offsetHeight - wrap.offsetHeight;
      if (layout === 'drawer') used += gap + panel.offsetHeight;
      // 1 px to spare, so rounding never makes the app overflow.
      const room = Math.floor(inner - used - 1);
      setVar('--fit-h', room);
      app.classList.toggle('cramped', room < BOARD_MIN);
    }
    setVar('--board-bottom', wrap.getBoundingClientRect().bottom);
  }

  let frame = 0;
  const schedule = () => {
    if (!frame) frame = requestAnimationFrame(() => {
      frame = 0;
      fit();
    });
  };
  const ro = new ResizeObserver(schedule);
  for (const e of [app, topbar, col, boardrow, under, panel, tablist, pfoot]) ro.observe(e);
  window.addEventListener('resize', schedule);

  // Drawer --------------------------------------------------------------------

  function applyLayout(next: Layout): void {
    if (open) setOpen(false, false);
    layout = next;
    drawer.classList.remove('anim');
    requestAnimationFrame(() => requestAnimationFrame(() => drawer.classList.add('anim')));
    const narrow = next !== 'wide';
    fbDock.hidden = !narrow;
    if (narrow) {
      drawer.setAttribute('role', 'dialog');
      drawer.setAttribute('aria-labelledby', 'drawerTitle');
      drawer.tabIndex = -1;
    } else {
      drawer.removeAttribute('role');
      drawer.removeAttribute('aria-labelledby');
      drawer.removeAttribute('tabindex');
    }
    sync();
  }

  /** Brings the drawer, scrim, tab states and inert background in line with `open` and the selected tab. */
  function sync(): void {
    const narrow = layout !== 'wide';
    const sel = selectedTab();
    const low = open && LOW_TABS.has(sel.id);
    drawer.classList.toggle('open', narrow && open);
    drawer.classList.toggle('low', narrow && low);
    scrim.hidden = !(narrow && open && !low);
    for (const b of tabs) {
      if (narrow) b.setAttribute('aria-expanded', String(open && b === sel));
      else b.removeAttribute('aria-expanded');
    }
    // The tab's name without its icon.
    el('drawerTitle').textContent = [...sel.childNodes].filter((n) => !(n instanceof Element && n.hasAttribute('aria-hidden'))).map((n) => n.textContent).join('').trim();
    // Whatever the drawer covers cannot take focus. A low sheet leaves the board (and in the
    // landscape layout the whole left side) usable.
    const covered = new Set<HTMLElement>();
    if (narrow && open) {
      covered.add(pfoot);
      if (!low) {
        covered.add(topbar);
        covered.add(col);
      } else if (layout === 'land') {
        covered.add(topbar);
        for (const c of col.children) if (c !== boardrow) covered.add(c as HTMLElement);
      } else {
        covered.add(under);
        covered.add(el('playerBottom'));
      }
    }
    for (const e of [topbar, col, pfoot, under, el('playerTop'), el('playerBottom')]) e.inert = covered.has(e);
  }

  function setOpen(v: boolean, moveFocus = true): void {
    if (v === open) {
      sync();
      return;
    }
    open = v;
    sync();
    if (!moveFocus) return;
    if (open) drawer.focus({ preventScroll: true });
    else selectedTab().focus({ preventScroll: true });
  }

  // The dock shows the latest move feedback (one line each, shortened if need be); the full
  // text stays in the Play tab. Show best move in the dock presses the one in the Play tab.
  const mini = {
    badge: fbDock.querySelector<HTMLElement>('.fb-badge')!,
    title: fbDock.querySelector<HTMLElement>('.t')!,
    detail: fbDock.querySelector<HTMLElement>('.s')!,
    best: fbDock.querySelector<HTMLButtonElement>('button')!,
  };
  const best = el<HTMLButtonElement>('fbShowBest');
  const mirror = () => {
    mini.badge.innerHTML = el('fbBadge').innerHTML;
    mini.title.textContent = el('fbTitle').textContent;
    mini.detail.textContent = el('fbDetail').textContent;
    mini.best.textContent = best.textContent;
    mini.best.hidden = best.hidden;
  };
  mini.best.addEventListener('click', () => best.click());
  new MutationObserver(mirror).observe(feedback, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['hidden'] });
  mirror();

  // A tab opens the drawer on that tab; the tab that is already open closes it. The capture
  // listener runs before the tab's own click handler (which switches the tab), the bubbling
  // one after it.
  let before: { open: boolean; selected: boolean } | null = null;
  tablist.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest('[role="tab"]');
    before = b ? { open, selected: b.getAttribute('aria-selected') === 'true' } : null;
  }, true);
  tablist.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest('[role="tab"]');
    if (!b || !before || layout === 'wide') return;
    if (before.open && before.selected) setOpen(false);
    else if (b.getAttribute('aria-selected') === 'true') setOpen(true, !before.open);
    before = null;
  });
  // Arrow keys, Home and End select a tab (the app's handler on the tab, which runs first):
  // show it, keeping focus on the tab bar.
  tablist.addEventListener('keydown', (e) => {
    if (layout === 'wide' || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
    if (document.activeElement?.getAttribute('aria-selected') === 'true') setOpen(true, false);
  });
  // Tabs switched by the keyboard or by the app (Setup's Done, New game).
  new MutationObserver(() => sync()).observe(tablist, { attributes: true, subtree: true, attributeFilter: ['aria-selected'] });

  el('drawerClose').addEventListener('click', () => setOpen(false));
  scrim.addEventListener('click', () => setOpen(false));
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !open || layout === 'wide') return;
    e.preventDefault();
    e.stopPropagation();
    setOpen(false);
  }, true);

  // The skip link goes to the move input, which in the narrow layouts is in the drawer.
  document.querySelector<HTMLAnchorElement>('.skip')?.addEventListener('click', (e) => {
    if (layout === 'wide') return;
    e.preventDefault();
    const play = el('tab-play');
    if (play.getAttribute('aria-selected') === 'true') setOpen(true, false);
    else play.click();
    if (!open) return;
    el('typeMove').focus();
  });

  fit();
}
