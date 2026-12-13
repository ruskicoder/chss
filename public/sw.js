// CHSS service worker. The build fills in the version and the precache list
// (scripts/vite-sw-plugin.ts). Precached on install: the app shell, the
// Stockfish files and the opening book. The Maia model and runtime are never
// fetched on install; the runtime files are cached after their first download.
// The Maia model itself is kept in IndexedDB by the Maia worker, so .onnx files
// are not cached here.

const VERSION = '__CHSS_VERSION__';
const PRECACHE = ['__CHSS_PRECACHE__'];
const SHELL = 'chss-shell-' + VERSION;
// Not versioned: Maia runtime files are large and change only with the model.
const RUNTIME = 'chss-maia-runtime-v1';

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
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('chss-shell-') && k !== SHELL).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

const scope = new URL(self.registration.scope);
function rel(url) {
  return url.pathname.startsWith(scope.pathname) ? url.pathname.slice(scope.pathname.length) : null;
}
function isMaiaRuntime(path) {
  return (path.startsWith('ort/') || path === 'maia-worker.js' || path.startsWith('maia3/')) && !path.endsWith('.onnx');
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
    event.respondWith(
      caches.open(RUNTIME).then((c) =>
        c.match(req, { ignoreVary: true }).then(
          (hit) =>
            hit ||
            fetch(req).then((res) => {
              if (res.ok) c.put(req, res.clone());
              return res;
            }),
        ),
      ),
    );
    return;
  }

  event.respondWith(caches.match(req, { ignoreSearch: true, ignoreVary: true }).then((hit) => hit || fetch(req)));
});
