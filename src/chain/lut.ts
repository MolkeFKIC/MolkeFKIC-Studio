// TV Chain M5: the colour part of a look as a 3D LUT (.cube) and as a Unity URP lookup strip (PNG).
//
// What the LUT maps: the "before" picture's colour (sRGB, i.e. scene light 0-1 as your screen shows it) to the
// "after" picture's colour (sRGB, what the TV shows). It is made by measurement: every lattice colour is put through
// the whole chain as a flat patch, and the middle of the patch is read back. So it carries everything the chain does
// to colour and tone (camera, tape, PAL, transmission, the set and the tube), but nothing spatial (sharpness, noise,
// dot crawl, ghosts) and nothing above scene white 1.0 (a LUT's input stops at the screen's white; the knee and clip
// for brighter light are only in the full chain).
import { ChainSettings } from './settings';
import { LinearImage } from './exr';
import { PIC_X0, PIC_W } from './camera';
import { H601 } from './pal';
import { visible, srgbDecode, OUT_W, OUT_H } from './display';

/** Patch layout on the 702 x 576 picture: 4 patches across (125.5 samples each) and 24 bands of 24 rows. The lattice
 *  is laid out along a snake (red up then down, green the same, blue last), so a patch's left and right neighbours
 *  are one lattice step away and the ones above and below four: the chain's long reach (the VHS emphasis clip's tail,
 *  about 6.5 µs; the colour smear and delay) then sees almost the same colour, as in a flat field. The middle 8 rows
 *  are read (a whole PAL dot-pattern cycle, and out of reach of the vertical filters: PAL-D, the VHS line blend,
 *  field integration and vertical detail reach 5 rows), across all but 40 samples at each side. Each line starts with
 *  200 samples (15 µs) of its first patch's colour: the step up from blanking leaves a VHS emphasis-clip streak
 *  (time constant 6.5 µs) that a flat field also has, but only at its left edge. */
const LEAD = 200, COLS = 4, PH = 24, PWS = (PIC_W - LEAD) / COLS, ROWS = H601 / PH, PER = COLS * ROWS, MARGIN = 40;

export const LUT_SIZES: [number, string][] = [[17, '17 (quick)'], [32, '32 (Unity URP)'], [33, '33 (editing apps)']];

/** Lattice index (red fastest, as .cube lists it) of the p-th patch along the snake. */
export function snake(p: number, n: number) {
  const run = Math.floor(p / n), ri = p % n, r = run % 2 === 0 ? ri : n - 1 - ri;
  const gi = run % n, b = Math.floor(run / n), g = b % 2 === 0 ? gi : n - 1 - gi;
  return r + n * g + n * n * b;
}

/** The look's settings with everything that isn't colour taken out (and listed), so every patch gets the same
 *  treatment wherever it sits. */
export function lutSettings(set: ChainSettings): { set: ChainSettings; neutralised: string[] } {
  const s = structuredClone(set), out: string[] = [];
  const off = (cond: boolean, msg: string, f: () => void) => { if (cond) { f(); out.push(msg); } };
  s.framing = 'squeeze';
  delete s.place; // a LUT is the look alone: never the picture's move / zoom
  off(s.on.M && s.M.overscan !== 0, 'overscan (geometry)', () => { s.M.overscan = 0; });
  off(s.on.B && (s.B.amount !== 0 || s.B.centreFault), 'lens character (changes across the picture)', () => { s.B.amount = 0; s.B.centreFault = false; });
  off(s.origin === 'film' && (s.E.weave !== 0 || s.E.dirt !== 0), 'gate weave and dirt', () => { s.E.weave = 0; s.E.dirt = 0; });
  off(s.K.deflector && (s.K.impulses !== 0 || s.K.outages !== 0), 'deflector specks and outages', () => { s.K.impulses = 0; s.K.outages = 0; });
  off(s.on.N && (s.N.dropouts !== 0 || s.N.tracking !== 0 || s.N.jitterNs !== 0 || s.N.headShiftUs !== 0), 'VHS dropouts, tracking, jitter and head switch (they change from line to line)',
    () => { s.N.dropouts = 0; s.N.tracking = 0; s.N.jitterNs = 0; s.N.headShiftUs = 0; });
  // noise: one patch is too small to average it away (snow left about 1.4 codes on each entry, VHS colour noise 3-4),
  // and a LUT can't carry noise anyway; Unity adds its own
  off(true, 'camera noise, film grain, tape noise, reception snow (a LUT holds colour, not noise)', () => {
    s.C.tubeSnr = 120; s.C.ccdSnr = 120; s.E.grain = 0; s.K.snrDb = 99; s.K.hop1Snr = 99; s.K.hop2Snr = 99;
    s.I.noise = false; s.N.noise = false;
  });
  return { set: s, neutralised: out };
}

/** How many chain renders a LUT of this size takes. */
export const lutChunks = (n: number) => Math.ceil(n * n * n / PER);

/** Lattice point i (red fastest) as sRGB 0-1. */
export const latticeColour = (i: number, n: number): [number, number, number] =>
  [(i % n) / (n - 1), (Math.floor(i / n) % n) / (n - 1), Math.floor(i / (n * n)) / (n - 1)];

/** Render k's input: a 702 x 576 scene-light picture of patches ('squeeze' framing puts it 1:1 on the picture). */
export function lutChunk(k: number, n: number): LinearImage {
  const w = PIC_W, h = H601, r = new Float32Array(w * h), g = new Float32Array(w * h), b = new Float32Array(w * h);
  const total = n * n * n;
  for (let q = 0; q < PER; q++) {
    const c = latticeColour(snake(Math.min(total - 1, k * PER + q), n), n).map((v) => srgbDecode(v * 255));
    const x0 = q % COLS === 0 ? 0 : Math.round(LEAD + (q % COLS) * PWS), x1 = Math.round(LEAD + (q % COLS + 1) * PWS), y0 = Math.floor(q / COLS) * PH;
    for (let y = y0; y < y0 + PH; y++) for (let x = x0; x < x1; x++) { const j = y * w + x; r[j] = c[0]; g[j] = c[1]; b[j] = c[2]; }
  }
  return { width: w, height: h, r, g, b, source: `LUT chunk ${k + 1}`, hdr: false };
}

/** Read render k's after picture (16-bit sRGB, RGB interleaved, 768 x 576, no overscan) into the table (sRGB 0-1,
 *  3 numbers per lattice point), averaging each patch's middle in linear light (a saturated colour comes out of a
 *  notch-filter set with a fine dot pattern, and the LUT holds what that averages to). */
export function readChunk(k: number, n: number, rgb16: Uint16Array, table: Float32Array) {
  const v = visible(0), total = n * n * n;
  const dec = (c16: number) => srgbDecode(c16 / 257);
  const X = (xs: number) => Math.round((xs - v.x0) * OUT_W / v.w);
  for (let q = 0; q < PER; q++) {
    if (k * PER + q >= total) break;
    const i = snake(k * PER + q, n), col = q % COLS, y0 = Math.floor(q / COLS) * PH;
    const xa = X(PIC_X0 + LEAD + col * PWS + MARGIN), xb = X(PIC_X0 + LEAD + (col + 1) * PWS - MARGIN);
    const acc = [0, 0, 0]; let cnt = 0;
    for (let y = y0 + 8; y < y0 + 16; y++) for (let x = xa; x <= xb; x++) {
      const j = (Math.round((y - v.y0) * OUT_H / v.h) * OUT_W + x) * 3;
      for (let c = 0; c < 3; c++) acc[c] += dec(rgb16[j + c]);
      cnt++;
    }
    for (let c = 0; c < 3; c++) table[i * 3 + c] = encode01(acc[c] / cnt);
  }
}
const encode01 = (v: number) => { const c = Math.min(1, Math.max(0, v)); return c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055; };

/** The table as a .cube file (Adobe / Resolve 3D LUT format, red fastest). */
export function toCube(table: Float32Array, n: number, title: string, notes: string[]): string {
  const lines = [`TITLE "${title.replace(/"/g, "'")}"`, ...notes.map((t) => `# ${t}`), `LUT_3D_SIZE ${n}`, 'DOMAIN_MIN 0.0 0.0 0.0', 'DOMAIN_MAX 1.0 1.0 1.0'];
  for (let i = 0; i < n * n * n; i++) lines.push(`${table[i * 3].toFixed(6)} ${table[i * 3 + 1].toFixed(6)} ${table[i * 3 + 2].toFixed(6)}`);
  return lines.join('\n') + '\n';
}

/** The table as Unity URP's lookup strip: n*n wide, n high; blue picks the n x n tile, red goes across it, green goes
 *  up (row 0 of the PNG is the top, green = n - 1). RGBA 8-bit. */
export function toStrip(table: Float32Array, n: number): { width: number; height: number; data: Uint8ClampedArray } {
  const w = n * n, data = new Uint8ClampedArray(w * n * 4);
  for (let b = 0; b < n; b++) for (let g = 0; g < n; g++) for (let r = 0; r < n; r++) {
    const i = (b * n + g) * n + r, x = b * n + r, y = n - 1 - g, j = (y * w + x) * 4;
    data[j] = Math.round(table[i * 3] * 255); data[j + 1] = Math.round(table[i * 3 + 1] * 255); data[j + 2] = Math.round(table[i * 3 + 2] * 255); data[j + 3] = 255;
  }
  return { width: w, height: n, data };
}

/** A Unity URP lookup strip (n*n wide, n high, RGBA as ImageData gives it, top row first) back into a table. */
export function fromStrip(data: Uint8ClampedArray, w: number, h: number): { n: number; table: Float32Array } {
  const n = h;
  if (w !== n * n || n < 2) throw new Error(`A lookup strip is n*n wide and n high; this one is ${w} x ${h}.`);
  const table = new Float32Array(n * n * n * 3);
  for (let b = 0; b < n; b++) for (let g = 0; g < n; g++) for (let r = 0; r < n; r++) {
    const i = (b * n + g) * n + r, j = ((n - 1 - g) * w + b * n + r) * 4;
    table[i * 3] = data[j] / 255; table[i * 3 + 1] = data[j + 1] / 255; table[i * 3 + 2] = data[j + 2] / 255;
  }
  return { n, table };
}

/** Read a .cube back (for checks): size and table. */
export function parseCube(text: string): { n: number; table: Float32Array } {
  let n = 0; const vals: number[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const l = raw.trim();
    if (!l || l.startsWith('#') || l.startsWith('TITLE') || l.startsWith('DOMAIN')) continue;
    if (l.startsWith('LUT_3D_SIZE')) { n = Number(l.split(/\s+/)[1]); continue; }
    vals.push(...l.split(/\s+/).map(Number));
  }
  if (!n || vals.length !== n * n * n * 3) throw new Error('Not a 3D .cube file of the size it says.');
  return { n, table: Float32Array.from(vals) };
}
