// Measures how the page keeps up late in a long game:
//   steps   the time from a press of the back button to the next frame drawn,
//           for 100 steps back through a 120-ply game: held (the next press
//           comes as soon as the frame is drawn) and tapped (one press every
//           250 ms, so the work that starts after a step runs between presses)
//   frames  frame times for 10 s while the engine analyses the game's last
//           position, with the board in view and with the Analysis tab open
//
//   node scripts/lag-bench.mjs --android io.github.ruskicoder.chss --label new --out lag/new.json
//   node scripts/lag-bench.mjs --url http://localhost:4173/chss/ --label new --out lag/new.json
//   node scripts/lag-bench.mjs --report lag/old.json lag/new.json --md lag/lag.md [--check]
//       the table, old against new; with --check it fails when one step of
//       the new run took longer than 100 ms, or when the new run has no steps
//
// The game is typed in through the move field (Manual mode, labels on,
// commentary and sound off), as a player could; the page is not reloaded.
// The measurements start once the coach has labelled every move (at most
// LABEL_WAIT_S), as late in a game played move by move: its label searches
// go before the live analysis. Needs the playwright package (NODE_PATH works).

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname } from 'node:path';
import { parseArgs } from 'node:util';

const { values: args, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    url: { type: 'string' },
    android: { type: 'string' },
    label: { type: 'string', default: 'run' },
    out: { type: 'string' },
    report: { type: 'boolean', default: false },
    md: { type: 'string' },
    check: { type: 'boolean', default: false },
  },
});

/** One step may take this long at most. */
const STEP_LIMIT_MS = 100;
/** A frame slower than this counts as a dropped stretch. */
const SLOW_FRAME_MS = 50;
const STEPS = 100;
const TAP_MS = 250;
const FRAME_SECONDS = 10;
const LABEL_WAIT_S = 480;

/**
 * A fixed 120-ply game: Stockfish 19 lite against itself at depth 9, each move
 * picked at random among its three best lines within 0.35 pawns of the best.
 */
const GAME = (
  'd2d4 d7d5 e2e3 g8f6 g1f3 b7b6 b2b3 b8d7 f3e5 c7c5 c2c4 d8c7 e5f3 e7e6 b1d2 c8b7 c4d5 f6d5 c1b2 d5f6 ' +
  'f1e2 f8d6 a1c1 c7d8 e1g1 d6e7 a2a3 a7a5 e2b5 c5d4 d2c4 e8g8 f3d4 a8c8 f2f3 d7c5 e3e4 c5d7 d1d2 c8c7 ' +
  'f1d1 b7a8 b5a4 d8b8 d4b5 c7c5 b3b4 c5c6 b5d6 c6c7 g1h1 f8d8 d6b5 c7b7 e4e5 d7c5 d2d8 e7d8 b4c5 f6d5 ' +
  'c5c6 b7e7 c4d6 h7h6 b2a1 d5e3 d1d4 d8c7 d4d2 h6h5 a1d4 e3d5 d4f2 g7g5 a4b3 d5f4 a3a4 f4g6 f2d4 b8f8 ' +
  'd6e4 f8b8 e4d6 g5g4 c1c3 g4f3 b3c2 f3g2 d2g2 b8d8 c2e4 c7b8 d4e3 e7c7 e3g5 d8f8 g5f6 c7c8 g2g5 c8c6 ' +
  'e4c6 a8c6 c3c6 f8h6 g5g6 f7g6 c6c8 h6f8 c8f8 g8f8 h1g2 g6g5 f6g5 f8g7 g2h3 g7g6 g5h4 g6g7 h4f6 g7f8'
).split(' ');

const require = createRequire(import.meta.url);

// ── Report ──────────────────────────────────────────────────────────────────

const ms = (v) => (v == null ? '–' : `${v.toFixed(v < 10 ? 1 : 0)} ms`);

function dist(values) {
  const v = [...values].sort((a, b) => a - b);
  if (!v.length) return null;
  const q = (p) => v[Math.min(v.length - 1, Math.floor(p * v.length))];
  return { n: v.length, mean: v.reduce((a, b) => a + b, 0) / v.length, median: q(0.5), p90: q(0.9), max: v.at(-1) };
}

function report(files) {
  const runs = files.map((f) => {
    try {
      return JSON.parse(readFileSync(f, 'utf8'));
    } catch (e) {
      return { label: f, error: String(e.message ?? e) };
    }
  });
  const cols = runs.map((r) => r.label + (r.head ? ` (${r.head})` : ''));
  const md = [];
  md.push(`History steps: from a press of the back button to the next frame, ${STEPS} steps back from the end of a ${GAME.length}-ply game. Held: the next press comes as soon as the frame is drawn. Tapped: one press every ${TAP_MS} ms. The limit is ${STEP_LIMIT_MS} ms a step.`);
  md.push('');
  for (const r of runs) if (r.error) md.push(`- ${r.label}: no result (${r.error})`);
  for (const r of runs) if (r.device) md.push(`- ${r.label}: ${r.device}`);
  md.push('');
  md.push(`| | ${cols.join(' | ')} |`);
  md.push(`|---|${cols.map(() => '---:').join('|')}|`);
  md.push(`| moves labelled by the coach before the measurements | ${runs.map((r) => (r.labelled != null ? `${r.labelled} of ${GAME.length}, after ${Math.round(r.labelSeconds)} s` : '–')).join(' | ')} |`);
  md.push(`| time to type the ${GAME.length} moves | ${runs.map((r) => (r.typeSeconds != null ? `${r.typeSeconds.toFixed(1)} s` : '–')).join(' | ')} |`);
  for (const mode of ['held', 'tapped']) {
    const d = runs.map((r) => dist(r.steps?.[mode] ?? []));
    md.push(`| **${mode}**: steps | ${d.map((x) => (x ? x.n : '–')).join(' | ')} |`);
    for (const k of ['mean', 'median', 'p90', 'max']) {
      md.push(`| ${mode}: ${k === 'p90' ? '90th percentile' : k === 'max' ? 'slowest' : k} | ${d.map((x) => (x ? ms(x[k]) : '–')).join(' | ')} |`);
    }
    md.push(`| ${mode}: over ${STEP_LIMIT_MS} ms | ${runs.map((r) => (r.steps?.[mode] ? r.steps[mode].filter((t) => t > STEP_LIMIT_MS).length : '–')).join(' | ')} |`);
  }
  md.push('');
  md.push(`Frames while the engine analyses the last position of the game, ${FRAME_SECONDS} s each.`);
  md.push('');
  md.push(`| | ${cols.join(' | ')} |`);
  md.push(`|---|${cols.map(() => '---:').join('|')}|`);
  for (const view of ['board', 'analysis']) {
    const name = view === 'board' ? 'board in view' : 'Analysis tab open';
    const f = runs.map((r) => r.frames?.[view]);
    md.push(`| **${name}**: frames | ${f.map((x) => (x ? x.count : '–')).join(' | ')} |`);
    md.push(`| ${name}: frames over ${SLOW_FRAME_MS} ms | ${f.map((x) => (x ? x.slow : '–')).join(' | ')} |`);
    md.push(`| ${name}: 90th percentile frame | ${f.map((x) => (x ? ms(x.p90) : '–')).join(' | ')} |`);
    md.push(`| ${name}: slowest frame | ${f.map((x) => (x ? ms(x.max) : '–')).join(' | ')} |`);
    md.push(`| ${name}: engine updates drawn | ${f.map((x) => (x?.updates != null ? x.updates : '–')).join(' | ')} |`);
  }
  const text = md.join('\n') + '\n';
  if (args.md) {
    mkdirSync(dirname(args.md), { recursive: true });
    writeFileSync(args.md, text);
  }
  console.log(text);
  if (args.check) {
    const last = runs.at(-1);
    const all = [...(last.steps?.held ?? []), ...(last.steps?.tapped ?? [])];
    if (all.length < 2 * STEPS) {
      console.error(`history steps: failed: ${last.label} has ${all.length} of ${2 * STEPS} steps`);
      process.exit(1);
    }
    const slow = all.filter((t) => t > STEP_LIMIT_MS);
    if (slow.length) {
      console.error(`history steps: failed: ${slow.length} ${last.label} steps took longer than ${STEP_LIMIT_MS} ms (slowest ${ms(Math.max(...slow))})`);
      process.exit(1);
    }
    console.log(`history steps: passed (slowest ${last.label} step ${ms(Math.max(...all))})`);
  }
}

if (args.report) {
  report(positionals);
  process.exit(0);
}

// ── Measure ─────────────────────────────────────────────────────────────────

const { chromium, _android } = require('playwright');

let page;
let device;
let close;

if (args.android) {
  [device] = await _android.devices();
  if (!device) throw new Error('no Android device found over adb');
  await device.shell('settings put system accelerometer_rotation 0');
  await device.shell('settings put system user_rotation 0');
  await device.shell(`am force-stop ${args.android}`);
  await device.shell(`monkey -p ${args.android} -c android.intent.category.LAUNCHER 1`);
  const webview = await device.webView({ pkg: args.android }, { timeout: 120_000 });
  page = await webview.page();
  close = () => device.close();
} else {
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 412, height: 915 } });
  page = await context.newPage();
  await page.goto(args.url);
  close = () => browser.close();
}
const logs = [];
page.on('console', (m) => {
  if (m.type() === 'error' || m.type() === 'warning') logs.push(`[${m.type()}] ${m.text()}`);
});

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** In the phone layouts the panels are drawers over the board: closes the one that is open. */
async function closeDrawer() {
  for (let i = 0; i < 3; i++) {
    const open = await page.evaluate(() => document.getElementById('drawer')?.classList.contains('open') ?? false);
    if (!open) return;
    await page.locator('#tab-play').click();
    await sleep(500);
  }
}

/** Manual mode, labels on, commentary and sound off: set through the page's own controls. */
async function configure() {
  await page.waitForSelector('#history', { timeout: 60_000 });
  await closeDrawer();
  await page.locator('#tab-play').click();
  await page.locator('[data-mode="manual"]').first().waitFor({ state: 'visible' });
  await page.locator('[data-mode="manual"]').first().click();
  await page.locator('#tab-settings').click();
  for (const [k, on] of [['labels', true], ['commentary', false], ['sound', false]]) {
    const b = page.locator(`[data-set="${k}"]`).first();
    await b.waitFor({ state: 'visible' });
    if (((await b.getAttribute('aria-checked')) === 'true') !== on) await b.click();
  }
  await page.locator('#tab-play').click();
  await closeDrawer();
}

/** Types the game into the move field, one move at a time. */
async function typeGame() {
  // A new game in Manual mode from the start position.
  await page.locator('#tab-setup').click();
  await page.locator('#setupFen').fill('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1');
  await page.locator('#setupLoad').click();
  await page.locator('#setupDone').click();
  await closeDrawer();
  const played = await page.evaluate(async (moves) => {
    const form = document.getElementById('typeMoveForm');
    const input = document.getElementById('typeMove');
    for (const m of moves) {
      input.value = m;
      form.requestSubmit();
      // A frame between moves, as between a player's moves.
      await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
    }
    return document.querySelectorAll('#history button.mv').length;
  }, GAME);
  if (played !== GAME.length) throw new Error(`typed ${GAME.length} moves, the move list has ${played}`);
}

/** Waits until every move has a final label; returns how many have one. */
async function waitForLabels() {
  const count = () => page.evaluate(() => document.querySelectorAll('#history button.mv .mv-badge:not(.prov)').length);
  const end = Date.now() + LABEL_WAIT_S * 1000;
  let n = await count();
  while (n < GAME.length && Date.now() < end) {
    await sleep(2000);
    n = await count();
  }
  return n;
}

/** Presses the back button `n` times; returns each press's time to the next frame. */
function steps(n, gapMs) {
  return page.evaluate(
    async ({ n, gapMs }) => {
      const back = document.getElementById('navPrev');
      const frame = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
      const out = [];
      for (let i = 0; i < n; i++) {
        const t0 = performance.now();
        back.click();
        await frame();
        out.push(performance.now() - t0);
        if (gapMs) await new Promise((r) => setTimeout(r, Math.max(0, gapMs - (performance.now() - t0))));
      }
      return out;
    },
    { n, gapMs },
  );
}

/** Frame times for `seconds`, and how many times the eval bar's text changed meanwhile. */
function frames(seconds) {
  return page.evaluate(async (seconds) => {
    const txt = document.querySelector('#evalbar .ev-txt');
    let updates = 0;
    const obs = txt ? new MutationObserver(() => updates++) : null;
    obs?.observe(document.getElementById('anLines'), { childList: true, subtree: true });
    obs?.observe(txt, { childList: true, characterData: true, subtree: true });
    const times = [];
    await new Promise((resolve) => {
      const end = performance.now() + seconds * 1000;
      const tick = (t) => {
        times.push(t);
        if (t < end) requestAnimationFrame(tick);
        else resolve();
      };
      requestAnimationFrame(tick);
    });
    obs?.disconnect();
    const d = [];
    for (let i = 1; i < times.length; i++) d.push(times[i] - times[i - 1]);
    d.sort((a, b) => a - b);
    return {
      count: times.length,
      slow: d.filter((x) => x > 50).length,
      p90: d[Math.floor(0.9 * d.length)] ?? 0,
      max: d.at(-1) ?? 0,
      updates,
    };
  }, seconds);
}

const result = { label: args.label, head: process.env.CHSS_HEAD || '', device: 'desktop Chromium', steps: {}, frames: {} };
let failed = false;
try {
  if (args.android) {
    const model = (await device.shell('getprop ro.product.model')).toString().trim();
    const sdk = (await device.shell('getprop ro.build.version.sdk')).toString().trim();
    const cpus = (await device.shell('nproc')).toString().trim();
    result.device = `${model}, API ${sdk}, ${cpus} cores`;
  }
  await configure();
  // The engines start before the game.
  await sleep(5000);
  const t0 = Date.now();
  await typeGame();
  result.typeSeconds = (Date.now() - t0) / 1000;
  console.log(`typed ${GAME.length} moves in ${result.typeSeconds.toFixed(1)} s`);
  const t1 = Date.now();
  result.labelled = await waitForLabels();
  result.labelSeconds = (Date.now() - t1) / 1000;
  console.log(`${result.labelled} of ${GAME.length} moves labelled after ${result.labelSeconds.toFixed(0)} s`);
  // The analysis of the last position runs a little, as in a game.
  await sleep(3000);

  result.steps.held = await steps(STEPS, 0);
  console.log(`held: ${STEPS} steps, slowest ${ms(Math.max(...result.steps.held))}`);
  await page.locator('#navLast').click();
  await sleep(2000);
  result.steps.tapped = await steps(STEPS, TAP_MS);
  console.log(`tapped: ${STEPS} steps, slowest ${ms(Math.max(...result.steps.tapped))}`);

  await page.locator('#navLast').click();
  await sleep(2000);
  result.frames.board = await frames(FRAME_SECONDS);
  console.log(`board: ${JSON.stringify(result.frames.board)}`);
  await page.locator('#tab-analysis').click();
  await sleep(1000);
  result.frames.analysis = await frames(FRAME_SECONDS);
  console.log(`analysis tab: ${JSON.stringify(result.frames.analysis)}`);
  await page.locator('#tab-play').click();
  await closeDrawer();
} catch (e) {
  failed = true;
  result.error = String(e?.message ?? e);
  console.error('lag bench: error:', e?.stack ?? e);
}
if (logs.length) console.log(logs.slice(-30).join('\n'));
if (args.out) {
  mkdirSync(dirname(args.out), { recursive: true });
  writeFileSync(args.out, JSON.stringify(result, null, 2));
}
await close();
console.log(failed ? 'lag bench: failed' : 'lag bench: done');
process.exit(failed ? 1 : 0);
