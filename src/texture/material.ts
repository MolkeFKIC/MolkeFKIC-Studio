// TEXTURE tab: the material bench. One photo in, a full PBR set out: de-lit colour, height, normal (made from height
// on export and in the light box), ambient occlusion, edges, roughness and metal by colour pick. The approach follows
// Materialize (Bounding Box Software, GPL-3; this is fresh code, not theirs): height is the photo's light, split into
// seven detail bands from fine to broad, each with its own weight, so you can keep the cracks and drop the lighting.
import { blur } from './filters';
import { lum } from './composite';

export interface MatOpts {
  delight: number;            // 0..1: take out broad light and shade
  bands: number[];            // 7 weights, fine to broad (1, 2, 4, 8, 16, 32, 64 px)
  heightContrast: number; heightBias: number; invertHeight: boolean;
  aoSpread: number; aoStrength: number;
  roughBase: number; roughFromLight: number; roughContrast: number; invertRough: boolean;
  metalColour: number[] | null; metalTolerance: number; metalSoft: number;
  edgeStrength: number;       // edges (convex) brighten the colour a little: worn highlights
}
export const MAT_DEFAULT: MatOpts = {
  delight: 0.6, bands: [0.6, 1, 1, 0.8, 0.5, 0.25, 0.1], heightContrast: 1, heightBias: 0, invertHeight: false,
  aoSpread: 12, aoStrength: 0.8, roughBase: 0.65, roughFromLight: 0.35, roughContrast: 1, invertRough: false,
  metalColour: null, metalTolerance: 0.12, metalSoft: 0.08, edgeStrength: 0,
};
export const BAND_RADII = [1, 2, 4, 8, 16, 32, 64];
export interface MatOut { color: Float32Array; height: Float32Array; rough: Float32Array; metal: Float32Array; ao: Float32Array; edges: Float32Array; report: string[] }

/** Make every map from a photo (w*h*4, 0..1 sRGB). Scalars come back as (value, cover = 1) pairs, ready for a layer. */
export function makeMaterial(src: Float32Array, w: number, h: number, o: MatOpts, wrap: boolean): MatOut {
  const n = w * h, L = new Float32Array(n);
  for (let i = 0; i < n; i++) L[i] = lum(src[i * 4], src[i * 4 + 1], src[i * 4 + 2]);
  const big = Math.max(8, Math.min(w, h) / 6);
  // de-light: divide out the broad light, keep the average brightness
  const broad = blur(L, w, h, 1, big, wrap);
  let mean = 0; for (let i = 0; i < n; i++) mean += L[i]; mean /= n || 1;
  const color = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    const k = 1 + o.delight * ((mean / Math.max(0.02, broad[i])) - 1);
    for (let c = 0; c < 3; c++) color[i * 4 + c] = Math.min(1, src[i * 4 + c] * k);
    color[i * 4 + 3] = 1;
  }
  const Ld = new Float32Array(n); for (let i = 0; i < n; i++) Ld[i] = lum(color[i * 4], color[i * 4 + 1], color[i * 4 + 2]);
  // height: weighted band-pass levels (difference of blurs), then normalised
  const hgt = new Float32Array(n);
  let prev = Ld, wsum = 0;
  for (let b = 0; b < 7; b++) {
    const nb = blur(Ld, w, h, 1, BAND_RADII[b], wrap), wt = o.bands[b] ?? 0;
    if (wt) { for (let i = 0; i < n; i++) hgt[i] += (prev[i] - nb[i]) * wt; wsum += wt; }
    prev = nb;
  }
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < n; i++) { if (hgt[i] < lo) lo = hgt[i]; if (hgt[i] > hi) hi = hgt[i]; }
  const span = Math.max(1e-6, Math.max(Math.abs(lo), Math.abs(hi)));
  for (let i = 0; i < n; i++) { let v = hgt[i] / span * 0.5 * o.heightContrast; if (o.invertHeight) v = -v; hgt[i] = Math.min(1, Math.max(0, 0.5 + v + o.heightBias)); }
  // ambient occlusion: how far each point sits below its surroundings
  const around = blur(hgt, w, h, 1, o.aoSpread, wrap), around2 = blur(hgt, w, h, 1, o.aoSpread / 3, wrap);
  const ao = new Float32Array(n);
  for (let i = 0; i < n; i++) { const d = Math.max(0, around[i] - hgt[i]) + Math.max(0, around2[i] - hgt[i]) * 0.5; ao[i] = Math.max(0, 1 - d * 4 * o.aoStrength); }
  // edges (convex): above the close surroundings
  const near = blur(hgt, w, h, 1, 2, wrap), edges = new Float32Array(n);
  for (let i = 0; i < n; i++) edges[i] = Math.min(1, Math.max(0, (hgt[i] - near[i]) * 12));
  if (o.edgeStrength) for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) color[i * 4 + c] = Math.min(1, color[i * 4 + c] + edges[i] * o.edgeStrength * 0.4);
  // metal by colour pick
  const metal = new Float32Array(n);
  if (o.metalColour) {
    const [mr, mg, mb] = o.metalColour;
    for (let i = 0; i < n; i++) { const d = Math.hypot(src[i * 4] - mr, src[i * 4 + 1] - mg, src[i * 4 + 2] - mb) / 1.732;
      metal[i] = d <= o.metalTolerance ? 1 : d >= o.metalTolerance + o.metalSoft ? 0 : 1 - (d - o.metalTolerance) / Math.max(1e-4, o.metalSoft); }
  }
  // roughness: base, darker (crevices, dirt) = rougher, shiny metal smoother
  const rough = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let v = o.roughBase + (0.5 - Ld[i]) * o.roughFromLight * 2; v = 0.5 + (v - 0.5) * o.roughContrast; if (o.invertRough) v = 1 - v;
    v = v * (1 - metal[i] * 0.55);
    rough[i] = Math.min(1, Math.max(0.02, v));
  }
  // the PBR check
  const report: string[] = [];
  let dark = 0, bright = 0, midMetal = 0;
  for (let i = 0; i < n; i++) {
    const l = Ld[i] * 255; if (metal[i] < 0.5) { if (l < 30) dark++; if (l > 240) bright++; }
    if (metal[i] > 0.1 && metal[i] < 0.9) midMetal++;
  }
  const pc = (k: number) => Math.round(k / n * 100);
  report.push(dark / n > 0.02 ? `${pc(dark)} % of the colour is darker than real surfaces get (sRGB 30): raise De-light or brighten.` : 'Colour darks are in the real-world range.');
  report.push(bright / n > 0.02 ? `${pc(bright)} % of the colour is brighter than real surfaces get (sRGB 240): bring it down a little.` : 'Colour lights are in the real-world range.');
  if (o.metalColour) report.push(midMetal / n > 0.05 ? `${pc(midMetal)} % of the metal map is in between: real things are metal or not; narrow the softness.` : 'Metal is clean: nearly all black or white.');
  const pack = (a: Float32Array) => { const p = new Float32Array(n * 2); for (let i = 0; i < n; i++) { p[i * 2] = a[i]; p[i * 2 + 1] = 1; } return p; };
  return { color, height: pack(hgt), rough: pack(rough), metal: pack(metal), ao: pack(ao), edges: pack(edges), report };
}
