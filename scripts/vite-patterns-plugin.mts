// Turns patterns/ (openings-extra.txt and motifs.json) into the module 'virtual:chss-patterns'
// that src/patterns/library.ts imports. library.ts is loaded with a dynamic import(), so the
// compiled data and the detectors are one small chunk that is fetched only when the
// "Name patterns" option is on (and precached by the service worker like every app file).
//
// - Checks both files with scripts/patterns-config.mts; a problem stops the build (and shows
//   the error overlay in dev) with messages naming the file and the line.
// - In dev, a change under patterns/ reloads the page with the new names.
import { existsSync, readFileSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import type { Plugin, ViteDevServer } from 'vite';
import { bookOptions, compilePatterns, EXTRA_FILE, MOTIFS_FILE, PatternConfigError } from './patterns-config.mts';

export const PATTERNS_ID = 'virtual:chss-patterns';
const RESOLVED_ID = '\0' + PATTERNS_ID;

/** Reads and checks the pattern files under `root`. Throws PatternConfigError. */
export function loadPatterns(root: string): ReturnType<typeof compilePatterns> {
  const read = (file: string) => {
    const p = join(root, file);
    if (!existsSync(p)) throw new PatternConfigError([{ file, messages: [`the file is missing. It must exist at the repository root, in ${file}.`] }]);
    return readFileSync(p, 'utf8');
  };
  const book = join(root, 'public', 'openings.json');
  return compilePatterns(read(EXTRA_FILE), read(MOTIFS_FILE), existsSync(book) ? bookOptions(readFileSync(book, 'utf8')) : {});
}

export function patternsPlugin(): Plugin {
  let root = '';
  let server: ViteDevServer | undefined;
  return {
    name: 'chss-patterns',
    configResolved(c) {
      root = c.root;
    },
    resolveId(id) {
      return id === PATTERNS_ID ? RESOLVED_ID : null;
    },
    load(id) {
      if (id !== RESOLVED_ID) return null;
      this.addWatchFile(join(root, EXTRA_FILE));
      this.addWatchFile(join(root, MOTIFS_FILE));
      try {
        const { data, notes } = loadPatterns(root);
        for (const n of notes) this.warn(n);
        return `// Generated from patterns/ by scripts/vite-patterns-plugin.mts.\nexport default ${JSON.stringify(data)};\n`;
      } catch (e) {
        if (e instanceof PatternConfigError) this.error(e.message);
        throw e;
      }
    },
    configureServer(s) {
      server = s;
      const dir = resolve(root, 'patterns');
      s.watcher.add(dir);
      const onChange = (file: string) => {
        const rel = relative(dir, file);
        if (rel.startsWith('..') || rel.split(sep)[0] === '' || !server) return;
        const mod = server.moduleGraph.getModuleById(RESOLVED_ID);
        if (mod) server.moduleGraph.invalidateModule(mod);
        server.ws.send({ type: 'full-reload' });
      };
      s.watcher.on('add', onChange);
      s.watcher.on('change', onChange);
      s.watcher.on('unlink', onChange);
    },
  };
}
