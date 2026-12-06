// TV Chain on the graphics card (WebGPU): stages H (PAL encode), J (transmitter), K (reception) and L (the PAL
// decoder), which are most of the work. Every number comes from the same place as the CPU engine (`pal.ts`): the
// same filters, line shapes, resampling weights, subcarrier phases and snow, so the two agree to float rounding
// (`npm run test:gpu` measures it). The CPU engine stays the reference and the fallback.
import { SpecTable } from './spec';
import { ChainSettings } from './settings';
import { Planes } from './planes';
import { palConsts, palFilters, lineShapes, noiseScale, burstWindow, rfZero, lineOf, phase, W601, H601, F601, DecodeInfo, receptionDraws } from './pal';
import { plan, rng, seekRng, isBlock, NoiseBlock, Rng } from './dsp';
import { FRONT_KERNELS } from './gpufront';
import { FORMATS, ColourUnder, colourUnderDraws, colourUnderFilters, cuShift, vhsParams, umaticParams, c1Numbers, TapeBlock } from './tape';

import { WG, HEAD, R, W, MAIN } from './gpukit';

/** Mulberry32's (k + 1)th number for a seed, and a Box-Muller pair (cos, sin) from numbers k and k + 1. */
const GAUSS_FNS = /* wgsl */ `
fn mb(seed: u32, k: u32) -> u32 {
  var t = seed + (k + 1u) * 0x6d2b79f5u;
  t = (t ^ (t >> 15u)) * (t | 1u);
  t = t ^ (t + (t ^ (t >> 7u)) * (t | 61u));
  return t ^ (t >> 14u);
}
fn nlog(t: u32) -> f32 { // -ln(t / 2^32), kept accurate near 1
  if (t >= 0x80000000u) {
    let e = f32(0u - t) * 2.3283064365386963e-10;
    if (e < 1e-3) { return e * (1.0 + e * (0.5 + e / 3.0)); }
    return -log(1.0 - e);
  }
  return -log(f32(t) * 2.3283064365386963e-10);
}
fn bm(seed: u32, k: u32) -> vec2f {
  let r = sqrt(2.0 * nlog(mb(seed, k)));
  let x = 6.283185307179586 * (f32(mb(seed, k + 1u)) * 2.3283064365386963e-10 - 0.5); // 2 pi b - pi
  return vec2f(-r * cos(x), -r * sin(x));
}
`;

export const KERNELS: Record<string, string> = {
  // resample every row with precomputed Lanczos weights (the CPU engine's own plan)
  gather: R(1, 'src') + W(2, 'dst') + R(3, 'idx', 'array<i32>') + R(4, 'w') + MAIN(`
    let o = i * u.taps; let base = row * u.inLen; var acc = 0.0;
    for (var t = 0u; t < u.taps; t++) { acc += w[o + t] * src[base + u32(idx[o + t])]; }
    dst[k] = acc;`),
  // symmetric FIR along each row, ends held; f0 = ceiling (the transmitter's carrier-zero clip)
  fir: R(1, 'src') + W(2, 'dst') + R(3, 'h') + MAIN(`
    let half = i32(u.taps - 1u) / 2; let base = row * u.n; let last = i32(u.n) - 1; var acc = 0.0;
    for (var t = 0u; t < u.taps; t++) { acc += h[t] * src[base + u32(clamp(i32(i) + i32(t) - half, 0, last))]; }
    dst[k] = min(acc, u.f0);`),
  yuv: R(1, 'r') + R(2, 'gr') + R(3, 'b') + W(4, 'y') + W(5, 'cu') + W(6, 'cv') + MAIN(`
    let yy = u.f0 * r[k] + u.f1 * gr[k] + u.f2 * b[k];
    y[k] = yy; cu[k] = u.f3 * (b[k] - yy); cv[k] = u.f4 * (r[k] - yy);`),
  encodeOut: R(1, 'yf') + R(2, 'uf') + R(3, 'vf') + R(4, 'rowc', 'array<vec4f>') + R(5, 'shapes', 'array<vec4f>') + W(6, 'dst') + MAIN(`
    let rc = rowc[row]; let cs = car(rc, i); let sh = shapes[i];
    var v = sh.x * (yf[k] + uf[k] * cs.x + rc.z * vf[k] * cs.y);
    if (u.f0 > 0.5 && sh.x > 0.0) { v = min(u.f1, max(u.f2, v)); }
    v += sh.y;
    if (sh.z > 0.0) { v += sh.z * u.f3 * (-0.70710678 * cs.x + rc.z * 0.70710678 * cs.y); }
    dst[k] = v;`),
  // fractional delay by f0 samples, linear interpolation, ends held
  delay: R(1, 'src') + W(2, 'dst') + MAIN(`
    let p = f32(i) - u.f0; let fi = floor(p); let t = p - fi; let ii = i32(fi); let last = i32(u.n) - 1; let base = row * u.n;
    let a = src[base + u32(clamp(ii, 0, last))]; let b = src[base + u32(clamp(ii + 1, 0, last))];
    dst[k] = a + (b - a) * t;`),
  // dst += f0 x src from sample f1 on
  addScaled: R(1, 'src') + W(2, 'dst') + MAIN(`
    if (f32(i) >= u.f1) { dst[k] += u.f0 * src[k]; }`),
  // each line's burst amplitude after the chroma band-pass (inLen..taps = the measured window)
  burstAmp: R(1, 'c') + R(2, 'rowc', 'array<vec4f>') + W(3, 'amps') + MAIN(`
    if (i != 0u) { return; }
    var su = 0.0; var sv = 0.0;
    for (var j = u.inLen; j < u.taps; j++) { let cs = car(rowc[row], j); su += c[row * u.n + j] * cs.x; sv += c[row * u.n + j] * cs.y; }
    amps[row] = sqrt(su * su + sv * sv) * 2.0 / f32(u.taps - u.inLen);`),
  // ACC: mean burst amplitude -> gain (acc[0] = amplitude, acc[1] = gain)
  accSum: R(1, 'amps') + W(2, 'acc') + MAIN(`
    if (k != 0u) { return; }
    var s = 0.0; for (var j = 0u; j < u.rows; j++) { s += amps[j]; }
    let m = s / f32(u.rows); acc[0] = m; acc[1] = u.f0 / max(1e-6, m);`),
  demod: R(1, 'c') + R(2, 'rowc', 'array<vec4f>') + W(3, 'du') + W(4, 'dv') + MAIN(`
    let rc = rowc[row]; let cs = car(rc, i);
    du[k] = 2.0 * c[k] * cs.x; dv[k] = 2.0 * rc.z * c[k] * cs.y;`),
  // ---- composite tape, deflector, VHS (4 Dec 2026) ----
  // in place: quantise to `steps` codes from lo (f0) with k = steps / range (f1), like quantiseComposite
  quant: W(1, 'x') + MAIN(`
    x[k] = u.f0 + floor(min(u.f2, max(0.0, (x[k] - u.f0) * u.f1)) + 0.5) / u.f1;`),
  // dst = a + f0 x b
  addMul: R(1, 'a') + R(2, 'b') + W(3, 'dst') + MAIN(`
    dst[k] = a[k] + u.f0 * b[k];`),
  // dst = a - b
  sub: R(1, 'a') + R(2, 'b') + W(3, 'dst') + MAIN(`
    dst[k] = a[k] - b[k];`),
  // in place, from flat index inLen on: n samples set to f0 (an impulse) or copied from taps samples earlier (a dropout)
  setRange: W(1, 'x') + MAIN(`
    let j = u.inLen + k;
    if (u.taps == 0u) { x[j] = u.f0; } else { x[j] = x[j - u.taps]; }`, 'u.n'),
  // dst = f0 x dst + f1 x src (the deflector's outage)
  mixIn: R(1, 'src') + W(2, 'dst') + MAIN(`
    dst[k] = u.f0 * dst[k] + u.f1 * src[k];`),
  // one thread per line: emphasis (bilinear first-order IIR f0-f2), the FM clip (f6, f7), de-emphasis (f3-f5), as tape.ts
  emph: W(1, 'x') + MAIN(`
    if (i != 0u) { return; }
    let base = row * u.n;
    var x1 = x[base]; var y1 = x[base];
    for (var j = 0u; j < u.n; j++) { let xi = x[base + j]; let y = u.f0 * xi + u.f1 * x1 - u.f2 * y1; x[base + j] = min(u.f6, max(u.f7, y)); x1 = xi; y1 = y; }
    x1 = x[base]; y1 = x[base];
    for (var j = 0u; j < u.n; j++) { let xi = x[base + j]; let y = u.f3 * xi + u.f4 * x1 - u.f5 * y1; x[base + j] = y; x1 = xi; y1 = y; }`),
  // coring: dst = lo + (y - lo) with the part under f0 taken out
  core: R(1, 'y') + R(2, 'lo') + W(3, 'dst') + MAIN(`
    let h = y[k] - lo[k];
    dst[k] = lo[k] + select(select(0.0, h + u.f0, h < -u.f0), h - u.f0, h > u.f0);`),
  // Lanczos-3 fractional delay (dsp.ts delayFine), a shift per line from sh[row]; zero = an exact copy
  delayFine: R(1, 'src') + W(2, 'dst') + R(3, 'sh') + MAIN(`
    let s = sh[row]; let base = row * u.n;
    if (s == 0.0) { dst[k] = src[k]; return; }
    let whole = floor(s); let t = s - whole; let last = i32(u.n) - 1;
    var w: array<f32, 6>; var sum = 0.0;
    for (var q = 0; q < 6; q++) {
      let x = f32(q - 2) - t; var l = 1.0;
      if (x != 0.0) { if (x <= -3.0 || x >= 3.0) { l = 0.0; } else { let px = 3.14159265358979 * x; l = 3.0 * sin(px) * sin(px / 3.0) / (px * px); } }
      w[q] = l; sum += l;
    }
    var v = 0.0;
    for (var q = 0; q < 6; q++) { v += w[q] * src[base + u32(clamp(i32(i) - i32(whole) + 2 - q, 0, last))]; }
    dst[k] = v / sum;`),
  // colour-under playback: luma + re-modulated chroma (line blend f0) on a fresh burst (f1 = burst amplitude)
  cuOut: R(1, 'y') + R(2, 'cu') + R(3, 'cv') + R(4, 'rowt', 'array<vec4f>') + R(5, 'rowb', 'array<vec4f>') + R(6, 'shapes', 'array<vec4f>') + W(7, 'dst') + MAIN(`
    let kp = select(row, row - 2u, row >= 2u) * u.n + i;
    var uu = cu[k]; var vv = cv[k];
    if (u.f0 > 0.5) { uu = 0.5 * (cu[k] + cu[kp]); vv = 0.5 * (cv[k] + cv[kp]); }
    let rt = rowt[row]; let ct = car(rt, i); let cb = car(rowb[row], i); let sh = shapes[i];
    dst[k] = y[k] + sh.x * (uu * ct.x + rt.z * vv * ct.y) + sh.z * u.f1 * (-0.70710678 * cb.x + rt.z * 0.70710678 * cb.y);`),
  // ---- random numbers made on the card (4 Dec 2026): rng() of dsp.ts, number for number ----
  // per line: desc = (uniform numbers before the run, where a pending pair starts or 0xffffffff, or 0xfffffffe for a
  // line of zeros); inLen = the seed. Box-Muller as rng(): cos of a pair first, then sin. flag[0] is set when a pair
  // starts with exactly 0, which rng() throws away (once in 4 billion): the frame is then made again with rng().
  gauss: GAUSS_FNS + W(1, 'dst') + R(2, 'desc', 'array<vec4u>') + W(3, 'flag', 'array<atomic<u32>>') + MAIN(`
    let d = desc[row];
    if (d.y == 0xfffffffeu) { dst[k] = 0.0; return; }
    var q = i;
    if (d.y != 0xffffffffu) {
      if (i == 0u) { dst[k] = bm(u.inLen, d.y).y; return; }
      q = i - 1u;
    }
    let c = d.x + (q & 0xfffffffeu);
    if (mb(u.inLen, c) == 0u) { atomicOr(&flag[0], 1u); }
    let g = bm(u.inLen, c);
    dst[k] = select(g.y, g.x, (q & 1u) == 0u);`),
  // one thread per line: de-emphasis (f0-f2) over a run of inLen + n numbers, the first inLen thrown away (tape noise)
  deemph: R(1, 'x') + W(2, 'dst') + MAIN(`
    let L = u.n + u.inLen; let base = k * L;
    var x1 = x[base]; var y1 = x[base];
    for (var j = 0u; j < L; j++) {
      let xi = x[base + j]; let y = u.f0 * xi + u.f1 * x1 - u.f2 * y1;
      if (j >= u.inLen) { dst[k * u.n + j - u.inLen] = y; }
      x1 = xi; y1 = y;
    }`, 'u.rows'),
  // dst = a + f0 x b where the line's gate is on (shapes.x), else a (the VHS tracking band)
  addGate: R(1, 'a') + R(2, 'b') + R(3, 'shapes', 'array<vec4f>') + W(4, 'dst') + MAIN(`
    dst[k] = a[k] + select(0.0, u.f0 * b[k], shapes[i].x > 0.0);`),
  decodeOut: R(1, 'y') + R(2, 'cu') + R(3, 'cv') + R(4, 'acc') + W(5, 'r') + W(6, 'gr') + W(7, 'b') + MAIN(`
    let kp = select(row, row - 2u, row >= 2u) * u.n + i; let gain = acc[1];
    var uu = cu[k]; var vv = cv[k];
    if (u.f0 > 0.5) { uu = 0.5 * (cu[k] + cu[kp]); vv = 0.5 * (cv[k] + cv[kp]); }
    uu *= gain; vv *= gain;
    let yy = y[k]; let rr = yy + vv / u.f2; let bb = yy + uu / u.f1;
    r[k] = rr; b[k] = bb; gr[k] = (yy - u.f3 * rr - u.f5 * bb) / u.f4;`),
};

export type Buf = GPUBuffer;
/** the most memory kept in the buffer pool between frames */
const POOL_MAX = 1536 * 2 ** 20;
export interface Call { k: string; n: number; rows: number; inLen?: number; taps?: number; f?: number[]; b: Buf[]; count?: number }

/** One graphics card, ready to run stages H to L. Make it with `GpuPal.create()`; null means no usable card. */
export class GpuPal {
  readonly name: string;
  /** @internal the helpers below are shared with gpufront.ts */
  dev: GPUDevice;
  private pipes = new Map<string, GPUComputePipeline>();
  private consts = new WeakMap<object, Buf>();
  work: Buf[] = [];
  private uniforms: Buf[] = [];
  private stage: Buf | null = null;
  private calls: Call[] = [];
  lost = false;

  private constructor(dev: GPUDevice, name: string) {
    this.dev = dev; this.name = name;
    void dev.lost.then(() => { this.lost = true; });
    for (const [k, code] of Object.entries({ ...KERNELS, ...FRONT_KERNELS })) {
      this.pipes.set(k, dev.createComputePipeline({ layout: 'auto', compute: { module: dev.createShaderModule({ code: HEAD + code }), entryPoint: 'main' } }));
    }
  }

  static async create(): Promise<GpuPal | null> {
    try {
      const gpu = (globalThis.navigator as Navigator | undefined)?.gpu;
      if (!gpu) return null;
      const a = await gpu.requestAdapter({ powerPreference: 'high-performance' });
      if (!a) return null;
      const dev = await a.requestDevice();
      const info = a.info ?? ({} as GPUAdapterInfo);
      const name = [info.vendor, info.architecture, info.description].filter(Boolean).join(' ') || 'graphics card';
      const g = new GpuPal(dev, name);
      await dev.queue.onSubmittedWorkDone();
      return g;
    } catch { return null; }
  }

  buf(size: number, usage: number) { return this.dev.createBuffer({ size: Math.max(16, Math.ceil(size / 16) * 16), usage }); }
  // Speed (4 Dec 2026): a frame's working buffers go back to a pool and the next frame takes them, instead of asking
  // the card for new memory every frame. The pool is emptied when it passes POOL_MAX (new picture sizes).
  private pool = new Map<string, GPUBuffer[]>();
  private pooled = 0;
  /** a buffer of at least `size` bytes with `usage`, from the pool when there is one */
  take(size: number, usage: number): GPUBuffer {
    const bytes = Math.max(16, Math.ceil(size / 16) * 16), key = `${bytes}|${usage}`;
    const b = this.pool.get(key)?.pop();
    if (b) { this.pooled -= b.size; return b; }
    return this.dev.createBuffer({ size: bytes, usage });
  }
  /** hand buffers back once the card has finished with them (after the frame's read-back) */
  give(bufs: GPUBuffer[]) {
    for (const b of bufs) {
      const key = `${b.size}|${b.usage}`;
      let l = this.pool.get(key); if (!l) { l = []; this.pool.set(key, l); }
      l.push(b); this.pooled += b.size;
    }
    if (this.pooled > POOL_MAX) { for (const l of this.pool.values()) for (const b of l) b.destroy(); this.pool.clear(); this.pooled = 0; }
  }
  /** a read-only array that stays on the card for as long as the array exists (filters, weights, line shapes) */
  constant(a: Float32Array | Int32Array): Buf {
    let b = this.consts.get(a);
    if (!b) { b = this.buf(a.byteLength, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST); this.dev.queue.writeBuffer(b, 0, a); this.consts.set(a, b); }
    return b;
  }
  upload(a: Float32Array | Uint32Array): Buf {
    const b = this.take(a.byteLength, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC);
    this.dev.queue.writeBuffer(b, 0, a); return b;
  }
  workBufs(count: number, floats: number) {
    if (this.work.length && this.work[0].size >= floats * 4) return;
    for (const b of this.work) b.destroy();
    this.work = Array.from({ length: count }, () => this.buf(floats * 4, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST));
  }
  private cu: Buf[] = [];
  /** the colour-under recorder's own working buffers (made the first time a look uses tape or VHS) */
  private cuBufs(floats: number) {
    if (!(this.cu.length && this.cu[0].size >= floats * 4)) {
      for (const b of this.cu) b.destroy();
      this.cu = Array.from({ length: 9 }, () => this.buf(floats * 4, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST));
    }
    return this.cu;
  }
  run(c: Call) { this.calls.push(c); }

  /** true while a frame is made again with the processor's own random numbers (see `gauss`) */
  exact = false;
  private flagBuf: Buf | null = null;
  /** the random numbers for a seed: made on the card, or the processor's own when a frame is redone */
  rand(seed: number): Rng { return this.exact ? rng(seed) : seekRng(seed); }
  /** the frame's "a random number was thrown away" flag (one u32), zeroed for a new frame */
  flag(zero = false): Buf {
    if (!this.flagBuf) this.flagBuf = this.buf(16, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST);
    if (zero) this.dev.queue.writeBuffer(this.flagBuf, 0, new Uint32Array(4));
    return this.flagBuf;
  }
  /** Runs a frame; when the card threw a random number away, runs it again with the processor's numbers. */
  async redoIfFlagged<T extends { flagged: boolean }>(once: () => Promise<T>): Promise<T> {
    const r = await once();
    if (!r.flagged || this.exact) return r;
    this.exact = true;
    try { return await once(); } finally { this.exact = false; }
  }
  /** Per-line random numbers on the card, `m` per line: arrays are uploaded, NoiseBlocks (and TapeBlocks, with their
   *  de-emphasis) are made on the card, null is a line of zeros. Buffers go in `temp`. */
  noise(lines: (ArrayLike<number> | NoiseBlock | null)[], m: number, temp: Buf[]): Buf {
    const rows = lines.length, first = lines.find((l) => l);
    const STO = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST;
    if (!isBlock(first)) {
      const a = new Float32Array(rows * m);
      lines.forEach((l, r) => { if (l) a.set(l as ArrayLike<number>, r * m); });
      const b = this.upload(a); temp.push(b); return b;
    }
    const tb = 'run' in first ? first as TapeBlock : null, len = m + (tb ? tb.run : 0);
    const desc = new Uint32Array(rows * 4);
    lines.forEach((l, r) => {
      const b = l as NoiseBlock | null;
      if (b && b.seed !== first.seed) throw new Error('noise: one seed per call');
      desc[r * 4] = b ? b.call >>> 0 : 0;
      desc[r * 4 + 1] = !b ? 0xfffffffe : b.spare < 0 ? 0xffffffff : b.spare >>> 0;
    });
    const db = this.upload(desc), out = this.take(rows * len * 4, STO);
    temp.push(db, out);
    this.run({ k: 'gauss', n: len, rows, inLen: first.seed >>> 0, b: [out, db, this.flag()] });
    if (!tb) return out;
    const y = this.take(rows * m * 4, STO); temp.push(y);
    this.run({ k: 'deemph', n: m, rows, inLen: tb.run, f: [tb.de.b0, tb.de.b1, tb.de.a1], b: [out, y], count: rows });
    return y;
  }

  submit() {
    const enc = this.dev.createCommandEncoder();
    const pass = enc.beginComputePass();
    this.calls.forEach((c, j) => {
      if (!this.uniforms[j]) this.uniforms[j] = this.buf(80, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST);
      const d = new DataView(new ArrayBuffer(80));
      [c.n, c.rows, c.inLen ?? 0, c.taps ?? 0].forEach((v, x) => d.setUint32(x * 4, v, true));
      (c.f ?? []).forEach((v, x) => d.setFloat32(16 + x * 4, v, true));
      this.dev.queue.writeBuffer(this.uniforms[j], 0, d.buffer);
      const pipe = this.pipes.get(c.k)!;
      pass.setPipeline(pipe);
      pass.setBindGroup(0, this.dev.createBindGroup({
        layout: pipe.getBindGroupLayout(0),
        entries: [this.uniforms[j], ...c.b].map((buffer, binding) => ({ binding, resource: { buffer } })),
      }));
      const groups = Math.ceil((c.count ?? c.n * c.rows) / WG);
      pass.dispatchWorkgroups(Math.min(groups, 65535), Math.ceil(groups / 65535));
    });
    pass.end();
    this.calls = [];
    return enc;
  }

  /** Stages H, I in the composite domain, J (home only), K (home only, the deflector too), N (home only) and L on
   *  R'G'B' (720 x 576). Same result as encode / compositeTape / transmit / reception / vhs / decode, to float
   *  rounding (`npm run test:gpu`). */
  async decodeChain(rgb: Planes, s: SpecTable, set: ChainSettings, frame: number, opts: { J: boolean; K: boolean; N?: boolean }): Promise<{ rgb: Planes; info: DecodeInfo }> {
    return (await this.redoIfFlagged(() => this.decodeOnce(rgb, s, set, frame, opts))).r;
  }
  private async decodeOnce(rgb: Planes, s: SpecTable, set: ChainSettings, frame: number, opts: { J: boolean; K: boolean; N?: boolean }) {
    if (this.lost) throw new Error('The graphics card stopped responding.');
    const P = W601 * H601, temp: Buf[] = [];
    const up = (a: Float32Array) => { const b = this.upload(a); temp.push(b); return b; };
    this.flag(true);
    const { oR, oG, oB, acc } = this.pal(up(rgb.r), up(rgb.g), up(rgb.b), s, set, frame, opts, temp);
    const enc = this.submit();
    const bytes = P * 4, total = bytes * 3 + 32;
    if (!this.stage || this.stage.size < total) { this.stage?.destroy(); this.stage = this.buf(total, GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST); }
    enc.copyBufferToBuffer(oR, 0, this.stage, 0, bytes);
    enc.copyBufferToBuffer(oG, 0, this.stage, bytes, bytes);
    enc.copyBufferToBuffer(oB, 0, this.stage, bytes * 2, bytes);
    enc.copyBufferToBuffer(acc, 0, this.stage, bytes * 3, 16);
    enc.copyBufferToBuffer(this.flag(), 0, this.stage, bytes * 3 + 16, 16);
    this.dev.queue.submit([enc.finish()]);
    await this.stage.mapAsync(GPUMapMode.READ);
    const raw = this.stage.getMappedRange(0, total).slice(0);
    this.stage.unmap();
    this.give(temp);
    const all = new Float32Array(raw), flagged = new Uint32Array(raw, bytes * 3 + 16, 1)[0] !== 0;
    const out: Planes = { w: W601, h: H601, r: all.slice(0, P), g: all.slice(P, 2 * P), b: all.slice(2 * P, 3 * P) };
    return { flagged, r: { rgb: out, info: { burstAmplitude: all[3 * P], accGain: all[3 * P + 1] } as DecodeInfo } };
  }

  /** Records stages H to L (not yet sent to the card) from R'G'B' planes already on the card. Returns the decoded
   *  R'G'B' buffers and the ACC buffer (amplitude, gain). Buffers it makes for this frame go in `temp`. */
  pal(inR: Buf, inG: Buf, inB: Buf, s: SpecTable, set: ChainSettings, frame: number, opts: { J: boolean; K: boolean; N?: boolean }, temp: Buf[]): { oR: Buf; oG: Buf; oB: Buf; acc: Buf } {
    const p = palConsts(s), n = p.n, rows = H601, N = n * rows, P = W601 * H601;
    const f = palFilters(s, set, p);
    this.workBufs(12, N);
    const [A0, A1, A2, A3, A4, A5, A6, A7, A8, COMP, TMP, T2] = this.work;
    const BIG = 3.4e38;
    const up = (a: Float32Array) => { const b = this.upload(a); temp.push(b); return b; };

    // per-line subcarrier phase (worked out in double precision, as the CPU engine does) and V-switch
    const rowc = (theta: number | ((row: number) => number)) => {
      const a = new Float32Array(rows * 4);
      for (let row = 0; row < rows; row++) {
        const { abs, s: sw } = lineOf(row, frame), b = phase(p, abs, 0) + (typeof theta === 'number' ? theta : theta(row));
        a[row * 4] = Math.sin(b); a[row * 4 + 1] = Math.cos(b); a[row * 4 + 2] = sw;
      }
      return up(a);
    };
    const sh = lineShapes(p), shapes = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) { shapes[i * 4] = sh.gate[i]; shapes[i * 4 + 1] = sh.sync[i]; shapes[i * 4 + 2] = sh.burst[i]; }
    const shapesBuf = up(shapes);
    const fir = (src: Buf, dst: Buf, h: Float32Array, max = BIG) => this.run({ k: 'fir', n, rows, taps: h.length, f: [max], b: [src, dst, this.constant(h)] });
    const gather = (src: Buf, dst: Buf, inLen: number, outLen: number, start: number, step: number) => {
      const pl = plan(inLen, outLen, start, step);
      this.run({ k: 'gather', n: outLen, rows, inLen, taps: pl.taps, b: [src, dst, this.constant(pl.idx), this.constant(pl.w)] });
    };
    const addMul = (a: Buf, b: Buf, dst: Buf, k: number) => this.run({ k: 'addMul', n, rows, f: [k], b: [a, b, dst] });
    const quant = (x: Buf, bits: number) => {
      const lo = p.sync, steps = 2 ** bits - 1, k = steps / (4 / 3 - lo);
      this.run({ k: 'quant', n, rows, f: [lo, k, steps], b: [x] });
    };
    const setRange = (x: Buf, row: number, a: number, len: number, v: number, back = 0) => {
      const m = Math.min(n, a + len) - a;
      if (m > 0) this.run({ k: 'setRange', n: m, rows: 1, inLen: row * n + a, taps: back, f: [v], b: [x], count: m });
    };

    // H: encode
    const start = (p.t0 - p.tA) * F601, step = F601 / p.fs;
    gather(inR, A0, W601, n, start, step); gather(inG, A1, W601, n, start, step); gather(inB, A2, W601, n, start, step);
    this.run({ k: 'yuv', n, rows, f: [p.kr, p.kg, p.kb, p.ku, p.kv], b: [A0, A1, A2, A3, A4, A5] });
    fir(A3, A6, f.lumaLP); fir(A4, A7, f.uvLP); fir(A5, A8, f.uvLP);
    const legal = set.H.legaliser ? 1 : 0, hiL = s.v('H.legaliser', 'max_pct') / 100, loL = s.v('H.legaliser', 'min_pct') / 100;
    this.run({ k: 'encodeOut', n, rows, f: [legal, hiL, loL, p.burstAmp], b: [A6, A7, A8, rowc(0), shapesBuf, COMP] });
    let comp = COMP, spare = TMP;

    /** a colour-under recorder (tape.ts colourUnder): record `comp` and play it back into `comp` */
    const colourUnder = (k: ColourUnder, r: Rng) => {
      const d = colourUnderDraws(p, rows, s, k, r), cf = colourUnderFilters(p, k);
      const sigY = Math.pow(10, -k.snrDb / 20), sigC = Math.pow(10, -k.chromaSnrDb / 20);
      const cu = this.cuBufs(N);
      const [C, Y, Yl, U, V, Wt, Wt2, Ud, Vd] = cu;
      fir(comp, C, cf.bpf);
      if (k.lumaTrap) { this.run({ k: 'sub', n, rows, b: [comp, C, spare] }); fir(spare, Y, cf.lp); } else fir(comp, Y, cf.lp);
      if (cf.emph) {
        const e = cf.emph;
        this.run({ k: 'emph', n, rows, f: [e.pre.b0, e.pre.b1, e.pre.a1, e.de.b0, e.de.b1, e.de.a1, cf.hi, cf.lo], b: [Y] });
      }
      addMul(Y, this.noise(d.y, n, temp), Yl, sigY / cf.yNoiseGain);
      fir(Yl, Y, cf.lp);
      let yl = Y;
      if (cf.core) { fir(Y, Yl, cf.core); this.run({ k: 'core', n, rows, f: [sigY * 1.5], b: [Y, Yl, Wt] }); yl = Wt; }
      // chroma
      this.run({ k: 'demod', n, rows, b: [C, rowc(0), Ud, Vd] });
      fir(Ud, U, cf.clp); fir(Vd, V, cf.clp);
      fir(this.noise(d.u, n, temp), Ud, cf.clp); addMul(U, Ud, spare, sigC / cf.ec);
      fir(this.noise(d.v, n, temp), Vd, cf.clp); addMul(V, Vd, Ud, sigC / cf.ec);
      let cU = spare, cV = Ud;
      if (k.chromaDelayS) {
        const dl = up(new Float32Array(rows).fill(k.chromaDelayS * p.fs));
        this.run({ k: 'delayFine', n, rows, b: [cU, U, dl] });
        this.run({ k: 'delayFine', n, rows, b: [cV, V, dl] });
        cU = U; cV = V;
      }
      // timebase jitter and the head switch (luma), the colour phase error, the line blend, a fresh burst
      const shifts = new Float32Array(rows);
      for (let row = 0; row < rows; row++) shifts[row] = cuShift(p, k, row, d.jit[row]);
      const ylBuf = yl === Wt ? Wt : Y, yd = yl === Wt ? Wt2 : Yl;
      this.run({ k: 'delayFine', n, rows, b: [ylBuf, yd, up(shifts)] });
      this.run({ k: 'cuOut', n, rows, f: [k.vBlend ? 1 : 0, p.burstAmp],
        b: [yd, cU, cV, rowc((row) => 2 * Math.PI * p.fsc * d.jit[row] * 0.1), rowc(0), shapesBuf, comp] });
      if (d.track) {
        // the band's noise lines in place, zeros elsewhere, added where the line's gate is on
        const band = Math.round(s.num('N.tracking_noise_band')), lines: (Float64Array | NoiseBlock | null)[] = new Array(rows).fill(null);
        let q = 0;
        for (let fl = d.track.start; fl < d.track.start + band; fl++) for (const fld of [0, 1]) {
          const row = fl * 2 + fld; if (row >= rows) continue;
          lines[row] = d.track.lines[q++];
        }
        this.run({ k: 'addGate', n, rows, f: [k.tracking * 0.5], b: [comp, this.noise(lines, n, temp), shapesBuf, spare] });
        [comp, spare] = [spare, comp];
      }
      for (const dr of d.drops) setRange(comp, dr.row, dr.a, dr.len, 0, 2 * n);
    };

    // I: studio tape in the composite domain (1-inch C, D-2 / D-3, 3/4-inch colour-under)
    const tape = set.on.I ? FORMATS[set.I.format] : null;
    if (tape && tape.kind !== 'component' && tape.kind !== 'digital-component') {
      const fm = set.I.format;
      if (fm === 'd2' || fm === 'd3') quant(comp, s.v('I.d2_d3', 'bits'));
      else {
        const r = this.rand(set.I.seed * 7717 + frame * 7919 + 13);
        if (fm === 'c1') {
          const { h, sigma, bits } = c1Numbers(s, set, p);
          for (let g = 0; g < set.I.generations; g++) {
            fir(comp, spare, h); fir(this.noise([r.block(N)], N, temp), T2, h); addMul(spare, T2, comp, sigma);
            quant(comp, bits);
          }
        } else for (let g = 0; g < set.I.generations; g++) colourUnder(umaticParams(s, set), r);
      }
    }
    // J: transmitter band limit and carrier-zero clip
    if (opts.J) { fir(comp, spare, f.txLP, rfZero(s, p)); [comp, spare] = [spare, comp]; }
    // K: echo, then snow (the same random numbers as the CPU engine, line by line); a deflector's two hops, impulses
    // and outages
    if (opts.K) {
      const K = set.K, d = receptionDraws(p, rows, set, frame, (seed) => this.rand(seed));
      const hop = (snrDb: number, echoOn: boolean, echoUs: number, echoDb: number, white: (Float32Array | NoiseBlock)[] | null) => {
        if (echoOn) {
          const tau = echoUs * 1e-6 * p.fs;
          this.run({ k: 'delay', n, rows, f: [tau], b: [comp, T2] });
          this.run({ k: 'addScaled', n, rows, f: [Math.pow(10, echoDb / 20), tau], b: [T2, comp] });
        }
        if (white) {
          fir(this.noise(white, n, temp), T2, f.noiseLP);
          this.run({ k: 'addScaled', n, rows, f: [noiseScale(s, set, f.noiseLP, snrDb), 0], b: [T2, comp] });
        }
      };
      if (!K.deflector) hop(K.snrDb, K.echo, K.echoUs, K.echoDb, d.hops[0]);
      else {
        hop(K.hop1Snr, true, K.hop1EchoUs, K.hop1EchoDb, null);
        if (d.hops[0]) { fir(this.noise(d.hops[0], n, temp), T2, f.noiseLP); this.run({ k: 'addScaled', n, rows, f: [noiseScale(s, set, f.noiseLP, K.hop1Snr), 0], b: [T2, comp] }); }
        hop(K.hop2Snr, true, K.hop2EchoUs, K.hop2EchoDb, null);
        if (d.hops[1]) { fir(this.noise(d.hops[1], n, temp), T2, f.noiseLP); this.run({ k: 'addScaled', n, rows, f: [noiseScale(s, set, f.noiseLP, K.hop2Snr), 0], b: [T2, comp] }); }
        for (const im of d.impulses) setRange(comp, im.row, im.a, im.len, p.sync);
        if (d.outage) { fir(this.noise(d.outage, n, temp), T2, f.noiseLP); this.run({ k: 'mixIn', n, rows, f: [0.3, noiseScale(s, set, f.noiseLP, 6)], b: [T2, comp] }); }
      }
    }
    // N: home video recorder
    if (opts.N) colourUnder(vhsParams(s, set), this.rand(set.N.seed * 6007 + frame * 7919 + 17));

    // L: decode
    const L = set.L, rowD = rowc((L.phaseDeg * Math.PI) / 180);
    const { b0, b1 } = burstWindow(p);
    const amps = this.take(rows * 4, GPUBufferUsage.STORAGE), acc = this.take(16, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);
    temp.push(amps, acc);
    fir(comp, A0, f.bpf);
    this.run({ k: 'burstAmp', n, rows, inLen: b0, taps: b1, b: [A0, rowD, amps] });
    this.run({ k: 'accSum', n, rows, f: [p.burstAmp], b: [amps, acc], count: 1 });
    fir(comp, A1, f.notch); fir(A1, A2, f.peak);
    this.run({ k: 'demod', n, rows, b: [A0, rowD, A3, A4] });
    fir(A3, A5, f.demodLP); fir(A4, A6, f.demodLP);
    let U = A5, V = A6;
    const shift = (L.chromaDelayNs * 1e-9) * p.fs;
    if (shift) { this.run({ k: 'delay', n, rows, f: [shift], b: [A5, A3] }); this.run({ k: 'delay', n, rows, f: [shift], b: [A6, A4] }); U = A3; V = A4; }
    this.run({ k: 'decodeOut', n, rows, f: [L.decoder === 'PAL-D' ? 1 : 0, p.ku, p.kv, p.kr, p.kg, p.kb], b: [A2, U, V, acc, A7, A8, A0] });
    const oR = this.take(P * 4, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC), oG = this.take(P * 4, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC), oB = this.take(P * 4, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);
    temp.push(oR, oG, oB);
    const dStart = (p.tA - p.t0) * p.fs, dStep = p.fs / F601;
    gather(A7, oR, n, W601, dStart, dStep); gather(A8, oG, n, W601, dStart, dStep); gather(A0, oB, n, W601, dStart, dStep);

    return { oR, oG, oB, acc };
  }
}
