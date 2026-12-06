// TV Chain extra: a 525/60 -> 625/50 standards converter, for a US (System M) programme shown on a PAL channel.
// The research chain's own 'blend' choice (FFmpeg's frame blending) is left exactly as it was; this is two more
// choices beside it. Works on the decoded 16-bit video codes (R'G'B', gamma-encoded), as a converter worked on the
// video signal:
//   1. the 525-line source: 485 active lines (X.system_m), luma limited to 4.2 MHz (-3 dB Gaussian stand-in);
//   2. time: each 50 Hz output field is made from the nearest source field ('nearest': drop and repeat, the judder
//      of the crudest converters) or the two nearest fields weighted by time ('linear', X.converter_aperture);
//   3. lines: 485 -> 576 by 2-tap linear interpolation between the nearest lines.
// Motion-compensated converters (about 1988 on) are not modelled (X.converter_aperture stand-in reason).
import { xspec } from './xspec';

export type Aperture = 'nearest' | 'linear';
export const SYSTEM_M = () => ({
  lines: xspec.v('X.system_m', 'active_lines'), fieldHz: xspec.v('X.system_m', 'field_hz'), lumaMhz: xspec.v('X.system_m', 'luma_mhz'),
});
/** BT.470 System M active line time (52.66 µs), used to put the 4:3 picture width on a time scale. */
const ACTIVE_US = 52.66;

/** The source's picture rate in moments a second: an interlaced file gives two moments a frame. */
export const momentsPerSecond = (fps: number, interlaced: boolean) => (interlaced ? 2 * fps : fps);

/** Which source pictures (and weights) make the output field at time t seconds. */
export function temporalTaps(t: number, srcRate: number, ap: Aperture): { a: number; b: number; w: number } {
  const s = t * srcRate;
  if (ap === 'nearest') { const n = Math.floor(s + 0.5); return { a: n, b: n, w: 0 }; }
  const a = Math.floor(s + 1e-9);
  return { a, b: a + 1, w: Math.max(0, s - a) };
}

/** Mix two RGB16 pictures (w = weight of b). */
export function mix16(a: Uint16Array, b: Uint16Array, w: number): Uint16Array {
  if (w <= 0 || a === b) return a;
  const o = new Uint16Array(a.length);
  for (let i = 0; i < a.length; i++) o[i] = Math.round(a[i] + (b[i] - a[i]) * w);
  return o;
}

/** Luma low-pass on one picture of RGB16 codes (in place): Y' is filtered, R'G'B' keep their colour difference. */
export function lumaLowPass(v: Uint16Array, w: number, h: number, mhz: number): void {
  const pxRate = (h * 4 / 3) / (ACTIVE_US * 1e-6);              // samples a second across the 4:3 picture
  const sigma = Math.sqrt(-Math.log(Math.pow(10, -3 / 20)) / (2 * Math.PI * Math.PI)) / (mhz * 1e6) * pxRate;
  if (sigma < 0.05) return;
  const r = Math.ceil(3 * sigma), k = new Float32Array(2 * r + 1);
  let s = 0; for (let i = -r; i <= r; i++) { k[i + r] = Math.exp(-(i * i) / (2 * sigma * sigma)); s += k[i + r]; }
  for (let i = 0; i < k.length; i++) k[i] /= s;
  const y = new Float32Array(w), yf = new Float32Array(w);
  for (let row = 0; row < h; row++) {
    const o = row * w * 3;
    for (let x = 0; x < w; x++) y[x] = 0.299 * v[o + 3 * x] + 0.587 * v[o + 3 * x + 1] + 0.114 * v[o + 3 * x + 2];
    for (let x = 0; x < w; x++) { let a = 0; for (let j = -r; j <= r; j++) a += k[j + r] * y[Math.min(w - 1, Math.max(0, x + j))]; yf[x] = a; }
    for (let x = 0; x < w; x++) {
      const d = yf[x] - y[x];
      for (let c = 0; c < 3; c++) v[o + 3 * x + c] = Math.max(0, Math.min(65535, Math.round(v[o + 3 * x + c] + d)));
    }
  }
}

/** 485 -> 576 lines (or any count): each output line from the two nearest source lines, by distance. */
export function linesTo(v: Uint16Array, w: number, h: number, outH: number): Uint16Array {
  const o = new Uint16Array(w * outH * 3), row = w * 3;
  for (let y = 0; y < outH; y++) {
    const s = Math.max(0, Math.min(h - 1, (y + 0.5) * h / outH - 0.5));
    const a = Math.floor(s), b = Math.min(h - 1, a + 1), f = s - a;
    for (let i = 0; i < row; i++) o[y * row + i] = Math.round(v[a * row + i] + (v[b * row + i] - v[a * row + i]) * f);
  }
  return o;
}
