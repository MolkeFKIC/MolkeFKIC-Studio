// TV Chain: small signal-processing helpers shared by every stage.
import { DSP_WASM } from './wasm/dsp-wasm';
// All filters here are linear-phase (symmetric) FIRs built from a wanted magnitude response, so a stage's
// timing is exactly what the spec says and nothing more. Where the spec gives a timing offset (for example the
// receiver's luma/chroma delay), the stage applies it on purpose with `delay`.

/** A symmetric FIR whose magnitude follows `mag(fHz)` at sample rate `fs`, built by frequency sampling and a
 *  Blackman window. `taps` must be odd. DC gain is normalised to mag(0) when mag(0) > 0. */
export function firFromResponse(mag: (f: number) => number, fs: number, taps = 63, normAt = 0): Float32Array {
  if (taps % 2 === 0) taps++;
  const half = (taps - 1) / 2;
  const n = 2048; // frequency grid (0 .. fs/2)
  const h = new Float64Array(taps);
  for (let k = 0; k <= half; k++) {
    // inverse cosine transform of the wanted (zero-phase) response
    let acc = 0;
    for (let i = 0; i <= n; i++) {
      const f = (i / n) * (fs / 2);
      const w = i === 0 || i === n ? 0.5 : 1;
      acc += w * mag(f) * Math.cos(Math.PI * i * k / n);
    }
    h[half + k] = h[half - k] = acc / n;
  }
  for (let i = 0; i < taps; i++) {
    const x = i / (taps - 1);
    h[i] *= 0.42 - 0.5 * Math.cos(2 * Math.PI * x) + 0.08 * Math.cos(4 * Math.PI * x);
  }
  const out = Float32Array.from(h);
  const want = mag(normAt), got = firMag(out, normAt, fs);
  if (want > 1e-6 && got > 1e-9) for (let i = 0; i < taps; i++) out[i] *= want / got;
  return out;
}

/** The FIR's actual magnitude at frequency f (for checks and the Run Log). */
export function firMag(h: Float32Array, f: number, fs: number): number {
  const half = (h.length - 1) / 2;
  let re = 0;
  for (let i = 0; i < h.length; i++) re += h[i] * Math.cos(2 * Math.PI * f * (i - half) / fs);
  return Math.abs(re);
}

/** Convolve one line with a symmetric FIR; the ends repeat the edge sample. `out` may not be `src`. */
export function convolve(src: Float32Array, h: Float32Array, out = new Float32Array(src.length)): Float32Array {
  const m = h.length, half = (m - 1) >> 1;
  const k = simd();
  if (!k) return convolveJS(src, h, out);
  // Speed (4 Dec 2026): WebAssembly SIMD (src/chain/wasm/dsp.wat): the same sums in the same order, bit for bit.
  // The line is padded with copies of its end samples, which are exactly the samples the ends read here.
  k.convolve(src, h, out, half);
  return out;
}

function convEdge(src: Float32Array, h: Float32Array, n: number, m: number, half: number, x: number) {
  let acc = 0;
  for (let k = 0; k < m; k++) { let i = x + k - half; if (i < 0) i = 0; else if (i >= n) i = n - 1; acc += h[k] * src[i]; }
  return acc;
}

/** The JavaScript convolve: used where WebAssembly SIMD is missing, and to check the fast one at start-up. */
export function convolveJS(src: Float32Array, h: Float32Array, out = new Float32Array(src.length)): Float32Array {
  const n = src.length, m = h.length, half = (m - 1) >> 1;
  const lo = Math.min(n, half), hi = Math.max(lo, n - half);
  for (let x = 0; x < lo; x++) out[x] = convEdge(src, h, n, m, half, x);
  // Speed (3 Dec 2026): four outputs at once, each with its own running sum that adds the taps in exactly the same
  // order as one output at a time (k = 0 .. m-1, in double precision), so every value is bit-identical. Four
  // independent sums let the processor overlap the additions instead of waiting for each one.
  let x = lo;
  for (; x + 3 < hi; x += 4) {
    let a0 = 0, a1 = 0, a2 = 0, a3 = 0; const b = x - half;
    let s0 = src[b], s1 = src[b + 1], s2 = src[b + 2];
    for (let k = 0; k < m; k++) {
      const hk = h[k], s3 = src[b + k + 3];
      a0 += hk * s0; a1 += hk * s1; a2 += hk * s2; a3 += hk * s3;
      s0 = s1; s1 = s2; s2 = s3;
    }
    out[x] = a0; out[x + 1] = a1; out[x + 2] = a2; out[x + 3] = a3;
  }
  for (; x < hi; x++) {
    let acc = 0; const b = x - half;
    for (let k = 0; k < m; k++) acc += h[k] * src[b + k];
    out[x] = acc;
  }
  for (let x = hi; x < n; x++) out[x] = convEdge(src, h, n, m, half, x);
  return out;
}

/** Gaussian low-pass: `db` of loss at `fHz` (the 3 dB point when db = 3). */
export const gaussianLP = (fHz: number, db = 3) => (f: number) => Math.pow(10, -(db * (f / fHz) ** 2) / 20);

/** Brick-wall-ish low-pass with a raised-cosine roll-off of `roll` Hz either side of `fc`. */
export const lowPass = (fc: number, roll: number) => (f: number) =>
  f <= fc - roll ? 1 : f >= fc + roll ? 0 : 0.5 + 0.5 * Math.cos(Math.PI * (f - fc + roll) / (2 * roll));

/** Second-order band-pass around f0 with quality Q (peak gain 1). */
export const bandPass2 = (f0: number, q: number) => (f: number) => {
  const bw = f0 / q, d = f * f - f0 * f0;
  return (f * bw) / Math.sqrt(d * d + (f * bw) ** 2 || 1e-30);
};

/** Second-order notch at f0 with -3 dB width bw, limited to `depthDb` (e.g. -20 dB lets 10 % through). */
export const notch2 = (f0: number, bw: number, depthDb: number) => (f: number) => {
  const d = f * f - f0 * f0;
  const n = Math.abs(d) / Math.sqrt(d * d + (f * bw) ** 2 || 1e-30);
  const floor = Math.pow(10, depthDb / 20);
  return floor + (1 - floor) * n;
};

/** Shift a line later by `samples` (may be fractional; linear interpolation, edges held). */
export function delay(src: Float32Array, samples: number, out = new Float32Array(src.length)): Float32Array {
  const n = src.length;
  for (let x = 0; x < n; x++) {
    const p = x - samples, i = Math.floor(p), t = p - i;
    const a = src[Math.min(n - 1, Math.max(0, i))], b = src[Math.min(n - 1, Math.max(0, i + 1))];
    out[x] = a + (b - a) * t;
  }
  return out;
}

/** The same shift with Lanczos-3 interpolation: flat to about 0.3 x the sample rate (linear interpolation loses
 *  up to 0.5 dB at 1.5 MHz on the 13.5 MHz grid). Used by the tape stages; the PAL stages keep `delay` so the
 *  graphics-card engine matches them. */
export function delayFine(src: Float32Array, samples: number, out = new Float32Array(src.length)): Float32Array {
  const n = src.length, whole = Math.floor(samples), t = samples - whole;
  const w = [-2, -1, 0, 1, 2, 3].map((k) => lanczos(k - t, 3));
  const sum = w.reduce((a, b) => a + b, 0);
  for (let x = 0; x < n; x++) {
    let v = 0;
    for (let k = 0; k < 6; k++) v += w[k] * src[Math.min(n - 1, Math.max(0, x - whole + 2 - k))];
    out[x] = v / sum;
  }
  return out;
}

const lanczos = (x: number, a: number) => {
  if (x === 0) return 1;
  if (x <= -a || x >= a) return 0;
  const px = Math.PI * x;
  return (a * Math.sin(px) * Math.sin(px / a)) / (px * px);
};

/** Lanczos-3 resampling weights, worked out once for a (source length, output length, start, step) and reused for
 *  every line: output sample i sits at source position `start + i * step`. When step > 1 (shrinking) the kernel widens
 *  so nothing aliases. */
export interface Plan { taps: number; idx: Int32Array; w: Float32Array }
const plans = new Map<string, Plan>();
export function plan(n: number, outLen: number, start: number, step: number): Plan {
  const key = `${n}|${outLen}|${start}|${step}`;
  let p = plans.get(key);
  if (p) return p;
  const a = 3, s = Math.max(1, step), taps = 2 * Math.ceil(a * s) + 2;
  const idx = new Int32Array(outLen * taps), w = new Float32Array(outLen * taps);
  for (let i = 0; i < outLen; i++) {
    const c = start + i * step, lo = Math.ceil(c - a * s);
    let wsum = 0;
    for (let k = 0; k < taps; k++) {
      const j = lo + k, wt = lanczos((j - c) / s, a);
      idx[i * taps + k] = Math.min(n - 1, Math.max(0, j)); w[i * taps + k] = wt; wsum += wt;
    }
    if (wsum) for (let k = 0; k < taps; k++) w[i * taps + k] /= wsum;
  }
  p = { taps, idx, w };
  if (plans.size > 64) plans.clear();
  plans.set(key, p);
  return p;
}

export function resampleLine(src: Float32Array, outLen: number, start: number, step: number,
  out = new Float32Array(outLen)): Float32Array {
  const { taps, idx, w } = plan(src.length, outLen, start, step);
  for (let i = 0, o = 0; i < outLen; i++, o += taps) {
    let acc = 0;
    for (let k = 0; k < taps; k++) acc += w[o + k] * src[idx[o + k]];
    out[i] = acc;
  }
  return out;
}

/** Resample a whole plane (w x h) to (ow x oh) taking the source window x0..x0+sw, y0..y0+sh. */
export function resamplePlane(src: Float32Array, w: number, h: number, ow: number, oh: number,
  x0 = 0, y0 = 0, sw = w, sh = h): Float32Array {
  const sx = sw / ow, sy = sh / oh;
  const px = plan(w, ow, x0 + (sx - 1) / 2, sx), py = plan(h, oh, y0 + (sy - 1) / 2, sy);
  // Speed (4 Dec 2026): WebAssembly SIMD, the same sums in the same order (src/chain/wasm/dsp.wat)
  const k = simd();
  return k ? k.resample(src, w, h, ow, oh, px, py) : resamplePlaneJS(src, w, h, ow, oh, px, py);
}

/** The JavaScript resample (fallback, and the start-up check of the fast one). */
export function resamplePlaneJS(src: Float32Array, w: number, h: number, ow: number, oh: number, px: Plan, py: Plan): Float32Array {
  const tmp = new Float32Array(ow * h);
  // two outputs at once, each summed in its own order exactly as before (bit-identical; see convolve)
  const T = px.taps, pw = px.w, pi = px.idx;
  for (let y = 0; y < h; y++) {
    const r = y * w, t = y * ow;
    let i = 0, o = 0;
    for (; i + 1 < ow; i += 2, o += 2 * T) {
      let a0 = 0, a1 = 0;
      const j0 = pi[o], j1 = pi[o + T];
      if (pi[o + T - 1] === j0 + T - 1 && pi[o + 2 * T - 1] === j1 + T - 1) {
        // away from the picture's edges the taps are consecutive samples: read them directly (same values)
        const b0 = r + j0, b1 = r + j1;
        for (let k = 0; k < T; k++) { a0 += pw[o + k] * src[b0 + k]; a1 += pw[o + T + k] * src[b1 + k]; }
      } else for (let k = 0; k < T; k++) { a0 += pw[o + k] * src[r + pi[o + k]]; a1 += pw[o + T + k] * src[r + pi[o + T + k]]; }
      tmp[t + i] = a0; tmp[t + i + 1] = a1;
    }
    for (; i < ow; i++, o += T) {
      let acc = 0;
      for (let k = 0; k < T; k++) acc += pw[o + k] * src[r + pi[o + k]];
      tmp[t + i] = acc;
    }
  }
  const out = new Float32Array(ow * oh);
  for (let j = 0, o = 0; j < oh; j++, o += py.taps) {
    const d = j * ow;
    for (let k = 0; k < py.taps; k++) {
      const wt = py.w[o + k]; if (!wt) continue;
      const r = py.idx[o + k] * ow;
      for (let i = 0; i < ow; i++) out[d + i] += wt * tmp[r + i];
    }
  }
  return out;
}

// ---------- WebAssembly SIMD kernels (speed only; 4 Dec 2026) ----------
// Loaded once per thread. Before first use they are run on a test line and a test picture and compared byte for byte
// with the JavaScript above; on any difference, or where SIMD is missing, the JavaScript is used instead.
interface Kernels {
  convolve(src: Float32Array, h: Float32Array, out: Float32Array, half: number): void;
  resample(src: Float32Array, w: number, h: number, ow: number, oh: number, px: Plan, py: Plan): Float32Array;
}
let kernels: Kernels | null | undefined;
/** Switch the fast filters off (true) or back on (false); for the speed bench and tests. */
export function useSimd(on: boolean) { kernels = on ? undefined : null; }
function simd(): Kernels | null {
  if (kernels !== undefined) return kernels;
  kernels = null;
  try {
    const k = makeKernels();
    if (selfTest(k)) kernels = k;
  } catch { /* no WebAssembly SIMD here: the JavaScript filters are used */ }
  return kernels;
}

function makeKernels(): Kernels {
  const bin = typeof atob === 'function' ? Uint8Array.from(atob(DSP_WASM), (c) => c.charCodeAt(0)) : new Uint8Array(0);
  const inst = new WebAssembly.Instance(new WebAssembly.Module(bin), {});
  const ex = inst.exports as unknown as {
    mem: WebAssembly.Memory; widen(f: number, t: number, n: number): void;
    conv(src: number, h: number, m: number, out: number, b0: number, count: number): void;
    hplane(src: number, w: number, h: number, ow: number, t: number, idx: number, wt: number, tmp: number, pair: number): void;
    vplane(tmp: number, ow: number, oh: number, t: number, idx: number, wv: number, out: number): void;
  };
  let F = new Float32Array(ex.mem.buffer), I = new Int32Array(ex.mem.buffer);
  const room = (bytes: number) => {
    const have = ex.mem.buffer.byteLength;
    if (bytes > have) { ex.mem.grow(Math.ceil((bytes - have) / 65536)); F = new Float32Array(ex.mem.buffer); I = new Int32Array(ex.mem.buffer); }
  };
  // a plan's weights widened to double precision, kept in a JS copy so they are only worked out once
  const wide = new WeakMap<Float32Array, Float64Array>();
  const wideOf = (w: Float32Array) => { let d = wide.get(w); if (!d) { d = Float64Array.from(w); wide.set(w, d); } return d; };
  const up8 = (b: number) => (b + 7) & ~7, up16 = (b: number) => (b + 15) & ~15;
  return {
    convolve(src, h, out, half) {
      const n = src.length, m = h.length, pn = n + 2 * half;
      // bytes: [src f32][h f32] [h f64][padded src f64][out f32]
      const s32 = 0, h32 = s32 + 4 * n, h64 = up8(h32 + 4 * m), s64 = h64 + 8 * m, o32 = s64 + 8 * pn;
      room(o32 + 4 * n);
      F.set(src, s32 >> 2); F.set(h, h32 >> 2);
      ex.widen(h32, h64, m); ex.widen(s32, s64 + 8 * half, n);
      if (half > 0) {
        const D = new Float64Array(ex.mem.buffer, s64, pn);
        D.fill(src[0], 0, half); D.fill(src[n - 1], half + n, pn);
      }
      ex.conv(s64, h64, m, o32, 0, n);
      out.set(F.subarray(o32 >> 2, (o32 >> 2) + n));
    },
    resample(src, w, h, ow, oh, px, py) {
      const T = px.taps, V = py.taps;
      const a = 0, ix = up16(a + 4 * w * h), wx = up16(ix + 4 * ow * T), tmp = up16(wx + 8 * ow * T), pair = up16(tmp + 4 * ow * h),
        iy = up16(pair + 16 * w), wy = up16(iy + 4 * oh * V), o = up16(wy + 4 * oh * V), end = o + 4 * ow * oh;
      room(end);
      F.set(src.subarray(0, w * h), a >> 2); I.set(px.idx, ix >> 2);
      new Float64Array(ex.mem.buffer, wx, ow * T).set(wideOf(px.w));
      ex.hplane(a, w, h, ow, T, ix, wx, tmp, pair);
      I.set(py.idx, iy >> 2); F.set(py.w, wy >> 2); F.fill(0, o >> 2, end >> 2);
      ex.vplane(tmp, ow, oh, V, iy, wy, o);
      return F.slice(o >> 2, end >> 2);
    },
  };
}

function selfTest(k: Kernels): boolean {
  const r = rng(20261204), line = new Float32Array(301), short = new Float32Array(40), pic = new Float32Array(37 * 29);
  for (let i = 0; i < line.length; i++) line[i] = r.gauss() * 3;
  for (let i = 0; i < short.length; i++) short[i] = r.gauss();
  for (let i = 0; i < pic.length; i++) pic[i] = r.gauss() * 2 + (i % 5 === 0 ? 1e-30 : 0);
  const same = (a: Float32Array, b: Float32Array) => {
    if (a.length !== b.length) return false;
    const x = new Uint32Array(a.buffer, a.byteOffset, a.length), y = new Uint32Array(b.buffer, b.byteOffset, b.length);
    for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return false;
    return true;
  };
  for (const m of [3, 13, 31, 63, 95]) {
    const h = new Float32Array(m);
    for (let i = 0; i < m; i++) h[i] = r.gauss() / m;
    const want = convolveJS(line, h), got = new Float32Array(line.length);
    k.convolve(line, h, got, (m - 1) >> 1);
    if (!same(want, got)) return false;
    const want2 = convolveJS(short, h), got2 = new Float32Array(short.length); // a line shorter than the filter
    k.convolve(short, h, got2, (m - 1) >> 1);
    if (!same(want2, got2)) return false;
  }
  for (const [ow, oh, x0, y0, sw, sh] of [[11, 9, 0, 0, 37, 29], [50, 41, 2.5, 1, 30, 25], [37, 29, 0, 0, 37, 29]]) {
    const sx = sw / ow, sy = sh / oh;
    const px = plan(37, ow, x0 + (sx - 1) / 2, sx), py = plan(29, oh, y0 + (sy - 1) / 2, sy);
    if (!same(resamplePlaneJS(pic, 37, 29, ow, oh, px, py), k.resample(pic, 37, 29, ow, oh, px, py))) return false;
  }
  return true;
}

/** Repeatable random numbers (so a render and its Run Log always match). Mulberry32 + Box-Muller. */
export function rng(seed: number) {
  let s = seed >>> 0;
  const u = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  let spare: number | null = null;
  const gauss = () => {
    if (spare !== null) { const v = spare; spare = null; return v; }
    let a = 0, b = 0;
    while (a <= 1e-12) a = u();
    b = u();
    const r = Math.sqrt(-2 * Math.log(a));
    spare = r * Math.sin(2 * Math.PI * b);
    return r * Math.cos(2 * Math.PI * b);
  };
  /** m gaussian numbers in a row (the same as m calls of gauss), in single or double precision */
  function block(m: number): Float32Array;
  function block(m: number, f64: true): Float64Array;
  function block(m: number, f64 = false): Float32Array | Float64Array {
    const a = f64 ? new Float64Array(m) : new Float32Array(m);
    for (let i = 0; i < m; i++) a[i] = gauss();
    return a;
  }
  return { u, gauss, block };
}

// ---------- the same random numbers, made on the graphics card (speed, 4 Dec 2026) ----------
// Mulberry32's state after k numbers is seed + k x 0x6d2b79f5, so any number in the sequence can be worked out on
// its own, in any order. `seekRng` gives the same u() and gauss() as rng() (worked out here, exactly), and for a long
// run of gaussian numbers hands back where the run starts (a NoiseBlock) instead of the numbers, so the card can make
// them itself (gpu.ts `gauss`). Box-Muller throws a number away when it is exactly 0 (once in 4 billion): the card
// reports when that happens inside a run and the frame is made again with the numbers from here.

/** A run of `m` gaussian numbers on the card: the seed, how many uniform numbers came before it, and, when it starts
 *  with the second number of a pair already begun, where that pair's first number is (else -1). */
export interface NoiseBlock { seed: number; call: number; spare: number; m: number }
export const isBlock = (x: unknown): x is NoiseBlock => !!x && typeof x === 'object' && 'call' in (x as object);
/** Either kind of random numbers: rng() (the numbers) or seekRng() (runs as NoiseBlocks). */
export interface Rng { u(): number; gauss(): number; block(m: number): Float32Array | NoiseBlock; block(m: number, f64: true): Float64Array | NoiseBlock }

const mulberryAt = (seed: number, k: number) => {
  // the (k + 1)th number of rng(seed) (k from 0)
  let t = (seed + Math.imul(k + 1, 0x6d2b79f5)) >>> 0;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

export function seekRng(seed: number) {
  seed >>>= 0;
  let calls = 0, spare = -1;   // spare: where the pending pair's first number is (-1: none pending)
  const u = () => mulberryAt(seed, calls++);
  const gauss = () => {
    if (spare >= 0) {
      const a = mulberryAt(seed, spare), b = mulberryAt(seed, spare + 1);
      spare = -1;
      return Math.sqrt(-2 * Math.log(a)) * Math.sin(2 * Math.PI * b);
    }
    let a = 0;
    while (a <= 1e-12) a = u();
    const b = u();
    spare = calls - 2;
    return Math.sqrt(-2 * Math.log(a)) * Math.cos(2 * Math.PI * b);
  };
  function block(m: number): NoiseBlock;
  function block(m: number, f64: true): NoiseBlock;
  function block(m: number): NoiseBlock {
    const b: NoiseBlock = { seed, call: calls, spare, m };
    let k = m;
    if (spare >= 0 && k > 0) { k--; spare = -1; }
    const pairs = Math.ceil(k / 2);
    calls += 2 * pairs;
    if (k % 2 === 1) spare = calls - 2;
    return b;
  }
  return { u, gauss, block };
}

/** 3x3 matrix helpers (row-major) for the colour-space steps. */
export type M3 = number[][];
export const mul3 = (a: M3, b: M3): M3 => a.map((r) => [0, 1, 2].map((j) => r[0] * b[0][j] + r[1] * b[1][j] + r[2] * b[2][j]));
export function inv3(m: M3): M3 {
  const [a, b, c] = m[0], [d, e, f] = m[1], [g, h, i] = m[2];
  const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g;
  const det = a * A + b * B + c * C;
  return [[A / det, -(b * i - c * h) / det, (b * f - c * e) / det],
    [B / det, (a * i - c * g) / det, -(a * f - c * d) / det],
    [C / det, -(a * h - b * g) / det, (a * e - b * d) / det]];
}
/** RGB -> XYZ for primaries given as CIE x,y and a white point x,y (the standard SMPTE RP 177 method). */
export function rgbToXyz(r: number[], g: number[], b: number[], w: number[]): M3 {
  const col = (p: number[]) => [p[0] / p[1], 1, (1 - p[0] - p[1]) / p[1]];
  const P: M3 = [0, 1, 2].map((i) => [col(r)[i], col(g)[i], col(b)[i]]);
  const W = col(w);
  const S = inv3(P).map((row) => row[0] * W[0] + row[1] * W[1] + row[2] * W[2]);
  return P.map((row) => row.map((v, j) => v * S[j]));
}
