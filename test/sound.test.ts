import { describe, expect, it } from 'vitest';
import { DEFAULTS, sanitize } from '../src/settings';
import { existsSync, statSync } from 'node:fs';
import { moveSoundKind, preferredFormat, SOUND_FILE, SOUND_KINDS, SoundPlayer } from '../src/ui/sound';

/** A stand-in AudioContext that counts the sources it starts. */
function fakeAudio() {
  const log = { contexts: 0, started: 0 };
  const param = () => ({ value: 0, setValueAtTime() {}, exponentialRampToValueAtTime() {} });
  const node = () => {
    const n: Record<string, unknown> = {
      gain: param(),
      frequency: param(),
      Q: param(),
      type: '',
      buffer: null,
      connect: (next: unknown) => next,
      start: () => log.started++,
      stop() {},
    };
    return n;
  };
  class Ctx {
    currentTime = 0;
    sampleRate = 8000;
    state = 'running';
    destination = node();
    constructor() {
      log.contexts++;
    }
    createGain = node;
    createOscillator = node;
    createBufferSource = node;
    createBiquadFilter = node;
    createDynamicsCompressor = node;
    createBuffer = (_c: number, len: number) => ({ getChannelData: () => new Float32Array(len) });
    /** Decodes anything except bytes starting with "BAD". */
    decodeAudioData(data: ArrayBuffer, ok: (b: AudioBuffer) => void, fail: (e: unknown) => void) {
      const head = new TextDecoder().decode(new Uint8Array(data).slice(0, 3));
      if (head === 'BAD') fail(new Error('cannot decode'));
      else ok({ duration: data.byteLength / 1000, tag: head } as unknown as AudioBuffer);
    }
    resume() {
      return Promise.resolve();
    }
  }
  return { Ctor: Ctx as unknown as new () => AudioContext, log };
}

describe('sounds', () => {
  it('picks the sound from the SAN', () => {
    expect(moveSoundKind('e4')).toBe('move');
    expect(moveSoundKind('Nxe5')).toBe('capture');
    expect(moveSoundKind('Bxf7+')).toBe('check');
    expect(moveSoundKind('Qxf7#')).toBe('check');
    expect(moveSoundKind('O-O')).toBe('castle');
    expect(moveSoundKind('O-O-O+')).toBe('castle');
    expect(moveSoundKind('exd8=Q+')).toBe('promotion');
  });

  it('stays silent and creates no audio context before a user gesture', () => {
    const { Ctor, log } = fakeAudio();
    const s = new SoundPlayer({ enabled: true, volume: 0.6 }, Ctor);
    s.play('move');
    expect(log).toEqual({ contexts: 0, started: 0 });
    s.unlock();
    s.play('move');
    expect(log.contexts).toBe(1);
    expect(log.started).toBeGreaterThan(0);
  });

  it('plays nothing when muted or at volume 0', () => {
    const { Ctor, log } = fakeAudio();
    const s = new SoundPlayer({ enabled: false, volume: 0.6 }, Ctor);
    s.unlock();
    s.play('capture');
    expect(log.started).toBe(0);
    s.enabled = true;
    s.volume = 0;
    s.play('capture');
    expect(log.started).toBe(0);
    s.volume = 0.5;
    for (const k of ['move', 'capture', 'check', 'castle', 'promotion', 'start', 'end', 'illegal', 'tick'] as const) s.play(k);
    expect(log.started).toBeGreaterThan(9);
  });

  it('keeps sound on at a moderate volume by default and sanitizes stored values', () => {
    expect(DEFAULTS.sound).toBe(true);
    expect(DEFAULTS.volume).toBeGreaterThan(0.3);
    expect(DEFAULTS.volume).toBeLessThan(0.8);
    expect(sanitize({ sound: false, volume: 0.25 })).toMatchObject({ sound: false, volume: 0.25 });
    expect(sanitize({ sound: 'yes', volume: 7 })).toMatchObject({ sound: true, volume: 1 });
    expect(sanitize({ volume: 'loud' }).volume).toBe(DEFAULTS.volume);
  });

  it('ships a small mono recording of every sound in both formats', () => {
    for (const k of SOUND_KINDS)
      for (const ext of ['ogg', 'mp3']) {
        const f = `public/sounds/${SOUND_FILE[k]}.${ext}`;
        expect(existsSync(f), f).toBe(true);
        expect(statSync(f).size, f).toBeLessThan(30 * 1024);
      }
  });

  it('prefers Ogg Vorbis where the browser plays it, MP3 otherwise', () => {
    expect(preferredFormat((t) => (t.includes('vorbis') ? 'probably' : ''))).toBe('ogg');
    expect(preferredFormat(() => '')).toBe('mp3');
    expect(preferredFormat(undefined)).toBe('mp3');
  });
});

/** A fetch stand-in serving the given files (name -> first bytes). */
function fakeFetch(files: Record<string, string>) {
  const urls: string[] = [];
  const fn = async (url: string) => {
    urls.push(url);
    const name = url.split('/').pop()!;
    const body = files[name];
    return { ok: body !== undefined, status: body === undefined ? 404 : 200, arrayBuffer: async () => new TextEncoder().encode(body ?? '').buffer as ArrayBuffer };
  };
  return { fn, urls };
}

const tick = () => new Promise((r) => setTimeout(r, 0));

describe('recorded sounds', () => {
  const all = (ext: string, body = 'OGG') => Object.fromEntries(SOUND_KINDS.map((k) => [`${SOUND_FILE[k]}.${ext}`, body]));

  it('fetches the files early and plays the recordings, not the synthesiser', async () => {
    const { Ctor, log } = fakeAudio();
    const f = fakeFetch(all('ogg'));
    const s = new SoundPlayer({ enabled: true, volume: 0.6, base: '/chss/sounds/', format: 'ogg', fetch: f.fn }, Ctor);
    s.preload();
    expect(f.urls).toContain('/chss/sounds/promote.ogg');
    expect(log.contexts).toBe(0);
    s.unlock();
    await tick();
    await tick();
    for (const k of SOUND_KINDS) expect(s.sourceOf(k)).toBe('file');
    s.play('move');
    s.play('capture');
    expect(s.stats).toEqual({ file: 2, synth: 0 });
    expect(log.started).toBe(2);
    expect(f.urls.filter((u) => u.endsWith('.mp3'))).toEqual([]);
  });

  it('plays a sound asked for before its file is decoded once it arrives', async () => {
    const { Ctor } = fakeAudio();
    const s = new SoundPlayer({ enabled: true, volume: 0.6, base: '/s/', format: 'ogg', fetch: fakeFetch(all('ogg')).fn }, Ctor);
    s.unlock();
    s.play('check');
    expect(s.sourceOf('check')).toBe('pending');
    await tick();
    await tick();
    expect(s.stats).toEqual({ file: 1, synth: 0 });
  });

  it('tries MP3 when the Ogg file does not decode', async () => {
    const { Ctor } = fakeAudio();
    const f = fakeFetch({ ...all('ogg', 'BAD'), ...all('mp3', 'MP3') });
    const s = new SoundPlayer({ enabled: true, volume: 0.6, base: '/s/', format: 'ogg', fetch: f.fn }, Ctor);
    s.unlock();
    await tick();
    await tick();
    await tick();
    expect(s.sourceOf('castle')).toBe('file');
    expect(f.urls).toContain('/s/castle.mp3');
  });

  it('falls back to the synthesised sound only for a file that cannot load', async () => {
    const { Ctor } = fakeAudio();
    const files = all('ogg');
    delete files['end.ogg'];
    const s = new SoundPlayer({ enabled: true, volume: 0.6, base: '/s/', format: 'ogg', fetch: fakeFetch(files).fn }, Ctor);
    const warn = console.warn;
    console.warn = () => {};
    s.unlock();
    await tick();
    await tick();
    await tick();
    console.warn = warn;
    expect(s.sourceOf('end')).toBe('synth');
    expect(s.sourceOf('move')).toBe('file');
    s.play('end');
    s.play('move');
    expect(s.stats).toEqual({ file: 1, synth: 1 });
  });

  it('stays silent when muted, whatever the source', async () => {
    const { Ctor, log } = fakeAudio();
    const s = new SoundPlayer({ enabled: false, volume: 0.6, base: '/s/', format: 'ogg', fetch: fakeFetch(all('ogg')).fn }, Ctor);
    s.unlock();
    await tick();
    await tick();
    s.play('move');
    expect(log.started).toBe(0);
    expect(s.stats).toEqual({ file: 0, synth: 0 });
  });
});
