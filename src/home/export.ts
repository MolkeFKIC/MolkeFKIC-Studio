// HOME COMPUTER tab: getting the work out. Everything here makes plain pixels or bytes; the tab turns them into files.
//  - native pictures (the machine's own pixel grid) and "as seen" pictures (pixels stretched to their real shape by
//    whole numbers, so they stay crisp in Unity with Point filtering)
//  - sprite sheets (a unit: one row per direction) and tile sets, with a JSON description for Unity
//  - IFF ILBM, the period paint-program file (with the palette and colour-cycling ranges)
//  - a full PAL frame (720 x 576, the Rec. 601 grid) with the screen at its true pixel clock, for video and EDIT
import { Mode, placement, SPEC } from './machines';
import { Project, Frame, renderFrame, regsFor, hamEncode, rgbOfPen, flat } from './picture';

export const DIRS8 = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
export const dirNames = (n: number) => n === 8 ? DIRS8 : n === 4 ? ['N', 'E', 'S', 'W'] : n === 5 ? ['N', 'NE', 'E', 'SE', 'S'] : ['ALL'];
export const perDir = (p: Project) => Math.max(1, Math.ceil(p.frames.length / Math.max(1, p.dirs)));

/** Stretch by whole numbers (nearest neighbour): sx across, sy down. */
export function scaleImage(img: ImageData, sx: number, sy: number): ImageData {
  if (sx === 1 && sy === 1) return img;
  const out = new ImageData(img.width * sx, img.height * sy), s = img.data, d = out.data;
  for (let y = 0; y < out.height; y++) for (let x = 0; x < out.width; x++) {
    const a = ((Math.floor(y / sy) * img.width) + Math.floor(x / sx)) * 4, b = (y * out.width + x) * 4;
    d[b] = s[a]; d[b + 1] = s[a + 1]; d[b + 2] = s[a + 2]; d[b + 3] = s[a + 3];
  }
  return out;
}
export interface Shape { seen: boolean; zoom: number }
export function shaped(img: ImageData, mo: Mode, sh: Shape) {
  const [a, b] = sh.seen ? mo.seen : [1, 1];
  return scaleImage(img, a * sh.zoom, b * sh.zoom);
}
export function frameImage(p: Project, mo: Mode, k: number, t: number, sh: Shape) {
  return shaped(renderFrame(p, mo, flat(p, mo, p.frames[k]), t, p.transparent0), mo, sh);
}

/** A sheet: units one row per direction, tiles in rows of `cols`. */
export function sheet(p: Project, mo: Mode, sh: Shape, cols = 16): { img: ImageData; json: Record<string, unknown> } {
  const n = p.frames.length, unit = p.make === 'unit';
  const across = unit ? perDir(p) : Math.min(cols, n), down = unit ? Math.max(1, p.dirs) : Math.ceil(n / across);
  const one = frameImage(p, mo, 0, 0, sh), fw = one.width, fh = one.height;
  const out = new ImageData(fw * across, fh * down);
  const rects: Record<string, unknown>[] = [];
  for (let k = 0; k < n; k++) {
    const col = k % across, row = Math.floor(k / across), img = k === 0 ? one : frameImage(p, mo, k, 0, sh);
    for (let y = 0; y < fh; y++) out.data.set(img.data.subarray(y * fw * 4, (y + 1) * fw * 4), ((row * fh + y) * out.width + col * fw) * 4);
    // Unity counts y from the bottom; give both
    const hold = Math.max(1, p.holds?.[col] ?? p.hold), pts: Record<string, unknown> = {};
    for (const pt of p.points ?? []) { const v = pt.at[k]; if (v) pts[pt.name] = v; }
    rects.push({ index: k, x: col * fw, y: row * fh, yFromBottom: out.height - (row + 1) * fh, w: fw, h: fh,
      ...(unit ? { direction: dirNames(p.dirs)[row] ?? row, frame: col } : {}), ...(unit ? { holdFields: hold, ms: hold * 20 } : {}),
      ...(Object.keys(pts).length ? { points: pts } : {}) });
  }
  const [a, b] = sh.seen ? mo.seen : [1, 1];
  const json = {
    format: 'molkefkic-sprites', version: 1, name: p.name, kind: p.make, machine: mo.machine, mode: mo.id, modeLabel: mo.label,
    cell: { w: fw, h: fh }, nativeCell: { w: p.w, h: p.h }, stretch: { across: a * sh.zoom, down: b * sh.zoom },
    pixelAspect: +mo.par.toFixed(4), columns: across, rows: down, frames: rects,
    ...(unit ? { directions: dirNames(p.dirs).slice(0, p.dirs), framesPerDirection: across } : {}),
    holdFields: p.hold, fps: +(50 / p.hold).toFixed(3), loop: true,
    ...(p.tags?.length ? { tags: p.tags.map((t) => ({ name: t.name, from: t.from, to: t.to, mode: t.mode })) } : {}),
    pivot: p.pivot ?? { x: 0.5, y: unit ? 0.15 : 0.5 }, transparentColour0: p.transparent0,
    palette: regsFor(p, mo).map((c) => '#' + mo.m.rgb(c).map((v) => v.toString(16).padStart(2, '0')).join('')),
    unity: 'Texture Type: Sprite (2D and UI); Sprite Mode: Multiple; Filter Mode: Point (no filter); Compression: None; Pixels Per Unit: ' + fh + '. Slice by the frames list (Grid By Cell Size with cell w x h also works).',
  };
  return { img: out, json };
}
/** A tile map as one picture (each map cell drawn with its tile; empty = colour 0). Map layers are drawn in order,
 *  later ones over earlier ones where their tiles have see-through pixels; placed tiles can be flipped and turned. */
export function mapImage(p: Project, mo: Mode, sh: Shape): ImageData {
  const m = p.map!, one = frameImage(p, mo, 0, 0, sh), tw = one.width, th = one.height;
  const out = new ImageData(tw * m.w, th * m.h);
  const tiles = p.frames.map((_, k) => frameImage(p, mo, k, 0, sh));
  if (!m.flags?.some((v) => v) && !m.layers?.length) {
    for (let j = 0; j < m.h; j++) for (let i = 0; i < m.w; i++) {
      const t = m.tiles[j * m.w + i]; if (t < 0 || !tiles[t]) continue;
      for (let y = 0; y < th; y++) out.data.set(tiles[t].data.subarray(y * tw * 4, (y + 1) * tw * 4), ((j * th + y) * out.width + i * tw) * 4);
    }
    return out;
  }
  const all = [{ tiles: m.tiles, flags: m.flags ?? [] }, ...(m.layers ?? [])];
  all.forEach((L, li) => {
    for (let j = 0; j < m.h; j++) for (let i = 0; i < m.w; i++) {
      const t = L.tiles[j * m.w + i]; if (t < 0 || !tiles[t]) continue;
      const fl = L.flags[j * m.w + i] ?? 0, src = tiles[t].data;
      for (let y = 0; y < th; y++) for (let x = 0; x < tw; x++) {
        const [sx, sy] = tileSource(x, y, tw, th, fl), s = (sy * tw + sx) * 4;
        if (li > 0 && src[s + 3] === 0) continue;
        const o = ((j * th + y) * out.width + i * tw + x) * 4;
        out.data[o] = src[s]; out.data[o + 1] = src[s + 1]; out.data[o + 2] = src[s + 2]; out.data[o + 3] = src[s + 3];
      }
    }
  });
  return out;
}
/** Which tile pixel shows at (x, y) of a placed tile: flags 1 = flip across, 2 = flip down, 4 = turn a quarter clockwise
 *  (square tiles; applied after the flips, as Unity's tile matrix does). */
export function tileSource(x: number, y: number, w: number, h: number, fl: number): [number, number] {
  let sx = x, sy = y;
  if (fl & 4 && w === h) { sx = y; sy = w - 1 - x; }
  if (fl & 1) sx = w - 1 - sx;
  if (fl & 2) sy = h - 1 - sy;
  return [sx, sy];
}
export function mapJson(p: Project, mo: Mode) {
  const m = p.map!;
  return { format: 'molkefkic-tilemap', version: 1, name: p.name, mode: mo.id, tile: { w: p.w, h: p.h }, width: m.w, height: m.h,
    tiles: m.tiles, empty: -1, note: 'tiles[y * width + x] = tile number in the tile set (left to right, top to bottom), -1 = empty. Row 0 is the top. flags: 1 flip across, 2 flip down, 4 a quarter turn clockwise (after the flips).',
    ...(m.flags?.some((v) => v) ? { flags: m.flags } : {}), ...(m.layers?.length ? { layers: m.layers } : {}) };
}
export const mapCsv = (p: Project) => { const m = p.map!; const rows: string[] = []; for (let j = 0; j < m.h; j++) rows.push(m.tiles.slice(j * m.w, (j + 1) * m.w).join(',')); return rows.join('\n') + '\n'; };

// ---------- the PAL frame ----------
/** The screen on the 720 x 576 Rec. 601 grid, sampled at 13.5 MHz the way a frame grabber would see the computer's
 *  output. Screens get the border colour round them; sprites, units and tiles sit see-through in the middle. */
export function palFrame(p: Project, mo: Mode, k: number, t = 0): ImageData {
  const out = new ImageData(720, 576), d = out.data, src = renderFrame(p, mo, flat(p, mo, p.frames[k]), t, p.transparent0);
  const full = p.make === 'screen' && p.w === mo.w && p.h === mo.h;
  const pl = placement(mo);
  // a smaller canvas (sprite, tile) sits in the middle at the same pixel size
  const x0 = full ? pl.x0 : 360 - p.w * pl.sx / 2, y0 = full ? pl.y0 : Math.round(288 - p.h * pl.sy / 2);
  const bc = full ? borderRgb(p, mo) : null;
  for (let y = 0; y < 576; y++) for (let x = 0; x < 720; x++) {
    const o = (y * 720 + x) * 4;
    const sx = Math.floor((x + 0.5 - x0) / pl.sx), sy = Math.floor((y - y0) / pl.sy);
    if (sx >= 0 && sy >= 0 && sx < p.w && sy < p.h) {
      const s = (sy * p.w + sx) * 4; d[o] = src.data[s]; d[o + 1] = src.data[s + 1]; d[o + 2] = src.data[s + 2]; d[o + 3] = src.data[s + 3];
    } else if (bc && x >= 9 && x < 711) { d[o] = bc[0]; d[o + 1] = bc[1]; d[o + 2] = bc[2]; d[o + 3] = 255; }
    else if (bc) { d[o + 3] = 255; } // line blanking: black
  }
  return out;
}
export function borderRgb(p: Project, mo: Mode): [number, number, number] {
  if (mo.pc) return [0, 0, 0];
  if (mo.kind === 'zx' || mo.kind === 'cells') return mo.m.rgb(p.border);
  return rgbOfPen(p, mo, 0); // Amiga, ST, BBC, CPC: the border is colour 0
}

// ---------- IFF ILBM ----------
/** The picture as an IFF ILBM file (uncompressed bitplanes), with CMAP, CAMG (HAM / half-brite / hi-res / lace) and
 *  CRNG colour-cycling ranges. Register, half-brite and HAM modes only (the 8-bit machines didn't use IFF). */
export function ilbm(p: Project, mo: Mode, k: number): Uint8Array {
  if (!(mo.kind === 'registers' || mo.kind === 'ehb' || mo.kind === 'ham' || mo.kind === 'cga')) throw new Error('IFF pictures are for palette modes');
  const f = flat(p, mo, p.frames[k]), regs = regsFor(p, mo), w = p.w, h = p.h;
  const vals = mo.kind === 'ham' ? hamEncode(p, mo, f, regs).ctrl : f.px;
  const planes = mo.kind === 'ham' ? mo.hamBits! + 2 : mo.kind === 'ehb' ? 6 : Math.max(1, Math.ceil(Math.log2(Math.max(2, regs.length))));
  const rowBytes = Math.ceil(w / 16) * 2;
  const body = new Uint8Array(rowBytes * planes * h);
  for (let y = 0; y < h; y++) for (let pl = 0; pl < planes; pl++) {
    const row = (y * planes + pl) * rowBytes;
    for (let x = 0; x < w; x++) if ((vals[y * w + x] >> pl) & 1) body[row + (x >> 3)] |= 0x80 >> (x & 7);
  }
  const bytes: number[] = [];
  const u16 = (v: number) => bytes.push((v >> 8) & 255, v & 255), u32 = (v: number) => { u16(v >>> 16); u16(v & 65535); };
  const chunk = (id: string, data: number[] | Uint8Array) => { for (const c of id) bytes.push(c.charCodeAt(0)); u32(data.length); for (const b of data) bytes.push(b); if (data.length & 1) bytes.push(0); };
  const bmhd: number[] = [];
  const b16 = (v: number) => bmhd.push((v >> 8) & 255, v & 255);
  const [ax, ay] = aspectBytes(mo);
  b16(w); b16(h); b16(0); b16(0); bmhd.push(planes, p.transparent0 ? 2 : 0, 0, 0); b16(0); bmhd.push(ax, ay); b16(mo.w); b16(mo.h);
  const cmapN = mo.kind === 'ehb' ? 32 : regs.length;
  const cmap: number[] = []; for (let i = 0; i < cmapN; i++) cmap.push(...mo.m.rgb(regs[i] ?? 0));
  let camg = 0;
  if (mo.kind === 'ham') camg |= 0x800; if (mo.kind === 'ehb') camg |= 0x80; if (mo.clock > 10 && !mo.pc) camg |= 0x8000; if (mo.interlaced) camg |= 0x4;
  bytes.push(...[70, 79, 82, 77]); u32(0); for (const c of 'ILBM') bytes.push(c.charCodeAt(0));
  chunk('BMHD', bmhd); chunk('CMAP', cmap);
  if (camg) { const c: number[] = []; const v = camg; c.push((v >>> 24) & 255, (v >> 16) & 255, (v >> 8) & 255, v & 255); chunk('CAMG', c); }
  for (const c of p.cycles.slice(0, SPEC.cycling.maxRanges)) {
    // CRNG: pad, rate (16384 = 60 steps a second), flags (1 active, 2 reverse), low, high
    const rate = Math.round(c.rate * 16384 / 60), d: number[] = [0, 0, (rate >> 8) & 255, rate & 255, 0, (c.on ? 1 : 0) | (c.reverse ? 2 : 0), c.lo, c.hi];
    chunk('CRNG', d);
  }
  chunk('BODY', body);
  const len = bytes.length - 8;
  bytes[4] = (len >>> 24) & 255; bytes[5] = (len >> 16) & 255; bytes[6] = (len >> 8) & 255; bytes[7] = len & 255;
  return new Uint8Array(bytes);
}
/** BMHD pixel aspect (x, y) from the mode's pixel shape, as small whole numbers. */
function aspectBytes(mo: Mode): [number, number] {
  let best: [number, number] = [10, 11], be = Infinity;
  for (let a = 1; a <= 60; a++) for (let b = 1; b <= 60; b++) { const e = Math.abs(a / b - mo.par); if (e < be - 1e-9) { be = e; best = [a, b]; } }
  return best;
}

/** Project file (JSON, with the frames as base64). */
export function projectJson(p: Project): string {
  const b64 = (u: Uint8Array | Uint32Array | Int32Array | undefined) => {
    if (!u) return undefined;
    const bytes = new Uint8Array(u.buffer, u.byteOffset, u.byteLength); let s = '';
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(s);
  };
  return JSON.stringify({ ...p, frames: p.frames.map((f) => ({ px: b64(f.px), cells: b64(f.cells), ham: b64(f.ham),
    ...(f.flash ? { flash: b64(f.flash) } : {}), ...(f.over ? { over: f.over.map((l) => l ? b64(l) : null) } : {}) })) });
}
export function readProjectJson(text: string): Project {
  const j = JSON.parse(text);
  if (j.format !== 'molkefkic-home') throw new Error('That is not a MolkeFKIC home computer project.');
  const un = (s?: string) => { if (!s) return undefined; const b = atob(s), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; };
  j.frames = j.frames.map((f: { px: string; cells?: string; ham?: string; flash?: string; over?: (string | null)[] }): Frame => {
    const ham = un(f.ham), fr: Frame = { px: un(f.px)!, cells: un(f.cells), ham: ham ? new Uint32Array(ham.buffer, 0, ham.length / 4) : undefined };
    if (f.flash) fr.flash = un(f.flash);
    if (f.over) fr.over = f.over.map((l) => { const u = un(l ?? undefined); return u ? new Int32Array(u.buffer, 0, u.length / 4) : null; });
    return fr;
  });
  return j as Project;
}
