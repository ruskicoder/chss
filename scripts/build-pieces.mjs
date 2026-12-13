// Builds the CHSS piece sets from one geometry, in three styles:
//   public/pieces/chss/          shaded: gradient, facets, 3 unit outline
//   public/pieces/chss-flat/     flat: one solid fill per colour, 3 unit outline
//   public/pieces/chss-outline/  outline: light or dark fill, bold 4.5 unit outline
// Each holds {w,b}{K,Q,R,B,N,P}.svg. Run: node scripts/build-pieces.mjs
//
// Each piece is a stack of parts drawn back to front. A part is a closed
// silhouette filled with the piece gradient, a few flat facet shapes clipped
// to the silhouette, then the outline stroked on top. Light comes from the
// upper left: left facets are lighter, right facets darker.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const PIECES_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'pieces');

const STROKE = 3; // outline weight in viewBox units (3% of the square)
const STROKE_BOLD = 4.5; // outline weight of the Outline style

// Flat style: one solid fill per colour, the shaded set's outline and details.
const FLAT = {
  w: { fill: '#f3ead9', line: '#29231d', detail: '#29231d' },
  b: { fill: '#4a4540', line: '#16130f', detail: '#e9dfcd' },
};

// Outline style: white is a light fill, black a dark fill whose inner part
// lines are drawn light so the parts stay readable.
const OUTLINE = {
  w: { fill: '#fffdf8', line: '#231e19', detail: '#231e19' },
  b: { fill: '#36322e', line: '#16130f', detail: '#ece4d6', inner: '#ece4d6' },
};

const PALETTES = {
  w: {
    stops: ['#fffaf0', '#f1e7d4', '#d5c4a4'],
    line: '#29231d',
    detail: '#29231d',
    hi: ['#ffffff', 0.6],
    sh: ['#7a6446', 0.34],
    dk: ['#5c4931', 0.42],
  },
  b: {
    stops: ['#736c65', '#47433e', '#2a2724'],
    line: '#16130f',
    detail: '#e9dfcd',
    hi: ['#ffffff', 0.15],
    sh: ['#000000', 0.28],
    dk: ['#000000', 0.42],
  },
};

const r1 = (n) => Math.round(n * 10) / 10;
const P = (pts) => 'M' + pts.map(([x, y]) => `${r1(x)} ${r1(y)}`).join('L') + 'Z';

// A facet band of a tapered part: the area left (side -1) or right (side 1)
// of the line through the points at fraction f of its top and bottom edges.
function band(top, bot, f, side) {
  const [yt, lt, rt] = top;
  const [yb, lb, rb] = bot;
  const xt = lt + (rt - lt) * f;
  const xb = lb + (rb - lb) * f;
  const ext = 30;
  const dx = (xb - xt) / (yb - yt);
  const a = [xt - dx * ext, yt - ext];
  const b = [xb + dx * ext, yb + ext];
  const far = side < 0 ? -20 : 120;
  return P([a, b, [far, b[1]], [far, a[1]]]);
}

// Highlight and shadow bands for a part bounded by two horizontal edges.
function shade(top, bot, fh = 0.24, fs = 0.68) {
  return { hi: [band(top, bot, fh, -1)], sh: [band(top, bot, fs, 1)] };
}

// Regular polygon (faceted round shapes).
function ngon(cx, cy, r, n, rot = 0) {
  const pts = [];
  for (let i = 0; i < n; i++) {
    const a = rot + (i * 2 * Math.PI) / n;
    pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
  }
  return pts;
}

// Shared plinth: a chamfered slab and a ring. Same size for every piece.
const PLINTH = [
  {
    d: 'M24 79H76L80 83V85.5Q80 88 77.5 88H22.5Q20 88 20 85.5V83Z',
    hi: ['M10 70H90V83H10Z'],
    sh: [band([79, 76, 76], [88, 80, 80], 0.72, 1)],
    dk: ['M0 86H100V100H0Z'],
  },
  {
    d: 'M30 72H70L73 79H27Z',
    hi: [band([72, 30, 70], [79, 27, 73], 0.25, -1)],
    sh: [band([72, 30, 70], [79, 27, 73], 0.7, 1)],
  },
];

// A washer-like collar with chamfered ends, centred on x = 50.
function collar(y0, y1, half) {
  const m = (y0 + y1) / 2;
  const c = (y1 - y0) / 2;
  return {
    d: P([[50 - half + c, y0], [50 + half - c, y0], [50 + half, m], [50 + half - c, y1], [50 - half + c, y1], [50 - half, m]]),
    hi: [P([[0, 0], [100, 0], [100, m], [0, m]]).replace(/Z$/, 'Z'), band([y0, 50 - half, 50 + half], [y1, 50 - half, 50 + half], 0.22, -1)],
    sh: [band([y0, 50 - half, 50 + half], [y1, 50 - half, 50 + half], 0.72, 1)],
    dk: [P([[0, m + c * 0.55], [100, m + c * 0.55], [100, 100], [0, 100]])],
  };
}

// A concave flared body from the ring up to a waist.
function flare(yTop, halfTop, halfBot, yBot = 73.5, bend = 0.3) {
  const lt = 50 - halfTop, rt = 50 + halfTop, lb = 50 - halfBot, rb = 50 + halfBot;
  const cy = yTop + (yBot - yTop) * 0.62;
  const d =
    `M${r1(lb)} ${yBot}Q${r1(lt + (lb - lt) * bend)} ${r1(cy)} ${r1(lt)} ${yTop}` +
    `H${r1(rt)}Q${r1(rt - (rt - rb) * bend)} ${r1(cy)} ${r1(rb)} ${yBot}Z`;
  const s = shade([yTop, lt, rt], [yBot, lb, rb], 0.2, 0.66);
  // contact shadow under the part above
  s.dk = [P([[0, yTop - 5], [100, yTop - 5], [100, yTop + 3.2], [0, yTop + 3.2]])];
  return { d, ...s };
}

const PIECES = {
  P: () => {
    const c = [50, 35], head = ngon(c[0], c[1], 13.5, 10, -Math.PI / 2);
    return [
      ...PLINTH,
      flare(54, 9, 18),
      collar(48, 55.5, 15.5),
      {
        d: P(head),
        hi: [P([head[7], head[8], head[9], head[0], c]), P([[30, 12], [52, 12], [43, 35], [30, 44]])],
        sh: [P([head[1], head[2], head[3], head[4], c, head[0]])],
        dk: [P([head[2], head[3], head[4], head[5], [54, 41.5]])],
      },
    ];
  },
  R: () => {
    const top = 16, gapY = 24;
    return [
      ...PLINTH,
      { d: 'M31.5 72.5L34 41H66L68.5 72.5Z', ...shade([41, 34, 66], [72.5, 31.5, 68.5]), dk: ['M0 36H100V44.5H0Z'] },
      {
        d: 'M34 42L27.5 33.5H72.5L66 42Z',
        hi: ['M0 0H100V36.5H0Z'],
        sh: [band([33.5, 27.5, 72.5], [42, 34, 66], 0.7, 1)],
        dk: ['M0 40H100V50H0Z'],
      },
      {
        d: `M27 33.5V${top}H38.5V${gapY}H45V${top}H55V${gapY}H61.5V${top}H73V33.5Z`,
        hi: ['M0 0H38.5V40H0Z', `M45 0H50V${gapY}H45Z`],
        sh: ['M61.5 0H100V40H61.5Z', `M50 0H55V${gapY}H50Z`],
        dk: ['M0 29.5H100V40H0Z'],
      },
    ];
  },
  B: () => {
    const mitre = [[50, 15], [61, 24], [65.5, 35.5], [60, 47.5], [40, 47.5], [34.5, 35.5], [39, 24]];
    return [
      ...PLINTH,
      flare(52.5, 8.5, 18),
      collar(46, 53.5, 15.5),
      {
        d: P(mitre),
        hi: [P([[50, 15], [39, 24], [34.5, 35.5], [40, 47.5], [45, 47.5], [43.5, 30]])],
        sh: [P([[50, 15], [61, 24], [65.5, 35.5], [60, 47.5], [54.5, 47.5], [56.5, 30]])],
        dk: [P([[65.5, 35.5], [60, 47.5], [40, 47.5], [34.5, 35.5], [50, 41.5]])],
      },
      { d: P(ngon(50, 11, 5, 4, -Math.PI / 2)), hi: ['M0 0H50V11H0Z'], sh: ['M50 11H100V30H50Z'] },
    ];
  },
  N: () => {
    // Mane: tufts along an arched crest. Each lock is two planes, the upper
    // one lit, the lower one in shadow, meeting at a point on the mane's spine.
    const locks = [
      // [notch before, tip, spine point]
      [[49, 12.5], [59, 8], [56, 17]],
      [[61, 15.5], [71, 17.5], [63.5, 25.5]],
      [[70, 26], [78.5, 33], [69, 36]],
      [[74.5, 40], [79, 50.5], [70.5, 49]],
      [[74.5, 54.5], [76.5, 65], [69, 62]],
    ];
    const outer = locks.flatMap(([n, t]) => [n, t]);
    const mane = P([...outer, [71, 72.5], [62.5, 72.5], [64.5, 60], [63.5, 46], [60, 32], [54, 21.5], [49, 17]]);
    const next = (i) => (i + 1 < locks.length ? locks[i + 1][0] : [71, 72.5]);
    return [
      ...PLINTH,
      {
        // neck and chest, the arched crest mostly under the mane
        d: 'M29.5 72.5C24 66 26 59.5 35 56L44 53L47 16Q58 10 67 18Q77 31 75.5 49Q74.5 62 71 72.5Z',
        hi: [P([[0, 40], [38, 56], [31, 62], [32.5, 73], [0, 73]])],
        sh: [P([[52, 20], [56, 73], [100, 73], [100, 0]])],
        dk: [P([[24, 60], [37, 60.5], [44, 55], [51.5, 45], [54, 55], [45, 62.5], [36, 65.5], [27, 66]])],
      },
      {
        d: mane,
        sh: ['M0 0H100V100H0Z'],
        hi: locks.map(([n, t, c]) => P([n, t, c])),
        dk: locks.map(([, t, c], i) => P([t, next(i), c])),
      },
      { d: 'M51 17L56 6.5L59.5 16.5Z', sh: ['M0 0H100V100H0Z'] },
      {
        // head: brow, nose bridge, rounded muzzle, chin, jaw and cheek
        d: 'M52 15L44.5 17Q38 20.5 32.5 27L19.5 41Q13.5 47 14.5 52Q15.5 57.5 21.5 59L28 60.5Q37.5 61.5 44 55.5Q51 49 51.5 41Q52 28 52 15Z',
        hi: [P([[53, 14], [44.5, 17], [32.5, 27], [19.5, 41], [14, 50], [21, 48], [29.5, 38.5], [38, 30], [46.5, 25], [53, 23]])],
        sh: [P([[54, 20], [47.5, 32], [46, 44], [38, 62], [60, 62], [60, 20]])],
        dk: [P([[13, 54], [21.5, 59], [28, 60.5], [37.5, 61.5], [44, 55.5], [34, 56.5], [25, 56]])],
      },
      {
        d: 'M43 18.5Q43.5 11.5 47 5Q52 11 52.5 17.5Z',
        hi: [P([[40, 0], [47, 5], [47.5, 19], [40, 19]])],
        sh: [P([[49, 8], [54, 8], [54, 19], [48.5, 19]])],
      },
    ];
  },
  Q: () => {
    const tips = [[25.5, 19], [37.5, 13], [50, 8.5], [62.5, 13], [74.5, 19]];
    const crown = 'M36.5 44L25.5 19L39.5 31.5L37.5 13L48 29.5L50 8.5L52 29.5L62.5 13L60.5 31.5L74.5 19L63.5 44Z';
    return [
      ...PLINTH,
      flare(50, 9.5, 18.5),
      {
        d: crown,
        hi: ['M0 0H43V60H0Z'],
        sh: ['M57 0H100V60H57Z'],
        dk: ['M0 38.5H100V60H0Z'],
      },
      collar(43, 51, 17),
      ...tips.map(([x, y]) => ({ d: P(ngon(x, y, 4.4, 8, Math.PI / 8)), hi: [`M0 0H${x}V${y}H0Z`], sh: [`M${x} ${y}H100V100H${x}Z`] })),
    ];
  },
  K: () => {
    const cup = 'M37 44L27.5 29L36 24L46 26.5H54L64 24L72.5 29L63 44Z';
    return [
      ...PLINTH,
      flare(50, 9.5, 18.5),
      {
        d: cup,
        hi: [P([[0, 0], [44, 0], [44, 26], [41, 60], [0, 60]]), 'M0 0H100V30H0Z'],
        sh: [P([[56, 0], [100, 0], [100, 60], [59, 60], [56, 26]])],
        dk: ['M0 39H100V60H0Z'],
      },
      collar(43, 51, 16.5),
      {
        d: 'M46 26.5V15.5H40V8H46V2.5H54V8H60V15.5H54V26.5Z',
        hi: ['M0 0H50V8H0Z', 'M0 0H46V30H0Z'],
        sh: ['M54 8H100V30H54Z', 'M50 15.5H100V30H50Z'],
      },
    ];
  },
};

// Detail strokes drawn over the parts (inner lines, eyes, slits).
const DETAILS = {
  B: (c) => `<path d="M57 25L46.5 36.5" stroke="${c}" stroke-width="3" stroke-linecap="round"/>`,
  N: (c, line, color) =>
    // eye (almond, with a catchlight on white and a pupil on black), open nostril, mouth
    `<path d="M31.5 34Q36 28.5 42 29.5Q38.5 35.5 31.5 34Z" fill="${c}" stroke="${c}" stroke-width="1" stroke-linejoin="round"/>` +
    (color === 'w' ? `<circle cx="37.6" cy="31.3" r="1.1" fill="#fffaf0"/>` : `<circle cx="37.3" cy="31.8" r="1.6" fill="${line}"/>`) +
    `<path d="M16.8 45.6Q20.5 42.6 22.8 46Q22.2 49.6 18.4 49Z" fill="${c}" stroke="${c}" stroke-width="1" stroke-linejoin="round"/>` +
    `<path d="M15.6 54.2Q20 54.4 24 56.6" fill="none" stroke="${c}" stroke-width="2" stroke-linecap="round"/>`,
  R: (c) => `<path d="M36.5 41.5H63.5" stroke="${c}" stroke-width="1.6" opacity=".55"/>`,
};

function svg(color, kind) {
  const pal = PALETTES[color];
  const id = `chss-${color}${kind}`;
  const parts = PIECES[kind]();
  const [s0, s1, s2] = pal.stops;
  const defs = [
    `<linearGradient id="${id}-g" gradientUnits="userSpaceOnUse" x1="28" y1="8" x2="74" y2="92">` +
      `<stop offset="0" stop-color="${s0}"/><stop offset=".5" stop-color="${s1}"/><stop offset="1" stop-color="${s2}"/></linearGradient>`,
  ];
  const body = [];
  parts.forEach((part, i) => {
    const pid = `${id}-${i}`;
    defs.push(`<path id="${pid}" d="${part.d}"/><clipPath id="${pid}c"><use href="#${pid}"/></clipPath>`);
    const facets = [];
    for (const k of ['hi', 'sh', 'dk']) {
      if (!part[k] || !part[k].length) continue;
      const [fill, op] = pal[k];
      facets.push(`<path d="${part[k].join('')}" fill="${fill}" opacity="${op}"/>`);
    }
    body.push(
      `<use href="#${pid}" fill="url(#${id}-g)"/>` +
        (facets.length ? `<g clip-path="url(#${pid}c)" stroke="none">${facets.join('')}</g>` : '') +
        `<use href="#${pid}" fill="none" stroke="${pal.line}"/>`,
    );
  });
  const detail = DETAILS[kind] ? DETAILS[kind](pal.detail, pal.line, color) : '';
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">` +
    `<defs>${defs.join('')}</defs>` +
    `<g stroke-width="${STROKE}" stroke-linejoin="round">${body.join('')}</g>${detail}</svg>\n`
  );
}

function svgFlat(color, kind) {
  const pal = FLAT[color];
  const parts = PIECES[kind]().map((part) => `<path d="${part.d}"/>`);
  const detail = DETAILS[kind] ? DETAILS[kind](pal.detail, pal.line, color) : '';
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">` +
    `<g fill="${pal.fill}" stroke="${pal.line}" stroke-width="${STROKE}" stroke-linejoin="round">${parts.join('')}</g>${detail}</svg>\n`
  );
}

function svgOutline(color, kind) {
  const pal = OUTLINE[color];
  const parts = PIECES[kind]();
  const head =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">` +
    `<g fill="${pal.fill}" stroke="${pal.line}" stroke-width="${STROKE_BOLD}" stroke-linejoin="round">`;
  const detail = DETAILS[kind] ? DETAILS[kind](pal.detail, pal.line, color) : '';
  if (!pal.inner) return head + parts.map((part) => `<path d="${part.d}"/>`).join('') + `</g>${detail}</svg>\n`;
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
  return head.replace('<g ', `<defs>${defs.join('')}</defs><g `) + body.join('') + `</g>${detail}</svg>\n`;
}

const STYLES = [
  ['chss', svg],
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
