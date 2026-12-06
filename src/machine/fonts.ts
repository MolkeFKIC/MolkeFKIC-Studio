// Font chips. Letter shapes are traced from the caption generator's font library sheet (FS-80) by
// tools/extract_fonts.py and rasterised here to on/off bitmaps at the machine's scan-line sizes.
//
// Size model (measured, see docs/caption-paint/hardware-spec-d8800-paintbox.md): a size-N font has capitals 0.857*N lines tall
// (Standard Bold 28 measures 24 lines in the brochure photo) and the descenders are squeezed into
// the remaining lines below the baseline.
import library from '../fonts/library.json';
import madeToOrder from '../fonts/made-to-order.json';
import { STEP_ASPECT } from './raster';

export interface GlyphSrc { w: number; h: number; top: number; bits: string; borrowed?: string }
export interface FaceSrc {
  id: string; name: string; similar: string; sizes: number[]; capPx: number; gapPx: number;
  xHeightPx: number; descPx: number; tabular: boolean; glyphs: Record<string, GlyphSrc>;
  /** Not on the font sheet: a period face "prepared to your specifications" (tools/make_order_fonts.py). */
  madeToOrder?: boolean; why?: string;
}
export interface Glyph {
  width: number;     // in 35 ns steps
  top: number;       // first row, relative to baseline (negative = above)
  rows: Uint8Array[]; // each row: 1 = on
}
export interface Chip { face: string; size: number }
/** Logo Compose offers three aspect ratios: normal, condensed or extended. The factors are a
 *  [stand-in]: the brochure doesn't give them. */
export const WIDTHS = { normal: 1, condensed: 0.75, extended: 1.33 } as const;
export type WidthName = keyof typeof WIDTHS;

export const FACES: FaceSrc[] = [...(library as unknown as { faces: FaceSrc[] }).faces,
  ...(madeToOrder as unknown as { faces: FaceSrc[] }).faces];

/** Character heights the brochure allows: 16 to 256 scan lines. The font sheet sells each face at a few library
 *  sizes; any other height was a custom font made to order (the sheet: "custom alphabets ... can be prepared to
 *  your specifications"; Camera Compose digitised artwork at 16 to 460 PAL lines). These are the heights offered. */
export const ORDER_SIZES = [16, 18, 20, 22, 24, 26, 28, 30, 32, 34, 36, 40, 44, 48, 54, 58, 64, 72, 80, 88, 96, 112, 128, 144, 160, 192, 224, 256];
/** Every height a face can be loaded at: its library sizes first, then the made-to-order heights. */
export function sizesFor(f: FaceSrc): { size: number; library: boolean }[] {
  const all = new Set([...f.sizes, ...ORDER_SIZES]);
  return [...all].sort((a, b) => a - b).map((size) => ({ size, library: f.sizes.includes(size) }));
}

// The "line segment font" for animation (brochure p.3: "a specially designed animation 'line segment
// font'"). Its real shapes are not published: [stand-in] shapes that fill the whole cell and touch
// their neighbours, laid out on the keyboard so the key's position says what it draws.
export const LINE_FACE = 'line-segment';
export const LINE_KEYS: Record<string, string> = {
  q: 'corner, top left', w: 'tee, top', e: 'corner, top right',
  a: 'tee, left', s: 'cross', d: 'tee, right',
  z: 'corner, bottom left', x: 'tee, bottom', c: 'corner, bottom right',
  '-': 'rule across', '|': 'rule upright', '=': 'thick bar across', '#': 'solid block',
  t: 'top half', b: 'bottom half',
  '1': 'bar 1/8', '2': 'bar 2/8', '3': 'bar 3/8', '4': 'bar 4/8', '5': 'bar 5/8', '6': 'bar 6/8', '7': 'bar 7/8', '8': 'bar 8/8',
};
FACES.push({ id: LINE_FACE, name: 'Line segment', similar: 'Line segment (animation)', sizes: [16, 24, 28, 34, 44, 64],
  capPx: 1, gapPx: 0, xHeightPx: 1, descPx: 0, tabular: false, glyphs: {} });

function lineGlyph(size: number, ch: string, wide: WidthName): Glyph | null {
  if (ch === ' ') return { width: Math.round(size / STEP_ASPECT * WIDTHS[wide]), top: 0, rows: [] };
  if (!(ch in LINE_KEYS)) return null;
  const w = Math.max(2, Math.round(size / STEP_ASPECT * WIDTHS[wide]));   // a square cell
  const h = size, top = -capLines(size);
  const t = Math.max(2, Math.round(size / 8));                           // rule thickness in lines
  const tx = Math.max(2, Math.round(t / STEP_ASPECT));                     // ... and in steps
  const cy = Math.floor((h - t) / 2), cx = Math.floor((w - tx) / 2);
  const across = (x0: number, x1: number, y0 = cy, y1 = cy + t) => (x: number, y: number) => x >= x0 && x < x1 && y >= y0 && y < y1;
  const up = (y0: number, y1: number) => (x: number, y: number) => x >= cx && x < cx + tx && y >= y0 && y < y1;
  const L = across(0, cx + tx), R = across(cx, w), H = across(0, w), U = up(0, cy + t), D = up(cy, h), V = up(0, h);
  const any = (...f: ((x: number, y: number) => boolean)[]) => (x: number, y: number) => f.some((g) => g(x, y));
  const shapes: Record<string, (x: number, y: number) => boolean> = {
    q: any(R, D), w: any(H, D), e: any(L, D), a: any(V, R), s: any(H, V), d: any(V, L), z: any(R, U), x: any(H, U), c: any(L, U),
    '-': H, '|': V, '=': across(0, w, Math.floor(h / 4), h - Math.floor(h / 4)), '#': () => true,
    t: (_x, y) => y < h / 2, b: (_x, y) => y >= h / 2,
  };
  const f = shapes[ch] ?? ((x: number) => x < Math.round(w * Number(ch) / 8));
  const rows: Uint8Array[] = [];
  for (let y = 0; y < h; y++) { const r = new Uint8Array(w); for (let x = 0; x < w; x++) r[x] = f(x, y) ? 1 : 0; rows.push(r); }
  return { width: w, top, rows };
}
const SYMBOL_FACE = 'helvetica-bold';  // the sheet's standard symbols, shared by every face
const ACCENT_FACE = 'spanish-helvetica';

export function face(id: string): FaceSrc {
  const f = FACES.find((x) => x.id === id);
  if (!f) throw new Error('Unknown face ' + id);
  return f;
}

export function capLines(size: number) { return Math.round(size * 24 / 28); }

interface Bitmap { w: number; h: number; top: number; get(x: number, y: number): boolean }

function decode(g: GlyphSrc): Bitmap {
  const raw = atob(g.bits);
  const rb = Math.ceil(g.w / 8);
  return {
    w: g.w, h: g.h, top: g.top,
    get(x, y) {
      if (x < 0 || y < 0 || x >= g.w || y >= g.h) return false;
      return ((raw.charCodeAt(y * rb + (x >> 3)) >> (7 - (x & 7))) & 1) === 1;
    },
  };
}

/** Logo Compose "character combining": an accent (cut from the Spanish font) placed over a letter.
 *  This is how fadas on capitals (and on faces without accents) are made, as the real machine did. */
function combined(f: FaceSrc, ch: string): Bitmap | null {
  const lower = ch.toLowerCase();
  const baseLower = lower.normalize('NFD')[0];
  if (!'áéíóú'.includes(lower)) return null;
  const isCap = ch !== lower;
  const sp = face(ACCENT_FACE);
  const accSrc = sp.glyphs[lower];
  const baseSrc = f.glyphs[isCap ? baseLower.toUpperCase() : baseLower];
  if (!accSrc || !baseSrc) return null;
  // the accent = rows of the Spanish letter down to the first blank row
  const acc = decode(accSrc);
  let accRows = 0, seen = false;
  for (let y = 0; y < acc.h; y++) {
    let any = false;
    for (let x = 0; x < acc.w; x++) if (acc.get(x, y)) { any = true; break; }
    if (any) seen = true; else if (seen) { accRows = y; break; }
  }
  if (!accRows) return null;
  let ax0 = acc.w, ax1 = 0;
  for (let y = 0; y < accRows; y++) for (let x = 0; x < acc.w; x++) if (acc.get(x, y)) { ax0 = Math.min(ax0, x); ax1 = Math.max(ax1, x + 1); }
  const k = f.capPx / sp.capPx;
  const aw = Math.round((ax1 - ax0) * k), ah = Math.round(accRows * k);
  const b = decode(baseSrc);
  const visibleTop = isCap ? baseSrc.top : -(f.xHeightPx || Math.round(f.capPx * 0.72));
  const gap = Math.max(2, Math.round(4 * k));
  const top = Math.min(baseSrc.top, visibleTop - gap - ah);
  const h = baseSrc.top + baseSrc.h - top;
  const w = Math.max(b.w, aw);
  const bx = Math.round((w - b.w) / 2);
  const ax = Math.round((w - aw) / 2);
  const dotless = baseLower === 'i';
  return {
    w, h, top,
    get(x, y) {
      const yy = y + top;
      const accY = yy - (visibleTop - gap - ah);
      if (accY >= 0 && accY < ah) return acc.get(ax0 + Math.floor((x - ax) / k), Math.floor(accY / k));
      if (dotless && yy < visibleTop) return false;
      return b.get(x - bx, yy - baseSrc.top);
    },
  };
}

function source(f: FaceSrc, ch: string): Bitmap | null {
  const g = f.glyphs[ch] ?? (/[©#+=½¼\[\]<>•°–*]/.test(ch) ? face(SYMBOL_FACE).glyphs[ch] : undefined);
  if (g) {
    const sym = !f.glyphs[ch];
    if (!sym) return decode(g);
    // shared symbol from Helvetica: rescale to this face's cap height
    const src = decode(g), k = f.capPx / face(SYMBOL_FACE).capPx;
    return { w: Math.round(src.w * k), h: Math.round(src.h * k), top: Math.round(src.top * k),
      get: (x, y) => src.get(Math.floor(x / k), Math.floor(y / k)) };
  }
  return combined(f, ch);
}

export function hasGlyph(chip: Chip, ch: string): boolean {
  // (the width setting never changes which characters exist)
  if (ch === ' ') return true;
  if (chip.face === LINE_FACE) return ch in LINE_KEYS;
  return source(face(chip.face), ch) !== null;
}

const cache = new Map<string, Glyph | null>();

/** Rasterise one character of a chip to the machine grid (35 ns steps across, scan lines down). */
export function glyph(chip: Chip, ch: string, wide: WidthName = 'normal'): Glyph | null {
  const key = chip.face + '|' + chip.size + '|' + wide + '|' + ch;
  if (cache.has(key)) return cache.get(key)!;
  if (chip.face === LINE_FACE) { const g = lineGlyph(chip.size, ch, wide); cache.set(key, g); return g; }
  const f = face(chip.face);
  const cap = capLines(chip.size);
  const sy = cap / f.capPx;                 // lines per source pixel
  const sx = sy / STEP_ASPECT * WIDTHS[wide]; // steps per source pixel
  const descLines = chip.size - cap;        // room below the baseline
  const descSrc = Math.max(f.descPx, 1);
  const squeeze = Math.min(1, descLines / (descSrc * sy)); // descenders compressed to fit the cell
  let out: Glyph | null = null;
  if (ch === ' ') {
    out = { width: Math.round(f.capPx * 0.3 * sx), top: 0, rows: [] };
  } else {
    const src = source(f, ch);
    if (src) {
      const width = Math.max(1, Math.round(src.w * sx));
      // vertical mapping: line r (relative to baseline) -> source y range
      const toSrc = (r: number) => (r < 0 ? r / sy : r / (sy * squeeze));
      const topLine = Math.floor(src.top * sy);
      const botSrc = src.top + src.h;
      const botLine = Math.ceil(botSrc > 0 ? botSrc * sy * squeeze : botSrc * sy);
      const rows: Uint8Array[] = [];
      const N = 3; // 3x3 sub-samples per output pixel
      // Library sizes sample the traced shape as it is (unchanged since the sheet was traced). A made-to-order
      // height reads it with bilinear smoothing, so curves stay smooth when a 60-pixel tracing is drawn large.
      const smooth = !f.sizes.includes(chip.size);
      const at = smooth ? (xx: number, yy: number) => {
        const x0 = Math.floor(xx - 0.5), y0 = Math.floor(yy - 0.5), tx = xx - 0.5 - x0, ty = yy - 0.5 - y0;
        const v = (src.get(x0, y0) ? (1 - tx) * (1 - ty) : 0) + (src.get(x0 + 1, y0) ? tx * (1 - ty) : 0)
          + (src.get(x0, y0 + 1) ? (1 - tx) * ty : 0) + (src.get(x0 + 1, y0 + 1) ? tx * ty : 0);
        return v >= 0.5;
      } : (xx: number, yy: number) => src.get(Math.floor(xx), Math.floor(yy));
      for (let r = topLine; r < botLine; r++) {
        const row = new Uint8Array(width);
        for (let x = 0; x < width; x++) {
          let on = 0;
          for (let j = 0; j < N; j++) {
            const yy = toSrc(r + (j + 0.5) / N) - src.top;
            for (let i = 0; i < N; i++) {
              const xx = (x + (i + 0.5) / N) / sx;
              if (at(xx, yy)) on++;
            }
          }
          row[x] = on * 2 >= N * N ? 1 : 0;
        }
        rows.push(row);
      }
      out = { width, top: topLine, rows };
    }
  }
  if (out && f.tabular && /[0-9]/.test(ch)) {
    // Standard Bold is the tabular face: every figure takes the width of the widest figure
    let max = 0;
    for (const d of '0123456789') if (f.glyphs[d]) max = Math.max(max, Math.round(f.glyphs[d].w * sx));
    const pad = Math.floor((max - out.width) / 2);
    out = { width: max, top: out.top, rows: out.rows.map((r) => { const n = new Uint8Array(max); n.set(r, pad); return n; }) };
  }
  cache.set(key, out);
  return out;
}

/** Gap between letters, in steps: the specimen's own spacing, never under the machine's 105 ns (3 steps)
 *  "except where contiguous characters are desired" (the line segment font). */
export function letterGap(chip: Chip, wide: WidthName = 'normal'): number {
  if (chip.face === LINE_FACE) return 0; // contiguous: segments join up into boxes and bars
  const f = face(chip.face);
  const sx = capLines(chip.size) / f.capPx / STEP_ASPECT * WIDTHS[wide];
  return Math.max(3, Math.round(f.gapPx * sx));
}
