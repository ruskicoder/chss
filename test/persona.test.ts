import { describe, expect, it } from 'vitest';
import { CHESS_CALM_SVG, CHESS_EVIL_SVG, chessAvatar, chessMood, isQuietSan } from '../src/persona/chessChar';
import { createCommentator as createWithMood, fillLine, isMandatory, route } from '../src/persona/commentator';
import { personaModule } from '../src/persona/index';
import { CHESS_EVIL_LINES, CHESS_EXTRAS, CHESS_UNEASY_LINES, LINES, MOOD_LINES, PLACEHOLDERS, type MoodBank, type PhraseBank } from '../src/persona/lines';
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
    expect(chess.title).toBe('Every game is an execution.');
    expect([chess.style, chess.rating, chess.color]).toEqual(['human', 1800, '#a9c23f']);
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
    const banks: (PhraseBank | MoodBank)[] = [...Object.values(LINES), ...Object.values(MOOD_LINES).flatMap((m) => Object.values(m)), CHESS_EXTRAS as unknown as MoodBank];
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
    for (const b of [...Object.values(LINES), CHESS_EVIL_LINES, CHESS_UNEASY_LINES, CHESS_EXTRAS as unknown as MoodBank]) {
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
  const extras = Object.values(CHESS_EXTRAS).flat();
  const evilTemplates = [...allLines(CHESS_EVIL_LINES).map(([, t]) => t), ...extras];
  const fromAny = (templates: string[], line: string, ev: CommentEvent) => templates.some((t) => fillLine(t, ev) === line);
  const mv = (o: Partial<CommentEvent>): CommentEvent => ({ kind: 'move', by: 'user', moveNumber: 1, ...o });

  it('has calm and evil avatars', () => {
    expect(chess.avatarSvg).toBe(CHESS_CALM_SVG);
    expect(chessAvatar('calm')).toBe(CHESS_CALM_SVG);
    expect(chessAvatar('uneasy')).toBe(CHESS_CALM_SVG);
    expect(chessAvatar('evil')).toBe(CHESS_EVIL_SVG);
    expect(CHESS_EVIL_SVG).not.toBe(CHESS_CALM_SVG);
    expect(CHESS_EVIL_SVG).toContain('#ff4a3d'); // red eyes
  });

  it('chessMood: calm early, uneasy late or under pressure, evil when losing badly or after a user blunder', () => {
    expect(chessMood(1, 50)).toBe('calm');
    expect(chessMood(10, 70, 'good')).toBe('calm');
    expect(chessMood(10, 70, 'best')).toBe('calm');
    expect(chessMood(25, 70)).toBe('uneasy');
    expect(chessMood(10, 39)).toBe('uneasy');
    expect(chessMood(10, 40)).toBe('calm');
    expect(chessMood(10, 70, 'brilliant')).toBe('uneasy');
    expect(chessMood(10, 70, 'great')).toBe('uneasy');
    expect(chessMood(10, 16)).toBe('uneasy');
    expect(chessMood(10, 15)).toBe('evil');
    expect(chessMood(10, 0, 'best')).toBe('evil');
    expect(chessMood(3, 90, 'blunder')).toBe('evil');
  });

  it('chessMood stays evil once the user has blundered, whatever happens next', () => {
    for (const q of [undefined, ...QUALITIES]) {
      for (const w of [0, 30, 50, 80, 100]) for (const n of [1, 10, 40]) expect(chessMood(n, w, q, true)).toBe('evil');
    }
  });

  it('has framing banks of at least 10 lines, and at least 6 signature lines', () => {
    const { signature, ...rest } = CHESS_EXTRAS;
    expect(signature.length).toBeGreaterThanOrEqual(6);
    for (const [k, v] of Object.entries(rest)) expect(v.length, k).toBeGreaterThanOrEqual(10);
    for (const l of ['There it is.', 'Now you are mine.', 'I told you I was watching.']) expect(signature).toContain(l);
    for (const l of ['HOW DARE YOU.', 'We are not done.', 'Why would you do that to me.', "I'll be here when you close your eyes.", 'I saw that move. I see every move.']) {
      expect(evilTemplates.some((t) => t.includes(l)), l).toBe(true);
    }
  });

  it('has lines for every event kind in every mood', () => {
    const plans: [string, (PhraseBank | MoodBank)[]][] = [
      ['calm', [LINES.chess]],
      ['uneasy', [CHESS_UNEASY_LINES, LINES.chess]],
      ['evil', [CHESS_EVIL_LINES]],
    ];
    for (const [mood, banks] of plans) {
      for (const kind of KINDS) {
        for (const by of ['user', 'bot'] as const) {
          for (const quality of [undefined, ...QUALITIES]) {
            const ev: CommentEvent = { kind, by, quality, moveNumber: 5, result: 'user-won', ...full, winAfter: 10 };
            const first = route(ev).flatMap((acc) => banks.map((b) => acc(b))).find((p) => p?.length) ?? [];
            const usable = first.filter((t) => fillLine(t, ev) !== null);
            expect(usable.length, `${mood} ${kind} ${by} ${quality}`).toBeGreaterThanOrEqual(6);
          }
        }
      }
    }
  });

  it('comments after every move, both sides, once per move, and on hesitation', () => {
    for (let seed = 0; seed < 10; seed++) {
      const c = createWithMood(chess, seed);
      expect(c.comment({ kind: 'game-start', by: 'bot', moveNumber: 0 })).not.toBeNull();
      const sans = ['e4', 'Nf3', 'Bc4', 'O-O', 'd3', 'Bxf7+', 'Qe2', 'a4'];
      for (let i = 1; i <= 60; i++) {
        const by = i % 2 ? 'user' : 'bot';
        const san = sans[i % sans.length];
        const kind = isQuietSan(san) ? 'move' : san.includes('x') ? 'capture' : 'castle';
        const ev: CommentEvent = { kind, by, san, quality: 'good', moveNumber: i, winBefore: 50, winAfter: 50 };
        expect(c.comment(ev), `${seed} ply ${i}`).not.toBeNull();
        expect(c.comment({ ...ev, kind: 'check' })).toBeNull();
        if (i % 10 === 0) expect(c.comment({ kind: 'idle', by: 'user', moveNumber: i })).not.toBeNull();
      }
    }
  });

  it('uses its framing banks: passive, hesitation, sacrifices, rook sacrifices, mating nets, execution, refusing draws', () => {
    const cases: [CommentEvent, string[]][] = [
      [mv({ san: 'h3', quality: 'good' }), CHESS_EXTRAS.passive],
      [{ kind: 'idle', by: 'user', moveNumber: 2 }, CHESS_EXTRAS.hesitation],
      [mv({ by: 'bot', san: 'Nxf7', kind: 'capture', quality: 'brilliant', moveNumber: 3 }), CHESS_EXTRAS.sacrifice],
      [mv({ by: 'bot', san: 'Rxh7', kind: 'capture', quality: 'brilliant', moveNumber: 4 }), CHESS_EXTRAS.rookSacrifice],
      [mv({ by: 'bot', san: 'Qh5+', kind: 'check', quality: 'best', moveNumber: 5 }), CHESS_EXTRAS.mate],
      [mv({ by: 'bot', san: 'Re1', quality: 'best', winAfter: 80, moveNumber: 6 }), CHESS_EXTRAS.execution],
      [{ kind: 'game-end', by: 'bot', result: 'draw', reason: 'stalemate', moveNumber: 7 }, CHESS_EXTRAS.refuseDraw],
      [{ kind: 'game-end', by: 'bot', result: 'bot-won', reason: 'checkmate', moveNumber: 7 }, CHESS_EXTRAS.execution],
    ];
    for (const [ev, pool] of cases) {
      const c = createWithMood(chess, 1);
      c.comment({ kind: 'game-start', by: 'bot', moveNumber: 0 });
      const line = c.comment(ev)!;
      expect(fromAny(pool, line, ev), `${ev.kind} ${ev.san}: ${line}`).toBe(true);
    }
  });

  it('one blunder and the player is gone: signature line, then evil lines only until the next game', () => {
    for (let seed = 0; seed < 25; seed++) {
      const c = createWithMood(chess, seed);
      c.comment({ kind: 'game-start', by: 'bot', moveNumber: 0 });
      c.comment(mv({ san: 'e4', quality: 'book', opening: 'Kings Pawn', winBefore: 50, winAfter: 52 }));
      expect(c.mood).toBe('calm');
      expect(c.userBlundered).toBe(false);
      const b = mv({ san: 'Qh5', quality: 'blunder', moveNumber: 2, winBefore: 52, winAfter: 20 });
      const sig = c.comment(b)!;
      expect(CHESS_EXTRAS.signature).toContain(sig);
      expect(c.mood).toBe('evil');
      expect(c.userBlundered).toBe(true);
      // Everything after that: good play, a bot blunder, a swing back, undo, a second blunder, even a user win.
      const after: CommentEvent[] = [
        mv({ by: 'bot', san: 'Nxe4', kind: 'capture', quality: 'best', moveNumber: 2, winBefore: 80, winAfter: 80 }),
        mv({ san: 'Bxf7+', kind: 'check', quality: 'brilliant', moveNumber: 3, winBefore: 20, winAfter: 70 }),
        mv({ by: 'bot', san: 'Kd8', quality: 'blunder', moveNumber: 3, winBefore: 30, winAfter: 5 }),
        mv({ san: 'Qd5', quality: 'best', moveNumber: 4, winBefore: 95, winAfter: 96 }),
        { kind: 'idle', by: 'user', moveNumber: 5 },
        { kind: 'undo', by: 'user', moveNumber: 4 },
        mv({ san: 'Qd5', quality: 'best', moveNumber: 4, winBefore: 95, winAfter: 96 }),
        mv({ by: 'bot', san: 'c6', quality: 'good', moveNumber: 4, winBefore: 4, winAfter: 4 }),
        mv({ san: 'a3', quality: 'blunder', moveNumber: 5, winBefore: 96, winAfter: 60 }),
        mv({ san: 'Ke2', quality: 'great', moveNumber: 30, winBefore: 60, winAfter: 61 }),
        { kind: 'game-end', by: 'bot', result: 'user-won', reason: 'checkmate', moveNumber: 31 },
      ];
      for (const ev of after) {
        const line = c.comment(ev);
        expect(c.mood, `${ev.kind} ${ev.san}`).toBe('evil');
        expect(line).not.toBeNull();
        expect(CHESS_EXTRAS.signature, 'signature only once').not.toContain(line);
        expect(fromAny(evilTemplates, line!, ev), `${seed} not evil: ${line}`).toBe(true);
      }
      c.comment({ kind: 'game-start', by: 'bot', moveNumber: 0 });
      expect(c.mood).toBe('calm');
      expect(c.userBlundered).toBe(false);
      expect(CHESS_EXTRAS.signature).toContain(c.comment(mv({ san: 'g4', quality: 'blunder', moveNumber: 1, winBefore: 50, winAfter: 25 })));
    }
  });

  it('grows uneasy when the user plays well, and shows the evil face when it blunders itself', () => {
    const c = createWithMood(chess, 2);
    c.comment({ kind: 'game-start', by: 'bot', moveNumber: 0 });
    c.comment(mv({ san: 'Bxf7+', kind: 'check', quality: 'brilliant', winBefore: 50, winAfter: 65 }));
    expect(c.mood).toBe('uneasy');
    c.comment(mv({ by: 'bot', san: 'Ke7', quality: 'blunder', winBefore: 35, winAfter: 25 }));
    expect(c.mood).toBe('evil');
    c.comment(mv({ san: 'Nf3', quality: 'good', moveNumber: 2, winBefore: 75, winAfter: 72 }));
    expect(c.mood).toBe('uneasy');
    expect(c.userBlundered).toBe(false);
  });

  it('other personas have no moods and never track blunders', () => {
    const other = createWithMood(personas[1], 9);
    other.comment(mv({ san: 'Qxb7', quality: 'blunder' }));
    expect(other.mood).toBe('calm');
    expect(other.userBlundered).toBe(false);
  });
});
