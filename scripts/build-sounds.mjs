// Builds public/sounds/*.{ogg,mp3} from CC0 recordings of real wooden chess
// pieces on Freesound. The recordings are not stored in this repository:
// download the "HQ preview" of each source below into a folder and run
//
//   node scripts/build-sounds.mjs <folder>
//
// Needs ffmpeg with libvorbis and libmp3lame. Every source, its author and
// its licence is listed in NOTICE.md. Edits: cut, faded, layered, mixed to
// mono, peak-normalised and encoded; no other processing.

import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync, statSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** Freesound sound id -> preview file name, author and page. All CC0 1.0. */
export const SOURCES = {
  366065: { file: '366065_6040409-hq.mp3', author: 'simone_ds', page: 'https://freesound.org/people/simone_ds/sounds/366065/' },
  733927: { file: '733927_15803939-hq.mp3', author: 'JJTaynos', page: 'https://freesound.org/people/JJTaynos/sounds/733927/' },
  733932: { file: '733932_15803939-hq.mp3', author: 'JJTaynos', page: 'https://freesound.org/people/JJTaynos/sounds/733932/' },
  467282: { file: '467282_9895957-hq.mp3', author: 'XfiXy8 (recordist Peter Brucker)', page: 'https://freesound.org/people/XfiXy8/sounds/467282/' },
  569788: { file: '569788_2940947-hq.mp3', author: 'taure', page: 'https://freesound.org/people/taure/sounds/569788/' },
};

/**
 * Each sound is one or more cuts: [source id, start s, length s, delay s, gain].
 * peak: target peak in dBFS after mixing.
 */
export const SOUNDS = {
  // One piece set down firmly.
  move: { peak: -3, cuts: [[733927, 30.122, 0.22, 0, 1]] },
  // A bright clack of wood on wood, then the piece landing.
  capture: { peak: -2, cuts: [[366065, 18.707, 0.2, 0, 1], [733927, 24.4, 0.24, 0.035, 0.8]] },
  // A heavy slam.
  check: { peak: -1, cuts: [[733932, 14.357, 0.3, 0, 1]] },
  // King, then rook.
  castle: { peak: -3, cuts: [[733927, 40.942, 0.2, 0, 1], [733927, 35.674, 0.24, 0.17, 1]] },
  // A light tap as the pawn leaves, then the new piece set down.
  promote: { peak: -3, cuts: [[366065, 21.247, 0.16, 0, 0.7], [733932, 25.073, 0.3, 0.2, 1]] },
  // Three pieces placed on the board.
  start: { peak: -4, cuts: [[733932, 19.486, 0.2, 0, 0.9], [733932, 22.205, 0.2, 0.15, 0.8], [733932, 30.506, 0.3, 0.3, 1]] },
  // A set of pieces dropped on the board.
  end: { peak: -4, cuts: [[467282, 0, 1.25, 0, 1]] },
  // Two hesitant taps.
  illegal: { peak: -9, cuts: [[569788, 2.849, 0.15, 0, 1], [569788, 3.018, 0.16, 0.13, 1]] },
  // A soft touch of a piece, for stepping through the history and undo.
  tick: { peak: -16, cuts: [[366065, 5.577, 0.09, 0, 1]] },
};

const FADE_IN = 0.003;

function ffmpeg(args) {
  return execFileSync('ffmpeg', ['-hide_banner', '-v', 'error', '-y', ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
}

function peakDb(file) {
  const out = execFileSync('ffmpeg', ['-hide_banner', '-i', file, '-af', 'volumedetect', '-f', 'null', '-'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  return out;
}

function build(srcDir, outDir) {
  const tmp = mkdtempSync(join(tmpdir(), 'chss-sounds-'));
  mkdirSync(outDir, { recursive: true });
  for (const [name, def] of Object.entries(SOUNDS)) {
    const inputs = [];
    const chains = [];
    def.cuts.forEach(([id, start, len, delay, gain], i) => {
      inputs.push('-ss', String(start), '-t', String(len), '-i', join(srcDir, SOURCES[id].file));
      const fadeOut = Math.min(0.12, len * 0.6);
      chains.push(
        `[${i}:a]aformat=channel_layouts=mono:sample_rates=44100,afade=t=in:d=${FADE_IN},afade=t=out:st=${(len - fadeOut).toFixed(3)}:d=${fadeOut.toFixed(3)},volume=${gain},adelay=${Math.round(delay * 1000)}:all=1[c${i}]`,
      );
    });
    const mix = def.cuts.map((_, i) => `[c${i}]`).join('') + `amix=inputs=${def.cuts.length}:normalize=0[m]`;
    const raw = join(tmp, `${name}.wav`);
    ffmpeg([...inputs, '-filter_complex', [...chains, mix].join(';'), '-map', '[m]', '-ac', '1', '-ar', '44100', raw]);
    const m = /max_volume: (-?[\d.]+) dB/.exec(peakDb(raw));
    const gainDb = def.peak - (m ? parseFloat(m[1]) : 0);
    const wav = join(tmp, `${name}-n.wav`);
    ffmpeg(['-i', raw, '-af', `volume=${gainDb.toFixed(2)}dB`, wav]);
    ffmpeg(['-i', wav, '-c:a', 'libvorbis', '-q:a', '3', '-ac', '1', '-map_metadata', '-1', join(outDir, `${name}.ogg`)]);
    ffmpeg(['-i', wav, '-c:a', 'libmp3lame', '-b:a', '64k', '-ac', '1', '-map_metadata', '-1', '-id3v2_version', '0', '-write_xing', '0', join(outDir, `${name}.mp3`)]);
    const kb = (f) => (statSync(join(outDir, f)).size / 1024).toFixed(1);
    console.log(`${name.padEnd(8)} ogg ${kb(`${name}.ogg`)} KB  mp3 ${kb(`${name}.mp3`)} KB`);
  }
  rmSync(tmp, { recursive: true, force: true });
}

const src = process.argv[2];
if (!src) {
  console.error('Usage: node scripts/build-sounds.mjs <folder with the Freesound previews>');
  process.exit(1);
}
build(src, join(import.meta.dirname, '..', 'public', 'sounds'));
