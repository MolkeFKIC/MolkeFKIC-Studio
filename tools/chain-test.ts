// TV Chain M1 test: colour bars through the PAL encoder and decoder, measured against BT.470 (spec table).
// Run: npm run test:chain            (prints the checks; fails if any check fails)
//      npm run test:chain -- --stills out/   (also writes before/after PNGs of the bars, test card and any EXR given)
//      npm run test:chain -- --stills out/ --exr capture/frame_000000.exr --json bars.json
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { png } from './png';
import { SpecTable, Spec } from '../src/chain/spec';
import { barsTest } from '../src/chain/measure';
import { render, Source } from '../src/chain/engine';
import { defaults, Path } from '../src/chain/settings';
import { colourBars, testCard } from '../src/chain/signals';
import { readExr, writeExr, LinearImage } from '../src/chain/exr';
import { toRgb8 } from '../src/chain/display';
import { encode, pictureGrade, snrSum, palConsts, Composite } from '../src/chain/pal';
import { componentTape, colourUnder, vhsParams } from '../src/chain/tape';
import { rng, gaussianLP, convolve } from '../src/chain/dsp';
import { lutSettings, lutChunk, readChunk, lutChunks, latticeColour, toCube, parseCube, toStrip, fromStrip, snake } from '../src/chain/lut';
import { readLookFile, unityModel, periodNotch, lumaLowPass, solveOetf, featureHash } from '../src/chain/unitymodel';
import { toRgb16, srgbDecode } from '../src/chain/display';
import { measure as lookMeasure, deltaE2000 } from '../src/chain/lookmetrics';
import { Rgb8, planes } from '../src/chain/planes';
import { firMag, lowPass, firFromResponse } from '../src/chain/dsp';
import { lampK, lighting, tubeMtf, pickupNoise, filmTelecine, grainSigma } from '../src/chain/front';
import { lagParams } from '../src/chain/temporal';
import { enforceEra } from '../src/chain/era';
import { W601, H601, F601 } from '../src/chain/pal';
import { toFrame, toFramePlaced } from '../src/chain/camera';

const args = process.argv.slice(2);
const opt = (k: string) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : undefined; };
const spec = new SpecTable(JSON.parse(readFileSync('docs/tv-chain-spec.json', 'utf8')) as Spec);


const t0 = Date.now();
const { checks, decoded } = barsTest(spec);
let fails = 0;
console.log('TV Chain M1: colour bars through PAL encode and decode\n');
for (const c of checks) {
  if (!c.pass) fails++;
  console.log(`${c.pass ? 'PASS' : 'FAIL'}  ${c.name}: ${c.measured} ${c.unit} (target ${c.target} ± ${c.tol}; ${c.basis})`);
}
// EXR round trip: a linear HDR ramp written as half-float ZIP EXR and read back (the capture tool's format)
{
  const w = 97, h = 33, n = w * h;
  const img: LinearImage = { width: w, height: h, r: new Float32Array(n), g: new Float32Array(n), b: new Float32Array(n), source: 'ramp', hdr: true };
  for (let i = 0; i < n; i++) { img.r[i] = (i % w) / 8; img.g[i] = Math.floor(i / w) / 32; img.b[i] = 1 / (1 + i); }
  const back = await readExr((await writeExr(img)).buffer as ArrayBuffer, 'ramp.exr');
  let worst = 0;
  for (const k of ['r', 'g', 'b'] as const) for (let i = 0; i < n; i++) worst = Math.max(worst, Math.abs(back[k][i] - img[k][i]) / Math.max(1e-3, Math.abs(img[k][i])));
  const pass = back.width === w && back.height === h && worst < 1e-3;
  if (!pass) fails++;
  console.log(`${pass ? 'PASS' : 'FAIL'}  EXR half-float ZIP round trip: worst relative error ${worst.toExponential(2)} (limit 1e-3, half precision)`);
  checks.push({ name: 'EXR round trip', measured: worst, target: 0, tol: 1e-3, unit: 'relative', basis: 'half float precision', pass });
}
// ---------- M3: front of the chain, measured against the spec rows they come from ----------
{
  const add = (name: string, measured: number, target: number, tol: number, unit: string, basis: string) => {
    const pass = Math.abs(measured - target) <= tol;
    if (!pass) fails++;
    console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}: ${+measured.toFixed(5)} ${unit} (target ${target} ± ${+tol.toPrecision(3)}; ${basis})`);
    checks.push({ name, measured, target, tol, unit, basis, pass });
  };
  const set = defaults(spec, 'studio');
  // A: dimmer colour and white balance
  add('A lamp colour at fader 7', lampK(spec, 7), 2950, 1, 'K', 'A.lamp_colour_temperature');
  add('A lamp colour at 25 % output (fader 5)', lampK(spec, 5), 2750, 1, 'K', 'A.lamp_colour_temperature');
  add('A lamp colour at full', lampK(spec, 10), 3200, 1, 'K', 'A.studio_illuminance_period (nominal)');
  const neutral = lighting(spec, set).cast;
  add('A no cast when lamps match the balance (worst channel)', Math.max(...neutral.map((c) => Math.abs(c - 1))), 0, 1e-6, '', 'von Kries');
  const warm = lighting(spec, { ...set, A: { ...set.A, fader: 5 } }).cast;
  add('A dimmed lamps go warm (red / blue gain ratio > 1)', warm[0] / warm[2] > 1.05 ? 1 : 0, 1, 0, '', '2750 K lamps on a 2950 K balance');
  // C: tube MTF at 5 MHz, lag and build-up
  const mtf = tubeMtf(spec);
  (['R', 'G', 'B'] as const).forEach((k, i) => add(`C tube MTF at 5 MHz, ${k}`, firMag(mtf[i].h, 5e6, F601), spec.v('C.tube_modulation_depth_at_400_tvl_5_mhz_xq1020', k) / 100, 0.02, '', 'C.tube_modulation_depth (data sheet)'));
  const step = (A: number, r: number, k: number) => A * r ** k; // residual k fields after the light goes
  const ub = lagParams(spec, { ...set, C: { ...set.C, lag: 'unbiased' } });
  add('C unbiased lag G after 60 ms', 100 * step(ub[1].A, ub[1].r, 3), 10, 0.5, '%', 'C.tube_decay_lag (G 10 %)');
  add('C unbiased lag G after 200 ms', 100 * step(ub[1].A, ub[1].r, 10), 3.5, 0.5, '%', 'C.tube_decay_lag (G 3.5 %)');
  add('C unbiased lag B after 60 ms', 100 * step(ub[2].A, ub[2].r, 3), 15, 0.5, '%', 'C.tube_decay_lag (B 15 %)');
  add('C unbiased build-up G after 60 ms', 100 * (1 - ub[1].rUp ** 3), 95, 0.5, '%', 'C.tube_build_up_lag (G 95 %)');
  const bi = lagParams(spec, set);
  add('C biased lag after 60 ms (all colours)', 100 * step(bi[0].A, bi[0].r, 3), spec.num('C.tube_lag_biased'), 0.05, '%', 'C.tube_lag_biased (3 %)');
  // C: noise on a flat field (before gamma), sigma of white
  for (const [pk, gain, target] of [['ccd', 0, Math.pow(10, -62 / 20)], ['ccd', 18, Math.pow(10, (-62 + 18) / 20)], ['tube', 0, Math.pow(10, -56 / 20)]] as const) {
    const p = planes(W601, H601); p.g.fill(0.5);
    pickupNoise(p, spec, { ...set, C: { ...set.C, pickup: pk, gainDb: gain } }, 3);
    let s2 = 0; for (const v of p.g) s2 += (v - 0.5) ** 2;
    add(`C ${pk} noise${gain ? ` at +${gain} dB` : ''} (rms of white)`, Math.sqrt(s2 / p.g.length), +target.toFixed(6), target * 0.05, '', pk === 'ccd' ? 'C.ccd_s_n 62 dB' : 'C.tube_s_n 56 dB');
  }
  // E/F: telecine transfer (no grain): grey 0.18 -> 0.18^0.4; and the grain's size in density
  const film = { ...set, origin: 'film' as const, E: { ...set.E, grain: 0, weave: 0, dirt: 0 }, F: { ...set.F, transferLift: 0 } };
  const flat = planes(W601, H601); flat.r.fill(0.18); flat.g.fill(0.18); flat.b.fill(0.18);
  const v = filmTelecine(flat, spec, film, 0).g[288 * W601 + 360];
  add('F telecine: 18 % grey -> 0.18^0.4', v, +Math.pow(0.18, 0.4).toFixed(5), 0.002, '', 'E gamma 0.6 x F reciprocal law = 0.4');
  const grainy = { ...film, E: { ...film.E, grain: 1 } };
  const g = filmTelecine(flat, spec, grainy, 0).g;
  let s2 = 0, n = 0; for (let y = 0; y < H601; y++) for (let x = 40; x < 680; x++) { const d = Math.log10(g[y * W601 + x] / v); s2 += d * d; n++; }
  let e2 = 0; for (const h of firFromResponse(lowPass(spec.num('F.video_bandwidth') * 1e6, 0.25e6), F601, 31)) e2 += h * h;
  add('E grain (rms log10 signal), after the 5.5 MHz band limit', Math.sqrt(s2 / n), +((0.4 / 0.6) * grainSigma(spec) * Math.sqrt(e2)).toFixed(5), 0.0015, '', 'E.grain_7248 by Selwyn\'s law');
  // Era lock
  const e87 = { ...structuredClone(set), year: 1987, C: { ...set.C, pickup: 'ccd' as const }, E: { ...set.E, stock: '7296' as const } };
  enforceEra(e87);
  add('Era 1987: CCD camera -> tube', e87.C.pickup === 'tube' ? 1 : 0, 1, 0, '', 'first CCD studio camera Dec 1990');
  add('Era 1987: 500T (1990) -> 100T (1983 type)', e87.E.stock === '7291' ? 1 : 0, 1, 0, '', 'stock windows');
  const e95 = { ...structuredClone(set), F: { ...set.F, machine: 'ccd1979' as const } };
  enforceEra(e95);
  add('Era 1995: 1979-89 CCD telecine -> 1993 flying-spot', e95.F.machine === 'fs1993' ? 1 : 0, 1, 0, '', 'made 1979-1989');
}
// ---------- M4: videotape, home VHS, deflector ----------
{
  const add = (name: string, measured: number, target: number, tol: number, unit: string, basis: string) => {
    const pass = Math.abs(measured - target) <= tol;
    if (!pass) fails++;
    console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}: ${+measured.toFixed(5)} ${unit} (target ${+target.toFixed(5)} ± ${+tol.toPrecision(3)}; ${basis})`);
    checks.push({ name, measured, target, tol, unit, basis, pass });
  };
  const base = defaults(spec, 'studio');
  const kr = spec.v('G.luma_equation', 'kr'), kg = spec.v('G.luma_equation', 'kg'), kb = spec.v('G.luma_equation', 'kb');
  /** amplitude of a sine at f in a row of samples (least squares on sin and cos) */
  const amp = (x: ArrayLike<number>, f: number, fs: number, a: number, b: number) => {
    let ss = 0, sc = 0, s2 = 0, c2 = 0, mean = 0;
    for (let i = a; i < b; i++) mean += x[i]; mean /= b - a;
    for (let i = a; i < b; i++) { const w = 2 * Math.PI * f * i / fs, s = Math.sin(w), c = Math.cos(w); ss += (x[i] - mean) * s; sc += (x[i] - mean) * c; s2 += s * s; c2 += c * c; }
    return Math.hypot(ss / s2, sc / c2);
  };
  const tapeSet = (format: string, generations: number) => ({ ...structuredClone(base), I: { format: format as 'betacamSP', generations, noise: true, seed: 5 } });
  // I: component bandwidth at the data sheet's dB points (one generation, Y and B-Y measured separately)
  const sp = 'I.betacam_sp_metal_bvw_75p';
  for (const [what, mhz, db] of [['Y', spec.v(sp, 'y_mhz'), spec.v(sp, 'y_minus_db')], ['B-Y', spec.v(sp, 'c_mhz'), spec.v(sp, 'c_minus_db')]] as const) {
    const p = planes(W601, H601), f = mhz * 1e6;
    for (let y = 0; y < H601; y++) for (let x = 0; x < W601; x++) {
      const v = 0.1 * Math.sin(2 * Math.PI * f * x / F601), i = y * W601 + x;
      if (what === 'Y') { p.r[i] = p.g[i] = p.b[i] = 0.5 + v; } else { p.r[i] = p.g[i] = 0.5; p.b[i] = 0.5 + v; }
    }
    const inAmp = (i0: number) => what === 'Y' ? amp(p.g.subarray(i0, i0 + W601), f, F601, 60, 660) : amp(Array.from(p.b.subarray(i0, i0 + W601), (b, k) => b - (kr * p.r[i0 + k] + kg * p.g[i0 + k] + kb * b)), f, F601, 60, 660);
    const before = inAmp(288 * W601);
    componentTape(p, spec, tapeSet('betacamSP', 1), 0);
    let sum = 0; for (let y = 100; y < 500; y += 10) sum += inAmp(y * W601) / before;
    add(`I 1/2-inch metal SP: ${what} at ${mhz} MHz`, 20 * Math.log10(sum / 40), db, 0.25, 'dB', `${sp} (${db} dB)`);
  }
  // I: luma S/N on one generation, and the loss after more generations (the spec's 10 log10 N rule)
  const yNoise = (gens: number) => {
    const p = planes(W601, H601); p.r.fill(0.5); p.g.fill(0.5); p.b.fill(0.5);
    componentTape(p, spec, tapeSet('betacamSP', gens), 0);
    let s2 = 0, n = 0;
    for (let y = 0; y < H601; y++) for (let x = 40; x < 680; x++) { const i = y * W601 + x, v = kr * p.r[i] + kg * p.g[i] + kb * p.b[i] - 0.5; s2 += v * v; n++; }
    return Math.sqrt(s2 / n);
  };
  const n1 = yNoise(1), n4 = yNoise(4);
  add('I 1/2-inch metal SP: luma S/N, 1 generation', -20 * Math.log10(n1), spec.v(sp, 'y_snr_db'), 0.3, 'dB', `${sp} (46 dB)`);
  // each copy adds the format's noise, and re-records the noise already there through its channel (which softens
  // it): expected = 10 log10 of the sum of the channel's noise power after 0..3 further passes. The spec's stand-in
  // rule (10 log10 4 = 6.0 dB) ignores that softening; the difference is reported in docs/tv-chain/m4-tape-home-vhs-deflector.md.
  {
    const h = firFromResponse(gaussianLP(spec.v(sp, 'y_mhz') * 1e6, -spec.v(sp, 'y_minus_db')), F601, 31);
    const e = (x: Float32Array) => x.reduce((a, v) => a + v * v, 0);
    let imp = new Float32Array(301); imp[150] = 1; imp = convolve(imp, h);
    let sum = 0; const e0 = e(imp);
    for (let k = 0; k < 4; k++) { sum += e(imp) / e0; imp = convolve(imp, h); }
    add('I generation loss after 4 generations', 20 * Math.log10(n4 / n1), 10 * Math.log10(sum), 0.25, 'dB', 'noise per copy, through the channel; spec stand-in rule 6.0 dB');
  }
  // I: D-1 is one 8-bit quantisation: every luma value on the 219-step grid
  {
    const p = planes(W601, H601); for (let i = 0; i < p.r.length; i++) { p.r[i] = (i % 997) / 997; p.g[i] = (i % 991) / 991; p.b[i] = (i % 983) / 983; }
    componentTape(p, spec, tapeSet('d1', 3), 0);
    let worst = 0; for (let i = 0; i < p.r.length; i += 7) { const y = (kr * p.r[i] + kg * p.g[i] + kb * p.b[i]) * 219; worst = Math.max(worst, Math.abs(y - Math.round(y))); }
    add('I D-1: luma on the 8-bit grid (worst distance, steps)', worst, 0, 0.01, 'steps', 'D-1 8-bit, Rec. 601 219 luma steps');
  }
  // N: home VHS luma, through record and playback (emphasis on, noise off): -3 dB at the spec's resolution
  const home = defaults(spec, 'home');
  const grey = (wave: (x: number) => number) => { const p = planes(W601, H601); for (let i = 0; i < p.r.length; i++) p.r[i] = p.g[i] = p.b[i] = wave(i % W601); return p; };
  const clean = { ...vhsParams(spec, home), snrDb: 200, chromaSnrDb: 200, jitterS: 0, headLines: 0, dropouts: 0, tracking: 0, coring: false };
  const pal = palConsts(spec);
  {
    const f = spec.v('N.resolution', 'mhz') * 1e6;
    const c: Composite = encode(grey((x) => 0.5 + 0.05 * Math.sin(2 * Math.PI * f * x / F601)), spec, home);
    const a0 = amp(c.lines[300], f, pal.fs, 400, 1000);
    colourUnder(c, spec, clean, rng(1));
    add('N home VHS (SP): luma record + play at the spec resolution', 20 * Math.log10(amp(c.lines[300], f, pal.fs, 400, 1000) / a0), -3, 0.5, 'dB', 'N.resolution 3.1 MHz (6th-order 3.38 MHz low-pass on record and play)');
  }
  // N: playback luma noise on flat grey, before coring
  {
    const c: Composite = encode(grey(() => 0.5), spec, home), ref = c.lines.map((l) => l.slice());
    colourUnder(c, spec, { ...clean, snrDb: spec.num('N.luma_s_n_sp') }, rng(2));
    // the right-hand part of the picture: the line start carries the slow tail of the clipped sync edges (the
    // emphasis clip's real trailing streak)
    let s2 = 0, n = 0; for (let row = 20; row < 560; row++) for (let i = 700; i < 1080; i++) { const d = c.lines[row][i] - ref[row][i]; s2 += d * d; n++; }
    add('N home VHS (SP): luma noise, before coring (sigma of white)', Math.sqrt(s2 / n), spec.v('N.luma_s_n_sp', 'sigma_pct_of_white') / 100, 0.0006, '', 'N.luma_s_n_sp (41 dB, 0.89 %)');
  }
  // K: picture grades and the deflector's two hops
  add('K grade at 44 dB weighted, no echo', pictureGrade(spec, 44, null), spec.v('K.thermal_noise_snow', 'grade'), 0.25, 'grade', 'K.thermal_noise_snow (about grade 4.5)');
  add('K deflector: hops 32 dB + 38 dB received', snrSum(32, 38), 31.03, 0.01, 'dB weighted', 'power sum (look d)');
  // Era: tape and VHS
  const e87 = { ...structuredClone(base), year: 1987 };
  enforceEra(e87);
  add('Era 1987: 1993 digital cassette -> 1/2-inch metal SP', e87.I.format === 'betacamSP' ? 1 : 0, 1, 0, '', 'tape windows');
  const e90 = { ...structuredClone(home), year: 1990, K: { ...home.K, deflector: true } };
  enforceEra(e90);
  add('Era 1990: deflector off', e90.K.deflector ? 0 : 1, 1, 0, '', 'deflectors by 1991');
}
// ---------- M5: look measurements and the LUT ----------
{
  const add = (name: string, measured: number, target: number, tol: number, unit: string, basis: string) => {
    const pass = Math.abs(measured - target) <= tol;
    if (!pass) fails++;
    console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}: ${+measured.toFixed(5)} ${unit} (target ${+target.toFixed(5)} ± ${+tol.toPrecision(3)}; ${basis})`);
    checks.push({ name, measured, target, tol, unit, basis, pass });
  };
  // measurements on pictures whose answers are known by hand
  const pic = (w: number, h: number, fn: (x: number, y: number) => [number, number, number]) => {
    const d = new Uint8Array(w * h * 4);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const [r, g, b] = fn(x, y), j = (y * w + x) * 4; d[j] = r; d[j + 1] = g; d[j + 2] = b; d[j + 3] = 255; }
    return d;
  };
  const half = lookMeasure(pic(100, 100, (x) => x < 50 ? [0, 0, 0] : [255, 255, 255]), 100, 100);
  add('Measure: half black, half white -> % <= 16/255', half.pctBelow16 ?? -1, 50, 0, '%', 'measurement-checks.md');
  add('Measure: ... Y\' 25 % / 95 % = 0 / 255', (half.yP25 ?? -1) * 1000 + (half.yP95 ?? -1), 255, 0, '', 'histogram percentiles');
  add('Measure: ... Lab white L', half.labWhiteL ?? -1, 100, 0, 'L*', 'sRGB white = L 100');
  const grey = lookMeasure(pic(64, 64, () => [119, 119, 119]), 64, 64);
  add('Measure: grey 119 -> Lab L (neutral, no cast)', (grey.labMedianL ?? 0) + Math.abs(grey.castMidA ?? 9) + Math.abs(grey.castMidB ?? 9), 50.0, 0.1, 'L*', 'sRGB 119 = L 50.0');
  add('Measure: flat picture sharpness', grey.sharpness576 ?? -1, 0, 0, '', 'std 0 -> 0');
  // CIEDE2000 against Sharma, Wu and Dalal (2005) table 1, pairs 1 and 17
  add('ΔE2000 Sharma pair 1', deltaE2000(50, 2.6772, -79.7751, 50, 0, -82.7485), 2.0425, 0.0001, '', 'Sharma et al. 2005');
  add('ΔE2000 Sharma pair 17', deltaE2000(50, 2.5, 0, 73, 25, -18), 27.1492, 0.0001, '', 'Sharma et al. 2005');
  // LUT: each lattice entry equals a flat field of that colour through the same chain
  // LUT: each lattice entry equals a flat field of that colour through the same chain (the 8-bit view clips each
  // pixel, so the flat field's average is of clipped pixels too)
  const n = 9, table = new Float32Array(n * n * n * 3);
  add('LUT 9: chain renders', lutChunks(n), 8, 0, '', '96 patches a render');
  const want = [[0, 0, 0], [2, 2, 2], [4, 4, 4], [8, 8, 8], [8, 0, 0], [0, 8, 0], [0, 0, 8], [8, 4, 0], [0, 2, 8], [6, 8, 8]].map(([r, g, b]) => r + n * g + n * n * b);
  for (const vhsOn of [false, true]) {
    const home = defaults(spec, 'home'); home.on.N = vhsOn;
    const { set: ls } = lutSettings(home);
    const need = new Set<number>(); for (let p = 0; p < n ** 3; p++) if (want.includes(snake(p, n))) need.add(Math.floor(p / 96));
    for (const k of need) readChunk(k, n, toRgb16((await render({ kind: 'linear', img: lutChunk(k, n) }, ls, spec)).after), table);
    let worst = 0, at = '';
    for (const i of want) {
      const c = latticeColour(i, n).map((v) => srgbDecode(v * 255));
      const img = { width: 702, height: 576, r: new Float32Array(702 * 576).fill(c[0]), g: new Float32Array(702 * 576).fill(c[1]), b: new Float32Array(702 * 576).fill(c[2]), source: 'flat', hdr: false };
      const f = await render({ kind: 'linear', img }, ls, spec);
      for (const [k, pl] of [f.after.r, f.after.g, f.after.b].entries()) {
        let s = 0, cnt = 0; for (let y = 100; y < 480; y++) for (let x = 100; x < 668; x++) { s += Math.min(1, Math.max(0, pl[y * 768 + x])); cnt++; }
        const v = s / cnt, e = v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055, d = Math.abs(e - table[i * 3 + k]) * 255;
        if (d > worst) { worst = d; at = latticeColour(i, n).map((x) => x.toFixed(2)).join(', '); }
      }
    }
    add(`LUT 9${vhsOn ? ' with home VHS' : ''}: 10 entries vs flat fields (worst, at ${at})`, worst, 0, vhsOn ? 2.5 : 0.75, 'codes', vhsOn ? 'look e chain; neighbours 1/8 apart reach through the VHS emphasis clip (17 steps: within 0.4, docs/tv-chain/m5-measurements-luts-unity-model.md)' : 'home TV look a');
  }
  const back = parseCube(toCube(table, n, 'test', ['note']));
  add('LUT .cube round trip (worst)', Math.max(...back.table.map((v, i) => Math.abs(v - table[i]))), 0, 1e-6, '', '6 decimals');
  const strip = toStrip(table, n);
  add('LUT strip: white corner (top right) = last entry', Math.abs(strip.data[(n * n - 1) * 4] - Math.round(table[(n ** 3 - 1) * 3] * 255)), 0, 0, 'codes', 'URP layout: green up, blue across tiles');
  const rgba = new Uint8ClampedArray(strip.data);
  const fs = fromStrip(rgba, strip.width, strip.height);
  add('LUT strip read back (worst)', Math.max(...fs.table.map((v, i) => Math.abs(v - table[i]))) * 255, 0, 0.5, 'codes', '8-bit strip');

  // ---- the Unity model (a copy of the game's Broadcast shader maths) ----
  const resp = (h: Float32Array, f: number) => { let r = h[0]; for (let k = 1; k < h.length; k++) r += 2 * h[k] * Math.cos(2 * Math.PI * f * k); return r; };
  add('Unity model: period notch depth at 4.43 MHz', 20 * Math.log10(Math.abs(resp(periodNotch(17.734475, -20, 2.2), 0.25))), -20, 0.05, 'dB', 'BroadcastFilters.PeriodNotch, spec L.notch_depth');
  add('Unity model: VHS SP low-pass (each half) at 3.38 MHz', 20 * Math.log10(resp(lumaLowPass(17.734475, 3.38, Math.sqrt(0.70795))!, 3.38 / 17.734475)), -1.5, 0.01, 'dB', 'BroadcastFilters.VhsLowPass');
  add('Unity model: System I low-pass at 5.5 MHz', 20 * Math.log10(resp(lumaLowPass(17.734475)!, 5.5 / 17.734475)), -3, 0.01, 'dB', 'BroadcastFilters.LumaLowPass');
  const oe = solveOetf(4.5, 0.45);
  add('Unity model: camera curve breakpoint / scale (4.5, 0.45)', oe.b * 1000 + oe.a, 18.054 + 1.0993, 0.002, '', 'BT.709 0.018 / 1.0993');
  add('Unity model: BroadcastFeature.Hash(0) and Hash(1) in 0-1', (featureHash(0) >= 0 && featureHash(1) < 1 && featureHash(1) !== featureHash(2)) ? 1 : 0, 1, 0, '', 'splitmix64');
  const lookOf = (settings: Record<string, unknown>, post: unknown[] = []) => readLookFile({ format: 'unity-look-file', lookFileVersion: 1, name: 't', createdBy: { app: 'hand-made', dateUtc: '2026-12-01T00:00:00Z' },
    broadcast: { active: true, settings: Object.fromEntries(Object.entries(settings).map(([k, v]) => [k, { value: v, override: true }])) }, unityPost: { components: post } });
  const UW = 256, UH = 144;
  const flat = (r: number, g: number, b: number) => ({ width: UW, height: UH, r: new Float32Array(UW * UH).fill(r), g: new Float32Array(UW * UH).fill(g), b: new Float32Array(UW * UH).fill(b), source: 'flat', hdr: true });
  const mid = (o: { r: Float32Array; g: Float32Array; b: Float32Array }) => [o.r, o.g, o.b].map((p) => p[72 * UW + 128]);
  const worstOf = (a: number[], b: number[]) => Math.max(...a.map((v, i) => Math.abs(v - b[i])));
  add('Unity model: look with everything off = the picture (clamped to the screen)', worstOf(mid(unityModel(flat(0.3, 0.05, 1.4), lookOf({})).out), [0.3, 0.05, 1]), 0, 1e-6, '', 'identity');
  const enc = (v: number) => v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055;
  for (const [nm, st] of [['clean Y/C', { transmission: true, compositeDecode: false }], ['composite, comb', { transmission: true, compositeDecode: true, combFilter: true }],
    ['composite, period notch', { transmission: true, compositeDecode: true, ycSeparation: 'PeriodNotch' }], ['PAL VHS SP', { transmission: true, compositeDecode: true, tape: true, palVhs: true, vhsSignalToNoise: 70, tapeJitter: 0, headSwitching: 0, trackingBand: 0, tapeChromaNoise: 0 }]] as [string, Record<string, unknown>][]) {
    const o = unityModel(flat(0.2, 0.2, 0.2), lookOf(st)).out;
    add(`Unity model: flat grey 0.2 through ${nm} (8-bit codes off)`, worstOf(mid(o).map((v) => enc(v) * 255), [0.2, 0.2, 0.2].map((v) => enc(v) * 255)), 0, 0.5, 'codes', 'a flat field has nothing to filter (emphasis and de-emphasis are exact inverses)');
  }
  const nt = unityModel(flat(5.3, 1, 0.18), lookOf({}, [{ type: 'UnityEngine.Rendering.Universal.Tonemapping', active: true, parameters: { mode: { value: 'Neutral', override: true } } }])).out;
  add('Unity model: URP Neutral tonemap maps 5.3 to white', mid(nt)[0], 1, 1e-5, '', 'URP NeutralTonemap whiteLevel 5.3');
}
// ---------- moving the picture in the frame (a pre-step; identity at default) ----------
{
  const add = (name: string, measured: number, target: number, tol: number, unit: string, basis: string) => {
    const pass = Math.abs(measured - target) <= tol;
    if (!pass) fails++;
    console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}: ${+measured.toFixed(6)} ${unit} (target ${target} ± ${tol}; ${basis})`);
    checks.push({ name, measured, target, tol, unit, basis, pass });
  };
  const PW = 320, PH = 240, n = PW * PH, r = new Float32Array(n), g = new Float32Array(n), b = new Float32Array(n);
  for (let i = 0; i < n; i++) { const x = i % PW, y = Math.floor(i / PW); r[i] = x / PW; g[i] = y / PH; b[i] = 0.5; }
  const img: LinearImage = { width: PW, height: PH, r, g, b, source: 'grid', hdr: false };
  const set = defaults(spec, 'studio');
  const base = toFrame(img, set);
  const same = (a: Float32Array, c: Float32Array) => a.every((v, i) => v === c[i]) ? 1 : 0;
  add('Position: left out = {1, 0, 0} (bit-identical)', same(toFrame(img, { ...set, place: { zoom: 1, x: 0, y: 0 } }).r, base.r), 1, 0, '', 'the golden outputs rely on it');
  const moved = toFramePlaced(img, set, { zoom: 1, x: 0, y: 0 });
  add('Position: the move path at {1, 0, 0} matches the plain path', Math.max(...[0, 1, 2].map((c) => { const k = (['r', 'g', 'b'] as const)[c]; let w = 0; for (let i = 0; i < base[k].length; i++) w = Math.max(w, Math.abs(base[k][i] - moved[k][i])); return w; })), 0, 1e-4, '', 'same resampler, same rectangle');
  // half size, centred: the picture covers the middle 351 x 288, black outside
  const half = toFrame(img, { ...set, place: { zoom: 0.5, x: 0, y: 0 } });
  const cov = (p: typeof half, x0: number, x1: number, y0: number, y1: number) => { let s = 0; for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) s += p.b[y * W601 + x] > 0.01 ? 1 : 0; return s / ((x1 - x0) * (y1 - y0)); };
  add('Position: 50 % size leaves the corners black', cov(half, 9, 9 + 170, 0, 140), 0, 0, '', 'zoom 0.5');
  add('Position: 50 % size fills the middle', cov(half, 9 + 180, 9 + 520, 150, 430), 1, 0, '', 'zoom 0.5');
  // moved right by a quarter of the width: the left quarter is black
  const right = toFrame(img, { ...set, place: { zoom: 1, x: 0.25, y: 0 } });
  add('Position: moved 25 % right leaves the left quarter black', cov(right, 9, 9 + 175, 0, 576), 0, 0, '', 'x 0.25 of 702 samples');
  add('Position: moved 25 % right still fills the rest', cov(right, 9 + 177, 9 + 702, 0, 576), 1, 0, '', 'x 0.25');
}
console.log(`\n${checks.length - fails} of ${checks.length} checks pass (${((Date.now() - t0) / 1000).toFixed(1)} s).`);

const json = opt('--json');
if (json) {
  // the encoder's composite line for the Python oracle to check independently
  const line = encode(colourBars(100), spec, defaults(spec, 'studio')).lines[101];
  writeFileSync(json, JSON.stringify({ checks, decoded, composite100: { row: 101, samples: Array.from(line) } }));
}

const out = opt('--stills');
if (out) {
  mkdirSync(out, { recursive: true });
  const sources: [string, Source][] = [
    ['bars100', { kind: 'signal', name: 'colour bars 100/0/100/0', rgb: colourBars(100) }],
    ['bars75', { kind: 'signal', name: 'colour bars 100/0/75/0', rgb: colourBars(75) }],
    ['testcard', { kind: 'signal', name: 'test card', rgb: testCard() }],
  ];
  const exr = opt('--exr');
  if (exr) {
    const b = readFileSync(exr);
    const img = await readExr(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), exr);
    sources.push(['capture', { kind: 'linear', img }]);
  }
  const ev = Number(opt('--ev') ?? 0);
  for (const [name, src] of sources) for (const path of ['studio', 'home'] as Path[]) {
    const set = defaults(spec, path); set.exposureEV = ev;
    const t = Date.now();
    const r = await render(src, set, spec);
    writeFileSync(`${out}/${name}_${path}_after.png`, png(toRgb8(r.after)));
    if (path === 'studio') writeFileSync(`${out}/${name}_before.png`, png(toRgb8(r.before)));
    writeFileSync(`${out}/${name}_${path}_runlog.json`, JSON.stringify(r.log, null, 1));
    console.log(`wrote ${name} ${path} (${((Date.now() - t) / 1000).toFixed(1)} s)`);
  }
}
process.exit(fails ? 1 : 0);
