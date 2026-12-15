// The plain bot files: lines files (bots/lines/<id>.txt), repertoire files (bots/repertoire/) and
// the behaviour fields of bots.json. Their loaders, every validation message, and a new bot added
// with files only (test/fixtures/new-bot, not in bots/).
import { cpSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Chess } from 'chess.js';
import { describe, expect, it } from 'vitest';
import { MOODS, parseLines, PLACEHOLDERS, REQUIRED_SECTIONS, SECTIONS } from '../scripts/bot-lines.mts';
import { parseRepertoire } from '../scripts/bot-repertoire.mts';
import { BotConfigError, checkBots } from '../scripts/bots-config.mts';
import { BotFilesError, botsPlugin, loadBotFiles, VIRTUAL_ID } from '../scripts/vite-bots-plugin.mts';
import type { EngineQueue, SearchRequest } from '../src/engine/stockfish';
import { BotController, repertoireMove } from '../src/game/bot';
import { createCommentator } from '../src/persona/commentator';
import type { Persona } from '../src/persona/types';
import { minimalLines } from './fixtures/lines';

/** The problems a parser lists, or [] when the text is valid. */
function problemsOf(run: () => unknown): string[] {
  try {
    run();
    return [];
  } catch (e) {
    expect(e).toBeInstanceOf(BotConfigError);
    return (e as BotConfigError).problems;
  }
}
const linesProblems = (text: string, moods = false) => problemsOf(() => parseLines(text, { file: 'bots/lines/flick.txt', id: 'flick', moods }));
const repProblems = (text: string) => problemsOf(() => parseRepertoire(text, 'bots/repertoire/x.txt'));
/** A valid file with `extra` appended. */
const valid = (extra = '', moods = false) => `${minimalLines(moods)}\n${extra}`;

describe('lines files: the format', () => {
  it('reads sections, mood sections and extras; skips comments and blank lines; trims; keeps punctuation and quotes as written', () => {
    const text = [
      '# A comment',
      '',
      '  [gameStart]  ',
      '  Hello, "friend". It\'s {san}: 100% #1!  ',
      '# A comment inside a section',
      '',
      'Second phrase.',
      '[user.any]',
      'Any.',
      '[bot.normal]\n[end.user-won]\n[end.bot-won]\n[end.draw]',
    ].join('\n');
    // bot.normal is empty here: replace that part with valid sections.
    const fixed = text.replace('[bot.normal]\n[end.user-won]\n[end.bot-won]\n[end.draw]', '[bot.normal]\nB.\n[end.user-won]\nW.\n[end.bot-won]\nL.\n[end.draw]\nD.');
    const l = parseLines(fixed + '\n[uneasy user.any]\nUneasy.\n[extra.draw]\nNo draws.\n[evil  gameStart]\nE.\n' + minimalLines(true).split('\n\n').slice(7).join('\n\n'), { moods: true });
    expect(l.base.gameStart).toEqual(['Hello, "friend". It\'s {san}: 100% #1!', 'Second phrase.']);
    expect(l.base['user.any']).toEqual(['Any.']);
    expect(l.uneasy).toEqual({ 'user.any': ['Uneasy.'] });
    expect(l.extra).toEqual({ draw: ['No draws.'] });
    expect(l.evil.gameStart).toEqual(['E.']);
    expect(Object.keys(l.evil).sort()).toEqual(REQUIRED_SECTIONS.slice().sort());
  });

  it('accepts Windows line ends and a byte order mark', () => {
    const l = parseLines('﻿' + minimalLines(false).replace(/\n/g, '\r\n'));
    expect(l.base.gameStart).toEqual(['A phrase for gameStart.']);
  });

  it('knows every event section, the two moods and the placeholders', () => {
    expect(SECTIONS).toContain('user.blunder');
    expect(SECTIONS).toContain('end.user-won');
    expect(SECTIONS).toHaveLength(26);
    expect(MOODS).toEqual(['uneasy', 'evil']);
    expect(PLACEHOLDERS).toEqual(['san', 'opening', 'move', 'reason', 'win']);
  });
});

describe('lines files: validation messages', () => {
  it('names the file, the line and the problem, all problems at once', () => {
    try {
      parseLines(valid('[user.blundr]\nOops.\n[castle]\n{sna} castles.'), { file: 'bots/lines/flick.txt' });
      expect.unreachable();
    } catch (e) {
      expect((e as Error).message).toBe(
        'bots/lines/flick.txt has 2 problems. Fix them and build again:\n' +
          '  - line 19: unknown section [user.blundr]. Did you mean [user.blunder]? The sections are listed at the top of the file.\n' +
          '  - line 22: unknown placeholder {sna}. The placeholders are {san}, {opening}, {move}, {reason}, {win}.',
      );
    }
  });

  it('unknown section, with and without a close match', () => {
    expect(linesProblems(valid('[gamestart]\nHi.'))).toEqual([
      'line 19: unknown section [gamestart]. Did you mean [gameStart]? The sections are listed at the top of the file.',
    ]);
    expect(linesProblems(valid('[weather]\nRain.'))).toEqual(['line 19: unknown section [weather]. The sections are listed at the top of the file.']);
    expect(linesProblems(valid('[extra.signature]\nThere it is.'))[0]).toMatch(/^line 19: unknown section \[extra\.signature\]\./);
  });

  it('a header without its closing bracket', () => {
    expect(linesProblems(valid('[capture\nTaken.'))).toEqual([
      'line 19: "[capture" starts with [ but does not end with ]. A section name goes in [ ] on a line of its own, like [gameStart].',
    ]);
  });

  it('unknown mood, a mood on an unknown or extra section, and a mood section for a bot without moods', () => {
    expect(linesProblems(valid('[angry user.any]\nGrr.', true), true)).toEqual([
      'line 37: [angry user.any]: "angry" is not a mood. The moods are uneasy and evil, as in [evil user.any].',
    ]);
    expect(linesProblems(valid('[evil user.anny]\nGrr.', true), true)).toEqual([
      'line 37: [evil user.anny]: unknown section "user.anny". Did you mean [user.any]? The sections are listed at the top of the file.',
    ]);
    expect(linesProblems(valid('[evil extra.mate]\nGrr.', true), true)).toEqual([
      'line 37: [evil extra.mate]: unknown section "extra.mate". Extra sections have no mood: write them as [extra.<name>].',
    ]);
    expect(linesProblems(valid('[uneasy user.any]\nHm.'))).toEqual([
      'line 19: [uneasy user.any] is a mood section, but flick has no moods. Add "moods" to flick in bots/bots.json, or remove this section.',
    ]);
  });

  it('unknown placeholder, and braces that are not a placeholder', () => {
    expect(linesProblems(valid('[capture]\n{SAN} takes.'))).toEqual([
      'line 20: unknown placeholder {SAN}. The placeholders are {san}, {opening}, {move}, {reason}, {win}.',
    ]);
    expect(linesProblems(valid('[capture]\nTakes {san'))).toEqual([
      'line 20: a { or } that is not part of a placeholder. Placeholders look like {san}; other braces are not allowed.',
    ]);
    expect(linesProblems(valid('[capture]\n{} takes.'))[0]).toMatch(/^line 20: unknown placeholder \{\}\./);
  });

  it('an empty section, a section used twice and a phrase before the first section', () => {
    expect(linesProblems(valid('[capture]\n# only a comment\n\n[check]\nCheck.'))).toEqual([
      'line 19: section [capture] is empty. Write at least one phrase under it, or remove the header.',
    ]);
    expect(linesProblems(valid('[gameStart]\nAgain.'))).toEqual([
      'line 19: section [gameStart] is already used on line 1. Put all its phrases under one header.',
    ]);
    expect(linesProblems('Hello there.\n' + minimalLines(false))).toEqual([
      'line 1: this phrase is not under a section. Put a section name in [ ] above it, like [gameStart].',
    ]);
  });

  it('a missing required section, and the evil versions for a bot with moods', () => {
    expect(linesProblems(minimalLines(false).replace('[end.draw]\nA phrase for end.draw.\n', ''))).toEqual([
      'the required section [end.draw] is missing. Every bot needs it; add it with at least one phrase.',
    ]);
    expect(linesProblems(minimalLines(false), true)).toHaveLength(6);
    expect(linesProblems(minimalLines(false), true)[0]).toBe(
      'the required section [evil gameStart] is missing. Every bot with moods needs it; add it with at least one phrase.',
    );
    expect(linesProblems('')).toHaveLength(6);
  });

  it('every real lines file passes, in bots/', () => {
    expect(() => loadBotFiles(join(__dirname, '..', 'bots'))).not.toThrow();
  });
});

describe('repertoire files', () => {
  it('reads "moves -> reply" lines, the first move, move numbers, comments and blank lines', () => {
    const r = parseRepertoire('# comment\n\n-> e4\ne4 e5 -> Nf3\n1. e4 e5 2. Nf3 Nc6 -> Bb5\n1.d4 -> d5  \n﻿');
    expect(r).toEqual([
      [[], 'e4'],
      [['e4', 'e5'], 'Nf3'],
      [['e4', 'e5', 'Nf3', 'Nc6'], 'Bb5'],
      [['d4'], 'd5'],
    ]);
  });

  it('finds the reply by position, whatever the move order', () => {
    const r = parseRepertoire('Nf3 d5 g3 -> Nf6');
    const c = new Chess();
    for (const m of ['g3', 'd5', 'Nf3']) c.move(m);
    expect(repertoireMove(r, c.fen())).toBe('g8f6');
    expect(repertoireMove(r, new Chess().fen())).toBeNull();
    expect(repertoireMove([], new Chess().fen())).toBeNull();
  });

  it('names the line of a missing or doubled arrow, a missing or extra reply', () => {
    expect(repProblems('e4 e5 Nc3')).toEqual([
      'line 1: "e4 e5 Nc3" needs exactly one -> between the moves so far and the reply, like "e4 e5 -> Nc3" (or "-> e4" for the first move).',
    ]);
    expect(repProblems('e4 -> e5 -> Nf3')[0]).toMatch(/^line 1: "e4 -> e5 -> Nf3" needs exactly one ->/);
    expect(repProblems('e4 ->')).toEqual(["line 1: after -> write exactly one move, the bot's reply, got nothing."]);
    expect(repProblems('e4 -> e5 Nf3')).toEqual(['line 1: after -> write exactly one move, the bot\'s reply, got "e5 Nf3".']);
  });

  it('names the line of an illegal or unparsable move, before and after the arrow', () => {
    expect(repProblems('# x\ne4 e5 Ke3 -> Nc6')).toEqual(['line 2: move 3, "Ke3", is not a legal move in SAN after "e4 e5".']);
    expect(repProblems('Pe9 -> e5')).toEqual(['line 1: move 1, "Pe9", is not a legal move in SAN after "the start".']);
    expect(repProblems('e4 e5 -> Qxf7')).toEqual(['line 1: the reply "Qxf7" is not a legal move in SAN after "e4 e5".']);
    expect(repProblems('-> e5')).toEqual(['line 1: the reply "e5" is not a legal move in SAN after "the start".']);
  });

  it('refuses two different replies for one position, even by another move order', () => {
    expect(repProblems('Nf3 Nf6 g3 -> d5\ng3 Nf6 Nf3 -> g6')).toEqual([
      'line 2: this position already has the reply on line 1. Keep one reply per position.',
    ]);
    expect(repProblems('Nf3 Nf6 g3 -> d5\ng3 Nf6 Nf3 -> d5')).toEqual([]);
  });
});

describe('behaviour fields in bots.json: validation messages', () => {
  const entry = (over: Record<string, unknown> = {}) => ({
    id: 'flick', name: 'Flick', title: 'T', bio: 'B', style: 'speed', rating: 1500, color: '#3fc1e8', avatar: '', ...over,
  });
  const bad = (over: Record<string, unknown>) => problemsOf(() => checkBots([entry(over)]));
  const one = (over: Record<string, unknown>) => checkBots([entry(over)])[0];

  it('talk: "every move" or "1 in N"', () => {
    expect(one({ talk: 'every move' }).talkEvery).toBe(1);
    expect(one({ talk: '1 in 5' }).talkEvery).toBe(5);
    expect(one({}).talkEvery).toBe(3);
    for (const t of ['always', '1 in 1', '1 in 11', '2 in 3', 3]) {
      expect(bad({ talk: t })).toEqual([`entry 1 ("flick"), field "talk": must be "every move" or "1 in N" with N from 2 to 10 (like "1 in 3"), got ${JSON.stringify(t)}.`]);
    }
  });

  it('moods: false, true or numbers in range', () => {
    expect(one({ moods: true }).moods).toEqual({ evilAt: 15, uneasyBelow: 40, uneasyFromMove: 25 });
    expect(one({ moods: { uneasyFromMove: 30 } }).moods).toEqual({ evilAt: 15, uneasyBelow: 40, uneasyFromMove: 30 });
    expect(one({ moods: false }).moods).toBeNull();
    expect(bad({ moods: 'yes' })).toEqual(['entry 1 ("flick"), field "moods": must be false (no moods), true (moods with the default numbers) or { } with numbers, got "yes".']);
    expect(bad({ moods: { evilAt: 150 } })).toEqual(['entry 1 ("flick"), field "moods.evilAt": must be a number from 0 to 100 (no quotes), got 150.']);
    expect(bad({ moods: { uneasyFromMove: 2.5 } })).toEqual(['entry 1 ("flick"), field "moods.uneasyFromMove": must be a whole number from 1 to 1000 (no quotes), got 2.5.']);
    expect(bad({ moods: { evilAT: 10 } })).toEqual(['entry 1 ("flick"), field "moods.evilAT": unknown field. Allowed fields in "moods": evilAt, uneasyBelow, uneasyFromMove.']);
  });

  it('fullStrengthAfterBlunder: true or false', () => {
    expect(one({ fullStrengthAfterBlunder: true }).fullStrengthAfterBlunder).toBe(true);
    expect(bad({ fullStrengthAfterBlunder: 'true' })).toEqual(['entry 1 ("flick"), field "fullStrengthAfterBlunder": must be true or false (no quotes), got "true".']);
  });

  it('forcing: defaults, pawns to centipawns, seconds to milliseconds, and every bad value', () => {
    expect(one({ forcing: true }).forcing).toEqual({
      margin: 100, marginAfterBlunder: 30, winningFrom: 200, notLosingFrom: -50, depth: 12, lines: 5, thinkMs: [600, 1800],
      weights: { check: 3, capture: 2, sacrifice: 3, rookSacrifice: 4, kingZone: 1, pawnStorm: 1, quietRetreat: -2, simplifyingTrade: -2, closerToKing: 1 },
    });
    expect(one({ forcing: { margin: 0.5, think: [0, 0], weights: { check: 5 } } }).forcing).toMatchObject({ margin: 50, thinkMs: [0, 0], weights: { check: 5, capture: 2 } });
    expect(bad({ forcing: { margin: '1' } })).toEqual(['entry 1 ("flick"), field "forcing.margin": must be a number from 0 to 10 (no quotes), got "1".']);
    expect(bad({ forcing: { depth: 50 } })).toEqual(['entry 1 ("flick"), field "forcing.depth": must be a whole number from 1 to 30 (no quotes), got 50.']);
    expect(bad({ forcing: { lines: 0 } })).toEqual(['entry 1 ("flick"), field "forcing.lines": must be a whole number from 1 to 10 (no quotes), got 0.']);
    expect(bad({ forcing: { think: [2, 1] } })).toEqual([
      'entry 1 ("flick"), field "forcing.think": must be [shortest, longest] in seconds, two numbers from 0 to 10 with the shortest first, like [0.6, 1.8], got [2,1].',
    ]);
    expect(bad({ forcing: { weights: { check: 1.5, tempo: 1 } } })).toEqual([
      'entry 1 ("flick"), field "forcing.weights.tempo": unknown field. Allowed fields in "forcing.weights": check, capture, sacrifice, rookSacrifice, kingZone, pawnStorm, quietRetreat, simplifyingTrade, closerToKing.',
      'entry 1 ("flick"), field "forcing.weights.check": must be a whole number from -100 to 100 (no quotes), got 1.5.',
    ]);
    expect(bad({ forcing: { weights: 3 } })).toEqual(['entry 1 ("flick"), field "forcing.weights": must be { } with numbers, like { "check": 3 }, got 3.']);
    expect(bad({ forcing: { marign: 1 } })[0]).toMatch(/field "forcing\.marign": unknown field\. Allowed fields in "forcing": margin, marginAfterBlunder, winningFrom, notLosingFrom, depth, lines, think, weights\.$/);
  });

  it('repertoire: a .txt file name in bots/repertoire/ that exists', () => {
    const exists = (f: string) => f === 'chess.txt';
    expect(problemsOf(() => checkBots([entry({ repertoire: 'chess.txt' })], { repertoireExists: exists }))).toEqual([]);
    expect(problemsOf(() => checkBots([entry({ repertoire: 'Chess.txt' })], { repertoireExists: exists }))).toEqual([
      'entry 1 ("flick"), field "repertoire": file not found: bots/repertoire/Chess.txt. Check the spelling and the upper and lower case letters.',
    ]);
    expect(bad({ repertoire: '../chess.txt' })[0]).toMatch(/field "repertoire": "..\/chess.txt" must be just the file name inside bots\/repertoire\//);
    expect(bad({ repertoire: 'chess.pgn' })).toEqual(['entry 1 ("flick"), field "repertoire": "chess.pgn" must be a .txt file in bots/repertoire/.']);
    expect(bad({ repertoire: true })).toEqual(['entry 1 ("flick"), field "repertoire": must be a file name in quotes, or "" for none, got true.']);
  });

  it('info and tag: text, with a length limit', () => {
    expect([one({ info: ' Plays fast. ', tag: 'Blitz' }).info, one({ tag: 'Blitz' }).tag]).toEqual(['Plays fast.', 'Blitz']);
    expect(bad({ tag: 'x'.repeat(25) })).toEqual(['entry 1 ("flick"), field "tag": is 25 characters long; the most is 24.']);
    expect(bad({ info: 5 })).toEqual(['entry 1 ("flick"), field "info": must be text in quotes, or "" for none, got 5.']);
  });

  it('extraLines: win chances from 0 to 100', () => {
    expect(one({ extraLines: { mateAt: 5 } }).extraLines).toEqual({ mateAt: 5, winningAt: 30 });
    expect(bad({ extraLines: { winningAt: -1 } })).toEqual(['entry 1 ("flick"), field "extraLines.winningAt": must be a number from 0 to 100 (no quotes), got -1.']);
    expect(bad({ extraLines: [] })).toEqual(['entry 1 ("flick"), field "extraLines": must be { } with numbers, like { "mateAt": 10, "winningAt": 30 }, got [].']);
  });
});

describe('a new bot added with files only (test/fixtures/new-bot)', () => {
  const dir = join(__dirname, 'fixtures', 'new-bot', 'bots');
  const { bots, profiles } = loadBotFiles(dir);
  const [hen, quill] = profiles;
  const persona = (i: number): Persona => ({ ...bots[i], avatar: null, avatarEvil: null });

  it('loads any new id that has a lines file, with its behaviour and repertoire', () => {
    expect(bots.map((b) => b.id)).toEqual(['harbor-hen', 'quiet-quill']);
    expect(hen).toMatchObject({
      talkEvery: 2,
      moods: { evilAt: 20, uneasyBelow: 40, uneasyFromMove: 25 },
      fullStrengthAfterBlunder: true,
      info: "Queen's pawn, then forcing moves.",
      tag: 'Forcing',
      extraLines: { mateAt: 10, winningAt: 25 },
      repertoire: [[[], 'd4'], [['d4', 'd5'], 'c4'], [['e4'], 'd5']],
    });
    expect(hen.forcing?.margin).toBe(100);
    expect(quill).toMatchObject({ talkEvery: 3, moods: null, fullStrengthAfterBlunder: false, forcing: null, repertoire: [], info: '', tag: '' });
  });

  it('talks from its lines file, with moods and extras', () => {
    const c = createCommentator(persona(0), 1, hen);
    expect(c.comment({ kind: 'game-start', by: 'bot', moveNumber: 0 })).toMatch(/^Cluck/);
    expect(c.comment({ kind: 'move', by: 'user', san: 'Qh5', quality: 'blunder', moveNumber: 1 })).toBe('There it is, said the hen.');
    expect(c.mood).toBe('evil');
    expect(c.userBlundered).toBe(true);
    // A swing of 30 points must be commented; the evil mood has no [evil swing.down], so [evil bot.normal].
    expect(c.comment({ kind: 'move', by: 'bot', san: 'Nf6', quality: 'good', moveNumber: 1, winBefore: 30, winAfter: 60 })).toBe('Nf6. The evil hen pecks.');
    expect(c.comment({ kind: 'game-end', by: 'bot', result: 'bot-won', reason: 'checkmate', moveNumber: 2 })).toBe('Evil, and I won.');
    const q = createCommentator(persona(1), 1, quill);
    expect(q.comment({ kind: 'game-start', by: 'bot', moveNumber: 0 })).toBe('Hello.');
    // No [capture] or [user.blunder] section: it falls back to [user.any]; no [undo]: it stays quiet.
    expect(q.comment({ kind: 'capture', by: 'user', san: 'Nxe5', quality: 'blunder', moveNumber: 1 })).toBe('Noted: Nxe5.');
    expect(q.comment({ kind: 'undo', by: 'user', moveNumber: 1 })).toBeNull();
  });

  it('plays its repertoire, then its forcing moves', async () => {
    const calls: SearchRequest[] = [];
    const sf = {
      search: async (_k: string, req: SearchRequest) => {
        calls.push(req);
        return { best: 'g1f3', lines: [{ multipv: 1, depth: 12, cp: 20, pv: ['g1f3'] }] };
      },
    } as unknown as EngineQueue;
    const bot = new BotController(sf, null);
    const play = { ...hen, forcing: { ...hen.forcing!, thinkMs: [0, 0] as [number, number] } };
    const opts = { full: false, seen: new Set<string>(), style: 'balanced' as const, rating: 1400, fallback: null };
    expect((await bot.ownMove(new Chess().fen(), play, opts)).uci).toBe('d2d4');
    expect(calls).toHaveLength(0);
    const c = new Chess();
    c.move('c4');
    expect((await bot.ownMove(c.fen(), play, opts)).uci).toBe('g1f3');
    expect(calls[0]).toMatchObject({ go: 'go depth 12 movetime 1500', multiPv: 5 });
  });

  it('is served by the build like any other bot', async () => {
    const plugin = botsPlugin();
    (plugin.configResolved as (c: unknown) => void)({ root: join(dir, '..'), base: '/chss/', command: 'build' });
    const ctx = { addWatchFile() {}, emitFile() {}, warn() {}, error: (m: string) => { throw new Error(m); } };
    const code = (await (plugin.load as (this: unknown, id: string) => Promise<string>).call(ctx, '\0' + VIRTUAL_ID)) as string;
    expect(code).toContain('"id": "harbor-hen"');
    const profilesJson = JSON.parse(code.slice(code.indexOf('export const profiles = ') + 24).replace(/;\s*$/, ''));
    expect(profilesJson).toEqual(profiles);
  });
});

describe('the build stops on a problem in any bot file', () => {
  it('stops with every problem in every file: a missing lines file first, then lines and repertoire problems, bot by bot', async () => {
    const tmp = mkdtempSync(join(tmpdir(), 'chss-botfiles-'));
    try {
      const dir = join(tmp, 'bots');
      cpSync(join(__dirname, 'fixtures', 'new-bot', 'bots'), dir, { recursive: true });
      const load = async () => {
        const plugin = botsPlugin();
        (plugin.configResolved as (c: unknown) => void)({ root: tmp, base: '/chss/', command: 'build' });
        const ctx = { addWatchFile() {}, emitFile() {}, warn() {}, error: (m: string) => { throw new Error(m); } };
        return (plugin.load as (this: unknown, id: string) => Promise<string>).call(ctx, '\0' + VIRTUAL_ID);
      };
      rmSync(join(dir, 'lines', 'quiet-quill.txt'));
      await expect(load()).rejects.toThrow('entry 2 ("quiet-quill"): its lines file bots/lines/quiet-quill.txt is missing.');
      writeFileSync(join(dir, 'lines', 'quiet-quill.txt'), minimalLines(false) + '\n[castel]\nCastled, {sna}.\n');
      writeFileSync(join(dir, 'repertoire', 'hen.txt'), '-> d4\nd4 d5 -> Ke3\n');
      await expect(load()).rejects.toThrow(
        'bots/repertoire/hen.txt has a problem. Fix it and build again:\n' +
          '  - line 2: the reply "Ke3" is not a legal move in SAN after "d4 d5".\n\n' +
          'bots/lines/quiet-quill.txt has 2 problems. Fix them and build again:\n' +
          '  - line 19: unknown section [castel]. Did you mean [castle]? The sections are listed at the top of the file.\n' +
          '  - line 20: unknown placeholder {sna}. The placeholders are {san}, {opening}, {move}, {reason}, {win}.',
      );
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('names every file that has problems', () => {
    const files = new Map<string, string>();
    try {
      // Two broken files at once: both are reported.
      throw new BotFilesError([
        new BotConfigError('bots/lines/flick.txt', ['line 3: unknown section [x]. The sections are listed at the top of the file.']),
        new BotConfigError('bots/repertoire/chess.txt', ['line 2: the reply "Ke3" is not a legal move in SAN after "e4".']),
      ]);
    } catch (e) {
      files.set('message', (e as Error).message);
    }
    expect(files.get('message')).toBe(
      'bots/lines/flick.txt has a problem. Fix it and build again:\n  - line 3: unknown section [x]. The sections are listed at the top of the file.\n\n' +
        'bots/repertoire/chess.txt has a problem. Fix it and build again:\n  - line 2: the reply "Ke3" is not a legal move in SAN after "e4".',
    );
  });
});
