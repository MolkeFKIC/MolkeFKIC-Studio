// PRINT LAB: handling and wear on the finished sheet. These are ART CONTROLS, not measured from any document:
// folds and creases, a mug ring, drawing-pin holes and worn corners. All off by default; seeded, so repeatable.
import { Img, rng, clamp01 } from './image';

export interface Wear { creases: number; ring: number; pins: number; corners: number; grime: number }
export const NO_WEAR: Wear = { creases: 0, ring: 0, pins: 0, corners: 0, grime: 0 };
export const isNoWear = (w: Wear) => !w.creases && !w.ring && !w.pins && !w.corners && !w.grime;

export function wear(img: Img, w: Wear, dpi: number, seed: number, paper: number[]) {
  if (isNoWear(w)) return;
  const R = rng(seed ^ 0x5eed), W = img.w, H = img.h, px = dpi / 25.4;
  const mul = (i: number, k: number, tint = [1, 1, 1]) => { img.r[i] *= k * tint[0]; img.g[i] *= k * tint[1]; img.b[i] *= k * tint[2]; };
  // creases: a straight fold line, the paper's surface cracked (lighter) with a shadow on one side
  for (let c = 0; c < Math.round(w.creases); c++) {
    const vertical = R.next() < 0.5, pos = (0.3 + R.next() * 0.4) * (vertical ? W : H), tilt = (R.next() - 0.5) * 0.04;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const d = vertical ? x - (pos + (y - H / 2) * tilt) : y - (pos + (x - W / 2) * tilt);
      const ad = Math.abs(d) / px;
      if (ad > 1.5) continue;
      const i = y * W + x, crack = ad < 0.15 ? 0.25 : 0;
      if (crack) { img.r[i] += (paper[0] - img.r[i]) * crack; img.g[i] += (paper[1] - img.g[i]) * crack; img.b[i] += (paper[2] - img.b[i]) * crack; }
      mul(i, d < 0 ? 1 - 0.12 * Math.exp(-ad * 2) : 1 + 0.04 * Math.exp(-ad * 2));
    }
  }
  // a mug ring: a brown tide line with a faint stain inside
  if (w.ring > 0) {
    const cx = (0.25 + R.next() * 0.5) * W, cy = (0.25 + R.next() * 0.5) * H, r = 38 * px;
    for (let y = Math.max(0, Math.floor(cy - r - 4 * px)); y < Math.min(H, cy + r + 4 * px); y++)
      for (let x = Math.max(0, Math.floor(cx - r - 4 * px)); x < Math.min(W, cx + r + 4 * px); x++) {
        const d = Math.hypot(x - cx, y - cy) + Math.sin(Math.atan2(y - cy, x - cx) * 7) * 0.8 * px;
        const edge = Math.exp(-Math.pow((d - r) / (0.7 * px), 2)), inside = d < r ? 0.25 : 0;
        const k = w.ring * (edge * 0.35 + inside * 0.2);
        if (k > 0.002) mul(y * W + x, 1 - k, [1, 0.93, 0.78]);
      }
  }
  // drawing-pin holes near the corners
  for (let p = 0; p < Math.round(w.pins); p++) {
    const cx = (p % 2 ? W - 6 * px : 6 * px) + (R.next() - 0.5) * 3 * px, cy = (p < 2 ? 6 * px : H - 6 * px) + (R.next() - 0.5) * 3 * px;
    for (let y = Math.max(0, Math.floor(cy - 3 * px)); y < Math.min(H, cy + 3 * px); y++) for (let x = Math.max(0, Math.floor(cx - 3 * px)); x < Math.min(W, cx + 3 * px); x++) {
      const d = Math.hypot(x - cx, y - cy) / px;
      if (d < 0.45) mul(y * W + x, 0.12); else if (d < 2.5) mul(y * W + x, 1 - 0.18 * (1 - d / 2.5) * (Math.sin(Math.atan2(y - cy, x - cx) * 5) * 0.5 + 0.7));
    }
  }
  // worn corners and edges: the surface rubbed off to bare paper
  if (w.corners > 0) {
    const reach = 10 * px * w.corners;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const dc = Math.min(Math.hypot(x, y), Math.hypot(W - x, y), Math.hypot(x, H - y), Math.hypot(W - x, H - y));
      const de = Math.min(x, y, W - 1 - x, H - 1 - y);
      const q = clamp01(1 - dc / reach) * 0.8 + clamp01(1 - de / (1.2 * px * w.corners)) * 0.4;
      if (q > 0.01 && R.next() < q) { const i = y * W + x, k = 0.6 * q; img.r[i] += (paper[0] * 1.02 - img.r[i]) * k; img.g[i] += (paper[1] * 1.02 - img.g[i]) * k; img.b[i] += (paper[2] - img.b[i]) * k; }
    }
  }
  // grime: smoke and hands, darkest round the edges (a pub wall)
  if (w.grime > 0) for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const e = Math.min(x / W, y / H, 1 - x / W, 1 - y / H);
    mul(y * W + x, 1 - w.grime * (0.12 + 0.25 * Math.exp(-e * 12)), [1, 0.96, 0.85]);
  }
}
