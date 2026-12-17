/**
 * The menus' music: a lazy clubhouse bossa, synthesised like every other sound (`audioEngine.ts`),
 * so no files and nothing licensed. Eight bars in F at 100 BPM, looping: brushed kit, an upright
 * bass on the bossa's root-and-fifth, electric-piano chords and a vibraphone tune. It plays on the
 * title, ride select, the clubhouse and settings, and gives way to the match's march
 * (`music.ts`) when a match starts.
 *
 * The song is data (`MENU_SONG`) so its one rule, that every note sits in the bar's harmony, can be
 * asserted without an AudioContext. The player is the same look-ahead step sequencer as the
 * match's music.
 */

const STEPS = 16;
const LOOKAHEAD_S = 0.12;
const TIMER_MS = 30;
const BPM = 100;
/** Semitone 0 for chords and bass is F2; for the tune, F4. */
const F2_HZ = 87.31;
const F4_HZ = 349.23;

export interface MenuBar {
  /** Chord name, for reading. */
  readonly chord: string;
  /** Chord tones as semitones above F (any octave), lowest first; [0] is the bass root. */
  readonly tones: readonly number[];
  /** Tune notes: [step, semitones above F4, length in steps]. */
  readonly tune: readonly (readonly [number, number, number])[];
}

/** Fmaj7, Dm7, Gm7, C9, Am7, D7, Gm7, C7: a ii-V turnaround a lounge pianist would play. */
export const MENU_SONG: readonly MenuBar[] = [
  { chord: "Fmaj7", tones: [0, 4, 7, 11], tune: [[0, 4, 4], [4, 7, 4], [8, 11, 6], [14, 9, 2]] },
  { chord: "Dm7", tones: [-3, 0, 4, 7], tune: [[0, 7, 6], [6, 4, 4], [10, 0, 6]] },
  { chord: "Gm7", tones: [2, 5, 9, 12], tune: [[0, 5, 4], [4, 9, 4], [8, 12, 4], [12, 9, 4]] },
  { chord: "C9", tones: [-5, -1, 2, 5, 9], tune: [[0, 11, 6], [6, 9, 4], [10, 7, 6]] },
  { chord: "Am7", tones: [4, 7, 11, 14], tune: [[0, 11, 4], [4, 14, 4], [8, 11, 4], [12, 7, 4]] },
  { chord: "D7", tones: [-3, 1, 4, 7], tune: [[0, 13, 6], [6, 16, 4], [10, 13, 2], [12, 9, 4]] },
  { chord: "Gm7", tones: [2, 5, 9, 12], tune: [[0, 9, 4], [4, 12, 4], [8, 5, 4], [12, 2, 4]] },
  { chord: "C7", tones: [-5, -1, 2, 5], tune: [[0, 5, 6], [6, 2, 4], [10, -1, 6]] },
];

/** Bossa bass: the root on 1 and 3, the fifth on the "and" of 2 and 4. */
const BASS_STEPS: readonly (readonly [number, "root" | "fifth"])[] = [
  [0, "root"],
  [6, "fifth"],
  [8, "root"],
  [14, "fifth"],
];
/** Where the piano comps: a lazy bossa push. */
const COMP_STEPS = [0, 6, 10];
const RIM_STEPS = [3, 6, 10, 12];

export class MenuTheme {
  private timer: ReturnType<typeof setInterval> | null = null;
  private nextTime = 0;
  private step = 0;
  private out: GainNode | null = null;

  constructor(
    private readonly ctx: AudioContext,
    private readonly music: AudioNode,
    private readonly noise: AudioBuffer,
  ) {}

  get playing(): boolean {
    return this.timer !== null;
  }

  /** Fades in from the top of the tune. Idempotent. */
  start(): void {
    if (this.timer !== null) return;
    const ctx = this.ctx;
    const out = ctx.createGain();
    out.gain.setValueAtTime(0.0001, ctx.currentTime);
    out.gain.exponentialRampToValueAtTime(1, ctx.currentTime + 1.5);
    out.connect(this.music);
    this.out = out;
    this.nextTime = ctx.currentTime + 0.08;
    this.step = 0;
    this.timer = setInterval(() => this.schedule(), TIMER_MS);
  }

  /** Fades out over about half a second. Idempotent. */
  stop(): void {
    if (this.timer === null) return;
    clearInterval(this.timer);
    this.timer = null;
    const out = this.out;
    this.out = null;
    if (!out) return;
    out.gain.setTargetAtTime(0, this.ctx.currentTime, 0.15);
    setTimeout(() => out.disconnect(), 1200);
  }

  private schedule(): void {
    const ctx = this.ctx;
    // A suspended context (tab hidden) leaves currentTime still; don't pile notes up behind it.
    if (this.nextTime < ctx.currentTime - 0.5) this.nextTime = ctx.currentTime + 0.05;
    while (this.nextTime < ctx.currentTime + LOOKAHEAD_S) {
      this.playStep(this.step, this.nextTime);
      this.nextTime += 60 / BPM / 4;
      this.step = (this.step + 1) % (STEPS * MENU_SONG.length);
    }
  }

  private playStep(step: number, t: number): void {
    const out = this.out;
    if (!out) return;
    const ctx = this.ctx;
    const s = step % STEPS;
    const bar = MENU_SONG[Math.floor(step / STEPS)]!;
    const stepS = 60 / BPM / 4;
    // Brushes: a soft swish on every eighth, a cross-stick on the clave-ish pattern.
    if (s % 2 === 0) brush(ctx, out, this.noise, t, s % 4 === 0 ? 0.035 : 0.022);
    if (RIM_STEPS.includes(s)) rim(ctx, out, this.noise, t);
    if (s === 0 || s === 8) softKick(ctx, out, t);
    for (const [at, which] of BASS_STEPS) {
      if (at !== s) continue;
      const root = bar.tones[0]!;
      upright(ctx, out, F2_HZ * Math.pow(2, (which === "root" ? root : root + 7) / 12), t);
    }
    if (COMP_STEPS.includes(s)) {
      // Voice the chord above the bass, an octave up, without its root doubled low.
      for (const tone of bar.tones.slice(1)) epiano(ctx, out, F2_HZ * 2 * Math.pow(2, tone / 12), t, s === 0 ? 0.05 : 0.035);
    }
    for (const [at, semis, len] of bar.tune) {
      if (at === s) vibes(ctx, out, F4_HZ * Math.pow(2, semis / 12), t, len * stepS);
    }
  }
}

function envelope(ctx: AudioContext, out: AudioNode, t: number, peak: number, attack: number, length: number): GainNode {
  const env = ctx.createGain();
  env.gain.setValueAtTime(0.0001, t);
  env.gain.exponentialRampToValueAtTime(peak, t + attack);
  env.gain.exponentialRampToValueAtTime(0.0001, t + length);
  env.connect(out);
  return env;
}

function noiseThrough(ctx: AudioContext, noise: AudioBuffer, t: number, type: BiquadFilterType, hz: number, length: number): AudioNode {
  const src = ctx.createBufferSource();
  src.buffer = noise;
  const filter = ctx.createBiquadFilter();
  filter.type = type;
  filter.frequency.value = hz;
  src.connect(filter);
  src.start(t, Math.random() * 0.5);
  src.stop(t + length + 0.02);
  return filter;
}

/** A brush across the snare head: band-passed noise with a slow attack. */
function brush(ctx: AudioContext, out: AudioNode, noise: AudioBuffer, t: number, peak: number): void {
  noiseThrough(ctx, noise, t, "bandpass", 5200, 0.16).connect(envelope(ctx, out, t, peak, 0.03, 0.16));
}

/** A cross-stick on the rim. */
function rim(ctx: AudioContext, out: AudioNode, noise: AudioBuffer, t: number): void {
  noiseThrough(ctx, noise, t, "bandpass", 1700, 0.04).connect(envelope(ctx, out, t, 0.07, 0.002, 0.04));
  const osc = ctx.createOscillator();
  osc.type = "triangle";
  osc.frequency.value = 820;
  osc.connect(envelope(ctx, out, t, 0.035, 0.002, 0.03));
  osc.start(t);
  osc.stop(t + 0.05);
}

function softKick(ctx: AudioContext, out: AudioNode, t: number): void {
  const osc = ctx.createOscillator();
  osc.frequency.setValueAtTime(95, t);
  osc.frequency.exponentialRampToValueAtTime(45, t + 0.12);
  osc.connect(envelope(ctx, out, t, 0.18, 0.004, 0.2));
  osc.start(t);
  osc.stop(t + 0.22);
}

/** A plucked upright: a sine with a little triangle for the string, a quick thump and a long tail. */
function upright(ctx: AudioContext, out: AudioNode, hz: number, t: number): void {
  const env = envelope(ctx, out, t, 0.3, 0.008, 0.6);
  for (const [type, mul, level] of [["sine", 1, 1], ["triangle", 2, 0.25]] as const) {
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.value = hz * mul;
    const g = ctx.createGain();
    g.gain.value = level;
    osc.connect(g).connect(env);
    osc.start(t);
    osc.stop(t + 0.62);
  }
}

/** An electric-piano note: a sine with a bell-ish partial that fades first, and a slow tremolo. */
function epiano(ctx: AudioContext, out: AudioNode, hz: number, t: number, peak: number): void {
  const env = envelope(ctx, out, t, peak, 0.01, 1.1);
  const trem = ctx.createGain();
  trem.gain.value = 0.85;
  const lfo = ctx.createOscillator();
  lfo.frequency.value = 4.5;
  const depth = ctx.createGain();
  depth.gain.value = 0.15;
  lfo.connect(depth).connect(trem.gain);
  trem.connect(env);
  const body = ctx.createOscillator();
  body.frequency.value = hz;
  body.connect(trem);
  const bell = ctx.createOscillator();
  bell.frequency.value = hz * 4;
  bell.connect(envelope(ctx, trem, t, 0.25, 0.005, 0.3));
  for (const osc of [body, bell, lfo]) {
    osc.start(t);
    osc.stop(t + 1.15);
  }
}

/** A vibraphone note: a pure tone and its fourth harmonic, with the motor's shimmer. */
function vibes(ctx: AudioContext, out: AudioNode, hz: number, t: number, held: number): void {
  const length = Math.max(0.5, held + 0.5);
  const env = envelope(ctx, out, t, 0.07, 0.006, length);
  const shimmer = ctx.createGain();
  shimmer.gain.value = 0.8;
  const lfo = ctx.createOscillator();
  lfo.frequency.value = 5.5;
  const depth = ctx.createGain();
  depth.gain.value = 0.2;
  lfo.connect(depth).connect(shimmer.gain);
  shimmer.connect(env);
  const body = ctx.createOscillator();
  body.frequency.value = hz;
  body.connect(shimmer);
  const ring = ctx.createOscillator();
  ring.frequency.value = hz * 4;
  ring.connect(envelope(ctx, shimmer, t, 0.12, 0.004, 0.25));
  for (const osc of [body, ring, lfo]) {
    osc.start(t);
    osc.stop(t + length + 0.05);
  }
}
