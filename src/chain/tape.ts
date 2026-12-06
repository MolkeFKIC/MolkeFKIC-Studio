// TV Chain M4: videotape. Stage I, the studio's recorders (component, composite and digital formats, recorded
// generation after generation), and stage N, the home VHS recorder (an off-air recording played back). Every number is
// from the spec table (I.*, N.*); stand-ins are named in the Run Log.
//
// Where each format sits in the chain: component formats (Betacam, Betacam SP, MII, D1, D5, Digital Betacam) record
// Y and colour difference, so they act on the picture before the PAL encoder. Composite formats (1" C, D2, D3) and
// colour-under formats (U-matic, VHS) record the PAL signal, so they act on the composite lines after it.
import { SpecTable } from './spec';
import { Planes } from './planes';
import { ChainSettings, TapeFormat } from './settings';
import { W601, H601, F601, Composite, carrier, lineOf, lineShapes, Pal, poissonDraw } from './pal';
import { firFromResponse, convolve, lowPass, bandPass2, delayFine as delay, rng, Rng, NoiseBlock, isBlock } from './dsp';

export interface FormatInfo { label: string; kind: 'component' | 'composite' | 'colour-under' | 'digital-component' | 'digital-composite'; from: number; to?: number; why: string }

/** The studio formats, in the order the app lists them, with their years (spec era windows). Labels are generic (no
 *  trademarks in the app); the keys and `why` name the real formats: c1 = 1" Type C, umatic = U-matic, betacam =
 *  Betacam, mii = MII, digibeta = Digital Betacam. */
export const FORMATS: Record<TapeFormat, FormatInfo> = {
  c1: { label: '1-inch Type C, composite (1978)', kind: 'composite', from: 1978, why: '1" Type C, 1978-1995' },
  umatic: { label: '3/4-inch cassette, high band, colour-under (1971)', kind: 'colour-under', from: 1971, why: '3/4-inch cassette from 1971' },
  umaticSP: { label: '3/4-inch cassette SP, colour-under (1986)', kind: 'colour-under', from: 1986, why: '3/4-inch SP from 1986' },
  betacam: { label: '1/2-inch component cassette, oxide (1982)', kind: 'component', from: 1982, why: '1/2-inch component from 1982' },
  betacamSP: { label: '1/2-inch component cassette, metal SP (1987)', kind: 'component', from: 1987, why: 'metal SP: 1986 Japan, 1987 elsewhere' },
  mii: { label: '1/2-inch component cassette, rival metal format (1986)', kind: 'component', from: 1986, why: 'rival metal format from 1986' },
  d1: { label: 'D-1 digital component, 8-bit (1987)', kind: 'digital-component', from: 1987, why: 'D-1 from 1987' },
  d2: { label: 'D-2 digital composite (1988)', kind: 'digital-composite', from: 1988, why: 'D-2 from 1988' },
  d3: { label: 'D-3 digital composite, 1/2-inch (1991)', kind: 'digital-composite', from: 1991, why: 'D-3 from 1991 (one source says 1992)' },
  d5: { label: 'D-5 digital component, 10-bit (1993)', kind: 'digital-component', from: 1993, why: 'D-5 from 1993' },
  digibeta: { label: '1/2-inch digital component cassette, 10-bit (1993)', kind: 'digital-component', from: 1993, why: 'digital component cassette, June 1993' },
};

/** Gaussian low-pass that is `db` (negative) down at `mhz`. */
const gaussAt = (mhz: number, db: number) => (f: number) => Math.pow(10, (db * (f / (mhz * 1e6)) ** 2) / 20);

const cache = new Map<string, Float32Array>();
const fir = (key: string, make: () => Float32Array) => { let h = cache.get(key); if (!h) { h = make(); cache.set(key, h); } return h; };
const energy = (h: Float32Array) => { let e = 0; for (const v of h) e += v * v; return Math.sqrt(e); };

/** Component recorder numbers: Y and C bandwidth (frequency, dB down there) and S/N. MII's dB points aren't given:
 *  -3 dB is the stand-in. */
function componentSpec(s: SpecTable, f: TapeFormat) {
  if (f === 'betacam') {
    const o = 'I.betacam_oxide_bvw_75p', n = 'I.betacam_oxide_s_n_k_y_c_delay';
    return { y: [s.v(o, 'y_mhz'), s.v(o, 'y_minus_db')], c: [s.v(o, 'c_mhz'), s.v(o, 'c_minus_db')], ySnr: s.v(n, 'y_snr_db'), cSnr: s.v(n, 'c_snr_db'), ycNs: s.v(n, 'yc_delay_ns') };
  }
  if (f === 'betacamSP') {
    const o = 'I.betacam_sp_metal_bvw_75p';
    return { y: [s.v(o, 'y_mhz'), s.v(o, 'y_minus_db')], c: [s.v(o, 'c_mhz'), s.v(o, 'c_minus_db')], ySnr: s.v(o, 'y_snr_db'), cSnr: s.v(o, 'c_snr_db'), ycNs: s.v(o, 'yc_delay_ns') };
  }
  const m = 'I.mii';
  return { y: [s.v(m, 'y_mhz'), -3], c: [s.v(m, 'c_mhz'), -3], ySnr: s.v(m, 'y_snr_db'), cSnr: s.v(m, 'c_snr_db'), ycNs: 0 };
}

/** Stage I for component and digital-component formats: R'G'B' (720 x 576) in and out, one pass per generation. */
/** A component recorder's numbers (shared with the graphics card): a digital copy's quantising, or an analogue
 *  machine's channels, noise and Y/C delay. */
export function componentNumbers(s: SpecTable, set: ChainSettings) {
  const f = set.I.format, info = FORMATS[f];
  const kr = s.v('G.luma_equation', 'kr'), kb = s.v('G.luma_equation', 'kb');
  if (info.kind === 'digital-component') {
    // a digital copy is a clone: one quantisation, at the format's bits (D1 8, D5 and Digital Betacam 10) on the
    // Rec. 601 scales (219 luma steps, 224 colour-difference steps at 8 bits)
    const bits = f === 'd1' ? 8 : f === 'digibeta' ? s.v('I.digital_betacam', 'bits') : 10; // D5: 10-bit (no row; Rec. 601 10-bit)
    const k = 2 ** (bits - 8);
    return { digital: { qy: 219 * k, qc: 224 * k, cb: 0.5 / (1 - kb), cr: 0.5 / (1 - kr) }, analogue: null };
  }
  const c = componentSpec(s, f);
  const hy = fir(`y${f}`, () => firFromResponse(gaussAt(c.y[0], c.y[1]), F601, 31));
  const hc = fir(`c${f}`, () => firFromResponse(gaussAt(c.c[0], c.c[1]), F601, 31));
  const q = set.I.noise ? 1 : 0;
  return { digital: null, analogue: { hy, hc, sy: q * Math.pow(10, -c.ySnr / 20), sc: q * Math.pow(10, -c.cSnr / 20), ey: energy(hy), ec: energy(hc), shift: c.ycNs * 1e-9 * F601 } };
}

/** Stage I for component and digital-component formats: R'G'B' (720 x 576) in and out, one pass per generation. */
export function componentTape(p: Planes, s: SpecTable, set: ChainSettings, frame: number) {
  const kr = s.v('G.luma_equation', 'kr'), kg = s.v('G.luma_equation', 'kg'), kb = s.v('G.luma_equation', 'kb');
  const n = W601 * H601, Y = new Float32Array(n), U = new Float32Array(n), V = new Float32Array(n);
  for (let i = 0; i < n; i++) { const y = kr * p.r[i] + kg * p.g[i] + kb * p.b[i]; Y[i] = y; U[i] = p.b[i] - y; V[i] = p.r[i] - y; }
  const cn = componentNumbers(s, set);
  if (cn.digital) {
    const { qy, qc, cb, cr } = cn.digital;
    for (let i = 0; i < n; i++) {
      Y[i] = Math.round(Y[i] * qy) / qy;
      U[i] = Math.round(U[i] * cb * qc) / (qc * cb); V[i] = Math.round(V[i] * cr * qc) / (qc * cr);
    }
  } else {
    const { hy, hc, sy, sc, ey, ec, shift } = cn.analogue!;
    const r = rng(set.I.seed * 7717 + frame * 7919 + 11);
    const line = new Float32Array(W601), o = new Float32Array(W601), nz = new Float32Array(W601), nf = new Float32Array(W601);
    const pass = (pl: Float32Array, h: Float32Array, sigma: number, e: number, d: number) => {
      for (let y = 0; y < H601; y++) {
        line.set(pl.subarray(y * W601, (y + 1) * W601));
        convolve(line, h, o);
        // tape noise, band-limited by the same channel, sigma of white after it
        for (let x = 0; x < W601; x++) nz[x] = r.gauss();
        convolve(nz, h, nf);
        for (let x = 0; x < W601; x++) o[x] += nf[x] * sigma / e;
        if (d) { delay(o.slice(), d, o); }
        pl.set(o, y * W601);
      }
    };
    for (let g = 0; g < set.I.generations; g++) {
      pass(Y, hy, sy, ey, 0);
      // colour difference: the format's S/N is for the full colour-difference range (about 1.4 x luma's)
      pass(U, hc, sc, ec, shift); pass(V, hc, sc, ec, shift);
    }
  }
  for (let i = 0; i < n; i++) { const y = Y[i]; p.r[i] = y + V[i]; p.b[i] = y + U[i]; p.g[i] = (y - kr * p.r[i] - kb * p.b[i]) / kg; }
}

// ---------- the composite domain ----------

/** Quantise composite lines to `bits` from sync tip to the top of the 133 % chroma range (a TBC or digital recorder
 *  sampling at 4 fsc). */
function quantiseComposite(c: Composite, bits: number) {
  const { lo, k, steps } = quantNumbers(c, bits);
  for (const line of c.lines) for (let i = 0; i < line.length; i++) line[i] = lo + Math.round(Math.min(steps, Math.max(0, (line[i] - lo) * k))) / k;
}

/** Stage I in the composite domain: 1" C (5.5 MHz, 47 dB, 8-bit TBC each play, per generation), D2 / D3 (one 8-bit
 *  quantisation at 4 fsc: digital copies are clones), U-matic (colour-under, per generation). */
export function compositeTape(c: Composite, s: SpecTable, set: ChainSettings) {
  const f = set.I.format, p = c.p;
  if (f === 'd2' || f === 'd3') { quantiseComposite(c, s.v('I.d2_d3', 'bits')); return; }
  const r = rng(set.I.seed * 7717 + c.frame * 7919 + 13);
  if (f === 'c1') {
    const { h, sigma, bits } = c1Numbers(s, set, p);
    const o = new Float32Array(p.n), nz = new Float32Array(p.n), nf = new Float32Array(p.n);
    for (let g = 0; g < set.I.generations; g++) {
      for (const line of c.lines) {
        convolve(line, h, o);
        for (let i = 0; i < p.n; i++) nz[i] = r.gauss();
        convolve(nz, h, nf);
        for (let i = 0; i < p.n; i++) line[i] = o[i] + nf[i] * sigma;
      }
      quantiseComposite(c, bits);
    }
    return;
  }
  for (let g = 0; g < set.I.generations; g++) colourUnder(c, s, umaticParams(s, set), r);
}

/** 1-inch C: the recorder's luma channel, its noise (sigma after the channel) and the TBC's bits. */
export function c1Numbers(s: SpecTable, set: ChainSettings, p: Pal) {
  const h = fir('c1' + p.fs, () => firFromResponse(lowPass(s.num('I.1_type_c_luma') * 1e6, 0.25e6), p.fs, 63));
  return { h, sigma: (set.I.noise ? 1 : 0) * Math.pow(10, -s.num('I.1_c_s_n') / 20) / energy(h), bits: s.v('I.1_c_tbc_quantising', 'bits') };
}

/** U-matic: luma bandwidth from its resolution (MHz = TVL x 0.01282), S/N 46 dB; the colour-under chroma
 *  bandwidth isn't in the spec (stand-in 0.5 MHz); no emphasis or clip data (not modelled) */
export function umaticParams(s: SpecTable, set: ChainSettings): ColourUnder {
  const f = set.I.format;
  const tvl = s.v('I.u_matic_s_n_resolution', f === 'umaticSP' ? 'hb_sp_tvl' : 'lb_hb_tvl');
  const lumaMHz = tvl * s.v('I.tvl_bandwidth', 'factor');
  return {
    lumaHz: lumaMHz * 1e6, lumaOrder: 6, lumaTrap: true, snrDb: set.I.noise ? s.v('I.u_matic_s_n_resolution', 'snr_db') : 300, chromaHz: 0.5e6, chromaSnrDb: set.I.noise ? 40 : 300,
    chromaDelayS: 0, vBlend: false, emphasis: null, jitterS: 0, headShiftS: 0, headLines: 0, tracking: 0, dropouts: 0, coring: false,
  };
}

/** The quantiser's numbers (shared with the graphics card): lowest level, codes per unit, top code. */
export function quantNumbers(c: { p: Pal }, bits: number) {
  const lo = c.p.sync, hi = 4 / 3, steps = 2 ** bits - 1;
  return { lo, k: steps / (hi - lo), steps };
}

export interface ColourUnder {
  lumaHz: number; lumaOrder: number; lumaTrap: boolean; snrDb: number; chromaHz: number; chromaSnrDb: number; chromaDelayS: number; vBlend: boolean;
  emphasis: { tau: number; factor: number; overshoot: number } | null;
  jitterS: number; headShiftS: number; headLines: number; tracking: number; dropouts: number; coring: boolean;
}

/** Every random number a colour-under pass uses, drawn in the order the recorder uses them (they never depend on
 *  the picture), so the processor and the graphics card (gpu.ts) add exactly the same noise. Speed refactor, 4 Dec
 *  2026: the draws and their order are unchanged. */
export interface ColourUnderDraws {
  /** per line: playback luma noise (after de-emphasis), colour noise for U and V (white) */
  y: (Float32Array | NoiseBlock | TapeBlock)[]; u: (Float32Array | NoiseBlock)[]; v: (Float32Array | NoiseBlock)[];
  /** per line: the timebase error (seconds) */
  jit: number[];
  /** the tracking band: first field line and its noise lines (field 0 then 1 for each field line), or null */
  track: { start: number; lines: (Float64Array | NoiseBlock)[] } | null;
  /** dropouts, in the order they are applied */
  drops: { row: number; a: number; len: number }[];
}
/** Tape noise made on the graphics card: the run of white noise, then de-emphasis over it and the run-in thrown away. */
export interface TapeBlock extends NoiseBlock { run: number; de: { b0: number; b1: number; a1: number } }
export function colourUnderDraws(p: Pal, rows: number, s: SpecTable, k: ColourUnder, r: Rng): ColourUnderDraws {
  const n = p.n;
  const emph = k.emphasis ? emphasisFilters(p, k.emphasis.tau, k.emphasis.factor) : null;
  const y: ColourUnderDraws["y"] = [], u: ColourUnderDraws["u"] = [], v: ColourUnderDraws["v"] = [];
  for (let row = 0; row < rows; row++) {
    y.push(tapeNoiseDraw(r, n, emph));
    u.push(r.block(n));
    v.push(r.block(n));
  }
  let j = 0;
  const jit: number[] = [];
  for (let row = 0; row < rows; row++) { j = 0.7 * j + Math.sqrt(1 - 0.49) * r.gauss(); jit.push(j * k.jitterS); }
  let track: ColourUnderDraws['track'] = null;
  if (k.tracking > 0) {
    const band = Math.round(s.num('N.tracking_noise_band')), start = Math.floor(r.u() * (H601 / 2 - band));
    const lines: (Float64Array | NoiseBlock)[] = [];
    for (let fl = start; fl < start + band; fl++) for (const fld of [0, 1]) {
      if (fl * 2 + fld >= rows) continue;
      lines.push(r.block(n, true));
    }
    track = { start, lines };
  }
  const drops: ColourUnderDraws['drops'] = [];
  const nDrop = poissonDraw(r, k.dropouts);
  for (let d = 0; d < nDrop; d++) {
    const row = 2 + Math.floor(r.u() * (rows - 2)), a = Math.floor(r.u() * n), len = Math.floor(n * (0.05 + 0.3 * r.u()));
    drops.push({ row, a, len });
  }
  return { y, u, v, jit, track, drops };
}

/** A colour-under recorder (U-matic, VHS): record the composite and play it back. Luma: low-pass (the recorder's
 *  colour-mode filter), emphasis and the FM clip, tape noise, de-emphasis, coring. Chroma: band-pass, demodulate
 *  against the burst, low-pass to the colour-under bandwidth, colour noise, delay, line blend, re-modulate on a
 *  fresh, steady burst. Then timebase jitter, the head switch, tracking noise and dropouts. */
export function colourUnder(c: Composite, s: SpecTable, k: ColourUnder, r: ReturnType<typeof rng>) {
  colourUnderWith(c, s, k, colourUnderDraws(c.p, c.lines.length, s, k, r));
}

/** The filters and numbers a colour-under pass uses (shared with the graphics card). */
export function colourUnderFilters(p: Pal, k: ColourUnder) {
  const lp = fir(`cuL${k.lumaHz}/${k.lumaOrder}`, () => firFromResponse((f) => 1 / Math.sqrt(1 + (f / k.lumaHz) ** (2 * k.lumaOrder)), p.fs, 95));
  const bpf = fir('cuBP', () => firFromResponse(bandPass2(p.fsc, 4), p.fs, 95, p.fsc)); // recorder's chroma filter, Q 4 (stand-in)
  const clp = fir(`cuC${k.chromaHz}`, () => firFromResponse(gaussAt(k.chromaHz / 1e6, -3), p.fs, 95));
  const emph = k.emphasis ? emphasisFilters(p, k.emphasis.tau, k.emphasis.factor) : null;
  // white and dark clip on the emphasised signal: the overshoot past white (and below sync tip) the FM modulator
  // allows, as a share of the emphasis' largest spike (F x sync-to-white) [stand-in reading of the spec's 10-20 %]
  const os = k.emphasis ? k.emphasis.overshoot * k.emphasis.factor * (1 - p.sync) : 0;
  return { lp, bpf, clp, emph, hi: 1 + os, lo: p.sync - os, yNoiseGain: noiseGain(p, lp, emph), ec: energy(clp),
    core: k.coring ? fir('core' + p.fs, () => firFromResponse(gaussAt(1, -3), p.fs, 31)) : null };
}

export function colourUnderWith(c: Composite, s: SpecTable, k: ColourUnder, d: ColourUnderDraws) {
  const p = c.p, n = p.n, rows = c.lines.length;
  const { lp, bpf, clp, emph, hi, lo, yNoiseGain, ec } = colourUnderFilters(p, k);
  const shapes = lineShapes(p);
  // the playback luma noise is set where it is measured: after de-emphasis and the low-pass (sigma of white)
  const sigY = Math.pow(10, -k.snrDb / 20), sigC = Math.pow(10, -k.chromaSnrDb / 20);
  const Ys: Float32Array[] = [], Us: Float32Array[] = [], Vs: Float32Array[] = [];
  const C = new Float32Array(n), u = new Float32Array(n), v = new Float32Array(n), tmp = new Float32Array(n);
  const SN = new Float32Array(n), CS = new Float32Array(n);
  c.lines.forEach((line, row) => {
    const { abs, s: sw } = lineOf(row, c.frame);
    // the recorder splits the signal: chroma by its band-pass; luma through the colour-mode low-pass (with the chroma
    // band taken out first where the recorder's own filter isn't known)
    convolve(line, bpf, C);
    if (k.lumaTrap) for (let i = 0; i < n; i++) tmp[i] = line[i] - C[i]; else tmp.set(line);
    const y = convolve(tmp, lp);
    // tape noise joins the FM signal after emphasis and is de-emphasised with it (linear, so it is made apart, with a
    // run-in so it is steady across the line)
    const nz = d.y[row] as Float32Array;
    if (emph) { iir(y, emph.pre); for (let i = 0; i < n; i++) y[i] = Math.min(hi, Math.max(lo, y[i])); iir(y, emph.de); }
    for (let i = 0; i < n; i++) y[i] += nz[i] * sigY / yNoiseGain;
    const yl = convolve(y, lp);
    if (k.coring) core(yl, sigY * 1.5, p);
    Ys.push(yl);
    // chroma
    const { sin, cos } = carrier(p, abs, 0, SN, CS);
    for (let i = 0; i < n; i++) { u[i] = 2 * C[i] * sin[i]; v[i] = 2 * sw * C[i] * cos[i]; }
    const U = convolve(u, clp), V = convolve(v, clp);
    convolve(d.u[row] as Float32Array, clp, tmp);
    for (let i = 0; i < n; i++) U[i] += tmp[i] * sigC / ec;
    convolve(d.v[row] as Float32Array, clp, tmp);
    for (let i = 0; i < n; i++) V[i] += tmp[i] * sigC / ec;
    if (k.chromaDelayS) { const dl = k.chromaDelayS * p.fs; delay(U.slice(), dl, U); delay(V.slice(), dl, V); }
    Us.push(U); Vs.push(V);
  });
  // timebase jitter: each line's luma lands a little early or late (a random walk from line to line); the chroma is
  // re-timed by the recorder's colour circuits, so only a small part of it reaches the colour as a phase error, which a
  // PAL-D set turns into saturation flicker [stand-in shape]
  const jit = d.jit;
  for (let row = 0; row < rows; row++) {
    const { abs, s: sw } = lineOf(row, c.frame);
    const fieldLine = row >> 1;
    const shift = cuShift(p, k, row, jit[row]);
    const y = shift ? delay(Ys[row], shift) : Ys[row];
    const prev = row >= 2 ? row - 2 : row;
    const U = k.vBlend ? Us[row].map((x, i) => 0.5 * (x + Us[prev][i])) : Us[row];
    const V = k.vBlend ? Vs[row].map((x, i) => 0.5 * (x + Vs[prev][i])) : Vs[row];
    const theta = 2 * Math.PI * p.fsc * jit[row] * 0.1;
    const { sin, cos } = carrier(p, abs, theta, SN, CS);
    const b = carrier(p, abs, 0);
    const out = c.lines[row];
    for (let i = 0; i < n; i++) {
      out[i] = y[i] + shapes.gate[i] * (U[i] * sin[i] + sw * V[i] * cos[i])
        + shapes.burst[i] * p.burstAmp * (-Math.SQRT1_2 * b.sin[i] + sw * Math.SQRT1_2 * b.cos[i]);
    }
    void fieldLine;
  }
  // tracking error: a band of noise rolling through the picture (intensity 0-1) [stand-in level]
  if (d.track) {
    const band = Math.round(s.num('N.tracking_noise_band'));
    let q = 0;
    for (let fl = d.track.start; fl < d.track.start + band; fl++) for (const fld of [0, 1]) {
      const line = c.lines[fl * 2 + fld];
      if (!line) continue;
      const g = d.track.lines[q++] as Float64Array;
      for (let i = 0; i < n; i++) line[i] += k.tracking * 0.5 * g[i] * (shapes.gate[i] > 0 ? 1 : 0);
    }
  }
  // dropouts: the dropout compensator repeats the line above (same field) for the lost stretch
  for (const { row, a, len } of d.drops) for (let i = a; i < Math.min(n, a + len); i++) c.lines[row][i] = c.lines[row - 2][i];
}

/** A line's playback shift in samples: its timebase error, and the head switch on the last lines of each field. */
export function cuShift(p: Pal, k: ColourUnder, row: number, jit: number) {
  const fieldLine = row >> 1;
  let shift = jit * p.fs;
  // head switch: the last lines of each field come from the other head, shifted along
  if (k.headLines && fieldLine >= H601 / 2 - k.headLines) shift += k.headShiftS * p.fs * (1 - (H601 / 2 - 1 - fieldLine) / k.headLines * 0.5);
  return shift;
}


/** Emphasis H(s) = (1 + F s tau) / (1 + s tau) and its inverse, as first-order IIRs (bilinear transform). */
function emphasisFilters(p: Pal, tau: number, F: number) {
  const k = 2 * p.fs;
  const mk = (bt: number, at: number) => { const b0 = 1 + bt * k, b1 = 1 - bt * k, a0 = 1 + at * k, a1 = 1 - at * k; return { b0: b0 / a0, b1: b1 / a0, a1: a1 / a0 }; };
  return { pre: mk(F * tau, tau), de: mk(tau, F * tau), slowSamples: F * tau * p.fs };
}
function iir(x: Float32Array, f: { b0: number; b1: number; a1: number }) {
  let x1 = x[0], y1 = x[0];
  for (let i = 0; i < x.length; i++) { const xi = x[i], y = f.b0 * xi + f.b1 * x1 - f.a1 * y1; x[i] = y; x1 = xi; y1 = y; }
}
/** How much white noise grows through de-emphasis and the low-pass (to set the noise where it is measured). */
/** White noise through de-emphasis, steady from the first sample (a run-in of 8 time constants is thrown away). */
function tapeNoiseDraw(r: Rng, n: number, emph: ReturnType<typeof emphasisFilters> | null): Float32Array | NoiseBlock | TapeBlock {
  if (!emph) return r.block(n);
  const run = Math.ceil(8 * emph.slowSamples), x = r.block(n + run);
  if (isBlock(x)) return { ...x, run, de: emph.de };
  iir(x, emph.de);
  return x.slice(run, run + n);
}
function tapeNoise(r: ReturnType<typeof rng>, n: number, emph: ReturnType<typeof emphasisFilters> | null, out: Float32Array) {
  if (!emph) { for (let i = 0; i < n; i++) out[i] = r.gauss(); return out; }
  const run = Math.ceil(8 * emph.slowSamples), x = new Float32Array(n + run);
  for (let i = 0; i < x.length; i++) x[i] = r.gauss();
  iir(x, emph.de); out.set(x.subarray(run, run + n));
  return out;
}
/** How much white noise grows through de-emphasis and the low-pass (to set the noise where it is measured). */
function noiseGain(p: Pal, lp: Float32Array, emph: ReturnType<typeof emphasisFilters> | null) {
  const key = `ng${p.fs}/${firMagKey(lp)}/${emph ? emph.de.b0 : 0}`;
  const hit = gainCache.get(key); if (hit) return hit;
  const r = rng(99), x = new Float32Array(p.n), y = new Float32Array(p.n);
  let s2 = 0, n = 0;
  for (let l = 0; l < 300; l++) {
    tapeNoise(r, p.n, emph, x); convolve(x, lp, y);
    for (let i = 100; i < p.n - 100; i++) { s2 += y[i] * y[i]; n++; }
  }
  const g = Math.sqrt(s2 / n); gainCache.set(key, g); return g;
}
const gainCache = new Map<string, number>();
/** Forget built filters and noise gains (a different spec table was loaded). */
export function clearTapeFilters(): void { cache.clear(); gainCache.clear(); }
const firMagKey = (h: Float32Array) => h.reduce((a, v, i) => a + v * (i + 1), 0).toFixed(9);
/** Playback noise reduction: small high-frequency wiggles (below the threshold) are removed, edges kept. */
function core(y: Float32Array, t: number, p: Pal) {
  const lo = convolve(y, fir('core' + p.fs, () => firFromResponse(gaussAt(1, -3), p.fs, 31)));
  for (let i = 0; i < y.length; i++) { const h = y[i] - lo[i]; y[i] = lo[i] + (h > t ? h - t : h < -t ? h + t : 0); }
}

/** Stage N's recorder numbers (home VHS, SP or LP). */
export function vhsParams(s: SpecTable, set: ChainSettings): ColourUnder {
  const N = set.N, lp = N.speed === 'LP';
  const lumaSp = s.num('N.luma_low_pass_colour_mode');
  return {
    lumaHz: (lp ? s.num('N.luma_bandwidth_lp') : lumaSp) * 1e6, lumaOrder: s.v('N.luma_low_pass_colour_mode', 'order'), lumaTrap: false,
    // LP noise: 3 dB worse than SP (stand-in, look e)
    snrDb: N.noise ? s.num('N.luma_s_n_sp') - (lp ? 3 : 0) : 300,
    chromaHz: s.num('N.chroma_bandwidth') * 1e6, chromaSnrDb: N.noise ? 40 : 300,
    chromaDelayS: s.num('N.chroma_delay') / F601,
    vBlend: true,
    emphasis: { tau: s.v('N.pre_de_emphasis', 'tau_us') * 1e-6, factor: s.v('N.pre_de_emphasis', 'factor'), overshoot: N.overshoot / 100 },
    jitterS: N.jitterNs * 1e-9, headShiftS: N.headShiftUs * 1e-6,
    headLines: Math.round((s.v('N.head_switch', 'lines_before_min') + s.v('N.head_switch', 'lines_before_max')) / 2),
    tracking: N.tracking, dropouts: N.dropouts / 1500, coring: true,
  };
}

/** Stage N: the home VHS recorder, recording off air and playing back (SP or LP). */
export function vhs(c: Composite, s: SpecTable, set: ChainSettings) {
  colourUnder(c, s, vhsParams(s, set), rng(set.N.seed * 6007 + c.frame * 7919 + 17));
}
