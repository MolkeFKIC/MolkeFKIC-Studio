// Small helpers the generators share.
import { gnoise, hash } from '../noise';

export const mod = (v: number, n: number) => ((v % n) + n) % n;
export const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
export const smooth = (a: number, b: number, v: number) => { const t = clamp01((v - a) / (b - a || 1e-6)); return t * t * (3 - 2 * t); };
/** Round a count to a whole number of at least `min`, and to a multiple of `step`, so the pattern wraps. */
export const whole = (v: number, min = 1, step = 1) => Math.max(min, Math.round(Math.max(v, min) / step) * step);
/** Fractal gradient noise 0..1 that tiles with cx x cy lattice cells at the first octave. */
export function fbm2(u: number, v: number, cx: number, cy: number, oct: number, seed: number, gain = 0.5) {
  let a = 0.5, f = 1, s = 0, n = 0;
  for (let o = 0; o < oct; o++) {
    const px = Math.max(1, Math.round(cx * f)), py = Math.max(1, Math.round(cy * f));
    s += gnoise(u * px, v * py, px, py, seed + o * 17) * a; n += a; a *= gain; f *= 2;
  }
  return clamp01(0.5 + 0.5 * s / n);
}
/** A random 0..1 per whole cell (i, j) that repeats every nx x ny cells. */
export const cellRnd = (i: number, j: number, nx: number, ny: number, seed: number) => hash(mod(i, nx), mod(j, ny), seed);
export function grid(w: number, h: number, f: (u: number, v: number, x: number, y: number) => number) {
  const o = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) o[y * w + x] = f((x + 0.5) / w, (y + 0.5) / h, x, y);
  return o;
}
