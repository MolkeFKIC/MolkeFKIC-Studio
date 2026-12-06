// PRINT LAB: office machines. The analogue photocopier (light discharges a charged drum, toner sticks where charge
// is left, heat fuses it) and the Group 3 fax (CCITT T.4: 1728 dots across 215 mm, 3.85 or 7.7 lines per mm,
// black or white only, printed on thermal paper).
import { Img, blank, blurPlane, noisePlane, sample, rng, clamp01, fitTo, luma } from './image';
import { num, vals } from './spec';
import { drawDots } from './glyphs';

// ---------- photocopier ----------
export interface CopySettings {
  generations: number;  // 1 = a copy of the original, 2 = a copy of that copy...
  darkness: number;     // -3..+3, the machine's darker / lighter keys
  contrast: number;     // 1 = normal
  electrode: boolean;   // a development electrode fills big black areas; without one they come out hollow
  toner: number;        // stray toner on the white (0..1)
  streaks: number;      // dirty drum and glass (0..1)
  skew: number;         // degrees the sheet sits crooked on the glass, each pass (max)
  widthMm: number;      // printed width of the picture
  margin: number;
}

export function copySizeMm(s: { widthMm: number; margin: number }, aspect: number): [number, number] {
  return [s.widthMm + 2 * s.margin, s.widthMm / aspect + 2 * s.margin];
}

export function photocopy(src: Img, s: CopySettings, dpi: number, seed: number) {
  const notes: string[] = [];
  const R = rng(seed);
  const pxPerMm = dpi / 25.4;
  const picW = Math.round(s.widthMm * pxPerMm), picH = Math.max(4, Math.round((s.widthMm * src.h / src.w) * pxPerMm));
  const m = Math.round(s.margin * pxPerMm), W = picW + 2 * m, H = picH + 2 * m;
  const opt = vals<{ lp_mm: number; dmax: number; edge_reach_mm: number }>('P.copy.optics');
  const white = num('P.copy.paper'), black = Math.pow(10, -opt.dmax);
  const page = fitTo(src, picW, picH, 'cover');
  // the original on white paper, as one grey plane (copiers of the period were black only)
  let refl = new Float32Array(W * H).fill(white);
  for (let y = 0; y < picH; y++) for (let x = 0; x < picW; x++) { const i = y * picW + x; refl[(y + m) * W + x + m] = luma(page.r[i], page.g[i], page.b[i]); }
  // a streak on the drum stays in the same place on every copy from this machine
  const streakX = [0, 1, 2].map(() => R.next() * W), streakW = [0, 1, 2].map(() => (0.2 + R.next() * 0.6) * pxPerMm);
  const lensSigma = (0.187 / opt.lp_mm) * pxPerMm;     // a gaussian lens whose MTF is 50 % at lp_mm
  const reach = opt.edge_reach_mm * pxPerMm;
  for (let gen = 0; gen < Math.max(1, s.generations); gen++) {
    // lay it on the glass: a little crooked and shifted
    const a = ((R.next() * 2 - 1) * s.skew * Math.PI) / 180, sh = [(R.next() - 0.5) * pxPerMm, (R.next() - 0.5) * pxPerMm];
    if (a || gen > 0) {
      const t = new Float32Array(W * H), ca = Math.cos(a), sa = Math.sin(a), cx = W / 2, cy = H / 2;
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const dx = x - cx - sh[0], dy = y - cy - sh[1], sx = cx + dx * ca + dy * sa, sy = cy - dx * sa + dy * ca;
        t[y * W + x] = sx < 0 || sy < 0 || sx > W - 1 || sy > H - 1 ? 0.03 : sample(refl, W, H, sx, sy); // lid open: black round the edge
      }
      refl = t;
    }
    // light through the lens onto the drum: charge is left where the original is dark
    blurPlane(refl, W, H, lensSigma);
    const lamp = Math.pow(2, -s.darkness * 0.35);
    const V = new Float32Array(W * H);
    // the drum discharges roughly with the log of the light (a mid grey leaves about half the charge)
    for (let i = 0; i < V.length; i++) V[i] = clamp01(1 - Math.pow(Math.max(0, refl[i] * lamp), 0.4));
    // development: with no electrode the field only reaches out from the edges of a solid (US 3011474)
    let F = V;
    if (!s.electrode) {
      const lo = V.slice(); blurPlane(lo, W, H, reach);
      F = new Float32Array(V.length);
      // a wide black keeps only about half its pull in the middle; its edges get extra (the fringe field)
      for (let i = 0; i < V.length; i++) F[i] = clamp01(V[i] - 0.55 * lo[i] + 0.5 * (V[i] - lo[i]));
    }
    const toner = noisePlane(W, H, R, 0.012 * pxPerMm);
    const out = new Float32Array(W * H);
    const c = 3 * s.contrast;
    for (let i = 0; i < out.length; i++) {
      let d = clamp01((F[i] - 0.5) * c + 0.5 + toner[i] * 0.08);
      if (s.toner > 0 && R.next() < s.toner * 0.0015) d = Math.max(d, 0.85); // stray toner
      out[i] = white + (black - white) * d;
    }
    // dirty drum / glass streaks
    if (s.streaks > 0) for (let k = 0; k < 3; k++) {
      const x0 = streakX[k], ww = streakW[k] * s.streaks, dark = 0.25 * s.streaks * (k === 0 ? 1 : 0.4);
      for (let y = 0; y < H; y++) for (let x = Math.max(0, Math.floor(x0 - ww * 2)); x < Math.min(W, x0 + ww * 2); x++) {
        const q = Math.exp(-((x - x0) * (x - x0)) / (2 * ww * ww + 1e-6)) * dark;
        out[y * W + x] = out[y * W + x] * (1 - q) + black * q;
      }
    }
    blurPlane(out, W, H, 0.25 * lensSigma); // the fuser melts the toner a little
    refl = out;
  }
  notes.push(`${s.generations} generation(s), ${s.electrode ? 'development electrode (solids filled)' : 'no development electrode (solids hollow)'}.`);
  const img = blank(W, H);
  img.r.set(refl); img.g.set(refl); img.b.set(refl);
  // toner is a very slightly warm black on bluish-white bond paper
  for (let i = 0; i < W * H; i++) { const v = refl[i]; img.r[i] = v; img.g[i] = v; img.b[i] = v * 1.02; }
  return { img, notes };
}

// ---------- fax ----------
export interface FaxSettings {
  fine: boolean;         // 7.7 lines/mm instead of 3.85
  photo: boolean;        // the photo key: dithered greys
  threshold: number;     // -1..1: lighter / darker
  paper: 'white' | 'beige' | 'yellow';
  header: string;        // the sending machine's header line
  errors: number;        // line errors per page (noisy phone line)
  years: number;         // thermal paper ageing
  widthMm: number;       // width of the picture on the page (max 215)
}
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

export function faxSizeMm(s: FaxSettings, aspect: number): [number, number] {
  const line = vals<{ mm: number }>('P.fax.line');
  return [line.mm, Math.min(297, s.widthMm / aspect) + 14];
}

export function fax(src: Img, s: FaxSettings, dpi: number, seed: number) {
  const notes: string[] = [];
  const R = rng(seed);
  const line = vals<{ pels: number; mm: number }>('P.fax.line'), vert = vals<{ standard: number; fine: number }>('P.fax.vertical');
  const lpmm = s.fine ? vert.fine : vert.standard, pelMm = line.mm / line.pels;
  const [pageW, pageH] = faxSizeMm(s, src.w / src.h);
  const cols = line.pels, rows = Math.round(pageH * lpmm);
  // the page as the sender's scanner saw it: picture centred under a header strip, on white
  const picWmm = Math.min(line.mm - 10, s.widthMm), picHmm = picWmm * src.h / src.w;
  const pw = Math.round(picWmm / pelMm), ph = Math.max(2, Math.round(picHmm * lpmm));
  const pic = fitTo(src, pw, ph, 'cover');
  const g = new Float32Array(cols * rows).fill(1);
  const ox = Math.round((cols - pw) / 2), oy = Math.round(10 * lpmm);
  for (let y = 0; y < ph && y + oy < rows; y++) for (let x = 0; x < pw; x++) g[(y + oy) * cols + x + ox] = luma(pic.r[y * pw + x], pic.g[y * pw + x], pic.b[y * pw + x]);
  // black or white only
  const bits = new Uint8Array(cols * rows);
  const thr = 0.5 + s.threshold * 0.2;
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
    const v = Math.pow(g[y * cols + x], 1 / 2.2);
    bits[y * cols + x] = s.photo ? (v < (BAYER[(y & 3) * 4 + (x & 3)] + 0.5) / 16 + (thr - 0.5) ? 1 : 0) : v < thr ? 1 : 0;
  }
  // the header line the sending machine adds (5 x 7 dots, doubled vertically on fine)
  drawDots(bits, cols, rows, s.header, 24, Math.round(2.5 * lpmm), 2, s.fine ? 2 : 1);
  // a noisy line: a damaged line is either dropped and replaced by the line above, or its run lengths go wrong
  const perLine = s.errors / Math.max(1, rows);
  for (let y = 1; y < rows; y++) if (R.next() < perLine) {
    if (R.next() < 0.6) bits.copyWithin(y * cols, (y - 1) * cols, y * cols);
    else { const x0 = Math.floor(R.next() * cols), shift = Math.floor(R.next() * 40) - 20;
      for (let x = cols - 1; x >= x0; x--) { const sx = x - shift; bits[y * cols + x] = sx >= 0 && sx < cols ? bits[y * cols + sx] ^ (R.next() < 0.02 ? 1 : 0) : 1; } }
  }
  notes.push(`Group 3 fax: ${cols} dots across ${line.mm} mm, ${lpmm} lines/mm (${s.fine ? 'fine' : 'standard'}), ${rows} lines.`);
  // the receiving machine prints it on thermal paper; dots spread a little
  const th = vals<{ papers: Record<string, number[]>; image: number[]; fade_years: number }>('P.fax.thermal');
  const paper = th.papers[s.paper] ?? th.papers.white, ink = th.image.slice();
  const fade = 1 - Math.exp(-s.years / th.fade_years);
  const p2 = paper.map((v, c) => v * (1 - fade * [0.05, 0.08, 0.2][c])); // the paper browns
  const ink2 = ink.map((v, c) => v + (p2[c] - v) * fade * 0.6);         // and the image fades toward it
  const W = Math.round((pageW / 25.4) * dpi), H = Math.round((pageH / 25.4) * dpi);
  const k = new Float32Array(cols * rows);
  for (let i = 0; i < k.length; i++) k[i] = bits[i];
  // nearest dot: each pel is a 0.124 mm wide, 0.26 (or 0.13) mm tall block, as the print head lays them
  const big = new Float32Array(W * H);
  for (let y = 0; y < H; y++) { const sy = Math.min(rows - 1, Math.floor((y + 0.5) * rows / H)); for (let x = 0; x < W; x++) big[y * W + x] = k[sy * cols + Math.min(cols - 1, Math.floor((x + 0.5) * cols / W))]; }
  blurPlane(big, W, H, Math.max(0.3, 0.03 * dpi / 25.4));
  // weak heating elements leave faint vertical lines
  const weak = new Float32Array(W);
  for (let x = 0; x < W; x++) weak[x] = 1;
  for (let j = 0; j < 3; j++) { const x = Math.floor(R.next() * W); for (let d = -1; d <= 1; d++) if (x + d >= 0 && x + d < W) weak[x + d] = 0.55; }
  const img = blank(W, H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x, a = big[i] * weak[x];
    img.r[i] = p2[0] + (ink2[0] - p2[0]) * a; img.g[i] = p2[1] + (ink2[1] - p2[1]) * a; img.b[i] = p2[2] + (ink2[2] - p2[2]) * a;
  }
  return { img, notes };
}
