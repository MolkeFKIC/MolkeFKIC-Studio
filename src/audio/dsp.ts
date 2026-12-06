// AUDIO tab: the small signal-processing parts every stage is built from. All in 64-bit floats, all deterministic
// (same input, same output, every run): filters, a resampler, a seeded noise source and level helpers.

export const dbToGain = (db: number) => Math.pow(10, db / 20);

/** A biquad (Direct Form I) with coefficients already divided by a0. */
export class Biquad {
  private x1 = 0; private x2 = 0; private y1 = 0; private y2 = 0;
  constructor(readonly b0: number, readonly b1: number, readonly b2: number, readonly a1: number, readonly a2: number) {}
  run(x: Float64Array) {
    let { x1, x2, y1, y2 } = this;
    const { b0, b1, b2, a1, a2 } = this;
    for (let i = 0; i < x.length; i++) {
      const xi = x[i];
      const y = b0 * xi + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
      x2 = x1; x1 = xi; y2 = y1; y1 = y; x[i] = y;
    }
    this.x1 = x1; this.x2 = x2; this.y1 = y1; this.y2 = y2;
  }
}

/** RBJ cookbook low- and high-pass (bilinear, prewarped at the corner). */
export function lowPass(fs: number, f: number, q: number): Biquad {
  const w = 2 * Math.PI * Math.min(f, fs * 0.49) / fs, c = Math.cos(w), al = Math.sin(w) / (2 * q), a0 = 1 + al;
  return new Biquad((1 - c) / 2 / a0, (1 - c) / a0, (1 - c) / 2 / a0, -2 * c / a0, (1 - al) / a0);
}
export function highPass(fs: number, f: number, q: number): Biquad {
  const w = 2 * Math.PI * f / fs, c = Math.cos(w), al = Math.sin(w) / (2 * q), a0 = 1 + al;
  return new Biquad((1 + c) / 2 / a0, -(1 + c) / a0, (1 + c) / 2 / a0, -2 * c / a0, (1 - al) / a0);
}
/** Butterworth of any even order as a cascade of biquads. */
export function butter(kind: 'low' | 'high', fs: number, f: number, order: number): Biquad[] {
  const out: Biquad[] = [];
  for (let k = 0; k < order / 2; k++) {
    const q = 1 / (2 * Math.cos(Math.PI * (2 * k + 1) / (2 * order)));
    out.push(kind === 'low' ? lowPass(fs, f, q) : highPass(fs, f, q));
  }
  return out;
}
export function runAll(fs: Biquad[], x: Float64Array) { for (const f of fs) f.run(x); }
/** The gain of a biquad cascade at f (to set a corner so the digital filter, not the analogue formula, hits a level). */
export function cascadeGain(fs: Biquad[], f: number, rate: number): number {
  const w = 2 * Math.PI * f / rate, c1 = Math.cos(w), s1 = Math.sin(w), c2 = Math.cos(2 * w), s2 = Math.sin(2 * w);
  let g = 1;
  for (const q of fs) {
    const nr = q.b0 + q.b1 * c1 + q.b2 * c2, ni = -(q.b1 * s1 + q.b2 * s2), dr = 1 + q.a1 * c1 + q.a2 * c2, di = -(q.a1 * s1 + q.a2 * s2);
    g *= Math.hypot(nr, ni) / Math.hypot(dr, di);
  }
  return g;
}
/** The corner frequency at which a Butterworth of this order has gain `g` at frequency `at` (by bisection on the real filter). */
export function cornerFor(kind: 'low' | 'high', rate: number, order: number, at: number, g: number): number {
  let lo = at / 4, hi = Math.min(at * 4, 0.49 * rate);
  for (let i = 0; i < 60; i++) {
    const mid = Math.sqrt(lo * hi), m = cascadeGain(butter(kind, rate, mid, order), at, rate);
    // a low-pass with a higher corner passes more at `at`; a high-pass with a higher corner passes less
    if ((kind === 'low') === (m < g)) lo = mid; else hi = mid;
  }
  return Math.sqrt(lo * hi);
}

/** First-order section H(s) = (1 + s/wz) / (1 + s/wp), unity gain at 0 Hz, by the plain bilinear transform (at 48 kHz
 *  this follows the J.17 table within 0.17 dB to 15 kHz, closer than prewarping the corners). Used for pre- and
 *  de-emphasis: zero and pole swapped gives the exact inverse, so an emphasis pair is transparent.
 *  zHz/pHz = Infinity means "no zero/pole". */
export class Shelf1 {
  private x1 = 0; private y1 = 0;
  private b0: number; private b1: number; private a1: number;
  constructor(fs: number, zHz: number, pHz: number) {
    // analogue: H(s) = (1 + s/wz) / (1 + s/wp); bilinear s = K (1 - z^-1)/(1 + z^-1)
    const K = 2 * fs;
    const tz = Number.isFinite(zHz) ? 1 / (2 * Math.PI * zHz) : 0, tp = Number.isFinite(pHz) ? 1 / (2 * Math.PI * pHz) : 0;
    const a0 = 1 + K * tp;
    this.b0 = (1 + K * tz) / a0; this.b1 = (1 - K * tz) / a0; this.a1 = (1 - K * tp) / a0;
  }
  run(x: Float64Array) {
    let { x1, y1 } = this; const { b0, b1, a1 } = this;
    for (let i = 0; i < x.length; i++) { const xi = x[i]; const y = b0 * xi + b1 * x1 - a1 * y1; x1 = xi; y1 = y; x[i] = y; }
    this.x1 = x1; this.y1 = y1;
  }
}

/** A seeded noise source (xorshift32 + Box-Muller): the same seed gives the same hiss on every run. */
export class Noise {
  private s: number;
  private spare: number | null = null;
  constructor(seed: number) { this.s = (seed >>> 0) || 0x9e3779b9; }
  uniform(): number {
    let s = this.s; s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; this.s = s;
    return (s + 0.5) / 4294967296;
  }
  gauss(): number {
    if (this.spare !== null) { const v = this.spare; this.spare = null; return v; }
    const u = this.uniform(), v = this.uniform(), r = Math.sqrt(-2 * Math.log(u));
    this.spare = r * Math.sin(2 * Math.PI * v);
    return r * Math.cos(2 * Math.PI * v);
  }
  fill(n: number): Float64Array { const o = new Float64Array(n); for (let i = 0; i < n; i++) o[i] = this.gauss(); return o; }
}

export function rms(x: Float64Array, from = 0, to = x.length): number {
  let s = 0; for (let i = from; i < to; i++) s += x[i] * x[i];
  return Math.sqrt(s / Math.max(1, to - from));
}

const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);
function besselI0(x: number) { let s = 1, t = 1; for (let k = 1; k < 30; k++) { t *= (x / (2 * k)) ** 2; s += t; } return s; }

/** Rational resampler: windowed-sinc (Kaiser, beta 9) polyphase, cutoff `cutHz` (default 0.95 x the lower
 *  Nyquist). Used to bring any file to 48 kHz and for NICAM's 32 kHz. Deterministic. */
export function resample(x: Float64Array, fromHz: number, toHz: number, cutHz?: number, halfTaps = 32): Float64Array {
  if (fromHz === toHz && cutHz === undefined) return x.slice();
  const g = gcd(fromHz, toHz), L = toHz / g, M = fromHz / g;
  const fc = (cutHz ?? 0.95 * Math.min(fromHz, toHz) / 2) / (fromHz * L); // cutoff as a fraction of the upsampled rate
  const taps = 2 * halfTaps * L + 1, mid = (taps - 1) / 2, beta = 9, i0b = besselI0(beta);
  const h = new Float64Array(taps);
  for (let n = 0; n < taps; n++) {
    const t = n - mid, sinc = t === 0 ? 2 * fc : Math.sin(2 * Math.PI * fc * t) / (Math.PI * t);
    const r = t / mid;
    h[n] = L * sinc * besselI0(beta * Math.sqrt(Math.max(0, 1 - r * r))) / i0b;
  }
  const outN = Math.floor((x.length * L) / M);
  const y = new Float64Array(outN);
  for (let m = 0; m < outN; m++) {
    const pos = m * M;                 // position on the upsampled grid
    // input sample k sits at k*L on that grid; filter tap index = pos - k*L + mid
    const kLo = Math.ceil((pos - mid) / L), kHi = Math.floor((pos + mid) / L);
    let s = 0;
    for (let k = Math.max(0, kLo); k <= Math.min(x.length - 1, kHi); k++) s += x[k] * h[pos - k * L + mid];
    y[m] = s;
  }
  return y;
}
