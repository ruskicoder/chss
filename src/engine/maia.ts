// STUB. The build/maia branch replaces this whole file with the real Maia-3
// engine (worker, ONNX runtime, tensor code). Keep the export name and
// signature: createMaiaEngine(baseUrl: string): HumanEngine.

import type { HumanEngine, HumanEngineStatus, HumanPolicy } from './human';

export function createMaiaEngine(baseUrl: string): HumanEngine {
  void baseUrl;
  let status: HumanEngineStatus = 'idle';
  const listeners: ((s: HumanEngineStatus, progress?: number, message?: string) => void)[] = [];
  const message = 'Maia not built yet';
  return {
    status: () => status,
    onStatus(cb) {
      listeners.push(cb);
    },
    load(): Promise<void> {
      status = 'error';
      for (const cb of listeners) cb(status, undefined, message);
      return Promise.reject(new Error(message));
    },
    policy(): Promise<HumanPolicy> {
      return Promise.reject(new Error(message));
    },
    dispose() {
      status = 'idle';
    },
  };
}
