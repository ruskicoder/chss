import { describe, expect, it } from 'vitest';
import { DEFAULTS, sanitize } from '../src/settings';
import { moveSoundKind, SoundPlayer } from '../src/ui/sound';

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
});
