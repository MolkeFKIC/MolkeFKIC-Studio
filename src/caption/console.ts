// MolkeFKIC Studio: the CAPTION tab (rebuilt 3 Dec 2026 around MolkeFKIC's note "do we really need pages?").
// A caption is one canvas with layers (src/caption/doc.ts): text blocks, colour bands and mixer boxes, each of which
// can hold, roll or crawl on its own, played on a small timeline. Every pixel still comes from the machine's own
// functions (src/machine/*), so the letters, colours, line heights and edges are the caption generator's; npm run test:caption
// proves an old page opened here draws exactly what it always did.
//
// The tab's parts: a keys strip above the monitor (font keys, colour keys, tools), the monitor with its overlay
// (row ruler, ghost slots, selection, handles, roll windows), the timeline under it, and boxes on the right
// (captions, layers, the selected layer, rows, motion, caption, paste rows, styles, export, monitor).
import { Raster, W, H, TITLE_SAFE, ACTION_SAFE } from '../machine/raster';
import { COLOUR_NAMES, KEY_LABELS, palette } from '../machine/colours';
import { FACES, face, sizesFor, hasGlyph, LINE_FACE, LINE_KEYS, capLines } from '../machine/fonts';
import { Page, Row, newRow, layout, refuse, EDGE_POSITIONS, EdgeMode, Cell, defaultTabs, MAX_TABS, MAX_CHARS, MAX_ROWS, RowLayout, rowSize } from '../machine/page';
import { render, renderLayer, weave, palLook, pngBlob, download, OUT_W, OUT_H } from '../machine/output';
import { offset, window as motionWindow, FIELD_RATE, ROLL_RATES, CRAWL_RATES, FADE_STEPS, FLASH_FIELDS, Prepared } from '../machine/motion';
import { LiveCaption, liveField } from '../machine/live';
import { zip } from '../paint/zip';
import { TEMPLATES } from '../machine/templates';
import { addToEdit } from '../edit/inbox';
import { History, historyList } from '../ui/history';
import { layerList, LayerRow } from '../ui/layerlist';
import { setCaptionInbox, addToCaption as addToCaptionLocal } from './inbox';
import { pictureToLogo } from './doc';
import type { ImageLayer } from './doc';
import { Caption, Layer, TextLayer, BoxLayer, BandLayer, LayerMotion, newCaption, newTextLayer, newId, layerPage, readCaptions, pageToCaption, textLayers, RowStyle } from './doc';
import { PreparedCaption, prepareCaption, captionField, captionMix, parkShift } from './render';
import { tabStatus } from '../log';

// ---------- settings (kept in this computer's app storage) ----------
interface Settings { level: 100 | 75; pal: boolean; guides: boolean; fields: 'woven' | 'fields'; checker: boolean; ruler: boolean }
const settings: Settings = Object.assign({ level: 100, pal: false, guides: true, fields: 'woven', checker: false, ruler: true },
  safeJSON(localStorage.getItem('studiocg.settings')));
function saveSettings() { try { localStorage.setItem('studiocg.settings', JSON.stringify(settings)); } catch { /* */ } }
function safeJSON(s: string | null) { try { return s ? JSON.parse(s) : {}; } catch { return {}; } }

// ---------- state ----------
let caps: Caption[] = [newCaption()];
let ci = 0;
let cap = caps[0];
let pc: PreparedCaption = prepareCaption(cap);
let selId: string | null = cap.layers[0].id;
let cur = { row: 0, col: 0 };
let anchor: { row: number; col: number } | null = null;
type Tool = 'text' | 'move' | 'box' | 'band';
let tool: Tool = 'text';
let chipKey = 0;
let colour = 7;                        // white
let fadaNext = false;                  // the FADA key: next vowel gets an accent
let scroll = 0;                        // the editor's scroll of moving layers: lines (roll) or steps (crawl)
let ph: number | null = null;          // the timeline playhead (field), or null = the edit view (everything parked)
let playing: { start: number; from: number } | null = null;
interface Snap { label: string; s: string }
const hist = new History<Snap>({ take: (label) => ({ label, s: JSON.stringify(cap) }), put: (x) => restore(x.s), depth: () => 200, say: (m) => status(m) });
const raster = new Raster();

const screen = document.getElementById('screen') as HTMLCanvasElement;
const overlay = document.getElementById('overlay') as HTMLCanvasElement;
const statusEl = document.getElementById('status')!;
const con = document.getElementById('console')!;
const side = screen.closest('.monitor-side') as HTMLElement;
const monitorEl = screen.closest('.monitor') as HTMLElement;
const keysEl = document.createElement('div'); keysEl.className = 'cap-keys';
const timeEl = document.createElement('div'); timeEl.className = 'cap-time';
side.insertBefore(keysEl, monitorEl);
monitorEl.after(timeEl);
const hintEl = side.querySelector('.hint');
if (hintEl) hintEl.textContent = 'Click a row and type. Drag across letters (or Shift + arrows) to select, then press a font or colour key. Double-click empty picture for a new text block. Box and Band draw on the machine\'s grid. Ctrl+Z / Ctrl+Y undo and redo; Page Up / Down scroll a roll; Ctrl+Enter plays.';

function status(msg: string, warn = false) { tabStatus(statusEl, 'CAPTION', msg, warn); }

// ---------- the caption, its layers and the selection ----------
const layer = (id = selId) => cap.layers.find((l) => l.id === id) ?? null;
const textSel = (): TextLayer | null => { const l = layer(); return l && l.kind === 'text' ? l : null; };
const prep = (l: TextLayer): Prepared => pc.text.get(l.id)!;
const lay = (l: TextLayer): RowLayout[] => layout(layerPage(cap, l));
function row(): Row | null { const t = textSel(); return t ? t.rows[Math.min(cur.row, t.rows.length - 1)] ?? null : null; }
function setCaption(i: number) {
  stopPlay(); ci = Math.max(0, Math.min(caps.length - 1, i)); cap = caps[ci];
  hist.clear(); scroll = 0; ph = null; anchor = null; cur = { row: 0, col: 0 };
  selId = (textLayers(cap)[0] ?? cap.layers[0])?.id ?? null;
  changed(`${cap.name}.`);
}
function snapshot(label = 'Change') { hist.push(label); }
/** Remember a snapshot taken earlier (before a drag, or before typing that might be refused). */
function remember(label: string, s: string) { hist.undo.push({ label, s }); if (hist.undo.length > 200) hist.undo.shift(); hist.redo.length = 0; }
function restore(s: string) { cap = JSON.parse(s); caps[ci] = cap; if (!layer()) selId = cap.layers[0]?.id ?? null; clampCursor(); anchor = null; }
function doUndo() { const n = hist.undo.length; if (hist.back()) changed(`Undone: ${hist.redo[hist.redo.length - 1]?.label ?? ''} (${n - 1} more to undo).`); }
function doRedo() { if (hist.forward()) changed(`Redone: ${hist.undo[hist.undo.length - 1]?.label ?? ''}.`); }
function clampCursor() {
  const t = textSel();
  if (!t) { cur = { row: 0, col: 0 }; return; }
  cur.row = Math.max(0, Math.min(cur.row, t.rows.length - 1));
  cur.col = Math.max(0, Math.min(cur.col, t.rows[cur.row].cells.length));
}
/** The selected rows (first..last) and, on one row, the selected letters. */
function selection(): { r0: number; r1: number; c0: number; c1: number } | null {
  if (!anchor) return null;
  if (anchor.row === cur.row && anchor.col === cur.col) return null;
  const a = anchor.row < cur.row || (anchor.row === cur.row && anchor.col < cur.col) ? anchor : cur;
  const b = a === anchor ? cur : anchor;
  return { r0: a.row, r1: b.row, c0: a.col, c1: b.col };
}
/** Every selected letter, row by row. */
function selectedCells(): Cell[] {
  const t = textSel(), s = selection();
  if (!t || !s) return [];
  const out: Cell[] = [];
  for (let r = s.r0; r <= s.r1; r++) {
    const cells = t.rows[r].cells;
    out.push(...cells.slice(r === s.r0 ? s.c0 : 0, r === s.r1 ? s.c1 : cells.length));
  }
  return out;
}
/** The rows a ROW setting acts on: every row the selection touches, or the cursor's row. */
function selectedRows(): Row[] {
  const t = textSel(); if (!t) return [];
  const s = selection();
  return s ? t.rows.slice(s.r0, s.r1 + 1) : [t.rows[cur.row]];
}
function deleteSelection(): boolean {
  const t = textSel(), s = selection();
  if (!t || !s) return false;
  const first = t.rows[s.r0], last = t.rows[s.r1];
  first.cells = [...first.cells.slice(0, s.c0), ...last.cells.slice(s.c1)];
  t.rows.splice(s.r0 + 1, s.r1 - s.r0);
  cur = { row: s.r0, col: s.c0 }; anchor = null;
  return true;
}

// ---------- drawing ----------
let checkCanvas: HTMLCanvasElement | null = null;
const half = document.createElement('canvas'); half.width = OUT_W; half.height = H;
function draw(reprepare = true) {
  if (reprepare) pc = prepareCaption(cap);
  const sg = screen.getContext('2d')!;
  if (ph !== null) {
    // the timeline: the caption as it plays at the playhead (key mix fades the monitor to black, as on air)
    const f = Math.min(ph, pc.fields - 1);
    captionField(pc, f, raster, { skipHidden: true });
    let img = render(raster, cap, settings.level, OUT_W, 1, false, captionMix(pc, f));
    if (settings.pal) img = palLook(img);
    half.getContext('2d')!.putImageData(img, 0, 0);
    sg.imageSmoothingEnabled = false; sg.drawImage(half, 0, 0, OUT_W, OUT_H);
  } else {
    captionField(pc, 0, raster, { parked: true, flashOn: true, skipHidden: true, scroll });
    // "Show see-through": the monitor shows what an export will look like, with a grey check where it is transparent
    const see = settings.checker && cap.keyColour !== null;
    let img = render(raster, cap, settings.level, OUT_W, 2, see);
    if (settings.pal) img = palLook(img);
    if (see) {
      for (let y = 0; y < OUT_H; y += 32) for (let x = 0; x < OUT_W; x += 32) { sg.fillStyle = ((x + y) / 32) % 2 ? '#6b6b6b' : '#9a9a9a'; sg.fillRect(x, y, 32, 32); }
      if (!checkCanvas) { checkCanvas = document.createElement('canvas'); checkCanvas.width = OUT_W; checkCanvas.height = OUT_H; }
      checkCanvas.getContext('2d')!.putImageData(img, 0, 0);
      sg.drawImage(checkCanvas, 0, 0);
    } else sg.putImageData(img, 0, 0);
  }
  drawOverlay();
  if (reprepare || !tl) drawTimeline(); else headTimeline();
}

/** Where a text layer's laid-out rows are on screen now: parked (with the editor's scroll) or at the playhead. */
function shownAt(l: TextLayer): { dx: number; dy: number } {
  if (ph === null || l.motion.kind === 'still') return parkShift(l, ph === null ? scroll : 0);
  const at = Math.max(0, Math.min(ph, pc.fields - 1) - (pc.startF.get(l.id) ?? 0));
  const o = offset(prep(l), at);
  return { dx: o.dx + l.shiftX, dy: o.dy };
}
/** A row's box on screen (lines and steps), empty rows given the width they would centre on. */
function rowBox(l: TextLayer, L: RowLayout, d: { dx: number; dy: number }) {
  const empty = L.width < 8;
  const w = empty ? 120 : L.width;
  const x0 = empty ? (l.rows[0] && L.x0 === TITLE_SAFE.x0 ? L.x0 : L.x0 - w / 2) : L.x0;
  return { x0: x0 + d.dx, x1: x0 + w + d.dx, y0: L.y + d.dy, y1: L.y + L.size + d.dy };
}

let blink = true;
let drag: Drag | null = null;
function drawOverlay() {
  const g = overlay.getContext('2d')!;
  g.clearRect(0, 0, overlay.width, overlay.height);
  const sx = OUT_W / W, sy = OUT_H / H;
  const R = (x0: number, y0: number, x1: number, y1: number) => [x0 * sx, y0 * sy, (x1 - x0) * sx, (y1 - y0) * sy] as const;
  if (settings.guides) {
    g.setLineDash([10, 8]); g.lineWidth = 2;
    g.strokeStyle = 'rgba(255,255,255,.30)'; g.strokeRect(...R(ACTION_SAFE.x0, ACTION_SAFE.y0, ACTION_SAFE.x1, ACTION_SAFE.y1));
    g.strokeStyle = 'rgba(255,200,60,.40)'; g.strokeRect(...R(TITLE_SAFE.x0, TITLE_SAFE.y0, TITLE_SAFE.x1, TITLE_SAFE.y1));
    g.setLineDash([]);
  }
  const focused = document.activeElement === screen;
  g.font = '22px Consolas, "Courier New", monospace'; g.textBaseline = 'middle';
  for (const l of cap.layers) {
    if (l.hidden) continue;
    const isSel = l.id === selId;
    if (l.kind === 'image') {
      if (!isSel) continue;
      g.strokeStyle = 'rgba(255,140,60,.95)'; g.lineWidth = 3; g.setLineDash([8, 6]); g.strokeRect(...R(l.x, l.y, l.x + l.w, l.y + l.h)); g.setLineDash([]);
      continue;
    }
    if (l.kind === 'box' || l.kind === 'band') {
      if (!isSel) continue;
      const b = l.kind === 'box' ? l.box : { x0: 0, x1: W - 1, y0: l.from, y1: l.to };
      g.strokeStyle = 'rgba(255,140,60,.95)'; g.lineWidth = 3; g.setLineDash([8, 6]);
      g.strokeRect(...R(Math.min(b.x0, b.x1), Math.min(b.y0, b.y1), Math.max(b.x0, b.x1) + 1, Math.max(b.y0, b.y1) + 1)); g.setLineDash([]);
      for (const [hx, hy] of handles(l)) { g.fillStyle = '#ff8c3c'; g.fillRect(hx * sx - 7, hy * sy - 7, 14, 14); }
      continue;
    }
    const d = shownAt(l);
    const Ls = lay(l);
    // roll / crawl window
    if (l.motion.kind !== 'still' && isSel) {
      const [a, b] = motionWindow({ ...l.motion, fadeIn: 0, fadeOut: 0, hold: 0 });
      g.strokeStyle = 'rgba(255,140,60,.8)'; g.setLineDash([14, 8]); g.lineWidth = 2;
      if (l.motion.kind === 'roll') { for (const y of [a, b]) if (y > 0 && y < H) { g.beginPath(); g.moveTo(0, y * sy); g.lineTo(OUT_W, y * sy); g.stroke(); } }
      else for (const x of [a, b]) if (x > 0 && x < W) { g.beginPath(); g.moveTo(x * sx, 0); g.lineTo(x * sx, OUT_H); g.stroke(); }
      g.setLineDash([]);
    }
    // ghost slots: every row, empty ones too, and where the next row would land
    let below = 0;
    Ls.forEach((L, i) => {
      const b = rowBox(l, L, d);
      if (b.y0 >= H) { below++; return; }
      if (b.y1 < 0) return;
      g.strokeStyle = isSel ? (i === cur.row && focused ? 'rgba(255,140,60,.55)' : 'rgba(160,200,255,.35)') : 'rgba(255,255,255,.12)';
      g.setLineDash([4, 5]); g.lineWidth = 2; g.strokeRect(...R(b.x0, b.y0, b.x1, b.y1)); g.setLineDash([]);
      if (isSel && settings.ruler) {
        const cy = (b.y0 + b.y1) / 2 * sy, lab = `${String(i + 1).padStart(2)} ${String(b.y0).padStart(3)}`;
        g.fillStyle = i === cur.row ? 'rgba(90,50,10,.9)' : 'rgba(20,20,20,.75)'; g.fillRect(4, cy - 14, 112, 28);
        g.fillStyle = i === cur.row ? '#ffcf60' : '#b8b8b8'; g.fillText(lab, 10, cy);
      }
    });
    if (isSel && Ls.length) {
      const last = Ls[Ls.length - 1];
      const size = page.chips()[chipKey]?.size ?? last.size;
      const gy = last.y + last.size + l.lineSpacing + d.dy;
      if (gy < H) {
        g.strokeStyle = 'rgba(255,140,60,.35)'; g.setLineDash([3, 7]); g.lineWidth = 2;
        g.strokeRect(...R(TITLE_SAFE.x0, gy, TITLE_SAFE.x1, gy + size)); g.setLineDash([]);
        if (settings.ruler) { g.fillStyle = 'rgba(255,140,60,.6)'; g.fillText(`${String(Ls.length + 1).padStart(2)} ${String(gy).padStart(3)}`, 10, (gy + size / 2) * sy); }
      }
      if (below) {
        g.fillStyle = 'rgba(20,20,20,.8)'; g.fillRect(OUT_W / 2 - 150, OUT_H - 40, 300, 34);
        g.fillStyle = '#ffcf60'; g.textAlign = 'center'; g.fillText(`▼ ${below} more row${below > 1 ? 's' : ''} below (Page Down)`, OUT_W / 2, OUT_H - 23); g.textAlign = 'left';
      }
    }
    if (!isSel || !focused || tool !== 'text') continue;
    const xAt = (r: number, col: number) => {
      const L = Ls[r], cells = l.rows[r].cells;
      return (col < cells.length ? L.x0 + L.xs[col] : L.x0 + L.width + 2) + d.dx;
    };
    const s = selection();
    if (s) {
      g.fillStyle = 'rgba(255,140,60,.35)';
      for (let r = s.r0; r <= s.r1; r++) {
        const L = Ls[r], a = r === s.r0 ? xAt(r, s.c0) : L.x0 + d.dx, b = r === s.r1 ? xAt(r, s.c1) : L.x0 + L.width + d.dx;
        g.fillRect(...R(a, L.y + d.dy, Math.max(a + 4, b), L.y + L.size + d.dy));
      }
    }
    if (blink && Ls[cur.row]) {
      const L = Ls[cur.row];
      g.fillStyle = 'rgba(255,140,60,.9)'; g.fillRect(xAt(cur.row, cur.col) * sx - 2, (L.y + d.dy) * sy, 4, L.size * sy);
    }
  }
  // a box or band being drawn
  if (drag && (drag.kind === 'newbox' || drag.kind === 'newband')) {
    const b = drag.kind === 'newbox' ? norm(drag.x0, drag.y0, drag.x1, drag.y1) : { x0: 0, x1: W - 1, ...normY(drag.y0, drag.y1) };
    g.fillStyle = 'rgba(255,140,60,.25)'; g.fillRect(...R(b.x0, b.y0, b.x1 + 1, b.y1 + 1));
    g.strokeStyle = '#ff8c3c'; g.lineWidth = 2; g.strokeRect(...R(b.x0, b.y0, b.x1 + 1, b.y1 + 1));
  }
}
setInterval(() => { blink = !blink; if (!playing) drawOverlay(); }, 500);
const page = { chips: () => cap.chips };

// ---------- the mouse on the monitor: pick a row, select letters, draw boxes and bands, move layers ----------
type Drag =
  | { kind: 'select' }
  | { kind: 'newbox' | 'newband'; x0: number; y0: number; x1: number; y1: number }
  | { kind: 'move'; id: string; x: number; y: number; start: string; moved: boolean; handle: number };
const norm = (x0: number, y0: number, x1: number, y1: number) => ({ x0: Math.min(x0, x1), x1: Math.max(x0, x1), ...normY(y0, y1) });
const normY = (y0: number, y1: number) => ({ y0: Math.min(y0, y1), y1: Math.max(y0, y1) });
/** The mouse on the machine's grid: a 35 ns step across, a scan line down. */
function gridAt(e: MouseEvent) {
  const r = screen.getBoundingClientRect();
  return { x: Math.max(0, Math.min(W - 1, Math.floor((e.clientX - r.left) / r.width * W))), y: Math.max(0, Math.min(H - 1, Math.floor((e.clientY - r.top) / r.height * H))) };
}
/** The text row under a point: the selected layer first, then the top-most other text layer. */
function hitRow(x: number, y: number, only?: TextLayer): { l: TextLayer; row: number; col: number } | null {
  const order = only ? [only] : [...cap.layers].reverse().filter((l): l is TextLayer => l.kind === 'text' && !l.hidden);
  order.sort((a, b) => (b.id === selId ? 1 : 0) - (a.id === selId ? 1 : 0));
  for (const l of order) {
    const d = shownAt(l), Ls = lay(l);
    for (let i = 0; i < Ls.length; i++) {
      const L = Ls[i], b = rowBox(l, L, d);
      const gap = l.lineSpacing / 2 + 1;
      if (y < b.y0 - gap || y > b.y1 + gap || x < Math.min(b.x0, TITLE_SAFE.x0) - 40 || x > Math.max(b.x1, TITLE_SAFE.x1) + 40) continue;
      let col = l.rows[i].cells.length;
      for (let k = 0; k < L.xs.length; k++) {
        const nx = k + 1 < L.xs.length ? L.xs[k + 1] : L.width;
        if (x < L.x0 + d.dx + (L.xs[k] + nx) / 2) { col = k; break; }
      }
      return { l, row: i, col };
    }
  }
  return null;
}
/** Handles of a box or band: corners and edge middles for a box, top and bottom for a band. */
function handles(l: BoxLayer | BandLayer): [number, number][] {
  if (l.kind === 'band') return [[W / 2, Math.min(l.from, l.to)], [W / 2, Math.max(l.from, l.to)]];
  const b = norm(l.box.x0, l.box.y0, l.box.x1, l.box.y1), mx = (b.x0 + b.x1) / 2, my = (b.y0 + b.y1) / 2;
  return [[b.x0, b.y0], [b.x1, b.y0], [b.x0, b.y1], [b.x1, b.y1], [mx, b.y0], [mx, b.y1], [b.x0, my], [b.x1, my]];
}
function hitLayer(x: number, y: number): { l: Layer; handle: number } | null {
  const sel = layer();
  if (sel && (sel.kind === 'box' || sel.kind === 'band') && !sel.hidden) {
    const hs = handles(sel);
    for (let i = 0; i < hs.length; i++) if (Math.abs(hs[i][0] - x) < 16 && Math.abs(hs[i][1] - y) < 6) return { l: sel, handle: i };
  }
  for (const l of [...cap.layers].reverse()) {
    if (l.hidden) continue;
    if (l.kind === 'text') { if (hitRow(x, y, l)) return { l, handle: -1 }; continue; }
    if (l.kind === 'image') { if (x >= l.x && x < l.x + l.w && y >= l.y && y < l.y + l.h) return { l, handle: -1 }; continue; }
    const b = l.kind === 'box' ? norm(l.box.x0, l.box.y0, l.box.x1, l.box.y1) : { x0: 0, x1: W - 1, ...normY(l.from, l.to) };
    if (x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1) return { l, handle: -1 };
  }
  return null;
}

screen.addEventListener('mousedown', (e) => {
  if (playing) stopPlay();
  const p = gridAt(e);
  if (tool === 'box' || tool === 'band') {
    drag = { kind: tool === 'box' ? 'newbox' : 'newband', x0: p.x, y0: p.y, x1: p.x, y1: p.y };
    return;
  }
  if (tool === 'move') {
    const h = hitLayer(p.x, p.y);
    if (!h) { selId = null; refreshConsole(); drawOverlay(); return; }
    selId = h.l.id; anchor = null;
    if (h.l.locked) { refreshConsole(); drawOverlay(); return status(`${h.l.name} is locked: unlock it in the Layers box to move it.`, true); }
    drag = { kind: 'move', id: h.l.id, x: p.x, y: p.y, start: JSON.stringify(cap), moved: false, handle: h.handle };
    refreshConsole(); drawOverlay();
    return;
  }
  const h = hitRow(p.x, p.y);
  if (!h) { anchor = null; drawOverlay(); return; }
  if (h.l.id !== selId) { selId = h.l.id; anchor = null; refreshConsole(); }
  if (e.shiftKey) { if (!anchor) anchor = { ...cur }; } else anchor = { row: h.row, col: h.col };
  cur = { row: h.row, col: h.col };
  drag = { kind: 'select' };
  changedSelection();
});
window.addEventListener('mousemove', (e) => {
  if (curMode() !== 'caption') return;
  const r = screen.getBoundingClientRect();
  const inside = e.clientX >= r.left && e.clientX < r.right && e.clientY >= r.top && e.clientY < r.bottom;
  const p = gridAt(e);
  if (inside && !drag) { status(`LINE ${p.y}  STEP ${p.x}${ph !== null ? `  ·  FIELD ${ph + 1} (${(ph / FIELD_RATE).toFixed(2)} s)` : ''}`); }
  if (!drag) return;
  if (drag.kind === 'select') {
    const h = hitRow(p.x, p.y);
    if (h && h.l.id === selId) { cur = { row: h.row, col: h.col }; drawOverlay(); }
  } else if (drag.kind === 'newbox' || drag.kind === 'newband') {
    drag.x1 = p.x; drag.y1 = p.y; drawOverlay();
    const b = norm(drag.x0, drag.y0, drag.x1, drag.y1);
    status(drag.kind === 'newbox' ? `BOX  LINES ${b.y0}-${b.y1}  STEPS ${b.x0}-${b.x1}` : `BAND  LINES ${b.y0}-${b.y1}`);
  } else if (drag.kind === 'move') {
    const dx = p.x - drag.x, dy = p.y - drag.y;
    if (!dx && !dy && !drag.moved) return;
    const base = JSON.parse(drag.start) as Caption, id = drag.id;
    const l = cap.layers.find((x) => x.id === id), b0 = base.layers.find((x) => x.id === id);
    if (!l || !b0) return;
    drag.moved = true;
    if (l.kind === 'text' && b0.kind === 'text') { l.top = Math.max(-2000, b0.top + dy); l.shiftX = b0.shiftX + dx; status(`TEXT  FIRST ROW AT LINE ${l.top}  MOVED ${l.shiftX} STEPS`); }
    else if (l.kind === 'image' && b0.kind === 'image') { l.x = b0.x + dx; l.y = b0.y + dy; status(`LOGO  LINE ${l.y}  STEP ${l.x}`); }
    else if (l.kind === 'band' && b0.kind === 'band') {
      const lo = Math.min(b0.from, b0.to), hi = Math.max(b0.from, b0.to);
      const clampY = (v: number) => Math.max(0, Math.min(H - 1, v));
      if (drag.handle === 0) { l.from = clampY(lo + dy); l.to = hi; } else if (drag.handle === 1) { l.from = lo; l.to = clampY(hi + dy); }
      else { const m = Math.max(-lo, Math.min(H - 1 - hi, dy)); l.from = lo + m; l.to = hi + m; }
      status(`BAND  LINES ${Math.min(l.from, l.to)}-${Math.max(l.from, l.to)}`);
    } else if (l.kind === 'box' && b0.kind === 'box') {
      const o = norm(b0.box.x0, b0.box.y0, b0.box.x1, b0.box.y1);
      const cx = (v: number) => Math.max(0, Math.min(W - 1, v)), cy = (v: number) => Math.max(0, Math.min(H - 1, v));
      const hd = drag.handle;
      let { x0, x1, y0, y1 } = o;
      if (hd < 0) { const mx = Math.max(-o.x0, Math.min(W - 1 - o.x1, dx)), my = Math.max(-o.y0, Math.min(H - 1 - o.y1, dy)); x0 += mx; x1 += mx; y0 += my; y1 += my; }
      else {
        if ([0, 2, 6].includes(hd)) x0 = cx(o.x0 + dx);
        if ([1, 3, 7].includes(hd)) x1 = cx(o.x1 + dx);
        if ([0, 1, 4].includes(hd)) y0 = cy(o.y0 + dy);
        if ([2, 3, 5].includes(hd)) y1 = cy(o.y1 + dy);
      }
      l.box = { ...l.box, ...norm(x0, y0, x1, y1) };
      status(`BOX  LINES ${l.box.y0}-${l.box.y1}  STEPS ${l.box.x0}-${l.box.x1}`);
    }
    draw();
  }
});
window.addEventListener('mouseup', () => {
  if (!drag) return;
  const d = drag; drag = null;
  if (d.kind === 'newbox' || d.kind === 'newband') {
    const b = norm(d.x0, d.y0, d.x1, d.y1);
    if (b.y1 - b.y0 < 2 || (d.kind === 'newbox' && b.x1 - b.x0 < 4)) { drawOverlay(); return status('Drag out a bigger area to draw it.', true); }
    snapshot(d.kind === 'newbox' ? 'Drew a box' : 'Drew a band');
    const l: Layer = d.kind === 'newbox'
      ? { kind: 'box', id: newId(), name: `Box ${cap.layers.filter((x) => x.kind === 'box').length + 1}`, box: { ...b, colour } }
      : { kind: 'band', id: newId(), name: `Band ${cap.layers.filter((x) => x.kind === 'band').length + 1}`, from: b.y0, to: b.y1, colour };
    insertLayer(l, 'under-text');
    tool = 'move'; refreshKeys();
    changed(`${l.name} drawn in ${COLOUR_NAMES[colour].toLowerCase()} (${d.kind === 'newbox' ? `lines ${b.y0}-${b.y1}, steps ${b.x0}-${b.x1}` : `lines ${b.y0}-${b.y1}`}). Drag it or its handles with Move.`);
  } else if (d.kind === 'move' && d.moved) { remember(`Moved ${cap.layers.find((x) => x.id === d.id)?.name ?? 'a layer'}`, d.start); changed(); }
  else if (d.kind === 'select') changedSelection();
});
screen.addEventListener('dblclick', (e) => {
  if (tool !== 'text') return;
  const p = gridAt(e);
  if (hitRow(p.x, p.y)) {  // double-click a word: select it
    const r = row(); if (!r) return;
    let a = Math.min(cur.col, r.cells.length - 1), b = a;
    if (a < 0) return;
    while (a > 0 && r.cells[a - 1].ch !== ' ') a--;
    while (b < r.cells.length && r.cells[b].ch !== ' ') b++;
    anchor = { row: cur.row, col: a }; cur.col = b; changedSelection(); return;
  }
  snapshot('New text block');
  const t = newTextLayer({ name: `Text ${textLayers(cap).length + 1}`, top: p.y });
  t.rows[0].align = 'centre';
  insertLayer(t, 'top');
  cur = { row: 0, col: 0 }; anchor = null;
  changed(`New text block at line ${p.y}. Type.`);
});
screen.addEventListener('wheel', (e) => {
  const moving = textLayers(cap).some((l) => l.motion.kind !== 'still');
  if (!moving || ph !== null) return;
  e.preventDefault();
  scrollBy(Math.sign(e.deltaY) * 24);
}, { passive: false });
function scrollBy(n: number) {
  const max = scrollMax();
  scroll = Math.max(0, Math.min(max, scroll + n));
  draw(); status(`Scrolled ${scroll} ${isCrawl() ? 'steps' : 'lines'} through the ${isCrawl() ? 'crawl' : 'roll'} (edit view only).`);
}
const isCrawl = () => textLayers(cap).some((l) => l.motion.kind === 'crawl') && !textLayers(cap).some((l) => l.motion.kind === 'roll');
function scrollMax() {
  let m = 0;
  for (const l of textLayers(cap)) {
    if (l.motion.kind === 'still') continue;
    const Ls = lay(l); if (!Ls.length) continue;
    if (l.motion.kind === 'roll') { const last = Ls[Ls.length - 1]; m = Math.max(m, last.y + last.size + 40 - H); }
    else m = Math.max(m, Math.max(...Ls.map((L) => L.x0 + L.width)) + 40 - W);
  }
  return Math.max(0, m);
}
function insertLayer(l: Layer, where: 'top' | 'under-text') {
  if (where === 'top') cap.layers.push(l);
  else { const i = cap.layers.findIndex((x) => x.kind === 'text'); cap.layers.splice(i < 0 ? cap.layers.length : i, 0, l); }
  selId = l.id;
}

// ---------- typing ----------
screen.addEventListener('focus', drawOverlay);
screen.addEventListener('blur', drawOverlay);
screen.addEventListener('keydown', (e) => {
  const k = e.key, ctrl = e.ctrlKey || e.metaKey;
  if (playing && (k === 'Escape' || (ctrl && k === 'Enter'))) { e.preventDefault(); stopPlay(); return; }
  if (ctrl && k === 'Enter') { e.preventDefault(); play(); return; }
  if (k === 'Escape') { if (ph !== null) { ph = null; draw(); status('Back to the edit view.'); } anchor = null; drawOverlay(); return; }
  if (ctrl && k.toLowerCase() === 'z') { e.preventDefault(); return e.shiftKey ? doRedo() : doUndo(); }
  if (ctrl && k.toLowerCase() === 'y') { e.preventDefault(); return doRedo(); }
  if (k === 'PageDown' || k === 'PageUp') { e.preventDefault(); return scrollBy((k === 'PageDown' ? 1 : -1) * (isCrawl() ? 600 : 400)); }
  if (ctrl && /^[1-4]$/.test(k)) { e.preventDefault(); return fontKey(Number(k) - 1); }
  if (e.altKey && /^[1-8]$/.test(k)) { e.preventDefault(); return colourKey(Number(k) - 1); }
  const t = textSel();
  if (!t) return;
  const r = t.rows[cur.row];
  if (ctrl && k.toLowerCase() === 'a') { anchor = { row: 0, col: 0 }; cur = { row: t.rows.length - 1, col: t.rows[t.rows.length - 1].cells.length }; e.preventDefault(); return changedSelection(); }
  if (ctrl && (k === 'ArrowUp' || k === 'ArrowDown')) { e.preventDefault(); return moveRow(k === 'ArrowUp' ? -1 : 1); }
  if (ctrl && k.toLowerCase() === 'd') { e.preventDefault(); return duplicateRow(); }
  if (ctrl || (e.altKey && k.length > 1)) return;
  if (t.locked && (k.length === 1 || ['Enter', 'Backspace', 'Delete', 'Tab'].includes(k))) { e.preventDefault(); return status(`${t.name} is locked: unlock it in the Layers box to type in it.`, true); }
  const move = (fn: () => void) => {
    if (e.shiftKey) { if (!anchor) anchor = { ...cur }; } else anchor = null;
    fn(); e.preventDefault(); changedSelection();
  };
  switch (k) {
    case 'ArrowLeft': return move(() => { if (cur.col > 0) cur.col--; else if (cur.row > 0) { cur.row--; cur.col = t.rows[cur.row].cells.length; } });
    case 'ArrowRight': return move(() => { if (cur.col < r.cells.length) cur.col++; else if (cur.row < t.rows.length - 1) { cur.row++; cur.col = 0; } });
    case 'Home': return move(() => { cur.col = 0; });
    case 'End': return move(() => { cur.col = r.cells.length; });
    case 'ArrowUp': return move(() => { cur.row = Math.max(0, cur.row - 1); cur.col = Math.min(cur.col, t.rows[cur.row].cells.length); keepInView(); });
    case 'ArrowDown': return move(() => { cur.row = Math.min(t.rows.length - 1, cur.row + 1); cur.col = Math.min(cur.col, t.rows[cur.row].cells.length); keepInView(); });
  }
  if (k === 'Tab') {
    e.preventDefault();
    const why = refuse(layerPage(cap, t), r, chipKey, '\t');
    if (why) return status(why, true);
    snapshot('Tab'); deleteSelection(); t.rows[cur.row].cells.splice(cur.col, 0, { ch: '\t', chip: chipKey, colour }); cur.col++;
    return changed();
  }
  if (k === 'Enter') {
    e.preventDefault();
    snapshot('New row'); deleteSelection();
    const rr = t.rows[cur.row];
    const nr: Row = { ...rr, cells: rr.cells.splice(cur.col), gapAbove: rr.gapAbove && cur.col === 0 ? rr.gapAbove : 0 };
    if (cur.col === 0) { nr.gapAbove = rr.gapAbove; rr.gapAbove = cur.row === 0 ? 0 : rr.gapAbove; }
    t.rows.splice(cur.row + 1, 0, nr);
    cur = { row: cur.row + 1, col: 0 }; anchor = null;
    keepInView();
    return changed();
  }
  if (k === 'Backspace' || k === 'Delete') {
    e.preventDefault();
    snapshot('Deleted letters');
    if (deleteSelection()) return changed();
    const rr = t.rows[cur.row];
    if (k === 'Backspace') {
      if (cur.col > 0) { rr.cells.splice(cur.col - 1, 1); cur.col--; }
      else if (cur.row > 0) {
        const prev = t.rows[cur.row - 1];
        cur.col = prev.cells.length;
        prev.cells.push(...rr.cells); t.rows.splice(cur.row, 1); cur.row--;
      } else if (!rr.cells.length && t.rows.length > 1) t.rows.splice(0, 1);
    } else if (cur.col < rr.cells.length) rr.cells.splice(cur.col, 1);
    else if (cur.row < t.rows.length - 1) { rr.cells.push(...t.rows[cur.row + 1].cells); t.rows.splice(cur.row + 1, 1); }
    return changed();
  }
  if (k.length === 1) {
    e.preventDefault();
    let ch = k;
    if (fadaNext) {
      const i = 'aeiouAEIOU'.indexOf(k);
      if (i >= 0) ch = 'áéíóúÁÉÍÓÚ'[i];
      fadaNext = false; refreshKeys();
    }
    // a capitals-only face (Data 70, Oldtimer, Tea Chest...): small letters come out as capitals
    const chip = cap.chips[chipKey];
    if (chip && ch !== ch.toUpperCase() && !hasGlyph(chip, ch) && hasGlyph(chip, ch.toUpperCase())) ch = ch.toUpperCase();
    const hadSel = !!selection();
    const before = JSON.stringify(cap);
    if (hadSel) deleteSelection();
    const why = refuse(layerPage(cap, t), t.rows[cur.row], chipKey, ch);
    if (why) { if (hadSel) restore(before); return status(why, true); }
    const last = hist.undo[hist.undo.length - 1];
    if (hadSel || !last || last.label !== 'Typing' || performance.now() - typedAt > 1500) remember('Typing', before);
    typedAt = performance.now();
    t.rows[cur.row].cells.splice(cur.col, 0, { ch, chip: chipKey, colour });
    cur.col++;
    return changed();
  }
});
/** Keep the cursor's row on screen while scrolling a long roll with the arrow keys. */
let typedAt = 0;
function keepInView() {
  const t = textSel(); if (!t || t.motion.kind !== 'roll' || ph !== null) return;
  const L = lay(t)[cur.row]; if (!L) return;
  if (L.y - scroll + L.size > H - 30) scroll = Math.min(scrollMax(), L.y + L.size + 30 - H);
  if (L.y - scroll < 30) scroll = Math.max(0, L.y - 30);
}
function moveRow(dir: number) {
  const t = textSel(); if (!t) return;
  const j = cur.row + dir;
  if (j < 0 || j >= t.rows.length) return;
  snapshot('Line exchange'); [t.rows[cur.row], t.rows[j]] = [t.rows[j], t.rows[cur.row]]; cur.row = j; anchor = null;
  changed('Line exchange: the row moved ' + (dir < 0 ? 'up.' : 'down.'));
}
function duplicateRow() {
  const t = textSel(); if (!t) return;
  snapshot('Copied a row'); t.rows.splice(cur.row + 1, 0, JSON.parse(JSON.stringify(t.rows[cur.row]))); cur.row++; anchor = null;
  changed('Row copied below.');
}

function changedSelection() {
  drawOverlay(); refreshConsole();
  const cells = selectedCells();
  const t = textSel();
  if (cells.length) status(`${cells.length} letter${cells.length > 1 ? 's' : ''} selected: press a font or colour key to change them, or set the ROWS box.`);
  else if (t) status(`${t.name.toUpperCase()}  ·  ROW ${cur.row + 1}/${t.rows.length}  COL ${cur.col}  ·  FONT ${chipKey + 1}  ${COLOUR_NAMES[colour].toUpperCase()}`);
}
function changed(msg?: string) {
  clampCursor();
  draw(); refreshConsole(); refreshKeys();
  if (msg) return status(msg);
  const warn = limitsWarning();
  if (warn) return status(warn, true);
  changedSelection();
}
/** The machine's page held 25 rows: never more than 25 rows on screen at once, anywhere in a roll. */
function limitsWarning(): string | null {
  for (const l of textLayers(cap)) {
    const Ls = lay(l);
    for (let i = 0; i < Ls.length; i++) {
      let n = 0;
      for (let j = i; j < Ls.length && Ls[j].y < Ls[i].y + H; j++) n++;
      if (n > MAX_ROWS) return `${l.name}: ${n} rows would be on screen at once around row ${i + 1}. The machine showed at most ${MAX_ROWS}: space them out or use fewer.`;
    }
    if (l.motion.kind === 'still') {
      const last = Ls[Ls.length - 1];
      if (last && last.y + last.size + parkShift(l, 0).dy > H) return `${l.name} runs off the bottom of the picture. Set it to Roll in the MOTION box to scroll it, or move it up.`;
    }
  }
  return null;
}

// ---------- the keys strip above the monitor ----------
function fontKey(i: number) {
  if (!cap.chips[i]) return status('Load a font into key ' + (i + 1) + ' first (FONTS box).', true);
  const cells = selectedCells();
  if (cells.length) { snapshot(`Font ${i + 1} on letters`); cells.forEach((c) => { c.chip = i; }); chipKey = i; changed(`Font ${i + 1} on the selection.`); }
  else { chipKey = i; refreshKeys(); changedSelection(); }
  screen.focus();
}
function colourKey(i: number) {
  const cells = selectedCells();
  const sel = layer();
  if (cells.length) { snapshot(`${COLOUR_NAMES[i]} on letters`); cells.forEach((c) => { c.colour = i; }); colour = i; changed(`${COLOUR_NAMES[i]} on the selection.`); }
  else if (sel && (sel.kind === 'box' || sel.kind === 'band') && tool === 'move') {
    snapshot(`${COLOUR_NAMES[i]} ${sel.kind}`); if (sel.kind === 'box') sel.box.colour = i; else sel.colour = i; colour = i; changed(`${sel.name} is now ${COLOUR_NAMES[i].toLowerCase()}.`);
  } else { colour = i; refreshKeys(); changedSelection(); }
  screen.focus();
}
function chipLabel(i: number) {
  const c = cap.chips[i];
  return c ? `${face(c.face).name.replace(' (tabular)', '')} ${c.size}` : 'empty';
}
function swatch(c: number) {
  const p = palette(settings.level)[c];
  return el('span', { class: 'swatch', style: `background: rgb(${p.join(',')})` });
}
function refreshKeys() {
  const fonts = [0, 1, 2, 3].map((i) => el('button', { class: 'key' + (chipKey === i ? ' on' : ''), title: `Font key ${i + 1} (Ctrl+${i + 1}): type in this font, or press it with letters selected to change them.`, onclick: () => fontKey(i) },
    `${i + 1}`, el('span', { class: 'chip', textContent: chipLabel(i) })));
  const cols = KEY_LABELS.map((label, i) => el('button', { class: 'key' + (colour === i ? ' on' : ''), title: `${COLOUR_NAMES[i]} (Alt+${i + 1}): type in this colour, recolour selected letters, or recolour the selected box or band (Move tool).`, onclick: () => colourKey(i) }, swatch(i), label));
  const tools: [Tool, string, string][] = [
    ['text', 'Text', 'Click a row to type; drag across letters to select. Double-click empty picture for a new text block.'],
    ['move', 'Move', 'Drag a text block, box or band on the grid; drag a box\'s or band\'s handles to size it.'],
    ['box', 'Box', 'Draw a vision mixer box: drag a rectangle. It snaps to whole scan lines and 35 ns steps.'],
    ['band', 'Band', 'Draw a colour band: drag from its top line to its bottom line. Bands are full width, like the generator\'s zones.']];
  const fada = el('button', { class: 'key' + (fadaNext ? ' on' : ''), title: 'Logo Compose character combining: puts an accent over the next vowel you type (Alt Gr + vowel works too)',
    onclick: () => { fadaNext = !fadaNext; refreshKeys(); screen.focus(); } }, 'Fada ´');
  keysEl.replaceChildren(
    el('div', { class: 'cap-keygroup' }, el('span', { class: 'cap-keylabel', textContent: 'FONT' }), ...fonts),
    el('div', { class: 'cap-keygroup' }, el('span', { class: 'cap-keylabel', textContent: 'COLOR' }), ...cols, fada),
    el('div', { class: 'cap-keygroup' }, el('span', { class: 'cap-keylabel', textContent: 'TOOL' }),
      ...tools.map(([t, n, h]) => el('button', { class: 'key' + (tool === t ? ' on' : ''), title: h, onclick: () => { tool = t; anchor = null; refreshKeys(); drawOverlay(); screen.focus(); status(h); } }, n))));
  screen.style.cursor = tool === 'text' ? 'text' : tool === 'move' ? 'move' : 'crosshair';
}

// ---------- the timeline under the monitor ----------
function play() {
  if (playing) return stopPlay();
  pc = prepareCaption(cap);
  const from = ph !== null && ph < pc.fields - 1 ? ph : 0;
  playing = { start: performance.now(), from };
  requestAnimationFrame(tick); headTimeline();
}
function stopPlay() { if (!playing) return; playing = null; headTimeline(); status('Stopped. The monitor shows this moment; Esc or "Edit view" goes back to editing everything in place.'); }
function tick() {
  if (!playing) return;
  const f = playing.from + Math.floor((performance.now() - playing.start) * FIELD_RATE / 1000);
  ph = f % pc.fields;
  draw(false);
  status(`PLAYING  ·  ${(ph / FIELD_RATE).toFixed(1)} s  ·  FIELD ${ph + 1} / ${pc.fields}  ·  CTRL+ENTER OR ESC STOPS`);
  requestAnimationFrame(tick);
}
const secs = (f: number) => `${(f / FIELD_RATE).toFixed(1)} s`;
let tl: { range: HTMLInputElement; lcd: HTMLElement; bars: HTMLElement; play: HTMLElement; edit: HTMLElement } | null = null;
/** Move the timeline's playhead, readout and buttons without rebuilding it (so a scrub drag keeps hold of the bar). */
function headTimeline() {
  if (!tl) return;
  const total = pc.fields;
  if (document.activeElement !== tl.range) tl.range.value = String(ph ?? 0);
  tl.lcd.textContent = `${ph === null ? 'EDIT' : secs(ph)} / ${secs(total)}`;
  tl.bars.classList.toggle('has-ph', ph !== null);
  if (ph !== null) tl.bars.style.setProperty('--ph', (ph / Math.max(1, total - 1)).toFixed(4));
  tl.play.textContent = playing ? '■ Stop' : '▶ Play'; tl.play.classList.toggle('on', !!playing);
  tl.edit.classList.toggle('on', ph === null);
}
function drawTimeline() {
  const total = pc.fields;
  const range = el('input', { type: 'range', min: '0', max: String(Math.max(0, total - 1)), value: String(ph ?? 0), title: 'Scrub: drag to any moment and keep editing. The monitor shows the caption as it plays at that field.' }) as HTMLInputElement;
  range.addEventListener('input', () => { if (playing) playing = null; ph = Number(range.value); draw(false); status(`${secs(ph)}  ·  FIELD ${ph + 1} / ${total}. Esc or "Edit view" goes back to editing everything in place.`); });
  const bars = el('div', { class: 'cap-bars' });
  for (const l of [...cap.layers].reverse()) {
    
    const moving = l.kind === 'text' && l.motion.kind !== 'still';
    const s = moving ? (pc.startF.get(l.id) ?? 0) : 0, len = moving ? prep(l as TextLayer).fields : total;
    bars.append(el('div', { class: 'cap-bar' + (l.id === selId ? ' on' : ''), onclick: () => { selId = l.id; refreshConsole(); drawOverlay(); drawTimeline(); } },
      el('span', { class: 'cap-bar-name', textContent: `${l.name}${moving ? ` · ${(l as TextLayer).motion.kind} rate ${(l as TextLayer).motion.rate}` : ' · held'}` }),
      el('span', { class: 'cap-bar-track' }, el('i', { class: moving ? 'mv' : '', style: `left:${(s / total * 100).toFixed(2)}%;width:${Math.max(0.5, Math.min(100, len / total * 100)).toFixed(2)}%` }))));
  }
  if (cap.fadeIn || cap.fadeOut) bars.append(el('div', { class: 'cap-bar' }, el('span', { class: 'cap-bar-name', textContent: 'Key mix' }),
    el('span', { class: 'cap-bar-track' }, el('i', { class: 'mix', style: `left:0;width:${Math.min(100, cap.fadeIn * FIELD_RATE / total * 100)}%` }), el('i', { class: 'mix', style: `right:0;left:auto;width:${Math.min(100, cap.fadeOut * FIELD_RATE / total * 100)}%` }))));
  const playB = el('button', { class: 'key red', title: 'Play the caption as it will appear (Ctrl+Enter)', onclick: () => { play(); screen.focus(); } });
  const editB = el('button', { class: 'key', textContent: 'Edit view', title: 'Everything back where it is laid out, to type and arrange (Esc)', onclick: () => { stopPlay(); ph = null; draw(false); screen.focus(); } });
  const lcd = el('span', { class: 'panel-display cap-lcd' });
  timeEl.replaceChildren(el('div', { class: 'cap-transport' }, playB, editB, range, lcd), bars);
  tl = { range, lcd, bars, play: playB, edit: editB };
  headTimeline();
}

// ---------- the boxes on the right ----------
function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}, ...kids: (Node | string)[]) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') n.className = String(v);
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v as EventListener);
    else if (k === 'style') n.setAttribute('style', String(v));
    else (n as unknown as Record<string, unknown>)[k] = v;
  }
  n.append(...kids);
  return n;
}
function colourSelect(value: number | null, onChange: (v: number | null) => void, allowNone = false) {
  const s = el('select', { onchange: () => onChange(s.value === '' ? null : Number(s.value)) });
  if (allowNone) s.append(el('option', { value: '', textContent: 'None' }));
  COLOUR_NAMES.forEach((n, i) => s.append(el('option', { value: String(i), textContent: n })));
  s.value = value === null ? '' : String(value);
  return s;
}
function field(label: string, control: HTMLElement) {
  const tip = TIPS[label.replace(/ \d+$/, ' n')] ?? '';
  return el('label', { class: 'f', title: tip }, label, control);
}
// Hover tips: what each control does, and what the real machine did. Plain text, easy to change.
const TIPS: Record<string, string> = {
  'Font load n': 'Pick a typeface and height for this font key. On the machine a font was a chip you loaded; four could be in at once.',
  Position: 'Where this row sits across the picture: left, centre (auto centring line) or right.',
  Edging: 'Character edging: an offset edge, a continuous drop shadow, a full outline, or see-through letters with only the outline showing.',
  Direction: 'Which way the edge or shadow falls (7 positions on the machine), or which way the layer rolls or crawls.',
  'Edge size (lines)': 'How deep the edge or shadow is, in TV scan lines.',
  'Edge colour': 'Any of the eight colours. Dark edges keep light letters readable over pictures.',
  Italic: 'Slant in 12.5 degree steps, forward or reverse (Logo Compose option).',
  Width: 'Normal, condensed or extended letters (Logo Compose option). Condensed fits long names on a strap.',
  'Height cut': 'Logo Compose height reduction: drop every 4th or every 2nd scan line to make squat letters.',
  'Space above': 'Extra scan lines above this row, to separate a name from a job title.',
  Background: 'The colour behind everything. Make it the key colour (or turn on See-through background) to lay the caption over a picture.',
  'Key colour': 'The colour that becomes transparent in exports: what the keyer cut out when the caption went over the picture.',
  'Tab positions': 'Up to 10 stops, in 35 ns steps from the left. Tab jumps to the next one: use them to line up columns (results, credits).',
  'Line spacing': 'Scan lines between rows (the photos show about 11 to 12).',
  'First row at line': 'Scan line where this block\'s first row starts. Top, Centre and Lower third set it for you; Move drags it.',
  'Moved across': 'Steps this block is moved left (minus) or right from where its rows sit. An app extra: the machine placed rows left, centre, right or on tabs.',
  This: 'Hold still, roll (credits) or crawl (a ticker along the bottom).',
  Rate: 'Roll or crawl speed, 1 (slow) to 10 (fast): the machine\'s ten rates. It moves once per field, 50 times a second.',
  Masking: 'Where moving text is visible: the whole picture, the safe title area, or between two of eight positions.',
  'Starts at': 'Seconds into the caption before this layer starts moving (app extra).',
  'Mix in': 'Fade the whole caption in with the key mix, up to 3 seconds. Cut = straight on.',
  'Mix out': 'Fade the whole caption out, up to 3 seconds.',
  'Hold (seconds)': 'How long the caption stays up when nothing in it moves.',
  Name: 'What this is called in the lists and the file name.',
  Colour: 'One of the eight colours.',
};
function num(value: number, min: number, max: number, onChange: (v: number) => void, step = 1) {
  const i = el('input', { type: 'number', min: String(min), max: String(max), step: String(step), value: String(value) }) as HTMLInputElement;
  i.addEventListener('change', () => {
    const v = Math.max(min, Math.min(max, Math.round((Number(i.value) || 0) / step) * step));
    i.value = String(+v.toFixed(2)); onChange(+v.toFixed(2));
  });
  return i;
}
function pick<T extends string | number>(options: [T, string][], value: T, onChange: (v: T) => void) {
  const s = el('select') as HTMLSelectElement;
  options.forEach(([v, t]) => s.append(el('option', { value: String(v), textContent: t })));
  s.value = String(value);
  s.addEventListener('change', () => onChange((typeof value === 'number' ? Number(s.value) : s.value) as T));
  return s;
}
function text(value: string, onChange: (v: string) => void, title = '') {
  const i = el('input', { type: 'text', value, title }) as HTMLInputElement;
  i.addEventListener('change', () => onChange(i.value));
  return i;
}
/** A change from a box on the right, remembered for undo under a plain name (the message's first words, or what changed). */
function edit(fn: () => void, msg?: string) {
  const sel = layer();
  snapshot(msg ? msg.split(/[.:(]/)[0].slice(0, 48) : `Changed ${sel ? sel.name : cap.name}`);
  fn(); changed(msg);
}
const k = (label: string, h: string, act: () => void, cls = 'key', dis = false) => { const b = el('button', { class: cls, title: h, onclick: act, textContent: label }) as HTMLButtonElement; b.disabled = dis; return b; };

let histUi: { box: HTMLElement; fill: () => void } | null = null;
/** The shared History list (same as PAINT and EDIT): click a step to go back to just before it. */
function historyUi() {
  if (!histUi) {
    const h = historyList(hist, { changed: () => changed(), foot: () => `${hist.undo.length} to undo, ${hist.redo.length} to redo · Ctrl+Z / Ctrl+Y` });
    histUi = { box: el('fieldset', {}, el('legend', { textContent: 'History' }), h.list, h.foot), fill: h.fill };
  }
  return histUi;
}

function refreshConsole() {
  const sel = layer();
  const boxes: HTMLElement[] = [capsBox(), layersBox()];
  if (sel?.kind === 'text') boxes.push(textBox(sel), rowsBox(), motionBox(sel));
  else if (sel?.kind === 'image') boxes.push(logoBox(sel));
  else if (sel) boxes.push(shapeBox(sel));
  boxes.push(historyUi().box, captionBox(), fontsBox(), pasteBox(), stylesBox(), exportBox(), viewBox());
  con.replaceChildren(...boxes);
  historyUi().fill();
}

let templateId = TEMPLATES[0].id;
const thumbs = new Map<Caption, { v: string; c: HTMLCanvasElement }>();
function thumb(c: Caption) {
  const v = JSON.stringify(c);
  let t = thumbs.get(c);
  if (t && t.v === v) return t.c;
  const cv = el('canvas', { width: 64, height: 48 }) as HTMLCanvasElement;
  try {
    const r = new Raster(); captionField(prepareCaption(c), 0, r, { parked: true, flashOn: true });
    const im = render(r, c, settings.level, 64, 1, false), tmp = document.createElement('canvas'); tmp.width = 64; tmp.height = H;
    tmp.getContext('2d')!.putImageData(im, 0, 0); cv.getContext('2d')!.drawImage(tmp, 0, 0, 64, 48);
  } catch { /* a thumbnail is only a convenience */ }
  thumbs.set(c, { v, c: cv });
  return cv;
}
function capsBox() {
  const swap = (i: number, j: number) => { if (j < 0 || j >= caps.length) return; [caps[i], caps[j]] = [caps[j], caps[i]]; if (ci === i) ci = j; else if (ci === j) ci = i; refreshConsole(); };
  const rows: LayerRow[] = caps.map((c, i) => ({
    id: i, label: () => `${c.name}  ·  ${describe(c)}`, help: 'Open this caption', on: i === ci,
    thumb: { draw: (g, w, h) => g.drawImage(thumb(c), 0, 0, w, h), ver: () => 0 },
    move: (dir) => swap(i, i - dir),
  }));
  const list = layerList(rows, { pick: (id) => { if (id !== null) setCaption(id); }, changed: () => {} }).el;
  const t = TEMPLATES.find((x) => x.id === templateId)!;
  return el('fieldset', {}, el('legend', { textContent: 'Captions' }), list,
    el('div', { class: 'keys col3' },
      k('New', 'A new empty caption with the same fonts', () => { const c = newCaption(); c.chips = JSON.parse(JSON.stringify(cap.chips)); c.name = `Caption ${caps.length + 1}`; caps.push(c); setCaption(caps.length - 1); }),
      k('Copy', 'A copy of this caption', () => { const c = JSON.parse(JSON.stringify(cap)) as Caption; c.name += ' copy'; caps.splice(ci + 1, 0, c); setCaption(ci + 1); }),
      k('Delete', 'Remove this caption from the file', () => { if (caps.length < 2) return status('The file always keeps one caption.', true); caps.splice(ci, 1); setCaption(Math.min(ci, caps.length - 1)); })),
    field('Name', text(cap.name, (v) => edit(() => { cap.name = v.trim() || 'Caption'; }))),
    el('div', { class: 'fontload' },
      pick(TEMPLATES.map((x) => [x.id, x.name] as [string, string]), templateId, (v) => { templateId = v; refreshConsole(); }),
      k('New from it', 'A new caption from this template, added to the list', () => {
        const c = pageToCaption(t.make(), t.name); caps.push(c); setCaption(caps.length - 1);
        status(`"${t.name}" added. Click a row and type over it.`);
      }, 'key red')),
    el('div', { class: 'small', textContent: t.note }));
}
function describe(c: Caption) {
  const ts = textLayers(c), mv = ts.filter((l) => l.motion.kind !== 'still');
  return mv.length ? mv.map((l) => l.motion.kind).join(' + ') : 'still';
}

function layersBox() {
  const top = [...cap.layers].reverse();
  const fill = (c: number) => (g: CanvasRenderingContext2D, w: number, h: number) => { const p = palette(settings.level)[c]; g.fillStyle = `rgb(${p.join(',')})`; g.fillRect(0, 0, w, h); };
  const rows: LayerRow[] = top.map((l, i) => ({
    id: i,
    label: () => (l.kind === 'text' ? (l.motion.kind === 'roll' ? '↕ ' : l.motion.kind === 'crawl' ? '↔ ' : 'T  ') : l.kind === 'box' ? '▣  ' : l.kind === 'image' ? '✎  ' : '▬  ') + l.name,
    help: 'Work on this layer', on: l.id === selId,
    visible: { get: () => !l.hidden, set: (v) => { l.hidden = !v; draw(); } },
    locked: { get: () => !!l.locked, toggle: () => { l.locked = !l.locked; refreshConsole(); }, help: 'Lock: a locked layer can\'t be typed in, moved or changed.' },
    thumb: l.kind === 'box' ? { draw: fill(l.box.colour), ver: () => l.box.colour } : l.kind === 'band' ? { draw: fill(l.colour), ver: () => l.colour } : undefined,
    move: (dir) => moveLayer(l, dir),
  }));
  rows.push({ id: null, label: () => `Background (${COLOUR_NAMES[cap.background].toLowerCase()})`, help: 'The caption\'s background colour: set it in the CAPTION box.', on: false,
    thumb: { draw: fill(cap.background), ver: () => cap.background } });
  const list = layerList(rows, { pick: (id) => { if (id === null) return; selId = top[id].id; anchor = null; cur = { row: 0, col: 0 }; changed(); }, changed: () => {} }).el;
  const sel = layer();
  return el('fieldset', {}, el('legend', { textContent: 'Layers' }), list,
    el('div', { class: 'keys' },
      k('+ Text', 'A new text block on top', () => edit(() => { const t = newTextLayer({ name: `Text ${textLayers(cap).length + 1}` }); insertLayer(t, 'top'); cur = { row: 0, col: 0 }; screen.focus(); }, 'New text block: type.')),
      k('+ Box', 'Draw a box: the Box tool', () => { tool = 'box'; refreshKeys(); status('Drag a rectangle on the monitor.'); screen.focus(); }),
      k('+ Band', 'Draw a band: the Band tool', () => { tool = 'band'; refreshKeys(); status('Drag from the band\'s top line to its bottom line.'); screen.focus(); }),
      k('Duplicate', 'A copy of the selected layer, on top of it', () => { if (!sel) return; edit(() => { const c = JSON.parse(JSON.stringify(sel)) as Layer; c.id = newId(); c.name += ' copy'; cap.layers.splice(cap.layers.indexOf(sel) + 1, 0, c); selId = c.id; }); }, 'key', !sel),
      k('Delete', 'Remove the selected layer', () => { if (!sel) return; if (sel.locked) return status('Unlock it first.', true); edit(() => { cap.layers.splice(cap.layers.indexOf(sel), 1); selId = cap.layers[cap.layers.length - 1]?.id ?? null; }); }, 'key', !sel)),
    el('div', { class: 'small', textContent: 'Top of the list is in front. Bands and boxes are drawn under the text unless you move them up. Ticks hide a layer while you work; exports always show every layer.' }));
}
function moveLayer(l: Layer, dir: number) {
  const i = cap.layers.indexOf(l), j = i + dir;
  if (j < 0 || j >= cap.layers.length) return;
  edit(() => { [cap.layers[i], cap.layers[j]] = [cap.layers[j], cap.layers[i]]; }, `${l.name} moved ${dir > 0 ? 'in front of' : 'behind'} ${cap.layers[i].name}.`);
}

function rowsBox() {
  const rs = selectedRows();
  const r = rs[0];
  if (!r) return el('fieldset', {}, el('legend', { textContent: 'Rows' }));
  const set = (fn: (r: Row) => void) => edit(() => rs.forEach(fn));
  const italics: [number, string][] = [[-2, '25° reverse'], [-1, '12.5° reverse'], [0, 'Upright'], [1, '12.5°'], [2, '25°']];
  const edges: [EdgeMode, string][] = [['none', 'None'], ['shadow', 'Edge (offset)'], ['drop', 'Drop shadow'], ['outline', 'Full outline'], ['see-through', 'See-through']];
  const s = selection();
  const what = s && s.r1 > s.r0 ? `Rows ${s.r0 + 1}-${s.r1 + 1}` : `Row ${cur.row + 1}`;
  const box = el('fieldset', {}, el('legend', { textContent: 'Rows' }),
    el('div', { class: 'small', textContent: `${what}: every setting here changes ${rs.length > 1 ? 'all of them' : 'this row'}.` }),
    field('Position', pick<Row['align']>([['left', 'Left'], ['centre', 'Centre'], ['right', 'Right']], r.align, (v) => set((x) => { x.align = v; }))),
    field('Edging', pick(edges, r.edge, (v) => set((x) => { x.edge = v; }))));
  if (r.edge === 'shadow' || r.edge === 'drop') box.append(field('Direction', pick(EDGE_POSITIONS.map((p) => [p.id, p.label] as [string, string]), r.edgePos, (v) => set((x) => { x.edgePos = v; }))));
  if (r.edge !== 'none') box.append(field('Edge size (lines)', num(r.edgeSize, 1, 16, (v) => set((x) => { x.edgeSize = v; }))), field('Edge colour', colourSelect(r.edgeColour, (v) => set((x) => { x.edgeColour = v ?? 6; }))));
  box.append(
    field('Italic', pick(italics, r.italic, (v) => set((x) => { x.italic = v; }))),
    field('Width', pick<string>([['normal', 'Normal'], ['condensed', 'Condensed'], ['extended', 'Extended']], r.width ?? 'normal', (v) => set((x) => { x.width = v as Row['width']; }))),
    field('Height cut', pick<number>([[0, 'Full height'], [25, '25% (every 4th line out)'], [50, '50% (every 2nd line out)']], r.heightCut, (v) => set((x) => { x.heightCut = v as Row['heightCut']; }))),
    el('div', { class: 'keys two' },
      el('button', { class: 'key' + (r.mirror ? ' on' : ''), textContent: 'Mirror', onclick: () => set((x) => { x.mirror = !r.mirror; }) }),
      el('button', { class: 'key' + (r.flip ? ' on' : ''), textContent: 'Upside down', onclick: () => set((x) => { x.flip = !r.flip; }) })),
    field('Space above', num(r.gapAbove, 0, 600, (v) => set((x) => { x.gapAbove = v; }))),
    el('div', { class: 'keys' },
      k('Flash', 'Character flash: the selected letters (or this row) flash on and off', () => toggleFlash()),
      k('Row up', 'Line exchange: swap this row with the one above (Ctrl+Up)', () => moveRow(-1)),
      k('Row down', 'Line exchange: swap this row with the one below (Ctrl+Down)', () => moveRow(1)),
      k('Copy row', 'A copy of this row below it (Ctrl+D)', () => duplicateRow()),
      k('Box behind', 'A mixer box sized to these rows, under the text', () => boxBehind())));
  return box;
}
function toggleFlash() {
  let cells = selectedCells();
  if (!cells.length) cells = row()?.cells ?? [];
  if (!cells.length) return status('Nothing to flash: type something first.', true);
  const on = !cells.every((c) => c.flash);
  edit(() => cells.forEach((c) => { if (on) c.flash = true; else delete c.flash; }), on ? 'Flash on: press Play to see it.' : 'Flash off.');
}
function boxBehind() {
  const t = textSel(); if (!t) return;
  const s = selection(), r0 = s ? s.r0 : cur.row, r1 = s ? s.r1 : cur.row;
  const Ls = lay(t).slice(r0, r1 + 1).filter((_, i) => t.rows[r0 + i].cells.length);
  if (!Ls.length) return status('Type something on this row first, then add the box behind it.', true);
  const d = parkShift(t, 0);
  const b = { x0: Math.max(0, Math.min(...Ls.map((L) => L.x0)) + d.dx - 24), x1: Math.min(W - 1, Math.max(...Ls.map((L) => L.x0 + L.width)) + d.dx + 24),
    y0: Math.max(0, Ls[0].y - 6), y1: Math.min(H - 1, Ls[Ls.length - 1].y + Ls[Ls.length - 1].size + 6), colour: 2 };
  edit(() => { const l: BoxLayer = { kind: 'box', id: newId(), name: `Box ${cap.layers.filter((x) => x.kind === 'box').length + 1}`, box: b }; cap.layers.splice(cap.layers.indexOf(t), 0, l); },
    'Box added behind the rows: pick it in Layers, then press a colour key with Move, or drag its handles.');
}

function textBox(t: TextLayer) {
  const Ls = lay(t);
  const blockH = () => { const l = lay(t); const last = l[l.length - 1]; return last.y + last.size - l[0].y; };
  return el('fieldset', {}, el('legend', { textContent: 'Selected layer' }),
    field('Name', text(t.name, (v) => edit(() => { t.name = v.trim() || 'Text'; }))),
    field('First row at line', num(t.top, -4000, H - 1, (v) => edit(() => { t.top = v; }))),
    field('Line spacing', num(t.lineSpacing, 0, 200, (v) => edit(() => { t.lineSpacing = v; }))),
    field('Moved across', num(t.shiftX, -W, W, (v) => edit(() => { t.shiftX = v; }))),
    el('div', { class: 'keys col3' },
      k('Top', 'First row at the top of the safe title area', () => edit(() => { t.top = TITLE_SAFE.y0; })),
      k('Centre', 'The block in the middle, top to bottom (auto centring page)', () => edit(() => { t.top = Math.round((H - blockH()) / 2); })),
      k('Lower third', 'Last row on the bottom of the safe title area (auto lower third)', () => edit(() => { t.top = TITLE_SAFE.y1 - blockH(); }))),
    el('div', { class: 'keys col3' },
      ...(['left', 'centre', 'right'] as Row['align'][]).map((a) => k('All ' + a, `Every row ${a === 'centre' ? 'centred' : 'to the ' + a}`, () => edit(() => { t.rows.forEach((r) => { r.align = a; }); t.shiftX = 0; })))),
    el('div', { class: 'small', textContent: `${t.rows.length} row${t.rows.length > 1 ? 's' : ''}, lines ${Ls[0]?.y ?? t.top} to ${Ls.length ? Ls[Ls.length - 1].y + Ls[Ls.length - 1].size : t.top}. Drag it with the Move tool.` }));
}

function logoBox(l: ImageLayer) {
  return el('fieldset', {}, el('legend', { textContent: 'Selected layer' }),
    field('Name', text(l.name, (v) => edit(() => { l.name = v.trim() || l.name; }))),
    field('Top line', num(l.y, -H, H - 1, (v) => edit(() => { l.y = v; }))),
    field('Left step', num(l.x, -W, W - 1, (v) => edit(() => { l.x = v; }))),
    el('div', { class: 'small', textContent: `A logo from PAINT: ${l.w} steps by ${l.h} lines, in the eight colour keys, see-through where the picture was (after the Logo Compose and Camera Compose options). Drag it with Move. To change the picture, change it in PAINT and send it again.` }));
}
function shapeBox(l: BoxLayer | BandLayer) {
  const box = el('fieldset', {}, el('legend', { textContent: 'Selected layer' }), field('Name', text(l.name, (v) => edit(() => { l.name = v.trim() || l.name; }))));
  if (l.kind === 'band') {
    box.append(field('Colour', colourSelect(l.colour, (v) => edit(() => { l.colour = v ?? 0; }))),
      field('Top line', num(l.from, 0, H - 1, (v) => edit(() => { l.from = v; }))), field('Bottom line', num(l.to, 0, H - 1, (v) => edit(() => { l.to = v; }))),
      el('div', { class: 'small', textContent: 'A colour band: whole scan lines, full width (from line, to line). The caption generator\'s own background zones.' }));
  } else {
    const b = l.box;
    box.append(field('Colour', colourSelect(b.colour, (v) => edit(() => { b.colour = v ?? 2; }))),
      field('Top line', num(b.y0, 0, H - 1, (v) => edit(() => { b.y0 = v; }))), field('Bottom line', num(b.y1, 0, H - 1, (v) => edit(() => { b.y1 = v; }))),
      field('Left step', num(b.x0, 0, W - 1, (v) => edit(() => { b.x0 = v; }))), field('Right step', num(b.x1, 0, W - 1, (v) => edit(() => { b.x1 = v; }))),
      el('div', { class: 'small', textContent: 'A vision mixer box (top line, bottom line, left step, right step). The caption generator could only colour whole scan lines, so studios laid a box from the mixer\'s pattern and matte generators. Drag it or its handles with Move.' }));
  }
  return box;
}

/** How long a moving layer takes at each rate, in fields (the machine's travel, from blanking to blanking). */
function travelAt(l: TextLayer, rate: number) {
  const p = prep(l); const m = { ...l.motion, fadeIn: 0, fadeOut: 0, hold: 0, rate };
  const [a, b] = motionWindow(m);
  const extent = m.kind === 'roll' ? p.box.y1 - p.box.y0 : p.box.x1 - p.box.x0;
  const speed = m.kind === 'roll' ? ROLL_RATES[rate - 1] : CRAWL_RATES[rate - 1];
  return Math.ceil((b - a + extent) / speed) + 1;
}
function motionBox(t: TextLayer) {
  const m = t.motion;
  const set = (fn: (m: LayerMotion) => void, msg?: string) => edit(() => fn(t.motion), msg);
  const box = el('fieldset', {}, el('legend', { textContent: 'Motion' }),
    field('This', pick<string>([['still', 'Hold still'], ['roll', 'Roll (vertical)'], ['crawl', 'Crawl (horizontal)']], m.kind, (v) => set((x) => {
      x.kind = v as LayerMotion['kind'];
      if (v === 'roll' && !['up', 'down'].includes(x.dir)) x.dir = 'up';
      if (v === 'crawl' && !['left', 'right'].includes(x.dir)) x.dir = 'left';
      if (v === 'crawl') t.rows.forEach((r) => { r.align = 'left'; });
      scroll = 0;
    }))));
  if (m.kind !== 'still') {
    const roll = m.kind === 'roll';
    const fit = el('input', { type: 'number', min: '1', max: '600', step: '0.5', value: (travelAt(t, m.rate) / FIELD_RATE).toFixed(1), title: 'Seconds you want it to take' }) as HTMLInputElement;
    box.append(
      field('Direction', pick<string>(roll ? [['up', 'Roll up'], ['down', 'Roll down']] : [['left', 'Crawl left'], ['right', 'Crawl right']], m.dir, (v) => set((x) => { x.dir = v as LayerMotion['dir']; }))),
      field('Rate', pick<number>(Array.from({ length: 10 }, (_, i) => [i + 1, `${i + 1}  ·  ${secs(travelAt(t, i + 1))}  (${roll ? ROLL_RATES[i] + ' line' + (ROLL_RATES[i] > 1 ? 's' : '') : CRAWL_RATES[i] + ' steps'} a field)`] as [number, string]), m.rate, (v) => set((x) => { x.rate = v; }))),
      el('div', { class: 'fontload' }, fit, k('Fit rate', 'Pick the machine rate that comes closest to this many seconds', () => {
        const want = Number(fit.value) * FIELD_RATE; let best = 1;
        for (let r = 1; r <= 10; r++) if (Math.abs(travelAt(t, r) - want) < Math.abs(travelAt(t, best) - want)) best = r;
        set((x) => { x.rate = best; }, `Rate ${best}: ${secs(travelAt(t, best))}, the closest of the machine's ten rates to ${fit.value} s.`);
      })),
      field('Masking', pick<string>([['blanking', 'Blanking to blanking'], ['safe', 'Safe title'], ['custom', 'Programmable (8 positions)']], m.mask, (v) => set((x) => { x.mask = v as LayerMotion['mask']; }))));
    if (m.mask === 'custom') {
      const unit = roll ? H : W, what = roll ? 'line' : 'step';
      const pos = (from: boolean): [number, string][] => Array.from({ length: 8 }, (_, i) => { const n = from ? i : i + 1; return [n, `${i + 1}  (${what} ${Math.round(unit * n / 8)})`] as [number, string]; });
      box.append(field(roll ? 'Mask top' : 'Mask left', pick<number>(pos(true), m.maskFrom, (v) => set((x) => { x.maskFrom = v; }))),
        field(roll ? 'Mask bottom' : 'Mask right', pick<number>(pos(false), m.maskTo, (v) => set((x) => { x.maskTo = v; }))));
    }
    if (roll) box.append(k('Window under held layers', 'Programmable masking: the roll shows only below the held text, bands and boxes at the top of the picture (the nearest of the 8 positions)', () => maskUnderHeld(t)));
    box.append(field('Starts at', num(m.start, 0, 120, (v) => set((x) => { x.start = v; }), 0.1)),
      el('div', { class: 'small', textContent: 'Scroll the monitor (wheel or Page Up / Down) to type further down a long roll. The machine\'s rates and 8 mask positions are stand-ins: the brochure doesn\'t give them.' }));
  }
  return box;
}
function maskUnderHeld(t: TextLayer) {
  let bottom = 0;
  for (const l of cap.layers) {
    if (l === t || l.hidden) continue;
    if (l.kind === 'band') { const lo = Math.max(l.from, l.to); if (lo < H / 2) bottom = Math.max(bottom, lo); }
    else if (l.kind === 'box') { const lo = Math.max(l.box.y0, l.box.y1); if (lo < H / 2) bottom = Math.max(bottom, lo); }
    else if (l.kind === 'image') { const lo = l.y + l.h; if (lo < H / 2) bottom = Math.max(bottom, lo); }
    else if (l.motion.kind === 'still') for (const L of lay(l)) if (L.y + L.size < H / 2) bottom = Math.max(bottom, L.y + L.size);
  }
  if (!bottom) return status('Nothing held in the top half of the picture to roll under.', true);
  const from = Math.min(7, Math.ceil((bottom + 1) / (H / 8)));
  // the roll's place on the page doesn't change where it travels, so lay it out at the top of its window to edit
  edit(() => { t.motion.mask = 'custom'; t.motion.maskFrom = from; t.motion.maskTo = 8; t.top = Math.round(H * from / 8) + 8; scroll = 0; },
    `The roll now shows from line ${Math.round(H * from / 8)} down (mask position ${from + 1}), under the held layers that end on line ${bottom}.`);
}

function captionBox() {
  const fades = FADE_STEPS.map((s) => [s, s ? `${s} s` : 'Cut'] as [number, string]);
  const on = cap.keyColour !== null;
  return el('fieldset', {}, el('legend', { textContent: 'Caption' }),
    field('Background', colourSelect(cap.background, (v) => edit(() => { cap.background = v ?? 6; }))),
    el('button', { class: 'key' + (on ? ' on' : ''), style: 'width: 100%; margin: 4px 0',
      textContent: on ? `See-through: ${COLOUR_NAMES[cap.keyColour!]} (on)` : 'See-through background: off',
      title: 'On: the background colour is keyed out, so exports have a transparent background.',
      onclick: () => {
        edit(() => { cap.keyColour = cap.keyColour === null ? cap.background : null; });
        if (cap.keyColour === null) return status('See-through off: exports have a solid background.');
        const clash = textLayers(cap).some((l) => l.rows.some((r) => r.cells.some((c) => c.colour === cap.keyColour) || (r.edge !== 'none' && r.edgeColour === cap.keyColour)));
        if (clash) status(`See-through on, but some letters or edges are ${COLOUR_NAMES[cap.keyColour].toLowerCase()} too, so they vanish as well (the machine keyed one colour).`, true);
        else status(`See-through on: ${COLOUR_NAMES[cap.keyColour].toLowerCase()} is transparent in every export.`);
      } }),
    field('Key colour', colourSelect(cap.keyColour, (v) => edit(() => { cap.keyColour = v; }), true)),
    field('Tab positions', tabInput()),
    el('div', { class: 'keys two' }, field('Mix in', pick<number>(fades, cap.fadeIn, (v) => edit(() => { cap.fadeIn = v; }))), field('Mix out', pick<number>(fades, cap.fadeOut, (v) => edit(() => { cap.fadeOut = v; })))),
    field('Hold (seconds)', num(cap.hold, 1, 600, (v) => edit(() => { cap.hold = v; }))),
    el('div', { class: 'small', textContent: `Length ${secs(pc.fields)}${pc.moving ? ' (until the last moving layer has gone)' : ''}. In EDIT you can drag it to any length.` }));
}
function tabInput() {
  const i = el('input', { type: 'text', value: (cap.tabs ?? defaultTabs()).join(', '), title: 'Up to 10 positions, in 35 ns steps from the left (0 to 1485)' }) as HTMLInputElement;
  i.addEventListener('change', () => {
    const t = i.value.split(/[ ,]+/).map(Number).filter((n) => Number.isFinite(n) && n >= 0 && n < W).sort((a, b) => a - b).slice(0, MAX_TABS);
    edit(() => { cap.tabs = t; });
  });
  return i;
}

function fontsBox() {
  const load = el('div');
  const faceOptions: [string, string][] = [['', 'empty'],
    ...FACES.filter((f) => !f.madeToOrder).map((f) => [f.id, f.name] as [string, string]),
    ...FACES.filter((f) => f.madeToOrder).map((f) => [f.id, f.name + ' (order)'] as [string, string])];
  for (let i = 0; i < 4; i++) {
    const c = cap.chips[i];
    const inUse = () => textLayers(cap).some((l) => l.rows.some((r) => r.cells.some((cell) => cell.chip === i)));
    const facePick = pick(faceOptions, c ? c.face : '', (v) => {
      if (!v && inUse()) return status('Text in this caption uses this font; change that text first.', true);
      if (!v) return edit(() => { cap.chips[i] = null; });
      const f = face(v);
      const size = c && sizesFor(f).some((x) => x.size === c.size) ? c.size : (f.sizes[0] ?? 34);
      edit(() => { cap.chips[i] = { face: v, size }; });
      fontNote(f, size);
    });
    facePick.title = 'The typeface on this font key';
    const r = el('div', { class: 'fontload' }, facePick);
    if (c) {
      const f = face(c.face);
      const sizePick = pick(sizesFor(f).map((x) => [x.size, x.library ? `${x.size} lines` : `${x.size} (order)`] as [number, string]), c.size,
        (v) => { edit(() => { cap.chips[i] = { face: c.face, size: Number(v) }; }); fontNote(f, Number(v)); });
      sizePick.title = 'Height in TV scan lines. Plain numbers are the font sheet\'s library sizes; "(order)" heights were custom-made fonts.';
      r.append(sizePick);
    }
    load.append(field(`Font load ${i + 1}`, r));
  }
  const lineHelp = cap.chips[chipKey]?.face === LINE_FACE
    ? el('div', { class: 'small', textContent: 'Line segment keys: ' + Object.entries(LINE_KEYS).map(([a, b]) => `${a} ${b}`).join(' · ') }) : '';
  return el('fieldset', {}, el('legend', { textContent: 'Fonts' }), load, lineHelp,
    el('div', { class: 'small', textContent: 'Four fonts at once, as the machine. Heights are TV scan lines (16 to 256). Plain heights are the font sheet\'s library sizes; "(order)" ones were custom fonts a station paid for.' }));
}
function fontNote(f: ReturnType<typeof face>, size: number) {
  const lib = f.sizes.includes(size);
  const caps = !Object.keys(f.glyphs).some((x) => /[a-z]/.test(x)) && f.id !== LINE_FACE;
  status(`${f.name} ${size}: ${f.madeToOrder ? 'made to order (' + (f.why ?? '') + ')' : lib ? 'a library size on the font sheet' : 'made to order at this height (the sheet sells ' + f.sizes.join(', ') + ')'}.${caps ? ' Capitals and figures only, as on the sheet.' : ''}`);
}

let pasteText = '';
function pasteBox() {
  const ta = el('textarea', { rows: 6, value: pasteText, placeholder: 'PRODUCER\n1:Declan Walsh\n\nDIRECTOR\n1:Úna Brennan', title: 'One line per row. Start a line with 1: to 4: for that font key (otherwise the current one). A blank line adds space above the next row.' }) as HTMLTextAreaElement;
  ta.addEventListener('input', () => { pasteText = ta.value; });
  const go = (replace: boolean) => {
    const t = textSel();
    if (!t) return status('Pick a text layer first (or + Text in the Layers box).', true);
    const lines = pasteText.replace(/\r/g, '').split('\n');
    const rows: Row[] = [], problems: string[] = [];
    const base = { ...t.rows[cur.row], cells: [] as Cell[] };
    let gap = 0;
    const pg = layerPage(cap, t);
    lines.forEach((line, n) => {
      if (!line.trim()) { gap += 20; return; }
      let chip = chipKey, s = line;
      const m = /^([1-4]):/.exec(line); if (m) { chip = Number(m[1]) - 1; s = line.slice(2); }
      const r: Row = { ...base, gapAbove: rows.length || !replace ? gap : 0, cells: [] };
      if (rows.length || !replace) r.gapAbove = gap;
      gap = 0;
      for (let ch of s) {
        const c = cap.chips[chip];
        if (c && ch !== ch.toUpperCase() && !hasGlyph(c, ch) && hasGlyph(c, ch.toUpperCase())) ch = ch.toUpperCase();
        const why = refuse(pg, r, chip, ch === '\t' ? '\t' : ch);
        if (why) { problems.push(`line ${n + 1}: ${why}`); break; }
        r.cells.push({ ch, chip, colour });
      }
      rows.push(r);
    });
    if (!rows.length) return status('Nothing to add: type or paste some lines first.', true);
    edit(() => { if (replace) t.rows = rows; else t.rows.splice(cur.row + 1, 0, ...rows); });
    status(problems.length ? `Added ${rows.length} rows, but ${problems.length} had a problem (cut short there): ${problems.slice(0, 3).join('; ')}` : `${replace ? 'Replaced the rows with' : 'Added'} ${rows.length} rows.`, problems.length > 0);
  };
  return el('fieldset', {}, el('legend', { textContent: 'Paste rows' }), ta,
    el('div', { class: 'keys two' }, k('Replace rows', 'Put these lines in place of the selected text layer\'s rows', () => go(true)), k('Add after cursor', 'Add these lines after the cursor\'s row', () => go(false))),
    el('div', { class: 'small', textContent: 'One line per row, in the current colour and the cursor row\'s look. "1:" to "4:" at the start picks the font key. Every letter is checked as if typed.' }));
}

let styleName = '';
function stylesBox() {
  const styles = cap.styles ?? [];
  const nm = el('input', { type: 'text', value: styleName, placeholder: 'Job title', title: 'A name for this look' }) as HTMLInputElement;
  nm.addEventListener('input', () => { styleName = nm.value; });
  const apply = (s: RowStyle) => {
    const rs = selectedRows(); if (!rs.length) return status('Click a row first.', true);
    edit(() => rs.forEach((r) => { const cells = r.cells; Object.assign(r, JSON.parse(JSON.stringify(s.row))); r.cells = cells; cells.forEach((c) => { if (cap.chips[s.chip]) c.chip = s.chip; c.colour = s.colour; }); }),
      `"${s.name}" on ${rs.length} row${rs.length > 1 ? 's' : ''}.`);
  };
  return el('fieldset', {}, el('legend', { textContent: 'Styles' }),
    ...styles.map((s, i) => el('div', { class: 'fontload' }, k(s.name, `Give the selected rows this look: font ${s.chip + 1}, ${COLOUR_NAMES[s.colour].toLowerCase()}, and its row settings`, () => apply(s)),
      k('✕', 'Remove this style', () => edit(() => { styles.splice(i, 1); }), 'key dark'))),
    el('div', { class: 'fontload' }, nm, k('Save look', 'Save the cursor row\'s look (font, colour, edging, italic, width, spacing) as a style', () => {
      const r = row(); if (!r) return;
      const c0 = r.cells[0];
      const { cells: _cells, ...look } = r; void _cells;
      const s: RowStyle = { name: styleName.trim() || `Style ${styles.length + 1}`, row: JSON.parse(JSON.stringify(look)), chip: c0 ? c0.chip : chipKey, colour: c0 ? c0.colour : colour };
      edit(() => { (cap.styles ??= []).push(s); }, `Saved "${s.name}".`); styleName = '';
    })),
    el('div', { class: 'small', textContent: 'Save a row\'s look once ("Job title", "Name"), then press it to give other rows the same look.' }));
}

// ---------- files and exports ----------
function name() { return cap.name.trim().replace(/[^\p{L}\p{N}-]+/gu, '_').slice(0, 30) || 'caption'; }
function stillPicture(level = settings.level, outW = OUT_W, rep = 2, keyed = true) {
  captionField(prepareCaption(cap), 0, raster, { parked: true, flashOn: true });
  return render(raster, cap, level, outW, rep, keyed);
}
function live(): LiveCaption {
  const c = JSON.parse(JSON.stringify(cap)) as Caption;
  return { mode: 'caption', pages: [], caption: c, animRate: 5, level: settings.level, fields: prepareCaption(c).fields };
}
function exportBox() {
  const open = el('input', { type: 'file', accept: '.json,.studiocg.json', style: 'display:none' }) as HTMLInputElement;
  open.addEventListener('change', async () => {
    const f = open.files?.[0]; if (!f) return;
    try {
      const list = readCaptions(JSON.parse(await f.text()));
      caps = list; setCaption(0);
      status(`Opened ${f.name}: ${list.length} caption${list.length > 1 ? 's' : ''}${list.length > 1 && list[0].name.startsWith('Page') ? ' (each old page is its own caption now)' : ''}.`);
    } catch { status('That file is not a caption file.', true); }
    open.value = '';
  });
  const moving = textLayers(cap).filter((l) => l.motion.kind !== 'still');
  return el('fieldset', {}, el('legend', { textContent: 'Export' }),
    el('div', { class: 'keys col3' },
      k('New file', 'Start again with one empty caption', () => { caps = [newCaption()]; setCaption(0); }, 'key dark'),
      k('Open', 'Open a saved caption file (.studiocg.json). Old discs of pages open as one caption per page.', () => open.click(), 'key dark'),
      k('Save', 'Save every caption in the list in one file', () => {
        download(new Blob([JSON.stringify({ version: 3, captions: caps }, null, 1)], { type: 'application/json' }), name() + '.studiocg.json');
      }, 'key dark')),
    el('div', { class: 'keys two', style: 'margin-top: 6px' },
      k('Export PNG', '1536 x 1152, square pixels, key colour transparent: the edit view as you see it', async () => { download(await pngBlob(stillPicture()), name() + '.png'); status('Exported ' + name() + '.png (1536 x 1152)'); }, 'key red'),
      k('Export native', '1486 x 576: one pixel per 35 ns step and scan line (not square)', async () => { download(await pngBlob(stillPicture(settings.level, W, 1)), name() + '_native.png'); status('Exported native 1486 x 576'); }),
      k('Export frames', 'The caption as it plays: numbered PNGs + sidecar in one .zip', () => exportFrames()),
      k('Export strip', 'A roll or crawl as one long PNG, everything else as the background, and the speed, so the game can move it itself', () => exportStrip(), 'key', moving.length !== 1)),
    k('Send to EDIT', 'This caption into the EDIT tab, on CAPTIONS at the playhead. Drag its end there to any length: the mix in and out keep their length, a still holds, a roll goes round again.', async () => {
      try { status(await addToEdit({ kind: 'caption', name: name(), live: live() })); } catch (e) { status(`Couldn't add it to the edit: ${(e as Error).message}`, true); }
    }, 'key red'),
    el('div', { class: 'small', textContent: 'Save keeps every caption in one file. PNG: 1536 x 1152 (4:3), each scan line 2 pixels tall, key colour see-through. Native: the machine grid itself.' }),
    open);
}
async function exportFrames() {
  stopPlay();
  const l = live(), preps = Object.assign([], { cap: prepareCaption(l.caption!) });
  const fields = l.fields;
  const woven = settings.fields === 'woven';
  const frames = woven ? Math.ceil(fields / 2) : fields;
  if (frames > 3000) return status(`That is ${frames} frames, over the 3000 a zip holds here. Use a faster rate, Export strip, or Send to EDIT.`, true);
  const pic = (f: number) => liveField(l, preps, f, fields);
  const base = name();
  const files: { name: string; data: Uint8Array }[] = [];
  for (let n = 0; n < frames; n++) {
    const img = woven ? weave(pic(n * 2), pic(n * 2 + 1), 2) : pic(n);
    files.push({ name: `${base}_${String(n).padStart(4, '0')}.png`, data: new Uint8Array(await (await pngBlob(img)).arrayBuffer()) });
    if (n % 10 === 0) { status(`Exporting frame ${n + 1} of ${frames}…`); await new Promise((r) => setTimeout(r)); }
  }
  const sideData: Record<string, unknown> = { machine: 'd8800', fps: woven ? 25 : 50, interlaced: woven, frames, loopFrom: 0,
    layers: textLayers(cap).filter((x) => x.motion.kind !== 'still').map((x) => ({ name: x.name, kind: x.motion.kind, dir: x.motion.dir, start: x.motion.start,
      ...(x.motion.kind === 'roll' ? { linesPerField: ROLL_RATES[x.motion.rate - 1] } : { stepsPerField: CRAWL_RATES[x.motion.rate - 1] }) })) };
  if (cap.fadeIn || cap.fadeOut) sideData.keyMix = { in: cap.fadeIn, out: cap.fadeOut };
  files.push({ name: base + '.json', data: new TextEncoder().encode(JSON.stringify(sideData, null, 1)) });
  download(zip(files), base + '_motion.zip');
  status(`Exported ${frames} frames at ${woven ? '25 fps (fields woven)' : '50 fps'} with the sidecar.`);
}
async function exportStrip() {
  stopPlay();
  const moving = textLayers(cap).filter((l) => l.motion.kind !== 'still');
  if (moving.length !== 1) return status('Export strip takes a caption with exactly one moving layer. Use Export frames or Send to EDIT.', true);
  const t = moving[0];
  const all = prepareCaption(cap), p = all.text.get(t.id)!, m = p.m;
  // the background: every other layer, held where it is (the old page's zones and boxes, plus held text)
  const bgCap: Caption = { ...cap, layers: cap.layers.filter((l) => l !== t) };
  captionField(prepareCaption(bgCap), 0, raster, { parked: true, flashOn: true });
  const bg = render(raster, cap, settings.level, OUT_W, 2, true);
  const textImg = renderLayer(p.on, cap as unknown as Page, settings.level);
  const sx = OUT_W / W, sy = OUT_H / H;
  const [a, b] = motionWindow(m);
  const roll = m.kind === 'roll';
  const start = offset(p, 0);
  const base = name();
  const sideData = {
    machine: 'd8800', kind: m.kind, dir: m.dir, fieldsPerSecond: FIELD_RATE, fields: p.fields, startSeconds: t.motion.start,
    ...(roll ? { linesPerField: ROLL_RATES[m.rate - 1], pixelsPerField: ROLL_RATES[m.rate - 1] * sy }
      : { stepsPerField: CRAWL_RATES[m.rate - 1], pixelsPerField: +(CRAWL_RATES[m.rate - 1] * sx).toFixed(4) }),
    note: 'Place the text PNG with its top-left at "start" (pixels on the 1536 x 1152 frame), move it by pixelsPerField each field (50 a second) in "dir", and show it only inside "window".',
    start: { x: Math.round((start.dx + t.shiftX - p.on.ox) * sx), y: Math.round((start.dy - p.on.oy) * sy) },
    window: roll ? { y0: Math.round(a * sy), y1: Math.round(b * sy) } : { x0: Math.round(a * sx), x1: Math.round(b * sx) },
    keyMix: { in: cap.fadeIn, out: cap.fadeOut },
    flash: p.hasFlash ? { note: 'flashing characters are drawn on in the text PNG', fieldsOn: FLASH_FIELDS, fieldsOff: FLASH_FIELDS } : undefined,
  };
  download(zip([
    { name: base + '_text.png', data: new Uint8Array(await (await pngBlob(textImg)).arrayBuffer()) },
    { name: base + '_background.png', data: new Uint8Array(await (await pngBlob(bg)).arrayBuffer()) },
    { name: base + '.json', data: new TextEncoder().encode(JSON.stringify(sideData, null, 1)) },
  ]), base + '_strip.zip');
  status(`Exported the ${m.kind} as one ${textImg.width} x ${textImg.height} picture, the background and the sidecar.`);
}

function viewBox() {
  const t = (label: string, on: boolean, h: string, act: () => void) => el('button', { class: 'key' + (on ? ' on' : ''), textContent: label, title: h, onclick: () => { act(); saveSettings(); refreshConsole(); draw(); } });
  return el('fieldset', {}, el('legend', { textContent: 'Monitor' }),
    el('div', { class: 'keys col3' },
      t('Show see-through', settings.checker, 'A grey check where exports will be transparent (needs a key colour). Screen only.', () => { settings.checker = !settings.checker; }),
      t('Safe area', settings.guides, 'The action and title safe guides', () => { settings.guides = !settings.guides; }),
      t('Row ruler', settings.ruler, 'Row numbers and the scan line each row starts on, down the left of the picture', () => { settings.ruler = !settings.ruler; }),
      t(settings.fields === 'woven' ? 'Export 25 fps' : 'Export 50 fps', false, 'Moving exports: 25 frames a second with the two fields woven together like tape (authentic), or 50 frames a second, one per field (smoother)', () => { settings.fields = settings.fields === 'woven' ? 'fields' : 'woven'; }),
      t(`Levels ${settings.level}%`, false, 'Colour signal level: full or 75% (colour-bar level)', () => { settings.level = settings.level === 100 ? 75 : 100; })),
    el('div', { class: 'small', textContent: 'The ruler, dotted row slots, handles and windows are guides on the screen only. PAL LOOK (top right) shows how colour smears on a TV; it is never baked into exports.' }));
}

// ---------- start: a sample caption so the monitor isn't blank ----------
{
  const t = cap.layers[0] as TextLayer;
  t.rows[0] = { ...newRow(), edge: 'drop', edgeSize: 3, cells: [...'MolkeFKIC'].map((ch) => ({ ch, chip: 0, colour: 5 })) };
  t.rows.push({ ...newRow(), cells: [...'Character Generator'].map((ch) => ({ ch, chip: 1, colour: 7 })) });
  cap.name = 'MolkeFKIC';
}
let modeNow = 'caption';
const curMode = () => modeNow;
refreshKeys(); changed(); screen.focus();

// Pictures from other tabs (PAINT layers) arrive as logo layers in the caption on screen
setCaptionInbox((pic) => {
  const l = pictureToLogo(pic.name || 'Logo', pic.data, pic.width, pic.height, palette(100));
  if (!l) return 'Nothing to add: the picture is see-through all over.';
  snapshot(`Logo ${l.name} from PAINT`); cap.layers.push(l); selId = l.id; tool = 'move'; refreshKeys();
  changed(`"${l.name}" added to ${cap.name} as a logo layer in the eight colour keys. Drag it with Move.`);
  return `Added "${l.name}" to the caption "${cap.name}" (CAPTION tab) as a logo layer.`;
});

// For checking captions from a test script
(window as unknown as Record<string, unknown>).studiocg = {
  load(p: Page | Caption) { stopPlay(); caps[ci] = (p as Caption).version === 3 ? p as Caption : pageToCaption(p as Page); cap = caps[ci]; selId = (textLayers(cap)[0] ?? cap.layers[0])?.id ?? null; cur = { row: 0, col: 0 }; anchor = null; changed(); },
  get caption() { return cap; },
  get captions() { return caps; },
  play, stopPlay, setField: (f: number | null) => { stopPlay(); ph = f; draw(); },
  setTool: (t: Tool) => { tool = t; refreshKeys(); },
  select: (id: string) => { selId = id; changed(); },
  addPicture: (name: string, data: Uint8ClampedArray, width: number, height: number) => addToCaptionLocal({ name, data, width, height }),
};

/** What the rest of the app uses from the CAPTION tab. */
export const caption = {
  settings,
  saveSettings,
  draw,
  focus: () => screen.focus(),
  setMode: (m: string) => { modeNow = m; if (m !== 'caption') stopPlay(); },
  /** the caption as the DVE takes it: key colour see-through, as Export PNG */
  dvePicture: () => { const im = stillPicture(settings.level, OUT_W, 2, true); return { data: im.data, width: im.width, height: im.height }; },
};
void MAX_CHARS; void capLines; void rowSize;
