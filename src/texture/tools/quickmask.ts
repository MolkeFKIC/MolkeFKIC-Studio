// TEXTURE tools: quick mask. Paint a see-through red overlay where you want to work, then turn it into a selection or a
// layer mask. White (1) = in the mask.
import { Layer, nv } from '../set';
import { Plane, Bits } from '../plane';

export class QuickMask {
  v: Float32Array;
  /** Goes up on every change, so a cached picture of the mask knows when it is old. */
  ver = 0;
  constructor(readonly w: number, readonly h: number) { this.v = new Float32Array(w * h); }
  /** A soft round dab. erase takes the mask away. hardness 0..1. */
  dab(cx: number, cy: number, radius: number, hardness: number, erase = false, amount = 1) {
    this.ver++;
    const r = Math.max(0.5, radius), x0 = Math.max(0, Math.floor(cx - r)), x1 = Math.min(this.w - 1, Math.ceil(cx + r));
    const y0 = Math.max(0, Math.floor(cy - r)), y1 = Math.min(this.h - 1, Math.ceil(cy + r)), hd = Math.min(0.999, Math.max(0, hardness));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy) / r; if (d >= 1) continue;
      const a = (d <= hd ? 1 : 1 - (d - hd) / (1 - hd)) * amount, i = y * this.w + x;
      this.v[i] = erase ? Math.max(0, this.v[i] - a) : Math.min(1, this.v[i] + a * (1 - this.v[i]));
    }
  }
  /** A line of dabs from one point to the next. */
  line(x0: number, y0: number, x1: number, y1: number, radius: number, hardness: number, erase = false) {
    const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / Math.max(1, radius * 0.25)));
    for (let k = 0; k <= n; k++) this.dab(x0 + (x1 - x0) * k / n, y0 + (y1 - y0) * k / n, radius, hardness, erase);
  }
  invert() { this.ver++; for (let i = 0; i < this.v.length; i++) this.v[i] = 1 - this.v[i]; }
  clear() { this.v.fill(0); }
  /** Start from an existing selection (1 = chosen). */
  fromSelection(sel: Uint8Array) { for (let i = 0; i < this.v.length; i++) this.v[i] = sel[i] ? 1 : 0; }
  /** 1 where the mask is at least `threshold`: what the Islands selection and the brush's "may paint" test use. */
  toSelection(threshold = 0.5): Uint8Array { const o = new Uint8Array(this.v.length); for (let i = 0; i < o.length; i++) o[i] = this.v[i] >= threshold ? 1 : 0; return o; }
  /** A layer-mask plane (value, cover). */
  toPlane(bits: Bits): Plane { const p = new Plane(this.w, this.h, 2, bits), f = new Float32Array(this.w * this.h * 2); for (let i = 0; i < this.v.length; i++) { f[i * 2] = this.v[i]; f[i * 2 + 1] = 1; } p.fromFloat(f); return p; }
  /** Put the mask on a layer. 'replace' swaps any old mask; 'multiply' keeps only where both agree. */
  toLayerMask(L: Layer, bits: Bits, how: 'replace' | 'multiply' = 'replace') {
    if (how === 'multiply' && L.mask) { const f = L.mask.toFloat(); for (let i = 0; i < this.v.length; i++) f[i * 2] *= this.v[i]; L.mask.fromFloat(f); }
    else L.mask = this.toPlane(bits);
    L.ver = nv();
  }
  /** Red overlay for the screen, RGBA 0..1: strength 0.5 is the usual quick mask look. */
  overlay(strength = 0.5): Float32Array { const o = new Float32Array(this.v.length * 4); for (let i = 0; i < this.v.length; i++) { o[i * 4] = 1; o[i * 4 + 3] = this.v[i] * strength; } return o; }
}
