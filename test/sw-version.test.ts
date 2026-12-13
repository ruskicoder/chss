// Two production builds that differ only in app code must give the service
// worker different VERSION values (and so different shell cache names);
// two identical builds must give the same one.
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build, type Plugin } from 'vite';
import { afterAll, describe, expect, it } from 'vitest';
import { swVersion } from '../scripts/vite-sw-plugin.mts';

const root = join(__dirname, '..');
const tmp = mkdtempSync(join(tmpdir(), 'chss-sw-'));
// A small public dir: the worker template and the opening book, without the
// engines and the Maia model, keeps the builds fast.
const publicDir = join(tmp, 'public');
mkdirSync(publicDir);
copyFileSync(join(root, 'public', 'sw.js'), join(publicDir, 'sw.js'));
copyFileSync(join(root, 'public', 'openings.json'), join(publicDir, 'openings.json'));

/** Changes the app bundle, as a code change would. */
function probe(marker: string): Plugin {
  return {
    name: 'probe',
    generateBundle(_, bundle) {
      for (const chunk of Object.values(bundle)) if (chunk.type === 'chunk' && chunk.isEntry) chunk.code += `\n;globalThis.__probe=${JSON.stringify(marker)};`;
    },
  };
}

async function buildVersion(name: string, marker: string): Promise<{ version: string; bundle: string }> {
  const outDir = join(tmp, name);
  await build({
    root,
    configFile: join(root, 'vite.config.mts'),
    publicDir,
    logLevel: 'silent',
    build: { outDir, emptyOutDir: true },
    plugins: [probe(marker)],
  });
  const sw = readFileSync(join(outDir, 'sw.js'), 'utf8');
  const version = /const VERSION = '([0-9a-f]{12})'/.exec(sw)?.[1];
  const bundle = /"\.\/(assets\/index-[^"]+\.js)"/.exec(sw)?.[1];
  if (!version || !bundle) throw new Error('sw.js was not filled in');
  return { version, bundle };
}

afterAll(() => rmSync(tmp, { recursive: true, force: true }));

describe('service worker VERSION', () => {
  it('changes when the app code changes, and only then', async () => {
    const a = await buildVersion('a', 'one');
    const a2 = await buildVersion('a2', 'one');
    const b = await buildVersion('b', 'two');
    expect(a2.version).toBe(a.version);
    expect(b.version).not.toBe(a.version);
    console.log(`same code: ${a.version} = ${a2.version}; changed code: ${a.version} -> ${b.version} (bundle ${a.bundle} -> ${b.bundle})`);
  }, 60000);

  it('hashes file content, not only names', () => {
    const files: [string, string][] = [['index.html', '<p>1</p>'], ['assets/index-x.js', 'a()']];
    const v1 = swVersion('tpl', files);
    expect(swVersion('tpl', [...files].reverse())).toBe(v1);
    expect(swVersion('tpl', [files[0], ['assets/index-x.js', 'b()']])).not.toBe(v1);
    expect(swVersion('tpl2', files)).not.toBe(v1);
  });
});
