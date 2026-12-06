// MUSIC: a song (or a jingle) as data, and how it is played into a stereo buffer. A song is tracks of notes or drum
// hits on a beat grid; each track has an instrument, a level, a pan and the period effects. Rendering is offline and
// deterministic: the same song always gives the same file.
import { renderNote, SR, Patch } from './synth';
import { drumHit, DrumKit, DrumName, DrumSpec } from './drums';
import { chorus, reverb, tapeEcho, compress, tape, crushTo, dacGrit, ReverbOpts } from './fx';
import { PATCHES } from './patches';
import { shapePatch, Shape } from './shape';
import { shelf } from './fx';
import { mspec } from './spec';
import { butter, runAll } from '../dsp';

/** The DX7's imperfect output filter at about 16 kHz (MU.dx7_dac lowpass_khz; its order is our choice). */
const dx7Out = () => butter('low', SR, mspec.v('MU.dx7_dac', 'lowpass_khz') * 1000, 2);

export interface Note { t: number; d: number; m: number; v: number }
export interface Hit { t: number; drum: DrumName; v: number; tone?: number }
export type Crush = 'none' | 'linn' | 'dmx' | 'emulator' | 'fairlight' | 'mirage' | 'sp1200' | 's900' | 'mpc60' | 's50' | 's1000';
export interface TrackFx { chorus?: 'off' | 'I' | 'II' | 'I+II'; reverb?: number; echo?: number; crush?: Crush; gated?: boolean }
export interface Track {
  name: string; kind: 'synth' | 'drums';
  patch?: string; kit?: DrumKit;
  notes?: Note[]; hits?: Hit[];
  gainDb: number; pan: number; mute?: boolean; fx: TrackFx; transpose?: number;
  /** MUSIC tab's six sliders (absent = the patch as programmed; the library never sets it) */
  shape?: Shape;
}
export interface Song {
  name: string; bpm: number; beatsPerBar: number; bars: number; swing?: number; humanize?: number;
  tracks: Track[];
  reverb: ReverbOpts;
  master: { tape: boolean; comp: boolean };
  /** where it came from in the library (style id, era) */
  style?: string; year?: number; seed?: number;
}
export interface Rendered { L: Float64Array; R: Float64Array; seconds: number }

export function drumSpec(): DrumSpec {
  return {
    metal808: mspec.arr('DR.808_metal', 'hz'), cowbell808: mspec.arr('DR.808_cowbell', 'hz') as [number, number],
    cymbal808: [mspec.v('DR.808_cymbal', 'low_bp_hz'), mspec.v('DR.808_cymbal', 'high_bp_hz')], bits909: mspec.num('DR.909_cymbal_bits'),
    kick808: { centreHz: mspec.v('DR.808_kick', 'centre_hz'), attackMs: mspec.v('DR.808_kick', 'attack_ms'), sighFromHz: mspec.v('DR.808_kick', 'sigh_from_hz'), sighToHz: mspec.v('DR.808_kick', 'sigh_to_hz'), sighMs: mspec.v('DR.808_kick', 'sigh_ms') },
  };
}
/** Converter settings for each sampled-machine character (bits, rate, companded), from the spec. */
export function crushParams(c: Crush): [number, number, boolean] | null {
  if (c === 'none') return null;
  const id = `SM.${c}`, r = mspec.row(id).values;
  const khz = typeof r.rate_khz === 'number' ? r.rate_khz : mspec.v(`${id}_rate`, 'rate_khz'); // S900: rate is its own stand-in row
  return [mspec.v(id, 'bits'), khz * 1000, !!r.companded];
}

/** Seconds from the start of the song to beat `b` (swing pushes the off-beat 8ths later). */
export function beatTime(s: Song, b: number): number {
  const sw = s.swing ?? 0, whole = Math.floor(b * 2), frac = b * 2 - whole;
  const shifted = whole % 2 === 1 ? whole + sw * 0.33 : whole; // the second 8th of each beat
  return ((shifted + frac) / 2) * 60 / s.bpm;
}

function rng(seed: number) { let s = seed >>> 0 || 1; return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }; }

export function renderSong(s: Song, onProgress?: (k: number) => void): Rendered {
  const seconds = beatTime(s, s.bars * s.beatsPerBar) + 0.05;
  const tail = Math.max(2.5, s.reverb.decayS + 0.5);
  const n = Math.ceil((seconds + tail) * SR);
  const L = new Float64Array(n), R = new Float64Array(n), sendL = new Float64Array(n), sendR = new Float64Array(n);
  const gatedBus = new Float64Array(n);
  const spec = drumSpec();
  const rand = rng(s.seed ?? 1);
  s.tracks.forEach((tr, ti) => {
    onProgress?.(ti / s.tracks.length);
    if (tr.mute) return;
    const buf = new Float64Array(n);
    const hz = s.humanize ?? 0.4;
    if (tr.kind === 'synth' && tr.notes && tr.patch) {
      const raw: Patch | undefined = PATCHES[tr.patch];
      if (!raw) return;
      const p = tr.shape ? shapePatch(raw, tr.shape) : raw;
      for (const no of tr.notes) {
        const jitter = (rand() - 0.5) * 0.006 * hz, vj = (rand() - 0.5) * 0.12 * hz;
        const t0 = beatTime(s, no.t) + jitter, held = Math.max(0.02, beatTime(s, no.t + no.d) - beatTime(s, no.t) - 0.01);
        const x = renderNote(p, no.m + (tr.transpose ?? 0), Math.max(0.05, Math.min(1, no.v + vj)), held, (ti * 7919 + Math.round(no.t * 97)) | 0);
        if (p.kind === 'fm') { dacGrit(x, mspec.v('MU.dx7_dac', 'mantissa_bits'), mspec.v('MU.dx7_dac', 'exponent_bits')); runAll(dx7Out(), x); }
        const at = Math.max(0, Math.round(t0 * SR));
        for (let i = 0; i < x.length && at + i < n; i++) buf[at + i] += x[i];
      }
    } else if (tr.kind === 'drums' && tr.hits) {
      const kit = tr.kit ?? 'analog808';
      for (const h of tr.hits) {
        const jitter = (rand() - 0.5) * 0.004 * hz, vj = (rand() - 0.5) * 0.1 * hz;
        let x = drumHit(kit, h.drum, Math.max(0.05, Math.min(1, h.v + vj)), spec, (ti * 104729 + Math.round(h.t * 977)) | 0, h.tone ?? 0);
        // sampled machines: the kit's own converter on every hit (bits and rate from the spec)
        const own = kit === 'linn' ? crushParams('linn') : kit === 'sp1200' ? crushParams('sp1200') : null;
        if (own) x = crushTo(x, own[0], own[1], own[2]);
        const at = Math.max(0, Math.round((beatTime(s, h.t) + jitter) * SR));
        for (let i = 0; i < x.length && at + i < n; i++) buf[at + i] += x[i];
        if (tr.fx.gated && (h.drum === 'snare' || h.drum === 'clap' || h.drum.startsWith('tom'))) for (let i = 0; i < x.length && at + i < n; i++) gatedBus[at + i] += x[i];
      }
    }
    // MUSIC tab: Bright on a drum part is a top shelf; Tape on any part is saturation and hiss (only when set)
    if (tr.shape && tr.kind === 'drums' && tr.shape.bright !== 0.5) shelf(SR, 3000, (tr.shape.bright - 0.5) * 18, true).run(buf);
    if (tr.shape && tr.shape.tape > 0) tape([buf], 1 + 2.5 * tr.shape.tape, -84 + 30 * tr.shape.tape, ti + 21);
    // track effects, in the order a desk would have them
    const cr = crushParams(tr.fx.crush ?? 'none');
    if (cr && tr.kind === 'synth') crushTo(buf, cr[0], cr[1], cr[2]);
    let l = buf, r = buf;
    if (tr.fx.chorus && tr.fx.chorus !== 'off') {
      const k = tr.fx.chorus === 'I' ? 'i' : tr.fx.chorus === 'II' ? 'ii' : 'iii';
      const rate = mspec.v('MU.juno_chorus', `${k}_rate_hz`), depth = mspec.v('MU.juno_chorus_depth', `${k}_ms`);
      [l, r] = chorus(buf, rate, depth, 0.5, ti + 11);
    }
    if (tr.fx.echo) { l = tapeEcho(l, 60 / s.bpm * 0.75, 0.45, tr.fx.echo, ti + 3); r = l === r ? l : tapeEcho(r, 60 / s.bpm * 0.75, 0.45, tr.fx.echo, ti + 4); }
    const g = 10 ** (tr.gainDb / 20), pl = Math.cos((tr.pan + 1) * Math.PI / 4) * Math.SQRT2, pr = Math.sin((tr.pan + 1) * Math.PI / 4) * Math.SQRT2;
    const send = tr.fx.reverb ?? 0;
    for (let i = 0; i < n; i++) {
      const a = l[i] * g * pl, b = r[i] * g * pr;
      L[i] += a; R[i] += b; if (send) { sendL[i] += a * send; sendR[i] += b * send; }
    }
  });
  // the reverb (one unit on the aux send, like a Lexicon or a plate in the rack)
  const mono = new Float64Array(n); for (let i = 0; i < n; i++) mono[i] = 0.5 * (sendL[i] + sendR[i]);
  if (mono.some((v) => v !== 0)) {
    const [rl, rr] = reverb(mono, s.reverb);
    for (let i = 0; i < n; i++) { L[i] += rl[i]; R[i] += rr[i]; }
  }
  if (gatedBus.some((v) => v !== 0)) {
    const [gl, gr] = reverb(gatedBus, { type: 'gated', size: 0.7, decayS: 1.2, damp: 0.3, predelayMs: 2, gateMs: mspec.v('FX.gated_reverb', 'gate_ms') });
    for (let i = 0; i < n; i++) { L[i] += gl[i] * 0.8; R[i] += gr[i] * 0.8; }
  }
  if (s.master.comp) compress([L, R], -14, 3, 10, 150, 3);
  if (s.master.tape) tape([L, R], 1.2, -72, s.seed ?? 9);
  // keep peaks under full scale (soft) and trim silence after the tail
  let peak = 0; for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i]));
  if (peak > 0.95) { const k = 0.95 / peak; for (let i = 0; i < n; i++) { L[i] *= k; R[i] *= k; } }
  let end = n; while (end > SR * seconds && Math.abs(L[end - 1]) < 1e-4 && Math.abs(R[end - 1]) < 1e-4) end--;
  onProgress?.(1);
  return { L: L.slice(0, end), R: R.slice(0, end), seconds: end / SR };
}
