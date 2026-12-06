// RADIO: the 1982-98 radio sound chain, in signal order: the playout source (cart, vinyl, cassette, CD), the
// station's broadcast processor (Optimod-style multiband compressor and clipper), the transmitter (FM stereo or AM
// medium wave), reception, and the listening set (transistor portable, clock radio, car radio, pub jukebox, hi-fi or
// line). Every number comes from docs/music-spec.json (RA.* rows); the stand-ins there say so. Deterministic.
import { Noise, butter, runAll, highPass, Shelf1, dbToGain, Biquad, cornerFor, rms } from './dsp';
import { mspec } from './music/spec';
import { compress, peq, shelf } from './music/fx';
import { TAPS, PHASES } from './engine';

const SR = 48000;
export type Playout = 'none' | 'cart' | 'cart-worn' | 'vinyl' | 'cassette' | 'cd';
export type Processing = 'none' | 'light' | 'heavy';
export type Band = 'line' | 'fm' | 'fm-mono' | 'am';
export type Listener = 'line' | 'transistor' | 'car' | 'clock' | 'jukebox' | 'hifi';
export type Signal = 'strong' | 'fringe' | 'night';
export interface RadioLook { playout: Playout; processing: Processing; band: Band; signal: Signal; listener: Listener; seed: number }
export const RADIO_PRESETS: { name: string; look: RadioLook }[] = [
  { name: 'Studio (no chain)', look: { playout: 'none', processing: 'none', band: 'line', signal: 'strong', listener: 'line', seed: 1 } },
  { name: 'FM station on a hi-fi', look: { playout: 'cart', processing: 'heavy', band: 'fm', signal: 'strong', listener: 'hifi', seed: 1 } },
  { name: 'FM on a transistor portable', look: { playout: 'cart', processing: 'heavy', band: 'fm', signal: 'strong', listener: 'transistor', seed: 1 } },
  { name: 'Medium wave pirate at night', look: { playout: 'vinyl', processing: 'heavy', band: 'am', signal: 'night', listener: 'transistor', seed: 1 } },
  { name: 'Medium wave on a car radio', look: { playout: 'cart', processing: 'heavy', band: 'am', signal: 'strong', listener: 'car', seed: 1 } },
  { name: 'Clock radio, FM mono, fringe', look: { playout: 'cd', processing: 'heavy', band: 'fm-mono', signal: 'fringe', listener: 'clock', seed: 1 } },
  { name: 'Local station, worn carts', look: { playout: 'cart-worn', processing: 'light', band: 'fm', signal: 'strong', listener: 'car', seed: 1 } },
  { name: 'Pub jukebox', look: { playout: 'cd', processing: 'none', band: 'line', signal: 'strong', listener: 'jukebox', seed: 1 } },
  { name: 'Cassette tape (home copy)', look: { playout: 'cassette', processing: 'none', band: 'line', signal: 'strong', listener: 'hifi', seed: 1 } },
];
export const PLAYOUT_NAMES: Record<Playout, string> = { none: 'None (studio file)', cart: 'Cart machine (1986)', 'cart-worn': 'Cart, worn (NAB minimum)', vinyl: 'Vinyl record', cassette: 'Cassette, Dolby B', cd: 'CD' };
export const LISTENER_NAMES: Record<Listener, string> = { line: 'Line (off-air monitor)', hifi: 'Hi-fi tuner', transistor: 'Transistor portable', clock: 'Clock radio', car: 'Car radio', jukebox: 'Pub jukebox' };

const run = (x: Float64Array, ...f: Biquad[]) => { runAll(f, x); return x; };
const v = (id: string, k: string) => mspec.v(id, k);
/** First-order high-pass (bilinear), so odd-order Butterworths can be built. */
function onePoleHigh(fs: number, f: number): Biquad {
  const K = Math.tan(Math.PI * f / fs), b0 = 1 / (1 + K);
  return new Biquad(b0, -b0, 0, (K - 1) / (K + 1), 0);
}
/** Butterworth high-pass of order 3 (18 dB/octave): one first-order and one Q = 1 section. */
const butterHigh3 = (fs: number, f: number) => [onePoleHigh(fs, f), highPass(fs, f, 1)];

/** Tape playout: wow and flutter, the machine's band edges (set so each edge sits at -window dB, as the spec
 *  sheets state response), hiss at the machine's S/N under the playout reference level. Dolby B lowers the hiss
 *  above its 1.5 kHz corner by up to its 10 dB. */
function tapePlayout(chs: Float64Array[], loHz: number, hiKhz: number, windowDb: number, snrDb: number, flutterPct: number, dolbyB: boolean, n: Noise) {
  const len = chs[0].length, wph = n.uniform() * 6.28, dev = flutterPct / 100;
  const g = dbToGain(-windowDb), lo = cornerFor('high', SR, 2, loHz, g), hi = cornerFor('low', SR, 4, hiKhz * 1000, g);
  const hissG = dbToGain(v('RA.playout_ref', 'ref_dbfs') - snrDb);
  for (const c of chs) {
    // flutter as a 4 Hz delay wobble (the weighted figure is mostly the 4 Hz region)
    const src = c.slice(), d = dev / (2 * Math.PI * 4) * SR, D0 = Math.ceil(d) + 2;
    for (let i = 0; i < len; i++) {
      // the TV tab's 32-tap windowed-sinc reader, so the wobble never dulls the treble
      const p = i - D0 - d * Math.cos(2 * Math.PI * 4 * i / SR + wph), k = Math.floor(p), fp = (p - k) * PHASES, p0 = Math.floor(fp), u = fp - p0, r0 = p0 * 32, r1 = Math.min(PHASES, p0 + 1) * 32;
      let acc = 0; for (let j = 0; j < 32; j++) acc += src[Math.min(len - 1, Math.max(0, k - 15 + j))] * (TAPS[r0 + j] + u * (TAPS[r1 + j] - TAPS[r0 + j]));
      c[i] = acc;
    }
    c.copyWithin(0, D0); c.fill(0, len - D0);
    runAll([...butter('high', SR, lo, 2), ...butter('low', SR, hi, 4)], c);
    const h = new Float64Array(len); for (let i = 0; i < len; i++) h[i] = n.gauss();
    if (dolbyB) {
      const top = h.slice(); runAll(butter('high', SR, v('RA.dolby_b', 'hp_khz') * 1000, 2), top);
      const cut = 1 - dbToGain(-v('RA.dolby_b', 'max_nr_db'));
      for (let i = 0; i < len; i++) h[i] -= top[i] * cut;
    }
    const k = hissG / (rms(h) || 1); for (let i = 0; i < len; i++) c[i] += h[i] * k;
  }
}

/** Split into bands that add back exactly to the input (each band = what is left under the next crossover). */
function bandSplit(x: Float64Array, crossovers: number[]): Float64Array[] {
  const out: Float64Array[] = []; let rest = x.slice();
  for (const fc of crossovers) {
    const low = rest.slice(); runAll(butter('low', SR, fc, 4), low);
    for (let i = 0; i < rest.length; i++) rest[i] -= low[i];
    out.push(low);
  }
  out.push(rest); return out;
}
const geo = (a: number[]) => a.slice(1).map((f, i) => Math.sqrt(f * a[i]));

/** The station's processor.
 *  light = an Optimod-FM 8100A on its own: two bands split at 200 Hz, 10 dB of gain reduction for pop.
 *  heavy = with the XT2 six-band limiter in front (bands at 150 Hz-6.2 kHz, density held to 5 dB) and 15 dB of master
 *  gain reduction: the dense, loud commercial sound. The dB targets are the manuals'; they are met at a -6 dBFS
 *  programme peak. Attack, release and clip drive are stand-ins (RA.processor_timing). */
function processor(chs: Float64Array[], how: Processing, preHz: number, am: boolean) {
  if (how === 'none') return;
  const heavy = how === 'heavy', len = chs[0].length, T = 'RA.processor_timing';
  const att = v(T, 'attack_ms'), rel = v(T, heavy ? 'release_heavy_ms' : 'release_light_ms'), ref = -6;
  // the six-band density stage (XT2 for FM, the 9100A's own six bands for AM)
  if (heavy) {
    const centres = [...mspec.arr('RA.processor_xt2', 'bands_hz'), ...mspec.arr('RA.processor_xt2', 'bands_khz').map((k) => k * 1000)];
    const per = chs.map((c) => bandSplit(c, geo(centres)));
    const dens = v('RA.processor_xt2', 'density_max_db'), ratio = 3, thr = ref - 10 - dens / (1 - 1 / ratio);
    for (let b = 0; b < centres.length; b++) compress(per.map((p) => p[b]), thr, ratio, att, rel, dens);
    for (let c = 0; c < chs.length; c++) for (let i = 0; i < len; i++) { let s = 0; for (const band of per[c]) s += band[i]; chs[c][i] = s; }
  }
  // the master: bass and the rest (8100A)
  const target = v('RA.processor_fm', heavy ? 'gr_max_db' : 'gr_min_db'), ratio = heavy ? 8 : 4, thr = ref - target / (1 - 1 / ratio);
  const per = chs.map((c) => bandSplit(c, [v('RA.processor_fm', 'bass_crossover_hz')]));
  for (let b = 0; b < 2; b++) compress(per.map((p) => p[b]), thr, ratio, att, rel * (b === 0 ? 1.6 : 1), target);
  for (let c = 0; c < chs.length; c++) for (let i = 0; i < len; i++) chs[c][i] = per[c][0][i] + per[c][1][i];
  // AM: the 9100A's bass and treble boosts for receivers that are only flat to about 2 kHz
  if (am) for (const c of chs) runAll([shelf(SR, (v('RA.processor_am', 'bass_lo_hz') + v('RA.processor_am', 'bass_hi_hz')) / 2, v('RA.processor_am', 'bass_boost_max_db') / 2, false),
    shelf(SR, v(T, 'am_hf_from_khz') * 1000, heavy ? v(T, 'am_hf_boost_db') : v(T, 'am_hf_boost_db') / 2, true)], c);
  // the clipper: on the pre-emphasised signal for FM (so the treble can't over-deviate), then emphasis undone
  const ceil = dbToGain(v(T, 'ceiling_dbfs')), drive = dbToGain(heavy ? v(T, 'clip_drive_db') : 0);
  for (const x of chs) {
    if (preHz) new Shelf1(SR, preHz, Infinity).run(x);
    for (let i = 0; i < len; i++) x[i] = Math.max(-ceil, Math.min(ceil, x[i] * drive));
    if (preHz) new Shelf1(SR, Infinity, preHz).run(x);
  }
}

/** Hiss shaped like FM noise after de-emphasis (rising with frequency, then cut by the de-emphasis), at a level
 *  `snrDb` under the processor ceiling. */
function fmHiss(len: number, snrDb: number, preHz: number, n: Noise): Float64Array {
  const h = new Float64Array(len); for (let i = 0; i < len; i++) h[i] = n.gauss();
  for (let i = len - 1; i > 0; i--) h[i] -= h[i - 1];
  runAll(butter('low', SR, v('RA.fm', 'audio_khz') * 1000, 4), h); new Shelf1(SR, Infinity, preHz).run(h);
  const k = dbToGain(v('RA.processor_timing', 'ceiling_dbfs') - snrDb) / (rms(h) || 1);
  for (let i = 0; i < len; i++) h[i] *= k;
  return h;
}

export function processRadio(chsIn: Float64Array[], look: RadioLook): Float64Array[] {
  const n = new Noise(look.seed * 7919 + 1);
  let chs = chsIn.map((c) => c.slice());
  if (chs.length === 1) chs = [chs[0], chs[0].slice()];
  const len = chs[0].length;
  // ---- playout ----
  if (look.playout === 'cart') tapePlayout(chs, v('RA.cart', 'low_hz'), v('RA.cart', 'high_khz'), v('RA.cart', 'window_db'), v('RA.cart', 'snr_db'), v('RA.cart', 'flutter_pct'), false, n);
  else if (look.playout === 'cart-worn') tapePlayout(chs, v('RA.cart_nab', 'low_hz'), v('RA.cart_nab', 'high_khz'), v('RA.cart_nab', 'window_db'), v('RA.cart_nab', 'snr_db'), v('RA.cart_nab', 'flutter_pct'), false, n);
  else if (look.playout === 'cassette') tapePlayout(chs, v('RA.cassette', 'low_hz'), v('RA.cassette', 'high_khz'), v('RA.cassette', 'window_db'), v('RA.cassette', 'snr_db'), v('RA.cassette', 'flutter_pct'), true, n);
  else if (look.playout === 'vinyl') {
    const hiss = dbToGain(v('RA.vinyl', 'surface_dbfs')), pClick = v('RA.vinyl', 'clicks_per_s') / SR;
    for (const c of chs) { runAll([onePoleHigh(SR, v('RA.vinyl', 'rumble_hz')), highPass(SR, v('RA.vinyl', 'rumble_hz'), 1)], c); for (let i = 0; i < len; i++) { c[i] += n.gauss() * hiss; if (n.uniform() < pClick) c[i] += (n.uniform() - 0.5) * 0.15; } }
  }
  // ---- processor and transmitter ----
  const fmPre = 1 / (2 * Math.PI * v('RA.fm', 'pre_emphasis_us') * 1e-6);
  if (look.band === 'fm' || look.band === 'fm-mono') {
    processor(chs, look.processing, fmPre, false);
    for (const c of chs) runAll([...butter('low', SR, v('RA.processor_fm', 'lpf_khz') * 1000, 4), ...butterHigh3(SR, v('RA.processor_fm', 'hpf_hz'))], c);
    if (look.band === 'fm-mono') { const m = new Float64Array(len); for (let i = 0; i < len; i++) m[i] = 0.5 * (chs[0][i] + chs[1][i]); chs = [m, m.slice()]; }
    // reception: a stereo listener hears up to 22 dB more hiss on a weak signal; a mono set on a stereo broadcast 4 dB more
    const weak = look.signal !== 'strong', S = 'RA.fm_snr';
    const snr = look.band === 'fm' ? (weak ? v(S, 'fringe_db') - v('RA.fm', 'stereo_penalty_db') : v(S, 'strong_db'))
      : (weak ? v(S, 'fringe_db') : v(S, 'strong_db')) - v('RA.fm', 'mono_penalty_db');
    for (const c of chs) { const h = fmHiss(len, snr, fmPre, n); for (let i = 0; i < len; i++) c[i] += h[i]; }
  } else if (look.band === 'am') {
    processor(chs, look.processing, 0, true);
    const m = new Float64Array(len); for (let i = 0; i < len; i++) m[i] = 0.5 * (chs[0][i] + chs[1][i]);
    runAll([...butter('high', SR, v('RA.am_reception', 'low_hz'), 2), ...butter('low', SR, v('RA.am', 'audio_khz') * 1000, 6)], m);
    // reception: noise, the 9 kHz whistle from the next channel on a weak signal, slow fading at night
    const R = 'RA.am_reception';
    const snr = look.signal === 'strong' ? v(R, 'snr_strong_db') : look.signal === 'fringe' ? v(R, 'snr_fringe_db') : v(R, 'snr_night_db');
    const nz = dbToGain(v('RA.processor_timing', 'ceiling_dbfs') - snr), wh = nz * dbToGain(-v(R, 'whistle_below_hiss_db')) * Math.SQRT2;
    const fadePh = n.uniform() * 6.28, fHz = v(R, 'fade_hz'), sp = v('RA.am', 'spacing_khz') * 1000;
    for (let i = 0; i < len; i++) {
      const t = i / SR;
      const fade = look.signal === 'night' ? 0.55 + 0.45 * Math.sin(2 * Math.PI * fHz * t + fadePh) * Math.sin(2 * Math.PI * fHz / 4.2 * t) : 1;
      m[i] = m[i] * fade + n.gauss() * nz * (look.signal === 'night' ? 1.5 - fade : 1) + (look.signal !== 'strong' ? Math.sin(2 * Math.PI * sp * t) * wh : 0);
    }
    // the receiver: the average AM set is only flat to about 2 kHz (taken as within 1 dB there; a 2nd-order roll-off)
    if (look.listener !== 'line') runAll(butter('low', SR, cornerFor('low', SR, 2, mspec.arr('RA.am', 'receiver_flat_khz')[1] * 1000, dbToGain(-1)), 2), m);
    chs = [m, m.slice()];
  } else processor(chs, look.processing, 0, false);
  // ---- the listening set ----
  const L = look.listener;
  const set = (fsHz: number, id: string, high: number) => {
    for (const c of chs) {
      run(c, highPass(SR, fsHz, v(id, 'q')), ...butter('low', SR, high, 2), peq(SR, v(id, 'peak_hz'), 1.5, v(id, 'peak_db')));
      const A = dbToGain(-6); for (let i = 0; i < len; i++) c[i] = A * Math.tanh(c[i] / A);   // a small amplifier running out of headroom
    }
  };
  if (L === 'transistor') set(v('RA.speakers', 'small_fs_hz'), 'RA.set_transistor', v('RA.set_transistor', 'high_khz') * 1000);
  else if (L === 'clock') set(v('RA.speakers', 'mid_fs_hz'), 'RA.set_clock', v('RA.set_clock', 'high_khz') * 1000);
  else if (L === 'car') set(v('RA.speakers', 'oval_fs_hz'), 'RA.set_car', v('RA.set_car', 'high_khz') * 1000);
  else if (L === 'jukebox') {
    const J = 'RA.set_jukebox';
    set(v(J, 'low_hz'), J, v('RA.jukebox', 'mid_high_khz') * 1000);
    for (const c of chs) { const d = Math.round(v(J, 'refl1_ms') * 1e-3 * SR), d2 = Math.round(v(J, 'refl2_ms') * 1e-3 * SR); for (let i = len - 1; i >= d2; i--) c[i] += 0.18 * c[i - d] + 0.1 * c[i - d2]; }
  }
  if (L === 'transistor' || L === 'clock') { const m = new Float64Array(len); for (let i = 0; i < len; i++) m[i] = 0.5 * (chs[0][i] + chs[1][i]); chs = [m, m.slice()]; }
  return chs;
}
