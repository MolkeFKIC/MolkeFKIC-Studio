// TV Chain extra: noise plates for Unity. The chain's noise on its own (camera noise, film grain, tape noise,
// reception snow, VHS noise and dropouts), as a numbered sequence the game can lay over its picture.
// How: a flat grey scene goes through the look twice, once as it is and once with every noise source switched off.
// plate = noisy - clean, in the screen's sRGB values (the clean one at the same place in PAL's 4-frame sequence). Made at three greys (shadow, mid, highlight) because the
// chain's noise changes with brightness (gamma, knee and coring). Nothing in the look itself is changed.
import { ChainSettings } from '../settings';
import { LinearImage } from '../exr';
import { xspec } from './xspec';

export type PlateLevel = 'shadow' | 'mid' | 'highlight';
export const PLATE_LEVELS: PlateLevel[] = ['shadow', 'mid', 'highlight'];
export const plateScene = (level: PlateLevel) => xspec.v('X.noise_plate_levels', level);
export const PLATE_OFFSET = xspec.num('X.noise_plate_encoding');

/** A flat grey scene in linear light (the chain frames it like any picture). */
export function flatScene(v: number, w = 768, h = 576): LinearImage {
  const n = w * h, f = () => new Float32Array(n).fill(v);
  return { width: w, height: h, r: f(), g: f(), b: f(), source: `flat grey ${v}`, hdr: true };
}

/** The same look with every random part switched off (what is left is the look's own, steady picture). */
export function quietSettings(set: ChainSettings): ChainSettings {
  const s = structuredClone(set);
  s.C.tubeSnr = 200; s.C.ccdSnr = 200;           // pickup noise 10^-10 of white: nothing
  s.E.grain = 0; s.E.dirt = 0;
  s.I.noise = false;
  s.K.snrDb = 200; s.K.hop1Snr = 200; s.K.hop2Snr = 200; s.K.impulses = 0; s.K.outages = 0;
  s.N.noise = false; s.N.dropouts = 0; s.N.tracking = 0;
  return s;
}
/** Motion that a flat grey can't show and that would only make edge marks: kept out of both renders. */
export function steadySettings(set: ChainSettings): ChainSettings {
  const s = structuredClone(set);
  s.E.weave = 0;
  return s;
}

export interface PlateStats { mean: [number, number, number]; sigma: [number, number, number]; cleanLevel: [number, number, number] }

/** noisy and clean: 16-bit sRGB, RGB interleaved (toRgb16). Returns the plate as 16-bit PNG data (offset 0.5),
 *  as signed floats (three planes, for EXR), and its numbers. */
export function makePlate(noisy: Uint16Array, clean: Uint16Array, w: number, h: number) {
  const n = w * h, png = new Uint16Array(n * 3);
  const r = new Float32Array(n), g = new Float32Array(n), b = new Float32Array(n), pl = [r, g, b];
  const sum = [0, 0, 0], sum2 = [0, 0, 0], lvl = [0, 0, 0];
  for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) {
    const j = i * 3 + c, d = (noisy[j] - clean[j]) / 65535;
    pl[c][i] = d; sum[c] += d; sum2[c] += d * d; lvl[c] += clean[j] / 65535;
    png[j] = Math.max(0, Math.min(65535, Math.round((d + PLATE_OFFSET) * 65535)));
  }
  const mean = sum.map((s) => s / n) as PlateStats['mean'];
  const stats: PlateStats = { mean, sigma: sum2.map((s, c) => Math.sqrt(Math.max(0, s / n - mean[c] ** 2))) as PlateStats['sigma'], cleanLevel: lvl.map((s) => s / n) as PlateStats['cleanLevel'] };
  return { png, planes: { r, g, b }, stats };
}

/** One field of a frame, line-doubled to full height (for 50 fps plates). field 0 = the even rows. */
export function fieldOf(px: Uint16Array, w: number, h: number, field: 0 | 1): Uint16Array {
  const out = new Uint16Array(px.length), row = w * 3;
  for (let y = 0; y < h; y++) { const src = (y & ~1) + field; const s = Math.min(h - 1, src) * row; out.set(px.subarray(s, s + row), y * row); }
  return out;
}
export function fieldPlanes(p: { r: Float32Array; g: Float32Array; b: Float32Array }, w: number, h: number, field: 0 | 1) {
  const f = (a: Float32Array) => { const o = new Float32Array(a.length); for (let y = 0; y < h; y++) { const s = Math.min(h - 1, (y & ~1) + field) * w; o.set(a.subarray(s, s + w), y * w); } return o; };
  return { r: f(p.r), g: f(p.g), b: f(p.b) };
}

/** The manifest Unity reads beside the plates. */
export function plateManifest(o: { look: string; fps: 25 | 50; frames: number; levels: PlateLevel[]; stats: Record<string, PlateStats>; w: number; h: number; files: Record<string, string> }) {
  return {
    format: 'molkefkic-tvchain-noise-plates', version: 1, date: new Date().toISOString(), look: o.look,
    width: o.w, height: o.h, fps: o.fps, frames: o.frames, loop: true,
    encoding: { png: `16-bit sRGB, value = noise + ${PLATE_OFFSET} (so 0.5 = no noise)`, exr: 'signed noise, no offset (linear float of the sRGB difference)' },
    levels: Object.fromEntries(o.levels.map((l) => [l, { sceneGrey: plateScene(l), cleanScreenLevel: o.stats[l].cleanLevel.map((v) => +v.toFixed(5)), sigma: o.stats[l].sigma.map((v) => +v.toFixed(6)), mean: o.stats[l].mean.map((v) => +v.toFixed(6)), files: o.files[l] }])),
    howToUse: 'In the game: pick the plate for the pixel\'s brightness (blend shadow / mid / highlight by the screen value against cleanScreenLevel), then screen = screen + (plate - 0.5) for PNG plates (or + plate for EXR). Step one plate frame per 1/fps second and loop.',
    note: 'Made by the TV Chain from the look named above: a flat grey through the look with its noise, minus the same grey with every noise source off. The look itself was not changed.',
  };
}
