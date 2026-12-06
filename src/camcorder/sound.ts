// CAMCORDER tab: the camcorder's sound. The picture's sound (or silence, for a still) as the built-in mike heard it,
// then onto the tape format's own sound track, then the copies and the TV, like the picture.
//
//   mike:     the small electret on the body (CAM.mic): its band, its hiss, overload on a sudden loud noise;
//             what it picks up besides the scene: the tape transport and the zoom motor (CAM.motor_noise),
//             handling bumps and wind (CAM.handling)
//   AGC:      automatic level control (CAM.alc): slow to react, and it turns up the hiss and the motors in pauses
//   tape:     the format's track (CAM.sound_track) through the AUDIO tab's own models, read only: VHS / VHS-C linear,
//             S-VHS-C hi-fi, 8 mm AFM (the hi-fi model as a stand-in), DV digital
//   copies:   each copy onto a home VHS is another linear pass; the TV view ends on the TV set's loudspeaker
//
// Pure and deterministic (seeded noise, no clock), so the same settings give the same sound every time.
import { processAudio, RATE } from '../audio/engine';
import { LOOK_DEFAULT, AudioLook } from '../audio/look';
import { Biquad, highPass, lowPass, runAll, Noise, dbToGain } from '../audio/dsp';
import type { Clip } from '../audio/wav';
import { cspec } from './cspec';
import { CamSettings, styleOf } from './models';
export { SOUND_DEFAULT } from './models';
export type { CamSound } from './models';

const v = (row: string, k: string) => cspec.v(row, k);
const track = (c: CamSettings) => (cspec.row('CAM.sound_track').values as unknown as Record<string, string>)[c.format] ?? 'linear';
/** Stereo mikes came with hi-fi, AFM stereo and DV; the first camcorders and the VHS-C family ones were mono. */
export function micIsStereo(c: CamSettings): boolean {
  if (c.sound.mic !== 'auto') return c.sound.mic === 'stereo';
  return ['hi8_89', 'svhsc90', 'hi8_95', 'dv95'].includes(styleOf(c.style).id);
}

/** Add noise shaped by `filters` at `db` relative to full scale (rms), with a per-sample gain envelope. */
function addNoise(x: Float64Array, noise: Noise, filters: Biquad[], db: number, env?: (i: number) => number) {
  const n = noise.fill(x.length); runAll(filters, n);
  let s = 0; for (let i = 0; i < n.length; i++) s += n[i] * n[i];
  const k = dbToGain(db) / Math.max(1e-12, Math.sqrt(s / n.length));
  for (let i = 0; i < x.length; i++) x[i] += n[i] * k * (env ? env(i) : 1);
}

/** The camcorder's sound for `seconds` of clip, from `src` (null = a still: the room is silent). */
export function camcorderSound(src: Clip | null, c: CamSettings, seconds: number): { clip: Clip; notes: string[] } {
  const notes: string[] = [];
  const n = Math.max(1, Math.round(seconds * RATE));
  const noise = new Noise((c.seed * 2246822519) >>> 0);
  const stereo = micIsStereo(c);
  // the scene's sound at 48 kHz (simple linear resample is enough for a built-in mike's band)
  const scene = (ch: number): Float64Array => {
    const o = new Float64Array(n);
    if (!src || !src.channels.length) return o;
    const x = src.channels[Math.min(ch, src.channels.length - 1)], r = src.rate / RATE;
    for (let i = 0; i < n; i++) { const p = i * r, k = Math.floor(p), f = p - k; if (k + 1 < x.length) o[i] = x[k] * (1 - f) + x[k + 1] * f; else if (k < x.length) o[i] = x[k]; }
    return o;
  };
  let chs = stereo ? [scene(0), scene(1)] : (() => { const a = scene(0), b = scene(1); for (let i = 0; i < n; i++) a[i] = 0.5 * (a[i] + b[i]); return [a]; })();
  notes.push(`built-in ${stereo ? 'stereo' : 'mono'} mike`);

  const s = c.sound, st = styleOf(c.style);
  // what the mike picks up on the body: louder on the small palm bodies, quieter on a shoulder camcorder
  const body = st.body === 'palm' ? 3 : st.body === 'shoulder' ? -4 : 0;
  // tape transport: a hum at the drum's turn (25 Hz) with its harmonics, and a little mechanical rustle
  if (s.motors > 0) {
    const drum = v('CAM.motor_noise', 'drum_hz'), lvl = dbToGain(v('CAM.motor_noise', 'transport_db') + body) * s.motors;
    for (const x of chs) {
      const ph = noise.uniform() * 6.283;
      for (let i = 0; i < n; i++) { const t = i / RATE; x[i] += lvl * (0.6 * Math.sin(6.283 * drum * t + ph) + 0.3 * Math.sin(6.283 * 2 * drum * t) + 0.2 * Math.sin(6.283 * 4 * drum * t + ph)); }
      addNoise(x, noise, [highPass(RATE, 1500, 0.7), lowPass(RATE, 4000, 0.7)], v('CAM.motor_noise', 'transport_db') + body - 6 + 20 * Math.log10(s.motors));
    }
    // zoom motor whine while the zoom moves
    if (Math.abs(c.zoomTo - c.zoomFrom) > 0.01 && c.zoomSecs > 0) {
      const f0 = v('CAM.motor_noise', 'zoom_whine_hz'), zl = dbToGain(v('CAM.motor_noise', 'zoom_db') + body) * s.motors;
      const a = Math.round(c.zoomAt * RATE), b = Math.round((c.zoomAt + c.zoomSecs) * RATE), ramp = 0.04 * RATE;
      for (const x of chs) for (let i = Math.max(0, a); i < Math.min(n, b); i++) {
        const g = Math.min(1, (i - a) / ramp, (b - i) / ramp), t = i / RATE, wob = 1 + 0.03 * Math.sin(6.283 * 7 * t);
        x[i] += zl * g * (Math.sin(6.283 * f0 * wob * t) + 0.5 * Math.sin(6.283 * 2 * f0 * wob * t) + 0.25 * Math.sign(Math.sin(6.283 * 3 * f0 * t)));
      }
      notes.push('zoom motor');
    }
  }
  // handling bumps: low thuds at random moments, more with more hand shake
  const rate = v('CAM.handling', 'bumps_per_min') * s.handling * c.shake / 60;
  if (rate > 0) {
    const thud = new Float64Array(n);
    for (let t = -Math.log(noise.uniform()) / rate; t < seconds; t += -Math.log(noise.uniform()) / rate) {
      const i0 = Math.floor(t * RATE), amp = dbToGain(v('CAM.handling', 'bump_db')) * (0.4 + 0.6 * noise.uniform()), f = 40 + 60 * noise.uniform();
      for (let k = 0; k < 0.25 * RATE && i0 + k < n; k++) thud[i0 + k] += amp * Math.exp(-k / (0.04 * RATE)) * Math.sin(6.283 * f * k / RATE) + amp * 0.3 * Math.exp(-k / (0.003 * RATE)) * (noise.uniform() * 2 - 1);
    }
    for (const x of chs) for (let i = 0; i < n; i++) x[i] += thud[i];
    notes.push('handling bumps');
  }
  // wind on an unshielded mike: low, gusty roar (independent per side in stereo)
  if (s.wind > 0) {
    const gust = new Float64Array(n); { const g = noise.fill(Math.ceil(n / 4800) + 2); let a = 0; for (let i = 0; i < n; i++) { const k = i / 4800, j = Math.floor(k), f = k - j; a = g[j] * (1 - f) + g[j + 1] * f; gust[i] = Math.max(0, 0.6 + 0.5 * a); } }
    for (const x of chs) addNoise(x, noise, [lowPass(RATE, v('CAM.handling', 'wind_lp_hz'), 0.9)], v('CAM.handling', 'wind_db') + 20 * Math.log10(s.wind), (i) => gust[i]);
    notes.push('wind');
  }
  // the mike itself: overload on peaks, its band, its hiss
  const over = dbToGain(v('CAM.mic', 'overload_db'));
  for (const x of chs) {
    for (let i = 0; i < n; i++) x[i] = over * Math.tanh(x[i] / over);
    const f: Biquad[] = [highPass(RATE, v('CAM.mic', 'low_hz'), 0.7), lowPass(RATE, v('CAM.mic', 'high_khz') * 1000, 0.7)];
    if (s.windCut) f.push(highPass(RATE, v('CAM.handling', 'wind_cut_hz'), 0.7));
    runAll(f, x);
    addNoise(x, noise, [], v('CAM.mic', 'self_noise_db'));
  }
  // AGC: a slow level follower aiming at the target; it turns quiet passages (and the hiss) right up
  if (s.alc) {
    const target = dbToGain(v('CAM.alc', 'target_db')) / Math.SQRT2, maxG = dbToGain(v('CAM.alc', 'max_gain_db'));
    const att = Math.exp(-1 / (v('CAM.alc', 'attack_ms') * 1e-3 * RATE)), rel = Math.exp(-1 / (v('CAM.alc', 'release_s') * RATE));
    let e = target / maxG;
    const g = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      let p = 0; for (const x of chs) p = Math.max(p, Math.abs(x[i]));
      e = p > e ? att * e + (1 - att) * p : rel * e + (1 - rel) * p;
      g[i] = Math.min(maxG, target / Math.max(e, 1e-9));
    }
    for (const x of chs) for (let i = 0; i < n; i++) x[i] *= g[i];
    notes.push('automatic level control');
  } else { const k = dbToGain(s.levelDb - 10); for (const x of chs) for (let i = 0; i < n; i++) x[i] *= k; }

  // the tape's own sound track, through the AUDIO tab's models (read only)
  const look = (o: Partial<AudioLook>): AudioLook => ({ ...LOOK_DEFAULT, name: 'camcorder', inputGainDb: 0, tape: 'none', generations: 0, transmit: 'line', limiter: false,
    buzz: false, vcr: 'none', set: 'line', outputGainDb: 0, seed: c.seed, ...o });
  let clip: Clip = { rate: RATE, channels: chs };
  const tr = track(c);
  if (tr === 'linear') { clip = processAudio(clip, look({ vcr: c.speed === 'LP' ? 'linear-lp' : 'linear-sp' })).clip; notes.push(`VHS linear track ${c.speed}`); }
  else if (tr === 'hifi' || tr === 'afm') { clip = processAudio(clip, look({ vcr: 'hifi' })).clip; notes.push(tr === 'afm' ? '8 mm AFM (hi-fi model, stand-in)' : 'VHS hi-fi track'); }
  else notes.push('DV digital sound');
  if (!stereo && clip.channels.length > 1) clip = { rate: clip.rate, channels: [clip.channels[0]] };
  for (let k = 0; k < c.copies; k++) { clip = processAudio(clip, look({ vcr: 'linear-sp', seed: c.seed + k + 1 })).clip; notes.push(`copy ${k + 1} onto home VHS (linear)`); }
  if (c.view === 'tv') { clip = processAudio(clip, look({ set: 'tv' })).clip; notes.push('home TV loudspeaker'); }
  return { clip, notes };
}
