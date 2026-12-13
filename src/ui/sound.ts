// Game sounds: recordings of real wooden chess pieces (public/sounds, CC0,
// see NOTICE.md), played with the Web Audio API. If a file cannot be fetched
// or decoded, that sound is synthesised instead.
//
// Browsers only let a page make sound after a user gesture, so the audio
// context is created by unlock(), which the app calls on the first pointer or
// key press. Until then play() does nothing. preload() fetches the files
// earlier, so they are ready to decode at the first gesture.

export type SoundKind = 'move' | 'capture' | 'check' | 'castle' | 'promotion' | 'start' | 'end' | 'illegal' | 'tick';

export const SOUND_KINDS: SoundKind[] = ['move', 'capture', 'check', 'castle', 'promotion', 'start', 'end', 'illegal', 'tick'];

/** File name (without extension) of each sound in public/sounds. */
export const SOUND_FILE: Record<SoundKind, string> = {
  move: 'move',
  capture: 'capture',
  check: 'check',
  castle: 'castle',
  promotion: 'promote',
  start: 'start',
  end: 'end',
  illegal: 'illegal',
  tick: 'tick',
};

export type SoundFormat = 'ogg' | 'mp3';

/** Ogg Vorbis where the browser plays it, MP3 otherwise (older Safari). */
export function preferredFormat(canPlay: ((type: string) => string) | undefined = defaultCanPlay()): SoundFormat {
  return canPlay?.('audio/ogg; codecs="vorbis"') ? 'ogg' : 'mp3';
}

function defaultCanPlay(): ((type: string) => string) | undefined {
  try {
    if (typeof document === 'undefined') return undefined;
    const a = document.createElement('audio');
    return (t) => a.canPlayType(t);
  } catch {
    return undefined;
  }
}

/** The sound for a move from its SAN: promotion, castle, check, capture, then a plain move. */
export function moveSoundKind(san: string): SoundKind {
  if (san.includes('=')) return 'promotion';
  if (san.startsWith('O-O')) return 'castle';
  if (/[+#]$/.test(san)) return 'check';
  if (san.includes('x')) return 'capture';
  return 'move';
}

type AudioCtor = new () => AudioContext;
type Fetch = (url: string) => Promise<{ ok: boolean; status?: number; arrayBuffer(): Promise<ArrayBuffer> }>;

export interface SoundOptions {
  enabled: boolean;
  /** 0..1 */
  volume: number;
  /** Where the recordings are, e.g. "/chss/sounds/". Without it every sound is synthesised. */
  base?: string;
  /** First format to try; the other one is the fallback. Default: preferredFormat(). */
  format?: SoundFormat;
  fetch?: Fetch;
}

/** A sound that waits longer than this for its file is dropped rather than played late. */
const LATE_MS = 400;

export class SoundPlayer {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  enabled: boolean;
  private vol: number;
  private readonly base?: string;
  private readonly format: SoundFormat;
  private readonly fetcher?: Fetch;
  private bytes = new Map<string, Promise<ArrayBuffer | null>>();
  private decoding = new Map<SoundKind, Promise<AudioBuffer | null>>();
  private buffers = new Map<SoundKind, AudioBuffer>();
  private failed = new Set<SoundKind>();
  /** How many sounds were played from a recording, and how many were synthesised. */
  readonly stats = { file: 0, synth: 0 };

  constructor(
    opts: SoundOptions,
    private Ctor: AudioCtor | undefined = (globalThis as { AudioContext?: AudioCtor }).AudioContext ??
      (globalThis as { webkitAudioContext?: AudioCtor }).webkitAudioContext,
  ) {
    this.enabled = opts.enabled;
    this.vol = clamp01(opts.volume);
    this.base = opts.base;
    this.format = opts.format ?? preferredFormat();
    this.fetcher = opts.fetch ?? (typeof fetch === 'function' ? (u) => fetch(u) : undefined);
  }

  /** Where each sound comes from: a decoded recording, the synthesiser, or not known yet. */
  sourceOf(kind: SoundKind): 'file' | 'synth' | 'pending' {
    if (this.buffers.has(kind)) return 'file';
    if (!this.base || !this.fetcher || this.failed.has(kind)) return 'synth';
    return 'pending';
  }

  /** Fetches every recording (no decoding, no audio context). Safe to call before a user gesture. */
  preload(): void {
    if (!this.base || !this.fetcher) return;
    for (const k of SOUND_KINDS) void this.fetchBytes(k, this.format);
  }

  private fetchBytes(kind: SoundKind, format: SoundFormat): Promise<ArrayBuffer | null> {
    const url = `${this.base}${SOUND_FILE[kind]}.${format}`;
    let p = this.bytes.get(url);
    if (!p) {
      p = this.fetcher!(url)
        .then((r) => (r.ok ? r.arrayBuffer() : null))
        .catch(() => null);
      this.bytes.set(url, p);
    }
    return p;
  }

  /** Decodes a recording, trying the other format if the first one fails. Null means: synthesise it. */
  private decode(kind: SoundKind): Promise<AudioBuffer | null> {
    let p = this.decoding.get(kind);
    if (p) return p;
    const ctx = this.ctx!;
    const one = async (format: SoundFormat): Promise<AudioBuffer | null> => {
      const data = await this.fetchBytes(kind, format);
      if (!data) return null;
      try {
        // The callback form also works in older Safari; slice() because decoding detaches the buffer.
        return await new Promise<AudioBuffer>((resolve, reject) => {
          const r = ctx.decodeAudioData(data.slice(0), resolve, reject);
          if (r && typeof (r as Promise<AudioBuffer>).catch === 'function') (r as Promise<AudioBuffer>).catch(() => {});
        });
      } catch {
        return null;
      }
    };
    p = (async () => {
      const buf = (await one(this.format)) ?? (await one(this.format === 'ogg' ? 'mp3' : 'ogg'));
      if (buf) this.buffers.set(kind, buf);
      else {
        this.failed.add(kind);
        console.warn(`[chss] sound "${kind}": recording unavailable, using the synthesised sound.`);
      }
      return buf;
    })();
    this.decoding.set(kind, p);
    return p;
  }

  get unlocked(): boolean {
    return !!this.ctx;
  }

  get volume(): number {
    return this.vol;
  }

  set volume(v: number) {
    this.vol = clamp01(v);
    if (this.master && this.ctx) this.master.gain.setValueAtTime(this.gainFor(this.vol), this.ctx.currentTime);
  }

  /** Call from a user gesture. Creates (or resumes) the audio context. */
  unlock(): void {
    if (!this.Ctor) return;
    try {
      if (!this.ctx) {
        const ctx = new this.Ctor();
        const comp = ctx.createDynamicsCompressor();
        comp.connect(ctx.destination);
        const master = ctx.createGain();
        master.gain.value = this.gainFor(this.vol);
        master.connect(comp);
        const len = Math.floor(ctx.sampleRate * 0.25);
        const noise = ctx.createBuffer(1, len, ctx.sampleRate);
        const data = noise.getChannelData(0);
        // Fixed-seed noise so every knock sounds the same.
        let seed = 12345;
        for (let i = 0; i < len; i++) {
          seed = (seed * 1103515245 + 12345) & 0x7fffffff;
          data[i] = (seed / 0x3fffffff - 1) * 0.9;
        }
        this.ctx = ctx;
        this.master = master;
        this.noise = noise;
        if (this.base && this.fetcher) for (const k of SOUND_KINDS) void this.decode(k);
      }
      if (this.ctx.state === 'suspended') void this.ctx.resume();
    } catch (e) {
      console.error('[chss] sound:', e);
      this.Ctor = undefined;
    }
  }

  /** Plays a sound now (or after `delay` seconds). Silent when off, muted or before unlock(). */
  play(kind: SoundKind, delay = 0): void {
    const ctx = this.ctx;
    if (!this.enabled || this.vol <= 0 || !ctx || !this.master) return;
    if (ctx.state === 'suspended') void ctx.resume();
    const buf = this.buffers.get(kind);
    if (buf) {
      this.playBuffer(buf, ctx.currentTime + 0.005 + delay);
      return;
    }
    if (this.sourceOf(kind) === 'pending') {
      // The file is still on its way: play it if it arrives in time, else synthesise if it failed.
      const asked = Date.now();
      void this.decode(kind).then((b) => {
        const late = Date.now() - asked > LATE_MS;
        if (b) {
          if (!late) this.playBuffer(b, ctx.currentTime + 0.005 + delay);
        } else if (!late) this.synth(kind, ctx.currentTime + 0.005 + delay);
      });
      return;
    }
    this.synth(kind, ctx.currentTime + 0.005 + delay);
  }

  private playBuffer(buf: AudioBuffer, t: number): void {
    if (!this.enabled || this.vol <= 0) return;
    const src = this.ctx!.createBufferSource();
    src.buffer = buf;
    src.connect(this.master!);
    src.start(t);
    this.stats.file++;
  }

  /** The synthesised fallback for one sound. */
  private synth(kind: SoundKind, t: number): void {
    if (!this.enabled || this.vol <= 0) return;
    this.stats.synth++;
    switch (kind) {
      case 'move':
        this.thunk(t, 1);
        break;
      case 'capture':
        this.click(t, 1);
        this.thunk(t + 0.004, 0.85, 150);
        break;
      case 'check':
        this.thunk(t, 0.9);
        this.tone(t + 0.02, 1175, 0.22, 0.32, 'triangle');
        this.tone(t + 0.02, 1760, 0.12, 0.1, 'sine');
        break;
      case 'castle':
        this.thunk(t, 0.9);
        this.thunk(t + 0.11, 0.8, 190);
        break;
      case 'promotion':
        this.thunk(t, 0.9);
        [784, 988, 1319].forEach((f, i) => this.tone(t + 0.06 + i * 0.07, f, 0.2, 0.22, 'triangle'));
        break;
      case 'start':
        this.tone(t, 523, 0.35, 0.28, 'sine');
        this.tone(t + 0.13, 784, 0.45, 0.28, 'sine');
        break;
      case 'end':
        [784, 659, 523].forEach((f, i) => this.tone(t + i * 0.16, f, 0.5, 0.26, 'sine'));
        this.tone(t + 0.32, 392, 0.7, 0.16, 'triangle');
        break;
      case 'illegal':
        this.tone(t, 130, 0.14, 0.22, 'square', 700);
        this.tone(t + 0.1, 110, 0.14, 0.18, 'square', 700);
        break;
      case 'tick':
        this.click(t, 0.35, 4200, 0.012);
        break;
    }
  }

  private gainFor(v: number): number {
    // A perceptual curve: the slider feels even across its range.
    return v * v * 1.6;
  }

  /** Short wooden knock: a falling low sine with a band-passed noise attack. */
  private thunk(t: number, level: number, freq = 175): void {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq * 1.6, t);
    osc.frequency.exponentialRampToValueAtTime(freq * 0.6, t + 0.09);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.55 * level, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.13);
    osc.connect(g).connect(this.master!);
    osc.start(t);
    osc.stop(t + 0.15);

    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = freq * 5;
    bp.Q.value = 1.4;
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.0001, t);
    ng.gain.exponentialRampToValueAtTime(0.5 * level, t + 0.002);
    ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.045);
    src.connect(bp).connect(ng).connect(this.master!);
    src.start(t);
    src.stop(t + 0.06);
  }

  /** Sharp click: high-passed noise, very short. */
  private click(t: number, level: number, cutoff = 2200, length = 0.03): void {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = cutoff;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.8 * level, t + 0.001);
    g.gain.exponentialRampToValueAtTime(0.0001, t + length);
    src.connect(hp).connect(g).connect(this.master!);
    src.start(t);
    src.stop(t + length + 0.01);
  }

  private tone(t: number, freq: number, length: number, level: number, type: OscillatorType, lowpass?: number): void {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(level, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + length);
    let node: AudioNode = osc;
    if (lowpass) {
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = lowpass;
      node = node.connect(lp);
    }
    node.connect(g).connect(this.master!);
    osc.start(t);
    osc.stop(t + length + 0.02);
  }
}

function clamp01(v: number): number {
  return Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0.5;
}
