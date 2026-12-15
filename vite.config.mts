import { createHash } from 'node:crypto';
import { readFileSync, rmSync, statSync } from 'node:fs';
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

/** The site the lite app downloads Maia and ONNX Runtime from. */
const MAIA_SITE = 'https://ruskicoder.github.io/chss/';
/** The ONNX Runtime files in public/ort/ (see scripts/vendor-ort.mjs). */
const ORT_FILE_NAMES = ['ort.wasm.min.js', 'ort-wasm-simd-threaded.mjs', 'ort-wasm-simd-threaded.wasm'];

type Flavour = 'web' | 'offline' | 'lite';

function flavourOf(mode: string): Flavour {
  if (mode === 'android-offline') return 'offline';
  if (mode === 'android-lite') return 'lite';
  return 'web';
}

/** The ONNX Runtime files with their sizes, and a version naming their content. */
function ortFiles(): { files: { name: string; bytes: number }[]; version: string } {
  const hash = createHash('sha256');
  const files = ORT_FILE_NAMES.map((name) => {
    const path = join(dirname(fileURLToPath(import.meta.url)), 'public', 'ort', name);
    hash.update(name).update(readFileSync(path));
    return { name, bytes: statSync(path).size };
  });
  return { files, version: `ort-${hash.digest('hex').slice(0, 12)}` };
}

/**
 * The Android builds: no service worker (the app's files are already on the
 * device), and in the lite build no Maia model or ONNX Runtime, which it
 * downloads from the site when first used.
 */
function androidOutput(flavour: Flavour): Plugin {
  let outDir = '';
  return {
    name: 'chss-android-output',
    apply: 'build',
    configResolved(c) {
      outDir = c.build.outDir;
    },
    closeBundle() {
      const drop = ['sw.js', ...(flavour === 'lite' ? ['maia3', 'ort'] : [])];
      for (const p of drop) rmSync(join(outDir, p), { recursive: true, force: true });
    },
  };
}

export default defineConfig(({ mode }) => {
  const flavour = flavourOf(mode);
  const ort = flavour === 'lite' ? ortFiles() : { files: [], version: '' };
  return {
    base: flavour === 'web' ? '/chss/' : '/',
    define: {
      __CHSS_FLAVOUR__: JSON.stringify(flavour),
      __CHSS_MAIA_REMOTE__: JSON.stringify(flavour === 'lite' ? MAIA_SITE : ''),
      __CHSS_ORT_VERSION__: JSON.stringify(ort.version),
      __CHSS_ORT_FILES__: JSON.stringify(ort.files),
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
