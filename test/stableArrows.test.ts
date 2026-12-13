import { describe, expect, it } from 'vitest';
import type { Line } from '../src/engine/uci';
import { ArrowStabilizer, scoreValue } from '../src/engine/stableArrows';

const FEN = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';

/** One info flush: [uci, cp] per MultiPV slot, all at `depth`. */
function flush(depth: number, ...moves: [string, number | { mate: number }][]): Line[] {
  return moves.map(([uci, s], i) => ({ multipv: i + 1, depth, pv: [uci, 'a7a6'], ...(typeof s === 'number' ? { cp: s } : s) }));
}

const ucis = (s: ArrowStabilizer) => s.arrows.map((a) => a.uci);

describe('ArrowStabilizer', () => {
  it('shows nothing before depth 12, then the top three in rank order', () => {
    const s = new ArrowStabilizer();
    for (let d = 1; d < 12; d++) s.update(FEN, flush(d, ['e7e5', 20], ['c7c5', 15], ['e7e6', 5]));
    expect(s.arrows).toEqual([]);
    s.update(FEN, flush(12, ['e7e5', 20], ['c7c5', 15], ['e7e6', 5]));
    expect(s.arrows).toEqual([
      { uci: 'e7e5', rank: 1 },
      { uci: 'c7c5', rank: 2 },
      { uci: 'e7e6', rank: 3 },
    ]);
  });

  it('shows a result below depth 12 when the search is complete', () => {
    const s = new ArrowStabilizer();
    s.update(FEN, flush(5, ['e7e5', { mate: 2 }]), true);
    expect(ucis(s)).toEqual(['e7e5']);
  });

  it('keeps equal moves from swapping back and forth as the depth grows', () => {
    const s = new ArrowStabilizer();
    s.update(FEN, flush(12, ['e7e5', 20], ['c7c5', 18], ['e7e6', 5]));
    const seen = new Set<string>();
    for (let d = 13; d <= 30; d++) {
      // The engine's top move alternates every depth between two equal moves.
      const a: [string, number] = ['e7e5', 20];
      const b: [string, number] = ['c7c5', 22];
      s.update(FEN, d % 2 ? flush(d, b, a, ['e7e6', 5]) : flush(d, a, b, ['e7e6', 5]));
      seen.add(s.arrows[0].uci);
    }
    expect([...seen]).toEqual(['e7e5']);
    expect(ucis(s)).toEqual(['e7e5', 'c7c5', 'e7e6']);
  });

  it('promotes a new top move that holds the top spot for 2 depths in a row', () => {
    const s = new ArrowStabilizer();
    s.update(FEN, flush(12, ['e7e5', 20], ['c7c5', 18], ['e7e6', 5]));
    s.update(FEN, flush(13, ['c7c5', 25], ['e7e5', 20], ['e7e6', 5]));
    expect(s.arrows[0].uci).toBe('e7e5'); // one depth is not enough (margin 5 < 15)
    s.update(FEN, flush(14, ['c7c5', 26], ['e7e5', 20], ['e7e6', 5]));
    expect(ucis(s)).toEqual(['c7c5', 'e7e5', 'e7e6']);
  });

  it('promotes at once when the new move is better by 15 cp or more', () => {
    const s = new ArrowStabilizer();
    s.update(FEN, flush(12, ['e7e5', 20], ['c7c5', 18], ['e7e6', 5]));
    s.update(FEN, flush(13, ['c7c5', 40], ['e7e5', 25], ['e7e6', 5]));
    expect(s.arrows[0].uci).toBe('c7c5');
  });

  it('promotes at once on a mate change', () => {
    const s = new ArrowStabilizer();
    s.update(FEN, flush(12, ['e7e5', 300], ['c7c5', 290], ['e7e6', 5]));
    s.update(FEN, flush(13, ['d8h4', { mate: 5 }], ['e7e5', 310], ['c7c5', 290]));
    expect(ucis(s)).toEqual(['d8h4', 'e7e5', 'c7c5']);
  });

  it('does not promote below depth 12 even with a big margin', () => {
    const s = new ArrowStabilizer({ minDepth: 12 });
    s.update(FEN, flush(12, ['e7e5', 20], ['c7c5', 18], ['e7e6', 5]));
    // A restarted search for the same position climbs from depth 1 again.
    for (let d = 1; d <= 12; d++) s.update(FEN, flush(d, ['g7g5', 500], ['e7e5', 20]));
    expect(s.arrows[0].uci).toBe('e7e5');
  });

  it('ignores repeated info for a depth it has already seen', () => {
    const s = new ArrowStabilizer();
    s.update(FEN, flush(12, ['e7e5', 20], ['c7c5', 18], ['e7e6', 5]));
    expect(s.update(FEN, flush(12, ['c7c5', 90], ['e7e5', 20], ['e7e6', 5]))).toBe(false);
    expect(s.arrows[0].uci).toBe('e7e5');
  });

  it('replaces the top move at once when it drops out of the engine lines', () => {
    const s = new ArrowStabilizer();
    s.update(FEN, flush(12, ['e7e5', 20], ['c7c5', 18], ['e7e6', 5]));
    s.update(FEN, flush(13, ['c7c5', 22], ['e7e6', 21], ['d7d5', 19]));
    expect(ucis(s)).toEqual(['c7c5', 'e7e6', 'd7d5']);
  });

  it('keeps ranks 2 and 3 in place unless the lower one is clearly better', () => {
    const s = new ArrowStabilizer();
    s.update(FEN, flush(12, ['e7e5', 30], ['c7c5', 18], ['e7e6', 10]));
    s.update(FEN, flush(13, ['e7e5', 30], ['e7e6', 19], ['c7c5', 18]));
    expect(ucis(s)).toEqual(['e7e5', 'c7c5', 'e7e6']);
    s.update(FEN, flush(14, ['e7e5', 30], ['e7e6', 40], ['c7c5', 18]));
    expect(ucis(s)).toEqual(['e7e5', 'e7e6', 'c7c5']);
  });

  it('draws at most 3 arrows, fewer when asked', () => {
    const s = new ArrowStabilizer();
    s.update(FEN, flush(12, ['e7e5', 30], ['c7c5', 18], ['e7e6', 10], ['d7d5', 5], ['g8f6', 4]));
    expect(s.arrows).toHaveLength(3);
    const one = new ArrowStabilizer();
    one.update(FEN, flush(12, ['e7e5', 30], ['c7c5', 18]), false, 1);
    expect(ucis(one)).toEqual(['e7e5']);
  });

  it('starts afresh for a new position', () => {
    const s = new ArrowStabilizer();
    s.update(FEN, flush(20, ['e7e5', 30], ['c7c5', 18]));
    s.update('8/8/8/8/8/8/8/K6k w - - 0 1', flush(5, ['a1b1', 0]));
    expect(s.arrows).toEqual([]);
  });

  it('orders scores with mates first and shorter mates better', () => {
    expect(scoreValue({ mate: 2 })).toBeGreaterThan(scoreValue({ mate: 5 }));
    expect(scoreValue({ mate: 5 })).toBeGreaterThan(scoreValue({ cp: 5000 }));
    expect(scoreValue({ mate: -5 })).toBeGreaterThan(scoreValue({ mate: -2 }));
    expect(scoreValue({ cp: -5000 })).toBeGreaterThan(scoreValue({ mate: -9 }));
  });
});
