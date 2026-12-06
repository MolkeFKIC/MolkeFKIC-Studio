// PRINT LAB: printing presses. Newspapers (coldset offset on newsprint), magazines and posters (offset on coated or
// uncoated stock) and screen-printed posters. The screen is drawn dot by dot at the real ruling and angles, the dots
// grow on the press (dot gain), each plate sits slightly off register, and the inks multiply on the paper.
import { Img, blank, blurPlane, noisePlane, rng, clamp01, fitTo } from './image';
import { num, vals } from './spec';

export type PressKind = 'newspaper' | 'magazine' | 'poster' | 'screenprint';
export type Dot = 'round' | 'square' | 'elliptical';
export type Stockname = 'news' | 'uncoated' | 'coated';

export interface PressSettings {
  kind: PressKind;
  colour: boolean;         // newspaper: black only, or four colour
  lpi: number;             // screen ruling
  dot: Dot;
  gain: number;            // dot gain at 50 % in points (spec default by paper)
  compensate: number;      // 0..1 how much of the gain the pre-press films allowed for
  register: number;        // mm, worst plate offset
  ink: number;             // 1 = the spec's solid ink density
  widthMm: number;         // printed width of the picture
  margin: number;          // mm of paper round it
  showThrough: number;     // newsprint: the other side of the page showing through (art control)
  gcr: number;             // 0..1 how much black replaces colour
  spots: string[];         // screen print: the inks, darkest first (hex)
}

interface Inks { k: number; c: number; m: number; y: number; paper: number[] }
const paperOf = (s: PressSettings): Stockname => (s.kind === 'newspaper' ? 'news' : s.kind === 'magazine' ? 'coated' : 'uncoated');

// ---------- screens: a threshold per position in the cell, made from the dot's spot function ----------
const N = 64;
const lutCache = new Map<Dot, Float32Array>();
function screenLut(dot: Dot): Float32Array {
  const hit = lutCache.get(dot);
  if (hit) return hit;
  const spot = (u: number, v: number) => (dot === 'round' ? u * u + v * v : dot === 'square' ? Math.abs(u) + Math.abs(v) : u * u + 1.9 * v * v + 0.05 * Math.abs(v));
  const vals2 = new Float32Array(N * N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) vals2[y * N + x] = spot((x + 0.5) / N - 0.5, (y + 0.5) / N - 0.5) + ((x * 7 + y * 13) % 17) * 1e-7;
  // a position's threshold = the share of the cell with a smaller spot value, so coverage a inks exactly a of the cell
  const order = [...vals2.keys()].sort((a, b) => vals2[a] - vals2[b]);
  const lut = new Float32Array(N * N);
  order.forEach((idx, rank) => { lut[idx] = (rank + 0.5) / (N * N); });
  lutCache.set(dot, lut);
  return lut;
}

/** Ink coverage (0..1) of one plate at each pixel: the screen at `angle`, dots grown by the press. */
function plate(cov: Float32Array, w: number, h: number, pxPerMm: number, lpi: number, angle: number, dot: Dot,
  gain: number, dx: number, dy: number, rough: Float32Array | null, roughAmt: number): Float32Array {
  const lut = screenLut(dot), out = new Float32Array(w * h);
  const cell = (25.4 / lpi) * pxPerMm, ca = Math.cos((angle * Math.PI) / 180), sa = Math.sin((angle * Math.PI) / 180);
  const soft = 1.6 / cell; // about a pixel of edge, in coverage units
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    const a0 = cov[i];
    // the press: dots grow most in the middle tones (a parabola through 0 and 1 with `gain` at 50 %)
    const a = clamp01(a0 + gain * 4 * a0 * (1 - a0));
    if (a <= 0) continue;
    const X = (x - dx) / cell, Y = (y - dy) / cell;
    let u = X * ca + Y * sa, v = -X * sa + Y * ca;
    u -= Math.floor(u); v -= Math.floor(v);
    let t = lut[Math.min(N - 1, (v * N) | 0) * N + Math.min(N - 1, (u * N) | 0)];
    if (rough) t += rough[i] * roughAmt;
    out[i] = a >= 1 ? 1 : clamp01((a - t) / soft + 0.5);
  }
  return out;
}

const hex = (h: string) => { const n = parseInt(h.replace('#', ''), 16); return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255].map((c) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4))); };

export function pressSizeMm(s: PressSettings, aspect: number): [number, number] {
  return [s.widthMm + 2 * s.margin, s.widthMm / aspect + 2 * s.margin];
}

export function pressPrint(src: Img, s: PressSettings, years: number, dpi: number, seed: number) {
  const notes: string[] = [];
  const R = rng(seed);
  const pxPerMm = dpi / 25.4;
  const picW = Math.round(s.widthMm * pxPerMm), picH = Math.max(4, Math.round((s.widthMm * src.h / src.w) * pxPerMm));
  const m = Math.round(s.margin * pxPerMm), W = picW + 2 * m, H = picH + 2 * m;
  const pic = fitTo(src, picW, picH, 'cover');
  const stockName = paperOf(s);
  const allInks = vals<Record<string, Inks> & { impurity: Record<string, number[]> }>('P.ht.inks');
  const inks = allInks[stockName], imp = allInks.impurity;
  const paper = inks.paper.slice();
  // newsprint goes yellow-brown with the years (lignin), stand-in rate
  if (years > 0 && stockName === 'news') { const t = 1 - Math.exp(-years / 25); paper[0] *= 1 - 0.10 * t; paper[1] *= 1 - 0.16 * t; paper[2] *= 1 - 0.38 * t; }
  else if (years > 0) { const t = 1 - Math.exp(-years / 60); paper[2] *= 1 - 0.15 * t; paper[1] *= 1 - 0.05 * t; }
  // pre-press: what coverage each pixel asks for
  const n = picW * picH;
  const reg = s.kind === 'screenprint' ? vals<{ register_mm: number }>('P.ht.screenprint').register_mm : s.register;
  const off = () => [(R.next() * 2 - 1) * reg * pxPerMm, (R.next() * 2 - 1) * reg * pxPerMm];
  const fibre = stockName === 'news' ? noisePlane(picW, picH, R, 0.03 * pxPerMm) : stockName === 'uncoated' ? noisePlane(picW, picH, R, 0.02 * pxPerMm) : null;
  const roughAmt = stockName === 'news' ? 0.07 : 0.035;
  const gain = s.gain / 100;
  const pre = (a: number) => { // the films allow for some of the gain the press will add
    if (s.compensate <= 0 || gain <= 0) return a;
    const g = gain * s.compensate; // solve a' + g*4a'(1-a') = a
    const A = -4 * g, B = 1 + 4 * g, C = -a;
    return Math.abs(A) < 1e-9 ? a : clamp01((-B + Math.sqrt(B * B - 4 * A * C)) / (2 * A));
  };
  const layers: { cov: Float32Array; ink: number[] }[] = [];
  const dens = (sid: number, col: number[]) => col.map((c) => Math.pow(10, -sid * s.ink * c));
  if (s.kind === 'screenprint') {
    // flat spot inks: each ink covers the tones darker than its step; photos in a coarse screen
    const sp = vals<{ lpi: number }>('P.ht.screenprint');
    const spots = s.spots.length ? s.spots : ['#1a1a1a'];
    spots.forEach((h, idx) => {
      const c = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        const L = Math.pow(0.2126 * pic.r[i] + 0.7152 * pic.g[i] + 0.0722 * pic.b[i], 1 / 2.2);
        const dark = 1 - L;
        // ink number idx prints wherever the tone is darker than its step (darkest ink everywhere darkest)
        c[i] = dark >= (spots.length - idx) / (spots.length + 1) ? 1 : 0;
      }
      const [dx, dy] = off();
      const cov = plate(c, picW, picH, pxPerMm, sp.lpi, 45, 'round', 0, dx, dy, fibre, roughAmt);
      const t = hex(h); // a spot ink's colour on white = its transmission
      layers.push({ cov, ink: t.map((v) => Math.max(0.02, v / Math.max(0.05, paper[0]))) });
    });
    notes.push(`Screen print: ${spots.length} spot inks, register up to ${reg} mm.`);
  } else {
    const ang = vals<{ c: number; m: number; y: number; k: number; single: number }>('P.ht.angles');
    if (s.kind === 'newspaper' && !s.colour) {
      const c = new Float32Array(n);
      for (let i = 0; i < n; i++) c[i] = pre(1 - Math.pow(clamp01(0.2126 * pic.r[i] + 0.7152 * pic.g[i] + 0.0722 * pic.b[i]), 0.45));
      layers.push({ cov: plate(c, picW, picH, pxPerMm, s.lpi, ang.single, s.dot, gain, 0, 0, fibre, roughAmt), ink: dens(inks.k, imp.k) });
    } else {
      const C = new Float32Array(n), M = new Float32Array(n), Y = new Float32Array(n), K = new Float32Array(n);
      const tac = stockName === 'news' ? num('P.ht.tac') / 100 : 3.2;
      for (let i = 0; i < n; i++) {
        let c = 1 - Math.pow(clamp01(pic.r[i]), 0.45), mm = 1 - Math.pow(clamp01(pic.g[i]), 0.45), y = 1 - Math.pow(clamp01(pic.b[i]), 0.45);
        const k = Math.min(c, mm, y) * s.gcr;
        c -= k; mm -= k; y -= k;
        const sum = c + mm + y + k;
        if (sum > tac) { const f = Math.max(0, (tac - k) / (c + mm + y)); c *= f; mm *= f; y *= f; }
        C[i] = pre(c); M[i] = pre(mm); Y[i] = pre(y); K[i] = pre(k);
      }
      for (const [cov, a, sid, ink] of [[Y, ang.y, inks.y, imp.y], [M, ang.m, inks.m, imp.m], [C, ang.c, inks.c, imp.c], [K, ang.k, inks.k, imp.k]] as [Float32Array, number, number, number[]][]) {
        const [dx, dy] = off();
        layers.push({ cov: plate(cov, picW, picH, pxPerMm, s.lpi, a, s.dot, gain, dx, dy, fibre, roughAmt), ink: dens(sid, ink) });
      }
      if (stockName === 'news') notes.push(`Newsprint: total ink held to ${Math.round(tac * 100)} %.`);
    }
    notes.push(`${s.lpi} lpi ${s.dot} dots, gain ${s.gain} points at 50 %, register up to ${reg} mm.`);
  }
  const out = blank(W, H);
  out.r.fill(paper[0]); out.g.fill(paper[1]); out.b.fill(paper[2]);
  // the other side of the page (newsprint is thin): a faint, soft, mirrored picture
  let back: Float32Array | null = null;
  if (s.showThrough > 0) {
    back = new Float32Array(n);
    for (let y = 0; y < picH; y++) for (let x = 0; x < picW; x++) back[y * picW + x] = 1 - (0.2126 * pic.r[y * picW + picW - 1 - x] + 0.7152 * pic.g[y * picW + picW - 1 - x] + 0.0722 * pic.b[y * picW + picW - 1 - x]);
    blurPlane(back, picW, picH, 0.4 * pxPerMm);
  }
  for (let y = 0; y < picH; y++) for (let x = 0; x < picW; x++) {
    const i = y * picW + x, o = (y + m) * W + x + m;
    let r = paper[0], g = paper[1], b = paper[2];
    for (const L of layers) { const a = L.cov[i]; if (a > 0) { r *= 1 - a + a * L.ink[0]; g *= 1 - a + a * L.ink[1]; b *= 1 - a + a * L.ink[2]; } }
    if (back) { const k = 1 - back[i] * s.showThrough * 0.25; r *= k; g *= k; b *= k; }
    out.r[o] = r; out.g[o] = g; out.b[o] = b;
  }
  // ink spreads into the paper a little (optical and mechanical softening at the edges)
  const spread = (stockName === 'news' ? 0.025 : stockName === 'uncoated' ? 0.015 : 0.008) * pxPerMm;
  for (const p of [out.r, out.g, out.b]) blurPlane(p, W, H, spread);
  return { img: out, notes };
}

export function defaultGain(kind: PressKind): number {
  const g = vals<{ newsprint: number; coated: number; uncoated: number }>('P.ht.dot_gain');
  return kind === 'newspaper' ? g.newsprint : kind === 'magazine' ? g.coated : g.uncoated;
}
