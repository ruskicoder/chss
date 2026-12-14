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

// Swept-back mane locks along the back of the neck, through anchors from the
// poll down. Each lock swells out from a notch, ends in a tip that trails
// downstream (backwards and down) and tucks into the next notch.
function locks(anchors, depths, sweep, belly) {
  const out = [];
  for (let i = 0; i < anchors.length - 1; i++) {
    const [ax, ay] = anchors[i], [bx, by] = anchors[i + 1];
    const tx = bx - ax, ty = by - ay, len = Math.hypot(tx, ty);
    const ux = tx / len, uy = ty / len, nx = uy, ny = -ux; // outward normal
    const dp = depths[i];
    out.push(C(ax, ay));
    out.push([ax + tx * 0.42 + nx * dp * belly, ay + ty * 0.42 + ny * dp * belly]);
    out.push(C(bx + ux * sweep + nx * dp, by + uy * sweep + ny * dp));
    out.push([bx + ux * sweep * 0.25 + nx * dp * 0.35, by + uy * sweep * 0.25 + ny * dp * 0.35]);
  }
  const [lx, ly] = anchors[anchors.length - 1];
  out.push(C(lx, ly));
  return out;
}

// Knight: a light horse head facing left, after the leader's drawing. The line
// of action runs from the middle of the base ring up the neck, leaning forward,
// to the ear tips; the head is angled down and forward with a long tapered
// muzzle. The throat is cut in under the jaw so the head reads as lifted, and
// the chest narrows into the ring. The back of the neck is one long convex
// curve carrying a slim mane of five swept-back locks that tapers into the ring.
const LOCKS = locks([[51, 13], [59, 18.5], [64.2, 28.5], [66.4, 41], [66.2, 54], [64.4, 65.5]], [3.4, 4.2, 4, 3.2, 2.2], 3.4, 0.8);
const KNIGHT = {
  // far ear, behind the head
  back: spline([C(47, 15), [49.5, 9], C(51.5, 5), [54.5, 10], C(55.5, 15.5)]),
  head: spline([
    C(44.5, 4), [48.5, 9], // near ear, back edge
    ...LOCKS, [63.2, 70], C(62.4, 75), // crest down to the ring
    C(41.6, 75), [40.2, 70.4], [39.4, 64], [40.6, 57.6], [42.8, 51.2], // chest and front of the neck
    C(44.4, 45), [41.6, 46.8], [36, 47.2], // throat notch, jowl
    [28, 45.8], [20.5, 45.2], [16.6, 44.8], [14, 43.4], C(17.6, 41.6), // under the jaw to the chin, mouth
    [13.2, 40.4], [12.3, 37], [13.8, 33.4], // muzzle
    [21.5, 27], [29.5, 20], [36.2, 14.8], C(40, 12.2), [41.6, 7.6], // nose bridge, forehead, near ear
  ]),
  // mane: the locks and a smooth inner edge that follows the crest
  mane: spline([...LOCKS, [63.2, 70], C(62.4, 75), C(58.6, 75), [59.2, 66], [60.6, 54.5], [60.8, 42], [59, 30.5], [55.4, 22]]),
  ear: 'M42.2 8.5L44.3 12.2', // inner line of the near ear
  cheek: 'M36.5 28.5Q43.5 34 40.6 42.5', // back edge of the cheek, down to the jowl
  mouth: 'M17.8 41.6L22 41.3',
  eye: 'M29.5 24.2Q33 19.8 37.2 21.6Q34.2 25.6 29.5 24.2Z',
  glint: [34.2, 22.4], // catchlight on white, pupil on black
  nostril: 'M14.6 35.4Q16.8 33.6 18.6 35.8Q17.8 38 15.4 37.6Z',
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
    { d: KNIGHT.back, shift: 2.5 },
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

// Detail strokes drawn over the parts (slit; inner ear, cheek, mouth, eye, nostril).
const DETAILS = {
  B: (c) => `<path d="M61.5 22.5Q53 28.5 48.5 39.5" fill="none" stroke="${c}" stroke-width="3" stroke-linecap="round"/>`,
  N: (c, glint) =>
    `<path d="${KNIGHT.ear}" stroke="${c}" stroke-width="2" stroke-linecap="round"/>` +
    `<path d="${KNIGHT.cheek}" fill="none" stroke="${c}" stroke-width="2" stroke-linecap="round"/>` +
    `<path d="${KNIGHT.mouth}" stroke="${c}" stroke-width="1.6" stroke-linecap="round"/>` +
    `<path d="${KNIGHT.eye}" fill="${c}" stroke="${c}" stroke-width="0.8" stroke-linejoin="round"/>` +
    `<circle cx="${KNIGHT.glint[0]}" cy="${KNIGHT.glint[1]}" r="1" fill="${glint}"/>` +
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
