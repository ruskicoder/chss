// bots/bots.json: the config loader, its error messages, the generated picture sizes and the placeholder.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { afterAll, describe, expect, it } from 'vitest';
import { BotConfigError, checkBots, contrastRatio, parseBots, PANEL_BG } from '../scripts/bots-config.mts';
import { parseRepertoire } from '../scripts/bot-repertoire.mts';
import { AVATAR_SIZES, avatarWebp, botsPlugin, loadBotFiles, loadBots, VIRTUAL_ID } from '../scripts/vite-bots-plugin.mts';
import { avatarView, creditsLine, imageHtml, initialOf, placeholderHtml } from '../src/persona/avatar';
import { DEFAULT_PERSONA_ID, PERSONAS } from '../src/persona/personas';
import type { Persona } from '../src/persona/types';
import { castPersona } from './fixtures/cast';
import { minimalLines } from './fixtures/lines';

const ROOT = join(__dirname, '..');
const BOTS_DIR = join(ROOT, 'bots');

const entry = (over: Record<string, unknown> = {}) => ({
  id: 'chess',
  name: 'chess',
  title: 'Every game is an execution.',
  bio: 'A ruthless, unblinking bot.',
  style: 'human',
  rating: 1800,
  color: '#a9c23f',
  avatar: '',
  credits: '',
  ...over,
});

/** The problems listed for invalid data, or [] when it is valid. */
function problems(data: unknown, opts: Parameters<typeof checkBots>[1] = {}): string[] {
  try {
    checkBots(data, opts);
    return [];
  } catch (e) {
    expect(e).toBeInstanceOf(BotConfigError);
    return (e as BotConfigError).problems;
  }
}

// Rules that hold whatever bots are in bots/: none of these tests names a bot or pins its content.
describe('bots/bots.json, the real file', () => {
  const bots = loadBots(BOTS_DIR);

  it('loads and validates, with every lines file and repertoire, and has at least one bot', () => {
    expect(() => loadBotFiles(BOTS_DIR)).not.toThrow();
    expect(bots.length).toBeGreaterThanOrEqual(1);
  });

  it('gives the app its bots in file order', () => {
    expect(bots.map((b) => b.id)).toEqual(PERSONAS.map((p) => p.id));
    for (const [i, b] of bots.entries()) {
      const p = PERSONAS[i];
      expect([p.name, p.title, p.bio, p.style, p.rating, p.color, p.credits]).toEqual([b.name, b.title, b.bio, b.style, b.rating, b.color, b.credits]);
    }
  });

  it('makes the first entry the default opponent', () => {
    const raw = JSON.parse(readFileSync(join(BOTS_DIR, 'bots.json'), 'utf8')) as { id: string }[];
    expect(DEFAULT_PERSONA_ID).toBe(raw[0].id);
    expect(PERSONAS[0].id).toBe(raw[0].id);
  });

  it('has a different id for every bot', () => {
    expect(new Set(bots.map((b) => b.id)).size).toBe(bots.length);
  });

  it('has a lines file for every id', () => {
    for (const b of bots) expect(existsSync(join(BOTS_DIR, 'lines', `${b.id}.txt`)), b.id).toBe(true);
  });

  it('has every repertoire file it names, and each one parses', () => {
    const { profiles } = loadBotFiles(BOTS_DIR);
    for (const [i, b] of bots.entries()) {
      if (!b.repertoire) {
        expect(profiles[i].repertoire, b.id).toEqual([]);
        continue;
      }
      const file = join(BOTS_DIR, 'repertoire', b.repertoire);
      expect(existsSync(file), file).toBe(true);
      const parsed = parseRepertoire(readFileSync(file, 'utf8'), `bots/repertoire/${b.repertoire}`);
      expect(profiles[i].repertoire, b.id).toEqual(parsed);
    }
  });
});

describe('bots.json validation', () => {
  it('accepts a minimal valid list and fills the optional fields', () => {
    const [b] = checkBots([{ ...entry(), credits: undefined }]);
    expect(b).toEqual({
      ...entry(),
      avatarEvil: '',
      credits: '',
      talkEvery: 3,
      moods: null,
      fullStrengthAfterBlunder: false,
      forcing: null,
      repertoire: '',
      info: '',
      tag: '',
      extraLines: { mateAt: 10, winningAt: 30 },
    });
  });

  it('names the entry and field of a missing field', () => {
    const { title: _t, ...noTitle } = entry();
    expect(problems([noTitle])).toEqual(['entry 1 ("chess"), field "title": missing. Every bot needs this field.']);
    const { id: _i, ...noId } = entry();
    expect(problems([entry({ id: 'flick' }), noId])[0]).toBe('entry 2, field "id": missing. Every bot needs this field.');
  });

  it('rejects an unknown style', () => {
    expect(problems([entry({ style: 'blitz' })])).toEqual([
      'entry 1 ("chess"), field "style": must be one of "human", "balanced", "speed", "god", got "blitz".',
    ]);
  });

  it('rejects a rating outside 600 to 2600, a fraction or a quoted number', () => {
    for (const r of [599, 2601, 3200, 1500.5, '1500']) {
      expect(problems([entry({ rating: r })])).toEqual([
        `entry 1 ("chess"), field "rating": must be a whole number from 600 to 2600 (no quotes), got ${JSON.stringify(r)}.`,
      ]);
    }
    expect(problems([entry({ rating: 600 }), entry({ id: 'flick', rating: 2600 })])).toEqual([]);
  });

  it('rejects a badly written colour and one too dark to read', () => {
    for (const c of ['red', '#abc', 'a9c23f', '#a9c23g', 123]) {
      expect(problems([entry({ color: c })])[0]).toMatch(/^entry 1 \("chess"\), field "color": must be a colour written as # and six hex digits/);
    }
    expect(problems([entry({ color: '#202020' })])[0]).toMatch(/field "color": "#202020" is too dark to read on the app's dark panels \(contrast 1\.\d\d:1, needs 4\.5:1\)/);
    expect(checkBots([entry({ color: '#A9C23F' })])[0].color).toBe('#a9c23f');
  });

  it('rejects a duplicate id', () => {
    expect(problems([entry(), entry({ name: 'Other' })])).toEqual(['entry 2 ("chess"), field "id": "chess" is already used by entry 1. Every id must be different.']);
  });

  it('rejects an id with no lines file, naming the file to add', () => {
    expect(problems([entry({ id: 'chess-2' })], { linesExist: (id) => id === 'chess' })).toEqual([
      'entry 1 ("chess-2"): its lines file bots/lines/chess-2.txt is missing. Every bot needs one: copy another bot\'s file to bots/lines/chess-2.txt and change the phrases. (If you renamed the id, rename the lines file too; players\' saved choices use the old id.)',
    ]);
    expect(problems([entry({ id: 'any-new-bot' })], { linesExist: () => true })).toEqual([]);
  });

  it('rejects a picture file that is not there, in a folder, or of another type', () => {
    const exists = (f: string) => f === 'chess.png';
    expect(problems([entry({ avatar: 'chess.png' })], { avatarExists: exists })).toEqual([]);
    expect(problems([entry({ avatar: 'Chess.png' })], { avatarExists: exists })).toEqual([
      'entry 1 ("chess"), field "avatar": file not found: bots/avatars/Chess.png. Check the spelling and the upper and lower case letters.',
    ]);
    expect(problems([entry({ avatar: '../chess.png' })])[0]).toMatch(/field "avatar": "..\/chess.png" must be just the file name inside bots\/avatars\//);
    expect(problems([entry({ avatar: 'chess.gif' })])[0]).toMatch(/field "avatar": "chess.gif" must be a PNG, JPG or WebP file/);
    expect(problems([entry({ avatarEvil: 'evil.webp', moods: true })], { avatarExists: () => false })[0]).toMatch(/field "avatarEvil": file not found: bots\/avatars\/evil.webp/);
  });

  it('allows avatarEvil only on a bot with moods', () => {
    expect(problems([entry({ id: 'flick', avatarEvil: '' })])).toEqual([
      'entry 1 ("flick"), field "avatarEvil": only a bot with moods has an evil mood. Add "moods" to this bot, or remove this field.',
    ]);
    expect(problems([entry({ id: 'flick', avatarEvil: '', moods: true })])).toEqual([]);
  });

  it('rejects unknown fields (for example a misspelt one), wrong types and empty text', () => {
    expect(problems([entry({ colour: '#a9c23f' })])[0]).toMatch(/^entry 1 \("chess"\), field "colour": unknown field\. Allowed fields: id, name, title, bio, style, rating, color, avatar, avatarEvil, credits, talk, moods, fullStrengthAfterBlunder, forcing, repertoire, info, tag, extraLines\.$/);
    expect(problems([entry({ name: '  ' })])).toEqual(['entry 1 ("chess"), field "name": must not be empty.']);
    expect(problems([entry({ name: 42 })])).toEqual(['entry 1 ("chess"), field "name": must be text in quotes, got 42.']);
    expect(problems([entry({ id: 'Chess Bot' })])[0]).toMatch(/field "id": "Chess Bot" must use only lower-case letters/);
  });

  it('lists every problem at once, in a plain message', () => {
    try {
      parseBots(JSON.stringify([entry({ rating: 9000 }), entry({ id: 'flick', style: 'fast' })]));
      expect.unreachable();
    } catch (e) {
      expect((e as Error).message).toBe(
        'bots/bots.json has 2 problems. Fix them and build again:\n' +
          '  - entry 1 ("chess"), field "rating": must be a whole number from 600 to 2600 (no quotes), got 9000.\n' +
          '  - entry 2 ("flick"), field "style": must be one of "human", "balanced", "speed", "god", got "fast".',
      );
    }
  });

  it('explains broken JSON, a non-list and an empty list', () => {
    expect(() => parseBots('[{ "id": "chess", }]')).toThrow(/bots\/bots.json has a problem\. Fix it and build again:\n {2}- it is not valid JSON/);
    expect(problems({ bots: [] })).toEqual(['it must be a list of bots: start with [ and end with ].']);
    expect(problems([])).toEqual(['the list is empty: at least one bot is needed (the first one is the default).']);
  });

  it('every accent colour is readable on the panels, and dark text is readable on it', () => {
    for (const p of PERSONAS) {
      expect(contrastRatio(p.color, PANEL_BG)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(p.color, '#161512')).toBeGreaterThanOrEqual(4.5); // placeholder initial
    }
  });
});

describe('placeholder and picture markup', () => {
  const img = { src: '/chss/assets/bots/x-128-ab.webp', srcset: '/chss/assets/bots/x-64-cd.webp 64w, /chss/assets/bots/x-128-ab.webp 128w' };
  const evil = { src: '/chss/assets/bots/x-evil-128-ef.webp', srcset: '/chss/assets/bots/x-evil-128-ef.webp 128w' };
  // A fixture bot (test/fixtures/cast), named "Gambit Ghost": its placeholder is "G".
  const bot = (over: Partial<Persona> = {}): Persona => ({ ...castPersona('gambit-ghost'), avatar: null, avatarEvil: null, credits: '', ...over });

  it('shows the initial, upper case and escaped, with no illustration', () => {
    expect(initialOf('chess')).toBe('C');
    expect(initialOf('  émile')).toBe('É');
    expect(initialOf('')).toBe('?');
    expect(placeholderHtml({ name: 'Old Bertram' })).toBe('<span class="pc-ph">O</span>');
    expect(placeholderHtml({ name: '<b>' })).toBe('<span class="pc-ph">&lt;</span>');
    expect(placeholderHtml({ name: 'x' })).not.toMatch(/<svg|<img/);
  });

  it('uses the picture in every generated size when there is one', () => {
    expect(imageHtml(img)).toBe(`<img class="pc-av-img" src="${img.src}" srcset="${img.srcset}" sizes="44px" alt="" draggable="false">`);
    expect(avatarView(bot({ avatar: img })).html).toBe(imageHtml(img));
  });

  it('evil: the evil picture if given, else the calm picture or placeholder with the red tint', () => {
    expect(avatarView(bot({ avatar: img, avatarEvil: evil }), 'evil')).toEqual({ html: imageHtml(evil), tint: false });
    expect(avatarView(bot({ avatar: img, avatarEvil: evil }), 'uneasy')).toEqual({ html: imageHtml(img), tint: false });
    expect(avatarView(bot({ avatar: img }), 'evil')).toEqual({ html: imageHtml(img), tint: true });
    expect(avatarView(bot(), 'evil')).toEqual({ html: '<span class="pc-ph">G</span>', tint: true });
    expect(avatarView(bot(), 'calm')).toEqual({ html: '<span class="pc-ph">G</span>', tint: false });
  });

  it('credits line lists only bots with credits', () => {
    expect(creditsLine([bot(), bot({ name: 'Flick' })])).toBe('');
    expect(creditsLine([bot({ credits: 'A. Artist' }), bot({ name: 'Flick' }), bot({ name: 'Pat', credits: ' B. Painter ' })])).toBe(
      'Bot pictures: Gambit Ghost by A. Artist; Pat by B. Painter.',
    );
  });
});

describe('picture sizes made by the build', () => {
  const tmp = mkdtempSync(join(tmpdir(), 'chss-bots-'));
  afterAll(() => rmSync(tmp, { recursive: true, force: true }));

  /** A 300x200 picture: left third red, middle third green, right third blue. */
  const stripes = () =>
    sharp({ create: { width: 300, height: 200, channels: 3, background: '#00ff00' } })
      .composite([
        { input: { create: { width: 100, height: 200, channels: 3, background: '#ff0000' } }, left: 0, top: 0 },
        { input: { create: { width: 100, height: 200, channels: 3, background: '#0000ff' } }, left: 200, top: 0 },
      ])
      .png()
      .toBuffer();

  it('crops the centre square and makes a square WebP at each size', async () => {
    const src = await stripes();
    for (const size of AVATAR_SIZES) {
      const out = await avatarWebp(src, size);
      const meta = await sharp(out).metadata();
      expect([meta.format, meta.width, meta.height]).toEqual(['webp', size, size]);
      // The 200x200 centre crop keeps 50 px of red at the left edge, and green in the middle.
      const { data } = await sharp(out).raw().toBuffer({ resolveWithObject: true });
      const px = (x: number, y: number) => Array.from(data.subarray((y * size + x) * 3, (y * size + x) * 3 + 3));
      const [r, g] = px(Math.floor(size / 2), Math.floor(size / 2));
      expect(g).toBeGreaterThan(200);
      expect(r).toBeLessThan(60);
      expect(px(1, Math.floor(size / 2))[0]).toBeGreaterThan(200);
    }
  });

  it('emits every size for each picture, under assets/bots/, and leaves the original out', async () => {
    const dir = join(tmp, 'bots');
    mkdirSync(join(dir, 'avatars'), { recursive: true });
    writeFileSync(join(dir, 'avatars', 'calm.png'), await stripes());
    writeFileSync(join(dir, 'avatars', 'evil.jpg'), await sharp(await stripes()).jpeg().toBuffer());
    writeFileSync(join(dir, 'bots.json'), JSON.stringify([entry({ avatar: 'calm.png', avatarEvil: 'evil.jpg', moods: true }), entry({ id: 'flick', name: 'Flick' })]));
    mkdirSync(join(dir, 'lines'));
    writeFileSync(join(dir, 'lines', 'chess.txt'), minimalLines(true));
    writeFileSync(join(dir, 'lines', 'flick.txt'), minimalLines(false));
    const plugin = botsPlugin();
    (plugin.configResolved as (c: unknown) => void)({ root: tmp, base: '/chss/', command: 'build' });
    const emitted: { fileName: string; source: Buffer }[] = [];
    const ctx = { addWatchFile() {}, emitFile: (f: { fileName: string; source: Buffer }) => emitted.push(f), warn() {}, error: (m: string) => { throw new Error(m); } };
    const resolved = (plugin.resolveId as (id: string) => string)(VIRTUAL_ID);
    const code = (await (plugin.load as (this: unknown, id: string) => Promise<string>).call(ctx, resolved)) as string;

    expect(emitted.map((f) => f.fileName.replace(/-[0-9a-f]{10}\.webp$/, ''))).toEqual([
      'assets/bots/chess-64', 'assets/bots/chess-128', 'assets/bots/chess-256',
      'assets/bots/chess-evil-64', 'assets/bots/chess-evil-128', 'assets/bots/chess-evil-256',
    ]);
    for (const f of emitted) expect(f.fileName).not.toMatch(/calm|evil\.jpg|\.png/);
    const bots = JSON.parse(code.slice(code.indexOf('export default ') + 15, code.indexOf(';\nexport const profiles')));
    expect(bots[0].avatar.src).toBe('/chss/' + emitted[1].fileName);
    expect(bots[0].avatar.srcset).toBe(emitted.slice(0, 3).map((f, i) => `/chss/${f.fileName} ${AVATAR_SIZES[i]}w`).join(', '));
    expect(bots[0].avatarEvil.src).toBe('/chss/' + emitted[4].fileName);
    expect(bots[1].avatar).toBeNull();
    expect(bots[1].avatarEvil).toBeNull();
  });

  it('stops the build with the plain message when bots.json is invalid', async () => {
    const dir = join(tmp, 'bad', 'bots');
    mkdirSync(join(dir, 'avatars'), { recursive: true });
    writeFileSync(join(dir, 'bots.json'), JSON.stringify([entry({ avatar: 'missing.png' })]));
    const plugin = botsPlugin();
    (plugin.configResolved as (c: unknown) => void)({ root: join(tmp, 'bad'), base: '/chss/', command: 'build' });
    const ctx = { addWatchFile() {}, emitFile() {}, warn() {}, error: (m: string) => { throw new Error(m); } };
    await expect((plugin.load as (this: unknown, id: string) => Promise<string>).call(ctx, '\0' + VIRTUAL_ID)).rejects.toThrow(
      'entry 1 ("chess"), field "avatar": file not found: bots/avatars/missing.png.',
    );
  });
});
