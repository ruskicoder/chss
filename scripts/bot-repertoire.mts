// Reads and checks an opening repertoire file, bots/repertoire/<file>.txt. One line per entry:
//   e4 e5 Nc3 Nf6 -> f4
// the moves so far in SAN from the starting position (move numbers optional), "->", and the
// bot's reply. Nothing before the arrow is the first move of the game. # starts a comment line.
import { Chess } from 'chess.js';
import type { RepertoireEntry } from '../src/persona/profile.ts';
import { BotConfigError } from './bots-config.mts';

/** Position key: placement, side to move, castling and en passant (as bookKey in src/game/fen.ts). */
const positionKey = (fen: string) => fen.trim().split(/\s+/).slice(0, 4).join(' ');

/** Splits "1. e4 e5 2.Nc3" into SAN moves, dropping move numbers. */
function sanMoves(text: string): string[] {
  return text
    .split(/\s+/)
    .map((t) => t.replace(/^\d+\.+/, ''))
    .filter(Boolean);
}

/** Parses and checks a repertoire file. Throws BotConfigError listing every problem with its line number. */
export function parseRepertoire(text: string, file = 'repertoire file'): RepertoireEntry[] {
  const out: RepertoireEntry[] = [];
  const problems: string[] = [];
  const replies = new Map<string, { reply: string; line: number }>();
  text
    .replace(/^﻿/, '')
    .split(/\r?\n/)
    .forEach((raw, i) => {
      const n = i + 1;
      const line = raw.trim();
      if (!line || line.startsWith('#')) return;
      const arrow = line.split('->');
      if (arrow.length !== 2) {
        problems.push(
          `line ${n}: "${line}" needs exactly one -> between the moves so far and the reply, like "e4 e5 -> Nc3" (or "-> e4" for the first move).`,
        );
        return;
      }
      const moves = sanMoves(arrow[0]);
      const reply = sanMoves(arrow[1]);
      if (reply.length !== 1) {
        problems.push(`line ${n}: after -> write exactly one move, the bot's reply, got ${reply.length ? `"${reply.join(' ')}"` : 'nothing'}.`);
        return;
      }
      const c = new Chess();
      for (const [k, san] of moves.entries()) {
        try {
          c.move(san);
        } catch {
          problems.push(`line ${n}: move ${k + 1}, "${san}", is not a legal move in SAN after "${moves.slice(0, k).join(' ') || 'the start'}".`);
          return;
        }
      }
      let uciReply: string;
      try {
        const m = c.move(reply[0]);
        uciReply = m.from + m.to + (m.promotion ?? '');
        c.undo();
      } catch {
        problems.push(`line ${n}: the reply "${reply[0]}" is not a legal move in SAN after "${moves.join(' ') || 'the start'}".`);
        return;
      }
      const key = positionKey(c.fen());
      const prior = replies.get(key);
      if (prior && prior.reply !== uciReply) {
        problems.push(`line ${n}: this position already has the reply on line ${prior.line}. Keep one reply per position.`);
        return;
      }
      if (!prior) replies.set(key, { reply: uciReply, line: n });
      out.push([moves, reply[0]]);
    });
  if (problems.length) throw new BotConfigError(file, problems);
  return out;
}
