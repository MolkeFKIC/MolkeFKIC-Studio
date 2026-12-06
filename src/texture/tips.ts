// TEXTURE tab: brush tips and paper grains. A tip is a greyscale shape (1 = paint) drawn once at 128 x 128 and
// then scaled and turned for every dab. A grain is a tiling pattern fixed to the canvas that the dab paints through,
// like chalk on rough paper. All are made from code (no image files), so they are ours and never blurry.
import { rng, fbm, worley, vnoise, hash } from './noise';

export const TIP = 128;
export interface Tip { n: number; a: Float32Array }
export type TipKind = 'round' | 'square' | 'chalk' | 'charcoal' | 'sponge' | 'splatter' | 'grunge' | 'scratch' | 'bristle' | 'leaf'
  | 'grass' | 'star' | 'ring' | 'stipple' | 'cloud' | 'crack' | 'rock' | 'hair' | 'drip' | 'flake' | 'speckle' | 'blot' | 'rake'
  | 'triangle' | 'diamond' | 'cross' | 'line' | 'pixel' | 'image';
export const TIP_KINDS: [TipKind, string][] = [
  ['round', 'Round'], ['square', 'Square'], ['chalk', 'Chalk'], ['charcoal', 'Charcoal'], ['sponge', 'Sponge'], ['splatter', 'Splatter'],
  ['grunge', 'Grunge'], ['scratch', 'Scratches'], ['bristle', 'Bristles'], ['leaf', 'Leaf'], ['grass', 'Grass'], ['star', 'Star'],
  ['ring', 'Ring'], ['stipple', 'Stipple'], ['cloud', 'Cloud'], ['crack', 'Crack'], ['rock', 'Rock'], ['hair', 'Hair'], ['drip', 'Drip'],
  ['flake', 'Flakes'], ['speckle', 'Speckle'], ['blot', 'Ink blot'], ['rake', 'Rake'], ['triangle', 'Triangle'], ['diamond', 'Diamond'],
  ['cross', 'Cross'], ['line', 'Flat line'], ['pixel', 'Pixel'], ['image', 'Your picture'],
];

const cache = new Map<string, Tip>();
const userTips = new Map<string, Float32Array>();
/** Register a picture as a tip (its darkness or alpha, 128 x 128). */
export function addUserTip(name: string, a: Float32Array) { userTips.set(name, a); cache.clear(); }

/** The tip shape for a kind, hardness 0..1 and a seed. */
export function tipOf(kind: TipKind, hard: number, seed = 1, image?: string): Tip {
  const key = `${kind}|${hard.toFixed(2)}|${seed}|${image ?? ''}`;
  let t = cache.get(key); if (t) return t;
  const n = TIP, a = new Float32Array(n * n), R = rng(seed * 977 + 3);
  const edge = (d: number) => { // d = distance from centre 0..1: hardness makes the edge sharp
    if (d >= 1) return 0; const h = Math.min(0.995, hard); if (d <= h) return 1;
    const t = (d - h) / (1 - h); return 0.5 + 0.5 * Math.cos(Math.PI * t);
  };
  const dot = (cx: number, cy: number, r: number, v = 1, hd = 0.6) => {
    for (let y = Math.max(0, Math.floor(cy - r)); y < Math.min(n, Math.ceil(cy + r)); y++) for (let x = Math.max(0, Math.floor(cx - r)); x < Math.min(n, Math.ceil(cx + r)); x++) {
      const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy) / r; if (d >= 1) continue;
      const e = d <= hd ? 1 : 0.5 + 0.5 * Math.cos(Math.PI * (d - hd) / (1 - hd)); a[y * n + x] = Math.max(a[y * n + x], e * v);
    }
  };
  const lineTo = (x0: number, y0: number, x1: number, y1: number, w: number, v = 1) => {
    const L = Math.hypot(x1 - x0, y1 - y0), steps = Math.max(1, Math.ceil(L));
    for (let i = 0; i <= steps; i++) dot(x0 + (x1 - x0) * i / steps, y0 + (y1 - y0) * i / steps, w, v, 0.4);
  };
  const c = n / 2;
  const each = (f: (u: number, v: number, d: number) => number) => {
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const u = (x + 0.5) / n * 2 - 1, v = (y + 0.5) / n * 2 - 1; a[y * n + x] = Math.min(1, Math.max(0, f(u, v, Math.hypot(u, v)))); }
  };
  switch (kind) {
    case 'round': each((_u, _v, d) => edge(d)); break;
    case 'square': each((u, v) => edge(Math.max(Math.abs(u), Math.abs(v)))); break;
    case 'pixel': each((u, v) => (Math.max(Math.abs(u), Math.abs(v)) < 1 ? 1 : 0)); break;
    case 'chalk': each((u, v, d) => edge(d) * (vnoise(u * 18 + 40, v * 18 + 40, 999, 999, seed) > 0.42 + d * 0.3 ? 1 : 0.15)); break;
    case 'charcoal': each((u, v, d) => edge(d) * Math.max(0, fbm((u + 1) / 2, (v + 1) / 8, 24, 3, seed) * 1.8 - 0.45)); break;
    case 'sponge': each((u, v, d) => { const [f1] = worley((u + 1) / 2, (v + 1) / 2, 9, seed, 0.9); return edge(d) * (f1 > 0.32 ? 1 : f1 / 0.32 * 0.3); }); break;
    case 'splatter': { const k = 26 + Math.floor(R() * 20); for (let i = 0; i < k; i++) { const ang = R() * Math.PI * 2, rr = Math.pow(R(), 0.7) * c * 0.9, r = (1 - rr / c) * 9 * R() + 1.5; dot(c + Math.cos(ang) * rr, c + Math.sin(ang) * rr, r); } break; }
    case 'grunge': each((u, v, d) => edge(d) * Math.max(0, (fbm((u + 1) / 2, (v + 1) / 2, 6, 5, seed) - 0.48) * 6)); break;
    case 'scratch': for (let i = 0; i < 9; i++) { const y0 = c + (R() - 0.5) * n * 0.8, x0 = n * 0.08 + R() * n * 0.2, x1 = n * 0.92 - R() * n * 0.2, dy = (R() - 0.5) * 14; lineTo(x0, y0, x1, y0 + dy, 0.6 + R() * 1.2, 0.6 + R() * 0.4); } break;
    case 'bristle': for (let i = 0; i < 22; i++) { const x = c + (R() - 0.5) * n * 0.85, y = c + (R() - 0.5) * n * 0.25; dot(x, y, 2.5 + R() * 4, 0.6 + R() * 0.4, 0.3); } break;
    case 'hair': for (let i = 0; i < 40; i++) { const x = n * 0.1 + R() * n * 0.8, y0 = n * 0.15 + R() * n * 0.2; lineTo(x, y0, x + (R() - 0.5) * 20, y0 + n * 0.45 + R() * n * 0.2, 0.5, 0.5 + R() * 0.5); } break;
    case 'leaf': each((u, v) => { const w = 0.55 * Math.max(0, 1 - v * v); const e = Math.abs(u) / (w || 1e-6); return v < 1 && v > -1 && e < 1 ? (Math.abs(u) < 0.03 ? 0.6 : 1) * (e > 0.85 ? (1 - e) / 0.15 : 1) : 0; }); break;
    case 'grass': for (let i = 0; i < 26; i++) { const x0 = n * 0.1 + R() * n * 0.8, h = n * (0.35 + R() * 0.55), lean = (R() - 0.5) * 40; const st = 30;
      for (let k = 0; k <= st; k++) { const t = k / st; dot(x0 + lean * t * t, n - 2 - h * t, Math.max(0.6, 3.2 * (1 - t)), 0.7 + R() * 0.3, 0.5); } } break;
    case 'star': each((u, v, d) => { const a5 = Math.atan2(v, u), r = 0.45 + 0.55 * Math.pow(Math.abs(Math.cos(a5 * 2.5)), 6); return edge(d / r); }); break;
    case 'ring': each((_u, _v, d) => Math.max(0, 1 - Math.abs(d - 0.75) / (0.1 + (1 - hard) * 0.15))); break;
    case 'stipple': for (let i = 0; i < 70; i++) { const ang = R() * Math.PI * 2, rr = Math.sqrt(R()) * c * 0.9; dot(c + Math.cos(ang) * rr, c + Math.sin(ang) * rr, 1.6 + R() * 1.8, 1, 0.5); } break;
    case 'cloud': each((u, v, d) => edge(Math.min(1, d * 1.05)) * fbm((u + 1) / 2, (v + 1) / 2, 4, 5, seed) * 1.6 - 0.1); break;
    case 'crack': { let x = c, y = c; for (let s = 0; s < 3; s++) { let ang = R() * Math.PI * 2; x = c; y = c; for (let i = 0; i < 70; i++) { const nx = x + Math.cos(ang) * 1.2, ny = y + Math.sin(ang) * 1.2; lineTo(x, y, nx, ny, 0.9 * (1 - i / 80) + 0.3); x = nx; y = ny; ang += (R() - 0.5) * 0.7; if (R() < 0.04) { let bx = x, by = y, ba = ang + (R() - 0.5) * 2; for (let j = 0; j < 20; j++) { const qx = bx + Math.cos(ba) * 1.2, qy = by + Math.sin(ba) * 1.2; lineTo(bx, by, qx, qy, 0.5); bx = qx; by = qy; ba += (R() - 0.5) * 0.6; } } } } break; }
    case 'rock': each((u, v, d) => { const [f1, f2] = worley((u + 1) / 2, (v + 1) / 2, 5, seed); return edge(d) * Math.min(1, (f2 - f1) * 5); }); break;
    case 'drip': { dot(c, n * 0.25, n * 0.2, 1, 0.7); for (let i = 0; i < 5; i++) { const x = c + (R() - 0.5) * n * 0.35, L = n * (0.3 + R() * 0.45); lineTo(x, n * 0.3, x, n * 0.3 + L, 2.5 + R() * 3); dot(x, n * 0.3 + L, 4 + R() * 3); } break; }
    case 'flake': for (let i = 0; i < 18; i++) { const x = R() * n, y = R() * n, s = 3 + R() * 9, ang = R() * Math.PI;
      for (let k = 0; k < 4; k++) { const a2 = ang + k * Math.PI / 2 + (R() - 0.5) * 0.6; lineTo(x, y, x + Math.cos(a2) * s, y + Math.sin(a2) * s, 1.4, 0.8); } } break;
    case 'speckle': for (let i = 0; i < 160; i++) { const x = R() * n, y = R() * n; if (Math.hypot(x - c, y - c) < c) dot(x, y, 0.8 + R() * 1.2, 0.5 + R() * 0.5, 0.2); } break;
    case 'blot': each((u, v, d) => { const a5 = Math.atan2(v, u), wob = 0.75 + 0.18 * Math.sin(a5 * 5 + seed) + 0.1 * Math.sin(a5 * 11 + seed * 2); return edge(d / wob); }); break;
    case 'rake': for (let i = 0; i < 7; i++) { const y = n * 0.15 + i * n * 0.7 / 6; lineTo(n * 0.1, y, n * 0.9, y, 2.4, 1); } break;
    case 'triangle': each((u, v) => { const e = Math.max(-v * 0.95 - 0.4, (v * 0.5 + Math.abs(u) * 0.866) * 1.1 - 0.2); return edge(Math.max(0, (e + 0.4) / 0.95)); }); break;
    case 'diamond': each((u, v) => edge(Math.abs(u) + Math.abs(v))); break;
    case 'cross': each((u, v) => (Math.min(Math.abs(u), Math.abs(v)) < 0.18 ? edge(Math.max(Math.abs(u), Math.abs(v))) : 0)); break;
    case 'line': each((u, v) => (Math.abs(v) < 0.12 ? edge(Math.abs(u)) : 0)); break;
    case 'image': { const src = image ? userTips.get(image) : undefined; if (src) a.set(src); else each((_u, _v, d) => edge(d)); break; }
  }
  t = { n, a }; cache.set(key, t); return t;
}

/** Sample a tip at (u, v) in -1..1 (bilinear). */
export function sampleTip(t: Tip, u: number, v: number) {
  const n = t.n, x = (u + 1) / 2 * n - 0.5, y = (v + 1) / 2 * n - 0.5;
  if (x < -1 || y < -1 || x > n || y > n) return 0;
  const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
  const g = (i: number, j: number) => (i < 0 || j < 0 || i >= n || j >= n ? 0 : t.a[j * n + i]);
  return (g(x0, y0) * (1 - fx) + g(x0 + 1, y0) * fx) * (1 - fy) + (g(x0, y0 + 1) * (1 - fx) + g(x0 + 1, y0 + 1) * fx) * fy;
}

// ---------- grains: tiling 256 x 256 patterns the dab paints through ----------
export const GRAIN = 256;
export type GrainKind = 'none' | 'paper' | 'canvas' | 'rough' | 'noise' | 'fbm' | 'cells' | 'stone' | 'wood' | 'fabric' | 'concrete' | 'plaster'
  | 'brick' | 'halftone' | 'lines' | 'crosshatch' | 'bayer' | 'scales' | 'bark' | 'rust';
export const GRAIN_KINDS: [GrainKind, string][] = [
  ['none', 'None'], ['paper', 'Paper'], ['canvas', 'Canvas weave'], ['rough', 'Rough'], ['noise', 'Fine noise'], ['fbm', 'Clouds'],
  ['cells', 'Cells'], ['stone', 'Stone'], ['wood', 'Wood grain'], ['fabric', 'Fabric'], ['concrete', 'Concrete'], ['plaster', 'Plaster'],
  ['brick', 'Brick'], ['halftone', 'Halftone dots'], ['lines', 'Lines'], ['crosshatch', 'Cross-hatch'], ['bayer', 'Dither'],
  ['scales', 'Scales'], ['bark', 'Bark'], ['rust', 'Rust pits'],
];
const grains = new Map<string, Float32Array>();
export function grainOf(kind: GrainKind, seed = 1): Float32Array | null {
  if (kind === 'none') return null;
  const key = kind + '|' + seed; let g = grains.get(key); if (g) return g;
  const n = GRAIN; g = new Float32Array(n * n); const R = rng(seed + 5);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const u = x / n, v = y / n; let val = 0;
    switch (kind) {
      case 'paper': val = 0.55 * fbm(u, v, 16, 4, seed) + 0.45 * fbm(u, v, 64, 2, seed + 3); break;
      case 'canvas': { const wx = Math.sin(u * Math.PI * 64), wy = Math.sin(v * Math.PI * 64); val = 0.5 + 0.25 * (((x >> 2) + (y >> 2)) % 2 ? wx : wy) + 0.15 * (fbm(u, v, 32, 2, seed) - 0.5); break; }
      case 'rough': val = Math.pow(fbm(u, v, 24, 5, seed, 0.65), 1.4) * 1.4; break;
      case 'noise': val = hash(x, y, seed); break;
      case 'fbm': val = fbm(u, v, 4, 6, seed); break;
      case 'cells': { const [f1] = worley(u, v, 12, seed); val = Math.min(1, f1 * 1.6); break; }
      case 'stone': { const [f1, f2] = worley(u, v, 6, seed); val = Math.min(1, (f2 - f1) * 3) * 0.7 + 0.3 * fbm(u, v, 16, 4, seed); break; }
      case 'wood': { const r = (v * 10 + fbm(u, v, 3, 4, seed) * 2.5); val = 0.5 + 0.5 * Math.sin(r * Math.PI * 2) * (0.6 + 0.4 * fbm(u * 1, v, 32, 2, seed + 1)); break; }
      case 'fabric': val = 0.5 + 0.25 * Math.sin(u * Math.PI * 128) * Math.sign(Math.sin(v * Math.PI * 32)) + 0.25 * Math.sin(v * Math.PI * 128) * Math.sign(Math.sin(u * Math.PI * 32)); break;
      case 'concrete': val = 0.6 * fbm(u, v, 8, 6, seed) + (hash(x, y, seed) > 0.985 ? -0.5 : 0) + 0.2; break;
      case 'plaster': val = fbm(u, v, 12, 5, seed, 0.6, true); break;
      case 'brick': { const row = Math.floor(v * 8), off = row % 2 ? 0.0625 : 0, bx = ((u + off) * 4) % 1, by = (v * 8) % 1; val = bx < 0.05 || by < 0.1 ? 0.1 : 0.7 + 0.3 * fbm(u, v, 16, 3, seed); break; }
      case 'halftone': { const cx = (x % 8) - 3.5, cy = (y % 8) - 3.5; val = Math.hypot(cx, cy) < 3 ? 1 : 0; break; }
      case 'lines': val = (y % 4) < 2 ? 1 : 0; break;
      case 'crosshatch': val = ((x + y) % 6 < 2 || ((x - y + 600) % 6) < 2) ? 1 : 0; break;
      case 'bayer': { const b = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5]; val = (b[(y & 3) * 4 + (x & 3)] + 0.5) / 16; break; }
      case 'scales': { const sy = v * 12, row = Math.floor(sy), sx = u * 12 + (row % 2) * 0.5, cx = sx - Math.floor(sx) - 0.5, cy = sy - row; val = Math.min(1, Math.hypot(cx, cy) * 1.6); break; }
      case 'bark': val = Math.pow(fbm(u * 1, v, 6, 5, seed, 0.55, true), 0.8) * (0.7 + 0.3 * Math.sin(u * Math.PI * 24 + fbm(u, v, 4, 3, seed) * 6)); break;
      case 'rust': { const [f1] = worley(u, v, 20, seed, 1); val = 0.5 * fbm(u, v, 10, 5, seed) + (f1 < 0.18 ? 0 : 0.5); break; }
    }
    g[y * n + x] = Math.min(1, Math.max(0, val));
  }
  void R; grains.set(key, g); return g;
}
export const grainAt = (g: Float32Array, x: number, y: number, scale: number) => {
  const n = GRAIN, gx = Math.floor(x / scale), gy = Math.floor(y / scale);
  return g[(((gy % n) + n) % n) * n + (((gx % n) + n) % n)];
};
