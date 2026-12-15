import { rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';
import { botsPlugin } from './scripts/vite-bots-plugin.mts';
import { swPrecache } from './scripts/vite-sw-plugin.mts';

// Builds:
//   vite build                         the site for GitHub Pages (dist/, base /chss/)
//   vite build --mode android-offline  the Android app with Maia inside (dist-android/)
//   vite build --mode android-lite     the Android app without Maia (dist-android/)
// The Android builds are copied into the app by `npx cap sync android`.

/** The site the lite app downloads the Maia model from. */
const MAIA_SITE = 'https://ruskicoder.github.io/chss/';

type Flavour = 'web' | 'offline' | 'lite';

function flavourOf(mode: string): Flavour {
  if (mode === 'android-offline') return 'offline';
  if (mode === 'android-lite') return 'lite';
  return 'web';
}

/** The viewport of index.html, and the same without viewport-fit=cover for the Android builds. */
const VIEWPORT_SITE = 'width=device-width, initial-scale=1, viewport-fit=cover, interactive-widget=resizes-content';
const VIEWPORT_APP = 'width=device-width, initial-scale=1, interactive-widget=resizes-content';

/**
 * The Android builds: no service worker (the app's files are already on the
 * device), and none of the WebAssembly engines: the app runs Stockfish and
 * Maia natively (android-plugins/chss-engines, src/engine/native.ts), so
 * engine/ (Stockfish), ort/ (ONNX Runtime Web) and maia-worker.js are left
 * out. The offline build keeps the Maia model (maia3/), which the native side
 * reads from the APK; the lite build leaves it out too: the app downloads it
 * from the site when first used.
 *
 * Their viewport has no viewport-fit=cover. Capacitor's SystemBars (insets
 * handling "native") pads the WebView by the status bar, navigation bar and
 * display cutout, so the page never lies under them, except when the page
 * asks for viewport-fit=cover and the WebView is version 140 or later: then
 * it hands the insets to the page instead (env(safe-area-inset-*)), which
 * would put the top bar under the status bar.
 */
function androidOutput(flavour: Flavour): Plugin {
  let outDir = '';
  return {
    name: 'chss-android-output',
    apply: 'build',
    configResolved(c) {
      outDir = c.build.outDir;
    },
    transformIndexHtml(html) {
      const meta = `<meta name="viewport" content="${VIEWPORT_SITE}">`;
      // Capacitor answers /favicon.ico with an empty response, which the WebView logs as a 404;
      // an app has no use for it.
      const ico = '<link rel="icon" href="/favicon.ico" sizes="48x48">\n';
      if (!html.includes(meta)) throw new Error(`index.html: expected ${meta}`);
      if (!html.includes(ico)) throw new Error(`index.html: expected ${ico}`);
      return html.replace(meta, `<meta name="viewport" content="${VIEWPORT_APP}">`).replace(ico, '');
    },
    closeBundle() {
      const drop = ['sw.js', 'engine', 'ort', 'maia-worker.js', ...(flavour === 'lite' ? ['maia3'] : [])];
      for (const p of drop) rmSync(join(outDir, p), { recursive: true, force: true });
    },
  };
}

export default defineConfig(({ mode }) => {
  const flavour = flavourOf(mode);
  // No build downloads ONNX Runtime any more: the site serves it next to the
  // worker, and the Android app has ONNX Runtime for Android inside.
  const ort = { files: [], version: '' };
  return {
    base: flavour === 'web' ? '/chss/' : '/',
    define: {
      __CHSS_FLAVOUR__: JSON.stringify(flavour),
      __CHSS_MAIA_REMOTE__: JSON.stringify(flavour === 'lite' ? MAIA_SITE : ''),
      __CHSS_ORT_VERSION__: JSON.stringify(ort.version),
      __CHSS_ORT_FILES__: JSON.stringify(ort.files),
    },
    resolve: {
      // The native engines exist only in the Android app (src/engine/native.ts);
      // the site gets the stub, so its bundle has no Capacitor.
      alias:
        flavour === 'web'
          ? [{ find: /^\.\/native$/, replacement: join(dirname(fileURLToPath(import.meta.url)), 'src/engine/native-web.ts') }]
          : [],
    },
    build: {
      target: 'es2022',
      sourcemap: false,
      assetsInlineLimit: 0,
      outDir: flavour === 'web' ? 'dist' : 'dist-android',
    },
    plugins: [botsPlugin(), flavour === 'web' ? swPrecache() : androidOutput(flavour)],
    test: {
      include: ['test/**/*.test.ts', 'src/**/*.test.ts'],
      environment: 'node',
    },
  };
});
