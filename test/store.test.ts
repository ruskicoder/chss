import { describe, expect, it } from 'vitest';
import { Chess } from 'chess.js';
import { GameStore, uciOf, type GameResult } from '../src/game/store';

function play(s: GameStore, ...ucis: string[]) {
  for (const u of ucis) expect(s.play(u), u).not.toBeNull();
}

describe('GameStore', () => {
  it('plays legal moves and rejects illegal ones without changing the position', () => {
    const s = new GameStore();
    play(s, 'e2e4');
    const fen = s.fen;
    expect(s.play('e2e4')).toBeNull();
    expect(s.play('e7e4')).toBeNull();
    expect(s.play('nonsense')).toBeNull();
    expect(s.fen).toBe(fen);
    expect(s.moves.map((m) => m.san)).toEqual(['e4']);
  });

  it('truncates later moves when playing from an earlier position', () => {
    const s = new GameStore();
    s.mode = 'manual';
    play(s, 'e2e4', 'e7e5', 'g1f3', 'b8c6');
    s.goto(1);
    expect(s.cursor).toBe(1);
    expect(s.atEnd).toBe(false);
    play(s, 'f1c4');
    expect(s.moves.map((m) => m.san)).toEqual(['e4', 'e5', 'Bc4']);
    expect(s.cursor).toBe(2);
    expect(s.atEnd).toBe(true);
  });

  it('goto clamps to the start position and the last move', () => {
    const s = new GameStore();
    play(s, 'e2e4', 'e7e5');
    s.goto(-5);
    expect(s.cursor).toBe(-1);
    expect(s.fen).toBe(s.startFen);
    s.goto(99);
    expect(s.cursor).toBe(1);
  });

  it('undo in Manual mode takes back one move', () => {
    const s = new GameStore();
    s.mode = 'manual';
    play(s, 'e2e4', 'e7e5', 'g1f3');
    s.undo();
    expect(s.moves.map((m) => m.san)).toEqual(['e4', 'e5']);
    expect(s.cursor).toBe(1);
  });

  it("undo in Bot mode takes back the bot's move and the user's move", () => {
    const s = new GameStore();
    s.mode = 'bot';
    s.userColor = 'white';
    play(s, 'e2e4', 'e7e5', 'g1f3', 'b8c6');
    s.undo();
    expect(s.moves.map((m) => m.san)).toEqual(['e4', 'e5']);
    expect(s.turn()).toBe('white');
  });

  it("undo in Bot mode while the bot is thinking takes back only the user's move", () => {
    const s = new GameStore();
    s.userColor = 'white';
    play(s, 'e2e4', 'e7e5', 'g1f3');
    s.undo();
    expect(s.moves.map((m) => m.san)).toEqual(['e4', 'e5']);
    expect(s.turn()).toBe('white');
  });

  it('undo in Bot mode as Black keeps the bot\'s opening move', () => {
    const s = new GameStore();
    s.userColor = 'black';
    play(s, 'e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1c4');
    s.undo();
    expect(s.moves.map((m) => m.san)).toEqual(['e4', 'e5', 'Nf3']);
    s.undo();
    expect(s.moves.map((m) => m.san)).toEqual(['e4']);
    expect(s.turn()).toBe('black');
    s.undo();
    expect(s.moves.map((m) => m.san)).toEqual(['e4']);
    expect(s.cursor).toBe(0);
  });

  it('accepts typed SAN and UCI moves', () => {
    const s = new GameStore();
    expect(s.playText('e4')?.uci).toBe('e2e4');
    expect(s.playText('e7e5')?.san).toBe('e5');
    expect(s.playText('Nf3')?.uci).toBe('g1f3');
    expect(s.playText('Qh5')).toBeNull();
    expect(s.playText('')).toBeNull();
  });

  it('detects checkmate and refuses further moves', () => {
    const s = new GameStore();
    play(s, 'f2f3', 'e7e5', 'g2g4', 'd8h4');
    expect(s.result()).toEqual({ over: true, result: '0-1', reason: 'checkmate' });
    expect(s.play('a2a3')).toBeNull();
  });

  it('detects threefold repetition', () => {
    const s = new GameStore();
    play(s, 'g1f3', 'g8f6', 'f3g1', 'f6g8', 'g1f3', 'g8f6', 'f3g1', 'f6g8');
    expect(s.result()).toMatchObject({ over: true, reason: 'threefold repetition' });
  });

  it('load replaces the game and rejects bad FENs', () => {
    const s = new GameStore();
    play(s, 'e2e4');
    s.load('8/8/8/4k3/8/8/4P3/4K3 b - - 0 1');
    expect(s.moves).toEqual([]);
    expect(s.turn()).toBe('black');
    expect(() => s.load('not a fen')).toThrow();
    expect(s.startFen).toBe('8/8/8/4k3/8/8/4P3/4K3 b - - 0 1');
  });

  it('emits position events', () => {
    const s = new GameStore();
    const events: string[] = [];
    s.on((e) => events.push(e));
    play(s, 'e2e4');
    s.goto(-1);
    s.annotate();
    expect(events).toEqual(['position', 'position', 'annotation']);
  });
});

describe('GameStore snapshot', () => {
  it('restores the moves, cursor, mode and colour', () => {
    const a = new GameStore();
    a.mode = 'bot';
    a.userColor = 'black';
    for (const u of ['e2e4', 'c7c5', 'g1f3']) a.play(u);
    a.goto(1);
    const snap = JSON.parse(JSON.stringify(a.snapshot()));
    const b = new GameStore();
    expect(b.restore(snap)).toBe(true);
    expect(b.moves.map((m) => m.san)).toEqual(['e4', 'c5', 'Nf3']);
    expect(b.cursor).toBe(1);
    expect(b.userColor).toBe('black');
    expect(b.fen).toBe(a.fen);
  });
  it('rejects a snapshot that does not replay', () => {
    const b = new GameStore();
    b.play('d2d4');
    expect(b.restore({ startFen: b.startFen, moves: ['e2e5'], cursor: 0, mode: 'manual', userColor: 'white' })).toBe(false);
    expect(b.moves.map((m) => m.san)).toEqual(['d4']);
  });

  it('gives the same results as a full chess.js replay at every index, without replaying', () => {
    // The old result(): replays the game up to the index with chess.js.
    const replayed = (s: GameStore, index: number): GameResult => {
      const c = s.chessAt(index);
      if (c.isCheckmate()) return { over: true, result: c.turn() === 'w' ? '0-1' : '1-0', reason: 'checkmate' };
      if (c.isStalemate()) return { over: true, result: '1/2-1/2', reason: 'stalemate' };
      if (c.isInsufficientMaterial()) return { over: true, result: '1/2-1/2', reason: 'insufficient material' };
      if (c.isThreefoldRepetition()) return { over: true, result: '1/2-1/2', reason: 'threefold repetition' };
      if (c.isDrawByFiftyMoves()) return { over: true, result: '1/2-1/2', reason: 'fifty-move rule' };
      return { over: false };
    };
    let seed = 7;
    const rand = (n: number) => {
      seed = (seed * 1103515245 + 12345) % 2 ** 31;
      return seed % n;
    };
    const reasons = new Set<string>();
    const starts = [undefined, '8/8/8/4k3/8/8/4K3/R7 w - - 0 1', '4k3/8/8/8/8/8/4P3/4K3 w - - 90 60', 'r3k2r/pppp1ppp/8/4pP2/8/8/PPPP2PP/R3K2R w KQkq e6 0 9'];
    for (let g = 0; g < 24; g++) {
      const s = new GameStore();
      s.mode = 'manual';
      const start = starts[g % starts.length];
      if (start) s.load(start);
      for (let ply = 0; ply < 160 && !s.result().over; ply++) {
        const c = new Chess(s.fen);
        const legal = c.moves({ verbose: true });
        // Knight and king shuffles reach repetitions; random moves reach the rest.
        const shuffle = legal.filter((m) => m.piece === 'n' || m.piece === 'k');
        const pick = g % 2 && shuffle.length && rand(3) ? shuffle[rand(shuffle.length)] : legal[rand(legal.length)];
        expect(s.play(uciOf(pick))).not.toBeNull();
        if (rand(9) === 0 && s.moves.length > 3) {
          s.undo();
          s.goto(rand(s.moves.length));
        }
      }
      for (let i = -1; i < s.moves.length; i++) {
        expect(s.result(i), `game ${g} index ${i}`).toEqual(replayed(s, i));
        const r = s.result(i);
        if (r.over) reasons.add(r.reason);
      }
      const copy = new GameStore();
      expect(copy.restore(s.snapshot())).toBe(true);
      for (let i = -1; i < s.moves.length; i++) expect(copy.result(i)).toEqual(s.result(i));
    }
    expect(reasons).toContain('threefold repetition');
    expect(reasons).toContain('fifty-move rule');
    const mate = new GameStore();
    mate.mode = 'manual';
    play(mate, 'f2f3', 'e7e5', 'g2g4', 'd8h4');
    expect(mate.result()).toEqual({ over: true, result: '0-1', reason: 'checkmate' });
    expect(mate.result(2)).toEqual({ over: false });
  });

  it('detects threefold repetition and forgets it when the repeating moves are taken back', () => {
    const s = new GameStore();
    s.mode = 'manual';
    play(s, 'g1f3', 'g8f6', 'f3g1', 'f6g8', 'g1f3', 'g8f6', 'f3g1');
    expect(s.result().over).toBe(false);
    play(s, 'f6g8');
    expect(s.result()).toEqual({ over: true, result: '1/2-1/2', reason: 'threefold repetition' });
    expect(s.play('e2e4')).toBeNull();
    s.undo();
    expect(s.result().over).toBe(false);
    play(s, 'e7e5');
    expect(s.result().over).toBe(false);
    s.goto(6);
    play(s, 'f6g8');
    expect(s.moves).toHaveLength(8);
    expect(s.result().over).toBe(true);
    expect(s.result(6).over).toBe(false);
  });

  it('keeps result() and play() cheap late in a long game', () => {
    const s = new GameStore();
    s.mode = 'manual';
    const loop = ['g1f3', 'g8f6', 'b1c3', 'b8c6', 'f3g1', 'f6g8', 'c3b1', 'c6b8'];
    play(s, 'e2e4', 'e7e5');
    // Different pawn moves between knight loops keep the positions new.
    const pawns = ['a2a3', 'a7a6', 'h2h3', 'h7h6', 'a3a4', 'a6a5', 'h3h4', 'h6h5', 'b2b3', 'b7b6', 'g2g3', 'g7g6', 'd2d3', 'd7d6', 'b3b4', 'b6b5'];
    for (let k = 0; k < pawns.length; k += 2) play(s, ...loop, pawns[k], pawns[k + 1]);
    expect(s.moves.length).toBeGreaterThan(80);
    const t0 = performance.now();
    for (let k = 0; k < 200; k++) s.result();
    const perCall = (performance.now() - t0) / 200;
    expect(perCall).toBeLessThan(0.2);
    for (let k = 0; k < 40; k++) s.goto(s.moves.length - 1 - k), s.result();
    expect(s.result(s.moves.length - 1).over).toBe(false);
  });
});
