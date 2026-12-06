// TEXTURE tools: levels on a layer map. Black point, white point and gamma, then the output range, for colour and for
// the scalar maps (height, roughness, metal, AO), or for the layer's mask. This changes the pixels in place (the
// Levels adjustment layer does the same sum without touching them).
import { Layer, MapId, TextureSet, nv } from '../set';
import { Plane } from '../plane';

export interface Levels { inLo: number; inHi: number; gamma: number; outLo: number; outHi: number }
export const LEVELS_NONE: Levels = { inLo: 0, inHi: 1, gamma: 1, outLo: 0, outHi: 1 };
export const levelsValue = (v: number, p: Levels) => {
  const t = Math.min(1, Math.max(0, (v - p.inLo) / ((p.inHi - p.inLo) || 1e-6)));
  return p.outLo + Math.pow(t, 1 / (p.gamma || 1)) * (p.outHi - p.outLo);
};

/** Stretch the darkest and lightest `clip` fraction of what is painted to black and white. */
export function autoLevels(values: ArrayLike<number>, clip = 0.005): Levels {
  const bins = new Uint32Array(256); let n = 0;
  for (let i = 0; i < values.length; i++) { bins[Math.min(255, Math.max(0, Math.round(values[i] * 255)))]++; n++; }
  if (!n) return { ...LEVELS_NONE };
  let lo = 0, hi = 255, a = 0;
  for (; lo < 255; lo++) { a += bins[lo]; if (a > n * clip) break; }
  a = 0; for (; hi > 0; hi--) { a += bins[hi]; if (a > n * clip) break; }
  return hi > lo ? { ...LEVELS_NONE, inLo: lo / 255, inHi: hi / 255 } : { ...LEVELS_NONE };
}

/** Apply levels to one map of a layer, or to its mask (m = 'mask'). Only pixels with `sel` set change when a selection is given. Colour keeps its see-through. */
export function levelsLayer(s: TextureSet, L: Layer, m: MapId | 'mask', p: Levels, sel?: Uint8Array | null): boolean {
  const pl: Plane | null | undefined = m === 'mask' ? L.mask : L.maps[m];
  if (!pl) return false;
  const c = pl.c, nch = c === 4 ? 3 : 1, f = pl.toFloat(), cov = c - 1;
  for (let i = 0; i < s.w * s.h; i++) {
    if (sel && !sel[i]) continue;
    if (c === 2 && m !== 'mask' && f[i * c + cov] <= 0) continue;   // never painted: leave see-through alone
    if (c === 4 && f[i * c + cov] <= 0) continue;
    for (let k = 0; k < nch; k++) f[i * c + k] = levelsValue(f[i * c + k], p);
  }
  pl.fromFloat(f); L.ver = nv();
  return true;
}
