// HOME COMPUTER tab: bringing in a modern picture (a photo, a Blender render, a screenshot) and making it obey the
// machine: its palette size, its master colours, its cell rules. Dithering is the period way of faking more colours.
import { Mode, dist } from './machines';
import { Project, Frame, blankFrame, cellsAcross, cellsDown, cellSlots, ehbRgb, regsFor } from './picture';
import { BAYER4 } from './draw';

export type Dither = 'none' | 'ordered' | 'diffusion';
export interface ConvertOpts { dither: Dither; newPalette: boolean; strength: number }

type RGB = [number, number, number];
/** Median cut: n representative colours of a set of pixels. */
export function medianCut(px: RGB[], n: number): RGB[] {
  if (!px.length) return [[0, 0, 0]];
  let boxes: RGB[][] = [px];
  while (boxes.length < n) {
    let bi = -1, bw = -1, ch = 0;
    boxes.forEach((b, i) => {
      if (b.length < 2) return;
      for (let k = 0; k < 3; k++) { let lo = 255, hi = 0; for (const c of b) { if (c[k] < lo) lo = c[k]; if (c[k] > hi) hi = c[k]; } const w = (hi - lo) * [1.2, 1.5, 1][k]; if (w > bw) { bw = w; bi = i; ch = k; } }
    });
    if (bi < 0 || bw <= 0) break;
    const b = boxes[bi].slice().sort((p, q) => p[ch] - q[ch]), mid = b.length >> 1;
    boxes.splice(bi, 1, b.slice(0, mid), b.slice(mid));
  }
  return boxes.map((b) => { const s = [0, 0, 0]; for (const c of b) { s[0] += c[0]; s[1] += c[1]; s[2] += c[2]; } return s.map((v) => Math.round(v / b.length)) as RGB; });
}

/** Convert an RGBA picture (already the canvas size) into a frame for this mode. May change p.regs (new palette). */
export function convert(p: Project, mo: Mode, img: ImageData, o: ConvertOpts): Frame {
  const f = blankFrame(p, mo), W = p.w, H = p.h, d = img.data, m = mo.m;
  const seeThrough = (i: number) => p.transparent0 && d[i * 4 + 3] < 128;
  const samples: RGB[] = [];
  for (let i = 0; i < W * H; i += Math.max(1, Math.floor(W * H / 40000))) if (!seeThrough(i)) samples.push([d[i * 4], d[i * 4 + 1], d[i * 4 + 2]]);

  if (o.newPalette && (mo.kind === 'registers' || mo.kind === 'ehb' || mo.kind === 'ham')) {
    const n = mo.registers!, skip = p.transparent0 ? 1 : 0;
    const want = medianCut(samples, n - skip).map((c) => m.nearest(c[0], c[1], c[2]));
    const uniq = [...new Set(want)];
    const regs = p.regs.slice(0, n);
    while (regs.length < n) regs.push(0);
    for (let k = 0; k < n - skip; k++) regs[k + skip] = uniq[k] ?? regs[k + skip];
    p.regs = regs;
  }
  // the colours a pixel may become, per pen
  let pens: { pen: number; c: RGB }[] = [];
  if (mo.kind === 'registers' || mo.kind === 'cga' || mo.kind === 'ehb') {
    const regs = regsFor(p, mo), cols = regs.map((c) => m.rgb(c));
    pens = cols.map((c, k) => ({ pen: k, c })).filter((q) => !(p.transparent0 && q.pen === 0));
    if (mo.kind === 'ehb') pens = pens.concat(cols.slice(0, 32).map((c, k) => ({ pen: 32 + k, c: ehbRgb(mo, c) })));
  }
  const err = new Float32Array(W * H * 3); // error carried for diffusion
  const target = (x: number, y: number): RGB => {
    const i = y * W + x, s = o.strength;
    let r = d[i * 4], g = d[i * 4 + 1], b = d[i * 4 + 2];
    if (o.dither === 'diffusion') { r += err[i * 3]; g += err[i * 3 + 1]; b += err[i * 3 + 2]; }
    if (o.dither === 'ordered') { const t = ((BAYER4[(y & 3) * 4 + (x & 3)] + 0.5) / 16 - 0.5) * 64 * s; r += t; g += t; b += t; }
    return [r, g, b];
  };
  const spread = (x: number, y: number, want: RGB, got: RGB) => {
    if (o.dither !== 'diffusion') return;
    const e = [0, 1, 2].map((k) => (want[k] - got[k]) * o.strength);
    const add = (dx: number, dy: number, w: number) => { const xx = x + dx, yy = y + dy; if (xx < 0 || xx >= W || yy >= H) return; const j = (yy * W + xx) * 3; err[j] += e[0] * w; err[j + 1] += e[1] * w; err[j + 2] += e[2] * w; };
    add(1, 0, 7 / 16); add(-1, 1, 3 / 16); add(0, 1, 5 / 16); add(1, 1, 1 / 16);
  };
  const nearestOf = (list: { pen: number; c: RGB }[], c: RGB) => { let best = list[0], bd = Infinity; for (const q of list) { const dd = dist(c[0], c[1], c[2], q.c); if (dd < bd) { bd = dd; best = q; } } return best; };

  if (mo.kind === 'registers' || mo.kind === 'cga' || mo.kind === 'ehb') {
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x;
      if (seeThrough(i)) { f.px[i] = 0; continue; }
      const want = target(x, y), q = nearestOf(pens, want);
      f.px[i] = q.pen; spread(x, y, want, q.c);
    }
    return f;
  }
  if (mo.kind === 'ham') {
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const want = target(x, y), code = m.nearest(clamp(want[0]), clamp(want[1]), clamp(want[2]));
      f.ham![y * W + x] = code; spread(x, y, want, m.rgb(code));
    }
    return f;
  }
  // cell modes: per cell, the best own colours, then each pixel to the nearest of the cell's colours
  const cw = mo.cell![0], chh = mo.cell![1], ca = cellsAcross(p, mo), cd = cellsDown(p, mo), sh = mo.shared ?? 0, own = (mo.slots ?? 0) - sh;
  const all = Array.from({ length: m.size }, (_, k) => ({ pen: k, c: m.rgb(k) as RGB }));
  for (let cy = 0; cy < cd; cy++) for (let cx = 0; cx < ca; cx++) {
    const cell = cy * ca + cx, xs: number[] = [], ys: number[] = [];
    for (let y = cy * chh; y < Math.min(H, cy * chh + chh); y++) for (let x = cx * cw; x < Math.min(W, cx * cw + cw); x++) { xs.push(x); ys.push(y); }
    const shared = cellSlots(p, mo, f, cell).slice(0, sh);
    const wants = xs.map((x, k) => [d[(ys[k] * W + x) * 4], d[(ys[k] * W + x) * 4 + 1], d[(ys[k] * W + x) * 4 + 2]] as RGB);
    let chosen: number[];
    if (mo.kind === 'zx') chosen = bestZxPair(wants, all);
    else {
      // greedy: add the colour that lowers the cell's error most, own slots at a time
      chosen = [];
      for (let k = 0; k < own; k++) {
        let best = 0, be = Infinity;
        for (const q of all) {
          const set = [...shared, ...chosen, q.pen];
          let e = 0; for (const w of wants) { let mn = Infinity; for (const s of set) { const dd = dist(w[0], w[1], w[2], m.rgb(s)); if (dd < mn) mn = dd; } e += mn; }
          if (e < be) { be = e; best = q.pen; }
        }
        chosen.push(best);
      }
    }
    for (let k = 0; k < own; k++) f.cells![cell * own + k] = chosen[k];
    const slots = [...shared, ...chosen].map((c, k) => ({ pen: k, c: m.rgb(c) as RGB }));
    const usable = slots.filter((q) => !(p.transparent0 && q.pen === 0));
    xs.forEach((x, k) => {
      const y = ys[k], i = y * W + x;
      if (seeThrough(i)) { f.px[i] = 0; return; }
      const want = target(x, y), q = nearestOf(usable.length ? usable : slots, want);
      f.px[i] = q.pen; spread(x, y, want, q.c);
    });
  }
  return f;
}
const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
/** Spectrum: the best PAPER and INK for a cell (both normal or both BRIGHT). Returns [paper, ink]. */
function bestZxPair(wants: RGB[], all: { pen: number; c: RGB }[]): number[] {
  let best = [7, 0], be = Infinity;
  for (const bank of [0, 8]) for (let a = 0; a < 8; a++) for (let b = a; b < 8; b++) {
    const ca = all[a + bank].c, cb = all[b + bank].c;
    let e = 0; for (const w of wants) e += Math.min(dist(w[0], w[1], w[2], ca), dist(w[0], w[1], w[2], cb));
    if (e < be) { be = e; best = [a + bank, b + bank]; }
  }
  return best;
}

/** Scale a picture into the canvas the way it will be seen (pixel shape), filling it (crop) or fitting it (bars). */
export function fitInto(src: CanvasImageSource, sw: number, sh: number, w: number, h: number, par: number, cover: boolean): ImageData {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d')!;
  const seenW = w * par, scale = cover ? Math.max(seenW / sw, h / sh) : Math.min(seenW / sw, h / sh);
  const dw = sw * scale / par, dh = sh * scale;
  g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
  g.drawImage(src, (w - dw) / 2, (h - dh) / 2, dw, dh);
  return g.getImageData(0, 0, w, h);
}
