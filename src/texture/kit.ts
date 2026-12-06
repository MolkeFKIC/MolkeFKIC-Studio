// TEXTURE tab: the hand-painted kit (Stage 6). Bakes from your model to start a painting the way hand-painted games
// are painted: contact shadow (AO), edges and cavities (curvature), a top-down light gradient, the light box's light
// painted in, and worn edges. Each becomes an ordinary layer you can paint over, mask or delete.
import { blur } from './filters';
import { fbm } from './noise';

/** Grow covered texels outward by `n` so seams never show a dark line (works on w*h*c with cover in the last channel). */
export function grow(f: Float32Array, w: number, h: number, c: number, n: number) {
  for (let pass = 0; pass < n; pass++) {
    const src = f.slice();
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = (y * w + x) * c; if (src[i + c - 1] > 0) continue;
      for (const [ox, oy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const X = x + ox, Y = y + oy; if (X < 0 || Y < 0 || X >= w || Y >= h) continue; const j = (Y * w + X) * c; if (src[j + c - 1] > 0) { for (let k = 0; k < c; k++) f[i + k] = src[j + k]; break; } }
    }
  }
}
/** Curvature from the baked normals and positions: 0.5 flat, above = convex edge, below = cavity. Returns (value, cover). */
export function curvature(nrm: Float32Array, pos: Float32Array, w: number, h: number, strength: number): Float32Array {
  const n = w * h, raw = new Float32Array(n), cov = new Float32Array(n);
  // typical texel size in the world, to ignore neighbours across a UV seam
  let tsum = 0, tc = 0;
  for (let i = 0; i < n - 1; i += 7) if (pos[i * 4 + 3] > 0.9 && pos[(i + 1) * 4 + 3] > 0.9) { tsum += Math.hypot(pos[i * 4] - pos[i * 4 + 4], pos[i * 4 + 1] - pos[i * 4 + 5], pos[i * 4 + 2] - pos[i * 4 + 6]); tc++; }
  const ts = tc ? tsum / tc : 1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x; if (pos[i * 4 + 3] <= 0) continue; cov[i] = 1;
    let s = 0, k = 0;
    for (const [ox, oy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const X = x + ox, Y = y + oy; if (X < 0 || Y < 0 || X >= w || Y >= h) continue; const j = Y * w + X; if (pos[j * 4 + 3] <= 0) continue;
      const dx = pos[j * 4] - pos[i * 4], dy = pos[j * 4 + 1] - pos[i * 4 + 1], dz = pos[j * 4 + 2] - pos[i * 4 + 2], d2 = dx * dx + dy * dy + dz * dz;
      if (d2 <= 0 || d2 > ts * ts * 16) continue;
      s += ((nrm[j * 4] - nrm[i * 4]) * dx + (nrm[j * 4 + 1] - nrm[i * 4 + 1]) * dy + (nrm[j * 4 + 2] - nrm[i * 4 + 2]) * dz) / Math.sqrt(d2); k++;
    }
    raw[i] = k ? s / k : 0;
  }
  const sm = blur(raw, w, h, 1, 1.5, false), out = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) { out[i * 2] = Math.min(1, Math.max(0, 0.5 + sm[i] * strength * 0.5)); out[i * 2 + 1] = cov[i]; }
  grow(out, w, h, 2, 3);
  return out;
}
/** Top-down gradient: dark at the bottom of the model, light at the top (value, cover). */
export function gradient(pos: Float32Array, w: number, h: number, low: number, high: number): Float32Array {
  let lo = Infinity, hi = -Infinity; const n = w * h;
  for (let i = 0; i < n; i++) if (pos[i * 4 + 3] > 0) { const y = pos[i * 4 + 1]; if (y < lo) lo = y; if (y > hi) hi = y; }
  const out = new Float32Array(n * 2), span = hi - lo || 1;
  for (let i = 0; i < n; i++) if (pos[i * 4 + 3] > 0) { out[i * 2] = low + (high - low) * (pos[i * 4 + 1] - lo) / span; out[i * 2 + 1] = 1; }
  grow(out, w, h, 2, 3);
  return out;
}
/** Light painted in from one direction (wrap lighting, soft like a hand-painted shade): value, cover. */
export function paintedLight(nrm: Float32Array, w: number, h: number, L: number[], wrap: number, steps: number): Float32Array {
  const n = w * h, out = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) if (nrm[i * 4 + 3] > 0) {
    let v = (nrm[i * 4] * L[0] + nrm[i * 4 + 1] * L[1] + nrm[i * 4 + 2] * L[2] + wrap) / (1 + wrap); v = Math.min(1, Math.max(0, v));
    if (steps > 1) v = Math.round(v * (steps - 1)) / (steps - 1);
    out[i * 2] = v; out[i * 2 + 1] = 1;
  }
  grow(out, w, h, 2, 3);
  return out;
}
/** Worn edges: convex curvature broken up by noise (a mask 0..1 as value, cover). */
export function edgeWear(curv: Float32Array, w: number, h: number, amount: number, breakup: number, seed: number): Float32Array {
  const n = w * h, out = new Float32Array(n * 2);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x; if (curv[i * 2 + 1] <= 0) { out[i * 2 + 1] = 1; continue; }
    const edge = Math.max(0, curv[i * 2] - 0.5) * 2, nz = fbm(x / w, y / h, 8, 5, seed);
    const v = edge * (1 + amount * 3) - (1 - amount) - (nz - 0.5) * breakup * 2;
    out[i * 2] = Math.min(1, Math.max(0, v * 3)); out[i * 2 + 1] = 1;
  }
  return out;
}
