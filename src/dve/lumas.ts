// DVE luma wipes (3 Dec 2026, stage 4): a wipe drawn from one grey picture. Dark parts switch to picture B first,
// light parts last; the mixer's soft edge, border, position, replicate and angle modifiers all still apply.
// Two kinds:
//  - built-in MODERN EXTRAS, generated here by code (our own maths: clouds, cells, spirals ...), so nothing is
//    downloaded and the library stays legal. Not period: a 1985-95 mixer made its wipes from a pattern generator.
//  - your own: any grey picture you open (a downloaded luma pack, a Photoshop gradient) or draw in the tab, kept
//    inside the effect itself (`WipeSettings.lumaPic`), so it works in previews, EDIT and exports with no files.
import type { WipeSettings } from './types';

type G = (x: number, y: number) => number;
const LW = 256, LH = 192;                       // built-ins are worked out on this grid, then read smoothly
const TAU = 2 * Math.PI;
const frac = (v: number) => v - Math.floor(v);
function hash2(x: number, y: number, s = 0) { let h = (x * 374761393 + y * 668265263 + s * 2147483647) | 0; h = (h ^ (h >>> 13)) * 1274126177; h ^= h >>> 16; return ((h >>> 0) % 1000003) / 1000003; }
function vnoise(x: number, y: number, s: number) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash2(xi, yi, s), b = hash2(xi + 1, yi, s), c = hash2(xi, yi + 1, s), d = hash2(xi + 1, yi + 1, s);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function fbm(x: number, y: number, oct: number, s: number) { let t = 0, a = 0.5, f = 1, n = 0; for (let i = 0; i < oct; i++) { t += a * vnoise(x * f, y * f, s + i); n += a; a *= 0.5; f *= 2; } return t / n; }
function cells(x: number, y: number, s: number): [number, number] { // distance to nearest and second nearest point
  const xi = Math.floor(x), yi = Math.floor(y); let d1 = 9, d2 = 9;
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
    const px = xi + i + hash2(xi + i, yi + j, s), py = yi + j + hash2(xi + i, yi + j, s + 7);
    const d = Math.hypot(x - px, y - py); if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d;
  }
  return [d1, d2];
}
const A = 4 / 3; // picture aspect: shapes below use (x * A, y) so circles stay round

/** The built-in luma wipes: name, what it looks like, and the shape (x, y over the 4:3 picture, 0..1, any range). */
export const LUMAS: { id: string; name: string; about: string; f: G }[] = [
  { id: 'clouds', name: 'Clouds', about: 'Soft clouds burn through to the new picture.', f: (x, y) => fbm(x * A * 4, y * 4, 5, 1) },
  { id: 'fine-noise', name: 'Sparkle dissolve', about: 'The new picture comes through grain by grain.', f: (x, y) => hash2(Math.floor(x * 360), Math.floor(y * 288), 3) },
  { id: 'blocks', name: 'Random blocks', about: 'Squares turn over one at a time, in no order.', f: (x, y) => hash2(Math.floor(x * 16), Math.floor(y * 12), 5) },
  { id: 'cells', name: 'Cells', about: 'Bubbles of the new picture grow and join up.', f: (x, y) => cells(x * A * 6, y * 6, 9)[0] },
  { id: 'cracks', name: 'Cracks', about: 'The old picture cracks apart along crazed lines.', f: (x, y) => { const [d1, d2] = cells(x * A * 5, y * 5, 11); return 1 - (d2 - d1); } },
  { id: 'spiral', name: 'Spiral', about: 'One arm sweeps round and outwards.', f: (x, y) => { const p = (x - 0.5) * A, q = y - 0.5; return frac(Math.atan2(q, p) / TAU + Math.hypot(p, q) * 1.6); } },
  { id: 'spiral-3', name: 'Three-arm spiral', about: 'Three arms sweep round from the middle.', f: (x, y) => { const p = (x - 0.5) * A, q = y - 0.5; return frac((Math.atan2(q, p) / TAU) * 3 + Math.hypot(p, q) * 3); } },
  { id: 'sunburst', name: 'Sunburst', about: 'Rays from the middle, each opening in turn.', f: (x, y) => { const p = (x - 0.5) * A, q = y - 0.5; return frac((Math.atan2(q, p) / TAU) * 12) * 0.7 + Math.hypot(p, q) * 0.3; } },
  { id: 'rings', name: 'Ripple rings', about: 'Rings open out from the middle, every other one first.', f: (x, y) => { const r = Math.hypot((x - 0.5) * A, y - 0.5) * 8; return (Math.floor(r) % 2 ? 0.5 : 0) + frac(r) * 0.5; } },
  { id: 'hexes', name: 'Honeycomb', about: 'Hexagons pop in from the middle outwards.', f: (x, y) => {
    const s = 9, px = x * A * s, py = y * s, q = (2 / 3) * px, r = (-1 / 3) * px + (Math.sqrt(3) / 3) * py;
    let rx = Math.round(q), ry = Math.round(r), rz = Math.round(-q - r); const dx = Math.abs(rx - q), dy = Math.abs(ry - r), dz = Math.abs(rz + q + r);
    if (dx > dy && dx > dz) rx = -ry - rz; else if (dy > dz) ry = -rx - rz;
    const cx = 1.5 * rx / s / A, cy = (Math.sqrt(3) * (ry + rx / 2)) / s;
    return Math.min(1, Math.hypot((cx - 0.5) * A, cy - 0.5) * 1.3) * 0.85 + hash2(rx, ry, 13) * 0.15; } },
  { id: 'bricks', name: 'Brick wall', about: 'Bricks drop in row by row, a little out of order.', f: (x, y) => { const row = Math.floor(y * 10), col = Math.floor(x * 6 + (row % 2) * 0.5); return (row / 10) * 0.8 + hash2(col, row, 17) * 0.2; } },
  { id: 'blinds-diag', name: 'Diagonal blinds', about: 'Thin slats open across the picture at an angle.', f: (x, y) => frac((x * A + y) * 6) * 0.6 + ((x * A + y) / (A + 1)) * 0.4 },
  { id: 'waves', name: 'Wavy curtain', about: 'A wavy edge sweeps across like a curtain.', f: (x, y) => Math.min(1, Math.max(0, x + 0.06 * Math.sin(y * TAU * 3) + 0.03 * Math.sin(y * TAU * 7))) },
  { id: 'drips', name: 'Melt', about: 'The old picture melts down the screen in drips.', f: (x, y) => Math.min(1, y * 0.75 + fbm(x * 18, 0.5, 3, 21) * 0.25) },
  { id: 'ink', name: 'Ink in water', about: 'Ink blooms spread and swallow the picture.', f: (x, y) => { const r = Math.hypot((x - 0.5) * A, y - 0.5); return Math.min(1, r * 0.9 + fbm(x * A * 3, y * 3, 5, 23) * 0.5); } },
  { id: 'plasma', name: 'Plasma', about: 'Rippling blobs, like a demo-scene plasma.', f: (x, y) => 0.5 + 0.25 * Math.sin(x * A * 9) + 0.25 * Math.sin((x * A + y) * 7 + Math.sin(y * 5) * 2) },
  { id: 'diamonds', name: 'Diamond grid', about: 'A grid of diamonds grows until they meet.', f: (x, y) => (Math.abs(frac(x * A * 6) - 0.5) + Math.abs(frac(y * 6) - 0.5)) },
  { id: 'dots', name: 'Polka dots', about: 'Round dots grow until they cover the picture.', f: (x, y) => Math.hypot(frac(x * A * 7) - 0.5, frac(y * 7) - 0.5) / 0.7072 },
  { id: 'heart', name: 'Heart', about: 'A heart opens from the middle.', f: (x, y) => { const p = (x - 0.5) * A * 1.25, q = (0.52 - y) * 1.25; const a = p * p + q * q - 0.1; return Math.min(1, Math.max(0, Math.cbrt(a * a * a - p * p * q * q * q) * 2 + 0.3)); } },
  { id: 'scanlines', name: 'Scan lines', about: 'Lines switch over in a scattered order, like a bad signal.', f: (x, y) => hash2(0, Math.floor(y * 96), 29) * 0.85 + x * 0.15 },
  { id: 'swirl', name: 'Swirl', about: 'A soft swirl pulls the new picture in.', f: (x, y) => { const p = (x - 0.5) * A, q = y - 0.5, r = Math.hypot(p, q); return Math.min(1, r * 1.2 + 0.15 * Math.sin(Math.atan2(q, p) * 2 + r * 12)); } },
  { id: 'shards', name: 'Shards', about: 'Angular shards fall away at random.', f: (x, y) => { const s = 5, px = x * A * s, py = y * s; const xi = Math.floor(px + py * 0.5), yi = Math.floor(py - px * 0.3); return hash2(xi, yi, 31); } },
];

/** a grey picture (0 = dark, 1 = light) on a small grid, read with a smooth (bilinear) look-up */
function sampler(w: number, h: number, d: Float32Array): G {
  return (x, y) => {
    const fx = Math.min(w - 1, Math.max(0, x * w - 0.5)), fy = Math.min(h - 1, Math.max(0, y * h - 0.5));
    const x0 = Math.floor(fx), y0 = Math.floor(fy), x1 = Math.min(w - 1, x0 + 1), y1 = Math.min(h - 1, y0 + 1), u = fx - x0, v = fy - y0;
    const a = d[y0 * w + x0], b = d[y0 * w + x1], c = d[y1 * w + x0], e = d[y1 * w + x1];
    return a + (b - a) * u + (c - a) * v + (a - b - c + e) * u * v;
  };
}
/** stretch a map so its darkest point is 0 and its lightest 1 (so the wipe uses its whole length) */
function normalise(d: Float32Array) { let lo = Infinity, hi = -Infinity; for (const v of d) { if (v < lo) lo = v; if (v > hi) hi = v; } const s = hi > lo ? 1 / (hi - lo) : 1; for (let i = 0; i < d.length; i++) d[i] = (d[i] - lo) * s; return d; }

const built = new Map<string, G>();
function builtIn(id: string): G | null {
  const have = built.get(id); if (have) return have;
  const L = LUMAS.find((l) => l.id === id); if (!L) return null;
  const hard = id === 'fine-noise' || id === 'blocks' || id === 'scanlines' || id === 'shards';
  const d = new Float32Array(hard ? 0 : LW * LH);
  if (!hard) for (let y = 0; y < LH; y++) for (let x = 0; x < LW; x++) d[y * LW + x] = L.f((x + 0.5) / LW, (y + 0.5) / LH);
  // (the sparkle, block, scan-line and shard dissolves keep their hard edges: read straight, not smoothed)
  const g = hard ? L.f : sampler(LW, LH, normalise(d));
  built.set(id, g); return g;
}

const fromPics = new Map<string, G>();
/** Your own luma picture, carried in the effect as base64 8-bit grey. */
function own(p: NonNullable<WipeSettings['lumaPic']>): G {
  const k = `${p.w}x${p.h}:${p.data.length}:${p.data.slice(0, 64)}:${p.data.slice(-64)}`;
  const have = fromPics.get(k); if (have) return have;
  const bin = atob(p.data), d = new Float32Array(p.w * p.h);
  for (let i = 0; i < d.length; i++) d[i] = bin.charCodeAt(i) / 255;
  const g = sampler(p.w, p.h, d);
  if (fromPics.size > 16) fromPics.clear();
  fromPics.set(k, g); return g;
}

/** The luma shape for a wipe, or null when it is an ordinary pattern wipe. */
export function lumaShape(w: WipeSettings): G | null {
  if (w.lumaPic) return own(w.lumaPic);
  if (w.luma) return builtIn(w.luma);
  return null;
}

/** Turn 8-bit grey values into the form an effect carries. */
export function packLuma(w: number, h: number, grey: Uint8Array): NonNullable<WipeSettings['lumaPic']> {
  let s = ''; for (let i = 0; i < grey.length; i += 0x8000) s += String.fromCharCode(...grey.subarray(i, i + 0x8000));
  return { w, h, data: btoa(s) };
}
