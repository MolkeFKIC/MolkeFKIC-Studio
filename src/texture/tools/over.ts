// TEXTURE tools: shared helpers. Layer planes hold straight alpha: colour maps (r, g, b, cover), scalar maps (value, cover).
import { Layer, MapId, TextureSet, mapInfo, planeOf, nv } from '../set';

/** Lay `val` (colour rgb or scalar [v]) over pixel `px` with strength `a`. Straight alpha, so see-through edges stay clean. */
export function overPixel(c: number, px: Float32Array, val: ArrayLike<number>, a: number) {
  const ci = c - 1, cover = px[ci], out = a + cover * (1 - a);
  if (out <= 0) return;
  for (let k = 0; k < ci; k++) px[k] = (val[Math.min(k, val.length - 1)] * a + px[k] * cover * (1 - a)) / out;
  px[ci] = out;
}

/** Paint `value(x, y)` into one layer, per pixel strength `amount(x, y)` (0 skips). Only the pixels in `rect` are visited. */
export function paintInto(s: TextureSet, L: Layer, maps: MapId[], rect: { x: number; y: number; w: number; h: number },
  amount: (x: number, y: number) => number, value: (m: MapId, x: number, y: number, out: number[]) => void) {
  const px = new Float32Array(4), v = [0, 0, 0];
  const x1 = Math.min(s.w, rect.x + rect.w), y1 = Math.min(s.h, rect.y + rect.h);
  for (const m of maps) {
    const p = planeOf(s, L, m), c = mapInfo(m).c;
    for (let y = Math.max(0, rect.y); y < y1; y++) for (let x = Math.max(0, rect.x); x < x1; x++) {
      const a = amount(x, y); if (a <= 0) continue;
      value(m, x, y, v);
      p.px(x, y, px); overPixel(c, px, v, Math.min(1, a)); p.put(x, y, px);
    }
  }
  L.ver = nv();
}
