// MUSIC: the instruments. Newly built models of the kinds of synthesiser used in 1982-98 jingles and TV themes:
// a 6-operator FM synth (the DX7 family's method), an analogue polysynth (DCO, 24 dB ladder filter, BBD chorus),
// and a plain additive/organ voice. They render one note at a time into a buffer at 48 kHz, deterministically.
// Numbers that describe real machines live in docs/music-spec.json (see `mspec`); patches are our own.
import { Noise } from '../dsp';

export const SR = 48000;
export const mtof = (m: number) => 440 * Math.pow(2, (m - 69) / 12);

// ---------- envelopes ----------
/** A multi-stage envelope: levels 0..1 reached in times (s); `sustainStage` holds while the key is down. */
export interface Env { times: number[]; levels: number[]; sustain: number; release: number; curve?: 'exp' | 'lin' }
/** Envelope value at time t (s) for a note held `held` seconds. Exponential segments sound like the hardware's. */
export function envAt(e: Env, t: number, held: number): number {
  const seg = (from: number, to: number, dur: number, u: number) => {
    if (dur <= 0) return to;
    const k = Math.min(1, u / dur);
    if (e.curve === 'lin') return from + (to - from) * k;
    // exponential approach: fast at first, like an RC or a DX-style rate
    return to + (from - to) * Math.exp(-5 * k) * (1 - k) ;
  };
  const value = (tt: number) => {
    let lv = 0, acc = 0;
    for (let i = 0; i < e.times.length; i++) {
      if (tt < acc + e.times[i]) return seg(lv, e.levels[i], e.times[i], tt - acc);
      acc += e.times[i]; lv = e.levels[i];
      if (i === e.sustain) return lv;
    }
    return lv;
  };
  if (t < held) return value(t);
  const at = value(held);
  return seg(at, 0, e.release, t - held);
}

// ---------- FM (6 operators, DX7-family method) ----------
export interface Op { ratio: number; fixedHz?: number; detune?: number; level: number; env: Env; velSens?: number; keyScale?: number }
/** Which operators modulate which, by number 1-6 like the front panel. `carriers` go to the output. */
export interface Algorithm { mods: [number, number][]; carriers: number[]; feedbackOp: number }
// The few algorithms our patches use, as numbered on the DX7 panel.
export const ALGORITHMS: Record<number, Algorithm> = {
  1: { mods: [[2, 1], [6, 5], [5, 4], [4, 3]], carriers: [1, 3], feedbackOp: 6 },
  2: { mods: [[2, 1], [6, 5], [5, 4], [4, 3]], carriers: [1, 3], feedbackOp: 2 },
  5: { mods: [[2, 1], [4, 3], [6, 5]], carriers: [1, 3, 5], feedbackOp: 6 },
  16: { mods: [[2, 1], [3, 1], [5, 1], [4, 3], [6, 5]], carriers: [1], feedbackOp: 6 },
  22: { mods: [[2, 1], [6, 3], [6, 4], [6, 5]], carriers: [1, 3, 4, 5], feedbackOp: 6 },
  31: { mods: [[6, 5]], carriers: [1, 2, 3, 4, 5], feedbackOp: 6 },
  32: { mods: [], carriers: [1, 2, 3, 4, 5, 6], feedbackOp: 6 },
};
export interface FmPatch { kind: 'fm'; name: string; algorithm: number; feedback: number; ops: Op[]; gain: number }

/** Render one FM note. The DX7 ran its operators at 49,096 Hz into a DAC with an 11-bit mantissa and 2-bit exponent; we render at
 *  48 kHz and add that DAC's character in `dacGrit` (music/fx.ts), so the engine itself stays exact. */
export function fmNote(p: FmPatch, midi: number, vel: number, held: number): Float64Array {
  const alg = ALGORITHMS[p.algorithm] ?? ALGORITHMS[1];
  const len = Math.ceil((held + Math.max(...p.ops.map((o) => o.env.release)) + 0.01) * SR);
  const out = new Float64Array(len), f0 = mtof(midi);
  const ph = new Float64Array(6), last = new Float64Array(6), prev2 = new Float64Array(6);
  const inc = p.ops.map((o) => (o.fixedHz ?? f0 * o.ratio * Math.pow(2, (o.detune ?? 0) / 1200)) / SR);
  // keyboard scaling: high notes have quieter modulators (brighter low notes), as on the hardware
  const amp = p.ops.map((o) => o.level * (1 - (o.velSens ?? 0.5) * (1 - vel)) * Math.pow(2, -(o.keyScale ?? 0) * (midi - 60) / 24));
  const fb = p.feedback; // 0..1 (0..7 on the panel)
  const modsFor = [0, 1, 2, 3, 4, 5].map((i) => alg.mods.filter(([, c]) => c === i + 1).map(([m]) => m - 1));
  const order = [5, 4, 3, 2, 1, 0]; // modulators (higher numbers) first
  const val = new Float64Array(6);
  for (let n = 0; n < len; n++) {
    const t = n / SR;
    for (const i of order) {
      let m = 0;
      for (const j of modsFor[i]) m += val[j];
      if (i === alg.feedbackOp - 1 && fb > 0) m += fb * Math.PI * 0.5 * (last[i] + prev2[i]); // averaged two-sample feedback
      const e = envAt(p.ops[i].env, t, held) * amp[i];
      const v = Math.sin(2 * Math.PI * ph[i] + m * 4) * e;  // modulation index scaled: level 1 = about 4 radians
      prev2[i] = last[i]; last[i] = v; val[i] = v;
      ph[i] += inc[i]; if (ph[i] >= 1) ph[i] -= 1;
    }
    let s = 0; for (const c of alg.carriers) s += val[c - 1];
    out[n] = s / alg.carriers.length * p.gain;
  }
  return out;
}

// ---------- analogue polysynth voice ----------
export interface AnaPatch {
  kind: 'ana'; name: string;
  saw: number; pulse: number; pwm: number; sub: number; noise: number;   // mix levels 0..1; pwm = pulse width 0.5..0.95
  detune2?: number;          // cents: a second oscillator (two-DCO and two-VCO synths); undefined = one DCO
  cutoff: number;            // Hz at key 60, velocity 1
  reso: number;              // 0..1 (self-oscillates near 1)
  envAmt: number;            // octaves of cutoff sweep from the filter envelope
  keyTrack: number;          // 0..1
  hpf: number;               // Hz, the simple high-pass (Juno-style)
  fenv: Env; aenv: Env;
  lfoHz?: number; lfoPitch?: number; lfoDelay?: number;  // vibrato in cents after a delay
  glide?: number;
  gain: number;
}

/** One analogue note: band-limited oscillators (polyBLEP), a 4-pole ladder low-pass with resonance (the Moog/Roland
 *  24 dB/oct type), envelopes, delayed vibrato. Chorus is a separate effect (fx.ts) as on the real panel. */
export function anaNote(p: AnaPatch, midi: number, vel: number, held: number, seed: number): Float64Array {
  const len = Math.ceil((held + p.aenv.release + 0.01) * SR), out = new Float64Array(len);
  const noise = new Noise(seed), f0 = mtof(midi);
  let ph1 = noise.uniform(), ph2 = noise.uniform(), phs = 0;
  let s1 = 0, s2 = 0, s3 = 0, s4 = 0;                         // ladder stages
  let hpPrevIn = 0, hpPrevOut = 0;
  const blep = (t: number, dt: number) => {
    if (t < dt) { t /= dt; return t + t - t * t - 1; }
    if (t > 1 - dt) { t = (t - 1) / dt; return t * t + t + t + 1; }
    return 0;
  };
  const hpA = Math.exp(-2 * Math.PI * p.hpf / SR);
  for (let n = 0; n < len; n++) {
    const t = n / SR;
    const vib = p.lfoHz && p.lfoPitch ? Math.sin(2 * Math.PI * p.lfoHz * t) * p.lfoPitch * Math.min(1, Math.max(0, (t - (p.lfoDelay ?? 0)) / 0.3)) : 0;
    const f = f0 * Math.pow(2, vib / 1200);
    const dt1 = f / SR, dt2 = f * Math.pow(2, (p.detune2 ?? 0) / 1200) / SR;
    // saw
    let saw = 2 * ph1 - 1 - blep(ph1, dt1);
    if (p.detune2 !== undefined) saw = 0.5 * (saw + (2 * ph2 - 1 - blep(ph2, dt2)));
    // pulse (from the first oscillator)
    const pw = p.pwm;
    let pulse = (ph1 < pw ? 1 : -1) + blep(ph1, dt1) - blep((ph1 - pw + 1) % 1, dt1);
    pulse -= (2 * pw - 1);
    const sub = phs < 0.5 ? 1 : -1;
    let x = p.saw * saw + p.pulse * pulse + p.sub * sub * 0.7 + p.noise * (noise.uniform() * 2 - 1);
    // high-pass
    const hp = hpA * (hpPrevOut + x - hpPrevIn); hpPrevIn = x; hpPrevOut = hp; x = p.hpf > 0 ? hp : x;
    // ladder low-pass: cutoff with envelope, key tracking and velocity
    const fe = envAt(p.fenv, t, held);
    const fc = Math.min(SR * 0.45, p.cutoff * Math.pow(2, p.envAmt * fe * (0.5 + 0.5 * vel) + p.keyTrack * (midi - 60) / 12));
    const g = 1 - Math.exp(-2 * Math.PI * fc / SR), k = p.reso * 4;
    const inp = Math.tanh(x - k * s4);
    s1 += g * (inp - s1); s2 += g * (s1 - s2); s3 += g * (s2 - s3); s4 += g * (s3 - s4);
    out[n] = s4 * envAt(p.aenv, t, held) * (0.4 + 0.6 * vel) * p.gain;
    ph1 += dt1; if (ph1 >= 1) { ph1 -= 1; phs = (phs + 0.5) % 1; }
    ph2 += dt2; if (ph2 >= 1) ph2 -= 1;
  }
  return out;
}

// ---------- additive voices (organ, bells, choir pads built from partials) ----------
export interface AddPatch { kind: 'add'; name: string; partials: [number, number][]; env: Env; vibHz?: number; vibCents?: number; gain: number; inharm?: number }
export function addNote(p: AddPatch, midi: number, vel: number, held: number): Float64Array {
  const len = Math.ceil((held + p.env.release + 0.01) * SR), out = new Float64Array(len), f0 = mtof(midi);
  const ph = new Float64Array(p.partials.length);
  for (let n = 0; n < len; n++) {
    const t = n / SR, vib = p.vibHz ? Math.pow(2, Math.sin(2 * Math.PI * p.vibHz * t) * (p.vibCents ?? 0) / 1200) : 1;
    let s = 0;
    for (let i = 0; i < p.partials.length; i++) {
      const [r, a] = p.partials[i], f = f0 * r * (1 + (p.inharm ?? 0) * r * r) * vib;
      if (f >= SR / 2) continue;
      s += Math.sin(2 * Math.PI * ph[i]) * a; ph[i] += f / SR; if (ph[i] >= 1) ph[i] -= 1;
    }
    out[n] = s * envAt(p.env, t, held) * (0.5 + 0.5 * vel) * p.gain;
  }
  return out;
}

export type Patch = FmPatch | AnaPatch | AddPatch;
export function renderNote(p: Patch, midi: number, vel: number, held: number, seed: number): Float64Array {
  if (p.kind === 'fm') return fmNote(p, midi, vel, held);
  if (p.kind === 'ana') return anaNote(p, midi, vel, held, seed);
  return addNote(p, midi, vel, held);
}
