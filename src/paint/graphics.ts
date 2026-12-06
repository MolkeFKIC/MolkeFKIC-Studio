// GRAPHICS: straight lines, rectangles, circles and ellipses (DPB 7000 brochure, "Superb graphics design").
// "the artist first presses his stylus down ... to fix one end. The Paint Box then provides an elastic line
// ... The other end is fixed simply by again pressing." Rectangles, circles and ellipses: "the stylus being used
// to define opposite corners of the box containing the shape". Shapes can be outlined (drawn with the current
// brush) or filled, and snapped to a grid of any size.
import { Store, PA } from './store';
import { BrushState, Stroke, dab } from './brush';
import S from './settings.json';

export type Shape = 'line' | 'lines' | 'rectangle' | 'circle' | 'ellipse';
export const SHAPES: Shape[] = ['line', 'lines', 'rectangle', 'circle', 'ellipse'];
export interface Pt { x: number; y: number }

/** Snap to the grid (size in TV lines, measured on screen) and to horizontal / vertical. */
export function constrain(p: Pt, from: Pt | null, grid: number, straight: boolean): Pt {
  let { x, y } = p;
  if (grid > 0) { x = Math.round(x * PA / grid) * grid / PA; y = Math.round(y / grid) * grid; }
  if (straight && from) {
    if (Math.abs((x - from.x) * PA) > Math.abs(y - from.y)) y = from.y; else x = from.x;
  }
  return { x, y };
}

/** The outline of a shape as a list of points (screen-round, in stored pixels). */
export function outline(shape: Shape, a: Pt, b: Pt): Pt[] {
  if (shape === 'line' || shape === 'lines') return [a, b];
  if (shape === 'rectangle') return [a, { x: b.x, y: a.y }, b, { x: a.x, y: b.y }, a];
  let cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2, ry = Math.abs(b.y - a.y) / 2, rx = Math.abs(b.x - a.x) / 2;
  if (shape === 'circle') { const r = Math.min(rx * PA, ry); ry = r; rx = r / PA; cx = a.x + Math.sign(b.x - a.x) * rx; cy = a.y + Math.sign(b.y - a.y) * ry; }
  const n = Math.max(24, Math.round((rx + ry) * 1.5));
  const pts: Pt[] = [];
  for (let i = 0; i <= n; i++) { const t = i / n * Math.PI * 2; pts.push({ x: cx + Math.cos(t) * rx, y: cy + Math.sin(t) * ry }); }
  return pts;
}

/** Draw the outline with the current brush at full pressure. */
export function strokeOutline(st: Store, b: BrushState, pts: Pt[], protect: (x: number, y: number) => number) {
  const s = new Stroke((x, y, p) => dab(st, b, x, y, p, protect), { ...b, style: b.style === 'airbrush' ? 'paint' : b.style });
  s.start(pts[0].x, pts[0].y, 1);
  for (let i = 1; i < pts.length; i++) s.move(pts[i].x, pts[i].y, 1);
  s.end();
}

/** How much of each pixel a closed outline covers (4 sub-lines x 4 sub-samples, even-odd rule). */
export function polyCoverage(pts: Pt[], W: number, H: number) {
  const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
  const bx0 = Math.max(0, Math.floor(Math.min(...xs)) - 1), by0 = Math.max(0, Math.floor(Math.min(...ys)) - 1);
  const bw = Math.max(1, Math.min(W - 1, Math.ceil(Math.max(...xs)) + 1) - bx0 + 1);
  const bh = Math.max(1, Math.min(H - 1, Math.ceil(Math.max(...ys)) + 1) - by0 + 1);
  const cov = new Float32Array(bw * bh);
  for (let row = 0; row < bh; row++) for (let sy = 0; sy < 4; sy++) {
    const py = by0 + row - 0.375 + sy * 0.25;
    const cross: number[] = [];
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const a = pts[i], b = pts[j];
      if ((a.y > py) !== (b.y > py)) cross.push((b.x - a.x) * (py - a.y) / (b.y - a.y) + a.x);
    }
    cross.sort((m, n) => m - n);
    for (let k = 0; k + 1 < cross.length; k += 2) for (let sx = 0; sx < 4; sx++) {
      const off = -0.375 + sx * 0.25;
      const c0 = Math.max(0, Math.ceil(cross[k] - off - bx0)), c1 = Math.min(bw - 1, Math.floor(cross[k + 1] - off - bx0 - 1e-9));
      for (let c = c0; c <= c1; c++) cov[row * bw + c] += 1 / 16;
    }
  }
  return { x0: bx0, y0: by0, w: bw, h: bh, cov };
}

/** Fill a closed outline solid, smooth at the edge. */
export function fillOutline(st: Store, b: BrushState, pts: Pt[], protect: (x: number, y: number) => number) {
  const P = polyCoverage(pts, st.w, st.h);
  const mix = b.style === 'wash' ? 'wash' : b.style === 'shade' ? 'shade' : 'paint';
  st.blend(P.x0, P.y0, P.x0 + P.w - 1, P.y0 + P.h - 1, b.colour, mix, S.washLuma, (x, y) => {
    const c = x - P.x0, r = y - P.y0;
    return c < 0 || r < 0 || c >= P.w || r >= P.h ? 0 : P.cov[r * P.w + c] * protect(x, y);
  });
}
