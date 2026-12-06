// A "live" caption: the CAPTION tab's page (or its Animation Mode pages) handed to the EDIT tab as the page itself,
// not as rendered frames, so the clip can be any length on the timeline. The caption's way in (key mix in, the start
// of a roll or crawl, the first pages of an animation) stays at the start, its way out (key mix out) stays at the end,
// and the hold in the middle stretches or shrinks with the clip.
//
// Every picture comes from the same functions the CAPTION tab's "Export page" / "Export anim" use (motion.ts and
// output.ts), and at the caption's own length the frames are exactly the frames those exports write: the exports
// themselves call liveFrame() with that length (src/main.ts, exportMotion).
import { Raster } from './raster';
import type { Page } from './page';
import { prepare, field, mix, animPage, Prepared, FIELD_RATE, ANIM_RATES, flashOn } from './motion';
import type { Caption } from '../caption/doc';
import { prepareCaption, captionField, captionMix, PreparedCaption } from '../caption/render';
import { render, weave, OUT_W } from './output';

export interface LiveCaption {
  /** 'caption': a caption from the CAPTION tab (layers, src/caption/doc.ts). Older edits keep 'page': one page as
   *  it plays (still with key mix, roll or crawl), and 'anim': Animation Mode over all the pages. */
  mode: 'page' | 'anim' | 'caption';
  pages: Page[];
  caption?: Caption;
  /** Animation Mode rate, 1-10 */
  animRate: number;
  /** the machine's output level (100 or 75 % colours) */
  level: 100 | 75;
  /** its own length in fields (what Export page / Export anim make) */
  fields: number;
}

/** The fields the caption takes at its own length. */
export function naturalFields(mode: LiveCaption['mode'], preps: LivePreps, animRate: number): number {
  if (mode === 'caption') return preps.cap!.fields;
  return mode === 'page' ? preps[0].fields : Math.ceil(preps.length * FIELD_RATE / ANIM_RATES[animRate - 1]);
}

/** How many fields a clip `frames` long plays: two a frame, less one when the caption's own length is an odd number
 *  of fields (so at its own length it ends on exactly the field the export ends on). */
export const fieldsFor = (l: LiveCaption, frames: number) => Math.max(1, frames * 2 - (l.fields % 2));

/** What field `f` of a clip playing `total` fields shows: the page, the field of its movement, and the key mix.
 *  A still page holds (its flash keeps flashing), a roll or crawl goes round again, an animation keeps cycling; the
 *  key mix in starts the clip and the key mix out ends it. */
export function fieldPlan(l: LiveCaption, preps: Prepared[], f: number, total: number): { p: Prepared; at: number; k: number } {
  if (l.mode === 'anim') return { p: preps[animPage(l.animRate, preps.length, f)], at: f, k: 1 };
  const p = preps[0];
  const at = Math.min(f, total - 1);
  return { p, at: p.m.kind === 'still' ? at : at % p.fields, k: mix({ ...p, fields: total }, at) };
}

/** A short name for what a field shows, so frames that look the same (a held still) are made once. */
export function fieldSig(l: LiveCaption, preps: LivePreps, f: number, total: number): string {
  if (l.mode === 'caption') {
    const c = capPlan(preps.cap!, f, total);
    return `c:${preps.cap!.moving ? c.at : 0}:${preps.cap!.hasFlash ? +flashOn(c.at) : 1}:${c.k}`;
  }
  const { p, at, k } = fieldPlan(l, preps, f, total);
  const moving = p.m.kind !== 'still';
  return `${preps.indexOf(p)}:${moving ? at : 0}:${p.hasFlash ? +flashOn(at) : 1}:${k}`;
}

/** What a live caption needs made ready once: its pages, or (a caption) the caption itself as `cap`. */
export type LivePreps = Prepared[] & { cap?: PreparedCaption };
export function prepareLive(l: LiveCaption): LivePreps {
  if (l.mode === 'caption') return Object.assign([] as Prepared[], { cap: prepareCaption(l.caption!) });
  return l.mode === 'page' ? [prepare(l.pages[0])] : l.pages.map(prepare);
}

/** A caption stretched to `total` fields: its moving layers go round again, its key mix starts and ends the clip. */
function capPlan(pc: PreparedCaption, f: number, total: number) {
  const at0 = Math.min(f, total - 1);
  return { at: pc.moving ? at0 % pc.fields : at0, k: captionMix(pc, at0, total) };
}

const raster = new Raster();
/** One field of the clip as the 1536 x 1152 keyed picture the exports write (each scan line 2 pixels tall). */
export function liveField(l: LiveCaption, preps: LivePreps, f: number, total: number): ImageData {
  if (l.mode === 'caption') {
    const { at, k } = capPlan(preps.cap!, f, total);
    captionField(preps.cap!, at, raster);
    return render(raster, l.caption!, l.level, OUT_W, 2, true, k);
  }
  const { p, at, k } = fieldPlan(l, preps, f, total);
  field(p, at, raster);
  return render(raster, p.page, l.level, OUT_W, 2, true, k);
}

/** Frame `t` of a clip `frames` long: its two fields woven, as on tape (the 25 fps export's frame). */
export function liveFrame(l: LiveCaption, preps: LivePreps, t: number, frames: number): ImageData {
  const total = fieldsFor(l, frames);
  return weave(liveField(l, preps, t * 2, total), liveField(l, preps, t * 2 + 1, total), 2);
}
