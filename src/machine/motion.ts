// Display motion (Stage 2). Brochure p.3, "DYNAMIC DISPLAY FEATURES":
//   vertical roll, 10 rates plus pause (blanking to blanking), roll up and down;
//   horizontal crawl, 10 rates plus pause (blanking to blanking), crawl right and left;
//   character or word flash; programmable roll/crawl masking (8 positions each);
//   normal roll and crawl from blanking to blanking, defeatable with safe title masking;
//   Animation Mode: 10 animation rates (3 to 20 pages/second).
// The brochure gives no speeds for the rates, no flash rate and no mask positions. Every number
// marked [stand-in] here is written up in docs/caption-paint/hardware-spec-d8800-paintbox.md and can be changed in
// src/machine/motion-settings.json without touching code.
import { Raster, W, H, NONE, TITLE_SAFE } from './raster';
import { Page, background, textLayer, Target } from './page';
import settings from './motion-settings.json';

export type MotionKind = 'still' | 'roll' | 'crawl';
export type Mask = 'blanking' | 'safe' | 'custom';

export interface Motion {
  kind: MotionKind;
  dir: 'up' | 'down' | 'left' | 'right';
  rate: number;          // 1-10
  mask: Mask;            // blanking to blanking, safe title, or the 8 programmable positions
  maskFrom: number;      // custom mask, 0-7: top edge (roll) or left edge (crawl), in eighths of the picture
  maskTo: number;        // custom mask, 1-8: bottom edge (roll) or right edge (crawl)
  fadeIn: number;        // key mix, seconds 0-3
  fadeOut: number;
  hold: number;          // seconds a still page stays up when played or exported
}

export const FIELD_RATE = 50;                                  // PAL: 50 fields a second
export const ROLL_RATES: number[] = settings.rollLinesPerField;  // [stand-in] lines moved per field, rates 1-10
export const CRAWL_RATES: number[] = settings.crawlStepsPerField; // [stand-in] 35 ns steps moved per field
export const ANIM_RATES: number[] = settings.animationPagesPerSecond; // [stand-in] the 10 rates, 3 to 20 pages/s
export const FLASH_FIELDS: number = settings.flashFieldsOn;     // [stand-in] fields on, then the same off
export const FADE_STEPS = [0, 0.5, 1, 1.5, 2, 2.5, 3];          // key mix 0-3 s (VP-2 stand-in, spec section 3)

export function newMotion(): Motion {
  return { kind: 'still', dir: 'up', rate: 3, mask: 'blanking', maskFrom: 0, maskTo: 8, fadeIn: 0, fadeOut: 0, hold: 4 };
}
export function motionOf(page: Page): Motion { return { ...newMotion(), ...page.motion }; }

/** The window the text moves through: [a, b) in lines (roll) or steps (crawl). */
export function window(m: Motion): [number, number] {
  const roll = m.kind !== 'crawl';
  const size = roll ? H : W;
  if (m.mask === 'safe') return roll ? [TITLE_SAFE.y0, TITLE_SAFE.y1] : [TITLE_SAFE.x0, TITLE_SAFE.x1];
  if (m.mask === 'custom') {
    const a = Math.min(m.maskFrom, m.maskTo - 1), b = Math.max(m.maskTo, a + 1);
    return [Math.round(size * a / 8), Math.round(size * b / 8)];
  }
  return [0, size];
}

/** Everything needed to play one page: its still background and its text layer (flash on and off). */
export interface Prepared {
  page: Page; m: Motion; bg: Raster; on: Target; off: Target; hasFlash: boolean;
  box: { x0: number; x1: number; y0: number; y1: number }; // text extent in page coordinates
  fields: number;                                          // how long it plays, in fields
}

export function prepare(page: Page): Prepared {
  const m = motionOf(page);
  const bg = new Raster();
  background(page, bg);
  const hasFlash = page.rows.some((r) => r.cells.some((c) => c.flash));
  const on = textLayer(page, true);
  const off = hasFlash ? textLayer(page, false) : on;
  // the text's real extent, from the pixels that are set
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (let y = 0; y < on.h; y++) for (let x = 0; x < on.w; x++) if (on.data[y * on.w + x] !== NONE) {
    x0 = Math.min(x0, x); x1 = Math.max(x1, x + 1); y0 = Math.min(y0, y); y1 = Math.max(y1, y + 1);
  }
  const box = x0 === Infinity ? { x0: 0, x1: 0, y0: 0, y1: 0 } : { x0: x0 - on.ox, x1: x1 - on.ox, y0: y0 - on.oy, y1: y1 - on.oy };
  const p: Prepared = { page, m, bg, on, off, hasFlash, box, fields: 0 };
  p.fields = travelFields(p) || Math.round(m.hold * FIELD_RATE);
  return p;
}

/** Fields a roll or crawl takes to travel from one blanking (or mask) edge to the other. 0 for a still. */
function travelFields(p: Prepared): number {
  const { m, box } = p;
  if (m.kind === 'still') return 0;
  const [a, b] = window(m);
  const extent = m.kind === 'roll' ? box.y1 - box.y0 : box.x1 - box.x0;
  const speed = m.kind === 'roll' ? ROLL_RATES[m.rate - 1] : CRAWL_RATES[m.rate - 1];
  return Math.ceil((b - a + extent) / speed) + 1;
}

/** Where the text sits at field f: an offset added to its page position. */
export function offset(p: Prepared, f: number): { dx: number; dy: number } {
  const { m, box } = p;
  if (m.kind === 'still') return { dx: 0, dy: 0 };
  const [a, b] = window(m);
  if (m.kind === 'roll') {
    const v = ROLL_RATES[m.rate - 1] * f;
    // up: the top of the text enters at the bottom of the window; down: the bottom enters at the top
    return { dx: 0, dy: m.dir === 'down' ? a - box.y1 + v : b - box.y0 - v };
  }
  const v = CRAWL_RATES[m.rate - 1] * f;
  return { dy: 0, dx: m.dir === 'right' ? a - box.x1 + v : b - box.x0 - v };
}

/** Key mix level (0-1) at field f: the whole caption fades in at the start and out at the end. */
export function mix(p: Prepared, f: number): number { return keyMix(p.m.fadeIn, p.m.fadeOut, p.fields, f); }

/** Key mix level (0-1) at field f of something `fields` long, fading in over `fadeIn` s and out over `fadeOut` s. */
export function keyMix(fadeIn: number, fadeOut: number, fields: number, f: number): number {
  const fi = fadeIn * FIELD_RATE, fo = fadeOut * FIELD_RATE;
  let k = 1;
  if (fi > 0) k = Math.min(k, f / fi);
  if (fo > 0) k = Math.min(k, (fields - 1 - f) / fo);
  return Math.max(0, Math.min(1, k));
}

export function flashOn(f: number) { return Math.floor(f / FLASH_FIELDS) % 2 === 0; }

/** The picture at field f, into `out`. `pause` freezes the movement at that field (the PAUSE key). */
export function field(p: Prepared, f: number, out: Raster) {
  out.data.set(p.bg.data);
  overlay(p, f, out);
}

/** The text of a prepared page laid over whatever is already in `out`: moved to where it is at field `at`, inside
 *  its window, flashing by field `flashAt`, and shifted `shiftX` steps (a caption layer dragged across). */
export function overlay(p: Prepared, at: number, out: Raster, flashAt = at, shiftX = 0) {
  const layer = p.hasFlash && !flashOn(flashAt) ? p.off : p.on;
  const o = offset(p, at);
  const dx = o.dx + shiftX, dy = o.dy;
  const moving = p.m.kind !== 'still';
  const [a, b] = moving ? window(p.m) : [0, p.m.kind === 'crawl' ? W : H];
  const roll = p.m.kind !== 'crawl';
  for (let y = 0; y < H; y++) {
    if (roll && (y < a || y >= b)) continue;
    const ly = y - dy + layer.oy;
    if (ly < 0 || ly >= layer.h) continue;
    const row = ly * layer.w;
    const xa = roll ? 0 : Math.max(0, a), xb = roll ? W : Math.min(W, b);
    for (let x = xa; x < xb; x++) {
      const lx = x - dx + layer.ox;
      if (lx < 0 || lx >= layer.w) continue;
      const v = layer.data[row + lx];
      if (v !== NONE) out.data[y * W + x] = v;
    }
  }
}

/** Animation Mode: which page is up at field f, cycling through `count` pages at the given rate (1-10). */
export function animPage(rate: number, count: number, f: number) {
  return Math.floor(f * ANIM_RATES[rate - 1] / FIELD_RATE) % Math.max(1, count);
}
