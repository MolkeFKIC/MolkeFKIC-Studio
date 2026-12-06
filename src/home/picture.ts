// HOME COMPUTER tab: the picture as the machine kept it, and the machine's rules for colour.
//  - register modes: each pixel holds a colour register number; the registers hold colours from the master palette
//    (change a register and every pixel using it changes: that is also how colour cycling works)
//  - extra half-brite: 64 pixel values, 32-63 are 0-31 at half brightness
//  - hold-and-modify: you paint any colour; the screen shows what HAM could really make (fringes along each line)
//  - cell modes (C64, Spectrum): each pixel holds a slot number; each cell has its own few slot colours, so painting a
//    new colour into a full cell recolours the cell's other pixels ("attribute clash"), exactly like the machine
import { Mode, Master, SPEC, dist } from './machines';

export interface Frame {
  px: Uint8Array;            // register / slot numbers (HAM: unused)
  cells?: Uint8Array;        // cell modes: each cell's own slot colours (master colour numbers), (slots - shared) a cell
  ham?: Uint32Array;         // HAM: the colour you painted (master code) for each pixel
  /** extra layers above the picture (app comfort): one pen a pixel, -1 = empty; null = nothing drawn on it yet.
   *  They are painted onto the picture through the machine's own rules (paint()), so clash and HAM still happen. */
  over?: (Int32Array | null)[];
  /** Spectrum: FLASH, one bit a character cell (INK and PAPER swap every 16 fields) */
  flash?: Uint8Array;
}
/** A named run of frames (in each direction): a loop such as Idle, Walk or Fire. Frame numbers count within a direction. */
export interface Tag { name: string; from: number; to: number; mode: 'loop' | 'pingpong' | 'once'; done?: boolean }
export interface LayerInfo { name: string; visible: boolean; lockAlpha: boolean }
/** A marked point (or box) on each frame: feet, a gun's muzzle, a hit box. at[k] is for frame k (null = not set). */
export interface PointTrack { name: string; box: boolean; at: ({ x: number; y: number; w?: number; h?: number } | null)[] }
/** Amiga copper: from `line` down, register `reg` holds master colour `colour` (until another move changes it). */
export interface CopperMove { line: number; reg: number; colour: number }
export interface Cycle { lo: number; hi: number; rate: number; on: boolean; reverse: boolean }
export interface Project {
  format: 'molkefkic-home'; version: 1;
  name: string;
  modeId: string;
  w: number; h: number;      // the canvas (a whole screen, a sprite or a tile)
  make: 'screen' | 'unit' | 'tiles';
  regs: number[];            // colour registers (master codes); cell modes: the shared slots (background etc.)
  cgaPalette?: string;       // CGA 4-colour: which fixed palette
  cgaComposite?: boolean;    // CGA: seen on an NTSC composite monitor or TV (artefact colours); off = the RGB monitor
  border: number;            // border colour (master code)
  frames: Frame[];
  dirs: number;              // unit: directions (1, 4, 5 or 8); frames go direction by direction
  hold: number;              // each frame held this many fields (1/50 s)
  cycles: Cycle[];
  transparent0: boolean;     // colour 0 / slot 0 see-through in exports (sprites, units, tiles)
  map?: { w: number; h: number; tiles: number[]; flags?: number[]; layers?: { name: string; tiles: number[]; flags: number[] }[] };
  pivot?: { x: number; y: number };
  // ---- added 3 Dec 2026 (all optional, so older projects and the templates are unchanged) ----
  tags?: Tag[];              // named loops (frame numbers within a direction)
  holds?: number[];          // each frame's own hold in fields (within a direction); missing = `hold`
  base?: LayerInfo;          // the picture layer itself (name, shown, lock see-through)
  layers?: LayerInfo[];      // layers above it (pixels in Frame.over)
  ref?: { src: string; opacity: number; above: boolean; visible: boolean }; // a picture to trace (never exported)
  points?: PointTrack[];
  team?: { lo: number; hi: number };       // registers that change with the side (RTS team colours)
  copper?: CopperMove[];     // Amiga: colour changes down the screen
  inkFlash?: number[];       // Amstrad CPC: each ink's second colour (-1 = steady), flashing at speedInk
  speedInk?: [number, number]; // CPC SPEED INK: fields on the first colour, fields on the second
}

export const cellsAcross = (p: Project, mo: Mode) => Math.ceil(p.w / (mo.cell?.[0] ?? p.w));
export const cellsDown = (p: Project, mo: Mode) => Math.ceil(p.h / (mo.cell?.[1] ?? p.h));
const own = (mo: Mode) => (mo.slots ?? 0) - (mo.shared ?? 0);

export function blankFrame(p: Project, mo: Mode): Frame {
  const f: Frame = { px: new Uint8Array(p.w * p.h) };
  if (mo.kind === 'cells' || mo.kind === 'zx') {
    const n = cellsAcross(p, mo) * cellsDown(p, mo);
    f.cells = new Uint8Array(n * own(mo));
    // a new cell: Spectrum white paper with black ink; C64 own slots start as white, light grey, grey
    for (let c = 0; c < n; c++) for (let k = 0; k < own(mo); k++) f.cells[c * own(mo) + k] = mo.kind === 'zx' ? (k === 0 ? 7 : 0) : [1, 15, 12][k % 3];
  }
  if (mo.kind === 'ham') { f.ham = new Uint32Array(p.w * p.h); f.ham.fill(p.regs[0] ?? 0); }
  if (p.layers?.length) f.over = p.layers.map(() => null);
  return f;
}
export const cloneFrame = (f: Frame): Frame => {
  const c: Frame = { px: f.px.slice(), cells: f.cells?.slice(), ham: f.ham?.slice() };
  if (f.over) c.over = f.over.map((l) => l ? l.slice() : null);
  if (f.flash) c.flash = f.flash.slice();
  return c;
};
/** True when a frame has anything on its extra layers. */
export const hasOver = (f: Frame) => !!f.over && f.over.some((l) => !!l && l.some((v) => v >= 0));

/** The frame as the machine would hold it: the picture layer with every shown layer above it painted on through the
 *  machine's colour rules (in order, bottom to top). With no layers in use this is the frame itself (so nothing older
 *  changes). Hidden layers are left out. */
export function flat(p: Project, mo: Mode, f: Frame): Frame {
  const baseOn = p.base?.visible !== false, L = p.layers ?? [];
  if (baseOn && !hasOver(f)) return f;
  const g: Frame = baseOn ? { px: f.px.slice(), cells: f.cells?.slice(), ham: f.ham?.slice(), flash: f.flash?.slice() } : blankFrame(p, mo);
  if (!baseOn && f.flash) g.flash = new Uint8Array(f.flash.length);
  (f.over ?? []).forEach((lay, k) => {
    if (!lay || L[k]?.visible === false) return;
    for (let i = 0; i < lay.length; i++) if (lay[i] >= 0) paint(p, mo, g, i % p.w, Math.floor(i / p.w), lay[i]);
  });
  return g;
}

/** Which slot colours a cell has (master colour numbers), shared slots first. */
export function cellSlots(p: Project, mo: Mode, f: Frame, cell: number): number[] {
  const out: number[] = [];
  for (let k = 0; k < (mo.shared ?? 0); k++) out.push(p.regs[k] ?? 0);
  for (let k = 0; k < own(mo); k++) out.push(f.cells![cell * own(mo) + k]);
  return out;
}
export const cellOf = (p: Project, mo: Mode, x: number, y: number) => Math.floor(y / mo.cell![1]) * cellsAcross(p, mo) + Math.floor(x / mo.cell![0]);

/** The registers after colour cycling has run `steps` steps (each range at its own rate; time in seconds). */
export function cycledRegs(p: Project, t: number): number[] {
  const r = p.regs.slice();
  for (const c of p.cycles) {
    if (!c.on || c.hi <= c.lo || c.rate <= 0) continue;
    const n = c.hi - c.lo + 1, k = Math.floor(t * c.rate) % n, s = c.reverse ? n - k : k;
    for (let i = 0; i < n; i++) r[c.lo + ((i + s) % n)] = p.regs[c.lo + i];
  }
  return r;
}

// ---------- painting ----------
/** A pen: register modes = a register number (EHB 0-63); HAM and cell modes = a master colour. */
export type Pen = number;
/** Paint one pixel with the machine's rules. Returns false when nothing changed. */
export function paint(p: Project, mo: Mode, f: Frame, x: number, y: number, pen: Pen, background = false): boolean {
  if (x < 0 || y < 0 || x >= p.w || y >= p.h) return false;
  const i = y * p.w + x;
  if (mo.kind === 'ham') { if (f.ham![i] === pen) return false; f.ham![i] = pen; return true; }
  if (mo.kind !== 'cells' && mo.kind !== 'zx') { if (f.px[i] === pen) return false; f.px[i] = pen; return true; }
  const cell = cellOf(p, mo, x, y), sl = cellSlots(p, mo, f, cell), sh = mo.shared ?? 0, o = own(mo);
  if (background) { if (f.px[i] === 0) return false; f.px[i] = 0; return true; }
  if (mo.kind === 'zx') return paintZx(p, mo, f, cell, i, pen);
  // already one of the cell's colours (shared slots first, as the chip would show them)
  const hit = sl.indexOf(pen);
  if (hit >= 0 && !(mo.transparent0 && hit === 0)) { if (f.px[i] === hit) return false; f.px[i] = hit; return true; }
  if (o === 0) return false;
  // a free own slot (no pixel in the cell uses it)?
  const used = slotUse(p, mo, f, cell);
  let slot = -1;
  for (let k = sh; k < sh + o; k++) if (used[k] === 0 || (used[k] === 1 && f.px[i] === k)) { slot = k; break; }
  // attribute clash: the least-used own slot takes the new colour, and every pixel using it changes with it
  if (slot < 0) { slot = sh; for (let k = sh; k < sh + o; k++) if (used[k] < used[slot]) slot = k; }
  f.cells![cell * o + slot - sh] = pen; f.px[i] = slot;
  return true;
}
function paintZx(_p: Project, _mo: Mode, f: Frame, cell: number, i: number, pen: number): boolean {
  // Spectrum: slot 0 = PAPER, slot 1 = INK. Painting always sets the cell's INK (as PLOT/DRAW with INK did); BRIGHT is
  // one bit for the whole cell, so a bright pen makes the paper bright too (and the other way round).
  const o = 2, ink = f.cells![cell * o + 1], paper = f.cells![cell * o];
  const bright = pen >= 8 && pen !== 8 ? 8 : pen === 8 ? (paper & 8) : 0; // bright black = black, keeps the cell's BRIGHT
  const base = pen & 7;
  const newPaper = (paper & 7) | bright, newInk = base | bright;
  if (newPaper === newInk && base === (paper & 7)) { // painting the paper's colour: becomes paper
    if (f.px[i] === 0 && (paper & 8) === bright) return false;
    f.cells![cell * o] = newPaper; f.px[i] = 0; return true;
  }
  if (f.px[i] === 1 && ink === newInk && paper === newPaper) return false;
  f.cells![cell * o] = newPaper; f.cells![cell * o + 1] = newInk; f.px[i] = 1;
  return true;
}
function slotUse(p: Project, mo: Mode, f: Frame, cell: number): number[] {
  const cw = mo.cell![0], ch = mo.cell![1], ca = cellsAcross(p, mo);
  const x0 = (cell % ca) * cw, y0 = Math.floor(cell / ca) * ch, u = new Array(mo.slots).fill(0);
  for (let y = y0; y < Math.min(p.h, y0 + ch); y++) for (let x = x0; x < Math.min(p.w, x0 + cw); x++) u[f.px[y * p.w + x]]++;
  return u;
}

/** The colour a pixel shows, as a master code (cell modes: master colour number). EHB values >= 32 are returned as
 *  -1 - value (half brightness is not a master code); use rgbAt for colours. */
export function penAt(p: Project, mo: Mode, f: Frame, x: number, y: number): number {
  const i = y * p.w + x;
  if (mo.kind === 'ham') return f.ham![i];
  if (mo.kind === 'cells' || mo.kind === 'zx') return cellSlots(p, mo, f, cellOf(p, mo, x, y))[f.px[i]];
  return f.px[i];
}

// ---------- seeing it ----------
export function regsFor(p: Project, mo: Mode, t = 0): number[] {
  if (mo.kind === 'cga') {
    const pal = SPEC.cga.palettes.find((q) => q.id === p.cgaPalette) ?? SPEC.cga.palettes[3];
    return [p.regs[0] ?? 0, ...pal.colours];
  }
  const r = t > 0 ? cycledRegs(p, t) : p.regs;
  if (mo.master === 'cpc27' && p.inkFlash?.some((c) => c >= 0) && t > 0 && inkSecond(p, t)) return r.map((c, k) => (p.inkFlash![k] ?? -1) >= 0 ? p.inkFlash![k] : c);
  return r;
}
/** Amstrad CPC: is a flashing ink on its second colour at time t? (SPEED INK a, b: a fields on the first, b on the second) */
export function inkSecond(p: Project, t: number) {
  const [a, b] = p.speedInk ?? SPEC.flash.cpcSpeedInk.value;
  return Math.floor(t * 50) % Math.max(2, a + b) >= a;
}
/** Spectrum FLASH: INK and PAPER are swapped in this half of the cycle. */
export const flashSwapped = (t: number) => Math.floor(t * 50 / SPEC.flash.zxFields.value) % 2 === 1;
/** Machines whose copper can change colour registers down the screen. */
export const hasCopper = (mo: Mode) => mo.master === 'amiga12' || mo.master === 'aga24';
/** Copper changes on each line: [x where it lands (machine pixels), register, colour]. The first change on a line lands at
 *  the left edge; each further one a MOVE later (8 low-res pixels, see spec.json flash/copper notes). */
export function copperEvents(p: Project, mo: Mode): Map<number, [number, number, number][]> {
  const out = new Map<number, [number, number, number][]>();
  if (!hasCopper(mo) || !p.copper?.length) return out;
  const step = SPEC.flash.copperMoveLores.value * (mo.clock > 10 ? 2 : 1);
  for (const m of p.copper) {
    if (m.line < 0 || m.line >= p.h) continue;
    const l = out.get(m.line) ?? []; l.push([l.length * step, m.reg, m.colour]); out.set(m.line, l);
  }
  return out;
}
/** The frame as the machine shows it: RGBA at the native size. `alpha0` makes colour / slot 0 see-through. */
export function renderFrame(p: Project, mo: Mode, f: Frame, t = 0, alpha0 = false): ImageData {
  const out = new ImageData(p.w, p.h), d = out.data, m = mo.m, regs = regsFor(p, mo, t);
  const put = (i: number, c: [number, number, number], a = 255) => { d[i * 4] = c[0]; d[i * 4 + 1] = c[1]; d[i * 4 + 2] = c[2]; d[i * 4 + 3] = a; };
  if (mo.kind === 'ham') {
    const codes = hamEncode(p, mo, f, regs, true);
    for (let i = 0; i < codes.shown.length; i++) put(i, m.rgb(codes.shown[i]));
    return out;
  }
  if (mo.kind === 'cells' || mo.kind === 'zx') {
    const swap = mo.kind === 'zx' && !!f.flash && flashSwapped(t);
    for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) {
      const i = y * p.w + x, cell = cellOf(p, mo, x, y);
      const s = swap && f.flash![cell] ? 1 - f.px[i] : f.px[i];
      put(i, m.rgb(cellSlots(p, mo, f, cell)[s]), alpha0 && f.px[i] === 0 ? 0 : 255);
    }
    return out;
  }
  if (mo.kind === 'cga' && p.cgaComposite) { cgaComposite(p, mo, f, regs, out, alpha0); return out; }
  const ev = copperEvents(p, mo);
  if (ev.size) {
    // the copper: registers change down the screen (and stay changed until the next move)
    const live = regs.slice();
    for (let y = 0; y < p.h; y++) {
      const moves = ev.get(y) ?? [];
      let cols = live.map((c) => m.rgb(c)), mi = 0;
      for (let x = 0; x < p.w; x++) {
        let changed = false;
        while (mi < moves.length && moves[mi][0] <= x) { live[moves[mi][1]] = moves[mi][2]; mi++; changed = true; }
        if (changed) cols = live.map((c) => m.rgb(c));
        const i = y * p.w + x, v = f.px[i];
        if (mo.kind === 'ehb' && v >= 32) { const c = cols[v - 32] ?? [0, 0, 0]; put(i, [halfGun(mo, c[0]), halfGun(mo, c[1]), halfGun(mo, c[2])]); }
        else put(i, cols[v] ?? [0, 0, 0], alpha0 && v === 0 ? 0 : 255);
      }
      while (mi < moves.length) { live[moves[mi][1]] = moves[mi][2]; mi++; }
    }
    return out;
  }
  const cols = regs.map((c) => m.rgb(c));
  for (let i = 0; i < f.px.length; i++) {
    const v = f.px[i];
    if (mo.kind === 'ehb' && v >= 32) { const c = cols[v - 32] ?? [0, 0, 0]; put(i, [halfGun(mo, c[0]), halfGun(mo, c[1]), halfGun(mo, c[2])]); }
    else put(i, cols[v] ?? [0, 0, 0], alpha0 && v === 0 ? 0 : 255);
  }
  return out;
}
/** Extra half-brite: each 4-bit gun shifted down one bit (so 15 -> 7). */
function halfGun(_mo: Mode, v8: number) { const n = Math.round(v8 / 17); return (n >> 1) * 17; }
export const ehbRgb = (mo: Mode, c: [number, number, number]): [number, number, number] => [halfGun(mo, c[0]), halfGun(mo, c[1]), halfGun(mo, c[2])];

// ---------- hold and modify ----------
/** Encode each line left to right the way a HAM converter does: at every pixel pick, of "set a base register" and
 *  "keep the pixel to the left and change red, green or blue", the one nearest the colour you painted.
 *  shown = the colour the chip really makes (master code); ctrl = the 6 (or 8) bit pixel values for the bitplanes. */
export function hamEncode(p: Project, mo: Mode, f: Frame, regs: number[], copper = false): { shown: Uint32Array; ctrl: Uint8Array } {
  const m = mo.m, bits = m.bits, hb = mo.hamBits!, mask = (1 << bits) - 1, base = regs.slice(0, mo.registers);
  const ev = copper ? copperEvents(p, mo) : new Map<number, [number, number, number][]>();
  const shift = bits - hb; // AGA HAM8: the modify sets the top 6 bits of the gun, the low 2 are kept
  const shown = new Uint32Array(p.w * p.h), ctrl = new Uint8Array(p.w * p.h);
  const gun = (c: number, k: number) => (c >> ((2 - k) * bits)) & mask; // k 0 red, 1 green, 2 blue
  const rgbOf = (c: number) => m.rgb(c);
  let baseRgb = base.map(rgbOf);
  for (let y = 0; y < p.h; y++) {
    // copper (HAM): base registers changed for this line onwards (taken as landing before the line starts)
    const mv = ev.get(y); if (mv) { for (const [, r, c] of mv) if (r < base.length) base[r] = c; baseRgb = base.map(rgbOf); }
    let prev = base[0] ?? 0; // each line starts from the border / colour 0
    for (let x = 0; x < p.w; x++) {
      const i = y * p.w + x, want = f.ham![i], w = rgbOf(want);
      let best = prev, bestCtrl = 0, bd = Infinity;
      for (let k = 0; k < base.length; k++) { const d = dist(w[0], w[1], w[2], baseRgb[k]); if (d < bd) { bd = d; best = base[k]; bestCtrl = k; } }
      if (bd > 0) for (let k = 0; k < 3; k++) {
        const top = gun(want, k) >> shift, low = gun(prev, k) & ((1 << shift) - 1);
        const g = (top << shift) | low, sh = (2 - k) * bits;
        const c = (prev & ~(mask << sh)) | (g << sh), cr = rgbOf(c), d = dist(w[0], w[1], w[2], cr);
        if (d < bd) { bd = d; best = c; bestCtrl = ([2, 3, 1][k] << hb) | top; } // control bits: 01 blue, 10 red, 11 green
      }
      shown[i] = best; ctrl[i] = bestCtrl; prev = best;
    }
  }
  return { shown, ctrl };
}
/** Decode HAM pixel values back to colours (to check the encoder: decode(encode) must equal `shown`). */
export function hamDecode(w: number, h: number, ctrl: Uint8Array, regs: number[], m: Master, hb: number): Uint32Array {
  const bits = m.bits, mask = (1 << bits) - 1, shift = bits - hb, out = new Uint32Array(w * h);
  for (let y = 0; y < h; y++) {
    let prev = regs[0] ?? 0;
    for (let x = 0; x < w; x++) {
      const i = y * w + x, v = ctrl[i], op = v >> hb, d = v & ((1 << hb) - 1);
      let c: number;
      if (op === 0) c = regs[d];
      else { const k = op === 1 ? 2 : op === 2 ? 0 : 1, sh = (2 - k) * bits, g = (d << shift) | (((prev >> sh) & mask) & ((1 << shift) - 1)); c = (prev & ~(mask << sh)) | (g << sh); }
      out[i] = c; prev = c;
    }
  }
  return out;
}

/** The colour of colour 0 (for borders and see-through), as RGB. */
export function rgbOfPen(p: Project, mo: Mode, pen: number): [number, number, number] {
  if (mo.kind === 'ham' || mo.kind === 'cells' || mo.kind === 'zx') return mo.m.rgb(pen);
  const regs = regsFor(p, mo);
  if (mo.kind === 'ehb' && pen >= 32) return ehbRgb(mo, mo.m.rgb(regs[pen - 32]));
  return mo.m.rgb(regs[pen] ?? 0);
}

export function newProject(mo: Mode, make: Project['make'], w = mo.w, h = mo.h, defaults: number[]): Project {
  const p: Project = {
    format: 'molkefkic-home', version: 1, name: 'Untitled', modeId: mo.id, w, h, make, regs: defaults,
    cgaPalette: 'p1hi', border: 0, frames: [], dirs: 1, hold: 4, cycles: [], transparent0: !!mo.transparent0 || make !== 'screen',
  };
  if (mo.kind === 'cells') {
    // shared slots: C64 multicolour background black; sprites: slot 0 see-through (shown black), multicolour sprite
    // registers light blue and white
    p.regs = mo.sprite ? (mo.shared === 3 ? [0, 14, 1] : [0]) : [0];
  }
  if (mo.kind === 'zx') { p.regs = []; p.border = 7; }
  p.frames.push(blankFrame(p, mo));
  if (make === 'tiles') p.map = { w: 20, h: 12, tiles: new Array(240).fill(-1) };
  return p;
}

/** CGA on an NTSC composite monitor or TV: every pixel's colour is put through a quadrature encoder at 4 dots a
 *  subcarrier cycle (14.318 MHz dots, 3.579545 MHz colour), and the set decodes by averaging one cycle. Two 320-mode
 *  pixels make one cycle, so pixel patterns turn into colours (artefact colours). Numbers and the stand-in: spec.json cga.composite. */
export function cgaComposite(p: Project, mo: Mode, f: Frame, regs: number[], out: ImageData, alpha0 = false) {
  const comp = SPEC.cga.composite, per = Math.round(comp.hdotMHz.value / comp.subcarrierMHz.value); // 4 dots a cycle
  const dots = Math.max(1, Math.round(comp.hdotMHz.value / mo.clock)); // dots a pixel (2 in 320 x 200)
  const yuv = regs.map((c) => { const [r, g, b] = mo.m.rgb(c), Y = 0.299 * r + 0.587 * g + 0.114 * b; return [Y, 0.492 * (b - Y), 0.877 * (r - Y)]; });
  const n = p.w * dots, s = new Float32Array(n), sn = new Float32Array(per), cs = new Float32Array(per);
  for (let k = 0; k < per; k++) { sn[k] = Math.sin(2 * Math.PI * k / per); cs[k] = Math.cos(2 * Math.PI * k / per); }
  const d = out.data, lo = -(per >> 1), hi = lo + per;
  for (let y = 0; y < p.h; y++) {
    // the same phase on every line (912 dots = 228 whole cycles)
    for (let j = 0; j < n; j++) { const c = yuv[f.px[y * p.w + Math.floor(j / dots)]] ?? yuv[0], k = j % per; s[j] = c[0] + c[1] * sn[k] + c[2] * cs[k]; }
    for (let x = 0; x < p.w; x++) {
      let R = 0, G = 0, B = 0;
      for (let q = 0; q < dots; q++) {
        const j = x * dots + q; let Y = 0, U = 0, V = 0;
        for (let t = lo; t < hi; t++) { const jj = Math.min(n - 1, Math.max(0, j + t)), k = ((jj % per) + per) % per; Y += s[jj]; U += s[jj] * sn[k]; V += s[jj] * cs[k]; }
        Y /= per; U *= 2 / per; V *= 2 / per;
        R += Y + V / 0.877; B += Y + U / 0.492; G += (Y - 0.299 * (Y + V / 0.877) - 0.114 * (Y + U / 0.492)) / 0.587;
      }
      const i = (y * p.w + x) * 4, cl = (v: number) => Math.max(0, Math.min(255, Math.round(v / dots)));
      d[i] = cl(R); d[i + 1] = cl(G); d[i + 2] = cl(B); d[i + 3] = alpha0 && f.px[y * p.w + x] === 0 ? 0 : 255;
    }
  }
}
