// Plays one move against Stockfish (God) and one against a Maia bot (Human)
// in a running CHSS, and saves a screenshot after each.
//
//   node scripts/e2e-app.mjs --url http://localhost:4173/ [--out dir] [--maia-site dir]
//       desktop Chromium; fails if the page requests anything outside --url,
//       except that with --maia-site requests to the live site's maia3/ and
//       ort/ are answered from that local folder (a lite build, offline)
//   node scripts/e2e-app.mjs --android io.github.ruskicoder.chss [--out dir]
//       the app's WebView on a device or emulator over adb (a debuggable build);
//       also checks, in portrait and landscape, that nothing the user can tap
//       lies under the status bar, the navigation bar or a display cutout, and
//       taps the mute button on the screen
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
let device;
let context;
let siteOpen = true;
let screenshot;
let close;
const outside = [];
const logs = [];

const t0 = Date.now();
const at = () => `${((Date.now() - t0) / 1000).toFixed(1)} s`;

let lastPid = -1;

/** Android: (re)starts the app and attaches to its WebView page. */
async function attachApp() {
  await device.shell(`am force-stop ${args.android}`);
  await device.shell(`monkey -p ${args.android} -c android.intent.category.LAUNCHER 1`);
  // After a restart, wait for the new process's WebView, not the old one's.
  let webview = await device.webView({ pkg: args.android }, { timeout: 120_000 });
  for (let i = 0; i < 60 && webview.pid() === lastPid; i++) {
    await new Promise((r) => setTimeout(r, 1000));
    webview = await device.webView({ pkg: args.android }, { timeout: 120_000 });
  }
  lastPid = webview.pid();
  console.log(`  (WebView process ${webview.pid()}, ${at()})`);
  webview.on('close', () => console.log(`  (WebView process ${webview.pid()} closed, ${at()})`));
  page = await webview.page();
  page.on('console', (m) => logs.push(`[${m.type()}] ${m.text()}`));
  page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));
}

if (args.android) {
  [device] = await _android.devices();
  if (!device) throw new Error('no Android device found over adb');
  console.log(`device ${device.model()} ${device.serial()}`);
  await attachApp();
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

if (!args.android) page.on('console', (m) => logs.push(`[${m.type()}] ${m.text()}`));
page.on('response', (r) => {
  if (r.status() >= 400) logs.push(`[http ${r.status()}] ${r.url()}`);
});
if (!args.android) page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));
page.on('crash', () => logs.push(`[crash] the page crashed, ${at()}`));
const step = (what) => console.log(`- ${what}`);

/**
 * Android, after a failure: whether the device still answers adb, and whether
 * the app's process is still there. A locator that times out because the
 * emulator went away says so here, not only "Timeout 30000ms exceeded".
 */
async function deviceCheck() {
  const { execFile } = await import('node:child_process');
  const adb = (cmd, ms = 10_000) =>
    new Promise((resolve) =>
      execFile('adb', ['-s', device.serial(), ...cmd], { timeout: ms }, (err, out) =>
        resolve(err ? { ok: false, text: err.killed ? `no answer in ${ms / 1000} s` : String(err.message).split('\n')[0] } : { ok: true, text: String(out).trim() }),
      ),
    );
  const state = await adb(['get-state']);
  if (!state.ok || state.text !== 'device') {
    return `the emulator stopped answering adb (get-state: ${state.text}): the device went away, not the app`;
  }
  const pid = await adb(['shell', 'pidof', args.android]);
  const app = pid.ok && pid.text ? `the app runs as process ${pid.text}${lastPid > 0 ? ` (its WebView was process ${lastPid})` : ''}` : 'the app process is gone';
  const crash = await adb(['logcat', '-d', '-b', 'crash', '-t', '20']);
  const crashes = crash.ok ? crash.text.split('\n').filter((l) => l && !l.startsWith('-----')) : [];
  return `the device answers adb; ${app}${crashes.length ? `; crash log:\n  ${crashes.join('\n  ')}` : '; the crash log is empty'}`;
}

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

// ── Android: system bars ────────────────────────────────────────────────────

const text = (b) => (Buffer.isBuffer(b) ? b.toString('utf8') : String(b));

/**
 * The visible status bar, navigation bar and display cutout rectangles on the
 * screen, in pixels, from the display's InsetsStateController in dumpsys.
 */
async function systemBars() {
  const dump = text(await device.shell('dumpsys window displays'));
  const lines = dump.split('\n');
  const start = lines.findIndex((l) => /InsetsStateController/.test(l));
  const block = [];
  for (const l of lines.slice(start + 1)) {
    if (block.length && /^\s{0,4}\S/.test(l)) break;
    block.push(l);
  }
  const types = {
    statusBars: 'status bar', ITYPE_STATUS_BAR: 'status bar',
    navigationBars: 'navigation bar', ITYPE_NAVIGATION_BAR: 'navigation bar',
    displayCutout: 'display cutout',
    ITYPE_LEFT_DISPLAY_CUTOUT: 'display cutout', ITYPE_TOP_DISPLAY_CUTOUT: 'display cutout',
    ITYPE_RIGHT_DISPLAY_CUTOUT: 'display cutout', ITYPE_BOTTOM_DISPLAY_CUTOUT: 'display cutout',
  };
  const bars = [];
  const seen = new Set();
  for (const l of start >= 0 ? block : lines) {
    const m = l.match(/InsetsSource\b.*?type=(\w+).*?frame=\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\].*?visible=(true|false)/);
    if (!m || !types[m[1]] || m[6] !== 'true') continue;
    const [x1, y1, x2, y2] = m.slice(2, 6).map(Number);
    if (x2 <= x1 || y2 <= y1) continue;
    const key = `${types[m[1]]} ${x1},${y1},${x2},${y2}`;
    if (seen.has(key)) continue;
    seen.add(key);
    bars.push({ name: types[m[1]], x1, y1, x2, y2 });
  }
  return bars;
}

/** The WebView's rectangle on the screen, in pixels (uiautomator). */
async function webViewOnScreen() {
  // uiautomator waits for the UI to be idle and gives up while the engine's
  // analysis keeps updating the page on a busy emulator: a few tries.
  let b = null;
  let said = '';
  for (let i = 0; i < 6 && !b; i++) {
    if (i) await page.waitForTimeout(3000);
    said = text(await device.shell('rm -f /sdcard/chss-ui.xml; uiautomator dump /sdcard/chss-ui.xml 2>&1; cat /sdcard/chss-ui.xml'));
    const node = said.match(/<node [^>]*class="android\.webkit\.WebView"[^>]*>/)?.[0];
    b = node?.match(/bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/) ?? null;
    // A loaded emulator can show a system "isn't responding" dialog (often for the launcher) over the app: wait it out.
    const anr = said.match(/text="([^"]*isn't responding[^"]*)"/)?.[1];
    if (!b && anr) {
      const wait = said.match(/<node [^>]*text="Wait"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/);
      console.log(`  (a system dialog covers the app: "${anr}"; ${wait ? 'tapping Wait' : 'no Wait button'})`);
      if (wait) await device.shell(`input tap ${(+wait[1] + +wait[3]) >> 1} ${(+wait[2] + +wait[4]) >> 1}`);
    }
  }
  if (!b) throw new Error(`the WebView is not in the uiautomator dump (${said.slice(0, 200).trim()})`);
  const [x1, y1, x2, y2] = b.slice(1).map(Number);
  return { x1, y1, x2, y2 };
}

const fmt = (r) => `[${r.x1},${r.y1}][${r.x2},${r.y2}]`;
const overlaps = (a, b) => a.x1 < b.x2 && b.x1 < a.x2 && a.y1 < b.y2 && b.y1 < a.y2;

/** Checks the layout against the system bars in the current orientation and taps the mute button. */
async function checkSystemBars(label, shot) {
  await page.waitForTimeout(2500);
  const bars = await systemBars();
  const wv = await webViewOnScreen();
  const { dpr, items, ua } = await page.evaluate(() => {
    const vis = (el) => {
      const r = el.getBoundingClientRect();
      if (r.width < 1 || r.height < 1) return null;
      if (el.closest('[hidden], [inert]')) return null;
      const st = getComputedStyle(el);
      if (st.visibility === 'hidden' || st.display === 'none' || Number(st.opacity) === 0) return null;
      if (r.bottom <= 0 || r.right <= 0 || r.top >= innerHeight || r.left >= innerWidth) return null;
      return r;
    };
    const items = [];
    const name = (el) => el.id ? `#${el.id}` : `${el.tagName.toLowerCase()}${el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\s+/).join('.') : ''}${el.textContent ? ` "${el.textContent.trim().slice(0, 20)}"` : ''}`;
    for (const el of document.querySelectorAll('.topbar, .tabs, button, [role="tab"], input, select, a[href], cg-board')) {
      const r = vis(el);
      // Only the part inside the page's viewport can be on the screen.
      if (r) items.push({ name: name(el), left: Math.max(0, r.left), top: Math.max(0, r.top), right: Math.min(innerWidth, r.right), bottom: Math.min(innerHeight, r.bottom) });
    }
    return { dpr: devicePixelRatio, items, ua: navigator.userAgent };
  });
  const chrome = ua.match(/Chrome\/([\d.]+)/)?.[1];
  console.log(`\n${label}: WebView ${chrome}, devicePixelRatio ${dpr}`);
  console.log(`  system bars: ${bars.map((b) => `${b.name} ${fmt(b)}`).join(', ') || 'none found'}`);
  console.log(`  WebView on screen: ${fmt(wv)}`);
  // On the screen, clipped to the WebView: the page draws nothing outside it (innerWidth and
  // innerHeight are whole CSS pixels, so a full-width bar can end a pixel past the WebView).
  const toScreen = (i) => ({
    x1: Math.max(wv.x1, wv.x1 + i.left * dpr),
    y1: Math.max(wv.y1, wv.y1 + i.top * dpr),
    x2: Math.min(wv.x2, wv.x1 + i.right * dpr),
    y2: Math.min(wv.y2, wv.y1 + i.bottom * dpr),
  });
  let ok = true;
  if (!bars.some((b) => b.name === 'status bar')) {
    ok = false;
    console.log('  FAIL: no status bar found in dumpsys');
  }
  const status = bars.find((b) => b.name === 'status bar' && b.y1 === 0);
  const topbar = items.find((i) => i.name.startsWith('div.topbar') || i.name.startsWith('header.topbar'));
  if (status && topbar) {
    const top = Math.round(toScreen(topbar).y1);
    const good = top >= status.y2;
    ok &&= good;
    console.log(`  ${good ? 'ok  ' : 'FAIL'} top bar starts at y=${top} px on the screen; the status bar ends at y=${status.y2} px`);
  } else if (!topbar) {
    ok = false;
    console.log('  FAIL: no .topbar found');
  }
  let under = 0;
  for (const i of items) {
    const r = toScreen(i);
    for (const b of bars) {
      if (!overlaps(r, b)) continue;
      under++;
      ok = false;
      console.log(`  FAIL ${i.name} at ${fmt({ x1: Math.round(r.x1), y1: Math.round(r.y1), x2: Math.round(r.x2), y2: Math.round(r.y2) })} is under the ${b.name} ${fmt(b)}`);
    }
  }
  const viewport = await page.evaluate(() => document.querySelector('meta[name=viewport]')?.content);
  const inset = await page.evaluate(() => {
    const d = document.createElement('div');
    d.style.cssText = 'position:fixed;top:0;padding-top:env(safe-area-inset-top);padding-bottom:env(safe-area-inset-bottom)';
    document.body.append(d);
    const st = getComputedStyle(d);
    const r = `top ${st.paddingTop}, bottom ${st.paddingBottom}`;
    d.remove();
    return r;
  });
  console.log(`  viewport meta: ${viewport}; env(safe-area-inset-*) in the page: ${inset}`);
  if (!under) console.log(`  ok   none of ${items.length} visible controls and bars of the page is under a system bar or cutout`);
  const wvUnder = bars.filter((b) => overlaps(wv, b));
  console.log(`  ${wvUnder.length ? 'note' : 'ok  '} WebView overlaps ${wvUnder.length ? wvUnder.map((b) => b.name).join(', ') : 'no system bar'}`);

  // Tap the mute button where it is on the screen, twice, and see it change each time.
  for (let n = 0; n < 2; n++) {
    const mute = items.find((i) => i.name === '#muteBtn');
    if (!mute) {
      ok = false;
      console.log('  FAIL: no visible mute button');
      break;
    }
    const r = toScreen(mute);
    const before = await page.getAttribute('#muteBtn', 'aria-pressed');
    const x = Math.round((r.x1 + r.x2) / 2);
    const y = Math.round((r.y1 + r.y2) / 2);
    await device.shell(`input tap ${x} ${y}`);
    await page.waitForTimeout(700);
    const after = await page.getAttribute('#muteBtn', 'aria-pressed');
    const good = before !== after;
    ok &&= good;
    console.log(`  ${good ? 'ok  ' : 'FAIL'} tapped the mute button at (${x}, ${y}) on the screen: aria-pressed ${before} -> ${after}`);
  }
  await screenshot(shot);
  if (!ok) failed = true;
  return ok;
}

async function rotate(landscape) {
  await device.shell('settings put system accelerometer_rotation 0');
  await device.shell(`settings put system user_rotation ${landscape ? 1 : 0}`);
  await page.waitForFunction((l) => (innerWidth > innerHeight) === l, landscape, { timeout: 20_000 });
}

let failed = false;
try {
  await page.waitForSelector('#history', { timeout: 60_000 });
  await page.waitForTimeout(1000);
  await watchMaiaBox();

  if (args.android) {
    // Let Stockfish start before uiautomator and the screen taps load the (slow) emulator.
    await page.waitForTimeout(8000);
    await rotate(false);
    await checkSystemBars('System bars, portrait', '0-portrait.png');
  }

  await newGame('god');
  try {
    await playE4AndWait('Stockfish (God)', 60_000);
  } catch (error) {
    // The app gives Stockfish 5 s to start; a loaded emulator can miss that. Say so and try once more.
    if (!logs.some((l) => /no uciok/.test(l))) throw error;
    console.log('Stockfish did not start within the app\'s 5 s (slow emulator): starting the app again and trying once more');
    if (args.android) await attachApp();
    else await page.reload();
    await page.waitForSelector('#history', { timeout: 60_000 });
    await page.waitForTimeout(8000);
    await watchMaiaBox();
    await newGame('god');
    await playE4AndWait('Stockfish (God), second try', 60_000);
  }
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

  if (args.android) {
    await rotate(true);
    await checkSystemBars('System bars, landscape', '3-landscape.png');
    await rotate(false);
  }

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
  if (args.android) console.log(`device: ${await deviceCheck().catch((e) => `no check (${e.message.split('\n')[0]})`)}`);
  console.log(`last console lines:\n  ${logs.slice(-30).join('\n  ')}`);
  await screenshot('error.png').catch(() => undefined);
}

if (!args.android) {
  console.log(`requests outside ${args.url}: ${outside.length ? outside.join(', ') : 'none'}`);
  const unexpected = outside.filter((u) => !(args['maia-site'] && u.startsWith(LIVE_SITE)));
  if (unexpected.length) failed = true;
}
if (page && !page.isClosed()) {
  const bad = await page
    .evaluate(() => performance.getEntriesByType('resource').filter((e) => e.responseStatus >= 400).map((e) => `${e.responseStatus} ${e.name}`))
    .catch(() => []);
  if (bad.length) console.log(`failed resources: ${bad.join(', ')}`);
}
const errors = logs.filter((l) => /^\[(error|http|pageerror|crash)/.test(l));
if (errors.length) console.log(`console errors:\n  ${errors.join('\n  ')}`);
await close();
console.log(failed ? 'e2e: FAILED' : 'e2e: passed');
process.exit(failed ? 1 : 0);
