// MUSIC tab (MolkeFKIC, 4 Dec 2026): a tune as data. A band of instruments; each has blocks (patterns: Intro, Verse,
// Chorus...) placed on the song by bar. Copies of a block stay linked (change the notes in one Verse and every Verse
// changes) until you make one its own. The tune turns into a Song for the period music engine (src/audio/music/),
// which plays it offline and deterministically. Also: the era bands, a library jingle opened as blocks, and a
// Standard MIDI File for other programs.
import type { Song, Track, Note, Hit, TrackFx } from '../audio/music/song';
import type { DrumKit, DrumName } from '../audio/music/drums';
import { PATCH_NAMES } from '../audio/music/patches';
import { STYLES, IRISH, ERAS, Era } from '../audio/music/library';
import { Shape, SHAPE_DEFAULT } from '../audio/music/shape';

export type Role = 'drums' | 'bass' | 'pad' | 'keys' | 'stab' | 'lead' | 'choir' | 'other';
export interface Pattern { id: string; name: string; bars: number; notes: Note[]; hits: Hit[] }
export interface Place { id: string; p: string; bar: number }
export interface Inst {
  id: string; name: string; role: Role; kind: 'synth' | 'drums'; patch?: string; kit?: DrumKit;
  shape: Shape; room: number; gainDb: number; pan: number; mute: boolean; solo: boolean; fx?: TrackFx;
  patterns: Pattern[]; places: Place[];
}
export type EraPick = Era | 'irish';
export interface Tune { v: 1; name: string; bpm: number; root: number; scale: 'major' | 'minor'; era: EraPick; swing: number; insts: Inst[] }

export const BEATS = 4;
export const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const SCALES = { major: [0, 2, 4, 5, 7, 9, 11], minor: [0, 2, 3, 5, 7, 8, 10] };
export const inKey = (t: Tune, m: number) => SCALES[t.scale].includes(((m - t.root) % 12 + 12) % 12);
export const SECTION_NAMES = ['Intro', 'Verse', 'Chorus', 'Bridge', 'Break', 'Sting', 'Outro'];
export const SECTION_COLOURS: Record<string, string> = { Intro: '#ef62ce', Verse: '#00ff11', Chorus: '#ffd400', Bridge: '#9ef0ff', Break: '#ff8a3a', Sting: '#6ec6ff', Outro: '#c9a0ff', Part: '#e0e0e0' };
export const colourOf = (name: string) => SECTION_COLOURS[name] ?? SECTION_COLOURS[SECTION_NAMES.find((s) => name.startsWith(s)) ?? 'Part'] ?? '#e0e0e0';
export const ERA_PICKS: [EraPick, string][] = [...ERAS.map((e) => [e, e] as [EraPick, string]), ['irish', 'Irish']];

let n = 0;
export const uid = (p = 'x') => `${p}${Date.now().toString(36)}${(n++).toString(36)}`;

/** The drums a beat grid shows first (the rest under "More drums"). */
export const MAIN_DRUMS: DrumName[] = ['kick', 'snare', 'clap', 'chh', 'ohh', 'tomL', 'tomH', 'crash'];
export const DRUM_LABEL: Record<DrumName, string> = { kick: 'Kick', snare: 'Snare', clap: 'Clap', rim: 'Rim', chh: 'Hat', ohh: 'Open hat', crash: 'Crash', ride: 'Ride', tomL: 'Low tom', tomM: 'Mid tom', tomH: 'High tom', cowbell: 'Cowbell', tamb: 'Tambourine', shaker: 'Shaker', conga: 'Conga', timpani: 'Timpani' };
export const KIT_NAMES: Record<DrumKit, string> = { analog808: 'Drum machine (808 type)', analog909: 'Drum machine (909 type)', linn: 'Sampled kit (Linn type)', sp1200: 'Sampler groove (SP-1200 type)', acoustic: 'Real kit' };
export const ROLE_ICON: Record<Role, string> = { drums: '🥁', bass: '🎸', pad: '☁', keys: '🎹', stab: '🎺', lead: '🎶', choir: '🎤', other: '🔔' };
export const ROLE_NAME: Record<Role, string> = { drums: 'Drums', bass: 'Bass', pad: 'Pad', keys: 'Keys', stab: 'Brass / stabs', lead: 'Lead', choir: 'Choir', other: 'Extra' };

/** The era's band (the library's own style table: the gear the research names for each period). */
export function eraBand(e: EraPick) {
  const st = e === 'irish' ? { ...STYLES['1988-92'], ...IRISH } : STYLES[e];
  return {
    bpm: st.bpm ?? 120, swing: st.swing ?? 0, reverb: st.reverb ?? STYLES['1986-88'].reverb,
    drums: st.kit ?? 'linn', bass: st.bass ?? 'Saw Bass', pad: st.pad ?? 'Juno Pad', keys: st.keys ?? 'FM Tine Piano', stab: st.stab ?? 'Poly Brass', lead: st.lead ?? 'Mono Lead', choir: 'Choir Aah',
    fx: { pad: st.padFx, keys: st.keysFx, stab: st.stabFx } as Partial<Record<Role, TrackFx | undefined>>,
    about: e === 'irish' ? 'Irish flavour: tin whistle and drawbar organ over a real kit.' : (st.about ?? '').replace(/\s*\([A-Z]{2,3}\.[a-z0-9_]+\)/g, '').replace(/,\s*[A-Z]{2,3}\.[a-z0-9_]+/g, ''), // spec ids out of the hint
  };
}
/** Which instruments a role offers first in an era (all instruments are always available underneath). */
export function patchFor(role: Role, e: EraPick): string { const b = eraBand(e) as unknown as Record<string, string>; return (role !== 'drums' && role !== 'other' ? b[role] : undefined) ?? PATCH_NAMES[0]; }

export function newInst(role: Role, e: EraPick, name = ROLE_NAME[role]): Inst {
  const b = eraBand(e);
  const base: Inst = { id: uid('i'), name, role, kind: role === 'drums' ? 'drums' : 'synth', shape: { ...SHAPE_DEFAULT }, room: role === 'drums' ? 0.12 : 0.25, gainDb: role === 'drums' ? -2 : role === 'bass' ? -3 : -7, pan: 0, mute: false, solo: false, patterns: [], places: [], fx: b.fx[role] ? { ...b.fx[role] } : undefined };
  if (role === 'drums') base.kit = b.drums; else base.patch = patchFor(role, e);
  return base;
}
/** A new tune: drums with a starter beat, bass, keys and strings, each with an empty Verse at bar 1. */
export function newTune(e: EraPick = '1986-88'): Tune {
  const b = eraBand(e);
  const t: Tune = { v: 1, name: 'My tune', bpm: b.bpm, root: 0, scale: 'major', era: e, swing: b.swing, insts: [newInst('drums', e), newInst('bass', e), newInst('keys', e), newInst('pad', e, 'Strings')] };
  for (const i of t.insts) {
    const p: Pattern = { id: uid('p'), name: 'Verse', bars: 2, notes: [], hits: [] };
    if (i.kind === 'drums') for (let s = 0; s < 32; s += 2) p.hits.push(...(s % 8 === 0 ? [{ t: s / 4, drum: 'kick' as DrumName, v: 0.9 }] : []), ...(s % 8 === 4 ? [{ t: s / 4, drum: 'snare' as DrumName, v: 0.9 }] : []), { t: s / 4, drum: 'chh', v: s % 4 ? 0.55 : 0.75 });
    i.patterns.push(p); i.places.push({ id: uid('b'), p: p.id, bar: 0 });
  }
  return t;
}

/** Use the era's machines for every instrument (by its role); notes stay. */
export function applyEra(t: Tune, e: EraPick) {
  const b = eraBand(e); t.era = e; t.swing = b.swing;
  for (const i of t.insts) {
    if (i.role === 'drums') i.kit = b.drums;
    else if (i.role !== 'other') { i.patch = patchFor(i.role, e); i.fx = b.fx[i.role] ? { ...b.fx[i.role] } : i.fx; }
  }
}

export const tuneBars = (t: Tune) => Math.max(1, ...t.insts.flatMap((i) => i.places.map((pl) => pl.bar + (i.patterns.find((p) => p.id === pl.p)?.bars ?? 1))));
const soloOn = (t: Tune) => t.insts.some((i) => i.solo);

/** The tune as a Song for the engine. `fromBar`/`toBar` render just part of it (a block being looped). */
export function toSong(t: Tune, fromBar = 0, toBar = tuneBars(t)): Song {
  const solo = soloOn(t), b0 = fromBar * BEATS, b1 = toBar * BEATS;
  const tracks: Track[] = t.insts.map((i) => {
    const notes: Note[] = [], hits: Hit[] = [];
    for (const pl of i.places) {
      const p = i.patterns.find((x) => x.id === pl.p); if (!p) continue;
      const at = pl.bar * BEATS, len = p.bars * BEATS;
      for (const no of p.notes) if (no.t < len && at + no.t >= b0 && at + no.t < b1) notes.push({ ...no, t: at + no.t - b0, d: Math.min(no.d, len - no.t) });
      for (const h of p.hits) if (h.t < len && at + h.t >= b0 && at + h.t < b1) hits.push({ ...h, t: at + h.t - b0 });
    }
    const fx: TrackFx = { ...(i.fx ?? {}), reverb: i.room };
    return { name: i.name, kind: i.kind, patch: i.patch, kit: i.kit, notes: i.kind === 'synth' ? notes : undefined, hits: i.kind === 'drums' ? hits : undefined,
      gainDb: i.gainDb, pan: i.pan, mute: i.mute || (solo && !i.solo), fx, shape: { ...i.shape } };
  });
  return { name: t.name, bpm: t.bpm, beatsPerBar: BEATS, bars: Math.max(1, toBar - fromBar), swing: t.swing, humanize: 0.4, tracks, reverb: eraBand(t.era).reverb, master: { tape: false, comp: true }, seed: 1 };
}

/** A library jingle (or any Song) as a tune: each part becomes an instrument with one block holding all its notes. */
export function fromSong(s: Song, name: string): Tune {
  const roleOf = (tr: Track): Role => tr.kind === 'drums' ? 'drums' : /bass/i.test(tr.name) ? 'bass' : /pad/i.test(tr.name) ? 'pad' : /keys/i.test(tr.name) ? 'keys' : /stab|brass/i.test(tr.name) ? 'stab' : /choir/i.test(tr.name) ? 'choir' : /logo|lead/i.test(tr.name) ? 'lead' : 'other';
  const bars = Math.max(1, Math.ceil(s.bars * s.beatsPerBar / BEATS));
  return { v: 1, name, bpm: s.bpm, root: 0, scale: 'major', era: '1986-88', swing: s.swing ?? 0,
    insts: s.tracks.filter((tr) => (tr.notes?.length ?? 0) + (tr.hits?.length ?? 0) > 0).map((tr) => {
      const p: Pattern = { id: uid('p'), name: 'Part', bars, notes: (tr.notes ?? []).map((x) => ({ ...x, m: x.m + (tr.transpose ?? 0) })), hits: (tr.hits ?? []).map((x) => ({ ...x })) };
      return { id: uid('i'), name: tr.name, role: roleOf(tr), kind: tr.kind, patch: tr.patch, kit: tr.kit, shape: { ...(tr.shape ?? SHAPE_DEFAULT) }, room: tr.fx.reverb ?? 0.2,
        gainDb: tr.gainDb, pan: tr.pan, mute: !!tr.mute, solo: false, fx: { ...tr.fx }, patterns: [p], places: [{ id: uid('b'), p: p.id, bar: 0 }] };
    }) };
}

/** Make a tune read from a file or storage safe to use. */
export function cleanTune(x: unknown): Tune | null {
  const t = x as Tune;
  if (!t || t.v !== 1 || !Array.isArray(t.insts)) return null;
  t.bpm = Math.min(220, Math.max(40, +t.bpm || 120)); t.root = ((+t.root || 0) % 12 + 12) % 12; t.scale = t.scale === 'minor' ? 'minor' : 'major';
  if (!ERA_PICKS.some(([e]) => e === t.era)) t.era = '1986-88';
  for (const i of t.insts) { i.shape = { ...SHAPE_DEFAULT, ...(i.shape ?? {}) }; i.patterns ??= []; i.places ??= []; if (i.kind === 'synth' && !PATCH_NAMES.includes(i.patch ?? '')) i.patch = PATCH_NAMES[0]; }
  return t;
}

// ---------- Standard MIDI File (type 1, 480 ticks a beat) ----------
const GM_DRUM: Record<DrumName, number> = { kick: 36, snare: 38, clap: 39, rim: 37, chh: 42, ohh: 46, crash: 49, ride: 51, tomL: 45, tomM: 47, tomH: 50, cowbell: 56, tamb: 54, shaker: 70, conga: 63, timpani: 41 };
const GM_PROGRAM: Record<string, number> = { 'FM Tine Piano': 4, 'FM Slap Bass': 36, 'FM Brass': 62, 'FM Bells': 14, 'FM Marimba': 12, 'FM Glass Pad': 92, 'FM Clav': 7, 'Poly Brass': 61, 'Brass Stab': 61, 'String Machine': 50, 'Juno Pad': 89, 'Sub Bass': 38, 'Saw Bass': 38, 'Mono Lead': 81, 'Sync Sweep': 81, 'Noise Riser': 122, 'Sweep Down': 122, 'Zap': 102, 'Pluck': 45, 'Drawbar Organ': 16, 'Choir Aah': 52, 'Tin Whistle': 78, 'Piano': 0, 'Sine Pip': 80 };
/** The tune's notes for Cakewalk or any other music program: one track per instrument, drums on channel 10. */
export function toMidi(t: Tune): Uint8Array {
  const song = toSong(t), PPQ = 480;
  const vlq = (v: number) => { const b = [v & 0x7f]; while ((v >>= 7)) b.unshift((v & 0x7f) | 0x80); return b; };
  const text = (s: string) => Array.from(new TextEncoder().encode(s));
  const chunk = (id: string, body: number[]) => [...text(id), (body.length >>> 24) & 255, (body.length >>> 16) & 255, (body.length >>> 8) & 255, body.length & 255, ...body];
  const tracks: number[][] = [];
  const us = Math.round(60e6 / t.bpm);
  tracks.push([0, 0xff, 0x51, 3, (us >> 16) & 255, (us >> 8) & 255, us & 255, 0, 0xff, 0x58, 4, 4, 2, 24, 8, 0, 0xff, 0x03, ...vlq(text(t.name).length), ...text(t.name), 0, 0xff, 0x2f, 0]);
  let next = 0;
  const chan = () => { if (next % 16 === 9) next++; return next++ % 16; };
  song.tracks.forEach((tr) => {
    const c = tr.kind === 'drums' ? 9 : chan();
    const ev: [number, number[]][] = [];
    if (tr.kind === 'synth') { ev.push([0, [0xc0 | c, GM_PROGRAM[tr.patch ?? ''] ?? 0]]); for (const no of tr.notes ?? []) { const m = Math.max(0, Math.min(127, no.m)), v = Math.max(1, Math.min(127, Math.round(no.v * 127))); ev.push([Math.round(no.t * PPQ), [0x90 | c, m, v]], [Math.round((no.t + no.d) * PPQ), [0x80 | c, m, 0]]); } }
    else for (const h of tr.hits ?? []) { const m = GM_DRUM[h.drum] ?? 38, v = Math.max(1, Math.min(127, Math.round(h.v * 127))); ev.push([Math.round(h.t * PPQ), [0x99, m, v]], [Math.round(h.t * PPQ) + PPQ / 8, [0x89, m, 0]]); }
    ev.sort((a, b) => a[0] - b[0] || (a[1][0] & 0xf0) - (b[1][0] & 0xf0));
    const body: number[] = [0, 0xff, 0x03, ...vlq(text(tr.name).length), ...text(tr.name)];
    let last = 0; for (const [tk, e] of ev) { body.push(...vlq(tk - last), ...e); last = tk; }
    body.push(0, 0xff, 0x2f, 0); tracks.push(body);
  });
  const head = chunk('MThd', [0, 1, (tracks.length >> 8) & 255, tracks.length & 255, PPQ >> 8, PPQ & 255]);
  return new Uint8Array([...head, ...tracks.flatMap((b) => chunk('MTrk', b))]);
}
