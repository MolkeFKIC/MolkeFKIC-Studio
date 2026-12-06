// TEXTURE tab: noise that tiles. Every pattern here wraps at its period, so brush grain, generators and effects
// made from it repeat without a seam (what texture work needs, and what most paint programs forget).

export function rng(seed: number) { let s = (Math.abs(Math.floor(seed)) % 2147483646) + 1; return () => (s = s * 16807 % 2147483647) / 2147483647; }
const hash = (x: number, y: number, seed: number) => {
  let h = (x * 374761393 + y * 668265263 + seed * 2246822519) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16; return (h >>> 0) / 4294967295;
};
const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
const wrap = (v: number, p: number) => ((v % p) + p) % p;

/** Smooth value noise with period px, py (in lattice cells). */
export function vnoise(x: number, y: number, px: number, py: number, seed = 0) {
  const x0 = Math.floor(x), y0 = Math.floor(y), fx = fade(x - x0), fy = fade(y - y0);
  const a = hash(wrap(x0, px), wrap(y0, py), seed), b = hash(wrap(x0 + 1, px), wrap(y0, py), seed);
  const c = hash(wrap(x0, px), wrap(y0 + 1, py), seed), d = hash(wrap(x0 + 1, px), wrap(y0 + 1, py), seed);
  return (a + (b - a) * fx) * (1 - fy) + (c + (d - c) * fx) * fy;
}
/** Gradient (Perlin-style) noise, -1..1-ish, with period. */
export function gnoise(x: number, y: number, px: number, py: number, seed = 0) {
  const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
  const g = (ix: number, iy: number, dx: number, dy: number) => { const a = hash(wrap(ix, px), wrap(iy, py), seed) * Math.PI * 2; return Math.cos(a) * dx + Math.sin(a) * dy; };
  const u = fade(fx), v = fade(fy);
  const n00 = g(x0, y0, fx, fy), n10 = g(x0 + 1, y0, fx - 1, fy), n01 = g(x0, y0 + 1, fx, fy - 1), n11 = g(x0 + 1, y0 + 1, fx - 1, fy - 1);
  return ((n00 + (n10 - n00) * u) * (1 - v) + (n01 + (n11 - n01) * u) * v) * 1.4;
}
/** Fractal noise 0..1 over a w x h picture that tiles: `cells` lattice cells across at the first octave. */
export function fbm(u: number, v: number, cells: number, oct = 5, seed = 0, gain = 0.5, rough = false) {
  let a = 0.5, f = 1, s = 0, n = 0;
  for (let o = 0; o < oct; o++) {
    const c = Math.max(1, Math.round(cells * f));
    let q = gnoise(u * c, v * c, c, c, seed + o * 17);
    if (rough) q = 1 - Math.abs(q) * 2;
    s += q * a; n += a; a *= gain; f *= 2;
  }
  return rough ? Math.min(1, Math.max(0, s / n)) : Math.min(1, Math.max(0, 0.5 + 0.5 * s / n));
}
/** Cellular (Worley) noise: distance to the nearest and second nearest random point, tiling. Returns [f1, f2, id]. */
export function worley(u: number, v: number, cells: number, seed = 0, jitter = 1): [number, number, number] {
  const x = u * cells, y = v * cells, xi = Math.floor(x), yi = Math.floor(y);
  let f1 = 9, f2 = 9, id = 0;
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
    const cx = xi + i, cy = yi + j, wx = wrap(cx, cells), wy = wrap(cy, cells);
    const px = cx + 0.5 + (hash(wx, wy, seed) - 0.5) * jitter, py = cy + 0.5 + (hash(wx, wy, seed + 7) - 0.5) * jitter;
    const d = Math.hypot(px - x, py - y);
    if (d < f1) { f2 = f1; f1 = d; id = hash(wx, wy, seed + 13); } else if (d < f2) f2 = d;
  }
  return [f1, f2, id];
}
/** 4 x 4 and 8 x 8 ordered dither thresholds (Bayer), 0..1. */
const bayer = (n: number): number[] => {
  let m = [0];
  for (let s = 1; s < n; s *= 2) {
    const nm = new Array(4 * s * s);
    for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
      const v = m[y * s + x] * 4;
      nm[y * 2 * s + x] = v; nm[y * 2 * s + x + s] = v + 2; nm[(y + s) * 2 * s + x] = v + 3; nm[(y + s) * 2 * s + x + s] = v + 1;
    }
    m = nm;
  }
  return m.map((v) => (v + 0.5) / (n * n));
};
export const BAYER2 = bayer(2), BAYER4 = bayer(4), BAYER8 = bayer(8);
export const bayerAt = (x: number, y: number, n: 2 | 4 | 8 = 4) => (n === 2 ? BAYER2 : n === 4 ? BAYER4 : BAYER8)[(((y % n) + n) % n) * n + (((x % n) + n) % n)];
export { hash };
