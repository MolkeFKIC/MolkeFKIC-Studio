// MUSIC: studio effects of the period, newly built: converters (bits, rate, companding), BBD chorus, tape echo,
// plate / hall / gated reverb, a compressor, EQ and tape saturation. Deterministic, 48 kHz.
import { Noise, runAll, highPass, lowPass, Biquad, resample } from '../dsp';
import { SR } from './synth';

/** A period converter: `bits` (linear, or 8-bit companded like the Emulator/DMX era when `companded`), at `rate` Hz,
 *  with a plain anti-alias / reconstruction filter at 0.45 x rate (the early machines' filters were gentle). */
export function crushTo(x: Float64Array, bits: number, rate: number, companded: boolean): Float64Array {
  const down = rate < SR;
  let y = down ? resample(x, SR, Math.round(rate), 0.45 * rate, 8) : x.slice();
  const q = 2 ** (bits - 1);
  for (let i = 0; i < y.length; i++) {
    let v = Math.max(-1, Math.min(1, y[i]));
    if (companded) { const mu = 255, c = Math.sign(v) * Math.log1p(mu * Math.abs(v)) / Math.log1p(mu); const cq = Math.round(c * q) / q; v = Math.sign(cq) * (Math.pow(1 + mu, Math.abs(cq)) - 1) / mu; }
    else v = Math.round(v * q) / q;
    y[i] = v;
  }
  if (down) { y = resample(y, Math.round(rate), SR, 0.45 * rate, 8); }
  const out = new Float64Array(x.length); out.set(y.subarray(0, x.length)); x.set(out); return x;
}

/** The DX7's output converter (MU.dx7_dac): a sign, an 11-bit mantissa and a 2-bit exponent (so 4 gain ranges, each
 *  6 dB apart). Loud signals get 11-bit steps, quiet tails a little finer, and below the last range the steps stay
 *  coarse: the DX7's grit on fading notes. */
export function dacGrit(x: Float64Array, mantissaBits = 11, exponentBits = 2): Float64Array {
  const q = 2 ** mantissaBits, steps = 2 ** exponentBits - 1;
  for (let i = 0; i < x.length; i++) {
    const a = Math.abs(x[i]); if (a < 1e-12) { x[i] = 0; continue; }
    const e = Math.min(steps, Math.max(0, Math.floor(-Math.log2(a))));
    const s = q * 2 ** e; x[i] = Math.round(x[i] * s) / s;
  }
  return x;
}

/** BBD chorus like the Juno's: modes I and II (rates and depths from MU.juno_chorus), stereo out, a little BBD hiss. */
export function chorus(x: Float64Array, rateHz: number, depthMs: number, mix = 0.5, seed = 3, hiss = 0.0004): [Float64Array, Float64Array] {
  const n = x.length, L = new Float64Array(n), R = new Float64Array(n), base = 0.0035 * SR, d = depthMs * 1e-3 * SR / 2, ns = new Noise(seed);
  const lp = lowPass(SR, 9000, 0.7); const wet = x.slice(); lp.run(wet);        // BBDs are band-limited
  for (let i = 0; i < n; i++) {
    const tri = 2 * Math.abs(((i / SR) * rateHz) % 1 - 0.5) * 2 - 1;           // triangle LFO, opposite on each side
    for (const [o, s] of [[L, 1], [R, -1]] as const) {
      const p = i - base - d * (1 + s * tri), k = Math.floor(p), f = p - k;
      const a = wet[Math.max(0, k)] ?? 0, b = wet[Math.max(0, k + 1)] ?? 0;
      o[i] = x[i] * (1 - mix) + (a + (b - a) * f) * mix + ns.gauss() * hiss;
    }
  }
  return [L, R];
}

/** Tape echo (Space Echo kind): a delay with wow, filtered repeats, saturation on the loop. */
export function tapeEcho(x: Float64Array, delayS: number, feedback: number, mix: number, seed = 5): Float64Array {
  const n = x.length, out = new Float64Array(n), buf = new Float64Array(n), d = delayS * SR, ns = new Noise(seed), wph = ns.uniform();
  const lp = lowPass(SR, 3500, 0.7), hp = highPass(SR, 150, 0.7), one = new Float64Array(1);
  for (let i = 0; i < n; i++) {
    const wob = 1 + 0.002 * Math.sin(2 * Math.PI * (0.7 * i / SR + wph));
    const p = i - d * wob, k = Math.floor(p), f = p - k;
    const r = k >= 0 ? buf[k] + (buf[Math.min(n - 1, k + 1)] - buf[k]) * f : 0;
    one[0] = r; lp.run(one); hp.run(one);
    buf[i] = x[i] + Math.tanh(one[0] * feedback * 1.2) / 1.2;
    out[i] = x[i] + one[0] * mix;
  }
  return out;
}

// ---------- reverb: a Schroeder/Moorer network (combs + all-passes), tuned per type ----------
export type ReverbType = 'plate' | 'hall' | 'room' | 'gated' | 'reverse-gate';
export interface ReverbOpts { type: ReverbType; size: number; decayS: number; damp: number; predelayMs: number; gateMs?: number }
const COMBS = [1557, 1617, 1491, 1422, 1277, 1356, 1188, 1116], APS = [556, 441, 341, 225]; // samples at 44.1 kHz
export function reverb(x: Float64Array, o: ReverbOpts, stereoSpread = 23): [Float64Array, Float64Array] {
  const n = x.length + Math.ceil((o.decayS + o.predelayMs / 1000) * SR);
  const input = new Float64Array(n); input.set(x);
  const pre = Math.round(o.predelayMs * 1e-3 * SR);
  const outs: Float64Array[] = [];
  for (const spread of [0, stereoSpread]) {
    const y = new Float64Array(n);
    const scale = SR / 44100 * o.size;
    for (const c of COMBS) {
      const len = Math.max(1, Math.round((c + spread) * scale)), buf = new Float64Array(len);
      const g = Math.pow(10, -3 * len / SR / Math.max(0.05, o.decayS)); // -60 dB in decayS
      let idx = 0, lp = 0;
      for (let i = 0; i < n; i++) {
        const xin = i - pre >= 0 ? input[i - pre] : 0;
        const out = buf[idx]; lp = out * (1 - o.damp) + lp * o.damp;
        buf[idx] = xin + lp * g; idx = (idx + 1) % len; y[i] += out;
      }
    }
    for (const a of APS) {
      const len = Math.max(1, Math.round((a + spread) * SR / 44100)), buf = new Float64Array(len); let idx = 0;
      for (let i = 0; i < n; i++) { const b = buf[idx]; const v = y[i] + b * 0.5; buf[idx] = v; y[i] = b - v * 0.5; idx = (idx + 1) % len; }
    }
    for (let i = 0; i < n; i++) y[i] *= 0.06;
    if (o.type === 'gated' || o.type === 'reverse-gate') {
      // the gated room sound: a dense burst, held, then cut (the gate closes) after gateMs
      const g = (o.gateMs ?? 250) * 1e-3 * SR, env = envFollow(x, 0.002, 0.01);
      let open = 0, hold = 0;
      for (let i = 0; i < n; i++) {
        const e = i < env.length ? env[i] : 0;
        if (e > 0.02) hold = g;
        hold = Math.max(0, hold - 1);
        open += ((hold > 0 ? 1 : 0) - open) * (hold > 0 ? 0.01 : 0.004);
        y[i] *= open * (o.type === 'reverse-gate' ? Math.min(1, (g - hold) / g + 0.2) : 1) * 1.8;
      }
    }
    outs.push(y);
  }
  return [outs[0], outs[1]];
}
export function envFollow(x: Float64Array, att: number, rel: number): Float64Array {
  const a = Math.exp(-1 / (att * SR)), r = Math.exp(-1 / (rel * SR)), e = new Float64Array(x.length); let v = 0;
  for (let i = 0; i < x.length; i++) { const s = Math.abs(x[i]); v = s > v ? a * v + (1 - a) * s : r * v + (1 - r) * s; e[i] = v; }
  return e;
}

/** A feed-forward compressor (1176/LA-2A-ish when set that way): threshold dB, ratio, attack/release in ms. */
export function compress(chs: Float64Array[], thrDb: number, ratio: number, attMs: number, relMs: number, makeupDb = 0) {
  const n = chs[0].length, a = Math.exp(-1 / (attMs * 1e-3 * SR)), r = Math.exp(-1 / (relMs * 1e-3 * SR)), mk = 10 ** (makeupDb / 20);
  let env = 0;
  for (let i = 0; i < n; i++) {
    let p = 0; for (const c of chs) p = Math.max(p, Math.abs(c[i]));
    env = p > env ? a * env + (1 - a) * p : r * env + (1 - r) * p;
    const db = 20 * Math.log10(Math.max(env, 1e-9)), over = db - thrDb;
    const g = over > 0 ? 10 ** (-over * (1 - 1 / ratio) / 20) : 1;
    for (const c of chs) c[i] *= g * mk;
  }
}

/** Shelf / peak EQ (RBJ) */
export function peq(fs: number, f: number, q: number, db: number): Biquad {
  const A = 10 ** (db / 40), w = 2 * Math.PI * f / fs, al = Math.sin(w) / (2 * q), c = Math.cos(w), a0 = 1 + al / A;
  return new Biquad((1 + al * A) / a0, -2 * c / a0, (1 - al * A) / a0, -2 * c / a0, (1 - al / A) / a0);
}
export function shelf(fs: number, f: number, db: number, high: boolean): Biquad {
  const A = 10 ** (db / 40), w = 2 * Math.PI * f / fs, c = Math.cos(w), s = Math.sin(w), al = s / 2 * Math.SQRT2, sq = 2 * Math.sqrt(A) * al;
  if (high) { const a0 = (A + 1) - (A - 1) * c + sq; return new Biquad(A * ((A + 1) + (A - 1) * c + sq) / a0, -2 * A * ((A - 1) + (A + 1) * c) / a0, A * ((A + 1) + (A - 1) * c - sq) / a0, 2 * ((A - 1) - (A + 1) * c) / a0, ((A + 1) - (A - 1) * c - sq) / a0); }
  const a0 = (A + 1) + (A - 1) * c + sq; return new Biquad(A * ((A + 1) - (A - 1) * c + sq) / a0, 2 * A * ((A - 1) - (A + 1) * c) / a0, A * ((A + 1) - (A - 1) * c - sq) / a0, -2 * ((A - 1) + (A + 1) * c) / a0, ((A + 1) + (A - 1) * c - sq) / a0);
}

/** Tape: soft saturation, a head bump, a little top loss and hiss (2-inch 30 ips by default). */
export function tape(chs: Float64Array[], drive = 1, hissDb = -70, seed = 9) {
  const ns = new Noise(seed), h = 10 ** (hissDb / 20);
  for (const c of chs) {
    for (let i = 0; i < c.length; i++) c[i] = Math.tanh(c[i] * drive) / drive;
    runAll([peq(SR, 60, 1.2, 1.5), shelf(SR, 16000, -1.5, true)], c);
    for (let i = 0; i < c.length; i++) c[i] += ns.gauss() * h;
  }
}

