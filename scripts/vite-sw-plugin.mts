// Fills the precache list and the cache version into dist/sw.js after a build.
// public/sw.js holds the placeholders; in dev the service worker is not registered.
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import type { Plugin, ResolvedConfig } from 'vite';

// Never precached: the Maia model and runtime are large and load on demand.
const SKIP = [/^maia3\//, /^ort\//, /^maia-worker\.js$/, /^sw\.js$/, /\.map$/];

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...walk(p));
    else out.push(p);
  }
  return out;
}

export function swPrecache(): Plugin {
  let config: ResolvedConfig;
  return {
    name: 'chss-sw-precache',
    apply: 'build',
    configResolved(c) {
      config = c;
    },
    closeBundle() {
      const outDir = config.build.outDir;
      const files = walk(outDir)
        .map((p) => relative(outDir, p).split(sep).join('/'))
        .filter((f) => !SKIP.some((re) => re.test(f)))
        .sort();
      const swPath = join(outDir, 'sw.js');
      const hash = createHash('sha256').update(readFileSync(swPath));
      for (const f of files) hash.update(f).update(readFileSync(join(outDir, f)));
      const version = hash.digest('hex').slice(0, 12);
      const list = ['./', ...files.filter((f) => f !== 'index.html').map((f) => './' + f)];
      const sw = readFileSync(swPath, 'utf8')
        .replace('__CHSS_VERSION__', version)
        .replace("['__CHSS_PRECACHE__']", JSON.stringify(list));
      writeFileSync(swPath, sw);
      config.logger.info(`sw.js: ${list.length} files precached, version ${version}`);
    },
  };
}
