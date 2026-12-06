// PASTEUP: cut-outs, text, and the styles that go round them.
// DPB 7000 brochure: a cut-out is drawn round any area, "as hard or soft as required" (with the air brush
// selected the edge mixes into the background); it can be "picked up and moved around the canvas at will",
// mirrored, "re-sized, and rotated to any desired angle", tacked in place with a press of the stylus and made
// permanent with the 'stick' command. Styles seen on the machine's PASTEUP menu: solid, outline, surround,
// shadow (colour, direction, size) and emboss.
import { PW, PH, PA } from './store';
import { Pt, polyCoverage } from './graphics';
import S from './settings.json';

export type Edge = 'solid' | 'outline' | 'surround' | 'shadow' | 'emboss';
export const EDGES: Edge[] = ['outline', 'surround', 'solid', 'shadow', 'emboss'];
export const DIRS = ['↘', '↓', '↙', '←', '↖', '↑', '↗', '→'];
const DIRV: [number, number][] = [[1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1], [1, 0]];

export interface Cutout {
  src: HTMLCanvasElement;      // the picture, in stored pixels (not yet styled)
  x: number; y: number;        // where its centre sits, in stored pixels
  scale: number; angle: number; flipH: boolean; flipV: boolean;
  tacked: boolean;
  /** prspctve (PASTEUP menu, classic machine): -90..90. Positive narrows the top edge, as if the cut-out lay
   *  back into the picture; negative narrows the bottom. 0 = flat. */
  persp?: number;
}

export function canvas(w: number, h: number) {
  const c = document.createElement('canvas'); c.width = Math.max(1, w); c.height = Math.max(1, h); return c;
}

/** Cut the area inside the drawn outline out of the picture. `feather` (lines) softens the edge. */
export function cutFromPicture(rgba: Uint8ClampedArray, pts: Pt[], feather: number): Cutout | null {
  if (pts.length < 3) return null;
  const P = polyCoverage(pts, PW, PH);
  if (P.w < 2 || P.h < 2) return null;
  let a = P.cov;
  if (feather > 0.5) a = blur(a, P.w, P.h, feather);
  const c = canvas(P.w, P.h), g = c.getContext('2d')!, img = g.createImageData(P.w, P.h);
  for (let y = 0; y < P.h; y++) for (let x = 0; x < P.w; x++) {
    const s = ((P.y0 + y) * PW + P.x0 + x) * 4, d = (y * P.w + x) * 4;
    img.data[d] = rgba[s]; img.data[d + 1] = rgba[s + 1]; img.data[d + 2] = rgba[s + 2];
    img.data[d + 3] = Math.round(Math.min(1, a[y * P.w + x]) * 255);
  }
  g.putImageData(img, 0, 0);
  return { src: c, x: P.x0 + P.w / 2, y: P.y0 + P.h / 2, scale: 1, angle: 0, flipH: false, flipV: false, tacked: false };
}

function blur(a: Float32Array, w: number, h: number, r: number) {
  const rx = Math.max(1, Math.round(r / PA)), ry = Math.max(1, Math.round(r));
  const t = new Float32Array(a.length), o = new Float32Array(a.length);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let s = 0, n = 0;
    for (let k = -rx; k <= rx; k++) { const xx = x + k; if (xx >= 0 && xx < w) s += a[y * w + xx]; n++; }
    t[y * w + x] = s / n;
  }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let s = 0, n = 0;
    for (let k = -ry; k <= ry; k++) { const yy = y + k; if (yy >= 0 && yy < h) s += t[yy * w + x]; n++; }
    o[y * w + x] = s / n;
  }
  return o;
}

// ---------- text ----------
export interface Face { name: string; family: string; file: string; weight: string; style: string; like: string }
/** Free look-alikes for the faces on the machine's Fount Master discs (see docs/project/licences-and-sources.md). */
export const FACES: Face[] = [
  { name: 'Geometric bold', family: 'pb-futura', file: 'jost-latin-700-normal.woff2', weight: '700', style: 'normal', like: 'Jost Bold' },
  { name: 'Calligraphic serif', family: 'pb-photina', file: 'crimson-pro-latin-400-normal.woff2', weight: '400', style: 'normal', like: 'Crimson Pro' },
  { name: 'Calligraphic serif italic', family: 'pb-photina-i', file: 'crimson-pro-latin-400-italic.woff2', weight: '400', style: 'italic', like: 'Crimson Pro Italic' },
  { name: 'Roman', family: 'pb-times', file: 'tinos-latin-400-normal.woff2', weight: '400', style: 'normal', like: 'Tinos' },
  { name: 'Roman bold', family: 'pb-times-b', file: 'tinos-latin-700-normal.woff2', weight: '700', style: 'normal', like: 'Tinos Bold' },
  { name: 'Slab bold', family: 'pb-rockwell', file: 'arvo-latin-700-normal.woff2', weight: '700', style: 'normal', like: 'Arvo Bold' },
  { name: 'Neo-grotesk bold', family: 'pb-univers', file: 'LiberationSans-Bold.ttf', weight: '700', style: 'normal', like: 'Liberation Sans Bold' },
  { name: 'Old-style book', family: 'pb-garamond', file: 'eb-garamond-latin-400-normal.woff2', weight: '400', style: 'normal', like: 'EB Garamond' },
];
let fontsReady: Promise<unknown> | null = null;
export function loadFonts() {
  if (!fontsReady) {
    fontsReady = Promise.all(FACES.map(async (f) => {
      const ff = new FontFace(f.family, `url(./paint-fonts/${f.file})`, { weight: f.weight, style: f.style });
      try { (document.fonts as unknown as { add(f: FontFace): void }).add(await ff.load()); } catch { /* falls back to the system font */ }
    }));
  }
  return fontsReady;
}

export interface TextSet { face: number; height: number; kern: number; space: number }

/** Set a line of type in white, smooth-edged as the machine set it. Height = HEIGHT value in TV lines. */
export function setText(text: string, t: TextSet): HTMLCanvasElement | null {
  if (!text) return null;
  const f = FACES[t.face];
  const probe = canvas(10, 10).getContext('2d')!;
  probe.font = `${f.style} ${f.weight} 100px "${f.family}"`;
  const capAt100 = probe.measureText('H').actualBoundingBoxAscent || 70;
  const px = 100 * (t.height * S.textCapRatio) / capAt100;
  probe.font = `${f.style} ${f.weight} ${px}px "${f.family}"`;
  const set = (g: CanvasRenderingContext2D) => {
    g.font = `${f.style} ${f.weight} ${px}px "${f.family}"`;
    (g as unknown as { letterSpacing: string }).letterSpacing = `${t.kern}px`;
    (g as unknown as { wordSpacing: string }).wordSpacing = `${t.space}px`;
  };
  set(probe);
  const m = probe.measureText(text);
  const asc = Math.ceil(m.fontBoundingBoxAscent ?? px), desc = Math.ceil(m.fontBoundingBoxDescent ?? px * 0.3);
  const wScreen = Math.ceil(m.width + Math.abs(t.kern) + px * 0.2);
  const c = canvas(Math.ceil(wScreen / PA) + 4, asc + desc + 4), g = c.getContext('2d')!;
  g.scale(1 / PA, 1);                       // stored pixels are wider than tall
  set(g); g.fillStyle = '#fff'; g.textBaseline = 'alphabetic';
  g.fillText(text, 2 * PA + px * 0.05, asc + 2);
  return c;
}

/** Colour a white mask and add the style. Colours are CSS strings. */
export function styled(mask: HTMLCanvasElement, fill: string | null, edge: Edge, edgeColour: string, size: number, dir: number) {
  const w = mask.width, h = mask.height, pad = Math.ceil(size + 2);
  const padX = Math.ceil(pad / PA) + 1;
  const out = canvas(w + padX * 2, h + pad * 2), g = out.getContext('2d')!;
  const tint = (col: string) => {
    const c = canvas(w, h), cg = c.getContext('2d')!;
    cg.drawImage(mask, 0, 0); cg.globalCompositeOperation = 'source-in'; cg.fillStyle = col; cg.fillRect(0, 0, w, h);
    return c;
  };
  const face = fill ? tint(fill) : mask;
  const grown = () => dilate(mask, Math.max(1, size));
  if (edge === 'shadow') {
    const [dx, dy] = DIRV[dir];
    g.drawImage(tint(edgeColour), padX + dx * size / PA, pad + dy * size);
  } else if (edge === 'surround' || edge === 'outline') {
    const d = grown(), dg = d.getContext('2d')!;
    dg.globalCompositeOperation = 'source-in'; dg.fillStyle = edgeColour; dg.fillRect(0, 0, d.width, d.height);
    g.drawImage(d, padX - Math.ceil(size / PA) - 1, pad - Math.ceil(size) - 1);
    if (edge === 'outline') {             // hollow: the edge only
      g.globalCompositeOperation = 'destination-out'; g.drawImage(mask, padX, pad); g.globalCompositeOperation = 'source-over';
      return out;
    }
  } else if (edge === 'emboss') {
    const s = Math.max(1, Math.round(size / 2));
    g.globalAlpha = 0.6;
    g.drawImage(tint('#ffffff'), padX - s / PA, pad - s);
    g.drawImage(tint('#000000'), padX + s / PA, pad + s);
    g.globalAlpha = 1;
  }
  g.drawImage(face, padX, pad);
  return out;
}

/** Grow a mask by r lines all round (round on screen). */
function dilate(mask: HTMLCanvasElement, r: number) {
  const rx = Math.ceil(r / PA) + 1, ry = Math.ceil(r) + 1;
  const w = mask.width, h = mask.height;
  const src = mask.getContext('2d')!.getImageData(0, 0, w, h).data;
  const ow = w + rx * 2, oh = h + ry * 2;
  const c = canvas(ow, oh), g = c.getContext('2d')!, img = g.createImageData(ow, oh);
  const offs: [number, number][] = [];
  for (let dy = -ry; dy <= ry; dy++) for (let dx = -rx; dx <= rx; dx++) if ((dx * PA) ** 2 + dy * dy <= r * r + 0.5) offs.push([dx, dy]);
  // horizontal runs first would be faster; cut-outs are small enough for the direct way
  for (let y = 0; y < oh; y++) for (let x = 0; x < ow; x++) {
    let m = 0;
    for (const [dx, dy] of offs) {
      const sx = x - rx + dx, sy = y - ry + dy;
      if (sx < 0 || sy < 0 || sx >= w || sy >= h) continue;
      const a = src[(sy * w + sx) * 4 + 3];
      if (a > m) { m = a; if (m === 255) break; }
    }
    img.data[(y * ow + x) * 4 + 3] = m; img.data[(y * ow + x) * 4] = img.data[(y * ow + x) * 4 + 1] = img.data[(y * ow + x) * 4 + 2] = 255;
  }
  g.putImageData(img, 0, 0);
  return c;
}

/** The cut-out drawn where it sits, on a transparent 720 x 576 frame. */
export function place(cut: Cutout, look: HTMLCanvasElement): HTMLCanvasElement {
  const c = canvas(PW, PH), g = c.getContext('2d')!;
  g.imageSmoothingQuality = 'high';
  g.translate(cut.x, cut.y);
  g.scale(1 / PA, 1);
  g.rotate(cut.angle * Math.PI / 180);
  g.scale(PA * cut.scale * (cut.flipH ? -1 : 1), cut.scale * (cut.flipV ? -1 : 1));
  g.drawImage(cut.persp ? perspective(look, cut.persp) : look, -look.width / 2, -look.height / 2);
  return c;
}

/** The cut-out tilted back (or forward): each line is drawn narrower towards the far edge, and the far lines are
 *  squeezed closer together, as a picture lying at an angle looks. [stand-in: the machine's maths isn't published] */
function perspective(look: HTMLCanvasElement, persp: number): HTMLCanvasElement {
  const w = look.width, h = look.height, k = 1 - Math.abs(persp) / 100;  // width of the far edge, 0.1..1
  const c = canvas(w, h), g = c.getContext('2d')!;
  g.imageSmoothingQuality = 'high';
  for (let y = 0; y < h; y++) {
    const t = persp > 0 ? 1 - y / h : y / h;           // 1 at the far edge, 0 at the near edge
    const s = 1 - (1 - k) * t;                          // line width here
    // depth: rows near the far edge cover more of the source (foreshortening)
    const v = (y + 0.5) / h, d = persp > 0 ? 1 - v : v;
    const src = persp > 0 ? 1 - Math.pow(d, 1 / (1 + (1 - k))) : Math.pow(d, 1 / (1 + (1 - k)));
    const sy = Math.min(h - 1, Math.max(0, Math.floor(src * h)));
    g.drawImage(look, 0, sy, w, 1, (w - w * s) / 2, y, w * s, 1);
  }
  return c;
}
