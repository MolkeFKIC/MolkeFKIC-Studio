// PRINT LAB: the picture type and the small maths every process shares (colour decoding, resizing, blurs,
// seeded noise). A picture here is three planes of LINEAR light, 0 = black, 1 = white (for prints: the reflectance
// of the paper, 1 = a perfect white). Everything random comes from a seeded generator, so a render can be repeated
// exactly (the golden checks depend on it).

export interface Img { w: number; h: number; r: Float32Array; g: Float32Array; b: Float32Array }

export const blank = (w: number, h: number, v = 0): Img => {
  const n = w * h, r = new Float32Array(n), g = new Float32Array(n), b = new Float32Array(n);
  if (v) { r.fill(v); g.fill(v); b.fill(v); }
  return { w, h, r, g, b };
};
export const clone = (a: Img): Img => ({ w: a.w, h: a.h, r: a.r.slice(), g: a.g.slice(), b: a.b.slice() });
export const planes = (a: Img) => [a.r, a.g, a.b] as const;

// ---------- sRGB (IEC 61966-2-1) ----------
const DEC = new Float32Array(256);
for (let i = 0; i < 256; i++) { const c = i / 255; DEC[i] = c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); }
export const linearToSrgb = (v: number) => (v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055);
const ENC = new Uint8Array(4097);
for (let i = 0; i <= 4096; i++) ENC[i] = Math.round(255 * linearToSrgb(i / 4096));
export const enc8 = (v: number) => ENC[v <= 0 ? 0 : v >= 1 ? 4096 : (v * 4096 + 0.5) | 0];

/** An 8-bit RGBA picture (a canvas ImageData's data) to linear planes. */
export function fromRgba(data: Uint8ClampedArray | Uint8Array, w: number, h: number): Img {
  const o = blank(w, h);
  for (let i = 0, j = 0; i < w * h; i++, j += 4) {
    const a = data[j + 3] / 255; // transparent parts sit on white paper
    o.r[i] = DEC[data[j]] * a + (1 - a); o.g[i] = DEC[data[j + 1]] * a + (1 - a); o.b[i] = DEC[data[j + 2]] * a + (1 - a);
  }
  return o;
}
/** Linear planes to 8-bit sRGB RGBA. */
export function toRgba(a: Img): Uint8ClampedArray {
  const out = new Uint8ClampedArray(a.w * a.h * 4);
  for (let i = 0, j = 0; i < a.w * a.h; i++, j += 4) { out[j] = enc8(a.r[i]); out[j + 1] = enc8(a.g[i]); out[j + 2] = enc8(a.b[i]); out[j + 3] = 255; }
  return out;
}

// ---------- seeded random numbers ----------
/** mulberry32: small, fast, and the same on every computer. */
export function rng(seed: number) {
  let s = seed >>> 0;
  const next = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  let spare: number | null = null;
  const gauss = () => {
    if (spare !== null) { const v = spare; spare = null; return v; }
    let u = 0, v = 0;
    while (u <= 1e-12) u = next();
    v = next();
    const m = Math.sqrt(-2 * Math.log(u));
    spare = m * Math.sin(2 * Math.PI * v);
    return m * Math.cos(2 * Math.PI * v);
  };
  return { next, gauss };
}
export type Rng = ReturnType<typeof rng>;

/** A plane of gaussian noise with standard deviation 1 after an optional blur to a grain size (in pixels).
 *  The blur is renormalised so the result still has a standard deviation of 1. */
export function noisePlane(w: number, h: number, r: Rng, sizePx = 0): Float32Array {
  const p = new Float32Array(w * h);
  for (let i = 0; i < p.length; i++) p[i] = r.gauss();
  if (sizePx > 0.35) {
    blurPlane(p, w, h, sizePx);
    // the variance of blurred white noise falls by 1 / (4 pi sigma^2) for a 2-D gaussian
    const k = Math.sqrt(4 * Math.PI * sizePx * sizePx);
    for (let i = 0; i < p.length; i++) p[i] *= k;
  }
  return p;
}

// ---------- blurs ----------
function kernel(sigma: number): Float32Array {
  const rad = Math.max(1, Math.ceil(sigma * 3));
  const k = new Float32Array(rad * 2 + 1);
  let s = 0;
  for (let i = -rad; i <= rad; i++) { const v = Math.exp(-(i * i) / (2 * sigma * sigma)); k[i + rad] = v; s += v; }
  for (let i = 0; i < k.length; i++) k[i] /= s;
  return k;
}
/** Separable gaussian blur in place (edges clamp). sigma in pixels; tiny sigmas do nothing. */
export function blurPlane(p: Float32Array, w: number, h: number, sigma: number, sigmaY = sigma) {
  if (sigma > 0.2) {
    const k = kernel(sigma), rad = (k.length - 1) >> 1, row = new Float32Array(w);
    for (let y = 0; y < h; y++) {
      const o = y * w;
      for (let x = 0; x < w; x++) {
        let s = 0;
        for (let i = -rad; i <= rad; i++) { const xx = x + i < 0 ? 0 : x + i >= w ? w - 1 : x + i; s += p[o + xx] * k[i + rad]; }
        row[x] = s;
      }
      p.set(row, o);
    }
  }
  if (sigmaY > 0.2) {
    const k = kernel(sigmaY), rad = (k.length - 1) >> 1, col = new Float32Array(h);
    for (let x = 0; x < w; x++) {
      for (let y = 0; y < h; y++) {
        let s = 0;
        for (let i = -rad; i <= rad; i++) { const yy = y + i < 0 ? 0 : y + i >= h ? h - 1 : y + i; s += p[yy * w + x] * k[i + rad]; }
        col[y] = s;
      }
      for (let y = 0; y < h; y++) p[y * w + x] = col[y];
    }
  }
}

/** Box (area) average down, bilinear up. Pure, so the same input always gives the same output. */
export function resizePlane(p: Float32Array, w: number, h: number, W: number, H: number): Float32Array {
  const o = new Float32Array(W * H);
  if (W <= w && H <= h) {
    const sx = w / W, sy = h / H;
    for (let Y = 0; Y < H; Y++) {
      const y0 = Y * sy, y1 = y0 + sy;
      for (let X = 0; X < W; X++) {
        const x0 = X * sx, x1 = x0 + sx;
        let s = 0, a = 0;
        for (let y = Math.floor(y0); y < Math.min(h, Math.ceil(y1)); y++) {
          const wy = Math.min(y + 1, y1) - Math.max(y, y0);
          for (let x = Math.floor(x0); x < Math.min(w, Math.ceil(x1)); x++) {
            const wx = Math.min(x + 1, x1) - Math.max(x, x0), ww = wx * wy;
            s += p[y * w + x] * ww; a += ww;
          }
        }
        o[Y * W + X] = a ? s / a : 0;
      }
    }
    return o;
  }
  for (let Y = 0; Y < H; Y++) for (let X = 0; X < W; X++) o[Y * W + X] = sample(p, w, h, (X + 0.5) * w / W - 0.5, (Y + 0.5) * h / H - 0.5);
  return o;
}
export const resize = (a: Img, W: number, H: number): Img =>
  (W === a.w && H === a.h ? clone(a) : { w: W, h: H, r: resizePlane(a.r, a.w, a.h, W, H), g: resizePlane(a.g, a.w, a.h, W, H), b: resizePlane(a.b, a.w, a.h, W, H) });

/** Bilinear sample with clamped edges. */
export function sample(p: Float32Array, w: number, h: number, x: number, y: number): number {
  x = x < 0 ? 0 : x > w - 1 ? w - 1 : x; y = y < 0 ? 0 : y > h - 1 ? h - 1 : y;
  const x0 = Math.floor(x), y0 = Math.floor(y), x1 = Math.min(w - 1, x0 + 1), y1 = Math.min(h - 1, y0 + 1), fx = x - x0, fy = y - y0;
  return (p[y0 * w + x0] * (1 - fx) + p[y0 * w + x1] * fx) * (1 - fy) + (p[y1 * w + x0] * (1 - fx) + p[y1 * w + x1] * fx) * fy;
}

/** Crop the centre of a picture to an aspect ratio (w / h), like a printer's mask. */
export function cropTo(a: Img, aspect: number): Img {
  let cw = a.w, ch = a.h;
  if (a.w / a.h > aspect) cw = Math.round(a.h * aspect); else ch = Math.round(a.w / aspect);
  const ox = (a.w - cw) >> 1, oy = (a.h - ch) >> 1, o = blank(cw, ch);
  for (let y = 0; y < ch; y++) for (const [s, d] of [[a.r, o.r], [a.g, o.g], [a.b, o.b]] as const) d.set(s.subarray((y + oy) * a.w + ox, (y + oy) * a.w + ox + cw), y * cw);
  return o;
}

/** Fit a picture into a w x h box (cover = fill and crop; contain = letterbox on white). */
export function fitTo(a: Img, W: number, H: number, mode: 'cover' | 'contain' = 'cover', bg = 1): Img {
  if (mode === 'cover') return resize(cropTo(a, W / H), W, H);
  const s = Math.min(W / a.w, H / a.h), w = Math.max(1, Math.round(a.w * s)), h = Math.max(1, Math.round(a.h * s));
  const r = resize(a, w, h), o = blank(W, H, bg), ox = (W - w) >> 1, oy = (H - h) >> 1;
  for (let y = 0; y < h; y++) for (const [s2, d] of [[r.r, o.r], [r.g, o.g], [r.b, o.b]] as const) d.set(s2.subarray(y * w, y * w + w), (y + oy) * W + ox);
  return o;
}

export const luma = (r: number, g: number, b: number) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
export const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
