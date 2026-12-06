// A page: background, horizontal colour zones, and up to 25 rows of text.
import { Raster, W, H, NONE, TITLE_SAFE, STEP_ASPECT } from './raster';
import { Chip, glyph, letterGap, hasGlyph, capLines, WidthName } from './fonts';
import { BLACK, WHITE } from './colours';
import type { Motion } from './motion';

export const MAX_ROWS = 25;      // brochure p.1 "up to a maximum of 25 rows"
export const MAX_CHARS = 98;     // brochure p.1 "maximum possible number is 98"

export interface Cell { ch: string; chip: number; colour: number; flash?: boolean }

export type EdgeMode =
  | 'none' | 'shadow' | 'drop' | 'outline' | 'see-through';
// 7 edge positions (brochure: "Character edging (7 positions)"). Which 7 is not published:
// [stand-in] every direction except straight up.
export const EDGE_POSITIONS = [
  { id: 'dr', label: 'Down-right', dx: 1, dy: 1 }, { id: 'd', label: 'Down', dx: 0, dy: 1 },
  { id: 'dl', label: 'Down-left', dx: -1, dy: 1 }, { id: 'r', label: 'Right', dx: 1, dy: 0 },
  { id: 'l', label: 'Left', dx: -1, dy: 0 }, { id: 'ur', label: 'Up-right', dx: 1, dy: -1 },
  { id: 'ul', label: 'Up-left', dx: -1, dy: -1 },
];

export interface Row {
  cells: Cell[];
  align: 'left' | 'centre' | 'right';
  edge: EdgeMode;
  edgePos: string;       // one of EDGE_POSITIONS ids
  edgeSize: number;      // in scan lines (horizontal is matched in steps to look the same)
  edgeColour: number;
  italic: number;        // 12.5 degree steps, -2..2 (negative = reverse)
  mirror: boolean;       // Logo Compose horizontal flip
  flip: boolean;         // Logo Compose vertical flip
  heightCut: 0 | 25 | 50; // Logo Compose character height reduction
  width?: WidthName;     // Logo Compose aspect: normal, condensed, extended
  gapAbove: number;      // extra scan lines above this row
}

export interface Zone { from: number; to: number; colour: number }
/** A box from the vision mixer, not the caption generator: the mixer's wipe pattern (a box) filled with its matte
 *  generator, laid under the keyed caption. This is how short straps and backing boxes were usually made while
 *  the generator itself could only fill whole scan lines. Left and right in 35 ns steps, top and bottom in lines. */
export interface Box { x0: number; x1: number; y0: number; y1: number; colour: number }

export interface Page {
  version: 1;
  chips: (Chip | null)[];
  background: number;
  zones: Zone[];
  boxes?: Box[];              // vision mixer boxes under the caption (missing = none)
  keyColour: number | null;   // this colour becomes transparent in exports
  lineSpacing: number;        // scan lines between rows
  tabs: number[];             // up to 10 tab positions, in steps from the left edge
  top: number;                // scan line where the first row starts
  rows: Row[];
  motion?: Motion;            // Stage 2: still, roll or crawl, key-mix fades (missing = still page)
}

export function newRow(): Row {
  return { cells: [], align: 'centre', edge: 'none', edgePos: 'dr', edgeSize: 2, edgeColour: BLACK,
    italic: 0, mirror: false, flip: false, heightCut: 0, gapAbove: 0 };
}

export function newPage(): Page {
  return {
    version: 1,
    chips: [{ face: 'helvetica-bold', size: 34 }, { face: 'helvetica-bold', size: 28 }, null, null],
    background: BLACK, zones: [], keyColour: null, lineSpacing: 12, top: TITLE_SAFE.y0, rows: [newRow()],
    tabs: defaultTabs(),
  };
}

export { WHITE };

export const MAX_TABS = 10; // brochure p.2 "10 tab positions"
export function defaultTabs(): number[] {
  const span = TITLE_SAFE.x1 - TITLE_SAFE.x0;
  return Array.from({ length: MAX_TABS }, (_, i) => TITLE_SAFE.x0 + Math.round(span * (i + 1) / 11));
}

/** Height of a row's tallest chip, in lines. */
export function rowSize(page: Page, row: Row): number {
  let s = 0;
  for (const c of row.cells) { const chip = page.chips[c.chip]; if (chip) s = Math.max(s, chip.size); }
  if (!s) { const chip = page.chips.find((c) => c); s = chip ? chip.size : 28; }
  if (row.heightCut === 25) s = Math.ceil(s * 0.75); else if (row.heightCut === 50) s = Math.ceil(s / 2);
  return s;
}

export interface RowLayout { y: number; baseline: number; size: number; x0: number; width: number; xs: number[] }

/** Width of a row in steps, and each character's x. */
export function measure(page: Page, row: Row, x0 = 0): { width: number; xs: number[] } {
  let x = 0; const xs: number[] = [];
  row.cells.forEach((c, i) => {
    const chip = page.chips[c.chip];
    xs.push(x);
    if (c.ch === '\t') {
      // tab: jump to the next tab position (positions are measured from the picture's left edge)
      const next = (page.tabs ?? defaultTabs()).find((t) => t > x0 + x + 1);
      x = next !== undefined ? next - x0 : x + 1;
      return;
    }
    if (!chip) return;
    const g = glyph(chip, c.ch, row.width);
    if (!g) return;
    x += g.width;
    if (i < row.cells.length - 1) x += letterGap(chip, row.width);
  });
  return { width: x, xs };
}

export function layout(page: Page): RowLayout[] {
  let y = page.top;
  return page.rows.map((row, i) => {
    if (i > 0) y += page.lineSpacing;
    y += row.gapAbove;
    const size = rowSize(page, row);
    const cap = capLines(size);
    let x0 = TITLE_SAFE.x0;
    const hasTab = row.cells.some((c) => c.ch === '\t');
    let m = measure(page, row, x0);
    if (!hasTab && row.align === 'centre') x0 = Math.round((W - m.width) / 2);
    else if (!hasTab && row.align === 'right') x0 = TITLE_SAFE.x1 - m.width;
    m = measure(page, row, x0);
    const out = { y, baseline: y + cap, size, x0, width: m.width, xs: m.xs };
    y += size;
    return out;
  });
}

/** Can this character go on this chip? Returns a reason when it can't. */
export function refuse(page: Page, row: Row, chipIndex: number, ch: string): string | null {
  const chip = page.chips[chipIndex];
  if (!chip) return 'That font key has no font chip loaded.';
  if (ch === '\t') return row.cells.length >= MAX_CHARS ? 'A row holds at most 98 characters.' : null;
  if (!hasGlyph(chip, ch)) return `"${ch}" is not in the ${chip.size}-line font on key ${chipIndex + 1}.`;
  if (row.cells.length >= MAX_CHARS) return 'A row holds at most 98 characters.';
  if (page.motion?.kind === 'crawl') return null; // a crawl runs on past the picture edge, up to 98 characters
  const g = glyph(chip, ch, row.width)!;
  if (measure(page, row, TITLE_SAFE.x0).width + g.width + letterGap(chip, row.width) > W) return 'Row is full: it would run off the picture.';
  return null;
}

/** Where text is drawn: an index buffer, with page coordinate (x, y) stored at (x + ox, y + oy). */
export interface Target { data: Uint8Array; w: number; h: number; ox: number; oy: number }

/** Bottom-up compose of the whole page into the raster. Flashing characters show when `flashOn`. */
export function compose(page: Page, r: Raster, flashOn = true) {
  background(page, r);
  const lay = layout(page);
  const t: Target = { data: r.data, w: W, h: H, ox: 0, oy: 0 };
  page.rows.forEach((row, i) => drawRow(page, row, lay[i], t, flashOn));
}

/** The still part of a page: background colour and the horizontal colour zones. */
export function background(page: Page, r: Raster) {
  r.fill(page.background);
  for (const z of page.zones) {
    const a = Math.max(0, Math.min(z.from, z.to)), b = Math.min(H - 1, Math.max(z.from, z.to));
    r.data.fill(z.colour, a * W, (b + 1) * W);
  }
  for (const bx of page.boxes ?? []) {
    const ya = Math.max(0, Math.min(bx.y0, bx.y1)), yb = Math.min(H - 1, Math.max(bx.y0, bx.y1));
    const xa = Math.max(0, Math.min(bx.x0, bx.x1)), xb = Math.min(W - 1, Math.max(bx.x0, bx.x1));
    for (let y = ya; y <= yb; y++) r.data.fill(bx.colour, y * W + xa, y * W + xb + 1);
  }
}

/** The text (with its edges) on its own, in a buffer big enough for rows that run past the picture.
 *  Empty places are NONE. Used for rolls and crawls, which move the text over the still background. */
export function textLayer(page: Page, flashOn = true): Target {
  const lay = layout(page);
  const pad = 48;
  let x0 = 0, x1 = W, y0 = 0, y1 = H;
  for (const L of lay) { x0 = Math.min(x0, L.x0 - pad); x1 = Math.max(x1, L.x0 + L.width + pad); y1 = Math.max(y1, L.y + L.size + pad); y0 = Math.min(y0, L.y - pad); }
  const t: Target = { data: new Uint8Array((x1 - x0) * (y1 - y0)).fill(NONE), w: x1 - x0, h: y1 - y0, ox: -x0, oy: -y0 };
  page.rows.forEach((row, i) => drawRow(page, row, lay[i], t, flashOn));
  return t;
}

function drawRow(page: Page, row: Row, L: RowLayout, r: Target, flashOn: boolean) {
  if (!row.cells.length) return;
  const fullSize = rowSize({ ...page }, { ...row, heightCut: 0 });
  const fullCap = capLines(fullSize);
  // 1. face into a row buffer: index per step, NONE = empty. Room for edges around it.
  const pad = 40;
  const bw = Math.max(W, L.x0 + L.width) + pad * 2 + Math.max(0, -L.x0), bh = fullSize + pad * 2;
  const sx = Math.max(0, -L.x0); // room on the left for a row that starts before the picture
  const face = new Uint8Array(bw * bh).fill(NONE);
  const base = pad + fullCap;
  row.cells.forEach((c, i) => {
    const chip = page.chips[c.chip];
    if (!chip || c.ch === '\t' || (c.flash && !flashOn)) return;
    const g = glyph(chip, c.ch, row.width);
    if (!g) return;
    const gx = pad + sx + L.x0 + L.xs[i];
    g.rows.forEach((bits, k) => {
      const y = base + g.top + k;
      if (y < 0 || y >= bh) return;
      for (let x = 0; x < bits.length; x++) if (bits[x]) {
        const xx = gx + x;
        if (xx >= 0 && xx < bw) face[y * bw + xx] = c.colour;
      }
    });
  });
  // 2. Logo Compose transforms, applied line by line like the real machine
  let img = face;
  if (row.heightCut) img = cutLines(img, bw, bh, row.heightCut, base);
  if (row.italic) img = shear(img, bw, bh, row.italic, base);
  if (row.mirror) img = mirror(img, bw, bh, pad + sx + L.x0, L.width);
  if (row.flip) img = flipV(img, bw, bh, pad, pad + fullSize);
  // 3. edges
  const ex = Math.max(1, Math.round(row.edgeSize / STEP_ASPECT)), ey = row.edgeSize;
  let edge: Uint8Array | null = null;
  const pos = EDGE_POSITIONS.find((p) => p.id === row.edgePos) ?? EDGE_POSITIONS[0];
  if (row.edge === 'shadow') edge = shift(img, bw, bh, pos.dx * ex, pos.dy * ey);
  else if (row.edge === 'drop') edge = extrude(img, bw, bh, pos.dx, pos.dy, ex, ey);
  else if (row.edge === 'outline' || row.edge === 'see-through') edge = dilate(img, bw, bh, ex, ey);
  // 4. composite into the page: edge first, then the face (see-through leaves the face empty)
  const oy = L.baseline - base; // line up the buffer's baseline with the row's
  for (let y = 0; y < bh; y++) {
    const py = oy + y + r.oy;
    if (py < 0 || py >= r.h) continue;
    for (let x = 0; x < bw; x++) {
      const px = x - pad - sx + r.ox;
      if (px < 0 || px >= r.w) continue;
      const k = y * bw + x;
      if (img[k] !== NONE) {
        if (row.edge === 'see-through') continue; // face keyed out: the background shows through
        r.data[py * r.w + px] = img[k];
      } else if (edge && edge[k]) r.data[py * r.w + px] = row.edgeColour;
    }
  }
}

function cutLines(src: Uint8Array, w: number, h: number, cut: 25 | 50, base: number) {
  // Character Height Reduction: drop every 2nd (50%) or every 4th (25%) scan line, keep the baseline
  const out = new Uint8Array(w * h).fill(NONE);
  let dst = base - 1;
  for (let y = base - 1, n = 0; y >= 0; y--, n++) {
    const drop = cut === 50 ? n % 2 === 1 : n % 4 === 3;
    if (drop) continue;
    out.set(src.subarray(y * w, y * w + w), dst * w); dst--;
  }
  dst = base;
  for (let y = base, n = 0; y < h; y++, n++) {
    const drop = cut === 50 ? n % 2 === 1 : n % 4 === 3;
    if (drop) continue;
    out.set(src.subarray(y * w, y * w + w), dst * w); dst++;
  }
  return out;
}

function shear(src: Uint8Array, w: number, h: number, steps: number, base: number) {
  // Italics in 12.5 degree increments; each whole scan line moves, so edges stair-step
  const t = Math.tan((steps * 12.5) * Math.PI / 180) / STEP_ASPECT;
  const out = new Uint8Array(w * h).fill(NONE);
  for (let y = 0; y < h; y++) {
    const off = Math.round((base - y) * t);
    for (let x = 0; x < w; x++) {
      const v = src[y * w + x];
      if (v === NONE) continue;
      const nx = x + off;
      if (nx >= 0 && nx < w) out[y * w + nx] = v;
    }
  }
  return out;
}

function mirror(src: Uint8Array, w: number, h: number, x0: number, width: number) {
  const out = new Uint8Array(w * h).fill(NONE);
  const c = x0 * 2 + width - 1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const v = src[y * w + x];
    if (v === NONE) continue;
    const nx = c - x;
    if (nx >= 0 && nx < w) out[y * w + nx] = v;
  }
  return out;
}

function flipV(src: Uint8Array, w: number, h: number, y0: number, y1: number) {
  const out = new Uint8Array(w * h).fill(NONE);
  for (let y = 0; y < h; y++) {
    const ny = y0 + y1 - 1 - y;
    if (ny >= 0 && ny < h) out.set(src.subarray(y * w, y * w + w), ny * w);
  }
  return out;
}

function shift(src: Uint8Array, w: number, h: number, dx: number, dy: number) {
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (src[y * w + x] === NONE) continue;
    const nx = x + dx, ny = y + dy;
    if (nx >= 0 && ny >= 0 && nx < w && ny < h) out[ny * w + nx] = 1;
  }
  return out;
}

function extrude(src: Uint8Array, w: number, h: number, dx: number, dy: number, ex: number, ey: number) {
  // continuous drop shadow: the face smeared out to the offset, line by line
  const out = new Uint8Array(w * h);
  const n = Math.max(dx ? ex : 0, dy ? ey : 0);
  for (let t = 1; t <= n; t++) {
    const sx = Math.round(dx * ex * t / n), sy = Math.round(dy * ey * t / n);
    const s = shift(src, w, h, sx, sy);
    for (let k = 0; k < out.length; k++) out[k] |= s[k];
  }
  return out;
}

function dilate(src: Uint8Array, w: number, h: number, ex: number, ey: number) {
  // full border: grow horizontally by ex steps, then vertically by ey lines
  const a = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    let last = -1e9;
    for (let x = 0; x < w; x++) { if (src[y * w + x] !== NONE) last = x; if (x - last <= ex) a[y * w + x] = 1; }
    last = 1e9;
    for (let x = w - 1; x >= 0; x--) { if (src[y * w + x] !== NONE) last = x; if (last - x <= ex) a[y * w + x] = 1; }
  }
  const out = new Uint8Array(w * h);
  for (let x = 0; x < w; x++) {
    let last = -1e9;
    for (let y = 0; y < h; y++) { if (a[y * w + x]) last = y; if (y - last <= ey) out[y * w + x] = 1; }
    last = 1e9;
    for (let y = h - 1; y >= 0; y--) { if (a[y * w + x]) last = y; if (last - y <= ey) out[y * w + x] = 1; }
  }
  return out;
}
