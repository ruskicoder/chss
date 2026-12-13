import { describe, expect, it } from 'vitest';
import { GameStore } from '../src/game/store';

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
});
