// Makes the Android app's launcher and splash icons from public/icon-512.png
// and public/favicon.svg, into android/app/src/main/res/. The results are
// committed; run again after changing either picture: npm run android:icons
//
//   mipmap-*/ic_launcher.png             icon-512.png (launchers without adaptive icons)
//   mipmap-*/ic_launcher_round.png       the adaptive icon below, in a circle
//   mipmap-*/ic_launcher_foreground.png  the pawn of favicon.svg, inside the 66 dp safe zone
//   mipmap-*/ic_launcher_board.png       the board of favicon.svg, full bleed
//   drawable-*/splash_icon.png           favicon.svg in the splash screen's 288 dp icon,
//                                        inside its 192 dp visible circle

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const res = join(root, 'android', 'app', 'src', 'main', 'res');
const DENSITIES = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };

const favicon = readFileSync(join(root, 'public', 'favicon.svg'), 'utf8');
const pawn = favicon.match(/<g fill="#262421"[\s\S]*?<\/g>/)[0];
const light = '#ebecd0';
const green = '#779556';

// The board of favicon.svg without its rounded corners, filling the 108 dp layer.
const boardSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256">
  <rect width="256" height="256" fill="${green}"/>
  <rect width="128" height="128" fill="${light}"/>
  <rect x="128" y="128" width="128" height="128" fill="${light}"/>
</svg>`;

// The pawn spans y 11..217 and x 51..205 of the favicon's 256 units. In the
// 108 dp layer it is 50 dp tall, centred: its base corners stay inside the
// 66 dp safe circle.
const unitsPerDp = 206 / 50;
const span = 108 * unitsPerDp;
const pawnSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="${128 - span / 2} ${114 - span / 2} ${span} ${span}">${pawn}</svg>`;

const png = (svg, px) => sharp(Buffer.from(svg), { density: 72 * (px / 256) * 4 }).resize(px, px).png({ compressionLevel: 9 }).toBuffer();

function write(dir, name, buf) {
  mkdirSync(join(res, dir), { recursive: true });
  writeFileSync(join(res, dir, name), buf);
  console.log(`res/${dir}/${name}`);
}

for (const [d, scale] of Object.entries(DENSITIES)) {
  const legacy = Math.round(48 * scale);
  const layer = Math.round(108 * scale);
  write(`mipmap-${d}`, 'ic_launcher.png', await sharp(join(root, 'public', 'icon-512.png')).resize(legacy, legacy).png({ compressionLevel: 9 }).toBuffer());

  const board = await png(boardSvg, layer);
  const fg = await png(pawnSvg, layer);
  write(`mipmap-${d}`, 'ic_launcher_board.png', board);
  write(`mipmap-${d}`, 'ic_launcher_foreground.png', fg);

  // Round legacy icon: the middle 72 of the 108 dp layers, in a circle.
  const full = await sharp(board).composite([{ input: fg }]).png().toBuffer();
  const inner = Math.round(72 * scale);
  const cut = Math.round(18 * scale);
  const circle = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${inner}" height="${inner}"><circle cx="${inner / 2}" cy="${inner / 2}" r="${inner / 2}"/></svg>`);
  const middle = await sharp(full).extract({ left: cut, top: cut, width: inner, height: inner }).png().toBuffer();
  // (sharp resizes before it composites, hence two steps)
  const masked = await sharp(middle).composite([{ input: circle, blend: 'dest-in' }]).png().toBuffer();
  const round = await sharp(masked)
    .resize(legacy, legacy)
    .png({ compressionLevel: 9 })
    .toBuffer();
  write(`mipmap-${d}`, 'ic_launcher_round.png', round);

  // Splash: the whole favicon, 128 dp wide, in the middle of 288 dp.
  const splash = Math.round(288 * scale);
  const icon = Math.round(128 * scale);
  const iconPng = await png(favicon, icon);
  const off = Math.round((splash - icon) / 2);
  write(
    `drawable-${d}`,
    'splash_icon.png',
    await sharp({ create: { width: splash, height: splash, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
      .composite([{ input: iconPng, left: off, top: off }])
      .png({ compressionLevel: 9 })
      .toBuffer(),
  );
}
