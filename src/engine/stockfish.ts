// EngineQueue: one Stockfish worker, one search at a time.
// Job kinds by priority: bot > threat > label > analyse. Live analysis
// (`go infinite`) is stopped for any other job and resumed afterwards. Before
// each new `position` the queue sends `stop` and waits for `bestmove`, so engine
// output always belongs to the job that is running.

import { NATIVE_ENGINES, nativeStockfishWorker } from './native';
import { parseBestMove, parseInfo, type Line, type Uci } from './uci';

export type JobKind = 'bot' | 'threat' | 'label' | 'analyse';
const PRIORITY: Record<JobKind, number> = { bot: 3, threat: 2, label: 1, analyse: 0 };

export type EngineStatus = 'starting' | 'ready' | 'error';

export interface SearchRequest {
  fen: string;
  /** The `go` command, e.g. `go movetime 150` or `go depth 10 searchmoves e2e4 d2d4`. */
  go: string;
  multiPv?: number;
  /** Extra UCI options for this search only, e.g. UCI_LimitStrength. */
  options?: Record<string, string>;
}

export interface SearchResult {
  best: Uci | null;
  lines: Line[];
}

interface Job extends SearchRequest {
  kind: JobKind;
  lines: Line[];
  resolve?: (r: SearchResult) => void;
  reject?: (e: Error) => void;
  onUpdate?: (lines: Line[], complete: boolean) => void;
}

/** Options every search starts from; a job's own options are applied on top. */
const BASE_OPTIONS: Record<string, string> = { UCI_LimitStrength: 'false' };

export class EngineQueue {
  private worker: Worker | null = null;
  private queue: Job[] = [];
  private current: Job | null = null;
  private analysis: Job | null = null;
  private stopSent = false;
  private sentOptions = new Map<string, string>();
  private ready = false;
  private flushTimer: ReturnType<typeof setTimeout> | null = null;
  private statusCbs: ((s: EngineStatus, message?: string) => void)[] = [];
  status: EngineStatus = 'starting';
  /** UCI_Elo range reported by the engine. */
  eloRange: [number, number] = [1320, 3190];
  /** Called with the lines of every search as they arrive, for the evaluation cache. */
  onLines: ((fen: string, lines: Line[]) => void) | null = null;

  constructor(private url: string) {}

  onStatus(cb: (s: EngineStatus, message?: string) => void): void {
    this.statusCbs.push(cb);
  }

  private setStatus(s: EngineStatus, message?: string): void {
    this.status = s;
    for (const cb of this.statusCbs) cb(s, message);
  }

  /**
   * Starts (or restarts) the worker. Resolves on `readyok`; rejects after 5 s without `uciok`
   * (30 s for the Android app's native engine, which copies its network out of the APK on first use).
   */
  start(): Promise<void> {
    this.terminate();
    this.setStatus('starting');
    return new Promise((resolve, reject) => {
      let w: Worker;
      try {
        w = NATIVE_ENGINES ? nativeStockfishWorker() : new Worker(this.url);
      } catch (e) {
        this.setStatus('error', String(e));
        reject(e);
        return;
      }
      this.worker = w;
      const fail = (msg: string) => {
        console.error('[chss] Stockfish:', msg);
        this.terminate();
        this.setStatus('error', msg);
        reject(new Error(msg));
      };
      const timer = NATIVE_ENGINES
        ? setTimeout(() => fail('no uciok within 30 s'), 30_000)
        : setTimeout(() => fail('no uciok within 5 s'), 5000);
      w.onerror = (e) => {
        clearTimeout(timer);
        fail(e.message || 'worker error');
      };
      let gotUciOk = false;
      w.onmessage = (e: MessageEvent) => {
        const line = typeof e.data === 'string' ? e.data : '';
        if (!line) return;
        if (!gotUciOk) {
          const elo = /^option name UCI_Elo type spin default \d+ min (\d+) max (\d+)/.exec(line);
          if (elo) this.eloRange = [+elo[1], +elo[2]];
          if (line === 'uciok') {
            gotUciOk = true;
            clearTimeout(timer);
            // The native engine has more memory to use than the WebAssembly one.
            this.post(NATIVE_ENGINES ? 'setoption name Hash value 64' : 'setoption name Hash value 16');
            this.post('isready');
          }
          return;
        }
        if (line === 'readyok' && !this.ready) {
          this.ready = true;
          w.onerror = (ev) => {
            console.error('[chss] Stockfish crashed:', ev.message);
            this.crash(ev.message || 'engine crashed');
          };
          this.setStatus('ready');
          resolve();
          this.pump();
          return;
        }
        this.onLine(line);
      };
      this.post('uci');
    });
  }

  private crash(msg: string): void {
    const pending = [this.current, ...this.queue].filter((j): j is Job => !!j && j.kind !== 'analyse');
    this.terminate();
    for (const j of pending) j.reject?.(new Error(msg));
    this.setStatus('error', msg);
  }

  terminate(): void {
    this.worker?.terminate();
    this.worker = null;
    this.ready = false;
    this.current = null;
    this.stopSent = false;
    this.sentOptions.clear();
  }

  private post(cmd: string): void {
    this.worker?.postMessage(cmd);
  }

  /**
   * Starts live analysis of a position, replacing any earlier analysis.
   * `complete` is true for the last report of a search that ended by itself.
   */
  analyse(fen: string, multiPv: number, onUpdate: (lines: Line[], complete: boolean) => void): void {
    this.analysis = { kind: 'analyse', fen, go: 'go infinite', multiPv, lines: [], onUpdate };
    this.pump();
  }

  stopAnalysis(): void {
    this.analysis = null;
    this.pump();
  }

  /** Runs a finite search. Higher-priority jobs run first; live analysis waits. */
  search(kind: Exclude<JobKind, 'analyse'>, req: SearchRequest): Promise<SearchResult> {
    return new Promise((resolve, reject) => {
      this.queue.push({ ...req, kind, lines: [], resolve, reject });
      this.queue.sort((a, b) => PRIORITY[b.kind] - PRIORITY[a.kind]);
      this.pump();
    });
  }

  /** Drops queued (not running) jobs of a kind; their promises reject with 'cancelled'. */
  cancel(kind: JobKind): void {
    const keep: Job[] = [];
    for (const j of this.queue) {
      if (j.kind === kind) j.reject?.(new Error('cancelled'));
      else keep.push(j);
    }
    this.queue = keep;
  }

  private pump(): void {
    if (!this.worker || !this.ready) return;
    if (this.current) {
      // Live analysis gives way to any finite job or to a newer analysis request.
      const preempt = this.current.kind === 'analyse' && (this.queue.length > 0 || this.analysis !== this.current);
      if (preempt && !this.stopSent) {
        this.stopSent = true;
        this.post('stop');
      }
      return;
    }
    const next = this.queue.shift() ?? this.analysis;
    if (!next) return;
    next.lines = [];
    this.current = next;
    this.stopSent = false;
    const opts: Record<string, string> = { ...BASE_OPTIONS, MultiPV: String(next.multiPv ?? 1), ...next.options };
    for (const [k, v] of Object.entries(opts)) {
      if (this.sentOptions.get(k) !== v) {
        this.post(`setoption name ${k} value ${v}`);
        this.sentOptions.set(k, v);
      }
    }
    this.post('position fen ' + next.fen);
    this.post(next.go);
  }

  private onLine(line: string): void {
    const job = this.current;
    if (!job) return;
    if (line.startsWith('info ')) {
      const l = parseInfo(line);
      if (!l || l.bound) return;
      job.lines[l.multipv - 1] = l;
      if (job.kind === 'analyse') this.scheduleFlush();
      return;
    }
    const bm = parseBestMove(line);
    if (!bm) return;
    const stopped = this.stopSent;
    this.current = null;
    this.stopSent = false;
    const lines = job.lines.filter(Boolean);
    if (lines.length) this.onLines?.(job.fen, lines);
    if (job.kind === 'analyse') {
      // A stopped search is incomplete; one that ended by itself (mate, no moves) is complete.
      this.flush(job, !stopped);
    } else {
      job.resolve?.({ best: bm.best, lines });
    }
    this.pump();
  }

  private scheduleFlush(): void {
    if (this.flushTimer) return;
    this.flushTimer = setTimeout(() => {
      this.flushTimer = null;
      if (this.current?.kind === 'analyse') this.flush(this.current);
    }, 80);
  }

  private flush(job: Job, complete = false): void {
    // Only report analysis that is still wanted.
    if (job !== this.analysis) return;
    const lines = job.lines.filter(Boolean);
    if (!lines.length) return;
    this.onLines?.(job.fen, lines);
    job.onUpdate?.(
      lines.map((l) => ({ ...l })),
      complete,
    );
  }
}
