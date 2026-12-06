// TV Chain stage G: one pass through period Rec. 601 digital kit (a graphics or effects box): R'G'B' -> 8-bit
// Y Cb Cr codes, the period luma FIR, 4:4:4 -> 4:2:2 with the period chroma FIR, the line-end ramp, and back.
import { SpecTable } from './spec';
import { Planes } from './planes';
import { W601, H601 } from './pal';
import { PIC_X0, PIC_W } from './camera';

/** Stage G. In and out: R'G'B' on the 720 x 576 grid. */
export function studioDigital(p: Planes, s: SpecTable): Planes {
  const kr = s.v('G.luma_equation', 'kr'), kg = s.v('G.luma_equation', 'kg'), kb = s.v('G.luma_equation', 'kb');
  const q = s.row('G.8_bit_quantising').values as Record<string, number>;
  const lumaTaps = s.arr('G.period_luma_fir', 'taps'), chromaTaps = s.arr('G.period_chroma_decimation_fir', 'taps');
  const cmin = q.code_min, cmax = q.code_max;
  const quant = (v: number) => Math.min(cmax, Math.max(cmin, Math.round(v)));
  const Y = new Float32Array(W601), Cb = new Float32Array(W601), Cr = new Float32Array(W601);
  const fir = (src: Float32Array, taps: number[], i: number) => {
    const half = (taps.length - 1) >> 1; let a = 0;
    for (let k = 0; k < taps.length; k++) a += taps[k] * src[Math.min(W601 - 1, Math.max(0, i + k - half))];
    return a;
  };
  // line-end ramp (spec: values "ramp up from black at the ends of the line"; length is a stand-in: 4 samples)
  const RAMP = 4;
  const ramp = (x: number) => {
    const a = x - PIC_X0, b = PIC_X0 + PIC_W - 1 - x, d = Math.min(a, b);
    return d < 0 ? 0 : d >= RAMP ? 1 : 0.5 - 0.5 * Math.cos(Math.PI * (d + 0.5) / RAMP);
  };
  const yc = new Float32Array(W601), cbc = new Float32Array(W601), crc = new Float32Array(W601);
  for (let y = 0; y < H601; y++) {
    const o = y * W601;
    for (let x = 0; x < W601; x++) {
      const r = p.r[o + x], g = p.g[o + x], b = p.b[o + x];
      const ey = kr * r + kg * g + kb * b;
      Y[x] = q.y_scale * ey + q.y_black;
      Cr[x] = q.cr_scale * (r - ey) + q.c_centre;
      Cb[x] = q.cb_scale * (b - ey) + q.c_centre;
    }
    for (let x = 0; x < W601; x++) {
      const k = ramp(x);
      yc[x] = quant(q.y_black + (fir(Y, lumaTaps, x) - q.y_black) * k);
      // 4:2:2: chroma kept on the even samples (co-sited with Y samples 0, 2, 4 ...), filtered first
      if (x % 2 === 0) {
        cbc[x] = quant(q.c_centre + (fir(Cb, chromaTaps, x) - q.c_centre) * k);
        crc[x] = quant(q.c_centre + (fir(Cr, chromaTaps, x) - q.c_centre) * k);
      }
    }
    // back to 4:4:4 for the encoder: odd samples are the mean of their neighbours (interpolator is a stand-in)
    for (let x = 1; x < W601; x += 2) {
      const nx = Math.min(W601 - 2, x + 1);
      cbc[x] = 0.5 * (cbc[x - 1] + cbc[nx]); crc[x] = 0.5 * (crc[x - 1] + crc[nx]);
    }
    for (let x = 0; x < W601; x++) {
      const ey = (yc[x] - q.y_black) / q.y_scale;
      const r = ey + (crc[x] - q.c_centre) / q.cr_scale, b = ey + (cbc[x] - q.c_centre) / q.cb_scale;
      p.r[o + x] = r; p.b[o + x] = b; p.g[o + x] = (ey - kr * r - kb * b) / kg;
    }
  }
  return p;
}
