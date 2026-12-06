// TV Chain stage M: the picture tube, and the step from it to your own (sRGB) screen.
// Tube law: a 2.5 power with a brightness (black level) offset, set so it behaves like the spec's effective
// display gamma at mid grey (spec proposal for gap 25, pending MolkeFKIC's OK). Then the room's light on the glass
// (black floor = peak / contrast), the phosphor colours, overscan, and conversion to sRGB for viewing.
import { SpecTable } from './spec';
import { Planes, Rgb8 } from './planes';
import { ChainSettings } from './settings';
import { rgbToXyz, inv3, mul3, resamplePlane, M3 } from './dsp';
import { W601, H601 } from './pal';
import { PIC_X0, PIC_W } from './camera';

/** The output picture: 4:3 square pixels, 576 lines tall. */
export const OUT_W = 768, OUT_H = 576;
const TUBE = 2.5;
const SRGB709 = { r: [0.64, 0.33], g: [0.30, 0.60], b: [0.15, 0.06], w: [0.3127, 0.3290] };

export const srgbEncode = (v: number) => {
  const c = v <= 0 ? 0 : v >= 1 ? 1 : v;
  return 255 * (c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055);
};
export const srgbDecode = (c8: number) => { const c = c8 / 255; return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };

/** Brightness offset b so that ((V + b) / (1 + b))^2.5 at V = 0.5 equals 0.5^gamma. */
export function brightnessFor(gamma: number) {
  const k = Math.pow(0.5, gamma / TUBE);
  return (k - 0.5) / (1 - k);
}

export function phosphorMatrix(s: SpecTable, which: 'home' | 'ebu'): M3 {
  const id = which === 'home' ? 'M.home_phosphors_philips_a34eac_14' : 'M.studio_monitor_primaries_ebu';
  const p = s.row(id).values as Record<string, number[]>;
  const w = [s.v('M.white_point', 'x'), s.v('M.white_point', 'y')];
  return mul3(inv3(rgbToXyz(SRGB709.r, SRGB709.g, SRGB709.b, SRGB709.w)), rgbToXyz(p.R, p.G, p.B, w));
}

/** The visible window of the 720 x 576 grid after overscan (per-edge fraction). */
export function visible(overscan: number) {
  const f = overscan / 100;
  return { x0: PIC_X0 + PIC_W * f, y0: H601 * f, w: PIC_W * (1 - 2 * f), h: H601 * (1 - 2 * f) };
}

/** sRGB encoding through a 64k table (an 8-bit result, so the table is far finer than the output). */
const SRGB_LUT = (() => { const t = new Uint8ClampedArray(65537); for (let i = 0; i <= 65536; i++) t[i] = Math.round(srgbEncode(i / 65536)); return t; })();
export const srgb8 = (v: number) => SRGB_LUT[v <= 0 ? 0 : v >= 1 ? 65536 : (v * 65536 + 0.5) | 0];

/** Linear display light (Rec. 709 / sRGB primaries) -> 8-bit sRGB pixels. */
export function toRgb8(p: Planes): Rgb8 {
  const data = new Uint8ClampedArray(p.w * p.h * 4);
  for (let i = 0, j = 0; i < p.r.length; i++, j += 4) {
    data[j] = srgb8(p.r[i]); data[j + 1] = srgb8(p.g[i]); data[j + 2] = srgb8(p.b[i]); data[j + 3] = 255;
  }
  return { width: p.w, height: p.h, data };
}
/** Linear display light -> 16-bit sRGB, RGB interleaved (for 16-bit PNG sequences). */
export function toRgb16(p: Planes): Uint16Array {
  const out = new Uint16Array(p.w * p.h * 3);
  for (let i = 0, j = 0; i < p.r.length; i++, j += 3) {
    out[j] = Math.round(srgbEncode(p.r[i]) * 257); out[j + 1] = Math.round(srgbEncode(p.g[i]) * 257); out[j + 2] = Math.round(srgbEncode(p.b[i]) * 257);
  }
  return out;
}

function crop(p: Planes, overscan: number): Planes {
  const v = visible(overscan);
  const f = (pl: Float32Array) => resamplePlane(pl, W601, H601, OUT_W, OUT_H, v.x0, v.y0, v.w, v.h);
  return { w: OUT_W, h: OUT_H, r: f(p.r), g: f(p.g), b: f(p.b) };
}

/** Stage M. In: R'G'B' signal on the 720 x 576 grid. Out: the light the tube gives off, as linear Rec. 709 / sRGB
 *  values relative to peak white (768 x 576, 4:3 square pixels). */
export function crt(sig: Planes, s: SpecTable, set: ChainSettings): Planes {
  const M = set.M;
  const v = crop(sig, M.overscan);
  const b = brightnessFor(M.gamma);
  const floor = 1 / Math.max(1.001, M.contrast - 1);
  const m = phosphorMatrix(s, M.phosphors);
  // tube law + room light, tabulated over the signal range -0.5 .. 1.5 (8193 steps, linear between)
  const LO = -0.5, SPAN = 2, N = 8192, tab = new Float32Array(N + 2);
  for (let k = 0; k <= N + 1; k++) {
    const x = LO + (k / N) * SPAN, t = (x + b) / (1 + b);
    tab[k] = ((t <= 0 ? 0 : Math.pow(t, TUBE)) + floor) / (1 + floor);
  }
  const law = (x: number) => {
    const f = ((x < LO ? LO : x > LO + SPAN ? LO + SPAN : x) - LO) / SPAN * N, k = f | 0;
    return tab[k] + (tab[k + 1] - tab[k]) * (f - k);
  };
  for (let i = 0; i < v.r.length; i++) {
    const r = law(v.r[i]), g = law(v.g[i]), bb = law(v.b[i]);
    v.r[i] = m[0][0] * r + m[0][1] * g + m[0][2] * bb;
    v.g[i] = m[1][0] * r + m[1][1] * g + m[1][2] * bb;
    v.b[i] = m[2][0] * r + m[2][1] * g + m[2][2] * bb;
  }
  return v;
}

/** With the screen stage switched off: the signal's values shown as they are (as if they were sRGB values). */
export function signalView(sig: Planes, overscan: number): Planes {
  const v = crop(sig, overscan);
  for (const pl of [v.r, v.g, v.b]) for (let i = 0; i < pl.length; i++) pl[i] = srgbDecode(255 * Math.min(1, Math.max(0, pl[i])));
  return v;
}

/** The "before" picture: scene light framed the same way, for your screen with no TV chain at all (linear). */
export function sceneView(lin: Planes, overscan: number): Planes {
  return crop(lin, overscan);
}
