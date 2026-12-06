// TV Chain on the graphics card, the whole picture (4 Dec 2026): framing, stages A to D (or E and F for film),
// G (Rec. 601 4:2:2), a component studio tape, then H to L (gpu.ts) and M (the picture tube), with one upload of
// the source picture and one read-back of the before, after and signal pictures. Every number and every random draw
// comes from the same place as the processor engine (camera.ts, front.ts, digital.ts, tape.ts, display.ts), so the two
// agree to float rounding; `npm run test:gpu` measures it. The processor stays the reference and the fallback.
import { R, W, MAIN } from './gpukit';
import type { GpuPal, Buf } from './gpu';
import { SpecTable } from './spec';
import { ChainSettings, isIdentityPlace } from './settings';
import { Planes } from './planes';
import { LinearImage } from './exr';
import { W601, H601, F601, DecodeInfo } from './pal';
import { PIC_X0, PIC_W, frameRect, placedRect, rec709ToEbu } from './camera';
import { plan, firFromResponse, bandPass2, lowPass } from './dsp';
import { lighting, tubeMtf, cometThreshold, grainSigma, weaveAt } from './front';
import { FORMATS, componentNumbers } from './tape';
import { OUT_W, OUT_H, visible, phosphorMatrix, brightnessFor } from './display';

const CX = PIC_X0 + PIC_W / 2 - 0.5, CY = H601 / 2 - 0.5;

export const FRONT_KERNELS: Record<string, string> = {
  // the vertical pass of resamplePlane: column i of `src` (n wide) through the plan's weights for output row `row`
  vgather: R(1, 'src') + W(2, 'dst') + R(3, 'idx', 'array<i32>') + R(4, 'w') + MAIN(`
    let o = row * u.taps; var acc = 0.0;
    for (var t = 0u; t < u.taps; t++) { let wt = w[o + t]; if (wt != 0.0) { acc += wt * src[u32(idx[o + t]) * u.n + i]; } }
    dst[k] = acc;`),
  // the framed picture into the 720 x 576 frame (inLen x taps at f1, f2), exposure f0, black elsewhere
  place: R(1, 'pic') + W(2, 'dst') + MAIN(`
    let x0 = u32(u.f1); let y0 = u32(u.f2);
    if (i >= x0 && i < x0 + u.inLen && row >= y0 && row < y0 + u.taps) { dst[k] = max(0.0, pic[(row - y0) * u.inLen + (i - x0)] * u.f0); }
    else { dst[k] = 0.0; }`),
  // field 1 from a (even rows), field 2 from b (odd rows)
  weave: R(1, 'a') + R(2, 'b') + W(3, 'dst') + MAIN(`
    if ((row & 1u) == 1u) { dst[k] = b[k]; } else { dst[k] = a[k]; }`),
  // stage A's gains (f0-f2) then the Rec. 709 -> EBU matrix (f3-f11), in place
  gainMat: W(1, 'r') + W(2, 'g') + W(3, 'b') + MAIN(`
    let x = r[k] * u.f0; let y = g[k] * u.f1; let z = b[k] * u.f2;
    r[k] = u.f3 * x + u.f4 * y + u.f5 * z; g[k] = u.f6 * x + u.f7 * y + u.f8 * z; b[k] = u.f9 * x + u.f10 * y + u.f11 * z;`),
  // dst(x, y) = src at (f0 x + f1, f2 y + f3), bilinear, edges held (front.ts warp)
  warp: R(1, 'src') + W(2, 'dst') + MAIN(`
    let xm = f32(u.n - 1u); let ym = f32(u.rows - 1u);
    let x = min(xm, max(0.0, u.f0 * f32(i) + u.f1)); let y = min(ym, max(0.0, u.f2 * f32(row) + u.f3));
    let x0 = floor(x); let y0 = floor(y); let x1 = min(xm, x0 + 1.0); let y1 = min(ym, y0 + 1.0); let fx = x - x0; let fy = y - y0;
    let a = src[u32(y0) * u.n + u32(x0)]; let bb = src[u32(y0) * u.n + u32(x1)]; let c = src[u32(y1) * u.n + u32(x0)]; let d = src[u32(y1) * u.n + u32(x1)];
    dst[k] = a + (bb - a) * fx + (c - a) * fy + (a - bb - c + d) * fx * fy;`),
  // vertical FIR (taps = 2r + 1), edges held
  firV: R(1, 'src') + W(2, 'dst') + R(3, 'h') + MAIN(`
    let r = i32(u.taps - 1u) / 2; let last = i32(u.rows) - 1; var acc = 0.0;
    for (var t = 0; t < i32(u.taps); t++) { acc += h[t] * src[u32(clamp(i32(row) + t - r, 0, last)) * u.n + i]; }
    dst[k] = acc;`),
  // stage B: lateral softness towards the corners and cos^4 vignetting (amount f6); centre fault when f7 = 1
  lensMix: W(1, 'c') + R(2, 'soft') + MAIN(`
    let uu = (f32(i) - u.f0) / u.f2; let vv = (f32(row) - u.f1) / u.f3;
    if (u.f7 > 0.5) { let w = exp(-(uu * uu + vv * vv) / 0.15); c[k] += (soft[k] - c[k]) * w; return; }
    let t2 = (uu * u.f4) * (uu * u.f4) + (vv * u.f5) * (vv * u.f5); let cos4 = 1.0 / ((1.0 + t2) * (1.0 + t2));
    let r2 = min(1.0, (uu * uu + vv * vv) / 2.0);
    c[k] = (c[k] + (soft[k] - c[k]) * u.f6 * r2) * (1.0 - u.f6 * (1.0 - cos4));`),
  // tube: charge above the comet threshold f0 set aside (it blooms), in place
  comet: W(1, 'c') + W(2, 'ex') + MAIN(`
    let e = c[k] - u.f0;
    if (e > 0.0) { ex[k] = e; c[k] = u.f0; } else { ex[k] = 0.0; }`),
  // tube: bloom added back, then the target gamma f0
  addPow: W(1, 'c') + R(2, 'b') + MAIN(`
    let x = max(0.0, c[k] + b[k]);
    c[k] = select(0.0, pow(x, u.f0), x > 0.0);`),
  // CCD field integration: two neighbouring rows added
  fieldInt: R(1, 'src') + W(2, 'dst') + MAIN(`
    let nr = select(row, row + 1u, row < u.rows - 1u);
    dst[k] = 0.5 * (src[k] + src[nr * u.n + i]);`),
  // CCD smear: each column's sum x f0 added to the whole column (one thread per column)
  smear: W(1, 'c') + MAIN(`
    var s = 0.0;
    for (var y = 0u; y < u.inLen; y++) { s += c[y * u.n + i]; }
    let add = s * u.f0;
    for (var y = 0u; y < u.inLen; y++) { c[y * u.n + i] += add; }`, 'u.n'),
  // stage D: OETF with its linear toe (f0-f4), knee (f5-f7), clip f8, saturation f12 round luma (f9-f11)
  oetf: R(1, 'ir') + R(2, 'ig') + R(3, 'ib') + W(4, 'r') + W(5, 'g') + W(6, 'b') + W(7, 'yy') + MAIN(`
    var c = vec3f(ir[k], ig[k], ib[k]);
    for (var q = 0; q < 3; q++) {
      let L = max(0.0, c[q]);
      var V = select(u.f3 * pow(max(L, 1e-30), u.f0) - u.f4, u.f1 * L, L < u.f2);
      if (u.f5 > 0.5 && V > u.f6) { V = u.f6 + (V - u.f6) * u.f7; }
      c[q] = min(u.f8, V);
    }
    let y = u.f9 * c.x + u.f10 * c.y + u.f11 * c.z;
    r[k] = y + u.f12 * (c.x - y); g[k] = y + u.f12 * (c.y - y); b[k] = y + u.f12 * (c.z - y); yy[k] = y;`),
  // stage D detail: horizontal (hp) and vertical [k0 k1 k2] over the same field, cored (f3), weights f4, f5
  detail: R(1, 'yy') + R(2, 'hp') + W(3, 'r') + W(4, 'g') + W(5, 'b') + MAIN(`
    let up = select(row, row - 2u, row >= 2u); let dn = select(row, row + 2u, row + 2u < u.rows);
    let vd = u.f0 * yy[up * u.n + i] + u.f1 * yy[k] + u.f2 * yy[dn * u.n + i];
    let h = hp[k];
    let ch = select(select(0.0, h + u.f3, h < -u.f3), h - u.f3, h > u.f3);
    let cv = select(select(0.0, vd + u.f3, vd < -u.f3), vd - u.f3, vd > u.f3);
    let d = u.f4 * ch + u.f5 * cv;
    r[k] += d; g[k] += d; b[k] += d;`),
  // stage D switched off: a plain 0.45 gamma, in place
  plainGamma: W(1, 'c') + MAIN(`
    c[k] = min(1.03, 1.0993 * pow(max(0.0, c[k]), 0.45) - 0.0993);`),
  // stage G: Rec. 601 8-bit Y Cb Cr, the period luma FIR (inLen taps), 4:2:2 with the chroma FIR (taps), the line-end
  // ramp, and back to R'G'B'. kr kg kb = f0-f2, y_scale f3, y_black f4, cr_scale f5, cb_scale f6, c_centre f7, codes
  // f8-f9, the picture's first sample f10 and width f11.
  digital: R(1, 'ir') + R(2, 'ig') + R(3, 'ib') + W(4, 'r') + W(5, 'g') + W(6, 'b') + R(7, 'lt') + R(8, 'ct') + `
fn at(row: u32, x: i32) -> u32 { return row * u.n + u32(clamp(x, 0, i32(u.n) - 1)); }
fn ey(j: u32) -> f32 { return u.f0 * ir[j] + u.f1 * ig[j] + u.f2 * ib[j]; }
fn quant(v: f32) -> f32 { return min(u.f9, max(u.f8, floor(v + 0.5))); }
fn ramp(x: i32) -> f32 {
  let a = f32(x) - u.f10; let b = u.f10 + u.f11 - 1.0 - f32(x); let d = min(a, b);
  if (d < 0.0) { return 0.0; } if (d >= 4.0) { return 1.0; }
  return 0.5 - 0.5 * cos(3.14159265358979 * (d + 0.5) / 4.0);
}
fn cq(row: u32, x: i32, blue: bool) -> f32 {
  let half = i32(u.taps - 1u) / 2; var a = 0.0;
  for (var t = 0; t < i32(u.taps); t++) {
    let j = at(row, x + t - half); let e = ey(j);
    a += ct[t] * (select(u.f5 * (ir[j] - e), u.f6 * (ib[j] - e), blue) + u.f7);
  }
  return quant(u.f7 + (a - u.f7) * ramp(x));
}` + MAIN(`
    let x = i32(i);
    let half = i32(u.inLen - 1u) / 2; var a = 0.0;
    for (var t = 0; t < i32(u.inLen); t++) { a += lt[t] * (u.f3 * ey(at(row, x + t - half)) + u.f4); }
    let yc = quant(u.f4 + (a - u.f4) * ramp(x));
    var cb = 0.0; var cr = 0.0;
    if ((i & 1u) == 0u) { cb = cq(row, x, true); cr = cq(row, x, false); }
    else { let nx = min(i32(u.n) - 2, x + 1); cb = 0.5 * (cq(row, x - 1, true) + cq(row, nx, true)); cr = 0.5 * (cq(row, x - 1, false) + cq(row, nx, false)); }
    let e = (yc - u.f4) / u.f3;
    let rr = e + (cr - u.f7) / u.f5; let bb = e + (cb - u.f7) / u.f6;
    r[k] = rr; b[k] = bb; g[k] = (e - u.f0 * rr - u.f2 * bb) / u.f1;`),
  // component tape: R'G'B' <-> Y and colour difference (B'-Y', R'-Y'), and a digital copy's quantising
  toYuv: R(1, 'r') + R(2, 'g') + R(3, 'b') + W(4, 'y') + W(5, 'cu') + W(6, 'cv') + MAIN(`
    let yy = u.f0 * r[k] + u.f1 * g[k] + u.f2 * b[k];
    y[k] = yy; cu[k] = b[k] - yy; cv[k] = r[k] - yy;`),
  fromYuv: R(1, 'y') + R(2, 'cu') + R(3, 'cv') + W(4, 'r') + W(5, 'g') + W(6, 'b') + MAIN(`
    let yy = y[k]; let rr = yy + cv[k]; let bb = yy + cu[k];
    r[k] = rr; b[k] = bb; g[k] = (yy - u.f0 * rr - u.f2 * bb) / u.f1;`),
  quantYuv: W(1, 'y') + W(2, 'cu') + W(3, 'cv') + MAIN(`
    y[k] = floor(y[k] * u.f0 + 0.5) / u.f0;
    cu[k] = floor(cu[k] * u.f2 * u.f1 + 0.5) / (u.f1 * u.f2); cv[k] = floor(cv[k] * u.f3 * u.f1 + 0.5) / (u.f1 * u.f3);`),
  // stages E and F: density with grain (f0 = negative gamma, f1 = telecine / negative gamma, f2 = grain sd), dirt
  // specks (inLen of them), master gain f3, lift f4, transfer lift f5
  film: R(1, 'c') + R(2, 'gr') + R(3, 'sp', 'array<vec4f>') + W(4, 'o') + MAIN(`
    let D = u.f0 * log2(max(1e-5, c[k])) * 0.30102999566398 + u.f2 * gr[k];
    var v = exp2(u.f1 * D * 3.32192809488736);
    for (var q = 0u; q < u.inLen; q++) {
      let s = sp[q]; let w = clamp(s.z + 0.5 - length(vec2f(f32(i) - s.x, f32(row) - s.y)), 0.0, 1.0);
      v += (1.0 - v) * w;
    }
    let vv = v * u.f3 + u.f4;
    o[k] = u.f5 + (1.0 - u.f5) * vv;`),
  // line blanking outside the 4:3 picture (f0 = first sample, f1 = width), in place
  blank: W(1, 'c') + MAIN(`
    if (f32(i) < u.f0 || f32(i) >= u.f0 + u.f1) { c[k] = 0.0; }`),
  // stage M: the tube law with the room's light (a table over -0.5 .. 1.5, N = taps) and the phosphors (f0-f8)
  crt: W(1, 'r') + W(2, 'g') + W(3, 'b') + R(4, 'tab') + `
fn law(x: f32) -> f32 {
  let f = (clamp(x, -0.5, 1.5) + 0.5) / 2.0 * f32(u.taps); let j = u32(floor(f));
  return tab[j] + (tab[j + 1u] - tab[j]) * (f - f32(j));
}` + MAIN(`
    let rr = law(r[k]); let gg = law(g[k]); let bb = law(b[k]);
    r[k] = u.f0 * rr + u.f1 * gg + u.f2 * bb; g[k] = u.f3 * rr + u.f4 * gg + u.f5 * bb; b[k] = u.f6 * rr + u.f7 * gg + u.f8 * bb;`),
  // stage M switched off: the signal's values shown as if they were sRGB, in place
  sigView: W(1, 'c') + MAIN(`
    let v = clamp(c[k], 0.0, 1.0);
    c[k] = select(pow((v + 0.055) / 1.055, 2.4), v / 12.92, v <= 0.04045);`),
};

type Tri = [Buf, Buf, Buf];
export interface CardResult { before: Planes; after: Planes; signal: Planes; info?: DecodeInfo }

/** What the card can run whole: one picture (a camera or film picture, or a signal), no vision-mixer layers, keys or
 *  extras. Anything else runs on the processor front end. */
export type CardSource = { kind: 'linear'; img: LinearImage; img2?: LinearImage } | { kind: 'signal'; rgb: Planes };

/** The whole chain on the card. `pal` runs stages H to L when the look has the PAL encoder on. */
export async function fullChain(g: GpuPal, src: CardSource, set: ChainSettings, s: SpecTable, frame: number,
  pal: { J: boolean; K: boolean; N: boolean } | null, progress: (msg: string) => void,
  fr: { set: ChainSettings; frame: number } = { set, frame }): Promise<CardResult> {
  return (await g.redoIfFlagged(() => chainOnce(g, src, set, s, frame, pal, progress, fr))).r;
}
async function chainOnce(g: GpuPal, src: CardSource, set: ChainSettings, s: SpecTable, frame: number,
  pal: { J: boolean; K: boolean; N: boolean } | null, progress: (msg: string) => void,
  fr: { set: ChainSettings; frame: number }): Promise<{ flagged: boolean; r: CardResult }> {
  // the front end (framing, A to F) reads the picture's own settings and frame (an edit's clip), the rest the look's
  const fs = fr.set, ff = fr.frame;
  if (g.lost) throw new Error('The graphics card stopped responding.');
  const P = W601 * H601, temp: Buf[] = [];
  g.flag(true);
  const STO = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST;
  const fresh = (floats: number) => { const b = g.take(floats * 4, STO); temp.push(b); return b; };
  const up = (a: Float32Array) => { const b = g.upload(a); temp.push(b); return b; };
  const tri = (floats = P): Tri => [fresh(floats), fresh(floats), fresh(floats)];
  const run = (k: string, n: number, rows: number, b: Buf[], f: number[] = [], inLen = 0, taps = 0, count?: number) => g.run({ k, n, rows, b, f, inLen, taps, count });
  const fir = (src: Buf, dst: Buf, h: Float32Array) => run('fir', W601, H601, [src, dst, up(h)], [3.4e38], 0, h.length);

  /** resamplePlane on the card: src (w x h) -> dst (ow x oh) from the window x0, y0, sw, sh */
  const resample = (srcB: Buf, w: number, h: number, ow: number, oh: number, x0: number, y0: number, sw: number, sh: number, dst: Buf) => {
    const sx = sw / ow, sy = sh / oh;
    const px = plan(w, ow, x0 + (sx - 1) / 2, sx), py = plan(h, oh, y0 + (sy - 1) / 2, sy);
    const tmp = fresh(ow * h);
    run('gather', ow, h, [srcB, tmp, g.constant(px.idx), g.constant(px.w)], [], w, px.taps);
    run('vgather', ow, oh, [tmp, dst, g.constant(py.idx), g.constant(py.w)], [], 0, py.taps);
  };
  const crop = (p: Tri, overscan: number): Tri => {
    const v = visible(overscan), o = tri(OUT_W * OUT_H);
    p.forEach((c, k) => resample(c, W601, H601, OUT_W, OUT_H, v.x0, v.y0, v.w, v.h, o[k]));
    return o;
  };
  const weave = (a: Tri, b: Tri): Tri => { const o = tri(); a.forEach((x, k) => run('weave', W601, H601, [x, b[k], o[k]])); return o; };
  const warp = (c: Buf, ax: number, bx: number, ay: number, by: number) => { const o = fresh(P); run('warp', W601, H601, [c, o], [ax, bx, ay, by]); return o; };
  const scaleWarp = (c: Buf, e: number) => warp(c, 1 / e, CX - CX / e, 1 / e, CY - CY / e);
  const blur = (c: Buf, sigma: number) => {
    const r = Math.ceil(sigma * 3), h = new Float32Array(2 * r + 1);
    let sum = 0; for (let i = -r; i <= r; i++) { h[i + r] = Math.exp(-(i * i) / (2 * sigma * sigma)); sum += h[i + r]; }
    for (let i = 0; i < h.length; i++) h[i] /= sum;
    const t = fresh(P), o = fresh(P);
    fir(c, t, h); run('firV', W601, H601, [t, o, up(h)], [], 0, h.length);
    return o;
  };

  // ---------- framing (camera.ts toFrame / toFramePlaced) ----------
  const toFrame = (img: LinearImage, st: ChainSettings): Tri => {
    const gain = Math.pow(2, st.exposureEV), out = tri();
    let ow: number, oh: number, x0: number, y0: number, win: [number, number, number, number];
    if (isIdentityPlace(st.place)) {
      const f = frameRect(img.width, img.height, st.framing);
      ow = PIC_W; oh = f.dh; x0 = PIC_X0; y0 = f.dy; win = [f.sx, f.sy, f.sw, f.sh];
    } else {
      const f = placedRect(img.width, img.height, st.framing, st.place!);
      const kx = PIC_W / f.sw, ky = f.dh / f.sh;
      const span = (s0: number, len: number, n: number, k: number, dn: number) => {
        const d0 = Math.max(0, Math.min(dn, Math.round((Math.max(0, s0) - s0) * k)));
        const d1 = Math.max(0, Math.min(dn, Math.round((Math.min(n, s0 + len) - s0) * k)));
        return { d0, d1, s0: s0 + d0 / k, sl: (d1 - d0) / k };
      };
      const X = span(f.sx, f.sw, img.width, kx, PIC_W), Y = span(f.sy, f.sh, img.height, ky, f.dh);
      ow = X.d1 - X.d0; oh = Y.d1 - Y.d0; x0 = PIC_X0 + X.d0; y0 = Y.d0 + f.dy; win = [X.s0, Y.s0, X.sl, Y.sl];
    }
    [img.r, img.g, img.b].forEach((c, k) => {
      if (ow <= 0 || oh <= 0) { run('place', W601, H601, [up(new Float32Array(4)), out[k]], [0, 0, 0], 0, 0); return; }
      const pic = fresh(ow * oh);
      resample(up(c), img.width, img.height, ow, oh, win[0], win[1], win[2], win[3], pic);
      run('place', W601, H601, [pic, out[k]], [gain, x0, y0], ow, oh);
    });
    return out;
  };

  // ---------- stages A to C on one moment's picture (front.ts) ----------
  const lit = lighting(s, fs), m = rec709ToEbu(s);
  const front = (p: Tri): Tri => {
    run('gainMat', W601, H601, p, [...lit.gain, ...m[0], ...m[1], ...m[2]]);
    const film = fs.origin === 'film';
    if (fs.on.B) {
      const a = fs.B.amount;
      if (a > 0) {
        const th = Math.tan((s.v('B.example_angle_of_shot', 'h_deg') / 2) * Math.PI / 180), tv = Math.tan((s.v('B.example_angle_of_shot', 'v_deg') / 2) * Math.PI / 180);
        const ca = 0.0015 * a;
        p = [scaleWarp(p[0], 1 + ca), p[1], scaleWarp(p[2], 1 - ca)];
        for (const c of p) run('lensMix', W601, H601, [c, blur(c, 1.0)], [CX, CY, PIC_W / 2, H601 / 2, th, tv, a, 0]);
      }
      if (fs.B.centreFault) for (const c of p) run('lensMix', W601, H601, [c, blur(c, 2.0)], [CX, CY, PIC_W / 2, H601 / 2, 0, 0, 0, 1]);
    }
    if (!film && fs.on.C) {
      const C = fs.C;
      if (C.pickup === 'tube') {
        const gm = s.num('C.tube_target_transfer_gamma'), T = cometThreshold(s, fs);
        for (const c of p) { const ex = fresh(P); run('comet', W601, H601, [c, ex], [T]); run('addPow', W601, H601, [c, blur(ex, 2)], [gm]); }
        if (C.mtf) { const mt = tubeMtf(s); p = p.map((c, k) => { const o = fresh(P); fir(c, o, mt[k].h); return o; }) as Tri; }
        const e = (C.tubeReg / 100) * 2;
        if (e) p = [scaleWarp(p[0], 1 + e), p[1], scaleWarp(p[2], 1 - e)];
      } else {
        if (C.fieldIntegration) p = p.map((c) => { const o = fresh(P); run('fieldInt', W601, H601, [c, o]); return o; }) as Tri;
        const k = Math.pow(10, s.v('C.ccd_smear', C.smear === 'fit' ? 'FIT_db' : 'IT_db') / 20) / (0.1 * H601);
        for (const c of p) run('smear', W601, 1, [c], [k], H601, 0, W601);
        const d = (C.ccdReg / 100) * PIC_W;
        if (d) p = [warp(p[0], 1, -d, 1, 0), p[1], warp(p[2], 1, d, 1, 0)];
      }
    }
    return p;
  };

  // ---------- the picture up to the PAL encoder ----------
  let sig: Tri, before: Tri;
  const overscan = set.on.M ? set.M.overscan : 0;
  if (src.kind === 'signal') {
    sig = [up(src.rgb.r), up(src.rgb.g), up(src.rgb.b)];
    before = crop(sig, overscan);
    run('sigView', OUT_W, OUT_H, [before[0]]); run('sigView', OUT_W, OUT_H, [before[1]]); run('sigView', OUT_W, OUT_H, [before[2]]);
  } else {
    progress('Framing the picture (graphics card)');
    const film = fs.origin === 'film';
    const f1 = toFrame(src.img, fs), f2 = src.img2 && !film ? toFrame(src.img2, fs) : null;
    before = crop(f2 ? weave(f1, f2) : f1, overscan);
    progress('A to D on the graphics card');
    const lin = f2 ? weave(front(f1), front(f2)) : front(f1);
    if (film) sig = filmTelecine(lin);
    else {
      if (fs.on.C) pickupNoise(lin);
      if (fs.on.D) sig = camera(lin);
      else { for (const c of lin) run('plainGamma', W601, H601, [c]); sig = lin; }
    }
  }
  if (set.on.G) sig = digital(sig);
  const tape = set.on.I ? FORMATS[set.I.format] : null;
  if (tape && (tape.kind === 'component' || tape.kind === 'digital-component')) sig = componentTape(sig);

  // ---------- H to L, then M ----------
  let info: Buf | null = null, signal = sig;
  if (pal) { progress('H to L on the graphics card'); const r = g.pal(sig[0], sig[1], sig[2], s, set, frame, pal, temp); signal = [r.oR, r.oG, r.oB]; info = r.acc; }
  const after = crop(signal, set.on.M ? set.M.overscan : 0);
  if (set.on.M) {
    const M = set.M, b = brightnessFor(M.gamma), floor = 1 / Math.max(1.001, M.contrast - 1), mm = phosphorMatrix(s, M.phosphors);
    const N = 8192, tab = new Float32Array(N + 2);
    for (let k = 0; k <= N + 1; k++) { const x = -0.5 + (k / N) * 2, t = (x + b) / (1 + b); tab[k] = ((t <= 0 ? 0 : Math.pow(t, 2.5)) + floor) / (1 + floor); }
    run('crt', OUT_W, OUT_H, [...after, up(tab)], [...mm[0], ...mm[1], ...mm[2]], 0, N);
  } else for (const c of after) run('sigView', OUT_W, OUT_H, [c]);

  // ---------- one read-back ----------
  const enc = g.submit();
  const O = OUT_W * OUT_H, bytes = (6 * O + 3 * P) * 4 + 32;
  const stage = g.take(bytes, GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST);
  const parts: [Buf, number][] = [[before[0], O], [before[1], O], [before[2], O], [after[0], O], [after[1], O], [after[2], O], [signal[0], P], [signal[1], P], [signal[2], P]];
  let at = 0;
  for (const [b, n] of parts) { enc.copyBufferToBuffer(b, 0, stage, at, n * 4); at += n * 4; }
  if (info) enc.copyBufferToBuffer(info, 0, stage, at, 16);
  enc.copyBufferToBuffer(g.flag(), 0, stage, at + 16, 16);
  g.dev.queue.submit([enc.finish()]);
  await stage.mapAsync(GPUMapMode.READ);
  const raw = stage.getMappedRange(0, bytes).slice(0);
  stage.unmap();
  const all = new Float32Array(raw), flagged = new Uint32Array(raw, at + 16, 1)[0] !== 0;
  g.give([...temp, stage]);
  let o = 0;
  const take = (n: number) => { const a = all.slice(o, o + n); o += n; return a; };
  const bp: Planes = { w: OUT_W, h: OUT_H, r: take(O), g: take(O), b: take(O) };
  const ap: Planes = { w: OUT_W, h: OUT_H, r: take(O), g: take(O), b: take(O) };
  const sp: Planes = { w: W601, h: H601, r: take(P), g: take(P), b: take(P) };
  return { flagged, r: { before: bp, after: ap, signal: sp, info: info ? { burstAmplitude: all[o], accGain: all[o + 1] } : undefined } };

  // ---------- the stages, as functions of the pictures on the card ----------
  function pickupNoise(p: Tri) {
    const C = fs.C, r = g.rand(1000003 + ff * 7919), tube = C.pickup === 'tube';
    const sigma = tube ? Math.pow(10, -C.tubeSnr / 20) : Math.pow(10, -C.ccdSnr / 20) * Math.pow(10, C.gainDb / 20);
    const h = tube ? firFromResponse((f) => Math.min(1, f / 5.5e6), F601, 31) : null;
    let e = 1; if (h) { e = 0; for (const v of h) e += v * v; e = Math.sqrt(e); }
    p.forEach((c, k) => {
      let nb = g.noise([r.block(P)], P, temp);
      if (h) { const o = fresh(P); fir(nb, o, h); nb = o; }
      const t = fresh(P);
      run('addMul', W601, H601, [c, nb, t], [sigma / e]);
      p[k] = t;
    });
  }
  function camera(p: Tri): Tri {
    const D = fs.D, gid = D.gamma === 'bbc' ? 'D.gamma_bbc_0_4_curve' : 'D.gamma_generic_itv_rt';
    const kr = s.v('G.luma_equation', 'kr'), kg = s.v('G.luma_equation', 'kg'), kb = s.v('G.luma_equation', 'kb');
    const o = tri(), Y = fresh(P);
    run('oetf', W601, H601, [...p, ...o, Y], [s.num(gid), s.v(gid, 'toe_slope'), s.v(gid, 'breakpoint'), s.v(gid, 'scale'), s.v(gid, 'offset'),
      D.knee ? 1 : 0, D.kneePoint, D.kneeSlope, D.clip, kr, kg, kb, D.saturation]);
    if (D.hDetail > 0 || D.vDetail > 0) {
      const fc = D.hDetailMHz * 1e6, keep = s.v('D.horizontal_detail_peaking', 'keep_below_mhz') * 1e6;
      const h = firFromResponse((f) => bandPass2(fc, 1.5)(f) * lowPass(keep - 0.5e6, 0.4e6)(f), F601, 31);
      const k = s.arr('D.vertical_detail', 'kernel'), hp = fresh(P);
      fir(Y, hp, h);
      run('detail', W601, H601, [Y, hp, ...o], [k[0], k[1], k[2], D.coring, D.hDetail, D.vDetail]);
    }
    return o;
  }
  function digital(p: Tri): Tri {
    const kr = s.v('G.luma_equation', 'kr'), kg = s.v('G.luma_equation', 'kg'), kb = s.v('G.luma_equation', 'kb');
    const q = s.row('G.8_bit_quantising').values as Record<string, number>;
    const lt = Float32Array.from(s.arr('G.period_luma_fir', 'taps')), ct = Float32Array.from(s.arr('G.period_chroma_decimation_fir', 'taps'));
    const o = tri();
    run('digital', W601, H601, [...p, ...o, up(lt), up(ct)], [kr, kg, kb, q.y_scale, q.y_black, q.cr_scale, q.cb_scale, q.c_centre, q.code_min, q.code_max, PIC_X0, PIC_W], lt.length, ct.length);
    return o;
  }
  function componentTape(p: Tri): Tri {
    const kr = s.v('G.luma_equation', 'kr'), kg = s.v('G.luma_equation', 'kg'), kb = s.v('G.luma_equation', 'kb');
    let yuv = tri();
    run('toYuv', W601, H601, [...p, ...yuv], [kr, kg, kb]);
    const cn = componentNumbers(s, set);
    if (cn.digital) run('quantYuv', W601, H601, yuv, [cn.digital.qy, cn.digital.qc, cn.digital.cb, cn.digital.cr]);
    else {
      const a = cn.analogue!, r = g.rand(set.I.seed * 7717 + frame * 7919 + 11);
      const draw = () => g.noise([r.block(P)], P, temp);
      const shift = up(new Float32Array(H601).fill(a.shift));
      for (let gen = 0; gen < set.I.generations; gen++) {
        yuv = yuv.map((c, k) => {
          const h = k === 0 ? a.hy : a.hc, sigma = k === 0 ? a.sy : a.sc, e = k === 0 ? a.ey : a.ec;
          const t = fresh(P), nf = fresh(P), o = fresh(P);
          fir(c, t, h); fir(draw(), nf, h);
          run('addMul', W601, H601, [t, nf, o], [sigma / e]);
          if (k === 0 || !a.shift) return o;
          const d = fresh(P); run('delayFine', W601, H601, [o, d, shift]); return d;
        }) as Tri;
      }
    }
    const o = tri();
    run('fromYuv', W601, H601, [...yuv, ...o], [kr, kg, kb]);
    return o;
  }
  function filmTelecine(p: Tri): Tri {
    const E = fs.E, F = fs.F, k = ff;
    const [dx, dy] = weaveAt(fs, k);
    const srcs: Tri = (dx || dy) ? p.map((c) => warp(c, 1, -dx, 1, -dy)) as Tri : p;
    const r = g.rand(E.seed * 104729 + k * 7919 + 3);
    const sd = E.grain * grainSigma(s) * (F.grainReduction ? 0.5 : 1), gn = F.gamma / E.gamma;
    const specks: number[] = [];
    { let n = 0; const lam = Math.exp(-E.dirt); let t = r.u(); while (t > lam && n < 50) { t *= r.u(); n++; }
      for (let i = 0; i < n; i++) specks.push(PIC_X0 + r.u() * PIC_W, r.u() * H601, 0.6 + 1.4 * r.u(), 0); }
    const sp = up(specks.length ? Float32Array.from(specks) : new Float32Array(4));
    const gain = Math.pow(10, F.gainDb / 20), lift = F.lift / 100, tl = F.transferLift / 100;
    const h = firFromResponse(lowPass(s.num('F.video_bandwidth') * 1e6, 0.25e6), F601, 31);
    return srcs.map((c) => {
      const gr = g.noise([r.block(P)], P, temp);
      const o = fresh(P), f = fresh(P);
      run('film', W601, H601, [c, gr, sp, o], [E.gamma, gn, sd, gain, lift, tl], specks.length / 4);
      fir(o, f, h);
      run('blank', W601, H601, [f], [PIC_X0, PIC_W]);
      return f;
    }) as Tri;
  }
}
