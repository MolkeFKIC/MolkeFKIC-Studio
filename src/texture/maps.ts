// TEXTURE tab: the maps worked out from others. The normal map comes from Height (Sobel slopes, OpenGL "green up",
// the convention Unity, Blender and the light box share), with any painted or imported Normal laid on top
// (whiteout blend). Wraps at the edges when the set tiles, so tiling sets have no seam in the normal map either.
import { TextureSet, MapId, MAPS, Layer, Blend, newLayer, nv } from './set';
import { Plane } from './plane';
import { flatten } from './composite';
import type { BakeKind } from './bake';

export function normalFromHeight(h: Float32Array, w: number, hh: number, strength: number, wrap: boolean, stride = 4): Float32Array {
  const out = new Float32Array(w * hh * 4);
  const K = strength * w / 256;
  const at = wrap ? (x: number, y: number) => h[((((y % hh) + hh) % hh) * w + (((x % w) + w) % w)) * stride]
    : (x: number, y: number) => h[(Math.min(hh - 1, Math.max(0, y)) * w + Math.min(w - 1, Math.max(0, x))) * stride];
  for (let y = 0; y < hh; y++) for (let x = 0; x < w; x++) {
    const tl = at(x - 1, y - 1), t = at(x, y - 1), tr = at(x + 1, y - 1), l = at(x - 1, y), r = at(x + 1, y), bl = at(x - 1, y + 1), b = at(x, y + 1), br = at(x + 1, y + 1);
    const gx = ((tr + 2 * r + br) - (tl + 2 * l + bl)) / 8, gy = ((bl + 2 * b + br) - (tl + 2 * t + tr)) / 8;
    // image rows run down; the texture's v (green) runs up, so a slope down the picture tilts the normal up
    let nx = -gx * K, ny = gy * K, nz = 1; const L = Math.hypot(nx, ny, nz); nx /= L; ny /= L; nz /= L;
    const i = (y * w + x) * 4; out[i] = nx * 0.5 + 0.5; out[i + 1] = ny * 0.5 + 0.5; out[i + 2] = nz * 0.5 + 0.5; out[i + 3] = 1;
  }
  return out;
}
/** Lay normal b (detail) on normal a (whiteout blend), both encoded 0..1. */
export function combineNormals(a: Float32Array, b: Float32Array): Float32Array {
  const o = new Float32Array(a.length);
  for (let i = 0; i < a.length; i += 4) {
    const ax = a[i] * 2 - 1, ay = a[i + 1] * 2 - 1, az = a[i + 2] * 2 - 1, bx = b[i] * 2 - 1, by = b[i + 1] * 2 - 1, bz = b[i + 2] * 2 - 1;
    let x = ax + bx, y = ay + by, z = az * bz; const L = Math.hypot(x, y, z) || 1; x /= L; y /= L; z /= L;
    o[i] = x * 0.5 + 0.5; o[i + 1] = y * 0.5 + 0.5; o[i + 2] = z * 0.5 + 0.5; o[i + 3] = 1;
  }
  return o;
}
/** The finished normal map of a set (null if it has neither Height nor Normal switched on). */
export function finalNormal(s: TextureSet, cache?: { height?: Float32Array; normal?: Float32Array }): Float32Array | null {
  const hasH = s.maps.includes('height'), hasN = s.maps.includes('normal');
  if (!hasH && !hasN) return null;
  const wrap = s.tile !== 'none';
  const fromH = hasH ? normalFromHeight(cache?.height ?? flatten(s, 'height'), s.w, s.h, s.normalStrength, wrap) : null;
  const extra = hasN ? (cache?.normal ?? flatten(s, 'normal')) : null;
  if (fromH && extra) return combineNormals(fromH, extra);
  return fromH ?? extra;
}

/** Where a bake lands in the set, and how it shows. The data bakes (thickness, position, world normal) arrive hidden,
 *  so they change nothing you see until you use them as a mask or switch them on. */
export interface BakePlan { name: string; map: MapId; blend: Blend; opacity: number; visible: boolean }
export function bakePlan(kind: BakeKind, s: TextureSet): BakePlan {
  switch (kind) {
    case 'ao': return s.maps.includes('ao') ? { name: 'AO (baked)', map: 'ao', blend: 'normal', opacity: 1, visible: true } : { name: 'AO (baked)', map: 'color', blend: 'multiply', opacity: 0.85, visible: true };
    case 'curvature': return { name: 'Curvature (baked)', map: 'color', blend: 'overlay', opacity: 0.7, visible: true };
    case 'thickness': return { name: 'Thickness (baked)', map: 'color', blend: 'normal', opacity: 1, visible: false };
    case 'position': return { name: 'Position (baked)', map: 'color', blend: 'normal', opacity: 1, visible: false };
    case 'worldNormal': return { name: 'World normal (baked)', map: 'color', blend: 'normal', opacity: 1, visible: false };
    case 'normalMap': return { name: 'Normal map (baked)', map: 'normal', blend: 'normal', opacity: 1, visible: true };
  }
}
/** A new layer holding a baked plane: scalar bakes (2 channels) become grey when they go into a colour map. The caller puts it in the set. */
export function bakedLayer(s: TextureSet, kind: BakeKind, baked: Plane): Layer {
  const plan = bakePlan(kind, s), c = MAPS.find((m) => m.id === plan.map)!.c, L = newLayer(s, plan.name);
  let p = baked.bits === s.bits ? baked : baked.convert(s.bits);
  if (p.c !== c) {   // scalar (value, cover) into colour (r, g, b, cover)
    const f = p.toFloat(), o = new Float32Array(s.w * s.h * 4);
    for (let i = 0; i < s.w * s.h; i++) { o[i * 4] = o[i * 4 + 1] = o[i * 4 + 2] = f[i * 2]; o[i * 4 + 3] = f[i * 2 + 1]; }
    p = new Plane(s.w, s.h, 4, s.bits); p.fromFloat(o);
  }
  L.maps[plan.map] = p; L.blend = plan.blend; L.opacity = plan.opacity; L.visible = plan.visible; L.ver = nv();
  return L;
}
