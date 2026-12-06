// TV Chain M5: the "Unity model". A copy, on the processor, of what the game's real-time Broadcast look does to a picture:
// the game project Assets/_Game/Art/Shaders/Broadcast.shader, BroadcastFeature.cs and BroadcastFilters.cs (origin/main ab4cd7d,
// 1 Dec 2026), plus the parts of URP's own post-processing that sit between its two stages. It takes the same clean HDR
// capture the exact chain takes and a Unity look file, and gives the picture Unity would put on the screen, so the two can be
// measured against each other. The fit (M5's last step) tunes a look so the Unity model lands on the exact chain.
//
// It is a still-frame model: frame 0, no history. So tube lag, frame cadence, the auto-knee's smoothing and VHS dropouts
// (all things that need earlier frames) are left out, and every random pattern uses frame 0's seed. The noise patterns are
// the shader's own hash functions, worked in double precision rather than the graphics card's single, so the grain lands in
// different places but has the same strength. Textures in Unity are half floats; here they are 32-bit.
import schemaJson from '../../docs/tv-chain/look-file.schema.json';
import { LinearImage } from './exr';

type Val = number | boolean | string;
type Json = Record<string, unknown>;

/** A Unity look, read from a look file (look-file-contract.md). Values with override off take the class default. */
export interface UnityLook {
  name: string;
  b: Record<string, Val>;
  active: boolean;
  post: UrpPost;
  /** what the model can't do for this look (shown with the result) */
  notes: string[];
  /** asset path of the Color Lookup texture, when one is used (load the PNG to include it) */
  lutPath: string | null;
}

interface UrpPost {
  wb: [number, number, number] | null; postExposure: number; contrast: number; saturation: number; colorFilter: [number, number, number];
  tonemap: 'None' | 'Neutral' | 'ACES';
  split: { sh: [number, number, number]; hi: [number, number, number]; balance: number } | null;
  mixer: number[][] | null;
  lutContribution: number;
}

const SCHEMA = (schemaJson as unknown as { properties: { broadcast: { properties: { settings: { properties: Record<string, { properties: { value: { default: Val } } }> } } } } })
  .properties.broadcast.properties.settings.properties;
/** BroadcastSettings' own defaults (the class's initial values), from the look-file schema. */
export const BROADCAST_DEFAULTS: Record<string, Val> = Object.fromEntries(Object.entries(SCHEMA).map(([k, v]) => [k, v.properties.value.default]));

const srgbToLin = (c: number) => { c = Math.min(1, Math.max(0, c)); return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };

/** Read a look file. Throws with a plain message if it isn't one. */
export function readLookFile(json: unknown): UnityLook {
  const j = json as Json;
  if (!j || j.format !== 'unity-look-file') throw new Error('Not a look file (its "format" should be "unity-look-file").');
  if (j.lookFileVersion !== 1) throw new Error(`Look file version ${String(j.lookFileVersion)} is newer than this app knows.`);
  const bc = j.broadcast as { active: boolean; settings: Record<string, { value: Val; override?: boolean }> };
  const b: Record<string, Val> = { ...BROADCAST_DEFAULTS };
  const notes: string[] = [];
  for (const [k, p] of Object.entries(bc.settings ?? {})) {
    if (!(k in BROADCAST_DEFAULTS)) { notes.push(`Unknown setting "${k}" ignored (newer Unity look?).`); continue; }
    if (p.override !== false) b[k] = p.value;
  }
  const post: UrpPost = { wb: null, postExposure: 0, contrast: 0, saturation: 0, colorFilter: [1, 1, 1], tonemap: 'None', split: null, mixer: null, lutContribution: 0 };
  let lutPath: string | null = null;
  const comps = ((j.unityPost as Json | undefined)?.components ?? []) as { type: string; active: boolean; parameters: Record<string, { value: unknown; override: boolean }> }[];
  for (const c of comps) {
    if (!c.active) continue;
    const short = c.type.split('.').pop()!;
    const P = (k: string) => { const p = c.parameters[k]; return p && p.override ? p.value : undefined; };
    const num = (k: string) => { const v = P(k); return typeof v === 'number' ? v : undefined; };
    const col = (k: string): [number, number, number] | undefined => { const v = P(k) as { r: number; g: number; b: number } | undefined; return v && typeof v.r === 'number' ? [v.r, v.g, v.b] : undefined; };
    const notModelled = (what: string) => notes.push(`${what}: not in the model (URP effect).`);
    switch (short) {
      case 'ColorAdjustments': {
        post.postExposure = num('postExposure') ?? 0; post.contrast = num('contrast') ?? 0; post.saturation = num('saturation') ?? 0;
        const f = col('colorFilter'); if (f) post.colorFilter = [srgbToLin(f[0]), srgbToLin(f[1]), srgbToLin(f[2])];
        if ((num('hueShift') ?? 0) !== 0) notModelled('Color Adjustments hue shift');
        break;
      }
      case 'Tonemapping': {
        const m = P('mode');
        post.tonemap = m === 'Neutral' || m === 1 ? 'Neutral' : m === 'ACES' || m === 2 ? 'ACES' : 'None';
        if (post.tonemap === 'ACES') notes.push('ACES tonemapping: not in the model yet (Neutral and None are).');
        break;
      }
      case 'SplitToning': {
        const sh = col('shadows'), hi = col('highlights'), bal = num('balance') ?? 0;
        if (sh || hi || bal) post.split = { sh: sh ?? [0.5, 0.5, 0.5], hi: hi ?? [0.5, 0.5, 0.5], balance: bal / 100 };
        break;
      }
      case 'ChannelMixer': {
        const g = (k: string, d: number) => (num(k) ?? d) / 100;
        post.mixer = [[g('redOutRedIn', 100), g('redOutGreenIn', 0), g('redOutBlueIn', 0)], [g('greenOutRedIn', 0), g('greenOutGreenIn', 100), g('greenOutBlueIn', 0)],
          [g('blueOutRedIn', 0), g('blueOutGreenIn', 0), g('blueOutBlueIn', 100)]];
        break;
      }
      case 'ColorLookup': {
        const t = P('texture') as { assetPath?: string } | null | undefined;
        post.lutContribution = num('contribution') ?? 0;
        if (t?.assetPath && post.lutContribution > 0) lutPath = t.assetPath; else post.lutContribution = 0;
        break;
      }
      case 'Bloom': if ((num('intensity') ?? 0) > 0) notModelled(`Bloom (intensity ${num('intensity')})`); break;
      case 'FilmGrain': if ((num('intensity') ?? 0) > 0) notModelled('Film Grain'); break;
      case 'ChromaticAberration': if ((num('intensity') ?? 0) > 0) notModelled('Chromatic Aberration'); break;
      case 'Vignette': if ((num('intensity') ?? 0) > 0) notModelled('Vignette'); break;
      case 'WhiteBalance': { const t = num('temperature') ?? 0, ti = num('tint') ?? 0; if (t || ti) post.wb = colorBalanceToLms(t, ti); break; }
      case 'LiftGammaGain': if (['lift', 'gamma', 'gain'].some((k) => { const v = P(k) as { x: number; y: number; z: number; w: number } | undefined; return v && (v.x !== 1 || v.y !== 1 || v.z !== 1 || v.w !== 0); })) notModelled('Lift Gamma Gain'); break;
      case 'ShadowsMidtonesHighlights': if (['shadows', 'midtones', 'highlights'].some((k) => { const v = P(k) as { x: number; y: number; z: number; w: number } | undefined; return v && (v.x !== 1 || v.y !== 1 || v.z !== 1 || v.w !== 0); })) notModelled('Shadows Midtones Highlights'); break;
      case 'ColorCurves': if (Object.values(c.parameters).some((p) => p.override && !isFlatCurve(p.value))) notModelled('Color Curves'); break;
      case 'BroadcastSettings': break;
      case 'DepthOfField': case 'MotionBlur': case 'LensDistortion': case 'PaniniProjection': case 'ScreenSpaceLensFlare':
        notModelled(short); break;
      default: break;
    }
  }
  const lk = j.lookLab as Json | undefined;
  if (lk && typeof lk.pixelSize === 'number' && lk.pixelSize > 1) notes.push(`Look Lab pixel size ${lk.pixelSize}: not in the model (render the capture at that size instead).`);
  if (b.tubeLag as number > 0) notes.push('Tube lag: needs earlier frames, left out of a still.');
  if (b.fieldRate50 || b.filmCadence25) notes.push('Field rate / film cadence: only changes motion, left out of a still.');
  if (b.tape && b.palVhs && (b.vhsDropouts as number) > 0) notes.push('VHS dropouts: random in time, left out of a still.');
  return { name: String(j.displayName ?? j.name ?? 'look'), b, active: bc.active !== false, post, notes, lutPath };
}
function isFlatCurve(v: unknown): boolean {
  // a URP curve at its default: two keys, (0,0) and (1,1) for the master/RGB curves, or flat 0.5 for the Hue/Sat ones
  const k = (v as { keys?: { time: number; value: number }[] } | null)?.keys;
  if (!k || k.length === 0) return true;
  return k.every((p) => Math.abs(p.value - p.time) < 1e-6) || k.every((p) => Math.abs(p.value - 0.5) < 1e-6);
}

// ------------------------------------------------------------------ textures (Unity layout: p.y counts up from the bottom)

class Tex {
  readonly c: Float32Array[];
  constructor(readonly w: number, readonly h: number, ch: number) { this.c = Array.from({ length: ch }, () => new Float32Array(w * h)); }
  i(x: number, yb: number) { return (this.h - 1 - yb) * this.w + x; }
  /** LOAD with the shader's clamp to the edge */
  load(ch: number, x: number, yb: number) {
    x = x < 0 ? 0 : x >= this.w ? this.w - 1 : x; yb = yb < 0 ? 0 : yb >= this.h ? this.h - 1 : yb;
    return this.c[ch][(this.h - 1 - yb) * this.w + x];
  }
  /** bilinear sample at texture coordinate (u, v), v = 0 at the bottom, clamp to edge */
  sample(u: number, v: number, out: number[]) {
    const fx = u * this.w - 0.5, fy = v * this.h - 0.5;
    const x0 = Math.floor(fx), y0 = Math.floor(fy), tx = fx - x0, ty = fy - y0;
    for (let ch = 0; ch < this.c.length; ch++) {
      const a = this.load(ch, x0, y0), b = this.load(ch, x0 + 1, y0), c = this.load(ch, x0, y0 + 1), d = this.load(ch, x0 + 1, y0 + 1);
      out[ch] = (a + (b - a) * tx) * (1 - ty) + (c + (d - c) * tx) * ty;
    }
    return out;
  }
}

// ------------------------------------------------------------------ the shader's helpers

const frac = (x: number) => x - Math.floor(x);
const sat = (x: number) => x > 0 ? (x < 1 ? x : 1) : 0; // like the graphics card's saturate: NaN -> 0
const smoothstep = (a: number, b: number, x: number) => { const t = sat((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const luma = (r: number, g: number, b: number) => 0.299 * r + 0.587 * g + 0.114 * b;
const L709 = [0.2126, 0.7152, 0.0722];
/** Unity's LinearToSRGB / SRGBToLinear (Color.hlsl), which carry on past 1. */
const linToSrgb = (c: number) => c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
const srgbToLinU = (c: number) => c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
const toVideo = (lin: number) => linToSrgb(lin < 0 ? 0 : lin > 1.5 ? 1.5 : lin);
const toLinear = (v: number) => srgbToLinU(sat(v));

function hash12(px: number, py: number) {
  let x = frac(px * 0.1031), y = frac(py * 0.1031), z = frac(px * 0.1031);
  const d = x * (y + 33.33) + y * (z + 33.33) + z * (x + 33.33);
  x += d; y += d; z += d;
  return frac((x + y) * z);
}
function valueNoise(px: number, py: number) {
  const ix = Math.floor(px), iy = Math.floor(py), fx = px - ix, fy = py - iy;
  const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
  const a = hash12(ix, iy), b = hash12(ix + 1, iy), c = hash12(ix, iy + 1), d = hash12(ix + 1, iy + 1);
  return (a + (b - a) * ux) * (1 - uy) + (c + (d - c) * ux) * uy;
}
function gauss(px: number, py: number, seed: number) {
  const u1 = Math.max(hash12(px + seed, py + seed), 1e-6), u2 = hash12(px * 1.37 + seed + 5.3, py * 1.37 + seed + 5.3);
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}
/** BroadcastFeature.Hash (splitmix64 finaliser), for the per-frame seeds. */
export function featureHash(n: number) {
  const M = (1n << 64n) - 1n;
  let x = (BigInt.asUintN(64, BigInt(n)) * 0x9E3779B97F4A7C15n) & M;
  x ^= x >> 31n; x = (x * 0xBF58476D1CE4E5B9n) & M; x ^= x >> 29n;
  return Number(x & 0xFFFFFFn) / 0x1000000;
}

function kneeClip(c: number[], kp: number, slope: number, clip: number, onMax: boolean) {
  if (onMax) {
    const m = Math.max(c[0], c[1], c[2]);
    if (m > kp) { const k = (kp + (m - kp) * slope) / m; c[0] *= k; c[1] *= k; c[2] *= k; }
  } else for (let i = 0; i < 3; i++) if (c[i] > kp) c[i] = kp + (c[i] - kp) * slope;
  for (let i = 0; i < 3; i++) c[i] = Math.min(c[i], clip);
}
const camOetf = (L: number, g: number, s: number, b: number, a: number) => L < b ? s * L : a * Math.pow(Math.max(L, 1e-8), g) - (a - 1);
const camInvOetf = (V: number, g: number, s: number, b: number, a: number) => V < s * b ? V / s : Math.pow(Math.max((V + (a - 1)) / a, 1e-8), 1 / g);
/** BroadcastFeature.SolveOetf: breakpoint and scale for a toe slope s and gamma g (value and slope continuous). */
export function solveOetf(s: number, g: number) {
  let lo = 1e-7, hi = 0.5;
  for (let i = 0; i < 60; i++) {
    const m = 0.5 * (lo + hi);
    const f = s * m / g - s * Math.pow(m, 1 - g) / g + 1 - s * m;
    if (f > 0) lo = m; else hi = m;
  }
  const b = Math.fround(0.5 * (lo + hi));
  return { b, a: Math.fround(s * Math.pow(b, 1 - g) / g) };
}
const rgbToYuv = (r: number, g: number, b: number): [number, number, number] => { const y = luma(r, g, b); return [y, 0.492 * (b - y), 0.877 * (r - y)]; };
function yuvToRgb(y: number, u: number, v: number, out: number[]) {
  const r = y + v / 0.877, b = y + u / 0.492;
  out[0] = r; out[1] = (y - 0.299 * r - 0.114 * b) / 0.587; out[2] = b;
  return out;
}

/** Planckian locus chromaticity (Kim et al. 2002 cubic fit, 1667-25000 K) to linear Rec. 709 RGB, scaled so 6570 K is
 *  white (BroadcastSettings' tooltip: "6570 = Unity's white") and the brightest channel is 1. STAND-IN for Unity's
 *  Mathf.CorrelatedColorTemperatureToRGB (native code, not published); only the colour matters here, because the white
 *  balance gains are normalised to the same brightness. */
export function kelvinToRgb(K: number): [number, number, number] {
  const k = planck(K), w = planck(6570); // Unity's tooltip: 6570 K is Unity's white
  const r = k.map((v, i) => v / w[i]), m = Math.max(...r);
  return [r[0] / m, r[1] / m, r[2] / m];
}
function planck(K: number): number[] {
  K = Math.min(25000, Math.max(1667, K));
  const t = 1e3 / K, t2 = t * t, t3 = t2 * t;
  const x = K <= 4000 ? -0.2661239 * t3 - 0.2343589 * t2 + 0.8776956 * t + 0.179910 : -3.0258469 * t3 + 2.1070379 * t2 + 0.2226347 * t + 0.240390;
  const x2 = x * x, x3 = x2 * x;
  const y = K <= 2222 ? -1.1063814 * x3 - 1.34811020 * x2 + 2.18555832 * x - 0.20219683
    : K <= 4000 ? -0.9549476 * x3 - 1.37418593 * x2 + 2.09137015 * x - 0.16748867 : 3.0817580 * x3 - 5.87338670 * x2 + 3.75112997 * x - 0.37001483;
  const X = x / y, Z = (1 - x - y) / y;
  const r = 3.2404542 * X - 1.5371385 - 0.4985314 * Z, g = -0.9692660 * X + 1.8760108 + 0.0415560 * Z, b = 0.0556434 * X - 0.2040259 + 1.0572252 * Z;
  return [Math.max(0, r), Math.max(0, g), Math.max(0, b)];
}

// ------------------------------------------------------------------ BroadcastFilters.cs

const HALF = 12;
const SAMPLE_MHZ = 17.734475, SAMPLES_576 = 922;
function response(h: ArrayLike<number>, f: number) { const w = 2 * Math.PI * f; let r = h[0]; for (let k = 1; k < h.length; k++) r += 2 * h[k] * Math.cos(w * k); return r; }
function windowedSinc(cut: number) {
  const h = new Array<number>(HALF + 1); let sum = 0;
  for (let k = 0; k <= HALF; k++) {
    const x = 2 * cut * k, sinc = k === 0 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x);
    h[k] = 2 * cut * sinc * (0.5 + 0.5 * Math.cos(Math.PI * k / (HALF + 1)));
    sum += k === 0 ? h[k] : 2 * h[k];
  }
  return h.map((v) => v / sum);
}
export function lumaLowPass(rate: number, band = 5.5, gainAtBand = 0.70795): Float32Array | null {
  if (band >= rate * 0.5 * 0.95) return null;
  let lo = band * 0.8, hi = rate * 0.5, h: number[] = [];
  for (let i = 0; i < 50; i++) { const cut = 0.5 * (lo + hi); h = windowedSinc(cut / rate); if (Math.abs(response(h, band / rate)) < gainAtBand) lo = cut; else hi = cut; }
  return Float32Array.from(h);
}
const IDENTITY = (() => { const f = new Float32Array(HALF + 1); f[0] = 1; return f; })();
const vhsLowPass = (rate: number, band: number) => lumaLowPass(rate, band, Math.sqrt(0.70795)) ?? IDENTITY;
const noiseGain = (h: Float32Array) => { let s = h[0] * h[0]; for (let k = 1; k < h.length; k++) s += 2 * h[k] * h[k]; return Math.fround(Math.sqrt(s)); };
function minus3dbWidth(h: number[]) {
  let first = -1, last = -1;
  for (let i = 0; i <= 1000; i++) { const f = 0.5 * i / 1000; if (Math.abs(response(h, f)) < 0.70795) { if (first < 0) first = f; last = f; } }
  return first < 0 ? 0 : last - first;
}
export function periodNotch(rate: number, depthDb: number, widthMHz: number): Float32Array {
  const d = Math.pow(10, depthDb / 20), w0 = 2 * Math.PI * 0.25;
  let lo = 0.3, hi = HALF, h: number[] = [];
  for (let i = 0; i < 50; i++) {
    const sigma = 0.5 * (lo + hi);
    const b = Array.from({ length: HALF + 1 }, (_, k) => Math.exp(-0.5 * k * k / (sigma * sigma)) * Math.cos(w0 * k));
    const atC = response(b, 0.25);
    h = b.map((v) => -(1 - d) * v / atC); h[0] += 1;
    const dc = response(h, 0); h = h.map((v) => v / dc);
    if (minus3dbWidth(h) * rate > widthMHz) lo = sigma; else hi = sigma;
  }
  return Float32Array.from(h);
}

/** Unity Core ColorUtils.ColorBalanceToLMSCoeffs: URP White Balance temperature / tint as LMS gains. */
function colorBalanceToLms(temperature: number, tint: number): [number, number, number] {
  const t1 = temperature / 65, t2 = tint / 65;
  const x = 0.31271 - t1 * (t1 < 0 ? 0.1 : 0.05), y = 2.87 * x - 3 * x * x - 0.27509507 + t2 * 0.05;
  const X = x / y, Z = (1 - x - y) / y;
  const L = 0.7328 * X + 0.4296 - 0.1624 * Z, M = -0.7036 * X + 1.6975 + 0.0061 * Z, S = 0.0030 * X + 0.0136 + 0.9834 * Z;
  return [0.949237 / L, 1.03542 / M, 1.08728 / S];
}
const LIN2LMS = [[3.90405e-1, 5.49941e-1, 8.92632e-3], [7.08416e-2, 9.63172e-1, 1.35775e-3], [2.31082e-2, 1.28021e-1, 9.36245e-1]];
const LMS2LIN = [[2.85847, -1.62879, -2.48910e-2], [-2.10182e-1, 1.15820, 3.24281e-4], [-4.18120e-2, -1.18169e-1, 1.06867]];
const mul3v = (m: number[][], v: number[]) => [0, 1, 2].map((i) => m[i][0] * v[0] + m[i][1] * v[1] + m[i][2] * v[2]);

// ------------------------------------------------------------------ URP post (LDR grading), between the two Broadcast stages

const LOGC = { a: 5.555556, b: 0.047996, c: 0.244161, d: 0.386036 }, ACESCC_MIDGRAY = 0.4135884;
const URP_LUM = [0.2126729, 0.7151522, 0.0721750];
function neutralCurve(x: number) { const a = 0.2, b = 0.29, c = 0.24, d = 0.272, e = 0.02, f = 0.3; return ((x * (a * x + c * b) + d * e) / (x * (a * x + b) + d * f)) - e / f; }
const NEUTRAL_WS = 1 / neutralCurve(5.3);
const softLight = (base: number, blend: number) => blend >= 0.5 ? Math.sqrt(base) * (2 * blend - 1) + 2 * base * (1 - blend) : 2 * base * blend + base * base * (1 - 2 * blend);

/** URP's UberPost colour grading in LDR mode: post exposure, tonemap, the Color Lookup (user LUT, in sRGB), then the
 *  internal grading (white balance in LMS, contrast in LogC, colour filter, split toning, channel mixer, saturation), worked directly instead of
 *  through URP's 32-point table. Linear in, linear 0-1 out. */
function urpPost(c: number[], p: UrpPost, lut: { n: number; table: Float32Array } | null) {
  const e = Math.pow(2, p.postExposure);
  for (let i = 0; i < 3; i++) {
    let v = c[i] * e;
    if (p.tonemap === 'Neutral') v = neutralCurve(v * NEUTRAL_WS) * NEUTRAL_WS;
    c[i] = v;
  }
  if (lut && p.lutContribution > 0) {
    const s = [linToSrgb(sat(c[0])), linToSrgb(sat(c[1])), linToSrgb(sat(c[2]))], o = [0, 0, 0];
    lookup(lut, s, o);
    for (let i = 0; i < 3; i++) c[i] = srgbToLinU(s[i] + (o[i] - s[i]) * p.lutContribution);
  }
  for (let i = 0; i < 3; i++) c[i] = sat(c[i]); // the internal LUT covers 0-1 (clamped sampling)
  if (p.wb) { const l = mul3v(LIN2LMS, c); const o = mul3v(LMS2LIN, [l[0] * p.wb[0], l[1] * p.wb[1], l[2] * p.wb[2]]); c[0] = o[0]; c[1] = o[1]; c[2] = o[2]; }
  const con = p.contrast / 100 + 1;
  if (con !== 1) for (let i = 0; i < 3; i++) {
    const lg = (LOGC.c * Math.log10(LOGC.a * c[i] + LOGC.b) + LOGC.d - ACESCC_MIDGRAY) * con + ACESCC_MIDGRAY;
    c[i] = (Math.pow(10, (lg - LOGC.d) / LOGC.c) - LOGC.b) / LOGC.a;
  }
  // max as the graphics card does it: a NaN (LogC of a colour pushed below zero by the white balance) becomes 0
  for (let i = 0; i < 3; i++) { const v = c[i] * p.colorFilter[i]; c[i] = v > 0 ? v : 0; }
  if (p.split) {
    const g = c.map((v) => Math.pow(v, 1 / 2.2));
    const L = sat(sat(g[0]) * URP_LUM[0] + sat(g[1]) * URP_LUM[1] + sat(g[2]) * URP_LUM[2] + p.split.balance);
    for (let i = 0; i < 3; i++) {
      const shd = 0.5 + (p.split.sh[i] - 0.5) * (1 - L), hl = 0.5 + (p.split.hi[i] - 0.5) * L;
      c[i] = Math.pow(Math.max(0, softLight(softLight(g[i], shd), hl)), 2.2);
    }
  }
  if (p.mixer) { const [r, g, b] = c; for (let i = 0; i < 3; i++) c[i] = r * p.mixer[i][0] + g * p.mixer[i][1] + b * p.mixer[i][2]; }
  const s = p.saturation / 100 + 1;
  if (s !== 1) { const y = c[0] * URP_LUM[0] + c[1] * URP_LUM[1] + c[2] * URP_LUM[2]; for (let i = 0; i < 3; i++) c[i] = y + s * (c[i] - y); }
  for (let i = 0; i < 3; i++) c[i] = sat(c[i]);
}
/** Trilinear lookup in a 3D table (red fastest), input 0-1, as URP's ApplyLut2D samples the strip. */
function lookup(t: { n: number; table: Float32Array }, v: number[], out: number[]) {
  const n = t.n, f = v.map((x) => sat(x) * (n - 1)), i0 = f.map((x) => Math.min(n - 2, Math.floor(x))), d = f.map((x, k) => x - i0[k]);
  for (let ch = 0; ch < 3; ch++) {
    let acc = 0;
    for (let k = 0; k < 8; k++) {
      const dr = k & 1, dg = (k >> 1) & 1, db = (k >> 2) & 1;
      const w = (dr ? d[0] : 1 - d[0]) * (dg ? d[1] : 1 - d[1]) * (db ? d[2] : 1 - d[2]);
      if (w) acc += w * t.table[((i0[0] + dr) + n * (i0[1] + dg) + n * n * (i0[2] + db)) * 3 + ch];
    }
    out[ch] = acc;
  }
}

// ------------------------------------------------------------------ the model

export interface UnityResult { out: LinearImage; notes: string[]; stages: string[] }

/** Run a capture (scene light, linear, the screen's size) through the Unity look. Out: linear display light 0-1, same size. */
export function unityModel(img: LinearImage, look: UnityLook, userLut: { n: number; table: Float32Array } | null = null): UnityResult {
  const b = look.b, W = img.width, H = img.height;
  const N = (k: string) => Number(b[k]), B = (k: string) => b[k] === true, S = (k: string) => String(b[k]);
  const notes = [...look.notes], stages: string[] = [];
  if (look.lutPath && !userLut) notes.push(`Color Lookup texture ${look.lutPath}: load the PNG to include it (left out).`);
  let src = new Tex(W, H, 3);
  for (let y = 0; y < H; y++) { const o = y * W; src.c[0].set(img.r.subarray(o, o + W), o); src.c[1].set(img.g.subarray(o, o + W), o); src.c[2].set(img.b.subarray(o, o + W), o); }
  const on = look.active;
  const source = on ? S('source') : 'Off', film = source === 'FilmTelecine';
  const sceneMode = source === 'StudioVideo' && S('cameraStageInput') === 'SceneLight';
  const sdPx = H / 576, frame = 0, seed = 0;
  const c = [0, 0, 0], t3 = [0, 0, 0], t4 = [0, 0, 0];

  // ---- Profile 8b: the scene-light camera, before URP's post-processing
  if (sceneMode) {
    const exposure = Math.pow(2, N('cameraExposure'));
    let wb = [1, 1, 1];
    if (B('whiteBalance')) { const k = kelvinToRgb(N('whiteBalanceK')), y = L709[0] * k[0] + L709[1] * k[1] + L709[2] * k[2]; wb = k.map((v) => y / Math.max(v, 1e-4)); }
    const gain = wb.map((v) => v * exposure);
    const sigma = N('signalToNoise') >= 69.9 ? 0 : Math.pow(10, -N('signalToNoise') / 20);
    const g = N('cameraGamma'), bs = N('blackStretch'), inC = solveOetf(bs, g), outC = solveOetf(4.5, g);
    const kp = N('kneePoint'), clip = N('whiteClip'), onMax = S('kneeMode') === 'MaxRgb';
    let slope = N('kneeSlope');
    if (B('autoKnee')) {
      // DCC auto-knee: a 64 x 36 probe of the exposed brightness, its 99th percentile (a still: no smoothing)
      const pw = 64, ph = 36, vals: number[] = [];
      for (let py = 0; py < ph; py++) for (let px = 0; px < pw; px++) {
        let r = 0, gg = 0, bb = 0;
        for (let yy = 0; yy < 4; yy++) for (let xx = 0; xx < 4; xx++) {
          src.sample((px + 0.5) / pw + ((xx + 0.5) / 4 - 0.5) / pw, (py + 0.5) / ph + ((yy + 0.5) / 4 - 0.5) / ph, t3);
          r += t3[0]; gg += t3[1]; bb += t3[2];
        }
        vals.push(Math.max(Math.max(r / 16, 0) * gain[0], Math.max(gg / 16, 0) * gain[1], Math.max(bb / 16, 0) * gain[2]));
      }
      vals.sort((x, y) => x - y);
      const peak = Math.min(N('autoKneeMax'), Math.max(1, vals[Math.min(vals.length - 1, Math.floor(vals.length * 0.99))]));
      const vPeak = camOetf(peak, g, bs, inC.b, inC.a);
      slope = vPeak > clip && vPeak > kp ? Math.min(1, Math.max(0.02, (clip - kp) / (vPeak - kp))) : 1;
      stages.push(`auto-knee: peak ${peak.toFixed(2)} x white, slope ${slope.toFixed(3)}`);
    }
    const smear = N('ccdSmear'), sSeed = featureHash(seed * 5 + 4) * 1000;
    const smearCol = new Float32Array(W);
    if (smear > 0) for (let x = 0; x < W; x++) {
      let sm = 0;
      for (let k = 0; k < 24; k++) { src.sample((x + 0.5) / W, (k + 0.5) / 24, t3); sm += Math.max((t3[0] * gain[0]) * L709[0] + (t3[1] * gain[1]) * L709[1] + (t3[2] * gain[2]) * L709[2] - 1, 0); }
      smearCol[x] = smear * sm * 0.5;
    }
    const video = new Tex(W, H, 3), csat = N('cameraSaturation');
    for (let yb = 0; yb < H; yb++) for (let x = 0; x < W; x++) {
      const j = src.i(x, yb);
      for (let k = 0; k < 3; k++) c[k] = Math.max(src.c[k][j], 0) * gain[k] + smearCol[x];
      if (sigma > 0) {
        const cx = Math.floor((x + 0.5) / sdPx), cy = Math.floor((yb + 0.5) / sdPx);
        c[0] += gauss(cx, cy, sSeed) * sigma; c[1] += gauss(cx, cy, sSeed + 11.7) * sigma; c[2] += gauss(cx, cy, sSeed + 23.9) * sigma;
      }
      const y = c[0] * L709[0] + c[1] * L709[1] + c[2] * L709[2];
      for (let k = 0; k < 3; k++) c[k] = camOetf(y + (c[k] - y) * csat, g, bs, inC.b, inC.a);
      kneeClip(c, kp, slope, clip, onMax);
      for (let k = 0; k < 3; k++) video.c[k][j] = c[k];
    }
    // pass 9: detail, saturation by level, exit through the exact inverse of the standard curve
    const out = new Tex(W, H, 3);
    finishCamera(video, out, b, sdPx, (v) => camInvOetf(Math.max(v, 0), g, 4.5, outC.b, outC.a), false);
    src = out;
    stages.push(`camera on scene light: exposure ${N('cameraExposure')} stops${B('whiteBalance') ? `, balanced to ${N('whiteBalanceK')} K` : ''}, gamma ${g}, black stretch ${bs}, knee ${kp}/${slope.toFixed(3)}, clip ${clip}`);
  }

  // ---- URP post-processing (LDR grading)
  {
    const p = look.post;
    for (let j = 0; j < W * H; j++) {
      c[0] = src.c[0][j]; c[1] = src.c[1][j]; c[2] = src.c[2][j];
      urpPost(c, p, userLut);
      src.c[0][j] = c[0]; src.c[1][j] = c[1]; src.c[2][j] = c[2];
    }
    stages.push(`URP post: exposure ${p.postExposure}, tonemap ${p.tonemap}${userLut && p.lutContribution > 0 ? `, Color Lookup ${userLut.n} x ${p.lutContribution}` : ''}${p.contrast ? `, contrast ${p.contrast}` : ''}${p.saturation ? `, saturation ${p.saturation}` : ''}`);
  }

  // ---- the Display-path camera or telecine (pass 1), after URP
  if (source !== 'Off' && !sceneMode) {
    const out = new Tex(W, H, 3);
    const bucket = 0, fseed = film ? bucket : frame;
    const weave = film ? N('gateWeave') : 0;
    const wx = (featureHash(fseed * 3 + 1) - 0.5) * 2 * weave * 0.5 * sdPx, wy = (featureHash(fseed * 3 + 2) - 0.5) * 2 * weave * sdPx;
    let noiseAmp = film ? 0 : Math.pow(10, -N('signalToNoise') / 20) * 4;
    if (N('signalToNoise') >= 69.9) noiseAmp = 0;
    const camSeed = featureHash(fseed) * 1000, px = 1 / W, py = 1 / H;
    const halation = film ? N('halation') : 0, grain = film ? N('grain') : 0, grainCell = Math.max(1, N('grainSize') * sdPx);
    const smear = !film ? N('ccdSmear') : 0;
    const vid = (u: number, v: number, o: number[]) => { src.sample(u, v, o); o[0] = toVideo(o[0]); o[1] = toVideo(o[1]); o[2] = toVideo(o[2]); return o; };
    const smearCol = new Float32Array(W);
    if (smear > 0) for (let x = 0; x < W; x++) {
      let sm = 0; const u = (x + 0.5) / W + wx * px;
      for (let k = 0; k < 24; k++) { vid(u, (k + 0.5) / 24, t3); sm += Math.max(luma(t3[0], t3[1], t3[2]) - 0.92, 0); }
      smearCol[x] = smear * sm * 0.5;
    }
    const detail = N('detail'), r = N('detailWidth') * sdPx, coring = N('detailCoring'), limit = N('detailLimit');
    const kp = N('kneePoint'), slope = N('kneeSlope'), clip = N('whiteClip'), onMax = !film && S('kneeMode') === 'MaxRgb';
    const sh = N('shadowSaturation'), hs = N('highlightSaturation'), fShoulder = N('filmShoulder'), fWhite = N('filmWhite');
    for (let yb = 0; yb < H; yb++) for (let x = 0; x < W; x++) {
      const u = (x + 0.5) / W + wx * px, v = (yb + 0.5) / H + wy * py;
      vid(u, v, c);
      const y0 = luma(c[0], c[1], c[2]);
      if (Math.abs(detail) > 1e-4) {
        let yn = 0;
        for (const [dx, dy] of [[r, 0], [-r, 0], [0, r], [0, -r]]) { vid(u + dx * px, v + dy * py, t3); yn += luma(t3[0], t3[1], t3[2]); }
        let hp = y0 - yn * 0.25;
        hp = Math.sign(hp) * Math.max(Math.abs(hp) - coring, 0);
        hp = Math.min(limit, Math.max(-limit, hp * detail)) * smoothstep(0.03, 0.15, y0);
        c[0] += hp; c[1] += hp; c[2] += hp;
      }
      if (film && halation > 0) {
        let hsum = 0; const rad = 3 * sdPx;
        for (let k = 0; k < 8; k++) { const a = k * Math.PI / 4; vid(u + Math.cos(a) * rad * px, v + Math.sin(a) * rad * py, t3); hsum += Math.max(luma(t3[0], t3[1], t3[2]) - 0.7, 0); }
        const hh = halation * (hsum / 8) * 2; c[0] += hh; c[1] += hh * 0.4; c[2] += hh * 0.2;
      }
      if (!film && smear > 0) { c[0] += smearCol[x]; c[1] += smearCol[x]; c[2] += smearCol[x]; }
      if (film) {
        for (let k = 0; k < 3; k++) {
          const xk = Math.max(c[k], 0), t = sat((xk - fShoulder) / Math.max(1e-3, 1 - fShoulder));
          c[k] = xk < fShoulder ? xk : fShoulder + (fWhite - fShoulder) * (1 - Math.exp(-2.2 * t)) / (1 - Math.exp(-2.2));
        }
      } else kneeClip(c, kp, slope, clip, onMax);
      for (let k = 0; k < 3; k++) c[k] = Math.max(c[k], 0);
      const y = luma(c[0], c[1], c[2]);
      const s = (sh + (1 - sh) * smoothstep(0.06, 0.35, y)) * (1 + (hs - 1) * smoothstep(0.6, 0.95, y));
      for (let k = 0; k < 3; k++) c[k] = y + (c[k] - y) * s;
      if (film && grain > 0) {
        const gx = (x + 0.5) / grainCell + camSeed, gy = (yb + 0.5) / grainCell + camSeed;
        const n = valueNoise(gx, gy) - 0.5;
        const nc = [valueNoise(gx + 17.1, gy + 17.1), valueNoise(gx + 31.7, gy + 31.7), valueNoise(gx + 47.3, gy + 47.3)];
        const amp = grain * 0.22 * (4 * y * (1 - y) + 0.12);
        for (let k = 0; k < 3; k++) c[k] += amp * (n + 0.35 * (nc[k] - 0.5));
      } else if (!film && noiseAmp > 0) {
        const cx = Math.floor((x + 0.5) / sdPx), cy = Math.floor((yb + 0.5) / sdPx);
        const n = hash12(cx + camSeed, cy + camSeed) + hash12(cx * 1.37 + camSeed + 5.3, cy * 1.37 + camSeed + 5.3) - 1;
        for (let k = 0; k < 3; k++) c[k] += n * noiseAmp * (1.25 - y);
      }
      const j = out.i(x, yb);
      for (let k = 0; k < 3; k++) out.c[k][j] = toLinear(c[k]);
    }
    src = out;
    stages.push(film ? `16mm telecine (Display path): shoulder ${fShoulder}, white ${fWhite}${grain ? `, grain ${grain}` : ''}${halation ? `, halation ${halation}` : ''}`
      : `studio camera (Display path, after URP): knee ${kp}/${slope}, clip ${clip}, detail ${detail}, saturation ${sh}/${hs}, ${N('signalToNoise')} dB`);
  }

  // ---- PAL transmission (+ PAL VHS, + the light tape layer)
  if (on && B('transmission')) {
    const lines = Math.round(N('lines')), samples = Math.round(SAMPLES_576 * lines / 576);
    const scale = samples / SAMPLES_576, rasterMHz = Math.fround(SAMPLE_MHZ * scale);
    const sigma = 0.1325 * SAMPLE_MHZ / Math.max(0.2, N('chromaBandwidth')) * scale;
    const delay = N('chromaDelay') * 0.001 * SAMPLE_MHZ * scale;
    const framePhase = B('subcarrier25Hz') ? 0 : (frame & 3) * 0.25, lineOffset = B('subcarrier25Hz') ? 25 / 15625 : 0;
    let yc = S('ycSeparation');
    if (yc === 'FromCombTick') yc = B('combFilter') ? 'Comb' : 'IdealNotch';
    const notch = yc === 'PeriodNotch' ? periodNotch(rasterMHz, N('notchDepth'), N('notchWidth')) : IDENTITY;
    const lumaFir = B('systemILimits') ? lumaLowPass(rasterMHz) : null;
    const peakTap = rasterMHz / 6.2, legal = B('legalise');
    const phase = (n: number, l: number) => 2 * Math.PI * (n * 0.25 + l * (0.75 + lineOffset) + framePhase);
    const vsw = (l: number) => (l % 2 === 0 ? 1 : -1);
    const SS = samples, LL = lines;

    // pass 2: resample the screen to the TV raster (video levels)
    let rgb = new Tex(SS, LL, 3);
    const better = B('betterResample');
    const lanczos2 = (x: number) => { x = Math.abs(x); if (x < 1e-4) return 1; if (x >= 2) return 0; const p = Math.PI * x; return 2 * Math.sin(p) * Math.sin(p * 0.5) / (p * p); };
    for (let yb = 0; yb < LL; yb++) for (let x = 0; x < SS; x++) {
      const u = (x + 0.5) / SS, v = (yb + 0.5) / LL;
      c[0] = c[1] = c[2] = 0;
      if (better) {
        let ws = 0;
        for (let iy = 0; iy < 8; iy++) for (let ix = 0; ix < 8; ix++) {
          const ox = (ix - 3.5) * 0.5, oy = (iy - 3.5) * 0.5, w = lanczos2(ox) * lanczos2(oy);
          src.sample(u + ox / SS, v + oy / LL, t3); c[0] += w * t3[0]; c[1] += w * t3[1]; c[2] += w * t3[2]; ws += w;
        }
        for (let k = 0; k < 3; k++) c[k] = toVideo(Math.max(c[k] / ws, 0));
      } else {
        for (let iy = 0; iy < 4; iy++) for (let ix = 0; ix < 4; ix++) { src.sample(u + ((ix + 0.5) / 4 - 0.5) / SS, v + ((iy + 0.5) / 4 - 0.5) / LL, t3); c[0] += t3[0]; c[1] += t3[1]; c[2] += t3[2]; }
        for (let k = 0; k < 3; k++) c[k] = toVideo(c[k] / 16);
      }
      const j = rgb.i(x, yb);
      rgb.c[0][j] = c[0]; rgb.c[1][j] = c[1]; rgb.c[2][j] = c[2];
    }
    stages.push(`resample to ${SS} x ${LL}${better ? ' (Lanczos-2)' : ' (4 x 4 box)'}`);

    if (B('tape') && B('palVhs')) { rgb = vhsModel(rgb, b, rasterMHz, frame); stages.push(`PAL VHS ${S('vhsSpeed')}: headroom ${N('vhsEmphasisHeadroom')}, colour ${N('vhsChromaBandwidth')} MHz, ${N('vhsSignalToNoise')} dB`); }

    const lumaOf = (t: Tex, x: number, yb: number) => luma(t.load(0, x, yb), t.load(1, x, yb), t.load(2, x, yb));
    const systemI = (x: number, yb: number, centre: number, lg: boolean) => {
      if (!lumaFir) return centre;
      let y = lumaFir[0] * centre;
      for (let k = 1; k <= HALF; k++) {
        let a = lumaOf(rgb, x - k, yb), bb = lumaOf(rgb, x + k, yb);
        if (lg) { a = sat(a); bb = sat(bb); }
        y += lumaFir[k] * (a + bb);
      }
      return y;
    };
    const yuvT = new Tex(SS, LL, 3); // x = U, y = V, z = Y (the decoder's layout)
    if (B('compositeDecode')) {
      const comp = new Tex(SS, LL, 1), rf = N('rfNoise'), rfSeed = featureHash(frame) * 1000;
      for (let yb = 0; yb < LL; yb++) for (let x = 0; x < SS; x++) {
        const j = rgb.i(x, yb), yuv = rgbToYuv(rgb.c[0][j], rgb.c[1][j], rgb.c[2][j]);
        if (legal) {
          const a = Math.hypot(yuv[1], yuv[2]); let k = 1;
          if (yuv[0] + a > 1.33) k = Math.min(k, (1.33 - yuv[0]) / Math.max(a, 1e-4));
          if (yuv[0] - a < -0.33) k = Math.min(k, (yuv[0] + 0.33) / Math.max(a, 1e-4));
          k = sat(k); yuv[1] *= k; yuv[2] *= k; yuv[0] = sat(yuv[0]);
        }
        yuv[0] = systemI(x, yb, yuv[0], legal);
        const ph = phase(x, yb);
        let s = yuv[0] + yuv[1] * Math.sin(ph) + vsw(yb) * yuv[2] * Math.cos(ph);
        if (rf > 0) s += (hash12(x + rfSeed, yb + rfSeed) - 0.5) * rf * 0.25;
        comp.c[0][j] = s;
      }
      const w5 = [0.125, 0.25, 0.25, 0.25, 0.125], comb = yc === 'Comb', pn = yc === 'PeriodNotch', perr = N('phaseError') * Math.PI / 180;
      for (let yb = 0; yb < LL; yb++) for (let x = 0; x < SS; x++) {
        let yAcc = 0, uA = 0, vA = 0;
        for (let k = -2; k <= 2; k++) {
          const s = comp.load(0, x + k, yb);
          let cc = s;
          if (comb) {
            const yComb = 0.5 * s + 0.25 * (comp.load(0, x + k, yb - 2) + comp.load(0, x + k, yb + 2));
            cc = s - yComb;
            if (k === 0) yAcc = yComb;
          } else if (!pn) yAcc += w5[k + 2] * s;
          const ph = phase(x + k, yb) + perr;
          uA += w5[k + 2] * cc * 2 * Math.sin(ph); vA += w5[k + 2] * cc * 2 * vsw(yb) * Math.cos(ph);
        }
        if (pn) { yAcc = notch[0] * comp.load(0, x, yb); for (let n = 1; n <= HALF; n++) yAcc += notch[n] * (comp.load(0, x - n, yb) + comp.load(0, x + n, yb)); }
        const j = yuvT.i(x, yb); yuvT.c[0][j] = uA; yuvT.c[1][j] = vA; yuvT.c[2][j] = yAcc;
      }
      stages.push(`PAL encode and home TV decode (${yc}${perr ? `, phase error ${N('phaseError')}°` : ''}${lumaFir ? ', System I 5.5 MHz' : ''}${rf ? `, snow ${rf}` : ''})`);
    } else {
      for (let yb = 0; yb < LL; yb++) for (let x = 0; x < SS; x++) {
        const j = rgb.i(x, yb), yuv = rgbToYuv(rgb.c[0][j], rgb.c[1][j], rgb.c[2][j]);
        yuvT.c[0][j] = yuv[1]; yuvT.c[1][j] = yuv[2]; yuvT.c[2][j] = systemI(x, yb, yuv[0], false);
      }
      stages.push('clean Y/C (studio monitor)');
    }
    // pass 5: colour low-pass, delay line, peaking, back to R'G'B'
    const dec = new Tex(SS, LL, 3), sg = Math.max(sigma, 0.3), dl = B('palDelayLine'), K = N('receiverPeaking');
    const chromaLine = (x: number, yb: number, o: number[]) => {
      let au = 0, av = 0, ws = 0; const centre = x - delay, c0 = Math.floor(centre);
      for (let k = -8; k <= 9; k++) { const n = c0 + k, d = n - centre, w = Math.exp(-0.5 * d * d / (sg * sg)); au += w * yuvT.load(0, n, yb); av += w * yuvT.load(1, n, yb); ws += w; }
      o[0] = au / Math.max(ws, 1e-4); o[1] = av / Math.max(ws, 1e-4); return o;
    };
    for (let yb = 0; yb < LL; yb++) for (let x = 0; x < SS; x++) {
      chromaLine(x, yb, t3);
      if (dl) { chromaLine(x, yb - 1, t4); t3[0] = 0.5 * (t3[0] + t4[0]); t3[1] = 0.5 * (t3[1] + t4[1]); }
      let y = yuvT.load(2, x, yb);
      if (Math.abs(K) > 1e-4) {
        const t0 = Math.floor(peakTap), fr = peakTap - t0;
        const yl = yuvT.load(2, x - t0, yb) + (yuvT.load(2, x - t0 - 1, yb) - yuvT.load(2, x - t0, yb)) * fr;
        const yr = yuvT.load(2, x + t0, yb) + (yuvT.load(2, x + t0 + 1, yb) - yuvT.load(2, x + t0, yb)) * fr;
        y += K * (1 - 0.5 * sat((y - 0.5) / 0.5)) * (y - 0.5 * (yl + yr));
      }
      yuvToRgb(y, t3[0], t3[1], c);
      const j = dec.i(x, yb); dec.c[0][j] = c[0]; dec.c[1][j] = c[1]; dec.c[2][j] = c[2];
    }
    // pass 6: back to the screen (+ the light tape layer)
    const out = new Tex(W, H, 3), tape = B('tape');
    const tSeed = featureHash(frame * 7 + 3) * 1000, jit = N('tapeJitter'), hsw = N('headSwitching'), trk = N('trackingBand'), tcn = N('tapeChromaNoise');
    for (let yb = 0; yb < H; yb++) for (let x = 0; x < W; x++) {
      let u = (x + 0.5) / W; const v = (yb + 0.5) / H, line = Math.floor(v * LL);
      let noise = 0, cnU = 0, cnV = 0;
      if (tape) {
        u += (hash12(line, tSeed) + hash12(line * 1.7, tSeed + 3.1) - 1) * 1.4 * jit / SS;
        if (line < 6) {
          u += (6 + (5 - line) * 3) * 0.5 * hsw / SS;
          noise += (hash12(u * 911, line + tSeed) - 0.5) * 0.14 * hsw;
        }
        const band = frac(0.22) * LL;
        if (Math.abs(line - band) < 3) noise += (0.04 + (hash12(u * 733, line + tSeed) - 0.5) * 0.11) * trk;
        const nx = u * SS / 32 + tSeed, ny = v * LL / 8 + tSeed;
        cnU = (valueNoise(nx, ny) - 0.5) * 0.06 * tcn; cnV = (valueNoise(nx + 41, ny + 41) - 0.5) * 0.06 * tcn;
      }
      dec.sample(u, v, c);
      if (tape) { const yuv = rgbToYuv(c[0], c[1], c[2]); yuvToRgb(yuv[0] + noise, yuv[1] * 0.92 + cnU, yuv[2] * 0.92 + cnV, c); }
      const j = out.i(x, yb);
      for (let k = 0; k < 3; k++) out.c[k][j] = toLinear(c[k]);
    }
    if (tape) stages.push(`tape layer: jitter ${jit}, head switching ${hsw}, tracking ${trk}, colour noise ${tcn}`);
    src = out;
  } else if (on && B('tape')) notes.push('Tape is ticked but PAL transmission is off: the shader only runs the tape inside the transmission stage, so nothing happens.');

  // the screen: 0-1 (an 8-bit back buffer)
  const r = new Float32Array(W * H), g = new Float32Array(W * H), bl = new Float32Array(W * H);
  for (let j = 0; j < W * H; j++) { r[j] = sat(src.c[0][j]); g[j] = sat(src.c[1][j]); bl[j] = sat(src.c[2][j]); }
  return { out: { width: W, height: H, r, g, b: bl, source: `Unity model: ${look.name}`, hdr: false }, notes, stages };
}

/** Scene-light pass 9: detail, saturation by level, then the exit curve (tube lag needs history: left out). */
function finishCamera(video: Tex, out: Tex, b: Record<string, Val>, sdPx: number, exit: (v: number) => number, _lag: boolean) {
  const W = video.w, H = video.h, px = 1 / W, py = 1 / H;
  const detail = Number(b.detail), r = Number(b.detailWidth) * sdPx, coring = Number(b.detailCoring), limit = Number(b.detailLimit);
  const sh = Number(b.shadowSaturation), hs = Number(b.highlightSaturation);
  const c = [0, 0, 0], t = [0, 0, 0];
  for (let yb = 0; yb < H; yb++) for (let x = 0; x < W; x++) {
    const j = video.i(x, yb);
    c[0] = video.c[0][j]; c[1] = video.c[1][j]; c[2] = video.c[2][j];
    const y0 = luma(c[0], c[1], c[2]);
    if (Math.abs(detail) > 1e-4) {
      const u = (x + 0.5) / W, v = (yb + 0.5) / H;
      let yn = 0;
      for (const [dx, dy] of [[r, 0], [-r, 0], [0, r], [0, -r]]) { video.sample(u + dx * px, v + dy * py, t); yn += luma(t[0], t[1], t[2]); }
      let hp = y0 - yn * 0.25;
      hp = Math.sign(hp) * Math.max(Math.abs(hp) - coring, 0);
      hp = Math.min(limit, Math.max(-limit, hp * detail)) * smoothstep(0.03, 0.15, y0);
      c[0] += hp; c[1] += hp; c[2] += hp;
    }
    for (let k = 0; k < 3; k++) c[k] = Math.max(c[k], 0);
    const y = luma(c[0], c[1], c[2]);
    const s = (sh + (1 - sh) * smoothstep(0.06, 0.35, y)) * (1 + (hs - 1) * smoothstep(0.6, 0.95, y));
    for (let k = 0; k < 3; k++) out.c[k][j] = exit(y + (c[k] - y) * s);
  }
}

/** PAL VHS (passes 11-16), record and play back the TV raster. Dropouts are random in time: left out of a still. */
function vhsModel(rgb: Tex, b: Record<string, Val>, rasterMHz: number, frame: number): Tex {
  const SS = rgb.w, LL = rgb.h;
  const band = b.vhsSpeed === 'LP' ? 2.67 : 3.38, fir = vhsLowPass(rasterMHz, band);
  const a = Math.exp(-1 / (rasterMHz * 1.3)), F = 5, k = F - 1, g = 1 / (1 + k * a), bp = F * a * g;
  const kA = g * a / bp, kB = g * (1 - a / bp) / (1 - bp);
  const sn = Number(b.vhsSignalToNoise), sigma = sn >= 69.9 ? 0 : Math.pow(10, -sn / 20) / Math.max(1e-3, noiseGain(fir));
  const cs = Math.max(0.1325 * rasterMHz / Math.max(0.1, Number(b.vhsChromaBandwidth)), 0.3), cd = Number(b.vhsChromaDelay) * 0.001 * rasterMHz;
  const rad = Math.min(32, Math.ceil(3 * 0.1325 * rasterMHz / Math.max(0.1, Number(b.vhsChromaBandwidth))));
  const Hd = Number(b.vhsEmphasisHeadroom), hSeed = featureHash(frame * 11 + 9) * 1000;
  const L = (x: number, yb: number) => luma(rgb.load(0, x, yb), rgb.load(1, x, yb), rgb.load(2, x, yb));
  const rec = new Tex(SS, LL, 3);
  for (let yb = 0; yb < LL; yb++) for (let x = 0; x < SS; x++) {
    const j = rgb.i(x, yb), yuv = rgbToYuv(rgb.c[0][j], rgb.c[1][j], rgb.c[2][j]);
    let y = fir[0] * yuv[0];
    for (let n = 1; n <= HALF; n++) y += fir[n] * (L(x - n, yb) + L(x + n, yb));
    rec.c[0][j] = yuv[1]; rec.c[1][j] = yuv[2]; rec.c[2][j] = y;
  }
  // one-pole y[n] = p y[n-1] + (1 - p) x[n] along each line, steady on the line's first sample (what the block passes add up to)
  const onePole = (t: Tex, yb: number, p: number) => {
    const o = new Float64Array(SS); let s = t.load(2, 0, yb);
    for (let x = 0; x < SS; x++) { s = p * s + (1 - p) * t.load(2, x, yb); o[x] = s; }
    return o;
  };
  for (let yb = 0; yb < LL; yb++) {
    const op = onePole(rec, yb, a);
    for (let x = 0; x < SS; x++) { const j = rec.i(x, yb), e = F * rec.c[2][j] - (F - 1) * op[x]; rec.c[2][j] = Math.min(1 + Hd, Math.max(-Hd, e)); }
  }
  for (let yb = 0; yb < LL; yb++) {
    const op = onePole(rec, yb, bp);
    for (let x = 0; x < SS; x++) { const j = rec.i(x, yb); rec.c[2][j] = kA * rec.c[2][j] + kB * op[x] + (sigma > 0 ? sigma * gauss(x, yb, hSeed) : 0); }
  }
  const out = new Tex(SS, LL, 3), c = [0, 0, 0];
  for (let yb = 0; yb < LL; yb++) for (let x = 0; x < SS; x++) {
    let y = fir[0] * rec.load(2, x, yb);
    for (let n = 1; n <= HALF; n++) y += fir[n] * (rec.load(2, x - n, yb) + rec.load(2, x + n, yb));
    const centre = x - cd, c0 = Math.floor(centre);
    let u = 0, v = 0, ws = 0;
    for (let n = -rad; n <= rad + 1; n++) {
      const d = (c0 + n) - centre, w = Math.exp(-0.5 * d * d / (cs * cs));
      u += w * (rec.load(0, c0 + n, yb) + rec.load(0, c0 + n, yb + 1)); v += w * (rec.load(1, c0 + n, yb) + rec.load(1, c0 + n, yb + 1)); ws += 2 * w;
    }
    yuvToRgb(y, u / Math.max(ws, 1e-4), v / Math.max(ws, 1e-4), c);
    const j = out.i(x, yb); out.c[0][j] = c[0]; out.c[1][j] = c[1]; out.c[2][j] = c[2];
  }
  return out;
}
