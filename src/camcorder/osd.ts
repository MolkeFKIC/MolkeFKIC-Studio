// CAMCORDER tab: the on-screen display. Every indicator a 1985-95 camcorder might show, drawn by its character
// generator in 5 x 7 dots (CAM.osd_dot) with a black border or shadow, on the Rec. 601 grid. Each element can be
// switched on and off, moved, scaled, coloured, and sent to one of three places:
//   tape:       keyed into the camera's signal before it is recorded (DATE REC, the titler): it gets the tape's
//               softness and colour smear like real burnt-in dates;
//   output:     keyed onto the camcorder's playback output (the DISPLAY button on the video out), after the tape;
//   viewfinder: only in the viewfinder view.
import { W601, H601 } from '../chain/pal';
import { PIC_X0, PIC_W } from '../chain/camera';
import type { KeyPlanes } from '../chain/extras/caption';
import { glyph, GLYPH_W, GLYPH_H, CELL_W, CELL_H } from './font';
import { cspec } from './cspec';
import { CamSettings, FORMATS, OsdId, OSD_IDS, Where, styleOf } from './models';

/** What the indicators need to know about this moment (worked out by the autos, autos.ts). */
export interface OsdState { t: number; zoom: number; optical: number; gainDb: number; fading: boolean; lowLight: boolean }
export interface Box { x: number; y: number; w: number; h: number }  // on the 720 x 576 grid

const MON = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
const pad = (n: number, w = 2) => String(n).padStart(w, '0');

/** The camcorder clock at clip time t: the set date and time, plus t if the clock runs. */
export function clockAt(c: CamSettings, t: number): Date {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2})(?::(\d{2}))?)?/.exec(c.dateStart);
  const base = m ? Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] ?? 0), +(m[5] ?? 0), +(m[6] ?? 0)) : Date.UTC(1990, 0, 1);
  return new Date(base + (c.clockRuns ? Math.floor(t) * 1000 : 0));
}
export function dateText(c: CamSettings, t: number): string {
  const d = clockAt(c, t), D = d.getUTCDate(), M = d.getUTCMonth() + 1, Y = d.getUTCFullYear();
  switch (c.dateFmt) {
    case 'dmy': return `${D}.${M}.${Y}`;
    case 'dmyy': return `${pad(D)}.${pad(M)}.${pad(Y % 100)}`;
    case 'mdy': return `${M}/${D}/${pad(Y % 100)}`;
    case 'ymd': return `${Y}.${M}.${D}`;
    default: return `${D} ${MON[M - 1]} ${Y}`;
  }
}
export function timeText(c: CamSettings, t: number): string {
  const d = clockAt(c, t), h = d.getUTCHours(), m = d.getUTCMinutes(), s = d.getUTCSeconds();
  const sec = c.seconds ? `:${pad(s)}` : '';
  if (c.clock === '24') return `${h}:${pad(m)}${sec}`;
  return `${h % 12 || 12}:${pad(m)}${sec} ${h < 12 ? 'AM' : 'PM'}`;
}
const counterText = (c: CamSettings, t: number) => {
  const s = Math.max(0, Math.floor(c.counterStart + t));
  return `${Math.floor(s / 3600)}:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}`;
};
const blinkOn = (t: number) => Math.floor(t * 2) % 2 === 0;

/** The text (or drawing) of one element at this moment; null = not shown now. */
export function elementText(id: OsdId, c: CamSettings, st: OsdState): string | null {
  const e = c.osd[id], t = st.t;
  if (e.showFor > 0 && t >= e.showFor) return null;   // e.g. the date shown for the first seconds of each shot
  switch (id) {
    case 'rec': return e.text === 'REC' ? '● REC' : blinkOn(t) ? e.text : null;
    case 'counter': return counterText(c, t);
    case 'remain': {
      const total = FORMATS[c.format].minutes * (c.speed === 'LP' && c.format !== 'dv' ? 2 : 1);
      return `${Math.max(0, Math.ceil(total - (c.counterStart + t) / 60))}MIN`;
    }
    case 'speed': return c.format === 'dv' ? 'SP' : c.speed;
    case 'date': return dateText(c, t);
    case 'time': return timeText(c, t);
    case 'title': return e.text;
    case 'fader': return st.fading ? e.text : null;
    case 'wb': return c.wb === 'auto' ? 'AWB' : c.wb === 'indoor' ? '♨' : c.wb === 'outdoor' ? '☀' : 'HOLD';
    case 'focus': return c.focus === 'auto' ? 'AF' : 'MF';
    case 'eis': return c.eis ? '✋EIS' : null;
    case 'gain': return st.gainDb > 0.5 ? 'GAIN UP' : null;
    case 'blc': return c.blc ? e.text : null;
    case 'effect': return e.text === 'D.ZOOM' ? (st.zoom > st.optical + 1e-6 ? 'D.ZOOM' : null) : e.text;
    case 'index': return t < 3 ? e.text : null;
    case 'warning': return (e.text !== 'LOW LIGHT' || st.lowLight) && blinkOn(t) ? e.text : null;
    case 'battery': case 'zoom': case 'centre': case 'frame': return '';
    default: return e.text;
  }
}

/** Dot rectangles of one element, in dots (cell units) from its top-left. */
type Dot = [number, number, number, number]; // x, y, w, h in dots
function textDots(s: string): Dot[] {
  const out: Dot[] = [];
  s.split('|').forEach((line, row) => {
    [...line].forEach((ch, i) => {
      const g = glyph(ch);
      for (let y = 0; y < GLYPH_H; y++) for (let x = 0; x < GLYPH_W; x++) if (g[y][x] === '#') out.push([i * CELL_W + x, row * CELL_H + y, 1, 1]);
    });
  });
  return out;
}
function rectDots(x: number, y: number, w: number, h: number, fill: boolean): Dot[] {
  if (fill) return [[x, y, w, h]];
  return [[x, y, w, 1], [x, y + h - 1, w, 1], [x, y, 1, h], [x + w - 1, y, 1, h]];
}
function drawingDots(id: OsdId, c: CamSettings, st: OsdState): Dot[] | null {
  if (id === 'battery') {
    if (c.battery < 0.15 && !blinkOn(st.t)) return null;
    const segs = Math.max(0, Math.min(4, Math.ceil(c.battery * 4)));
    const d = [...rectDots(0, 1, 19, 7, false), [19, 3, 2, 3] as Dot];
    for (let k = 0; k < segs; k++) d.push([2 + k * 4, 3, 3, 3]);
    return d;
  }
  if (id === 'zoom') {
    // W [optical cells][digital cells] T; filled up to the zoom, on a log scale
    const cells = 10, opt = Math.max(1, st.optical), all = Math.max(opt, maxZoom(c));
    const pos = Math.log(Math.max(1, st.zoom)) / Math.log(all > 1 ? all : 2);
    const optCells = all > opt ? Math.round(cells * Math.log(opt) / Math.log(all)) : cells;
    const d = textDots('W');
    for (let k = 0; k < cells; k++) {
      const x = CELL_W + 1 + k * 3, filled = (k + 0.5) / cells <= pos;
      d.push(...(k < optCells ? rectDots(x, 2, 2, 3, filled) : rectDots(x, 1, 2, 5, filled)));
    }
    d.push(...textDots('T').map(([x, y, w, h]) => [x + CELL_W + 2 + cells * 3, y, w, h] as Dot));
    return d;
  }
  if (id === 'centre') return [[0, 3, 7, 1], [3, 0, 1, 7]];
  return null;
}
export const maxZoom = (c: CamSettings) => {
  const st = styleRef(c);
  return st.zoom * (st.dzoom > 1 ? st.dzoom : 1);
};
const styleRef = (c: CamSettings) => styleOf(c.style);

const hex = (s: string): [number, number, number] => {
  const m = /^#?([0-9a-f]{6})$/i.exec(s.trim());
  const v = m ? parseInt(m[1], 16) : 0xffffff;
  return [(v >> 16 & 255) / 255, (v >> 8 & 255) / 255, (v & 255) / 255];
};

export interface OsdLayer { key: KeyPlanes | null; boxes: Partial<Record<OsdId, Box>> }

/** Draw the elements that go to `where` (or every element that is on, for `all`) at this moment. Also returns each
 *  element's box on the grid, for the tab's drag handles (even when it is blinked off or hidden this moment). */
export function drawOsd(c: CamSettings, st: OsdState, where: Where | 'all', boxesOnly = false): OsdLayer {
  const n = W601 * H601;
  const dotX = cspec.v('CAM.osd_dot', 'samples'), dotY = cspec.v('CAM.osd_dot', 'lines');
  let key: KeyPlanes | null = null;
  const boxes: Partial<Record<OsdId, Box>> = {};
  const jobs: { dots: Dot[]; x0: number; y0: number; sx: number; sy: number; col: [number, number, number] }[] = [];
  for (const id of OSD_IDS) {
    const e = c.osd[id];
    if (!e.on) continue;
    if (where !== 'all' && e.where !== where) continue;
    const sx = Math.max(1, Math.round(dotX * e.scale)), sy = Math.max(1, Math.round(dotY * e.scale));
    const x0 = Math.round(PIC_X0 + e.x * PIC_W), y0 = Math.round(e.y * H601);
    if (id === 'frame') {
      const L = Math.round(14 * e.scale) * sx, T = sx, mx = Math.round(e.x * PIC_W), my = Math.round(e.y * H601);
      const X0 = PIC_X0 + mx, Y0 = my, X1 = PIC_X0 + PIC_W - mx, Y1 = H601 - my;
      const rects: Dot[] = [[X0, Y0, L, T], [X0, Y0, T, L], [X1 - L, Y0, L, T], [X1 - T, Y0, T, L], [X0, Y1 - T, L, T], [X0, Y1 - L, T, L], [X1 - L, Y1 - T, L, T], [X1 - T, Y1 - L, T, L]];
      boxes[id] = { x: X0, y: Y0, w: L * 2, h: L * 2 };
      jobs.push({ dots: rects, x0: 0, y0: 0, sx: 1, sy: 1, col: hex(e.colour) });
      continue;
    }
    // the box comes from the widest text the element can show (so it doesn't jump while blinking)
    const raw = elementText(id, c, st);
    const shown = e.blink && !blinkOn(st.t) ? null : raw;
    const sizing = id === 'rec' ? '● REC PAUSE' : id === 'title' ? e.text : id === 'warning' || id === 'fader' || id === 'blc' || id === 'index' || id === 'effect' ? e.text
      : id === 'eis' ? '✋EIS' : id === 'gain' ? 'GAIN UP' : raw ?? '';
    const draw = drawingDots(id, c, st);
    const dots = draw ?? (shown === null ? null : textDots(shown));
    const sizeDots = draw ?? textDots(sizing || 'X');
    let w = 0, h = 0; for (const [x, y, ww, hh] of sizeDots) { w = Math.max(w, x + ww); h = Math.max(h, y + hh); }
    if (id === 'battery' || id === 'zoom' || id === 'centre') { w = Math.max(w, 21); h = Math.max(h, 8); }
    boxes[id] = { x: x0, y: y0, w: Math.max(sx, w * sx), h: Math.max(sy, h * sy) };
    if (dots && dots.length) jobs.push({ dots, x0, y0, sx, sy, col: hex(e.colour) });
  }
  if (boxesOnly || !jobs.length) return { key, boxes };
  key = { w: W601, h: H601, r: new Float32Array(n), g: new Float32Array(n), b: new Float32Array(n), a: new Float32Array(n) };
  const k = key;
  const fill = (x: number, y: number, w: number, h: number, col: [number, number, number] | null) => {
    const xa = Math.max(0, x), ya = Math.max(0, y), xb = Math.min(W601, x + w), yb = Math.min(H601, y + h);
    for (let yy = ya; yy < yb; yy++) for (let xx = xa; xx < xb; xx++) {
      const i = yy * W601 + xx;
      if (col) { k.r[i] = col[0]; k.g[i] = col[1]; k.b[i] = col[2]; } else { k.r[i] = 0; k.g[i] = 0; k.b[i] = 0; }
      k.a[i] = 1;
    }
  };
  // edges first (black), then the dots on top
  if (c.edge !== 'none') for (const j of jobs) for (const [x, y, w, h] of j.dots) {
    const X = j.x0 + x * j.sx, Y = j.y0 + y * j.sy, W = w * j.sx, H = h * j.sy;
    if (c.edge === 'border') { const ex = Math.max(1, j.sx >> 1), ey = Math.max(1, j.sy >> 1); fill(X - ex, Y - ey, W + 2 * ex, H + 2 * ey, null); }
    else fill(X + j.sx, Y + j.sy, W, H, null);
  }
  for (const j of jobs) for (const [x, y, w, h] of j.dots) fill(j.x0 + x * j.sx, j.y0 + y * j.sy, w * j.sx, h * j.sy, j.col);
  return { key, boxes };
}
