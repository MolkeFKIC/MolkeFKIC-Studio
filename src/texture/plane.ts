// TEXTURE tab: one picture plane (a map of one layer) stored as 64 x 64 tiles.
// Tiles make undo cheap: a History step keeps the tile list as it was (a fork), and a brush stroke copies only the
// tiles it touches ("copy on write"). A missing tile is all zero (see-through), so a fresh layer costs nothing.
// Values are 8-bit (0..255) or 16-bit (0..65535) per channel; every routine works in 0..1 floats on the way through.

export const T = 64;
export type Arr = Uint8ClampedArray | Uint16Array;
export type Bits = 8 | 16;

export class Plane {
  readonly tw: number; readonly th: number; readonly max: number;
  tiles: (Arr | null)[];
  private own = new WeakSet<Arr>();
  constructor(readonly w: number, readonly h: number, readonly c: number, readonly bits: Bits, tiles?: (Arr | null)[]) {
    this.tw = Math.ceil(w / T); this.th = Math.ceil(h / T); this.max = bits === 8 ? 255 : 65535;
    this.tiles = tiles ?? new Array(this.tw * this.th).fill(null);
  }
  private alloc(): Arr { return this.bits === 8 ? new Uint8ClampedArray(T * T * this.c) : new Uint16Array(T * T * this.c); }
  /** A copy sharing every tile: what a History step keeps. Both sides copy a tile before changing it. */
  fork(): Plane { this.own = new WeakSet(); return new Plane(this.w, this.h, this.c, this.bits, this.tiles.slice()); }
  /** A tile to read (null = all zero). */
  tile(tx: number, ty: number): Arr | null { return this.tiles[ty * this.tw + tx]; }
  /** A tile to write: made, or copied once since the last fork. */
  wtile(tx: number, ty: number): Arr {
    const k = ty * this.tw + tx; let t = this.tiles[k];
    if (!t) { t = this.alloc(); this.tiles[k] = t; this.own.add(t); return t; }
    if (!this.own.has(t)) { t = t.slice() as Arr; this.tiles[k] = t; this.own.add(t); }
    return t;
  }
  /** Read channel ch at (x, y) as 0..1. */
  get(x: number, y: number, ch: number): number {
    const t = this.tiles[(y >> 6) * this.tw + (x >> 6)]; if (!t) return 0;
    return t[(((y & 63) << 6) + (x & 63)) * this.c + ch] / this.max;
  }
  /** Read the whole pixel (0..1) into out. */
  px(x: number, y: number, out: Float32Array | number[]) {
    const t = this.tiles[(y >> 6) * this.tw + (x >> 6)], c = this.c;
    if (!t) { for (let k = 0; k < c; k++) out[k] = 0; return; }
    const o = (((y & 63) << 6) + (x & 63)) * c, m = 1 / this.max;
    for (let k = 0; k < c; k++) out[k] = t[o + k] * m;
  }
  /** Write the whole pixel (0..1). */
  put(x: number, y: number, v: ArrayLike<number>) {
    const t = this.wtile(x >> 6, y >> 6), o = (((y & 63) << 6) + (x & 63)) * this.c, m = this.max;
    for (let k = 0; k < this.c; k++) t[o + k] = Math.round(Math.min(1, Math.max(0, v[k])) * m);
  }
  /** The whole plane as 0..1 floats (for filters). */
  toFloat(): Float32Array {
    const { w, h, c } = this, out = new Float32Array(w * h * c), m = 1 / this.max;
    for (let ty = 0; ty < this.th; ty++) for (let tx = 0; tx < this.tw; tx++) {
      const t = this.tile(tx, ty); if (!t) continue;
      const x0 = tx * T, y0 = ty * T, xw = Math.min(T, w - x0), yh = Math.min(T, h - y0);
      for (let y = 0; y < yh; y++) { const so = y * T * c, d = ((y0 + y) * w + x0) * c; for (let i = 0; i < xw * c; i++) out[d + i] = t[so + i] * m; }
    }
    return out;
  }
  /** Replace the whole plane from 0..1 floats. Tiles that come out all zero are dropped. */
  fromFloat(f: Float32Array, rect?: Rect) {
    const { w, h, c } = this, m = this.max;
    const r = rect ?? { x: 0, y: 0, w, h };
    const tx0 = Math.max(0, Math.floor(r.x / T)), ty0 = Math.max(0, Math.floor(r.y / T));
    const tx1 = Math.min(this.tw - 1, Math.floor((r.x + r.w - 1) / T)), ty1 = Math.min(this.th - 1, Math.floor((r.y + r.h - 1) / T));
    for (let ty = ty0; ty <= ty1; ty++) for (let tx = tx0; tx <= tx1; tx++) {
      const x0 = tx * T, y0 = ty * T, xw = Math.min(T, w - x0), yh = Math.min(T, h - y0);
      let any = false;
      for (let y = 0; y < yh && !any; y++) { const s = ((y0 + y) * w + x0) * c; for (let i = 0; i < xw * c; i++) if (f[s + i] > 0.5 / m) { any = true; break; } }
      const k = ty * this.tw + tx;
      if (!any) { this.tiles[k] = null; continue; }
      const t = this.wtile(tx, ty);
      for (let y = 0; y < yh; y++) { const s = ((y0 + y) * w + x0) * c, d = y * T * c; for (let i = 0; i < xw * c; i++) t[d + i] = Math.round(Math.min(1, Math.max(0, f[s + i])) * m); }
    }
  }
  /** Is anything painted? */
  empty() { return this.tiles.every((t) => !t); }
  /** Same picture at another bit depth. */
  convert(bits: Bits): Plane { const p = new Plane(this.w, this.h, this.c, bits); p.fromFloat(this.toFloat()); return p; }
  /**
   * A copy scaled by (sx, sy) about (cx, cy), in plane pixels. `smooth` blends neighbours (weighted by coverage, so
   * see-through edges do not turn dark); otherwise the nearest pixel is kept, which suits pixel art.
   */
  scaled(sx: number, sy: number, cx: number, cy: number, smooth: boolean): Plane {
    const { w, h, c } = this, f = this.toFloat(), o = new Float32Array(w * h * c), a = c - 1, sum = new Float32Array(Math.max(1, a));
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const u = (x + 0.5 - cx) / sx + cx, v = (y + 0.5 - cy) / sy + cy, d = (y * w + x) * c;
      if (!smooth) {
        const ix = Math.floor(u), iy = Math.floor(v);
        if (ix >= 0 && iy >= 0 && ix < w && iy < h) for (let k = 0; k < c; k++) o[d + k] = f[(iy * w + ix) * c + k];
        continue;
      }
      const fx = u - 0.5, fy = v - 0.5, x0 = Math.floor(fx), y0 = Math.floor(fy), ax = fx - x0, ay = fy - y0;
      let cover = 0; sum.fill(0);
      for (let t = 0; t < 4; t++) {
        const tx = x0 + (t & 1), ty = y0 + (t >> 1);
        if (tx < 0 || ty < 0 || tx >= w || ty >= h) continue;
        const wt = (t & 1 ? ax : 1 - ax) * (t >> 1 ? ay : 1 - ay), i = (ty * w + tx) * c, al = f[i + a];
        cover += wt * al;
        for (let k = 0; k < a; k++) sum[k] += wt * al * f[i + k];
      }
      if (cover > 0) { for (let k = 0; k < a; k++) o[d + k] = sum[k] / cover; o[d + a] = cover; }
    }
    const n = new Plane(w, h, c, this.bits); n.fromFloat(o); return n;
  }
  /** A copy that keeps only rectangle r; everything outside is see-through. */
  cropped(r: Rect): Plane {
    const { w, h, c } = this, f = this.toFloat();
    const x0 = Math.max(0, r.x), x1 = Math.min(w, r.x + r.w), y0 = Math.max(0, r.y), y1 = Math.min(h, r.y + r.h);
    for (let y = 0; y < h; y++) {
      if (y < y0 || y >= y1 || x1 <= x0) { f.fill(0, y * w * c, (y + 1) * w * c); continue; }
      f.fill(0, y * w * c, (y * w + x0) * c); f.fill(0, (y * w + x1) * c, (y + 1) * w * c);
    }
    const n = new Plane(w, h, c, this.bits); n.fromFloat(f); return n;
  }
  /** A plane filled with one value everywhere. */
  static filled(w: number, h: number, c: number, bits: Bits, v: number[]): Plane {
    const p = new Plane(w, h, c, bits), f = new Float32Array(w * h * c);
    for (let i = 0; i < w * h; i++) for (let k = 0; k < c; k++) f[i * c + k] = v[k];
    p.fromFloat(f); return p;
  }
}

export interface Rect { x: number; y: number; w: number; h: number }
export const unionRect = (a: Rect | null, b: Rect): Rect => {
  if (!a) return { ...b };
  const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
};
export const clipRect = (r: Rect, w: number, h: number): Rect | null => {
  const x0 = Math.max(0, Math.floor(r.x)), y0 = Math.max(0, Math.floor(r.y));
  const x1 = Math.min(w, Math.ceil(r.x + r.w)), y1 = Math.min(h, Math.ceil(r.y + r.h));
  return x1 > x0 && y1 > y0 ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : null;
};
