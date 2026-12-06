// Drawing a caption (src/caption/doc.ts) field by field into the machine's raster. Bands and boxes fill whole lines and
// rectangles as the page's zones and mixer boxes always did; every text layer is laid out and moved by the machine's
// own prepare() / overlay() (src/machine/motion.ts). Bottom layer first, so later layers cover earlier ones.
import { Raster, W, H } from '../machine/raster';
import { prepare, overlay, keyMix, flashOn, Prepared, FIELD_RATE } from '../machine/motion';
import { NONE } from '../machine/raster';
import { Caption, TextLayer, layerPage, logoKeys } from './doc';

export interface PreparedCaption {
  c: Caption;
  /** each text layer made ready (laid out and drawn once), by layer id */
  text: Map<string, Prepared>;
  /** fields before each moving layer starts */
  startF: Map<string, number>;
  /** the caption's own length in fields: until the last moving layer has gone, or the hold of a still caption */
  fields: number;
  moving: boolean;
  hasFlash: boolean;
}

export function prepareCaption(c: Caption): PreparedCaption {
  const text = new Map<string, Prepared>(), startF = new Map<string, number>();
  let end = 0, moving = false, hasFlash = false;
  for (const l of c.layers) {
    if (l.kind !== 'text') continue;
    const p = prepare(layerPage(c, l));
    text.set(l.id, p);
    hasFlash ||= p.hasFlash;
    if (l.motion.kind !== 'still') {
      moving = true;
      const s = Math.round(l.motion.start * FIELD_RATE);
      startF.set(l.id, s);
      end = Math.max(end, s + p.fields);
    }
  }
  return { c, text, startF, fields: moving ? end : Math.round(c.hold * FIELD_RATE), moving, hasFlash };
}

export interface DrawOpts {
  /** skip layers the editor has hidden (the editor's view only; exports always draw every layer) */
  skipHidden?: boolean;
  /** draw flashing characters on (the editor) instead of by field */
  flashOn?: boolean;
  /** the editor's view: every text layer where it is laid out, not where its movement has taken it */
  parked?: boolean;
  /** with `parked`: how far the editor has scrolled the moving layers (lines for a roll, steps for a crawl) */
  scroll?: number;
}

/** The caption at field f, into `out`. */
export function captionField(pc: PreparedCaption, f: number, out: Raster, o: DrawOpts = {}) {
  const c = pc.c;
  out.fill(c.background);
  for (const l of c.layers) {
    if (o.skipHidden && l.hidden) continue;
    if (l.kind === 'band') {
      const a = Math.max(0, Math.min(l.from, l.to)), b = Math.min(H - 1, Math.max(l.from, l.to));
      out.data.fill(l.colour, a * W, (b + 1) * W);
    } else if (l.kind === 'box') {
      const bx = l.box;
      const ya = Math.max(0, Math.min(bx.y0, bx.y1)), yb = Math.min(H - 1, Math.max(bx.y0, bx.y1));
      const xa = Math.max(0, Math.min(bx.x0, bx.x1)), xb = Math.min(W - 1, Math.max(bx.x0, bx.x1));
      for (let y = ya; y <= yb; y++) out.data.fill(bx.colour, y * W + xa, y * W + xb + 1);
    } else if (l.kind === 'image') {
      const d = logoKeys(l);
      for (let y = 0; y < l.h; y++) {
        const py = l.y + y; if (py < 0 || py >= H) continue;
        for (let x = 0; x < l.w; x++) { const px = l.x + x, v = d[y * l.w + x]; if (v !== NONE && px >= 0 && px < W) out.data[py * W + px] = v; }
      }
    } else {
      const p = pc.text.get(l.id)!;
      if (o.parked) { const d = parkShift(l, o.scroll ?? 0); park(p, out, o.flashOn || flashOn(f) || !p.hasFlash, d.dx, d.dy); continue; }
      const at = l.motion.kind === 'still' ? 0 : Math.max(0, f - (pc.startF.get(l.id) ?? 0));
      overlay(p, at, out, o.flashOn ? 0 : f, l.shiftX);
    }
  }
}

/** Key mix (0-1) at field f of the caption played `total` fields long. */
export const captionMix = (pc: PreparedCaption, f: number, total = pc.fields) => keyMix(pc.c.fadeIn, pc.c.fadeOut, total, f);

/** A text layer drawn where it is laid out (no movement, no mask), as the machine's compose() draws a page. */
function park(p: Prepared, out: Raster, on: boolean, shiftX: number, shiftY: number) {
  const t = on ? p.on : p.off;
  for (let y = 0; y < H; y++) {
    const ly = y - shiftY + t.oy;
    if (ly < 0 || ly >= t.h) continue;
    for (let x = 0; x < W; x++) {
      const lx = x - shiftX + t.ox;
      if (lx < 0 || lx >= t.w) continue;
      const v = t.data[ly * t.w + lx];
      if (v !== NONE) out.data[y * W + x] = v;
    }
  }
}

/** Where the editor shows a parked text layer, relative to its laid-out place: its own sideways shift, and the
 *  editor's scroll for a moving layer (a roll scrolls up and down, a crawl across). */
export function parkShift(l: TextLayer, scroll: number) {
  const m = l.motion.kind;
  return { dx: l.shiftX - (m === 'crawl' ? scroll : 0), dy: m === 'roll' ? -scroll : 0 };
}
