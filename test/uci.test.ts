import { describe, expect, it } from 'vitest';
import { formatScore, parseBestMove, parseInfo, toWhite } from '../src/engine/uci';

describe('parseInfo', () => {
  it('parses a cp line with multipv', () => {
    const l = parseInfo(
      'info depth 20 seldepth 27 multipv 2 score cp -35 nodes 1234567 nps 1200000 hashfull 400 tbhits 0 time 1000 pv e7e5 g1f3 b8c6',
    );
    expect(l).toEqual({ multipv: 2, depth: 20, cp: -35, pv: ['e7e5', 'g1f3', 'b8c6'] });
  });

  it('parses a mate score', () => {
    expect(parseInfo('info depth 10 seldepth 2 multipv 1 score mate 1 nodes 30 nps 3000 time 10 pv d1d8')).toEqual({
      multipv: 1,
      depth: 10,
      mate: 1,
      pv: ['d1d8'],
    });
    expect(parseInfo('info depth 5 score mate -3 pv a1a2 b1b2')?.mate).toBe(-3);
  });

  it('defaults multipv to 1 and keeps bounds', () => {
    const l = parseInfo('info depth 12 seldepth 15 score cp 20 lowerbound nodes 1 pv e2e4');
    expect(l).toEqual({ multipv: 1, depth: 12, cp: 20, bound: 'lower', pv: ['e2e4'] });
    expect(parseInfo('info depth 12 score cp 20 upperbound pv e2e4')?.bound).toBe('upper');
  });

  it('parses promotions in the pv', () => {
    expect(parseInfo('info depth 3 score cp 900 pv b7b8q a2b2')?.pv).toEqual(['b7b8q', 'a2b2']);
  });

  it('ignores lines without score or pv, and other output', () => {
    expect(parseInfo('info depth 1 currmove e2e4 currmovenumber 1')).toBeNull();
    expect(parseInfo('info string NNUE evaluation using nn-61e7af4bb97d.nnue')).toBeNull();
    expect(parseInfo('info depth 0 score mate 0')).toBeNull();
    expect(parseInfo('bestmove e2e4')).toBeNull();
    expect(parseInfo('readyok')).toBeNull();
  });
});

describe('parseBestMove', () => {
  it('parses bestmove with and without ponder', () => {
    expect(parseBestMove('bestmove e2e4 ponder e7e5')).toEqual({ best: 'e2e4', ponder: 'e7e5' });
    expect(parseBestMove('bestmove e7e8q')).toEqual({ best: 'e7e8q' });
  });
  it('returns null best for (none)', () => {
    expect(parseBestMove('bestmove (none)')).toEqual({ best: null });
  });
  it('ignores other lines', () => {
    expect(parseBestMove('info depth 1')).toBeNull();
  });
});

describe('score helpers', () => {
  it('flips scores to White', () => {
    expect(toWhite({ cp: 30 }, true)).toEqual({ cp: 30 });
    expect(toWhite({ cp: 30 }, false)).toEqual({ cp: -30 });
    expect(toWhite({ mate: 2 }, false)).toEqual({ mate: -2 });
  });
  it('formats scores', () => {
    expect(formatScore({ cp: 45 })).toBe('+0.45');
    expect(formatScore({ cp: -120 })).toBe('-1.20');
    expect(formatScore({ cp: 0 })).toBe('0.00');
    expect(formatScore({ mate: 3 })).toBe('M3');
    expect(formatScore({ mate: -2 })).toBe('-M2');
  });
});
