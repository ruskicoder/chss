// EngineQueue: the app's Stockfish searches. Job kinds by priority:
// bot > threat > label > analyse.
//
// One engine (the site, and phones without the memory for two): one search at a
// time. A bot job never waits for an evaluation: a running label or threat
// search is stopped (`stop`), the bot's search runs at once, and the stopped
// search runs again after it. Live analysis (`go infinite`) is stopped for any
// other job and resumed afterwards.
//
// Two engines (the Android app, where the phone has the memory and the cores
// for them): the bot's engine ('main') runs the bot's searches and a second
// engine ('eval', in a process of its own) runs analysis, labels and threats,
// side by side, the phone's big cores split between them. While the second
// engine is starting, or if it ends, its jobs run on the first, as above.
//
// Each engine is a lane. Before a lane's next `position` it sends `stop` if
// needed and waits for `bestmove`, so engine output always belongs to the job
// that is running on it.
//
// Watchdog: every finite search has a time cap (the movetime of its `go`, or
// FALLBACK_CAP_MS). If `bestmove` has not come CAP_MARGIN_MS after the cap, the
// lane sends `stop`; if it still has not come STOP_GRACE_MS after any `stop`,
// the engine is stuck: it is restarted, and the running search fails with an
// EngineStuckError instead of holding up every later search.

import { NATIVE_ENGINES, nativeStockfishInfo, nativeStockfishWorker, type NativeEngine } from './native';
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
  /** Stopped for a bot job: runs again once the bot's search is done. */
  requeue?: boolean;
}

/** Options every search starts from; a job's own options are applied on top. */
const BASE_OPTIONS: Record<string, string> = { UCI_LimitStrength: 'false' };

/** Tries at starting the evaluation engine again after it ended, per page. */
const EVAL_RESTARTS = 3;

/** The cap of a finite search whose `go` has no movetime. */
export const FALLBACK_CAP_MS = 15_000;
/** How long past its cap a search may run before the lane sends `stop`. */
export const CAP_MARGIN_MS = 1000;
/** How long an engine has to answer `stop` with `bestmove` before it is restarted. */
export const STOP_GRACE_MS = 2000;

/** A search the engine did not end in time: the engine was restarted. */
export class EngineStuckError extends Error {
  constructor() {
    super('Stockfish did not finish its search in time and was restarted.');
    this.name = 'EngineStuckError';
  }
}

/** The time cap of a finite search: its movetime, if its `go` has one. */
export function searchCap(go: string): number {
  const m = /\bmovetime (\d+)/.exec(go);
  return m ? Number(m[1]) : FALLBACK_CAP_MS;
}

class Lane {
  worker: Worker | null = null;
  ready = false;
  current: Job | null = null;
  stopSent = false;
  sentOptions = new Map<string, string>();
  /** The engine's start options, for a restart. */
  opts: { threads?: number; hash?: number } = {};
  /** Sends `stop` when the running search passes its cap. */
  capTimer: ReturnType<typeof setTimeout> | null = null;
  /** Restarts the engine when `stop` gets no `bestmove`. */
  stopTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(readonly name: NativeEngine) {}

  post(cmd: string): void {
    this.worker?.postMessage(cmd);
  }

  clearTimers(): void {
    if (this.capTimer) clearTimeout(this.capTimer);
    if (this.stopTimer) clearTimeout(this.stopTimer);
    this.capTimer = this.stopTimer = null;
  }

  terminate(): void {
    this.clearTimers();
    this.worker?.terminate();
    this.worker = null;
    this.ready = false;
    this.current = null;
    this.stopSent = false;
    this.sentOptions.clear();
  }
}

export class EngineQueue {
  private main = new Lane('main');
  /** The second engine, for evaluations (Android, where the phone allows it). */
  private evalLane: Lane | null = null;
  private evalRestarts = 0;
  private queue: Job[] = [];
  private analysis: Job | null = null;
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

  /** True while a second engine runs the evaluations. */
  get twoEngines(): boolean {
    return !!this.evalLane?.ready;
  }

  /**
   * Starts (or restarts) the engines. Resolves when the bot's engine is ready; rejects after 5 s
   * without `uciok` (30 s for the Android app's native engine, which copies its network out of the
   * APK on first use). The evaluation engine, where there is one, starts alongside.
   */
  async start(): Promise<void> {
    this.terminate();
    this.setStatus('starting');
    let plan: { mainThreads?: number; mainHash?: number; evalThreads: number; evalHash: number } | null = null;
    if (NATIVE_ENGINES) {
      try {
        const info = await nativeStockfishInfo();
        if (info.twoEngines) {
          plan = { mainThreads: info.threads.main, mainHash: info.hash.main, evalThreads: info.threads.eval, evalHash: info.hash.eval };
        }
      } catch (e) {
        console.warn('[chss] Stockfish: no engine plan, one engine:', e);
      }
    }
    const main = this.startLane(this.main, plan ? { threads: plan.mainThreads, hash: plan.mainHash } : {});
    if (plan) this.startEval(plan.evalThreads, plan.evalHash);
    return main;
  }

  private startEval(threads: number, hash: number): void {
    const lane = new Lane('eval');
    this.evalLane = lane;
    this.startLane(lane, { threads, hash }).catch(() => this.dropEval(lane, 'did not start', false));
  }

  /** Starts one engine. Resolves on `readyok`. */
  private startLane(lane: Lane, opts: { threads?: number; hash?: number }): Promise<void> {
    lane.opts = opts;
    return new Promise((resolve, reject) => {
      let w: Worker;
      try {
        w = NATIVE_ENGINES ? nativeStockfishWorker(lane.name, opts) : new Worker(this.url);
      } catch (e) {
        if (lane === this.main) this.setStatus('error', String(e));
        reject(e);
        return;
      }
      lane.worker = w;
      const fail = (msg: string) => {
        console.error(`[chss] Stockfish${lane.name === 'eval' ? ' (evaluations)' : ''}:`, msg);
        if (lane === this.main) {
          this.terminate();
          this.setStatus('error', msg);
        } else {
          lane.terminate();
        }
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
        if (!line || lane.worker !== w) return;
        if (!gotUciOk) {
          const elo = /^option name UCI_Elo type spin default \d+ min (\d+) max (\d+)/.exec(line);
          if (elo && lane === this.main) this.eloRange = [+elo[1], +elo[2]];
          if (line === 'uciok') {
            gotUciOk = true;
            clearTimeout(timer);
            // The native engines get their hash (and threads) from the app; the WebAssembly one has little memory.
            if (!NATIVE_ENGINES) lane.post('setoption name Hash value 16');
            lane.post('isready');
          }
          return;
        }
        if (line === 'readyok' && !lane.ready) {
          lane.ready = true;
          w.onerror = (ev) => {
            console.error(`[chss] Stockfish${lane.name === 'eval' ? ' (evaluations)' : ''} crashed:`, ev.message);
            if (lane === this.main) this.crash(ev.message || 'engine crashed');
            else this.dropEval(lane, ev.message || 'engine crashed', true);
          };
          if (lane === this.main) this.setStatus('ready');
          resolve();
          this.pump();
          return;
        }
        this.onLine(lane, line);
      };
      lane.post('uci');
    });
  }

  /**
   * The evaluation engine ended or did not start: its jobs go back to the queue
   * and run on the bot's engine. It is started again a few times, if it had run.
   */
  private dropEval(lane: Lane, msg: string, restart: boolean): void {
    if (this.evalLane !== lane) return;
    const job = lane.current;
    lane.terminate();
    this.evalLane = null;
    if (job && job.kind !== 'analyse') this.enqueue(job);
    console.warn(`[chss] Stockfish (evaluations): ${msg}; evaluations run on the bot's engine`);
    if (restart && this.evalRestarts < EVAL_RESTARTS && NATIVE_ENGINES) {
      this.evalRestarts++;
      nativeStockfishInfo()
        .then((info) => {
          if (!this.evalLane && this.main.ready && info.twoEngines) this.startEval(info.threads.eval, info.hash.eval);
        })
        .catch(() => {});
    }
    this.pump();
  }

  /**
   * The engine did not answer `stop`: it is restarted, and its running search
   * fails (a stopped evaluation is asked for again by the Coach later).
   */
  private stuck(lane: Lane): void {
    const job = lane.current;
    console.error(`[chss] Stockfish${lane.name === 'eval' ? ' (evaluations)' : ''}: no bestmove after stop; restarting the engine`);
    if (lane === this.evalLane) {
      lane.current = null;
      this.dropEval(lane, 'stuck', true);
    } else if (lane === this.main) {
      lane.terminate();
      this.setStatus('starting');
      this.startLane(lane, lane.opts).catch(() => {});
    } else {
      return;
    }
    if (job && job.kind !== 'analyse') job.reject?.(new EngineStuckError());
    this.pump();
  }

  /** Sends `stop` to a lane's running search, and watches for its `bestmove`. */
  private sendStop(lane: Lane): void {
    if (lane.stopSent) return;
    lane.stopSent = true;
    if (lane.capTimer) clearTimeout(lane.capTimer);
    lane.capTimer = null;
    lane.post('stop');
    lane.stopTimer = setTimeout(() => {
      lane.stopTimer = null;
      this.stuck(lane);
    }, STOP_GRACE_MS);
  }

  private crash(msg: string): void {
    const pending = [this.main.current, this.evalLane?.current, ...this.queue].filter(
      (j): j is Job => !!j && j.kind !== 'analyse',
    );
    this.terminate();
    this.queue = [];
    for (const j of pending) j.reject?.(new Error(msg));
    this.setStatus('error', msg);
  }

  terminate(): void {
    this.main.terminate();
    this.evalLane?.terminate();
    this.evalLane = null;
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
      this.enqueue({ ...req, kind, lines: [], resolve, reject });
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

  /** Adds a job by priority; a job stopped for the bot goes before others of its kind. */
  private enqueue(job: Job): void {
    if (job.requeue) this.queue.unshift(job);
    else this.queue.push(job);
    job.requeue = false;
    this.queue.sort((a, b) => PRIORITY[b.kind] - PRIORITY[a.kind]);
  }

  /** Which jobs a lane takes: the evaluation engine all but the bot's; the bot's engine the bot's, and the rest while it is alone. */
  private accepts(lane: Lane, kind: JobKind): boolean {
    if (lane.name === 'eval') return kind !== 'bot';
    return kind === 'bot' || !this.evalLane?.ready;
  }

  private pump(): void {
    this.pumpLane(this.main);
    if (this.evalLane) this.pumpLane(this.evalLane);
  }

  private pumpLane(lane: Lane): void {
    if (!lane.worker || !lane.ready) return;
    const cur = lane.current;
    if (cur) {
      if (lane.stopSent) return;
      let stop = false;
      if (cur.kind === 'analyse') {
        // Live analysis gives way to any finite job, to a newer analysis request, or to the other engine.
        stop = cur !== this.analysis || !this.accepts(lane, 'analyse') || this.queue.some((j) => this.accepts(lane, j.kind));
      } else if (cur.kind !== 'bot' && this.queue.some((j) => j.kind === 'bot' && this.accepts(lane, 'bot'))) {
        // The bot does not wait for an evaluation: it is stopped and runs again after the bot's search.
        cur.requeue = true;
        stop = true;
      }
      if (stop) this.sendStop(lane);
      return;
    }
    const i = this.queue.findIndex((j) => this.accepts(lane, j.kind));
    let next: Job | null = null;
    if (i >= 0) next = this.queue.splice(i, 1)[0];
    else if (this.analysis && this.accepts(lane, 'analyse') && !this.running(this.analysis)) next = this.analysis;
    if (!next) return;
    next.lines = [];
    lane.current = next;
    lane.stopSent = false;
    const opts: Record<string, string> = { ...BASE_OPTIONS, MultiPV: String(next.multiPv ?? 1), ...next.options };
    for (const [k, v] of Object.entries(opts)) {
      if (lane.sentOptions.get(k) !== v) {
        lane.post(`setoption name ${k} value ${v}`);
        lane.sentOptions.set(k, v);
      }
    }
    lane.post('position fen ' + next.fen);
    lane.post(next.go);
    if (next.kind !== 'analyse') {
      const job = next;
      lane.capTimer = setTimeout(() => {
        lane.capTimer = null;
        if (lane.current === job) this.sendStop(lane);
      }, searchCap(next.go) + CAP_MARGIN_MS);
    }
  }

  private running(job: Job): boolean {
    return this.main.current === job || this.evalLane?.current === job;
  }

  private onLine(lane: Lane, line: string): void {
    const job = lane.current;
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
    const stopped = lane.stopSent;
    lane.clearTimers();
    lane.current = null;
    lane.stopSent = false;
    const lines = job.lines.filter(Boolean);
    // A stopped search's lines still go to the evaluation cache, which keeps the deepest.
    if (lines.length) this.onLines?.(job.fen, lines);
    if (job.requeue) {
      this.enqueue(job);
    } else if (job.kind === 'analyse') {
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
      for (const lane of [this.main, this.evalLane]) {
        if (lane?.current?.kind === 'analyse') this.flush(lane.current);
      }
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
