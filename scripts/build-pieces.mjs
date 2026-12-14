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
  w: { fill: '#f8f7f4', shadow: '#d2cec7', line: '#302d2a', detail: '#302d2a', glint: '#ffffff' },
  b: { fill: '#5a5754', shadow: '#43403d', line: '#23201e', detail: '#ebe8e3', glint: '#23201e' },
};

// Flat style: one solid fill per colour, the shaded set's outline and details.
const FLAT = {
  w: { fill: '#f3f1ec', line: '#302d2a', detail: '#302d2a', glint: '#ffffff' },
  b: { fill: '#4f4c49', line: '#1c1a18', detail: '#ebe8e3', glint: '#1c1a18' },
};

// Outline style: white is a light fill, black a dark fill whose inner part
// lines are drawn light so the parts stay readable.
const OUTLINE = {
  w: { fill: '#fffefb', line: '#231f1c', detail: '#231f1c', glint: '#fffefb' },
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

// Scalloped edge through the points, each lock bulging outward from (cx, cy).
function scallop(pts, push, cx = 50, cy = 46) {
  let d = '';
  for (let i = 1; i < pts.length; i++) {
    const [x0, y0] = pts[i - 1], [x1, y1] = pts[i];
    const mx = (x0 + x1) / 2, my = (y0 + y1) / 2;
    const len = Math.hypot(mx - cx, my - cy);
    d += `Q${r1(mx + ((mx - cx) / len) * push)} ${r1(my + ((my - cy) / len) * push)} ${x1} ${y1}`;
  }
  return d;
}

// Knight: a Staunton horse head facing left. The crest from the near ear down
// the back of the neck is six rounded mane locks.
const CREST = scallop([[48, 11], [61.5, 14], [71.5, 22.5], [77, 34.5], [79, 48], [78, 62], [74, 75.5]], 3);
const KNIGHT = {
  // far ear, behind the head
  back: 'M45 13L51.5 4L55 14Z',
  head:
    'M27.5 75.5C23.5 69 23.5 62 28.5 57.5' + // full chest over the base
    'C31.5 55 36 53 39 49.5' + // front of the neck up to the throat notch
    'C37 52.5 31 53.5 26 52' + // round jowl
    'C22 51 18.5 50 15.5 49.5C12 49 10.5 47 10.5 45' + // under the jaw to the chin
    'L16.5 43.5L10.5 41' + // open mouth
    'C10 38 11 35 13.5 33' + // blunt muzzle
    'C19 29 26 23.5 32 18.5C34.5 16.5 37 14.5 39.5 13' + // nose bridge and forehead
    'L42.5 3.5L48 11' + // near ear
    CREST +
    'Z',
  // mane band: the crest locks and a smooth inner edge
  mane: 'M48 11' + CREST + 'H65C68 66 69.5 56 68.5 46C67.5 33 61 22 50 15.5Z',
  ear: 'M43 7.5L45.5 11.5', // inner line of the near ear
  eye: 'M24.5 26.5Q29 21.5 34.5 23Q31 28.5 24.5 26.5Z',
  glint: [30.3, 24.4], // catchlight on white, pupil on black
  nostril: 'M13.3 35.7Q16.1 33.3 18.1 36.3Q17.3 39.1 14.3 38.7Z',
  cheek: 'M34 34Q42.5 40 38.5 48.5', // back edge of the cheek, ending in the throat notch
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
    { d: KNIGHT.back, shift: 3 },
    { d: KNIGHT.head, shift: 9 },
    { d: KNIGHT.mane, shift: 6 },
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
  N: (c, glint) =>
    `<path d="${KNIGHT.ear}" stroke="${c}" stroke-width="2" stroke-linecap="round"/>` +
    `<path d="${KNIGHT.cheek}" fill="none" stroke="${c}" stroke-width="2" stroke-linecap="round"/>` +
    `<path d="${KNIGHT.eye}" fill="${c}" stroke="${c}" stroke-width="1" stroke-linejoin="round"/>` +
    `<circle cx="${KNIGHT.glint[0]}" cy="${KNIGHT.glint[1]}" r="1.2" fill="${glint}"/>` +
    `<path d="${KNIGHT.nostril}" fill="${c}"/>`,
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
