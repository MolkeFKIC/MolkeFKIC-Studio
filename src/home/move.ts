// HOME COMPUTER tab: moving a brush over a run of frames, the way Deluxe Paint's Move dialog made spinning titles and
// flying logos: travel, spin round three axes with perspective, and grow or shrink, eased in and out. Each frame the
// brush is drawn whole pixels only (nearest pixel, no smoothing), so it stays within the machine's colours.
import type { Brush } from './draw';

export interface MoveOpts {
  frames: number;                 // how many frames the move lasts
  dx: number; dy: number;         // travel in machine pixels over the whole move
  spinX: number; spinY: number; spinZ: number; // turns in degrees over the whole move (X tips forward, Y turns, Z spins flat)
  scaleFrom: number; scaleTo: number;          // size at the start and end (1 = as picked up)
  ease: 'none' | 'in' | 'out' | 'both';
  depth: number;                  // perspective: the eye's distance in brush widths (bigger = flatter)
}
export const MOVE_DEFAULT: MoveOpts = { frames: 12, dx: 0, dy: 0, spinX: 0, spinY: 360, spinZ: 0, scaleFrom: 1, scaleTo: 1, ease: 'both', depth: 3 };

const easeOf = (e: MoveOpts['ease'], t: number) => e === 'in' ? t * t : e === 'out' ? 1 - (1 - t) * (1 - t) : e === 'both' ? t * t * (3 - 2 * t) : t;

/** The brush as it looks on step k (0 .. frames-1): a new brush with its centre offset from the start. */
export function moveStep(b: Brush, o: MoveOpts, k: number): { brush: Brush; ox: number; oy: number } {
  const t = o.frames > 1 ? easeOf(o.ease, k / (o.frames - 1)) : 0;
  const rx = o.spinX * t * Math.PI / 180, ry = o.spinY * t * Math.PI / 180, rz = o.spinZ * t * Math.PI / 180;
  const s = o.scaleFrom + (o.scaleTo - o.scaleFrom) * t, D = Math.max(1.2, o.depth) * Math.max(b.w, b.h);
  // where a brush point (u, v) (centred) lands on screen
  const proj = (u: number, v: number): [number, number] => {
    let x = u * s, y = v * s, z = 0;
    [y, z] = [y * Math.cos(rx) - z * Math.sin(rx), y * Math.sin(rx) + z * Math.cos(rx)];
    [x, z] = [x * Math.cos(ry) + z * Math.sin(ry), -x * Math.sin(ry) + z * Math.cos(ry)];
    [x, y] = [x * Math.cos(rz) - y * Math.sin(rz), x * Math.sin(rz) + y * Math.cos(rz)];
    const f = D / (D + z), snap = (n: number) => Math.round(n * 1e6) / 1e6; // no 1e-16 crumbs from cos/sin growing the box
    return [snap(x * f), snap(y * f)];
  };
  const hw = b.w / 2, hh = b.h / 2;
  const corners = [proj(-hw, -hh), proj(hw, -hh), proj(hw, hh), proj(-hw, hh)];
  const H = homography([[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]], corners);
  const inv = invert3(H);
  const xs = corners.map((c) => c[0]), ys = corners.map((c) => c[1]);
  const x0 = Math.floor(Math.min(...xs)), x1 = Math.ceil(Math.max(...xs)), y0 = Math.floor(Math.min(...ys)), y1 = Math.ceil(Math.max(...ys));
  const w = Math.max(1, x1 - x0), h = Math.max(1, y1 - y0), pens = new Int32Array(w * h).fill(-1);
  if (inv) for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const X = x0 + i + 0.5, Y = y0 + j + 0.5;
    const q = inv[6] * X + inv[7] * Y + inv[8]; if (Math.abs(q) < 1e-9) continue;
    const u = (inv[0] * X + inv[1] * Y + inv[2]) / q + hw, v = (inv[3] * X + inv[4] * Y + inv[5]) / q + hh;
    const bx = Math.floor(u), by = Math.floor(v);
    if (bx >= 0 && by >= 0 && bx < b.w && by < b.h) pens[j * w + i] = b.pens[by * b.w + bx];
  }
  // stamp() centres on (x - floor(w/2)); keep the brush's middle where the maths put it
  const cx = x0 + Math.floor(w / 2), cy = y0 + Math.floor(h / 2);
  return { brush: { w, h, pens }, ox: Math.round(o.dx * t) + cx, oy: Math.round(o.dy * t) + cy };
}

/** The 3 x 3 projective map taking 4 points to 4 points. */
function homography(src: number[][], dst: number[][]): number[] {
  const A: number[][] = [];
  for (let k = 0; k < 4; k++) {
    const [x, y] = src[k], [u, v] = dst[k];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y, u]);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y, v]);
  }
  // Gaussian elimination for the 8 unknowns
  for (let c = 0; c < 8; c++) {
    let r = c; for (let k = c + 1; k < 8; k++) if (Math.abs(A[k][c]) > Math.abs(A[r][c])) r = k;
    [A[c], A[r]] = [A[r], A[c]];
    const d = A[c][c]; if (Math.abs(d) < 1e-12) return [1, 0, 0, 0, 1, 0, 0, 0, 1];
    for (let k = c; k < 9; k++) A[c][k] /= d;
    for (let r2 = 0; r2 < 8; r2++) if (r2 !== c) { const f = A[r2][c]; for (let k = c; k < 9; k++) A[r2][k] -= f * A[c][k]; }
  }
  return [A[0][8], A[1][8], A[2][8], A[3][8], A[4][8], A[5][8], A[6][8], A[7][8], 1];
}
function invert3(m: number[]): number[] | null {
  const [a, b, c, d, e, f, g, h, i] = m;
  const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g, det = a * A + b * B + c * C;
  if (Math.abs(det) < 1e-12) return null;
  return [A / det, -(b * i - c * h) / det, (b * f - c * e) / det, B / det, (a * i - c * g) / det, -(a * f - c * d) / det, C / det, -(a * h - b * g) / det, (a * e - b * d) / det];
}
