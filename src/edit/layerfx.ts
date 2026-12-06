// EDIT mode: a layer's own controls (app extras, MolkeFKIC 3 Dec 2026): move, size, stretch, rotate, skew, perspective,
// warp, crop and opacity, with keyframes, and a chroma key (green screen). The shape is PAINT's (src/paint/layers.ts):
// 16 control points, the perspective of the 4 corners until a point is warped, then a bicubic patch, so the two tabs'
// handles mean the same thing. The pictures here are worked on the vision mixer's Rec. 601 grid, R'G'B' 0-1, after
// each picture's own camera (a DVE and a chroma keyer worked on the video signal too). Pure and deterministic: the
// export's engine workers, the tests and the clean preview's fallback all run this same code.
import type { Planes } from '../chain/planes';
import type { KeyPlanes } from '../chain/extras/caption';

export type Pt = { x: number; y: number };

/** One keyframe. Positions are fractions of the frame from its centre (+x right, +y down); sizes 1 = as placed;
 *  angles in degrees; corners and warp move points of the picture's own square (fractions of its size). */
export interface XfKey {
  t: number;                    // frames from the clip's start
  x?: number; y?: number;
  sx?: number; sy?: number;     // size across and down (stretch = one without the other)
  rot?: number;                 // degrees, clockwise
  skew?: number;                // horizontal slant (fraction of the height)
  crop?: { l: number; t: number; r: number; b: number };   // fractions of the picture cut off each side
  corners?: number[];           // 8: TL, TR, BR, BL (dx, dy) of the picture's square (perspective)
  warp?: number[];              // 32: the 16 points (dx, dy), row by row (warp)
  opacity?: number;             // 0..1
}
export interface Xf { keys: XfKey[] }
/** The state at one moment (every value filled in). */
export interface XfState { x: number; y: number; sx: number; sy: number; rot: number; skew: number; crop: { l: number; t: number; r: number; b: number }; corners: number[]; warp: number[] | null; opacity: number }
export const XF_IDENTITY: XfState = { x: 0, y: 0, sx: 1, sy: 1, rot: 0, skew: 0, crop: { l: 0, t: 0, r: 0, b: 0 }, corners: [0, 0, 0, 0, 0, 0, 0, 0], warp: null, opacity: 1 };

export interface ChromaKey {
  on: boolean;
  /** the key colour, R'G'B' 0-1 (default: a studio green) */
  rgb: [number, number, number];
  /** how far from the key colour still keys out (0-1 of the colour's own strength) */
  tol: number;
  /** the soft edge beyond that */
  soft: number;
  /** how much green (or the key's colour) is taken out of what's left */
  spill: number;
}
export const CHROMA_DEFAULT: ChromaKey = { on: true, rgb: [0, 1, 0], tol: 0.35, soft: 0.15, spill: 0.6 };

const lerp = (a: number, b: number, u: number) => a + (b - a) * u;
function full(k: XfKey, prev: XfState): XfState {
  return {
    x: k.x ?? prev.x, y: k.y ?? prev.y, sx: k.sx ?? prev.sx, sy: k.sy ?? prev.sy, rot: k.rot ?? prev.rot, skew: k.skew ?? prev.skew,
    crop: k.crop ? { ...k.crop } : { ...prev.crop }, corners: k.corners ? k.corners.slice() : prev.corners.slice(),
    warp: k.warp ? k.warp.slice() : prev.warp ? prev.warp.slice() : null, opacity: k.opacity ?? prev.opacity,
  };
}
/** Every keyframe filled in from the ones before it (a value left out keeps the last one). */
export function filledKeys(xf: Xf): (XfState & { t: number })[] {
  const out: (XfState & { t: number })[] = [];
  let prev = XF_IDENTITY;
  for (const k of [...xf.keys].sort((a, b) => a.t - b.t)) { prev = full(k, prev); out.push({ ...prev, t: k.t }); }
  return out;
}
/** The transform at `t` frames into the clip (straight lines between keyframes; held before the first and after the last). */
export function xfAt(xf: Xf | undefined, t: number): XfState {
  if (!xf?.keys.length) return XF_IDENTITY;
  const ks = filledKeys(xf);
  if (t <= ks[0].t || ks.length === 1) return ks[0];
  const j = ks.findIndex((k) => k.t >= t);
  if (j < 0) return ks[ks.length - 1];
  const a = ks[j - 1], b = ks[j], u = (t - a.t) / Math.max(1e-9, b.t - a.t);
  const warp = a.warp || b.warp ? Array.from({ length: 32 }, (_, i) => lerp(a.warp?.[i] ?? 0, b.warp?.[i] ?? 0, u)) : null;
  return {
    x: lerp(a.x, b.x, u), y: lerp(a.y, b.y, u), sx: lerp(a.sx, b.sx, u), sy: lerp(a.sy, b.sy, u), rot: lerp(a.rot, b.rot, u), skew: lerp(a.skew, b.skew, u),
    crop: { l: lerp(a.crop.l, b.crop.l, u), t: lerp(a.crop.t, b.crop.t, u), r: lerp(a.crop.r, b.crop.r, u), b: lerp(a.crop.b, b.crop.b, u) },
    corners: a.corners.map((v, i) => lerp(v, b.corners[i], u)), warp, opacity: lerp(a.opacity, b.opacity, u),
  };
}
/** True when the shape leaves the picture exactly where it was (opacity is the mixer's level, not a shape). */
export function shapeIsIdentity(s: XfState): boolean {
  return s.x === 0 && s.y === 0 && s.sx === 1 && s.sy === 1 && s.rot === 0 && s.skew === 0 && !s.crop.l && !s.crop.t && !s.crop.r && !s.crop.b
    && s.corners.every((v) => v === 0) && (!s.warp || s.warp.every((v) => v === 0));
}
/** Does the clip's shape move over time (then its two fields are drawn half a frame apart, as a DVE drew them)? */
export const xfMoves = (xf?: Xf) => !!xf && filledKeys(xf).some((k, i, a) => i > 0 && JSON.stringify({ ...k, t: 0, opacity: 0 }) !== JSON.stringify({ ...a[0], t: 0, opacity: 0 }));

// ---------- the shape ----------
/** The 16 control points (row by row, frame fractions 0..1 from the top left) for a state, in a frame of `aspect`
 *  (width / height: 4/3 for the TV look's frame, the canvas's for the plain picture). */
export function shapePts(s: XfState, aspect: number): Pt[] {
  const c = Math.cos(s.rot * Math.PI / 180), sn = Math.sin(s.rot * Math.PI / 180);
  const place = (u: number, v: number): Pt => {
    // the picture's square, centred, sized and slanted, turned in square units, then moved
    let px = (u - 0.5) * s.sx * aspect, py = (v - 0.5) * s.sy;
    px += s.skew * py * aspect;
    const rx = px * c - py * sn, ry = px * sn + py * c;
    return { x: 0.5 + s.x + rx / aspect, y: 0.5 + s.y + ry };
  };
  const base: Pt[] = [];
  const cn = s.corners, hasC = cn.some((v) => v !== 0);
  // the corners first (perspective): a homography of the moved corners, as PAINT's setCorners
  const H = hasC ? homography([place(cn[0], cn[1]), place(1 + cn[2], cn[3]), place(1 + cn[4], 1 + cn[5]), place(cn[6], 1 + cn[7])]) : null;
  for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) base.push(H ? H(i / 3, j / 3) : place(i / 3, j / 3));
  if (!s.warp) return base;
  // warp: each point nudged in the picture's own directions (so a warp keeps its shape when moved or turned)
  return base.map((p, k) => {
    const dx = s.warp![k * 2], dy = s.warp![k * 2 + 1];
    if (!dx && !dy) return p;
    const q = place(0.5 + dx, 0.5 + dy), o = place(0.5, 0.5);
    return { x: p.x + q.x - o.x, y: p.y + q.y - o.y };
  });
}
export const isWarped = (s: XfState) => !!s.warp && s.warp.some((v) => v !== 0);
/** A shape from 16 points (fractions of the 4:3 picture, row by row: a PAINT layer as it sat), its crop as PAINT keeps
 *  it (the edges' positions, 0..1) and its opacity. Unwarped, only the 4 corners count (perspective). */
export function shapeFromPoints(P: Pt[], warped: boolean, crop = { l: 0, t: 0, r: 1, b: 1 }, opacity = 1): XfState {
  const corners = [P[0].x, P[0].y, P[3].x - 1, P[3].y, P[15].x - 1, P[15].y - 1, P[12].x, P[12].y - 1];
  const s: XfState = { ...XF_IDENTITY, crop: { l: crop.l, t: crop.t, r: 1 - crop.r, b: 1 - crop.b }, corners, warp: null, opacity };
  if (warped) { const flat = shapePts(s, 4 / 3); s.warp = P.flatMap((q, k) => [q.x - flat[k].x, q.y - flat[k].y]); }
  return s;
}

/** Homography taking the unit square to the quad c (TL, TR, BR, BL) (PAINT's own). */
export function homography(c: Pt[]) {
  const [p0, p1, p2, p3] = c;
  const dx1 = p1.x - p2.x, dx2 = p3.x - p2.x, dx3 = p0.x - p1.x + p2.x - p3.x;
  const dy1 = p1.y - p2.y, dy2 = p3.y - p2.y, dy3 = p0.y - p1.y + p2.y - p3.y;
  let g = 0, h = 0;
  if (Math.abs(dx3) > 1e-12 || Math.abs(dy3) > 1e-12) {
    const den = dx1 * dy2 - dx2 * dy1 || 1e-12;
    g = (dx3 * dy2 - dx2 * dy3) / den; h = (dx1 * dy3 - dx3 * dy1) / den;
  }
  const a = p1.x - p0.x + g * p1.x, b = p3.x - p0.x + h * p3.x, cc = p0.x;
  const d = p1.y - p0.y + g * p1.y, e = p3.y - p0.y + h * p3.y, f = p0.y;
  const fn = (u: number, v: number): Pt => { const w = g * u + h * v + 1; return { x: (a * u + b * v + cc) / w, y: (d * u + e * v + f) / w }; };
  fn.m = [a, b, cc, d, e, f, g, h, 1];
  return fn as typeof fn & { m: number[] };
}
const bern = (t: number) => { const s = 1 - t; return [s * s * s, 3 * s * s * t, 3 * s * t * t, t * t * t]; };
/** Where the picture's point (u, v) lands in the frame (PAINT's mapper). */
export function mapper(pts: Pt[], warped: boolean): (u: number, v: number) => Pt {
  if (!warped) return homography([pts[0], pts[3], pts[15], pts[12]]);
  return (u, v) => {
    const bu = bern(u), bv = bern(v); let x = 0, y = 0;
    for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) { const w = bu[i] * bv[j]; x += pts[j * 4 + i].x * w; y += pts[j * 4 + i].y * w; }
    return { x, y };
  };
}

// ---------- the chroma key ----------
// In Y'CbCr (Rec. 601), the key is the distance of a sample's colour from the key colour's, measured in the
// colour-difference plane, as a chroma keyer did: no colour difference = no key. Shared with the preview's shader.
const cb = (r: number, g: number, b: number) => -0.168736 * r - 0.331264 * g + 0.5 * b;
const cr = (r: number, g: number, b: number) => 0.5 * r - 0.418688 * g - 0.081312 * b;
/** The key (1 = keep, 0 = keyed out) and the spill-suppressed colour, for one sample. */
export function chromaSample(k: ChromaKey, r: number, g: number, b: number): [number, number, number, number] {
  const kb = cb(k.rgb[0], k.rgb[1], k.rgb[2]), kr = cr(k.rgb[0], k.rgb[1], k.rgb[2]);
  const strength = Math.hypot(kb, kr) || 1e-6;
  const d = Math.hypot(cb(r, g, b) - kb, cr(r, g, b) - kr) / strength;
  const a = Math.max(0, Math.min(1, (d - k.tol) / Math.max(1e-4, k.soft)));
  // spill: the key's strongest primary is held down to the others (green: g no more than the larger of r and b)
  const dom = k.rgb[1] >= k.rgb[0] && k.rgb[1] >= k.rgb[2] ? 1 : k.rgb[2] >= k.rgb[0] ? 2 : 0;
  const c = [r, g, b];
  const lim = Math.max(c[(dom + 1) % 3], c[(dom + 2) % 3]);
  if (c[dom] > lim) c[dom] -= (c[dom] - lim) * k.spill;
  return [c[0], c[1], c[2], a];
}

// ---------- the CPU renderer (export, tests) ----------
export const W = 720, H = 576, PIC_X0 = 9, PIC_W = 702;
/** A layer's picture with its key (1 everywhere when it has none). */
export type Keyed = KeyPlanes;
const blank = (): KeyPlanes => { const n = W * H; return { w: W, h: H, r: new Float32Array(n), g: new Float32Array(n), b: new Float32Array(n), a: new Float32Array(n) }; };

/** A picture (with its key, if it has one) through the chroma key: its key multiplied in, its spill taken out. */
export function chroma(src: Planes & { a?: Float32Array }, k: ChromaKey): KeyPlanes {
  const o = blank();
  for (let i = 0; i < W * H; i++) {
    const [r, g, b, a] = chromaSample(k, src.r[i], src.g[i], src.b[i]);
    o.r[i] = r; o.g[i] = g; o.b[i] = b; o.a[i] = a * (src.a ? src.a[i] : 1);
  }
  return o;
}
const opaque = (src: Planes & { a?: Float32Array }): KeyPlanes => {
  if (src.a) return src as KeyPlanes;
  const a = new Float32Array(W * H); a.fill(1);
  return { w: W, h: H, r: src.r, g: src.g, b: src.b, a };
};

/** The picture laid into the frame by its shape (crop included). The picture fills the 4:3 frame unmoved (the
 *  702 x 576 picture area); each frame sample takes the picture's sample under it by bilinear reading, with the key
 *  0 beyond the picture's edges (so its edges are soft by one sample, like a DVE's). `field` draws only that field's
 *  lines (0: even, 1: odd), for a shape on the move drawn as two fields. */
export function place(src: Planes & { a?: Float32Array }, s: XfState, field?: 0 | 1): KeyPlanes {
  const k = opaque(src), o = blank();
  const pts = shapePts(s, 4 / 3), warped = isWarped(s);
  const cl = s.crop.l, ct = s.crop.t, cr2 = 1 - s.crop.r, cb2 = 1 - s.crop.b;
  // read the picture at (u, v) in 0..1: bilinear, transparent beyond the crop and the edges
  const read = (u: number, v: number, i: number) => {
    if (u < cl || u > cr2 || v < ct || v > cb2) return;
    const sx = PIC_X0 + u * PIC_W - 0.5, sy = v * H - 0.5;
    const x0 = Math.floor(sx), y0 = Math.floor(sy), fx = sx - x0, fy = sy - y0;
    let r = 0, g = 0, b = 0, a = 0;
    for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) {
      const x = x0 + dx, y = y0 + dy, w = (dx ? fx : 1 - fx) * (dy ? fy : 1 - fy);
      if (x < PIC_X0 || x >= PIC_X0 + PIC_W || y < 0 || y >= H || w === 0) continue;
      const j = y * W + x, ka = k.a[j] * w;
      r += k.r[j] * ka; g += k.g[j] * ka; b += k.b[j] * ka; a += ka;
    }
    if (a > 0) { o.r[i] = r / a; o.g[i] = g / a; o.b[i] = b / a; o.a[i] = Math.min(1, a); }
  };
  if (!warped) {
    // the inverse of the corners' homography: exact perspective for every sample
    const Hm = homography([pts[0], pts[3], pts[15], pts[12]]).m;
    const inv = invert3(Hm);
    if (!inv) return o;
    for (let y = field ?? 0; y < H; y += field === undefined ? 1 : 2) {
      const fy = (y + 0.5) / H;
      for (let x = 0; x < W; x++) {
        const fx = (x + 0.5 - PIC_X0) / PIC_W;
        const w = inv[6] * fx + inv[7] * fy + inv[8];
        if (w <= 0) continue;
        const u = (inv[0] * fx + inv[1] * fy + inv[2]) / w, v = (inv[3] * fx + inv[4] * fy + inv[5]) / w;
        if (u < -0.01 || u > 1.01 || v < -0.01 || v > 1.01) continue;
        read(u, v, y * W + x);
      }
    }
    return o;
  }
  // a warp: a fine mesh (32 x 32), each triangle mapped back by its own straight-line map
  const M = mapper(pts, true), N = 32;
  const grid: Pt[] = [];
  for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) { const p = M(i / N, j / N); grid.push({ x: PIC_X0 + p.x * PIC_W, y: p.y * H }); }
  const done = new Uint8Array(W * H);
  const tri = (a: Pt, b: Pt, c: Pt, ua: Pt, ub: Pt, uc: Pt) => {
    const den = (b.y - c.y) * (a.x - c.x) + (c.x - b.x) * (a.y - c.y);
    if (Math.abs(den) < 1e-9) return;
    const x0 = Math.max(0, Math.floor(Math.min(a.x, b.x, c.x))), x1 = Math.min(W - 1, Math.ceil(Math.max(a.x, b.x, c.x)));
    const y0 = Math.max(0, Math.floor(Math.min(a.y, b.y, c.y))), y1 = Math.min(H - 1, Math.ceil(Math.max(a.y, b.y, c.y)));
    for (let y = y0; y <= y1; y++) {
      if (field !== undefined && (y & 1) !== field) continue;
      const py = y + 0.5;
      for (let x = x0; x <= x1; x++) {
        const i = y * W + x; if (done[i]) continue;
        const px = x + 0.5;
        const l1 = ((b.y - c.y) * (px - c.x) + (c.x - b.x) * (py - c.y)) / den;
        const l2 = ((c.y - a.y) * (px - c.x) + (a.x - c.x) * (py - c.y)) / den;
        const l3 = 1 - l1 - l2;
        if (l1 < -1e-6 || l2 < -1e-6 || l3 < -1e-6) continue;
        done[i] = 1;
        read(l1 * ua.x + l2 * ub.x + l3 * uc.x, l1 * ua.y + l2 * ub.y + l3 * uc.y, i);
      }
    }
  };
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const g = (ii: number, jj: number) => grid[jj * (N + 1) + ii], u = (ii: number, jj: number) => ({ x: ii / N, y: jj / N });
    tri(g(i, j), g(i + 1, j), g(i + 1, j + 1), u(i, j), u(i + 1, j), u(i + 1, j + 1));
    tri(g(i, j), g(i + 1, j + 1), g(i, j + 1), u(i, j), u(i + 1, j + 1), u(i, j + 1));
  }
  return o;
}
function invert3(m: number[]): number[] | null {
  const [a, b, c, d, e, f, g, h, i] = m;
  const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g;
  const det = a * A + b * B + c * C;
  if (Math.abs(det) < 1e-15) return null;
  const k = 1 / det;
  return [A * k, -(b * i - c * h) * k, (b * f - c * e) * k, B * k, (a * i - c * g) * k, -(a * f - c * d) * k, C * k, -(a * h - b * g) * k, (a * e - b * d) * k];
}

/** What the mixer is told about a layer's own controls at one frame. Plain data, so it can go to the engine
 *  workers with the frame. */
export interface LayerFx {
  /** the shape now, and half a frame later (when it moves: the second field) */
  shape?: XfState; shape2?: XfState;
  chroma?: ChromaKey;
}
/** A layer's picture through its own controls: chroma key, then its shape. Null = nothing to do (lay it on as it is). */
export function applyFx(src: Planes & { a?: Float32Array }, fx: LayerFx): KeyPlanes {
  let k: Planes & { a?: Float32Array } = fx.chroma?.on ? chroma(src, fx.chroma) : src;
  if (fx.shape && !shapeIsIdentity(fx.shape)) {
    if (fx.shape2 && JSON.stringify(fx.shape2) !== JSON.stringify(fx.shape)) {
      const f1 = place(k, fx.shape, 0), f2 = place(k, fx.shape2, 1);
      for (let y = 1; y < H; y += 2) { const s = y * W, e = s + W; f1.r.set(f2.r.subarray(s, e), s); f1.g.set(f2.g.subarray(s, e), s); f1.b.set(f2.b.subarray(s, e), s); f1.a.set(f2.a.subarray(s, e), s); }
      return f1;
    }
    k = place(k, fx.shape);
  }
  return opaque(k);
}
/** The fx a clip has at frame t of itself (undefined when it has none). */
export function fxAt(xf: Xf | undefined, key: ChromaKey | undefined, t: number): LayerFx | undefined {
  const shape = xf?.keys.length ? xfAt(xf, t) : undefined;
  const moving = shape && xfMoves(xf);
  const useShape = shape && !shapeIsIdentity(shape) ? shape : undefined;
  const shape2 = useShape && moving ? xfAt(xf, t + 0.5) : undefined;
  if (!useShape && !key?.on) return undefined;
  return { ...(useShape ? { shape: useShape } : {}), ...(shape2 ? { shape2 } : {}), ...(key?.on ? { chroma: key } : {}) };
}
