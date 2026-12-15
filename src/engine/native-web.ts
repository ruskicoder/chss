// The site's build of ./native (see the alias in vite.config.mts): no native
// engines, so Capacitor is not in the site's bundle and the site runs the
// WebAssembly engines exactly as before.

export const NATIVE_ENGINES = false;

export function nativeStockfishInfo(): Promise<never> {
  return Promise.reject(new Error('no native engines on the web'));
}

export function nativeStockfishWorker(): Worker {
  throw new Error('no native engines on the web');
}

export function nativeMaiaWorker(): Worker {
  throw new Error('no native engines on the web');
}
