// Names for moves and positions, for the "Name patterns" option. Kept small: the compiled pattern files
// and the detectors are in library.ts, loaded with a dynamic import() on first use, so
// nothing extra is downloaded or run while the option is off.
//
// Results are cached per position, move, the first plies of the engine line and the
// soundness flag. Missing ones are computed in idle time in small batches, never while a
// move is being played or drawn; onChange() then asks the app to draw them.

import { bookKey } from '../game/fen';
import type { MoveInput } from './detect';
import type { OpeningBookLike, OpeningName } from './names';
import type { Named } from './library';

export type { Named, OpeningName };
type Library = typeof import('./library');

/** Plies of the engine line the detectors may look at (and that the cache key holds). */
export const PV_PLIES = 14;
/** Time budget of one idle slice, in ms. */
const SLICE_MS = 8;
const CACHE_MAX = 3000;

export interface NamerStats {
  /** Moves and positions named so far. */
  computed: number;
  totalMs: number;
  maxMs: number;
  /** Time to load the library chunk, once loaded. */
  loadMs?: number;
}

type Idle = (cb: () => void) => void;
const defaultIdle: Idle = (cb) => {
  const ric = (globalThis as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
  if (ric) ric(cb, { timeout: 300 });
  else setTimeout(cb, 16);
};

export class Namer {
  /** The option is on. While false nothing is loaded or computed and every lookup returns undefined. */
  enabled = false;
  onChange: () => void = () => {};
  readonly stats: NamerStats = { computed: 0, totalMs: 0, maxMs: 0 };
  private rt: Library | null = null;
  private loading: Promise<void> | null = null;
  private book: OpeningBookLike | null = null;
  private cache = new Map<string, Named>();
  private pending = new Map<string, () => Named>();
  private scheduled = false;

  constructor(
    private load: () => Promise<Library> = () => import('./library'),
    private idle: Idle = defaultIdle,
  ) {}

  get ready(): boolean {
    return !!this.rt;
  }

  /** The opening book arrived (or changed): names made without it are dropped. */
  setBook(book: OpeningBookLike | null): void {
    this.book = book;
    this.cache.clear();
    if (this.enabled) this.onChange();
  }

  /** Names of a move, or undefined while they are being worked out (or the option is off). */
  move(input: MoveInput): Named | undefined {
    if (!this.enabled) return undefined;
    const pv = input.pv.slice(0, PV_PLIES);
    const key = `${bookKey(input.fen)}|${input.uci}|${pv.join(' ')}|${input.sound ? 1 : 0}`;
    return this.get(key, (rt) => rt.nameMove({ ...input, pv }, this.book));
  }

  /** Names of a position (its opening and endgame patterns). */
  position(fen: string): Named | undefined {
    if (!this.enabled) return undefined;
    return this.get(`P|${bookKey(fen)}`, (rt) => rt.namePosition(fen, this.book));
  }

  /** The opening name of a position, at once once the library is loaded (lookups only). */
  opening(fen: string): OpeningName | undefined {
    if (!this.enabled) return undefined;
    if (!this.rt) {
      this.ensureLoaded();
      return undefined;
    }
    return this.rt.openingOf(fen, this.book);
  }

  private get(key: string, make: (rt: Library) => Named): Named | undefined {
    const hit = this.cache.get(key);
    if (hit) return hit;
    if (!this.pending.has(key)) this.pending.set(key, () => make(this.rt!));
    if (this.rt) this.schedule();
    else this.ensureLoaded();
    return undefined;
  }

  private ensureLoaded(): void {
    if (this.loading) return;
    const t0 = performance.now();
    this.loading = this.load().then(
      (rt) => {
        this.rt = rt;
        this.stats.loadMs = performance.now() - t0;
        this.schedule();
        this.onChange();
      },
      (e) => {
        this.loading = null;
        console.warn('[chss] pattern names could not be loaded:', e);
      },
    );
  }

  private schedule(): void {
    if (this.scheduled || !this.pending.size) return;
    this.scheduled = true;
    this.idle(() => this.run());
  }

  /** Works through the queue for up to SLICE_MS, then yields. */
  private run(): void {
    this.scheduled = false;
    if (!this.rt || !this.enabled) {
      this.pending.clear();
      return;
    }
    const start = performance.now();
    let done = 0;
    for (const [key, make] of this.pending) {
      this.pending.delete(key);
      const t0 = performance.now();
      let named: Named;
      try {
        named = make();
      } catch (e) {
        console.warn('[chss] pattern names:', e);
        named = { motifs: [] };
      }
      const ms = performance.now() - t0;
      this.stats.computed++;
      this.stats.totalMs += ms;
      this.stats.maxMs = Math.max(this.stats.maxMs, ms);
      this.cache.set(key, named);
      done++;
      if (performance.now() - start > SLICE_MS) break;
    }
    if (this.cache.size > CACHE_MAX) {
      let drop = this.cache.size - CACHE_MAX + 500;
      for (const k of this.cache.keys()) {
        if (drop-- <= 0) break;
        this.cache.delete(k);
      }
    }
    this.schedule();
    if (done) this.onChange();
  }
}
