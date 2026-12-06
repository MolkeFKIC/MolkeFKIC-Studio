// TV Chain: a waveform monitor and a vectorscope, drawn from the decoded R'G'B' signal (what a studio engineer's
// scopes would see at the end of the chain). Luma uses the PAL weights; the vectorscope plots U and V with boxes for
// the 75 % and 100 % colour bars, so a saturation or hue change is easy to read off.
import { Planes } from './planes';
import { PIC_X0, PIC_W } from './camera';

export interface Scope { width: number; height: number; data: Uint8ClampedArray }
const KR = 0.299, KG = 0.587, KB = 0.114, KU = 0.493, KV = 0.877;

function image(w: number, h: number) { const d = new Uint8ClampedArray(w * h * 4); for (let i = 3; i < d.length; i += 4) d[i] = 255; return d; }
function plotDensity(d: Uint8ClampedArray, hist: Uint32Array, scale: number, rgb: [number, number, number]) {
  for (let i = 0; i < hist.length; i++) {
    if (!hist[i]) continue;
    const a = Math.min(1, Math.log1p(hist[i]) / Math.log1p(scale));
    d[i * 4] = Math.max(d[i * 4], rgb[0] * a); d[i * 4 + 1] = Math.max(d[i * 4 + 1], rgb[1] * a); d[i * 4 + 2] = Math.max(d[i * 4 + 2], rgb[2] * a);
  }
}
function line(d: Uint8ClampedArray, w: number, x0: number, y0: number, x1: number, y1: number, c: number[]) {
  const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1);
  for (let k = 0; k <= n; k++) {
    const x = Math.round(x0 + (x1 - x0) * k / n), y = Math.round(y0 + (y1 - y0) * k / n), i = (y * w + x) * 4;
    if (i >= 0 && i < d.length) { d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2]; }
  }
}

/** Waveform: luma of every sample, picture width across (702 samples -> 351 columns), -10 % to 110 % up. */
export function waveform(sig: Planes): Scope {
  const W = 351, H = 240, lo = -0.1, hi = 1.1;
  const hist = new Uint32Array(W * H);
  for (let y = 0; y < sig.h; y++) for (let x = 0; x < PIC_W; x++) {
    const i = y * sig.w + PIC_X0 + x;
    const v = KR * sig.r[i] + KG * sig.g[i] + KB * sig.b[i];
    const row = Math.round((hi - v) / (hi - lo) * (H - 1));
    if (row >= 0 && row < H) hist[row * W + (x >> 1)]++;
  }
  const d = image(W, H);
  for (const [pct, c] of [[0, [110, 70, 30]], [100, [110, 70, 30]], [50, [55, 40, 25]], [103, [120, 30, 30]]] as [number, number[]][]) {
    const y = Math.round((hi - pct / 100) / (hi - lo) * (H - 1));
    line(d, W, 0, y, W - 1, y, c);
  }
  plotDensity(d, hist, 2 * sig.h, [120, 255, 140]);
  return { width: W, height: H, data: d };
}

/** Vectorscope: U across, V up. 100 % bars land on the outer boxes, 75 % bars on the inner ones. */
export function vectorscope(sig: Planes): Scope {
  const S = 240, c = S / 2, scale = 0.42 * S / 0.632; // 100 % red sits about 85 % of the way to the edge
  const hist = new Uint32Array(S * S);
  for (let y = 0; y < sig.h; y++) for (let x = PIC_X0; x < PIC_X0 + PIC_W; x++) {
    const i = y * sig.w + x, r = sig.r[i], g = sig.g[i], b = sig.b[i], yy = KR * r + KG * g + KB * b;
    const px = Math.round(c + KU * (b - yy) * scale), py = Math.round(c - KV * (r - yy) * scale);
    if (px >= 0 && px < S && py >= 0 && py < S) hist[py * S + px]++;
  }
  const d = image(S, S);
  line(d, S, 0, c, S - 1, c, [50, 50, 50]); line(d, S, c, 0, c, S - 1, [50, 50, 50]);
  for (let k = 0; k < 360; k++) {
    const a = k * Math.PI / 180, r0 = 0.632 * scale;
    const i = (Math.round(c - Math.sin(a) * r0) * S + Math.round(c + Math.cos(a) * r0)) * 4;
    d[i] = d[i + 1] = d[i + 2] = 60;
  }
  const bars = [[1, 1, 0], [0, 1, 1], [0, 1, 0], [1, 0, 1], [1, 0, 0], [0, 0, 1]];
  for (const [amp, box] of [[1, 5], [0.75, 3]]) for (const [r, g, b] of bars) {
    const yy = KR * r + KG * g + KB * b, px = Math.round(c + KU * (b - yy) * amp * scale), py = Math.round(c - KV * (r - yy) * amp * scale);
    const col = amp === 1 ? [200, 120, 40] : [140, 90, 40];
    line(d, S, px - box, py - box, px + box, py - box, col); line(d, S, px - box, py + box, px + box, py + box, col);
    line(d, S, px - box, py - box, px - box, py + box, col); line(d, S, px + box, py - box, px + box, py + box, col);
  }
  plotDensity(d, hist, sig.h * 8, [120, 255, 140]);
  return { width: S, height: S, data: d };
}
