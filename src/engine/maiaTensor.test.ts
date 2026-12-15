// Tests for the Maia-3 input port (src/engine/maiaTensor.ts) and, at the end,
// for the Maia client (src/engine/maia.ts) against a fake worker.
// The first three cases are ported from CSSLab/maia-platform-frontend,
// src/lib/engine/tensor.test.ts (GPL-3.0).

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Chess } from 'chess.js';
import { MAIA_DOWNLOAD_SIZE, MAIA_MESSAGES, MAIA_MODEL_BYTES, MAIA_MODEL_VERSION, MAIA_SOURCE, createMaiaEngine } from './maia';
import type { HumanEngineStatus } from './human';
import {
  MAIA3_MOVE_COUNT,
  allMovesMaia3,
  allMovesMaia3Reversed,
  boardToMaia3Tokens,
  clampMaiaElo,
  decodeMaia3,
  maia3ValueSoftmax,
  mirrorFEN,
  mirrorMove,
  preprocessMaia3,
} from './maiaTensor';

const sum = (values: Float32Array) => values.reduce((a, b) => a + b, 0);
const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const AFTER_E4 = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1';

// Square index as Maia-3 numbers them: a1 = 0 ... h8 = 63.
const sq = (name: string) => (name.charCodeAt(0) - 97) + (Number(name[1]) - 1) * 8;
// Piece channels: white P N B R Q K = 0..5, black p n b r q k = 6..11.
const CH = { P: 0, N: 1, B: 2, R: 3, Q: 4, K: 5, p: 6, n: 7, b: 8, r: 9, q: 10, k: 11 } as const;
const token = (t: Float32Array, square: string, piece: keyof typeof CH) => t[sq(square) * 12 + CH[piece]];

describe('preprocessMaia3 (ported from Maia)', () => {
  const fens = [
    'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
    'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1',
    'r1bqkb1r/pppp1ppp/2n2n2/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4',
    '8/P7/8/8/8/8/6k1/4K3 w - - 0 1',
    'r3k2r/8/8/8/8/8/8/R3K2R b KQkq - 0 1',
  ];

  it('marks every legal move, for either side to move', () => {
    for (const fen of fens) {
      const { boardTokens, legalMoves } = preprocessMaia3(fen);
      expect(boardTokens.length).toBe(64 * 12);
      expect(sum(legalMoves)).toBe(new Chess(fen).moves().length);
    }
  });

  it('returns the same inputs for a position asked for again', () => {
    expect(preprocessMaia3(fens[2])).toBe(preprocessMaia3(fens[2]));
  });

  it('computes the same inputs once a position has left the cache', () => {
    const first = preprocessMaia3(fens[3]);
    const tokens = Array.from(first.boardTokens);
    const legal = Array.from(first.legalMoves);
    const chess = new Chess();
    for (const move of ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'a6', 'Ba4', 'Nf6', 'O-O', 'Be7']) {
      chess.move(move);
      preprocessMaia3(chess.fen());
    }
    const again = preprocessMaia3(fens[3]);
    expect(again).not.toBe(first);
    expect(Array.from(again.boardTokens)).toEqual(tokens);
    expect(Array.from(again.legalMoves)).toEqual(legal);
  });
});

describe('move tables', () => {
  it('has 4352 moves and the reversed table is its exact inverse', () => {
    expect(MAIA3_MOVE_COUNT).toBe(4352);
    expect(Object.keys(allMovesMaia3Reversed)).toHaveLength(4352);
    for (const [uci, index] of Object.entries(allMovesMaia3)) {
      expect(allMovesMaia3Reversed[String(index)]).toBe(uci);
    }
  });
});

describe('boardToMaia3Tokens', () => {
  it('encodes the start position', () => {
    const t = boardToMaia3Tokens(START);
    expect(sum(t)).toBe(32);
    const back = 'RNBQKBNR';
    for (let f = 0; f < 8; f++) {
      const file = 'abcdefgh'[f];
      expect(token(t, `${file}1`, back[f] as keyof typeof CH)).toBe(1);
      expect(token(t, `${file}2`, 'P')).toBe(1);
      expect(token(t, `${file}7`, 'p')).toBe(1);
      expect(token(t, `${file}8`, back[f].toLowerCase() as keyof typeof CH)).toBe(1);
    }
    // Each occupied square has exactly one channel set; ranks 3 to 6 are empty.
    for (let s = 0; s < 64; s++) {
      const n = sum(t.subarray(s * 12, s * 12 + 12));
      expect(n).toBe(s < 16 || s >= 48 ? 1 : 0);
    }
    // Spot checks of the layout: a1 rook is index 3, e1 king is 4 * 12 + 5.
    expect(t[3]).toBe(1);
    expect(t[4 * 12 + 5]).toBe(1);
    expect(t[63 * 12 + 9]).toBe(1); // h8 black rook
  });
});

describe('mirroring', () => {
  it('mirrors a Black-to-move position into White to move', () => {
    expect(mirrorFEN(AFTER_E4)).toBe('rnbqkbnr/pppp1ppp/8/4p3/8/8/PPPPPPPP/RNBQKBNR w KQkq e6 0 1');
    expect(mirrorFEN(mirrorFEN(AFTER_E4))).toBe(AFTER_E4);
    expect(mirrorFEN('4k3/8/8/8/8/8/8/R3K3 b Qk - 3 40')).toBe('r3k3/8/8/8/8/8/8/4K3 w Kq - 3 40');
  });

  it('feeds the mirrored board when Black is to move', () => {
    const { boardTokens: t, mirrored, legalMoves } = preprocessMaia3(AFTER_E4);
    expect(mirrored).toBe(true);
    // Black's pieces become White's, on the mirrored ranks.
    expect(token(t, 'e1', 'K')).toBe(1);
    expect(token(t, 'd1', 'Q')).toBe(1);
    expect(token(t, 'e2', 'P')).toBe(1);
    // White's e4 pawn is now a black pawn on e5, and e2 (now e7) is empty.
    expect(token(t, 'e5', 'p')).toBe(1);
    expect(token(t, 'e7', 'p')).toBe(0);
    expect(token(t, 'e8', 'k')).toBe(1);
    // Black's e7e5 is asked for as e2e4.
    expect(legalMoves[allMovesMaia3.e2e4]).toBe(1);
    expect(legalMoves[allMovesMaia3.e7e5]).toBe(0);
  });

  it('mirrors castling and promotion moves', () => {
    expect(mirrorMove('e8g8')).toBe('e1g1');
    expect(mirrorMove('e8c8')).toBe('e1c1');
    expect(mirrorMove('e1g1')).toBe('e8g8');
    expect(mirrorMove('e2e1q')).toBe('e7e8q');
    expect(mirrorMove('a2b1n')).toBe('a7b8n');
    expect(mirrorMove('h7h8r')).toBe('h2h1r');
    expect(mirrorMove(mirrorMove('g7f8b'))).toBe('g7f8b');
  });
});

describe('every legal move maps to a policy index', () => {
  const samples = [
    // start
    START,
    // Black to move, with an en passant capture available (d4xe3 after e2e4)
    'rnbqkbnr/ppp1pppp/8/8/3pP3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 3',
    // both sides can castle both ways, Black to move
    'r3k2r/pppq1ppp/2npbn2/4p3/4P3/2NPBN2/PPPQ1PPP/R3K2R b KQkq - 4 8',
    // White promotes, with captures and underpromotions
    'r1n1k3/1P6/8/8/8/8/6p1/4K2R w K - 0 40',
    // Black promotes, with captures and underpromotions
    '4k3/8/8/8/8/8/1p4p1/R1N1K2R b K - 0 40',
  ];

  for (const fen of samples) {
    it(fen, () => {
      const chess = new Chess(fen);
      const black = chess.turn() === 'b';
      const moves = chess.moves({ verbose: true });
      expect(moves.length).toBeGreaterThan(0);
      for (const m of moves) {
        const uci = m.from + m.to + (m.promotion ?? '');
        const index = allMovesMaia3[black ? mirrorMove(uci) : uci];
        expect(index, uci).toBeTypeOf('number');
      }
      const inputs = preprocessMaia3(fen);
      expect(inputs.legalIndices).toHaveLength(moves.length);
      // The policy decoded from flat logits gives back exactly the legal moves.
      const policy = decodeMaia3(inputs, new Float32Array(MAIA3_MOVE_COUNT), [0, 0, 0]);
      expect(policy.moves.map((m) => m.uci).sort()).toEqual(
        moves.map((m) => m.from + m.to + (m.promotion ?? '')).sort(),
      );
    });
  }
});

describe('decodeMaia3', () => {
  it('masks illegal moves, applies softmax and un-mirrors for Black', () => {
    const inputs = preprocessMaia3(AFTER_E4);
    const logits = new Float32Array(MAIA3_MOVE_COUNT);
    logits[allMovesMaia3.e7e5] = 50; // illegal on the mirrored board: ignored
    logits[allMovesMaia3.c2c4] = 3; // Black's c7c5
    logits[allMovesMaia3.e2e4] = 2; // Black's e7e5
    const { moves, wdl } = decodeMaia3(inputs, logits, [0, 0, Math.log(2)]);
    expect(moves).toHaveLength(20);
    expect(moves[0].uci).toBe('c7c5');
    expect(moves[1].uci).toBe('e7e5');
    expect(moves.reduce((s, m) => s + m.p, 0)).toBeCloseTo(1, 6);
    const rest = 18 + Math.exp(2) + Math.exp(3);
    expect(moves[0].p).toBeCloseTo(Math.exp(3) / rest, 6);
    expect(moves[2].p).toBeCloseTo(1 / rest, 6);
    for (let i = 1; i < moves.length; i++) expect(moves[i - 1].p).toBeGreaterThanOrEqual(moves[i].p);
    expect(wdl[0]).toBeCloseTo(0.25, 6);
    expect(wdl[1]).toBeCloseTo(0.25, 6);
    expect(wdl[2]).toBeCloseTo(0.5, 6);
  });

  it('returns Black castling moves in real coordinates', () => {
    const inputs = preprocessMaia3('r3k2r/8/8/8/8/8/8/R3K2R b KQkq - 0 1');
    const logits = new Float32Array(MAIA3_MOVE_COUNT);
    logits[allMovesMaia3.e1g1] = 10;
    const { moves } = decodeMaia3(inputs, logits, [0, 0, 0]);
    expect(moves[0].uci).toBe('e8g8');
    expect(moves.map((m) => m.uci)).toContain('e8c8');
  });

  it('returns no moves for checkmate', () => {
    const mate = 'rnb1kbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR w KQkq - 1 3';
    const { moves, wdl } = decodeMaia3(preprocessMaia3(mate), new Float32Array(MAIA3_MOVE_COUNT), [1, 0, 0]);
    expect(moves).toEqual([]);
    expect(wdl[0]).toBeGreaterThan(wdl[2]);
  });
});

describe('helpers', () => {
  it('softmaxes value logits', () => {
    const [l, d, w] = maia3ValueSoftmax([1000, 1000, 1000]);
    expect(l + d + w).toBeCloseTo(1, 9);
    expect(l).toBeCloseTo(1 / 3, 9);
  });

  it('clamps ratings to 600..2600', () => {
    expect(clampMaiaElo(100)).toBe(600);
    expect(clampMaiaElo(1500)).toBe(1500);
    expect(clampMaiaElo(3200)).toBe(2600);
    expect(clampMaiaElo(Number.NaN)).toBe(600);
  });

  it('rejects an invalid FEN', () => {
    expect(() => preprocessMaia3('not a fen')).toThrow();
    expect(() => preprocessMaia3('8/8/8/8/8/8/8/8 x - - 0 1')).toThrow();
  });
});

describe('Maia client with a fake worker', () => {
  type Script = (w: FakeWorker, msg: any) => void;

  class FakeWorker {
    static instances: FakeWorker[] = [];
    static script: Script = () => undefined;
    onmessage: ((e: { data: any }) => void) | null = null;
    onerror: ((e: any) => void) | null = null;
    terminated = false;
    received: any[] = [];
    constructor(public url: string) {
      FakeWorker.instances.push(this);
    }
    postMessage(msg: any) {
      this.received.push(msg);
      queueMicrotask(() => FakeWorker.script(this, msg));
    }
    send(data: any) {
      if (!this.terminated) this.onmessage?.({ data });
    }
    terminate() {
      this.terminated = true;
    }
  }

  const readyScript: Script = (w, msg) => {
    if (msg.type === 'load') {
      w.send({ type: 'status', status: 'loading' });
      w.send({ type: 'status', status: 'downloading' });
      w.send({ type: 'progress', progress: 42 });
      w.send({ type: 'progress', progress: 100 });
      w.send({ type: 'status', status: 'loading' });
      w.send({ type: 'status', status: 'ready', memoryBytes: 150 * 2 ** 20 });
    } else if (msg.type === 'inference') {
      const move = new Float32Array(MAIA3_MOVE_COUNT);
      move[allMovesMaia3.e2e4] = 5; // e2e4 for White, e7e5 for Black (mirrored)
      move[allMovesMaia3.d2d4] = 4;
      w.send({ type: 'inference-result', id: msg.id, logitsMove: move.buffer, logitsValue: Float32Array.of(0, 0, 0).buffer });
    }
  };

  beforeEach(() => {
    FakeWorker.instances = [];
    FakeWorker.script = readyScript;
    vi.stubGlobal('Worker', FakeWorker);
    vi.stubGlobal('location', { href: 'https://example.org/chss/play' });
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  describe('createMaiaEngine', () => {
    it('loads from the site base and reports status and progress', async () => {
      const engine = createMaiaEngine('/chss/');
      const events: [HumanEngineStatus, number | undefined][] = [];
      engine.onStatus((s, p) => events.push([s, p]));
      expect(engine.status()).toBe('idle');
      await engine.load();
      expect(engine.status()).toBe('ready');
      const [w] = FakeWorker.instances;
      expect(w.url).toBe('https://example.org/chss/maia-worker.js');
      expect(w.received[0]).toMatchObject({
        type: 'load',
        modelUrl: 'https://example.org/chss/maia3/maia3_simplified.onnx',
        expectedBytes: MAIA_MODEL_BYTES,
      });
      expect(events).toEqual([
        ['loading', undefined],
        ['downloading', 0],
        ['downloading', 42],
        ['downloading', 100],
        ['loading', undefined],
        ['ready', 100],
      ]);
      // A second load() is a no-op.
      await engine.load();
      expect(FakeWorker.instances).toHaveLength(1);
    });

    it('reads the model from the app in the offline app, and nothing else is asked of the worker', async () => {
      vi.stubGlobal('location', { href: 'https://localhost/' });
      const engine = createMaiaEngine('/', { kind: 'bundled' });
      await engine.load();
      const [w] = FakeWorker.instances;
      expect(w.url).toBe('https://localhost/maia-worker.js');
      expect(w.received[0]).toEqual({
        type: 'load',
        modelUrl: 'https://localhost/maia3/maia3_simplified.onnx',
        modelVersion: MAIA_MODEL_VERSION,
        expectedBytes: MAIA_MODEL_BYTES,
        bundled: true,
      });
    });

    it('downloads the model and runtime from the site in the lite app, with a local worker', async () => {
      vi.stubGlobal('location', { href: 'https://localhost/' });
      const files = [{ name: 'ort.wasm.min.js', bytes: 10 }];
      const engine = createMaiaEngine('/', { kind: 'remote', base: 'https://example.net/chss/', ortVersion: 'ort-1', ortFiles: files });
      await engine.load();
      const [w] = FakeWorker.instances;
      expect(w.url).toBe('https://localhost/maia-worker.js');
      expect(w.received[0]).toEqual({
        type: 'load',
        modelUrl: 'https://example.net/chss/maia3/maia3_simplified.onnx',
        modelVersion: MAIA_MODEL_VERSION,
        expectedBytes: MAIA_MODEL_BYTES,
        ort: { base: 'https://example.net/chss/ort/', version: 'ort-1', files },
      });
    });

    it('sends the site build no app fields', async () => {
      const engine = createMaiaEngine('/chss/');
      await engine.load();
      expect(Object.keys(FakeWorker.instances[0].received[0]).sort()).toEqual(['expectedBytes', 'modelUrl', 'modelVersion', 'type']);
      expect(MAIA_SOURCE).toEqual({ kind: 'site' });
      expect(MAIA_DOWNLOAD_SIZE).toBe('45.7 MB');
    });

    it('returns the policy un-mirrored, with clamped ratings sent to the worker', async () => {
      const engine = createMaiaEngine('/chss/');
      const white = await engine.policy('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', 1500, 1500);
      expect(white.moves[0].uci).toBe('e2e4');
      expect(white.moves[1].uci).toBe('d2d4');
      expect(white.moves).toHaveLength(20);
      expect(white.wdl.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 6);

      const black = await engine.policy('rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1', 100, 9000);
      expect(black.moves[0].uci).toBe('e7e5');
      expect(black.moves[1].uci).toBe('d7d5');
      const inference = FakeWorker.instances[0].received.filter((m) => m.type === 'inference');
      expect(inference[1]).toMatchObject({ eloSelf: 600, eloOppo: 2600 });
      expect(new Float32Array(inference[0].tokens)).toHaveLength(64 * 12);
    });

    it('runs requests one at a time', async () => {
      const engine = createMaiaEngine('/chss/');
      await engine.load();
      const fen = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
      const results = await Promise.all([engine.policy(fen, 1100, 1100), engine.policy(fen, 1900, 1900)]);
      expect(results.every((r) => r.moves[0].uci === 'e2e4')).toBe(true);
    });

    it('starts a new worker after running out of memory, after 1 s', async () => {
      vi.useFakeTimers();
      let attempts = 0;
      FakeWorker.script = (w, msg) => {
        if (msg.type === 'load' && attempts++ === 0) {
          w.send({ type: 'error', kind: 'memory', message: 'RangeError: Out of memory' });
        } else {
          readyScript(w, msg);
        }
      };
      const engine = createMaiaEngine('/chss/');
      const loaded = engine.load();
      await vi.advanceTimersByTimeAsync(0);
      expect(FakeWorker.instances).toHaveLength(1);
      expect(FakeWorker.instances[0].terminated).toBe(true);
      expect(engine.status()).toBe('loading');
      await vi.advanceTimersByTimeAsync(999);
      expect(FakeWorker.instances).toHaveLength(1);
      await vi.advanceTimersByTimeAsync(1);
      await loaded;
      expect(FakeWorker.instances).toHaveLength(2);
      expect(engine.status()).toBe('ready');
    });

    it('gives up after three restarts and reports the memory error', async () => {
      vi.useFakeTimers();
      FakeWorker.script = (w, msg) => {
        if (msg.type === 'load') w.send({ type: 'error', kind: 'memory', message: 'RangeError: Out of memory' });
      };
      const engine = createMaiaEngine('/chss/');
      const messages: (string | undefined)[] = [];
      engine.onStatus((s, _p, m) => s === 'error' && messages.push(m));
      const loaded = engine.load();
      await vi.advanceTimersByTimeAsync(1000 + 3000 + 8000 + 10);
      await expect(loaded).rejects.toThrow(MAIA_MESSAGES.memory);
      expect(FakeWorker.instances).toHaveLength(4);
      expect(engine.status()).toBe('error');
      expect(messages).toEqual([MAIA_MESSAGES.memory]);
    });

    it('reports a failed download and can retry', async () => {
      let attempts = 0;
      FakeWorker.script = (w, msg) => {
        if (msg.type === 'load' && attempts++ === 0) {
          w.send({ type: 'status', status: 'downloading' });
          w.send({ type: 'error', kind: 'download', message: 'size mismatch' });
        } else {
          readyScript(w, msg);
        }
      };
      const engine = createMaiaEngine('/chss/');
      await expect(engine.load()).rejects.toThrow(MAIA_MESSAGES.download);
      expect(engine.status()).toBe('error');
      await engine.load();
      expect(engine.status()).toBe('ready');
    });

    it('passes the not-saved notice with ready when IndexedDB refuses the model', async () => {
      FakeWorker.script = (w, msg) => {
        if (msg.type === 'load') {
          w.send({ type: 'status', status: 'downloading' });
          w.send({ type: 'store-failed', message: 'QuotaExceededError' });
          w.send({ type: 'status', status: 'ready' });
        }
      };
      const engine = createMaiaEngine('/chss/');
      let last: string | undefined;
      engine.onStatus((s, _p, m) => s === 'ready' && (last = m));
      await engine.load();
      expect(last).toBe(MAIA_MESSAGES.notSaved);
    });

    it('dispose stops the worker and rejects later calls', async () => {
      const engine = createMaiaEngine('/chss/');
      await engine.load();
      engine.dispose();
      expect(FakeWorker.instances[0].terminated).toBe(true);
      expect(engine.status()).toBe('idle');
      await expect(engine.load()).rejects.toThrow();
    });
  });
});
