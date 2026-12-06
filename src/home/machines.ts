// HOME COMPUTER tab: the machines and their screen modes, read from docs/home-computer/spec.json (every number there
// has a source). This file only turns the table into things the code can use: colours, pixel shapes, clocks.
import specJson from '../../docs/home-computer/spec.json';

export type Kind = 'registers' | 'ehb' | 'ham' | 'cells' | 'zx' | 'cga';
export interface ModeRow {
  id: string; machine: string; year: number; label: string; w: number; h: number; clock: number; lineRepeat: number; hz: number;
  kind: Kind; master: string; registers?: number; hamBits?: number; cell?: [number, number]; slots?: number; shared?: number;
  transparent0?: boolean; sprite?: boolean; interlaced?: boolean; pc?: boolean; source: string; note?: string;
}
interface MasterRow { label: string; bits?: number; fixed?: string[]; names?: string[]; normal?: number; bright?: number; order?: string[]; levels?: unknown; standIn?: string; source: string }
export interface HomeSpec {
  sources: Record<string, { title: string; kind: string; covers: string }>;
  masters: Record<string, MasterRow>;
  clocks: Record<string, { mhz: number; why: string; source: string; pictureSamples?: number; lines?: number; sampleAspect?: number }>;
  modes: ModeRow[];
  cga: { palettes: { id: string; label: string; colours: number[] }[]; note: string;
    composite: { hdotMHz: { value: number }; subcarrierMHz: { value: number }; hdotsPerLine: { value: number }; decode: { value: string } } };
  defaults: Record<string, Record<string, unknown>>;
  sprites: Record<string, unknown>;
  cycling: { maxRanges: number };
  display: Record<string, { value: number; standIn: string }>;
  flash: { zxFields: { value: number }; cpcSpeedInk: { value: [number, number]; note?: string }; copperMoveLores: { value: number } };
}
export const SPEC = specJson as unknown as HomeSpec;

/** A master palette: every colour the machine can make. A colour "code" is a number: for bit-per-gun machines the
 *  guns packed (r << 2b | g << b | b), for fixed lists the colour's number in the list. */
export interface Master { id: string; label: string; size: number; bits: number; fixed: boolean; rgb(code: number): [number, number, number]; names?: string[];
  /** nearest code to an 8-bit colour */ nearest(r: number, g: number, b: number): number; }

const hex = (s: string): [number, number, number] => [parseInt(s.slice(0, 2), 16), parseInt(s.slice(2, 4), 16), parseInt(s.slice(4, 6), 16)];

function bitsLevel(id: string, bits: number): (n: number) => number {
  if (id === 'st9') return (n) => Math.round(n * 255 / 7);
  if (id === 'vga18') return (n) => (n << 2) | (n >> 4);
  const max = (1 << bits) - 1;
  return (n) => Math.round(n * 255 / max);
}

function makeMaster(id: string): Master {
  const m = SPEC.masters[id];
  let list: [number, number, number][] | null = null, names: string[] | undefined = m.names;
  if (m.fixed) list = m.fixed.map(hex);
  else if (id === 'zx') {
    // 0-7 normal, 8-15 BRIGHT, in Sinclair's colour order (G R B bits: 1 blue, 2 red, 4 green)
    list = []; names = [];
    for (const lvl of [m.normal!, m.bright!]) for (let k = 0; k < 8; k++) {
      list.push([(k & 2) ? lvl : 0, (k & 4) ? lvl : 0, (k & 1) ? lvl : 0]);
      names.push((lvl === m.bright ? 'bright ' : '') + m.order![k]);
    }
  } else if (id === 'bbc8') {
    // actual colours 0-7: bit 0 red, bit 1 green, bit 2 blue
    list = []; for (let k = 0; k < 8; k++) list.push([(k & 1) ? 255 : 0, (k & 2) ? 255 : 0, (k & 4) ? 255 : 0]);
    names = m.order;
  } else if (id === 'cpc27') {
    // firmware colour number n = 9 G + 3 R + B, each gun 0, 1 or 2
    const lv = m.levels as number[]; list = [];
    for (let n = 0; n < 27; n++) list.push([lv[Math.floor(n / 3) % 3], lv[Math.floor(n / 9)], lv[n % 3]]);
  }
  if (list) {
    const L = list;
    return {
      id, label: m.label, size: L.length, bits: 0, fixed: true, names, rgb: (c) => L[Math.max(0, Math.min(L.length - 1, c))],
      nearest(r, g, b) { let best = 0, bd = Infinity; L.forEach((c, i) => { const d = dist(r, g, b, c); if (d < bd) { bd = d; best = i; } }); return best; },
    };
  }
  const bits = m.bits!, lvl = bitsLevel(id, bits), max = (1 << bits) - 1, mask = max;
  const table = Array.from({ length: max + 1 }, (_, n) => lvl(n));
  const near1 = (v: number) => { let best = 0, bd = Infinity; for (let n = 0; n <= max; n++) { const d = Math.abs(table[n] - v); if (d < bd) { bd = d; best = n; } } return best; };
  return {
    id, label: m.label, size: 1 << (3 * bits), bits, fixed: false,
    rgb: (c) => [table[(c >> (2 * bits)) & mask], table[(c >> bits) & mask], table[c & mask]],
    nearest: (r, g, b) => (near1(r) << (2 * bits)) | (near1(g) << bits) | near1(b),
  };
}
/** Weighted colour distance (red-mean), good enough to pick the nearest period colour. */
export function dist(r: number, g: number, b: number, c: [number, number, number]) {
  const rm = (r + c[0]) / 2, dr = r - c[0], dg = g - c[1], db = b - c[2];
  return (2 + rm / 256) * dr * dr + 4 * dg * dg + (2 + (255 - rm) / 256) * db * db;
}

const masters = new Map<string, Master>();
export function master(id: string): Master { let m = masters.get(id); if (!m) { m = makeMaster(id); masters.set(id, m); } return m; }

export interface Mode extends ModeRow {
  /** how wide one pixel is against its height on a 4:3 screen */
  par: number;
  /** a small whole-number stretch (across, down) that looks like `par`, for square-pixel exports */
  seen: [number, number];
  /** pen colours: how many choices the palette strip shows */
  pens: number;
  m: Master;
}
const R601 = SPEC.clocks.rec601;
/** Pixel aspect (width / height) of a mode on a 4:3 picture. TV machines: from the pixel clock against the 13.5 MHz
 *  Rec. 601 sample (702 samples = 4:3 over 576 lines). PC modes fill the 4:3 screen. */
export function pixelAspect(r: ModeRow): number {
  if (r.pc) return (4 / 3) / (r.w / r.h);
  return (R601.mhz / r.clock) * R601.sampleAspect! / r.lineRepeat;
}
function seenOf(par: number): [number, number] {
  let best: [number, number] = [1, 1], be = Infinity;
  for (let a = 1; a <= 6; a++) for (let b = 1; b <= 6; b++) { const e = Math.abs(Math.log(a / b / par)); if (e < be - 1e-9) { be = e; best = [a, b]; } }
  return best;
}
export const MODES: Mode[] = SPEC.modes.map((r) => {
  const m = master(r.master), par = pixelAspect(r);
  const pens = r.kind === 'ehb' ? 64 : r.kind === 'registers' || r.kind === 'cga' ? r.registers! : r.kind === 'ham' ? r.registers! : m.size;
  return { ...r, par, seen: seenOf(par), pens, m };
});
export const modeById = (id: string) => MODES.find((x) => x.id === id) ?? MODES[0];
export const MACHINES = [...new Set(MODES.map((x) => x.machine))];

/** The default palette for a register mode (as master codes). */
export function defaultRegisters(mo: Mode): number[] {
  const n = mo.kind === 'cga' ? 4 : mo.registers ?? 0;
  const m = mo.m, out: number[] = [];
  const D = SPEC.defaults as Record<string, Record<string, unknown>>;
  const from12 = (s: string) => { const v = parseInt(s, 16); const r = v >> 8, g = (v >> 4) & 15, b = v & 15; return m.nearest(r * 17, g * 17, b * 17); };
  if (mo.master === 'bbc8') {
    const key = mo.id === 'bbc-0' ? 'mode0' : mo.id === 'bbc-1' ? 'mode1' : mo.id === 'bbc-2' ? 'mode2' : 'mode5';
    return (D.bbc[key] as number[]).slice(0, n);
  }
  if (mo.master === 'cpc27') return ((D.cpcInks[mo.id === 'cpc-1' ? 'mode1' : 'mode0']) as number[]).slice(0, n);
  if (mo.master === 'st9' || mo.master === 'ste12') {
    for (const s of D.stDesktop.colours as string[]) { const v = parseInt(s, 16); out.push(m.nearest(((v >> 8) & 7) * 255 / 7, ((v >> 4) & 7) * 255 / 7, (v & 7) * 255 / 7)); }
    return out.slice(0, n);
  }
  if (mo.master === 'cga16') {
    if (mo.kind === 'cga') return [0, 11, 13, 15];
    return Array.from({ length: n }, (_, i) => i);
  }
  if (mo.master === 'vga18' && n === 256) return vgaDefault().map(([r, g, b]) => (r << 12) | (g << 6) | b);
  if (mo.master === 'vga18' || mo.master === 'ega64') {
    // the 16 EGA/VGA default colours (the RGBI set, brown at 6)
    const cga = master('cga16');
    return Array.from({ length: n }, (_, i) => { const c = cga.rgb(i); return m.nearest(c[0], c[1], c[2]); });
  }
  if (mo.sprite) {
    // a mouse-pointer style sprite: see-through, dark red, black, light peach
    return ['000', 'D22', '000', 'FCA'].map(from12).slice(0, n);
  }
  // Amiga: Workbench 1.3's four colours first, then our own starter ramps (greys, skin, greens, blues, reds, golds)
  const own = ['05A', 'FFF', '002', 'F80', '000', '333', '666', '999', 'CCC', '420', '852', 'C96', 'FDB', '030', '060', '3A3',
    '7D5', '014', '037', '06C', '3AF', '9DF', '500', '900', 'D20', 'F64', '640', 'A80', 'DC0', 'FF8', '808', 'F8F'];
  for (let i = 0; i < n; i++) {
    if (i < own.length) out.push(from12(own[i]));
    else { const t = i / (n - 1); const g = Math.round(t * 255); out.push(m.nearest(g, g, g)); }
  }
  return out;
}

/** The VGA BIOS's default 256-colour table for mode 13h, 6-bit values (IBM VGA; see the spec's ibm-vga source). */
export function vgaDefault(): [number, number, number][] {
  const out: [number, number, number][] = [];
  // 0-15: the 16 RGBI colours (0, 21, 42, 63), brown at 6
  for (let i = 0; i < 16; i++) {
    const hi = i & 8 ? 21 : 0;
    const r = (i & 4 ? 42 : 0) + hi, g = (i & 2 ? 42 : 0) + hi, b = (i & 1 ? 42 : 0) + hi;
    out.push(i === 6 ? [42, 21, 0] : [r, g, b]);
  }
  for (const v of [0, 5, 8, 11, 14, 17, 20, 24, 28, 32, 36, 40, 45, 50, 56, 63]) out.push([v, v, v]);
  const cycle = (lo: number, melo: number, me: number, mehi: number, hi: number) => {
    const up = [lo, melo, me, mehi], down = [hi, mehi, me, melo];
    // blue -> magenta -> red -> yellow -> green -> cyan -> back towards blue: 24 steps
    for (const r of up) out.push([r, lo, hi]);
    for (const b of down) out.push([hi, lo, b]);
    for (const g of up) out.push([hi, g, lo]);
    for (const r of down) out.push([r, hi, lo]);
    for (const b of up) out.push([lo, hi, b]);
    for (const g of down) out.push([lo, g, hi]);
  };
  cycle(0, 16, 31, 47, 63); cycle(31, 39, 47, 55, 63); cycle(45, 49, 54, 58, 63);
  cycle(0, 7, 14, 21, 28); cycle(14, 17, 21, 24, 28); cycle(20, 22, 24, 26, 28);
  cycle(0, 4, 8, 12, 16); cycle(8, 10, 12, 14, 16); cycle(11, 12, 13, 15, 16);
  while (out.length < 256) out.push([0, 0, 0]);
  return out;
}

/** Where a mode's screen sits on the 720 x 576 Rec. 601 grid (samples and lines), for video and the TV view. */
export function placement(mo: Mode) {
  if (mo.pc) {
    const f = SPEC.display.pcFill.value;
    const w = R601.pictureSamples! * f, h = 576 * f;
    return { x0: 360 - w / 2, y0: 288 - h / 2, sx: w / mo.w, sy: h / mo.h };
  }
  const sx = R601.mhz / mo.clock, sy = mo.lineRepeat;
  const w = mo.w * sx, h = mo.h * sy;
  return { x0: 360 - w / 2, y0: Math.round(288 - h / 2), sx, sy };
}
