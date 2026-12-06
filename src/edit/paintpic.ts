// EDIT mode: a paint picture as the vision mixer's key signal (kept on its own so the tests can use it without the
// desktop app's readers).
import type { KeyPlanes } from '../chain/extras/caption';
import { W601, H601 } from '../chain/pal';

/** A paint picture (the frame store's own 720 x 576, keyed) straight onto the Rec. 601 grid: one sample each. A
 *  PAINT layer of its own size (sent with its shape, Incoming.place) is spread over the 4:3 picture area instead
 *  (bilinear, straight alpha); its shape then puts it where it sat. */
export function paintPlanes(d: Uint8ClampedArray | Uint8Array, w: number, h: number): KeyPlanes {
  const n = W601 * H601, k: KeyPlanes = { w: W601, h: H601, r: new Float32Array(n), g: new Float32Array(n), b: new Float32Array(n), a: new Float32Array(n) };
  if (w !== W601 || h !== H601) {
    const X0 = 9, PW = 702;
    for (let y = 0; y < H601; y++) {
      const sy = Math.min(h - 1, Math.max(0, (y + 0.5) * h / H601 - 0.5)), y0 = Math.floor(sy), y1 = Math.min(h - 1, y0 + 1), fy = sy - y0;
      for (let x = 0; x < PW; x++) {
        const sx = Math.min(w - 1, Math.max(0, (x + 0.5) * w / PW - 0.5)), x0 = Math.floor(sx), x1 = Math.min(w - 1, x0 + 1), fx = sx - x0;
        let r = 0, g = 0, b = 0, a = 0;
        for (const [xx, yy, wt] of [[x0, y0, (1 - fx) * (1 - fy)], [x1, y0, fx * (1 - fy)], [x0, y1, (1 - fx) * fy], [x1, y1, fx * fy]] as const) {
          const j = (yy * w + xx) * 4, al = d[j + 3] / 255 * wt;
          r += d[j] / 255 * al; g += d[j + 1] / 255 * al; b += d[j + 2] / 255 * al; a += al;
        }
        const i = y * W601 + X0 + x;
        if (a > 0) { k.r[i] = r / a; k.g[i] = g / a; k.b[i] = b / a; k.a[i] = Math.min(1, a); }
      }
    }
    return k;
  }
  const cw = Math.min(w, W601), ch = Math.min(h, H601);
  for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) {
    const i = y * W601 + x, j = (y * w + x) * 4;
    k.r[i] = d[j] / 255; k.g[i] = d[j + 1] / 255; k.b[i] = d[j + 2] / 255; k.a[i] = d[j + 3] / 255;
  }
  return k;
}
