// A caption (3 Dec 2026, MolkeFKIC: "do we really need pages?"): one canvas with layers on it, instead of the machine's
// numbered pages. Text blocks, colour bands (the generator's whole-scan-line zones) and boxes (the vision mixer's)
// are stacked bottom to top. Each text layer holds still, rolls or crawls on its own; the whole caption has one key
// mix in and out. A credit roll is one text layer as long as it needs to be.
//
// Nothing here draws a letter or a colour itself: every text layer is laid out and drawn by the machine's own
// functions (src/machine/page.ts, motion.ts, output.ts), through a page built for that layer alone. An old page
// converted with pageToCaption() draws exactly the pixels it always did (npm run test:caption checks it).
//
// App extras (not on the real machine, written up in docs/caption-paint/hardware-spec-d8800-paintbox.md): the long canvas (the machine paged its
// store), layers moving independently (after its "dual channel output with mix" option), layer order, a sideways
// shift of a text block on the 35 ns grid, and the timeline start of a moving layer.
import { Page, Row, newPage, newRow, Box, defaultTabs } from '../machine/page';
import { Chip } from '../machine/fonts';
import { TITLE_SAFE, W, H } from '../machine/raster';
import { Motion, MotionKind, Mask, newMotion } from '../machine/motion';
import { BLACK } from '../machine/colours';

export interface LayerMotion {
  kind: MotionKind;            // 'still' holds the layer where it is
  dir: Motion['dir'];
  rate: number;                // 1-10, the machine's rates
  mask: Mask;
  maskFrom: number;            // 0-7, eighths of the picture
  maskTo: number;              // 1-8
  start: number;               // seconds into the caption before it starts moving (app extra)
}

interface LayerBase { id: string; name: string; locked?: boolean; hidden?: boolean }
export interface TextLayer extends LayerBase {
  kind: 'text';
  top: number;                 // scan line of the first row
  lineSpacing: number;         // scan lines between rows
  shiftX: number;              // steps the block is moved across (0 = the machine's own left / centre / right)
  rows: Row[];
  motion: LayerMotion;
}
export interface BandLayer extends LayerBase { kind: 'band'; from: number; to: number; colour: number }
export interface BoxLayer extends LayerBase { kind: 'box'; box: Box }
/** A logo: a picture brought in from PAINT, turned into the machine's colour keys on its grid (one key per 35 ns step
 *  and scan line; see-through where the picture was). After the caption generator's Logo Compose and Camera Compose options,
 *  which stored a logo as the machine's own colour-keyed cells [stand-in: how a picture became a logo is not
 *  published]. `data` is the w x h key indices (255 = see-through), base64. */
export interface ImageLayer extends LayerBase { kind: 'image'; x: number; y: number; w: number; h: number; data: string }
export type Layer = TextLayer | BandLayer | BoxLayer | ImageLayer;

export interface Caption {
  version: 3;
  name: string;
  chips: (Chip | null)[];      // four font chips, as the machine
  background: number;
  keyColour: number | null;
  tabs: number[];
  layers: Layer[];             // bottom first
  fadeIn: number;              // key mix, 0-3 s
  fadeOut: number;
  hold: number;                // seconds a caption with nothing moving stays up
  styles?: RowStyle[];         // named row looks ("Job title", "Name"): an app extra for speed
}

/** A saved row look: the row's settings and the font key and colour its letters use. */
export interface RowStyle { name: string; row: Omit<Row, 'cells'>; chip: number; colour: number }

let next = 1;
export const newId = () => `L${Date.now().toString(36)}${(next++).toString(36)}`;

export function stillMotion(): LayerMotion {
  const m = newMotion();
  return { kind: 'still', dir: m.dir, rate: m.rate, mask: m.mask, maskFrom: m.maskFrom, maskTo: m.maskTo, start: 0 };
}

export function newTextLayer(o: Partial<TextLayer> = {}): TextLayer {
  return { kind: 'text', id: newId(), name: 'Text', top: TITLE_SAFE.y0, lineSpacing: 12, shiftX: 0, rows: [newRow()], motion: stillMotion(), ...o };
}

export function newCaption(): Caption {
  const p = newPage();
  return { version: 3, name: 'Caption', chips: p.chips, background: BLACK, keyColour: null, tabs: defaultTabs(), layers: [newTextLayer()],
    fadeIn: 0, fadeOut: 0, hold: 4 };
}

/** The machine page that draws one text layer: the caption's fonts and tabs, the layer's rows and its motion. */
export function layerPage(c: Caption, l: TextLayer): Page {
  return {
    version: 1, chips: c.chips, background: c.background, zones: [], keyColour: c.keyColour, lineSpacing: l.lineSpacing,
    tabs: c.tabs, top: l.top, rows: l.rows,
    motion: { kind: l.motion.kind, dir: l.motion.dir, rate: l.motion.rate, mask: l.motion.mask, maskFrom: l.motion.maskFrom,
      maskTo: l.motion.maskTo, fadeIn: 0, fadeOut: 0, hold: c.hold },
  };
}

/** An old page (version 1) as a caption: its zones and boxes as layers under one text layer that moves as the page did. */
export function pageToCaption(p: Page, name = 'Caption'): Caption {
  const m = { ...newMotion(), ...p.motion };
  const layers: Layer[] = [];
  p.zones.forEach((z, i) => layers.push({ kind: 'band', id: newId(), name: `Band ${i + 1}`, from: z.from, to: z.to, colour: z.colour }));
  (p.boxes ?? []).forEach((b, i) => layers.push({ kind: 'box', id: newId(), name: `Box ${i + 1}`, box: { ...b } }));
  layers.push({ kind: 'text', id: newId(), name: 'Text', top: p.top, lineSpacing: p.lineSpacing, shiftX: 0,
    rows: JSON.parse(JSON.stringify(p.rows)),
    motion: { kind: m.kind, dir: m.dir, rate: m.rate, mask: m.mask, maskFrom: m.maskFrom, maskTo: m.maskTo, start: 0 } });
  return { version: 3, name, chips: JSON.parse(JSON.stringify(p.chips)), background: p.background, keyColour: p.keyColour,
    tabs: [...(p.tabs ?? defaultTabs())], layers, fadeIn: m.fadeIn, fadeOut: m.fadeOut, hold: m.hold };
}

/** Read any caption file: version 3 (captions), version 2 (a disc of pages) or version 1 (one page). */
export function readCaptions(d: unknown): Caption[] {
  const o = d as { version?: number; pages?: Page[]; captions?: Caption[] };
  if (o?.version === 3 && Array.isArray(o.captions)) return o.captions;
  if ((o as Caption)?.version === 3 && Array.isArray((o as Caption).layers)) return [o as Caption];
  const pages: Page[] = o?.version === 2 && Array.isArray(o.pages) ? o.pages : [o as Page];
  if (!pages.length || pages.some((p) => p?.version !== 1 || !Array.isArray(p.rows))) throw new Error('not a caption file');
  return pages.map((p, i) => pageToCaption(p, pages.length > 1 ? `Page ${i + 1}` : 'Caption'));
}

export const textLayers = (c: Caption) => c.layers.filter((l): l is TextLayer => l.kind === 'text');

/** A picture (RGBA, any size, covering the whole 4:3 frame) as a logo layer: each step and line takes the nearest
 *  of the eight colour keys (at 100 % levels); pixels under half covered are see-through. Cropped to what shows. */
export function pictureToLogo(name: string, rgba: Uint8ClampedArray, width: number, height: number, keys: [number, number, number][]): ImageLayer | null {
  const idx = new Uint8Array(W * H).fill(255);
  let x0 = W, x1 = -1, y0 = H, y1 = -1;
  for (let y = 0; y < H; y++) {
    const sy = Math.min(height - 1, Math.floor((y + 0.5) * height / H));
    for (let x = 0; x < W; x++) {
      const sx = Math.min(width - 1, Math.floor((x + 0.5) * width / W)), i = (sy * width + sx) * 4;
      if (rgba[i + 3] < 128) continue;
      let best = 0, bd = Infinity;
      keys.forEach((k, n) => { const d = (k[0] - rgba[i]) ** 2 + (k[1] - rgba[i + 1]) ** 2 + (k[2] - rgba[i + 2]) ** 2; if (d < bd) { bd = d; best = n; } });
      idx[y * W + x] = best;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
  }
  if (x1 < 0) return null;
  const w = x1 - x0 + 1, h = y1 - y0 + 1, out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) out.set(idx.subarray((y0 + y) * W + x0, (y0 + y) * W + x0 + w), y * w);
  let bin = ''; for (let i = 0; i < out.length; i += 8192) bin += String.fromCharCode(...out.subarray(i, i + 8192));
  return { kind: 'image', id: newId(), name, x: x0, y: y0, w, h, data: btoa(bin) };
}
const decoded = new Map<string, Uint8Array>();
/** A logo layer's key indices. */
export function logoKeys(l: ImageLayer): Uint8Array {
  let d = decoded.get(l.data);
  if (!d) { const b = atob(l.data); d = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) d[i] = b.charCodeAt(i); decoded.set(l.data, d); if (decoded.size > 32) decoded.delete(decoded.keys().next().value!); }
  return d;
}
