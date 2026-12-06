// TEXTURE tools: projection. A material picture (every map, one size) is laid over the sheet through a move, scale and
// turn round the anchor point, and it can repeat. Paint it everywhere, or only where a polygon, a selection or a quick
// mask says. This is how a smart material or an imported PBR set gets placed on one layer.
import { Layer, MapId, TextureSet, mapInfo } from '../set';
import { Rect } from '../plane';
import { Anchor, Xform, backward } from './anchor';
import { paintInto } from './over';

/** One material as flat pictures: colour maps are w*h*4 (r, g, b, cover), scalar maps w*h*2 (value, cover). */
export interface MaterialPic { w: number; h: number; maps: Partial<Record<MapId, Float32Array>> }
export interface ProjectOpts {
  anchor: Anchor; xf: Xform; repeat: boolean; opacity?: number;
  /** where to paint: coverage over `rect` (0..1, rect-sized), else the whole sheet */
  area?: { rect: Rect; cov: Float32Array } | null; sel?: Uint8Array | null;
  into?: MapId[];
}

const mod = (v: number, n: number) => ((v % n) + n) % n;
/** Bilinear read of one source map at (u, v) in pixels. Returns false when the point lies off the picture and the picture does not repeat. */
function sample(src: Float32Array, c: number, w: number, h: number, u: number, v: number, repeat: boolean, out: number[]): boolean {
  u -= 0.5; v -= 0.5;
  if (!repeat && (u < -0.5 || v < -0.5 || u > w - 0.5 || v > h - 0.5)) return false;
  const x0 = Math.floor(u), y0 = Math.floor(v), fx = u - x0, fy = v - y0;
  for (let k = 0; k < c; k++) out[k] = 0;
  for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) {
    let x = x0 + i, y = y0 + j; const wt = (i ? fx : 1 - fx) * (j ? fy : 1 - fy);
    if (repeat) { x = mod(x, w); y = mod(y, h); } else { x = Math.min(w - 1, Math.max(0, x)); y = Math.min(h - 1, Math.max(0, y)); }
    const o = (y * w + x) * c; for (let k = 0; k < c; k++) out[k] += src[o + k] * wt;
  }
  return true;
}

/** Project the material onto a layer. Returns the changed area. */
export function projectMaterial(s: TextureSet, L: Layer, pic: MaterialPic, o: ProjectOpts): Rect {
  const maps = (o.into ?? (Object.keys(pic.maps) as MapId[])).filter((m) => pic.maps[m] && s.maps.includes(m));
  const rect = o.area?.rect ?? { x: 0, y: 0, w: s.w, h: s.h }, op = o.opacity ?? 1, tmp = [0, 0, 0, 0];
  paintInto(s, L, maps, rect, (x, y) => {
    if (o.sel && !o.sel[y * s.w + x]) return 0;
    const g = o.area ? o.area.cov[(y - rect.y) * rect.w + (x - rect.x)] : 1;
    if (g <= 0) return 0;
    const [u, v] = backward(o.anchor, o.xf, x + 0.5, y + 0.5), first = maps[0], pm = pic.maps[first]!;
    if (!sample(pm, mapInfo(first).c, pic.w, pic.h, u, v, o.repeat, tmp)) return 0;
    return g * op * tmp[mapInfo(first).c - 1];
  }, (m, x, y, out) => {
    const c = mapInfo(m).c, [u, v] = backward(o.anchor, o.xf, x + 0.5, y + 0.5);
    sample(pic.maps[m]!, c, pic.w, pic.h, u, v, o.repeat, tmp);
    // the source cover was folded into the strength by the first map, so every map reads its own value here
    out[0] = tmp[0]; out[1] = c === 4 ? tmp[1] : tmp[0]; out[2] = c === 4 ? tmp[2] : tmp[0];
  });
  return rect;
}
