// MUSIC: the sound library. Every item is NEWLY COMPOSED here by rules taken from how period jingles, idents, news
// themes and library music were made (docs/audio/research-radio-and-music-1982-1998.md, sections 1 and 4):
//  - a jingle package is a set of CUTS sharing one LOGO: a short melody on the (sung) station name (JAM's terms)
//  - cuts are fitted to airtime: whole bars that fill the seconds exactly, the tempo nudged to fit (Pync Brothers, 1988)
//  - library music is built in ~15 s blocks (LB.block), ends on a clean BUTTON chord, never a fade (KPM, 1986)
//  - each bed has an UNDERSCORE version without the melody, for talking over (KPM, 1986)
//  - closes come in 60/30/15/10 s cut-downs (LB.cuts); the jingle choir is a 5-voice close-harmony stack (LB.voices)
//  - instruments and studio sounds by era (synths, drum machines, samplers and reverbs from the spec rows)
// The harmony habits (sus4 lift into the logo, I-bVII-IV-I, a whole-step key change for the last logo, 120-135 bpm)
// are NOT sourced: they are the usual habits, labelled as design assumptions (gap R1). No real jingle is copied.
// Items are recipes: the Song is built only when an item is previewed or used, so the library is cheap to list.
import type { Song, Track, Note, Hit, Crush } from './song';
import type { DrumKit, DrumName } from './drums';
import type { ReverbOpts } from './fx';
import { mspec } from './spec';

export type Era = '1982-85' | '1986-88' | '1988-92' | '1993-98';
export const ERAS: Era[] = ['1982-85', '1986-88', '1988-92', '1993-98'];
export interface LibItem {
  id: string; name: string; group: string; era: Era; seconds: number; bpm: number; key: string;
  /** what it is and how it was built, shown in the browser */
  about: string;
  song: () => Song;
}

// ---------- a tiny deterministic random source ----------
function rng(seed: number) { let s = (seed * 2654435761) >>> 0 || 1; return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }; }
const pick = <T,>(r: () => number, a: T[]) => a[Math.floor(r() * a.length) % a.length];

// ---------- harmony ----------
const NOTE = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
type Q = 'maj' | 'min' | 'sus4' | 'add9';
type Chord = [number, Q];   // root in semitones above the key, quality
const TRIAD: Record<Q, number[]> = { maj: [0, 4, 7], min: [0, 3, 7], sus4: [0, 5, 7], add9: [0, 4, 7, 14] };
/** Progressions in common use (design assumptions, gap R1). */
const PROGS: Record<string, Chord[]> = {
  'I-IV-V-I': [[0, 'maj'], [5, 'maj'], [7, 'maj'], [0, 'maj']],
  'I-vi-IV-V': [[0, 'maj'], [9, 'min'], [5, 'maj'], [7, 'maj']],
  'I-bVII-IV-I': [[0, 'maj'], [10, 'maj'], [5, 'maj'], [0, 'maj']],
  'vi-IV-I-V': [[9, 'min'], [5, 'maj'], [0, 'maj'], [7, 'maj']],
  'I-iii-IV-V': [[0, 'maj'], [4, 'min'], [5, 'maj'], [7, 'maj']],
  'IV-I-V-vi': [[5, 'maj'], [0, 'maj'], [7, 'maj'], [9, 'min']],
};
/** Minor-key drama for news themes (i-bVI-bVII-i), relative to a minor root. */
const NEWS_PROG: Chord[] = [[0, 'min'], [8, 'maj'], [10, 'maj'], [0, 'min']];
/** The logo's lift: IV, then Vsus4 resolving to V, landing on I for the button (assumption, gap R1). */
const LOGO_CHORDS: [number, Chord][] = [[0, [5, 'maj']], [2, [7, 'sus4']], [3, [7, 'maj']], [4, [0, 'maj']]];

function voicing(key: number, [root, q]: Chord, lo = 55): number[] {
  return TRIAD[q].map((iv) => { let m = key + root + iv; while (m < lo) m += 12; while (m >= lo + 12 + (iv > 12 ? 12 : 0)) m -= 12; return m; }).sort((a, b) => a - b);
}
const bassNote = (key: number, [root]: Chord) => { let m = 36 + ((key + root) % 12); if (m > 43) m -= 12; return m; };

// ---------- styles (era instrument palettes, from the gear the research names for each period) ----------
export interface Style {
  era: Era; bpm: number; kit: DrumKit; groove: 'pop' | 'gated' | 'house' | 'swing' | 'rock';
  bass: string; pad: string; keys: string; stab: string; lead: string;
  padFx: Track['fx']; keysFx: Track['fx']; stabFx: Track['fx']; reverb: ReverbOpts; swing?: number;
  about: string;
}
const plate = (decayS: number): ReverbOpts => ({ type: 'plate', size: 0.9, decayS, damp: 0.35, predelayMs: 12 });
const hall = (decayS: number): ReverbOpts => ({ type: 'hall', size: 1.1, decayS, damp: 0.45, predelayMs: 24 });
const room = (decayS: number): ReverbOpts => ({ type: 'room', size: 0.6, decayS, damp: 0.5, predelayMs: 6 });
/** MPC60-style swing (SM.mpc60 swing range 50-75%; 58% here) as this app's swing amount. */
const mpcSwing = (pct: number) => (2 * pct / 100 - 1) / 0.33;

export const STYLES: Record<Era, Style> = {
  '1982-85': { era: '1982-85', bpm: 120, kit: 'linn', groove: 'pop', bass: 'Saw Bass', pad: 'Juno Pad', keys: 'String Machine', stab: 'Poly Brass', lead: 'Mono Lead',
    padFx: { chorus: 'II', reverb: 0.25 }, keysFx: { chorus: 'I', reverb: 0.3 }, stabFx: { chorus: 'I', reverb: 0.3 }, reverb: plate(2.2),
    about: 'Early 80s: analogue polysynth brass and pads with chorus, a LinnDrum-type 8-bit kit (SM.linn), plate reverb.' },
  '1986-88': { era: '1986-88', bpm: 124, kit: 'linn', groove: 'gated', bass: 'FM Slap Bass', pad: 'FM Glass Pad', keys: 'FM Tine Piano', stab: 'FM Brass', lead: 'FM Brass',
    padFx: { reverb: 0.3 }, keysFx: { chorus: 'I', reverb: 0.25 }, stabFx: { reverb: 0.3 }, reverb: hall(2.4),
    about: 'Mid 80s: DX7-type FM piano, bass and brass (with the DX7 converter, MU.dx7_dac), gated non-linear reverb on the snare (FX.gated_reverb).' },
  '1988-92': { era: '1988-92', bpm: 122, kit: 'analog909', groove: 'house', bass: 'Sub Bass', pad: 'String Machine', keys: 'Piano', stab: 'Brass Stab', lead: 'Choir Aah',
    padFx: { reverb: 0.3 }, keysFx: { reverb: 0.25 }, stabFx: { crush: 'fairlight', reverb: 0.3 }, reverb: hall(1.8),
    about: 'Late 80s and early 90s: workstation piano and strings, a 909-type kit with 6-bit hats (DR.909_cymbal_bits), orchestra-hit stabs through an 8-bit converter.' },
  '1993-98': { era: '1993-98', bpm: 96, kit: 'sp1200', groove: 'swing', bass: 'Sub Bass', pad: 'Juno Pad', keys: 'FM Tine Piano', stab: 'Brass Stab', lead: 'FM Bells', swing: mpcSwing(58),
    padFx: { chorus: 'I', reverb: 0.2 }, keysFx: { crush: 's900', reverb: 0.2 }, stabFx: { crush: 'emulator', reverb: 0.2 }, reverb: room(1.2),
    about: 'Mid 90s: a 12-bit 26 kHz sampler groove (SM.sp1200) with MPC-style swing (SM.mpc60), sampled keys through 12-bit converters, a short room.' },
};
/** Irish flavour (for the game): tin whistle and drawbar organ over an acoustic kit. */
export const IRISH: Partial<Style> = { kit: 'acoustic', groove: 'rock', lead: 'Tin Whistle', keys: 'Drawbar Organ', bpm: 112 };

// ---------- drum grooves, 16 steps a bar ----------
const steps = (s: string, drum: DrumName, v = 0.9): Hit[] => [...s].flatMap((c, i) => (c === 'x' ? [{ t: i / 4, drum, v }] : c === 'o' ? [{ t: i / 4, drum, v: v * 0.6 }] : []));
const GROOVES: Record<Style['groove'], Hit[]> = {
  pop: [...steps('x.......x.x.....', 'kick'), ...steps('....x.......x...', 'snare'), ...steps('x.o.x.o.x.o.x.o.', 'chh', 0.7)],
  gated: [...steps('x.......x.......', 'kick'), ...steps('....x.......x...', 'snare', 1), ...steps('x.x.x.x.x.x.x.x.', 'chh', 0.6), ...steps('............x...', 'clap', 0.5)],
  house: [...steps('x...x...x...x...', 'kick'), ...steps('....x.......x...', 'clap'), ...steps('..x...x...x...x.', 'ohh', 0.6), ...steps('xoxoxoxoxoxoxoxo', 'chh', 0.4)],
  swing: [...steps('x......x..x.....', 'kick'), ...steps('....x.......x...', 'snare', 1), ...steps('x.x.x.x.x.x.x.x.', 'chh', 0.6), ...steps('.......o.......o', 'shaker', 0.5)],
  rock: [...steps('x.....x.x.......', 'kick'), ...steps('....x.......x...', 'snare'), ...steps('x.x.x.x.x.x.x.x.', 'chh', 0.6), ...steps('..........o.....', 'tamb', 0.5)],
};

// ---------- the composer ----------
type Section = 'intro' | 'logo' | 'bed' | 'button' | 'break';
interface Plan {
  name: string; style: Style; key: number; minor?: boolean; bars: number; bpm: number; seed: number;
  sections: Section[];           // one per bar
  prog: Chord[]; logo: Note[];   // logo: 2 bars (8 beats), relative to the key, starting at beat 0
  melody: boolean; choir: boolean; keyChangeBar?: number; riserBefore?: number[]; hitOnButton: 'crash' | 'timpani' | 'orch';
  news?: boolean;
}

/** The package's logo: 4 to 6 notes over IV - Vsus4 - V - I, rising to the root or third on the button. */
function makeLogo(seed: number): Note[] {
  const r = rng(seed * 31 + 7);
  const rhythms = [[0, 1, 1.5, 2, 3], [0, 0.5, 1, 2], [0.5, 1, 1.5, 2.5, 3], [0, 1, 2, 3], [0, 0.75, 1.5, 2, 2.5, 3]];
  const rh = pick(r, rhythms), notes: Note[] = [];
  let prev = pick(r, [7, 4, 0]) + 12;
  const chordAt = (b: number) => { let c = LOGO_CHORDS[0][1]; for (const [at, ch] of LOGO_CHORDS) if (b >= at) c = ch; return c; };
  rh.forEach((t, i) => {
    const [root, q] = chordAt(t), tones: number[] = [];
    for (let o = 0; o <= 24; o += 12) for (const iv of TRIAD[q]) tones.push(root + iv + o);
    const cands = tones.filter((m) => m >= 5 && m <= 21);
    // mostly rising, chord tones, near the last note
    const up = r() < 0.7 ? 1 : -1;
    const sorted = cands.map((m) => [m, Math.abs(m - (prev + up * 2)) + (m === prev ? 5 : 0)] as [number, number]).sort((a, b) => a[1] - b[1]);
    prev = sorted[0][0];
    notes.push({ t, d: (rh[i + 1] ?? 4) - t, m: prev, v: 0.85 });
  });
  // the button note: a tone of I (root, third or fifth) near the last note, usually just above it
  const ends = [12, 16, 19, 24].map((m) => [m, Math.abs(m - prev - 1) + r() * 2] as [number, number]).sort((a, b) => a[1] - b[1]);
  notes.push({ t: 4, d: 3.5, m: ends[0][0], v: 0.95 });
  return notes;
}

function build(p: Plan): Song {
  const st = p.style, r = rng(p.seed);
  const T = (name: string, kind: Track['kind'], o: Partial<Track>): Track => ({ name, kind, gainDb: 0, pan: 0, fx: {}, ...o });
  const drums = T('Drums', 'drums', { kit: st.kit, hits: [], gainDb: -2, fx: { reverb: 0.15, gated: st.groove === 'gated' } });
  const bass = T('Bass', 'synth', { patch: st.bass, notes: [], gainDb: -3 });
  const pad = T('Pad', 'synth', { patch: st.pad, notes: [], gainDb: -9, fx: st.padFx });
  const keys = T('Keys', 'synth', { patch: st.keys, notes: [], gainDb: -8, pan: -0.3, fx: st.keysFx });
  const stab = T('Stabs', 'synth', { patch: st.stab, notes: [], gainDb: -6, pan: 0.25, fx: st.stabFx });
  const lead = T('Logo', 'synth', { patch: st.lead, notes: [], gainDb: -3, fx: { reverb: 0.3, echo: st.era === '1982-85' ? 0.25 : 0 } });
  const choir = T('Choir (5 voices)', 'synth', { patch: 'Choir Aah', notes: [], gainDb: -4, fx: { reverb: 0.35, chorus: 'I' } });
  const fx = T('FX', 'synth', { patch: 'Noise Riser', notes: [], gainDb: -10, fx: { reverb: 0.2 } });
  const timp = T('Timpani', 'drums', { kit: 'acoustic', hits: [], gainDb: -4, fx: { reverb: 0.3 } });
  const voices = mspec.arr('LB.voices', 'voices');
  const nVoices = voices[voices.length - 1];   // the 5-voice group
  const keyAt = (bar: number) => p.key + (p.keyChangeBar !== undefined && bar >= p.keyChangeBar ? 2 : 0);
  let logoCount = 0;
  for (let b = 0; b < p.bars; b++) {
    const sec = p.sections[b], k = keyAt(b), t0 = b * 4;
    if (sec === 'bed' || sec === 'intro' || sec === 'break') {
      const ch = p.prog[b % p.prog.length];
      // pad: the chord held; bass: the groove; keys: a rhythm figure; drums (not in the intro's first bar)
      for (const m of voicing(k, ch)) pad.notes!.push({ t: t0, d: 3.9, m, v: 0.6 });
      const bpat = st.groove === 'house' ? [0.5, 1.5, 2.5, 3.5] : st.groove === 'swing' ? [0, 1.75, 2.5] : [0, 1.5, 2, 3];
      for (const bt of bpat) bass.notes!.push({ t: t0 + bt, d: 0.45, m: bassNote(k, ch) + (bt === 2 && st.groove === 'pop' ? 12 : 0), v: 0.8 });
      if (sec !== 'break') {
        const kpat = st.groove === 'house' ? [0.5, 1.5, 2.5, 3.5] : [1, 2.5, 3];
        for (const bt of kpat) for (const m of voicing(k, ch, 60)) keys.notes!.push({ t: t0 + bt, d: 0.4, m, v: 0.55 });
      }
      if (sec !== 'intro' || b > 0) for (const h of GROOVES[st.groove]) drums.hits!.push({ ...h, t: t0 + h.t, v: h.v * (sec === 'break' ? 0.6 : 1) });
      if (p.news && sec === 'bed') for (let s = 0; s < 16; s += 2) keys.notes!.push({ t: t0 + s / 4, d: 0.2, m: k + 12 + p.prog[b % p.prog.length][0] % 12 + 12, v: s % 4 ? 0.4 : 0.6 }); // the news ostinato
      if (p.melody && sec === 'bed' && b % 4 === 3) for (const m of voicing(k, ch, 64)) stab.notes!.push({ t: t0 + 3.5, d: 0.3, m, v: 0.7 }); // a fill stab
    }
    if (sec === 'logo' && b + 1 < p.bars) {
      // two bars: the logo chords as brass stabs and pad, the logo melody (lead or choir), then the button bar
      for (const [at, ch] of LOGO_CHORDS) {
        if (at >= 4) continue;
        const d = (LOGO_CHORDS.find(([a]) => a > at)?.[0] ?? 4) - at;
        for (const m of voicing(k, ch)) pad.notes!.push({ t: t0 + at, d: d - 0.05, m, v: 0.7 });
        for (const m of voicing(k, ch, 62)) stab.notes!.push({ t: t0 + at, d: Math.min(0.5, d - 0.05), m, v: 0.85 });
        bass.notes!.push({ t: t0 + at, d: d - 0.1, m: bassNote(k, ch), v: 0.85 });
      }
      for (const h of GROOVES[st.groove].filter((h) => h.drum !== 'kick' || h.t < 1)) drums.hits!.push({ ...h, t: t0 + h.t, v: h.v * 0.8 });
      drums.hits!.push({ t: t0 + 3.5, drum: 'snare', v: 0.7 }, { t: t0 + 3.75, drum: 'snare', v: 0.9 }); // the fill into the name
      for (const n of p.logo) {
        if (n.t >= 4) continue;
        if (p.melody) lead.notes!.push({ ...n, t: t0 + n.t, m: n.m + k + 60 - 12 });
        if (p.choir) for (let vI = 0; vI < nVoices; vI++) { const ch = LOGO_CHORDS.filter(([a]) => a <= n.t).pop()![1]; const vs = voicing(k, ch, 55); const m = vI === 0 ? n.m + k + 60 - 12 : vs[(vI - 1) % vs.length] + (vI > 3 ? 12 : 0); choir.notes!.push({ t: t0 + n.t, d: n.d, m, v: 0.7 }); }
      }
      logoCount++;
      p.sections[b + 1] = 'button';
      b++;
    }
    if (p.sections[b] === 'button') {
      const tb = b * 4, kb = keyAt(b), I: Chord = p.minor ? [0, 'min'] : [0, 'maj'];
      const last = p.logo[p.logo.length - 1];
      const hold = Math.max(1.5, (p.bars - b) * 4 - 0.25);
      for (const m of voicing(kb, I)) { pad.notes!.push({ t: tb, d: hold, m, v: 0.8 }); stab.notes!.push({ t: tb, d: 0.6, m: m + 12, v: 0.95 }); }
      bass.notes!.push({ t: tb, d: Math.min(hold, 2), m: bassNote(kb, I), v: 0.95 });
      if (p.melody) lead.notes!.push({ t: tb, d: Math.min(hold, last.d), m: last.m + kb + 60 - 12, v: last.v });
      if (p.choir) for (const m of [...voicing(kb, I, 55), last.m + kb + 48]) choir.notes!.push({ t: tb, d: Math.min(hold, last.d), m, v: 0.75 });
      drums.hits!.push({ t: tb, drum: 'kick', v: 1 }, { t: tb, drum: 'crash', v: 0.9 });
      if (p.hitOnButton === 'timpani') timp.hits!.push({ t: tb - 0.5, drum: 'timpani', v: 0.6 }, { t: tb - 0.25, drum: 'timpani', v: 0.7 }, { t: tb, drum: 'timpani', v: 1 });
      if (p.hitOnButton === 'orch') for (const m of voicing(kb, I, 60)) stab.notes!.push({ t: tb, d: 0.35, m: m - 12, v: 1 });
    }
  }
  for (const rb of p.riserBefore ?? []) if (rb > 0) fx.notes!.push({ t: rb * 4 - 4, d: 3.8, m: 60, v: 0.7 });
  const tracks = [drums, bass, pad, keys, stab, lead, choir, fx, timp].filter((t) => (t.notes?.length ?? 0) + (t.hits?.length ?? 0) > 0);
  void r;
  return { name: p.name, bpm: p.bpm, beatsPerBar: 4, bars: p.bars, swing: st.swing ?? 0, humanize: 0.4, tracks, reverb: st.reverb, master: { tape: true, comp: true }, style: st.era, year: +st.era.slice(0, 4), seed: p.seed };
}

/** Whole bars that fill `seconds` exactly, nudging the style's tempo (Pync: "fit bars to airtime"). */
function fit(seconds: number, bpm0: number, minBars = 1) {
  const bars = Math.max(minBars, Math.round(seconds * bpm0 / 240));
  return { bars, bpm: Math.round(bars * 240 / seconds * 100) / 100 };
}

// ---------- the catalogue ----------
const PACKAGE_NAMES = ['Hit Radio', 'Breakfast Show', 'Drive Time', 'Night Flight', 'Gold', 'Chart Show', 'Weekend', 'Sport Desk', 'Local News', 'Request Hour', 'Pirate Power', 'Country Hour'];
const IRISH_PACKAGES = ['Céilí Hour', 'Parish Notices', 'Mart Report'];
const KEYS = [0, 2, 3, 5, 7, 8, 10];   // C D Eb F G Ab Bb: the brass-friendly keys

function styleFor(era: Era, irish: boolean): Style {
  return irish ? { ...STYLES[era], ...IRISH, about: `${STYLES[era].about} Irish flavour: tin whistle lead, drawbar organ, acoustic kit.` } as Style : STYLES[era];
}

export function libraryItems(): LibItem[] {
  const items: LibItem[] = [];
  const cuts = mspec.arr('LB.cuts', 'lengths_s'), block = mspec.num('LB.block');
  const sweeper = [mspec.v('LB.sweeper', 'min_s'), mspec.v('LB.sweeper', 'max_s')];
  let seed = 100;
  // 1. jingle packages: every era x every package name; each package's cuts share one logo
  for (const era of ERAS) for (const [pi, pname] of [...PACKAGE_NAMES, ...IRISH_PACKAGES].entries()) {
    const irish = pi >= PACKAGE_NAMES.length, st = styleFor(era, irish), pseed = (seed += 17), key = KEYS[pi % KEYS.length];
    const progName = Object.keys(PROGS)[pi % Object.keys(PROGS).length], prog = PROGS[progName];
    const logo = makeLogo(pseed), group = `Jingle package: ${pname} (${era})`;
    const base = { style: st, key, prog, logo, seed: pseed, hitOnButton: (era === '1988-92' ? 'orch' : 'crash') as Plan['hitOnButton'] };
    const add = (cut: string, seconds: number, sections: (bars: number) => Section[], o: (bars: number) => Partial<Plan> = () => ({}), about = '') => {
      const f = fit(seconds, st.bpm, 3);
      items.push({ id: `pk-${era}-${pi}-${cut}`, name: `${pname}: ${cut}`, group, era, seconds, bpm: f.bpm, key: NOTE[key], about: `${about} ${st.about} Progression ${progName} (assumption, gap R1).`.trim(),
        song: () => build({ name: `${pname} ${cut}`, ...base, bars: f.bars, bpm: f.bpm, sections: sections(f.bars), melody: true, choir: false, ...o(f.bars) }) });
    };
    const ending = (bars: number, lead: Section[]) => [...lead, ...Array(Math.max(0, bars - lead.length - 2)).fill('bed'), 'logo', 'button'].slice(0, bars) as Section[];
    add('Logo :05', 5, (b) => [...Array(Math.max(0, b - 2)).fill('intro'), 'logo', 'button'] as Section[], undefined, 'The logo on its own, the name sung (here played) over the lift to the button.');
    add('Choir logo :05', 5, (b) => [...Array(Math.max(0, b - 2)).fill('intro'), 'logo', 'button'] as Section[], () => ({ choir: true, melody: false }), 'The logo as a 5-voice close-harmony stack (LB.voices), pads not words: import real singers to replace it.');
    add(`Sweeper :${sweeper[1]}`, sweeper[1], (b) => ending(b, ['intro']), (b) => ({ riserBefore: [b - 2] }), 'Between-the-songs sweeper (LB.sweeper): a riser into the logo.');
    add('Donut :30', cuts[1], (b) => ['logo', 'button', ...Array(Math.max(0, b - 4)).fill('bed'), 'logo', 'button'].slice(0, b) as Section[], undefined, 'Logo, a bed to talk over, logo again (the donut).');
    add('Bed :60', cuts[0], (b) => ['intro', ...Array(Math.max(0, b - 3)).fill('bed'), 'logo', 'button'].slice(0, b) as Section[], undefined, 'A full bed ending on the logo and a clean button, no fade.');
    add('Bed :60 underscore', cuts[0], (b) => ['intro', ...Array(Math.max(0, b - 2)).fill('bed'), 'button'].slice(0, b) as Section[], () => ({ melody: false }), 'The same bed without the melody, to talk over (the library "underscore").');
    add('Cut-down :15', cuts[3], (b) => ending(b, ['bed']), undefined, 'Cut-down.');
    add('Cut-down :10', cuts[4], (b) => ending(b, []), undefined, 'Cut-down.');
    add('Big finish :60', cuts[0], (b) => ['intro', ...Array(Math.max(0, b - 5)).fill('bed'), 'logo', 'button', 'logo', 'button'].slice(0, b) as Section[],
      (b) => ({ choir: true, keyChangeBar: b - 2 }), 'Bed, logo, then the last logo a whole step up (assumption, gap R1) with the choir.');
  }
  // 2. TV idents (5-10 s), 3. news themes (60/30/15/10 cut-downs, minor, timpani), 4. library beds (blocks of LB.block)
  for (const era of ERAS) {
    const st = STYLES[era];
    for (let i = 0; i < 8; i++) {
      const s = (seed += 13), key = KEYS[(i * 3) % KEYS.length], seconds = [5, 7, 10][i % 3], f = fit(seconds, st.bpm * 0.8, 2);
      items.push({ id: `id-${era}-${i}`, name: `Ident ${i + 1} (${seconds} s)`, group: `TV idents (${era})`, era, seconds, bpm: f.bpm, key: NOTE[key],
        about: `A station ident: a few notes of signature over a held chord, ending on a button with timpani. ${st.about}`,
        song: () => build({ name: `Ident ${i + 1}`, style: { ...st, groove: st.groove }, key, prog: PROGS['I-IV-V-I'], logo: makeLogo(s), seed: s, bars: f.bars, bpm: f.bpm,
          sections: [...Array(Math.max(0, f.bars - 2)).fill('intro'), 'logo', 'button'] as Section[], melody: true, choir: i % 4 === 3, hitOnButton: 'timpani' }) });
    }
    for (let i = 0; i < 6; i++) {
      const s = (seed += 11), key = [2, 4, 9, 7, 0, 5][i];
      for (const seconds of [cuts[0], cuts[1], cuts[3], cuts[4]]) {
        const f = fit(seconds, st.bpm + 8, 3);
        items.push({ id: `nw-${era}-${i}-${seconds}`, name: `News theme ${i + 1}: ${seconds === cuts[0] ? 'full' : 'close'} :${seconds}`, group: `News themes (${era})`, era, seconds, bpm: f.bpm, key: `${NOTE[key]} minor`,
          about: `A news theme: a minor i-bVI-bVII-i (assumption) under a 16th-note pulse, brass logo, timpani into the button; closes cut to ${cuts.join('/')} s (LB.cuts) so they resolve on time. ${st.about}`,
          song: () => build({ name: `News ${i + 1} :${seconds}`, style: st, key, minor: true, prog: NEWS_PROG, logo: makeLogo(s), seed: s, bars: f.bars, bpm: f.bpm, news: true,
            sections: ['intro', ...Array(Math.max(0, f.bars - 3)).fill('bed'), 'logo', 'button'].slice(0, f.bars) as Section[], melody: true, choir: false, hitOnButton: 'timpani' }) });
      }
    }
    for (let i = 0; i < 6; i++) {
      const s = (seed += 7), key = KEYS[(i * 2 + 1) % KEYS.length], progName = Object.keys(PROGS)[i], blocks = 4, seconds = blocks * block;
      for (const under of [false, true]) {
        const f = fit(seconds, st.bpm - 6, 4);
        items.push({ id: `lb-${era}-${i}-${under ? 'u' : 'f'}`, name: `Library bed ${i + 1} (${seconds} s${under ? ', underscore' : ''})`, group: `Library beds (${era})`, era, seconds, bpm: f.bpm, key: NOTE[key],
          about: `Library music in ${blocks} blocks of about ${block} s (LB.block) so an editor can cut it, a clean button, ${under ? 'and no melody (underscore)' : 'full mix'}. ${st.about} Progression ${progName} (assumption).`,
          song: () => build({ name: `Library bed ${i + 1}`, style: st, key, prog: PROGS[progName], logo: makeLogo(s), seed: s, bars: f.bars, bpm: f.bpm,
            sections: ['intro', ...Array(Math.max(0, f.bars - 3)).fill('bed'), 'logo', 'button'].slice(0, f.bars).map((x, bi) => (bi > 0 && bi % 8 === 7 && x === 'bed' ? 'break' : x)) as Section[], melody: !under, choir: false, hitOnButton: 'crash' }) });
      }
    }
    // 5. stings: two bars, logo and button only
    for (let i = 0; i < 6; i++) {
      const s = (seed += 5), key = KEYS[i % KEYS.length], f = fit(3, st.bpm, 2);
      items.push({ id: `st-${era}-${i}`, name: `Sting ${i + 1}`, group: `Stings (${era})`, era, seconds: 3, bpm: f.bpm, key: NOTE[key], about: `A short sting: logo and button. ${st.about}`,
        song: () => build({ name: `Sting ${i + 1}`, style: st, key, prog: PROGS['I-IV-V-I'], logo: makeLogo(s), seed: s, bars: 2, bpm: f.bpm, sections: ['logo', 'button'], melody: true, choir: false, hitOnButton: i % 2 ? 'orch' : 'timpani' }) });
    }
    // 6. drum loops: 2 bars of the era's groove, plus the other kits
    for (const kit of ['analog808', 'analog909', 'linn', 'sp1200', 'acoustic'] as DrumKit[]) for (const groove of Object.keys(GROOVES) as Style['groove'][]) {
      if (era !== '1982-85') continue;   // loops are era-free: listed once
      const bpm = groove === 'swing' ? 92 : groove === 'house' ? 122 : 116;
      items.push({ id: `lp-${kit}-${groove}`, name: `${kit} ${groove} loop`, group: 'Drum loops', era, seconds: 2 * 240 / bpm, bpm, key: '-', about: `Two bars of a ${groove} groove on the ${kit} kit.`,
        song: () => ({ name: `${kit} ${groove}`, bpm, beatsPerBar: 4, bars: 2, swing: groove === 'swing' ? mpcSwing(58) : 0, humanize: 0.3, reverb: room(0.8), master: { tape: false, comp: false }, seed: 5,
          tracks: [{ name: 'Drums', kind: 'drums', kit, gainDb: 0, pan: 0, fx: { reverb: 0.1, gated: groove === 'gated' }, hits: [...GROOVES[groove], ...GROOVES[groove].map((h) => ({ ...h, t: h.t + 4 }))] }] }) });
    }
  }
  // 7. one-shots: every drum on every kit, and the effects
  const DRUMS: DrumName[] = ['kick', 'snare', 'clap', 'rim', 'chh', 'ohh', 'crash', 'ride', 'tomL', 'tomM', 'tomH', 'cowbell', 'tamb', 'shaker', 'conga', 'timpani'];
  for (const kit of ['analog808', 'analog909', 'linn', 'sp1200', 'acoustic'] as DrumKit[]) for (const d of DRUMS) {
    items.push({ id: `os-${kit}-${d}`, name: `${kit}: ${d}`, group: `One-shots: ${kit}`, era: kit === 'sp1200' ? '1993-98' : kit === 'analog909' ? '1988-92' : '1982-85', seconds: 2, bpm: 120, key: '-',
      about: `One ${d} hit on the ${kit} kit (built from scratch; sampled kits go through their machine's converter).`,
      song: () => ({ name: `${kit} ${d}`, bpm: 120, beatsPerBar: 4, bars: 1, reverb: room(0.5), master: { tape: false, comp: false }, seed: 1, humanize: 0,
        tracks: [{ name: d, kind: 'drums', kit, gainDb: 0, pan: 0, fx: {}, hits: [{ t: 0, drum: d, v: 1 }] }] }) });
  }
  const one = (id: string, name: string, about: string, tr: Partial<Track>, beats = 4, crush: Crush = 'none') => items.push({ id: `fx-${id}`, name, group: 'One-shots: effects', era: '1986-88', seconds: beats / 2, bpm: 120, key: '-', about,
    song: () => ({ name, bpm: 120, beatsPerBar: 4, bars: Math.ceil(beats / 4), reverb: hall(1.8), master: { tape: false, comp: false }, seed: 2, humanize: 0,
      tracks: [{ name, kind: 'synth', gainDb: 0, pan: 0, fx: { reverb: 0.25, crush }, notes: [], ...tr }] }) });
  one('riser', 'Noise riser', 'A filtered noise sweep up, into a logo or a hit.', { patch: 'Noise Riser', notes: [{ t: 0, d: 3.8, m: 60, v: 0.8 }] });
  one('sweep', 'Sweep down', 'A noise sweep falling away.', { patch: 'Sweep Down', notes: [{ t: 0, d: 3, m: 60, v: 0.8 }] });
  one('zap', 'Zap', 'A falling resonant zap.', { patch: 'Zap', notes: [{ t: 0, d: 0.3, m: 72, v: 0.9 }] }, 2);
  for (const [i, k] of [0, 3, 5, 7, 9].entries()) one(`orch-${i}`, `Orchestra hit in ${NOTE[k]} minor`, 'A brass-and-strings chord stab through an 8-bit converter, the early-80s sampler sound (a stand-in).', { patch: 'Brass Stab', notes: [48, 55, 60, 63, 67].map((m) => ({ t: 0, d: 0.4, m: m + k, v: 1 })) }, 2, 'fairlight');
  for (const [i, k] of [0, 5, 7].entries()) one(`bells-${i}`, `FM bell chime in ${NOTE[k]}`, 'Three FM bell notes falling, DX7-style.', { patch: 'FM Bells', notes: [[0, 79], [0.5, 76], [1, 72]].map(([t, m]) => ({ t, d: 1.5, m: m + k - 7, v: 0.8 })) });
  one('sync', 'Sync sweep', 'An analogue filter sweep on a held note.', { patch: 'Sync Sweep', notes: [{ t: 0, d: 3, m: 48, v: 0.9 }] });
  return items;
}
