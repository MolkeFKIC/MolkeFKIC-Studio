// Turning the machine raster into pictures: the on-screen monitor view, the PAL look, and exports.
import { Raster, W, H, NONE } from './raster';
import { palette } from './colours';
import { Page, Target } from './page';

export const OUT_W = 1536, OUT_H = 1152; // 4:3 square pixels, every scan line exactly 2 pixels tall

/** Area-average each scan line from 1486 steps to `outW` square pixels; repeat each line `lineRepeat` times.
 *  `mix` is the key mix (fade) level: on screen it fades to black, in an export (`keyed`) it fades the alpha. */
export function render(r: Raster, page: Pick<Page, 'keyColour'>, level: 100 | 75, outW: number, lineRepeat: number, keyed: boolean, mix = 1): ImageData {
  const key = keyed ? page.keyColour : null;
  return renderBuf(r.data, W, H, level, outW, lineRepeat, (c) => c === key, mix, keyed);
}

/** A text layer on its own (rolls and crawls as one tall or wide picture): empty places are see-through,
 *  and so is the key colour. Same scale as `render`: OUT_W / W pixels per step, 2 pixels per line. */
export function renderLayer(t: Target, page: Pick<Page, 'keyColour'>, level: 100 | 75): ImageData {
  return renderBuf(t.data, t.w, t.h, level, Math.round(t.w * OUT_W / W), 2, (c) => c === NONE || c === page.keyColour, 1, true);
}

function renderBuf(data: Uint8Array, w: number, h: number, level: 100 | 75, outW: number, lineRepeat: number,
  clear: (c: number) => boolean, mix: number, keyed: boolean): ImageData {
  const pal = palette(level);
  const outH = h * lineRepeat;
  const img = new ImageData(outW, outH);
  const d = img.data;
  const scale = w / outW;
  const line = new Float32Array(outW * 4);
  const rgbMix = keyed ? 1 : mix, aMix = keyed ? mix : 1;
  for (let y = 0; y < h; y++) {
    line.fill(0);
    for (let ox = 0; ox < outW; ox++) {
      const a = ox * scale, b = a + scale;
      let x = Math.floor(a);
      let r0 = 0, g0 = 0, b0 = 0, al = 0, tot = 0;
      while (x < b && x < w) {
        const wgt = Math.min(b, x + 1) - Math.max(a, x);
        const c = data[y * w + x];
        if (!clear(c)) { const p = pal[c]; r0 += p[0] * wgt; g0 += p[1] * wgt; b0 += p[2] * wgt; al += wgt; }
        tot += wgt; x++;
      }
      // colour of the opaque part only (no dark fringes against the key), alpha by coverage
      const k = ox * 4;
      line[k] = al ? r0 / al * rgbMix : 0; line[k + 1] = al ? g0 / al * rgbMix : 0; line[k + 2] = al ? b0 / al * rgbMix : 0;
      line[k + 3] = 255 * al / tot * aMix;
    }
    for (let rep = 0; rep < lineRepeat; rep++) {
      const row = (y * lineRepeat + rep) * outW * 4;
      for (let k = 0; k < outW * 4; k++) d[row + k] = Math.round(line[k]);
    }
  }
  return img;
}

/** Weave two field pictures into one interlaced frame, as on tape: even lines (field 1) from `a`,
 *  odd lines (field 2) from `b`. Both pictures have every scan line as `lineRepeat` pixel rows. */
export function weave(a: ImageData, b: ImageData, lineRepeat: number): ImageData {
  const out = new ImageData(a.width, a.height);
  const rowBytes = a.width * 4;
  for (let y = 0; y < a.height; y++) {
    const src = Math.floor(y / lineRepeat) % 2 === 0 ? a : b;
    out.data.set(src.data.subarray(y * rowBytes, (y + 1) * rowBytes), y * rowBytes);
  }
  return out;
}

/** The picture as a PAL set would show it: colour smears more than brightness, levels 16-235.
 *  Only for the screen; exports stay clean. */
export function palLook(img: ImageData): ImageData {
  const { width: w, height: h, data: s } = img;
  const out = new ImageData(w, h);
  const o = out.data;
  const Y = new Float32Array(w), U = new Float32Array(w), V = new Float32Array(w);
  const cr = Math.round(w / 220);   // chroma ~1.3 MHz against ~5 MHz luma
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const k = (y * w + x) * 4;
      const r = s[k], g = s[k + 1], b = s[k + 2];
      Y[x] = 0.299 * r + 0.587 * g + 0.114 * b;
      U[x] = 0.492 * (b - Y[x]); V[x] = 0.877 * (r - Y[x]);
    }
    const blur = (src: Float32Array, rad: number, delay: number) => {
      const res = new Float32Array(w);
      for (let x = 0; x < w; x++) {
        let acc = 0;
        for (let i = -rad; i <= rad; i++) acc += src[Math.min(w - 1, Math.max(0, x - delay + i))];
        res[x] = acc / (rad * 2 + 1);
      }
      return res;
    };
    const y2 = blur(Y, 1, 0), u2 = blur(U, cr, 1), v2 = blur(V, cr, 1);
    for (let x = 0; x < w; x++) {
      const k = (y * w + x) * 4;
      const yy = y2[x], u = u2[x], v = v2[x];
      const lim = (n: number) => 16 + Math.max(0, Math.min(255, n)) * 219 / 255;
      o[k] = lim(yy + 1.140 * v); o[k + 1] = lim(yy - 0.395 * u - 0.581 * v); o[k + 2] = lim(yy + 2.032 * u);
      o[k + 3] = s[k + 3];
    }
  }
  return out;
}

export function pngBlob(img: ImageData): Promise<Blob> {
  return new Promise((res) => canvasOf(img).toBlob((b) => res(b!), 'image/png'));
}
function canvasOf(img: ImageData) {
  const c = document.createElement('canvas');
  c.width = img.width; c.height = img.height;
  c.getContext('2d')!.putImageData(img, 0, 0);
  return c;
}

export function download(blob: Blob, name: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
