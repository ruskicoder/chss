// The lazily loaded part of "Name patterns": the compiled library from patterns/ and the
// detectors. Imported only through Namer (namer.ts) with a dynamic import().

import { Chess } from 'chess.js';
import data from 'virtual:chss-patterns';
import { detectMove, detectPosition, type MoveInput } from './detect';
import { openingAt, type OpeningBookLike, type OpeningName } from './names';
import type { DetectorId } from './spec.mts';

export { data };

export interface Motif {
  id: DetectorId;
  name: string;
  phrase: string;
}

/** The names of a move: the opening of the position it reaches, and its motifs (at most maxNames). */
export interface Named {
  opening?: OpeningName;
  motifs: Motif[];
}

const motif = (id: DetectorId): Motif => ({ id, name: data.motifs[id].name, phrase: data.motifs[id].phrase });

function fenAfter(fen: string, uci: string): string | null {
  try {
    const c = new Chess(fen);
    c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
    return c.fen();
  } catch {
    return null;
  }
}

export function nameMove(input: MoveInput, book: OpeningBookLike | null): Named {
  const after = fenAfter(input.fen, input.uci);
  if (!after) return { motifs: [] };
  return {
    opening: openingAt(after, book, data),
    motifs: detectMove(input, data).slice(0, data.maxNames).map(motif),
  };
}

/** The names of a position: its opening and its endgame patterns. */
export function namePosition(fen: string, book: OpeningBookLike | null): Named {
  return { opening: openingAt(fen, book, data), motifs: detectPosition(fen, data).slice(0, data.maxNames).map(motif) };
}

export function openingOf(fen: string, book: OpeningBookLike | null): OpeningName | undefined {
  return openingAt(fen, book, data);
}
