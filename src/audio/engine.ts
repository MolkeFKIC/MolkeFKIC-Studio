// AUDIO tab engine: runs a sound clip through the 1985-95 television sound chain, stage by stage in signal order
// (docs/audio/research-tv-sound-chain-1985-1995.md). Pure and deterministic: the same clip and look give the same
// samples on every run and every machine (no clock, no Math.random). Works at 48 kHz inside; any file rate in.
//
// Levels: 1.0 = digital full scale. Line-up (PPM 4, 0 dBu) = -18 dBFS; permitted maximum (PPM 6, +8 dBu) = -10 dBFS,
// both as the peak of a sine (SA rows).
import { aspec, AudioLook, isMono } from './look';
import { Biquad, butter, runAll, highPass, lowPass, Shelf1, Noise, rms, resample, dbToGain, cornerFor } from './dsp';
import type { Clip } from './wav';

export const RATE = 48000;
const S = aspec;

/** The permitted-maximum sine: its peak and its rms. Noise and buzz levels are set against this rms. */
export function pml() { const peak = dbToGain(S.num('SA.pml_dbfs')); return { peak, rms: peak / Math.SQRT2 }; }

export interface StageNote { stage: string; text: string }
export interface Result { clip: Clip; notes: StageNote[]; mono: boolean; limiterMaxDb: number }

/** Scale `n` so its rms is `target`, then add it into `x`. */
function addAt(x: Float64Array, n: Float64Array, target: number) {
  const r = rms(n); if (r <= 0) return;
  const k = target / r; for (let i = 0; i < x.length; i++) x[i] += n[i] * k;
}

// ---------- SB / SF: a tape machine ----------
/** Kaiser window (beta 7) over the 32-tap interpolator (t in -16..16) */
const I0 = (x: number) => { let s = 1, t = 1; for (let k = 1; k < 25; k++) { t *= (x / (2 * k)) ** 2; s += t; } return s; };
const I0B = I0(7);
const winTap = (t: number) => { const r = t / 16; return r <= -1 || r >= 1 ? 0 : I0(7 * Math.sqrt(1 - r * r)) / I0B; };
export const PHASES = 512;
/** sinc x window for taps j = -15..16 at fractions 0..1 in 1/512 steps (rows interpolated in between) */
export const TAPS = (() => { const t = new Float64Array((PHASES + 1) * 32);
  for (let p = 0; p <= PHASES; p++) for (let j = -15; j <= 16; j++) { const x = j - p / PHASES; t[p * 32 + j + 15] = (x === 0 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x)) * winTap(x); }
  return t; })();
interface Tape { lowHz: number; highHz: number; highOrder: number; noiseDb: number; flutterPct: number; satDb: number | null }
/** One pass through a tape machine: record saturation, wow and flutter (a moving read point), the band limits, hiss. */
function tapePass(chs: Float64Array[], t: Tape, noise: Noise): void {
  const n = chs[0].length, P = pml();
  // wow and flutter: speed deviation = wow sine + capstan flutter sine (same for every channel), as an rms of t.flutterPct
  const tc = { wowHz: S.v('SF.tape_character', 'wow_hz'), flHz: S.v('SF.tape_character', 'flutter_hz'), share: S.v('SF.tape_character', 'wow_share') };
  const dev = t.flutterPct / 100, aw = dev * Math.sqrt(2 * tc.share), af = dev * Math.sqrt(2 * (1 - tc.share));
  const pw = noise.uniform() * 2 * Math.PI, pf = noise.uniform() * 2 * Math.PI;
  // the read point lags by D0 plus the integrated speed error (in samples)
  const dw = aw / (2 * Math.PI * tc.wowHz) * RATE, df = af / (2 * Math.PI * tc.flHz) * RATE, D0 = Math.ceil(dw + df) + 2;
  for (const x of chs) {
    if (t.satDb !== null) { const A = P.peak * dbToGain(t.satDb); for (let i = 0; i < n; i++) x[i] = A * Math.tanh(x[i] / A); }
    if (t.flutterPct > 0) {
      const src = x.slice();
      for (let i = 0; i < n; i++) {
        const s = i / RATE;
        const p = i - D0 - dw * Math.cos(2 * Math.PI * tc.wowHz * s + pw) - df * Math.cos(2 * Math.PI * tc.flHz * s + pf);
        const k = Math.floor(p), f = p - k;
        // windowed-sinc interpolation (32 taps): flat to 20 kHz whatever the fraction, so the wobble never dulls the treble
        const fp = f * PHASES, p0 = Math.floor(fp), u = fp - p0, r0 = p0 * 32, r1 = Math.min(PHASES, p0 + 1) * 32;
        let acc = 0;
        if (k >= 15 && k + 16 < n) for (let j = 0; j < 32; j++) acc += src[k - 15 + j] * (TAPS[r0 + j] + u * (TAPS[r1 + j] - TAPS[r0 + j]));
        else for (let j = 0; j < 32; j++) acc += src[Math.min(n - 1, Math.max(0, k - 15 + j))] * (TAPS[r0 + j] + u * (TAPS[r1 + j] - TAPS[r0 + j]));
        x[i] = acc;
      }
      // undo the fixed lag so the sound stays in sync with the picture
      x.copyWithin(0, D0); x.fill(0, n - D0);
    }
    const band = () => [...butter('high', RATE, t.lowHz, 2), ...butter('low', RATE, t.highHz, t.highOrder)];
    runAll(band(), x);
    const h = noise.fill(n); runAll(band(), h);
    addAt(x, h, P.rms * dbToGain(-t.noiseDb));
  }
}

// ---------- SC + SE: FM mono sound, off air ----------
function fmPath(x: Float64Array, look: AudioLook, noise: Noise, notes: StageNote[]): number {
  const P = pml(), n = x.length;
  const zHz = 1 / (2 * Math.PI * S.num('SC.pre_emphasis') * 1e-6), pHz = S.v('SC.lowpass_order', 'pre_emphasis_pole_khz') * 1000;
  const cut = S.num('SC.max_audio') * 1000, order = S.num('SC.lowpass_order');
  new Shelf1(RATE, zHz, pHz).run(x);                      // 50 µs pre-emphasis
  const full = P.peak * dbToGain(S.num('SC.full_deviation_db')); // ±50 kHz
  let maxRed = 0;
  if (look.limiter) {                                       // programme limiter, after pre-emphasis
    const att = Math.exp(-1 / (S.v('SC.limiter', 'attack_ms') * 1e-3 * RATE)), rel = Math.exp(-1 / (S.v('SC.limiter', 'release_ms') * 1e-3 * RATE));
    let env = 0;
    for (let i = 0; i < n; i++) {
      const a = Math.abs(x[i]);
      env = a > env ? att * env + (1 - att) * a : rel * env + (1 - rel) * a;
      const need = Math.max(env, a); // never let a peak through the attack
      const g = need > full ? full / need : 1;
      if (g < 1) maxRed = Math.max(maxRed, -20 * Math.log10(g));
      x[i] *= g;
    }
  }
  for (let i = 0; i < n; i++) x[i] = Math.max(-full, Math.min(full, x[i])); // deviation can't pass ±50 kHz
  runAll(butter('low', RATE, cut, order), x);              // nothing above 15 kHz
  new Shelf1(RATE, pHz, zHz).run(x);                       // receiver de-emphasis (the exact complement)
  // off-air hiss: FM noise rises with frequency (triangular), band-limited, then de-emphasised
  const snr = S.v('SE.reception_snr', look.reception);
  const h = noise.fill(n);
  for (let i = n - 1; i > 0; i--) h[i] -= h[i - 1];
  runAll(butter('low', RATE, cut, order), h); new Shelf1(RATE, pHz, zHz).run(h);
  addAt(x, h, full / Math.SQRT2 * dbToGain(-snr));
  notes.push({ stage: 'SE', text: `off-air hiss ${snr} dB below full deviation (${look.reception})` });
  if (look.buzz) {                                          // intercarrier buzz: the field-blanking pulse, 50 a second
    const f = S.num('SE.buzz_shape'), w = Math.round(S.v('SE.buzz_shape', 'pulse_ms') * 1e-3 * RATE), per = RATE / f;
    const b = new Float64Array(n);
    for (let i = 0; i < n; i++) b[i] = (i % per) < w ? 1 : 0;
    const mean = b.reduce((s, v) => s + v, 0) / n; for (let i = 0; i < n; i++) b[i] -= mean;
    runAll(butter('low', RATE, cut, order), b); new Shelf1(RATE, pHz, zHz).run(b);
    addAt(x, b, P.rms * dbToGain(-S.num('SE.buzz_level')));
    notes.push({ stage: 'SE', text: `intercarrier buzz ${S.num('SE.buzz_level')} dB below permitted maximum (stand-in level)` });
  }
  return maxRed;
}

// ---------- SD: NICAM 728 ----------
/** J.17 pre-emphasis, |G|^2 = (1 + (w/3000)^2) / (75 + (w/3000)^2) up to a fixed gain: a zero at 3000 rad/s and a pole
 *  at 3000 sqrt(75). Built at 48 kHz (the real networks were analogue, either side of the converters), and scaled to
 *  0 dB at the frequency in SD.full_scale (stand-in alignment). `inverse` gives the decoder's complementary curve. */
export function j17(fs: number, inverse: boolean) {
  const k = S.v('SD.j17', 'k'), w0 = S.v('SD.j17', 'w0'), f0 = S.v('SD.full_scale', 'j17_unity_hz');
  const z = w0 / (2 * Math.PI), p = w0 * Math.sqrt(k) / (2 * Math.PI);
  const w = (f0 * 2 * Math.PI / w0) ** 2, g = Math.sqrt((k + w) / (1 + w)) / Math.sqrt(k); // gain that makes f0 = 0 dB
  const sh = inverse ? new Shelf1(fs, p, z) : new Shelf1(fs, z, p);
  return (x: Float64Array) => { sh.run(x); const m = inverse ? 1 / g : g; for (let i = 0; i < x.length; i++) x[i] *= m; };
}
export function nicamChannel(x: Float64Array): Float64Array {
  const fs = S.num('SD.sample_rate') * 1000, cut = S.v('SD.full_scale', 'anti_alias_khz') * 1000;
  const bits = S.num('SD.bits'), coded = S.v('SD.bits', 'coded_bits'), block = S.v('SD.bits', 'block_samples');
  const pre = x.slice(); j17(RATE, false)(pre);
  const y = resample(pre, RATE, fs, cut, 96);              // the encoder's anti-alias filter, 32 kHz sampling
  const fsGain = dbToGain(S.num('SD.full_scale') + S.num('SA.digital_lineup')); // 14-bit full scale against our scale
  const top = 2 ** (bits - 1), maxShift = bits - coded;
  const q = new Int32Array(y.length);
  for (let i = 0; i < y.length; i++) q[i] = Math.max(-top, Math.min(top - 1, Math.round(y[i] / fsGain * top)));
  for (let b0 = 0; b0 < q.length; b0 += block) {             // near-instantaneous companding, block by block
    const b1 = Math.min(q.length, b0 + block);
    let m = 0; for (let i = b0; i < b1; i++) m = Math.max(m, q[i] >= 0 ? q[i] : -q[i] - 1);
    const need = (m ? Math.floor(Math.log2(m)) + 1 : 0) + 1;  // bits incl. sign
    const s = Math.max(0, Math.min(maxShift, need - coded));
    for (let i = b0; i < b1; i++) {
      const kept = q[i] >> s;                                 // drop s low bits (keep sign + top 10)
      y[i] = (s ? kept * 2 ** s + 2 ** (s - 1) : kept) / top * fsGain; // decoder puts the value mid-step
    }
  }
  const back = resample(y, fs, RATE, cut, 96);
  const out = new Float64Array(x.length); out.set(back.subarray(0, Math.min(back.length, x.length)));
  j17(RATE, true)(out);
  return out;
}

// ---------- SF: VHS Hi-Fi ----------
function hifi(chs: Float64Array[], noise: Noise) {
  const P = pml(), n = chs[0].length;
  const ratio = S.v('SF.hifi_extras', 'compander_ratio'), tau = S.v('SF.hifi_extras', 'compander_ms') * 1e-3 * RATE, a = Math.exp(-1 / tau);
  const range = S.v('SF.hifi', 'range_db'), top = S.v('SF.tape_character', 'saturation_db');
  // after expansion the idle noise is (pml + top - range) dB; before expansion it is half that distance from pml
  const outNoiseDb = range - top, preNoiseDb = outNoiseDb / ratio;
  // rms detector: two smoothing stages (less ripple on low notes)
  const env = (x: Float64Array) => { const e = new Float64Array(x.length); let v = 0, u = 0; for (let i = 0; i < x.length; i++) { v = a * v + (1 - a) * x[i] * x[i]; u = a * u + (1 - a) * v; e[i] = Math.sqrt(u); } return e; };
  const floor = P.rms * 1e-6;
  for (const x of chs) {                                    // compress 2:1 in dB around permitted maximum
    const e = env(x);
    for (let i = 0; i < n; i++) x[i] *= Math.pow(Math.max(e[i], floor) / P.rms, 1 / ratio - 1);
  }
  // the expander doubles any level error made inside the compander, so the channel inside is set to half the spec's
  // -3 dB at its edges (-1.5 dB): end to end, 20 Hz and 20 kHz then come out at -3 dB
  const edge = dbToGain(-1.5);
  const lowIn = cornerFor('high', RATE, 2, S.v('SF.hifi', 'low_hz'), edge), highIn = cornerFor('low', RATE, 2, S.v('SF.hifi', 'high_khz') * 1000, edge);
  tapePass(chs, { lowHz: lowIn, highHz: highIn, highOrder: 2, noiseDb: preNoiseDb,
    flutterPct: S.v('SF.hifi', 'flutter_pct'), satDb: top }, noise);
  for (const x of chs) {                                    // expand 2:1 (the mirror image)
    const e = env(x);
    for (let i = 0; i < n; i++) x[i] *= Math.pow(Math.max(e[i], floor * 1e-3) / P.rms, ratio - 1);
  }
  // head changes: a small click 50 times a second (1500 rpm, two heads)
  const per = RATE / S.num('SF.hifi_switch'), k = new Float64Array(n), d = Math.exp(-1 / (0.0003 * RATE));
  for (let i = 0; i < n; i++) k[i] = Math.pow(d, i % per);
  const mean = k.reduce((s, v) => s + v, 0) / n; for (let i = 0; i < n; i++) k[i] -= mean;
  runAll([highPass(RATE, 20, Math.SQRT1_2)], k);
  for (const x of chs) addAt(x, k, P.rms * dbToGain(-S.v('SF.hifi_extras', 'switch_db')));
}

// ---------- SG: the TV set ----------
function tvSet(chs: Float64Array[], stereo: boolean) {
  const P = pml(), A = P.peak * dbToGain(S.v('SG.tv_speaker', 'clip_db'));
  for (const x of chs) {
    for (let i = 0; i < x.length; i++) x[i] = A * Math.tanh(x[i] / A);    // the set's small amplifier
    const hp: Biquad = highPass(RATE, stereo ? S.v('SG.tv_speaker', 'stereo_hp_hz') : S.v('SG.tv_speaker', 'hp_hz'), S.v('SG.tv_speaker', 'hp_q'));
    runAll([hp, lowPass(RATE, S.v('SG.tv_speaker', 'lp_khz') * 1000, Math.SQRT1_2)], x);
  }
}

/** Run a clip through the chain. Returns 48 kHz; 2 channels unless the source was mono and the path keeps mono. */
export function processAudio(clip: Clip, look: AudioLook): Result {
  const notes: StageNote[] = [];
  const noise = new Noise(look.seed * 2654435761);
  // to 48 kHz, two channels
  let chs = clip.channels.map((c) => (clip.rate === RATE ? Float64Array.from(c) : resample(c, clip.rate, RATE)));
  const srcMono = chs.length === 1;
  if (srcMono) chs = [chs[0], chs[0].slice()];
  if (chs.length > 2) chs = chs.slice(0, 2);
  // SA desk
  const gin = dbToGain(look.inputGainDb); for (const x of chs) for (let i = 0; i < x.length; i++) x[i] *= gin;
  // SB studio tape
  if (look.tape !== 'none') for (let g = 0; g < look.generations; g++) {
    const afm = look.tape === 'afm', row = afm ? 'SB.betacam_afm_band' : 'SB.betacam_linear_band';
    tapePass(chs, { lowHz: S.v(row, 'low_hz'), highHz: S.v(row, 'high_khz') * 1000, highOrder: 4,
      noiseDb: S.v('SB.betacam_noise', afm ? 'afm_db' : 'linear_db'), flutterPct: S.v('SB.betacam_noise', 'flutter_pct'), satDb: null }, noise);
  }
  if (look.tape !== 'none' && look.generations) notes.push({ stage: 'SB', text: `Betacam SP ${look.tape === 'afm' ? 'AFM' : 'linear'} track, ${look.generations} generation(s)` });
  // SC / SD transmission, SE reception
  let limiterMaxDb = 0;
  if (look.transmit === 'fm') {
    const m = new Float64Array(chs[0].length); for (let i = 0; i < m.length; i++) m[i] = 0.5 * (chs[0][i] + chs[1][i]);
    limiterMaxDb = fmPath(m, look, noise, notes);
    chs = [m, m.slice()];
    notes.push({ stage: 'SC', text: `FM mono, 15 kHz, 50 µs; limiter ${look.limiter ? `on (most gain reduction ${limiterMaxDb.toFixed(1)} dB)` : 'off'}` });
  } else if (look.transmit === 'nicam') {
    chs = chs.map(nicamChannel);
    notes.push({ stage: 'SD', text: 'NICAM 728: 32 kHz, 14 bits coded to 10 in 1 ms blocks, J.17' });
  }
  // SF home VCR
  if (look.vcr === 'linear-sp' || look.vcr === 'linear-lp') {
    const lp = look.vcr === 'linear-lp';
    const m = new Float64Array(chs[0].length); for (let i = 0; i < m.length; i++) m[i] = 0.5 * (chs[0][i] + chs[1][i]);
    const top = S.v('SF.tape_character', 'saturation_db');
    const noiseDb = S.v('SF.vhs_linear', 'range_db') - top - (lp ? S.v('SF.vhs_linear_lp', 'extra_noise_db') : 0);
    const one = [m];
    tapePass(one, { lowHz: S.v('SF.vhs_linear', 'low_hz'), highHz: (lp ? S.v('SF.vhs_linear_lp', 'high_khz') : S.v('SF.vhs_linear', 'high_khz')) * 1000,
      highOrder: 2, noiseDb, flutterPct: lp ? S.v('SF.vhs_linear_lp', 'flutter_pct') : S.v('SF.vhs_linear', 'flutter_pct'), satDb: top }, noise);
    chs = [m, m.slice()];
    notes.push({ stage: 'SF', text: `VHS linear ${lp ? 'LP (stand-in figures)' : 'SP'}` });
  } else if (look.vcr === 'hifi') {
    hifi(chs, noise);
    notes.push({ stage: 'SF', text: 'VHS Hi-Fi (compander and head-switch: stand-ins)' });
  }
  const mono = isMono(look) || srcMono; // a mono file stays a mono file
  // SG TV set
  if (look.set === 'tv') { tvSet(chs, !mono); notes.push({ stage: 'SG', text: `${mono ? 'mono' : 'stereo'} TV set loudspeaker (stand-in)` }); }
  const gout = dbToGain(look.outputGainDb); for (const x of chs) for (let i = 0; i < x.length; i++) x[i] *= gout;
  return { clip: { rate: RATE, channels: mono ? [chs[0]] : chs, name: clip.name }, notes, mono, limiterMaxDb };
}
