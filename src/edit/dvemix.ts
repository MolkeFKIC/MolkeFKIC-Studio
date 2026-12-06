// EDIT mode: the DVE and the layers in the vision mixer. The DVE tab's engine (src/dve/engine.ts, renderFrame) does
// the effect; this file only decides what goes in as its A and B, and lays its output on, the way a DVE sat in a
// mixer's effects bank. Pure: the engine workers (export) and the tests call it, so they always agree.
// Nothing here runs unless a clip has a DVE, a key or a shape of its own: with none, the mixer's own sums are used
// unchanged (src/chain/engine.ts visionMixer).
//
// Layers (rebuild, 3 Dec 2026): any layer can lie over what is under it (`over`) with its own key (a caption's, a
// chroma key) and shape (layerfx.ts), keyed on by the same linear keyer at its level. A join between two clips on one
// track (`tin`) is a mix or a DVE between the two layers' own pictures; a way in or out from what is under the clip
// is a DVE from everything below.
import { renderFrame } from '../dve/engine';
import type { DvePreset } from '../dve/types';
import { keyIn, type KeyPlanes } from '../chain/extras/caption';
import { planes, type Planes } from '../chain/planes';
import { W601, H601 } from '../chain/pal';
import { applyFx, type LayerFx } from './layerfx';

/** A DVE effect at one frame of its run (frames = the whole run, 25 a second; drawn as two fields). */
export interface DveUse { preset: DvePreset; frame: number; frames: number }
/** A transition from picture A to B (`out`: from B back to A, at B's end). */
export type DveTransition = DveUse & { out?: boolean };
/** How a layer goes on (absent: added at its weight, the mixer's plain sum, for the pictures at the bottom). */
export interface LayerOn {
  /** lie over what is under it, keyed by its own key (`alpha`: a caption's or graphic's) and controls (fx) */
  over?: LayerFx | true;
  alpha?: Float32Array;
  /** a transition into this layer: from the layer before it in the list (a join on one track, which is then
   *  `held`, not laid on itself) or from everything below (a way in or out); `use` null = a mix by `mix` */
  tin?: { use: DveTransition | null; mix: number; from: 'prev' | 'below' };
  held?: boolean;
}
export interface DveLayer extends LayerOn { sig: Planes; weight: number; role: 'A' | 'B'; dve?: DveUse; name?: string }

/** A preset that moves picture B over A: the clip it is used on is its B (the other picture is its A). */
export const movesB = (p: DvePreset) => p.channels.length > 0 && p.channels.every((c) => c.src === 'B');

const frameOf = (d: DveUse, a: Planes, b: Planes | null) => renderFrame(d.preset, Math.max(0, Math.min(d.frames - 1, d.frame)), Math.max(1, d.frames), a, b, true);
function scaled(p: Planes, w: number): Planes {
  if (w === 1) return p;
  const o = planes(p.w, p.h);
  for (let i = 0; i < p.r.length; i++) { o.r[i] = w * p.r[i]; o.g[i] = w * p.g[i]; o.b[i] = w * p.b[i]; }
  return o;
}
/** A layer's own picture with its key, its controls and its level in the key. */
function keyedOf(l: DveLayer): KeyPlanes {
  const k = applyFx({ ...l.sig, a: l.alpha }, l.over && l.over !== true ? l.over : {});
  if (l.weight === 1) return k;
  const a = new Float32Array(k.a.length);
  for (let i = 0; i < a.length; i++) a[i] = k.a[i] * l.weight;
  return { ...k, a };
}
/** A mix between two keyed pictures (each with its own key): the DVE mixer's dissolve. */
function mixKeys(A: KeyPlanes, B: KeyPlanes, t: number): KeyPlanes {
  const n = W601 * H601, o: KeyPlanes = { w: W601, h: H601, r: new Float32Array(n), g: new Float32Array(n), b: new Float32Array(n), a: new Float32Array(n) };
  for (let i = 0; i < n; i++) {
    const aa = A.a[i] * (1 - t), ab = B.a[i] * t, al = aa + ab;
    o.a[i] = Math.min(1, al);
    if (al > 0) { o.r[i] = (A.r[i] * aa + B.r[i] * ab) / al; o.g[i] = (A.g[i] * aa + B.g[i] * ab) / al; o.b[i] = (A.b[i] * aa + B.b[i] * ab) / al; }
  }
  return o;
}

/** The mixer's picture with a DVE or layers in it. A (legacy) transition takes picture A and B (each at its own
 *  level) through the effect. Otherwise each layer in turn: added at its weight (the plain mix), or laid over what
 *  is already there (a move: the effect's other picture is what is under it; `over`: keyed by its own key and shape;
 *  `tin`: a join or a way in). */
export function dveCompose(layers: DveLayer[], transition?: DveTransition): Planes {
  const out = planes(W601, H601);
  if (transition) {
    const pick = (r: 'A' | 'B') => { const l = layers.find((x) => x.role === r); return l ? scaled(l.sig, l.weight) : planes(W601, H601); };
    const A = pick('A'), B = pick('B');
    keyIn(out, transition.out ? frameOf(transition, B, A) : frameOf(transition, A, B));
    return out;
  }
  let prev: DveLayer | null = null;
  for (const l of layers) {
    if (l.held) { prev = l; continue; }
    if (l.tin) {
      const B = keyedOf(l);
      let k: KeyPlanes;
      if (l.tin.from === 'prev' && prev) {
        const A = keyedOf(prev);
        k = l.tin.use ? frameOf(l.tin.use, A, B) : mixKeys(A, B, l.tin.mix);
      } else {
        const below: Planes = { w: out.w, h: out.h, r: out.r.slice(), g: out.g.slice(), b: out.b.slice() };
        k = l.tin.use ? (l.tin.use.out ? frameOf(l.tin.use, B, below) : frameOf(l.tin.use, below, B)) : B;
      }
      keyIn(out, k, 1);
      prev = null;
      continue;
    }
    prev = null;
    if (l.dve) {
      const pic = l.over ? keyedOf({ ...l, weight: 1 }) : l.sig;
      const k = movesB(l.dve.preset) ? frameOf(l.dve, out, pic) : frameOf(l.dve, pic, out);
      keyIn(out, k, l.weight);
      continue;
    }
    if (l.over) { keyIn(out, keyedOf({ ...l, weight: 1 }), l.weight); continue; }
    for (let i = 0; i < out.r.length; i++) { out.r[i] += l.weight * l.sig.r[i]; out.g[i] += l.weight * l.sig.g[i]; out.b[i] += l.weight * l.sig.b[i]; }
  }
  return out;
}
/** Does a list of layers need dveCompose (anything but plain sums)? */
export const needsCompose = (ls: (LayerOn & { dve?: unknown })[]) => ls.some((l) => l.dve || l.over || l.tin || l.held);

/** A caption or graphic with a move: its fill and key go through the DVE (nothing under it: the key is the DVE's). */
export function dveKey(k: KeyPlanes, d: DveUse): KeyPlanes {
  if (!movesB(d.preset)) return frameOf(d, k, null);
  const clear: KeyPlanes = { w: W601, h: H601, r: new Float32Array(W601 * H601), g: new Float32Array(W601 * H601), b: new Float32Array(W601 * H601), a: new Float32Array(W601 * H601) };
  return frameOf(d, clear, k);
}
