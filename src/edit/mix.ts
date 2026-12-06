// EDIT mode: one programme frame as the vision mixer sees it. Takes the layers on air (project.ts programmeAt),
// fetches their pictures (sources.ts in the app, plain pictures in the tests) and hands the engine a 'mix' source.
// The engine then runs each camera picture through its own stages A to F, mixes and keys them, and runs the result
// through the look once.
//
// How the layers become the mixer's input, bottom to top (the same rules the clean preview draws by, gpu.ts):
//  - plain pictures at the bottom are mixed by weight (B over A: B at its level, A at the rest), as the mixer's
//    crosspoints did. An edit made of these alone is exactly the old two-track edit, sum for sum;
//  - captions and graphics at the top, with nothing of their own, are the mixer's keys, laid on last;
//  - everything else lies over what is under it: a picture with a DVE move, a key or shape of its own, a caption in
//    the middle of the stack, a join between two clips done by a DVE, a way in from what is under it.
import type { MixSource, MixLayer, MixKey } from '../chain/engine';
import type { KeyPlanes } from '../chain/extras/caption';
import { keyIn } from '../chain/extras/caption';
import { planes, type Planes } from '../chain/planes';
import { W601, H601 } from '../chain/pal';
import { sequenceFrame } from '../chain/extras/sequence';
import { Project, Media, Clip, programmeAt, picOf, tc, isKeyMedia, videoUp, type DveAt, type Pic, type Layer } from './project';
import { dvePreset } from '../dve/library';
import type { DveUse, LayerOn } from './dvemix';
import { fxAt, type LayerFx } from './layerfx';

/** Where the pictures come from. */
export interface Fetch {
  /** a picture-track source at a frame of its own: scene light for a camera picture, or a signal */
  picture(m: Media, srcFrame: number, clip: Clip): Promise<MixLayer['src']>;
  /** a caption or paint picture's fill and key at a frame of its own */
  key(m: Media, srcFrame: number, clip: Clip): Promise<KeyPlanes>;
}

/** Noise seeds: V1's camera uses the programme frame (as a clip on its own in the TV CHAIN tab does), each track
 *  above a different one, so cameras in a mix have their own noise (V2 = the old picture B's). */
export const SEED_B = 1_000_003;

const stillCache = new Map<string, Planes>();
/** A generator's picture (black, bars, test card, station clock) `t` frames after it starts: the start-up builder's
 *  own signal generators (src/chain/extras/sequence.ts), so the two always agree. */
export function generatorPicture(m: Media, t: number): Planes {
  const g = m.gen ?? { kind: 'black' as const };
  if (g.kind === 'black') return planes(W601, H601);
  const seq = { name: m.name, items: [{ kind: g.kind, seconds: 1e6, tone: false, clock: g.clock }] };
  if (g.kind !== 'clock') {
    // bars and the card are the same every frame: made once
    let p = stillCache.get(g.kind);
    if (!p) { p = sequenceFrame(seq, 0, new Map()); stillCache.set(g.kind, p); }
    return { w: p.w, h: p.h, r: p.r.slice(), g: p.g.slice(), b: p.b.slice() };
  }
  return sequenceFrame(seq, t, new Map());
}

/** A caption or paint picture used as a whole picture: keyed over black, entering after the camera like a still store. */
export function keyOverBlack(k: KeyPlanes): Planes {
  const p = planes(W601, H601);
  keyIn(p, k);
  return p;
}

/** A DVE by its id, at its frame (an id the library no longer has is left out: a plain cut or mix). */
export function dveUse(d: DveAt | undefined): DveUse | undefined {
  const preset = d && dvePreset(d.id);
  return preset && d ? { preset, frame: d.frame, frames: d.frames } : undefined;
}

/** One picture as the plan sees it, before its pictures are fetched. */
export interface Entry extends LayerOn {
  pic: Pic; weight: number; track: string; seed: number; role: 'A' | 'B'; dve?: DveAt; fx?: LayerFx; key: boolean;
}
/** The plan of a frame: the layers in mixer order, the keys laid on last, and the old two-picture DVE transition. */
export interface Plan { layers: Entry[]; keys: Entry[]; transition?: DveAt }

/** How the layers on air at frame f go to the mixer (the rules at the top of this file). */
export function planFrame(p: Project, f: number, prog: Layer[] = programmeAt(p, f)): Plan {
  const seedOf = new Map(videoUp(p).map((t, i) => [t.id, i]));
  const fxOf = (q: Pic) => fxAt(q.clip.xf, q.clip.key, q.t);
  const entry = (q: Pic, track: string, weight: number, extra: Partial<Entry> = {}): Entry => {
    const i = seedOf.get(track) ?? 0, fx = fxOf(q);
    return { pic: q, weight, track, seed: f + i * SEED_B, role: i ? 'B' : 'A', key: isKeyMedia(q.media.kind), ...(q.dve ? { dve: q.dve } : {}), ...(fx ? { fx } : {}), ...extra };
  };
  const plainPic = (q: Pic) => !isKeyMedia(q.media.kind) && !q.dve && !fxOf(q);
  // captions and graphics at the top with nothing of their own: the mixer's keys
  let top = prog.length;
  while (top > 0) { const l = prog[top - 1]; if (l.kind === 'one' && !l.edge && isKeyMedia(l.pic.media.kind) && !fxOf(l.pic)) top--; else break; }
  const keys = prog.slice(top).map((l) => { const q = (l as Extract<Layer, { kind: 'one' }>).pic; return entry(q, l.track, q.level); });
  const body = prog.slice(0, top);
  // the plain pictures at the bottom: mixed by weight, each hidden by the plain pictures above it in the run
  let run = 0;
  while (run < body.length) {
    const l = body[run];
    const plain = l.kind === 'one' ? !l.edge && plainPic(l.pic) : !l.dve && plainPic(l.a) && plainPic(l.b);
    if (!plain) break;
    run++;
  }
  // the old picture B with a DVE way in or out over picture A: the mixer's DVE transition, A and B at their levels
  if (run === 1 && body.length === 2 && body[0].kind === 'one' && body[1].kind === 'one' && body[1].edge && plainPic(body[1].pic)) {
    const a = body[0].pic, b = body[1].pic;
    return { layers: [entry(a, body[0].track, a.level, { role: 'A' }), entry(b, body[1].track, b.level, { role: 'B' })].filter((e) => e.weight > 0), keys, transition: body[1].edge };
  }
  const layers: Entry[] = [];
  let occl = 1;
  const sums: Entry[] = [];
  for (let i = run - 1; i >= 0; i--) {
    const l = body[i];
    if (l.kind === 'one') {
      const w = i === run - 1 ? l.pic.level : l.pic.level * occl;
      sums.unshift(entry(l.pic, l.track, w));
      occl = i === run - 1 ? 1 - l.pic.level : occl * (1 - l.pic.level);
    } else {
      // a mix between two clips on one track: each at its share
      const wa = l.a.level * (1 - l.mix), wb = l.b.level * l.mix;
      sums.unshift(entry(l.a, l.track, i === run - 1 ? wa : wa * occl), entry(l.b, l.track, i === run - 1 ? wb : wb * occl, { seed: f + (seedOf.get(l.track) ?? 0) * SEED_B + 500_009 }));
      occl = (i === run - 1 ? 1 : occl) * (1 - wa - wb);
    }
  }
  layers.push(...sums.filter((e) => e.weight > 0));   // a picture hidden by one at full level above it is left out
  for (const l of body.slice(run)) {
    if (l.kind === 'one') {
      const q = l.pic, fx = fxOf(q);
      const over: LayerFx | true = fx ?? true;
      if (l.edge) layers.push(entry(q, l.track, q.level, { over, tin: { use: null, mix: 1, from: 'below' }, edge: l.edge } as Partial<Entry>));
      else if (q.dve && !isKeyMedia(q.media.kind) && !fx) layers.push(entry(q, l.track, q.level));       // a move: the DVE keys it
      else layers.push(entry(q, l.track, q.level, { over }));
    } else {
      layers.push(entry(l.a, l.track, l.a.level, { over: fxOf(l.a) ?? true, held: true }));
      layers.push(entry(l.b, l.track, l.b.level, { over: fxOf(l.b) ?? true, tin: { use: null, mix: l.mix, from: 'prev' }, seed: f + (seedOf.get(l.track) ?? 0) * SEED_B + 500_009, ...(l.dve ? { joinDve: l.dve } : {}) } as Partial<Entry>));
    }
  }
  return { layers, keys };
}

/** The vision mixer's input at programme frame f. */
export async function buildMix(p: Project, f: number, fetch: Fetch): Promise<MixSource> {
  const plan = planFrame(p, f);
  const tr = dveUse(plan.transition);
  const out: MixLayer[] = [];
  for (const e of plan.layers) {
    const { clip, media: m } = e.pic;
    let src: MixLayer['src'], alpha: Float32Array | undefined;
    if (e.key) { const k = await fetch.key(m, e.pic.srcFrame, clip); src = { kind: 'signal', name: m.name, rgb: k }; alpha = k.a; }
    else src = await fetch.picture(m, e.pic.srcFrame, clip);
    const pic = picOf(clip, m);
    const dve = tr ? undefined : dveUse(e.dve);
    const x = e as Entry & { edge?: DveAt; joinDve?: DveAt };
    const tin = e.tin ? { ...e.tin, use: x.edge ? { ...dveUse(x.edge)!, out: x.edge.out } : x.joinDve ? dveUse(x.joinDve) ?? null : null } : undefined;
    if (tin && x.edge && !dveUse(x.edge)) tin.use = null;
    out.push({ src, weight: e.weight, name: `${p.tracks.find((t) => t.id === e.track)?.name ?? ''} ${m.name}`.trim(), frame: e.seed,
      ...(src.kind === 'linear' && Object.keys(pic).length ? { pic } : {}),
      ...(tr || dve ? { role: e.role } : {}), ...(dve ? { dve } : {}),
      ...(e.over ? { over: e.fx ?? true } : {}), ...(alpha ? { alpha } : {}), ...(tin ? { tin } : {}), ...(e.held ? { held: true } : {}) });
  }
  const ks: MixKey[] = [];
  for (const k of plan.keys) {
    const dve = dveUse(k.dve);
    ks.push({ k: await fetch.key(k.pic.media, k.pic.srcFrame, k.pic.clip), mix: k.weight, name: `caption ${k.pic.media.name}`, ...(dve ? { dve } : {}) });
  }
  return { kind: 'mix', name: p.name, layers: out, keys: ks, ...(tr ? { transition: { ...tr, out: plan.transition!.out } } : {}), meta: { project: p.name, frame: f, timecode: tc(f) } };
}
