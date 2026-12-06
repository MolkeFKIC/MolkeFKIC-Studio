// AUDIO tab: test sounds made inside the app (no file needed): line-up tone, a sweep, a tone at any frequency, and
// a "programme" mix (a voice-like buzz with vowels, a chord, a hi-hat and a quiet tail) that shows every stage.
// All deterministic, 48 kHz. Levels against the EBU digital line-up (SA.digital_lineup).
import { aspec } from './look';
import { Noise, dbToGain, butter, runAll } from './dsp';
import type { Clip } from './wav';

const R = 48000;
const fade = (x: Float64Array, ms = 5) => { const r = Math.round(ms * 1e-3 * R); for (let i = 0; i < r && i < x.length; i++) { const g = i / r; x[i] *= g; x[x.length - 1 - i] *= g; } return x; };

/** A sine at `dbAboveLineup` dB relative to line-up (0 = PPM 4). */
export function tone(hz: number, seconds: number, dbAboveLineup = 0): Clip {
  const a = dbToGain(aspec.num('SA.digital_lineup') + dbAboveLineup), n = Math.round(seconds * R), x = new Float64Array(n);
  for (let i = 0; i < n; i++) x[i] = a * Math.sin(2 * Math.PI * hz * i / R);
  return { rate: R, channels: [fade(x)], name: `tone ${hz} Hz` };
}
export const lineupTone = (seconds = 5) => ({ ...tone(1000, seconds, 0), name: 'line-up tone 1 kHz (PPM 4)' });

/** Log sweep 20 Hz to 20 kHz at line-up. */
export function sweep(seconds = 6): Clip {
  const a = dbToGain(aspec.num('SA.digital_lineup')), n = Math.round(seconds * R), x = new Float64Array(n);
  const f0 = 20, f1 = 20000, k = Math.log(f1 / f0);
  for (let i = 0; i < n; i++) { const t = i / R; x[i] = a * Math.sin(2 * Math.PI * f0 * seconds / k * (Math.exp(t / seconds * k) - 1)); }
  return { rate: R, channels: [fade(x)], name: 'sweep 20 Hz - 20 kHz' };
}

/** A stereo programme: voice-like phrases (left of centre), a chord (right), hi-hats and a quiet tail. */
export function programme(seconds = 8, seed = 7): Clip {
  const n = Math.round(seconds * R), L = new Float64Array(n), Rr = new Float64Array(n), noise = new Noise(seed);
  const lu = dbToGain(aspec.num('SA.digital_lineup'));
  // voice: a 120 Hz glottal buzz through two moving formants, in phrases
  const vowels = [[700, 1200], [300, 2300], [500, 900], [400, 2000]];
  let ph = 0;
  for (let i = 0; i < n; i++) {
    const t = i / R, f0 = 120 + 15 * Math.sin(2 * Math.PI * 0.7 * t);
    ph += f0 / R; ph -= Math.floor(ph);
    const g = 2 * ph - 1;                                       // sawtooth source
    const v = vowels[Math.floor(t * 2.5) % vowels.length];
    const phrase = Math.max(0, Math.sin(Math.PI * ((t % 2) / 1.6))) * (t % 2 < 1.6 ? 1 : 0) * (t < seconds - 2 ? 1 : 0);
    const f = Math.sin(2 * Math.PI * v[0] * t) * 0.6 + Math.sin(2 * Math.PI * v[1] * t) * 0.3;
    const voice = g * (0.5 + 0.5 * f) * phrase * lu * 1.6;
    // a chord under it (A minor), swelling
    const chord = (Math.sin(2 * Math.PI * 220 * t) + Math.sin(2 * Math.PI * 261.63 * t) + Math.sin(2 * Math.PI * 329.63 * t)) / 3 * lu * 0.8 * (0.5 + 0.5 * Math.sin(2 * Math.PI * 0.25 * t));
    L[i] = 0.75 * voice + 0.35 * chord; Rr[i] = 0.35 * voice + 0.75 * chord;
  }
  // hi-hats: short bright noise bursts, 4 a second (these show the limiter and the treble loss)
  const hat = noise.fill(n); runAll(butter('high', R, 6000, 4), hat);
  for (let i = 0; i < n; i++) { const t = i / R, k = (t * 4) % 1, env = Math.exp(-k * 30) * (t < seconds - 2 ? 1 : 0); L[i] += hat[i] * env * lu * 2.2; Rr[i] += hat[i] * env * lu * 2.2; }
  // the tail: 2 s of near-silence (a quiet 1 kHz at -40 dB) where hiss, hum and buzz show
  for (let i = Math.round((seconds - 2) * R); i < n; i++) { const s = Math.sin(2 * Math.PI * 1000 * i / R) * lu * dbToGain(-40); L[i] += s; Rr[i] += s; }
  return { rate: R, channels: [fade(L, 20), fade(Rr, 20)], name: 'programme test' };
}
