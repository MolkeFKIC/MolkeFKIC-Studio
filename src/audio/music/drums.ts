// MUSIC: drum machines. Newly built models of the two ways 1980s machines made drums:
//  - analogue circuits (the TR-808 / TR-909 kind): decaying resonators, pitch sweeps, square-wave metal, noise
//  - sampled drums at low bit depths and rates (the LinnDrum / DMX / SP-1200 kind): a drum sound is made here, then
//    put through that machine's converter (bits, rate, companding) with `crushTo`.
// No samples are copied: every sound is synthesised from scratch. Numbers about the real machines: docs/music-spec.json.
import { Noise, butter, runAll } from '../dsp';
import { SR } from './synth';
import { crushTo } from './fx';

export type DrumKit = 'analog808' | 'analog909' | 'linn' | 'sp1200' | 'acoustic';
export type DrumName = 'kick' | 'snare' | 'clap' | 'rim' | 'chh' | 'ohh' | 'crash' | 'ride' | 'tomL' | 'tomM' | 'tomH' | 'cowbell' | 'tamb' | 'shaker' | 'conga' | 'timpani';
export const DRUM_NAMES: DrumName[] = ['kick', 'snare', 'clap', 'rim', 'chh', 'ohh', 'crash', 'ride', 'tomL', 'tomM', 'tomH', 'cowbell', 'tamb', 'shaker', 'conga', 'timpani'];

const sec = (s: number) => new Float64Array(Math.ceil(s * SR));
const decay = (t: number, tau: number) => Math.exp(-t / tau);
function bandNoise(n: Noise, len: number, lo: number, hi: number, order = 2) {
  const x = n.fill(len); runAll([...butter('high', SR, lo, order), ...butter('low', SR, hi, order)], x); return x;
}
function resonator(len: number, hz: number, tau: number, sweep = 0, sweepTau = 0.02, phase = 0) {
  const x = new Float64Array(len); let ph = phase;
  for (let i = 0; i < len; i++) { const t = i / SR, f = hz * (1 + sweep * Math.exp(-t / sweepTau)); ph += f / SR; x[i] = Math.sin(2 * Math.PI * ph) * decay(t, tau); }
  return x;
}
/** Six detuned square waves through band-pass filters: the 808/909 'metal' for hats and cymbals.
 *  `freqs` come from the spec (music-spec.json, row DR.808_metal). */
export function metal(len: number, freqs: number[], lo: number, hi: number): Float64Array {
  const x = new Float64Array(len), ph = freqs.map(() => 0);
  for (let i = 0; i < len; i++) { let s = 0; for (let k = 0; k < freqs.length; k++) { ph[k] += freqs[k] / SR; if (ph[k] >= 1) ph[k] -= 1; s += ph[k] < 0.5 ? 1 : -1; } x[i] = s / freqs.length; }
  runAll([...butter('high', SR, lo, 4), ...butter('low', SR, hi, 2)], x);
  return x;
}
function envelope(x: Float64Array, f: (t: number) => number) { for (let i = 0; i < x.length; i++) x[i] *= f(i / SR); return x; }
function mix(...parts: [Float64Array, number][]) { const len = Math.max(...parts.map(([p]) => p.length)), o = new Float64Array(len); for (const [p, g] of parts) for (let i = 0; i < p.length; i++) o[i] += p[i] * g; return o; }
const clip = (x: Float64Array, d = 1.5) => { for (let i = 0; i < x.length; i++) x[i] = Math.tanh(x[i] * d) / Math.tanh(d); return x; };

export interface DrumSpec {
  metal808: number[]; cowbell808: [number, number]; cymbal808: [number, number]; bits909: number;
  kick808: { centreHz: number; attackMs: number; sighFromHz: number; sighToHz: number; sighMs: number };
}
/** The 808 bass drum (DR.808_kick): a bridged-T ring whose pitch jumps more than an octave for the first few ms of
 *  the attack, then 'sighs' down from about 58 to 48 Hz over 300 ms. Tuned so the ring centre is the spec's 49.5 Hz. */
function kick808(k: DrumSpec['kick808'], tn: number, decayK: number): Float64Array {
  const len = Math.ceil(SR * 1.6 * decayK), x = new Float64Array(len), tau = 0.45 * decayK;
  const s = k.sighMs / 1000 / 3;                     // the sigh is mostly done after sighMs
  let ph = 0;
  for (let i = 0; i < len; i++) {
    const t = i / SR;
    const jump = t < k.attackMs / 1000 ? 1 : Math.exp(-(t - k.attackMs / 1000) / 0.001);   // > an octave for attackMs, then gone
    const f = (k.sighToHz + (k.sighFromHz - k.sighToHz) * Math.exp(-t / s)) * (1 + 1.1 * jump) * tn;
    ph += f / SR; x[i] = Math.sin(2 * Math.PI * ph) * decay(t, tau);
  }
  return x;
}

/** One hit. `tone` -1..1 tunes it (like the machines' TUNE/TONE knobs), `decayK` scales the decay. */
export function drumHit(kit: DrumKit, name: DrumName, vel: number, spec: DrumSpec, seed: number, tone = 0, decayK = 1): Float64Array {
  const n = new Noise(seed), tn = Math.pow(2, tone * 0.5);
  let x: Float64Array;
  const analog = kit === 'analog808' || kit === 'analog909';
  switch (name) {
    case 'kick':
      if (kit === 'analog808') x = clip(kick808(spec.kick808, tn, decayK), 1.1);
      else if (kit === 'analog909') { x = mix([resonator(SR * 0.6 * decayK, 52 * tn, 0.18 * decayK, 2.2, 0.012), 1], [envelope(bandNoise(n, SR * 0.02, 1000, 8000), (t) => decay(t, 0.003)), 0.5]); clip(x, 2); }
      else x = mix([resonator(SR * 0.45 * decayK, 58 * tn, 0.12 * decayK, 1.6, 0.01), 1], [envelope(bandNoise(n, SR * 0.03, 1500, 9000), (t) => decay(t, 0.004)), 0.6]);
      break;
    case 'snare':
      if (kit === 'analog808') x = mix([resonator(SR * 0.3, 238 * tn, 0.05), 0.6], [resonator(SR * 0.3, 476 * tn, 0.03), 0.3], [envelope(bandNoise(n, SR * 0.3, 1800, 9000), (t) => decay(t, 0.06 * decayK)), 0.7]);
      else if (kit === 'analog909') x = mix([resonator(SR * 0.35, 180 * tn, 0.05, 0.4, 0.01), 0.7], [resonator(SR * 0.35, 330 * tn, 0.04), 0.35], [envelope(bandNoise(n, SR * 0.35, 1200, 12000), (t) => decay(t, 0.09 * decayK)), 0.8]);
      else x = mix([resonator(SR * 0.4, 190 * tn, 0.06, 0.3, 0.01), 0.6], [envelope(bandNoise(n, SR * 0.4, 400, 10000), (t) => decay(t, 0.12 * decayK)), 0.9]);
      clip(x, 1.4); break;
    case 'clap': {
      x = sec(0.5); const b = bandNoise(n, x.length, 800, 3000, 2);
      const starts = [0, 0.011, 0.023, 0.034];
      for (let i = 0; i < x.length; i++) { const t = i / SR; let e = 0; for (const s of starts.slice(0, 3)) if (t >= s) e = Math.max(e, decay(t - s, 0.006)); if (t >= starts[3]) e = Math.max(e, decay(t - starts[3], 0.09 * decayK) * 0.8); x[i] = b[i] * e; }
      break;
    }
    case 'rim': x = mix([resonator(SR * 0.08, 1700 * tn, 0.008), 0.6], [resonator(SR * 0.08, 520 * tn, 0.01), 0.5]); break;
    case 'chh': case 'ohh': {
      const len = Math.ceil(SR * (name === 'chh' ? 0.12 : 0.6) * decayK);
      const src = analog ? metal(len, spec.metal808.map((f) => f * tn), spec.cymbal808[1], 16000) : bandNoise(n, len, 6000, 15000);
      if (!analog) { const m = metal(len, spec.metal808.map((f) => f * 1.37 * tn), 6000, 16000); for (let i = 0; i < len; i++) src[i] = 0.6 * src[i] + 0.6 * m[i]; }
      x = envelope(src, (t) => decay(t, (name === 'chh' ? 0.018 : 0.17) * decayK));
      if (kit === 'analog909') crushTo(x, spec.bits909, SR / 2, false);  // the 909's hats were 6-bit samples (DR.909_cymbal_bits)
      break;
    }
    case 'crash': case 'ride': {
      const len = Math.ceil(SR * (name === 'crash' ? 2.2 : 1.6) * decayK);
      // the 808 cymbal: its metal through two band-passes (DR.808_cymbal); other kits brighter
      const [b1, b2] = spec.cymbal808;
      const m = kit === 'analog808'
        ? mix([metal(len, spec.metal808.map((f) => f * tn), b1 * 0.7, b1 * 1.4), 0.6], [metal(len, spec.metal808.map((f) => f * tn), b2 * 0.7, b2 * 1.4), 0.8])
        : metal(len, spec.metal808.map((f) => f * (name === 'ride' ? 1.9 : 1.1) * tn), name === 'ride' ? 3000 : 4000, 16000);
      const nn = bandNoise(n, len, 3000, 14000);
      x = new Float64Array(len);
      for (let i = 0; i < len; i++) { const t = i / SR; x[i] = (m[i] * 0.7 + nn[i] * (name === 'crash' ? 0.6 : 0.25)) * decay(t, (name === 'crash' ? 0.6 : 0.4) * decayK); }
      if (name === 'ride') { const bell = resonator(len, 820 * tn, 0.35); for (let i = 0; i < len; i++) x[i] += 0.15 * bell[i]; }
      if (kit === 'analog909') crushTo(x, spec.bits909, SR / 2, false);
      break;
    }
    case 'tomL': case 'tomM': case 'tomH': {
      const f = { tomL: 98, tomM: 140, tomH: 196 }[name] * tn;
      x = mix([resonator(SR * 0.6 * decayK, f, (analog ? 0.2 : 0.28) * decayK, analog ? 0.3 : 0.15, 0.05), 1], [envelope(bandNoise(n, SR * 0.05, 300, 5000), (t) => decay(t, 0.008)), analog ? 0.15 : 0.35]);
      break;
    }
    case 'cowbell': {
      const [a, b] = spec.cowbell808, len = Math.ceil(SR * 0.35 * decayK); x = new Float64Array(len); let p1 = 0, p2 = 0;
      for (let i = 0; i < len; i++) { p1 = (p1 + a * tn / SR) % 1; p2 = (p2 + b * tn / SR) % 1; x[i] = ((p1 < 0.5 ? 1 : -1) + (p2 < 0.5 ? 1 : -1)) * 0.5; }
      runAll([...butter('high', SR, 500, 2), ...butter('low', SR, 3000, 2)], x);
      envelope(x, (t) => 0.6 * decay(t, 0.012) + 0.4 * decay(t, 0.09 * decayK));
      break;
    }
    case 'tamb': { x = envelope(mix([bandNoise(n, SR * 0.3, 5000, 14000), 0.8], [metal(SR * 0.3, [5400, 6800, 7900, 9100].map((f) => f * tn), 5000, 15000), 0.5]), (t) => decay(t, 0.06 * decayK)); break; }
    case 'shaker': { x = envelope(bandNoise(n, SR * 0.15, 4000, 12000), (t) => Math.min(1, t / 0.015) * decay(t, 0.035 * decayK)); break; }
    case 'conga': x = mix([resonator(SR * 0.5, 330 * tn, 0.12 * decayK, 0.15, 0.01), 1], [envelope(bandNoise(n, SR * 0.02, 1000, 6000), (t) => decay(t, 0.003)), 0.2]); break;
    case 'timpani': {
      // a kettle drum: inharmonic modes of a membrane (ratios near 1, 1.5, 2, 2.44) with a slow decay
      const f = 98 * tn, len = Math.ceil(SR * 3 * decayK);
      x = mix([resonator(len, f, 1.1 * decayK), 1], [resonator(len, f * 1.504, 0.7 * decayK), 0.5], [resonator(len, f * 1.742, 0.5 * decayK), 0.3], [resonator(len, f * 2.0, 0.4 * decayK), 0.25],
        [envelope(bandNoise(n, SR * 0.08, 80, 2500), (t) => decay(t, 0.02)), 0.4]);
      break;
    }
  }
  for (let i = 0; i < x!.length; i++) x![i] *= 0.25 + 0.75 * vel;
  return x!;
}

