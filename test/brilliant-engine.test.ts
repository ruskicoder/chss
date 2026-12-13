// Stockfish-backed check of the Brilliant label. Runs only with CHSS_ENGINE=1
// (npm run check:brilliant), since a deep search per position takes time.
// CHSS_DEPTH sets the search depth (default 18, never below SAC_FIRM_DEPTH).

import { writeFileSync } from 'node:fs';
import { Chess } from 'chess.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { formatScore, toWhite, type Line } from '../src/engine/uci';
import { Coach, LABEL_NAME, SAC_FIRM_DEPTH } from '../src/game/coach';
import { GameStore } from '../src/game/store';
import { CASES } from './fixtures/brilliant';
import { NodeEngine } from './fixtures/uci-engine';

const run = process.env.CHSS_ENGINE === '1' && NodeEngine.available();
const DEPTH = Math.max(Number(process.env.CHSS_DEPTH) || 18, SAC_FIRM_DEPTH);

describe.runIf(run)('Brilliant with Stockfish 19 lite at depth ' + DEPTH, () => {
  let sf: NodeEngine;
  const rows: string[] = [];
  const dump: Record<string, { before: Line[]; after: Line[] }> = {};
  beforeAll(async () => {
    sf = new NodeEngine();
    await sf.init();
  }, 30000);
  afterAll(() => {
    sf?.quit();
    console.log(['', ...rows].join('\n'));
    // CHSS_ENGINE_DUMP=file writes the engine lines, for test/fixtures/brilliant-lines.json.
    if (process.env.CHSS_ENGINE_DUMP) writeFileSync(process.env.CHSS_ENGINE_DUMP, JSON.stringify(dump, null, 1) + '\n');
  });

  for (const c of CASES) {
    it(c.name, async () => {
      const store = new GameStore();
      store.mode = 'manual';
      store.load(c.fen);
      const coach = new Coach(store, async () => {});
      const before: Line[] = await sf.search(c.fen, DEPTH, 2);
      coach.record(c.fen, before);
      const rec = store.play(c.uci)!;
      expect(rec).toBeTruthy();
      const game = new Chess(rec.fenAfter);
      let after: Line[] = [];
      if (!game.isGameOver()) {
        after = await sf.search(rec.fenAfter, DEPTH, 1);
        coach.record(rec.fenAfter, after);
      }
      coach.update(null);
      dump[c.fen + ' ' + c.uci] = { before, after };
      const wtm = c.fen.split(' ')[1] === 'w';
      const best = before[0];
      const san = (fen: string, uci: string) => new Chess(fen).move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }).san;
      rows.push(
        [
          (c.brilliant ? 'want !! ' : 'want -- ') + `${rec.san.padEnd(6)} -> ${(rec.label ? LABEL_NAME[rec.label] : '?').padEnd(10)}`,
          `best ${san(c.fen, best.pv[0])} ${formatScore(toWhite(best, wtm))}`,
          before[1] ? `2nd ${san(c.fen, before[1].pv[0])} ${formatScore(toWhite(before[1], wtm))}` : '',
          `d${best.depth}/${after[0]?.depth ?? '-'}`,
          after[0] ? `after ${formatScore(toWhite(after[0], !wtm))} pv ${after[0].pv.slice(0, 4).join(' ')}` : 'after: game over',
          `| ${c.name}`,
        ].join('  '),
      );
      expect(rec.provisional).toBe(false);
      if (c.brilliant) expect(rec.label).toBe('brilliant');
      else expect(rec.label).not.toBe('brilliant');
    }, 180000);
  }
});
