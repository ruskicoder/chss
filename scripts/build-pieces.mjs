// Builds the CHSS piece sets from one geometry, in three styles:
//   public/pieces/chss/          shaded: flat fill, grey shadow band, 3 unit outline
//   public/pieces/chss-flat/     flat: one solid fill per colour, 3 unit outline
//   public/pieces/chss-outline/  outline: light or dark fill, bold 4.5 unit outline
// Each holds {w,b}{K,Q,R,B,N,P}.svg. Run: node scripts/build-pieces.mjs
//
// The design follows the leader's own reference drawing (see PIECES.md).
// Each piece is a stack of parts drawn back to front. In the shaded style a
// part is filled with the shadow grey, then covered with the base colour
// shifted left (clipped to the part), which leaves a grey band along the
// right edge that follows the contour: light comes from the upper left.
// No filters, gradients or raster images.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const PIECES_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'pieces');

const STROKE = 3; // outline weight in viewBox units (3% of the square)
const STROKE_BOLD = 4.5; // outline weight of the Outline style

// Shaded style.
const SHADED = {
  w: { fill: '#f8f7f4', shadow: '#d2cec7', line: '#302d2a', detail: '#302d2a' },
  b: { fill: '#5a5754', shadow: '#43403d', line: '#23201e', detail: '#ebe8e3' },
};

// Flat style: one solid fill per colour, the shaded set's outline and details.
const FLAT = {
  w: { fill: '#f3f1ec', line: '#302d2a', detail: '#302d2a' },
  b: { fill: '#4f4c49', line: '#1c1a18', detail: '#ebe8e3' },
};

// Outline style: white is a light fill, black a dark fill whose inner part
// lines are drawn light so the parts stay readable.
const OUTLINE = {
  w: { fill: '#fffefb', line: '#231f1c', detail: '#231f1c' },
  b: { fill: '#383532', line: '#161412', detail: '#ece8e2', inner: '#ece8e2' },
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

// A teardrop: a round dot of radius r at (cx, cy) whose tip points along (dx, dy).
function tear(cx, cy, r, dx, dy, len = 2.1) {
  const n = Math.hypot(dx, dy), ux = dx / n, uy = dy / n;
  const d = r * len, a = Math.acos(r / d), base = Math.atan2(uy, ux);
  const p = (t) => `${r1(cx + r * Math.cos(t))} ${r1(cy + r * Math.sin(t))}`;
  return `M${r1(cx + ux * d)} ${r1(cy + uy * d)}L${p(base + a)}A${r} ${r} 0 1 1 ${p(base - a)}Z`;
}

// Knight: a slim horse head facing left with one ear, a long face to a
// rounded muzzle, the jaw curving back into a deep throat notch so the neck
// reads apart from the head, and a slim arched neck with a mane band.
const CREST = 'M47 11.5C59 13.5 69 23 71 37C73 50 72 63 69 75.5';
const KNIGHT = {
  head:
    'M33 75.5C31.5 67.5 34.5 60.5 40 55.5' + // front of the neck
    'C43 52.5 44.5 49.5 44.5 46' + // up into the throat notch
    'C39.5 47 33.5 46.5 28 44.5C23 43 18.5 41.5 15.5 39.5' + // under the jaw to the chin
    'C12.5 37.5 12.5 34 15 31.5' + // rounded muzzle
    'C20.5 26 27.5 20 33 16C35 14.5 37 13.5 39 12.5' + // nose bridge and forehead
    'L42.5 4L47 11.5' + // ear
    CREST.slice(CREST.indexOf('C')) + // crest and back of the neck
    'Z',
  mane: CREST + 'H62.5C65 63 65.5 50 63.5 39.5C61.5 28.5 56 20 45.5 14.5Z',
  eye: [33, 22],
  nostril: [17.5, 33.5],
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
    { d: KNIGHT.head, shift: 7 },
    { d: KNIGHT.mane, shift: 4.5 },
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

// Detail strokes drawn over the parts (slit, eye, nostril, mouth).
const DETAILS = {
  B: (c) => `<path d="M61.5 22.5Q53 28.5 48.5 39.5" fill="none" stroke="${c}" stroke-width="3" stroke-linecap="round"/>`,
  N: (c) =>
    // one teardrop eye pointing towards the muzzle and a small nostril
    `<path d="${tear(KNIGHT.eye[0], KNIGHT.eye[1], 2.5, -1, 0.55)}" fill="${c}"/>` +
    `<circle cx="${KNIGHT.nostril[0]}" cy="${KNIGHT.nostril[1]}" r="1.4" fill="${c}"/>`,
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
        `<g clip-path="url(#${pid}c)"><use href="#${pid}" fill="${pal.fill}" stroke="none" transform="translate(-${part.shift} 0)"/></g>` +
        `<use href="#${pid}" fill="none"/>`,
    );
  });
  const detail = DETAILS[kind] ? DETAILS[kind](pal.detail) : '';
  return (
    head() +
    `<defs>${defs.join('')}</defs>` +
    `<g stroke="${pal.line}" stroke-width="${STROKE}" stroke-linejoin="round">${body.join('')}</g>${detail}</svg>\n`
  );
}

function svgFlat(color, kind) {
  const pal = FLAT[color];
  const parts = PIECES[kind]().map((part) => `<path d="${part.d}"/>`);
  const detail = DETAILS[kind] ? DETAILS[kind](pal.detail) : '';
  return head() + `<g fill="${pal.fill}" stroke="${pal.line}" stroke-width="${STROKE}" stroke-linejoin="round">${parts.join('')}</g>${detail}</svg>\n`;
}

function svgOutline(color, kind) {
  const pal = OUTLINE[color];
  const parts = PIECES[kind]();
  const open = head() + `<g fill="${pal.fill}" stroke="${pal.line}" stroke-width="${STROKE_BOLD}" stroke-linejoin="round">`;
  const detail = DETAILS[kind] ? DETAILS[kind](pal.detail) : '';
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

const STYLES = [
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
