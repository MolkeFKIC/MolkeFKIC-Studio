// CAMCORDER tab: playing the tape back on a home VCR, with the moments people remember: the picture blanking for a
// moment after PLAY, pause with its noise bar, picture search forward and back with its moving bars, and the blank
// tape before and after the recording (snow, or the VCR's own blue screen on later machines).
//
//   timeline()      which tape frame each output frame shows, and how (pure, frame by frame)
//   stillField()    pause on a 2-head or 4-head machine shows one field twice (on the R'G'B' picture, before the encoder)
//   trickBars()     noise bars where the heads cross tracks (on the composite signal, after the tape)
//   blankSignal()   snow, blue or black when there is no recording under the heads
//
// Numbers: CAM.play_squelch, CAM.play_search, CAM.play_still, CAM.play_ends (docs/camcorder-spec.json). Pure and
// seeded, so the same plan gives the same frames every time. Nothing here runs unless a plan asks for it.
import type { Composite } from '../chain/pal';
import { planes, Planes } from '../chain/planes';
import { W601, H601 } from '../chain/pal';
import { rng } from '../chain/dsp';
import { cspec } from './cspec';

export type MomentKind = 'pause' | 'cue' | 'review';
/** One thing the person watching did with the remote: at `at` seconds into the recording, for `secs` seconds. */
export interface Moment { kind: MomentKind; at: number; secs: number; speed: number }
export type BlankKind = 'snow' | 'blue' | 'black';
export interface PlaybackPlan {
  on: boolean;
  heads: 2 | 4;                 // a 2-head VCR can't give a clean still or search; a 4-head one has heads for it
  before: number;               // seconds of blank tape before the recording (snow)
  squelch: boolean;             // PLAY: the picture blanks while the servos settle (CAM.play_squelch)
  moments: Moment[];
  after: number;                // seconds after the recording ends
  afterKind: BlankKind;         // blank tape (snow), the VCR's blue screen, or black
  barY: number;                 // tracking: where the pause bar sits (0 top, 1 bottom)
  loop: boolean;                // make the start and the end meet (both snow) for a seamless loop
}
export const PLAYBACK_DEFAULT: PlaybackPlan = {
  on: false, heads: 2, before: 1, squelch: true, moments: [], after: 2, afterKind: 'snow',
  barY: cspec.v('CAM.play_still', 'bar_y'), loop: false,
};

/** How an output frame differs from plain play. Absent = plain play (the engine runs exactly as before). */
export interface Trick {
  mode: 'pause' | 'search' | BlankKind;
  speed: number;        // search: tape frames per output frame, + forward (cue), - back (review)
  heads: 2 | 4;
  lp: boolean;
  barY: number;
  n: number;            // output frame number (the bars drift, the snow changes)
  seed: number;
}
export interface PlayFrame { tape: number; trick?: Trick }

/** Output frames for a tape of `total` frames. `lp`: the tape was recorded in LP. */
export function timeline(total: number, plan: PlaybackPlan, lp: boolean, seed: number): PlayFrame[] {
  const out: PlayFrame[] = [];
  const t = (mode: Trick['mode'], speed = 0): Trick => ({ mode, speed, heads: plan.heads, lp, barY: plan.barY, n: out.length, seed });
  const f25 = (s: number) => Math.max(0, Math.round(s * 25));
  for (let k = f25(plan.before); k > 0; k--) out.push({ tape: -1, trick: t('snow') });
  if (plan.squelch) for (let k = f25(cspec.v('CAM.play_squelch', 'blank_s')); k > 0; k--) out.push({ tape: -1, trick: t('black') });
  const last = Math.max(0, total - 1), maxSpeed = cspec.v('CAM.play_search', 'speed_max');
  let pos = 0;
  for (const m of [...plan.moments].sort((a, b) => a.at - b.at)) {
    const at = Math.min(last, f25(m.at));
    while (pos < at) out.push({ tape: pos++ });
    const n = f25(m.secs), sp = Math.max(2, Math.min(maxSpeed, Math.round(m.speed)));
    if (m.kind === 'pause') for (let k = 0; k < n; k++) out.push({ tape: pos, trick: t('pause') });
    else for (let k = 0; k < n; k++) {
      const next = pos + (m.kind === 'cue' ? sp : -sp);
      if (next < 0 || next > last) break;    // the tape end or start stops the search
      pos = next; out.push({ tape: pos, trick: t('search', m.kind === 'cue' ? sp : -sp) });
    }
  }
  while (pos < total) out.push({ tape: pos++ });
  const tail = plan.loop ? 'snow' : plan.afterKind;
  for (let k = f25(plan.after); k > 0; k--) out.push({ tape: -1, trick: t(tail) });
  return out;
}

/** Pause: one field shown twice (both fields from the same track), so half the lines; a 2-head still also bounces
 *  a line now and then (stand-in). On the R'G'B' picture before the encoder. */
export function stillField(p: Planes, t: Trick) {
  const bounce = t.heads === 2 && (t.n >> 2) % 3 === 0 ? cspec.v('CAM.play_still', 'bounce_lines') : 0;
  for (const P of [p.r, p.g, p.b]) {
    for (let y = 1; y < H601; y += 2) P.copyWithin(y * W601, (y - 1) * W601, y * W601);
    if (bounce) P.copyWithin(bounce * 2 * W601, 0, (H601 - bounce * 2) * W601);
  }
}

/** Where the noise is (0 = clean picture, 1 = all noise) for picture row y (0 top .. 1 bottom). */
export function barProfile(t: Trick): (y: number) => number {
  if (t.mode === 'pause') {
    if (t.heads === 4) return () => 0;    // a 4-head still with its V-Lock set is clean
    const h = cspec.v('CAM.play_still', 'bar_height') * (t.lp ? 0.7 : 1), c = t.barY;
    return (y) => edge(Math.abs(y - c) / (h / 2));
  }
  if (t.mode !== 'search') return () => 1;
  // a bar wherever the head crosses tracks: N-1 a field going forward, N+1 going back (CAM.play_search)
  const N = Math.abs(t.speed), bars = t.speed > 0 ? N - cspec.v('CAM.play_search', 'bars_forward_minus') : N + cspec.v('CAM.play_search', 'bars_reverse_plus');
  if (bars <= 0) return () => 0;
  const share = cspec.v('CAM.play_search', t.heads === 4 ? 'noise_share_4head' : 'noise_share_2head') * (t.lp ? 0.8 : 1);
  const pitch = 1 / bars, w = share * pitch, drift = (t.n * 0.013 * Math.sign(t.speed)) % 1;   // drift: stand-in
  return (y) => { let d = (y - drift) / pitch; d -= Math.round(d); return edge(Math.abs(d) * pitch / (w / 2)); };
}
/** 1 in the bar's core, a soft edge out to its half width (d = distance / half width). */
const edge = (d: number) => d <= 0.6 ? 1 : d >= 1.2 ? 0 : 0.5 + 0.5 * Math.cos(Math.PI * (d - 0.6) / 0.6);

/** The FM demodulator with no usable carrier: noise around mid grey with bright streaks, one line. Through the
 *  VCR's luma low-pass (three poles at about 1.8 MHz, stand-in) and with no colour: with no burst under the heads the
 *  VCR's colour killer shuts its chroma off, so blank tape and the bars are black-and-white snow. */
function noiseLine(r: ReturnType<typeof rng>, out: Float32Array, from: number, sd: number) {
  let a = 0, b = 0, c = 0;
  const k = 0.47, gain = 3.4;   // gain: keeps the filtered noise at about sd
  for (let i = from; i < out.length; i++) { a += k * (r.gauss() - a); b += k * (a - b); c += k * (b - c); out[i] = 0.32 + sd * gain * c; }
  // a white streak or two (the demodulator's clicks), as on a blank or mistracking VCR
  for (let k = r.u() < 0.35 ? 1 + Math.floor(r.u() * 2) : 0; k > 0; k--) {
    const s = from + Math.floor(r.u() * (out.length - from)), len = 10 + Math.floor(r.u() * 80);
    for (let i = s; i < Math.min(out.length, s + len); i++) out[i] = Math.max(out[i], 0.95 - 0.5 * (i - s) / len);
  }
}

/** Noise bars on the played-back composite signal (pause on a 2-head VCR, picture search). After the tape. */
export function trickBars(c: Composite, t: Trick) {
  const prof = barProfile(t), p = c.p, rows = c.lines.length;
  const from = Math.max(0, Math.round((p.activeStart - p.t0) * p.fs));
  const r = rng((t.seed * 92821 + t.n * 6151 + 3) >>> 0), nz = new Float32Array(p.n);
  const sd = Math.pow(10, cspec.v('CAM.play_ends', 'snow_db') / 20) * 0.35;
  c.lines.forEach((line, row) => {
    const y = (row >> 1) / (rows / 2), a = prof(y);
    if (a <= 0.001) return;
    noiseLine(r, nz, from, sd);
    for (let i = from; i < p.n; i++) line[i] = line[i] * (1 - a) + nz[i] * a;
  });
}

/** No recording under the heads: blank tape plays as snow. The composite (made from blankPicture()) changes in place;
 *  blue and black are clean signals from the VCR and pass as they are. */
export function blankSignal(c: Composite, t: Trick) {
  if (t.mode !== 'snow') return;
  const p = c.p, from = Math.max(0, Math.round((p.activeStart - p.t0) * p.fs));
  const r = rng((t.seed * 15485863 + t.n * 7907 + 11) >>> 0), nz = new Float32Array(p.n);
  const sd = Math.pow(10, cspec.v('CAM.play_ends', 'snow_db') / 20) * 0.35;
  for (const line of c.lines) { noiseLine(r, nz, from, sd); for (let i = from; i < p.n; i++) line[i] = nz[i]; }
}
/** The R'G'B' picture the VCR sends for a blank frame (before the encoder). Blue: the VCR's own blue screen. */
export function blankPicture(mode: BlankKind): Planes {
  const p = planes(W601, H601);
  if (mode === 'blue') { p.r.fill(0.05); p.g.fill(0.1); p.b.fill(0.75); }
  else if (mode === 'snow') { p.r.fill(0.3); p.g.fill(0.3); p.b.fill(0.3); }
  return p;
}

/** The Run Log line for a trick. */
export function trickText(t: Trick): string {
  if (t.mode === 'pause') return `VCR pause (${t.heads}-head): one field shown twice${t.heads === 2 ? ', a noise bar' : ', clean'}`;
  if (t.mode === 'search') return `VCR picture search ${t.speed > 0 ? 'forward' : 'back'} at ${Math.abs(t.speed)} x (${t.heads}-head), noise bars where the heads cross tracks`;
  if (t.mode === 'snow') return 'blank tape: snow';
  if (t.mode === 'blue') return 'no recording: the VCR\'s blue screen';
  return 'PLAY pressed: the VCR blanks the picture while its servos settle';
}
