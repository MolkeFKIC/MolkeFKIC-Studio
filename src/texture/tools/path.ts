// TEXTURE tools: the path tool and polygon fill. A path is a list of points you click; "smooth" bends it through them
// (Catmull-Rom). Stroke it with any brush, or close it and fill it. Edges are anti-aliased by 4 x 4 samples per pixel.
import { Rect } from '../plane';

export interface Pt { x: number; y: number }

/** A polyline through the points. smooth 0 = straight corners, 1 = full curve. Points sit about `step` px apart. */
export function flattenPath(pts: Pt[], o: { closed?: boolean; smooth?: number; step?: number } = {}): Pt[] {
  const n = pts.length, smooth = o.smooth ?? 0, step = Math.max(0.25, o.step ?? 1);
  if (n < 2) return pts.map((p) => ({ ...p }));
  const at = (i: number) => o.closed ? pts[((i % n) + n) % n] : pts[Math.min(n - 1, Math.max(0, i))];
  const out: Pt[] = [], segs = o.closed ? n : n - 1;
  for (let i = 0; i < segs; i++) {
    const p0 = at(i - 1), p1 = at(i), p2 = at(i + 1), p3 = at(i + 2);
    const len = Math.hypot(p2.x - p1.x, p2.y - p1.y), k = Math.max(1, Math.ceil(len / step));
    for (let j = 0; j < k; j++) {
      const t = j / k, t2 = t * t, t3 = t2 * t;
      const cr = (a: number, b: number, c: number, d: number) => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      const lx = p1.x + (p2.x - p1.x) * t, ly = p1.y + (p2.y - p1.y) * t;
      out.push({ x: lx + (cr(p0.x, p1.x, p2.x, p3.x) - lx) * smooth, y: ly + (cr(p0.y, p1.y, p2.y, p3.y) - ly) * smooth });
    }
  }
  if (!o.closed) out.push({ ...pts[n - 1] });
  return out;
}

/** Length of a polyline in pixels. */
export const pathLength = (pts: Pt[]) => pts.reduce((a, p, i) => i ? a + Math.hypot(p.x - pts[i - 1].x, p.y - pts[i - 1].y) : 0, 0);

export interface Coverage { rect: Rect; cov: Float32Array }
/** How much of each pixel a closed polygon covers (even-odd rule), over its bounding box clipped to w x h. null if it is off the sheet. */
export function polygonCoverage(pts: Pt[], w: number, h: number): Coverage | null {
  if (pts.length < 3) return null;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of pts) { x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y); }
  x0 = Math.max(0, Math.floor(x0)); y0 = Math.max(0, Math.floor(y0)); x1 = Math.min(w, Math.ceil(x1)); y1 = Math.min(h, Math.ceil(y1));
  if (x1 <= x0 || y1 <= y0) return null;
  const W = x1 - x0, H = y1 - y0, N = 4, cov = new Float32Array(W * H), xs: number[] = [];
  for (let y = 0; y < H; y++) for (let sy = 0; sy < N; sy++) {
    const yy = y0 + y + (sy + 0.5) / N; xs.length = 0;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const a = pts[j], b = pts[i];
      if ((a.y <= yy) !== (b.y <= yy)) xs.push(a.x + (yy - a.y) / (b.y - a.y) * (b.x - a.x));
    }
    xs.sort((p, q) => p - q);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const s = Math.max(x0, xs[k]), e = Math.min(x1, xs[k + 1]);
      for (let x = Math.floor(s); x < Math.ceil(e); x++) {
        // sub-pixel columns: count the N samples inside [s, e). Each sample row shifts its columns by a golden-ratio step, so a
        // 45 degree edge never lands on a whole row of ties and the area comes out unbiased.
        const off = (sy * 0.618034 + 0.25) % 1; let c = 0; for (let sx = 0; sx < N; sx++) { const xx = x + (sx + off) / N; if (xx >= s && xx < e) c++; }
        cov[y * W + (x - x0)] += c / (N * N);
      }
    }
  }
  return { rect: { x: x0, y: y0, w: W, h: H }, cov };
}
