// DVE engine: one effect frame. Pure and deterministic (no state between frames), so the EDIT tab can render frames
// out of order on several workers. Works on the TV Chain's 720 x 576 Rec. 601 grid, R'G'B' 0-1, the 4:3 picture
// 702 samples wide from sample 9 (D.grid). Period model (docs/dve/dve-research-and-effects-spec.md): each channel is a flat picture
// moved in 3D (locate, size, aspect, rotate about an axis, perspective, skew, crop, border), keyframed; two channels
// are combined by depth over a background; or the effect is a vision mixer wipe or mix between A and B.
//
//   renderDve(preset, t, a, b, { field })  ->  KeyPlanes (alpha = the DVE key; with B underneath it is 1)
//
// t runs 0..1 through the effect. A transition shows all A at t = 0 and all B at t = 1. `field` (0 or 1) draws only
// that field's lines (the caller weaves two fields drawn half a frame apart for interlaced output).
import type { Planes } from '../chain/planes';
import type { KeyPlanes } from '../chain/extras/caption';
import { ChannelState, Channel, DvePreset, WarpShape, WipeSettings } from './types';
import { stateAt, filled } from './keys';
import { pattern, wipeLevel } from './wipes';
import { glxFrame } from './glxhook';

export const W = 720, H = 576, PIC_X0 = 9, PIC_W = 702;
const UX = PIC_W / 8, UY = H / 6;             // samples per unit across, lines per unit down
const TAU = 2 * Math.PI;

export interface DveOptions { field?: 0 | 1; fields?: number }
type Pic = Planes & { a?: Float32Array };

// ---------- small helpers ----------
const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
function blank(): KeyPlanes { const n = W * H; return { w: W, h: H, r: new Float32Array(n), g: new Float32Array(n), b: new Float32Array(n), a: new Float32Array(n) }; }
function asKey(p: Pic | null, opaque = true): KeyPlanes {
  const o = blank();
  if (!p) return o;
  o.r.set(p.r); o.g.set(p.g); o.b.set(p.b);
  if (p.a) o.a.set(p.a); else if (opaque) o.a.fill(1);
  return o;
}
/** a deterministic pseudo-random number from an integer (for bursts and tears) */
function hash(i: number) { let x = (i * 374761393 + 668265263) | 0; x = (x ^ (x >>> 13)) * 1274126177; x ^= x >>> 16; return ((x >>> 0) % 100000) / 100000; }

// ---------- the effect ----------
export function renderDve(preset: DvePreset, t: number, a: Pic, b: Pic | null, opts: DveOptions = {}): KeyPlanes {
  t = clamp01(t);
  if (preset.glx) return glxFrame(preset, t, a, b);
  if (preset.mix) return mixer(preset, t, a, b);
  if (preset.wipe) return wiper(preset, t, a, b);
  const fields = opts.fields ?? preset.fields;
  // background
  let out: KeyPlanes;
  if (preset.bg === 'A') out = asKey(a);
  else if (preset.bg === 'B') out = asKey(b);
  else if (preset.bg === 'black' || preset.bg === 'matte') {
    out = blank(); const c = preset.bg === 'matte' ? preset.matte ?? [0, 0, 0] : [0, 0, 0];
    out.r.fill(c[0]); out.g.fill(c[1]); out.b.fill(c[2]); out.a.fill(1);
  } else out = blank();
  const pics: Record<'A' | 'B', Pic | null> = { A: a, B: b };
  const cache = new Map<string, Pyramid>();
  // each channel into its own layer, with depth
  const layers: Layer[] = [];
  for (const ch of preset.channels) {
    const src = pics[ch.src];
    if (!src) continue;
    const full = filled(ch.keys);
    const s = strobed(ch, stateAt(ch.keys, t, full), t, fields, full);
    // trails: the past fields redrawn and faded, under the picture (D.trails)
    if (s.trails > 0.001) {
      const decay = Math.min(0.97, s.trails), K = Math.min(24, Math.ceil(Math.log(0.03) / Math.log(decay)));
      for (let k = K; k >= 1; k--) {
        const tk = t - k / Math.max(1, fields);
        if (tk < 0) continue;
        const sk = strobed(ch, stateAt(ch.keys, tk, full), tk, fields, full);
        const L = drawChannel(ch, sk, pics, cache, preset, opts.field);
        overInPlace(out, L, Math.pow(decay, k));
      }
    }
    layers.push(drawChannel(ch, s, pics, cache, preset, opts.field, s));
  }
  // drop shadows fall on the background (A53-D: own opacity, shadow fly-by)
  for (const L of layers) if (L.state.shadow > 0.001) overInPlace(out, shadowOf(L), 1);
  // combine the channels by depth, far first (the combiner's priority)
  combine(out, layers);
  if (opts.field !== undefined) clearOtherField(out, opts.field);
  return out;
}

/** Strobe (BM/E 1986: Quantafex strobe rate, ALTA strobing; D.strobe): the picture's move only updates every N
 *  fields and holds in between. 0 or 1 = off, so the state comes back untouched. */
function strobed(ch: Channel, s: ChannelState, t: number, fields: number, full: ChannelState[]): ChannelState {
  const N = Math.round(s.strobe);
  if (!(N >= 2) || fields < 2) return s;
  const f = t * (fields - 1), tq = (Math.floor(f / N + 1e-9) * N) / (fields - 1);
  return tq === t ? s : stateAt(ch.keys, tq, full);
}

/** The wipe's positioner at t: the fixed settings, or moved along its path (D.wipe_path). */
export function wipeAt(w: WipeSettings, t: number): WipeSettings {
  const k = w.path;
  if (!k || !k.length) return w;
  const ks = [...k].sort((a, b) => a.t - b.t);
  let i = 0;
  while (i < ks.length - 1 && t >= ks[i + 1].t) i++;
  const a = ks[i], b = ks[Math.min(ks.length - 1, i + 1)];
  let u = t <= a.t || a === b ? 0 : clamp01((t - a.t) / Math.max(1e-6, b.t - a.t));
  if (t >= b.t) u = 1;
  u = u * u * (3 - 2 * u); // eases out of one key and into the next, as the joystick operator would
  const m = (p: number, q: number) => p + (q - p) * u;
  return { ...w, x: m(a.x, b.x), y: m(a.y, b.y), angle: m(a.angle, b.angle), aspect: m(a.aspect, b.aspect) };
}

// ---------- mixer transitions: cut, mix, non-additive mix, dip ----------
function mixer(p: DvePreset, t: number, a: Pic, b: Pic | null): KeyPlanes {
  const A = asKey(a), B = asKey(b, !!b), n = W * H;
  const o = blank();
  for (let i = 0; i < n; i++) {
    let wa: number, wb: number, wc = 0;
    if (p.mix === 'cut') { wa = t < 0.5 ? 1 : 0; wb = 1 - wa; }
    else if (p.mix === 'dip') { wa = clamp01(1 - 2 * t); wb = clamp01(2 * t - 1); wc = 1 - wa - wb; }
    else if (p.mix === 'nam') {
      // non-additive mix: whichever picture is brighter (each faded by its own half of the fader) wins
      const ka = Math.min(1, 2 * (1 - t)), kb = Math.min(1, 2 * t);
      const ya = (0.299 * A.r[i] + 0.587 * A.g[i] + 0.114 * A.b[i]) * ka * A.a[i];
      const yb = (0.299 * B.r[i] + 0.587 * B.g[i] + 0.114 * B.b[i]) * kb * B.a[i];
      if (ya >= yb) { wa = ka; wb = 0; } else { wa = 0; wb = kb; }
    } else { wa = 1 - t; wb = t; }
    const c = p.dip ?? [0, 0, 0];
    const aa = A.a[i] * wa, ab = B.a[i] * wb, al = aa + ab + wc;
    o.a[i] = Math.min(1, al);
    if (al > 0) {
      o.r[i] = (A.r[i] * aa + B.r[i] * ab + c[0] * wc) / al;
      o.g[i] = (A.g[i] * aa + B.g[i] * ab + c[1] * wc) / al;
      o.b[i] = (A.b[i] * aa + B.b[i] * ab + c[2] * wc) / al;
    }
  }
  return o;
}

// ---------- wipes ----------
function wiper(p: DvePreset, t: number, a: Pic, b: Pic | null): KeyPlanes {
  const w = wipeAt(p.wipe!, t), g = pattern(w), L = wipeLevel(w, t);
  const A = asKey(a), B = asKey(b, !!b), o = blank();
  const soft = Math.max(w.soft, 1 / H), half = w.border / 2;
  const [br, bg, bb] = w.borderRGB;
  for (let y = 0; y < H; y++) {
    const yy = (y + 0.5) / H;
    for (let x = 0; x < W; x++) {
      const i = y * W + x, xx = clamp01((x + 0.5 - PIC_X0) / PIC_W);
      const d = g(xx, yy) - L;                       // < 0 = B side
      const wb = clamp01(0.5 - d / soft);
      const kb = half > 0 ? clamp01((half - Math.abs(d)) / soft + 0.5) : 0;
      const aa = A.a[i] * (1 - wb), ab = B.a[i] * wb, al = aa + ab;
      let r = 0, gg = 0, bl = 0;
      if (al > 0) { r = (A.r[i] * aa + B.r[i] * ab) / al; gg = (A.g[i] * aa + B.g[i] * ab) / al; bl = (A.b[i] * aa + B.b[i] * ab) / al; }
      const ao = al + kb * (1 - al);
      if (ao > 0) { r = (r * al * (1 - kb) + br * kb) / ao; gg = (gg * al * (1 - kb) + bg * kb) / ao; bl = (bl * al * (1 - kb) + bb * kb) / ao; }
      o.r[i] = r; o.g[i] = gg; o.b[i] = bl; o.a[i] = Math.min(1, ao);
    }
  }
  return o;
}

// ---------- the source: picture processing (ADO IVP option) and a filter pyramid ----------
interface Level { w: number; h: number; r: Float32Array; g: Float32Array; b: Float32Array; a: Float32Array }
type Pyramid = Level[];

function processed(src: Pic, s: ChannelState, mode: 'frame' | 'field' | undefined): Level {
  const n = W * H;
  const L: Level = { w: W, h: H, r: src.r.slice(), g: src.g.slice(), b: src.b.slice(), a: src.a ? src.a.slice() : new Float32Array(n).fill(1) };
  if (mode === 'field') { // one field; the other made as the average of the two nearest lines (ADO p. 3-14)
    for (let y = 1; y < H; y += 2) for (let x = 0; x < W; x++) {
      const i = y * W + x, up = i - W, dn = y + 1 < H ? i + W : up;
      L.r[i] = (L.r[up] + L.r[dn]) / 2; L.g[i] = (L.g[up] + L.g[dn]) / 2; L.b[i] = (L.b[up] + L.b[dn]) / 2; L.a[i] = (L.a[up] + L.a[dn]) / 2;
    }
  }
  const mh = Math.max(1, Math.round(s.mosaicH)), mv = Math.max(1, Math.round(s.mosaicV));
  if (mh > 1 || mv > 1) { // mosaic: blocks of mh samples x mv lines, averaged
    for (let y0 = 0; y0 < H; y0 += mv) for (let x0 = PIC_X0; x0 < PIC_X0 + PIC_W; x0 += mh) {
      let r = 0, g = 0, b = 0, a = 0, c = 0;
      const y1 = Math.min(H, y0 + mv), x1 = Math.min(PIC_X0 + PIC_W, x0 + mh);
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const i = y * W + x; r += L.r[i]; g += L.g[i]; b += L.b[i]; a += L.a[i]; c++; }
      r /= c; g /= c; b /= c; a /= c;
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const i = y * W + x; L.r[i] = r; L.g[i] = g; L.b[i] = b; L.a[i] = a; }
    }
  }
  if (s.defocus > 0.05) boxBlur(L, s.defocus);
  const post = Math.round(s.posterise);
  if (post >= 2 || s.solarise > 0.001 || s.negative > 0.001 || s.mono > 0.001) {
    for (let i = 0; i < n; i++) {
      // in Y'CbCr (Rec. 601), as the period machines mapped luminance and chroma
      let y = 0.299 * L.r[i] + 0.587 * L.g[i] + 0.114 * L.b[i];
      let cb = (L.b[i] - y) * 0.564, cr = (L.r[i] - y) * 0.713;
      if (post >= 2) { const q = post - 1; y = Math.round(y * q) / q; cb = Math.round(cb * q) / q; cr = Math.round(cr * q) / q; }
      if (s.solarise > 0.001) { const f = 1 - s.solarise * 0.999; if (y > f) y = f - (y - f) * f / Math.max(1e-3, 1 - f); }
      if (s.negative > 0.001) { y = y + (1 - 2 * y) * s.negative; cb *= 1 - 2 * s.negative; cr *= 1 - 2 * s.negative; }
      if (s.mono > 0.001) { cb *= 1 - s.mono; cr *= 1 - s.mono; }
      L.r[i] = y + cr / 0.713; L.b[i] = y + cb / 0.564; L.g[i] = (y - 0.299 * L.r[i] - 0.114 * L.b[i]) / 0.587;
    }
  }
  if (s.colourise > 0.001) {
    // colour wash (BM/E 1986: ALTA colourisation; D.colourise): keep each point's brightness, take the colour's hue
    const k = Math.min(1, s.colourise), cy = 0.299 * s.colR + 0.587 * s.colG + 0.114 * s.colB;
    const ccb = (s.colB - cy) * 0.564, ccr = (s.colR - cy) * 0.713;
    for (let i = 0; i < n; i++) {
      const y = 0.299 * L.r[i] + 0.587 * L.g[i] + 0.114 * L.b[i];
      const cb0 = (L.b[i] - y) * 0.564, cr0 = (L.r[i] - y) * 0.713;
      const cb = cb0 + (ccb - cb0) * k, cr = cr0 + (ccr - cr0) * k;
      L.r[i] = y + cr / 0.713; L.b[i] = y + cb / 0.564; L.g[i] = (y - 0.299 * L.r[i] - 0.114 * L.b[i]) / 0.587;
    }
  }
  return L;
}
function boxBlur(L: Level, radius: number) {
  const r = Math.max(1, Math.round(radius)), tmp = new Float32Array(Math.max(L.w, L.h));
  for (const P of [L.r, L.g, L.b, L.a]) {
    if (P.length < L.w * L.h) continue;
    for (let pass = 0; pass < 2; pass++) { // two box passes each way ~ a soft lens blur
      for (let y = 0; y < L.h; y++) {
        let acc = 0; const row = y * L.w;
        for (let x = -r; x <= r; x++) acc += P[row + Math.min(L.w - 1, Math.max(0, x))];
        for (let x = 0; x < L.w; x++) { tmp[x] = acc / (2 * r + 1); acc += P[row + Math.min(L.w - 1, x + r + 1)] - P[row + Math.max(0, x - r)]; }
        P.set(tmp.subarray(0, L.w), row);
      }
      for (let x = 0; x < L.w; x++) {
        let acc = 0;
        for (let y = -r; y <= r; y++) acc += P[Math.min(L.h - 1, Math.max(0, y)) * L.w + x];
        for (let y = 0; y < L.h; y++) { tmp[y] = acc / (2 * r + 1); acc += P[Math.min(L.h - 1, y + r + 1) * L.w + x] - P[Math.max(0, y - r) * L.w + x]; }
        for (let y = 0; y < L.h; y++) P[y * L.w + x] = tmp[y];
      }
    }
  }
}
/** A 2 x 2 box pyramid (stand-in D.resample): straight colour is stored premultiplied by the key, so edges stay clean. */
function pyramid(L0: Level): Pyramid {
  const n = L0.w * L0.h, base: Level = { w: L0.w, h: L0.h, r: new Float32Array(n), g: new Float32Array(n), b: new Float32Array(n), a: L0.a };
  for (let i = 0; i < n; i++) { base.r[i] = L0.r[i] * L0.a[i]; base.g[i] = L0.g[i] * L0.a[i]; base.b[i] = L0.b[i] * L0.a[i]; }
  const out: Pyramid = [base];
  let cur = base;
  while (cur.w > 2 && cur.h > 2 && out.length < 9) {
    const w = Math.ceil(cur.w / 2), h = Math.ceil(cur.h / 2), m = w * h;
    const nx: Level = { w, h, r: new Float32Array(m), g: new Float32Array(m), b: new Float32Array(m), a: new Float32Array(m) };
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const x0 = 2 * x, y0 = 2 * y, x1 = Math.min(cur.w - 1, x0 + 1), y1 = Math.min(cur.h - 1, y0 + 1);
      const i00 = y0 * cur.w + x0, i01 = y0 * cur.w + x1, i10 = y1 * cur.w + x0, i11 = y1 * cur.w + x1, o = y * w + x;
      nx.r[o] = (cur.r[i00] + cur.r[i01] + cur.r[i10] + cur.r[i11]) / 4;
      nx.g[o] = (cur.g[i00] + cur.g[i01] + cur.g[i10] + cur.g[i11]) / 4;
      nx.b[o] = (cur.b[i00] + cur.b[i01] + cur.b[i10] + cur.b[i11]) / 4;
      nx.a[o] = (cur.a[i00] + cur.a[i01] + cur.a[i10] + cur.a[i11]) / 4;
    }
    out.push(nx); cur = nx;
  }
  return out;
}
const SAMPLE = new Float32Array(4);
/** Sample the pyramid at level-0 position (sx, sy) with a footprint of `fp` samples: trilinear, premultiplied. */
function sample(P: Pyramid, sx: number, sy: number, fp: number) {
  const lod = fp > 1 ? Math.min(P.length - 1, Math.log2(fp)) : 0;
  const l0 = Math.floor(lod), f = lod - l0;
  bilinear(P[l0], sx, sy, l0);
  if (f > 0.001 && l0 + 1 < P.length) {
    const r = SAMPLE[0], g = SAMPLE[1], b = SAMPLE[2], a = SAMPLE[3];
    bilinear(P[l0 + 1], sx, sy, l0 + 1);
    SAMPLE[0] = r + (SAMPLE[0] - r) * f; SAMPLE[1] = g + (SAMPLE[1] - g) * f; SAMPLE[2] = b + (SAMPLE[2] - b) * f; SAMPLE[3] = a + (SAMPLE[3] - a) * f;
  }
}
function bilinear(L: Level, sx: number, sy: number, lev: number) {
  const k = 1 / (1 << lev);
  let x = (sx + 0.5) * k - 0.5, y = (sy + 0.5) * k - 0.5;
  x = Math.max(0, Math.min(L.w - 1, x)); y = Math.max(0, Math.min(L.h - 1, y));
  const x0 = Math.floor(x), y0 = Math.floor(y), x1 = Math.min(L.w - 1, x0 + 1), y1 = Math.min(L.h - 1, y0 + 1);
  const fx = x - x0, fy = y - y0;
  const i00 = y0 * L.w + x0, i01 = y0 * L.w + x1, i10 = y1 * L.w + x0, i11 = y1 * L.w + x1;
  const w00 = (1 - fx) * (1 - fy), w01 = fx * (1 - fy), w10 = (1 - fx) * fy, w11 = fx * fy;
  SAMPLE[0] = L.r[i00] * w00 + L.r[i01] * w01 + L.r[i10] * w10 + L.r[i11] * w11;
  SAMPLE[1] = L.g[i00] * w00 + L.g[i01] * w01 + L.g[i10] * w10 + L.g[i11] * w11;
  SAMPLE[2] = L.b[i00] * w00 + L.b[i01] * w01 + L.b[i10] * w10 + L.b[i11] * w11;
  SAMPLE[3] = L.a[i00] * w00 + L.a[i01] * w01 + L.a[i10] * w10 + L.a[i11] * w11;
}

// ---------- geometry: a channel as a mesh of pieces, warped, moved and projected ----------
interface Layer { r: Float32Array; g: Float32Array; b: Float32Array; a: Float32Array; z: Float32Array; state: ChannelState }
interface Piece { u0: number; u1: number; v0: number; v1: number; nu: number; nv: number; move?: (u: number, v: number) => [number, number, number] }

/** Where a local picture point (u, v) goes in 3D before the move: the warp shapes (D.warps, our geometric models). */
function warpPoint(shape: WarpShape, s: ChannelState, u: number, v: number, crop: [number, number, number, number]): [number, number, number] {
  const p = s.warp;
  if (shape === 'none' || p <= 0) return [u, v, 0];
  const ang = s.warpAngle * TAU, dx = Math.cos(ang), dy = Math.sin(ang);
  const [cl, cr, ct, cb] = crop;
  if (shape === 'pageturn' || shape === 'pageroll') {
    // a cylinder of radius r rolls along `dir` from the far edge; flat part stays, rolled part goes over the top
    const r = Math.max(0.05, s.warpRadius);
    const corners = [[cl, ct], [cr, ct], [cl, cb], [cr, cb]].map(([x, y]) => x * dx + y * dy);
    const smax = Math.max(...corners), smin = Math.min(...corners);
    const cEnd = shape === 'pageturn' ? smin - Math.PI * r / 2 - 0.05 : smin - 2 * r - 0.5;
    const c = smax + (cEnd - smax) * p;
    const sPos = u * dx + v * dy, perp = -u * dy + v * dx;
    const a = sPos - c;
    if (a <= 0) return [u, v, 0];
    let s2: number, w: number;
    if (shape === 'pageroll' || a < Math.PI * r) { const th = a / r; s2 = c + r * Math.sin(th); w = -r * (1 - Math.cos(th)); if (shape === 'pageroll') w -= 0.002 * th; }
    else { s2 = c - (a - Math.PI * r); w = -2 * r; }
    return [s2 * dx - perp * dy, s2 * dy + perp * dx, w];
  }
  if (shape === 'sphere') {
    const R = 8 / TAU, lon = u / R, lat = Math.max(-1.55, Math.min(1.55, v / R));
    const X = R * Math.cos(lat) * Math.sin(lon), Y = R * Math.sin(lat), Z = R - R * Math.cos(lat) * Math.cos(lon);
    return [u + (X - u) * p, v + (Y - v) * p, Z * p];
  }
  if (shape === 'circle') {
    // bend the picture round into a ring (A53-D "circles"): the top edge closes into a circle at progress 1
    const pp = Math.max(0.001, p), R0 = 1.3 / pp, r = R0 + (ct - v), th = (u / 4) * Math.PI * pp;
    return [r * Math.sin(th), ct + R0 - r * Math.cos(th) - p * (ct + 1.3), 0];
  }
  if (shape === 'barrel') {
    // bend round a cylinder (vertical axis at angle 0): bulge toward the viewer; a negative radius = curved wall
    const along = u * dx + v * dy, perp = -u * dy + v * dx;
    const k = p * Math.PI / 8 * Math.sign(s.warpRadius || 1);
    if (Math.abs(k) < 1e-5) return [u, v, 0];
    const R = 1 / k, s2 = R * Math.sin(along / R), w = -R * (1 - Math.cos(along / R));
    return [s2 * dx - perp * dy, s2 * dy + perp * dx, w];
  }
  if (shape === 'ripple') {
    const d = Math.hypot(u, v), lam = Math.max(0.2, s.warpRadius);
    const wv = Math.sin(TAU * (d / lam - s.warpAngle)) * 0.35 * p;
    const push = d > 0 ? wv * 0.15 : 0;
    return [u + (u / (d || 1)) * push, v + (v / (d || 1)) * push, -wv];
  }
  return [u, v, 0];
}

/** The pieces a channel is drawn as: one quad (flat), a fine grid (curved warps), or separate tiles (burst, split, tear). */
function pieces(shape: WarpShape, s: ChannelState, crop: [number, number, number, number]): Piece[] {
  const [cl, cr, ct, cb] = crop;
  const curved = s.warp > 0 && (shape === 'pageturn' || shape === 'pageroll' || shape === 'sphere' || shape === 'circle' || shape === 'barrel' || shape === 'ripple');
  if (!(s.warp > 0) || shape === 'none') return [{ u0: cl, u1: cr, v0: cb, v1: ct, nu: 1, nv: 1 }];
  if (curved) { const fine = shape === 'sphere' || shape === 'ripple' || shape === 'pageroll'; return [{ u0: cl, u1: cr, v0: cb, v1: ct, nu: fine ? 64 : 40, nv: fine ? 48 : 30 }]; }
  const p = s.warp, out: Piece[] = [];
  const ang = s.warpAngle * TAU, dx = Math.cos(ang), dy = Math.sin(ang);
  const NX = shape === 'burst' ? 8 : shape === 'tear' ? 2 : 8, NY = shape === 'burst' ? 6 : shape === 'tear' ? 24 : 6;
  for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) {
    const u0 = cl + (cr - cl) * i / NX, u1 = cl + (cr - cl) * (i + 1) / NX, v1 = ct - (ct - cb) * j / NY, v0 = ct - (ct - cb) * (j + 1) / NY;
    const mu = (u0 + u1) / 2, mv = (v0 + v1) / 2, id = j * NX + i;
    let move: Piece['move'];
    if (shape === 'burst') {
      const d = Math.hypot(mu, mv) || 1, spin = (hash(id) - 0.5) * 2 * p, fly = p * (6 + 4 * hash(id + 99));
      const ox = mu / d * fly, oy = mv / d * fly, oz = -p * 6 * hash(id + 7), cs = Math.cos(spin * Math.PI), sn = Math.sin(spin * Math.PI);
      move = (u, v) => { const lu = u - mu, lv = v - mv; return [mu + ox + lu * cs - lv * sn, mv + oy + lu * sn + lv * cs, oz + lu * sn * 0.5]; };
    } else if (shape === 'split') {
      const side = (mu * dx + mv * dy) >= 0 ? 1 : -1;
      const four = Math.abs(Math.abs(s.warpAngle % 0.25) - 0.125) < 0.01;
      const k = p * 4.6;
      const ox = four ? (Math.sign(mu) * k) : side * dx * k, oy = four ? (Math.sign(mv) * k * 0.75) : side * dy * k;
      move = (u, v) => [u + ox, v + oy, 0];
    } else { // tear: two halves pulled apart, each strip lagging by a random amount (a ragged edge)
      const side = i === 0 ? -1 : 1, lag = hash(id) * 0.35, k = Math.max(0, p * 1.35 - lag) * 5;
      move = (u, v) => [u + side * dx * k, v + side * dy * k, 0];
    }
    out.push({ u0, u1, v0, v1, nu: 1, nv: 1, move });
  }
  return out;
}

function drawChannel(ch: Channel, s: ChannelState, pics: Record<'A' | 'B', Pic | null>, cache: Map<string, Pyramid>, preset: DvePreset, field?: 0 | 1, keep?: ChannelState): Layer {
  const n = W * H;
  const L: Layer = { r: new Float32Array(n), g: new Float32Array(n), b: new Float32Array(n), a: new Float32Array(n), z: new Float32Array(n).fill(Infinity), state: keep ?? s };
  const key = (src: 'A' | 'B', st: ChannelState | null) => `${src}|${st ? [st.mosaicH, st.mosaicV, st.posterise, st.solarise, st.negative, st.defocus, st.mono, st.colourise, st.colR, st.colG, st.colB].map((v) => v.toFixed(4)).join(',') : 'plain'}`;
  const pyr = (src: 'A' | 'B', st: ChannelState | null) => {
    const k = key(src, st);
    let P = cache.get(k);
    if (!P) { const pic = pics[src]!; P = pyramid(processed(pic, st ?? ({ mosaicH: 1, mosaicV: 1, posterise: 0, solarise: 0, negative: 0, defocus: 0, mono: 0, colourise: 0 } as ChannelState), preset.sourceMode)); cache.set(k, P); }
    return P;
  };
  const front = pyr(ch.src, s);
  const backSrc = ch.twoSided && ch.back && pics[ch.back] ? ch.back : null;
  const back = backSrc ? pyr(backSrc, null) : front;
  const crop: [number, number, number, number] = [Math.min(s.cropL, s.cropR), Math.max(s.cropL, s.cropR), Math.max(s.cropT, s.cropB), Math.min(s.cropT, s.cropB)];
  if (crop[1] - crop[0] < 1e-4 || crop[2] - crop[3] < 1e-4 || s.opacity <= 0) return L;
  // the move: aspect and skew in the source, rotate about the axis, size, locate; then perspective
  const rx = s.rx * TAU, ry = s.ry * TAU, rz = s.rz * TAU;
  const cx = Math.cos(rx), sx = Math.sin(rx), cy = Math.cos(ry), sy = Math.sin(ry), cz = Math.cos(rz), sz = Math.sin(rz);
  const d = s.persp > 1e-6 ? 1 / s.persp : Infinity;
  const toWorld = (u: number, v: number, w: number): [number, number, number] => {
    let X = u * s.ax + s.skew * v * s.ay, Y = v * s.ay, Z = w;
    X -= s.axX; Y -= s.axY; Z -= s.axZ;
    // rotate Z, then Y, then X (q up, z away)
    let x1 = X * cz - Y * sz, y1 = X * sz + Y * cz, z1 = Z;
    const x2 = x1 * cy + z1 * sy, z2 = -x1 * sy + z1 * cy; x1 = x2; z1 = z2;
    const y3 = y1 * cx - z1 * sx, z3 = y1 * sx + z1 * cx; y1 = y3; z1 = z3;
    return [(x1 + s.axX) * s.size + s.x, (y1 + s.axY) * s.size + s.y, (z1 + s.axZ) * s.size + s.z];
  };
  // margin outside the edges so the soft key has room (units)
  const scaleEst = Math.max(0.01, s.size * Math.max(0.02, Math.min(Math.abs(s.ax) || 0.02, Math.abs(s.ay) || 0.02)));
  const margin = Math.min(0.6, (2 / UX) / scaleEst + s.soft);
  const mirror = Math.sign(s.ax || 1) * Math.sign(s.ay || 1);
  const light = s.light;
  // where the light comes from (D.light_angle, stand-in): 0, 0 = from the viewer, the original shading exactly
  const aimed = s.lightAz !== 0 || s.lightEl !== 0;
  const lx = Math.sin(s.lightAz * TAU) * Math.cos(s.lightEl * TAU), ly = Math.sin(s.lightEl * TAU), lz = -Math.cos(s.lightAz * TAU) * Math.cos(s.lightEl * TAU);
  for (const pc of pieces(ch.warp, s, crop)) {
    const u0 = pc.u0 - margin, u1 = pc.u1 + margin, v0 = pc.v0 - margin, v1 = pc.v1 + margin;
    const NU = pc.nu, NV = pc.nv;
    // vertices
    const vx: number[] = [], vy: number[] = [], vw: number[] = [], vz: number[] = [], vu: number[] = [], vv: number[] = [], wx: number[] = [], wy: number[] = [], wz: number[] = [];
    for (let j = 0; j <= NV; j++) for (let i = 0; i <= NU; i++) {
      const u = u0 + (u1 - u0) * i / NU, v = v0 + (v1 - v0) * j / NV;
      const [a, b, c] = warpPoint(ch.warp, s, u, v, crop);
      const m = pc.move ? pc.move(a, b) : null;
      const [X, Y, Z] = m ? toWorld(m[0], m[1], c + m[2]) : toWorld(a, b, c);
      const ww = d === Infinity ? 1 : (d + Z) / d;
      vx.push(PIC_X0 + (X / ww + 4) * UX); vy.push((3 - Y / ww) * UY); vw.push(ww); vz.push(Z); vu.push(u); vv.push(v);
      wx.push(X); wy.push(Y); wz.push(Z);
    }
    const stride = NU + 1;
    for (let j = 0; j < NV; j++) for (let i = 0; i < NU; i++) {
      const i0 = j * stride + i, i1 = i0 + 1, i2 = i0 + stride, i3 = i2 + 1;
      for (const [A, B, C] of [[i0, i1, i3], [i0, i3, i2]]) {
        if (vw[A] <= 0.02 || vw[B] <= 0.02 || vw[C] <= 0.02) continue; // behind the viewer
        // shading from the face normal (ADO light source, stand-in D.light)
        const e1x = wx[B] - wx[A], e1y = wy[B] - wy[A], e1z = wz[B] - wz[A], e2x = wx[C] - wx[A], e2y = wy[C] - wy[A], e2z = wz[C] - wz[A];
        const nx = e1y * e2z - e1z * e2y, ny = e1z * e2x - e1x * e2z, nz = e1x * e2y - e1y * e2x;
        const nl = Math.hypot(nx, ny, nz) || 1;
        const shade = light > 0 ? 1 - light * (1 - (aimed ? Math.abs((nx * lx + ny * ly + nz * lz) / nl) : Math.abs(nz / nl))) : 1;
        raster(L, vx, vy, vw, vz, vu, vv, A, B, C, mirror, pc, s, front, back, backSrc !== null, shade, field);
      }
    }
  }
  return L;
}

/** Draw one triangle: perspective-correct (u, v), soft key from the distance to the picture's edge, border, depth. */
function raster(L: Layer, vx: number[], vy: number[], vw: number[], vz: number[], vu: number[], vv: number[], A: number, B: number, C: number,
  mirror: number, pc: Piece, s: ChannelState, front: Pyramid, back: Pyramid, twoSided: boolean, shade: number, field?: 0 | 1) {
  const x0 = vx[A], y0 = vy[A], x1 = vx[B], y1 = vy[B], x2 = vx[C], y2 = vy[C];
  const area = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0);
  if (Math.abs(area) < 1e-9) return;
  // which side faces us: the source triangle's winding (u right, v up => on screen y down it flips) times the mirror
  const srcArea = (vu[B] - vu[A]) * (vv[C] - vv[A]) - (vu[C] - vu[A]) * (vv[B] - vv[A]);
  const isBack = Math.sign(area) * Math.sign(srcArea) * mirror > 0;
  const P = isBack && twoSided ? back : front;
  const iw0 = 1 / vw[A], iw1 = 1 / vw[B], iw2 = 1 / vw[C];
  const minX = Math.max(0, Math.floor(Math.min(x0, x1, x2))), maxX = Math.min(W - 1, Math.ceil(Math.max(x0, x1, x2)));
  const minY = Math.max(0, Math.floor(Math.min(y0, y1, y2))), maxY = Math.min(H - 1, Math.ceil(Math.max(y0, y1, y2)));
  if (minX > maxX || minY > maxY) return;
  const inv = 1 / area;
  // plane equations in screen space for u/w, v/w, 1/w, z/w
  const plane = (a0: number, a1: number, a2: number) => {
    const dx = ((a1 - a0) * (y2 - y0) - (a2 - a0) * (y1 - y0)) * inv, dy = ((a2 - a0) * (x1 - x0) - (a1 - a0) * (x2 - x0)) * inv;
    return [a0 - dx * x0 - dy * y0, dx, dy];
  };
  const [qu0, qux, quy] = plane(vu[A] * iw0, vu[B] * iw1, vu[C] * iw2);
  const [qv0, qvx, qvy] = plane(vv[A] * iw0, vv[B] * iw1, vv[C] * iw2);
  const [qw0, qwx, qwy] = plane(iw0, iw1, iw2);
  const [qz0, qzx, qzy] = plane(vz[A] * iw0, vz[B] * iw1, vz[C] * iw2);
  const { u0, u1, v0, v1 } = pc;
  const soft = s.soft, border = s.border, op = s.opacity;
  const bR = s.borderR, bG = s.borderG, bB = s.borderB;
  const flipU = isBack && twoSided ? -1 : 1;
  const cu = (u0 + u1) / 2;
  // mirror fold and multi-image (D.mirror, D.tile): where the source is read from; off = untouched
  const tiles = Math.max(1, Math.round(s.tile)), mH = s.mirrorH >= 0.5, mV = s.mirrorV >= 0.5, remap = tiles > 1 || mH || mV;
  for (let py = minY; py <= maxY; py++) {
    if (field !== undefined && (py & 1) !== field) continue;
    const yc = py + 0.5;
    for (let px = minX; px <= maxX; px++) {
      const xc = px + 0.5;
      // inside test with barycentric weights (small tolerance so shared edges leave no cracks)
      const w0 = ((x1 - xc) * (y2 - yc) - (x2 - xc) * (y1 - yc)) * inv;
      const w1 = ((x2 - xc) * (y0 - yc) - (x0 - xc) * (y2 - yc)) * inv;
      const w2 = 1 - w0 - w1;
      if (w0 < -1e-6 || w1 < -1e-6 || w2 < -1e-6) continue;
      const iw = qw0 + qwx * xc + qwy * yc;
      if (iw <= 0) continue;
      const wv = 1 / iw;
      const z = (qz0 + qzx * xc + qzy * yc) * wv;
      const i = py * W + px;
      if (z >= L.z[i]) continue;
      const u = (qu0 + qux * xc + quy * yc) * wv, v = (qv0 + qvx * xc + qvy * yc) * wv;
      // the footprint: how much of the source one output sample covers (units), from the screen derivatives
      const dudx = (qux - u * qwx) * wv, dudy = (quy - u * qwy) * wv, dvdx = (qvx - v * qwx) * wv, dvdy = (qvy - v * qwy) * wv;
      const fu = Math.max(Math.abs(dudx), Math.abs(dudy)), fv = Math.max(Math.abs(dvdx), Math.abs(dvdy));
      const fpUnits = Math.max(fu, fv, 1e-6);
      // soft key at the picture edge
      const dist = Math.min(u - u0, u1 - u, v - v0, v1 - v);
      const wEdge = Math.max(fpUnits, soft);
      let k = clamp01(dist / wEdge + 0.5 * fpUnits / wEdge);
      if (k <= 0) continue;
      let r: number, g: number, b: number, ka: number;
      const inBorder = border > 0 ? clamp01((border - dist) / fpUnits + 0.5) : 0;
      if (inBorder < 1) {
        const uu = cu + (u - cu) * flipU;
        let su = PIC_X0 + (Math.min(u1, Math.max(u0, uu)) + 4) * UX - 0.5, sv = (3 - Math.min(v1, Math.max(v0, v))) * UY - 0.5;
        if (remap) {
          let nu = (Math.min(u1, Math.max(u0, uu)) + 4) / 8, nv = (3 - Math.min(v1, Math.max(v0, v))) / 6;
          if (tiles > 1) { nu = nu * tiles; nu -= Math.floor(nu); nv = nv * tiles; nv -= Math.floor(nv); }
          if (mH && nu > 0.5) nu = 1 - nu;
          if (mV && nv > 0.5) nv = 1 - nv;
          su = PIC_X0 + nu * PIC_W - 0.5; sv = nv * H - 0.5;
        }
        sample(P, su, sv, Math.max(fu * UX, fv * UY) * tiles);
        ka = SAMPLE[3];
        if (ka > 1e-6) { r = SAMPLE[0] / ka; g = SAMPLE[1] / ka; b = SAMPLE[2] / ka; } else { r = g = b = 0; }
        if (inBorder > 0) { r = r + (bR - r) * inBorder; g = g + (bG - g) * inBorder; b = b + (bB - b) * inBorder; ka = ka + (1 - ka) * inBorder; }
      } else { r = bR; g = bG; b = bB; ka = 1; }
      k *= ka * op;
      if (k <= 0) continue;
      L.z[i] = z; L.a[i] = k;
      L.r[i] = r * shade; L.g[i] = g * shade; L.b[i] = b * shade;
    }
  }
}

// ---------- compositing ----------
function overInPlace(dst: KeyPlanes, L: { r: Float32Array; g: Float32Array; b: Float32Array; a: Float32Array }, mul: number) {
  const n = W * H;
  for (let i = 0; i < n; i++) {
    const ka = L.a[i] * mul; if (ka <= 0) continue;
    const da = dst.a[i], oa = ka + da * (1 - ka);
    dst.r[i] = (L.r[i] * ka + dst.r[i] * da * (1 - ka)) / oa;
    dst.g[i] = (L.g[i] * ka + dst.g[i] * da * (1 - ka)) / oa;
    dst.b[i] = (L.b[i] * ka + dst.b[i] * da * (1 - ka)) / oa;
    dst.a[i] = oa;
  }
}
function shadowOf(L: Layer) {
  const s = L.state, n = W * H, a = new Float32Array(n);
  const ox = Math.round(s.shadowX * UX * s.size), oy = Math.round(-s.shadowY * UY * s.size);
  for (let y = 0; y < H; y++) { const sy = y - oy; if (sy < 0 || sy >= H) continue; for (let x = 0; x < W; x++) { const sx = x - ox; if (sx >= 0 && sx < W) a[y * W + x] = L.a[sy * W + sx] * s.shadow; } }
  const rad = s.shadowSoft * UX;
  if (rad >= 1) boxBlurOne(a, rad);
  return { r: new Float32Array(n), g: new Float32Array(n), b: new Float32Array(n), a };
}
function boxBlurOne(P: Float32Array, radius: number) {
  // the four-plane blur on one plane (the other three are empty)
  boxBlur({ w: W, h: H, r: P, g: new Float32Array(0), b: new Float32Array(0), a: new Float32Array(0) }, radius);
}
function combine(out: KeyPlanes, layers: Layer[]) {
  const n = W * H;
  if (layers.length === 1) { overInPlace(out, layers[0], 1); return; }
  for (let i = 0; i < n; i++) {
    // far first: sort the (at most a few) channels by depth at this sample
    const here = layers.filter((L) => L.a[i] > 0).sort((p, q) => q.z[i] - p.z[i]);
    for (const L of here) {
      const ka = L.a[i], da = out.a[i], oa = ka + da * (1 - ka);
      out.r[i] = (L.r[i] * ka + out.r[i] * da * (1 - ka)) / oa;
      out.g[i] = (L.g[i] * ka + out.g[i] * da * (1 - ka)) / oa;
      out.b[i] = (L.b[i] * ka + out.b[i] * da * (1 - ka)) / oa;
      out.a[i] = oa;
    }
  }
}
function clearOtherField(o: KeyPlanes, field: 0 | 1) {
  for (let y = 1 - field; y < H; y += 2) { const s = y * W; o.r.fill(0, s, s + W); o.g.fill(0, s, s + W); o.b.fill(0, s, s + W); o.a.fill(0, s, s + W); }
}

/** Weave two fields (field 1 = even lines, drawn at t; field 2 = odd lines, drawn half a frame later). */
export function weaveFields(f1: KeyPlanes, f2: KeyPlanes): KeyPlanes {
  const o = blank();
  for (let y = 0; y < H; y++) {
    const src = y & 1 ? f2 : f1, s = y * W;
    o.r.set(src.r.subarray(s, s + W), s); o.g.set(src.g.subarray(s, s + W), s); o.b.set(src.b.subarray(s, s + W), s); o.a.set(src.a.subarray(s, s + W), s);
  }
  return o;
}

/** A whole frame for export: interlaced (two fields woven, half a frame apart, D.durations) or progressive.
 *  `reverse` runs the effect backwards (t -> 1 - t), like running the period machine's effect in reverse. */
export function renderFrame(preset: DvePreset, frame: number, frames: number, a: Pic, b: Pic | null, interlaced: boolean, reverse = false): KeyPlanes {
  const fields = frames * 2, r = (t: number) => (reverse ? 1 - t : t);
  if (!interlaced) return renderDve(preset, r(frames > 1 ? frame / (frames - 1) : 1), a, b, { fields });
  const t1 = fields > 1 ? (2 * frame) / (fields - 1) : 1, t2 = fields > 1 ? (2 * frame + 1) / (fields - 1) : 1;
  return weaveFields(renderDve(preset, r(t1), a, b, { field: 0, fields }), renderDve(preset, r(t2), a, b, { field: 1, fields }));
}

/** 8-bit RGBA (straight alpha) at an output size, from the 601 grid: the 4:3 picture's 702 samples across, lines
 *  repeated (1536 x 1152 = the export contract's size, every line twice), or the grid itself at 720 x 576. */
export function toRgba(o: KeyPlanes, outW: number, outH: number): Uint8ClampedArray {
  const d = new Uint8ClampedArray(outW * outH * 4);
  const full = outW === W && outH === H;
  for (let y = 0; y < outH; y++) {
    const line = full ? y : Math.min(H - 1, Math.floor(y * H / outH));
    for (let x = 0; x < outW; x++) {
      let r: number, g: number, b: number, a: number;
      if (full) { const i = line * W + x; r = o.r[i]; g = o.g[i]; b = o.b[i]; a = o.a[i]; }
      else {
        const sx = PIC_X0 + (x + 0.5) * PIC_W / outW - 0.5, x0 = Math.max(0, Math.floor(sx)), x1 = Math.min(W - 1, x0 + 1), f = sx - x0;
        const i0 = line * W + x0, i1 = line * W + x1;
        const a0 = o.a[i0] * (1 - f), a1 = o.a[i1] * f; a = a0 + a1;
        if (a > 0) { r = (o.r[i0] * a0 + o.r[i1] * a1) / a; g = (o.g[i0] * a0 + o.g[i1] * a1) / a; b = (o.b[i0] * a0 + o.b[i1] * a1) / a; } else { r = g = b = 0; }
      }
      const q = (y * outW + x) * 4;
      d[q] = r * 255 + 0.5; d[q + 1] = g * 255 + 0.5; d[q + 2] = b * 255 + 0.5; d[q + 3] = a * 255 + 0.5;
    }
  }
  return d;
}

/** Where a point of the picture (u, v in picture units) lands on the 601 grid for one channel state, ignoring warps:
 *  for the monitor's handles and motion path only (never used to draw). Returns null when behind the viewer. */
export function projectPoint(s: ChannelState, u: number, v: number): { x: number; y: number } | null {
  const rx = s.rx * TAU, ry = s.ry * TAU, rz = s.rz * TAU;
  const cx = Math.cos(rx), sx = Math.sin(rx), cy = Math.cos(ry), sy = Math.sin(ry), cz = Math.cos(rz), sz = Math.sin(rz);
  const d = s.persp > 1e-6 ? 1 / s.persp : Infinity;
  let X = u * s.ax + s.skew * v * s.ay, Y = v * s.ay, Z = 0;
  X -= s.axX; Y -= s.axY; Z -= s.axZ;
  let x1 = X * cz - Y * sz, y1 = X * sz + Y * cz, z1 = Z;
  const x2 = x1 * cy + z1 * sy, z2 = -x1 * sy + z1 * cy; x1 = x2; z1 = z2;
  const y3 = y1 * cx - z1 * sx, z3 = y1 * sx + z1 * cx; y1 = y3; z1 = z3;
  const wX = (x1 + s.axX) * s.size + s.x, wY = (y1 + s.axY) * s.size + s.y, wZ = (z1 + s.axZ) * s.size + s.z;
  const ww = d === Infinity ? 1 : (d + wZ) / d;
  if (ww <= 0.02) return null;
  return { x: PIC_X0 + (wX / ww + 4) * UX, y: (3 - wY / ww) * UY };
}
