// HOME COMPUTER tab: the drawing tools of a period paint program (freehand, lines, boxes, circles, fill, airbrush,
// gradient fill, picked-up brushes, text). Every pixel goes through paint() so the machine's colour rules always apply.
import { Mode } from './machines';
import { Project, Frame, paint, penAt } from './picture';
import fontJson from '../chain/extras/teletext-font.json';

export interface Ctx { p: Project; mo: Mode; f: Frame; size: number; round: boolean; mirrorX: boolean; mirrorY: boolean;
  /** drawing on an extra layer: its pens (-1 = empty); the background button rubs out */
  layer?: Int32Array;
  /** lock see-through: only pixels that already hold something change */
  lockAlpha?: boolean;
  /** told about every pixel painted on the picture itself (the tab uses it for Spectrum FLASH cells) */
  touch?: (x: number, y: number) => void;
  /** block pen: every pixel the tool draws fills the whole block x block square (snapped to a grid from the top left)
   *  that holds it. 1 or unset = single pixels. The machine's colour rules still apply to every pixel. */
  block?: number }
/** Put one pen where the tool is drawing: on the picture through the machine's rules, or on an extra layer. */
export function put(c: Ctx, x: number, y: number, pen: number, bg = false): boolean {
  const b = c.block ?? 1;
  if (b <= 1) return put1(c, x, y, pen, bg);
  if (x < 0 || y < 0 || x >= c.p.w || y >= c.p.h) return false;
  const x0 = x - (x % b), y0 = y - (y % b); let any = false;
  for (let yy = y0; yy < y0 + b; yy++) for (let xx = x0; xx < x0 + b; xx++) any = put1(c, xx, yy, pen, bg) || any;
  return any;
}
function put1(c: Ctx, x: number, y: number, pen: number, bg = false): boolean {
  const { p } = c;
  if (x < 0 || y < 0 || x >= p.w || y >= p.h) return false;
  const i = y * p.w + x;
  if (c.layer) {
    if (c.lockAlpha && c.layer[i] < 0) return false;
    const v = bg ? -1 : pen; if (c.layer[i] === v) return false; c.layer[i] = v; return true;
  }
  if (c.lockAlpha && isEmpty(c, x, y)) return false;
  const done = paint(p, c.mo, c.f, x, y, pen, bg);
  c.touch?.(x, y);
  return done;
}
/** What the tool sees at a pixel: the layer's pen (-1 empty) or the picture's. */
export function get(c: Ctx, x: number, y: number): number { return c.layer ? c.layer[y * c.p.w + x] : penAt(c.p, c.mo, c.f, x, y); }
function isEmpty(c: Ctx, x: number, y: number) {
  const { p, mo, f } = c, i = y * p.w + x;
  if (mo.kind === 'ham') return f.ham![i] === (p.regs[0] ?? 0);
  return f.px[i] === 0;
}
export interface Brush { w: number; h: number; pens: Int32Array } // -1 = see-through

/** One dab of the pen (its size and shape), with mirror symmetry. */
export function dab(c: Ctx, x: number, y: number, pen: number, bg = false) {
  const r = c.size - 1, pts: [number, number][] = [];
  for (let dy = -Math.floor(r / 2); dy <= Math.ceil(r / 2); dy++) for (let dx = -Math.floor(r / 2); dx <= Math.ceil(r / 2); dx++) {
    if (c.round && c.size > 2 && dx * dx + dy * dy > (c.size / 2) * (c.size / 2)) continue;
    pts.push([x + dx, y + dy]);
  }
  for (const [px, py] of pts) for (const [mx, my] of mirrors(c, px, py)) put(c, mx, my, pen, bg);
}
function mirrors(c: Ctx, x: number, y: number): [number, number][] {
  const out: [number, number][] = [[x, y]];
  const X = c.p.w - 1 - x, Y = c.p.h - 1 - y;
  if (c.mirrorX) out.push([X, y]);
  if (c.mirrorY) out.push([x, Y]);
  if (c.mirrorX && c.mirrorY) out.push([X, Y]);
  return out;
}
/** Bresenham line (whole pixels, no smoothing: the machines had none). */
export function linePts(x0: number, y0: number, x1: number, y1: number): [number, number][] {
  const out: [number, number][] = [];
  let dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
  let err = dx + dy;
  for (;;) {
    out.push([x0, y0]);
    if (x0 === x1 && y0 === y1) break;
    const e2 = 2 * err;
    if (e2 >= dy) { err += dy; x0 += sx; }
    if (e2 <= dx) { err += dx; y0 += sy; }
  }
  return out;
}
export function line(c: Ctx, x0: number, y0: number, x1: number, y1: number, pen: number, bg = false) {
  for (const [x, y] of linePts(x0, y0, x1, y1)) dab(c, x, y, pen, bg);
}
export function rect(c: Ctx, x0: number, y0: number, x1: number, y1: number, pen: number, filled: boolean, bg = false) {
  const [a, b] = [Math.min(x0, x1), Math.max(x0, x1)], [t, u] = [Math.min(y0, y1), Math.max(y0, y1)];
  if (filled) { const s = { ...c, size: 1 }; for (let y = t; y <= u; y++) for (let x = a; x <= b; x++) dab(s, x, y, pen, bg); return; }
  line(c, a, t, b, t, pen, bg); line(c, b, t, b, u, pen, bg); line(c, b, u, a, u, pen, bg); line(c, a, u, a, t, pen, bg);
}
/** Ellipse inside the box (midpoint method), outline or filled. */
export function ellipse(c: Ctx, x0: number, y0: number, x1: number, y1: number, pen: number, filled: boolean, bg = false) {
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, rx = Math.abs(x1 - x0) / 2, ry = Math.abs(y1 - y0) / 2;
  const s = { ...c, size: filled ? 1 : c.size };
  if (rx < 0.5 && ry < 0.5) { dab(s, Math.round(cx), Math.round(cy), pen, bg); return; }
  if (filled) {
    for (let y = Math.ceil(cy - ry); y <= Math.floor(cy + ry); y++) {
      const t = ry ? (y - cy) / ry : 0, half = rx * Math.sqrt(Math.max(0, 1 - t * t));
      for (let x = Math.round(cx - half); x <= Math.round(cx + half); x++) dab(s, x, y, pen, bg);
    }
    return;
  }
  const n = Math.max(16, Math.ceil(2 * Math.PI * Math.max(rx, ry)));
  let last: [number, number] | null = null;
  for (let k = 0; k <= n; k++) {
    const a = (k / n) * 2 * Math.PI, x = Math.round(cx + rx * Math.cos(a)), y = Math.round(cy + ry * Math.sin(a));
    if (last) line(s, last[0], last[1], x, y, pen, bg); last = [x, y];
  }
}
/** Flood fill of the touching area that shows the same colour (4 ways, like the period programs). */
export function fill(c: Ctx, x: number, y: number, pen: number, bg = false) {
  const { p } = c;
  if (x < 0 || y < 0 || x >= p.w || y >= p.h) return;
  const target = get(c, x, y), seen = new Uint8Array(p.w * p.h), stack = [x, y];
  const todo: number[] = [];
  while (stack.length) {
    const yy = stack.pop()!, xx = stack.pop()!;
    if (xx < 0 || yy < 0 || xx >= p.w || yy >= p.h) continue;
    const i = yy * p.w + xx;
    if (seen[i] || get(c, xx, yy) !== target) continue;
    seen[i] = 1; todo.push(xx, yy);
    stack.push(xx + 1, yy, xx - 1, yy, xx, yy + 1, xx, yy - 1);
  }
  for (let k = 0; k < todo.length; k += 2) put(c, todo[k], todo[k + 1], pen, bg);
}
/** Airbrush: random dots inside the pen's circle (radius = 3 x size), `n` dots a tick. Seeded so it repeats. */
export function spray(c: Ctx, x: number, y: number, pen: number, rnd: () => number, bg = false) {
  const R = Math.max(3, c.size * 3);
  for (let k = 0; k < 6; k++) {
    const a = rnd() * 2 * Math.PI, d = Math.sqrt(rnd()) * R;
    const px = Math.round(x + d * Math.cos(a)), py = Math.round(y + d * Math.sin(a));
    for (const [mx, my] of mirrors(c, px, py)) put(c, mx, my, pen, bg);
  }
}
export function seeded(seed: number) { let s = seed >>> 0 || 1; return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return ((s >>> 0) % 1e6) / 1e6; }; }

/** The 4 x 4 ordered dither (Bayer) the period gradient fills used. */
export const BAYER4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
/** Gradient fill of a box through a run of pens (top to bottom or left to right), ordered-dithered between steps. */
export function gradient(c: Ctx, x0: number, y0: number, x1: number, y1: number, pens: number[], across: boolean) {
  const [a, b] = [Math.min(x0, x1), Math.max(x0, x1)], [t, u] = [Math.min(y0, y1), Math.max(y0, y1)];
  if (!pens.length) return;
  for (let y = t; y <= u; y++) for (let x = a; x <= b; x++) {
    const f = across ? (b > a ? (x - a) / (b - a) : 0) : (u > t ? (y - t) / (u - t) : 0);
    const pos = f * (pens.length - 1), lo = Math.floor(pos), frac = pos - lo;
    const th = (BAYER4[(y & 3) * 4 + (x & 3)] + 0.5) / 16;
    put(c, x, y, pens[Math.min(pens.length - 1, frac > th ? lo + 1 : lo)]);
  }
}
/** Pick up a box as a brush (pens as the canvas shows them; `clear` pen = see-through). */
export function pickUp(c: Ctx, x0: number, y0: number, x1: number, y1: number, clear: number | null): Brush {
  const [a, b] = [Math.max(0, Math.min(x0, x1)), Math.min(c.p.w - 1, Math.max(x0, x1))];
  const [t, u] = [Math.max(0, Math.min(y0, y1)), Math.min(c.p.h - 1, Math.max(y0, y1))];
  const w = b - a + 1, h = u - t + 1, pens = new Int32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const v = penAt(c.p, c.mo, c.f, a + x, t + y); pens[y * w + x] = v === clear ? -1 : v; }
  return { w, h, pens };
}
export function stamp(c: Ctx, br: Brush, x: number, y: number, flipX = false) {
  const x0 = x - Math.floor(br.w / 2), y0 = y - Math.floor(br.h / 2);
  for (let j = 0; j < br.h; j++) for (let i = 0; i < br.w; i++) {
    const v = br.pens[j * br.w + (flipX ? br.w - 1 - i : i)];
    if (v >= 0) for (const [mx, my] of mirrors(c, x0 + i, y0 + j)) put(c, mx, my, v);
  }
}

// ---------- text: the teletext character set (5 x 9 in a 6 x 10 cell), drawn 1, 2 or 3 times size ----------
const FONT = (fontJson as unknown as { rows: number[][] }).rows;
export function text(c: Ctx, s: string, x: number, y: number, pen: number, scale: number, shadow: number | null) {
  const draw = (ox: number, oy: number, q: number) => {
    let cx = ox;
    for (const ch of s) {
      const code = ch === '£' ? 0x23 : ch.charCodeAt(0);
      const rows = FONT[code - 0x20] ?? FONT[0];
      for (let r = 0; r < 10; r++) for (let b = 0; b < 6; b++) if (rows[r] & (32 >> b))
        for (let dy = 0; dy < scale; dy++) for (let dx = 0; dx < scale; dx++) put(c, cx + b * scale + dx, oy + r * scale + dy, q);
      cx += 6 * scale;
    }
  };
  if (shadow !== null) draw(x + scale, y + scale, shadow);
  draw(x, y, pen);
}
export const textWidth = (s: string, scale: number) => [...s].length * 6 * scale;
