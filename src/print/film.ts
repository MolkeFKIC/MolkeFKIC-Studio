// PRINT LAB: 35 mm colour (or B&W) negative film, printed on a minilab. The order is the real one:
//   camera lens -> the film's layers (characteristic curve + grain, with the date back's LCD exposing the corner)
//   -> dust on the negative -> the printer's automatic exposure (integration to grey) and the operator's buttons
//   -> the paper's curve -> the white border -> years of fading.
// Every number is read from docs/print-lab-spec.json.
import { Img, blank, blurPlane, noisePlane, sample, cropTo, resize, rng, Rng, clamp01 } from './image';
import { spec, num, vals, allRows } from './spec';
import { drawSegments } from './glyphs';

export type CameraKind = 'disposable' | 'compact' | 'slr';
export type PrintSize = 'enprint' | '6x4' | '7x5' | '8x10';
export type Surface = 'F' | 'E' | 'N';
export type Storage = 'album' | 'display' | 'sunny';

export interface PhotoSettings {
  camera: CameraKind;
  stock: string;            // P.stock.<key>
  exposure: number;         // stops from correct
  flash: boolean;
  size: PrintSize;
  surface: Surface;
  border: number;           // mm of white border (0 = borderless)
  correction: number;       // 0..1 how much of integration to grey the printer applies (spec P.lab.correction)
  density: number;          // operator's density buttons (+ = darker print)
  cyan: number; magenta: number; yellow: number; // colour buttons (+ = more of that colour in the print)
  grain: number;            // 1 = the data sheet's grain
  lens: number;             // 1 = the camera's lens softness
  date: boolean;
  dateText: string;         // e.g. "'94 7 12"
  dust: number;             // specks on the negative (print white)
  negative: boolean;        // show the negative (or the slide) instead of the print
  // ---- added 4 Dec 2026 (more film looks). Every one is an exact no-op at its default, so older recipes are unchanged.
  format: FilmFormat;       // negative size (P.neg.formats)
  light: SceneLight;        // the light the picture was taken in (P.light.*)
  push: number;             // stops pushed (+) or pulled (-) in development (P.neg.push)
  expired: number;          // years past the film's date when shot (P.neg.expired)
  crossProcess: boolean;    // slide film developed as a negative (C-41) (P.slide.xpro)
  filter: BwFilter;         // filter on the lens for B&W film (P.bw.filters)
  bwPaper: BwPaper;         // 'colour' = the minilab's colour paper (as before); else a darkroom paper (P.bw.papers)
  grade: number;            // darkroom paper contrast grade 0-5 (P.bw.grades)
  slidePrint: SlidePrint;   // how a slide is printed (P.slide.print)
}
export type FilmFormat = '135' | 'half' | '110' | 'disc' | '645' | '66' | '67';
export type SceneLight = 'daylight' | 'tungsten' | 'fluorescent';
export type BwFilter = 'none' | 'yellow' | 'orange' | 'red' | 'green';
export type BwPaper = 'colour' | 'rc' | 'fibre' | 'warm' | 'cool' | 'sepia' | 'selenium' | 'lith';
export type SlidePrint = 'ilfochrome' | 'rtype';

export interface Ageing { years: number; storage: Storage }

/** Every film in the spec table, in table order (the first eleven are the original 2 Dec set). */
export const STOCK_KEYS = allRows().filter((r) => r.id.startsWith('P.stock.')).map((r) => r.id.slice(8));
export interface Stock {
  iso: number; rms: number; saturation: number; kind: 'colour' | 'bw' | 'slide';
  // optional character (4 Dec 2026); absent = the 2 Dec behaviour exactly
  gamma?: number;            // the film's own contrast (negative gamma, or a slide's mid-tone gamma)
  layers?: number[];         // each layer's contrast relative to the film's (r, g, b): tone-dependent colour, survives printing
  matrix?: number[];         // 3 x 3 spectral cross-talk in exposure (rows sum to 1, so greys stay grey)
  spectral?: number[];       // B&W: how the film sees red, green, blue (replaces the eye's weights)
  latitude?: { under: number; over: number };
  balance?: 'daylight' | 'tungsten';
  grain_size?: number;       // grain clump size relative to P.neg.grain_size
  halation?: number;         // glow round highlights (infrared film has no anti-halation backing)
  infrared?: number;         // B&W infrared: how strongly foliage glows (guessed from green-ness; see P.bw.infrared)
  brand?: string;            // fading family (P.age.fade keys); default from the key's first letter
  dmax?: number;             // a slide's maximum density
}
export const stock = (k: string) => vals<Stock>(`P.stock.${k}`) ?? vals<Stock>('P.stock.kg200');
export const brandOf = (k: string): string => stock(k).brand ?? (k.startsWith('f') ? 'fuji' : k.startsWith('a') ? 'agfa' : 'kodak');

interface Lens { focal: number; f: number; blur_um: number; edge_blur_um: number; vignette_stops: number; ca_um: number; flash_m: number[] }
const lensOf = (c: CameraKind) => vals<Lens>(c === 'disposable' ? 'P.cam.disposable' : c === 'compact' ? 'P.cam.compact' : 'P.cam.slr');

export function printSizeMm(size: PrintSize): [number, number] {
  const s = vals<Record<string, [number, number]>>('P.paper.sizes');
  return s[size] ?? s['6x4'];
}

/** A smooth limit: straight line between lo and hi, rolling off gently outside (toe and shoulder). */
function softClip(x: number, lo: number, hi: number, w: number) {
  const sp = (v: number) => (v > 20 ? v : Math.log1p(Math.exp(v)));
  return lo + w * sp((x - lo) / w) - w * sp((x - hi) / w);
}

/** The picture's lens: soft centre getting softer to the edges, light fall-off, and colour fringes (plastic lens). */
function lens(img: Img, cam: CameraKind, umPerPx: number, amount: number, flash: boolean) {
  const L = lensOf(cam), { w, h } = img;
  const sharp = (L.blur_um * amount) / umPerPx / 2.355, soft = (L.edge_blur_um * amount) / umPerPx / 2.355;
  const ca = (L.ca_um * amount) / umPerPx;
  const cx = (w - 1) / 2, cy = (h - 1) / 2, rmax = Math.hypot(cx, cy);
  const out: Float32Array[] = [];
  for (const [ci, p] of [img.r, img.g, img.b].entries()) {
    const a = p.slice(), b = p.slice();
    blurPlane(a, w, h, sharp); blurPlane(b, w, h, soft);
    // lateral colour: red drawn a little outwards, blue a little inwards
    const k = ci === 0 ? ca / rmax : ci === 2 ? -ca / rmax : 0;
    const o = new Float32Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const dx = x - cx, dy = y - cy, r2 = (dx * dx + dy * dy) / (rmax * rmax);
      const sx = cx + dx * (1 - k), sy = cy + dy * (1 - k);
      const va = k ? sample(a, w, h, sx, sy) : a[y * w + x], vb = k ? sample(b, w, h, sx, sy) : b[y * w + x];
      let v = va + (vb - va) * Math.min(1, r2 * 1.2);
      v *= Math.pow(2, -L.vignette_stops * r2);  // fall-off, full value in the corners
      if (flash) v = v * 0.35 + v * 1.6 * Math.exp(-r2 * 2.2); // on-camera flash: bright middle, dark surroundings (art control)
      o[y * w + x] = v;
    }
    out.push(o);
  }
  img.r = out[0]; img.g = out[1]; img.b = out[2];
}

/** Draw the date back's digits into a mask (0..1) in the frame's bottom-right corner. */
function dateMask(w: number, h: number, mmPerPx: number, text: string): Float32Array {
  const d = vals<{ digit_height_mm: number; margin_mm: number[] }>('P.cam.date_imprint');
  const m = new Float32Array(w * h), hpx = d.digit_height_mm / mmPerPx;
  drawSegments(m, w, h, text, w - d.margin_mm[0] / mmPerPx, h - d.margin_mm[1] / mmPerPx, hpx);
  blurPlane(m, w, h, Math.max(0.6, 0.05 / mmPerPx)); // LCD light spreads in the base
  return m;
}

export interface FilmResult { img: Img; notes: string[] }

/**
 * Make the print. `src` is linear light (0.18 = a mid grey at correct exposure). The output covers the whole print
 * (border included) at `dpi`.
 */
export function photoPrint(src: Img, s: PhotoSettings, age: Ageing, dpi: number, seed: number, landscape: boolean): FilmResult {
  const notes: string[] = [];
  const R = rng(seed);
  let [pw, ph] = printSizeMm(s.size);
  if (!landscape) [pw, ph] = [ph, pw];
  const W = Math.max(8, Math.round((pw / 25.4) * dpi)), H = Math.max(8, Math.round((ph / 25.4) * dpi));
  const mmPerPx = pw / W;
  const bpx = Math.round(s.border / mmPerPx);
  const iw = Math.max(4, W - 2 * bpx), ih = Math.max(4, H - 2 * bpx);
  // the part of the 36 x 24 frame that reaches the paper: the printer's mask, then the paper's shape
  const fr = s.format && s.format !== '135' ? formatFrame(s.format) : vals<{ w: number; h: number }>('P.neg.frame'), crop = num('P.paper.crop');
  let fw = fr.w * (1 - 2 * crop), fh = fr.h * (1 - 2 * crop);
  if (!landscape) [fw, fh] = [fh, fw];
  if (fw / fh > iw / ih) fw = fh * (iw / ih); else fh = fw / (iw / ih);
  const umPerPx = (fw * 1000) / iw;
  notes.push(`Negative area printed: ${fw.toFixed(1)} x ${fh.toFixed(1)} mm; ${umPerPx.toFixed(1)} um of film per pixel.`);

  // 1. the scene, framed like the viewfinder, through the lens
  const scene = resize(cropTo(src, iw / ih), iw, ih);
  const st = stock(s.stock);
  const pushed = s.push ? s.push : 0, decades = s.expired > 0 ? s.expired / 10 : 0;
  const ex = decades ? vals<ExpiredRow>('P.neg.expired') : null, pu = pushed ? vals<PushRow>('P.neg.push') : null;
  // pushing = rating the film faster (less light reaches it); old film has lost speed
  const lost = pushed + (ex ? ex.speed_loss_stops * decades : 0);
  const gain = Math.pow(2, lost ? s.exposure - lost : s.exposure);
  for (const p of [scene.r, scene.g, scene.b]) for (let i = 0; i < p.length; i++) p[i] *= gain;
  const cast = lightCast(s.light, st);
  if (cast) { castScene(scene, cast); notes.push(`Light: ${s.light} on ${st.balance ?? 'daylight'}-balanced film, exposure x ${cast.map((v) => v.toFixed(2)).join(' / ')} (R / G / B).`); }
  lens(scene, s.camera, umPerPx, s.lens, s.flash);
  if (st.halation) halate(scene, st.halation, umPerPx);

  const slide = st.kind === 'slide', xp = slide && !!s.crossProcess;
  if (slide && !xp) return slidePrint(scene, s, st, age, R, { W, H, bpx, iw, ih, umPerPx }, notes);

  // 2. the film's layers
  const bw = st.kind === 'bw';
  const xpr = xp ? vals<{ mask: number; gamma: number; layers: number[] }>('P.slide.xpro') : null;
  const mask = vals<{ r: number; g: number; b: number }>('P.neg.mask'), maskArr = bw ? [0.1, 0.1, 0.1] : xpr ? [xpr.mask, xpr.mask, xpr.mask] : [mask.r, mask.g, mask.b];
  let gamma = num('P.neg.gamma');
  const greyD = num('P.neg.grey_density');
  let lat = vals<{ under: number; over: number }>('P.neg.latitude');
  if (st.gamma && !xp) gamma = st.gamma;
  if (xpr) gamma = xpr.gamma;
  if (pu) gamma *= 1 + pu.gamma_per_stop * pushed;
  if (ex) gamma *= Math.max(0.5, 1 - ex.contrast_loss * decades);
  if (st.latitude && !xp) lat = st.latitude;
  const layerG = xpr ? xpr.layers : st.layers ?? null;
  if (gamma !== num('P.neg.gamma') || layerG) notes.push(`Negative contrast ${gamma.toFixed(2)}${layerG ? ` (layers ${layerG.map((v) => v.toFixed(2)).join(' / ')})` : ''}.`);
  const bwW = bw ? bwWeights(st, s.filter) : null;
  const netGrey = greyD - mask.r; // density above the mask for a grey card
  const lo = lat.under * Math.log10(2), hi = lat.over * Math.log10(2);
  const sat = st.saturation;
  const n = iw * ih, dens = [new Float32Array(n), new Float32Array(n), new Float32Array(n)];
  const dm = s.date ? dateMask(iw, ih, fw / iw, s.dateText) : null;
  const lg = vals<{ r: number; g: number; b: number }>('P.neg.layer_grain'), layerGrain = bw ? [1, 1, 1] : [lg.r, lg.g, lg.b];
  // Selwyn: RMS is 1000 x sigma(D) through a 48 um round aperture at D = 1.0; per pixel it scales with 1 / pixel size
  const ap = num('P.neg.rms_aperture'), apArea = Math.PI * (ap / 2) * (ap / 2);
  let rms = st.rms;
  if (pu) rms *= 1 + pu.rms_per_stop * Math.max(0, pushed);
  if (ex) rms *= 1 + ex.grain_up * decades;
  const sigma1 = (rms / 1000) * Math.sqrt(apArea / (umPerPx * umPerPx)) * s.grain;
  const grainPx = st.grain_size ? (num('P.neg.grain_size') * st.grain_size) / umPerPx : num('P.neg.grain_size') / umPerPx;
  notes.push(`Grain: RMS ${rms === st.rms ? st.rms : rms.toFixed(1)} -> ${sigma1.toFixed(4)} density per pixel (Selwyn).`);
  const grainNoise = bw ? [noisePlane(iw, ih, R, grainPx)] : [noisePlane(iw, ih, R, grainPx), noisePlane(iw, ih, R, grainPx), noisePlane(iw, ih, R, grainPx)];
  for (let i = 0; i < n; i++) {
    let r = scene.r[i], g = scene.g[i], b = scene.b[i];
    const y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    if (bwW) { r = g = b = bwSee(r, g, b, bwW); }
    else if (bw) { r = g = b = y; } else { r = Math.max(0, y + sat * (r - y)); g = Math.max(0, y + sat * (g - y)); b = Math.max(0, y + sat * (b - y)); }
    if (st.matrix && !bw) { const m = st.matrix, r0 = r, g0 = g, b0 = b; r = Math.max(0, m[0] * r0 + m[1] * g0 + m[2] * b0); g = Math.max(0, m[3] * r0 + m[4] * g0 + m[5] * b0); b = Math.max(0, m[6] * r0 + m[7] * g0 + m[8] * b0); }
    if (dm && dm[i] > 0.002) { const k = dm[i] * 3; r += k; g += k * 0.22; b += k * 0.01; } // the orange-red LCD light
    const e = [r, g, b];
    for (let c = 0; c < 3; c++) {
      const x = Math.log10(Math.max(1e-6, e[c]) / 0.18);
      let d = netGrey + (layerG ? gamma * layerG[c] : gamma) * softClip(x, lo, hi, 0.25);
      d = Math.max(0, d);
      const g1 = grainNoise[bw ? 0 : c][i] * sigma1 * layerGrain[c] * Math.sqrt(Math.max(0.15, d / 1.0));
      dens[c][i] = maskArr[c] + d + g1;
    }
  }
  // old film: chemical fog over the whole frame, the top (blue-sensitive, yellow-dye) layer worst
  if (ex) { const f = bw ? [ex.fog.g, ex.fog.g, ex.fog.g] : [ex.fog.r, ex.fog.g, ex.fog.b]; for (let c = 0; c < 3; c++) { const k = f[c] * decades; for (let i = 0; i < n; i++) dens[c][i] += k; }
    notes.push(`Expired ${s.expired} years: -${(ex.speed_loss_stops * decades).toFixed(1)} stops, fog +${(f[2] * decades).toFixed(2)} D (blue layer).`); }
  // 3. dust on the negative: opaque specks and hairs, so they print white
  if (s.dust > 0) dustOn(dens, iw, ih, s.dust, umPerPx, R);

  if (s.negative) {
    const out = blank(iw, ih);
    for (let i = 0; i < n; i++) { out.r[i] = Math.pow(10, -dens[0][i]); out.g[i] = Math.pow(10, -dens[1][i]); out.b[i] = Math.pow(10, -dens[2][i]); }
    notes.push('Showing the negative (light through it).');
    return { img: out, notes };
  }

  // 4. the printer: average density of each layer (LATD), printed toward grey by the correction slope
  const ref = maskArr.map((m) => m + netGrey);
  const latd = [0, 1, 2].map((c) => { let t = 0; for (let i = 0; i < n; i += 3) t += dens[c][i]; return t / Math.ceil(n / 3); });
  const darkroom = bw && !!s.bwPaper && s.bwPaper !== 'colour';
  const corr = darkroom ? num('P.bw.test_strip') : s.correction, button = num('P.lab.button');
  const colourButtons = [s.cyan, s.magenta, s.yellow];
  const offset = [0, 1, 2].map((c) => ref[c] + corr * (latd[c] - ref[c]) + button * (s.density + colourButtons[c]));
  notes.push(`Printer: LATD ${latd.map((v) => v.toFixed(2)).join(' / ')}, correction ${Math.round(corr * 100)} %.`);
  if (darkroom) return darkroomPrint(dens[1], offset[1], s, age, { W, H, bpx, iw, ih }, notes);

  // 5. the paper
  const surf = vals<Record<string, number>>('P.paper.surfaces');
  const dmin = surf.dmin, dmax = surf[s.surface] ?? 2.1, pg = num('P.paper.gamma');
  const span = dmax - dmin, k = (4 * pg) / span, mid = 0.745;     // 18 % grey on paper = density 0.745
  const x0 = Math.log(span / (mid - dmin) - 1) / k;
  const paperD = (x: number) => dmin + span / (1 + Math.exp(-k * (x - x0)));
  const pd = [new Float32Array(W * H).fill(dmin), new Float32Array(W * H).fill(dmin), new Float32Array(W * H).fill(dmin)];
  for (let y = 0; y < ih; y++) for (let x = 0; x < iw; x++) {
    const i = y * iw + x, o = (y + bpx) * W + x + bpx;
    for (let c = 0; c < 3; c++) pd[c][o] = paperD(offset[c] - dens[c][i]);
  }
  // 6. years: dyes fade, the white yellows
  ageDyes(pd, dmin, age, bw ? 'kodak' : brandOf(s.stock), notes);
  const out = blank(W, H);
  for (let i = 0; i < W * H; i++) { out.r[i] = Math.pow(10, -pd[0][i]); out.g[i] = Math.pow(10, -pd[1][i]); out.b[i] = Math.pow(10, -pd[2][i]); }
  return { img: out, notes };
}

/** Dye fading (Wilhelm's least-stable-dye measure, stand-in rates in the spec table) on dye densities in place. */
export function ageDyes(pd: Float32Array[], dmin: number, age: Ageing, brand: string, notes: string[]) {
  if (age.years <= 0) return;
  const f = vals<{ dark_years_20pc: Record<string, number>; light_years_20pc: Record<string, number>;
    dark_order: Record<string, number>; light_order: Record<string, number>; stain_per_decade: number }>('P.age.fade');
  const dark = age.storage === 'album';
  const y20 = (dark ? f.dark_years_20pc : f.light_years_20pc)[brand] ?? 20;
  const light = age.storage === 'sunny' ? 2.5 : 1; // a window wall fades much faster than a pub's inside wall
  const order = dark ? f.dark_order : f.light_order;
  const t = (age.years * light) / y20;                   // 1 = the least stable dye has lost 20 %
  // dyes: c (red density), m (green), y (blue)
  const loss = [order.c, order.m, order.y].map((o) => 1 - Math.exp(Math.log(0.8) * t * o));
  const stain = f.stain_per_decade * (age.years / 10) * (dark ? 1 : 0.6);
  for (let c = 0; c < 3; c++) {
    const p = pd[c], keep = 1 - loss[c], st = c === 2 ? stain : c === 1 ? stain * 0.35 : stain * 0.1;
    for (let i = 0; i < p.length; i++) p[i] = dmin + (p[i] - dmin) * keep + st;
  }
  notes.push(`Ageing ${age.years} years (${age.storage}): dyes kept C ${Math.round((1 - loss[0]) * 100)} % M ${Math.round((1 - loss[1]) * 100)} % Y ${Math.round((1 - loss[2]) * 100)} %, yellow stain +${stain.toFixed(2)} D.`);
}

function dustOn(dens: Float32Array[], w: number, h: number, amount: number, umPerPx: number, R: Rng) {
  const specks = Math.round(amount * 40 * (w * h) / 1e6 + amount * 12);
  for (let s = 0; s < specks; s++) {
    const hair = R.next() < 0.18;
    const cx = R.next() * w, cy = R.next() * h, size = (8 + R.next() * 30) / umPerPx;
    if (hair) {
      let x = cx, y = cy, a = R.next() * Math.PI * 2;
      const len = (300 + R.next() * 1500) / umPerPx;
      for (let t = 0; t < len; t += 0.5) {
        a += (R.next() - 0.5) * 0.15; x += Math.cos(a) * 0.5; y += Math.sin(a) * 0.5;
        const xi = x | 0, yi = y | 0;
        if (xi >= 0 && yi >= 0 && xi < w && yi < h) for (const d of dens) d[yi * w + xi] = Math.max(d[yi * w + xi], 2.6);
      }
    } else {
      const r = Math.max(0.6, size / 2);
      for (let y = Math.floor(cy - r); y <= cy + r; y++) for (let x = Math.floor(cx - r); x <= cx + r; x++) {
        if (x < 0 || y < 0 || x >= w || y >= h) continue;
        const q = clamp01(r + 0.5 - Math.hypot(x - cx, y - cy));
        if (q > 0) for (const d of dens) d[y * w + x] = d[y * w + x] * (1 - q) + 2.6 * q;
      }
    }
  }
}

export const describeStock = (k: string) => spec(`P.stock.${k}`);

// ======================================================================================================================
// More film looks (4 Dec 2026). Everything below is only reached when a recipe or control asks for it, so the
// 2 Dec recipes go through exactly the code above, unchanged (npm run test:print stays bit-identical).

interface ExpiredRow { speed_loss_stops: number; contrast_loss: number; grain_up: number; fog: { r: number; g: number; b: number } }
interface PushRow { gamma_per_stop: number; rms_per_stop: number }
interface Geo { W: number; H: number; bpx: number; iw: number; ih: number; umPerPx?: number }

/** The negative's size for a format other than 35 mm (mm, landscape). */
export function formatFrame(f: FilmFormat): { w: number; h: number } {
  const t = vals<Record<string, number[]>>('P.neg.formats'), v = t[f] ?? t['135'];
  return { w: v[0], h: v[1] };
}

/** Exposure multipliers for the light the picture was taken under, on this film (null = matched, nothing to do). */
function lightCast(light: SceneLight | undefined, st: Stock): number[] | null {
  const film = st.balance ?? 'daylight', l = light ?? 'daylight';
  if (l === film || st.kind === 'bw') return null;
  const L = vals<{ tungsten: number[]; fluorescent: number[] }>('P.light.cast');
  if (film === 'daylight') return l === 'tungsten' ? L.tungsten : L.fluorescent;
  // tungsten-balanced film: its own light is the reference
  const t = L.tungsten, other = l === 'daylight' ? [1, 1, 1] : L.fluorescent;
  return [other[0] / t[0], other[1] / t[1], other[2] / t[2]];
}
function castScene(img: Img, k: number[]) {
  const ps = [img.r, img.g, img.b];
  for (let c = 0; c < 3; c++) { const p = ps[c], f = k[c]; for (let i = 0; i < p.length; i++) p[i] *= f; }
}

/** Light scattering back off the film base round bright parts (no anti-halation layer): a soft glow. */
function halate(img: Img, amount: number, umPerPx: number) {
  const h = vals<{ radius_um: number; threshold: number }>('P.neg.halation');
  const sig = h.radius_um / umPerPx / 2.355;
  for (const p of [img.r, img.g, img.b]) {
    const g = new Float32Array(p.length);
    for (let i = 0; i < p.length; i++) g[i] = Math.max(0, p[i] - h.threshold);
    blurPlane(g, img.w, img.h, sig);
    for (let i = 0; i < p.length; i++) p[i] += amount * g[i];
  }
}

/** How a B&W film (and its lens filter) sees colour: weights for r, g, b, plus the infrared guess. Null = the eye's. */
function bwWeights(st: Stock, filter: BwFilter | undefined): { w: number[]; ir: number } | null {
  if (!st.spectral && !st.infrared && (!filter || filter === 'none')) return null;
  const base = st.spectral ?? [0.2126, 0.7152, 0.0722];
  const f = filter && filter !== 'none' ? vals<Record<string, number[]>>('P.bw.filters')[filter] : [1, 1, 1];
  const w = [base[0] * f[0], base[1] * f[1], base[2] * f[2]], sum = w[0] + w[1] + w[2];
  // the photographer opens up by the filter factor, so a neutral grey comes out the same
  return { w: w.map((v) => v / sum), ir: st.infrared ?? 0 };
}
function bwSee(r: number, g: number, b: number, k: { w: number[]; ir: number }) {
  let y = k.w[0] * r + k.w[1] * g + k.w[2] * b;
  if (k.ir) y += k.ir * Math.max(0, g - 0.5 * (r + b)); // foliage reflects infrared strongly (Wood effect)
  return y;
}

/**
 * Slide (colour reversal, E-6 or K-14) film: the film itself is the positive. More light = less density, a steeper
 * curve and a narrower latitude than negative film. Printed straight onto reversal paper (Ilfochrome or Type R):
 * no integration to grey, so whatever light it was shot in stays in the print.
 */
function slidePrint(scene: Img, s: PhotoSettings, st: Stock, age: Ageing, R: Rng, g: Geo, notes: string[]): FilmResult {
  const { W, H, bpx, iw, ih } = g, umPerPx = g.umPerPx!;
  const sl = vals<{ gamma: number; dmin: number; dmax: number; grey_density: number; latitude: { under: number; over: number } }>('P.slide.curve');
  const gamma = (st.gamma ?? sl.gamma) * (s.push ? 1 + vals<PushRow>('P.neg.push').gamma_per_stop * s.push : 1);
  const dmin = sl.dmin, dmax = st.dmax ?? sl.dmax, span = dmax - dmin, kk = (4 * gamma) / span;
  const x0 = -Math.log(span / (sl.grey_density - dmin) - 1) / kk;         // so 18 % grey lands on grey_density
  const lat = st.latitude ?? sl.latitude, lo = lat.under * Math.log10(2), hi = lat.over * Math.log10(2);
  const sat = st.saturation, n = iw * ih;
  const lg = vals<{ r: number; g: number; b: number }>('P.neg.layer_grain'), layerGrain = [lg.r, lg.g, lg.b];
  const ap = num('P.neg.rms_aperture'), apArea = Math.PI * (ap / 2) * (ap / 2);
  const rms = st.rms * (s.push ? 1 + vals<PushRow>('P.neg.push').rms_per_stop * Math.max(0, s.push) : 1);
  const sigma1 = (rms / 1000) * Math.sqrt(apArea / (umPerPx * umPerPx)) * s.grain;
  const grainPx = (num('P.neg.grain_size') * (st.grain_size ?? 1)) / umPerPx;
  const noise = [noisePlane(iw, ih, R, grainPx), noisePlane(iw, ih, R, grainPx), noisePlane(iw, ih, R, grainPx)];
  const dm = s.date ? dateMask(iw, ih, umPerPx / 1000, s.dateText) : null;
  const dens = [new Float32Array(n), new Float32Array(n), new Float32Array(n)];
  for (let i = 0; i < n; i++) {
    let r = scene.r[i], gg = scene.g[i], b = scene.b[i];
    const y = 0.2126 * r + 0.7152 * gg + 0.0722 * b;
    r = Math.max(0, y + sat * (r - y)); gg = Math.max(0, y + sat * (gg - y)); b = Math.max(0, y + sat * (b - y));
    if (st.matrix) { const m = st.matrix, r0 = r, g0 = gg, b0 = b; r = Math.max(0, m[0] * r0 + m[1] * g0 + m[2] * b0); gg = Math.max(0, m[3] * r0 + m[4] * g0 + m[5] * b0); b = Math.max(0, m[6] * r0 + m[7] * g0 + m[8] * b0); }
    if (dm && dm[i] > 0.002) { const k = dm[i] * 3; r += k; gg += k * 0.22; b += k * 0.01; }
    const e = [r, gg, b];
    for (let c = 0; c < 3; c++) {
      const x = Math.log10(Math.max(1e-6, e[c]) / 0.18), xs = softClip(x, lo - 0.3, hi + 0.3, 0.2);
      const gc = st.layers ? kk * st.layers[c] : kk;
      const d = dmin + span / (1 + Math.exp(gc * (xs - x0)));
      dens[c][i] = d + noise[c][i] * sigma1 * layerGrain[c] * Math.sqrt(Math.max(0.15, d));
    }
  }
  if (s.dust > 0) dustOn(dens, iw, ih, s.dust, umPerPx, R); // on a slide, dust prints BLACK
  notes.push(`Slide film: gamma ${gamma.toFixed(2)}, D-min ${dmin} to D-max ${dmax}; grain RMS ${rms.toFixed(0)}.`);
  if (s.negative) {
    const out = blank(iw, ih), t = Math.pow(10, dmin) * 0.92;
    for (let i = 0; i < n; i++) { out.r[i] = t * Math.pow(10, -dens[0][i]); out.g[i] = t * Math.pow(10, -dens[1][i]); out.b[i] = t * Math.pow(10, -dens[2][i]); }
    notes.push('Showing the slide on a lightbox.');
    return { img: out, notes };
  }
  // reversal paper: print density follows the slide's density, compressed into the paper's range
  const P = vals<Record<string, { contrast: number; dmax: number; brand: string }>>('P.slide.print')[s.slidePrint ?? 'ilfochrome'];
  const surf = vals<Record<string, number>>('P.paper.surfaces'), pdmin = surf.dmin, pdmax = Math.min(P.dmax, surf[s.surface] ?? 2.1);
  const pspan = pdmax - pdmin, button = num('P.lab.button'), cb = [s.cyan, s.magenta, s.yellow];
  const pd = [new Float32Array(W * H).fill(pdmin), new Float32Array(W * H).fill(pdmin), new Float32Array(W * H).fill(pdmin)];
  for (let c = 0; c < 3; c++) {
    const off = button * (s.density + cb[c]);
    for (let y = 0; y < ih; y++) for (let x = 0; x < iw; x++) {
      const t = Math.max(0, dens[c][y * iw + x] - dmin + off);
      pd[c][(y + bpx) * W + x + bpx] = pdmin + pspan * Math.tanh((P.contrast * t) / pspan);
    }
  }
  notes.push(`Printed on ${s.slidePrint === 'rtype' ? 'Type R' : 'dye-bleach'} reversal paper: contrast ${P.contrast}, no automatic correction.`);
  ageDyes(pd, pdmin, age, P.brand, notes);
  const out = blank(W, H);
  for (let i = 0; i < W * H; i++) { out.r[i] = Math.pow(10, -pd[0][i]); out.g[i] = Math.pow(10, -pd[1][i]); out.b[i] = Math.pow(10, -pd[2][i]); }
  return { img: out, notes };
}

interface BwPaperRow { base: number[]; tone: number[]; dmax: number; tone_shadow?: number[]; stain: number; lith?: number }
/**
 * A B&W negative printed in a darkroom on silver paper: contrast from the grade (ISO R range), the paper's own
 * image colour and base, and toning. Exposure set by test strip (no automatic correction); density buttons still work.
 */
function darkroomPrint(dens: Float32Array, offset: number, s: PhotoSettings, age: Ageing, g: Geo, notes: string[]): FilmResult {
  const { W, H, bpx, iw, ih } = g;
  const P = vals<Record<string, BwPaperRow>>('P.bw.papers')[s.bwPaper] ?? vals<Record<string, BwPaperRow>>('P.bw.papers').rc;
  const grades = vals<{ R: number[] }>('P.bw.grades').R, gi = Math.max(0, Math.min(grades.length - 1, Math.round(s.grade ?? 2)));
  const surf = vals<Record<string, number>>('P.paper.surfaces'), dmin = surf.dmin;
  const dmax = Math.min(P.dmax, (surf[s.surface] ?? 2.1) + 0.05), span = dmax - dmin;
  // ISO R is the log-exposure range (x 100) from D-min + 0.04 to 90 % of D-max; the mid slope follows from it
  const logit = (f: number) => Math.log(f / (1 - f)), f1 = 0.04 / span, f2 = (0.9 * dmax - dmin) / span;
  const k = (logit(f2) - logit(f1)) / (grades[gi] / 100), pg = (k * span) / 4;
  const mid = 0.745, x0 = Math.log(span / (mid - dmin) - 1) / k;
  const D = new Float32Array(W * H).fill(dmin);
  for (let y = 0; y < ih; y++) for (let x = 0; x < iw; x++) {
    let d = dmin + span / (1 + Math.exp(-k * (offset - dens[y * iw + x] - x0)));
    if (P.lith) { const t = (d - dmin) / span; d = dmin + span * Math.pow(t, 1 + P.lith * (1 - t)); } // lith: soft pale highlights, sudden blacks
    D[(y + bpx) * W + x + bpx] = d;
  }
  notes.push(`Darkroom print: grade ${gi} (ISO R${grades[gi]}), slope ${pg.toFixed(2)}, ${s.bwPaper} paper, D-max ${dmax.toFixed(2)}.`);
  // silver doesn't fade like dyes: with years the base yellows (fibre more than RC); toned prints barely change
  const stain = age.years > 0 ? P.stain * (age.years / 10) * (age.storage === 'album' ? 1 : 0.6) : 0;
  if (stain) notes.push(`Ageing ${age.years} years: silver image kept, base stain +${stain.toFixed(3)} D (blue).`);
  const out = blank(W, H), ts = P.tone_shadow ?? P.tone;
  for (let i = 0; i < W * H; i++) {
    const t = Math.min(1, (D[i] - dmin) / span), dd = D[i] - dmin;
    const tc = [0, 1, 2].map((c) => P.tone[c] + (ts[c] - P.tone[c]) * t);
    out.r[i] = P.base[0] * Math.pow(10, -dd * tc[0] - stain * 0.1);
    out.g[i] = P.base[1] * Math.pow(10, -dd * tc[1] - stain * 0.35);
    out.b[i] = P.base[2] * Math.pow(10, -dd * tc[2] - stain);
  }
  return { img: out, notes };
}
