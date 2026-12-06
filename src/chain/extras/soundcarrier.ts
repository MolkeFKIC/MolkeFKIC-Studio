// TV Chain extra: the sound carrier patterning the picture. System I sends FM sound on a carrier 5.9996 MHz above
// the vision carrier (X.sound_carrier), and NICAM stereo at 6.552 MHz (X.nicam_carrier). A set's IF and sound trap
// keep them out of the picture, but not completely: what gets through beats with the vision carrier and shows as a
// fine moving pattern (herringbone when the sound has programme on it). Added to the composite after reception and
// before the set (or the home recorder's tuner), on the processor.
//
// Level: the sound carrier's amplitude relative to the vision carrier's sync tip is 1 / sqrt(vision:sound power
// ratio) (X.vision_sound_ratio: UK 5:1, Ireland 10:1), times the set's rejection of it (X.sound_trap, a stand-in).
// In the composite (0 = blanking, 1 = white, sync tip below blanking), negative modulation puts the sync tip at 100 %
// carrier and white at 20 % (J.modulation), so the sync-tip carrier is (white - sync tip) / 0.8 composite units.
import type { Composite } from '../pal';
import { rng } from '../dsp';
import { xspec } from './xspec';
import type { SpecTable } from '../spec';

export type Country = 'uk' | 'ireland' | 'bt470';
export type Trap = 'good' | 'average' | 'poor';
export interface SoundJob { audio: 'silence' | 'tone'; nicam: boolean; country: Country; trap: Trap }
export const SOUND_DEFAULT: SoundJob = { audio: 'tone', nicam: false, country: 'ireland', trap: 'average' };

/** The beat's amplitude in composite units, for the FM carrier and for NICAM. */
export function soundLevels(c: Composite, j: SoundJob, s: SpecTable) {
  const tip = (1 - c.p.sync) / (1 - s.v('J.modulation', 'white') / 100);   // c.p.sync is negative (sync below blanking)
  const trap = Math.pow(10, xspec.v('X.sound_trap', `${j.trap}_db`) / 20);
  const fm = tip / Math.sqrt(xspec.v('X.vision_sound_ratio', j.country)) * trap;
  const nicam = tip / Math.sqrt(xspec.v('X.nicam_carrier', 'vision_nicam_ratio')) * trap;
  return { fm, nicam: j.nicam ? nicam : 0 };
}

/** Add the sound carrier(s) to every line of the composite, in place. */
export function addSoundCarrier(c: Composite, j: SoundJob, s: SpecTable, rowLine: (row: number) => number): { fmMv: number; nicamMv: number } {
  const p = c.p, n = p.n, lev = soundLevels(c, j, s);
  const fc = xspec.num('X.sound_carrier') * 1e6, fn = xspec.num('X.nicam_carrier') * 1e6;
  const fm = xspec.v('X.sound_fm', 'tone_hz'), dev = xspec.v('X.sound_fm', 'tone_deviation_khz') * 1e3;
  const beta = j.audio === 'tone' ? dev / fm : 0;
  const lineS = p.lineUs * 1e-6;
  const r = rng(9173 + c.frame * 131);
  const half = xspec.v('X.nicam_carrier', 'half_width_khz') * 1e3;
  const box = Math.max(1, Math.round(p.fs / (2 * half)));   // a box filter about the NICAM band's width
  const I = new Float32Array(n + box), Q = new Float32Array(n + box);
  for (let row = 0; row < c.lines.length; row++) {
    const line = c.lines[row], T0 = rowLine(row) * lineS + p.t0;
    if (lev.nicam) {
      for (let i = 0; i < n + box; i++) { I[i] = r.gauss(); Q[i] = r.gauss(); }
    }
    let si = 0, sq = 0;
    if (lev.nicam) for (let k = 0; k < box; k++) { si += I[k]; sq += Q[k]; }
    const norm = Math.sqrt(box);
    for (let i = 0; i < n; i++) {
      const t = T0 + i / p.fs;
      let v = lev.fm * Math.cos(2 * Math.PI * fc * t + beta * Math.sin(2 * Math.PI * fm * t));
      if (lev.nicam) {
        const ph = 2 * Math.PI * fn * t;
        v += lev.nicam * (si * Math.cos(ph) - sq * Math.sin(ph)) / norm / Math.SQRT2;
        si += I[i + box] - I[i]; sq += Q[i + box] - Q[i];
      }
      line[i] += v;
    }
  }
  const mv = 700;
  return { fmMv: lev.fm * mv, nicamMv: lev.nicam * mv };
}
