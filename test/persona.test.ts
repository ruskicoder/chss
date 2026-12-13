import { describe, expect, it } from 'vitest';
import { CHESS_CALM_SVG, CHESS_EVIL_SVG, chessAvatar, chessMood } from '../src/persona/chessChar';
import { createCommentator as createWithMood, fillLine, isMandatory, route } from '../src/persona/commentator';
import { personaModule } from '../src/persona/index';
import { CHESS_EVIL_LINES, LINES, MOOD_LINES, PLACEHOLDERS, type MoodBank, type PhraseBank } from '../src/persona/lines';
import { DEFAULT_PERSONA_ID, ratingLabel } from '../src/persona/personas';
import type { CommentEvent, CommentEventKind, MoveQuality, Persona } from '../src/persona/types';

const { personas, createCommentator } = personaModule;
const QUALITIES: MoveQuality[] = ['book', 'brilliant', 'great', 'best', 'excellent', 'good', 'inaccuracy', 'mistake', 'blunder', 'miss'];
const KINDS: CommentEventKind[] = ['game-start', 'move', 'capture', 'check', 'castle', 'promotion', 'eval-swing', 'game-end', 'undo', 'idle'];
const full = { san: 'Nf3', opening: 'Italian Game', reason: 'checkmate', winBefore: 50, winAfter: 55 };

/** Every template string in a bank, with its path. */
function allLines(b: PhraseBank | MoodBank, prefix = ''): [string, string][] {
  const out: [string, string][] = [];
  for (const [k, v] of Object.entries(b)) {
    if (Array.isArray(v)) for (const s of v) out.push([`${prefix}${k}`, s]);
    else if (v && typeof v === 'object') out.push(...allLines(v as PhraseBank, `${prefix}${k}.`));
  }
  return out;
}

const luminance = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string) => {
  const [x, y] = [luminance(a), luminance(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
};

/** A seeded stream of varied events, as a game would send them. */
function randomEvents(n: number, seed: number): CommentEvent[] {
  let s = seed;
  const r = () => ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648);
  const pick = <T,>(a: T[]) => a[Math.floor(r() * a.length)];
  const evs: CommentEvent[] = [];
  for (let i = 0; i < n; i++) {
    const kind = pick(KINDS);
    const wb = Math.round(r() * 100);
    evs.push({
      kind,
      by: r() < 0.5 ? 'user' : 'bot',
      san: pick(['e4', 'Nf3', 'Bxf7+', 'O-O', 'e8=Q', 'Qh5']),
      quality: r() < 0.7 ? pick(QUALITIES) : undefined,
      opening: r() < 0.5 ? 'Italian Game' : undefined,
      winBefore: wb,
      winAfter: Math.max(0, Math.min(100, wb + Math.round((r() - 0.5) * 50))),
      moveNumber: i + 1,
      result: pick(['user-won', 'bot-won', 'draw'] as const),
      reason: r() < 0.5 ? 'checkmate' : undefined,
    });
  }
  return evs;
}

describe('personas', () => {
  it('has the 7 cast members plus the protagonist chess as the first card and default', () => {
    expect(personas).toHaveLength(8);
    expect(personas[0].id).toBe('chess');
    expect(DEFAULT_PERSONA_ID).toBe('chess');
    const chess = personas[0];
    expect(chess.name).toBe('chess');
    expect(chess.title).toBe('Your coach. Always watching.');
  });

  it('has valid, unique fields', () => {
    expect(new Set(personas.map((p) => p.id)).size).toBe(personas.length);
    expect(new Set(personas.map((p) => p.name)).size).toBe(personas.length);
    for (const p of personas) {
      expect(p.id).toMatch(/^[a-z][a-z-]*$/);
      expect(p.name.length).toBeGreaterThan(0);
      expect(p.title.length).toBeGreaterThan(0);
      expect(p.bio.length).toBeGreaterThan(20);
      expect(p.color).toMatch(/^#[0-9a-f]{6}$/);
      expect(['human', 'balanced', 'speed', 'god']).toContain(p.style);
      expect(Number.isInteger(p.rating)).toBe(true);
      expect(p.rating).toBeGreaterThan(0);
    }
  });

  it('matches the brief for style and rating', () => {
    const byId = Object.fromEntries(personas.map((p) => [p.id, p]));
    expect([byId['coach-rally'].style, byId['coach-rally'].rating]).toEqual(['human', 1200]);
    expect([byId.flick.style, byId.flick.rating]).toEqual(['speed', 2500]);
    expect([byId['captain-confetti'].style, byId['captain-confetti'].rating]).toEqual(['balanced', 900]);
    expect([byId['old-bertram'].style, byId['old-bertram'].rating]).toEqual(['human', 1700]);
    expect([byId['sensei-juniper'].style, byId['sensei-juniper'].rating]).toEqual(['balanced', 1500]);
    expect([byId['park-bench-pat'].style, byId['park-bench-pat'].rating]).toEqual(['human', 1900]);
    expect(byId['the-machine'].style).toBe('god');
    expect(ratingLabel(byId['the-machine'])).toBe('max');
    expect(ratingLabel(byId.flick)).toBe('2500');
  });

  it('has small, self-contained SVG avatars', () => {
    for (const svg of [...personas.map((p) => p.avatarSvg), CHESS_EVIL_SVG]) {
      expect(svg.startsWith('<svg')).toBe(true);
      expect(svg).toContain('viewBox="0 0 64 64"');
      expect(svg.endsWith('</svg>')).toBe(true);
      expect(new TextEncoder().encode(svg).length).toBeLessThan(2048);
      expect(svg).not.toMatch(/<image|<text|<script|href=|url\(|font/i);
    }
    expect(new Set(personas.map((p) => p.avatarSvg)).size).toBe(personas.length);
  });

  it('uses accent colours readable on the bubble background', () => {
    for (const p of personas) expect(contrast(p.color, '#2e2b28')).toBeGreaterThanOrEqual(4.5);
  });
});

describe('lines', () => {
  it('every persona has a bank', () => {
    for (const p of personas) expect(LINES[p.id]).toBeDefined();
  });

  it('every persona has at least 6 lines for every common case, more for brilliant and blunder', () => {
    for (const p of personas) {
      const b = LINES[p.id];
      const sizes: Record<string, number> = {
        gameStart: b.gameStart.length,
        'bot.normal': b.bot.normal.length,
        'bot.strong': b.bot.strong.length,
        'bot.bad': b.bot.bad.length,
        capture: b.capture.length,
        check: b.check.length,
        castle: b.castle.length,
        promotion: b.promotion.length,
        'swing.up': b.swing.up.length,
        'swing.down': b.swing.down.length,
        'end.user-won': b.end['user-won'].length,
        'end.bot-won': b.end['bot-won'].length,
        'end.draw': b.end.draw.length,
        undo: b.undo.length,
        idle: b.idle.length,
      };
      for (const q of [...QUALITIES, 'any' as const]) sizes[`user.${q}`] = b.user[q].length;
      for (const [k, n] of Object.entries(sizes)) expect(n, `${p.id} ${k}`).toBeGreaterThanOrEqual(6);
      expect(b.user.brilliant.length, `${p.id} brilliant`).toBeGreaterThanOrEqual(8);
      expect(b.user.blunder.length, `${p.id} blunder`).toBeGreaterThanOrEqual(8);
    }
  });

  it('every persona has lines for every event kind', () => {
    for (const p of personas) {
      for (const kind of KINDS) {
        for (const by of ['user', 'bot'] as const) {
          const qs: (MoveQuality | undefined)[] = [undefined, ...QUALITIES];
          for (const quality of qs) {
            const ev: CommentEvent = { kind, by, quality, moveNumber: 5, result: 'draw', ...full, winAfter: 10 };
            const pools = route(ev).map((acc) => acc(LINES[p.id]) ?? []);
            const usable = pools[0].map((t) => fillLine(t, ev)).filter((x) => x !== null);
            expect(usable.length, `${p.id} ${kind} ${by} ${quality}`).toBeGreaterThanOrEqual(6);
          }
        }
      }
    }
  });

  it('keeps 6 usable lines per bank even when optional data is missing', () => {
    const bare: CommentEvent = { kind: 'move', by: 'user', moveNumber: 3, san: 'e4' };
    for (const p of personas) {
      const lines = allLines(LINES[p.id]);
      const byPath = new Map<string, number>();
      for (const [path, t] of lines) if (fillLine(t, bare) !== null) byPath.set(path, (byPath.get(path) ?? 0) + 1);
      for (const [path] of lines) {
        if (path === 'user.book') continue; // book lines may name the opening; 3 without it is enough
        expect(byPath.get(path) ?? 0, `${p.id} ${path}`).toBeGreaterThanOrEqual(6);
      }
    }
  });

  it('uses only known placeholders, no em dashes and no real people', () => {
    const banned = /gotham|levy|rozman|hikaru|nakamura|mrbeast|mr\.? ?beast|magnus|carlsen|botez|naroditsky|chessbrah|eric rosen|\bchat\b/i;
    const banks: (PhraseBank | MoodBank)[] = [...Object.values(LINES), ...Object.values(MOOD_LINES).flatMap((m) => Object.values(m))];
    for (const b of banks) {
      for (const [path, t] of allLines(b)) {
        for (const m of t.matchAll(/\{(\w+)\}/g)) expect(PLACEHOLDERS, `${path}: ${t}`).toContain(m[1]);
        expect(t, path).not.toMatch(/[\u2014\u2013]/);
        expect(t, path).not.toMatch(banned);
      }
    }
    for (const p of personas) expect(`${p.name} ${p.title} ${p.bio}`).not.toMatch(banned);
  });

  it('fills placeholders', () => {
    const ev: CommentEvent = { kind: 'move', by: 'user', moveNumber: 12, ...full };
    for (const b of [...Object.values(LINES), CHESS_EVIL_LINES]) {
      for (const [, t] of allLines(b)) {
        const s = fillLine(t, ev);
        expect(s).not.toBeNull();
        expect(s).not.toMatch(/[{}]/);
      }
    }
    expect(fillLine('{san} on move {move}, {opening}, {win}%', { ...ev, by: 'bot', winAfter: 70 })).toBe('Nf3 on move 12, Italian Game, 30%');
    expect(fillLine('The {opening}.', { kind: 'move', by: 'user', moveNumber: 1 })).toBeNull();
  });
});

describe('commentator', () => {
  it('never repeats one of its last 10 lines over 200 events, and fills every placeholder', () => {
    for (const p of personas) {
      const c = createCommentator(p, 7);
      const said: string[] = [];
      for (const ev of randomEvents(200, 99)) {
        const line = c.comment(ev);
        if (line === null) continue;
        expect(line).not.toMatch(/[{}]/);
        expect(said.slice(-10), `${p.id}: ${line}`).not.toContain(line);
        said.push(line);
      }
      expect(said.length).toBeGreaterThan(40);
    }
  });

  it('never repeats over a long run of identical mandatory events', () => {
    const c = createCommentator(personas[1], 3);
    const said: string[] = [];
    for (let i = 1; i <= 60; i++) {
      const line = c.comment({ kind: 'move', by: 'user', san: 'Qh5', quality: 'blunder', moveNumber: i });
      expect(line).not.toBeNull();
      expect(said.slice(-10)).not.toContain(line);
      said.push(line!);
    }
  });

  it('always comments on game-start, game-end, brilliant, blunder, miss and big swings', () => {
    for (const p of personas) {
      for (let seed = 0; seed < 20; seed++) {
        const c = createCommentator(p, seed);
        expect(c.comment({ kind: 'game-start', by: 'bot', moveNumber: 0 })).not.toBeNull();
        let n = 1;
        for (const quality of ['brilliant', 'blunder', 'miss'] as const) {
          for (const by of ['user', 'bot'] as const) {
            expect(c.comment({ kind: 'move', by, san: 'Rxe8', quality, moveNumber: n++ }), `${p.id} ${by} ${quality}`).not.toBeNull();
          }
        }
        for (const [wb, wa] of [[60, 35], [30, 55], [80, 60]]) {
          expect(c.comment({ kind: 'capture', by: 'user', san: 'Bxf7+', winBefore: wb, winAfter: wa, moveNumber: n++ })).not.toBeNull();
          expect(c.comment({ kind: 'eval-swing', by: 'bot', winBefore: wb, winAfter: wa, moveNumber: n++ })).not.toBeNull();
        }
        for (const result of ['user-won', 'bot-won', 'draw'] as const) {
          expect(c.comment({ kind: 'game-end', by: 'bot', result, reason: 'checkmate', moveNumber: n })).not.toBeNull();
        }
      }
    }
  });

  it('marks the right events as mandatory', () => {
    expect(isMandatory({ kind: 'move', by: 'user', quality: 'good', moveNumber: 1 })).toBe(false);
    expect(isMandatory({ kind: 'move', by: 'user', quality: 'mistake', winBefore: 60, winAfter: 41, moveNumber: 1 })).toBe(false);
    expect(isMandatory({ kind: 'move', by: 'user', quality: 'mistake', winBefore: 60, winAfter: 40, moveNumber: 1 })).toBe(true);
    expect(isMandatory({ kind: 'idle', by: 'bot', moveNumber: 1 })).toBe(false);
  });

  it('comments on other events about 1 in 3 times', () => {
    let spoke = 0;
    const total = 600;
    const c = createCommentator(personas[2], 11);
    for (let i = 1; i <= total; i++) if (c.comment({ kind: 'move', by: i % 2 ? 'user' : 'bot', san: 'a3', quality: 'good', moveNumber: i })) spoke++;
    expect(spoke / total).toBeGreaterThan(0.25);
    expect(spoke / total).toBeLessThan(0.45);
  });

  it('says at most one line per move for optional events', () => {
    for (const p of personas) {
      const c = createCommentator(p, 5);
      for (let i = 1; i <= 100; i++) {
        const lines = (['move', 'capture', 'check', 'promotion'] as const)
          .map((kind) => c.comment({ kind, by: 'user', san: 'exd8=Q+', quality: 'good', moveNumber: i }))
          .filter(Boolean);
        expect(lines.length).toBeLessThanOrEqual(1);
      }
    }
  });

  it('a mandatory event may follow an optional line once, then the move is closed', () => {
    const c = createCommentator(personas[1], 1);
    let n = 1;
    while (!c.comment({ kind: 'capture', by: 'user', san: 'Nxe5', moveNumber: n })) n++;
    expect(c.comment({ kind: 'move', by: 'user', san: 'Nxe5', quality: 'blunder', moveNumber: n })).not.toBeNull();
    expect(c.comment({ kind: 'move', by: 'user', san: 'Nxe5', quality: 'blunder', moveNumber: n })).toBeNull();
    expect(c.comment({ kind: 'eval-swing', by: 'user', winBefore: 70, winAfter: 10, moveNumber: n })).toBeNull();
  });

  it('is deterministic for a seed, and reset replays it', () => {
    const evs = randomEvents(150, 4);
    for (const p of personas) {
      const a = createCommentator(p, 42);
      const b = createCommentator(p, 42);
      const ra = evs.map((e) => a.comment(e));
      expect(evs.map((e) => b.comment(e))).toEqual(ra);
      a.reset();
      expect(evs.map((e) => a.comment(e))).toEqual(ra);
      const other = createCommentator(p, 43);
      expect(evs.map((e) => other.comment(e))).not.toEqual(ra);
    }
  });
});

describe('chess, the protagonist', () => {
  const chess = personas.find((p) => p.id === 'chess') as Persona;

  it('has calm and evil avatars', () => {
    expect(chess.avatarSvg).toBe(CHESS_CALM_SVG);
    expect(chessAvatar('calm')).toBe(CHESS_CALM_SVG);
    expect(chessAvatar('evil')).toBe(CHESS_EVIL_SVG);
    expect(CHESS_EVIL_SVG).not.toBe(CHESS_CALM_SVG);
  });

  it('chessMood turns evil on user errors and a losing position, calm on good play', () => {
    const ev = (o: Partial<CommentEvent>): CommentEvent => ({ kind: 'move', by: 'user', moveNumber: 1, ...o });
    expect(chessMood(ev({ kind: 'game-start' }), 'evil')).toBe('calm');
    expect(chessMood(ev({ quality: 'blunder' }))).toBe('evil');
    expect(chessMood(ev({ quality: 'miss' }))).toBe('evil');
    expect(chessMood(ev({ quality: 'brilliant' }), 'evil')).toBe('calm');
    expect(chessMood(ev({ by: 'bot', quality: 'blunder' }), 'evil')).toBe('calm');
    expect(chessMood(ev({ quality: 'good', winAfter: 20 }))).toBe('evil');
    expect(chessMood(ev({ by: 'bot', quality: 'good', winAfter: 80 }))).toBe('evil');
    expect(chessMood(ev({ quality: 'good', winAfter: 40 }), 'evil')).toBe('evil');
    expect(chessMood(ev({ quality: 'good', winAfter: 40 }), 'calm')).toBe('calm');
    expect(chessMood(ev({ quality: 'good', winAfter: 55 }), 'evil')).toBe('calm');
    expect(chessMood(ev({ kind: 'game-end', result: 'bot-won' }))).toBe('evil');
    expect(chessMood(ev({ kind: 'game-end', result: 'user-won' }), 'evil')).toBe('calm');
    expect(chessMood(ev({ kind: 'undo' }), 'evil')).toBe('calm');
    expect(chessMood(ev({ kind: 'idle' }), 'evil')).toBe('evil');
  });

  it('speaks evil lines when evil and calm lines when calm', () => {
    const evilBlunders = new Set(CHESS_EVIL_LINES.user!.blunder!);
    const c = createWithMood(chess, 9);
    c.comment({ kind: 'game-start', by: 'bot', moveNumber: 0 });
    expect(c.mood).toBe('calm');
    const raw = (s: string) => s.replace('Qxb7', '{san}');
    const line = c.comment({ kind: 'move', by: 'user', san: 'Qxb7', quality: 'blunder', moveNumber: 1 })!;
    expect(c.mood).toBe('evil');
    expect(evilBlunders.has(raw(line))).toBe(true);
    const calm = c.comment({ kind: 'move', by: 'user', san: 'Rd1', quality: 'brilliant', moveNumber: 2 })!;
    expect(c.mood).toBe('calm');
    expect(LINES.chess.user.brilliant).toContain(calm.replace('Rd1', '{san}'));
    const other = createWithMood(personas[1], 9);
    other.comment({ kind: 'move', by: 'user', san: 'Qxb7', quality: 'blunder', moveNumber: 1 });
    expect(other.mood).toBe('calm');
  });
});
