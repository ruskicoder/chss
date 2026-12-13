// Runs the Stockfish lite build (public/engine, copied by `npm run copy-engine`)
// in a Node child process for tests that need a real engine.

import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { parseInfo, type Line } from '../../src/engine/uci';

export const ENGINE_PATH = join(__dirname, '..', '..', 'public', 'engine', 'stockfish-19-lite-single.js');

export class NodeEngine {
  private p: ChildProcessWithoutNullStreams;
  private buf = '';
  private waiter: ((line: string) => void) | null = null;

  static available(): boolean {
    return existsSync(ENGINE_PATH);
  }

  constructor() {
    this.p = spawn(process.execPath, [ENGINE_PATH], { stdio: ['pipe', 'pipe', 'pipe'] });
    this.p.stdout.on('data', (d) => {
      this.buf += d.toString();
      let i;
      while ((i = this.buf.indexOf('\n')) >= 0) {
        const line = this.buf.slice(0, i).trim();
        this.buf = this.buf.slice(i + 1);
        this.waiter?.(line);
      }
    });
  }

  private send(cmd: string): void {
    this.p.stdin.write(cmd + '\n');
  }

  /** Waits for a line matching `re`. After `stopAfterMs` it sends `stop` once (the search then ends with bestmove). */
  private until(re: RegExp, onLine?: (l: string) => void, stopAfterMs = 0): Promise<string> {
    return new Promise((resolve, reject) => {
      const stop = stopAfterMs ? setTimeout(() => this.send('stop'), stopAfterMs) : null;
      const t = setTimeout(() => reject(new Error('engine timeout waiting for ' + re)), stopAfterMs + 60000);
      this.waiter = (line) => {
        onLine?.(line);
        if (re.test(line)) {
          clearTimeout(t);
          if (stop) clearTimeout(stop);
          this.waiter = null;
          resolve(line);
        }
      };
    });
  }

  async init(): Promise<void> {
    this.send('uci');
    await this.until(/^uciok/);
    this.send('setoption name Hash value 16');
    this.send('isready');
    await this.until(/^readyok/);
  }

  /** Searches to `depth` (stopped after `maxMs`) and returns the final line per MultiPV slot. */
  async search(fen: string, depth: number, multiPv: number, maxMs = 90000): Promise<Line[]> {
    this.send('ucinewgame');
    this.send(`setoption name MultiPV value ${multiPv}`);
    this.send('position fen ' + fen);
    const lines: Line[] = [];
    this.send(`go depth ${depth}`);
    await this.until(
      /^bestmove/,
      (l) => {
        const p = parseInfo(l);
        if (p && !p.bound) lines[p.multipv - 1] = p;
      },
      maxMs,
    );
    return lines.filter(Boolean);
  }

  quit(): void {
    this.send('quit');
    this.p.kill();
  }
}
