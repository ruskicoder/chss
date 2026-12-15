import { describe, expect, it } from 'vitest';
import type { HumanEngine, HumanPolicy } from '../src/engine/human';
import { createMaiaEngine } from '../src/engine/maia';
import type { EngineQueue, SearchRequest } from '../src/engine/stockfish';
import { balancedCandidates, BotController, HumanUnavailableError, sampleTopP } from '../src/game/bot';

const moves = [
  { uci: 'e2e4', p: 0.5 },
  { uci: 'd2d4', p: 0.3 },
  { uci: 'g1f3', p: 0.16 },
  { uci: 'a2a3', p: 0.04 },
];

describe('bot move choice', () => {
  it('top-p sampling never picks moves outside the nucleus', () => {
    // Cumulative 0.5, 0.8, 0.96: a2a3 is outside top-p 0.95.
    expect(sampleTopP(moves, 0.95, () => 0)).toBe('e2e4');
    expect(sampleTopP(moves, 0.95, () => 0.6)).toBe('d2d4');
    expect(sampleTopP(moves, 0.95, () => 0.9999)).toBe('g1f3');
  });
  it('balanced candidates keep p >= 0.05, at most 5', () => {
    expect(balancedCandidates(moves)).toEqual(['e2e4', 'd2d4', 'g1f3']);
    expect(balancedCandidates([{ uci: 'a2a3', p: 0.01 }, { uci: 'h2h3', p: 0.02 }])).toEqual(['h2h3']);
  });
});

function fakeHuman(policy: HumanPolicy): HumanEngine {
  let s: ReturnType<HumanEngine['status']> = 'idle';
  return {
    status: () => s,
    onStatus: () => {},
    load: async () => {
      s = 'ready';
    },
    policy: async () => policy,
    dispose: () => {},
  };
}

function fakeSf(reply: (req: SearchRequest) => { best: string | null; lines: { pv: string[] }[] }) {
  const calls: SearchRequest[] = [];
  const sf = {
    eloRange: [1320, 3190],
    search: async (_kind: string, req: SearchRequest) => {
      calls.push(req);
      return reply(req);
    },
  } as unknown as EngineQueue;
  return { sf, calls };
}

const FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

describe('BotController', () => {
  it('Speed plays the most likely human move at once', async () => {
    const { sf, calls } = fakeSf(() => ({ best: null, lines: [] }));
    const bot = new BotController(sf, fakeHuman({ moves, wdl: [0.3, 0.3, 0.4] }));
    expect(await bot.move(FEN, 'speed', 1500, null)).toEqual({ uci: 'e2e4', source: 'maia' });
    expect(calls).toHaveLength(0);
  });

  it('Balanced asks Stockfish to score the human candidates', async () => {
    const { sf, calls } = fakeSf(() => ({ best: 'g1f3', lines: [{ pv: ['g1f3'] }, { pv: ['e2e4'] }] }));
    const bot = new BotController(sf, fakeHuman({ moves, wdl: [0.3, 0.3, 0.4] }));
    expect((await bot.move(FEN, 'balanced', 1500, null)).uci).toBe('g1f3');
    expect(calls[0].go).toBe('go depth 10 movetime 1500 searchmoves e2e4 d2d4 g1f3');
    expect(calls[0].multiPv).toBe(3);
  });

  it('God uses Stockfish at full strength and ignores the rating', async () => {
    const { sf, calls } = fakeSf(() => ({ best: 'e2e4', lines: [] }));
    const bot = new BotController(sf, null);
    expect(await bot.move(FEN, 'god', 600, null)).toEqual({ uci: 'e2e4', source: 'stockfish' });
    expect(calls[0]).toMatchObject({ go: 'go movetime 1500' });
    expect(calls[0].options).toBeUndefined();
  });

  it('reports the Maia stub as unavailable', async () => {
    const { sf } = fakeSf(() => ({ best: 'e2e4', lines: [] }));
    const bot = new BotController(sf, createMaiaEngine('/chss/'));
    await expect(bot.move(FEN, 'human', 1500, null)).rejects.toBeInstanceOf(HumanUnavailableError);
  });

  it('limited-strength fallback sets UCI_Elo inside the engine range', async () => {
    const { sf, calls } = fakeSf(() => ({ best: 'd2d4', lines: [] }));
    const bot = new BotController(sf, createMaiaEngine('/chss/'));
    expect((await bot.move(FEN, 'human', 900, 'limited')).source).toBe('stockfish-limited');
    expect(calls[0].options).toEqual({ UCI_LimitStrength: 'true', UCI_Elo: '1320' });
  });
});
