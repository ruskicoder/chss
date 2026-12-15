// Plays one move against Stockfish (God) and one against a Maia bot (Human)
// in a running CHSS, and saves a screenshot after each.
//
//   node scripts/e2e-app.mjs --url http://localhost:4173/ [--out dir] [--maia-site dir]
//       desktop Chromium; fails if the page requests anything outside --url,
//       except that with --maia-site requests to the live site's maia3/ and
//       ort/ are answered from that local folder (a lite build, offline)
//   node scripts/e2e-app.mjs --android io.github.ruskicoder.chss [--out dir]
//       the app's WebView on a device or emulator over adb (a debuggable build)
//
// Needs the playwright package (not a dependency of CHSS: install it with
// `npm install --no-save playwright` where it is not already available).

import { mkdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { parseArgs } from 'node:util';

const { values: args } = parseArgs({
  options: {
    url: { type: 'string' },
    android: { type: 'string' },
    out: { type: 'string', default: 'e2e-out' },
    'maia-site': { type: 'string' },
  },
});
mkdirSync(args.out, { recursive: true });

// require() also finds a playwright installed globally (NODE_PATH).
const { chromium, _android } = createRequire(import.meta.url)('playwright');
const LIVE_SITE = 'https://ruskicoder.github.io/chss/';

let page;
let context;
let siteOpen = true;
let screenshot;
let close;
const outside = [];
const logs = [];

if (args.android) {
  const [device] = await _android.devices();
  if (!device) throw new Error('no Android device found over adb');
  console.log(`device ${device.model()} ${device.serial()}`);
  await device.shell(`am force-stop ${args.android}`);
  await device.shell(`monkey -p ${args.android} -c android.intent.category.LAUNCHER 1`);
  const webview = await device.webView({ pkg: args.android }, { timeout: 120_000 });
  page = await webview.page();
  screenshot = async (name) => {
    const png = await device.screenshot();
    const { writeFileSync } = await import('node:fs');
    writeFileSync(join(args.out, name), png);
  };
  close = () => device.close();
} else {
  const origin = new URL(args.url).origin;
  const browser = await chromium.launch();
  context = await browser.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 1 });
  if (args['maia-site']) {
    await context.route(`${LIVE_SITE}**`, (route) => {
      const path = new URL(route.request().url()).pathname.replace('/chss/', '');
      if (!siteOpen || !/^(maia3|ort)\//.test(path)) return route.abort();
      const type = path.endsWith('.wasm') ? 'application/wasm' : path.endsWith('.onnx') ? 'application/octet-stream' : 'text/javascript';
      return route.fulfill({
        status: 200,
        headers: { 'Content-Type': type, 'Access-Control-Allow-Origin': '*' },
        body: readFileSync(join(args['maia-site'], path)),
      });
    });
  }
  context.on('request', (req) => {
    const u = req.url();
    if (!u.startsWith(origin) && !u.startsWith('blob:') && !u.startsWith('data:')) outside.push(u);
  });
  page = await context.newPage();
  await page.goto(args.url);
  screenshot = (name) => page.screenshot({ path: join(args.out, name) });
  close = () => browser.close();
}

page.on('console', (m) => logs.push(`[${m.type()}] ${m.text()}`));
page.on('response', (r) => {
  if (r.status() >= 400) logs.push(`[http ${r.status()}] ${r.url()}`);
});
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));
page.on('crash', () => logs.push('[crash] the page crashed'));
const step = (what) => console.log(`- ${what}`);

// Every text the human model box shows, to see whether a download was shown.
async function watchMaiaBox() {
  await page.waitForSelector('#maiaMsg', { state: 'attached', timeout: 60_000 });
  await page.evaluate(() => {
    const w = window;
    w.__maiaTexts = [];
    const el = document.getElementById('maiaMsg');
    new MutationObserver(() => {
      const t = el.textContent.replace(/\d+%/, '…%');
      if (t && w.__maiaTexts.at(-1) !== t) w.__maiaTexts.push(t);
    }).observe(el, { childList: true, characterData: true, subtree: true });
  });
}
const maiaTexts = () => page.evaluate(() => window.__maiaTexts);

const moves = () => page.locator('#history button.mv').allTextContents();

/** Clicks a square of the board (White at the bottom). */
async function clickSquare(sq) {
  const box = await page.locator('cg-board').boundingBox();
  const file = sq.charCodeAt(0) - 97;
  const rank = Number(sq[1]);
  await page.mouse.click(box.x + ((file + 0.5) / 8) * box.width, box.y + ((8 - rank + 0.5) / 8) * box.height);
}

async function playE4AndWait(label, timeout) {
  await clickSquare('e2');
  await clickSquare('e4');
  const t0 = Date.now();
  await page.waitForFunction(() => document.querySelectorAll('#history button.mv').length >= 2, null, { timeout });
  const m = await moves();
  console.log(`${label}: 1.${m[0]} ${m[1]}  (bot replied after ${((Date.now() - t0) / 1000).toFixed(1)} s)`);
  return m;
}

/** In the phone layouts the Play panel is a drawer opened from the Play tab. */
async function withPlayPanel(fn) {
  const opened = !(await page.locator('[data-style="god"]').first().isVisible());
  if (opened) {
    await page.locator('#tab-play').click();
    await page.locator('[data-style="god"]').first().waitFor({ state: 'visible' });
  }
  await fn();
  if (opened) {
    await page.locator('#tab-play').click();
    await page.waitForTimeout(500);
  }
}

async function newGame(style) {
  await withPlayPanel(async () => {
    await page.locator('[data-mode="bot"]').first().click();
    // The Stockfish bot has no opening repertoire: its first move comes from the style's engine.
    await page.locator('#botPicker button[data-id="stockfish"]').first().click();
    await page.locator('[data-color="white"]').first().click();
    await page.locator(`[data-style="${style}"]`).first().click();
  });
  await page.locator('#newGame').click();
  await page.waitForFunction(() => document.querySelectorAll('#history button.mv').length === 0, null, { timeout: 10_000 });
  await page.waitForTimeout(500);
}

let failed = false;
try {
  await page.waitForSelector('#history', { timeout: 60_000 });
  await page.waitForTimeout(1000);
  await watchMaiaBox();

  await newGame('god');
  await playE4AndWait('Stockfish (God)', 60_000);
  await screenshot('1-stockfish.png');

  step('new game against the Human style (Maia)');
  await newGame('human');
  step('playing 1.e4');
  const maiaMoves = await playE4AndWait('Maia (Human)', 300_000);
  const maiaBox = (await page.locator('#maiaBox').isVisible()) ? await page.locator('#maiaMsg').textContent() : '';
  if (maiaBox) console.log(`Maia box: ${maiaBox}`);
  const ready = logs.find((l) => /Maia ready/.test(l));
  console.log(ready ? ready : 'no "Maia ready" in the console');
  if (!ready || /not available|Stockfish/.test(maiaBox ?? '')) {
    failed = true;
    console.log('FAIL: the Human bot did not play with Maia');
  }
  if (maiaMoves.length < 2) failed = true;
  console.log(`human model box showed: ${JSON.stringify(await maiaTexts())}`);
  await screenshot('2-maia.png');

  if (args['maia-site']) {
    // Saved in IndexedDB: a reload with the site unreachable still plays Maia.
    siteOpen = false;
    const before = outside.length;
    logs.length = 0;
    await page.reload();
    await page.waitForSelector('#history', { timeout: 60_000 });
    await watchMaiaBox();
    await newGame('human');
    await playE4AndWait('Maia again, site unreachable', 120_000);
    const again = logs.find((l) => /Maia ready/.test(l));
    console.log(again ? `from IndexedDB: ${again}` : 'FAIL: Maia did not start from IndexedDB');
    console.log(`human model box showed: ${JSON.stringify(await maiaTexts())}`);
    console.log(`requests to the site after the reload: ${outside.length - before}`);
    if (!again || outside.length !== before) failed = true;
  }
} catch (error) {
  failed = true;
  console.log(`FAIL: ${error.message.split('\n')[0]}`);
  const state = await page
    .evaluate(() => ({
      url: location.href,
      ready: document.readyState,
      boards: document.querySelectorAll('cg-board').length,
      drawerOpen: document.getElementById('drawer')?.classList.contains('open'),
      maia: document.getElementById('maiaMsg')?.textContent,
      moves: document.querySelectorAll('#history button.mv').length,
    }))
    .catch((e) => `page not reachable: ${e.message.split('\n')[0]}`);
  console.log('page state:', JSON.stringify(state));
  console.log(`last console lines:\n  ${logs.slice(-30).join('\n  ')}`);
  await screenshot('error.png').catch(() => undefined);
}

if (!args.android) {
  console.log(`requests outside ${args.url}: ${outside.length ? outside.join(', ') : 'none'}`);
  const unexpected = outside.filter((u) => !(args['maia-site'] && u.startsWith(LIVE_SITE)));
  if (unexpected.length) failed = true;
}
const errors = logs.filter((l) => /^\[(error|http|pageerror|crash)/.test(l));
if (errors.length) console.log(`console errors:\n  ${errors.join('\n  ')}`);
await close();
console.log(failed ? 'e2e: FAILED' : 'e2e: passed');
process.exit(failed ? 1 : 0);
