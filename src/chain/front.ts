// TV Chain M3: the front of the chain. Stage A (lighting), B (lens), C (pickup: 3-tube or CCD camera), and for film
// E (16mm negative) and F (telecine). Every number comes from the spec table; stand-ins are named in the Run Log.
// Temporal tube effects (lag, comet tails) need the fields before, so they live in temporal.ts (video renders only).
import { SpecTable } from './spec';
import { Planes, planes } from './planes';
import { ChainSettings } from './settings';
import { firFromResponse, convolve, lowPass, rng, rgbToXyz, inv3 } from './dsp';
import { W601, H601, F601 } from './pal';
import { PIC_X0, PIC_W } from './camera';
import { STOCKS } from './era';

const CX = PIC_X0 + PIC_W / 2 - 0.5, CY = H601 / 2 - 0.5;
const chans = (p: Planes) => [p.r, p.g, p.b];

// ---------- A: lighting ----------

/** Lamp output (0-1 of full) at a dimmer fader setting (0-10): the square law in the spec. */
export const faderOutput = (s: SpecTable, f: number) => Math.pow(f / s.v('A.lamp_colour_temperature', 'square_law_divisor'), s.v('A.lamp_colour_temperature', 'square_law_power'));

/** Lamp colour temperature at a fader setting. The spec gives 3200 K at full (lamps' nominal), 2950 K at 49 % and
 *  2750 K at 25 %; between those it is interpolated on log output [DERIVED], below 25 % it carries on the same slope. */
export function lampK(s: SpecTable, f: number): number {
  const out = Math.max(1e-3, faderOutput(s, f));
  const pts: [number, number][] = [
    [Math.log(0.25), s.v('A.lamp_colour_temperature', 'cct_at_25pct_K')], // the row's 25 % point
    [Math.log(s.v('A.lamp_colour_temperature', 'output_at_fader_7_pct') / 100), s.num('A.lamp_colour_temperature')],
    [0, s.v('A.studio_illuminance_period', 'lamps_nominal_K')],
  ];
  const x = Math.log(out);
  const seg = x < pts[1][0] ? [pts[0], pts[1]] : [pts[1], pts[2]];
  const t = (x - seg[0][0]) / (seg[1][0] - seg[0][0]);
  return Math.max(2000, Math.min(3200, seg[0][1] + t * (seg[1][1] - seg[0][1])));
}

/** CIE xy of a black body (Kim et al. 2002 cubic fit of the Planckian locus, 1667-25000 K). */
export function planckXy(T: number): [number, number] {
  const t = 1e3 / T, t2 = t * t, t3 = t2 * t;
  const x = T <= 4000 ? -0.2661239 * t3 - 0.2343589 * t2 + 0.8776956 * t + 0.179910 : -3.0258469 * t3 + 2.1070379 * t2 + 0.2226347 * t + 0.240390;
  const y = T <= 2222 ? -1.1063814 * x ** 3 - 1.34811020 * x ** 2 + 2.18555832 * x - 0.20219683
    : T <= 4000 ? -0.9549476 * x ** 3 - 1.37418593 * x ** 2 + 2.09137015 * x - 0.16748867
      : 3.0817580 * x ** 3 - 5.87338670 * x ** 2 + 3.75112997 * x - 0.37001483;
  return [x, y];
}
const XYZ_TO_709 = inv3(rgbToXyz([0.64, 0.33], [0.30, 0.60], [0.15, 0.06], [0.3127, 0.3290]));
function whiteRgb(T: number) {
  const [x, y] = planckXy(T), X = x / y, Z = (1 - x - y) / y;
  return XYZ_TO_709.map((r) => r[0] * X + r[1] + r[2] * Z);
}

/** Per-channel gain of stage A: key light, the dimmer, and the colour cast when the lamps and the camera's white
 *  balance differ (von Kries in Rec. 709, both whites at the same luminance). Film: the light is taken to match the
 *  stock (tungsten stock under tungsten, daylight or the 85 filter under daylight), so no cast. */
export function lighting(s: SpecTable, set: ChainSettings) {
  const A = set.A;
  const level = (A.keyLux / s.num('A.key_illuminance')) * faderOutput(s, A.fader) / faderOutput(s, s.v('A.lamp_colour_temperature', 'fader_example'));
  let ei = 1;
  if (set.origin === 'film' && !set.E.autoStop) ei = stockEI(s, set) / 100;
  const lamp = lampK(s, A.fader);
  let cast = [1, 1, 1];
  if (set.origin === 'camera') { const a = whiteRgb(lamp), b = whiteRgb(A.balanceK); cast = a.map((v, i) => v / b[i]); }
  return { gain: cast.map((c) => c * level * ei), level, lampK: lamp, cast };
}

export function stockEI(s: SpecTable, set: ChainSettings) {
  const st = STOCKS.find((x) => x[0] === set.E.stock)!;
  const daylight = /D/.test(st[1]);
  if (!set.E.filter85 || daylight) return st[2];
  // 85 filter: the spec gives 7248's EI with it (64); other tungsten stocks lose the same 2/3 stop
  return st[2] * s.v('E.stock_16mm_day_interior', 'ei_with_85') / s.v('E.stock_16mm_day_interior', 'ei');
}

export function applyGains(p: Planes, g: number[]) {
  chans(p).forEach((c, k) => { const v = g[k]; if (v !== 1) for (let i = 0; i < c.length; i++) c[i] *= v; });
}

// ---------- small image helpers ----------

/** Sample a plane at (x, y) with bilinear interpolation, edges held. */
function bilinear(src: Float32Array, x: number, y: number) {
  x = Math.min(W601 - 1, Math.max(0, x)); y = Math.min(H601 - 1, Math.max(0, y));
  const x0 = Math.floor(x), y0 = Math.floor(y), x1 = Math.min(W601 - 1, x0 + 1), y1 = Math.min(H601 - 1, y0 + 1), fx = x - x0, fy = y - y0;
  const a = src[y0 * W601 + x0], b = src[y0 * W601 + x1], c = src[y1 * W601 + x0], d = src[y1 * W601 + x1];
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}
/** Resample a plane: output pixel (x, y) comes from map(x, y). */
function warp(src: Float32Array, map: (x: number, y: number) => [number, number]) {
  const out = new Float32Array(src.length);
  for (let y = 0; y < H601; y++) for (let x = 0; x < W601; x++) { const [u, v] = map(x, y); out[y * W601 + x] = bilinear(src, u, v); }
  return out;
}
/** Separable Gaussian blur (sigma in samples), edges held. */
export function blur(src: Float32Array, sigma: number, vertical = true) {
  const r = Math.ceil(sigma * 3), h = new Float32Array(2 * r + 1);
  let sum = 0; for (let i = -r; i <= r; i++) { h[i + r] = Math.exp(-(i * i) / (2 * sigma * sigma)); sum += h[i + r]; }
  for (let i = 0; i < h.length; i++) h[i] /= sum;
  const tmp = new Float32Array(src.length), line = new Float32Array(W601), o = new Float32Array(W601);
  for (let y = 0; y < H601; y++) { line.set(src.subarray(y * W601, (y + 1) * W601)); convolve(line, h, o); tmp.set(o, y * W601); }
  if (!vertical) return tmp;
  const out = new Float32Array(src.length);
  for (let y = 0; y < H601; y++) for (let x = 0; x < W601; x++) {
    let acc = 0;
    for (let k = -r; k <= r; k++) acc += h[k + r] * tmp[Math.min(H601 - 1, Math.max(0, y + k)) * W601 + x];
    out[y * W601 + x] = acc;
  }
  return out;
}
/** Normalised position in the 4:3 picture: -1..1 across, about -1..1 down (square measure). */
const uv = (x: number, y: number) => [(x - CX) / (PIC_W / 2), (y - CY) / (H601 / 2)];

// ---------- B: lens ----------

/** Stage B (stand-in: the spec has no period lens data beyond resolution, which is well above 5.5 MHz on a 2/3"
 *  camera). `amount` 0-1 mixes in cos^4 vignetting at the example angle of shot (36 x 27 degrees), lateral colour
 *  (red and blue images 0.15 % bigger / smaller at 1) and softness towards the corners. The centre-softness fault
 *  is a localised defocus in the middle of the picture. */
export function lens(p: Planes, s: SpecTable, set: ChainSettings) {
  const a = set.B.amount;
  if (a > 0) {
    const th = Math.tan((s.v('B.example_angle_of_shot', 'h_deg') / 2) * Math.PI / 180), tv = Math.tan((s.v('B.example_angle_of_shot', 'v_deg') / 2) * Math.PI / 180);
    const ca = 0.0015 * a;
    p.r = warp(p.r, (x, y) => [CX + (x - CX) / (1 + ca), CY + (y - CY) / (1 + ca)]);
    p.b = warp(p.b, (x, y) => [CX + (x - CX) / (1 - ca), CY + (y - CY) / (1 - ca)]);
    for (const c of chans(p)) {
      const soft = blur(c, 1.0);
      for (let y = 0; y < H601; y++) for (let x = 0; x < W601; x++) {
        const [u, v] = uv(x, y), i = y * W601 + x;
        const t2 = (u * th) ** 2 + (v * tv) ** 2, cos4 = 1 / (1 + t2) ** 2;
        const r2 = Math.min(1, (u * u + v * v) / 2);
        c[i] = (c[i] + (soft[i] - c[i]) * a * r2) * (1 - a * (1 - cos4));
      }
    }
  }
  if (set.B.centreFault) {
    for (const c of chans(p)) {
      const soft = blur(c, 2.0);
      for (let y = 0; y < H601; y++) for (let x = 0; x < W601; x++) {
        const [u, v] = uv(x, y), i = y * W601 + x, w = Math.exp(-(u * u + v * v) / 0.15);
        c[i] += (soft[i] - c[i]) * w;
      }
    }
  }
}

// ---------- C: pickup ----------

/** Tube MTF: per-channel horizontal Gaussian through (0.5 MHz, 1.0) and (5 MHz, the data-sheet depth), DC = 1. */
export function tubeMtf(s: SpecTable) {
  const id = 'C.tube_modulation_depth_at_400_tvl_5_mhz_xq1020';
  const ref = s.v(id, 'ref_mhz'), at = s.v(id, 'mhz');
  return (['R', 'G', 'B'] as const).map((k) => {
    const depth = s.v(id, k) / 100, a = -Math.log(depth) / (at * at - ref * ref);
    return { depth, a, h: firFromResponse((f) => Math.exp(-a * (f / 1e6) ** 2), F601, 31) };
  });
}

/** Comet threshold (multiple of peak white) for the tube's highlight handling. */
export const cometThreshold = (s: SpecTable, set: ChainSettings) =>
  set.C.highlight === 'dbc' ? s.num('C.dbc_highlight_handling') : s.num('C.comet_tail_threshold_no_act');

/** Stage C, the parts that act on one moment's picture (before the two fields are woven): tube target gamma,
 *  blooming above the comet threshold, tube MTF and misregistration; CCD field integration, smear and registration. */
export function pickupSpatial(p: Planes, s: SpecTable, set: ChainSettings) {
  const C = set.C;
  if (C.pickup === 'tube') {
    const g = s.num('C.tube_target_transfer_gamma');
    // blooming: charge above the comet threshold spreads (stand-in: Gaussian, sigma 2 samples)
    const T = cometThreshold(s, set);
    for (const c of chans(p)) {
      let any = false; const ex = new Float32Array(c.length);
      for (let i = 0; i < c.length; i++) { const e = c[i] - T; if (e > 0) { ex[i] = e; c[i] = T; any = true; } }
      if (any) { const b = blur(ex, 2); for (let i = 0; i < c.length; i++) c[i] += b[i]; }
      for (let i = 0; i < c.length; i++) c[i] = Math.pow(Math.max(0, c[i]), g);
    }
    if (C.mtf) {
      const m = tubeMtf(s), line = new Float32Array(W601), o = new Float32Array(W601);
      chans(p).forEach((c, k) => { for (let y = 0; y < H601; y++) { line.set(c.subarray(y * W601, (y + 1) * W601)); convolve(line, m[k].h, o); c.set(o, y * W601); } });
    }
    // registration: red and blue scanned slightly bigger / smaller than green, so they part towards the edges
    const e = (C.tubeReg / 100) * 2;
    if (e) {
      p.r = warp(p.r, (x, y) => [CX + (x - CX) / (1 + e), CY + (y - CY) / (1 + e)]);
      p.b = warp(p.b, (x, y) => [CX + (x - CX) / (1 - e), CY + (y - CY) / (1 - e)]);
    }
  } else {
    // field integration: each line of a field is two neighbouring photosite rows added (the readout that gives
    // the CCD its 450-line vertical resolution) [DERIVED]
    if (C.fieldIntegration) for (const c of chans(p)) for (let y = 0; y < H601; y++) {
      const o = y * W601, n = y < H601 - 1 ? o + W601 : o;
      for (let x = 0; x < W601; x++) c[o + x] = 0.5 * (c[o + x] + c[n + x]);
    }
    // smear: light on a column leaks into the vertical register. Level = highlight x 10^(dB/20) for a highlight
    // 10 % of the picture high (the usual measurement) [DERIVED reference]
    const k = Math.pow(10, s.v('C.ccd_smear', C.smear === 'fit' ? 'FIT_db' : 'IT_db') / 20) / (0.1 * H601);
    for (const c of chans(p)) for (let x = 0; x < W601; x++) {
      let sum = 0; for (let y = 0; y < H601; y++) sum += c[y * W601 + x];
      const add = sum * k; for (let y = 0; y < H601; y++) c[y * W601 + x] += add;
    }
    const d = (C.ccdReg / 100) * PIC_W; // fixed offsets: red right, blue left
    if (d) { p.r = warp(p.r, (x, y) => [x - d, y]); p.b = warp(p.b, (x, y) => [x + d, y]); }
  }
}

/** Stage C noise, on the woven frame (a new pattern every frame): tube head-amp noise rising with frequency, or the
 *  CCD's white noise (both before gamma), sigma = 10^(-S/N / 20) of white (CCD x the gain). */
export function pickupNoise(p: Planes, _s: SpecTable, set: ChainSettings, frame: number) {
  const C = set.C, r = rng(1000003 + frame * 7919);
  const tube = C.pickup === 'tube';
  const sigma = tube ? Math.pow(10, -C.tubeSnr / 20) : Math.pow(10, -C.ccdSnr / 20) * Math.pow(10, C.gainDb / 20);
  const h = tube ? firFromResponse((f) => Math.min(1, f / 5.5e6), F601, 31) : null;
  let e = 1; if (h) { e = 0; for (const v of h) e += v * v; e = Math.sqrt(e); }
  const line = new Float32Array(W601), o = new Float32Array(W601);
  for (const c of chans(p)) for (let y = 0; y < H601; y++) {
    for (let x = 0; x < W601; x++) line[x] = r.gauss();
    const n = h ? convolve(line, h, o) : line;
    for (let x = 0; x < W601; x++) c[y * W601 + x] += n[x] * sigma / e;
  }
}

// ---------- E and F: 16mm film and the telecine ----------

/** Grain sigma in density for one sample of the 720 x 576 frame, from the stock's diffuse RMS granularity (measured
 *  with a 48 µm aperture at density 1.0) by Selwyn's law (sigma x sqrt(area) is constant) [DERIVED]. */
export function grainSigma(s: SpecTable) {
  const rms = s.v('E.grain_7248', 'rms_max') / 1000, ap = s.v('E.grain_7248', 'aperture_um');
  const frameW = s.v('E.resolving_power_7248', 'frame_mm') * 1000, frameH = frameW * 3 / 4;
  const px = (frameW / PIC_W) * (frameH / H601);
  return rms * Math.sqrt((Math.PI * (ap / 2) ** 2) / px);
}

/** Gate weave of film frame k: a random walk pulled back to centre (AR(1), 0.9 per frame); about three standard
 *  deviations = the set weave (% of picture height) up and down, half that across [stand-in shape]. */
export function weaveAt(set: ChainSettings, k: number): [number, number] {
  const r = rng(set.E.seed * 31 + 7), keep = 0.9;
  const sd = (set.E.weave / 100) * H601 / 3 * (set.F.weaveCorrection ? 0.3 : 1), w = sd * Math.sqrt(1 - keep * keep);
  let x = 0, y = 0;
  for (let i = 0; i <= k; i++) { x = keep * x + 0.5 * w * r.gauss(); y = keep * y + w * r.gauss(); }
  return [x, y];
}

/** Stages E and F: linear light on the negative -> R'G'B' signal off the telecine (the camera's stage D isn't used).
 *  Negative: D = gamma_neg x log10(H) (toe and shoulder not modelled; the base cancels in the telecine's line-up),
 *  grain added in density. Telecine: reciprocal law V = 10^(gamma_n x D) with gamma_n = telecine gamma / gamma_neg,
 *  so V = H^(telecine gamma); master gain and lift, transfer lift, 5.5 MHz band limit. */
export function filmTelecine(p: Planes, s: SpecTable, set: ChainSettings, frame: number): Planes {
  const E = set.E, F = set.F;
  const k = frame; // 25 fps, 2:2: one film frame per TV frame
  const [dx, dy] = weaveAt(set, k);
  const src = (dx || dy) ? { r: warp(p.r, (x, y) => [x - dx, y - dy]), g: warp(p.g, (x, y) => [x - dx, y - dy]), b: warp(p.b, (x, y) => [x - dx, y - dy]) } : p;
  const r = rng(E.seed * 104729 + k * 7919 + 3);
  const sd = E.grain * grainSigma(s) * (F.grainReduction ? 0.5 : 1);
  const gn = F.gamma / E.gamma;
  const out = planes(W601, H601);
  // dirt on the negative: specks of no light through it, which the negative-to-positive turns white
  const specks: [number, number, number][] = [];
  { let n = 0; const lam = Math.exp(-E.dirt); let t = r.u(); while (t > lam && n < 50) { t *= r.u(); n++; }
    for (let i = 0; i < n; i++) specks.push([PIC_X0 + r.u() * PIC_W, r.u() * H601, 0.6 + 1.4 * r.u()]); }
  const gain = Math.pow(10, F.gainDb / 20), lift = F.lift / 100, tl = F.transferLift / 100;
  [src.r, src.g, src.b].forEach((c, ch) => {
    const o = [out.r, out.g, out.b][ch];
    for (let i = 0; i < c.length; i++) {
      const D = E.gamma * Math.log10(Math.max(1e-5, c[i])) + sd * r.gauss();
      o[i] = Math.pow(10, gn * D);
    }
    for (const [sx, sy, rad] of specks) {
      for (let y = Math.max(0, Math.floor(sy - rad - 1)); y <= Math.min(H601 - 1, Math.ceil(sy + rad + 1)); y++)
        for (let x = Math.max(0, Math.floor(sx - rad - 1)); x <= Math.min(W601 - 1, Math.ceil(sx + rad + 1)); x++) {
          const w = Math.max(0, Math.min(1, rad + 0.5 - Math.hypot(x - sx, y - sy)));
          o[y * W601 + x] += (1 - o[y * W601 + x]) * w;
        }
    }
    for (let i = 0; i < o.length; i++) { const v = o[i] * gain + lift; o[i] = tl + (1 - tl) * v; }
  });
  const h = firFromResponse(lowPass(s.num('F.video_bandwidth') * 1e6, 0.25e6), F601, 31);
  const line = new Float32Array(W601), lo = new Float32Array(W601);
  for (const c of chans(out)) for (let y = 0; y < H601; y++) { line.set(c.subarray(y * W601, (y + 1) * W601)); convolve(line, h, lo); c.set(lo, y * W601); }
  // outside the 4:3 picture (line blanking) the signal is black level
  for (const c of chans(out)) for (let y = 0; y < H601; y++) for (let x = 0; x < W601; x++) if (x < PIC_X0 || x >= PIC_X0 + PIC_W) c[y * W601 + x] = 0;
  return out;
}
