// TEXTURE tab: effects and generators. Each one works on a whole layer (or the part inside the chosen islands),
// on every map you have ticked. "Tiles" (on by default) makes blurs and distortions wrap round the edges, so a
// tiling texture stays seamless. Generators make tiling patterns from nothing, coloured between your two colours.
import { lum, adjustRgb, rgb2hsl, hsl2rgb } from './composite';
import { fbm, worley, hash, gnoise, rng, bayerAt } from './noise';
import { AdjustKind } from './set';

export interface Param { k: string; label: string; min: number; max: number; step: number; def: number; help?: string }
export interface FCtx { fg: number[]; bg: number[]; wrap: boolean; seed: number }
export interface Filter {
  id: string; name: string; cat: string; help: string; params: Param[];
  gen?: boolean;                    // makes a new picture (ignores what was there)
  colourOnly?: boolean;
  run: (src: Float32Array, w: number, h: number, c: number, p: Record<string, number>, x: FCtx) => Float32Array;
}
export const P = (k: string, label: string, min: number, max: number, step: number, def: number, help?: string): Param => ({ k, label, min, max, step, def, help });
const mod = (v: number, n: number) => ((v % n) + n) % n;
const at = (w: number, h: number, wrap: boolean) => wrap ? (x: number, y: number) => mod(y, h) * w + mod(x, w) : (x: number, y: number) => Math.min(h - 1, Math.max(0, y)) * w + Math.min(w - 1, Math.max(0, x));

/** Box blur along one axis (wrap or clamp), radius r (fractional allowed). */
function boxPass(s: Float32Array, w: number, h: number, c: number, r: number, horiz: boolean, wrap: boolean) {
  const o = new Float32Array(s.length), ri = Math.floor(r), fr = r - ri, n = horiz ? w : h, m = horiz ? h : w, norm = 1 / (2 * r + 1);
  const idx = (i: number, j: number) => horiz ? (j * w + i) : (i * w + j);
  const g = wrap ? (i: number) => mod(i, n) : (i: number) => Math.min(n - 1, Math.max(0, i));
  for (let j = 0; j < m; j++) for (let k = 0; k < c; k++) {
    let acc = 0;
    for (let i = -ri; i <= ri; i++) acc += s[idx(g(i), j) * c + k];
    for (let i = 0; i < n; i++) {
      const edge = fr ? (s[idx(g(i - ri - 1), j) * c + k] + s[idx(g(i + ri + 1), j) * c + k]) * fr : 0;
      o[idx(i, j) * c + k] = (acc + edge) * norm;
      acc += s[idx(g(i + ri + 1), j) * c + k] - s[idx(g(i - ri), j) * c + k];
    }
  }
  return o;
}
/** Gaussian-looking blur (three box passes). */
export function blur(s: Float32Array, w: number, h: number, c: number, radius: number, wrap: boolean) {
  if (radius <= 0) return s.slice();
  const r = Math.sqrt((12 * radius * radius / 3 + 1)) / 2 - 0.5;
  let o = s;
  for (let i = 0; i < 3; i++) { o = boxPass(o, w, h, c, r, true, wrap); o = boxPass(o, w, h, c, r, false, wrap); }
  return o;
}
const each = (s: Float32Array, c: number, f: (px: number[], i: number) => void) => {
  const o = s.slice(), px = [0, 0, 0, 0];
  for (let i = 0; i < s.length / c; i++) {
    if (c === 2) { px[0] = px[1] = px[2] = s[i * 2]; px[3] = s[i * 2 + 1]; } else for (let k = 0; k < 4; k++) px[k] = s[i * 4 + k];
    f(px, i);
    if (c === 2) o[i * 2] = Math.min(1, Math.max(0, (px[0] + px[1] + px[2]) / 3));
    else for (let k = 0; k < 3; k++) o[i * 4 + k] = Math.min(1, Math.max(0, px[k]));
  }
  return o;
};
/** keep alpha from the source */
const keepA = (o: Float32Array, s: Float32Array, c: number) => { for (let i = c - 1; i < o.length; i += c) o[i] = s[i]; return o; };
const sample = (s: Float32Array, w: number, h: number, c: number, x: number, y: number, k: number, wrap: boolean) => {
  const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0, A = at(w, h, wrap);
  return (s[A(x0, y0) * c + k] * (1 - fx) + s[A(x0 + 1, y0) * c + k] * fx) * (1 - fy) + (s[A(x0, y0 + 1) * c + k] * (1 - fx) + s[A(x0 + 1, y0 + 1) * c + k] * fx) * fy;
};
const warp = (s: Float32Array, w: number, h: number, c: number, wrap: boolean, f: (x: number, y: number) => [number, number]) => {
  const o = new Float32Array(s.length);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const [sx, sy] = f(x, y); for (let k = 0; k < c; k++) o[(y * w + x) * c + k] = sample(s, w, h, c, sx, sy, k, wrap); }
  return o;
};
/** Paint a greyscale pattern (0..1 per pixel) between the two colours. */
const colourise = (g: Float32Array, c: number, x: FCtx) => {
  const o = new Float32Array(g.length * c);
  for (let i = 0; i < g.length; i++) {
    const v = Math.min(1, Math.max(0, g[i]));
    if (c === 2) { o[i * 2] = v; o[i * 2 + 1] = 1; }
    else { for (let k = 0; k < 3; k++) o[i * c + k] = x.bg[k] + (x.fg[k] - x.bg[k]) * v; o[i * c + 3] = 1; }
  }
  return o;
};
const gen = (w: number, h: number, f: (u: number, v: number, x: number, y: number) => number) => {
  const g = new Float32Array(w * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) g[y * w + x] = f(x / w, y / h, x, y); return g;
};
const adj = (kind: AdjustKind, p: Record<string, number>, colours?: string[]) => (s: Float32Array, _w: number, _h: number, c: number) =>
  keepA(each(s, c, (px) => adjustRgb({ kind, p, colours }, px)), s, c);

export const FILTERS: Filter[] = [
  // ---------- adjust ----------
  { id: 'levels', name: 'Levels', cat: 'Adjust', help: 'Black point, white point and midtones.', params: [P('inLo', 'Input black', 0, 1, 0.01, 0), P('inHi', 'Input white', 0, 1, 0.01, 1), P('gamma', 'Midtones', 0.1, 4, 0.01, 1), P('outLo', 'Output black', 0, 1, 0.01, 0), P('outHi', 'Output white', 0, 1, 0.01, 1)],
    run: (s, w, h, c, p) => adj('levels', p)(s, w, h, c) },
  { id: 'hsl', name: 'Hue / saturation / lightness', cat: 'Adjust', help: 'Turn the colours round the wheel, more or less colourful, lighter or darker.', params: [P('hue', 'Hue', -180, 180, 1, 0), P('sat', 'Saturation', -1, 1, 0.01, 0), P('light', 'Lightness', -1, 1, 0.01, 0)],
    run: (s, w, h, c, p) => adj('hsl', p)(s, w, h, c) },
  { id: 'brightness', name: 'Brightness / contrast', cat: 'Adjust', help: '', params: [P('bright', 'Brightness', -1, 1, 0.01, 0), P('contrast', 'Contrast', -1, 2, 0.01, 0)], run: (s, w, h, c, p) => adj('brightness', p)(s, w, h, c) },
  { id: 'curves', name: 'Curves', cat: 'Adjust', help: 'A smooth tone curve through quarter, half and three-quarter points.', params: [P('q1', 'Shadows (25 %)', 0, 1, 0.01, 0.25), P('q2', 'Middle (50 %)', 0, 1, 0.01, 0.5), P('q3', 'Highlights (75 %)', 0, 1, 0.01, 0.75)], run: (s, w, h, c, p) => adj('curves', p)(s, w, h, c) },
  { id: 'balance', name: 'Colour balance', cat: 'Adjust', colourOnly: true, help: 'Push shadows, midtones and highlights towards red, green or blue.', params: [P('sr', 'Shadows red', -0.5, 0.5, 0.01, 0), P('sg', 'Shadows green', -0.5, 0.5, 0.01, 0), P('sb', 'Shadows blue', -0.5, 0.5, 0.01, 0), P('mr', 'Mids red', -0.5, 0.5, 0.01, 0), P('mg', 'Mids green', -0.5, 0.5, 0.01, 0), P('mb', 'Mids blue', -0.5, 0.5, 0.01, 0), P('hr', 'Highs red', -0.5, 0.5, 0.01, 0), P('hg', 'Highs green', -0.5, 0.5, 0.01, 0), P('hb', 'Highs blue', -0.5, 0.5, 0.01, 0)], run: (s, w, h, c, p) => adj('balance', p)(s, w, h, c) },
  { id: 'exposure', name: 'Exposure', cat: 'Adjust', help: 'Stops of light, like a camera.', params: [P('stops', 'Stops', -4, 4, 0.05, 0)], run: (s, w, h, c, p) => adj('exposure', p)(s, w, h, c) },
  { id: 'vibrance', name: 'Vibrance', cat: 'Adjust', colourOnly: true, help: 'More colour in the dull colours, leaves strong ones alone.', params: [P('amount', 'Amount', -1, 1, 0.01, 0.3)], run: (s, w, h, c, p) => adj('vibrance', p)(s, w, h, c) },
  { id: 'invert', name: 'Invert', cat: 'Adjust', help: 'Negative.', params: [], run: (s, w, h, c) => adj('invert', {})(s, w, h, c) },
  { id: 'desaturate', name: 'Desaturate', cat: 'Adjust', colourOnly: true, help: 'Grey, by brightness.', params: [], run: (s, w, h, c) => adj('desaturate', {})(s, w, h, c) },
  { id: 'threshold', name: 'Threshold', cat: 'Adjust', help: 'Black and white only.', params: [P('level', 'Level', 0, 1, 0.01, 0.5)], run: (s, w, h, c, p) => adj('threshold', p)(s, w, h, c) },
  { id: 'posterise', name: 'Posterise', cat: 'Adjust', help: 'A few levels per channel.', params: [P('levels', 'Levels', 2, 32, 1, 4)], run: (s, w, h, c, p) => adj('posterise', p)(s, w, h, c) },
  { id: 'gradmap', name: 'Gradient map (your two colours)', cat: 'Adjust', colourOnly: true, help: 'Dark parts take the background colour, light parts the paint colour.', params: [],
    run: (s, _w, _h, c, _p, x) => keepA(each(s, c, (px) => { const l = lum(px[0], px[1], px[2]); for (let k = 0; k < 3; k++) px[k] = x.bg[k] + (x.fg[k] - x.bg[k]) * l; }), s, c) },
  { id: 'solarise', name: 'Solarise', cat: 'Adjust', help: 'Bright tones turn back on themselves.', params: [], run: (s, _w, _h, c) => keepA(each(s, c, (px) => { for (let k = 0; k < 3; k++) if (px[k] > 0.5) px[k] = 1 - px[k]; }), s, c) },
  { id: 'autolevels', name: 'Auto levels', cat: 'Adjust', help: 'Stretch the darkest and lightest tones to black and white (0.5 % clipped).', params: [],
    run: (s, w, h, c) => { const ls: number[] = []; for (let i = 0; i < s.length; i += c) ls.push(c === 2 ? s[i] : lum(s[i], s[i + 1], s[i + 2])); ls.sort((a, b) => a - b);
      const lo = ls[Math.floor(ls.length * 0.005)] ?? 0, hi = ls[Math.floor(ls.length * 0.995)] ?? 1; return adj('levels', { inLo: lo, inHi: Math.max(lo + 0.01, hi) })(s, w, h, c); } },
  { id: 'equalise', name: 'Even out lighting', cat: 'Adjust', help: 'Takes out big soft light and shadow (a photo shot in uneven light), keeps the detail. The "delight" step.', params: [P('radius', 'Size of the light (px)', 4, 256, 1, 64), P('amount', 'Amount', 0, 1, 0.01, 1)],
    run: (s, w, h, c, p, x) => { const b = blur(s, w, h, c, p.radius, x.wrap); const o = s.slice(); let mean = [0, 0, 0]; const n = s.length / c;
      for (let i = 0; i < n; i++) for (let k = 0; k < Math.min(3, c - 1 || 1); k++) mean[k] += s[i * c + k] / n;
      for (let i = 0; i < n; i++) for (let k = 0; k < (c === 2 ? 1 : 3); k++) { const v = s[i * c + k] / Math.max(0.02, b[i * c + k]) * mean[k]; o[i * c + k] = Math.min(1, Math.max(0, s[i * c + k] + (v - s[i * c + k]) * p.amount)); }
      return o; } },
  // ---------- blur and sharpen ----------
  { id: 'gauss', name: 'Blur', cat: 'Blur and sharpen', help: 'Soft (Gaussian) blur.', params: [P('radius', 'Radius (px)', 0.5, 64, 0.5, 2)], run: (s, w, h, c, p, x) => blur(s, w, h, c, p.radius, x.wrap) },
  { id: 'box', name: 'Box blur', cat: 'Blur and sharpen', help: '', params: [P('radius', 'Radius (px)', 1, 64, 1, 2)], run: (s, w, h, c, p, x) => boxPass(boxPass(s, w, h, c, p.radius, true, x.wrap), w, h, c, p.radius, false, x.wrap) },
  { id: 'motion', name: 'Motion blur', cat: 'Blur and sharpen', help: 'Streaks in one direction (rain, brushed metal, wood).', params: [P('angle', 'Angle', 0, 180, 1, 0), P('length', 'Length (px)', 1, 128, 1, 12)],
    run: (s, w, h, c, p, x) => { const o = new Float32Array(s.length), a = p.angle * Math.PI / 180, dx = Math.cos(a), dy = Math.sin(a), n = Math.max(1, Math.round(p.length));
      for (let y = 0; y < h; y++) for (let xx = 0; xx < w; xx++) for (let k = 0; k < c; k++) { let acc = 0; for (let i = 0; i < n; i++) { const t = i - (n - 1) / 2; acc += sample(s, w, h, c, xx + dx * t, y + dy * t, k, x.wrap); } o[(y * w + xx) * c + k] = acc / n; }
      return o; } },
  { id: 'surface', name: 'Surface blur (keeps edges)', cat: 'Blur and sharpen', help: 'Smooths flat areas but keeps edges sharp.', params: [P('radius', 'Radius (px)', 1, 12, 1, 4), P('edge', 'Edge strength', 0.01, 0.5, 0.01, 0.1)],
    run: (s, w, h, c, p, x) => { const o = s.slice(), A = at(w, h, x.wrap), r = p.radius;
      for (let y = 0; y < h; y++) for (let xx = 0; xx < w; xx++) { const i = y * w + xx; for (let k = 0; k < (c === 2 ? 1 : 3); k++) { let acc = 0, ws = 0; const me = s[i * c + k];
        for (let j = -r; j <= r; j++) for (let q = -r; q <= r; q++) { const v = s[A(xx + q, y + j) * c + k], wt = Math.max(0, 1 - Math.abs(v - me) / p.edge); acc += v * wt; ws += wt; }
        o[i * c + k] = acc / ws; } }
      return o; } },
  { id: 'unsharp', name: 'Sharpen (unsharp mask)', cat: 'Blur and sharpen', help: '', params: [P('radius', 'Radius (px)', 0.5, 16, 0.5, 1.5), P('amount', 'Amount', 0, 3, 0.05, 0.8)],
    run: (s, w, h, c, p, x) => { const b = blur(s, w, h, c, p.radius, x.wrap), o = s.slice(); for (let i = 0; i < s.length; i++) if ((i % c) !== c - 1) o[i] = Math.min(1, Math.max(0, s[i] + (s[i] - b[i]) * p.amount)); return o; } },
  { id: 'highpass', name: 'High pass', cat: 'Blur and sharpen', help: 'Keeps only the detail (grey elsewhere). Lay it on Overlay to sharpen, or use it to make height from a photo.', params: [P('radius', 'Radius (px)', 1, 128, 1, 8)],
    run: (s, w, h, c, p, x) => { const b = blur(s, w, h, c, p.radius, x.wrap), o = s.slice(); for (let i = 0; i < s.length; i++) if ((i % c) !== c - 1) o[i] = Math.min(1, Math.max(0, s[i] - b[i] + 0.5)); return o; } },
  { id: 'median', name: 'Reduce noise (median)', cat: 'Blur and sharpen', help: 'Removes specks, keeps edges.', params: [P('radius', 'Radius (px)', 1, 4, 1, 1)],
    run: (s, w, h, c, p, x) => { const o = s.slice(), A = at(w, h, x.wrap), r = p.radius, buf: number[] = [];
      for (let y = 0; y < h; y++) for (let xx = 0; xx < w; xx++) for (let k = 0; k < c; k++) { buf.length = 0; for (let j = -r; j <= r; j++) for (let q = -r; q <= r; q++) buf.push(s[A(xx + q, y + j) * c + k]); buf.sort((a, b) => a - b); o[(y * w + xx) * c + k] = buf[buf.length >> 1]; }
      return o; } },
  // ---------- noise and grit ----------
  { id: 'addnoise', name: 'Add noise', cat: 'Noise', help: '', params: [P('amount', 'Amount', 0, 1, 0.01, 0.1), P('mono', 'Grey only (1 = yes)', 0, 1, 1, 1)],
    run: (s, w, _h, c, p, x) => keepA(each(s, c, (px, i) => { const g = (hash(i % w, Math.floor(i / w), x.seed) - 0.5) * p.amount; for (let k = 0; k < 3; k++) px[k] += p.mono ? g : (hash(i % w, Math.floor(i / w), x.seed + k * 31) - 0.5) * p.amount; }), s, c) },
  { id: 'grain', name: 'Film grain', cat: 'Noise', help: 'Soft clumped grain, stronger in the mids.', params: [P('amount', 'Amount', 0, 0.5, 0.01, 0.08), P('size', 'Grain size', 0.5, 4, 0.1, 1.2)],
    run: (s, w, h, c, p, x) => { const g = blur(gen(w, h, (_u, _v, xx, yy) => hash(xx, yy, x.seed) - 0.5), w, h, 1, p.size * 0.5, true); let sd = 0; for (const v of g) sd += v * v; sd = Math.sqrt(sd / g.length) || 1;
      return keepA(each(s, c, (px, i) => { const l = lum(px[0], px[1], px[2]), wgt = 1 - Math.abs(l * 2 - 1) * 0.6; for (let k = 0; k < 3; k++) px[k] += g[i] / sd * p.amount * 0.3 * wgt; }), s, c); } },
  { id: 'dust', name: 'Dust and specks', cat: 'Noise', help: 'Random light and dark specks.', params: [P('density', 'Density', 0, 0.05, 0.001, 0.005), P('contrast', 'Strength', 0, 1, 0.01, 0.6)],
    run: (s, w, _h, c, p, x) => keepA(each(s, c, (px, i) => { const r = hash(i % w, Math.floor(i / w), x.seed + 3); if (r < p.density) { const d = (hash(i, 7, x.seed) > 0.5 ? 1 : -1) * p.contrast; for (let k = 0; k < 3; k++) px[k] += d; } }), s, c) },
  // ---------- stylise ----------
  { id: 'emboss', name: 'Emboss', cat: 'Stylise', help: 'Lit from one side, grey elsewhere.', params: [P('angle', 'Light angle', 0, 360, 1, 135), P('amount', 'Strength', 0.1, 8, 0.1, 2)],
    run: (s, w, h, c, p, x) => { const A = at(w, h, x.wrap), dx = Math.round(Math.cos(p.angle * Math.PI / 180)), dy = Math.round(-Math.sin(p.angle * Math.PI / 180));
      const o = s.slice(); for (let y = 0; y < h; y++) for (let xx = 0; xx < w; xx++) { const i = y * w + xx, a = A(xx + dx, y + dy), b = A(xx - dx, y - dy);
        const la = c === 2 ? s[a * c] : lum(s[a * c], s[a * c + 1], s[a * c + 2]), lb = c === 2 ? s[b * c] : lum(s[b * c], s[b * c + 1], s[b * c + 2]);
        const v = Math.min(1, Math.max(0, 0.5 + (la - lb) * p.amount)); for (let k = 0; k < (c === 2 ? 1 : 3); k++) o[i * c + k] = v; } return o; } },
  { id: 'edges', name: 'Find edges', cat: 'Stylise', help: 'White lines where the picture changes (Sobel).', params: [P('amount', 'Strength', 0.1, 8, 0.1, 2)],
    run: (s, w, h, c, p, x) => { const A = at(w, h, x.wrap), L = (i: number) => c === 2 ? s[i * c] : lum(s[i * c], s[i * c + 1], s[i * c + 2]), o = s.slice();
      for (let y = 0; y < h; y++) for (let xx = 0; xx < w; xx++) { const g = (q: number, j: number) => L(A(xx + q, y + j));
        const gx = -g(-1, -1) - 2 * g(-1, 0) - g(-1, 1) + g(1, -1) + 2 * g(1, 0) + g(1, 1), gy = -g(-1, -1) - 2 * g(0, -1) - g(1, -1) + g(-1, 1) + 2 * g(0, 1) + g(1, 1);
        const v = Math.min(1, Math.hypot(gx, gy) * p.amount / 4); for (let k = 0; k < (c === 2 ? 1 : 3); k++) o[(y * w + xx) * c + k] = v; } return o; } },
  { id: 'pixelate', name: 'Pixelate', cat: 'Stylise', help: 'Big square pixels.', params: [P('size', 'Block (px)', 2, 64, 1, 8)],
    run: (s, w, h, c, p) => { const o = s.slice(), b = p.size; for (let by = 0; by < h; by += b) for (let bx = 0; bx < w; bx += b) { const acc = new Array(c).fill(0); let n = 0;
      for (let y = by; y < Math.min(h, by + b); y++) for (let xx = bx; xx < Math.min(w, bx + b); xx++) { for (let k = 0; k < c; k++) acc[k] += s[(y * w + xx) * c + k]; n++; }
      for (let y = by; y < Math.min(h, by + b); y++) for (let xx = bx; xx < Math.min(w, bx + b); xx++) for (let k = 0; k < c; k++) o[(y * w + xx) * c + k] = acc[k] / n; } return o; } },
  { id: 'kuwahara', name: 'Oil paint', cat: 'Stylise', help: 'Flattens into painterly strokes (Kuwahara).', params: [P('radius', 'Radius (px)', 1, 8, 1, 3)],
    run: (s, w, h, c, p, x) => { const A = at(w, h, x.wrap), r = p.radius, o = s.slice();
      for (let y = 0; y < h; y++) for (let xx = 0; xx < w; xx++) { let best = Infinity, bm: number[] = [];
        for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { const m = new Array(c).fill(0); let v = 0, n = 0;
          for (let j = 0; j <= r; j++) for (let q = 0; q <= r; q++) { const i = A(xx + q * sx, y + j * sy); const l = c === 2 ? s[i * c] : lum(s[i * c], s[i * c + 1], s[i * c + 2]); for (let k = 0; k < c; k++) m[k] += s[i * c + k]; v += l * l; n++; }
          const ml = c === 2 ? m[0] / n : lum(m[0] / n, m[1] / n, m[2] / n), varr = v / n - ml * ml; if (varr < best) { best = varr; bm = m.map((z) => z / n); } }
        for (let k = 0; k < c; k++) o[(y * w + xx) * c + k] = bm[k]; } return o; } },
  { id: 'halftone', name: 'Halftone dots', cat: 'Stylise', help: 'Printed dots.', params: [P('cell', 'Dot spacing (px)', 3, 32, 1, 8)],
    run: (s, w, _h, c, p) => keepA(each(s, c, (px, i) => { const xx = i % w, y = Math.floor(i / w), cs = p.cell, cx = (xx % cs) - cs / 2 + 0.5, cy = (y % cs) - cs / 2 + 0.5;
      const l = lum(px[0], px[1], px[2]), r = Math.sqrt(1 - l) * cs * 0.7, v = Math.hypot(cx, cy) < r ? 0 : 1; for (let k = 0; k < 3; k++) px[k] = v; }), s, c) },
  { id: 'glowedges', name: 'Glowing edges', cat: 'Stylise', help: '', params: [P('radius', 'Glow (px)', 1, 16, 1, 3)],
    run: (s, w, h, c, p, x) => { const e = FILTERS.find((f) => f.id === 'edges')!.run(s, w, h, c, { amount: 3 }, x); const b = blur(e, w, h, c, p.radius, x.wrap); for (let i = 0; i < e.length; i++) if (i % c !== c - 1) e[i] = Math.min(1, e[i] + b[i]); return keepA(e, s, c); } },
  { id: 'scanlines', name: 'Scanlines', cat: 'Stylise', help: 'Dark lines every few rows.', params: [P('every', 'Every (px)', 2, 8, 1, 2), P('dark', 'Darkness', 0, 1, 0.01, 0.4)],
    run: (s, w, _h, c, p) => keepA(each(s, c, (px, i) => { if (Math.floor(i / w) % p.every === 0) for (let k = 0; k < 3; k++) px[k] *= 1 - p.dark; }), s, c) },
  // ---------- distort and tiling ----------
  { id: 'offset', name: 'Offset (half)', cat: 'Tiling', help: 'Slides the picture by half its size so the seams come to the middle, where you can paint them out.', params: [P('dx', 'Across (%)', -100, 100, 1, 50), P('dy', 'Down (%)', -100, 100, 1, 50)],
    run: (s, w, h, c, p) => { const o = new Float32Array(s.length), ox = Math.round(p.dx / 100 * w), oy = Math.round(p.dy / 100 * h);
      for (let y = 0; y < h; y++) for (let xx = 0; xx < w; xx++) { const si = (mod(y - oy, h) * w + mod(xx - ox, w)) * c, d = (y * w + xx) * c; for (let k = 0; k < c; k++) o[d + k] = s[si + k]; } return o; } },
  { id: 'seamless', name: 'Make seamless', cat: 'Tiling', help: 'Blends each edge into the far side so the picture tiles. Works best on photos of even surfaces.', params: [P('width', 'Blend width (%)', 2, 50, 1, 20), P('dir', 'Directions: 0 both, 1 across only, 2 down only', 0, 2, 1, 0)],
    run: (s, w, h, c, p) => { // cross-fade with the half-offset copy near the edges
      const o = new Float32Array(s.length), bw = p.width / 100, ox = Math.floor(w / 2), oy = Math.floor(h / 2);
      for (let y = 0; y < h; y++) for (let xx = 0; xx < w; xx++) {
        const u = xx / w, v = y / h;
        const ex = p.dir === 2 ? 1 : Math.min(1, Math.min(u, 1 - u) / bw), ey = p.dir === 1 ? 1 : Math.min(1, Math.min(v, 1 - v) / bw);
        const t = Math.min(ex, ey), sm = t * t * (3 - 2 * t);
        const a = (y * w + xx) * c, sx = p.dir === 2 ? xx : mod(xx + ox, w), sy = p.dir === 1 ? y : mod(y + oy, h), b = (sy * w + sx) * c;
        for (let k = 0; k < c; k++) o[a + k] = s[a + k] * sm + s[b + k] * (1 - sm);
      }
      return o; } },
  { id: 'mirrortile', name: 'Mirror tile (4 ways)', cat: 'Tiling', help: 'The top-left quarter mirrored into all four: tiles perfectly, at the cost of symmetry.', params: [],
    run: (s, w, h, c) => { const o = new Float32Array(s.length), hw = w / 2, hh = h / 2; for (let y = 0; y < h; y++) for (let xx = 0; xx < w; xx++) {
      const sx = Math.floor(xx < hw ? xx : w - 1 - xx), sy = Math.floor(y < hh ? y : h - 1 - y); for (let k = 0; k < c; k++) o[(y * w + xx) * c + k] = s[(sy * w + sx) * c + k]; } return o; } },
  { id: 'ripple', name: 'Ripple', cat: 'Distort', help: 'Wavy lines (tiles if the waves fit the size).', params: [P('amp', 'Height (px)', 0, 32, 0.5, 4), P('waves', 'Waves across', 1, 32, 1, 6)],
    run: (s, w, h, c, p, x) => warp(s, w, h, c, x.wrap, (xx, y) => [xx + Math.sin(y / h * Math.PI * 2 * p.waves) * p.amp, y + Math.sin(xx / w * Math.PI * 2 * p.waves) * p.amp]) },
  { id: 'turbulence', name: 'Turbulence', cat: 'Distort', help: 'Pushes the pixels around with tiling noise: organic wobble.', params: [P('amp', 'Strength (px)', 0, 64, 0.5, 8), P('scale', 'Size', 1, 32, 1, 6)],
    run: (s, w, h, c, p, x) => warp(s, w, h, c, x.wrap, (xx, y) => { const u = xx / w, v = y / h; return [xx + (fbm(u, v, p.scale, 4, x.seed) - 0.5) * 2 * p.amp, y + (fbm(u, v, p.scale, 4, x.seed + 9) - 0.5) * 2 * p.amp]; }) },
  { id: 'twirl', name: 'Twirl', cat: 'Distort', help: '', params: [P('angle', 'Angle', -720, 720, 1, 180)],
    run: (s, w, h, c, p, x) => { const cx = w / 2, cy = h / 2, R = Math.min(w, h) / 2; return warp(s, w, h, c, x.wrap, (xx, y) => { const dx = xx - cx, dy = y - cy, d = Math.hypot(dx, dy); if (d >= R) return [xx, y]; const a = (1 - d / R) ** 2 * p.angle * Math.PI / 180, cs = Math.cos(a), sn = Math.sin(a); return [cx + dx * cs - dy * sn, cy + dx * sn + dy * cs]; }); } },
  { id: 'flipx', name: 'Flip across', cat: 'Distort', help: '', params: [], run: (s, w, h, c) => warp(s, w, h, c, false, (xx, y) => [w - 1 - xx, y]) },
  { id: 'flipy', name: 'Flip down', cat: 'Distort', help: '', params: [], run: (s, w, h, c) => warp(s, w, h, c, false, (xx, y) => [xx, h - 1 - y]) },
  { id: 'rot90', name: 'Turn 90°', cat: 'Distort', help: 'Square sets only.', params: [], run: (s, w, h, c) => (w !== h ? s.slice() : warp(s, w, h, c, false, (xx, y) => [y, w - 1 - xx])) },
  // ---------- generators: tiling patterns ----------
  ...([
    ['clouds', 'Clouds', 'Soft fractal clouds.', [P('scale', 'Size (cells)', 1, 32, 1, 4), P('detail', 'Detail (octaves)', 1, 8, 1, 6)], (p: Record<string, number>, x: FCtx) => (u: number, v: number) => fbm(u, v, p.scale, p.detail, x.seed)],
    ['diffclouds', 'Ridged clouds', 'Sharp ridges: rock, veins, cracks in mud.', [P('scale', 'Size (cells)', 1, 32, 1, 4), P('detail', 'Detail', 1, 8, 1, 6)], (p: Record<string, number>, x: FCtx) => (u: number, v: number) => fbm(u, v, p.scale, p.detail, x.seed, 0.5, true)],
    ['cells', 'Cells', 'Worley cells.', [P('scale', 'Cells across', 2, 64, 1, 8)], (p: Record<string, number>, x: FCtx) => (u: number, v: number) => Math.min(1, worley(u, v, p.scale, x.seed)[0] * 1.4)],
    ['stones', 'Stones / cobbles', 'Rounded stones with gaps.', [P('scale', 'Stones across', 2, 32, 1, 6), P('gap', 'Gap', 0, 0.5, 0.01, 0.08)], (p: Record<string, number>, x: FCtx) => (u: number, v: number) => { const [f1, f2] = worley(u, v, p.scale, x.seed); const e = f2 - f1; return e < p.gap ? 0 : Math.min(1, 0.4 + (e - p.gap) * 2 + fbm(u, v, p.scale * 4, 3, x.seed) * 0.3); }],
    ['bricks', 'Bricks', 'Running bond bricks with mortar.', [P('rows', 'Rows', 2, 64, 1, 8), P('cols', 'Bricks across', 1, 32, 1, 4), P('mortar', 'Mortar', 0, 0.3, 0.005, 0.06), P('vary', 'Brick variation', 0, 1, 0.01, 0.3)], (p: Record<string, number>, x: FCtx) => (u: number, v: number) => {
      const row = Math.floor(v * p.rows), off = (row % 2) * 0.5, bu = u * p.cols + off, bx = bu - Math.floor(bu), by = v * p.rows - row; const mx = p.mortar * p.cols / 2, my = p.mortar * p.rows / 2;
      if (bx < mx || bx > 1 - mx || by < my || by > 1 - my) return 0; return 1 - p.vary * hash(mod(Math.floor(bu), p.cols), row, x.seed); }],
    ['tiles', 'Square tiles', 'Floor or wall tiles with grout.', [P('n', 'Tiles across', 1, 64, 1, 8), P('grout', 'Grout', 0, 0.3, 0.005, 0.05), P('vary', 'Tile variation', 0, 1, 0.01, 0.15)], (p: Record<string, number>, x: FCtx) => (u: number, v: number) => {
      const tu = u * p.n, tv = v * p.n, fx = tu - Math.floor(tu), fy = tv - Math.floor(tv); if (fx < p.grout || fy < p.grout) return 0; return 1 - p.vary * hash(Math.floor(tu), Math.floor(tv), x.seed); }],
    ['planks', 'Floor planks', 'Boards with staggered ends and grain.', [P('rows', 'Boards', 2, 32, 1, 6), P('len', 'Lengths across', 1, 8, 1, 2), P('vary', 'Variation', 0, 1, 0.01, 0.3)], (p: Record<string, number>, x: FCtx) => (u: number, v: number) => {
      const row = Math.floor(v * p.rows), off = hash(row, 1, x.seed), bu = u * p.len + off, bx = bu - Math.floor(bu), by = v * p.rows - row;
      if (by < 0.04 || bx < 0.01) return 0; const id = hash(mod(Math.floor(bu), p.len), row, x.seed + 2); const grain = 0.5 + 0.5 * Math.sin((by * 6 + fbm(u, v, 4, 3, x.seed + row) * 4 + id * 10) * Math.PI);
      return Math.min(1, (1 - p.vary * id) * (0.7 + 0.3 * grain)); }],
    ['wood', 'Wood grain', 'Long grain lines.', [P('lines', 'Lines', 2, 64, 1, 12), P('wobble', 'Wobble', 0, 8, 0.1, 2.5)], (p: Record<string, number>, x: FCtx) => (u: number, v: number) => 0.5 + 0.5 * Math.sin((v * p.lines + fbm(u, v, 3, 4, x.seed) * p.wobble) * Math.PI * 2)],
    ['marble', 'Marble', 'Veined stone.', [P('veins', 'Veins', 1, 16, 1, 4), P('turb', 'Turbulence', 0, 10, 0.1, 5)], (p: Record<string, number>, x: FCtx) => (u: number, v: number) => Math.pow(0.5 + 0.5 * Math.sin((u * p.veins + fbm(u, v, 4, 6, x.seed) * p.turb) * Math.PI * 2), 0.4)],
    ['checker', 'Checker', '', [P('n', 'Squares across', 1, 64, 1, 8)], (p: Record<string, number>) => (u: number, v: number) => (Math.floor(u * p.n) + Math.floor(v * p.n)) % 2],
    ['stripes', 'Stripes', '', [P('n', 'Stripes', 1, 64, 1, 8), P('width', 'Width', 0.05, 0.95, 0.01, 0.5), P('diag', 'Diagonal (1 = yes)', 0, 1, 1, 0)], (p: Record<string, number>) => (u: number, v: number) => ((p.diag ? u + v : u) * p.n) % 1 < p.width ? 1 : 0],
    ['weave', 'Fabric weave', 'Over-under threads.', [P('n', 'Threads', 4, 128, 1, 32)], (p: Record<string, number>) => (u: number, v: number) => { const a = u * p.n, b = v * p.n, cx = Math.floor(a), cy = Math.floor(b); const over = (cx + cy) % 2; const t = over ? Math.sin((a - cx) * Math.PI) : Math.sin((b - cy) * Math.PI); return 0.3 + 0.7 * t; }],
    ['concrete', 'Concrete', 'Fine mottling with air holes.', [P('scale', 'Size', 2, 32, 1, 8), P('holes', 'Air holes', 0, 0.05, 0.001, 0.01)], (p: Record<string, number>, x: FCtx) => (u: number, v: number, xx: number, yy: number) => 0.55 + (fbm(u, v, p.scale, 6, x.seed) - 0.5) * 0.7 - (hash(xx >> 1, yy >> 1, x.seed) < p.holes ? 0.4 : 0)],
    ['plaster', 'Plaster', 'Trowelled wall plaster.', [P('scale', 'Size', 2, 32, 1, 6)], (p: Record<string, number>, x: FCtx) => (u: number, v: number) => 0.6 + 0.4 * (fbm(u, v, p.scale, 6, x.seed, 0.6, true) - 0.5)],
    ['rust', 'Rust', 'Pitted rust patches.', [P('scale', 'Size', 2, 32, 1, 6), P('cover', 'Cover', 0, 1, 0.01, 0.5)], (p: Record<string, number>, x: FCtx) => (u: number, v: number) => { const n = fbm(u, v, p.scale, 6, x.seed); return n > 1 - p.cover ? 0.3 + worley(u, v, p.scale * 6, x.seed)[0] : 1; }],
    ['grunge', 'Grunge', 'Blotchy dirt map: use as a mask or multiply.', [P('scale', 'Size', 1, 32, 1, 5), P('contrast', 'Contrast', 0.5, 6, 0.1, 2.5)], (p: Record<string, number>, x: FCtx) => (u: number, v: number) => 0.5 + (fbm(u, v, p.scale, 6, x.seed) - 0.5) * p.contrast],
    ['scratchfield', 'Scratches', 'Random fine scratches.', [P('n', 'Scratches', 10, 600, 10, 120), P('len', 'Length (%)', 1, 50, 1, 12)], null],
    ['hexes', 'Hexagons', 'Hex tiles.', [P('n', 'Across', 2, 32, 1, 6), P('gap', 'Grout', 0, 0.3, 0.01, 0.06)], (p: Record<string, number>) => (u: number, v: number) => {
      const s3 = Math.sqrt(3), x0 = u * p.n, y0 = v * p.n * s3 / 1.5 / 1.1547; const q = (s3 / 3 * x0 - 1 / 3 * y0), r = 2 / 3 * y0; let rx = Math.round(q), ry = Math.round(r), rz = Math.round(-q - r);
      const dx = Math.abs(rx - q), dy = Math.abs(ry - r), dz = Math.abs(rz + q + r); if (dx > dy && dx > dz) rx = -ry - rz; else if (dy > dz) ry = -rx - rz; const d = Math.max(Math.abs(q - rx), Math.abs(r - ry), Math.abs(-q - r + rx + ry)); return d > 0.5 - p.gap ? 0 : 1; }],
    ['gradient', 'Gradient (down)', 'Top to bottom: background colour to paint colour.', [], () => (_u: number, v: number) => v],
    ['radial', 'Gradient (round)', 'Middle to edge.', [], () => (u: number, v: number) => Math.min(1, Math.hypot(u - 0.5, v - 0.5) * 2)],
    ['noise', 'Noise', 'Plain random noise.', [], (_p: Record<string, number>, x: FCtx) => (_u: number, _v: number, xx: number, yy: number) => hash(xx, yy, x.seed)],
    ['perlin', 'Smooth noise', 'One octave of smooth noise.', [P('scale', 'Size', 1, 64, 1, 8)], (p: Record<string, number>, x: FCtx) => (u: number, v: number) => 0.5 + 0.5 * gnoise(u * p.scale, v * p.scale, p.scale, p.scale, x.seed)],
    ['solid', 'Solid fill (paint colour)', 'Fills with the paint colour.', [], () => () => 1],
  ] as [string, string, string, Param[], ((p: Record<string, number>, x: FCtx) => (u: number, v: number, x: number, y: number) => number) | null][]).map(([id, name, help, params, f]): Filter => ({
    id: 'gen-' + id, name, cat: 'Generate (tiles)', help, params: [...params, P('seed', 'Seed', 1, 999, 1, 1)], gen: true,
    run: (_s, w, h, c, p, x) => {
      const xc = { ...x, seed: p.seed ?? x.seed };
      if (!f) { // scratches: random lines that wrap
        const g = new Float32Array(w * h).fill(0), R = rng(xc.seed);
        for (let i = 0; i < p.n; i++) { let px = R() * w, py = R() * h; const a = R() * Math.PI, L = p.len / 100 * w * (0.4 + R()), br = 0.4 + R() * 0.6;
          for (let t = 0; t < L; t++) { g[mod(Math.floor(py), h) * w + mod(Math.floor(px), w)] = Math.max(g[mod(Math.floor(py), h) * w + mod(Math.floor(px), w)], br); px += Math.cos(a); py += Math.sin(a) + (R() - 0.5) * 0.1; } }
        for (let i = 0; i < g.length; i++) g[i] = 1 - g[i];
        return colourise(g, c, xc);
      }
      return colourise(gen(w, h, f(p, xc)), c, xc);
    },
  })),
  // ---------- retro ----------
  { id: 'dither', name: 'Ordered dither to levels', cat: 'Retro', help: 'Fewer levels per channel with a Bayer pattern (the 90s look before palettes).', params: [P('levels', 'Levels per channel', 2, 32, 1, 8), P('size', 'Pattern 2 / 4 / 8', 2, 8, 2, 4)],
    run: (s, w, _h, c, p) => keepA(each(s, c, (px, i) => { const n = p.levels - 1, t = bayerAt(i % w, Math.floor(i / w), (p.size <= 2 ? 2 : p.size <= 4 ? 4 : 8) as 2 | 4 | 8) - 0.5; for (let k = 0; k < 3; k++) px[k] = Math.round(px[k] * n + t) / n; }), s, c) },
  { id: 'rgb555', name: '15-bit colour (32-bit consoles, early 3D cards)', cat: 'Retro', colourOnly: true, help: '32 levels per channel, with or without dither.', params: [P('dither', 'Dither (1 = yes)', 0, 1, 1, 1)],
    run: (s, w, _h, c, p) => keepA(each(s, c, (px, i) => { const t = p.dither ? bayerAt(i % w, Math.floor(i / w), 4) - 0.5 : 0; for (let k = 0; k < 3; k++) px[k] = Math.round(px[k] * 31 + t) / 31; }), s, c) },
  { id: 'hueshift', name: 'Shift hue by brightness', cat: 'Retro', colourOnly: true, help: 'Pixel-art shading: shadows cooler, lights warmer.', params: [P('amount', 'Amount (degrees)', 0, 60, 1, 20)],
    run: (s, _w, _h, c, p) => keepA(each(s, c, (px) => { const [hh, ss, l] = rgb2hsl(px[0], px[1], px[2]); const r = hsl2rgb(hh + (0.5 - l) * p.amount / 360 * 2, ss, l); px[0] = r[0]; px[1] = r[1]; px[2] = r[2]; }), s, c) },
];
export const FILTER_CATS = [...new Set(FILTERS.map((f) => f.cat))];
