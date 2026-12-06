// EDITOR: a session is a few tracks of clips on a timeline, like a simple multitrack. A clip is a piece of sound:
// a file you imported, a library sound, or a song made in the tab. Each clip can be trimmed, faded, reversed,
// sped up or slowed (varispeed), stretched (length without pitch) or pitch-shifted, looped, panned and levelled.
// The mixdown can go through a radio or TV sound chain before export. Deterministic.
import { varispeed, stretch, pitchShift } from './stretch';
import { SR } from './synth';
import { processRadio, RadioLook } from '../radio';
import { processAudio } from '../engine';
import { AudioLook } from '../look';
import { applyClipFx, applyEnvelope, ClipFx } from '../soundfx';

/** A period chain on a track or the whole mix (SOUND tab, 4 Dec 2026): the TV SOUND chain or the radio chain, unchanged. */
export type ChainRef = ({ kind: 'tv'; look: AudioLook } | { kind: 'radio'; look: RadioLook }) & { /** which entry of the tab's list it came from */ pick?: string };
/** Run one of the period chains, exactly as the TV SOUND LAB and the radio chain do on their own. */
export function runChain(chs: Float64Array[], c: ChainRef): Float64Array[] {
  if (c.kind === 'radio') return processRadio([chs[0], chs[1] ?? chs[0]], c.look);
  const out = processAudio({ rate: SR, channels: [chs[0], chs[1] ?? chs[0]] }, c.look).clip.channels;
  return out.length === 1 ? [out[0], out[0]] : out;
}

export interface Source { id: string; name: string; rate: number; channels: Float64Array[] }
export interface ClipSpec {
  id: string; source: string; track: number;
  start: number;            // seconds on the timeline
  inPoint: number;          // seconds into the source (trim the front)
  length: number;           // seconds used from the source, after speed/stretch (trim the back)
  gainDb: number; pan: number;
  fadeIn: number; fadeOut: number; fadeShape: 'linear' | 'equal-power' | 'log';
  reverse: boolean;
  speed: number;            // varispeed: 2 = double speed and an octave up
  stretch: number;          // 2 = twice as long, same pitch
  pitch: number;            // semitones, same length
  loops: number;            // extra repeats
  mute?: boolean;
  /** SOUND tab extras (absent = off): the volume line [seconds into the clip, dB] and clean-up / EQ / room */
  env?: [number, number][];
  fx?: ClipFx;
  /** fades the SOUND tab set itself because the clip overlaps a neighbour (an automatic crossfade) */
  autoIn?: boolean; autoOut?: boolean;
}
export interface TrackSpec { name: string; gainDb: number; pan: number; mute: boolean; solo: boolean; chain?: ChainRef | null }
export interface Session { name: string; bpm: number; tracks: TrackSpec[]; clips: ClipSpec[]; radio: RadioLook | null; masterDb: number; chain?: ChainRef | null }

export const newClip = (id: string, source: string, track: number, start: number, length: number): ClipSpec => ({
  id, source, track, start, inPoint: 0, length, gainDb: 0, pan: 0, fadeIn: 0.005, fadeOut: 0.01, fadeShape: 'equal-power',
  reverse: false, speed: 1, stretch: 1, pitch: 0, loops: 0,
});
export const newSession = (): Session => ({
  name: 'Untitled', bpm: 120, masterDb: 0, radio: null,
  tracks: Array.from({ length: 6 }, (_, i) => ({ name: `Track ${i + 1}`, gainDb: 0, pan: 0, mute: false, solo: false })),
  clips: [],
});

/** The processed sound of one clip, before its place on the timeline (cached by the editor between edits). */
export function clipAudio(c: ClipSpec, s: Source): Float64Array[] {
  const toSr = (x: Float64Array) => (s.rate === SR ? x : varispeedRate(x, s.rate));
  return s.channels.slice(0, 2).map((ch) => {
    let x = toSr(ch);
    // speed / stretch / pitch work on the trimmed source (plus a little margin for the stretcher)
    const a = Math.max(0, Math.round(c.inPoint * SR));
    const needSrc = c.length * c.speed / c.stretch;
    x = x.slice(a, Math.min(x.length, a + Math.ceil((needSrc + 0.05) * SR)));
    if (c.reverse) x.reverse();
    if (c.speed !== 1) x = varispeed(x, c.speed);
    if (c.stretch !== 1) x = stretch(x, c.stretch);
    if (c.pitch !== 0) x = pitchShift(x, c.pitch);
    const len = Math.min(x.length, Math.round(c.length * SR));
    const one = x.slice(0, len);
    // loops: the same piece again, back to back
    const out = new Float64Array(len * (1 + c.loops));
    for (let k = 0; k <= c.loops; k++) out.set(one, k * len);
    // fades
    const fi = Math.round(c.fadeIn * SR), fo = Math.round(c.fadeOut * SR), n = out.length;
    const shape = (u: number) => (c.fadeShape === 'linear' ? u : c.fadeShape === 'log' ? u * u : Math.sin(u * Math.PI / 2));
    for (let i = 0; i < fi && i < n; i++) out[i] *= shape(i / fi);
    for (let i = 0; i < fo && i < n; i++) out[n - 1 - i] *= shape(i / fo);
    return out;
  });
}
/** A clip with the SOUND tab's extras (clean-up, EQ, room, then the volume line). Without them: exactly clipAudio. */
export function clipAudioPlus(c: ClipSpec, s: Source): Float64Array[] {
  let chs = clipAudio(c, s);
  if (c.fx && (c.fx.clean || (c.fx.eq && c.fx.eq !== 'none') || (c.fx.room && c.fx.room !== 'none'))) {
    if (chs.length === 1) chs = [chs[0], chs[0].slice()];
    chs = applyClipFx(chs, c.fx);
  }
  if (c.env?.length) { if (chs.length === 2 && chs[0] === chs[1]) chs = [chs[0], chs[1].slice()]; applyEnvelope(chs, c.env); }
  return chs;
}
function varispeedRate(x: Float64Array, rate: number): Float64Array {
  // bring a file at another rate to 48 kHz without changing its pitch
  return varispeed(x, rate / SR);
}

/** Mix the session to stereo. `cache` holds each clip's processed audio keyed by its settings. */
export function mixdown(se: Session, sources: Map<string, Source>, cache?: Map<string, Float64Array[]>): [Float64Array, Float64Array] {
  const solo = se.tracks.some((t) => t.solo);
  let end = 0;
  const parts: { at: number; chs: Float64Array[]; g: number; pl: number; pr: number }[] = [];
  for (const c of se.clips) {
    const tr = se.tracks[c.track]; const src = sources.get(c.source);
    if (!tr || !src || c.mute || tr.mute || (solo && !tr.solo)) continue;
    const key = JSON.stringify({ ...c, start: 0, track: 0, gainDb: 0, pan: 0, mute: 0 });
    let chs = cache?.get(key);
    if (!chs) { chs = c.env?.length || c.fx ? clipAudioPlus(c, src) : clipAudio(c, src); cache?.set(key, chs); }
    const pan = Math.max(-1, Math.min(1, c.pan + tr.pan));
    const g = 10 ** ((c.gainDb + tr.gainDb) / 20);
    parts.push({ at: Math.round(c.start * SR), chs, g, pl: Math.cos((pan + 1) * Math.PI / 4) * Math.SQRT2, pr: Math.sin((pan + 1) * Math.PI / 4) * Math.SQRT2 });
    end = Math.max(end, Math.round(c.start * SR) + chs[0].length);
  }
  const L = new Float64Array(end), R = new Float64Array(end);
  for (const p of parts) {
    const a = p.chs[0], b = p.chs[1] ?? p.chs[0];
    for (let i = 0; i < a.length; i++) { L[p.at + i] += a[i] * p.g * p.pl; R[p.at + i] += b[i] * p.g * p.pr; }
  }
  const m = 10 ** (se.masterDb / 20);
  for (let i = 0; i < end; i++) { L[i] *= m; R[i] *= m; }
  if (se.radio && end) { const [l, r] = processRadio([L, R], se.radio); return [l, r]; }
  return [L, R];
}

/** The SOUND tab's mix: tracks with their own chain are mixed alone, put through it and added back; then the master
 *  gain and the mix's chain (or the older `radio` setting). `chains` false = everything clean (the CLEAN button). */
export function mixSession(se: Session, sources: Map<string, Source>, cache: Map<string, Float64Array[]> | undefined, chains: boolean): [Float64Array, Float64Array] {
  const own = chains ? se.tracks.map((t, i) => (t.chain ? i : -1)).filter((i) => i >= 0) : [];
  const only = (keep: (i: number) => boolean): Session => ({ ...se, radio: null, chain: null, tracks: se.tracks.map((t, i) => (keep(i) ? t : { ...t, mute: true })) });
  const parts: Float64Array[][] = [mixdown(only((i) => !own.includes(i)), sources, cache)];
  for (const i of own) { const m = mixdown(only((j) => j === i), sources, cache); if (m[0].length) parts.push(runChain(m, se.tracks[i].chain!)); }
  const n = Math.max(...parts.map((p) => p[0].length));
  let L = new Float64Array(n), R = new Float64Array(n);
  for (const p of parts) { const a = p[0], b = p[1] ?? p[0]; for (let i = 0; i < a.length; i++) { L[i] += a[i]; R[i] += b[i]; } }
  const master: ChainRef | null = se.chain ?? (se.radio ? { kind: 'radio', look: se.radio } : null);
  if (chains && master && n) [L, R] = runChain([L, R], master) as [Float64Array, Float64Array];
  return [L, R];
}
