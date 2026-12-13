// Static mock renderer for CHSS UI drafts. Mock data only: no engine runs here.
// Pieces: cburnett set (Colin M.L. Burnett), embedded in vendor/cburnett.css from chessground 9.2.1.

const PIECE = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };

// Move label icons: symbol and colour. Book uses an inline SVG.
export const LABELS = {
  brilliant: { sym: '!!', color: '#1fae9b', name: 'Brilliant' },
  great: { sym: '!', color: '#5b8bb4', name: 'Great' },
  best: { sym: '★', color: '#6f9f3c', name: 'Best' },
  excellent: { sym: '✓', color: '#8bb33f', name: 'Excellent' },
  good: { sym: '✓', color: '#8ea383', name: 'Good' },
  book: { sym: 'book', color: '#a38461', name: 'Book' },
  inaccuracy: { sym: '?!', color: '#e9b93a', name: 'Inaccuracy' },
  mistake: { sym: '?', color: '#e3862b', name: 'Mistake' },
  blunder: { sym: '??', color: '#cc3a33', name: 'Blunder' },
  miss: { sym: '✕', color: '#e2675a', name: 'Miss' },
};

export const ARROW = { best: '#4f9d2d', threat: '#d6402f', human: '#3a7bd5', user: '#e6a02a' };

const BOOK_SVG =
  '<svg viewBox="0 0 16 16" width="62%" height="62%" fill="#fff" aria-hidden="true"><path d="M2 3c2-1 4-1 6 0.6C10 2 12 2 14 3v10c-2-1-4-1-6 0.6C6 12 4 12 2 13z"/><path d="M8 3.6v10" stroke="' +
  '#a38461' +
  '" stroke-width="1"/></svg>';

export function badgeHTML(label, size = 18) {
  const l = LABELS[label];
  const inner = l.sym === 'book' ? BOOK_SVG : l.sym;
  return `<span class="mv-badge" title="${l.name}" style="--bc:${l.color};--bs:${size}px">${inner}</span>`;
}

function sqXY(sq, orient) {
  const f = sq.charCodeAt(0) - 97;
  const r = +sq[1] - 1;
  return orient === 'white' ? [f, 7 - r] : [7 - f, r];
}

function parseFen(fen) {
  const rows = fen.split(' ')[0].split('/');
  const out = [];
  rows.forEach((row, ri) => {
    let fi = 0;
    for (const ch of row) {
      if (/\d/.test(ch)) fi += +ch;
      else {
        out.push({ sq: String.fromCharCode(97 + fi) + (8 - ri), role: PIECE[ch.toLowerCase()], color: ch === ch.toUpperCase() ? 'white' : 'black' });
        fi++;
      }
    }
  });
  return out;
}

/**
 * Render a board.
 * opts: fen, orient, theme {light,dark}, lastMove [from,to], check sq, selected sq,
 * dots [sq], rings [sq], arrows [{from,to,kind}], badges [{sq,label}], coords bool
 */
export function renderBoard(el, opts) {
  const o = Object.assign({ orient: 'white', coords: true, arrows: [], badges: [], dots: [], rings: [] }, opts);
  el.classList.add('cg-wrap', 'mock-board');
  el.style.setProperty('--light', o.theme.light);
  el.style.setProperty('--dark', o.theme.dark);
  el.style.setProperty('--hl', o.theme.hl || 'rgba(255,255,80,.45)');
  let html = '<div class="squares">';
  for (let y = 0; y < 8; y++)
    for (let x = 0; x < 8; x++) {
      const f = o.orient === 'white' ? x : 7 - x;
      const r = o.orient === 'white' ? 7 - y : y;
      const sq = String.fromCharCode(97 + f) + (r + 1);
      const dark = (f + r) % 2 === 0;
      const cls = ['sq', dark ? 'dark' : 'light'];
      if (o.lastMove && o.lastMove.includes(sq)) cls.push('last');
      if (o.selected === sq) cls.push('sel');
      if (o.check === sq) cls.push('check');
      let inner = '';
      if (o.coords && x === 0) inner += `<i class="rk">${r + 1}</i>`;
      if (o.coords && y === 7) inner += `<i class="fl">${String.fromCharCode(97 + f)}</i>`;
      if (o.dots.includes(sq)) inner += '<b class="dot"></b>';
      if (o.rings.includes(sq)) inner += '<b class="ring"></b>';
      html += `<div class="${cls.join(' ')}">${inner}</div>`;
    }
  html += '</div>';
  for (const p of parseFen(o.fen)) {
    const [x, y] = sqXY(p.sq, o.orient);
    html += `<piece class="${p.role} ${p.color}" style="left:${x * 12.5}%;top:${y * 12.5}%"></piece>`;
  }
  html += arrowsSVG(o.arrows, o.orient);
  for (const b of o.badges) {
    const [x, y] = sqXY(b.sq, o.orient);
    html += `<div class="sq-badge" style="left:calc(${(x + 1) * 12.5}% - 2.2%);top:calc(${y * 12.5}% - 1.6%)">${badgeHTML(b.label, 22)}</div>`;
  }
  el.innerHTML = html;
}

function arrowsSVG(arrows, orient) {
  if (!arrows.length) return '';
  let defs = '<defs>';
  for (const [k, c] of Object.entries(ARROW))
    defs += `<marker id="ah-${k}" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="3.2" markerHeight="3.2" orient="auto"><path d="M0,0 L10,5 L0,10 z" fill="${c}"/></marker>`;
  defs += '</defs>';
  let body = '';
  for (const a of arrows) {
    const [x1, y1] = sqXY(a.from, orient).map((v) => v + 0.5);
    const [x2, y2] = sqXY(a.to, orient).map((v) => v + 0.5);
    const dx = x2 - x1, dy = y2 - y1;
    const pts = [[x1, y1]];
    if (Math.abs(dx * dy) === 2) {
      // Knight move: L-shaped arrow, long leg first.
      pts.push(Math.abs(dx) > Math.abs(dy) ? [x2, y1] : [x1, y2]);
    }
    const [px, py] = pts[pts.length - 1];
    const len = Math.hypot(x2 - px, y2 - py);
    const ex = x2 - ((x2 - px) / len) * 0.32, ey = y2 - ((y2 - py) / len) * 0.32;
    pts.push([ex, ey]);
    const op = a.kind === 'human' ? 0.75 : 0.85;
    body += `<polyline points="${pts.map((p) => p.join(',')).join(' ')}" fill="none" stroke="${ARROW[a.kind]}" stroke-opacity="${op}" stroke-width="0.17" stroke-linejoin="round" marker-end="url(#ah-${a.kind})"/>`;
  }
  return `<svg class="arrows" viewBox="0 0 8 8" aria-hidden="true">${defs}${body}</svg>`;
}

// Win chance for White from centipawns (Lichess formula). Mate counts as 100 or 0.
export function whiteWinPct(ev) {
  if (typeof ev === 'string') return ev.startsWith('-') ? 2 : 98;
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * ev * 100)) - 1);
}

export function renderEvalBar(el, ev, { horizontal = false, orient = 'white' } = {}) {
  const pct = whiteWinPct(ev);
  const txt = typeof ev === 'string' ? ev.replace('-', '') : (ev > 0 ? '+' : '') + ev.toFixed(1);
  const whiteAhead = typeof ev === 'string' ? !ev.startsWith('-') : ev >= 0;
  el.classList.add('evalbar', horizontal ? 'h' : 'v');
  if (orient === 'black') el.classList.add('flip');
  el.innerHTML = `<div class="white-part" style="${horizontal ? 'width' : 'height'}:${pct}%"></div><span class="ev-txt ${whiteAhead ? 'on-white' : 'on-black'}">${txt}</span>`;
  el.setAttribute('role', 'img');
  el.setAttribute('aria-label', `Evaluation ${txt}`);
}

/** moves: [{san, label}] starting with White's first move */
export function renderHistory(el, moves, current) {
  let html = '';
  moves.forEach((m, i) => {
    if (i % 2 === 0) html += `<span class="mno">${i / 2 + 1}.</span>`;
    html += `<button class="mv${i === current ? ' cur' : ''}">${m.label ? badgeHTML(m.label, 14) : ''}${m.san}</button>`;
  });
  el.classList.add('history');
  el.innerHTML = html;
  const cur = el.querySelector('.cur');
  if (cur) el.scrollLeft = cur.offsetLeft - el.clientWidth / 2;
}
