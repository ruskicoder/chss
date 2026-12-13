// Game sounds, synthesised with the Web Audio API (no audio files).
//
// Browsers only let a page make sound after a user gesture, so the audio
// context is created by unlock(), which the app calls on the first pointer or
// key press. Until then play() does nothing.

export type SoundKind = 'move' | 'capture' | 'check' | 'castle' | 'promotion' | 'start' | 'end' | 'illegal' | 'tick';

/** The sound for a move from its SAN: promotion, castle, check, capture, then a plain move. */
export function moveSoundKind(san: string): SoundKind {
  if (san.includes('=')) return 'promotion';
  if (san.startsWith('O-O')) return 'castle';
  if (/[+#]$/.test(san)) return 'check';
  if (san.includes('x')) return 'capture';
  return 'move';
}

type AudioCtor = new () => AudioContext;

export interface SoundOptions {
  enabled: boolean;
  /** 0..1 */
  volume: number;
}

export class SoundPlayer {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  enabled: boolean;
  private vol: number;

  constructor(
    opts: SoundOptions,
    private Ctor: AudioCtor | undefined = (globalThis as { AudioContext?: AudioCtor }).AudioContext ??
      (globalThis as { webkitAudioContext?: AudioCtor }).webkitAudioContext,
  ) {
    this.enabled = opts.enabled;
    this.vol = clamp01(opts.volume);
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
    const t = ctx.currentTime + 0.005 + delay;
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
