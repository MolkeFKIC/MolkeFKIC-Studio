// TV Chain: getting a picture into the 625-line frame (framing, exposure), and stage D, the camera's own
// processing: gamma with its linear toe, knee, white clip, saturation and detail (edge) enhancement.
// The lens and pickup (stages B and C) come in M3; until then the scene goes straight to the camera processor.
import { SpecTable } from './spec';
import { Planes, planes } from './planes';
import { ChainSettings, Framing, Place, isIdentityPlace } from './settings';
import { resamplePlane, firFromResponse, convolve, bandPass2, lowPass, rgbToXyz, inv3, mul3, M3 } from './dsp';
import { LinearImage } from './exr';
import { W601, H601, F601 } from './pal';

/** The 4:3 picture is 702 of the 720 samples (52 µs), centred: samples 9 to 710. */
export const PIC_X0 = 9, PIC_W = 702;

/** Where the source picture lands in the 702 x 576 picture, for each framing. */
export function frameRect(w: number, h: number, framing: Framing) {
  const target = 4 / 3, src = w / h;
  if (framing === 'squeeze') return { sx: 0, sy: 0, sw: w, sh: h, dy: 0, dh: H601 };
  if (framing === 'letterbox' && src > target) {
    const dh = Math.round(H601 * target / src / 2) * 2; // 16:9 -> 432 lines, as PALplus letterbox
    return { sx: 0, sy: 0, sw: w, sh: h, dy: (H601 - dh) / 2, dh };
  }
  // centre cut: the middle 4:3 of a wide picture (or the middle of a tall one)
  if (src > target) { const sw = h * target; return { sx: (w - sw) / 2, sy: 0, sw, sh: h, dy: 0, dh: H601 }; }
  const sh = w / target; return { sx: 0, sy: (h - sh) / 2, sw: w, sh, dy: 0, dh: H601 };
}

/** The framing's source rectangle after a move / zoom (it may reach past the picture's edges: that part is black). */
export function placedRect(w: number, h: number, framing: Framing, place: Place) {
  const f = frameRect(w, h, framing);
  const sw = f.sw / place.zoom, sh = f.sh / place.zoom;
  const cx = f.sx + f.sw / 2 - place.x * sw, cy = f.sy + f.sh / 2 - place.y * H601 * sh / f.dh;
  return { sx: cx - sw / 2, sy: cy - sh / 2, sw, sh, dy: f.dy, dh: f.dh };
}

/** Scene light -> the 720 x 576 grid (still linear, Rec. 709 primaries), with exposure applied. */
export function toFrame(img: LinearImage, set: ChainSettings): Planes {
  if (!isIdentityPlace(set.place)) return toFramePlaced(img, set, set.place!);
  const f = frameRect(img.width, img.height, set.framing);
  const out = planes(W601, H601);
  const gain = Math.pow(2, set.exposureEV);
  const chans: ['r' | 'g' | 'b', Float32Array][] = [['r', img.r], ['g', img.g], ['b', img.b]];
  for (const [k, src] of chans) {
    const pic = resamplePlane(src, img.width, img.height, PIC_W, f.dh, f.sx, f.sy, f.sw, f.sh);
    const dst = out[k];
    for (let y = 0; y < f.dh; y++) for (let x = 0; x < PIC_W; x++) {
      dst[(y + f.dy) * W601 + PIC_X0 + x] = Math.max(0, pic[y * PIC_W + x] * gain);
    }
  }
  return out;
}

/** toFrame with the picture moved / zoomed: only the part of the frame the picture covers is filled; the rest
 *  stays black, as on a rostrum camera. Same resampler, same exposure; nothing after this step knows it moved. */
export function toFramePlaced(img: LinearImage, set: ChainSettings, place: Place): Planes {
  const f = placedRect(img.width, img.height, set.framing, place);
  const out = planes(W601, H601);
  const kx = PIC_W / f.sw, ky = f.dh / f.sh; // frame samples per source pixel
  const span = (s0: number, len: number, n: number, k: number, dn: number) => {
    const d0 = Math.max(0, Math.min(dn, Math.round((Math.max(0, s0) - s0) * k)));
    const d1 = Math.max(0, Math.min(dn, Math.round((Math.min(n, s0 + len) - s0) * k)));
    return { d0, d1, s0: s0 + d0 / k, sl: (d1 - d0) / k };
  };
  const X = span(f.sx, f.sw, img.width, kx, PIC_W), Y = span(f.sy, f.sh, img.height, ky, f.dh);
  const ow = X.d1 - X.d0, oh = Y.d1 - Y.d0;
  if (ow <= 0 || oh <= 0) return out;
  const gain = Math.pow(2, set.exposureEV);
  const chans: ['r' | 'g' | 'b', Float32Array][] = [['r', img.r], ['g', img.g], ['b', img.b]];
  for (const [k, src] of chans) {
    const pic = resamplePlane(src, img.width, img.height, ow, oh, X.s0, Y.s0, X.sl, Y.sl);
    const dst = out[k];
    for (let y = 0; y < oh; y++) for (let x = 0; x < ow; x++) {
      dst[(y + Y.d0 + f.dy) * W601 + PIC_X0 + X.d0 + x] = Math.max(0, pic[y * ow + x] * gain);
    }
  }
  return out;
}

const REC709 = { r: [0.64, 0.33], g: [0.30, 0.60], b: [0.15, 0.06], w: [0.3127, 0.3290] }; // capture contract: Rec. 709 / D65

/** Rec. 709 scene light -> the camera's EBU-referenced RGB (the camera is lined up for EBU phosphors). */
export function rec709ToEbu(s: SpecTable): M3 {
  const e = s.row('M.studio_monitor_primaries_ebu').values as Record<string, number[]>;
  const w = [s.v('M.white_point', 'x'), s.v('M.white_point', 'y')];
  return mul3(inv3(rgbToXyz(e.R, e.G, e.B, w)), rgbToXyz(REC709.r, REC709.g, REC709.b, REC709.w));
}

export function applyMatrix(p: Planes, m: M3): void {
  for (let i = 0; i < p.r.length; i++) {
    const r = p.r[i], g = p.g[i], b = p.b[i];
    p.r[i] = m[0][0] * r + m[0][1] * g + m[0][2] * b;
    p.g[i] = m[1][0] * r + m[1][1] * g + m[1][2] * b;
    p.b[i] = m[2][0] * r + m[2][1] * g + m[2][2] * b;
  }
}

/** Stage D. In: linear camera RGB. Out: R'G'B' signal (1.0 = peak white). */
export function camera(p: Planes, s: SpecTable, set: ChainSettings): Planes {
  const D = set.D;
  const gid = D.gamma === 'bbc' ? 'D.gamma_bbc_0_4_curve' : 'D.gamma_generic_itv_rt';
  const ex = s.num(gid), toe = s.v(gid, 'toe_slope'), bp = s.v(gid, 'breakpoint'), sc = s.v(gid, 'scale'), off = s.v(gid, 'offset');
  const oetf = (L: number) => (L < bp ? toe * L : sc * Math.pow(L, ex) - off);
  const knee = (V: number) => {
    if (D.knee && V > D.kneePoint) V = D.kneePoint + (V - D.kneePoint) * D.kneeSlope;
    return Math.min(D.clip, V);
  };
  const kr = s.v('G.luma_equation', 'kr'), kg = s.v('G.luma_equation', 'kg'), kb = s.v('G.luma_equation', 'kb');
  const n = p.r.length;
  const Y = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let r = knee(oetf(Math.max(0, p.r[i]))), g = knee(oetf(Math.max(0, p.g[i]))), b = knee(oetf(Math.max(0, p.b[i])));
    const y = kr * r + kg * g + kb * b;
    r = y + D.saturation * (r - y); g = y + D.saturation * (g - y); b = y + D.saturation * (b - y);
    p.r[i] = r; p.g[i] = g; p.b[i] = b; Y[i] = y;
  }
  // detail: horizontal band-pass around hDetailMHz (kept off above 4.43 MHz), vertical [-1/4, 1/2, -1/4] over
  // the same field's lines (two frame rows apart); both cored, added to all three colours (it lifts luma only)
  if (D.hDetail > 0 || D.vDetail > 0) {
    const fc = D.hDetailMHz * 1e6, keep = s.v('D.horizontal_detail_peaking', 'keep_below_mhz') * 1e6;
    const h = firFromResponse((f) => bandPass2(fc, 1.5)(f) * lowPass(keep - 0.5e6, 0.4e6)(f), F601, 31);
    const k = s.arr('D.vertical_detail', 'kernel');
    const core = (x: number) => (x > D.coring ? x - D.coring : x < -D.coring ? x + D.coring : 0);
    const line = new Float32Array(W601), hp = new Float32Array(W601);
    for (let y = 0; y < H601; y++) {
      const o = y * W601;
      line.set(Y.subarray(o, o + W601));
      convolve(line, h, hp);
      const up = y >= 2 ? o - 2 * W601 : o, dn = y < H601 - 2 ? o + 2 * W601 : o;
      for (let x = 0; x < W601; x++) {
        const vd = k[0] * Y[up + x] + k[1] * Y[o + x] + k[2] * Y[dn + x];
        const d = D.hDetail * core(hp[x]) + D.vDetail * core(vd);
        p.r[o + x] += d; p.g[o + x] += d; p.b[o + x] += d;
      }
    }
  }
  return p;
}
