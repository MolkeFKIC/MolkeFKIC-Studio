// EDIT mode: the edit itself (what is where on the timeline) and the timeline maths. No pictures here: this file
// says, for any PAL frame, which pictures are on air, layer by layer from the bottom, at what level, and which frame
// of each. Everything is counted in PAL frames (25 a second); a frame is two fields 1/50 s apart.
//
// Rebuild (3 Dec 2026, MolkeFKIC: "fully functioning, easy, runs like a dream"): any number of picture and sound tracks
// (app extras: a real gallery stacked layers by re-entry and re-recording, which we skip), layers keyed over what is
// under them with the same linear keyer, a picture's own sound on a sound track as a linked clip, transitions on the
// join between two clips, chroma keys and moves / sizes / perspective / warp with keyframes. The maths that combines
// layers is the vision mixer's (weighted mixes, the linear keyer, the DVE); see mix.ts and dvemix.ts.
// The timeline is PAL, 25 frames a second; the plain export can also be 30, 50 or 60 (src/edit/plain.ts, 4 Dec 2026).
import type { Framing, Place, Origin } from '../chain/settings';
import type { ItemKind, ClockFace } from '../chain/extras/sequence';
import type { RateMode } from '../chain/media';
import type { LiveCaption } from '../machine/live';
import type { Xf, ChromaKey } from './layerfx';

import type { Subs } from './subs';
export const FPS = 25;

/** A track. Picture tracks stack bottom (V1) to top; sound tracks all play together. */
/** A sound track's part in ducking: music dips while anything on a voice track plays. */
export type TrackRole = 'voice' | 'music';
export interface Track { id: string; kind: 'video' | 'audio'; name: string; lock?: boolean; mute?: boolean; hide?: boolean; solo?: boolean; role?: TrackRole }
export type TrackId = string;

export type MediaKind = 'video' | 'photo' | 'capture' | 'caption' | 'paint' | 'generator' | 'sound';
export const KIND_TAG: Record<MediaKind, string> = { video: 'VID', photo: 'PIC', capture: 'CAP', caption: 'TXT', paint: 'ART', generator: 'GEN', sound: 'SND' };
/** Media that arrive with their own key (fill + key), so they lie over what is under them. */
export const isKeyMedia = (k: MediaKind) => k === 'caption' || k === 'paint';

/** The picture's own settings (each source had its own camera or telecine). Left out: the look's. */
export interface PicSettings { framing?: Framing; place?: Place; exposureEV?: number; origin?: Origin }

export interface Media {
  id: string;
  kind: MediaKind;
  name: string;
  /** desktop app: the file (video, photo, sound) or folder (capture) */
  path?: string;
  /** captions, paint and photos opened in the browser: the files kept in app storage under this key */
  blob?: string;
  /** how many PAL frames it lasts; 0 = a still (any length) */
  frames: number;
  /** video: how its rate becomes PAL fields (the TV CHAIN tab's choices) */
  rate?: RateMode;
  motion?: 'interlaced' | 'progressive';
  audio?: boolean;
  /** the picture's own settings when it came from the TV CHAIN tab (its move / zoom) */
  pic?: PicSettings;
  gen?: { kind: ItemKind; clock?: { time: string; face: ClockFace; sweep: boolean } };
  /** a live caption: the CAPTION tab's page itself. Its clip can be any length; the way in and out keep their
   *  length and the hold in the middle stretches (src/machine/live.ts). `frames` is 0 (any length). */
  live?: LiveCaption;
  /** the rate its pictures were made at (captions, paint, video) */
  fps?: number;
  interlaced?: boolean;
  /** pixel size, when known (video, photo): for the plain export's picture size and fitting */
  w?: number; h?: number;
  /** paint: each picture held this many frames, and whether the sequence loops */
  repeat?: number;
  loop?: boolean;
  note?: string;
  added: string;
  /** the source viewer's in and out marks (frames of the media; out is the first frame after the marked part) */
  mark?: { in?: number; out?: number };
}

/** A transition on the join between a clip and the one before it on the same track (centred on the cut). Without a
 *  DVE it is a mix (a dissolve, or a crossfade on a sound track). */
export interface Join { len: number; dve?: string }

export interface Clip {
  id: string;
  media: string;
  track: TrackId;
  start: number;     // first frame on the timeline
  in: number;        // first frame of the media it shows
  len: number;       // frames
  fadeIn: number;    // frames (pictures: from what is under it, or black; sound: fade up)
  fadeOut: number;
  gainDb?: number;   // sound level
  /** the volume line: points (frames from the clip's start, dB added to its level), straight lines between */
  vol?: VolPoint[];
  pic?: PicSettings; // overrides the media's own picture settings
  tone?: boolean;    // generators: 1 kHz line-up tone under it
  /** DVE (the DVE tab's effects, by id): a transition from what is under the clip over its fade in, and back over its
   *  fade out; and a move the whole clip does (over what is under it) */
  dveIn?: string;
  dveOut?: string;
  move?: string;
  /** a transition from the clip before it on the same track */
  join?: Join;
  /** clips that move, trim and cut together (a video and its own sound) share a link id */
  link?: string;
  /** move, size, rotate, skew, perspective, warp, crop and opacity, with keyframes (app extras, layerfx.ts) */
  xf?: Xf;
  /** chroma key (green screen) */
  key?: ChromaKey;
}

export interface Project {
  format: 'molkefkic-edit';
  version: 2;
  name: string;
  /** top to bottom as the timeline shows them: picture tracks (top = on top), then sound tracks */
  tracks: Track[];
  media: Media[];
  clips: Clip[];
  /** in / out marks for exporting part of the edit (frames), or null for the whole edit */
  range: { from: number; to: number } | null;
  /** the plain export's picture (TV look off); the look always makes PAL 4:3 */
  canvas: { w: number; h: number; fps?: number };
  /** ducking: music tracks dip by `db` while a voice track plays, ramping down over `attack` frames before it and
   *  back up over `release` frames after it */
  duck?: Duck;
  /** the subtitle track (src/edit/subs.ts) */
  subs?: Subs;
}
export interface VolPoint { t: number; db: number }
export interface Duck { on: boolean; db: number; attack: number; release: number }
export const DUCK_DEFAULT: Duck = { on: true, db: -12, attack: 5, release: 12 };

export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
export const defaultTracks = (): Track[] => [
  { id: 'v3', kind: 'video', name: 'V3' }, { id: 'v2', kind: 'video', name: 'V2' }, { id: 'v1', kind: 'video', name: 'V1' },
  { id: 'a1', kind: 'audio', name: 'A1' }, { id: 'a2', kind: 'audio', name: 'A2' }, { id: 'a3', kind: 'audio', name: 'A3' },
];
export const newProject = (name = 'Untitled edit'): Project =>
  ({ format: 'molkefkic-edit', version: 2, name, tracks: defaultTracks(), media: [], clips: [], range: null, canvas: { w: 1920, h: 1080 } });

export const trackOf = (p: Project, id: TrackId) => p.tracks.find((t) => t.id === id);
/** Picture tracks from the bottom (V1) up: the order they are laid on. */
export const videoUp = (p: Project) => p.tracks.filter((t) => t.kind === 'video').reverse();
export const audioTracks = (p: Project) => p.tracks.filter((t) => t.kind === 'audio');
export const isAudioTrack = (p: Project, id: TrackId) => trackOf(p, id)?.kind === 'audio';

/** Which kind of track a piece of media may go on. A video can go on both: its picture and its own sound. */
export function kindsFor(k: MediaKind): Track['kind'][] {
  if (k === 'sound') return ['audio'];
  if (k === 'video') return ['video', 'audio'];
  return ['video'];
}
export const fits = (p: Project, m: Media, track: TrackId) => { const t = trackOf(p, track); return !!t && kindsFor(m.kind).includes(t.kind); };
/** A new name for a new track of a kind (V4, A4 ...). */
export function addTrack(p: Project, kind: Track['kind']): Track {
  const pre = kind === 'video' ? 'V' : 'A';
  let n = p.tracks.filter((t) => t.kind === kind).length + 1;
  while (p.tracks.some((t) => t.name === `${pre}${n}`)) n++;
  const t: Track = { id: `${pre.toLowerCase()}${uid().slice(0, 5)}`, kind, name: `${pre}${n}` };
  // a picture track goes on top of the others; a sound track at the bottom
  if (kind === 'video') p.tracks.unshift(t); else p.tracks.push(t);
  return t;
}
/** The track a new clip of this kind goes on when you don't say: the lowest picture track or the first sound one. */
export function defaultTrack(p: Project, k: MediaKind): TrackId {
  if (k === 'sound') return audioTracks(p)[0]?.id ?? addTrack(p, 'audio').id;
  const up = videoUp(p);
  // captions and paint go above the pictures, like the old CAPTIONS track
  if (isKeyMedia(k)) return (up[2] ?? up[up.length - 1] ?? addTrack(p, 'video')).id;
  return (up[0] ?? addTrack(p, 'video')).id;
}
/** A new clip's length when it is a still or a generator. */
export function defaultLength(m: Media): number {
  if (m.frames > 0) return m.frames;
  if (m.live) return Math.max(1, Math.ceil(m.live.fields / 2));
  if (m.kind === 'generator') return m.gen?.kind === 'clock' ? 30 * FPS : m.gen?.kind === 'black' ? 3 * FPS : 10 * FPS;
  return 5 * FPS;
}
/** The longest a clip of this media can be from `inFrame` (stills and looping paint: any length). */
export function maxLength(m: Media, inFrame: number): number {
  if (m.frames <= 0 || (m.kind === 'paint' && m.loop)) return Infinity;
  return Math.max(1, m.frames - inFrame);
}

export const endOf = (c: Clip) => c.start + c.len;
export const projectLength = (p: Project) => p.clips.reduce((a, c) => Math.max(a, endOf(c)), 0);

/** A clip's level at programme frame f: 0 outside, ramps over fadeIn and fadeOut, 1 between. The ramps are sampled
 *  at the middle of each frame, so a 25-frame fade goes 0.02, 0.06 ... 0.98 and never sits on black or full. */
export function envelope(c: Clip, f: number): number {
  const t = f - c.start;
  if (t < 0 || t >= c.len) return 0;
  let e = 1;
  if (c.fadeIn > 0) e = Math.min(e, (t + 0.5) / c.fadeIn);
  if (c.fadeOut > 0) e = Math.min(e, (c.len - t - 0.5) / c.fadeOut);
  return Math.max(0, Math.min(1, e));
}

/** The clip on a track at frame f (the later-starting one wins if two overlap on one track). */
export function clipAt(p: Project, track: TrackId, f: number): Clip | null {
  let best: Clip | null = null;
  for (const c of p.clips) if (c.track === track && f >= c.start && f < endOf(c) && (!best || c.start >= best.start)) best = c;
  return best;
}
/** The clip that ends exactly where `c` starts on its track (the other side of its join). */
export const before = (p: Project, c: Clip) => p.clips.find((o) => o.track === c.track && o !== c && endOf(o) === c.start) ?? null;
export const after = (p: Project, c: Clip) => p.clips.find((o) => o.track === c.track && o !== c && o.start === endOf(c)) ?? null;
/** Where a join's transition runs: centred on the cut. */
export function joinSpan(c: Clip): [number, number] {
  const len = c.join?.len ?? 0, a = c.start - Math.floor(len / 2);
  return [a, a + len];
}

/** A DVE effect at a frame of its run (`out`: a transition from the clip back to what is under it). */
export interface DveAt { id: string; frame: number; frames: number; out?: boolean }
/** One picture on air: its clip, which frame of the media, its level (fades, opacity), its DVE move. */
export interface Pic { clip: Clip; media: Media; srcFrame: number; level: number; dve?: DveAt; t: number }
/** One picture track's contribution at a frame, bottom to top:
 *  - `one`: a clip (with `edge`: a DVE transition from / back to what is under it, over its fade);
 *  - `join`: a transition between the clip before (`a`) and the next (`b`), mixed (`mix` = b's share) or by a DVE. */
export type Layer =
  | { kind: 'one'; track: TrackId; pic: Pic; edge?: DveAt }
  | { kind: 'join'; track: TrackId; a: Pic; b: Pic; mix: number; dve?: DveAt };

/** Everything on the picture tracks at programme frame f, bottom to top. Hidden tracks are left out. */
export function programmeAt(p: Project, f: number): Layer[] {
  const media = new Map(p.media.map((m) => [m.id, m]));
  const out: Layer[] = [];
  const pic = (c: Clip, level: number, srcFrame = c.in + (f - c.start)): Pic | null => {
    const m = media.get(c.media);
    return m ? { clip: c, media: m, srcFrame, level, t: f - c.start, ...(c.move ? { dve: { id: c.move, frame: f - c.start, frames: c.len } } : {}) } : null;
  };
  const opacity = (c: Clip) => (c.xf ? xfOpacity(c, f) : 1);
  for (const t of videoUp(p)) {
    if (t.hide) continue;
    // a join's transition first: it runs either side of the cut
    let done = false;
    for (const b of p.clips) {
      if (b.track !== t.id || !b.join || b.join.len < 1) continue;
      const [s, e] = joinSpan(b);
      if (f < s || f >= e) continue;
      const a = before(p, b);
      if (!a) continue;
      const mb = media.get(b.media), ma = media.get(a.media);
      if (!ma || !mb) continue;
      // either side may run past its own end (or before its start) into the join: frames are held (the in and out
      // frames repeat, as an editor does when a clip has no spare frames)
      const clampSrc = (_c: Clip, m: Media, sf: number) => Math.max(0, m.frames > 0 && !(m.kind === 'paint' && m.loop) ? Math.min(m.frames - 1, sf) : sf);
      const pa = pic(a, opacity(a) * envelope({ ...a, len: Math.max(a.len, f - a.start + 1), fadeOut: 0 }, f), clampSrc(a, ma, a.in + (f - a.start)));
      const pb = pic(b, opacity(b) * envelope({ ...b, start: Math.min(b.start, f), len: b.len + Math.max(0, b.start - f), fadeIn: 0 }, f), clampSrc(b, mb, b.in + (f - b.start)));
      if (!pa || !pb) continue;
      pa.t = Math.min(a.len - 1, f - a.start); pb.t = Math.max(0, f - b.start);
      const k = (f - s + 0.5) / (e - s);
      out.push({ kind: 'join', track: t.id, a: pa, b: pb, mix: k, ...(b.join.dve ? { dve: { id: b.join.dve, frame: f - s, frames: e - s } } : {}) });
      done = true; break;
    }
    if (done) continue;
    const c = clipAt(p, t.id, f);
    if (!c) continue;
    const tt = f - c.start;
    let edge: DveAt | undefined;
    if (c.dveIn && tt < c.fadeIn) edge = { id: c.dveIn, frame: tt, frames: c.fadeIn };
    else if (c.dveOut && tt >= c.len - c.fadeOut) edge = { id: c.dveOut, frame: tt - (c.len - c.fadeOut), frames: c.fadeOut, out: true };
    // a DVE way in or out replaces that fade: the clip is at its own level through it
    const lv = edge ? envelope({ ...c, fadeIn: edge.out ? c.fadeIn : 0, fadeOut: edge.out ? 0 : c.fadeOut }, f) : envelope(c, f);
    const pc = pic(c, lv * opacity(c));
    if (!pc || pc.level <= 0) continue;
    out.push({ kind: 'one', track: t.id, pic: pc, ...(edge ? { edge } : {}) });
  }
  return out;
}

/** The picture settings a clip uses: the clip's own, else the media's, else the look's (left out). */
export const picOf = (c: Clip, m: Media): PicSettings => ({ ...(m.pic ?? {}), ...(c.pic ?? {}) });

/** The opacity keyframes of a clip at frame f (1 without any). Kept here so the timeline needs no picture code. */
export function xfOpacity(c: Clip, f: number): number {
  const ks = c.xf?.keys;
  if (!ks?.length) return 1;
  const t = f - c.start;
  const o = (k: (typeof ks)[number]) => k.opacity ?? 1;
  if (t <= ks[0].t || ks.length === 1) return o(ks[0]);
  for (let i = 1; i < ks.length; i++) if (t <= ks[i].t) { const a = ks[i - 1], b = ks[i], u = (t - a.t) / Math.max(1e-9, b.t - a.t); return o(a) + (o(b) - o(a)) * u; }
  return o(ks[ks.length - 1]);
}

/** Frames as timecode, hours:minutes:seconds:frames. */
export function tc(f: number): string {
  f = Math.max(0, Math.round(f));
  const fr = f % FPS, s = Math.floor(f / FPS), p = (n: number) => String(n).padStart(2, '0');
  return `${p(Math.floor(s / 3600))}:${p(Math.floor(s / 60) % 60)}:${p(s % 60)}:${p(fr)}`;
}
/** "12", "1.5 s", "00:00:01:12" or "1:12" (seconds:frames) back to frames. */
export function parseTc(t: string): number | null {
  t = t.trim();
  if (/^\d+$/.test(t)) return Number(t);
  const sec = /^(\d+(?:\.\d+)?)\s*s$/i.exec(t);
  if (sec) return Math.round(Number(sec[1]) * FPS);
  const parts = t.split(':').map(Number);
  if (!parts.length || parts.some((n) => !Number.isFinite(n) || n < 0)) return null;
  const fr = parts.pop()!, mult = [1, 60, 3600];
  return Math.round(parts.reverse().reduce((a, n, i) => a + n * mult[i], 0) * FPS + fr);
}

/** Put a clip on the timeline without overlapping another on the same track: it is trimmed to the gap it lands in.
 *  (Overlaps between tracks are what make layers; on one track a clip just cuts to the next.) */
export function fitClip(p: Project, c: Clip): Clip {
  const others = p.clips.filter((o) => o.track === c.track && o.id !== c.id).sort((a, b) => a.start - b.start);
  for (const o of others) {
    if (o.start <= c.start && endOf(o) > c.start) c.start = endOf(o);
  }
  const next = others.find((o) => o.start >= c.start);
  if (next) c.len = Math.max(1, Math.min(c.len, next.start - c.start));
  return c;
}
/** How long the source viewer shows a piece of media: its own length, or a minute for a still (mark the part you want). */
export const sourceLength = (m: Media): number => (m.frames > 0 ? m.frames : Math.max(60 * FPS, m.mark?.out ?? 0));
/** The source viewer's marked part of a piece of media: where it starts in the media and how long it is. No marks: all
 *  of it (a still: its usual length). A still has no frames of its own, so only the marked length counts. */
export function sourceRange(m: Media): { in: number; len: number } {
  const n = sourceLength(m), a = Math.max(0, Math.min(n - 1, m.mark?.in ?? 0));
  const b = m.mark?.out !== undefined ? Math.max(a + 1, Math.min(n, m.mark.out)) : m.frames > 0 ? n : a + defaultLength(m);
  return { in: m.frames > 0 ? a : 0, len: b - a };
}
/** Room for an insert edit: on these tracks every clip from `at` on moves later by `len`, so nothing is covered (a clip
 *  across `at` must be cut there first). A clip that started at `at` loses its transition: nothing is before it now. */
export function openGap(p: Project, at: number, len: number, tracks: Set<TrackId>) {
  for (const c of p.clips) if (tracks.has(c.track) && c.start >= at) { if (c.start === at) delete c.join; c.start += len; }
}
/** Lay a clip over whatever is on its track there (the overwrite edit): clips under it are trimmed, split or taken off. */
export function overwrite(p: Project, c: Clip) {
  const s = c.start, e = endOf(c), add: Clip[] = [];
  p.clips = p.clips.filter((o) => {
    if (o === c || o.track !== c.track || endOf(o) <= s || o.start >= e) return true;
    if (o.start >= s && endOf(o) <= e) return false;                         // wholly under: gone
    if (o.start < s && endOf(o) > e) {                                        // around it: split in two
      const tail: Clip = { ...structuredClone(o), id: uid(), start: e, in: o.in + (e - o.start), len: endOf(o) - e, fadeIn: 0 };
      delete tail.join; delete tail.dveIn; if (tail.link) tail.link = undefined;
      add.push(tail); o.len = s - o.start; o.fadeOut = 0; delete o.dveOut; return true;
    }
    if (o.start < s) { o.len = s - o.start; o.fadeOut = Math.min(o.fadeOut, o.len); return true; }   // its end trimmed
    const cut = e - o.start; o.start = e; o.in += cut; o.len -= cut; o.fadeIn = Math.min(o.fadeIn, o.len); delete o.join; return true;
  });
  p.clips.push(...add);
}

/** Check a project read from a file (or app storage) and fill in anything missing. Old (version 1) edits with their
 *  five fixed tracks come in on V1 to V4 and A1, with each video's own sound as a linked clip on A2, so they play
 *  as they did. Throws on nonsense. */
export function readProject(j: unknown): Project {
  const o = j as Partial<Project> & { version?: number; tracks?: Track[] };
  if (!o || o.format !== 'molkefkic-edit' || !Array.isArray(o.media) || !Array.isArray(o.clips)) throw new Error('That is not a MolkeFKIC edit.');
  const media = (o.media as Media[]).filter((m) => m && typeof m.id === 'string' && typeof m.kind === 'string');
  const ids = new Set(media.map((m) => m.id));
  const num = (v: unknown, min: number) => Math.max(min, Math.round(Number(v)) || 0);
  let tracks: Track[];
  let clips = (o.clips as Clip[]).filter((c) => c && ids.has(c.media)).map((c) => ({
    ...c, start: num(c.start, 0), in: num(c.in, 0), len: Math.max(1, num(c.len, 1)), fadeIn: num(c.fadeIn, 0), fadeOut: num(c.fadeOut, 0) }));
  if ((o.version ?? 1) < 2 || !Array.isArray(o.tracks)) {
    const legacy: Record<string, string> = { picA: 'v1', picB: 'v2', gfx: 'v3', cap: 'v4', snd: 'a1' };
    tracks = [{ id: 'v4', kind: 'video', name: 'V4' }, ...defaultTracks()];
    const byId = new Map(media.map((m) => [m.id, m]));
    const sounds: Clip[] = [];
    clips = clips.filter((c) => legacy[c.track]).map((c) => {
      const n = { ...c, track: legacy[c.track] };
      // a video on a picture track carried its own sound: now a linked clip on A2, with the same fades and level
      const m = byId.get(c.media)!;
      if (m.kind === 'video' && m.audio && n.track !== 'a1') {
        n.link = uid();
        sounds.push({ id: uid(), media: c.media, track: 'a2', start: c.start, in: c.in, len: c.len, fadeIn: c.fadeIn, fadeOut: c.fadeOut, gainDb: c.gainDb, link: n.link });
        delete n.gainDb;
      }
      return n;
    });
    clips.push(...sounds);
  } else {
    tracks = (o.tracks as Track[]).filter((t) => t && typeof t.id === 'string' && (t.kind === 'video' || t.kind === 'audio'));
    if (!tracks.length) tracks = defaultTracks();
    const tids = new Set(tracks.map((t) => t.id));
    clips = clips.filter((c) => tids.has(c.track));
  }
  const cv: Project['canvas'] = o.canvas && Number(o.canvas.w) > 0 && Number(o.canvas.h) > 0 ? { w: Math.round(Number(o.canvas.w)), h: Math.round(Number(o.canvas.h)) } : { w: 1920, h: 1080 };
  if (o.canvas && [25, 30, 50, 60].includes(Number(o.canvas.fps))) cv.fps = Number(o.canvas.fps);
  return { format: 'molkefkic-edit', version: 2, name: String(o.name || 'Untitled edit'), tracks, media, clips, range: o.range ?? null, canvas: cv,
    ...(o.duck && typeof o.duck.on === 'boolean' ? { duck: { ...DUCK_DEFAULT, ...o.duck } } : {}),
    ...(o.subs && Array.isArray(o.subs.items) ? { subs: o.subs } : {}) };
}

/** The intervals (in frames) where generators on the picture tracks have line-up tone, merged. */
export function toneSpans(p: Project): [number, number][] {
  const spans = p.clips.filter((c) => c.tone && !isAudioTrack(p, c.track)).map((c) => [c.start, endOf(c)] as [number, number]).sort((a, b) => a[0] - b[0]);
  const out: [number, number][] = [];
  for (const s of spans) { const l = out[out.length - 1]; if (l && s[0] <= l[1]) l[1] = Math.max(l[1], s[1]); else out.push([...s]); }
  return out;
}

/** The sound tracks that play: all but the muted ones, or only the soloed ones when any is soloed. */
export function audible(p: Project): Set<TrackId> {
  const au = audioTracks(p), solo = au.some((t) => t.solo);
  return new Set(au.filter((t) => (solo ? t.solo : !t.mute)).map((t) => t.id));
}
/** The level (dB) a volume line gives at frame t: straight between its points, held flat before the first and after
 *  the last; 0 with no points. */
export function volAt(pts: VolPoint[] | undefined, t: number): number {
  if (!pts?.length) return 0;
  if (t <= pts[0].t) return pts[0].db;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    if (t <= b.t) return b.t === a.t ? b.db : a.db + (b.db - a.db) * (t - a.t) / (b.t - a.t);
  }
  return pts[pts.length - 1].db;
}
/** Where a voice is speaking (programme frames): every sounding clip on a voice track, overlapping ones joined. */
export function voiceSpans(p: Project): [number, number][] {
  const on = audible(p), voice = new Set(p.tracks.filter((t) => t.role === 'voice' && on.has(t.id)).map((t) => t.id));
  const sp = p.clips.filter((c) => voice.has(c.track)).map((c) => [c.start, endOf(c)] as [number, number]).sort((a, b) => a[0] - b[0]);
  const out: [number, number][] = [];
  for (const [a, b] of sp) { const l = out[out.length - 1]; if (l && a <= l[1]) l[1] = Math.max(l[1], b); else out.push([a, b]); }
  return out;
}
/** The ducking as a volume line in programme frames (empty when off or nothing speaks). Two voices closer together
 *  than the ramps down and up stay ducked between them, so the music doesn't pump. */
export function duckLine(p: Project): VolPoint[] {
  const d = p.duck;
  if (!d?.on || !d.db) return [];
  const gap = d.attack + d.release, sp: [number, number][] = [];
  for (const [a, b] of voiceSpans(p)) { const l = sp[sp.length - 1]; if (l && a - l[1] < gap) l[1] = b; else sp.push([a, b]); }
  return sp.flatMap(([a, b]) => [{ t: a - d.attack, db: 0 }, { t: a, db: d.db }, { t: b, db: d.db }, { t: b + d.release, db: 0 }]);
}
/** A piece's volume line (frames from the piece's start), from its clip's own line and the ducking on music tracks;
 *  undefined when it stays at 0 dB throughout. */
function partVol(p: Project, c: Clip, duck: VolPoint[], ss: number, ee: number): VolPoint[] | undefined {
  const own = c.vol?.length ? c.vol.map((q) => ({ t: c.start + q.t, db: q.db })) : [];
  const dk = trackOf(p, c.track)?.role === 'music' ? duck : [];
  if (!own.length && !dk.length) return undefined;
  const ts = [...new Set([ss, ee, ...own.map((q) => q.t), ...dk.map((q) => q.t)].filter((t) => t >= ss && t <= ee))].sort((a, b) => a - b);
  const pts = ts.map((t) => ({ t: t - ss, db: volAt(own, t) + volAt(dk, t) }));
  if (pts.every((q) => q.db === 0)) return undefined;
  // drop points in the middle of a straight run (fewer for FFmpeg to follow)
  return pts.filter((q, i) => i === 0 || i === pts.length - 1 || Math.abs((pts[i - 1].db + (pts[i + 1].db - pts[i - 1].db) * (q.t - pts[i - 1].t) / (pts[i + 1].t - pts[i - 1].t)) - q.db) > 1e-9);
}
/** One piece of sound in the programme: which media, where it plays (programme frames), from where in the media
 *  (frames), its level and fades (frames). `curve`: 'power' for a crossfade on a join (equal power, so the sound
 *  doesn't dip in the middle), else straight. The preview's sound and the export's FFmpeg mix both play these. */
export interface SoundPart { clip: Clip; media: Media; at: number; from: number; dur: number; gainDb: number; fadeIn: number; fadeOut: number; inCurve?: 'power'; outCurve?: 'power'; vol?: VolPoint[] }
export function soundPlan(p: Project, from = 0, to = Infinity): SoundPart[] {
  const media = new Map(p.media.map((m) => [m.id, m]));
  const on = audible(p), duck = duckLine(p);
  const out: SoundPart[] = [];
  for (const c of p.clips) {
    if (!on.has(c.track)) continue;
    const m = media.get(c.media);
    if (!m || (m.kind !== 'sound' && !(m.kind === 'video' && m.audio))) continue;
    let s = c.start, e = endOf(c), inF = c.in, fi = c.fadeIn, fo = c.fadeOut;
    let inCurve: 'power' | undefined, outCurve: 'power' | undefined;
    // a join with the clip before: both run across the join's span, crossfading
    if (c.join && c.join.len > 0 && before(p, c)) {
      const [a] = joinSpan(c), back = Math.min(c.start - a, inF);
      s -= back; inF -= back; fi = c.start - s + (joinSpan(c)[1] - c.start); inCurve = 'power';
    }
    const nx = after(p, c);
    if (nx?.join && nx.join.len > 0) {
      const [, b] = joinSpan(nx), more = m.frames > 0 ? Math.min(b - e, Math.max(0, m.frames - (inF + (e - s)))) : b - e;
      fo = (e - joinSpan(nx)[0]) + more; e += more; outCurve = 'power';
    }
    const ss = Math.max(s, from), ee = Math.min(e, to);
    if (ee <= ss) continue;
    out.push({ clip: c, media: m, at: ss, from: inF + (ss - s), dur: ee - ss, gainDb: c.gainDb ?? 0,
      fadeIn: ss === s ? Math.min(fi, e - s) : 0, fadeOut: ee === e ? Math.min(fo, e - s) : 0,
      ...(inCurve && ss === s ? { inCurve } : {}), ...(outCurve && ee === e ? { outCurve } : {}) });
    const vol = partVol(p, c, duck, ss, ee);
    if (vol) out[out.length - 1].vol = vol;
  }
  return out;
}
