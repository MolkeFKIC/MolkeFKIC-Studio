// HOME COMPUTER tab: the animation side. Frames are kept direction by direction (a unit's N frames, then NE ...); a
// "column" is one frame position, the same in every direction. Named loops (tags), each frame's own hold, marked
// points and tile-map references all follow the columns when frames are added, copied, deleted or moved.
// Interface helpers only: nothing here changes how a frame looks.
import { Mode } from './machines';
import { Project, Frame, Tag, blankFrame, cloneFrame, flat, renderFrame, penAt, paint } from './picture';
import { perDir } from './export';

export const columns = (p: Project) => perDir(p);
export const holdOf = (p: Project, col: number) => Math.max(1, p.holds?.[col] ?? p.hold);
export const tagAt = (p: Project, col: number) => (p.tags ?? []).find((t) => col >= t.from && col <= t.to) ?? null;

/** One entry of a new column order: an old column to keep (`old`), or a new one made like column `like`. */
export interface Col { old?: number; like?: number; copy?: boolean }

/** Rebuild the frames in a new column order (every direction at once), keeping holds, tags, points and maps in step. */
export function reorder(p: Project, mo: Mode, order: Col[]) {
  const n = columns(p), dirs = p.make === 'unit' ? Math.max(1, p.dirs) : 1;
  const frames: Frame[] = [];
  for (let d = 0; d < dirs; d++) for (const c of order) {
    if (c.old !== undefined) frames.push(p.frames[d * n + c.old]);
    else frames.push(c.copy && c.like !== undefined ? cloneFrame(p.frames[d * n + c.like]) : blankFrame(p, mo));
  }
  const src = (c: Col) => c.old ?? c.like;
  if (p.holds) p.holds = order.map((c) => { const s = src(c); return s === undefined ? p.hold : holdOf(p, s); });
  if (p.tags) {
    p.tags = p.tags.map((t) => {
      const at = order.map((c, k) => { const s = src(c); return s !== undefined && s >= t.from && s <= t.to ? k : -1; }).filter((k) => k >= 0);
      return at.length ? { ...t, from: Math.min(...at), to: Math.max(...at) } : null;
    }).filter((t): t is Tag => !!t);
  }
  if (p.points) for (const pt of p.points) {
    const at: typeof pt.at = [];
    for (let d = 0; d < dirs; d++) for (const c of order) { const s = src(c); at.push(s === undefined ? null : clonePt(pt.at[d * n + s])); }
    pt.at = at;
  }
  if (p.make === 'tiles' && p.map) {
    // tiles: a tile's number is its column; keep the map pointing at the same pictures
    const to = new Map<number, number>(); order.forEach((c, k) => { if (c.old !== undefined) to.set(c.old, k); });
    const fix = (t: number) => t < 0 ? t : to.get(t) ?? -1;
    p.map.tiles = p.map.tiles.map(fix);
    for (const l of p.map.layers ?? []) l.tiles = l.tiles.map(fix);
  }
  p.frames = frames;
}
const clonePt = (v: { x: number; y: number; w?: number; h?: number } | null | undefined) => v ? { ...v } : null;

/** New column order after inserting a blank (or a copy of `at`) just after column `at`. */
export const insertAfter = (n: number, at: number, copy: boolean): Col[] => {
  const o: Col[] = []; for (let k = 0; k < n; k++) { o.push({ old: k }); if (k === at) o.push({ like: at, copy }); } return o;
};
export const without = (n: number, cols: Set<number>): Col[] => { const o: Col[] = []; for (let k = 0; k < n; k++) if (!cols.has(k)) o.push({ old: k }); return o; };
/** Move the chosen columns (kept in their order) so they start at position `to` (counted without them). */
export function moveTo(n: number, cols: number[], to: number): Col[] {
  const pick = new Set(cols), rest: number[] = []; for (let k = 0; k < n; k++) if (!pick.has(k)) rest.push(k);
  const at = Math.max(0, Math.min(rest.length, to)), sel = [...pick].sort((a, b) => a - b);
  return [...rest.slice(0, at), ...sel, ...rest.slice(at)].map((k) => ({ old: k }));
}
export const reversed = (n: number, cols: number[]): Col[] => {
  const sel = [...cols].sort((a, b) => a - b), rev = [...sel].reverse(), o: Col[] = [];
  for (let k = 0; k < n; k++) { const i = sel.indexOf(k); o.push({ old: i >= 0 ? rev[i] : k }); } return o;
};

/** The order a loop plays in: columns with how many fields each is held. Ping-pong comes back without repeating the
 *  ends; "once" plays through and stops on the last frame. With no tag: every column. */
export function sequence(p: Project, tag: Tag | null): { col: number; fields: number }[] {
  const n = columns(p), a = tag ? Math.max(0, tag.from) : 0, b = tag ? Math.min(n - 1, tag.to) : n - 1;
  const out: { col: number; fields: number }[] = [];
  for (let k = a; k <= b; k++) out.push({ col: k, fields: holdOf(p, k) });
  if (tag?.mode === 'pingpong') for (let k = b - 1; k > a; k--) out.push({ col: k, fields: holdOf(p, k) });
  return out;
}
/** Which column of a sequence shows at time t (seconds, 50 fields a second). */
export function colAt(seq: { col: number; fields: number }[], t: number, once = false): number {
  if (!seq.length) return 0;
  const total = seq.reduce((s, e) => s + e.fields, 0);
  let f = Math.floor(t * 50);
  if (once && f >= total) return seq[seq.length - 1].col;
  f %= total;
  for (const e of seq) { if (f < e.fields) return e.col; f -= e.fields; }
  return seq[seq.length - 1].col;
}

/** Onion skin neighbours of `col`: [column, -k or +k] for k = 1..before / 1..after, wrapping round the loop if asked. */
export function onionCols(n: number, col: number, before: number, after: number, wrap: boolean, lo = 0, hi = n - 1): [number, number][] {
  const out: [number, number][] = [], len = hi - lo + 1;
  for (let k = 1; k <= before; k++) { let c = col - k; if (c < lo) { if (!wrap) break; c = hi - ((lo - c - 1) % len); } if (c !== col) out.push([c, -k]); }
  for (let k = 1; k <= after; k++) { let c = col + k; if (c > hi) { if (!wrap) break; c = lo + ((c - hi - 1) % len); } if (c !== col) out.push([c, k]); }
  return out;
}

/** A frame mirrored left to right, layers and all. Cell machines: each cell's colours move with it (exact while the
 *  canvas is a whole number of cells wide, as sprite canvases are); otherwise it is redrawn through the colour rules. */
export function mirrored(p: Project, mo: Mode, f: Frame): Frame {
  const W = p.w, H = p.h, flipRow = <T extends { [i: number]: number; length: number }>(src: T, dst: T, w: number, h: number) => {
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) dst[y * w + x] = src[y * w + (w - 1 - x)];
  };
  const g = cloneFrame(f);
  flipRow(f.px, g.px, W, H);
  if (f.ham) flipRow(f.ham, g.ham!, W, H);
  if (f.over) g.over = f.over.map((l) => { if (!l) return null; const o = new Int32Array(l.length); flipRow(l, o, W, H); return o; });
  if (f.cells && mo.cell) {
    const cw = mo.cell[0], ch = mo.cell[1], ca = Math.ceil(W / cw), cd = Math.ceil(H / ch), own = (mo.slots ?? 0) - (mo.shared ?? 0);
    if (W % cw !== 0) { // cells don't line up when mirrored: redraw every pixel through the rules
      const h = blankFrame(p, mo); if (f.over) h.over = g.over;
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (f.px[y * W + x] !== 0) paint(p, mo, h, W - 1 - x, y, penAt(p, mo, f, x, y));
      return h;
    }
    for (let cy = 0; cy < cd; cy++) for (let cx = 0; cx < ca; cx++) for (let k = 0; k < own; k++) g.cells![(cy * ca + cx) * own + k] = f.cells[(cy * ca + (ca - 1 - cx)) * own + k];
    if (f.flash) for (let cy = 0; cy < cd; cy++) for (let cx = 0; cx < ca; cx++) g.flash![cy * ca + cx] = f.flash[cy * ca + (ca - 1 - cx)];
  }
  if (p.points) { /* points are mirrored by the caller (they live on the project) */ }
  return g;
}
/** Which direction's frames make which by mirroring (8 directions: SW from SE, W from E, NW from NE; 4: W from E). */
export function mirrorPlan(dirs: number): [number, number][] {
  if (dirs === 8) return [[3, 5], [2, 6], [1, 7]];
  if (dirs === 4) return [[1, 3]];
  return [];
}

/** Is a frame blank (nothing but colour 0 / background, nothing on its layers)? */
export function isBlank(p: Project, mo: Mode, f: Frame): boolean {
  const g = flat(p, mo, f);
  if (mo.kind === 'ham') return g.ham!.every((c) => c === (p.regs[0] ?? 0));
  return g.px.every((v) => v === 0);
}

/** A small picture of a frame for the timeline (native pixels, colour 0 see-through for sprites). */
export const thumb = (p: Project, mo: Mode, f: Frame, t = 0) => renderFrame(p, mo, flat(p, mo, f), t, p.transparent0);
