// MaterialSearch (coach.ts) in a web worker (materialWorker.ts). The Coach asks
// for a capture search; until the worker answers it gets undefined and labels
// the move provisionally, and onReady() is called once answers arrive, so the
// labels are worked out again. Where there is no Worker (tests) or the worker
// fails, the searches run on the calling thread.

import type { Uci } from '../engine/uci';
import { forcedLoss, LocalMaterialSearch, staticLoss, type MaterialLoss, type MaterialSearch } from './coach';
import { bookKey } from './fen';

export type MaterialRequest =
  | { key: string; kind: 'static'; fen: string; uci: Uci }
  | { key: string; kind: 'forced'; fen: string };

export interface MaterialAnswer {
  key: string;
  loss: MaterialLoss;
}

/** The worker's side: one request, one answer. */
export function answerMaterial(req: MaterialRequest): MaterialAnswer {
  return { key: req.key, loss: req.kind === 'static' ? staticLoss(req.fen, req.uci) : forcedLoss(req.fen) };
}

export class WorkerMaterialSearch implements MaterialSearch {
  private cache = new Map<string, MaterialLoss>();
  private pending = new Set<string>();
  private worker: Worker | null = null;
  private local: LocalMaterialSearch | null = null;
  private notify: ReturnType<typeof setTimeout> | undefined;

  constructor(
    private onReady: () => void,
    makeWorker: () => Worker = () => new Worker(new URL('./materialWorker.ts', import.meta.url), { type: 'module' }),
  ) {
    try {
      this.worker = makeWorker();
      this.worker.onmessage = (e: MessageEvent<MaterialAnswer>) => {
        // An answer for a request made before clear() is still right: it is keyed by position.
        this.cache.set(e.data.key, e.data.loss);
        this.pending.delete(e.data.key);
        this.ready();
      };
      this.worker.onerror = (e) => {
        console.error('[chss] capture search worker failed; searching on the page:', e.message);
        this.fallBack();
      };
    } catch (e) {
      console.error('[chss] capture search worker did not start; searching on the page:', e);
      this.fallBack();
    }
  }

  staticLoss(fenBefore: string, uci: Uci): MaterialLoss | undefined {
    if (this.local) return this.local.staticLoss(fenBefore, uci);
    return this.get({ key: `s|${bookKey(fenBefore)}|${uci}`, kind: 'static', fen: fenBefore, uci });
  }

  forcedLoss(fenBefore: string): MaterialLoss | undefined {
    if (this.local) return this.local.forcedLoss(fenBefore);
    return this.get({ key: `f|${bookKey(fenBefore)}`, kind: 'forced', fen: fenBefore });
  }

  clear(): void {
    // Answers already worked out stay: they depend only on the position.
    this.local?.clear();
  }

  private get(req: MaterialRequest): MaterialLoss | undefined {
    const v = this.cache.get(req.key);
    if (v) return v;
    if (!this.pending.has(req.key)) {
      this.pending.add(req.key);
      this.worker!.postMessage(req);
    }
    return undefined;
  }

  /** Answers often come in bursts: the Coach is called once for them. */
  private ready(): void {
    if (this.notify !== undefined) return;
    this.notify = setTimeout(() => {
      this.notify = undefined;
      this.onReady();
    }, 0);
  }

  private fallBack(): void {
    this.worker?.terminate();
    this.worker = null;
    this.local = new LocalMaterialSearch();
    this.pending.clear();
    this.ready();
  }
}
