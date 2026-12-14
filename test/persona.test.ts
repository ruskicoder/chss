// The real bots in bots/ are checked only against rules that hold whatever bots are there (the
// build's rules, plus no em or en dashes). Everything that needs particular content (moods, extra
// sections, talk rate, enough lines not to run dry) uses the fixture cast in test/fixtures/cast.
import { describe, expect, it } from 'vitest';
import { avatarView, imageHtml, placeholderHtml } from '../src/persona/avatar';
import { PLACEHOLDERS, REQUIRED_SECTIONS } from '../scripts/bot-lines.mts';
import { RATING_MAX, RATING_MIN } from '../scripts/bots-config.mts';
import { createCommentator as createWithMood, fillLine, isMandatory, route } from '../src/persona/commentator';
import { personaModule } from '../src/persona/index';
import { isQuietSan, moodOf } from '../src/persona/mood';
import { DEFAULT_PERSONA_ID, profileOf, ratingLabel } from '../src/persona/personas';
import type { BotProfile, LineBank } from '../src/persona/profile';
import type { CommentEvent, CommentEventKind, MoveQuality, Persona } from '../src/persona/types';
import { CAST, castPersona, castProfile } from './fixtures/cast';

const { personas, createCommentator } = personaModule;
/** The fixture bots, with their profiles. */
const cast: [Persona, BotProfile][] = CAST.map((p) => [p, castProfile(p.id)]);
/** The real bots, with their profiles. */
const real: [Persona, BotProfile][] = personas.map((p) => [p, profileOf(p.id)]);
const QUALITIES: MoveQuality[] = ['book', 'brilliant', 'great', 'best', 'excellent', 'good', 'inaccuracy', 'mistake', 'blunder', 'miss'];
const KINDS: CommentEventKind[] = ['game-start', 'move', 'capture', 'check', 'castle', 'promotion', 'eval-swing', 'game-end', 'undo', 'idle'];
const full = { san: 'Nf3', opening: 'Italian Game', reason: 'checkmate', winBefore: 50, winAfter: 55 };

/** Every template string in a bank, with its section name. */
function allLines(b: LineBank): [string, string][] {
  return Object.entries(b).flatMap(([k, v]) => v.map((t): [string, string] => [k, t]));
}
const base = (id: string) => profileOf(id).lines.base;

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
  it('has at least one bot, and the first one is the default', () => {
    expect(personas.length).toBeGreaterThanOrEqual(1);
    expect(DEFAULT_PERSONA_ID).toBe(personas[0].id);
  });

  it('has valid fields and unique ids', () => {
    expect(new Set(personas.map((p) => p.id)).size).toBe(personas.length);
    for (const p of personas) {
      expect(p.id).toMatch(/^[a-z][a-z0-9-]*$/);
      expect(p.name.trim().length, p.id).toBeGreaterThan(0);
      expect(p.title.trim().length, p.id).toBeGreaterThan(0);
      expect(p.bio.trim().length, p.id).toBeGreaterThan(0);
      expect(p.color).toMatch(/^#[0-9a-f]{6}$/);
      expect(['human', 'balanced', 'speed', 'god']).toContain(p.style);
      expect(Number.isInteger(p.rating)).toBe(true);
      expect(p.rating).toBeGreaterThanOrEqual(RATING_MIN);
      expect(p.rating).toBeLessThanOrEqual(RATING_MAX);
    }
  });

  it('labels the rating "max" for the god style, else the number', () => {
    const ghost = castPersona('gambit-ghost');
    expect(ratingLabel(ghost)).toBe(String(ghost.rating));
    expect(ratingLabel({ ...ghost, style: 'god' })).toBe('max');
    expect(ratingLabel({ ...ghost, style: 'speed', rating: 2500 })).toBe('2500');
    for (const p of personas) expect(ratingLabel(p)).toBe(p.style === 'god' ? 'max' : String(p.rating));
  });

  it('shows each bot\'s picture if it has one, else its placeholder', () => {
    for (const p of personas) {
      expect(typeof p.credits).toBe('string');
      expect(avatarView(p).html, p.id).toBe(p.avatar ? imageHtml(p.avatar) : placeholderHtml(p));
    }
  });

  it('uses accent colours readable on the bubble background', () => {
    for (const p of personas) expect(contrast(p.color, '#2e2b28')).toBeGreaterThanOrEqual(4.5);
  });
});

describe('lines', () => {
  it('every persona has a lines file', () => {
    for (const p of personas) expect(Object.keys(base(p.id)).length, p.id).toBeGreaterThan(0);
  });

  it('every persona has the required sections, and no section is empty (the evil ones too, for a bot with moods)', () => {
    for (const [p, { lines, moods }] of real) {
      for (const k of REQUIRED_SECTIONS) {
        expect(lines.base[k]?.length ?? 0, `${p.id} ${k}`).toBeGreaterThan(0);
        if (moods) expect(lines.evil[k]?.length ?? 0, `${p.id} evil ${k}`).toBeGreaterThan(0);
      }
      for (const b of Object.values(lines) as LineBank[]) for (const [k, v] of Object.entries(b)) expect(v.length, `${p.id} ${k}`).toBeGreaterThan(0);
    }
  });

  it('every persona has a line for game start, game end and every move event, in every mood it has, once every placeholder is known', () => {
    for (const [p, { lines, moods }] of real) {
      const plans: [string, LineBank[]][] = [['calm', [lines.base]]];
      if (moods) plans.push(['uneasy', [lines.uneasy, lines.base]], ['evil', [lines.evil]]);
      for (const [mood, banks] of plans) {
        // undo and idle have no required section: a bot without them stays quiet.
        for (const kind of KINDS.filter((k) => k !== 'undo' && k !== 'idle')) {
          for (const by of ['user', 'bot'] as const) {
            for (const quality of [undefined, ...QUALITIES]) {
              for (const result of kind === 'game-end' ? (['user-won', 'bot-won', 'draw'] as const) : ([undefined] as const)) {
                const ev: CommentEvent = { kind, by, quality, moveNumber: 5, result, ...full };
                const usable = route(ev).flatMap((k) => banks.flatMap((b) => b[k] ?? [])).filter((t) => fillLine(t, ev) !== null);
                expect(usable.length, `${p.id} ${mood} ${kind} ${by} ${quality} ${result}`).toBeGreaterThan(0);
              }
            }
          }
        }
      }
    }
  });

  it('uses only known placeholders, and no em or en dashes', () => {
    const banks = personas.flatMap((p) => Object.values(profileOf(p.id).lines));
    for (const b of banks) {
      for (const [path, t] of allLines(b)) {
        for (const m of t.matchAll(/\{(\w+)\}/g)) expect(PLACEHOLDERS, `${path}: ${t}`).toContain(m[1]);
        expect(t, path).not.toMatch(/[\u2014\u2013]/);
      }
    }
  });

  it('fills placeholders', () => {
    const ev: CommentEvent = { kind: 'move', by: 'user', moveNumber: 12, ...full };
    for (const b of personas.flatMap((p) => Object.values(profileOf(p.id).lines))) {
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
    for (const [p, profile] of [...real, ...cast]) {
      const c = createWithMood(p, 7, profile);
      const said: string[] = [];
      for (const ev of randomEvents(200, 99)) {
        const line = c.comment(ev);
        if (line === null) continue;
        expect(line).not.toMatch(/[{}]/);
        expect(said.slice(-10), `${p.id}: ${line}`).not.toContain(line);
        said.push(line);
      }
      // How much a bot can say depends on its lines; the fixture bots have plenty.
      if (cast.some(([q]) => q === p)) expect(said.length, p.id).toBeGreaterThan(40);
    }
  });

  it('never repeats over a long run of identical mandatory events', () => {
    const c = createWithMood(castPersona('steady-sam'), 3, castProfile('steady-sam'));
    const said: string[] = [];
    for (let i = 1; i <= 60; i++) {
      const line = c.comment({ kind: 'move', by: 'user', san: 'Qh5', quality: 'blunder', moveNumber: i });
      expect(line).not.toBeNull();
      expect(said.slice(-10)).not.toContain(line);
      said.push(line!);
    }
  });

  it('always comments on game-start, game-end, brilliant, blunder, miss and big swings', () => {
    for (const [p, profile] of cast) {
      for (let seed = 0; seed < 20; seed++) {
        const c = createWithMood(p, seed, profile);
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

  it('every real bot speaks on game start and game end, from its required sections, once every placeholder is known', () => {
    for (const p of personas) {
      expect(createCommentator(p, 1).comment({ kind: 'game-start', by: 'bot', moveNumber: 0, ...full }), p.id).not.toBeNull();
      for (const result of ['user-won', 'bot-won', 'draw'] as const) {
        const c = createCommentator(p, 1);
        expect(c.comment({ kind: 'game-end', by: 'bot', result, moveNumber: 30, ...full }), `${p.id} ${result}`).not.toBeNull();
      }
    }
  });

  it('marks the right events as mandatory', () => {
    expect(isMandatory({ kind: 'move', by: 'user', quality: 'good', moveNumber: 1 })).toBe(false);
    expect(isMandatory({ kind: 'move', by: 'user', quality: 'mistake', winBefore: 60, winAfter: 41, moveNumber: 1 })).toBe(false);
    expect(isMandatory({ kind: 'move', by: 'user', quality: 'mistake', winBefore: 60, winAfter: 40, moveNumber: 1 })).toBe(true);
    expect(isMandatory({ kind: 'idle', by: 'bot', moveNumber: 1 })).toBe(false);
  });

  it('comments on other events about 1 in 3 times for a bot with "talk": "1 in 3"', () => {
    const profile = castProfile('steady-sam');
    expect(profile.talkEvery).toBe(3);
    let spoke = 0;
    const total = 600;
    const c = createWithMood(castPersona('steady-sam'), 11, profile);
    for (let i = 1; i <= total; i++) if (c.comment({ kind: 'move', by: i % 2 ? 'user' : 'bot', san: 'a3', quality: 'good', moveNumber: i })) spoke++;
    expect(spoke / total).toBeGreaterThan(0.25);
    expect(spoke / total).toBeLessThan(0.45);
  });

  it('says at most one line per move for optional events', () => {
    for (const [p, profile] of [...real, ...cast]) {
      const c = createWithMood(p, 5, profile);
      for (let i = 1; i <= 100; i++) {
        const lines = (['move', 'capture', 'check', 'promotion'] as const)
          .map((kind) => c.comment({ kind, by: 'user', san: 'exd8=Q+', quality: 'good', moveNumber: i }))
          .filter(Boolean);
        expect(lines.length, p.id).toBeLessThanOrEqual(1);
      }
    }
  });

  it('a mandatory event may follow an optional line once, then the move is closed', () => {
    const profile = castProfile('steady-sam');
    expect(profile.talkEvery).toBeGreaterThan(1);
    const c = createWithMood(castPersona('steady-sam'), 1, profile);
    let n = 1;
    while (!c.comment({ kind: 'capture', by: 'user', san: 'Nxe5', moveNumber: n })) n++;
    expect(c.comment({ kind: 'move', by: 'user', san: 'Nxe5', quality: 'blunder', moveNumber: n })).not.toBeNull();
    expect(c.comment({ kind: 'move', by: 'user', san: 'Nxe5', quality: 'blunder', moveNumber: n })).toBeNull();
    expect(c.comment({ kind: 'eval-swing', by: 'user', winBefore: 70, winAfter: 10, moveNumber: n })).toBeNull();
  });

  it('is deterministic for a seed, and reset replays it', () => {
    const evs = randomEvents(150, 4);
    for (const [p, profile] of [...real, ...cast]) {
      const a = createWithMood(p, 42, profile);
      const b = createWithMood(p, 42, profile);
      const ra = evs.map((e) => a.comment(e));
      expect(evs.map((e) => b.comment(e)), p.id).toEqual(ra);
      a.reset();
      expect(evs.map((e) => a.comment(e)), p.id).toEqual(ra);
      // Another seed says other things (given enough lines to choose from, as the fixture bots have).
      if (cast.some(([q]) => q === p)) {
        const other = createWithMood(p, 43, profile);
        expect(evs.map((e) => other.comment(e)), p.id).not.toEqual(ra);
      }
    }
  });
});

describe('a bot with moods (fixture gambit-ghost: moods, extras and every-move talk)', () => {
  const ghost = castPersona('gambit-ghost');
  const profile = castProfile('gambit-ghost');
  const { lines, moods } = profile;
  const X = lines.extra;
  const rules = moods!;
  const ghostMood = (n: number, w: number, q?: MoveQuality, b?: boolean) => moodOf(rules, n, w, q, b);
  const extras = Object.values(X).flat();
  const evilTemplates = [...allLines(lines.evil).map(([, t]) => t), ...extras];
  const fromAny = (templates: string[], line: string, ev: CommentEvent) => templates.some((t) => fillLine(t, ev) === line);
  const mv = (o: Partial<CommentEvent>): CommentEvent => ({ kind: 'move', by: 'user', moveNumber: 1, ...o });

  it('shows the calm face for calm and uneasy, and a tinted one for evil when there is no evil picture', () => {
    expect(ghost.avatarEvil).toBeNull();
    expect(avatarView(ghost, 'calm')).toEqual({ html: '<span class="pc-ph">G</span>', tint: false });
    expect(avatarView(ghost, 'uneasy')).toEqual({ html: '<span class="pc-ph">G</span>', tint: false });
    expect(avatarView(ghost, 'evil')).toEqual({ html: '<span class="pc-ph">G</span>', tint: true });
  });

  it('ghostMood: calm early, uneasy late or under pressure, evil when losing badly or after a user blunder', () => {
    expect(ghostMood(1, 50)).toBe('calm');
    expect(ghostMood(10, 70, 'good')).toBe('calm');
    expect(ghostMood(10, 70, 'best')).toBe('calm');
    expect(ghostMood(25, 70)).toBe('uneasy');
    expect(ghostMood(10, 39)).toBe('uneasy');
    expect(ghostMood(10, 40)).toBe('calm');
    expect(ghostMood(10, 70, 'brilliant')).toBe('uneasy');
    expect(ghostMood(10, 70, 'great')).toBe('uneasy');
    expect(ghostMood(10, 16)).toBe('uneasy');
    expect(ghostMood(10, 15)).toBe('evil');
    expect(ghostMood(10, 0, 'best')).toBe('evil');
    expect(ghostMood(3, 90, 'blunder')).toBe('evil');
  });

  it('ghostMood stays evil once the user has blundered, whatever happens next', () => {
    for (const q of [undefined, ...QUALITIES]) {
      for (const w of [0, 30, 50, 80, 100]) for (const n of [1, 10, 40]) expect(ghostMood(n, w, q, true)).toBe('evil');
    }
  });

  it('has extra sections of at least 10 lines, and at least 6 first-blunder lines', () => {
    const { 'first-blunder': signature, ...rest } = X;
    expect(signature.length).toBeGreaterThanOrEqual(6);
    for (const [k, v] of Object.entries(rest)) expect(v.length, k).toBeGreaterThanOrEqual(10);
    for (const l of ['There it is.', 'Now you are mine.', 'I told you I was watching.']) expect(signature).toContain(l);
    for (const l of ['HOW DARE YOU.', 'We are not done.', 'Why would you do that to me.', "I'll be here when you close your eyes.", 'I saw that move. I see every move.']) {
      expect(evilTemplates.some((t) => t.includes(l)), l).toBe(true);
    }
  });

  it('has lines for every event kind in every mood', () => {
    const plans: [string, LineBank[]][] = [
      ['calm', [lines.base]],
      ['uneasy', [lines.uneasy, lines.base]],
      ['evil', [lines.evil]],
    ];
    for (const [mood, banks] of plans) {
      for (const kind of KINDS) {
        for (const by of ['user', 'bot'] as const) {
          for (const quality of [undefined, ...QUALITIES]) {
            const ev: CommentEvent = { kind, by, quality, moveNumber: 5, result: 'user-won', ...full, winAfter: 10 };
            const first = route(ev).flatMap((k) => banks.map((b) => b[k])).find((p) => p?.length) ?? [];
            const usable = first.filter((t) => fillLine(t, ev) !== null);
            expect(usable.length, `${mood} ${kind} ${by} ${quality}`).toBeGreaterThanOrEqual(6);
          }
        }
      }
    }
  });

  it('comments after every move, both sides, once per move, and on hesitation', () => {
    for (let seed = 0; seed < 10; seed++) {
      const c = createWithMood(ghost, seed, profile);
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

  it('uses its extra sections: passive, hesitation, sacrifices, rook sacrifices, mating nets, winning, draws', () => {
    const cases: [CommentEvent, string[]][] = [
      [mv({ san: 'h3', quality: 'good' }), X.passive],
      [{ kind: 'idle', by: 'user', moveNumber: 2 }, X.hesitation],
      [mv({ by: 'bot', san: 'Nxf7', kind: 'capture', quality: 'brilliant', moveNumber: 3 }), X.sacrifice],
      [mv({ by: 'bot', san: 'Rxh7', kind: 'capture', quality: 'brilliant', moveNumber: 4 }), X['rook-sacrifice']],
      [mv({ by: 'bot', san: 'Qh5+', kind: 'check', quality: 'best', moveNumber: 5 }), X.mate],
      [mv({ by: 'bot', san: 'Re1', quality: 'best', winAfter: 80, moveNumber: 6 }), X.winning],
      [{ kind: 'game-end', by: 'bot', result: 'draw', reason: 'stalemate', moveNumber: 7 }, X.draw],
      [{ kind: 'game-end', by: 'bot', result: 'bot-won', reason: 'checkmate', moveNumber: 7 }, X.winning],
    ];
    for (const [ev, pool] of cases) {
      const c = createWithMood(ghost, 1, profile);
      c.comment({ kind: 'game-start', by: 'bot', moveNumber: 0 });
      const line = c.comment(ev)!;
      expect(fromAny(pool, line, ev), `${ev.kind} ${ev.san}: ${line}`).toBe(true);
    }
  });

  it('one blunder and the player is gone: signature line, then evil lines only until the next game', () => {
    for (let seed = 0; seed < 25; seed++) {
      const c = createWithMood(ghost, seed, profile);
      c.comment({ kind: 'game-start', by: 'bot', moveNumber: 0 });
      c.comment(mv({ san: 'e4', quality: 'book', opening: 'Kings Pawn', winBefore: 50, winAfter: 52 }));
      expect(c.mood).toBe('calm');
      expect(c.userBlundered).toBe(false);
      const b = mv({ san: 'Qh5', quality: 'blunder', moveNumber: 2, winBefore: 52, winAfter: 20 });
      const sig = c.comment(b)!;
      expect(X['first-blunder']).toContain(sig);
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
        expect(X['first-blunder'], 'signature only once').not.toContain(line);
        expect(fromAny(evilTemplates, line!, ev), `${seed} not evil: ${line}`).toBe(true);
      }
      c.comment({ kind: 'game-start', by: 'bot', moveNumber: 0 });
      expect(c.mood).toBe('calm');
      expect(c.userBlundered).toBe(false);
      expect(X['first-blunder']).toContain(c.comment(mv({ san: 'g4', quality: 'blunder', moveNumber: 1, winBefore: 50, winAfter: 25 })));
    }
  });

  it('grows uneasy when the user plays well, and shows the evil face when it blunders itself', () => {
    const c = createWithMood(ghost, 2, profile);
    c.comment({ kind: 'game-start', by: 'bot', moveNumber: 0 });
    c.comment(mv({ san: 'Bxf7+', kind: 'check', quality: 'brilliant', winBefore: 50, winAfter: 65 }));
    expect(c.mood).toBe('uneasy');
    c.comment(mv({ by: 'bot', san: 'Ke7', quality: 'blunder', winBefore: 35, winAfter: 25 }));
    expect(c.mood).toBe('evil');
    c.comment(mv({ san: 'Nf3', quality: 'good', moveNumber: 2, winBefore: 75, winAfter: 72 }));
    expect(c.mood).toBe('uneasy');
    expect(c.userBlundered).toBe(false);
  });

  it('a bot without moods stays calm, but the player\'s blunder is still known', () => {
    const sam = castProfile('steady-sam');
    expect(sam.moods).toBeNull();
    const other = createWithMood(castPersona('steady-sam'), 9, sam);
    other.comment(mv({ san: 'Qxb7', quality: 'blunder' }));
    expect(other.mood).toBe('calm');
    expect(other.userBlundered).toBe(true);
    expect(sam.fullStrengthAfterBlunder).toBe(false);
  });
});
