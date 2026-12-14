// The plain files in bots/ hold exactly what the TypeScript banks and constants held before the move.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadBotFiles } from '../scripts/vite-bots-plugin.mts';
import { CHESS_MARGIN, CHESS_MARGIN_FULL, NOT_LOSING_CP, REPERTOIRE, WINNING_CP } from '../src/game/bot';
import { EVIL_AT, UNEASY_BELOW, UNEASY_FROM_MOVE } from '../src/persona/chessChar';
import { CHANCE } from '../src/persona/commentator';
import { CHESS_EXTRAS, LINES, MOOD_LINES, type MoodBank, type PhraseBank } from '../src/persona/lines';

const ROOT = join(__dirname, '..');
const { bots, profiles } = loadBotFiles(join(ROOT, 'bots'));
const byId = Object.fromEntries(profiles.map((p) => [p.id, p]));

/** A bank as section name -> phrases, the way the lines files name them. */
function flat(b: PhraseBank | MoodBank): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const [k, v] of Object.entries(b)) {
    if (Array.isArray(v)) out[k] = v;
    else for (const [k2, v2] of Object.entries(v as Record<string, string[]>)) out[`${k}.${k2}`] = v2;
  }
  return out;
}

const EXTRA_NAMES: Record<string, string> = {
  signature: 'first-blunder', hesitation: 'hesitation', passive: 'passive', blunder: 'blunder-again',
  sacrifice: 'sacrifice', rookSacrifice: 'rook-sacrifice', mate: 'mate', execution: 'winning', refuseDraw: 'draw',
};

describe('migration from TypeScript to bots/', () => {
  it('has a lines file for exactly the eight old banks', () => {
    expect(bots.map((b) => b.id).sort()).toEqual(Object.keys(LINES).sort());
  });

  it('every lines file holds exactly the old bank, line for line and in order', () => {
    for (const id of Object.keys(LINES)) {
      expect(byId[id].lines.base, id).toEqual(flat(LINES[id]));
      expect(Object.keys(byId[id].lines.base)).toEqual(Object.keys(flat(LINES[id])));
    }
  });

  it('chess holds exactly the old uneasy, evil and extra banks; the others have none', () => {
    expect(byId.chess.lines.uneasy).toEqual(flat(MOOD_LINES.chess.uneasy));
    expect(byId.chess.lines.evil).toEqual(flat(MOOD_LINES.chess.evil));
    expect(byId.chess.lines.extra).toEqual(Object.fromEntries(Object.entries(CHESS_EXTRAS).map(([k, v]) => [EXTRA_NAMES[k], v])));
    for (const p of profiles.filter((x) => x.id !== 'chess')) expect([p.lines.uneasy, p.lines.evil, p.lines.extra]).toEqual([{}, {}, {}]);
  });

  it('the repertoire file holds exactly the old repertoire', () => {
    expect(byId.chess.repertoire.map(([m, r]) => [m.join(' '), r])).toEqual(REPERTOIRE);
  });

  it('the behaviour fields hold exactly the old numbers and text', () => {
    const appTs = readFileSync(join(ROOT, 'src/ui/app.ts'), 'utf8');
    const chessInfo = /const CHESS_INFO = '([^']*)';/.exec(appTs)![1];
    const c = byId.chess;
    expect(c.talkEvery).toBe(1);
    expect(c.moods).toEqual({ evilAt: EVIL_AT, uneasyBelow: UNEASY_BELOW, uneasyFromMove: UNEASY_FROM_MOVE });
    expect(c.fullStrengthAfterBlunder).toBe(true);
    expect(c.forcing).toEqual({
      margin: CHESS_MARGIN,
      marginAfterBlunder: CHESS_MARGIN_FULL,
      winningFrom: WINNING_CP,
      notLosingFrom: NOT_LOSING_CP,
      depth: 12,
      lines: 5,
      thinkMs: [600, 1800],
      weights: { check: 3, capture: 2, sacrifice: 3, rookSacrifice: 4, kingZone: 1, pawnStorm: 1, quietRetreat: -2, simplifyingTrade: -2, closerToKing: 1 },
    });
    expect([c.info, c.tag]).toEqual([chessInfo, 'Gambits']);
    expect(appTs).toContain("`${settings.rating} · Gambits`");
    expect(c.extraLines).toEqual({ mateAt: 10, winningAt: 30 });
    for (const p of profiles.filter((x) => x.id !== 'chess')) {
      expect(1 / p.talkEvery).toBe(CHANCE);
      expect([p.moods, p.fullStrengthAfterBlunder, p.forcing, p.repertoire, p.info, p.tag]).toEqual([null, false, null, [], '', '']);
    }
  });
});
