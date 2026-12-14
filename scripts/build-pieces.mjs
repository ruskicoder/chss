// Builds the CHSS piece sets. Each folder holds {w,b}{K,Q,R,B,N,P}.svg.
// Run: node scripts/build-pieces.mjs
//
// CHSS modern (the default), from its own geometry in pieces-modern.json:
//   public/pieces/chss-modern/   the leader's hand-drawn set (see PIECES.md)
//
// CHSS classic, from the one geometry below, in three styles:
//   public/pieces/chss/          shaded: flat fill, grey shadow band, 3 unit outline
//   public/pieces/chss-flat/     flat: one solid fill per colour, 3 unit outline
//   public/pieces/chss-outline/  outline: light or dark fill, bold 4.5 unit outline
//
// The classic design follows the leader's own reference drawing (see PIECES.md).
// Each piece is a stack of parts drawn back to front. In the shaded style a
// part is filled with the shadow grey, then covered with the base colour
// shifted left (clipped to the part), which leaves a grey band along the
// right edge that follows the contour: light comes from the upper left.
// No filters, gradients or raster images.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPTS_DIR = dirname(fileURLToPath(import.meta.url));
const PIECES_DIR = join(SCRIPTS_DIR, '..', 'public', 'pieces');

const STROKE = 3; // outline weight in viewBox units (3% of the square)
const STROKE_BOLD = 4.5; // outline weight of the Outline style

// Shaded style.
const SHADED = {
  w: { fill: '#f8f7f4', shadow: '#d2cec7', line: '#302d2a', detail: '#302d2a', glint: null },
  b: { fill: '#5a5754', shadow: '#43403d', line: '#23201e', detail: '#ebe8e3', glint: '#23201e' },
};

// Flat style: one solid fill per colour, the shaded set's outline and details.
const FLAT = {
  w: { fill: '#f3f1ec', line: '#302d2a', detail: '#302d2a', glint: null },
  b: { fill: '#4f4c49', line: '#1c1a18', detail: '#ebe8e3', glint: '#1c1a18' },
};

// Outline style: white is a light fill, black a dark fill whose inner part
// lines are drawn light so the parts stay readable.
const OUTLINE = {
  w: { fill: '#fffefb', line: '#231f1c', detail: '#231f1c', glint: null },
  b: { fill: '#383532', line: '#161412', detail: '#ece8e2', glint: '#161412', inner: '#ece8e2' },
};

const r1 = (n) => Math.round(n * 10) / 10;

// A circle as a path (two arcs).
const circle = (cx, cy, r) => `M${r1(cx - r)} ${cy}a${r} ${r} 0 1 0 ${r1(2 * r)} 0a${r} ${r} 0 1 0 ${r1(-2 * r)} 0Z`;

// A disc-shaped collar with round ends, centred on x = 50.
function collar(y0, y1, half) {
  const r = r1((y1 - y0) / 2);
  return `M${r1(50 - half + r)} ${y0}H${r1(50 + half - r)}A${r} ${r} 0 0 1 ${r1(50 + half - r)} ${y1}H${r1(50 - half + r)}A${r} ${r} 0 0 1 ${r1(50 - half + r)} ${y0}Z`;
}

// A concave flared body from a waist down to the base ring.
function flare(yTop, halfTop, halfBot = 21.5, yBot = 75.5) {
  const lt = 50 - halfTop, rt = 50 + halfTop, lb = 50 - halfBot, rb = 50 + halfBot;
  const cy = r1(yTop + (yBot - yTop) * 0.72);
  return `M${r1(lb)} ${yBot}C${r1(lb + 4)} ${r1(yBot - 4)} ${r1(lt)} ${cy} ${r1(lt)} ${yTop}H${r1(rt)}C${r1(rt)} ${cy} ${r1(rb - 4)} ${r1(yBot - 4)} ${r1(rb)} ${yBot}Z`;
}

// Shared base: a wide slab with rounded corners and a ring above it.
const BASE = [
  { d: 'M24.5 80.5H75.5Q79.5 80.5 79.5 84.5V85.5Q79.5 89.5 75.5 89.5H24.5Q20.5 89.5 20.5 85.5V84.5Q20.5 80.5 24.5 80.5Z', shift: 10 },
  { d: 'M29 75H71Q73.5 75 74 77.5L74.5 80.5H25.5L26 77.5Q26.5 75 29 75Z', shift: 8 },
];

// A smooth closed path through anchor points (Catmull-Rom turned into cubic
// Beziers). A point is [x, y], or [x, y, 'c'] for a corner where the outline
// turns sharply (ear tips, mouth, throat, lock tips).
function spline(pts) {
  const n = pts.length;
  const P = (i) => pts[(i + n) % n];
  const corner = (i) => P(i)[2] === 'c';
  let d = `M${r1(pts[0][0])} ${r1(pts[0][1])}`;
  for (let i = 0; i < n; i++) {
    const p0 = P(i - 1), p1 = P(i), p2 = P(i + 1), p3 = P(i + 2);
    const c1 = corner(i) ? [p1[0] + (p2[0] - p1[0]) / 3, p1[1] + (p2[1] - p1[1]) / 3] : [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
    const c2 = corner(i + 1) ? [p2[0] - (p2[0] - p1[0]) / 3, p2[1] - (p2[1] - p1[1]) / 3] : [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    d += `C${r1(c1[0])} ${r1(c1[1])} ${r1(c2[0])} ${r1(c2[1])} ${r1(p2[0])} ${r1(p2[1])}`;
  }
  return d + 'Z';
}
const C = (x, y) => [x, y, 'c'];

// Knight: the leader's own drawing of the knight, mapped point by point. Its
// outline (centre of the drawn line) was read off the drawing and scaled by
// 1.36 units per pixel, so the horse stands on the ring at y 75 with its ear
// tip at y 6; only the two bottom corners were pulled in onto the ring. One
// pricked ear, a long convex back from the poll to the ring, a straight face
// to a rounded muzzle, the jaw line rising to a sharp notch, the front of the
// neck sweeping down from the notch to the ring, a round eye.
const KNIGHT_BODY = [
  C(34.4, 6), [37.6, 8.4], [40.3, 11.1], C(42.5, 13.5), // ear tip, back of the ear into the poll
  [48.6, 15], [54.1, 17.1], [59.5, 19.4], [65, 23.3], [70.4, 29.3], [74.2, 35.6], // back
  [76.7, 43.7], [77.9, 51.9], [77.6, 60], [76.5, 65.5], [75.2, 70.2], C(72, 75),
  C(28.5, 75), [27.8, 70.9], [30.7, 66.8], [34.8, 62.8], // front of the neck
];
const KNIGHT_NOTCH = [[39.1, 58.7], [43.3, 54.6], [45.8, 50.5], C(45.2, 43.9), // up to the notch
  [42, 47.3], [37.9, 50.4], [33.7, 52.6], [29.6, 53.2], [26.7, 54.5], [24.3, 57.2], [21.6, 60]]; // jaw line to the chin
const KNIGHT_HEAD = [
  [17.4, 60.6], [13.3, 59.2], [9.3, 56.9], [7.3, 54.2], [7, 50.9], [8.4, 47.8], // muzzle
  [10.7, 44.3], [14, 39.6], [16.7, 35.6], [18.9, 31.5], [20.4, 26.7], [22.5, 22], // face
  [25.2, 19.2], [28, 16.5], [29.7, 13.4], [30.4, 9.9], // forehead, front of the ear
];
const KNIGHT = {
  head: spline([...KNIGHT_BODY, ...KNIGHT_NOTCH, ...KNIGHT_HEAD]),
  // the same outline with the notch filled in: the shaded style shifts this to
  // lay the base colour, so the shadow band runs only down the back, not under the jaw
  cover: spline([...KNIGHT_BODY, [26.9, 64.5], [19.4, 63.2], ...KNIGHT_HEAD]),
  eye: [34.9, 27.7, 3.5, 2.9], // cx, cy, rx, ry
};

const PIECES = {
  P: () => [
    ...BASE,
    { d: flare(50, 8.5, 21), shift: 7 },
    { d: collar(44, 51, 15.5), shift: 6 },
    { d: circle(50, 31.5, 11.5), shift: 6 },
  ],
  R: () => [
    ...BASE,
    { d: 'M30 75.5C32.5 66 34 52 34.5 38.5H65.5C66 52 67.5 66 70 75.5Z', shift: 8 },
    { d: 'M28 32H72L66.5 39.5H33.5Z', shift: 8 },
    { d: 'M27 15.5Q27 14 28.5 14H37.5Q39 14 39 15.5V21H45V15.5Q45 14 46.5 14H53.5Q55 14 55 15.5V21H61V15.5Q61 14 62.5 14H71.5Q73 14 73 15.5V32H27Z', shift: 9 },
  ],
  B: () => [
    ...BASE,
    { d: flare(57.5, 8, 21), shift: 7 },
    { d: collar(51.5, 58, 16), shift: 6 },
    { d: 'M50 13.5C57.5 19 66.5 26.5 66.5 36.5C66.5 44.5 61.5 50 58 52.5H42C38.5 50 33.5 44.5 33.5 36.5C33.5 26.5 42.5 19 50 13.5Z', shift: 8 },
    { d: circle(50, 9.5, 4.6), shift: 2.5 },
  ],
  N: () => [
    ...BASE,
    { d: KNIGHT.head, cover: KNIGHT.cover, shift: 8 },
  ],
  Q: () => {
    const balls = [[18, 22.5], [34, 13], [50, 8.5], [66, 13], [82, 22.5]];
    return [
      ...BASE,
      { d: flare(57, 9.5, 21.5), shift: 7 },
      { d: 'M34 51.5L18 22.5L36.5 38L34 13L45 33L50 8.5L55 33L66 13L63.5 38L82 22.5L66 51.5Z', shift: 10 },
      { d: collar(50.5, 57.5, 17.5), shift: 7 },
      ...balls.map(([x, y], i) => ({ d: circle(x, y, i === 2 ? 4.7 : 4.4), shift: 2.5 })),
    ];
  },
  K: () => [
    ...BASE,
    { d: flare(57, 9.5, 21.5), shift: 7 },
    { d: 'M46.5 24V14.5H40.5V8.5H46.5V3H53.5V8.5H59.5V14.5H53.5V24Z', shift: 3.5 },
    {
      // crown: two round lobes meeting in a dip under the cross
      d: 'M35 51.5C26.5 47 18.5 40 19.5 31.5C20.5 24 28 20.5 35.5 22.5C42 24.5 47 28 50 33C53 28 58 24.5 64.5 22.5C72 20.5 79.5 24 80.5 31.5C81.5 40 73.5 47 65 51.5Z',
      shift: 11,
    },
    { d: collar(50.5, 57.5, 17), shift: 7 },
  ],
};

// Details drawn over the parts (bishop slit, knight eye).
const DETAILS = {
  B: (c) => `<path d="M61.5 22.5Q53 28.5 48.5 39.5" fill="none" stroke="${c}" stroke-width="3" stroke-linecap="round"/>`,
  N: (c, glint) => {
    const [cx, cy, rx, ry] = KNIGHT.eye;
    return `<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="${c}"/>` + (glint ? `<circle cx="${cx}" cy="${cy}" r="1.3" fill="${glint}"/>` : '');
  },
};

function head(extra = '') {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"${extra}>`;
}

function svgShaded(color, kind) {
  const pal = SHADED[color];
  const id = `chss-${color}${kind}`;
  const defs = [];
  const body = [];
  PIECES[kind]().forEach((part, i) => {
    const pid = `${id}-${i}`;
    defs.push(`<path id="${pid}" d="${part.d}"/><clipPath id="${pid}c"><use href="#${pid}"/></clipPath>`);
    body.push(
      `<use href="#${pid}" fill="${pal.shadow}" stroke="none"/>` +
        `<g clip-path="url(#${pid}c)">${part.cover ? `<path d="${part.cover}"` : `<use href="#${pid}"`} fill="${pal.fill}" stroke="none" transform="translate(-${part.shift} 0)"/></g>` +
        `<use href="#${pid}" fill="none"/>`,
    );
  });
  const detail = DETAILS[kind] ? DETAILS[kind](pal.detail, pal.glint) : '';
  return (
    head() +
    `<defs>${defs.join('')}</defs>` +
    `<g stroke="${pal.line}" stroke-width="${STROKE}" stroke-linejoin="round">${body.join('')}</g>${detail}</svg>\n`
  );
}

function svgFlat(color, kind) {
  const pal = FLAT[color];
  const parts = PIECES[kind]().map((part) => `<path d="${part.d}"/>`);
  const detail = DETAILS[kind] ? DETAILS[kind](pal.detail, pal.glint) : '';
  return head() + `<g fill="${pal.fill}" stroke="${pal.line}" stroke-width="${STROKE}" stroke-linejoin="round">${parts.join('')}</g>${detail}</svg>\n`;
}

function svgOutline(color, kind) {
  const pal = OUTLINE[color];
  const parts = PIECES[kind]();
  const open = head() + `<g fill="${pal.fill}" stroke="${pal.line}" stroke-width="${STROKE_BOLD}" stroke-linejoin="round">`;
  const detail = DETAILS[kind] ? DETAILS[kind](pal.detail, pal.glint) : '';
  if (!pal.inner) return open + parts.map((part) => `<path d="${part.d}"/>`).join('') + `</g>${detail}</svg>\n`;
  // Dark pieces: after each part, redraw its edge as a thin light line where
  // it lies over the parts behind it (clip = union of the earlier parts).
  const id = `chss-outline-${color}${kind}`;
  const defs = [];
  const body = [];
  parts.forEach((part, i) => {
    defs.push(`<path id="${id}-${i}" d="${part.d}"/>`);
    body.push(`<use href="#${id}-${i}"/>`);
    if (i === 0) return;
    const uses = parts.slice(0, i).map((_, j) => `<use href="#${id}-${j}"/>`).join('');
    defs.push(`<clipPath id="${id}-${i}c">${uses}</clipPath>`);
    body.push(`<use href="#${id}-${i}" fill="none" stroke="${pal.inner}" stroke-width="1.5" clip-path="url(#${id}-${i}c)"/>`);
  });
  return open.replace('<g ', `<defs>${defs.join('')}</defs><g `) + body.join('') + `</g>${detail}</svg>\n`;
}

// CHSS modern: the leader's hand-drawn set. pieces-modern.json holds its
// geometry, mapped from the leader's drawings at 1 unit per pixel of a 100 px
// square: for each piece its parts (back to front), each part an outline
// (closed anchor lists; a second contour is a hole, as in the king's windows)
// with its shadow and highlight regions, and dark details (the knight's eye).
// The rook, knight, bishop, queen and king share one base. Anchors are [x, y],
// or [x, y, 1] for a corner. Each part is filled, then its shadow and highlight
// regions are laid over it (clipped to the part), then it is outlined.
const MODERN = JSON.parse(readFileSync(join(SCRIPTS_DIR, 'pieces-modern.json'), 'utf8'));
const MODERN_STROKE = 2.5;
const MODERN_PAL = {
  w: { fill: '#f9f9f9', shadow: '#d4d4d4', light: '#ffffff', line: '#333333' },
  b: { fill: '#575452', shadow: '#464342', light: '#797675', line: '#1a1a1a' },
};
const anchors = (list) => list.map(([x, y, c]) => (c ? C(x, y) : [x, y]));
const paths = (list) => list.map((a) => spline(anchors(a))).join('');

function svgModern(color, kind) {
  const pal = MODERN_PAL[color];
  const piece = MODERN[kind];
  const parts = kind === 'P' ? piece.parts : [MODERN.base, ...piece.parts];
  const id = `chss-modern-${color}${kind}`;
  const defs = [];
  const body = [];
  parts.forEach((part, i) => {
    const pid = `${id}-${i}`;
    defs.push(`<path id="${pid}" d="${paths(part.outline)}"/><clipPath id="${pid}c" clip-rule="evenodd"><use href="#${pid}"/></clipPath>`);
    const shadow = paths(part.shadow);
    const light = paths(part.hl);
    const tones = (shadow ? `<path d="${shadow}" fill="${pal.shadow}"/>` : '') + (light ? `<path d="${light}" fill="${pal.light}"/>` : '');
    body.push(
      `<use href="#${pid}" fill="${pal.fill}"/>` +
        (tones ? `<g clip-path="url(#${pid}c)">${tones}</g>` : '') +
        `<use href="#${pid}" fill="none" stroke="${pal.line}"/>`,
    );
  });
  const detail = piece.details ? `<path d="${paths(piece.details)}" fill="${pal.line}"/>` : '';
  return (
    head() +
    `<defs>${defs.join('')}</defs>` +
    `<g fill-rule="evenodd" clip-rule="evenodd" stroke-width="${MODERN_STROKE}" stroke-linejoin="round">${body.join('')}</g>${detail}</svg>\n`
  );
}

const STYLES = [
  ['chss-modern', svgModern],
  ['chss', svgShaded],
  ['chss-flat', svgFlat],
  ['chss-outline', svgOutline],
];

for (const [dir, render] of STYLES) {
  const out = join(PIECES_DIR, dir);
  mkdirSync(out, { recursive: true });
  for (const color of ['w', 'b']) {
    for (const kind of ['K', 'Q', 'R', 'B', 'N', 'P']) {
      const s = render(color, kind);
      writeFileSync(join(out, `${color}${kind}.svg`), s);
      console.log(`${dir}/${color}${kind}.svg ${s.length} B`);
    }
  }
}
