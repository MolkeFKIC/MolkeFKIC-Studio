// CAMCORDER tab: the engine. A home video camera from 1985-95 and its playback onto a home TV, built from the TV
// Chain's own stages (read, never changed):
//   framing (zoom, stabiliser crop, shake)  ->  the scene's light, auto exposure and white balance (stage A's maths)
//   -> focus blur -> lens (stage B) -> pickup: one tube with a stripe filter, one CCD with a colour mosaic, or three
//   CCDs (stage C) -> camera processing (stage D, consumer settings) -> digital zoom -> fader -> date / titler
//   keyed in -> recording: the camcorder's PAL encoder (H), its tape (the TV Chain's colour-under recorder with
//   the format's numbers, or DV's compression) and any copies onto home VHS -> the TV set's decoder (L) and tube (M).
// The camcorder's own numbers live in docs/camcorder-spec.json; the TV Chain's in docs/tv-chain-spec.json.
import { SpecTable } from '../chain/spec';
import { LinearImage } from '../chain/exr';
import { Planes, planes, clonePlanes } from '../chain/planes';
import { ChainSettings, defaults } from '../chain/settings';
import { toFrame, rec709ToEbu, applyMatrix, camera, PIC_X0, PIC_W } from '../chain/camera';
import { lens, pickupSpatial, pickupNoise, blur } from '../chain/front';
import { encode, decode, W601, H601, F601 } from '../chain/pal';
import { colourUnder, vhsParams, ColourUnder } from '../chain/tape';
import { crt, signalView, sceneView, OUT_W, OUT_H } from '../chain/display';
import { firFromResponse, convolve, gaussianLP, rng } from '../chain/dsp';
import { keyIn } from '../chain/extras/caption';
import { cspec, cstandIns } from './cspec';
import { CamSettings, FORMATS, styleOf, Style } from './models';
import { FrameControl } from './autos';
import { drawOsd, OsdState } from './osd';
import { Trick, stillField, trickBars, blankSignal, blankPicture, trickText } from './playback';

export const CAM_ENGINE = 'Camcorder engine 1 (built on the TV Chain stages), 2 Dec 2026';
const MHZ_PER_TVL = 1 / cspec.v('CAM.luma_bandwidth', 'tvl_per_mhz_pal');

/** The TV Chain settings the camcorder borrows: the home TV path, its own camera numbers in stages B-D. */
export function chainFor(s: SpecTable, c: CamSettings, ctl: FrameControl): ChainSettings {
  const st = styleOf(c.style), set = defaults(s, 'home');
  set.framing = 'cut'; set.exposureEV = 0; set.year = st.year; set.eraLock = false;
  set.B.amount = st.vignette; set.B.centreFault = false;
  set.C.pickup = st.pickup === 'tube' ? 'tube' : 'ccd';
  set.C.mtf = false; set.C.tubeReg = 0; set.C.tubeSnr = st.snr - ctl.gainDb; set.C.highlight = 'none';
  set.C.ccdSnr = st.snr; set.C.gainDb = ctl.gainDb; set.C.smear = 'it'; set.C.ccdReg = 0; set.C.fieldIntegration = true;
  // consumer processing: more sharpening at a lower frequency than a broadcast camera (stand-in), the style's colour
  set.D.saturation = st.saturation; set.D.hDetail = set.D.hDetail * st.detail / 0.5; set.D.hDetailMHz = 2.5; set.D.vDetail = 0.3 * st.detail / 0.5;
  set.N.speed = 'SP';
  return set;
}

/** The format's recorder numbers: the TV Chain's home VHS recorder (stage N) with this format's luma bandwidth and
 *  S/N (CAM.luma_bandwidth, CAM.luma_snr), LP losses (CAM.lp_penalty), and your tracking and dropout settings. */
export function tapeParams(s: SpecTable, set: ChainSettings, c: CamSettings, glitch: number): ColourUnder {
  const k = vhsParams(s, set), q = FORMATS[c.format].quality as 'vhs' | 'svhs' | 'video8' | 'hi8';
  const lp = c.speed === 'LP', pen = cspec.row('CAM.lp_penalty').values as Record<string, number>;
  k.lumaHz = cspec.v('CAM.luma_bandwidth', q) * 1e6 * (lp ? pen.bandwidth_factor : 1);
  k.snrDb = c.tapeNoise ? cspec.v('CAM.luma_snr', q) - (lp ? pen.snr_db : 0) : 300;
  k.chromaHz = cspec.num('CAM.chroma_bandwidth') * 1e6;
  if (!c.tapeNoise) k.chromaSnrDb = 300;
  k.tracking = Math.max(c.tracking, glitch); k.dropouts = c.dropouts / 1500;
  k.jitterS *= c.jitter * (1 + 20 * glitch);
  return k;
}

// ---------- framing: zoom, stabiliser crop, shake ----------
function frameScene(img: LinearImage, _c: CamSettings, ctl: FrameControl): Planes {
  const z = ctl.optical * ctl.crop;
  const set = { framing: 'cut', exposureEV: 0, place: { zoom: z, x: -ctl.dx * 0.75, y: -ctl.dy } } as unknown as ChainSettings;
  if (z === 1 && !ctl.dx && !ctl.dy) delete (set as { place?: unknown }).place;
  const p = toFrame(img, set);
  if (Math.abs(ctl.rot) > 1e-5) {
    const cx = PIC_X0 + PIC_W / 2, cy = H601 / 2, co = Math.cos(ctl.rot), si = Math.sin(ctl.rot), sa = PIC_W / 576 / (4 / 3);
    for (const k of ['r', 'g', 'b'] as const) {
      const src = p[k], out = new Float32Array(src.length);
      for (let y = 0; y < H601; y++) for (let x = PIC_X0; x < PIC_X0 + PIC_W; x++) {
        const u = (x - cx) / sa, v = y - cy;
        const X = cx + (co * u - si * v) * sa, Y = cy + si * u + co * v;
        const x0 = Math.floor(X), y0 = Math.floor(Y);
        if (x0 < PIC_X0 || y0 < 0 || x0 >= PIC_X0 + PIC_W - 1 || y0 >= H601 - 1) continue;
        const fx = X - x0, fy = Y - y0, i = y0 * W601 + x0;
        out[y * W601 + x] = src[i] * (1 - fx) * (1 - fy) + src[i + 1] * fx * (1 - fy) + src[i + W601] * (1 - fx) * fy + src[i + W601 + 1] * fx * fy;
      }
      p[k] = out;
    }
  }
  return p;
}

// ---------- the pickup's resolution and single-chip colour ----------
function lineFilter(p: Planes, h: Float32Array, which: ('r' | 'g' | 'b')[] = ['r', 'g', 'b']) {
  const line = new Float32Array(W601), o = new Float32Array(W601);
  for (const k of which) { const c = p[k]; for (let y = 0; y < H601; y++) { line.set(c.subarray(y * W601, (y + 1) * W601)); convolve(line, h, o); c.set(o, y * W601); } }
}
/** Luma resolution of the camera head (its TV lines, or the sensor's photosites with an optical low-pass), and
 *  for one tube or one CCD the colour at half that (CAM.single_chip), with false colour on fine detail. */
function headResolution(p: Planes, st: Style, frame: number) {
  let mhz = st.tvl * MHZ_PER_TVL;
  if (st.sensorPx) mhz = Math.min(mhz, 0.85 * st.sensorPx / 2 / 52);
  const hY = firFromResponse(gaussianLP(mhz * 1e6, 3), F601, 31);
  lineFilter(p, hY);
  if (st.pickup === 'ccd3') return;
  const share = cspec.num('CAM.single_chip'), fc = cspec.v('CAM.single_chip', 'false_colour');
  const n = p.r.length, Y = new Float32Array(n), U = new Float32Array(n), V = new Float32Array(n);
  for (let i = 0; i < n; i++) { const y = 0.299 * p.r[i] + 0.587 * p.g[i] + 0.114 * p.b[i]; Y[i] = y; U[i] = p.b[i] - y; V[i] = p.r[i] - y; }
  const hC = firFromResponse(gaussianLP(mhz * share * 1e6, 3), F601, 47);
  const hHP = firFromResponse((f) => 1 - gaussianLP(mhz * 0.6 * 1e6, 3)(f), F601, 31);
  const line = new Float32Array(W601), o = new Float32Array(W601), hp = new Float32Array(W601);
  for (let y = 0; y < H601; y++) {
    const off = y * W601;
    line.set(Y.subarray(off, off + W601)); convolve(line, hHP, hp);
    // the mosaic's colour cell alternates every photosite and every line: fine luma detail beats with it
    const sgn = ((y >> 1) + frame) & 1 ? 1 : -1;
    for (const [P, k] of [[U, 0.6], [V, 1]] as [Float32Array, number][]) {
      line.set(P.subarray(off, off + W601)); convolve(line, hC, o);
      for (let x = 0; x < W601; x++) P[off + x] = o[x] + fc * k * hp[x] * ((x & 1) ? sgn : -sgn) * (k === 1 ? 1 : -1);
    }
  }
  // the colour comes from pairs of lines (two rows of the colour cell), so it is shared down the field's lines too
  for (let y = 0; y < H601 - 2; y += 4) for (let x = 0; x < W601; x++) {
    for (const P of [U, V]) { const a = y * W601 + x, b = a + 2 * W601, m = 0.5 * (P[a] + P[b]); P[a] = m; P[b] = m; const a2 = a + W601, b2 = b + W601; const m2 = 0.5 * (P[a2] + P[b2]); P[a2] = m2; P[b2] = m2; }
  }
  for (let i = 0; i < n; i++) { const y = Y[i], b = U[i] + y, r = V[i] + y; p.r[i] = r; p.b[i] = b; p.g[i] = (y - 0.299 * r - 0.114 * b) / 0.587; }
}

/** Digital zoom: the field store read out bigger, sample and hold (the blocky D.ZOOM look). */
function digitalZoom(p: Planes, d: number) {
  if (d <= 1.001) return;
  const cx = PIC_X0 + PIC_W / 2, cy = H601 / 2, src = clonePlanes(p);
  for (const k of ['r', 'g', 'b'] as const) for (let y = 0; y < H601; y++) {
    // lines repeat in pairs from the same field (frame lines of one field step by 2)
    const fy = Math.round((cy + (y - cy) / d) / 2) * 2 + (y & 1);
    const sy = Math.min(H601 - 1, Math.max(0, fy));
    for (let x = PIC_X0; x < PIC_X0 + PIC_W; x++) {
      const sx = Math.min(PIC_X0 + PIC_W - 1, Math.max(PIC_X0, Math.round(cx + Math.floor((x - cx) / d))));
      p[k][y * W601 + x] = src[k][sy * W601 + sx];
    }
  }
}

// ---------- DV (1995): 4:2:0 and an 8 x 8 DCT ----------
const DCT = (() => { const t = new Float32Array(64); for (let k = 0; k < 8; k++) for (let n = 0; n < 8; n++) t[k * 8 + n] = (k ? Math.sqrt(2 / 8) : Math.sqrt(1 / 8)) * Math.cos(Math.PI * (2 * n + 1) * k / 16); return t; })();
function dctQuant(P: Float32Array, w: number, h: number, step: number, slope: number) {
  const b = new Float32Array(64), c = new Float32Array(64);
  for (let by = 0; by + 8 <= h; by += 8) for (let bx = 0; bx + 8 <= w; bx += 8) {
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) b[y * 8 + x] = P[(by + y) * w + bx + x];
    for (let u = 0; u < 8; u++) for (let x = 0; x < 8; x++) { let s = 0; for (let y = 0; y < 8; y++) s += DCT[u * 8 + y] * b[y * 8 + x]; c[u * 8 + x] = s; }
    for (let u = 0; u < 8; u++) for (let v = 0; v < 8; v++) { let s = 0; for (let x = 0; x < 8; x++) s += DCT[v * 8 + x] * c[u * 8 + x]; b[u * 8 + v] = s; }
    for (let u = 0; u < 8; u++) for (let v = 0; v < 8; v++) { if (!u && !v) continue; const q = step * 8 * (1 + slope * (u + v)); b[u * 8 + v] = Math.round(b[u * 8 + v] / q) * q; }
    for (let y = 0; y < 8; y++) for (let v = 0; v < 8; v++) { let s = 0; for (let u = 0; u < 8; u++) s += DCT[u * 8 + y] * b[u * 8 + v]; c[y * 8 + v] = s; }
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) { let s = 0; for (let v = 0; v < 8; v++) s += DCT[v * 8 + x] * c[y * 8 + v]; P[(by + y) * w + bx + x] = s; }
  }
}
export function dv(p: Planes) {
  const n = W601 * H601, Y = new Float32Array(n), Cb = new Float32Array(n / 4), Cr = new Float32Array(n / 4), cw = W601 / 2, ch = H601 / 2;
  for (let i = 0; i < n; i++) Y[i] = 0.299 * p.r[i] + 0.587 * p.g[i] + 0.114 * p.b[i];
  for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) {
    let sb = 0, sr = 0;
    for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) { const i = (2 * y + dy) * W601 + 2 * x + dx; sb += p.b[i] - Y[i]; sr += p.r[i] - Y[i]; }
    Cb[y * cw + x] = sb / 4 * 0.564; Cr[y * cw + x] = sr / 4 * 0.713;
  }
  const step = cspec.v('CAM.dv_quantiser', 'step'), slope = cspec.v('CAM.dv_quantiser', 'slope');
  dctQuant(Y, W601, H601, step, slope); dctQuant(Cb, cw, ch, step * 1.5, slope); dctQuant(Cr, cw, ch, step * 1.5, slope);
  for (let y = 0; y < H601; y++) for (let x = 0; x < W601; x++) {
    const i = y * W601 + x, j = Math.min(ch - 1, y >> 1) * cw + Math.min(cw - 1, x >> 1), yy = Y[i];
    const r = yy + Cr[j] / 0.713, b = yy + Cb[j] / 0.564;
    p.r[i] = r; p.b[i] = b; p.g[i] = (yy - 0.299 * r - 0.114 * b) / 0.587;
  }
}

/** The viewfinder: a small black-and-white tube (or a colour LCD from CAM.evf's year), showing the camera live. */
function viewfinder(sig: Planes, st: Style): Planes {
  const E = cspec.row('CAM.evf').values as Record<string, number>;
  const lcd = st.finder === 'lcd';
  const h = firFromResponse(gaussianLP((lcd ? E.lcd_colour_tvl : E.mono_crt_tvl) * MHZ_PER_TVL * 1e6, 3), F601, 31);
  const p = clonePlanes(sig);
  if (!lcd) for (let i = 0; i < p.r.length; i++) { const y = 0.299 * p.r[i] + 0.587 * p.g[i] + 0.114 * p.b[i]; p.r[i] = y; p.g[i] = y; p.b[i] = y; }
  lineFilter(p, h);
  const v = signalView(p, 0);
  // the finder's own tube (or LCD) contrast: a little lift in the blacks
  for (const pl of [v.r, v.g, v.b]) for (let i = 0; i < pl.length; i++) pl[i] = 0.012 + pl[i] * (lcd ? 0.85 : 0.97);
  if (lcd) for (let y = 0; y < OUT_H; y += 3) for (let x = 0; x < OUT_W; x++) { const i = y * OUT_W + x; v.r[i] *= 0.8; v.g[i] *= 0.8; v.b[i] *= 0.8; }
  return v;
}

/** `played`: the tape's playback before the TV set (for the clip-show route), when asked for. */
export interface CamResult { before: Planes; after: Planes; log: Record<string, unknown>; played?: Planes }

/** One frame. `img2` is the picture 20 ms later for the second field (interlaced sources). `trick`: how a home VCR
 *  plays this frame back (pause, search, blank tape; playback.ts); absent = plain play, exactly as before. */
export function renderCam(img: LinearImage, img2: LinearImage | undefined, c: CamSettings, ctl: FrameControl, s: SpecTable, frame: number,
  trick?: Trick, keepPlayed = false): CamResult {
  const st = styleOf(c.style), set = chainFor(s, c, ctl);
  const stages: string[] = [];
  const dvTape = FORMATS[c.format].tape === 'dv';
  if (trick && c.view !== 'viewfinder' && (trick.mode === 'snow' || trick.mode === 'blue' || trick.mode === 'black')) {
    // nothing recorded under the heads: the VCR's own signal (blank tape snow, its blue screen, the squelch's black)
    const mode = dvTape && trick.mode === 'snow' ? 'black' : trick.mode;
    const comp = encode(blankPicture(mode), s, set, frame);
    if (mode === 'snow') blankSignal(comp, trick);
    for (let k = 0; k < c.copies; k++) colourUnder(comp, s, vhsParams(s, set), rng(c.seed * 104729 + k * 131 + frame * 7919 + 5));
    const out = decode(comp, s, set).rgb;
    const after = c.view === 'signal' ? signalView(out, 0) : crt(out, s, set);
    stages.push(trickText({ ...trick, mode }), ...(c.copies ? [`${c.copies} cop${c.copies > 1 ? 'ies' : 'y'} onto home VHS (SP)`] : []), c.view === 'signal' ? 'shown as signal values (no TV set)' : 'home TV: PAL decoder and picture tube (TV Chain L, M)');
    return { before: sceneView(planes(W601, H601), 0), after, played: keepPlayed ? out : undefined,
      log: { app: 'MolkeFKIC Studio, CAMCORDER', engine: CAM_ENGINE, date: new Date().toISOString(), style: st.name, format: FORMATS[c.format].label, frame, stages, settings: c, trick } };
  }
  const f1 = frameScene(img, c, ctl), f2 = img2 ? frameScene(img2, c, ctl) : null;
  const before = sceneView(f1, 0);
  const front = (p: Planes) => {
    // the scene's light colour, the light level (lux, iris and gain) and the white balance, then the camera's
    // EBU-referenced colours (stage A's maths)
    const g = ctl.wb.map((w) => w * ctl.light);
    for (let i = 0; i < p.r.length; i++) { p.r[i] *= g[0]; p.g[i] *= g[1]; p.b[i] *= g[2]; }
    applyMatrix(p, rec709ToEbu(s));
    if (ctl.blur > 0.15) for (const k of ['r', 'g', 'b'] as const) p[k] = blur(p[k], ctl.blur);
    lens(p, s, set);
    headResolution(p, st, frame);
    pickupSpatial(p, s, set);
    return p;
  };
  let lin = front(f1);
  if (f2) { const b = front(f2); for (const k of ['r', 'g', 'b'] as const) for (let y = 1; y < H601; y += 2) lin[k].set(b[k].subarray(y * W601, (y + 1) * W601), y * W601); }
  stages.push(`framing: zoom ${ctl.zoom.toFixed(2)}x (${ctl.optical.toFixed(2)} optical${ctl.digital > 1.001 ? `, ${ctl.digital.toFixed(2)} digital` : ''})${ctl.crop > 1 ? `, stabiliser crop ${ctl.crop}` : ''}, shake ${(ctl.dy * 100).toFixed(2)} % of height`);
  stages.push(`light: ${c.sceneLux} lux at ${c.sceneK} K; ${c.exposure} exposure${ctl.gainDb > 0.05 ? `, gain +${ctl.gainDb.toFixed(1)} dB` : ''}${ctl.lowLight ? ' (LOW LIGHT: iris open, gain at its most)' : ''}; white balance ${c.wb} (gains ${ctl.wb.map((x) => x.toFixed(3)).join(' / ')})`);
  stages.push(`focus: ${c.focus}${ctl.blur > 0.15 ? `, blur ${ctl.blur.toFixed(2)} samples` : ', sharp'}`);
  stages.push(`pickup: ${st.pickup === 'tube' ? 'one tube with a stripe filter' : st.pickup === 'ccd1' ? 'one CCD with a colour mosaic' : 'three CCDs'}, ${st.tvl} lines${st.sensorPx ? `, ${st.sensorPx} photosites across` : ''}, ${st.snr} dB`);
  pickupNoise(lin, s, set, frame);
  const sig = camera(lin, s, set);
  stages.push('camera processing: TV Chain stage D with consumer sharpening');
  digitalZoom(sig, ctl.digital);
  if (ctl.fade > 0) { const to = c.fadeTo === 'white' ? 1 : 0; for (const k of ['r', 'g', 'b'] as const) { const P = sig[k]; for (let i = 0; i < P.length; i++) P[i] += (to - P[i]) * ctl.fade; } stages.push(`fader: ${Math.round(ctl.fade * 100)} % to ${c.fadeTo}`); }
  const ost: OsdState = { t: ctl.t, zoom: ctl.zoom, optical: ctl.optical, gainDb: ctl.gainDb, fading: ctl.fading, lowLight: ctl.lowLight };
  const tapeOsd = drawOsd(c, ost, 'tape').key;
  if (tapeOsd) { keyIn(sig, tapeOsd); stages.push('date / titler keyed in before recording'); }
  let after: Planes, played: Planes | undefined;
  if (c.view === 'viewfinder') {
    const vf = clonePlanes(sig);
    for (const w of ['output', 'viewfinder'] as const) { const k = drawOsd(c, ost, w).key; if (k) keyIn(vf, k); }
    after = viewfinder(vf, st);
    stages.push(`viewfinder: ${st.finder === 'lcd' ? 'colour LCD' : 'black-and-white tube'}, live camera with every indicator`);
  } else {
    // record and play back
    let out: Planes;
    const fmt = FORMATS[c.format];
    if (trick?.mode === 'pause' && !dvTape) stillField(sig, trick);
    if (fmt.tape === 'dv') {
      dv(sig); stages.push('DV: 4:2:0, 8 x 8 DCT at about 5:1');
    }
    const comp = encode(sig, s, set, frame);
    if (fmt.tape !== 'dv') {
      colourUnder(comp, s, tapeParams(s, set, c, ctl.glitch), rng(c.seed * 6007 + frame * 7919 + 17));
      stages.push(`tape: ${fmt.label}, ${c.speed}${ctl.glitch ? ', record-start disturbance' : ''}`);
    }
    for (let k = 0; k < c.copies; k++) {
      colourUnder(comp, s, vhsParams(s, set), rng(c.seed * 104729 + k * 131 + frame * 7919 + 5));
      stages.push(`copy ${k + 1} onto home VHS (SP)`);
    }
    if (trick && (trick.mode === 'pause' || trick.mode === 'search')) {
      if (!dvTape || c.copies) trickBars(comp, trick);
      stages.push(dvTape && !c.copies ? `DV deck ${trick.mode === 'pause' ? 'pause: a clean still' : 'search'}` : trickText(trick));
    }
    out = decode(comp, s, set).rgb;
    if (ctl.glitch) { const a = 1 - ctl.glitch; for (let i = 0; i < out.r.length; i++) { const y = 0.299 * out.r[i] + 0.587 * out.g[i] + 0.114 * out.b[i]; out.r[i] = y + (out.r[i] - y) * a; out.g[i] = y + (out.g[i] - y) * a; out.b[i] = y + (out.b[i] - y) * a; } }
    const outOsd = drawOsd(c, ost, 'output').key;
    if (outOsd) { keyIn(out, outOsd); stages.push('display keyed onto the playback output'); }
    if (keepPlayed) played = out;
    after = c.view === 'signal' ? signalView(out, 0) : crt(out, s, set);
    stages.push(c.view === 'signal' ? 'shown as signal values (no TV set)' : 'home TV: PAL decoder and picture tube (TV Chain L, M)');
  }
  const log = {
    app: 'MolkeFKIC Studio, CAMCORDER', engine: CAM_ENGINE, date: new Date().toISOString(),
    style: st.name, format: FORMATS[c.format].label, frame, time: ctl.t, stages, settings: c, control: ctl,
    standIns: [`style: ${st.standIns}`, ...cstandIns(), 'viewfinder contrast and LCD line structure by eye', 'output display keyed after the decoder (crisper than going through the set)'],
  };
  return { before, after, log, played };
}
export { planes };
