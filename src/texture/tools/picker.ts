// TEXTURE tools: the material picker. Click a spot and take every map there (colour, roughness, metal, height...) as one
// material that a brush or a fill can paint with, like Substance's material picker.
import { Brush, BRUSH_DEFAULT } from '../brush';
import { composite } from '../composite';
import { MapId, TextureSet, mapInfo } from '../set';

export type Picked = Partial<Record<MapId, number[]>>;

/** The flattened value of every switched-on map at (x, y), averaged over a (2r+1) square. Colour maps give [r, g, b], scalar maps [v]. */
export function pickMaterial(s: TextureSet, x: number, y: number, radius = 0, upTo?: number): Picked {
  const out: Picked = {}, r = Math.max(0, Math.floor(radius));
  // composite() writes at (y * width + x); a one pixel wide proxy keeps the scratch buffer tiny instead of a whole sheet
  const proxy = { ...s, w: 1 }, buf = new Float32Array((s.h + s.w + 2) * 4);
  const x0 = Math.max(0, x - r), x1 = Math.min(s.w - 1, x + r), y0 = Math.max(0, y - r), y1 = Math.min(s.h - 1, y + r);
  for (const m of s.maps) {
    const c = mapInfo(m).c, acc = [0, 0, 0]; let n = 0;
    for (let yy = y0; yy <= y1; yy++) for (let xx = x0; xx <= x1; xx++) {
      composite(proxy, m, buf, { x: xx, y: yy, w: 1, h: 1 }, { upTo });
      const i = (yy + xx) * 4; for (let k = 0; k < 3; k++) acc[k] += buf[i + k]; n++;
    }
    out[m] = c === 2 ? [acc[0] / n] : [acc[0] / n, acc[1] / n, acc[2] / n];
  }
  return out;
}

/** A brush that paints the picked material (every map it has), on top of any base brush. */
export function materialBrush(base: Brush, picked: Picked): Brush {
  return { ...BRUSH_DEFAULT, ...base, tool: 'paint', into: Object.keys(picked) as MapId[], mat: picked };
}
