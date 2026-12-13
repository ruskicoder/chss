// BotController: picks the bot's move for each style.
//
// | Style    | Engine                | Rule                                                       | Delay       |
// | Human    | Maia at rating R      | Sample from the policy (temperature 1, top-p 0.95)         | 0.6 to 2 s  |
// | Balanced | Maia, then Stockfish  | Maia moves with p >= 0.05 (max 5), Stockfish picks the best | 0.6 to 2 s  |
// | Speed    | Maia at rating R      | The most likely move (temperature 0)                       | none        |
// | God      | Stockfish             | Best move, movetime 1500, rating ignored                   | none        |
//
// If Maia is not available the Maia styles fall back to Stockfish with
// UCI_LimitStrength at the chosen rating (or God, if the user picks it).

import type { HumanEngine, HumanMove } from '../engine/human';
import type { EngineQueue } from '../engine/stockfish';
import type { Uci } from '../engine/uci';
import type { BotStyle } from '../settings';

export type Fallback = 'limited' | 'god';

export interface BotMove {
  uci: Uci;
  /** Which engine chose the move, for the status line. */
  source: 'maia' | 'stockfish' | 'stockfish-limited';
}

export class HumanUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'HumanUnavailableError';
  }
}

export const MAIA_STYLES: BotStyle[] = ['human', 'balanced', 'speed'];

/** Samples a move with top-p (nucleus) sampling at temperature 1. */
export function sampleTopP(moves: HumanMove[], topP: number, rand: () => number = Math.random): Uci {
  if (!moves.length) throw new Error('no moves');
  const sorted = [...moves].sort((a, b) => b.p - a.p);
  const pool: HumanMove[] = [];
  let mass = 0;
  for (const m of sorted) {
    pool.push(m);
    mass += m.p;
    if (mass >= topP) break;
  }
  let r = rand() * mass;
  for (const m of pool) {
    r -= m.p;
    if (r <= 0) return m.uci;
  }
  return pool[pool.length - 1].uci;
}

/** Candidates for the Balanced style: p >= 0.05, at most 5, at least the top move. */
export function balancedCandidates(moves: HumanMove[]): Uci[] {
  const sorted = [...moves].sort((a, b) => b.p - a.p);
  const c = sorted.filter((m) => m.p >= 0.05).slice(0, 5);
  return (c.length ? c : sorted.slice(0, 1)).map((m) => m.uci);
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new DOMException('aborted', 'AbortError'));
    const t = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => {
      clearTimeout(t);
      reject(new DOMException('aborted', 'AbortError'));
    });
  });
}

export class BotController {
  constructor(
    private sf: EngineQueue,
    private human: HumanEngine | null,
  ) {}

  /** Makes sure Maia is loaded. Rejects with HumanUnavailableError if it cannot be. */
  async ensureHuman(): Promise<HumanEngine> {
    const h = this.human;
    if (!h) throw new HumanUnavailableError('The human model is not part of this build.');
    if (h.status() === 'ready') return h;
    try {
      await h.load();
    } catch (e) {
      throw new HumanUnavailableError((e as Error)?.message || String(e));
    }
    return h;
  }

  async move(fen: string, style: BotStyle, rating: number, fallback: Fallback | null, signal?: AbortSignal): Promise<BotMove> {
    const t0 = Date.now();
    const thinkDelay = async () => {
      const target = 600 + Math.random() * 1400;
      const left = target - (Date.now() - t0);
      if (left > 0) await sleep(left, signal);
    };

    if (style === 'god' || (MAIA_STYLES.includes(style) && fallback === 'god')) {
      const r = await this.sf.search('bot', { fen, go: 'go movetime 1500', multiPv: 1 });
      if (!r.best) throw new Error('no legal move');
      return { uci: r.best, source: 'stockfish' };
    }

    if (fallback === 'limited') {
      const [lo, hi] = this.sf.eloRange;
      const elo = Math.max(lo, Math.min(hi, Math.round(rating)));
      const r = await this.sf.search('bot', {
        fen,
        go: 'go movetime 800',
        multiPv: 1,
        options: { UCI_LimitStrength: 'true', UCI_Elo: String(elo) },
      });
      if (!r.best) throw new Error('no legal move');
      await thinkDelay();
      return { uci: r.best, source: 'stockfish-limited' };
    }

    const h = await this.ensureHuman();
    const policy = await h.policy(fen, rating, rating);
    if (!policy.moves.length) throw new Error('no legal move');
    if (signal?.aborted) throw new DOMException('aborted', 'AbortError');

    if (style === 'speed') return { uci: policy.moves[0].uci, source: 'maia' };

    if (style === 'human') {
      const uci = sampleTopP(policy.moves, 0.95);
      await thinkDelay();
      return { uci, source: 'maia' };
    }

    // Balanced
    const cands = balancedCandidates(policy.moves);
    let uci = cands[0];
    if (cands.length > 1) {
      const r = await this.sf.search('bot', {
        fen,
        go: 'go depth 10 searchmoves ' + cands.join(' '),
        multiPv: cands.length,
      });
      const top = r.lines.find((l) => cands.includes(l.pv[0]));
      if (top) uci = top.pv[0];
      else if (r.best && cands.includes(r.best)) uci = r.best;
    }
    await thinkDelay();
    return { uci, source: 'maia' };
  }
}
