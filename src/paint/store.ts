// The frame store: pictures kept the way the TV machine kept them.
// 720 x 576, Y Cb Cr 4:2:2 at 8 bits (studio levels, ITU-R 601), plus an 8-bit key.
// Sources: Bravo spec "ITU-R 601 4:2:2:4 8 bits (Y, Cr, Cb and Key)"; V-Series "4:2:2 ... CCIR 601".
// Colour (Cb, Cr) is stored once for each pair of pixels across, so hard colour edges bleed a little.

export const PW = 720, PH = 576;
/** One stored pixel is this many times wider than tall on a 4:3 screen (768 / 720). [check: 702 active] */
export const PA = 768 / 720;

export type YCC = [number, number, number];

export function rgbToYcc(r: number, g: number, b: number): YCC {
  r /= 255; g /= 255; b /= 255;
  return [16 + 65.481 * r + 128.553 * g + 24.966 * b,
    128 - 37.797 * r - 74.203 * g + 112 * b,
    128 + 112 * r - 93.786 * g - 18.214 * b];
}
export function yccToRgb(y: number, cb: number, cr: number): [number, number, number] {
  const Y = 1.164383 * (y - 16), u = cb - 128, v = cr - 128;
  return [Y + 1.596027 * v, Y - 0.391762 * u - 0.812968 * v, Y + 2.017232 * u];
}
export function hexToYcc(hex: string): YCC {
  const n = parseInt(hex.slice(1), 16);
  return rgbToYcc(n >> 16, (n >> 8) & 255, n & 255);
}
export function yccToHex(c: YCC) {
  const [r, g, b] = yccToRgb(...c).map((v) => Math.max(0, Math.min(255, Math.round(v))));
  return '#' + ((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1);
}

const clamp8 = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : v);
/** 8-bit rounding with a random threshold, so very thin airbrush coats still build up. */
const q = (v: number) => clamp8(Math.floor(v + Math.random()));

/** How a dab changes the picture. */
export type Mix = 'paint' | 'wash' | 'shade' | 'key';

export class Store {
  readonly w: number; readonly h: number;
  Y: Uint8Array; Cb: Uint8Array; Cr: Uint8Array; K: Uint8Array;
  constructor(w = PW, h = PH) {
    this.w = w; this.h = h;
    this.Y = new Uint8Array(w * h).fill(16);
    this.Cb = new Uint8Array((w >> 1) * h).fill(128);
    this.Cr = new Uint8Array((w >> 1) * h).fill(128);
    this.K = new Uint8Array(w * h);
  }
  clone() {
    const s = new Store(this.w, this.h);
    s.Y.set(this.Y); s.Cb.set(this.Cb); s.Cr.set(this.Cr); s.K.set(this.K);
    return s;
  }
  copyFrom(o: Store) { this.Y.set(o.Y); this.Cb.set(o.Cb); this.Cr.set(o.Cr); this.K.set(o.K); }

  fill(c: YCC, key: number) {
    this.Y.fill(Math.round(c[0])); this.Cb.fill(Math.round(c[1])); this.Cr.fill(Math.round(c[2])); this.K.fill(key);
  }

  /** The colour at one pixel (the pair's stored colour, as the store holds it). */
  get(x: number, y: number): YCC {
    x = Math.max(0, Math.min(this.w - 1, Math.round(x))); y = Math.max(0, Math.min(this.h - 1, Math.round(y)));
    const c = y * (this.w >> 1) + (x >> 1);
    return [this.Y[y * this.w + x], this.Cb[c], this.Cr[c]];
  }

  /**
   * Blend `colour` into a box of the picture. `cover(x, y)` gives 0..1 for each pixel.
   * paint: brightness and colour; wash: colour fully, brightness only a little (detail kept);
   * shade: brightness only; key: changes nothing but the key.
   * The box is widened to whole pixel pairs so 4:2:2 colour is re-averaged per pair.
   */
  blend(x0: number, y0: number, x1: number, y1: number, colour: YCC, mix: Mix, washLuma: number,
    cover: (x: number, y: number) => number, writeKey = true) {
    x0 = Math.max(0, Math.floor(x0) & ~1); y0 = Math.max(0, Math.floor(y0));
    x1 = Math.min(this.w - 1, Math.ceil(x1) | 1); y1 = Math.min(this.h - 1, Math.ceil(y1));
    const hw = this.w >> 1;
    const [cy, ccb, ccr] = colour;
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x < x1; x += 2) {
        const a0 = cover(x, y), a1 = cover(x + 1, y);
        if (a0 <= 0 && a1 <= 0) continue;
        const i = y * this.w + x, c = y * hw + (x >> 1);
        const cb = this.Cb[c], cr = this.Cr[c];
        let ya = a0, yb = a1, ca = a0, cbw = a1;
        if (mix === 'wash') { ya *= washLuma; yb *= washLuma; }
        else if (mix === 'shade') { ca = 0; cbw = 0; }
        if (mix !== 'key') {
          if (ya > 0) this.Y[i] = q(this.Y[i] + (cy - this.Y[i]) * ya);
          if (yb > 0) this.Y[i + 1] = q(this.Y[i + 1] + (cy - this.Y[i + 1]) * yb);
          const ca2 = (ca + cbw) / 2;
          if (ca2 > 0) {
            this.Cb[c] = q(cb + (ccb - cb) * ca2);
            this.Cr[c] = q(cr + (ccr - cr) * ca2);
          }
        }
        if (writeKey && (mix === 'paint' || mix === 'key')) {
          if (a0 > 0) this.K[i] = q(this.K[i] + (255 - this.K[i]) * a0);
          if (a1 > 0) this.K[i + 1] = q(this.K[i + 1] + (255 - this.K[i + 1]) * a1);
        }
      }
    }
  }

  /** The eraser: move a box of the picture (colour and key) back towards `src` by `cover(x, y)` (0..1).
   *  Colour is re-averaged per pixel pair, as `blend` does, so the 4:2:2 store stays honest. */
  reveal(src: Store, x0: number, y0: number, x1: number, y1: number, cover: (x: number, y: number) => number) {
    x0 = Math.max(0, Math.floor(x0) & ~1); y0 = Math.max(0, Math.floor(y0));
    x1 = Math.min(this.w - 1, Math.ceil(x1) | 1); y1 = Math.min(this.h - 1, Math.ceil(y1));
    const hw = this.w >> 1;
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x < x1; x += 2) {
        const a0 = cover(x, y), a1 = cover(x + 1, y);
        if (a0 <= 0 && a1 <= 0) continue;
        const i = y * this.w + x, c = y * hw + (x >> 1);
        if (a0 > 0) { this.Y[i] = q(this.Y[i] + (src.Y[i] - this.Y[i]) * a0); this.K[i] = q(this.K[i] + (src.K[i] - this.K[i]) * a0); }
        if (a1 > 0) { this.Y[i + 1] = q(this.Y[i + 1] + (src.Y[i + 1] - this.Y[i + 1]) * a1); this.K[i + 1] = q(this.K[i + 1] + (src.K[i + 1] - this.K[i + 1]) * a1); }
        const am = (Math.max(0, a0) + Math.max(0, a1)) / 2;
        if (am > 0) { this.Cb[c] = q(this.Cb[c] + (src.Cb[c] - this.Cb[c]) * am); this.Cr[c] = q(this.Cr[c] + (src.Cr[c] - this.Cr[c]) * am); }
      }
    }
  }

  /** Lay an RGBA picture (same size as the store) over it, as a cut-out is stuck down. */
  stick(rgba: Uint8ClampedArray, protect?: (x: number, y: number) => number) {
    const hw = this.w >> 1;
    for (let y = 0; y < this.h; y++) {
      for (let x = 0; x < this.w; x += 2) {
        const k0 = (y * this.w + x) * 4, k1 = k0 + 4;
        let a0 = rgba[k0 + 3] / 255, a1 = rgba[k1 + 3] / 255;
        if (protect) { a0 *= protect(x, y); a1 *= protect(x + 1, y); }
        if (a0 <= 0 && a1 <= 0) continue;
        const p0 = rgbToYcc(rgba[k0], rgba[k0 + 1], rgba[k0 + 2]);
        const p1 = rgbToYcc(rgba[k1], rgba[k1 + 1], rgba[k1 + 2]);
        const i = y * this.w + x, c = y * hw + (x >> 1);
        this.Y[i] = q(this.Y[i] + (p0[0] - this.Y[i]) * a0);
        this.Y[i + 1] = q(this.Y[i + 1] + (p1[0] - this.Y[i + 1]) * a1);
        const at = a0 + a1;
        if (at > 0) {
          const ccb = (p0[1] * a0 + p1[1] * a1) / at, ccr = (p0[2] * a0 + p1[2] * a1) / at;
          const am = at / 2;
          this.Cb[c] = q(this.Cb[c] + (ccb - this.Cb[c]) * am);
          this.Cr[c] = q(this.Cr[c] + (ccr - this.Cr[c]) * am);
        }
        this.K[i] = q(this.K[i] + (255 - this.K[i]) * a0);
        this.K[i + 1] = q(this.K[i + 1] + (255 - this.K[i + 1]) * a1);
      }
    }
  }

  /** Lay a picture over this one where the picture's key is set (key 255 hides what is under it, key 0 shows it all).
   *  Used when a layer sits under the picture. Colour is shared by each pixel pair, as the store keeps it. */
  over(p: Store) {
    const hw = this.w >> 1;
    for (let y = 0; y < this.h; y++) {
      for (let x = 0; x < this.w; x += 2) {
        const i = y * this.w + x, c = y * hw + (x >> 1);
        const k0 = p.K[i] / 255, k1 = p.K[i + 1] / 255;
        if (k0 <= 0 && k1 <= 0) continue;
        this.Y[i] = Math.round(this.Y[i] + (p.Y[i] - this.Y[i]) * k0);
        this.Y[i + 1] = Math.round(this.Y[i + 1] + (p.Y[i + 1] - this.Y[i + 1]) * k1);
        const am = (k0 + k1) / 2;
        this.Cb[c] = Math.round(this.Cb[c] + (p.Cb[c] - this.Cb[c]) * am);
        this.Cr[c] = Math.round(this.Cr[c] + (p.Cr[c] - this.Cr[c]) * am);
        this.K[i] = Math.round(this.K[i] + (255 - this.K[i]) * k0);
        this.K[i + 1] = Math.round(this.K[i + 1] + (255 - this.K[i + 1]) * k1);
      }
    }
  }

  /** Load an RGB picture (already 720 x 576) as if frozen from a video input. */
  loadRGBA(rgba: Uint8ClampedArray) {
    const hw = this.w >> 1;
    for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x += 2) {
      const k = (y * this.w + x) * 4;
      const p0 = rgbToYcc(rgba[k], rgba[k + 1], rgba[k + 2]), p1 = rgbToYcc(rgba[k + 4], rgba[k + 5], rgba[k + 6]);
      const i = y * this.w + x, c = y * hw + (x >> 1);
      this.Y[i] = Math.round(p0[0]); this.Y[i + 1] = Math.round(p1[0]);
      this.Cb[c] = Math.round((p0[1] + p1[1]) / 2); this.Cr[c] = Math.round((p0[2] + p1[2]) / 2);
      this.K[i] = this.K[i + 1] = 255;
    }
  }

  /** Back to RGBA for the screen and exports. Colour is interpolated between pairs (as a 4:2:2 decoder does). */
  toRGBA(out: Uint8ClampedArray, keyAsAlpha = false) {
    const hw = this.w >> 1;
    for (let y = 0; y < this.h; y++) {
      for (let x = 0; x < this.w; x++) {
        const i = y * this.w + x, c = y * hw + (x >> 1);
        let cb = this.Cb[c], cr = this.Cr[c];
        if (x & 1 && (x >> 1) + 1 < hw) { cb = (cb + this.Cb[c + 1]) / 2; cr = (cr + this.Cr[c + 1]) / 2; }
        const [r, g, b] = yccToRgb(this.Y[i], cb, cr);
        const k = i * 4;
        out[k] = r; out[k + 1] = g; out[k + 2] = b; out[k + 3] = keyAsAlpha ? this.K[i] : 255;
      }
    }
  }
}
