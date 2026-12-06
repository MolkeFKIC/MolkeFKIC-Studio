// CAMCORDER tab: the camera's automatic systems, stepped frame by frame (25 a second) so a clip behaves like the
// real thing: auto exposure (iris, then gain in low light), auto white balance, auto focus that hunts, handheld
// shake and the stabiliser, the power zoom, and the fader. All deterministic: the same clip and settings always
// give the same moves. The numbers are in docs/camcorder-spec.json (CAM.ae, CAM.awb, CAM.af_hunt, CAM.shake...).
import { LinearImage } from '../chain/exr';
import { planckXy } from '../chain/front';
import { rgbToXyz, inv3, rng } from '../chain/dsp';
import { cspec } from './cspec';
import { CamSettings, Style, styleOf } from './models';

export interface SceneStats { y: number; r: number; g: number; b: number; detail: number }
/** What the engine applies to one frame. */
export interface FrameControl {
  t: number; frame: number;
  light: number;                       // scene light reaching the sensor, x the picture (lux, iris and AGC)
  gainDb: number; lowLight: boolean;   // AGC
  wb: [number, number, number];        // white balance gains, with the scene light's colour (Rec. 709)
  blur: number;                        // focus blur, sigma in samples
  zoom: number; optical: number; digital: number;  // zoom now (1 = widest), its optical and digital parts
  crop: number;                        // stabiliser crop (1 = none)
  dx: number; dy: number; rot: number; // shake: picture moves (share of the picture height) and turns (radians)
  fade: number; fading: boolean;       // 0 = no fade, 1 = fully faded to black / white
  glitch: number;                      // record-start disturbance, 1 on the first frame, 0 after 4 frames
}

/** Centre-weighted average light, grey-world colour and a detail measure, from a thinned-out look at the picture. */
export function sceneStats(img: LinearImage): SceneStats {
  const w = img.width, h = img.height, step = Math.max(1, Math.floor(Math.sqrt(w * h / 20000)));
  let sy = 0, sw = 0, sr = 0, sg = 0, sb = 0, sd = 0, nd = 0;
  for (let y = 0; y < h; y += step) for (let x = 0; x < w; x += step) {
    const i = y * w + x, r = img.r[i], g = img.g[i], b = img.b[i];
    const yy = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    const u = (x / w - 0.5) * 2, v = (y / h - 0.5) * 2, wt = 1 + 2 * Math.exp(-(u * u + v * v) / 0.3);
    sy += Math.min(4, yy) * wt; sw += wt; sr += Math.min(4, r); sg += Math.min(4, g); sb += Math.min(4, b);
    if (x + step < w) { const j = i + step; sd += Math.abs(yy - (0.2126 * img.r[j] + 0.7152 * img.g[j] + 0.0722 * img.b[j])); nd++; }
  }
  const cnt = Math.ceil(h / step) * Math.ceil(w / step);
  return { y: sy / sw, r: sr / cnt, g: sg / cnt, b: sb / cnt, detail: nd ? sd / nd : 0 };
}

const XYZ_TO_709 = inv3(rgbToXyz([0.64, 0.33], [0.30, 0.60], [0.15, 0.06], [0.3127, 0.3290]));
/** A light's colour as Rec. 709 gains against 6500 K, at equal luminance. */
export function lightColour(K: number): [number, number, number] {
  const f = (T: number) => { const [x, y] = planckXy(T), X = x / y, Z = (1 - x - y) / y; return XYZ_TO_709.map((r) => r[0] * X + r[1] + r[2] * Z); };
  const a = f(K), b = f(6500), g = a.map((v, i) => v / b[i]);
  const Y = 0.2126 * g[0] + 0.7152 * g[1] + 0.0722 * g[2];
  return [g[0] / Y, g[1] / Y, g[2] / Y];
}

const smooth = (x: number) => x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x);

export class Autos {
  private st: Style; private c: CamSettings;
  private logG = 0; private wbLog: [number, number, number] = [0, 0, 0]; private wbHold: [number, number, number] | null = null;
  private lastY = 0; private lastHunt = -99; private hunts: { at: number; len: number }[] = [];
  private first = true; private phases: number[];
  constructor(c: CamSettings) {
    this.c = c; this.st = styleOf(c.style);
    const r = rng(c.seed * 7717 + 3);
    this.phases = Array.from({ length: 12 }, () => r.u() * Math.PI * 2);
    for (const s of c.huntTimes.split(/[,\s]+/).map(Number).filter((x) => Number.isFinite(x) && x >= 0)) this.hunts.push({ at: s, len: this.huntLen(false) });
    if (c.focus === 'auto' && c.huntAtStart) this.hunts.push({ at: 0, len: this.huntLen(false) });
  }
  private huntLen(dark: boolean) {
    const H = cspec.row('CAM.af_hunt').values as Record<string, number>;
    return (this.st.af === 'ir' ? H.ir_s : H.ttl_s) * (dark ? H.lowlight_extra : 1);
  }
  /** Light (lux / full-video lux) and the most gain the AGC can add. */
  private range() {
    const full = this.st.minLux * cspec.num('CAM.full_video_factor');
    return { lux: this.c.sceneLux / full, agc: Math.pow(10, cspec.num('CAM.agc_max') / 20), iris: Math.pow(2, -cspec.v('CAM.ae', 'iris_stops')) };
  }
  zoomAt(t: number) {
    const c = this.c, max = this.st.zoom * Math.max(1, this.st.dzoom);
    const k = c.zoomSecs > 0 ? smooth((t - c.zoomAt) / c.zoomSecs) : t >= c.zoomAt ? 1 : 0;
    const a = Math.min(max, Math.max(1, c.zoomFrom)), b = Math.min(max, Math.max(1, c.zoomTo));
    const z = Math.exp(Math.log(a) + (Math.log(b) - Math.log(a)) * k);
    const optical = Math.min(z, this.st.zoom);
    return { zoom: z, optical, digital: z / optical };
  }

  /** The next frame (25 a second, in order). `clipSeconds` is the clip's length (for the fade out). */
  step(s: SceneStats, frame: number, clipSeconds: number): FrameControl {
    const c = this.c, st = this.st, t = frame / 25, dt = 1 / 25;
    const AE = cspec.row('CAM.ae').values as Record<string, number>, AWB = cspec.row('CAM.awb').values as Record<string, number>;
    const R = this.range();
    // ---- exposure: the iris closes down in bright light; in low light it opens fully, then the gain comes up
    const meter = Math.max(1e-5, s.y);
    const want = c.exposure === 'manual' ? Math.pow(2, c.manualEV) / R.lux
      : AE.target / (meter * R.lux) * (c.blc ? Math.pow(2, AE.blc_ev) : 1);
    const target = Math.log(Math.min(R.agc, Math.max(R.iris, want)));
    if (this.first || c.exposure === 'manual') this.logG = target;
    else this.logG += (target - this.logG) * (1 - Math.exp(-dt / AE.tau_s));
    const G = Math.exp(this.logG), gainDb = G > 1 ? 20 * Math.log10(G) : 0;
    // ---- white balance: the scene's light colour, then the camera's correction
    const light = lightColour(c.sceneK);
    const raw = [s.r * light[0], s.g * light[1], s.b * light[2]];
    const Y = Math.max(1e-6, 0.2126 * raw[0] + 0.7152 * raw[1] + 0.0722 * raw[2]);
    const lo = lightColour(AWB.k_max), hi = lightColour(AWB.k_min);
    const clampG = (g: number, k: number) => Math.min(Math.max(1 / lo[k], 1 / hi[k]), Math.max(Math.min(1 / lo[k], 1 / hi[k]), g));
    const autoWb = [0, 1, 2].map((k) => Math.log(clampG(Math.pow(Y / Math.max(1e-6, raw[k]), AWB.share), k))) as [number, number, number];
    let wbLog: [number, number, number];
    if (c.wb === 'indoor' || c.wb === 'outdoor') { const b = lightColour(c.wb === 'indoor' ? AWB.indoor_k : AWB.outdoor_k); wbLog = [Math.log(1 / b[0]), Math.log(1 / b[1]), Math.log(1 / b[2])]; }
    else if (c.wb === 'hold') { this.wbHold ??= autoWb; wbLog = this.wbHold; }
    else if (this.first) wbLog = autoWb;
    else { const a = 1 - Math.exp(-dt / AWB.tau_s); wbLog = this.wbLog.map((v, k) => v + (autoWb[k] - v) * a) as [number, number, number]; }
    this.wbLog = wbLog;
    const wb = [0, 1, 2].map((k) => Math.exp(wbLog[k]) * light[k]) as [number, number, number];
    // ---- focus: hunts at the start, at the times you set, and when the picture changes a lot
    const dark = gainDb > 6;
    if (c.focus === 'auto' && c.huntOnChange && !this.first && Math.abs(Math.log(meter / Math.max(1e-5, this.lastY))) > 0.7 && t - this.lastHunt > 2) {
      this.hunts.push({ at: t, len: this.huntLen(dark) }); this.lastHunt = t;
    }
    this.lastY = this.first ? meter : this.lastY + (meter - this.lastY) * 0.2;
    let blur = 0;
    const H = cspec.row('CAM.af_hunt').values as Record<string, number>;
    if (c.focus === 'manual') blur = c.manualBlur;
    else for (const h of this.hunts) {
      const u = (t - h.at) / h.len;
      if (u < 0 || u >= 1) continue;
      blur = Math.max(blur, H.max_blur * (1 - u) * Math.abs(Math.sin(Math.PI * H.cycles * u + 0.4)));
    }
    // ---- zoom, stabiliser, shake (bigger at the long end of the zoom)
    const z = this.zoomAt(t);
    const SH = cspec.row('CAM.shake').values as Record<string, number>;
    const eis = c.eis && st.eis;
    const amp = SH[st.body] * c.shake * (eis ? SH.eis_keep : 1) * Math.min(4, Math.pow(z.zoom, 0.8));
    const base = st.body === 'shoulder' ? 0.35 : st.body === 'compact' ? 0.8 : 1.3, p = this.phases;
    const wave = (k: number) => (Math.sin(2 * Math.PI * base * 0.53 * t + p[k]) * 0.55 + Math.sin(2 * Math.PI * base * 1.37 * t + p[k + 1]) * 0.3
      + Math.sin(2 * Math.PI * base * 3.11 * t + p[k + 2]) * 0.15 * (st.body === 'palm' ? 1.6 : 1));
    const dx = amp * wave(0), dy = amp * wave(3), rot = amp * 0.6 * wave(6);
    // ---- fader
    let fade = 0, fading = false;
    if (c.fadeIn > 0 && t < c.fadeIn) { fade = Math.max(fade, 1 - t / c.fadeIn); fading = true; }
    if (c.fadeOut > 0 && t > clipSeconds - c.fadeOut) { fade = Math.max(fade, Math.min(1, (t - (clipSeconds - c.fadeOut)) / c.fadeOut)); fading = true; }
    const glitch = c.recGlitch && frame < 4 ? 1 - frame / 4 : 0;
    this.first = false;
    return { t, frame, light: R.lux * G, gainDb, lowLight: G >= R.agc * 0.99, wb, blur, zoom: z.zoom, optical: z.optical, digital: z.digital,
      crop: eis ? SH.eis_zoom : 1, dx, dy, rot, fade, fading, glitch };
  }
}

/** For a still (or a preview of one moment): run the autos from the start up to `t` on the same picture. */
export function controlAt(c: CamSettings, s: SceneStats, t: number, clipSeconds: number): FrameControl {
  const a = new Autos(c), last = Math.max(0, Math.round(t * 25));
  let ctl = a.step(s, 0, clipSeconds);
  for (let f = 1; f <= last; f++) ctl = a.step(s, f, clipSeconds);
  return ctl;
}
