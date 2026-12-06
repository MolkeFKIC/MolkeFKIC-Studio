// TV Chain stages H (PAL System I composite encode), J (transmitter), K (RF path: snow, ghost) and L (the
// receiver's PAL decoder). The signal is built as real 64 µs lines sampled at 4 x subcarrier (17.734475 MHz),
// with sync, burst, the V-switch and the 25 Hz offset, from the BT.470 numbers in the spec table.
// Lines: only the 576 picture lines are made (field blanking lines carry no picture and are skipped).
import { SpecTable } from './spec';
import { firFromResponse, convolve, gaussianLP, lowPass, bandPass2, notch2, delay, resampleLine, rng, Rng, NoiseBlock } from './dsp';
import { Planes } from './planes';
import { ChainSettings } from './settings';

export const W601 = 720, H601 = 576, F601 = 13.5e6;

export interface Pal {
  fsc: number; fs: number; n: number;   // subcarrier, sample rate (4 fsc), samples per stored line
  t0: number;                           // time of sample 0 relative to 0H (the line sync's leading edge), s
  tA: number;                           // time of the first Rec. 601 sample (0H + 132 samples)
  cyclesPerLine: number;                // 283.7516 (283.75 + 25 Hz / fH)
  sync: number; syncW: number; syncRise: number;
  burstStart: number; burstCycles: number; burstAmp: number;
  activeStart: number; activeEnd: number;
  ku: number; kv: number;               // U = 0.493 (B'-Y'), V = 0.877 (R'-Y')
  kr: number; kg: number; kb: number;
  lineUs: number;
}

export function palConsts(s: SpecTable): Pal {
  const fsc = s.num('H.subcarrier_fsc');
  const lineUs = s.v('H.line_timing', 'line_us');
  const blank = s.v('H.line_timing', 'blanking_us'), porch = s.v('H.line_timing', 'front_porch_us');
  const fs = 4 * fsc;
  const t0 = -porch * 1e-6;
  return {
    fsc, fs, n: Math.floor(fs * lineUs * 1e-6), t0,
    tA: (864 - 720 - 12) / F601,        // BT.601 625-line: 12 samples from end of active line to 0H, 864 per line
    cyclesPerLine: fsc * lineUs * 1e-6,
    sync: -s.v('H.levels', 'sync_mv') / s.v('H.levels', 'white_mv'),
    syncW: s.v('H.line_timing', 'sync_us') * 1e-6, syncRise: s.v('H.line_timing', 'sync_rise_us') * 1e-6,
    burstStart: s.v('H.burst', 'start_us') * 1e-6, burstCycles: s.v('H.burst', 'cycles'),
    burstAmp: s.v('H.burst', 'amp_num') / s.v('H.burst', 'amp_den') / 2,
    activeStart: (blank - porch) * 1e-6, activeEnd: (lineUs - porch) * 1e-6,
    ku: s.v('H.colour_difference', 'u'), kv: s.v('H.colour_difference', 'v'),
    kr: s.v('G.luma_equation', 'kr'), kg: s.v('G.luma_equation', 'kg'), kb: s.v('G.luma_equation', 'kb'),
    lineUs,
  };
}

/** Picture row (0-575, top to bottom, fields woven) -> 625-line number and V-switch sign. */
export function lineOf(row: number, frame = 0) {
  const line = row % 2 === 0 ? 23 + row / 2 : 336 + (row - 1) / 2;
  const abs = frame * 625 + line - 1;
  return { line, abs, s: abs % 2 === 0 ? 1 : -1 };
}

/** Subcarrier phase (radians) at sample i of a line. */
export function phase(p: Pal, abs: number, i: number): number {
  const lineCycles = (p.cyclesPerLine * abs) % 1;
  return 2 * Math.PI * (lineCycles + p.fsc * (p.t0 + i / p.fs));
}

/** sin and cos of the subcarrier along a whole line. Sampling at exactly 4 fsc makes each sample a quarter cycle
 *  on, so only the line's starting phase needs a real sin/cos (same numbers as `phase`, much faster). */
export function carrier(p: Pal, abs: number, theta = 0, sin = new Float32Array(p.n), cos = new Float32Array(p.n)) {
  const b = phase(p, abs, 0) + theta, s0 = Math.sin(b), c0 = Math.cos(b);
  const S = [s0, c0, -s0, -c0], C = [c0, -s0, -c0, s0];
  for (let i = 0; i < p.n; i++) { sin[i] = S[i & 3]; cos[i] = C[i & 3]; }
  return { sin, cos };
}

/** Raised-cosine edge: 0 before `a`, 1 after `a + rise`. */
const edge = (t: number, a: number, rise: number) => t <= a ? 0 : t >= a + rise ? 1 : 0.5 - 0.5 * Math.cos(Math.PI * (t - a) / rise);
const EDGE = 0.3e-6; // stand-in: picture gate and burst envelope rise time (not in the spec table)

// ---------- filters (built once per setting) ----------
const cache = new Map<string, Float32Array>();
/** Forget built filters (a different spec table was loaded: a filter must never outlive the numbers it came from). */
export function clearPalFilters(): void { cache.clear(); }
function fir(key: string, make: () => Float32Array) {
  let h = cache.get(key); if (!h) { h = make(); cache.set(key, h); } return h;
}

/** Every filter the PAL stages use, built from the spec and the settings (shared by the CPU and graphics-card engines). */
export function palFilters(s: SpecTable, set: ChainSettings, p: Pal) {
  const L = set.L, bw = s.num('H.video_bandwidth') * 1e6;
  const passDb = s.v('H.u_v_low_pass', 'pass_atten_max_db');
  const pk = s.v('L.tda8362_peaking', 'peak_mhz') * 1e6;
  return {
    lumaLP: fir('yLP' + p.fs, () => firFromResponse(lowPass(bw, 0.25e6), p.fs, 95)),
    uvLP: fir('uvLP' + p.fs, () => firFromResponse(gaussianLP(s.v('H.u_v_low_pass', 'pass_mhz') * 1e6, passDb), p.fs, 63)),
    txLP: fir('txLP' + p.fs, () => firFromResponse(lowPass(bw, 0.25e6), p.fs, 95)),
    noiseLP: fir('nLP' + p.fs, () => firFromResponse(lowPass(bw, 0.25e6), p.fs, 95)),
    notch: fir(`notch${L.notchDb}/${L.notchMHz}`, () => firFromResponse(notch2(p.fsc, L.notchMHz * 1e6, L.notchDb), p.fs, 63)),
    bpf: fir(`bpf${L.chromaQ}`, () => firFromResponse(bandPass2(p.fsc, L.chromaQ), p.fs, 95, p.fsc)),
    demodLP: fir('dLP', () => firFromResponse(lowPass(2.0e6, 0.6e6), p.fs, 63)), // removes the 2 fsc product
    // TDA8362 peaking: boost = 1 + K (1 - cos(180° x f / 3.1 MHz)), flat at K = 0
    peak: fir(`pk${L.peaking}`, () => firFromResponse((f) => 1 + L.peaking * (1 - Math.cos(Math.PI * Math.min(f, 2 * pk) / pk)), p.fs, 31)),
  };
}

/** The same on every line: picture gate, line sync (leading edge centred on 0H, width at half amplitude), burst envelope. */
export function lineShapes(p: Pal) {
  const n = p.n, burstEnd = p.burstStart + p.burstCycles / p.fsc;
  const gate = new Float32Array(n), sync = new Float32Array(n), burst = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = p.t0 + i / p.fs;
    gate[i] = edge(t, p.activeStart, EDGE) * (1 - edge(t, p.activeEnd - EDGE, EDGE));
    sync[i] = p.sync * edge(t, -p.syncRise / 2, p.syncRise) * (1 - edge(t, p.syncW - p.syncRise / 2, p.syncRise));
    burst[i] = edge(t, p.burstStart - EDGE / 2, EDGE) * (1 - edge(t, burstEnd - EDGE / 2, EDGE));
  }
  return { gate, sync, burst };
}

/** Snow: the scale that turns band-limited unit noise into the set S/N (weighted -> unweighted with the UK
 *  transmitter budget: 46 dB weighted = 38 dB unweighted). */
export function noiseScale(s: SpecTable, set: ChainSettings, noiseLP: Float32Array, snrDb = set.K.snrDb) {
  let e2 = 0; for (const v of noiseLP) e2 += v * v;
  const weighting = s.v('J.uk_main_tx_budget', 'chain_weighted_db') - s.v('J.uk_main_tx_budget', 'chain_unweighted_db');
  return Math.pow(10, -(snrDb - weighting) / 20) / Math.sqrt(e2);
}

/** The CCIR five-grade picture scale (1992 table in the spec): grade from weighted S/N (via its weighted-to-unweighted
 *  offset, middle of 6-9 dB) and from the strongest echo near 1 µs, whichever is worse. Outside the table: straight
 *  line on, clamped to 1-5. */
export function pictureGrade(s: SpecTable, weightedSnrDb: number, echoDb: number | null) {
  const g = s.row('K.picture_grade_scale').values as Record<string, unknown>;
  const fit = (tab: Record<string, number>, x: number) => {
    const pts = Object.entries(tab).map(([k, v]) => [v, Number(k)]).sort((a, b) => a[0] - b[0]);
    let i = 1; while (i < pts.length - 1 && x > pts[i][0]) i++;
    const [x0, y0] = pts[i - 1], [x1, y1] = pts[i];
    return Math.min(5, Math.max(1, y0 + (y1 - y0) * (x - x0) / (x1 - x0)));
  };
  const off = (s.v('K.picture_grade_scale', 'weighted_offset_db_min') + s.v('K.picture_grade_scale', 'weighted_offset_db_max')) / 2;
  const noise = fit(g.noise_unweighted_db as Record<string, number>, weightedSnrDb - off);
  const echo = echoDb === null ? 5 : fit(g.echo_1us_db as Record<string, number>, -echoDb);
  return Math.min(noise, echo);
}

/** Power sum of S/N figures (independent noises add). */
export const snrSum = (...db: number[]) => -10 * Math.log10(db.reduce((a, d) => a + Math.pow(10, -d / 10), 0));

/** The part of each line's burst the decoder measures (skipping its rise and fall). */
export const burstWindow = (p: Pal) => ({
  b0: Math.round((p.burstStart + 0.6e-6 - p.t0) * p.fs),
  b1: Math.round((p.burstStart + p.burstCycles / p.fsc - 0.6e-6 - p.t0) * p.fs),
});

export interface Composite { p: Pal; lines: Float32Array[]; frame: number }

/** Stage H: R'G'B' picture (720 x 576 Rec. 601 grid, 0-1) -> PAL composite lines (0 = blanking, 1 = white). */
export function encode(rgb: Planes, s: SpecTable, set: ChainSettings, frame = 0): Composite {
  const p = palConsts(s);
  const { lumaLP, uvLP } = palFilters(s, set, p);
  const n = p.n, start = (p.t0 - p.tA) * F601, step = F601 / p.fs;
  const R = new Float32Array(n), G = new Float32Array(n), B = new Float32Array(n);
  const Y = new Float32Array(n), U = new Float32Array(n), V = new Float32Array(n);
  const Yf = new Float32Array(n), Uf = new Float32Array(n), Vf = new Float32Array(n);
  const SN = new Float32Array(n), CS = new Float32Array(n);
  const lines: Float32Array[] = [];
  const { gate, sync: syncW, burst: burstEnv } = lineShapes(p);
  const legal = set.H.legaliser, hiL = s.v('H.legaliser', 'max_pct') / 100, loL = s.v('H.legaliser', 'min_pct') / 100;
  for (let row = 0; row < H601; row++) {
    const o = row * W601;
    resampleLine(rgb.r.subarray(o, o + W601), n, start, step, R);
    resampleLine(rgb.g.subarray(o, o + W601), n, start, step, G);
    resampleLine(rgb.b.subarray(o, o + W601), n, start, step, B);
    for (let i = 0; i < n; i++) {
      const y = p.kr * R[i] + p.kg * G[i] + p.kb * B[i];
      Y[i] = y; U[i] = p.ku * (B[i] - y); V[i] = p.kv * (R[i] - y);
    }
    convolve(Y, lumaLP, Yf); convolve(U, uvLP, Uf); convolve(V, uvLP, Vf);
    const { abs, s: sw } = lineOf(row, frame);
    const { sin, cos } = carrier(p, abs, 0, SN, CS);
    const out = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      let v = gate[i] * (Yf[i] + Uf[i] * sin[i] + sw * Vf[i] * cos[i]);
      if (legal && gate[i] > 0) v = Math.min(hiL, Math.max(loL, v));
      v += syncW[i];
      if (burstEnv[i] > 0) v += burstEnv[i] * p.burstAmp * (-Math.SQRT1_2 * sin[i] + sw * Math.SQRT1_2 * cos[i]);
      out[i] = v;
    }
    lines.push(out);
  }
  return { p, lines, frame };
}

/** The composite level at which the transmitter's carrier reaches zero (whiter peaks clip there). */
export const rfZero = (s: SpecTable, p: Pal) => (1 - p.sync) / s.v('J.modulation', 'rf_scale') + p.sync;

/** Stage J: the transmitter. System I video band limit, then negative modulation: RF = 1 - 0.8 x (signal from
 *  sync to white). The carrier can't go below zero, so very high chroma peaks are clipped there. */
export function transmit(c: Composite, s: SpecTable, set: ChainSettings): void {
  const p = c.p;
  const lp = palFilters(s, set, p).txLP;
  const maxS = rfZero(s, p);
  const tmp = new Float32Array(p.n);
  for (const line of c.lines) {
    convolve(line, lp, tmp);
    for (let i = 0; i < p.n; i++) line[i] = Math.min(maxS, tmp[i]);
  }
}

/** Every random number stage K uses, in the order it uses them (they never depend on the picture), so the processor
 *  and the graphics card (gpu.ts) add exactly the same snow. Speed refactor, 4 Dec 2026: draws and order unchanged. */
export interface ReceptionDraws {
  /** per hop (one, or two for a deflector): per line white noise, or null when that hop has no snow */
  hops: ((Float32Array | NoiseBlock)[] | null)[];
  /** deflector impulses, in order: line, first sample, length */
  impulses: { row: number; a: number; len: number }[];
  /** deflector outage: per line white noise, or null */
  outage: (Float32Array | NoiseBlock)[] | null;
}
export function receptionDraws(p: Pal, rows: number, set: ChainSettings, frame: number, make: (seed: number) => Rng = rng): ReceptionDraws {
  const K = set.K, r = make(K.seed + frame * 7919);
  const white = (on: boolean) => on ? Array.from({ length: rows }, () => r.block(p.n)) : null;
  if (!K.deflector) return { hops: [white(K.snrDb < 99)], impulses: [], outage: null };
  const hops = [white(K.hop1Snr < 99), white(K.hop2Snr < 99)];
  const impulses: ReceptionDraws['impulses'] = [];
  const nImp = poissonDraw(r, K.impulses);
  for (let k = 0; k < nImp; k++) {
    const row = Math.floor(r.u() * rows), a = Math.floor(r.u() * p.n), len = Math.round((0.3 + 0.7 * r.u()) * 1e-6 * p.fs);
    impulses.push({ row, a, len });
  }
  const outage = r.u() < K.outages / 1500 ? white(true) : null;
  return { hops, impulses, outage };
}

/** Stage K: thermal noise (snow) at a weighted S/N, and an optional single echo (ghost). Noise is added to the
 *  demodulated composite before the decoder, so it turns into coloured confetti in the chroma band. */
export function reception(c: Composite, s: SpecTable, set: ChainSettings): void {
  const p = c.p, K = set.K;
  const d = receptionDraws(p, c.lines.length, set, c.frame);
  const lp = palFilters(s, set, p).noiseLP;
  const nz = new Float32Array(p.n), echo = new Float32Array(p.n);
  /** one radio path: an echo, then snow at a weighted S/N */
  const hop = (snrDb: number, echoOn: boolean, echoUs: number, echoDb: number, white: (Float32Array | NoiseBlock)[] | null) => {
    const scale = noiseScale(s, set, lp, snrDb);
    const a = echoOn ? Math.pow(10, echoDb / 20) : 0, tau = echoUs * 1e-6 * p.fs;
    c.lines.forEach((line, row) => {
      if (a) { delay(line, tau, echo); for (let i = 0; i < p.n; i++) line[i] += a * (i >= tau ? echo[i] : 0); }
      if (white) {
        convolve(white[row] as Float32Array, lp, nz);
        for (let i = 0; i < p.n; i++) line[i] += nz[i] * scale;
      }
    });
  };
  if (!K.deflector) { hop(K.snrDb, K.echo, K.echoUs, K.echoDb, d.hops[0]); return; }
  // a rural deflector (look d, all stand-ins): hop 1, a weak pick-up of a distant transmitter on high ground, is
  // re-broadcast as it is (its snow and ghost included) and hop 2 carries it to the houses, adding its own
  hop(K.hop1Snr, true, K.hop1EchoUs, K.hop1EchoDb, d.hops[0]);
  hop(K.hop2Snr, true, K.hop2EchoUs, K.hop2EchoDb, d.hops[1]);
  // impulse interference (car ignition, electric fences): the carrier jumps up, which negative modulation shows as
  // black specks at sync level, a fraction of a microsecond to a microsecond long
  for (const { row, a, len } of d.impulses) { const line = c.lines[row]; for (let i = a; i < Math.min(p.n, a + len); i++) line[i] = p.sync; }
  // an occasional outage (per minute, 1500 frames): the deflector loses its pick-up and the frame is snow
  if (d.outage) {
    const scale = noiseScale(s, set, lp, 6);
    c.lines.forEach((line, row) => {
      convolve(d.outage![row] as Float32Array, lp, nz);
      for (let i = 0; i < p.n; i++) line[i] = 0.3 * line[i] + nz[i] * scale;
    });
  }
}

/** A Poisson count with mean `lam`. */
export function poissonDraw(r: { u(): number }, lam: number) { let k = 0; const L = Math.exp(-lam); let t = r.u(); while (t > L && k < 1000) { t *= r.u(); k++; } return k; }

export interface DecodeInfo { burstAmplitude: number; accGain: number }

/** Stage L: the PAL decoder of a TV set (or of the studio monitor). Notch for luma, band-pass for chroma,
 *  burst-locked synchronous demodulation with the V-switch, PAL-D delay-line averaging (or PAL-S), ACC.
 *  Returns R'G'B' on the 720 x 576 grid. */
export function decode(c: Composite, s: SpecTable, set: ChainSettings): { rgb: Planes; info: DecodeInfo } {
  const p = c.p, n = p.n, L = set.L;
  const { notch, bpf, demodLP, peak } = palFilters(s, set, p);
  const theta = (L.phaseDeg * Math.PI) / 180;

  // burst: measure every line's burst after the chroma band-pass, as the set's ACC (automatic colour control) does
  const { b0, b1 } = burstWindow(p);
  let sumAmp = 0;
  const bc = new Float32Array(n), SN = new Float32Array(n), CS = new Float32Array(n);
  c.lines.forEach((raw, row) => {
    const { abs } = lineOf(row, c.frame);
    const line = convolve(raw, bpf, bc);
    let su = 0, sv = 0;
    const { sin, cos } = carrier(p, abs, theta, SN, CS);
    for (let i = b0; i < b1; i++) { su += line[i] * sin[i]; sv += line[i] * cos[i]; }
    sumAmp += Math.hypot(su, sv) * 2 / (b1 - b0);
  });
  const burstAmplitude = sumAmp / c.lines.length;
  const accGain = p.burstAmp / Math.max(1e-6, burstAmplitude);

  const Yn = new Float32Array(n), Y = new Float32Array(n), C = new Float32Array(n);
  const u = new Float32Array(n), v = new Float32Array(n);
  const U = c.lines.map(() => new Float32Array(n)), V = c.lines.map(() => new Float32Array(n));
  const Ys = c.lines.map(() => new Float32Array(n));
  const chromaShift = (L.chromaDelayNs * 1e-9) * p.fs;
  c.lines.forEach((line, row) => {
    const { abs, s: sw } = lineOf(row, c.frame);
    convolve(line, notch, Yn); convolve(Yn, peak, Y);
    convolve(line, bpf, C);
    const { sin, cos } = carrier(p, abs, theta, SN, CS);
    for (let i = 0; i < n; i++) { u[i] = 2 * C[i] * sin[i]; v[i] = 2 * sw * C[i] * cos[i]; }
    convolve(u, demodLP, U[row]); convolve(v, demodLP, V[row]);
    if (chromaShift) { delay(U[row].slice(), chromaShift, U[row]); delay(V[row].slice(), chromaShift, V[row]); }
    Ys[row].set(Y);
  });
  const out: Planes = { w: W601, h: H601, r: new Float32Array(W601 * H601), g: new Float32Array(W601 * H601), b: new Float32Array(W601 * H601) };
  const R = new Float32Array(n), G = new Float32Array(n), B = new Float32Array(n);
  const o720 = new Float32Array(W601);
  const start = (p.tA - p.t0) * p.fs, step = p.fs / F601;
  for (let row = 0; row < H601; row++) {
    // PAL-D: average with the previous line of the same field (64 µs delay line); the first line of a field has none
    const prev = row >= 2 ? row - 2 : row;
    const pd = L.decoder === 'PAL-D';
    const y = Ys[row], u1 = U[row], v1 = V[row], u0 = U[prev], v0 = V[prev];
    for (let i = 0; i < n; i++) {
      const uu = accGain * (pd ? 0.5 * (u1[i] + u0[i]) : u1[i]);
      const vv = accGain * (pd ? 0.5 * (v1[i] + v0[i]) : v1[i]);
      const r = y[i] + vv / p.kv, b = y[i] + uu / p.ku;
      R[i] = r; B[i] = b; G[i] = (y[i] - p.kr * r - p.kb * b) / p.kg;
    }
    const o = row * W601;
    resampleLine(R, W601, start, step, o720); out.r.set(o720, o);
    resampleLine(G, W601, start, step, o720); out.g.set(o720, o);
    resampleLine(B, W601, start, step, o720); out.b.set(o720, o);
  }
  return { rgb: out, info: { burstAmplitude, accGain } };
}
