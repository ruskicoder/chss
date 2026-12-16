// Times the bot's replies late in a game: from the moment the player's move
// lands to the moment the bot's move lands, for 4 moves in each of 5 endgame
// and late-middlegame positions (20 replies), against Stockfish (God style,
// a 1.5 s search) with move labels on, so the coach's label searches run
// while the bot thinks.
//
//   node scripts/bot-timing.mjs --android io.github.ruskicoder.chss --label new --out timing/new.json
//   node scripts/bot-timing.mjs --url http://localhost:4173/chss/ --label new --out timing/new.json
//       plays the 20 moves (the player's moves are picked from the legal
//       moves with a fixed seed) and writes every reply time
//   node scripts/bot-timing.mjs --report timing/old.json timing/new.json --md timing/timing.md [--check]
//       the table, old against new, with every reply, the change per reply and
//       the slowest reply (also printed at the end of each run); with --check it fails when a reply of
//       the new run took longer than the bot's budget (1.5 s) plus 2 s, or
//       when the new run has fewer than 20 replies
//
// Needs the playwright and chess.js packages (NODE_PATH works).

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

/** The bot's time budget (God: `go movetime 1500`) and what a reply may take beyond it. */
const BUDGET_MS = 1500;
const SLACK_MS = 2000;
/** A reply that has not come after this long counts as stuck. */
const STUCK_MS = 30_000;
const MOVES_PER_POSITION = 4;

export const POSITIONS = [
  { name: 'Rook endgame', fen: '8/5pk1/6p1/p6p/P6P/6P1/2R2PK1/1r6 w - - 0 40' },
  { name: 'Opposite bishops', fen: '8/3k4/2p1b3/1p1p1p2/1P1P1P2/2P1B3/4K3/8 w - - 0 45' },
  { name: 'Knight against bishop', fen: '6k1/5ppp/4p3/3n4/3P4/2B2P2/5KPP/8 w - - 0 35' },
  { name: 'Queens and rooks', fen: '2r3k1/pp3ppp/4p3/3q4/3P4/P3Q3/1P3PPP/2R3K1 w - - 0 25' },
  { name: 'Minor pieces and rooks', fen: 'r4rk1/1p3ppp/p1n1b3/3p4/3P4/2N1BN2/PP3PPP/R4RK1 w - - 0 18' },
];

const require = createRequire(import.meta.url);

// ── Report ──────────────────────────────────────────────────────────────────

const fmt = (ms) => (ms == null ? '–' : ms >= STUCK_MS ? `> ${STUCK_MS / 1000} s (stuck)` : `${(ms / 1000).toFixed(2)} s`);

function stats(replies) {
  const ms = replies.map((r) => r.ms).sort((a, b) => a - b);
  if (!ms.length) return null;
  const q = (p) => ms[Math.min(ms.length - 1, Math.floor(p * ms.length))];
  const slowest = replies.reduce((a, r) => (r.ms > a.ms ? r : a));
  return {
    n: ms.length,
    mean: ms.reduce((a, b) => a + b, 0) / ms.length,
    median: q(0.5),
    p90: q(0.9),
    max: ms.at(-1),
    slowest,
    over: ms.filter((m) => m > BUDGET_MS + SLACK_MS).length,
    stuck: replies.filter((r) => r.stuck).length,
  };
}

/** A reply as "Rook endgame, move 3 (Kf3 … Rb4)". */
const where = (r) => `${r.position}, move ${r.move}${r.user ? ` (${r.user} … ${r.bot ?? 'no reply'})` : ''}`;

/** The lines a run ends with: every reply's time, then mean, median, 90th percentile and the slowest reply. */
function summaryLines(label, replies) {
  const s = stats(replies);
  if (!s) return [`${label}: no replies`];
  return [
    `${label}: reply times: ${replies.map((r) => fmt(r.ms).replace(' s', '')).join(', ')} s`,
    `${label}: ${s.n} replies; mean ${fmt(s.mean)}, median ${fmt(s.median)}, 90th percentile ${fmt(s.p90)}; slowest ${fmt(s.max)}, ${where(s.slowest)}; over ${(BUDGET_MS + SLACK_MS) / 1000} s: ${s.over}; stuck: ${s.stuck}`,
  ];
}

function report(files) {
  const runs = files.map((f) => {
    try {
      return JSON.parse(readFileSync(f, 'utf8'));
    } catch (e) {
      return { label: f, error: String(e.message ?? e), replies: [] };
    }
  });
  const md = [];
  const cols = runs.map((r) => r.label + (r.head ? ` (${r.head})` : ''));
  md.push(`Time from the bot's turn to the bot's move (Stockfish, God style, a ${BUDGET_MS / 1000} s search; move labels on). The limit is ${(BUDGET_MS + SLACK_MS) / 1000} s.`);
  md.push('');
  for (const r of runs) if (r.error) md.push(`- ${r.label}: no result (${r.error})`);
  for (const r of runs) if (r.device) md.push(`- ${r.label}: ${r.device}`);
  md.push('');
  // Old against new: the last column is the change from the first run to the last.
  const diff = runs.length === 2;
  const change = (a, b) => (a == null || b == null ? '–' : `${b - a >= 0 ? '+' : '−'}${(Math.abs(b - a) / 1000).toFixed(2)} s`);
  md.push(`| # | Position | ${cols.join(' | ')}${diff ? ' | change |' : ' |'}`);
  md.push(`|---|---|${cols.map(() => '---:').join('|')}${diff ? '|---:|' : '|'}`);
  const rows = Math.max(0, ...runs.map((r) => r.replies.length));
  for (let i = 0; i < rows; i++) {
    const any = runs.find((r) => r.replies[i])?.replies[i];
    const cells = runs.map((r) => fmt(r.replies[i]?.ms));
    if (diff) cells.push(change(runs[0].replies[i]?.ms, runs[1].replies[i]?.ms));
    md.push(`| ${i + 1} | ${any ? `${any.position}, move ${any.move}` : ''} | ${cells.join(' | ')} |`);
  }
  const st = runs.map((r) => stats(r.replies));
  const row = (name, f, d) => md.push(`| | **${name}** | ${st.map((s) => (s ? f(s) : '–')).join(' | ')}${diff ? ` | ${d && st[0] && st[1] ? change(d(st[0]), d(st[1])) : ''} |` : ' |'}`);
  row('mean', (s) => fmt(s.mean), (s) => s.mean);
  row('median', (s) => fmt(s.median), (s) => s.median);
  row('90th percentile', (s) => fmt(s.p90), (s) => s.p90);
  row('slowest', (s) => `${fmt(s.max)}: ${where(s.slowest)}`, (s) => s.max);
  row(`over ${(BUDGET_MS + SLACK_MS) / 1000} s`, (s) => `${s.over} of ${s.n}`);
  row('stuck', (s) => `${s.stuck}`);
  md.push('');
  for (const r of runs) for (const line of summaryLines(r.label + (r.head ? ` (${r.head})` : ''), r.replies)) md.push(`- ${line}`);
  const text = md.join('\n') + '\n';
  if (args.md) {
    mkdirSync(dirname(args.md), { recursive: true });
    writeFileSync(args.md, text);
  }
  console.log(text);
  if (args.check) {
    const last = runs.at(-1);
    const s = st.at(-1);
    const total = POSITIONS.length * MOVES_PER_POSITION;
    if (!s || s.n < total) {
      console.error(`bot timing: failed: ${last.label} has ${s?.n ?? 0} of ${total} replies`);
      process.exit(1);
    }
    if (s.over) {
      console.error(`bot timing: failed: ${s.over} ${last.label} replies took longer than ${(BUDGET_MS + SLACK_MS) / 1000} s (slowest ${fmt(s.max)})`);
      process.exit(1);
    }
    console.log(`bot timing: passed (slowest ${last.label} reply ${fmt(s.max)})`);
  }
}

if (args.report) {
  report(positionals);
  process.exit(0);
}

// ── Play ────────────────────────────────────────────────────────────────────

const { chromium, _android } = require('playwright');
const { Chess } = require('chess.js');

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

/** A small seeded random generator, so the player's moves are the same in every run. */
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

async function clickSquare(sq) {
  const box = await page.locator('cg-board').boundingBox();
  const file = sq.charCodeAt(0) - 97;
  const rank = Number(sq[1]);
  await page.mouse.click(box.x + ((file + 0.5) / 8) * box.width, box.y + ((8 - rank + 0.5) / 8) * box.height);
}

const historySans = () => page.locator('#history button.mv').allTextContents();

/**
 * The player White against Stockfish (God), labels on, commentary and sounds
 * off: set through the page's own controls, so the app is not reloaded (a
 * reload is not part of a game, and older builds lose their engine on one).
 */
async function configure() {
  await page.waitForSelector('#history', { timeout: 60_000 });
  await closeDrawer();
  await page.locator('#tab-play').click();
  await page.locator('[data-mode="bot"]').first().waitFor({ state: 'visible' });
  await page.locator('[data-mode="bot"]').first().click();
  await page.locator('#botPicker button[data-id="stockfish"]').first().click();
  await page.locator('[data-color="white"]').first().click();
  await page.locator('[data-style="god"]').first().click();
  await page.locator('#tab-settings').click();
  for (const [k, on] of [['labels', true], ['commentary', false], ['sound', false]]) {
    const b = page.locator(`[data-set="${k}"]`).first();
    await b.waitFor({ state: 'visible' });
    if (((await b.getAttribute('aria-checked')) === 'true') !== on) await b.click();
  }
  await page.locator('#tab-play').click();
  await closeDrawer();
}

/** In the phone layouts the panels are drawers over the board: closes the one that is open. */
async function closeDrawer() {
  for (let i = 0; i < 3; i++) {
    const open = await page.evaluate(() => document.getElementById('drawer')?.classList.contains('open') ?? false);
    if (!open) return;
    await page.locator('#tab-play').click();
    await sleep(500);
  }
}

/** Starts a game from a position with the Setup tab's FEN field. */
async function open(fen) {
  await page.locator('#tab-setup').click();
  await page.locator('#setupFen').fill(fen);
  await page.locator('#setupLoad').click();
  await page.locator('#setupDone').click();
  await closeDrawer();
  await page.waitForFunction(() => document.querySelectorAll('#history button.mv').length === 0 && !!document.querySelector('cg-board'), null, { timeout: 20_000 });
  // The live evaluation of the position runs a little, as in a game.
  await sleep(3000);
  await page.evaluate(() => {
    // The time each move appears in the move list.
    const w = window;
    w.__moveObserver?.disconnect();
    w.__moveTimes = {};
    const el = document.getElementById('history');
    const note = () => {
      const n = el.querySelectorAll('button.mv').length;
      if (!(n in w.__moveTimes)) w.__moveTimes[n] = performance.now();
    };
    note();
    w.__moveObserver = new MutationObserver(note);
    w.__moveObserver.observe(el, { childList: true, subtree: true, characterData: true });
  });
}

const replies = [];
let failed = false;
const head = process.env.CHSS_HEAD || '';
let deviceText = 'desktop Chromium';
try {
  if (args.android) {
    const model = (await device.shell('getprop ro.product.model')).toString().trim();
    const sdk = (await device.shell('getprop ro.build.version.sdk')).toString().trim();
    const cpus = (await device.shell('nproc')).toString().trim();
    deviceText = `${model}, API ${sdk}, ${cpus} cores`;
  }
  await configure();
  // The engines start before the first position.
  await sleep(5000);
  for (const [pi, pos] of POSITIONS.entries()) {
    const random = rng(1000 + pi);
    let played = 0;
    let attempt = 0;
    while (played < MOVES_PER_POSITION && attempt < 3) {
      attempt++;
      await open(pos.fen);
      const chess = new Chess(pos.fen);
      while (played < MOVES_PER_POSITION && !chess.isGameOver()) {
        const legal = chess.moves({ verbose: true }).filter((m) => !m.promotion);
        if (!legal.length) break;
        legal.sort((a, b) => (a.from + a.to < b.from + b.to ? -1 : 1));
        const mv = legal[Math.floor(random() * legal.length)];
        const n0 = (await historySans()).length;
        await clickSquare(mv.from);
        await clickSquare(mv.to);
        try {
          await page.waitForFunction((n) => document.querySelectorAll('#history button.mv').length > n, n0, { timeout: 5000 });
        } catch {
          if (!args.android) await page.screenshot({ path: (args.out ?? 'bot-timing.json').replace(/\.json$/, '') + '-error.png' });
          const state = await page.evaluate(() => ({ fen: document.getElementById('anFen')?.value, err: document.getElementById('setupErr')?.textContent, status: document.getElementById('status')?.textContent }));
          throw new Error(`${pos.name}: the move ${mv.san} did not register (${JSON.stringify(state)})`);
        }
        chess.move(mv);
        if (chess.isGameOver()) break;
        let stuck = false;
        try {
          await page.waitForFunction((n) => document.querySelectorAll('#history button.mv').length > n + 1, n0, { timeout: STUCK_MS });
        } catch {
          stuck = true;
        }
        const times = await page.evaluate(() => window.__moveTimes);
        const ms = stuck ? STUCK_MS : Math.round(times[n0 + 2] - times[n0 + 1]);
        played++;
        const sans = await historySans();
        const reply = sans[n0 + 1];
        replies.push({ position: pos.name, move: played, user: mv.san, bot: reply ?? null, ms, stuck });
        console.log(`${pos.name}, move ${played}: ${mv.san} … ${reply ?? '(no reply)'} after ${fmt(ms)}`);
        if (stuck) break;
        chess.move(reply);
        // The player answers soon after the bot, while the labels of the last moves still run.
        await sleep(300);
      }
    }
  }
} catch (e) {
  failed = true;
  console.error('bot timing: error:', e?.stack ?? e);
}
if (logs.length) console.log(logs.slice(-30).join('\n'));
if (args.out) {
  mkdirSync(dirname(args.out), { recursive: true });
  writeFileSync(args.out, JSON.stringify({ label: args.label, head, device: deviceText, replies }, null, 2));
}
await close();
for (const line of summaryLines(args.label + (head ? ` (${head})` : ''), replies)) console.log(line);
console.log(failed ? 'bot timing: failed' : `bot timing: ${replies.length} replies`);
process.exit(failed ? 1 : 0);
