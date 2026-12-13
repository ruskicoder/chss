// The Brilliant label on real positions, through the real Coach, with engine
// lines recorded from Stockfish 19 lite at depth 18 (npm run check:brilliant
// with CHSS_ENGINE_DUMP=test/fixtures/brilliant-lines.json re-records them).

import { Chess } from 'chess.js';
import { describe, expect, it } from 'vitest';
import type { Line } from '../src/engine/uci';
import { Coach } from '../src/game/coach';
import { GameStore } from '../src/game/store';
import { CASES } from './fixtures/brilliant';
import recorded from './fixtures/brilliant-lines.json';

const LINES = recorded as Record<string, { before: Line[]; after: Line[] }>;

describe('Brilliant positions', () => {
  it('every FEN is legal and, for game positions, is what the game moves reach', () => {
    for (const c of CASES) {
      const game = new Chess(c.fen);
      expect(game.moves({ verbose: true }).some((m) => m.from + m.to + (m.promotion ?? '') === c.uci), c.name).toBe(true);
      if (c.moves) {
        const replay = new Chess();
        for (const san of c.moves.replace(/\d+\./g, ' ').trim().split(/\s+/)) replay.move(san);
        expect(replay.fen(), c.name).toBe(c.fen);
      }
    }
  });

  it('has at least 4 positions that are Brilliant and 4 that are not', () => {
    expect(CASES.filter((c) => c.brilliant).length).toBeGreaterThanOrEqual(4);
    expect(CASES.filter((c) => !c.brilliant).length).toBeGreaterThanOrEqual(4);
  });

  for (const c of CASES) {
    it(`${c.brilliant ? 'Brilliant' : 'not Brilliant'}: ${c.name}`, () => {
      const lines = LINES[c.fen + ' ' + c.uci];
      expect(lines, 'recorded engine lines').toBeTruthy();
      const store = new GameStore();
      store.mode = 'manual';
      store.load(c.fen);
      const coach = new Coach(store, async () => {});
      coach.record(c.fen, lines.before);
      const rec = store.play(c.uci)!;
      if (lines.after.length) coach.record(rec.fenAfter, lines.after);
      coach.update(null);
      expect(rec.provisional).toBe(false);
      if (c.brilliant) expect(rec.label).toBe('brilliant');
      else expect(rec.label).not.toBe('brilliant');
    });
  }
});
