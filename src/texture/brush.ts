// TEXTURE tab: the brush engine. A stroke lays dabs of a tip along the pen's path. Paint-like brushes build up in a
// stroke buffer (flow builds towards the opacity limit, exactly as Photoshop's Opacity and Flow do), so one stroke never
// darkens itself past its opacity. Effect brushes (smudge, blur, dodge, clone...) work on the pixels directly.
// Strokes can wrap round the edges (tiling textures), stay inside chosen UV islands, and paint several maps at once.
import { TextureSet, Layer, MapId, Blend, planeOf, mapInfo } from './set';
import { Plane, Rect, T, unionRect } from './plane';
import { TipKind, tipOf, sampleTip, GrainKind, grainOf, grainAt, Tip } from './tips';
import { blendRgb, lum, rgb2hsl, hsl2rgb } from './composite';
import { hash, bayerAt } from './noise';

export type BrushTool = 'paint' | 'erase' | 'smudge' | 'blur' | 'sharpen' | 'dodge' | 'burn' | 'sponge' | 'saturate' | 'clone' | 'heal'
  | 'noise' | 'dither' | 'pattern' | 'wet' | 'lighten' | 'darken' | 'pixel' | 'tint' | 'replace';
export const TOOL_NAMES: Record<BrushTool, string> = {
  paint: 'Paint', erase: 'Erase', smudge: 'Smudge', blur: 'Blur', sharpen: 'Sharpen', dodge: 'Dodge (lighten)', burn: 'Burn (darken)',
  sponge: 'Sponge (less colour)', saturate: 'Sponge (more colour)', clone: 'Clone', heal: 'Heal', noise: 'Noise', dither: 'Dither',
  pattern: 'Pattern stamp', wet: 'Wet paint (mixes)', lighten: 'Lighten only', darken: 'Darken only', pixel: 'Pixel', tint: 'Tint (keeps light and dark)', replace: 'Colour replace',
};
export interface Brush {
  id: string; name: string; cat: string; tool: BrushTool;
  tip: TipKind; image?: string; hard: number; round: number; angle: number;
  size: number; spacing: number; opacity: number; flow: number;
  pSize: number; pOpacity: number; pFlow: number;           // how much pen pressure changes each (0..1)
  jSize: number; jAngle: number; jRound: number; jScatter: number; jOpacity: number; jHue: number; jSat: number; jLight: number;
  count: number; follow: boolean; build: boolean;
  grain: GrainKind; grainScale: number; grainDepth: number;
  strength: number; blend: Blend; range: 'shadows' | 'mids' | 'highlights'; wet: number; seed: number; pixel: boolean;
  /** maps this brush paints when chosen (else the tab's "Paint into" ticks) */
  into?: MapId[];
  /** fixed values it paints into some maps (a material brush), else the tab's colour and sliders */
  mat?: Partial<Record<MapId, number[]>>;
  /** raise / lower: paint the picture underneath plus this much (height bumps, roughen, polish) */
  rel?: Partial<Record<MapId, number>>;
}
export const BRUSH_DEFAULT: Brush = {
  id: 'round', name: 'Round', cat: 'Basic', tool: 'paint', tip: 'round', hard: 0.8, round: 1, angle: 0, size: 24, spacing: 0.1,
  opacity: 1, flow: 1, pSize: 1, pOpacity: 0, pFlow: 0, jSize: 0, jAngle: 0, jRound: 0, jScatter: 0, jOpacity: 0, jHue: 0, jSat: 0, jLight: 0,
  count: 1, follow: false, build: false, grain: 'none', grainScale: 1, grainDepth: 0.5, strength: 0.5, blend: 'normal', range: 'mids', wet: 0.5, seed: 1, pixel: false,
};

export interface PaintCtx {
  set: TextureSet; layer: Layer;
  into: MapId[];                                   // the maps this brush paints
  values: Partial<Record<MapId, number[]>>;        // what it paints into each (colour as rgb 0..1, scalar as [v])
  back?: number[];                                 // the background colour (pattern stamp)
  sel?: Uint8Array | null;                         // 1 = may paint (chosen UV islands); null = everywhere
  wrapX: boolean; wrapY: boolean;
  cloneFrom?: { dx: number; dy: number; all: boolean };
  sample?: (m: MapId) => Plane | Float32Array;     // what clone / heal / wet read from (flattened picture or the layer)
  mirrorX?: boolean; mirrorY?: boolean;
  pattern?: { w: number; h: number; rgba: Float32Array };  // pattern stamp picture (tiles)
}

const mod = (v: number, n: number) => ((v % n) + n) % n;

export class Stroke {
  private cov = new Map<number, Float32Array>();
  private orig = new Map<MapId, Plane>();
  private tip: Tip;
  private R: () => number;
  private last: { x: number; y: number; p: number } | null = null;
  private dist = 0;
  private carry: Map<MapId, Float32Array> = new Map();    // smudge
  private carrySize = 0;
  private wetCol: number[] | null = null;
  private dabNo = 0;
  dirty: Rect | null = null;
  constructor(private b: Brush, private c: PaintCtx) {
    this.tip = tipOf(b.tip, b.hard, b.seed, b.image);
    let s = (b.seed * 7919 + 17) >>> 0; this.R = () => (s = (s * 1103515245 + 12345) >>> 0) / 4294967296;
    const L = c.layer;
    const maps = b.tool === 'erase' ? (Object.keys(L.maps) as MapId[]) : c.into;
    for (const m of maps) this.orig.set(m, planeOf(c.set, L, m).fork());
  }
  get maps(): MapId[] { return [...this.orig.keys()]; }
  /** Feed the pen's next point. */
  to(x: number, y: number, pressure: number) {
    const b = this.b;
    if (!this.last) { this.last = { x, y, p: pressure }; this.dabAt(x, y, pressure, 0); return; }
    const L = this.last, dx = x - L.x, dy = y - L.y, len = Math.hypot(dx, dy);
    const ang = Math.atan2(dy, dx);
    const step = Math.max(b.pixel || b.tool === 'pixel' ? 1 : 0.5, b.size * Math.max(0.01, b.spacing) * (1 - b.pSize * (1 - pressure)));
    let t = step - this.dist;
    while (t <= len) {
      const f = t / len; this.dabAt(L.x + dx * f, L.y + dy * f, L.p + (pressure - L.p) * f, ang); t += step;
    }
    this.dist = len - (t - step);
    this.last = { x, y, p: pressure };
  }
  /** Air brush: keep spraying at the last point while the pen is held still. */
  hold() { if (this.last && this.b.build) this.dabAt(this.last.x, this.last.y, this.last.p, 0); }

  private dabAt(x: number, y: number, p: number, dirAng: number) {
    const b = this.b, c = this.c;
    for (let k = 0; k < Math.max(1, b.count); k++) {
      const R = this.R;
      const size = Math.max(1, b.size * (1 - b.pSize * (1 - p)) * (1 - b.jSize * R()));
      let ang = b.angle * Math.PI / 180 + (b.follow ? dirAng : 0) + (R() - 0.5) * 2 * Math.PI * b.jAngle;
      const round = Math.max(0.05, b.round * (1 - b.jRound * R()));
      const sc = b.jScatter * size * 2, ox = (R() - 0.5) * sc, oy = (R() - 0.5) * sc;
      const op = b.opacity * (1 - b.pOpacity * (1 - p)) * (1 - b.jOpacity * R());
      const fl = b.flow * (1 - b.pFlow * (1 - p));
      const pts: [number, number, number][] = [[x + ox, y + oy, ang]];
      if (c.mirrorX) pts.push([c.set.w - (x + ox), y + oy, Math.PI - ang]);
      if (c.mirrorY) pts.push([x + ox, c.set.h - (y + oy), -ang]);
      if (c.mirrorX && c.mirrorY) pts.push([c.set.w - (x + ox), c.set.h - (y + oy), ang + Math.PI]);
      const jit = (b.jHue || b.jSat || b.jLight) ? [(R() - 0.5) * b.jHue, (R() - 0.5) * b.jSat * 2, (R() - 0.5) * b.jLight * 2] : null;
      for (const [px, py, a] of pts) { ang = a; this.dab(px, py, size, ang, round, op, fl, jit); }
      this.dabNo++;
    }
  }

  /** Can this brush paint by projection on the 3D model? (smudge, blur and sharpen work in the texture instead) */
  get projects() { const t = this.b.tool; return t !== 'smudge' && t !== 'blur' && t !== 'sharpen'; }
  /** A dab worked out on the 3D model (projection painting, like Substance): n texels with where each sits under the
   *  tip (du, dv: -1..1 across the tip, already turned and squashed) and how square-on it faces the camera.
   *  (cx, cy, r) is the dab's centre and radius in texture pixels, for the tools that look around them. */
  projDab(n: number, idx: Int32Array, du: Float32Array, dv: Float32Array, face: Float32Array, p: number, cx: number, cy: number, r: number) {
    const b = this.b, c = this.c, W = c.set.w;
    const op = b.opacity * (1 - b.pOpacity * (1 - p)), fl = b.flow * (1 - b.pFlow * (1 - p));
    const pixel = b.pixel || b.tool === 'pixel' || b.tool === 'dither', grain = grainOf(b.grain, b.seed);
    const A = new Float32Array(n); let any = false, x0 = Infinity, y0 = Infinity, x1 = -1, y1 = -1;
    for (let k = 0; k < n; k++) {
      const i = idx[k]; if (c.sel && !c.sel[i]) continue;
      let a = sampleTip(this.tip, du[k], dv[k]) * face[k];
      if (pixel) a = a >= 0.5 ? 1 : 0;
      if (a <= 0) continue;
      const wx = i % W, wy = (i / W) | 0;
      if (grain) { const g = grainAt(grain, wx, wy, b.grainScale); a *= 1 - b.grainDepth + b.grainDepth * g * 1.3; if (a > 1) a = 1; }
      A[k] = a; any = true;
      if (wx < x0) x0 = wx; if (wy < y0) y0 = wy; if (wx > x1) x1 = wx; if (wy > y1) y1 = wy;
    }
    if (!any) return;
    this.dirty = unionRect(this.dirty, { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 });
    const each = (f: (wx: number, wy: number, a: number, fx: number, fy: number) => void) => {
      for (let k = 0; k < n; k++) { const a = A[k]; if (a > 0) { const i = idx[k]; f(i % W, (i / W) | 0, a, 0, 0); } }
    };
    const tool = b.tool;
    if (tool === 'noise' || tool === 'dodge' || tool === 'burn' || tool === 'sponge' || tool === 'saturate') this.effect(each, op * fl, cx, cy, r, 0, 0, 0, 0);
    else this.buffered(each, op, fl, null, cx, cy, r);
    this.dabNo++;
  }

  /** One dab: work out the tip's cover at each pixel, then hand it to the tool. */
  private dab(cx: number, cy: number, size: number, ang: number, round: number, op: number, fl: number, jit: number[] | null) {
    const b = this.b, c = this.c, s = c.set, W = s.w, H = s.h;
    const pixel = b.pixel || b.tool === 'pixel' || b.tool === 'dither';
    if (pixel) { cx = Math.floor(cx) + (Math.round(size) % 2 ? 0.5 : 0); cy = Math.floor(cy) + (Math.round(size) % 2 ? 0.5 : 0); }
    const r = size / 2, ext = Math.ceil(r + 1);
    const x0 = Math.floor(cx - ext), y0 = Math.floor(cy - ext), x1 = Math.ceil(cx + ext), y1 = Math.ceil(cy + ext);
    const cs = Math.cos(-ang), sn = Math.sin(-ang);
    const grain = grainOf(b.grain, b.seed);
    const fw = x1 - x0, fh = y1 - y0, A = new Float32Array(fw * fh);
    let any = false;
    for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) {
      let wx = xx, wy = yy;
      if (c.wrapX) wx = mod(xx, W); else if (xx < 0 || xx >= W) continue;
      if (c.wrapY) wy = mod(yy, H); else if (yy < 0 || yy >= H) continue;
      const dx = xx + 0.5 - cx, dy = yy + 0.5 - cy;
      const u = (dx * cs - dy * sn) / r, v = (dx * sn + dy * cs) / r / round;
      let a = pixel && size <= 2 ? (Math.abs(dx) < r && Math.abs(dy) < r ? 1 : 0) : sampleTip(this.tip, u, v);
      if (pixel) a = a >= 0.5 ? 1 : 0;
      if (a <= 0) continue;
      if (grain) { const g = grainAt(grain, wx, wy, b.grainScale); a *= 1 - b.grainDepth + b.grainDepth * g * 1.3; if (a > 1) a = 1; }
      if (c.sel && !c.sel[wy * W + wx]) continue;
      A[(yy - y0) * fw + (xx - x0)] = a; any = true;
    }
    if (!any) return;
    // which part of the set changed (wrapped pieces)
    const mark = (rx: number, ry: number, rw: number, rh: number) => { this.dirty = unionRect(this.dirty, { x: rx, y: ry, w: rw, h: rh }); };
    if ((c.wrapX && (x0 < 0 || x1 > W)) || (c.wrapY && (y0 < 0 || y1 > H))) mark(0, 0, W, H);
    else mark(Math.max(0, x0), Math.max(0, y0), Math.min(W, x1) - Math.max(0, x0), Math.min(H, y1) - Math.max(0, y0));
    const tool = b.tool;
    const each = (f: (wx: number, wy: number, a: number, fx: number, fy: number) => void) => {
      for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) {
        const a = A[(yy - y0) * fw + (xx - x0)]; if (a <= 0) continue;
        f(c.wrapX ? mod(xx, W) : xx, c.wrapY ? mod(yy, H) : yy, a, xx - x0, yy - y0);
      }
    };
    if (tool === 'paint' || tool === 'erase' || tool === 'clone' || tool === 'heal' || tool === 'pattern' || tool === 'wet' || tool === 'pixel' || tool === 'dither'
      || tool === 'lighten' || tool === 'darken' || tool === 'tint' || tool === 'replace') {
      this.buffered(each, op, fl, jit, cx, cy, r);
      return;
    }
    this.effect(each, op * fl, cx, cy, r, fw, fh, x0, y0);
  }

  // ---------- paint-like tools: a stroke buffer of cover, then orig + colour at cover x opacity ----------
  private buffered(each: (f: (wx: number, wy: number, a: number) => void) => void, op: number, fl: number, jit: number[] | null, cx: number, cy: number, r: number) {
    const b = this.b, c = this.c, s = c.set, W = s.w;
    const tool = b.tool;
    // the colour for this dab
    const val: Partial<Record<MapId, number[]>> = {};
    for (const m of c.into) {
      let v = (b.mat?.[m] ?? c.values[m] ?? mapInfo(m).base).slice();
      if (jit && mapInfo(m).c === 4) { const [h, sa, l] = rgb2hsl(v[0], v[1], v[2]); const q = hsl2rgb(h + jit[0], Math.min(1, Math.max(0, sa + jit[1])), Math.min(1, Math.max(0, l + jit[2]))); v = [q[0], q[1], q[2]]; }
      val[m] = v;
    }
    if (tool === 'wet' && c.sample && c.into.includes('color')) { // pick up colour from under the brush, carry it along
      const src = c.sample('color'); const under = [0, 0, 0]; let n = 0; const q = new Float32Array(4);
      for (let k = 0; k < 9; k++) { const sx = mod(Math.floor(cx + (k % 3 - 1) * r * 0.5), s.w), sy = mod(Math.floor(cy + (Math.floor(k / 3) - 1) * r * 0.5), s.h);
        if (src instanceof Plane) src.px(sx, sy, q); else { const i = (sy * W + sx) * 4; q[0] = src[i]; q[1] = src[i + 1]; q[2] = src[i + 2]; q[3] = src[i + 3]; }
        if (q[3] > 0.01) { under[0] += q[0]; under[1] += q[1]; under[2] += q[2]; n++; } }
      if (!this.wetCol) this.wetCol = val.color!.slice(0, 3);
      if (n) { const w = b.wet * 0.35; for (let k = 0; k < 3; k++) this.wetCol[k] = this.wetCol[k] * (1 - w) + under[k] / n * w; }
      const back = b.wet * 0.02; for (let k = 0; k < 3; k++) this.wetCol[k] = this.wetCol[k] * (1 - back) + val.color![k] * back;
      val.color = this.wetCol.slice();
    }
    // clone / heal: read from an offset
    let srcAt: ((m: MapId, x: number, y: number, out: Float32Array) => void) | null = null;
    let healShift: Partial<Record<MapId, number[]>> = {};
    if ((tool === 'clone' || tool === 'heal') && c.cloneFrom) {
      const { dx, dy } = c.cloneFrom;
      srcAt = (m, x, y, out) => {
        const sx = mod(x - dx, s.w), sy = mod(y - dy, s.h), src = c.sample ? c.sample(m) : this.orig.get(m)!;
        if (src instanceof Plane) { src.px(sx, sy, out); if (src.c === 2) { out[3] = out[1]; out[1] = out[2] = out[0]; } }
        else { const i = (sy * W + sx) * 4; out[0] = src[i]; out[1] = src[i + 1]; out[2] = src[i + 2]; out[3] = src[i + 3]; }
      };
      if (tool === 'heal') { // match the average light of the target area
        const q = new Float32Array(4);
        for (const m of c.into) { const sm = [0, 0, 0], dm = [0, 0, 0]; let n = 0; const o = this.orig.get(m)!;
          for (let k = 0; k < 25; k++) { const x = Math.floor(cx + ((k % 5) - 2) * r * 0.4), y = Math.floor(cy + (Math.floor(k / 5) - 2) * r * 0.4);
            if (x < 0 || y < 0 || x >= s.w || y >= s.h) continue;
            srcAt(m, x, y, q); sm[0] += q[0]; sm[1] += q[1]; sm[2] += q[2];
            o.px(x, y, q); if (o.c === 2) { q[1] = q[2] = q[0]; } dm[0] += q[0]; dm[1] += q[1]; dm[2] += q[2]; n++; }
          healShift[m] = n ? [(dm[0] - sm[0]) / n, (dm[1] - sm[1]) / n, (dm[2] - sm[2]) / n] : [0, 0, 0]; }
      }
    }
    const pq = new Float32Array(4), o = new Float32Array(4), Bv = [0, 0, 0], Sv = [0, 0, 0], Rv = [0, 0, 0];
    const L = c.layer;
    each((wx, wy, a) => {
      // build cover
      const ti = (wy >> 6) * 1e5 + (wx >> 6);
      let cv = this.cov.get(ti); if (!cv) { cv = new Float32Array(T * T); this.cov.set(ti, cv); }
      const ci = ((wy & 63) << 6) + (wx & 63);
      let k = cv[ci];
      if (tool === 'dither' || tool === 'pixel') { const want = a * fl * op; k = tool === 'dither' ? (want > bayerAt(wx, wy, 4) ? 1 : k) : (a > 0 ? Math.max(k, fl >= 0.5 ? 1 : k) : k); cv[ci] = k; }
      else { k = k + a * fl * (1 - k); cv[ci] = k; }
      const amt = (tool === 'dither' || tool === 'pixel') ? (k > 0 ? Math.min(1, op >= 1 || tool === 'dither' ? 1 : op) : 0) : k * op;
      if (amt <= 0) return;
      for (const [m, orig] of this.orig) {
        const P = L.maps[m]!, n = P.c;
        orig.px(wx, wy, o);
        if (tool === 'erase') { const ai = n - 1; o[ai] = o[ai] * (1 - amt); P.put(wx, wy, o); continue; }
        // what to lay down here
        let S: number[];
        if (srcAt) { srcAt(m, wx, wy, pq); S = n === 2 ? [pq[0]] : [pq[0], pq[1], pq[2]]; const hs = healShift[m]; if (hs) for (let q = 0; q < S.length; q++) S[q] += hs[q]; }
        else if (tool === 'pattern' && c.pattern) { const pt = c.pattern, i = (mod(wy, pt.h) * pt.w + mod(wx, pt.w)) * 4; S = n === 2 ? [lum(pt.rgba[i], pt.rgba[i + 1], pt.rgba[i + 2])] : [pt.rgba[i], pt.rgba[i + 1], pt.rgba[i + 2]]; }
        else if (tool === 'pattern') { const g = grainOf(b.grain === 'none' ? 'brick' : b.grain, b.seed)!, gv = grainAt(g, wx, wy, b.grainScale), fg = val[m] ?? [1], bg = (n === 4 ? c.back : undefined) ?? [0, 0, 0];
          S = n === 2 ? [fg[0] * gv] : [0, 1, 2].map((q) => bg[q] + (fg[q] - bg[q]) * gv); }
        else if (b.rel?.[m] !== undefined && n === 2 && c.sample) { const src = c.sample(m);
          if (src instanceof Plane) { src.px(wx, wy, pq); S = [pq[0] + b.rel[m]!]; } else S = [src[(wy * W + wx) * 4] + b.rel[m]!]; }
        else S = val[m] ?? [0];
        const oa = n === 2 ? o[1] : o[3];
        if (n === 2) { Bv[0] = Bv[1] = Bv[2] = o[0]; Sv[0] = Sv[1] = Sv[2] = Math.min(1, Math.max(0, S[0])); }
        else { Bv[0] = o[0]; Bv[1] = o[1]; Bv[2] = o[2]; Sv[0] = Math.min(1, Math.max(0, S[0])); Sv[1] = Math.min(1, Math.max(0, S[1])); Sv[2] = Math.min(1, Math.max(0, S[2])); }
        let mode: Blend = b.blend;
        if (tool === 'lighten') mode = 'lighten'; else if (tool === 'darken') mode = 'darken'; else if (tool === 'tint' || tool === 'replace') mode = tool === 'tint' ? 'colour' : 'hue';
        if (mode !== 'normal' && oa > 0) { blendRgb(mode, Bv, Sv, Rv); for (let q = 0; q < 3; q++) Sv[q] = Sv[q] + (Rv[q] - Sv[q]) * oa; }
        if (tool === 'tint' || tool === 'replace') { // only where the layer already has paint
          for (let q = 0; q < 3; q++) Bv[q] = Bv[q] + (Sv[q] - Bv[q]) * amt;
          if (n === 2) { o[0] = Bv[0]; } else { o[0] = Bv[0]; o[1] = Bv[1]; o[2] = Bv[2]; }
          P.put(wx, wy, o); continue;
        }
        const na = oa + amt * (1 - oa);
        if (na <= 0) continue;
        const kS = amt / na, kO = oa * (1 - amt) / na;
        if (n === 2) { o[0] = Sv[0] * kS + Bv[0] * kO; o[1] = na; }
        else { o[0] = Sv[0] * kS + Bv[0] * kO; o[1] = Sv[1] * kS + Bv[1] * kO; o[2] = Sv[2] * kS + Bv[2] * kO; o[3] = na; }
        P.put(wx, wy, o);
      }
    });
  }

  // ---------- effect tools: change the layer's own pixels a little with each dab ----------
  private effect(each: (f: (wx: number, wy: number, a: number, fx: number, fy: number) => void) => void, k: number,
    cx: number, cy: number, r: number, fw: number, fh: number, x0: number, y0: number) {
    const b = this.b, c = this.c, s = c.set, L = c.layer, tool = b.tool;
    const maps = (tool === 'dodge' || tool === 'burn' || tool === 'sponge' || tool === 'saturate') ? c.into.filter((m) => mapInfo(m).c === 4) : c.into;
    const str = b.strength;
    const q = new Float32Array(4);
    for (const m of maps) {
      const P = planeOf(s, L, m), n = P.c;
      if (tool === 'smudge') {
        let car = this.carry.get(m);
        if (!car || this.carrySize !== fw) { // pick up what is under the first dab
          car = new Float32Array(fw * fh * n);
          for (let fy = 0; fy < fh; fy++) for (let fx = 0; fx < fw; fx++) { const wx = mod(x0 + fx, s.w), wy = mod(y0 + fy, s.h); P.px(wx, wy, q); for (let z = 0; z < n; z++) car[(fy * fw + fx) * n + z] = q[z]; }
          this.carry.set(m, car); this.carrySize = fw; continue;
        }
        each((wx, wy, a, fx, fy) => {
          P.px(wx, wy, q); const i = (fy * fw + fx) * n, t = a * k * str * 1.6;
          for (let z = 0; z < n; z++) { const nv = q[z] + (car![i + z] - q[z]) * Math.min(1, t); car![i + z] = nv * 0.85 + car![i + z] * 0.15; q[z] = nv; }
          P.put(wx, wy, q);
        });
        continue;
      }
      if (tool === 'blur' || tool === 'sharpen') {
        // read the area (and a border) first, then write
        const bw = fw + 2, bh = fh + 2, buf = new Float32Array(bw * bh * n);
        for (let fy = 0; fy < bh; fy++) for (let fx = 0; fx < bw; fx++) { const wx = mod(x0 + fx - 1, s.w), wy = mod(y0 + fy - 1, s.h); P.px(wx, wy, q); for (let z = 0; z < n; z++) buf[(fy * bw + fx) * n + z] = q[z]; }
        each((wx, wy, a, fx, fy) => {
          const t = a * k * str;
          for (let z = 0; z < n; z++) {
            let sm = 0; for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) sm += buf[((fy + j) * bw + fx + i) * n + z] * (i === 1 && j === 1 ? 4 : i === 1 || j === 1 ? 2 : 1);
            sm /= 16; const me = buf[((fy + 1) * bw + fx + 1) * n + z];
            q[z] = tool === 'blur' ? me + (sm - me) * Math.min(1, t * 2) : me + (me - sm) * t * 2;
          }
          P.put(wx, wy, q);
        });
        continue;
      }
      each((wx, wy, a) => {
        P.px(wx, wy, q); const t = a * k * str;
        if (tool === 'noise') { const nz = (hash(wx, wy, this.dabNo + b.seed) - 0.5) * t; for (let z = 0; z < Math.max(1, n - 1); z++) q[z] = q[z] + nz * (n === 4 ? 1 : 1); }
        else {
          const l = lum(q[0], q[1], q[2]);
          const w = b.range === 'shadows' ? Math.max(0, 1 - l * 2) : b.range === 'highlights' ? Math.max(0, l * 2 - 1) : 1 - Math.abs(l * 2 - 1);
          for (let z = 0; z < 3; z++) {
            if (tool === 'dodge') q[z] = q[z] + (1 - q[z]) * t * (0.25 + w * 0.75) * 0.6;
            else if (tool === 'burn') q[z] = q[z] * (1 - t * (0.25 + w * 0.75) * 0.6);
            else if (tool === 'sponge') q[z] = q[z] + (l - q[z]) * t * 0.5;
            else if (tool === 'saturate') q[z] = q[z] + (q[z] - l) * t * 0.5;
          }
        }
        P.put(wx, wy, q);
      });
    }
    void cx; void cy; void r;
  }
}
