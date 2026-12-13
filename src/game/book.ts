// Opening book: public/openings.json, built by scripts/build-openings.mjs from
// lichess-org/chess-openings (CC0-1.0). Loaded on first use.

import { bookKey } from './fen';

export interface BookData {
  names: [string, string][];
  pos: Record<string, number>;
}

export interface Opening {
  eco: string;
  name: string;
}

export class Book {
  constructor(private data: BookData) {}

  lookup(fen: string): Opening | undefined {
    const i = this.data.pos[bookKey(fen)];
    if (i === undefined) return undefined;
    const [eco, name] = this.data.names[i];
    return { eco, name };
  }

  get size(): number {
    return Object.keys(this.data.pos).length;
  }
}

let loading: Promise<Book> | null = null;

export function loadBook(url: string): Promise<Book> {
  if (!loading) {
    loading = fetch(url)
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json() as Promise<BookData>;
      })
      .then((d) => new Book(d))
      .catch((e) => {
        loading = null;
        throw e;
      });
  }
  return loading;
}
