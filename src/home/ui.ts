// HOME COMPUTER tab: a period paint and animation program for the 1981-1995 home computers (Amiga, ST, C64, Spectrum,
// BBC, CPC, PC CGA/EGA/VGA). Pick a machine and a screen mode and the machine's limits are enforced as you draw: its
// colours, its resolution, its pixel shape, its cells. Screens, units (up to 8 directions) and tile sets with maps;
// layers, named loops, each frame's own timing, a timeline, a live preview, onion skin, History; a Game Kit of folders
// for a whole game's 2D art with a Unity export; colour cycling, the copper, FLASH, picture import, Blender turnarounds,
// the period TV view (through the TV Chain engine) and exports (PNG, sheets, Unity, Aseprite, IFF, PAL, EDIT).
// Interface comforts never change how a frame looks: every picture still goes through the machine's colour rules.
import { MODES, MACHINES, Mode, modeById, defaultRegisters, SPEC, master } from './machines';
import { Project, Frame, Tag, newProject, blankFrame, cloneFrame, renderFrame, penAt, rgbOfPen, cellSlots, cellOf, cellsAcross, cellsDown, flat, hasCopper, copperEvents } from './picture';
import { Ctx, dab, line, rect, ellipse, fill, spray, gradient, pickUp, stamp, text, Brush, seeded, put, get } from './draw';
import { convert, fitInto, Dither } from './convert';
import { TEMPLATES } from './templates';
import { frameImage, sheet, mapImage, mapJson, mapCsv, palFrame, ilbm, projectJson, readProjectJson, perDir, dirNames, Shape } from './export';
import { tvView, CONNECTIONS, Connection, DEFAULT_VIEW, toSignal } from './display';
import { columns, holdOf, tagAt, reorder, insertAfter, without, moveTo, reversed, sequence, colAt, onionCols, mirrored, mirrorPlan, isBlank, thumb, Col } from './anim';
import { Kit, KitFolder, PRESETS, Preset, newKit, newItem, presetFrom, progress, kitJson, readKitJson, storeKit, loadKit } from './kit';
import { unityKit } from './unity';
import { aseprite } from './aseprite';
import { SIDES, teamProject, teamOk } from './team';
import { sortTurnaround, blenderScript } from './blender';
import { MoveOpts, MOVE_DEFAULT, moveStep } from './move';
import { autoPaint, autoLabel } from './maps';
import { History, historyList } from '../ui/history';
import { layerList, LayerRow } from '../ui/layerlist';
import { zip } from '../paint/zip';
import { saveOut } from '../desktop/save';
import { addToEdit } from '../edit/inbox';
import type { Planes } from '../chain/planes';
import { tabStatus } from '../log';

/** tools the block pen works with (fills, gradients, shading, text and brushes stay per pixel) */
const BLOCK_TOOLS = new Set<string>(['dot', 'draw', 'line', 'box', 'fbox', 'circle', 'fcircle', 'spray']);
type Tool = 'dot' | 'draw' | 'line' | 'box' | 'fbox' | 'circle' | 'fcircle' | 'fill' | 'spray' | 'grad' | 'shade' | 'pick' | 'brush' | 'stamp' | 'text' | 'point';
const TOOLS: [Tool, string, string][] = [
  ['draw', 'Draw', 'Freehand, joined up (D)'], ['dot', 'Dots', 'Freehand dots, one per move (.)'], ['line', 'Line', 'Straight line: drag (V)'],
  ['box', 'Box', 'Box outline: drag (B)'], ['fbox', 'Box ■', 'Filled box: drag (Shift+B)'], ['circle', 'Circle', 'Circle or ellipse: drag (C)'],
  ['fcircle', 'Circle ●', 'Filled circle: drag (Shift+C)'], ['fill', 'Fill', 'Flood fill the touching area of one colour (F)'], ['spray', 'Airbrush', 'Spray dots while held (A)'],
  ['grad', 'Gradient', 'Gradient fill of a box, dithered, from the pen to the background pen through the colours between (G)'],
  ['shade', 'Shade', 'Shading pen: each pixel you pass over steps one colour along the ramp (left button towards the pen, right towards the background pen; machines with fixed colours: lighter and darker) (H)'],
  ['pick', 'Pick', 'Pick a colour off the picture as the pen (right click: background pen) (,)'],
  ['brush', 'Brush', 'Pick up part of the picture as a brush: drag round it. Then click to stamp it. Background pen = see-through (Shift+drag flips) (K)'],
  ['text', 'Text', 'Click to place the text typed in the Text box (T)'],
];
interface View { mode: 'pixels' | 'tv' | 'map'; zoom: number; panX: number; panY: number; grid: boolean; cells: boolean; onion: boolean }
interface Ui { tool: Tool; size: number; block: number; round: boolean; mirrorX: boolean; mirrorY: boolean; fg: number; bg: number; sel: number; text: string; textScale: number; textShadow: boolean;
  dither: Dither; strength: number; newPalette: boolean; cover: boolean; shape: Shape; conn: Connection; scanGap: number; snrDb: number; dir: number; cyclePreview: boolean; mapTile: number;
  pixelPerfect: boolean; onionBefore: number; onionAfter: number; onionTint: boolean; onionWrap: boolean; layer: number; previewZoom: number; previewOn: boolean;
  point: number; side: string; animAdvance: boolean; animFrames: number; move: MoveOpts; flashPen: boolean; mapTool: 'place' | 'flipx' | 'flipy' | 'turn' | 'auto'; mapLayer: number; autoFirst: number;
  turnStart: number; copperFrom: number; copperTo: number; copperStep: number; walkOn: string; teamSides: string[]; previewLoop: number }
const STORE = 'fkic.home', UI_STORE = 'fkic.home.ui';
interface Snap { label: string; frames: Frame[]; regs: number[]; map?: string; meta: string; cur: number }
const META: (keyof Project)[] = ['w', 'h', 'make', 'dirs', 'hold', 'holds', 'tags', 'layers', 'base', 'points', 'team', 'copper', 'inkFlash', 'speedInk', 'cycles', 'border', 'cgaPalette', 'cgaComposite', 'transparent0', 'pivot'];

export function startHome(root: HTMLElement, opts: { status?: (s: string) => void; toChain?: (title: string, rgb: Planes) => void } = {}) {
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}, ...kids: (Node | string)[]) => {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
      if (k === 'class') n.className = String(v);
      else if (k.startsWith('on')) n.addEventListener(k.slice(2), v as EventListener);
      else if (k in n) (n as unknown as Record<string, unknown>)[k] = v;
      else n.setAttribute(k, String(v));
    }
    n.append(...kids);
    return n;
  };

  // ---------- state ----------
  let p!: Project, mo!: Mode;
  const ui: Ui = { tool: 'draw', size: 1, block: 1, round: true, mirrorX: false, mirrorY: false, fg: 1, bg: 0, sel: 1, text: 'HELLO', textScale: 1, textShadow: false,
    dither: 'ordered', strength: 1, newPalette: true, cover: true, shape: { seen: true, zoom: 1 }, conn: 'rf', scanGap: DEFAULT_VIEW.scanGap, snrDb: DEFAULT_VIEW.snrDb,
    dir: 0, cyclePreview: true, mapTile: 0, pixelPerfect: true, onionBefore: 1, onionAfter: 0, onionTint: true, onionWrap: true, layer: 0, previewZoom: 3, previewOn: true,
    point: 0, side: 'As drawn', animAdvance: true, animFrames: 4, move: { ...MOVE_DEFAULT }, flashPen: false, mapTool: 'place', mapLayer: 0, autoFirst: 0,
    turnStart: 0, copperFrom: 0, copperTo: 255, copperStep: 4, walkOn: '', teamSides: [], previewLoop: -1 };
  try { Object.assign(ui, JSON.parse(localStorage.getItem(UI_STORE) || '{}')); } catch { /* */ }
  ui.move = { ...MOVE_DEFAULT, ...ui.move };
  const view: View = { mode: 'pixels', zoom: 1, panX: 0, panY: 0, grid: true, cells: true, onion: false };
  let cur = 0;                          // current frame (index into p.frames)
  let brush: Brush | null = null, animBrush: Brush[] | null = null, abCel = 0, brushAt = { x: 0, y: 0, x1: 0, y1: 0 };
  let playing = false, playT0 = 0, cycleT = 0;
  let kit: Kit | null = null, kitAt: { f: number; i: number } | null = null;
  let picked = new Set<number>(), anchor = 0;       // chosen columns in the timeline
  let clip: { frames: Frame[][]; holds: number[] } | null = null;
  try { const j = localStorage.getItem(STORE); if (j) { p = readProjectJson(j); mo = modeById(p.modeId); } } catch { /* */ }
  if (!p) { const t = TEMPLATES[0].make(); p = t; mo = modeById(p.modeId); }
  const saveUi = () => { try { localStorage.setItem(UI_STORE, JSON.stringify(ui)); } catch { /* */ } };
  let saveTimer = 0, kitTimer = 0;
  const persist = () => {
    clearTimeout(saveTimer);
    saveTimer = window.setTimeout(() => { try { localStorage.setItem(STORE, projectJson(p)); } catch { status('Too big to keep in the app between sessions: use SAVE PROJECT.', true); } }, 600);
    if (kit && kitAt) { kit.folders[kitAt.f].items[kitAt.i].project = p; kit.regs = p.regs.slice(); clearTimeout(kitTimer); kitTimer = window.setTimeout(() => { storeKit(kit).catch(() => status('Could not keep the kit in app storage: use SAVE KIT.', true)); }, 1200); }
  };

  // ---------- History (shared with PAINT: src/ui/history.ts) ----------
  let owned = new WeakSet<Frame>();
  const metaJson = () => JSON.stringify(Object.fromEntries(META.map((k) => [k, p[k]])));
  const hist = new History<Snap>({
    take: (label) => ({ label, frames: p.frames.slice(), regs: p.regs.slice(), map: p.map ? JSON.stringify(p.map) : undefined, meta: metaJson(), cur }),
    put: (s) => {
      p.frames = s.frames.slice(); p.regs = s.regs.slice(); p.map = s.map ? JSON.parse(s.map) : undefined;
      const m = JSON.parse(s.meta); for (const k of META) (p as unknown as Record<string, unknown>)[k] = m[k] ?? undefined;
      cur = Math.min(s.cur, p.frames.length - 1); owned = new WeakSet();
    },
    depth: () => 100, say: (m) => status(m),
  });
  /** Remember the work before a change (one History step). */
  function step(label: string) { hist.push(label); owned = new WeakSet(); }
  function stepOnce(label: string) { const n = hist.undo.length; hist.once(label); if (hist.undo.length !== n || !hist.undo.length) owned = new WeakSet(); }
  /** The frame at k, safe to change (a fresh copy after each History step, so steps never share changed pixels). */
  function own(k: number): Frame { if (!owned.has(p.frames[k])) { p.frames[k] = cloneFrame(p.frames[k]); owned.add(p.frames[k]); } return p.frames[k]; }
  function undoNow() { if (hist.back()) after(); }
  function redoNow() { if (hist.forward()) after(); }
  function after() { if (cur >= p.frames.length) cur = p.frames.length - 1; if (ui.layer > (p.layers?.length ?? 0)) ui.layer = 0; picked.clear(); changed(true); }

  // ---------- the screen ----------
  const canvas = el('canvas', { width: 1536, height: 1152, tabIndex: 0, 'aria-label': 'Home computer screen: draw with the mouse or pen' }) as HTMLCanvasElement;
  const g = canvas.getContext('2d')!;
  const monitor = el('div', { class: 'monitor home-monitor' }, canvas);
  const palStrip = el('div', { class: 'home-palette' });
  const frameStrip = el('div', { class: 'home-frames' });
  const statusEl = el('div', { class: 'panel-display' }, 'READY');
  const hint = el('div', { class: 'hint' }, 'Left button = pen, right button = background pen. Wheel zooms, middle button or Space + drag moves. Ctrl+Z undo, Ctrl+Y redo. Keys: D draw, V line, B box, C circle, F fill, A airbrush, G gradient, H shade, K brush, T text, O points, [ ] pen size, ← → frames, ↑ ↓ directions, P play.');
  const side = el('main', { class: 'monitor-side', 'data-title': 'Screen' }, monitor, palStrip, frameStrip, statusEl, hint);
  const consoleEl = el('aside', { class: 'console', 'data-title': 'Home computer' });
  root.append(side, consoleEl);
  function status(s: string, warn = false) { tabStatus(statusEl, 'HOME COMPUTER', s, warn); opts.status?.(s); }

  // picture -> canvas transform (true pixel shape, fitted, then zoom and pan)
  const geom = () => {
    const cw = canvas.width, ch = canvas.height;
    const W = view.mode === 'map' && p.map ? p.w * p.map.w : p.w, H = view.mode === 'map' && p.map ? p.h * p.map.h : p.h;
    const par = mo.par, fit = Math.min(cw / (W * par), ch / H) * 0.96;
    const s = fit * view.zoom, sx = s * par, sy = s;
    return { x0: (cw - W * sx) / 2 + view.panX, y0: (ch - H * sy) / 2 + view.panY, sx, sy, W, H };
  };
  const toPic = (e: PointerEvent | MouseEvent) => {
    const r = canvas.getBoundingClientRect(), gm = geom();
    const cx = (e.clientX - r.left) / r.width * canvas.width, cy = (e.clientY - r.top) / r.height * canvas.height;
    return { x: Math.floor((cx - gm.x0) / gm.sx), y: Math.floor((cy - gm.y0) / gm.sy) };
  };
  let tvImage: ImageBitmap | null = null, tvJob = 0, tvTimer = 0, tvBusy = false;
  const off = document.createElement('canvas');
  let refImg: HTMLImageElement | null = null, refSrc = '';
  /** the project as it is shown: in a team's colours when one is picked */
  const shown = (): Project => ui.side !== 'As drawn' && p.team && teamOk(mo) ? teamProject(p, mo, SIDES.find((s) => s.name === ui.side) ?? SIDES[0]) : p;
  function draw() {
    const gm = geom(), P = shown();
    g.fillStyle = '#000'; g.fillRect(0, 0, canvas.width, canvas.height);
    if (view.mode === 'tv') {
      if (tvImage) { const s = Math.min(canvas.width / 768, canvas.height / 576); g.imageSmoothingEnabled = true; g.drawImage(tvImage, (canvas.width - 768 * s) / 2, (canvas.height - 576 * s) / 2, 768 * s, 576 * s); }
      return;
    }
    const t = cycleNow();
    if (p.make === 'screen' && view.mode === 'pixels') { const b = mo.pc ? [0, 0, 0] : borderColour(); g.fillStyle = `rgb(${b[0]},${b[1]},${b[2]})`; g.fillRect(gm.x0 - 14 * gm.sx, gm.y0 - 14 * gm.sy, (gm.W + 28) * gm.sx, (gm.H + 28) * gm.sy); }
    else { // a chequer shows see-through
      g.fillStyle = '#333'; g.fillRect(gm.x0, gm.y0, gm.W * gm.sx, gm.H * gm.sy);
      g.fillStyle = '#444'; const q = Math.max(4, gm.sy * 4);
      for (let y = 0; y < gm.H * gm.sy; y += q) for (let x = ((y / q) & 1) * q; x < gm.W * gm.sx; x += 2 * q) g.fillRect(gm.x0 + x, gm.y0 + y, Math.min(q, gm.W * gm.sx - x), Math.min(q, gm.H * gm.sy - y));
    }
    g.imageSmoothingEnabled = false;
    if (view.mode === 'map' && p.map) { drawMap(g, gm, t); return; }
    const refOn = p.ref?.visible && refImg?.complete;
    if (refOn && !p.ref!.above) { g.globalAlpha = p.ref!.opacity; g.imageSmoothingEnabled = true; g.drawImage(refImg!, gm.x0, gm.y0, p.w * gm.sx, p.h * gm.sy); g.imageSmoothingEnabled = false; g.globalAlpha = 1; }
    // onion skin: frames before in red, after in green, fainter further away
    if (view.onion) {
      const n = columns(p), col = cur % n, base = cur - col, tg = tagAt(p, col);
      const lo = p.make === 'tiles' ? 0 : tg ? tg.from : 0, hi = p.make === 'tiles' ? n - 1 : tg ? tg.to : n - 1;
      for (const [c, k] of onionCols(n, col, ui.onionBefore, ui.onionAfter, ui.onionWrap, lo, hi)) {
        const img = renderFrame(P, mo, flat(P, mo, p.frames[base + c]), t, true);
        if (ui.onionTint) { const tint = k < 0 ? [255, 60, 60] : [60, 220, 90]; for (let i = 0; i < img.data.length; i += 4) { img.data[i] = (img.data[i] + tint[0]) >> 1; img.data[i + 1] = (img.data[i + 1] + tint[1]) >> 1; img.data[i + 2] = (img.data[i + 2] + tint[2]) >> 1; } }
        g.globalAlpha = 0.45 / Math.abs(k); g.drawImage(bitmapOf(img), gm.x0, gm.y0, p.w * gm.sx, p.h * gm.sy);
      }
      g.globalAlpha = 1;
    }
    g.drawImage(bitmapOf(renderFrame(P, mo, flat(P, mo, p.frames[cur]), t, p.transparent0 || (view.onion && p.make !== 'screen'))), gm.x0, gm.y0, p.w * gm.sx, p.h * gm.sy);
    if (refOn && p.ref!.above) { g.globalAlpha = p.ref!.opacity; g.imageSmoothingEnabled = true; g.drawImage(refImg!, gm.x0, gm.y0, p.w * gm.sx, p.h * gm.sy); g.imageSmoothingEnabled = false; g.globalAlpha = 1; }
    // brush preview
    const br = curBrush();
    if (ui.tool === 'stamp' && br && hover) {
      g.globalAlpha = 0.7;
      const img = new ImageData(br.w, br.h);
      for (let i = 0; i < br.pens.length; i++) { const v = br.pens[i]; if (v < 0) continue; const c = penRgb(v); img.data.set([c[0], c[1], c[2], 255], i * 4); }
      g.drawImage(bitmapOf(img), gm.x0 + (hover.x - Math.floor(br.w / 2)) * gm.sx, gm.y0 + (hover.y - Math.floor(br.h / 2)) * gm.sy, br.w * gm.sx, br.h * gm.sy);
      g.globalAlpha = 1;
    }
    if (view.grid && gm.sy >= 10) { g.strokeStyle = 'rgba(128,128,128,0.35)'; g.lineWidth = 1; g.beginPath(); for (let x = 0; x <= p.w; x++) { g.moveTo(gm.x0 + x * gm.sx, gm.y0); g.lineTo(gm.x0 + x * gm.sx, gm.y0 + p.h * gm.sy); } for (let y = 0; y <= p.h; y++) { g.moveTo(gm.x0, gm.y0 + y * gm.sy); g.lineTo(gm.x0 + p.w * gm.sx, gm.y0 + y * gm.sy); } g.stroke(); }
    const bk = ui.block;
    if (view.grid && bk > 1 && BLOCK_TOOLS.has(ui.tool) && gm.sy * bk >= 6) {
      // the block grid: where each block-pen square starts
      g.strokeStyle = 'rgba(0,255,17,0.5)'; g.lineWidth = 1; g.beginPath();
      for (let x = 0; x <= p.w; x += bk) { g.moveTo(gm.x0 + x * gm.sx + 0.5, gm.y0); g.lineTo(gm.x0 + x * gm.sx + 0.5, gm.y0 + p.h * gm.sy); }
      for (let y = 0; y <= p.h; y += bk) { g.moveTo(gm.x0, gm.y0 + y * gm.sy + 0.5); g.lineTo(gm.x0 + p.w * gm.sx, gm.y0 + y * gm.sy + 0.5); }
      g.stroke();
      if (hover && hover.x >= 0 && hover.y >= 0 && hover.x < p.w && hover.y < p.h) { g.strokeStyle = '#fff'; g.strokeRect(gm.x0 + (hover.x - hover.x % bk) * gm.sx + 0.5, gm.y0 + (hover.y - hover.y % bk) * gm.sy + 0.5, bk * gm.sx - 1, bk * gm.sy - 1); }
    }
    if (view.cells && mo.cell && p.w > mo.cell[0]) {
      g.strokeStyle = 'rgba(255,230,0,0.45)'; g.lineWidth = 1; g.beginPath();
      for (let x = 0; x <= p.w; x += mo.cell[0]) { g.moveTo(gm.x0 + x * gm.sx, gm.y0); g.lineTo(gm.x0 + x * gm.sx, gm.y0 + p.h * gm.sy); }
      for (let y = 0; y <= p.h; y += mo.cell[1]) { g.moveTo(gm.x0, gm.y0 + y * gm.sy); g.lineTo(gm.x0 + p.w * gm.sx, gm.y0 + y * gm.sy); }
      g.stroke();
    }
    // marked points on this frame
    (p.points ?? []).forEach((q, k) => {
      const v = q.at[cur]; if (!v) return;
      g.strokeStyle = k === ui.point ? '#ff0' : '#0ff'; g.lineWidth = 2; g.fillStyle = g.strokeStyle;
      if (q.box) g.strokeRect(gm.x0 + v.x * gm.sx, gm.y0 + v.y * gm.sy, (v.w ?? 1) * gm.sx, (v.h ?? 1) * gm.sy);
      else { const cx = gm.x0 + (v.x + 0.5) * gm.sx, cy = gm.y0 + (v.y + 0.5) * gm.sy, r = Math.max(5, gm.sy); g.beginPath(); g.moveTo(cx - r, cy); g.lineTo(cx + r, cy); g.moveTo(cx, cy - r); g.lineTo(cx, cy + r); g.stroke(); }
      g.font = '12px sans-serif'; g.fillText(q.name, gm.x0 + v.x * gm.sx + 4, gm.y0 + v.y * gm.sy - 4);
    });
    // copper: where the changes are
    if (hasCopper(mo) && p.copper?.length && p.make === 'screen') {
      g.fillStyle = 'rgba(255,0,255,0.8)';
      for (const y of copperEvents(p, mo).keys()) g.fillRect(gm.x0 - 10, gm.y0 + y * gm.sy, 6, Math.max(1, gm.sy));
    }
    if (drag && (ui.tool === 'brush' || (ui.tool === 'point' && p.points?.[ui.point]?.box))) { g.strokeStyle = '#ff0'; g.setLineDash([4, 4]); const a = drag.start, b = drag.last; g.strokeRect(gm.x0 + Math.min(a.x, b.x) * gm.sx, gm.y0 + Math.min(a.y, b.y) * gm.sy, (Math.abs(b.x - a.x) + 1) * gm.sx, (Math.abs(b.y - a.y) + 1) * gm.sy); g.setLineDash([]); }
  }
  function drawMap(gx: CanvasRenderingContext2D, gm: ReturnType<typeof geom>, t: number) {
    const m = p.map!, tiles = p.frames.map((f) => bitmapOf(renderFrame(shown(), mo, flat(p, mo, f), t, p.transparent0)));
    const layers = [{ tiles: m.tiles, flags: m.flags ?? [] }, ...(m.layers ?? [])];
    const tw = p.w * gm.sx, th = p.h * gm.sy;
    layers.forEach((L) => {
      for (let j = 0; j < m.h; j++) for (let i = 0; i < m.w; i++) {
        const k = L.tiles[j * m.w + i]; if (k < 0 || !tiles[k]) continue;
        const fl = L.flags[j * m.w + i] ?? 0, x = gm.x0 + i * tw, y = gm.y0 + j * th;
        if (!fl) { gx.drawImage(tiles[k], x, y, tw, th); continue; }
        gx.save(); gx.translate(x + tw / 2, y + th / 2);
        if (fl & 4) gx.rotate(Math.PI / 2);
        gx.scale(fl & 1 ? -1 : 1, fl & 2 ? -1 : 1);
        gx.drawImage(tiles[k], -tw / 2, -th / 2, tw, th); gx.restore();
      }
    });
    if (view.grid) { gx.strokeStyle = 'rgba(255,255,255,0.25)'; gx.lineWidth = 1; gx.beginPath(); for (let i = 0; i <= m.w; i++) { const x = gm.x0 + i * tw; gx.moveTo(x, gm.y0); gx.lineTo(x, gm.y0 + gm.H * gm.sy); } for (let j = 0; j <= m.h; j++) { const y = gm.y0 + j * th; gx.moveTo(gm.x0, y); gx.lineTo(gm.x0 + gm.W * gm.sx, y); } gx.stroke(); }
  }
  function bitmapOf(img: ImageData) { off.width = img.width; off.height = img.height; off.getContext('2d')!.putImageData(img, 0, 0); const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; c.getContext('2d')!.drawImage(off, 0, 0); return c; }
  function borderColour() { return mo.kind === 'zx' || mo.kind === 'cells' ? mo.m.rgb(p.border) : rgbOfPen(p, mo, 0); }
  const cycleNow = () => (ui.cyclePreview || playing) ? cycleT : 0;
  function penRgb(pen: number): [number, number, number] {
    if (mo.kind === 'ham' || mo.kind === 'cells' || mo.kind === 'zx') return mo.m.rgb(pen);
    return rgbOfPen(p, mo, pen);
  }
  const curBrush = () => animBrush ? animBrush[abCel % animBrush.length] : brush;
  function loadRef() { const src = p.ref?.src ?? ''; if (src === refSrc) return; refSrc = src; refImg = null; if (!src) return; const im = new Image(); im.onload = () => { refImg = im; draw(); }; im.src = src; }

  // ---------- TV view ----------
  function requestTv() {
    if (view.mode !== 'tv') return;
    clearTimeout(tvTimer);
    tvTimer = window.setTimeout(async () => {
      if (tvBusy) { requestTv(); return; }
      tvBusy = true; const job = ++tvJob; status('TV VIEW · RUNNING THE PICTURE THROUGH THE CHAIN…');
      try {
        const t0 = performance.now();
        const r = await tvView(palFrame(shown(), mo, cur, cycleNow()), { connection: ui.conn, scanGap: ui.scanGap, snrDb: ui.snrDb, frame: cur }, !!mo.pc, mo.lineRepeat);
        if (job === tvJob) { tvImage = await createImageBitmap(r.image); draw(); status(`TV VIEW · ${(mo.pc ? 'PC MONITOR' : CONNECTIONS.find((c) => c[0] === ui.conn)![1]).toUpperCase()} · ${((performance.now() - t0) / 1000).toFixed(1)} S · ${r.stages.filter((s) => !/not used|off/.test(s)).length} STAGES`); }
      } catch (e) { status(`TV view failed: ${(e as Error).message}`, true); }
      tvBusy = false;
    }, 250);
  }

  // ---------- editing ----------
  const layerOn = () => ui.layer > 0 && ui.layer <= (p.layers?.length ?? 0);
  const ctx = (): Ctx => {
    const f = own(cur);
    const c: Ctx = { p, mo, f, size: ui.size, round: ui.round, mirrorX: ui.mirrorX, mirrorY: ui.mirrorY, block: BLOCK_TOOLS.has(ui.tool) ? ui.block : 1 };
    if (layerOn()) {
      const k = ui.layer - 1; f.over ??= (p.layers ?? []).map(() => null);
      f.over[k] ??= new Int32Array(p.w * p.h).fill(-1);
      c.layer = f.over[k]!; c.lockAlpha = p.layers![k].lockAlpha;
    } else c.lockAlpha = !!p.base?.lockAlpha;
    if (mo.kind === 'zx' && !c.layer) c.touch = (x, y) => { if (!f.flash && !ui.flashPen) return; f.flash ??= new Uint8Array(cellsAcross(p, mo) * cellsDown(p, mo)); f.flash[cellOf(p, mo, x, y)] = ui.flashPen ? 1 : 0; };
    return c;
  };
  function changed(all = false) { draw(); persist(); requestTv(); refreshStrip(); historyFill?.(); if (all) { refreshPalette(); refreshConsole(); } }
  const isCellMode = () => mo.kind === 'cells' || mo.kind === 'zx';
  const pens = (): number => mo.kind === 'cells' || mo.kind === 'zx' ? mo.m.size : mo.kind === 'ham' ? mo.m.size : mo.pens;
  const shapeTool = (t: Tool) => t === 'line' || t === 'box' || t === 'fbox' || t === 'circle' || t === 'fcircle' || t === 'grad' || t === 'brush';
  const toolWords: Partial<Record<Tool, string>> = { draw: 'Drew', dot: 'Dotted', line: 'Line', box: 'Box', fbox: 'Filled box', circle: 'Circle', fcircle: 'Filled circle', fill: 'Filled', spray: 'Airbrushed', grad: 'Gradient', shade: 'Shaded', stamp: 'Stamped the brush', text: 'Text', point: 'Marked a point' };

  let drag: { start: { x: number; y: number }; last: { x: number; y: number }; bgBtn: boolean; snap: Frame; shift: boolean; pp: { x: number; y: number }[]; shaded?: Set<number> } | null = null;
  let hover: { x: number; y: number } | null = null, panning: { x: number; y: number; px: number; py: number } | null = null, space = false, sprayTimer = 0;
  const rnd = seeded(1234);
  function applyShape(a: { x: number; y: number }, b: { x: number; y: number }, bgBtn: boolean) {
    const c = ctx(), pen = bgBtn ? ui.bg : ui.fg, bgFlag = bgBtn && (isCellMode() || !!c.layer);
    switch (ui.tool) {
      case 'line': line(c, a.x, a.y, b.x, b.y, pen, bgFlag); break;
      case 'box': case 'fbox': rect(c, a.x, a.y, b.x, b.y, pen, ui.tool === 'fbox', bgFlag); break;
      case 'circle': case 'fcircle': ellipse(c, a.x, a.y, b.x, b.y, pen, ui.tool === 'fcircle', bgFlag); break;
      case 'grad': gradient(c, a.x, a.y, b.x, b.y, gradientPens(), false); break;
    }
  }
  /** pens from the pen to the background pen (register modes: the registers between; others: just the two) */
  function gradientPens(): number[] {
    if (mo.kind === 'registers' || mo.kind === 'ehb' || mo.kind === 'cga') { const a = ui.fg, b = ui.bg, out: number[] = []; for (let k = a; a <= b ? k <= b : k >= b; k += a <= b ? 1 : -1) out.push(k); return out; }
    if (mo.kind === 'ham') { const a = mo.m.rgb(ui.fg), b = mo.m.rgb(ui.bg); return Array.from({ length: 16 }, (_, k) => { const t = k / 15; return mo.m.nearest(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t); }); }
    return [ui.fg, ui.bg];
  }
  /** Shading: the next colour along the ramp. Register modes: the registers from the background pen to the pen.
   *  Fixed-colour machines: the machine's colours in order of brightness. HAM: one step on every gun. */
  function shadeOf(v: number, towardPen: boolean): number {
    if (v < 0) return v;
    if (mo.kind === 'registers' || mo.kind === 'ehb' || mo.kind === 'cga') {
      const a = Math.min(ui.fg, ui.bg), b = Math.max(ui.fg, ui.bg); if (v < a || v > b) return v;
      const up = ui.fg >= ui.bg ? towardPen : !towardPen; return Math.max(a, Math.min(b, v + (up ? 1 : -1)));
    }
    if (mo.kind === 'ham') { const bits = mo.m.bits, max = (1 << bits) - 1, d = towardPen ? 1 : -1; let o = 0; for (let k = 0; k < 3; k++) { const sh = (2 - k) * bits; o |= Math.max(0, Math.min(max, ((v >> sh) & max) + d)) << sh; } return o; }
    const order = Array.from({ length: mo.m.size }, (_, k) => k).sort((x, y) => lum(x) - lum(y) || x - y);
    const i = order.indexOf(v); return order[Math.max(0, Math.min(order.length - 1, i + (towardPen ? 1 : -1)))];
  }
  const lum = (k: number) => { const c = mo.m.rgb(k); return 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]; };
  function shadeAt(c: Ctx, x: number, y: number, towardPen: boolean) {
    if (!drag || x < 0 || y < 0 || x >= p.w || y >= p.h) return;
    const pts = [[x, y]]; if (ui.mirrorX) pts.push([p.w - 1 - x, y]); if (ui.mirrorY) pts.push([x, p.h - 1 - y]);
    for (const [px, py] of pts) {
      const i = py * p.w + px; drag.shaded ??= new Set(); if (drag.shaded.has(i)) continue; drag.shaded.add(i);
      const v = get(c, px, py), nv = shadeOf(v, towardPen); if (nv !== v) put(c, px, py, nv);
    }
  }
  /** Pixel-perfect pen: a freehand line one pixel wide never keeps the little L-shaped corners. */
  function ppPoint(c: Ctx, pt: { x: number; y: number }, pen: number, bgFlag: boolean) {
    const q = drag!.pp;
    const last = q[q.length - 1]; if (last && last.x === pt.x && last.y === pt.y) return;
    q.push(pt);
    if (q.length === 3) {
      const [a, b, cc] = q;
      const corner = Math.abs(cc.x - a.x) === 1 && Math.abs(cc.y - a.y) === 1 && (b.x === a.x || b.y === a.y) && (b.x === cc.x || b.y === cc.y);
      if (corner) q.splice(1, 1); else { dab(c, a.x, a.y, pen, bgFlag); q.shift(); }
    }
  }
  const ppFlush = (c: Ctx, pen: number, bgFlag: boolean) => { if (drag) { for (const pt of drag.pp) dab(c, pt.x, pt.y, pen, bgFlag); drag.pp = []; } };

  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  canvas.addEventListener('pointerdown', (e) => {
    canvas.focus(); canvas.setPointerCapture(e.pointerId);
    if (e.button === 1 || space) { panning = { x: e.clientX, y: e.clientY, px: view.panX, py: view.panY }; return; }
    if (view.mode === 'tv') { status('This is the TV VIEW. Press PIXELS (in Display) to draw.', true); return; }
    const pt = toPic(e), bgBtn = e.button === 2;
    if (view.mode === 'map') { step('Built the map'); mapPaint(pt, bgBtn); drag = { start: pt, last: pt, bgBtn, snap: p.frames[cur], shift: e.shiftKey, pp: [] }; return; }
    if (playing) stopPlay();
    if (ui.tool === 'pick') { if (inPic(pt)) { const v = penAt(p, mo, flat(p, mo, p.frames[cur]), pt.x, pt.y); if (bgBtn) ui.bg = v; else ui.fg = v; ui.sel = v; refreshPalette(); refreshConsole(); } return; }
    if (ui.tool === 'point') { pointDown(pt, bgBtn); return; }
    step(ui.tool === 'brush' ? 'Picked up a brush' : `${toolWords[ui.tool] ?? 'Drew'}${layerOn() ? ' on ' + p.layers![ui.layer - 1].name : ''}`);
    const c = ctx(), pen = bgBtn ? ui.bg : ui.fg, bgFlag = bgBtn && (isCellMode() || !!c.layer);
    drag = { start: pt, last: pt, bgBtn, snap: cloneFrame(p.frames[cur]), shift: e.shiftKey, pp: [] };
    if (ui.tool === 'draw') { if (ui.pixelPerfect && ui.size === 1) ppPoint(c, pt, pen, bgFlag); else dab(c, pt.x, pt.y, pen, bgFlag); }
    else if (ui.tool === 'dot') dab(c, pt.x, pt.y, pen, bgFlag);
    else if (ui.tool === 'shade') shadeAt(c, pt.x, pt.y, !bgBtn);
    else if (ui.tool === 'fill') { fill(c, pt.x, pt.y, pen, bgFlag); drag = null; changed(); return; }
    else if (ui.tool === 'spray') { spray(c, pt.x, pt.y, pen, rnd, bgFlag); clearInterval(sprayTimer); sprayTimer = window.setInterval(() => { if (drag) { spray(ctx(), drag.last.x, drag.last.y, pen, rnd, bgFlag); draw(); } }, 30); }
    else if (ui.tool === 'stamp' && curBrush()) { stamp(c, curBrush()!, pt.x, pt.y, e.shiftKey); if (animBrush) { drag = null; abCel++; if (ui.animAdvance) goFrame(nextInLoop()); changed(); return; } }
    else if (ui.tool === 'text') { text(c, ui.text, pt.x, pt.y, pen, ui.textScale, ui.textShadow ? ui.bg : null); drag = null; changed(); return; }
    draw();
  });
  canvas.addEventListener('pointermove', (e) => {
    if (panning) { const r = canvas.getBoundingClientRect(); view.panX = panning.px + (e.clientX - panning.x) * canvas.width / r.width; view.panY = panning.py + (e.clientY - panning.y) * canvas.height / r.height; draw(); return; }
    const pt = toPic(e); hover = pt;
    if (view.mode === 'pixels' && inPic(pt)) status(`X ${pt.x} · Y ${pt.y} · ${describe(pt)}`);
    if (!drag) { if (ui.tool === 'stamp' || (ui.block > 1 && BLOCK_TOOLS.has(ui.tool))) draw(); return; }
    if (view.mode === 'map') { mapPaint(pt, drag.bgBtn); drag.last = pt; return; }
    if (ui.tool === 'point') { drag.last = pt; if (!p.points?.[ui.point]?.box) pointSet(pt); draw(); return; }
    const c = ctx(), pen = drag.bgBtn ? ui.bg : ui.fg, bgFlag = drag.bgBtn && (isCellMode() || !!c.layer);
    if (ui.tool === 'draw') {
      if (ui.pixelPerfect && ui.size === 1) { const from = drag.last; for (const [x, y] of lineTo(from, pt)) ppPoint(c, { x, y }, pen, bgFlag); }
      else line(c, drag.last.x, drag.last.y, pt.x, pt.y, pen, bgFlag);
    }
    else if (ui.tool === 'dot') dab(c, pt.x, pt.y, pen, bgFlag);
    else if (ui.tool === 'shade') { for (const [x, y] of lineTo(drag.last, pt)) shadeAt(c, x, y, !drag.bgBtn); }
    else if (ui.tool === 'stamp' && curBrush()) { if (pt.x !== drag.last.x || pt.y !== drag.last.y) stamp(c, curBrush()!, pt.x, pt.y, drag.shift); }
    else if (shapeTool(ui.tool)) { p.frames[cur] = cloneFrame(drag.snap); owned.add(p.frames[cur]); if (ui.tool !== 'brush') applyShape(drag.start, pt, drag.bgBtn); }
    drag.last = pt; draw();
  });
  function lineTo(a: { x: number; y: number }, b: { x: number; y: number }): [number, number][] {
    const out: [number, number][] = []; let x0 = a.x, y0 = a.y; const dx = Math.abs(b.x - x0), dy = -Math.abs(b.y - y0), sx = x0 < b.x ? 1 : -1, sy = y0 < b.y ? 1 : -1; let err = dx + dy;
    for (;;) { out.push([x0, y0]); if (x0 === b.x && y0 === b.y) break; const e2 = 2 * err; if (e2 >= dy) { err += dy; x0 += sx; } if (e2 <= dx) { err += dx; y0 += sy; } }
    return out.slice(1);
  }
  const up = () => {
    clearInterval(sprayTimer);
    if (panning) { panning = null; return; }
    if (!drag) return;
    if (ui.tool === 'draw' && drag.pp.length) { const c = ctx(); ppFlush(c, drag.bgBtn ? ui.bg : ui.fg, drag.bgBtn && (isCellMode() || !!c.layer)); }
    if (ui.tool === 'point') { if (p.points?.[ui.point]?.box) pointBox(drag.start, drag.last); drag = null; changed(); refreshConsole(); return; }
    if (ui.tool === 'brush' && view.mode === 'pixels') {
      p.frames[cur] = drag.snap; hist.drop();
      const fc: Ctx = { ...ctx(), f: flat(p, mo, p.frames[cur]), layer: undefined };
      brush = pickUp(fc, drag.start.x, drag.start.y, drag.last.x, drag.last.y, ui.bg);
      brushAt = { x: Math.min(drag.start.x, drag.last.x), y: Math.min(drag.start.y, drag.last.y), x1: Math.max(drag.start.x, drag.last.x), y1: Math.max(drag.start.y, drag.last.y) };
      animBrush = null; abCel = 0;
      if (drag.shift) brush = { ...brush, pens: flipBrush(brush) };
      ui.tool = 'stamp'; status(`BRUSH PICKED UP · ${brush.w} x ${brush.h} · CLICK TO STAMP, SHIFT FLIPS · BACKGROUND PEN IS SEE-THROUGH`); refreshConsole();
    }
    drag = null; changed();
  };
  canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up);
  canvas.addEventListener('pointerleave', () => { hover = null; if (ui.tool === 'stamp') draw(); });
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    const r = canvas.getBoundingClientRect(), mx = (e.clientX - r.left) / r.width * canvas.width, my = (e.clientY - r.top) / r.height * canvas.height;
    const before = geom(), z = Math.max(1, Math.min(32, view.zoom * (e.deltaY < 0 ? 1.25 : 0.8)));
    const px = (mx - before.x0) / before.sx, py = (my - before.y0) / before.sy;
    view.zoom = z; if (z === 1) { view.panX = 0; view.panY = 0; }
    else { const af = geom(); view.panX += mx - (af.x0 + px * af.sx); view.panY += my - (af.y0 + py * af.sy); }
    draw();
  }, { passive: false });
  const inPic = (pt: { x: number; y: number }) => pt.x >= 0 && pt.y >= 0 && pt.x < p.w && pt.y < p.h;
  function flipBrush(b: Brush) { const o = new Int32Array(b.pens.length); for (let y = 0; y < b.h; y++) for (let x = 0; x < b.w; x++) o[y * b.w + x] = b.pens[y * b.w + b.w - 1 - x]; return o; }
  function describe(pt: { x: number; y: number }) {
    const f = flat(p, mo, p.frames[cur]);
    if (isCellMode()) { const cell = cellOf(p, mo, pt.x, pt.y), sl = cellSlots(p, mo, f, cell); return `CELL ${cell} HOLDS ${sl.map((c) => (mo.m.names?.[c] ?? c)).join(' + ').toUpperCase()}${f.flash?.[cell] ? ' · FLASH' : ''}`; }
    if (mo.kind === 'ham') return `HAM · YOU PAINTED ${hexOf(mo.m.rgb(f.ham![pt.y * p.w + pt.x]))}`;
    return `COLOUR ${f.px[pt.y * p.w + pt.x]}`;
  }
  function mapPaint(pt: { x: number; y: number }, erase: boolean) {
    if (!p.map) return;
    const m = p.map, i = Math.floor(pt.x / p.w), j = Math.floor(pt.y / p.h);
    if (i < 0 || j < 0 || i >= m.w || j >= m.h) return;
    const L = ui.mapLayer > 0 && m.layers?.[ui.mapLayer - 1] ? m.layers[ui.mapLayer - 1] : null;
    const tiles = L ? L.tiles : m.tiles;
    if (!L) m.flags ??= new Array(m.tiles.length).fill(0);
    const flags = L ? L.flags : m.flags!, at = j * m.w + i;
    if (ui.mapTool === 'auto') { autoPaint(tiles, m.w, m.h, i, j, ui.autoFirst, erase); draw(); persist(); return; }
    if (ui.mapTool !== 'place') {
      if (tiles[at] < 0 || drag && (drag.last.x === pt.x && drag.last.y === pt.y)) return;
      const bit = ui.mapTool === 'flipx' ? 1 : ui.mapTool === 'flipy' ? 2 : 4;
      if (bit === 4 && p.w !== p.h) { status('Only square tiles can be turned.', true); return; }
      flags[at] ^= bit; draw(); persist(); return;
    }
    const v = erase ? -1 : ui.mapTile;
    if (tiles[at] === v && flags[at] === 0) return;
    tiles[at] = v; flags[at] = 0; draw(); persist();
  }

  // ---------- points (feet, a muzzle, a hit box) ----------
  function pointDown(pt: { x: number; y: number }, erase: boolean) {
    const q = p.points?.[ui.point]; if (!q) { status('Add a point first (Points box).', true); return; }
    step(erase ? `Cleared ${q.name}` : `Marked ${q.name}`);
    if (erase) { q.at[cur] = null; changed(); return; }
    drag = { start: pt, last: pt, bgBtn: false, snap: p.frames[cur], shift: false, pp: [] };
    if (!q.box) pointSet(pt);
    draw();
  }
  function pointSet(pt: { x: number; y: number }) { const q = p.points![ui.point]; while (q.at.length < p.frames.length) q.at.push(null); q.at[cur] = { x: Math.max(0, Math.min(p.w - 1, pt.x)), y: Math.max(0, Math.min(p.h - 1, pt.y)) }; }
  function pointBox(a: { x: number; y: number }, b: { x: number; y: number }) {
    const q = p.points![ui.point]; while (q.at.length < p.frames.length) q.at.push(null);
    const x = Math.max(0, Math.min(a.x, b.x)), y = Math.max(0, Math.min(a.y, b.y));
    q.at[cur] = { x, y, w: Math.min(p.w, Math.max(a.x, b.x) + 1) - x, h: Math.min(p.h, Math.max(a.y, b.y) + 1) - y };
  }

  // keys
  window.addEventListener('keydown', (e) => {
    if (root.hidden) return;
    const tag = (e.target as HTMLElement).tagName;
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
    if (e.key === ' ') { space = true; e.preventDefault(); return; }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) redoNow(); else undoNow(); return; }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') { e.preventDefault(); redoNow(); return; }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key;
    const map: Record<string, Tool> = { d: 'draw', '.': 'dot', v: 'line', b: 'box', B: 'fbox', c: 'circle', C: 'fcircle', f: 'fill', a: 'spray', g: 'grad', h: 'shade', ',': 'pick', k: 'brush', t: 'text', o: 'point' };
    if (map[k]) { ui.tool = map[k]; saveUi(); refreshConsole(); return; }
    if (k === '[') { ui.size = Math.max(1, ui.size - 1); refreshConsole(); }
    else if (k === ']') { ui.size = Math.min(16, ui.size + 1); refreshConsole(); }
    else if (k === 'ArrowLeft') goCol(-1);
    else if (k === 'ArrowRight') goCol(1);
    else if (k === 'ArrowUp' && p.make === 'unit' && p.dirs > 1) goDir(-1);
    else if (k === 'ArrowDown' && p.make === 'unit' && p.dirs > 1) goDir(1);
    else if (k === 'p' || k === 'P') { if (playing) stopPlay(); else startPlay(); }
    else return;
    e.preventDefault();
  });
  window.addEventListener('keyup', (e) => { if (e.key === ' ') space = false; });

  // ---------- frames and playing ----------
  const dirsOf = () => p.make === 'unit' ? Math.max(1, p.dirs) : 1;
  function goFrame(k: number) { if (!p.frames.length) return; cur = (k + p.frames.length) % p.frames.length; if (p.make === 'unit') ui.dir = Math.floor(cur / perDir(p)); draw(); refreshStrip(); requestTv(); refreshFrameBox(); refreshPointsBox(); }
  function goCol(d: number) { const n = columns(p), col = cur % n; goFrame(cur - col + ((col + d + n) % n)); }
  function goDir(d: number) { const n = columns(p), D = dirsOf(); goFrame((((Math.floor(cur / n) + d) % D + D) % D) * n + cur % n); }
  /** the next frame within the loop (tag) the current frame is in, wrapping */
  function nextInLoop() { const n = columns(p), col = cur % n, t = tagAt(p, col), lo = t ? t.from : 0, hi = t ? t.to : n - 1; return cur - col + (col >= hi ? lo : col + 1); }
  let raf = 0;
  function startPlay() { playing = true; playT0 = performance.now(); loop(); refreshConsole(); }
  function stopPlay() { playing = false; cancelAnimationFrame(raf); refreshConsole(); draw(); }
  const animatedColours = () => p.cycles.some((c) => c.on) || p.frames.some((f) => f.flash?.some((v) => v)) || (mo.master === 'cpc27' && !!p.inkFlash?.some((c) => c >= 0));
  function loop() {
    const t = (performance.now() - playT0) / 1000;
    if (playing && p.make !== 'tiles') {
      const n = columns(p), tg = tagAt(p, cur % n), seq = sequence(p, tg);
      cur = Math.floor(cur / n) * n + colAt(seq, t, tg?.mode === 'once');
    }
    cycleT = t;
    // another tab is showing: stop the loop (no work 60 times a second in the background); refresh() starts it
    // again when this tab comes back, and the time carries on from where it would have been
    if (!root.offsetParent) { raf = 0; return; }
    draw();
    if (playing || (ui.cyclePreview && animatedColours())) raf = requestAnimationFrame(loop);
  }
  function kickCycles() { cancelAnimationFrame(raf); if (!playing) playT0 = performance.now(); if (playing || (ui.cyclePreview && animatedColours())) loop(); else { cycleT = 0; draw(); } }

  // ---------- the timeline (frames across, directions down, named loops on top) ----------
  const thumbs = new WeakMap<Frame, { key: string; c: HTMLCanvasElement }>();
  function thumbOf(k: number) {
    const f = p.frames[k], key = `${p.regs.join()}|${JSON.stringify(p.layers ?? '')}|${p.base?.visible}|${mo.id}|${p.transparent0}`;
    const c0 = thumbs.get(f);
    if (c0 && c0.key === key && k !== cur) return c0.c;
    const c = document.createElement('canvas'); c.width = p.w; c.height = p.h;
    c.getContext('2d')!.putImageData(thumb(p, mo, f), 0, 0); thumbs.set(f, { key, c }); return c;
  }
  function refreshStrip() {
    frameStrip.replaceChildren();
    if (p.frames.length < 2 && p.make === 'screen') { frameStrip.hidden = true; return; }
    frameStrip.hidden = false;
    const n = columns(p), D = dirsOf(), col = cur % n, names = dirNames(p.dirs);
    const cw = Math.max(34, Math.min(72, Math.round(40 * mo.par * p.w / p.h)));
    const grid = el('div', { class: 'home-tl', style: `grid-template-columns: auto repeat(${n}, ${cw}px)` });
    if (p.make !== 'tiles' && p.tags?.length) {
      grid.append(el('span', { class: 'home-tl-label' }, 'Loops'));
      let at = 0; const sorted = [...p.tags].sort((a, b) => a.from - b.from);
      for (const t of sorted) {
        if (t.from > at) grid.append(el('span', { style: `grid-column: span ${t.from - at}` }));
        const span = Math.max(1, Math.min(n - 1, t.to) - Math.max(at, t.from) + 1);
        grid.append(el('span', { class: 'home-tl-tag' + (t.done ? ' done' : ''), style: `grid-column: span ${span}`, title: `${t.name}: frames ${t.from + 1} to ${t.to + 1}, ${t.mode === 'pingpong' ? 'ping-pong' : t.mode}${t.done ? ', ticked as finished' : ''}. Click to choose its frames.`,
          onclick: () => { picked = new Set(Array.from({ length: t.to - t.from + 1 }, (_, i) => t.from + i)); goFrame(cur - col + t.from); } }, t.name));
        at = Math.max(at, t.to + 1);
      }
      if (at < n) grid.append(el('span', { style: `grid-column: span ${n - at}` }));
    }
    for (let d = 0; d < D; d++) {
      grid.append(el('span', { class: 'home-tl-label' }, p.make === 'tiles' ? 'Tiles' : D > 1 ? names[d] : 'Frames'));
      for (let c = 0; c < n; c++) {
        const k = d * n + c, h = holdOf(p, c);
        const label = p.make === 'tiles' ? (ui.mapTool === 'auto' && c >= ui.autoFirst && c < ui.autoFirst + 16 ? `T${c}*` : `T${c}`) : `${c + 1}${p.holds?.[c] !== undefined ? ` ·${h}` : ''}`;
        const blank = p.make !== 'tiles' && isBlank(p, mo, p.frames[k]);
        const b = el('button', { class: 'home-thumb' + (k === cur ? ' on' : '') + (picked.has(c) && d === Math.floor(cur / n) ? ' sel' : '') + (p.make === 'tiles' && c === ui.mapTile ? ' tile' : '') + (blank ? ' blank' : ''),
          title: p.make === 'tiles' ? `Tile ${c}${ui.mapTool === 'auto' && c >= ui.autoFirst && c < ui.autoFirst + 16 ? ` (edge set: ${autoLabel(c - ui.autoFirst)})` : ''}: click to edit it and to paint it on the map` : `${D > 1 ? names[d] + ' ' : ''}frame ${c + 1}, held ${h}/50 s${blank ? ' (blank)' : ''}. Click to go there; Shift-click chooses a run, Ctrl-click adds one. Drag to move the chosen frames.`,
          draggable: p.make !== 'tiles',
          onclick: (e: MouseEvent) => {
            if (p.make === 'tiles') ui.mapTile = c;
            if (e.shiftKey) { const a = Math.min(anchor, c), z = Math.max(anchor, c); picked = new Set(Array.from({ length: z - a + 1 }, (_, i) => a + i)); }
            else if (e.ctrlKey || e.metaKey) { if (picked.has(c)) picked.delete(c); else picked.add(c); anchor = c; }
            else { picked = new Set([c]); anchor = c; }
            goFrame(k); refreshConsole();
          } }, thumbOf(k), el('span', {}, label)) as HTMLButtonElement;
        b.addEventListener('dragstart', (e) => { if (!picked.has(c)) { picked = new Set([c]); anchor = c; } e.dataTransfer?.setData('text/plain', String(c)); });
        b.addEventListener('dragover', (e) => e.preventDefault());
        b.addEventListener('drop', (e) => { e.preventDefault(); const sel = [...picked].sort((a, z) => a - z); if (!sel.length || picked.has(c)) return; const before = sel.filter((x) => x < c).length; framesOp('Moved frames', moveTo(n, sel, c - before + (c > sel[0] ? 1 : 0)), sel.map((_, i) => c - before + (c > sel[0] ? 1 : 0) + i)); });
        (b.querySelector('canvas')!.style as CSSStyleDeclaration).aspectRatio = `${p.w * mo.par} / ${p.h}`;
        grid.append(b);
      }
    }
    frameStrip.append(grid);
    const on = frameStrip.querySelector('.home-thumb.on') as HTMLElement | null; on?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
  /** Change the frames (every direction) to a new column order, as one History step. */
  function framesOp(label: string, order: Col[], choose?: number[]) {
    step(label);
    const n0 = columns(p), col = cur % n0, dir = Math.floor(cur / n0);
    reorder(p, mo, order);
    const n = columns(p);
    const keep = order.findIndex((c) => c.old === col);
    const newCol = choose?.length ? choose[0] : keep >= 0 ? keep : Math.min(col, n - 1);
    cur = Math.min(p.frames.length - 1, dir * n + newCol);
    picked = new Set(choose ?? [newCol]); anchor = newCol;
    changed(true);
  }

  // ---------- palette strip ----------
  function refreshPalette() {
    palStrip.replaceChildren();
    const n = pens();
    const show = mo.kind === 'ham' ? mo.registers! : n;
    for (let k = 0; k < show; k++) {
      const v = mo.kind === 'ham' ? p.regs[k] : k;
      const c = mo.kind === 'ham' ? mo.m.rgb(v) : penRgb(k);
      const b = el('button', { class: 'home-swatch' + (k === ui.sel && !isCellMode() ? ' sel' : ''), title: swatchTitle(k), style: `background:rgb(${c[0]},${c[1]},${c[2]})` }) as HTMLButtonElement;
      if (v === ui.fg) b.append(el('span', { class: 'fg' }, 'P'));
      if (v === ui.bg) b.append(el('span', { class: 'bg' }, 'B'));
      b.onmousedown = (e) => { e.preventDefault(); if (e.button === 2) ui.bg = v; else { ui.fg = v; } ui.sel = k; refreshPalette(); refreshConsole(); };
      b.oncontextmenu = (e) => e.preventDefault();
      palStrip.append(b);
    }
    palStrip.style.setProperty('--n', String(Math.min(show, 32)));
  }
  function swatchTitle(k: number) {
    if (isCellMode()) return `${mo.m.names?.[k] ?? k}: left click = pen, right click = background pen`;
    if (mo.kind === 'ham') return `Base register ${k}: click to paint with its colour`;
    if (mo.kind === 'ehb' && k >= 32) return `Colour ${k}: register ${k - 32} at half brightness (set by register ${k - 32})`;
    const team = p.team && k >= p.team.lo && k <= p.team.hi ? ' (team colour)' : '';
    return `Colour register ${k}${p.transparent0 && k === 0 ? ' (see-through)' : ''}${team}: left click = pen, right click = background pen`;
  }
  const hexOf = (c: [number, number, number]) => '#' + c.map((v) => v.toString(16).padStart(2, '0')).join('').toUpperCase();

  // ---------- controls ----------
  type Num = { label: string; min: number; max: number; step: number; get: () => number; put: (v: number) => void; help: string; commit?: () => void };
  function slider(n: Num) {
    const range = el('input', { type: 'range', min: n.min, max: n.max, step: n.step, value: n.get() }) as HTMLInputElement;
    const box = el('input', { type: 'number', min: n.min, max: n.max, step: n.step, value: n.get() }) as HTMLInputElement;
    const apply = (v: number) => { if (!Number.isFinite(v)) return; v = Math.min(n.max, Math.max(n.min, v)); n.put(v); range.value = String(v); box.value = String(+v.toFixed(4)); };
    const commit = () => { if (n.commit) setTimeout(n.commit, 0); };
    range.oninput = () => apply(Number(range.value)); range.onchange = commit;
    box.onchange = () => { apply(Number(box.value)); commit(); };
    const nudge = (d: number) => { apply(+(n.get() + d * n.step).toFixed(6)); commit(); };
    const minus = el('button', { class: 'nudge', title: `One step down (${n.step})`, onclick: (e: Event) => { e.preventDefault(); nudge(-1); } }, '−');
    const plus = el('button', { class: 'nudge', title: `One step up (${n.step})`, onclick: (e: Event) => { e.preventDefault(); nudge(1); } }, '+');
    return el('label', { class: 'f slider', title: n.help }, n.label, el('span', { class: 'slider-row' }, minus, range, plus, box));
  }
  const key = (label: string, on: boolean, act: () => void, title = '', cls = '') => el('button', { class: `key ${cls}${on ? ' on' : ''}`, title, onclick: act }, label) as HTMLButtonElement;
  function select<T extends string | number>(label: string, opts2: [T, string][], value: T, on: (v: T) => void, title = '') {
    const s = el('select', { title }, ...opts2.map(([v, t]) => el('option', { value: String(v), textContent: t, selected: v === value }))) as HTMLSelectElement;
    s.onchange = () => { const raw = s.value; const v = (typeof value === 'number' ? Number(raw) : raw) as T; on(v); };
    return el('label', { class: 'f', title }, label, s);
  }
  const textIn = (value: string, on: (v: string) => void, title = '') => { const i = el('input', { type: 'text', value, title }) as HTMLInputElement; i.onchange = () => on(i.value.trim()); return i; };
  const fs = (legend: string, ...kids: (Node | string)[]) => el('fieldset', {}, el('legend', {}, legend), ...kids);

  function setMode(id: string, keep = false) {
    const nm = modeById(id);
    if (keep && p) {
      const make = p.make, w = make === 'screen' ? nm.w : Math.min(p.w, nm.w), h = make === 'screen' ? nm.h : Math.min(p.h, nm.h);
      const old = p; p = newProject(nm, make, w, h, defaultRegisters(nm)); p.name = old.name; p.dirs = old.dirs; p.hold = old.hold; p.tags = old.tags; p.holds = old.holds;
      if (make !== 'screen') { p.frames = old.frames.map(() => blankFrame(p, nm)); if (old.map) p.map = old.map; }
    }
    mo = nm; cur = 0; hist.clear(); owned = new WeakSet(); brush = null; animBrush = null; if (ui.tool === 'stamp') ui.tool = 'draw';
    ui.fg = isCellMode() ? 1 : Math.min(1, pens() - 1); ui.bg = 0; ui.sel = ui.fg; ui.layer = 0; picked.clear();
    if (mo.kind === 'ham') { ui.fg = p.regs[1] ?? 0; ui.bg = p.regs[0] ?? 0; }
    if (mo.kind === 'zx') { ui.fg = 0; ui.bg = 7; }
    view.zoom = 1; view.panX = 0; view.panY = 0; if (view.mode === 'map' && !p.map) view.mode = 'pixels';
    loadRef(); kickCycles(); changed(true);
  }
  function load(np: Project) { p = np; mo = modeById(p.modeId); setMode(p.modeId); status(`LOADED · ${p.name.toUpperCase()} · ${mo.machine.toUpperCase()} · ${mo.label.toUpperCase()}`); }

  let consoleScroll = 0;
  function refreshConsole() {
    consoleScroll = consoleEl.scrollTop;
    consoleEl.replaceChildren(kitBox(), machineBox(), toolsBox(), historyBox(), layersBox(), coloursBox(), ...(hasCopper(mo) && (mo.kind === 'registers' || mo.kind === 'ehb' || mo.kind === 'ham') ? [copperBox()] : []),
      animBox(), previewBox(), ...(p.make === 'unit' ? [pointsBox()] : []), ...(curBrush() ? [moveBox()] : []), ...(p.make === 'tiles' ? [mapBox()] : []), importBox(), displayBox(), exportBox());
    consoleEl.scrollTop = consoleScroll;
  }

  // ---------- the Game Kit ----------
  function openItem(f: number, i: number) {
    if (!kit) return;
    if (kitAt) { kit.folders[kitAt.f].items[kitAt.i].project = p; kit.regs = p.regs.slice(); }
    kitAt = { f, i }; stopPlay();
    const np = kit.folders[f].items[i].project; np.regs = kit.regs.slice(); np.modeId = kit.modeId;
    load(np); persist();
  }
  function useKit(k: Kit | null) {
    if (kit && kitAt) { kit.folders[kitAt.f].items[kitAt.i].project = p; kit.regs = p.regs.slice(); }
    kit = k; kitAt = null;
    if (kit) {
      const first = kit.folders.findIndex((f) => f.items.length);
      if (first >= 0) openItem(first, 0); else { const np = newProject(modeById(kit.modeId), 'screen', modeById(kit.modeId).w, modeById(kit.modeId).h, kit.regs.slice()); np.name = 'Scratch'; load(np); }
      storeKit(kit).catch(() => { /* */ });
    } else { storeKit(null).catch(() => { /* */ }); refreshConsole(); }
  }
  function addItem(fi: number) {
    if (!kit) return;
    const fo = kit.folders[fi], name = `${fo.preset.name.replace(/s?\s*\(.*\)$/, '').replace(/s$/, '')} ${fo.items.length + 1}`;
    fo.items.push({ name, project: newItem({ ...kit, regs: kitAt ? p.regs.slice() : kit.regs }, fo.preset, name) });
    openItem(fi, fo.items.length - 1);
  }
  function kitBox() {
    const box = el('fieldset', { 'data-dock': 'left' }, el('legend', {}, 'Game kit'));
    if (!kit) {
      box.append(el('div', { class: 'small' }, 'A game kit holds a whole game\'s 2D art: one machine and palette for everything, folders made from presets (terrain, items, characters with a pose checklist, pick-ups, items with states), and one export that Unity sets up by itself.'),
        el('div', { class: 'keys two' },
          key('New kit', false, () => { const k = newKit(mo, 'My game'); k.regs = p.regs.slice(); useKit(k); status(`NEW KIT · ${mo.machine.toUpperCase()} ${mo.label.toUpperCase()} · ADD A FOLDER TO START`); }, `Start a kit on this machine and screen mode (${mo.machine}, ${mo.label}) with this palette`, 'red'),
          key('Open kit…', false, () => kitIn.click(), 'Open a .fkickit file')));
      return box;
    }
    const k = kit;
    box.append(el('label', { class: 'f', title: 'The kit\'s name (the Unity folder\'s name)' }, 'Kit', textIn(k.name, (v) => { k.name = v || 'Kit'; persistKit(); })),
      el('div', { class: 'small' }, `${modeById(k.modeId).machine} · ${modeById(k.modeId).label} · one shared palette`),
      slider({ label: 'Pixels per Unity unit', min: 1, max: 256, step: 1, get: () => k.ppu, put: (v) => { k.ppu = v; persistKit(); }, help: 'How many machine pixels make one Unity unit (often the tile size). Characters and tiles then match in size.' }),
      el('div', { class: 'keys two' }, key('Pixels as seen', k.seen, () => { k.seen = !k.seen; persistKit(); refreshConsole(); }, `On: pixels keep their real shape in Unity (stretched ${mo.seen[0]} x ${mo.seen[1]} by whole numbers). Off: square pixels.`)));
    k.folders.forEach((fo, fi) => {
      const [done, all] = fo.items.reduce((s, it) => { const [a, b] = progress(it.project); return [s[0] + a, s[1] + b]; }, [0, 0]);
      const fbox = el('div', { class: 'home-kit-folder' },
        el('div', { class: 'home-kit-row', title: fo.preset.help },
          textIn(fo.name, (v) => { fo.name = v || fo.preset.name; persistKit(); }, `Folder (${fo.preset.name}): ${fo.preset.help}`),
          el('span', { class: 'small' }, `${done}/${all}`),
          key('+ item', false, () => addItem(fi), `Add a new ${fo.preset.name.toLowerCase()} item`)),
        ...fo.items.map((it, ii) => {
          const [a, b] = progress(it.project), on = !!kitAt && kitAt.f === fi && kitAt.i === ii;
          return el('div', { class: 'home-kit-item' + (on ? ' on' : '') },
            key('Open', on, () => openItem(fi, ii), 'Draw this item'),
            textIn(it.name, (v) => { it.name = v || it.name; it.project.name = it.name; if (on) p.name = it.name; persistKit(); }, 'The item\'s name (made Unity-safe on export)'),
            el('span', { class: 'prog', title: it.project.tags?.length ? `${a} of ${b} loops ticked as finished` : 'drawn or not' }, it.project.tags?.length ? `${a}/${b}` : a ? '✓' : '·'),
            key('✕', false, () => { if (!window.confirm(`Delete "${it.name}" from the kit? (This can't be undone; save the kit first if unsure.)`)) return; fo.items.splice(ii, 1); if (on) { kitAt = null; } else if (kitAt && kitAt.f === fi && kitAt.i > ii) kitAt.i--; persistKit(); if (on) useKit(k); else refreshConsole(); }, 'Delete this item'));
        }),
        el('div', { class: 'keys three' },
          key('▲', false, () => { if (fi > 0) { [k.folders[fi - 1], k.folders[fi]] = [k.folders[fi], k.folders[fi - 1]]; if (kitAt?.f === fi) kitAt.f--; else if (kitAt?.f === fi - 1) kitAt.f++; persistKit(); refreshConsole(); } }, 'Move this folder up'),
          key('▼', false, () => { if (fi < k.folders.length - 1) { [k.folders[fi + 1], k.folders[fi]] = [k.folders[fi], k.folders[fi + 1]]; if (kitAt?.f === fi) kitAt.f++; else if (kitAt?.f === fi + 1) kitAt.f--; persistKit(); refreshConsole(); } }, 'Move this folder down'),
          key('Delete folder', false, () => { if (!window.confirm(`Delete the folder "${fo.name}" and its ${fo.items.length} items? (This can't be undone.)`)) return; const wasOpen = kitAt?.f === fi; k.folders.splice(fi, 1); if (kitAt && kitAt.f > fi) kitAt.f--; if (wasOpen) { kitAt = null; useKit(k); } else { persistKit(); refreshConsole(); } }, 'Delete the folder and everything in it')));
      box.append(fbox);
    });
    const all = [...PRESETS, ...k.presets];
    const pSel = el('select', {}, ...all.map((q) => el('option', { value: q.id, textContent: q.name, title: q.help }))) as HTMLSelectElement;
    box.append(el('label', { class: 'f', title: 'What the new folder holds' }, 'New folder', pSel),
      el('div', { class: 'keys two' },
        key('Add folder', false, () => { const pr = all.find((q) => q.id === pSel.value)!; k.folders.push({ name: pr.name, preset: JSON.parse(JSON.stringify(pr)) as Preset, items: [] }); addItem(k.folders.length - 1); }, 'A new folder from the preset, with its first item'),
        key('Save as preset', false, () => { if (!kitAt) return status('Open an item first: its size, directions and loops become the preset.', true); const fo = k.folders[kitAt.f]; const pr = presetFrom(p, `${fo.name} (own)`, fo.preset.kind); k.presets.push(pr); persistKit(); refreshConsole(); status(`PRESET SAVED · ${pr.name.toUpperCase()} · IT TRAVELS WITH THE KIT`); }, 'Make a preset from the item you are drawing (its size, directions and loops), for new folders')),
      el('div', { class: 'keys two' },
        key('Export for Unity', false, () => exportUnity(k), 'One zip: unzip it into your Unity project\'s Assets folder and Unity sets everything up (sprites, clips, Animators, prefabs, tiles, maps). See README.txt inside.', 'red'),
        key('Aseprite files', false, () => exportAsepriteKit(k), 'Every item as an .aseprite file (one zip), for Aseprite or Unity\'s own Aseprite importer'),
        key('Save kit', false, () => { syncKit(); void out(new TextEncoder().encode(kitJson(k)), `${(k.name || 'kit').replace(/[^\w\- ]+/g, '').replace(/\s+/g, '_')}.fkickit`, 'KIT'); }, 'The whole kit as one .fkickit file'),
        key('Open kit…', false, () => kitIn.click(), 'Open a .fkickit file'),
        key('Close kit', false, () => { if (!window.confirm('Close the kit? It stays saved in the app until you start or open another (use SAVE KIT to keep a copy).')) return; useKit(null); }, 'Back to single pictures')));
    if (k.folders.some((f) => f.items.some((i) => i.project.team)) && teamOk(mo)) {
      box.append(el('div', { class: 'small' }, 'Team colours to add to the Unity export (each makes a copy of every item that has team colours):'),
        el('div', { class: 'keys three' }, ...SIDES.filter((s) => s.hue !== null).map((s) => key(s.name, ui.teamSides.includes(s.name), () => { ui.teamSides = ui.teamSides.includes(s.name) ? ui.teamSides.filter((x) => x !== s.name) : [...ui.teamSides, s.name]; saveUi(); refreshConsole(); }, `Add a ${s.name.toLowerCase()} side`))));
    }
    return box;
  }
  function syncKit() { if (kit && kitAt) { kit.folders[kitAt.f].items[kitAt.i].project = p; kit.regs = p.regs.slice(); } }
  function persistKit() { if (!kit) return; syncKit(); clearTimeout(kitTimer); kitTimer = window.setTimeout(() => { storeKit(kit).catch(() => status('Could not keep the kit in app storage: use SAVE KIT.', true)); }, 600); }
  const kitIn = el('input', { type: 'file', accept: '.fkickit,.json', hidden: true }) as HTMLInputElement;
  kitIn.onchange = async () => { const f = kitIn.files?.[0]; kitIn.value = ''; if (!f) return; try { useKit(readKitJson(await f.text())); status(`KIT OPENED · ${f.name.toUpperCase()}`); } catch (e) { status((e as Error).message, true); } };

  function machineBox() {
    const machine = mo.machine;
    const modes = MODES.filter((m) => m.machine === machine);
    const info = el('div', { class: 'small' },
      `${mo.w} x ${mo.h} · ${colourLine()} · pixel ${mo.par.toFixed(3)} wide for each 1 tall (exports "as seen": ${mo.seen[0]} x ${mo.seen[1]}) · ${mo.hz} Hz · from ${mo.year}${mo.note ? ` · ${mo.note}` : ''}`);
    const sizeKeys = el('div', { class: 'keys col3' });
    const presets: [string, number, number][] = p.make === 'screen' ? [] : p.make === 'tiles' ? [['8 x 8', 8, 8], ['16 x 16', 16, 16], ['32 x 32', 32, 32], ['24 x 24', 24, 24], ['32 x 16 (iso)', 32, 16], ['64 x 32 (iso)', 64, 32]]
      : [['16 x 16', 16, 16], ['24 x 24', 24, 24], ['32 x 32', 32, 32], ['48 x 48', 48, 48], ['64 x 64', 64, 64], ['16 x 32', 16, 32]];
    for (const [label, w, h] of presets) sizeKeys.append(key(label, p.w === w && p.h === h, () => resize(Math.min(w, mo.w), Math.min(h, mo.h)), `Canvas ${w} x ${h} pixels (clears the frames; Ctrl+Z brings them back)`));
    const tSel = el('select', {}, el('option', { value: '', textContent: 'Pick a template…' }), ...TEMPLATES.map((t) => el('option', { value: t.id, textContent: t.label, title: t.help }))) as HTMLSelectElement;
    tSel.onchange = () => { const t = TEMPLATES.find((x) => x.id === tSel.value); if (t) { stopPlay(); load(t.make()); status(`TEMPLATE · ${t.help}`); } };
    return fs('Machine',
      ...(kit ? [el('div', { class: 'small' }, `${mo.machine} · ${mo.label}: set by the kit, so everything in it shares one machine and palette.`)] : [
        select('Machine', MACHINES.map((m) => [m, m] as [string, string]), machine, (m) => setMode(MODES.find((x) => x.machine === m)!.id, true), 'The computer. Every limit below comes from its own manuals (docs/home-computer/spec.json).'),
        select('Screen mode', modes.map((m) => [m.id, m.label] as [string, string]), mo.id, (id) => setMode(id, true), 'The machine\'s screen modes: resolution and colours together. A change starts a fresh canvas.'),
        el('div', { class: 'keys col3' },
          key('Screen', p.make === 'screen', () => remake('screen'), 'A whole screen: title pages, backgrounds, interfaces'),
          key('Unit / sprite', p.make === 'unit', () => remake('unit'), 'A small moving thing: an RTS unit in up to 8 directions, a sprite, an effect'),
          key('Tiles + map', p.make === 'tiles', () => remake('tiles'), 'A tile set and a map built from it (terrain, levels)'))]),
      ...(p.make !== 'screen' ? [sizeKeys] : []),
      info,
      el('label', { class: 'f', title: 'The name used for exported files' }, 'Name', textIn(p.name, (v) => { p.name = v || 'Untitled'; if (kit && kitAt) kit.folders[kitAt.f].items[kitAt.i].name = p.name; persist(); if (kit) refreshConsole(); })),
      ...(kit ? [] : [el('label', { class: 'f', title: 'Ready-made starting points, all original' }, 'Templates', tSel)]),
      el('div', { class: 'keys two' }, ...(kit ? [] : [key('New blank', false, () => { if (!confirmLoss()) return; const np = newProject(mo, p.make, p.w, p.h, defaultRegisters(mo)); np.dirs = p.dirs; load(np); }, 'Start again with this machine, mode and canvas')]),
        key('Clear frame', false, () => { step('Cleared the frame'); p.frames[cur] = blankFrame(p, mo); owned.add(p.frames[cur]); changed(); }, 'Clear this frame to colour 0 (Ctrl+Z brings it back)')),
    );
  }
  function confirmLoss() { return p.frames.length <= 1 && hist.undo.length === 0 ? true : window.confirm('Start a new picture? The current one is replaced (save it first with SAVE PROJECT if you want it).'); }
  function colourLine() {
    if (mo.kind === 'ham') return `${mo.registers} base colours + hold-and-modify, from ${mo.m.label}`;
    if (mo.kind === 'ehb') return `64 colours (32 registers + half-brite), from ${mo.m.label}`;
    if (mo.kind === 'cells') return `${mo.slots} colours in each ${mo.cell![0]} x ${mo.cell![1]}${mo.shared ? ` (${mo.shared} shared)` : ''}, from ${mo.m.label}`;
    if (mo.kind === 'zx') return `2 colours in each 8 x 8 (INK + PAPER, BRIGHT and FLASH for both), from ${mo.m.label}`;
    if (mo.kind === 'cga') return '4 colours: background + a fixed palette of 3';
    return `${mo.registers} colours from ${mo.m.label}`;
  }
  function remake(make: Project['make']) {
    if (make === p.make) return;
    const w = make === 'screen' ? mo.w : make === 'tiles' ? 16 : Math.min(32, mo.w), h = make === 'screen' ? mo.h : make === 'tiles' ? 16 : Math.min(32, mo.h);
    const np = newProject(mo, make, w, h, p.regs.slice()); np.name = p.name; np.cycles = p.cycles; np.border = p.border; np.cgaPalette = p.cgaPalette; np.cgaComposite = p.cgaComposite;
    if (make === 'unit') { np.dirs = 8; np.frames = Array.from({ length: 8 * 4 }, () => blankFrame(np, mo)); }
    if (make === 'tiles') { np.frames = Array.from({ length: 8 }, () => blankFrame(np, mo)); view.mode = 'pixels'; }
    if (view.mode === 'map' && make !== 'tiles') view.mode = 'pixels';
    p = np; setMode(mo.id);
  }
  function resize(w: number, h: number) {
    if (mo.cell && !mo.sprite) { w = Math.max(mo.cell[0], Math.round(w / mo.cell[0]) * mo.cell[0]); h = Math.max(mo.cell[1], Math.round(h / mo.cell[1]) * mo.cell[1]); }
    step(`Canvas ${w} x ${h}`);
    p.w = w; p.h = h; p.frames = p.frames.map(() => blankFrame(p, mo));
    for (const q of p.points ?? []) q.at = q.at.map(() => null);
    cur = Math.min(cur, p.frames.length - 1); owned = new WeakSet(); changed(true);
  }

  function toolsBox() {
    const keys = el('div', { class: 'keys col3' });
    for (const [t, label, help] of TOOLS) keys.append(key(label, ui.tool === t || (t === 'brush' && ui.tool === 'stamp'), () => { ui.tool = t; saveUi(); refreshConsole(); draw(); }, help));
    return fs('Tools', keys,
      slider({ label: 'Pen size', min: 1, max: 16, step: 1, get: () => ui.size, put: (v) => { ui.size = v; saveUi(); }, help: 'Pen size in machine pixels ([ and ] keys)' }),
      el('div', { class: 'small' }, 'Block (each pixel you draw fills a whole square on a grid):'),
      el('div', { class: 'keys col4' }, ...[1, 2, 4, 8].map((b) => key(b === 1 ? 'Pixel' : `${b} × ${b}`, ui.block === b, () => { ui.block = b; saveUi(); draw(); refreshConsole(); },
        b === 1 ? 'Draw single pixels' : `Every pixel you draw fills its whole ${b} × ${b} square, snapped to a grid from the top left: chunky blocking-in for characters, maps and mosaics. Works with Draw, Dots, Line, Box, Circle and Airbrush; the machine's colour rules still apply. The grid shows when the squares are big enough on screen.`))),
      el('div', { class: 'keys col3' },
        key('Round pen', ui.round, () => { ui.round = !ui.round; saveUi(); refreshConsole(); }, 'Round or square pen'),
        key('Pixel-perfect', ui.pixelPerfect, () => { ui.pixelPerfect = !ui.pixelPerfect; saveUi(); refreshConsole(); }, 'One-pixel freehand lines never keep the little L-shaped corners (clean outlines)'),
        key('Mirror ↔', ui.mirrorX, () => { ui.mirrorX = !ui.mirrorX; saveUi(); refreshConsole(); }, 'Everything you draw is mirrored left to right'),
        key('Mirror ↕', ui.mirrorY, () => { ui.mirrorY = !ui.mirrorY; saveUi(); refreshConsole(); }, 'Everything you draw is mirrored top to bottom'),
        key('Grid', view.grid, () => { view.grid = !view.grid; draw(); refreshConsole(); }, 'Pixel grid when zoomed in (and the tile grid on the map)'),
        key('Cells', view.cells, () => { view.cells = !view.cells; draw(); refreshConsole(); }, 'Show the colour cells of the 8-bit sprite and attribute computer modes (yellow): each holds only its few colours'),
        key('Zoom 1:1', view.zoom === 1, () => { view.zoom = 1; view.panX = 0; view.panY = 0; draw(); refreshConsole(); }, 'Fit the whole canvas (the wheel zooms in)'),
        key('Undo', false, () => undoNow(), 'Ctrl+Z'), key('Redo', false, () => redoNow(), 'Ctrl+Y')),
      ...(ui.tool === 'text' ? [
        el('label', { class: 'f', title: 'What the Text tool writes (the teletext character set)' }, 'Text', (() => { const i = el('input', { type: 'text', value: ui.text }) as HTMLInputElement; i.oninput = () => { ui.text = i.value; saveUi(); }; return i; })()),
        slider({ label: 'Text size', min: 1, max: 4, step: 1, get: () => ui.textScale, put: (v) => { ui.textScale = v; saveUi(); }, help: 'Each letter 6 x 10 pixels, times this' }),
        el('div', { class: 'keys two' }, key('Drop shadow', ui.textShadow, () => { ui.textShadow = !ui.textShadow; saveUi(); refreshConsole(); }, 'A shadow in the background pen, down and right'))] : []),
      ...(ui.tool === 'stamp' || ui.tool === 'brush' ? [el('div', { class: 'small' }, animBrush ? `Animated brush: ${animBrush.length} cels (now cel ${abCel % animBrush.length + 1}). Each click stamps the next cel${ui.animAdvance ? ' and moves to the next frame' : ''}.` : 'Drag round part of the picture to pick it up; then click to stamp.'),
        el('div', { class: 'keys two' },
          key('Animated brush', !!animBrush, () => pickAnimBrush(), `Pick up the same box on ${ui.animFrames} frames from this one (a flame, a walking figure) and stamp it as a moving brush, like the classic paint programs' anim brushes`),
          key('Next frame on stamp', ui.animAdvance, () => { ui.animAdvance = !ui.animAdvance; saveUi(); refreshConsole(); }, 'With an animated brush: each stamp moves on a frame')),
        slider({ label: 'Cels to pick up', min: 2, max: 32, step: 1, get: () => ui.animFrames, put: (v) => { ui.animFrames = v; saveUi(); }, help: 'How many frames the animated brush takes, starting from this one' })] : []),
    );
  }
  function pickAnimBrush() {
    if (!brush) return status('Pick up a brush first (Brush tool, drag round it): its box is used on every frame.', true);
    const n = columns(p), col = cur % n, base = cur - col, cels: Brush[] = [];
    for (let k = 0; k < ui.animFrames; k++) {
      const f = p.frames[base + ((col + k) % n)];
      cels.push(pickUp({ p, mo, f: flat(p, mo, f), size: 1, round: false, mirrorX: false, mirrorY: false }, brushAt.x, brushAt.y, brushAt.x1, brushAt.y1, ui.bg));
    }
    animBrush = cels; abCel = 0; ui.tool = 'stamp'; refreshConsole(); draw();
    status(`ANIMATED BRUSH · ${cels.length} CELS OF ${cels[0].w} x ${cels[0].h} · CLICK TO STAMP`);
  }

  // ---------- History box ----------
  let historyFill: (() => void) | null = null;
  function historyBox() {
    const h = historyList(hist, { changed: () => after(), foot: () => `${hist.undo.length} of 100 steps kept · frames, layers, loops, palette and map` });
    historyFill = h.fill;
    return fs('History', h.list, h.foot);
  }

  // ---------- Layers ----------
  function layersBox() {
    const L = p.layers ?? [];
    const rows: LayerRow[] = [];
    for (let k = L.length - 1; k >= 0; k--) {
      const li = L[k];
      rows.push({ id: k + 1, label: () => li.name, help: `${li.name}: click to draw on it. Painted onto the picture below through the machine's colour rules, so the screen still obeys the machine.`, on: ui.layer === k + 1,
        visible: { get: () => li.visible, set: (v) => { step(v ? `Showed ${li.name}` : `Hid ${li.name}`); li.visible = v; } },
        locked: { get: () => li.lockAlpha, toggle: () => { li.lockAlpha = !li.lockAlpha; }, help: 'lock see-through: only pixels already drawn on this layer change (shading inside lines)' },
        move: (d) => moveLayer(k, d) });
    }
    const b = p.base ?? { name: 'Picture', visible: true, lockAlpha: false };
    rows.push({ id: 0, label: () => b.name, help: 'The picture itself (what the machine holds). Click to draw on it.', on: ui.layer === 0,
      visible: { get: () => b.visible, set: (v) => { step(v ? 'Showed the picture' : 'Hid the picture'); p.base = { ...b, visible: v }; } },
      locked: { get: () => b.lockAlpha, toggle: () => { p.base = { ...b, lockAlpha: !b.lockAlpha }; }, help: 'lock see-through: only pixels that are not colour 0 change' } });
    const list = layerList(rows, { pick: (id) => { ui.layer = id ?? 0; }, changed: () => { changed(true); } });
    const cl = ui.layer > 0 ? L[ui.layer - 1] : null;
    const kids: Node[] = [list.el,
      el('div', { class: 'keys three' },
        key('Add layer', false, () => addLayer(), 'A new empty layer above this one (on every frame)'),
        key('Copy layer', false, () => { if (cl) addLayer(true); }, 'A copy of this layer above it'),
        key('Delete', false, () => { if (cl) delLayer(ui.layer - 1); }, 'Delete this layer from every frame'),
        key('Merge down', false, () => { if (cl) mergeDown(ui.layer - 1); }, 'Paint this layer into the one below (or the picture), on every frame'),
        key('Flatten', false, () => { if (L.length) flattenAll(); }, 'Everything into the picture layer, on every frame'),
        key('Clear layer', false, () => { if (!cl) return; step(`Cleared ${cl.name}`); const f = own(cur); if (f.over) f.over[ui.layer - 1] = null; changed(); }, 'Empty this layer on this frame'))];
    if (cl) kids.push(el('label', { class: 'f' }, 'Name', textIn(cl.name, (v) => { step('Renamed a layer'); cl.name = v || cl.name; changed(true); })));
    // the reference picture (for tracing; never exported)
    const r = p.ref;
    kids.push(el('div', { class: 'small' }, 'Reference picture: a photo or drawing to trace, shown faintly. Never exported.'),
      el('div', { class: 'keys three' },
        key('Open…', false, () => refIn.click(), 'Pick a picture to trace'),
        key('Show', !!r?.visible, () => { if (!r) return; r.visible = !r.visible; persist(); draw(); refreshConsole(); }, 'Show or hide it'),
        key('On top', !!r?.above, () => { if (!r) return; r.above = !r.above; persist(); draw(); refreshConsole(); }, 'Over the picture (to see through it) or under it')),
      ...(r ? [slider({ label: 'Strength', min: 0.05, max: 1, step: 0.05, get: () => r.opacity, put: (v) => { r.opacity = v; draw(); }, commit: () => persist(), help: 'How strongly the reference shows' }),
        el('div', { class: 'keys two' }, key('Remove reference', false, () => { p.ref = undefined; loadRef(); persist(); draw(); refreshConsole(); }, 'Take the reference away'))] : []));
    return fs('Layers', ...kids);
  }
  const refIn = el('input', { type: 'file', accept: 'image/*', hidden: true }) as HTMLInputElement;
  refIn.onchange = () => { const f = refIn.files?.[0]; refIn.value = ''; if (!f) return; const rd = new FileReader(); rd.onload = () => { p.ref = { src: String(rd.result), opacity: 0.4, above: false, visible: true }; loadRef(); persist(); refreshConsole(); }; rd.readAsDataURL(f); };
  function addLayer(copy = false) {
    step(copy ? 'Copied a layer' : 'Added a layer');
    const L = (p.layers ??= []), at = ui.layer; // new layer goes just above the current one
    const src = ui.layer - 1;
    L.splice(at, 0, { name: copy && src >= 0 ? `${L[src].name} copy` : `Layer ${L.length + 1}`, visible: true, lockAlpha: false });
    for (let k = 0; k < p.frames.length; k++) { const f = own(k); const o = f.over ?? []; while (o.length < L.length - 1) o.push(null); o.splice(at, 0, copy && src >= 0 && o[src] ? o[src]!.slice() : null); f.over = o; }
    ui.layer = at + 1; changed(true);
  }
  function delLayer(k: number) {
    step(`Deleted ${p.layers![k].name}`);
    p.layers!.splice(k, 1);
    for (let i = 0; i < p.frames.length; i++) { const f = own(i); f.over?.splice(k, 1); }
    if (!p.layers!.length) { p.layers = undefined; for (let i = 0; i < p.frames.length; i++) own(i).over = undefined; }
    ui.layer = Math.min(ui.layer, p.layers?.length ?? 0); changed(true);
  }
  function moveLayer(k: number, d: 1 | -1) {
    const L = p.layers!, to = k + d; if (to < 0 || to >= L.length) return;
    step(`Moved ${L[k].name} ${d > 0 ? 'up' : 'down'}`);
    [L[k], L[to]] = [L[to], L[k]];
    for (let i = 0; i < p.frames.length; i++) { const f = own(i); if (f.over) { while (f.over.length < L.length) f.over.push(null); [f.over[k], f.over[to]] = [f.over[to], f.over[k]]; } }
    if (ui.layer === k + 1) ui.layer = to + 1;
  }
  function mergeDown(k: number) {
    step(`Merged ${p.layers![k].name} down`);
    for (let i = 0; i < p.frames.length; i++) {
      const f = own(i), src = f.over?.[k]; if (!src) continue;
      if (k === 0) { for (let j = 0; j < src.length; j++) if (src[j] >= 0) paintBase(f, j, src[j]); }
      else { const dst = (f.over![k - 1] ??= new Int32Array(p.w * p.h).fill(-1)); for (let j = 0; j < src.length; j++) if (src[j] >= 0) dst[j] = src[j]; }
    }
    p.layers!.splice(k, 1); for (let i = 0; i < p.frames.length; i++) p.frames[i].over?.splice(k, 1);
    if (!p.layers!.length) { p.layers = undefined; for (const f of p.frames) f.over = undefined; }
    ui.layer = k; changed(true);
  }
  function flattenAll() {
    step('Flattened the layers');
    p.frames = p.frames.map((f) => { const g = flat(p, mo, f); const h = cloneFrame(g); h.over = undefined; owned.add(h); return h; });
    p.layers = undefined; p.base = undefined; ui.layer = 0; changed(true);
  }
  const paintBase = (f: Frame, j: number, v: number) => { put({ p, mo, f, size: 1, round: false, mirrorX: false, mirrorY: false }, j % p.w, Math.floor(j / p.w), v); };

  // ---------- Colours ----------
  function coloursBox() {
    const kids: Node[] = [];
    const sw = (c: [number, number, number]) => el('span', { class: 'home-chip', style: `background:${hexOf(c)}` });
    if (mo.kind === 'registers' || mo.kind === 'ehb' || mo.kind === 'ham') {
      const reg = Math.min(ui.sel % 32 + (mo.kind === 'ehb' ? 0 : ui.sel - ui.sel % 32), (mo.registers ?? 1) - 1);
      const r = mo.kind === 'ehb' && ui.sel >= 32 ? ui.sel - 32 : mo.kind === 'ham' ? Math.min(ui.sel, mo.registers! - 1) : reg;
      const code = p.regs[r] ?? 0, m = mo.m;
      kids.push(el('div', { class: 'small' }, sw(m.rgb(code)), ` Register ${r}: ${hexOf(m.rgb(code))}${mo.kind === 'ehb' ? ` (its half-brite partner is ${r + 32})` : ''}`));
      if (!m.fixed) {
        const max = (1 << m.bits) - 1;
        (['Red', 'Green', 'Blue'] as const).forEach((name, k) => {
          const sh = (2 - k) * m.bits;
          kids.push(slider({ label: `${name} (0-${max})`, min: 0, max, step: 1, get: () => ((p.regs[r] ?? 0) >> sh) & max,
            put: (v) => { stepOnce(`Changed register ${r}`); p.regs[r] = ((p.regs[r] ?? 0) & ~(max << sh)) | (v << sh); refreshPalette(); draw(); persist(); requestTv(); },
            commit: () => refreshConsole(), help: `The register's ${name.toLowerCase()} gun, in the machine's own ${max + 1} steps (${m.label})` }));
        });
      } else kids.push(masterGrid((c) => { step(`Changed register ${r}`); p.regs[r] = c; changed(true); }, code));
      if (mo.kind === 'ham') {
        const max = (1 << m.bits) - 1, pc = m.rgb(ui.fg);
        kids.push(el('div', { class: 'small' }, sw(pc), ` Pen colour ${hexOf(pc)}: any of ${m.size.toLocaleString()}. HAM shows it exactly only where a base colour or a one-gun change from the pixel to its left can make it.`));
        (['Red', 'Green', 'Blue'] as const).forEach((name, k) => {
          const sh = (2 - k) * m.bits;
          kids.push(slider({ label: `Pen ${name.toLowerCase()}`, min: 0, max, step: 1, get: () => (ui.fg >> sh) & max, put: (v) => { ui.fg = (ui.fg & ~(max << sh)) | (v << sh); }, commit: () => { refreshPalette(); refreshConsole(); }, help: 'The pen\'s colour (hold-and-modify paints any colour, with fringes)' }));
        });
      }
      kids.push(el('div', { class: 'keys two' },
        key('Copy to next', false, () => { if (r + 1 < (mo.registers ?? 0)) { step(`Copied register ${r}`); p.regs[r + 1] = p.regs[r]; ui.sel = r + 1; changed(true); } }, 'Copy this colour into the next register'),
        key('Spread to here', false, () => spreadRange(), 'Make the registers between the pen and the background pen a smooth ramp (classic paint-program "spread")')));
    }
    if (mo.kind === 'cga') {
      kids.push(select('Palette', SPEC.cga.palettes.map((q) => [q.id, q.label] as [string, string]), p.cgaPalette ?? 'p1hi', (v) => { step('Changed the CGA palette'); p.cgaPalette = v; changed(true); }, 'CGA\'s fixed four-colour sets: only the background (colour 0) can be any colour'));
      kids.push(el('div', { class: 'small' }, 'Background (colour 0):'), masterGrid((c) => { step('Changed the background'); p.regs[0] = c; changed(true); }, p.regs[0] ?? 0));
      kids.push(el('div', { class: 'keys' }, key('Composite colours (NTSC only)', !!p.cgaComposite, () => { step(p.cgaComposite ? 'Back to the RGB monitor' : 'Seen on a composite TV'); p.cgaComposite = !p.cgaComposite; changed(true); },
        'See the picture as an American composite monitor or TV showed CGA: two pixels make one colour-carrier cycle, so stripes and checks of colours turn into new colours (artefact colours). Off = the RGB monitor (as in Ireland and the UK). Exports follow what you see.')),
        el('div', { class: 'small' }, p.cgaComposite ? 'Composite: NTSC sets only (14.318 MHz dots, 3.58 MHz colour). Try stripes of two palette colours to get new ones.' : 'RGB monitor (the 5153).'));
    }
    if (mo.kind === 'cells') {
      const shared = mo.shared ?? 0;
      const names = mo.sprite ? ['See-through', 'Sprite multicolour 1 (all sprites)', 'Sprite multicolour 2 (all sprites)'] : ['Background (the whole screen)'];
      for (let k = mo.sprite ? 1 : 0; k < shared; k++) kids.push(el('div', { class: 'small' }, `${names[k]}:`), masterGrid((c) => { step('Changed a shared colour'); p.regs[k] = c; changed(true); }, p.regs[k] ?? 0));
      kids.push(el('div', { class: 'small' }, `Pick a pen colour from the strip under the screen. Each ${mo.cell![0]} x ${mo.cell![1]} cell holds ${mo.slots! - shared} colour${mo.slots! - shared > 1 ? 's' : ''} of its own${shared ? ` plus the shared one${shared > 1 ? 's' : ''}` : ''}: a new colour in a full cell takes over the colour used least there (the clash). Right button paints the background.`));
    }
    if (mo.kind === 'zx') kids.push(el('div', { class: 'small' }, 'Pen colours sit in the strip under the screen (0-7 normal, 8-15 BRIGHT). Drawing sets the cell\'s INK, so a new colour recolours everything already inked in that 8 x 8 cell; BRIGHT is one switch for the whole cell. Right button paints PAPER.'),
      el('div', { class: 'keys two' }, key('FLASH pen', ui.flashPen, () => { ui.flashPen = !ui.flashPen; saveUi(); refreshConsole(); }, `Cells you draw in get FLASH: INK and PAPER swap every ${SPEC.flash.zxFields.value} fields (0.32 s), as the 8-bit attribute computer did. Drawing with it off clears FLASH, like FLASH 0.`),
        key('Show flashing', ui.cyclePreview, () => { ui.cyclePreview = !ui.cyclePreview; saveUi(); kickCycles(); refreshConsole(); }, 'Show FLASH working on the screen now')));
    if (mo.kind === 'cells' || mo.kind === 'zx') kids.push(el('div', { class: 'small' }, 'Border:'), masterGrid((c) => { step('Changed the border'); p.border = c; changed(); }, p.border));
    if (mo.master === 'cpc27' && mo.kind === 'registers') {
      const r = Math.min(ui.sel, (mo.registers ?? 1) - 1), fl = p.inkFlash?.[r] ?? -1;
      const sp = p.speedInk ?? SPEC.flash.cpcSpeedInk.value;
      kids.push(el('div', { class: 'small' }, `Flashing ink (INK ${r},a,b): ink ${r} ${fl >= 0 ? `flashes to colour ${fl}` : 'is steady'}. Pick its second colour:`),
        masterGrid((c) => { step(`Ink ${r} flashes`); p.inkFlash ??= new Array(mo.registers).fill(-1); p.inkFlash[r] = c; kickCycles(); changed(true); }, fl),
        el('div', { class: 'keys two' }, key('Steady', fl < 0, () => { if (!p.inkFlash) return; step(`Ink ${r} steady`); p.inkFlash[r] = -1; kickCycles(); changed(true); }, 'This ink stops flashing'),
          key('Show flashing', ui.cyclePreview, () => { ui.cyclePreview = !ui.cyclePreview; saveUi(); kickCycles(); refreshConsole(); }, 'Show the flashing inks working now')),
        slider({ label: 'SPEED INK first (1/50 s)', min: 1, max: 255, step: 1, get: () => sp[0], put: (v) => { stepOnce('SPEED INK'); p.speedInk = [v, (p.speedInk ?? sp)[1]]; }, commit: () => { persist(); kickCycles(); }, help: `How long each flashing ink shows its first colour. ${SPEC.flash.cpcSpeedInk.note}` }),
        slider({ label: 'SPEED INK second (1/50 s)', min: 1, max: 255, step: 1, get: () => sp[1], put: (v) => { stepOnce('SPEED INK'); p.speedInk = [(p.speedInk ?? sp)[0], v]; }, commit: () => { persist(); kickCycles(); }, help: 'How long it shows its second colour' }));
    }
    if (mo.kind === 'registers' || mo.kind === 'ehb') {
      const max = (mo.registers ?? 2) - 1;
      kids.push(el('div', { class: 'small' }, 'Colour cycling: a run of registers rotates, so pixels painted in them seem to move (water, fire, lights, scrolling stripes).'));
      p.cycles.forEach((c, k) => {
        kids.push(el('div', { class: 'home-cycle' },
          slider({ label: `Range ${k + 1} from`, min: 0, max, step: 1, get: () => c.lo, put: (v) => { stepOnce('Changed a cycle'); c.lo = v; persist(); }, commit: () => kickCycles(), help: 'First register of the run' }),
          slider({ label: 'to', min: 0, max, step: 1, get: () => c.hi, put: (v) => { stepOnce('Changed a cycle'); c.hi = v; persist(); }, commit: () => kickCycles(), help: 'Last register of the run' }),
          slider({ label: 'Steps a second', min: 0, max: 60, step: 0.5, get: () => c.rate, put: (v) => { stepOnce('Changed a cycle'); c.rate = v; persist(); }, commit: () => kickCycles(), help: 'How fast the run turns (the IFF file stores it as 16384 = 60 a second)' }),
          el('div', { class: 'keys col3' }, key('On', c.on, () => { step('Switched a cycle'); c.on = !c.on; persist(); kickCycles(); refreshConsole(); }), key('Reverse', c.reverse, () => { step('Reversed a cycle'); c.reverse = !c.reverse; persist(); kickCycles(); refreshConsole(); }),
            key('Remove', false, () => { step('Removed a cycle'); p.cycles.splice(k, 1); persist(); kickCycles(); refreshConsole(); }))));
      });
      kids.push(el('div', { class: 'keys two' },
        key('Add range', false, () => { if (p.cycles.length >= SPEC.cycling.maxRanges) return status('Six ranges at most (as the period programs had).', true); step('Added a cycle'); const a = Math.min(ui.fg, ui.bg), b = Math.max(ui.fg, ui.bg); p.cycles.push({ lo: a, hi: Math.max(a + 1, b), rate: 8, on: true, reverse: false }); persist(); kickCycles(); refreshConsole(); }, 'A new range from the pen to the background pen'),
        key('Cycle on screen', ui.cyclePreview, () => { ui.cyclePreview = !ui.cyclePreview; saveUi(); kickCycles(); refreshConsole(); }, 'Show the cycling now (Tab in the period programs)')));
    }
    // team colours (palette machines)
    if (teamOk(mo) && p.make !== 'screen') {
      kids.push(el('div', { class: 'small' }, p.team ? `Team colours: registers ${p.team.lo} to ${p.team.hi} change with the side (as period strategy games swapped palettes for each player).` : 'Team colours: choose a run of registers that change with each player\'s side.'),
        el('div', { class: 'keys two' },
          key('Team = pen to background', !!p.team, () => { step('Set the team colours'); const a = Math.min(ui.fg, ui.bg), b = Math.max(ui.fg, ui.bg); p.team = { lo: a, hi: Math.max(a, b) }; changed(true); }, 'The registers from the pen to the background pen become the team colours'),
          key('No team colours', false, () => { if (!p.team) return; step('Removed the team colours'); p.team = undefined; ui.side = 'As drawn'; changed(true); }, 'Every colour stays as drawn')),
        ...(p.team ? [select('Show as side', SIDES.map((s) => [s.name, s.name] as [string, string]), ui.side, (v) => { ui.side = v; saveUi(); draw(); refreshPreview(); }, 'See the unit in another side\'s colours (the drawing is not changed)')] : []));
    }
    return fs('Colours', ...kids);
  }
  function masterGrid(on: (code: number) => void, current: number) {
    const m = mo.m, wrap = el('div', { class: 'home-master' });
    for (let k = 0; k < m.size; k++) {
      const c = m.rgb(k);
      wrap.append(el('button', { class: 'home-swatch small' + (k === current ? ' sel' : ''), title: `${m.names?.[k] ?? 'colour ' + k} ${hexOf(c)}`, style: `background:${hexOf(c)}`, onclick: () => on(k) }));
    }
    return wrap;
  }
  function spreadRange() {
    if (mo.m.fixed) return status('This machine\'s colours are fixed: nothing to spread.', true);
    const a = Math.min(ui.fg, ui.bg), b = Math.max(ui.fg, ui.bg);
    if (b - a < 2) return status('Pick a pen and a background pen at least two registers apart.', true);
    step('Spread a ramp');
    const ca = mo.m.rgb(p.regs[a]), cb = mo.m.rgb(p.regs[b]);
    for (let k = a + 1; k < b; k++) { const t = (k - a) / (b - a); p.regs[k] = mo.m.nearest(ca[0] + (cb[0] - ca[0]) * t, ca[1] + (cb[1] - ca[1]) * t, ca[2] + (cb[2] - ca[2]) * t); }
    changed(true);
  }

  // ---------- Copper (Amiga) ----------
  function copperBox() {
    const n = p.copper?.length ?? 0, r = Math.min(mo.kind === 'ehb' && ui.sel >= 32 ? ui.sel - 32 : ui.sel, (mo.registers ?? 1) - 1);
    return fs('Copper',
      el('div', { class: 'small' }, `The 16-bit graphics computer's copper changes colour registers as the picture is drawn, line by line, so a 32-colour screen can have a sky of hundreds of colours. ${n} change${n === 1 ? '' : 's'} now (pink marks at the left). A second change on the same line lands ${SPEC.flash.copperMoveLores.value} low-res pixels later, as one copper MOVE took. IFF files keep only the top line's colours.`),
      slider({ label: 'From line', min: 0, max: p.h - 1, step: 1, get: () => ui.copperFrom, put: (v) => { ui.copperFrom = v; saveUi(); }, help: 'Where the run of colours starts' }),
      slider({ label: 'To line', min: 0, max: p.h - 1, step: 1, get: () => Math.min(ui.copperTo, p.h - 1), put: (v) => { ui.copperTo = v; saveUi(); }, help: 'Where it ends' }),
      slider({ label: 'Every n lines', min: 1, max: 32, step: 1, get: () => ui.copperStep, put: (v) => { ui.copperStep = v; saveUi(); }, help: 'A new colour every so many lines (1 = every line)' }),
      el('div', { class: 'keys two' },
        key(`Copper sky on register ${r}`, false, () => {
          step(`Copper sky on register ${r}`);
          const a = mo.m.rgb(p.regs[r] ?? 0), b = mo.m.rgb(mo.kind === 'ham' ? ui.bg : (p.regs[Math.min(ui.bg, (mo.registers ?? 1) - 1)] ?? 0));
          const y0 = Math.min(ui.copperFrom, ui.copperTo), y1 = Math.min(p.h - 1, Math.max(ui.copperFrom, ui.copperTo));
          p.copper = (p.copper ?? []).filter((m) => !(m.reg === r && m.line >= y0 && m.line <= y1));
          for (let y = y0; y <= y1; y += ui.copperStep) { const t = y1 > y0 ? (y - y0) / (y1 - y0) : 0; p.copper.push({ line: y, reg: r, colour: mo.m.nearest(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t) }); }
          p.copper.sort((x, y) => x.line - y.line); changed(true);
        }, 'Register (the selected one) runs from its own colour at the first line to the background pen\'s colour at the last line'),
        key('Clear this register', false, () => { if (!p.copper) return; step(`Cleared the copper on ${r}`); p.copper = p.copper.filter((m) => m.reg !== r); changed(true); }, 'Remove this register\'s copper changes'),
        key('Clear all', false, () => { if (!p.copper?.length) return; step('Cleared the copper'); p.copper = undefined; changed(true); }, 'Remove every copper change')));
  }

  // ---------- Animation: loops, timing, frames ----------
  let frameBox: HTMLElement | null = null;
  function animBox() {
    const n = columns(p), col = cur % n, sel = [...picked].filter((c) => c < n).sort((a, b) => a - b), chosen = sel.length ? sel : [col];
    const kids: Node[] = [];
    if (p.make === 'tiles') {
      kids.push(el('div', { class: 'small' }, `${p.frames.length} tiles. Click one in the strip under the screen to edit it.`),
        el('div', { class: 'keys three' },
          key('Add tile', false, () => framesOp('Added a tile', insertAfter(n, col, false)), 'A blank tile after this one'),
          key('Copy tile', false, () => framesOp('Copied a tile', insertAfter(n, col, true)), 'A copy of this tile after it'),
          key('Delete', false, () => { if (n > 1) framesOp('Deleted tiles', without(n, new Set(chosen))); }, 'Delete the chosen tiles (map squares using them empty)'),
          key('◀ Move', false, () => { if (chosen[0] > 0) framesOp('Moved tiles', moveTo(n, chosen, chosen[0] - 1), chosen.map((c) => c - 1)); }, 'Move earlier'),
          key('Move ▶', false, () => { if (chosen[chosen.length - 1] < n - 1) framesOp('Moved tiles', moveTo(n, chosen, chosen[0] + 1), chosen.map((c) => c + 1)); }, 'Move later'),
          key('Onion skin', view.onion, () => { view.onion = !view.onion; draw(); refreshConsole(); }, 'See neighbouring tiles faintly')));
      frameBox = fs('Tiles', ...kids); return frameBox;
    }
    const D = dirsOf();
    kids.push(el('div', { class: 'small' }, `${n} frame${n === 1 ? '' : 's'}${D > 1 ? ` in each of ${D} directions` : ''} · frame ${col + 1}${D > 1 ? ` · facing ${dirNames(p.dirs)[Math.floor(cur / n)]}` : ''}${sel.length > 1 ? ` · ${sel.length} chosen` : ''}`));
    if (p.make === 'unit') kids.push(
      select('Directions', [[1, '1 (an effect, an item, a side view)'], [4, '4 (N E S W)'], [5, '5 (N to S; the game mirrors the west side)'], [8, '8 (N NE E SE S SW W NW)']] as [number, string][], p.dirs, (v) => setDirs(v), 'How many facings it has: each is one row of the timeline and the sprite sheet'),
      ...(D > 1 ? [select('Facing', dirNames(p.dirs).map((d, k) => [k, d] as [number, string]), Math.floor(cur / n), (v) => goFrame(v * n + col), 'Which direction you are drawing (↑ ↓ keys)')] : []));
    kids.push(el('div', { class: 'keys three' },
      key('Add frame', false, () => framesOp('Added a frame', insertAfter(n, col, false), [col + 1]), D > 1 ? 'A blank frame after this one, in every direction' : 'A blank frame after this one'),
      key('Copy frame', false, () => framesOp('Copied a frame', insertAfter(n, col, true), [col + 1]), 'A copy of this frame after it (every direction)'),
      key('Delete', false, () => { if (chosen.length < n) framesOp(chosen.length > 1 ? 'Deleted frames' : 'Deleted a frame', without(n, new Set(chosen))); }, 'Delete the chosen frames (every direction)'),
      key('◀ Move', false, () => { if (chosen[0] > 0) framesOp('Moved frames', moveTo(n, chosen, chosen[0] - 1), chosen.map((c) => c - 1)); }, 'Move the chosen frames earlier'),
      key('Move ▶', false, () => { if (chosen[chosen.length - 1] < n - 1) framesOp('Moved frames', moveTo(n, chosen, chosen[0] + 1), chosen.map((c) => c + 1)); }, 'Move the chosen frames later'),
      key('Reverse', false, () => { if (chosen.length > 1) framesOp('Reversed frames', reversed(n, chosen), chosen); }, 'Play the chosen frames backwards'),
      key('Copy chosen', false, () => { clip = { frames: Array.from({ length: D }, (_, d) => chosen.map((c) => cloneFrame(p.frames[d * n + c]))), holds: chosen.map((c) => holdOf(p, c)) }; status(`COPIED ${chosen.length} FRAME${chosen.length > 1 ? 'S' : ''}${D > 1 ? ' IN EVERY DIRECTION' : ''}`); refreshConsole(); }, 'Remember the chosen frames to paste'),
      key('Paste after', false, () => pasteFrames(), clip ? `Paste the ${clip.holds.length} copied frames after this one` : 'Copy some frames first'),
      key('Onion skin', view.onion, () => { view.onion = !view.onion; draw(); refreshConsole(); }, 'See the frames before (red) and after (green), faintly, while you draw')));
    if (view.onion) kids.push(
      slider({ label: 'Onion before', min: 0, max: 3, step: 1, get: () => ui.onionBefore, put: (v) => { ui.onionBefore = v; saveUi(); draw(); }, help: 'How many frames before this one show (red)' }),
      slider({ label: 'Onion after', min: 0, max: 3, step: 1, get: () => ui.onionAfter, put: (v) => { ui.onionAfter = v; saveUi(); draw(); }, help: 'How many frames after this one show (green)' }),
      el('div', { class: 'keys two' },
        key('Tint', ui.onionTint, () => { ui.onionTint = !ui.onionTint; saveUi(); draw(); refreshConsole(); }, 'Before in red, after in green'),
        key('Wrap round the loop', ui.onionWrap, () => { ui.onionWrap = !ui.onionWrap; saveUi(); draw(); refreshConsole(); }, 'The first frame of a loop sees its last frame (for seamless loops)')));
    kids.push(slider({ label: chosen.length > 1 ? `Hold the ${chosen.length} chosen (1/50 s)` : 'Hold this frame (1/50 s)', min: 1, max: 50, step: 1, get: () => holdOf(p, chosen[0]),
      put: (v) => { stepOnce('Changed the timing'); p.holds ??= Array.from({ length: n }, (_, c) => holdOf(p, c)); for (const c of chosen) p.holds[c] = v; }, commit: () => { persist(); refreshStrip(); refreshPreview(); },
      help: 'How long this frame stays on screen, in TV fields (50 a second): hold key poses longer for snap. Period games changed frame every 1 to 6 fields.' }),
      slider({ label: 'Hold every frame (1/50 s)', min: 1, max: 50, step: 1, get: () => p.hold, put: (v) => { stepOnce('Changed the timing'); p.hold = v; p.holds = undefined; }, commit: () => { persist(); refreshConsole(); refreshStrip(); },
        help: `Set every frame to the same hold: 1 = 50 a second, 2 = 25, 4 = 12.5, 6 = 8.3. Now ${(50 / p.hold).toFixed(1)} a second.` }),
      el('div', { class: 'keys two' }, key(playing ? 'Stop (P)' : 'Play (P)', playing, () => playing ? stopPlay() : startPlay(), 'Play the loop you are in, on the screen (the Preview box plays while you draw)', 'red')));
    // named loops
    const tags = p.tags ?? [];
    kids.push(el('div', { class: 'small' }, tags.length ? 'Named loops (each becomes its own animation in Unity). Tick a loop when it is finished.' : 'Named loops: choose frames in the timeline (Shift-click), then New loop. Each becomes its own animation in Unity.'));
    const list = el('div', { class: 'home-loops' });
    tags.forEach((t, k) => {
      const blankIn = Array.from({ length: D }, (_, d) => d).some((d) => { for (let c = t.from; c <= t.to; c++) if (isBlank(p, mo, p.frames[d * n + c])) return true; return false; });
      const tick = el('input', { type: 'checkbox', checked: !!t.done, title: blankIn ? 'Tick when finished (some frames are still blank)' : 'Tick when finished' }) as HTMLInputElement;
      tick.onchange = () => { step(tick.checked ? `Ticked ${t.name}` : `Unticked ${t.name}`); t.done = tick.checked; changed(true); };
      const mode = el('select', { title: 'Loop: round and round. Ping-pong: forwards then back. Once: plays and stops on the last frame.' }, ...(['loop', 'pingpong', 'once'] as const).map((m) => el('option', { value: m, textContent: m === 'pingpong' ? 'ping-pong' : m, selected: t.mode === m }))) as HTMLSelectElement;
      mode.onchange = () => { step(`${t.name}: ${mode.value}`); t.mode = mode.value as Tag['mode']; changed(true); };
      list.append(el('div', { class: 'home-loop' + (col >= t.from && col <= t.to ? ' on' : '') },
        tick, textIn(t.name, (v) => { step('Renamed a loop'); t.name = v || t.name; changed(true); }, `Frames ${t.from + 1} to ${t.to + 1}${blankIn ? ' (some still blank)' : ''}`), mode,
        key('Go', false, () => { picked = new Set(Array.from({ length: t.to - t.from + 1 }, (_, i) => t.from + i)); ui.previewLoop = k; goFrame(cur - col + t.from); refreshConsole(); }, 'Go to its first frame and choose its frames'),
        key('✕', false, () => { step(`Removed the loop ${t.name}`); tags.splice(k, 1); if (!tags.length) p.tags = undefined; changed(true); }, 'Remove the name (the frames stay)')));
    });
    if (tags.length) kids.push(list);
    if (tags.length && p.tags!.some((t) => t.done !== undefined)) { const done = tags.filter((t) => t.done).length; kids.push(el('div', { class: 'small' }, `${done} of ${tags.length} loops ticked as finished.`)); }
    kids.push(el('div', { class: 'keys two' },
      key('New loop from chosen', false, () => { step('Added a loop'); (p.tags ??= []).push({ name: `Loop ${tags.length + 1}`, from: chosen[0], to: chosen[chosen.length - 1], mode: 'loop', done: false }); p.tags.sort((a, b) => a.from - b.from); changed(true); }, 'The chosen frames become a named loop'),
      ...(p.make === 'unit' && mirrorPlan(D).length ? [key('Make the west side', false, () => mirrorWest(), `Make ${D === 8 ? 'SW, W and NW from SE, E and NE' : 'W from E'} by mirroring (every frame; they stay editable). Saves drawing almost half the directions.`)] : [])));
    frameBox = fs('Animation', ...kids); return frameBox;
  }
  function refreshFrameBox() { if (frameBox && frameBox.isConnected) { const nb = animBox(); frameBox.replaceWith(nb); } }
  function pasteFrames() {
    if (!clip) return status('Copy some frames first (Copy chosen).', true);
    const n = columns(p), col = cur % n, D = dirsOf(), m = clip.holds.length;
    step(`Pasted ${m} frame${m > 1 ? 's' : ''}`);
    const order: Col[] = []; for (let k = 0; k < n; k++) { order.push({ old: k }); if (k === col) for (let i = 0; i < m; i++) order.push({ like: col }); }
    reorder(p, mo, order);
    const n2 = columns(p);
    for (let d = 0; d < D; d++) for (let i = 0; i < m; i++) { const f = cloneFrame((clip.frames[d] ?? clip.frames[0])[i]); p.frames[d * n2 + col + 1 + i] = f; owned.add(f); }
    if (p.holds || clip.holds.some((h) => h !== p.hold)) { p.holds ??= Array.from({ length: n2 }, (_, c) => holdOf(p, c)); clip.holds.forEach((h, i) => { p.holds![col + 1 + i] = h; }); }
    cur = Math.floor(cur / n) * n2 + col + 1; picked = new Set(Array.from({ length: m }, (_, i) => col + 1 + i)); changed(true);
  }
  function setDirs(d: number) {
    step(`${d} direction${d > 1 ? 's' : ''}`);
    const n = perDir(p), old = p.frames;
    p.dirs = d; p.frames = [];
    for (let k = 0; k < d * n; k++) p.frames.push(old[k] ? old[k] : blankFrame(p, mo));
    for (const q of p.points ?? []) { q.at = q.at.slice(0, d * n); while (q.at.length < d * n) q.at.push(null); }
    cur = 0; ui.dir = 0; changed(true);
  }
  function mirrorWest() {
    const D = dirsOf(), n = columns(p);
    step('Made the west side by mirroring');
    for (const [from, to] of mirrorPlan(D)) for (let c = 0; c < n; c++) {
      const f = mirrored(p, mo, p.frames[from * n + c]); p.frames[to * n + c] = f; owned.add(f);
      for (const q of p.points ?? []) { const v = q.at[from * n + c]; q.at[to * n + c] = v ? { ...v, x: p.w - (v.x + (v.w ?? 1)) } : null; }
    }
    changed(true); status(`WEST SIDE MADE BY MIRRORING · ${mirrorPlan(D).length * n} FRAMES · TOUCH UP ANYTHING THAT SHOULDN'T FLIP (A SWORD HAND, WRITING)`);
  }

  // ---------- Preview (plays while you draw) ----------
  let previewEl: HTMLCanvasElement | null = null, previewRaf = 0, walk = { x: 0, y: 0 }, walkMap: { img: HTMLCanvasElement; w: number; h: number } | null = null, walkKey = '';
  function previewBox() {
    const c = el('canvas', { title: 'The loop you are in, at its real speed. Keep drawing: it updates as you go.' }) as HTMLCanvasElement;
    previewEl = c;
    const maps = kit ? kit.folders.flatMap((f, fi) => f.items.map((it, ii) => ({ it, key: `${fi}:${ii}` }))).filter((x) => x.it.project.make === 'tiles' && x.it.project.map) : [];
    const box = fs('Preview', el('div', { class: 'home-preview' }, c),
      el('div', { class: 'keys three' },
        key('Play', ui.previewOn, () => { ui.previewOn = !ui.previewOn; saveUi(); refreshConsole(); }, 'Play the loop here while you draw'),
        key('Smaller', false, () => { ui.previewZoom = Math.max(1, ui.previewZoom - 1); saveUi(); }, 'Show it smaller'),
        key('Bigger', false, () => { ui.previewZoom = Math.min(8, ui.previewZoom + 1); saveUi(); }, 'Show it bigger')),
      ...(p.make === 'unit' && maps.length ? [select('Walk on map', [['', 'Off'], ...maps.map((m) => [m.key, m.it.name] as [string, string])], ui.walkOn, (v) => { ui.walkOn = v; walkKey = ''; saveUi(); }, 'Walk the unit across one of the kit\'s maps in the way it is facing, to judge its size and colours against the ground')] : []),
      el('div', { class: 'small' }, p.make === 'tiles' ? 'Tile sets: the preview shows this tile. Use Build the map to see them together.' : 'Plays the named loop you are in (or every frame) with each frame\'s own hold.'));
    cancelAnimationFrame(previewRaf); const t0 = performance.now();
    const tick = () => {
      if (!previewEl || !previewEl.isConnected) return;
      if (root.offsetParent && (ui.previewOn || !previewEl.width)) drawPreview((performance.now() - t0) / 1000);
      previewRaf = requestAnimationFrame(tick);
    };
    previewRaf = requestAnimationFrame(tick);
    return box;
  }
  let lastPreview = '';
  function refreshPreview() { lastPreview = ''; }
  function drawPreview(t: number) {
    const c = previewEl!; const P = shown();
    const n = columns(p), col = cur % n, base = cur - col;
    let k = cur;
    if (ui.previewOn && p.make !== 'tiles') { const tg = tagAt(p, col); k = base + colAt(sequence(p, tg), t, tg?.mode === 'once'); }
    const z = ui.previewZoom, w = Math.round(p.w * mo.par * z), h = p.h * z;
    const key2 = `${k}|${z}|${ui.side}|${Math.floor(t * 50)}`;
    if (ui.walkOn && p.make === 'unit' && kit) {
      const [fi, ii] = ui.walkOn.split(':').map(Number), it = kit.folders[fi]?.items[ii];
      if (it) {
        if (walkKey !== ui.walkOn) { const mp = { ...it.project, regs: kit.regs }; const img = mapImage(mp, mo, { seen: false, zoom: 1 }); const cv = document.createElement('canvas'); cv.width = img.width; cv.height = img.height; cv.getContext('2d')!.putImageData(img, 0, 0); walkMap = { img: cv, w: img.width, h: img.height }; walkKey = ui.walkOn; }
        const VW = Math.min(walkMap!.w, Math.max(p.w * 5, 120)), VH = Math.min(walkMap!.h, Math.max(p.h * 4, 90));
        c.width = Math.round(VW * mo.par * z); c.height = VH * z;
        const pg = c.getContext('2d')!; pg.imageSmoothingEnabled = false;
        const D = dirsOf(), d = Math.floor(cur / n), ang = (D === 8 ? d * 45 : D === 4 ? d * 90 : 90) * Math.PI / 180, sp = 12 / 60;
        if (ui.previewOn) { walk.x = (walk.x + Math.sin(ang) * sp * 60 / 60 + walkMap!.w) % walkMap!.w; walk.y = (walk.y - Math.cos(ang) * sp * 60 / 60 + walkMap!.h) % walkMap!.h; }
        const ox = walk.x - VW / 2, oy = walk.y - VH / 2;
        for (const dx of [-walkMap!.w, 0, walkMap!.w]) for (const dy of [-walkMap!.h, 0, walkMap!.h]) pg.drawImage(walkMap!.img, (dx - ox) * mo.par * z, (dy - oy) * z, walkMap!.w * mo.par * z, walkMap!.h * z);
        pg.drawImage(bitmapOf(renderFrame(P, mo, flat(P, mo, p.frames[k]), t, true)), (VW / 2 - p.w / 2) * mo.par * z, (VH / 2 - p.h / 2) * z, w, h);
        return;
      }
    }
    if (key2 === lastPreview && !animatedColours()) return; lastPreview = key2;
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    const pg = c.getContext('2d')!; pg.imageSmoothingEnabled = false; pg.clearRect(0, 0, w, h);
    pg.drawImage(bitmapOf(renderFrame(P, mo, flat(P, mo, p.frames[k]), animatedColours() ? t : 0, p.transparent0)), 0, 0, w, h);
  }

  // ---------- Points ----------
  let pointsEl: HTMLElement | null = null;
  function pointsBox() {
    const pts = p.points ?? [];
    const kids: Node[] = [el('div', { class: 'small' }, 'Mark the feet (Pivot), a gun\'s muzzle, a hand or a hit box on each frame (Points tool, O). They go into the Unity export: the Pivot sets each sprite\'s pivot; the others come with the prefab (MolkeFKIC Points). Right click clears one.')];
    pts.forEach((q, k) => kids.push(el('div', { class: 'home-loop' + (k === ui.point ? ' on' : '') },
      key(k === ui.point && ui.tool === 'point' ? '●' : '○', k === ui.point && ui.tool === 'point', () => { ui.point = k; ui.tool = 'point'; refreshConsole(); draw(); }, 'Mark this one (Points tool)'),
      textIn(q.name, (v) => { step('Renamed a point'); q.name = v || q.name; changed(true); }, q.at[cur] ? `On this frame at ${q.at[cur]!.x}, ${q.at[cur]!.y}` : 'Not marked on this frame'),
      key(q.box ? 'Box' : 'Point', q.box, () => { step('Changed a point'); q.box = !q.box; changed(true); }, 'A point (click) or a box (drag)'),
      key('All', false, () => { const v = q.at[cur]; if (!v) return; const n = columns(p), col = cur % n, t = tagAt(p, col), lo = t ? t.from : 0, hi = t ? t.to : n - 1, base = cur - col; step(`Copied ${q.name} along the loop`); for (let c = lo; c <= hi; c++) q.at[base + c] = { ...v }; changed(); }, 'Copy this frame\'s mark to every frame of this loop (this direction)'),
      key('✕', false, () => { step(`Removed ${q.name}`); pts.splice(k, 1); ui.point = Math.max(0, ui.point - 1); changed(true); }, 'Remove this point'))));
    kids.push(el('div', { class: 'keys two' }, key('Add point', false, () => { step('Added a point'); (p.points ??= []).push({ name: pts.length ? `Point ${pts.length + 1}` : 'Pivot', box: false, at: p.frames.map(() => null) }); ui.point = p.points.length - 1; ui.tool = 'point'; changed(true); }, 'A new point to mark on the frames'),
      key('Add hit box', false, () => { step('Added a hit box'); (p.points ??= []).push({ name: 'Hit box', box: true, at: p.frames.map(() => null) }); ui.point = p.points.length - 1; ui.tool = 'point'; changed(true); }, 'A box to drag on the frames')));
    pointsEl = fs('Points', ...kids); return pointsEl;
  }
  function refreshPointsBox() { if (pointsEl && pointsEl.isConnected) pointsEl.replaceWith(pointsBox()); }

  // ---------- Move (Deluxe Paint's Move dialog) ----------
  function moveBox() {
    const m = ui.move, upd = (f: (v: number) => void) => (v: number) => { f(v); saveUi(); };
    return fs('Move',
      el('div', { class: 'small' }, `Fly, spin and grow the brush over a run of frames, starting at this frame and where the brush was picked up (the classic paint programs' Move). ${animBrush ? 'The animated brush plays its cels as it goes.' : ''} Frames are added at the end if needed.`),
      slider({ label: 'Frames', min: 2, max: 100, step: 1, get: () => m.frames, put: upd((v) => { m.frames = v; }), help: 'How many frames the move lasts' }),
      slider({ label: 'Across (pixels)', min: -640, max: 640, step: 1, get: () => m.dx, put: upd((v) => { m.dx = v; }), help: 'Travel across over the whole move' }),
      slider({ label: 'Down (pixels)', min: -512, max: 512, step: 1, get: () => m.dy, put: upd((v) => { m.dy = v; }), help: 'Travel down over the whole move' }),
      slider({ label: 'Spin X (degrees)', min: -1080, max: 1080, step: 15, get: () => m.spinX, put: upd((v) => { m.spinX = v; }), help: 'Tip forward over the top (with perspective)' }),
      slider({ label: 'Spin Y (degrees)', min: -1080, max: 1080, step: 15, get: () => m.spinY, put: upd((v) => { m.spinY = v; }), help: 'Turn round like a revolving sign (with perspective)' }),
      slider({ label: 'Spin Z (degrees)', min: -1080, max: 1080, step: 15, get: () => m.spinZ, put: upd((v) => { m.spinZ = v; }), help: 'Spin flat on the screen' }),
      slider({ label: 'Size at start', min: 0.05, max: 4, step: 0.05, get: () => m.scaleFrom, put: upd((v) => { m.scaleFrom = v; }), help: '1 = as picked up' }),
      slider({ label: 'Size at end', min: 0.05, max: 4, step: 0.05, get: () => m.scaleTo, put: upd((v) => { m.scaleTo = v; }), help: '1 = as picked up' }),
      slider({ label: 'Perspective depth', min: 1.2, max: 20, step: 0.1, get: () => m.depth, put: upd((v) => { m.depth = v; }), help: 'Smaller = stronger perspective while spinning' }),
      select('Ease', [['none', 'Even speed'], ['in', 'Slow start'], ['out', 'Slow finish'], ['both', 'Slow start and finish']] as [MoveOpts['ease'], string][], m.ease, (v) => { m.ease = v; saveUi(); }, 'How the move speeds up and slows down'),
      el('div', { class: 'keys two' }, key('Apply the move', false, () => applyMove(), 'Stamp the brush on each frame of the move (Ctrl+Z takes it all back)', 'red')));
  }
  function applyMove() {
    const b0 = curBrush(); if (!b0) return;
    if (p.make === 'tiles') return status('Move works on screens and units.', true);
    const m = ui.move, n = columns(p), col = cur % n, need = col + m.frames - n;
    step('Applied a move');
    if (need > 0) { const o: Col[] = []; for (let k = 0; k < n; k++) o.push({ old: k }); for (let i = 0; i < need; i++) o.push({ like: n - 1 }); reorder(p, mo, o); }
    const n2 = columns(p), base = Math.floor(cur / n) * n2, cx = Math.round((brushAt.x + brushAt.x1) / 2), cy = Math.round((brushAt.y + brushAt.y1) / 2);
    cur = base + col;
    for (let k = 0; k < m.frames; k++) {
      const src = animBrush ? animBrush[(abCel + k) % animBrush.length] : b0;
      const st = moveStep(src, m, k);
      const idx = base + col + k, f = own(idx);
      const c: Ctx = { p, mo, f, size: 1, round: false, mirrorX: false, mirrorY: false };
      if (layerOn()) { f.over ??= (p.layers ?? []).map(() => null); c.layer = (f.over[ui.layer - 1] ??= new Int32Array(p.w * p.h).fill(-1)); }
      stamp(c, st.brush, cx + st.ox, cy + st.oy);
    }
    changed(true); status(`MOVE APPLIED · ${m.frames} FRAMES FROM FRAME ${col + 1}`);
  }

  function mapBox() {
    const m = p.map!;
    const fit = () => { p.map = { ...m, tiles: new Array(m.w * m.h).fill(-1), flags: new Array(m.w * m.h).fill(0), layers: m.layers?.map((l) => ({ ...l, tiles: new Array(m.w * m.h).fill(-1), flags: new Array(m.w * m.h).fill(0) })) }; };
    const layerNames = ['Ground', ...(m.layers ?? []).map((l) => l.name)];
    return fs('Tile map',
      el('div', { class: 'keys two' },
        key('Paint tiles', view.mode === 'pixels', () => { view.mode = 'pixels'; view.zoom = 1; view.panX = view.panY = 0; draw(); refreshConsole(); }, 'Draw the pixels of the tile picked in the strip'),
        key('Build the map', view.mode === 'map', () => { view.mode = 'map'; view.zoom = 1; view.panX = view.panY = 0; draw(); refreshConsole(); }, 'Click to place the picked tile; right click empties a square')),
      el('div', { class: 'small' }, `Map ${m.w} x ${m.h} tiles (${m.w * p.w} x ${m.h * p.h} pixels). Placing tile ${ui.mapTile}.`),
      el('div', { class: 'keys three' },
        key('Place', ui.mapTool === 'place', () => { ui.mapTool = 'place'; saveUi(); refreshConsole(); refreshStrip(); }, 'Click places the picked tile; right click empties'),
        key('Flip ↔', ui.mapTool === 'flipx', () => { ui.mapTool = 'flipx'; saveUi(); refreshConsole(); }, 'Click a placed tile to flip it left to right'),
        key('Flip ↕', ui.mapTool === 'flipy', () => { ui.mapTool = 'flipy'; saveUi(); refreshConsole(); }, 'Click a placed tile to flip it top to bottom'),
        key('Turn ↻', ui.mapTool === 'turn', () => { ui.mapTool = 'turn'; saveUi(); refreshConsole(); }, 'Click a placed tile to turn it a quarter (square tiles)'),
        key('Auto edges', ui.mapTool === 'auto', () => { ui.mapTool = 'auto'; saveUi(); refreshConsole(); refreshStrip(); }, 'Paint ground and the right edge tiles are chosen from a 16-tile edge set'),
        key('Add edge set', false, () => { framesOp('Added an edge set', [...Array.from({ length: columns(p) }, (_, k) => ({ old: k } as Col)), ...Array.from({ length: 16 }, () => ({ like: 0 } as Col))]); ui.autoFirst = columns(p) - 16; ui.mapTool = 'auto'; saveUi(); refreshConsole(); refreshStrip(); }, '16 blank tiles at the end in the edge-set order (tile = first + N 1 + E 2 + S 4 + W 8): draw them, then paint with Auto edges')),
      ...(ui.mapTool === 'auto' ? [slider({ label: 'Edge set starts at tile', min: 0, max: Math.max(0, p.frames.length - 16), step: 1, get: () => ui.autoFirst, put: (v) => { ui.autoFirst = v; saveUi(); }, commit: () => refreshStrip(), help: 'The first of 16 tiles in edge-set order (marked * in the strip). Tile first + 15 is the middle; first + 0 a patch on its own.' })] : []),
      select('Map layer', layerNames.map((nm, k) => [k, nm] as [number, string]), Math.min(ui.mapLayer, layerNames.length - 1), (v) => { ui.mapLayer = v; saveUi(); refreshConsole(); }, 'Which layer you place on: Ground first, then layers drawn over it (roads, trees, buildings)'),
      el('div', { class: 'keys two' },
        key('Add map layer', false, () => { step('Added a map layer'); (m.layers ??= []).push({ name: `Layer ${(m.layers?.length ?? 0) + 1}`, tiles: new Array(m.w * m.h).fill(-1), flags: new Array(m.w * m.h).fill(0) }); ui.mapLayer = m.layers.length; changed(true); }, 'A new layer over the ground (see-through where empty)'),
        key('Delete map layer', false, () => { if (ui.mapLayer < 1 || !m.layers) return; step('Deleted a map layer'); m.layers.splice(ui.mapLayer - 1, 1); if (!m.layers.length) m.layers = undefined; ui.mapLayer = 0; changed(true); }, 'Delete the chosen map layer (not Ground)')),
      slider({ label: 'Map width (tiles)', min: 1, max: 128, step: 1, get: () => m.w, put: (v) => { stepOnce('Map size'); remap(v, p.map!.h); }, commit: () => refreshConsole(), help: 'Tiles across' }),
      slider({ label: 'Map height (tiles)', min: 1, max: 128, step: 1, get: () => m.h, put: (v) => { stepOnce('Map size'); remap(p.map!.w, v); }, commit: () => refreshConsole(), help: 'Tiles down' }),
      el('div', { class: 'keys two' }, key('Fill map with tile', false, () => { step('Filled the map'); const L = ui.mapLayer > 0 ? m.layers?.[ui.mapLayer - 1] : null; (L ? L.tiles : m.tiles).fill(ui.mapTile); if (L) L.flags.fill(0); else if (m.flags) m.flags.fill(0); draw(); persist(); }, 'Every square of this layer becomes the picked tile'), key('Empty map', false, () => { step('Emptied the map'); fit(); draw(); persist(); }, 'Every square of every layer empty')));
  }
  function remap(w: number, h: number) {
    const m = p.map!, re = (a: number[], fillV: number) => { const t = new Array(w * h).fill(fillV); for (let j = 0; j < Math.min(h, m.h); j++) for (let i = 0; i < Math.min(w, m.w); i++) t[j * w + i] = a[j * m.w + i] ?? fillV; return t; };
    p.map = { w, h, tiles: re(m.tiles, -1), flags: re(m.flags ?? [], 0), layers: m.layers?.map((l) => ({ name: l.name, tiles: re(l.tiles, -1), flags: re(l.flags, 0) })) }; draw(); persist();
  }

  // ---------- picture in ----------
  const fileIn = el('input', { type: 'file', accept: 'image/*', hidden: true }) as HTMLInputElement;
  const projIn = el('input', { type: 'file', accept: '.fkichome,.json', hidden: true }) as HTMLInputElement;
  const turnIn = el('input', { type: 'file', accept: 'image/png,image/*', multiple: true, hidden: true }) as HTMLInputElement;
  root.append(fileIn, projIn, turnIn, kitIn, refIn);
  fileIn.onchange = async () => { const f = fileIn.files?.[0]; fileIn.value = ''; if (f) await importPicture(f); };
  projIn.onchange = async () => { const f = projIn.files?.[0]; projIn.value = ''; if (!f) return; try { load(readProjectJson(await f.text())); } catch (e) { status((e as Error).message, true); } };
  turnIn.onchange = async () => { const fl = Array.from(turnIn.files ?? []); turnIn.value = ''; if (fl.length) await importTurnaround(fl); };
  monitor.addEventListener('dragover', (e) => { e.preventDefault(); });
  monitor.addEventListener('drop', (e) => { e.preventDefault(); const f = e.dataTransfer?.files?.[0]; if (!f) return; if (/\.(fkichome|json)$/i.test(f.name)) f.text().then((t) => load(readProjectJson(t))).catch((er) => status(er.message, true)); else if (/\.fkickit$/i.test(f.name)) f.text().then((t) => useKit(readKitJson(t))).catch((er) => status(er.message, true)); else void importPicture(f); });
  async function importPicture(f: File) {
    try {
      const bmp = await createImageBitmap(f);
      const img = fitInto(bmp, bmp.width, bmp.height, p.w, p.h, mo.par, ui.cover);
      step(`Brought in ${f.name}`);
      const fr = convert(p, mo, img, { dither: ui.dither, newPalette: ui.newPalette, strength: ui.strength }); if (p.layers?.length) fr.over = p.layers.map(() => null);
      p.frames[cur] = fr; owned.add(fr);
      status(`PICTURE IN · ${f.name.toUpperCase()} · MADE TO ${mo.machine.toUpperCase()} ${mo.label.toUpperCase()}`);
      changed(true);
    } catch (e) { status(`Couldn't read that picture: ${(e as Error).message}`, true); }
  }
  /** Blender turnaround: the rendered pictures sorted into directions and frames, every one made to obey the machine
   *  with one palette chosen from all of them. */
  async function importTurnaround(files: File[]) {
    if (p.make !== 'unit') return status('Turnarounds go into a unit (Unit / sprite, or a kit folder of characters or moving items).', true);
    try {
      const D = dirsOf(), sorted = sortTurnaround(files, D), per = Math.max(1, ...sorted.map((s) => s.length));
      status(`TURNAROUND · READING ${files.length} PICTURES…`);
      const imgs: ImageData[][] = [];
      for (const s of sorted) { const row: ImageData[] = []; for (const f of s) { const bmp = await createImageBitmap(f); row.push(fitInto(bmp, bmp.width, bmp.height, p.w, p.h, mo.par, false)); } imgs.push(row); }
      step(`Brought in a ${D}-direction turnaround`);
      if (ui.newPalette && (mo.kind === 'registers' || mo.kind === 'ehb' || mo.kind === 'ham')) {
        const all = imgs.flat(), cols = Math.min(all.length, 16), mosaic = new ImageData(p.w * cols, p.h * Math.ceil(all.length / cols));
        all.forEach((im, i) => { const ox = (i % cols) * p.w, oy = Math.floor(i / cols) * p.h; for (let y = 0; y < p.h; y++) mosaic.data.set(im.data.subarray(y * p.w * 4, (y + 1) * p.w * 4), ((oy + y) * mosaic.width + ox) * 4); });
        const tmp = { ...p, w: mosaic.width, h: mosaic.height }; convert(tmp, mo, mosaic, { dither: 'none', newPalette: true, strength: 0 }); p.regs = tmp.regs;
      }
      const tags = p.tags; p.frames = [];
      for (let d = 0; d < D; d++) for (let c = 0; c < per; c++) { const im = imgs[d]?.[c]; const fr = im ? convert(p, mo, im, { dither: ui.dither, newPalette: false, strength: ui.strength }) : blankFrame(p, mo); if (p.layers?.length) fr.over = p.layers.map(() => null); p.frames.push(fr); }
      p.holds = undefined; p.tags = tags?.filter((t) => t.from < per).map((t) => ({ ...t, to: Math.min(t.to, per - 1) }));
      if (!p.tags?.length) p.tags = [{ name: 'Turn', from: 0, to: per - 1, mode: 'loop', done: false }];
      for (const q of p.points ?? []) q.at = p.frames.map(() => null);
      cur = 0; owned = new WeakSet(); changed(true);
      status(`TURNAROUND IN · ${D} DIRECTIONS x ${per} FRAMES · MADE TO ${mo.machine.toUpperCase()} · NOW CLEAN IT UP BY HAND, AS THE PERIOD ARTISTS DID`);
    } catch (e) { status(`Couldn't read the turnaround: ${(e as Error).message}`, true); }
  }
  function importBox() {
    return fs('Picture in',
      el('div', { class: 'small' }, `Bring in a photo, a render or a drawing (or drop it on the screen): it is made to obey this machine. Ctrl+Z puts the frame back.${kit ? ' In a kit, a new palette changes the whole kit\'s palette.' : ''}`),
      select('Dither', [['none', 'None (nearest colour)'], ['ordered', 'Ordered (4 x 4 pattern, the period look)'], ['diffusion', 'Error diffusion (Floyd-Steinberg, 1976)']] as [Dither, string][], ui.dither, (v) => { ui.dither = v; saveUi(); }, 'How in-between colours are faked with patterns of the machine\'s colours'),
      slider({ label: 'Dither strength', min: 0, max: 1.5, step: 0.05, get: () => ui.strength, put: (v) => { ui.strength = v; saveUi(); }, help: '0 = no pattern, 1 = normal' }),
      el('div', { class: 'keys col3' },
        key('New palette', ui.newPalette, () => { ui.newPalette = !ui.newPalette; saveUi(); refreshConsole(); }, 'Choose the best colour registers for this picture (median cut), or keep the palette you have'),
        key('Fill frame', ui.cover, () => { ui.cover = !ui.cover; saveUi(); refreshConsole(); }, 'On: the picture fills the canvas (edges cropped). Off: all of it fits (bars)'),
        key('Open picture…', false, () => fileIn.click(), 'Bring in a picture file', 'red')),
      el('div', { class: 'small' }, 'Blender turnaround: render your model from every direction with the script, then bring all the pictures in at once. Period strategy games pre-rendered their units this way and cleaned them up by hand.'),
      el('div', { class: 'keys two' },
        key('Turnaround from Blender…', false, () => turnIn.click(), 'Pick every picture the script rendered (dir00_f000.png ...): they are sorted into directions and frames for this unit'),
        key('Get the Blender script', false, () => out(new TextEncoder().encode(blenderScript(p.make === 'unit' && p.dirs >= 8 ? 8 : 4, Math.max(64, Math.min(512, p.w * 4)))), 'molkefkic_turnaround.py', 'BLENDER SCRIPT'), 'A Python script for Blender (Scripting tab > Open > Run Script) that renders the selected model from every direction')));
  }

  // ---------- display ----------
  function displayBox() {
    return fs('Display',
      el('div', { class: 'keys col3' },
        key('Pixels', view.mode !== 'tv', () => { view.mode = p.make === 'tiles' && view.mode === 'map' ? 'map' : 'pixels'; draw(); refreshConsole(); }, 'The machine\'s own pixels, crisp, at their true shape. Draw here.'),
        key('TV view', view.mode === 'tv', () => { view.mode = 'tv'; tvImage = null; draw(); requestTv(); refreshConsole(); }, 'The screen as the period set showed it: run through the TV Chain\'s own engine (signal, PAL, the set\'s tube)'),
        key('Open in TV Chain', false, () => sendToChain(), 'Send this screen to the TV CHAIN tab as a signal, to try every stage and export video'),
        key('Reset view', false, () => { ui.conn = 'rf'; ui.scanGap = DEFAULT_VIEW.scanGap; ui.snrDb = DEFAULT_VIEW.snrDb; saveUi(); tvImage = null; requestTv(); refreshConsole(); }, 'Put the TV view\'s connection, scan line gaps and aerial signal back to how they start')),
      ...(mo.pc ? [el('div', { class: 'small' }, 'PC screens went to their own RGB monitor (no PAL, no TV).')] : [
        select('Connection', CONNECTIONS.map(([c, l]) => [c, l] as [Connection, string]), ui.conn, (v) => { ui.conn = v; saveUi(); requestTv(); refreshConsole(); }, CONNECTIONS.map((c) => `${c[1]}: ${c[2]}`).join('\n')),
        slider({ label: 'Scan line gaps', min: 0, max: 0.8, step: 0.05, get: () => ui.scanGap, put: (v) => { ui.scanGap = v; saveUi(); }, commit: () => requestTv(), help: `A 50 Hz picture that isn't interlaced puts every field on the same lines, so dark gaps show between them. ${SPEC.display.rgbScanGap.standIn}` }),
        ...(ui.conn === 'rf' ? [slider({ label: 'Aerial signal (dB)', min: 25, max: 55, step: 1, get: () => ui.snrDb, put: (v) => { ui.snrDb = v; saveUi(); }, commit: () => requestTv(), help: `Lower = more snow. ${SPEC.display.rfSnrDb.standIn}` })] : [])]),
    );
  }
  function sendToChain() {
    if (!opts.toChain) return status('The TV Chain tab is not available here.', true);
    opts.toChain(`${p.name} (${mo.machine})`, toSignal(palFrame(shown(), mo, cur, cycleNow())));
  }

  // ---------- export ----------
  function exportBox() {
    const sh = ui.shape;
    const one = frameImage(p, mo, cur, 0, sh);
    return fs('Export',
      el('div', { class: 'keys two' },
        key('Native pixels', !sh.seen, () => { sh.seen = false; saveUi(); refreshConsole(); }, 'The machine\'s own grid (a 160-wide mode stays 160 wide)'),
        key(`As seen (${mo.seen[0]} x ${mo.seen[1]})`, sh.seen, () => { sh.seen = true; saveUi(); refreshConsole(); }, 'Pixels stretched by whole numbers to their real shape, so they stay crisp in Unity (Filter Mode: Point)')),
      slider({ label: 'Blow up', min: 1, max: 8, step: 1, get: () => sh.zoom, put: (v) => { sh.zoom = v; saveUi(); }, commit: () => refreshConsole(), help: 'Every pixel this many times bigger (nearest neighbour)' }),
      el('div', { class: 'small' }, `One frame comes out ${one.width} x ${one.height}.${p.transparent0 ? ' Colour 0 is see-through.' : ''}`),
      el('div', { class: 'keys two' }, key('Colour 0 see-through', p.transparent0, () => { step('See-through colour 0'); p.transparent0 = !p.transparent0; changed(true); }, 'Colour 0 (or slot 0) becomes transparent in exports and EDIT')),
      el('div', { class: 'keys col3' },
        key('For Unity', false, () => exportUnity(null), kit ? 'This item alone, set up for Unity (the kit\'s button exports everything)' : 'This picture, unit or tile set as a folder Unity sets up by itself: sprites, clips for each named loop, an Animator, a prefab, tiles and the map', 'red'),
        key('PNG', false, () => exportPng(), 'This frame as a PNG'),
        key(p.make === 'tiles' ? 'Tile set + map' : 'Sprite sheet', false, () => exportSheet(), p.make === 'tiles' ? 'The tiles as one PNG, the map as PNG, JSON and CSV (zip)' : 'Every frame on one PNG (one row per direction) + a JSON with each frame\'s hold, the loops and points (zip), for any engine'),
        key('PNG frames', false, () => exportFrames(), 'Every frame as its own PNG (zip)'),
        key('Aseprite file', false, () => exportAseprite(), 'An .aseprite file: frames with their holds, loops as tags (for Aseprite or Unity\'s Aseprite importer)'),
        key('IFF picture', false, () => exportIff(), 'The period paint file (IFF ILBM) with the palette and colour cycling: opens in the old paint programs and in emulators of the period computers'),
        key('PAL frame', false, () => exportPal(), 'This screen on the full 720 x 576 PAL grid at its true size and shape, with the border: for video'),
        key('TV view PNG', false, () => exportTv(), 'The picture as the period set showed it (768 x 576)'),
        key('Add to edit', false, () => sendToEdit(), 'Put this into the EDIT tab (screens as pictures, units and sprites keyed over the picture)', 'red'),
        key('Save project', false, () => saveProject(), 'Everything (frames, layers, loops, palette, cycling, map) as one .fkichome file'),
        key('Open project…', false, () => projIn.click(), 'Open a .fkichome file')));
  }
  const base = () => (p.name || 'untitled').replace(/[^\w\- ]+/g, '').replace(/\s+/g, '_') + '_' + mo.id;
  const pngOf = (img: ImageData) => new Promise<Uint8Array>((res) => { const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; c.getContext('2d')!.putImageData(img, 0, 0); c.toBlob(async (b) => res(new Uint8Array(await b!.arrayBuffer())), 'image/png'); });
  async function out(data: Uint8Array | Blob, name: string, what: string) {
    const blob = data instanceof Blob ? data : new Blob([data]);
    try { const where = await saveOut(blob, name); status(`SAVED · ${what} · ${(where || name).toUpperCase()}`); } catch (e) { status(`Couldn't save: ${(e as Error).message}`, true); }
  }
  async function exportUnity(k: Kit | null) {
    syncKit();
    const kk: Kit = k ?? (() => {
      const kind = p.make === 'tiles' ? 'tiles' : p.make === 'screen' ? 'screen' : 'anim';
      const pr: Preset = { id: 'one', name: p.name, help: '', kind, w: p.w, h: p.h, dirs: p.dirs, loops: [] };
      const one = newKit(mo, kit ? kit.name : p.name); one.regs = p.regs.slice(); one.ppu = kit?.ppu ?? (p.make === 'tiles' ? p.h : p.h); one.seen = kit?.seen ?? false;
      const fo: KitFolder = { name: kit && kitAt ? kit.folders[kitAt.f].name : 'Sprites', preset: kit && kitAt ? kit.folders[kitAt.f].preset : pr, items: [{ name: p.name, project: p }] };
      one.folders = [fo]; return one;
    })();
    status('UNITY EXPORT · MAKING THE PICTURES…');
    try {
      const files = await unityKit(kk, pngOf, ui.teamSides);
      await out(zip(files), `${kk.name.replace(/[^\w\- ]+/g, '').replace(/\s+/g, '_') || 'kit'}_unity.zip`, `UNITY · ${files.filter((f) => f.name.endsWith('.png')).length} PICTURES · UNZIP INTO ASSETS`);
    } catch (e) { status(`Unity export failed: ${(e as Error).message}`, true); }
  }
  async function exportAseprite() { try { await out(await aseprite(p, mo, ui.shape), `${base()}.aseprite`, 'ASEPRITE'); } catch (e) { status(`Aseprite export failed: ${(e as Error).message}`, true); } }
  async function exportAsepriteKit(k: Kit) {
    syncKit(); const files: { name: string; data: Uint8Array }[] = [];
    for (const fo of k.folders) for (const it of fo.items) files.push({ name: `${fo.name}/${it.name}.aseprite`.replace(/[^\w\-/ .]+/g, ''), data: await aseprite({ ...it.project, regs: k.regs }, modeById(k.modeId), { seen: k.seen, zoom: 1 }) });
    await out(zip(files), `${k.name.replace(/[^\w\- ]+/g, '').replace(/\s+/g, '_')}_aseprite.zip`, `${files.length} ASEPRITE FILES`);
  }
  async function exportPng() { await out(await pngOf(frameImage(shown(), mo, cur, cycleNow(), ui.shape)), `${base()}_${String(cur).padStart(3, '0')}.png`, 'PNG'); }
  async function exportFrames() {
    const files: { name: string; data: Uint8Array }[] = [];
    for (let k = 0; k < p.frames.length; k++) files.push({ name: `${base()}_${String(k).padStart(3, '0')}.png`, data: await pngOf(frameImage(shown(), mo, k, 0, ui.shape)) });
    await out(zip(files), `${base()}_frames.zip`, `${files.length} FRAMES`);
  }
  async function exportSheet() {
    const s = sheet(shown(), mo, ui.shape);
    const files = [{ name: `${base()}_sheet.png`, data: await pngOf(s.img) }, { name: `${base()}_sheet.json`, data: new TextEncoder().encode(JSON.stringify(s.json, null, 1)) }];
    if (p.make === 'tiles' && p.map) {
      files.push({ name: `${base()}_map.png`, data: await pngOf(mapImage(p, mo, ui.shape)) });
      files.push({ name: `${base()}_map.json`, data: new TextEncoder().encode(JSON.stringify(mapJson(p, mo), null, 1)) });
      files.push({ name: `${base()}_map.csv`, data: new TextEncoder().encode(mapCsv(p)) });
    }
    await out(zip(files), `${base()}_${p.make === 'tiles' ? 'tileset' : 'sheet'}.zip`, p.make === 'tiles' ? 'TILE SET + MAP' : 'SPRITE SHEET');
  }
  async function exportIff() {
    try { await out(ilbm(p, mo, cur), `${base()}.iff`, 'IFF ILBM'); } catch (e) { status(`${(e as Error).message}: this machine's screens weren't kept as IFF. Use PNG.`, true); }
  }
  async function exportPal() { await out(await pngOf(palFrame(shown(), mo, cur, cycleNow())), `${base()}_pal720x576.png`, 'PAL FRAME'); }
  async function exportTv() {
    status('TV VIEW · RENDERING…');
    const r = await tvView(palFrame(shown(), mo, cur, cycleNow()), { connection: ui.conn, scanGap: ui.scanGap, snrDb: ui.snrDb, frame: cur }, !!mo.pc, mo.lineRepeat);
    await out(await pngOf(r.image), `${base()}_tv.png`, 'TV VIEW');
  }
  async function sendToEdit() {
    status('ADDING TO THE EDIT…');
    const P = shown(), files: { name: string; data: Uint8Array }[] = [];
    let idx: number[] = [], times: number[] = [], repeat = 1;
    const n = columns(p);
    if (p.make === 'tiles') { idx = [cur]; times = [0]; }
    else {
      // the loop you are in (or every frame), each frame repeated for its hold (EDIT runs at 25 a second = 2 fields)
      const tg = tagAt(p, cur % n), seq = sequence(p, tg), base0 = cur - cur % n;
      for (const e of seq) for (let r = 0; r < Math.max(1, Math.round(e.fields / 2)); r++) idx.push(base0 + e.col);
      if (p.make === 'screen' && !tg) { idx = []; for (let c = 0; c < n; c++) for (let r = 0; r < Math.max(1, Math.round(holdOf(p, c) / 2)); r++) idx.push(c); }
      times = idx.map((_, k) => animatedColours() ? k / 25 : 0);
    }
    const cyc = p.cycles.filter((c) => c.on && c.rate > 0 && c.hi > c.lo);
    if (new Set(idx).size === 1 && (cyc.length || animatedColours())) {
      const secs = cyc.length ? Math.min(4, Math.max(...cyc.map((c) => (c.hi - c.lo + 1) / c.rate))) : 2;
      const nn = Math.max(2, Math.min(100, Math.round(secs * 25)));
      idx = new Array(nn).fill(idx[0]); times = idx.map((_, k) => k / 25);
    }
    for (let k = 0; k < idx.length; k++) files.push({ name: `${String(k).padStart(4, '0')}.png`, data: await pngOf(palFrame(P, mo, idx[k], times[k])) });
    try {
      const msg = await addToEdit({ kind: 'paint', name: `${p.name} (${mo.machine})`, files, frames: files.length > 1 ? files.length * repeat : 0, repeat, loop: files.length > 1 });
      status(msg);
    } catch (e) { status(`Couldn't add to the edit: ${(e as Error).message}`, true); }
  }
  async function saveProject() { await out(new TextEncoder().encode(projectJson(p)), `${base()}.fkichome`, 'PROJECT'); }

  // ---------- start ----------
  setMode(mo.id);
  loadKit().then((k) => { if (k && !kit) { kit = k; status(`KIT · ${k.name.toUpperCase()} · OPEN AN ITEM IN THE GAME KIT BOX`); refreshConsole(); } }).catch(() => { /* */ });
  const ro = new ResizeObserver(() => { const r = monitor.getBoundingClientRect(); const dpr = window.devicePixelRatio || 1; const w = Math.max(320, Math.round(r.width * dpr)), h = Math.max(240, Math.round(r.height * dpr)); if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; draw(); } });
  ro.observe(monitor);
  return {
    refresh() { draw(); refreshConsole(); cancelAnimationFrame(raf); if (playing || (ui.cyclePreview && animatedColours())) raf = requestAnimationFrame(loop); },
    /** for test scripts */
    test: { get project() { return p; }, get mode() { return mo; }, load, setMode, get ui() { return ui; }, get view() { return view; }, templates: TEMPLATES, goFrame, master, get kit() { return kit; }, useKit, openItem, hist, undoNow, redoNow, framesOp, addLayer, applyMove, exportUnity },
  };
}
