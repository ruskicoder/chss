// CHSS service worker. The build fills in the versions and the precache list
// (scripts/vite-sw-plugin.mts). Precached on install: the app shell, the
// Stockfish files and the opening book. Maia files are never fetched on
// install: the worker, the ONNX runtime and the tensor chunk are cached after
// their first download. The Maia model itself is kept in IndexedDB by the
// Maia worker, so .onnx files are not cached here.

const VERSION = '__CHSS_VERSION__';
const PRECACHE = ['__CHSS_PRECACHE__'];
const SHELL = 'chss-shell-' + VERSION;
// Versioned by the Maia files' own hash, so an app-only deploy keeps the
// 15 MB runtime cached.
const RUNTIME = 'chss-maia-__CHSS_MAIA_VERSION__';

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(SHELL)
      .then((c) => c.addAll(PRECACHE))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => (k.startsWith('chss-shell-') && k !== SHELL) || (k.startsWith('chss-maia-') && k !== RUNTIME))
            .map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

const scope = new URL(self.registration.scope);
function rel(url) {
  return url.pathname.startsWith(scope.pathname) ? url.pathname.slice(scope.pathname.length) : null;
}
function isMaiaRuntime(path) {
  if (path.endsWith('.onnx')) return false;
  return path.startsWith('ort/') || path === 'maia-worker.js' || path.startsWith('maia3/');
}
function cacheAfterUse(cacheName, req) {
  return caches.open(cacheName).then((c) =>
    c.match(req, { ignoreVary: true }).then(
      (hit) =>
        hit ||
        fetch(req).then((res) => {
          if (res.ok) c.put(req, res.clone());
          return res;
        }),
    ),
  );
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  const path = rel(url);
  if (path === null) return;

  if (req.mode === 'navigate') {
    // Network first so a new deploy shows at once; the cached shell offline.
    event.respondWith(
      fetch(req).catch(() => caches.match('./', { ignoreSearch: true, ignoreVary: true }).then((r) => r || caches.match(req, { ignoreVary: true }))),
    );
    return;
  }

  if (isMaiaRuntime(path)) {
    event.respondWith(cacheAfterUse(RUNTIME, req));
    return;
  }
  if (/^assets\/maiaTensor-[^/]*\.js$/.test(path)) {
    // Maia's input tables: app cache, but only after the first use.
    event.respondWith(cacheAfterUse(SHELL, req));
    return;
  }

  if (path.endsWith('.onnx')) return; // the worker keeps the model in IndexedDB

  event.respondWith(caches.match(req, { ignoreSearch: true, ignoreVary: true }).then((hit) => hit || fetch(req)));
});
