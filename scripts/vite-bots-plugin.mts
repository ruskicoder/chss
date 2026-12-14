// Turns bots/ into the module 'virtual:chss-bots' that src/persona/personas.ts reads:
// bots.json (who each bot is and how it behaves), the lines in bots/lines/<id>.txt, the opening
// repertoires in bots/repertoire/ and the original pictures in bots/avatars/.
//
// - Checks every file (scripts/bots-config.mts, bot-lines.mts, bot-repertoire.mts); a problem
//   stops the build (and shows the error overlay in dev) with a message naming the file, the
//   entry and field or the line number, and the problem.
// - For each picture: centre square crop, then WebP at every size in AVATAR_SIZES. In a build the
//   files go to dist/assets/bots/ (the originals are never copied); in dev they are made on
//   request and served from memory.
// - In dev, any change under bots/ reloads the page with the new config and pictures.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import sharp, { type Metadata } from 'sharp';
import type { Plugin, ResolvedConfig, ViteDevServer } from 'vite';
import type { BotProfile } from '../src/persona/profile.ts';
import { parseLines } from './bot-lines.mts';
import { parseRepertoire } from './bot-repertoire.mts';
import { BotConfigError, parseBots, type BotEntry } from './bots-config.mts';

export const VIRTUAL_ID = 'virtual:chss-bots';
const RESOLVED_ID = '\0' + VIRTUAL_ID;
/** Square sizes made from each picture: 64 for the 34 to 44 px avatars at 1x, 128 at 2x, 256 at 3x. */
export const AVATAR_SIZES = [64, 128, 256] as const;
/** Size used as the plain src (browsers without srcset). */
const SRC_SIZE = 128;
const DEV_PREFIX = '@chss-bots/';

/** One picture in every size, as the app uses it. */
export interface AvatarImage {
  src: string;
  srcset: string;
}

/** Centre square crop, then a WebP of `size` x `size` px. EXIF rotation is applied first. */
export async function avatarWebp(original: Buffer, size: number): Promise<Buffer> {
  return sharp(original)
    .rotate()
    .resize(size, size, { fit: 'cover', position: 'centre' })
    .webp({ quality: 85, effort: 5 })
    .toBuffer();
}

const short = (b: Buffer | string) => createHash('sha256').update(b).digest('hex').slice(0, 10);

/** Problems in several bot files at once. The message holds each file's message in turn. */
export class BotFilesError extends Error {
  constructor(readonly errors: BotConfigError[]) {
    super(errors.map((e) => e.message).join('\n\n'));
    this.name = 'BotFilesError';
  }
}

/** Reads and checks bots/bots.json in `dir`. Throws BotConfigError. */
export function loadBots(dir: string): BotEntry[] {
  const file = join(dir, 'bots.json');
  if (!existsSync(file)) throw new BotConfigError('bots/bots.json', ['the file is missing. It must exist at the repository root, in bots/bots.json.']);
  return parseBots(readFileSync(file, 'utf8'), {
    avatarExists: (f) => existsSync(join(dir, 'avatars', f)),
    linesExist: (id) => existsSync(join(dir, 'lines', `${id}.txt`)),
    repertoireExists: (f) => existsSync(join(dir, 'repertoire', f)),
  });
}

export interface LoadedBots {
  bots: BotEntry[];
  profiles: BotProfile[];
  /** Every file read, for the dev server's watcher. */
  files: string[];
}

/**
 * Reads and checks everything in bots/ (`dir`): bots.json, each bot's lines file and repertoire.
 * Throws BotConfigError, or BotFilesError when more than one file has problems.
 */
export function loadBotFiles(dir: string): LoadedBots {
  const bots = loadBots(dir);
  const errors: BotConfigError[] = [];
  const files = [join(dir, 'bots.json')];
  const profiles: BotProfile[] = [];
  for (const b of bots) {
    const linesFile = join(dir, 'lines', `${b.id}.txt`);
    files.push(linesFile);
    let lines: BotProfile['lines'] = { base: {}, uneasy: {}, evil: {}, extra: {} };
    try {
      lines = parseLines(readFileSync(linesFile, 'utf8'), { file: `bots/lines/${b.id}.txt`, id: b.id, moods: !!b.moods });
    } catch (e) {
      if (!(e instanceof BotConfigError)) throw e;
      errors.push(e);
    }
    let repertoire: BotProfile['repertoire'] = [];
    if (b.repertoire) {
      const repFile = join(dir, 'repertoire', b.repertoire);
      files.push(repFile);
      try {
        repertoire = parseRepertoire(readFileSync(repFile, 'utf8'), `bots/repertoire/${b.repertoire}`);
      } catch (e) {
        if (!(e instanceof BotConfigError)) throw e;
        errors.push(e);
      }
    }
    profiles.push({
      id: b.id,
      talkEvery: b.talkEvery,
      moods: b.moods,
      fullStrengthAfterBlunder: b.fullStrengthAfterBlunder,
      forcing: b.forcing,
      repertoire,
      info: b.info,
      tag: b.tag,
      extraLines: b.extraLines,
      lines,
    });
  }
  if (errors.length === 1) throw errors[0];
  if (errors.length) throw new BotFilesError(errors);
  return { bots, profiles, files };
}

export function botsPlugin(): Plugin {
  let config: ResolvedConfig;
  let dir = '';
  let server: ViteDevServer | undefined;
  /** dev: served file name -> how to make it. */
  const devFiles = new Map<string, { path: string; size: number }>();
  /** dev: made files, by name (the name holds the content hash, so it never goes stale). */
  const devCache = new Map<string, Promise<Buffer>>();

  return {
    name: 'chss-bots',
    configResolved(c) {
      config = c;
      dir = resolve(c.root, 'bots');
    },
    resolveId(id) {
      return id === VIRTUAL_ID ? RESOLVED_ID : null;
    },
    async load(id) {
      if (id !== RESOLVED_ID) return null;
      this.addWatchFile(join(dir, 'bots.json'));
      let loaded: LoadedBots;
      try {
        loaded = loadBotFiles(dir);
      } catch (e) {
        if (e instanceof BotConfigError || e instanceof BotFilesError) this.error(e.message);
        throw e;
      }
      for (const f of loaded.files) this.addWatchFile(f);
      const { bots, profiles } = loaded;
      const build = config.command === 'build';
      const base = config.base.endsWith('/') ? config.base : config.base + '/';

      const image = async (bot: BotEntry, file: string, kind: string): Promise<AvatarImage | null> => {
        if (!file) return null;
        const path = join(dir, 'avatars', file);
        this.addWatchFile(path);
        const original = readFileSync(path);
        let meta: Metadata;
        try {
          meta = await sharp(original).metadata();
        } catch {
          this.error(
            new BotConfigError('bots/bots.json', [
              `entry "${bot.id}", field "${kind === 'evil' ? 'avatarEvil' : 'avatar'}": bots/avatars/${file} could not be read as a PNG, JPG or WebP picture. Save it again as PNG and try once more.`,
            ]).message,
          );
        }
        const side = Math.min(meta.width ?? 0, meta.height ?? 0);
        if (side < AVATAR_SIZES[AVATAR_SIZES.length - 1])
          this.warn(`bots/avatars/${file} is ${meta.width}x${meta.height} px; pictures of 256 px or more on the short side look sharper.`);
        const urls: Record<number, string> = {};
        for (const size of AVATAR_SIZES) {
          const stem = `${bot.id}${kind ? '-' + kind : ''}-${size}`;
          if (build) {
            const data = await avatarWebp(original, size);
            const fileName = `assets/bots/${stem}-${short(data)}.webp`;
            this.emitFile({ type: 'asset', fileName, source: data });
            urls[size] = base + fileName;
          } else {
            const name = `${stem}-${short(original)}.webp`;
            devFiles.set(name, { path, size });
            urls[size] = base + DEV_PREFIX + name;
          }
        }
        return { src: urls[SRC_SIZE], srcset: AVATAR_SIZES.map((s) => `${urls[s]} ${s}w`).join(', ') };
      };

      const out = [];
      for (const b of bots) {
        const { id, name, title, bio, style, rating, color, credits } = b;
        out.push({ id, name, title, bio, style, rating, color, credits, avatar: await image(b, b.avatar, ''), avatarEvil: await image(b, b.avatarEvil, 'evil') });
      }
      return (
        `// Generated from bots/ by scripts/vite-bots-plugin.mts.\n` +
        `export default ${JSON.stringify(out, null, 2)};\n` +
        `export const profiles = ${JSON.stringify(profiles)};\n`
      );
    },
    configureServer(s) {
      server = s;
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
      s.middlewares.use((req, res, next) => {
        const url = (req.url ?? '').split('?')[0];
        const at = url.indexOf('/' + DEV_PREFIX);
        if (at < 0) return next();
        const name = decodeURIComponent(url.slice(at + 1 + DEV_PREFIX.length));
        const spec = devFiles.get(name);
        if (!spec) {
          res.statusCode = 404;
          res.end('Unknown bot picture');
          return;
        }
        let made = devCache.get(name);
        if (!made) {
          made = avatarWebp(readFileSync(spec.path), spec.size);
          devCache.set(name, made);
        }
        made.then(
          (data) => {
            res.setHeader('Content-Type', 'image/webp');
            res.setHeader('Cache-Control', 'no-cache');
            res.end(data);
          },
          (e) => {
            devCache.delete(name);
            res.statusCode = 500;
            res.end(String(e));
          },
        );
      });
    },
  };
}
