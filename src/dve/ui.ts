// DVE tab: pick a ready-made period effect from the library, put pictures on A and B (the CAPTION page, the PAINT
// picture, a picture file, bars, test card, a colour), play it, change anything with keyframes, and export it for
// Unity (PNG sequence with the key as alpha, or a video) or hand it to the EDIT tab.
// The machine model and its sources: docs/dve/dve-research-and-effects-spec.md and docs/dve-spec.json. Interface: docs/app/ui-theme-and-layout-kit.md.
import specJson from '../../docs/dve-spec.json';
import { LIBRARY, CATEGORIES, dvePreset, modernInfo } from './library';
import { ChannelState, DvePreset, IDENTITY, Keyframe, Path, WarpShape, WIPE_DEFAULT, STATE_KEYS } from './types';
import { stateAt, filled } from './keys';
import { projectPoint, wipeAt } from './engine';
import { jobsOf, JOBS, Job, usedProps, EASES, Ease, applyEase, BEHAVIOURS, Behaviour, applyBehaviour } from './helpers';
import { still, loopOf, paintThumb, clearQueue, TW, TH } from './thumbs';
import { WIPES } from './wipes';
import { LUMAS, packLuma } from './lumas';
import { switchTimes, lumaRgba } from './lumaexport';
import GLT_LICENCE from './modern/LICENCE-gl-transitions.txt?raw';
import { testPictures } from './testpics';
import { dveOffers } from './sources';
import { captionPlanes, type KeyPlanes } from '../chain/extras/caption';
import { colourBars, testCard } from '../chain/signals';
import { zip } from '../paint/zip';
import { pngBlob } from '../machine/output';
import { registerOpener, noteRecent } from '../files';
import { saveOut, exportPath, exportFolder } from '../desktop/save';
import { addToEdit, useDveInEdit } from '../edit/inbox';
import { h264 } from '../chain/media';
import { bridge } from '../desktop/bridge';
import type { ToWorker, FromWorker } from './worker';
import DveWorker from './worker?worker&inline';
import { tabStatus } from '../log';
import { askChoice } from '../ui/dialog';

const STORE = 'fkic.dve', MINE = 'fkic.dve.mine', FAV = 'fkic.dve.fav', RECENT = 'fkic.dve.recent', OPEN = 'fkic.dve.open';
type Guides = { safe: boolean; wide: boolean; grid: boolean; ghosts: boolean; handles: boolean; path: boolean; compare: boolean };
const GUIDES0: Guides = { safe: false, wide: false, grid: false, ghosts: false, handles: true, path: true, compare: false };
type PicKind = 'testA' | 'testB' | 'bars' | 'card' | 'black' | 'matte' | 'file' | 'none' | `offer:${string}`;
interface Saved { presetId: string; a: PicKind; b: PicKind; matteA: string; matteB: string; interlaced: boolean; loop: boolean; outSize: string; reverse: boolean; view: 'list' | 'pics'; guides: Guides; allOpen: boolean }

// ---------- the spec, for hover tips ("where this number comes from") ----------
type SpecRow = { id: string; sources: string[]; stand_in: boolean; stand_in_reason?: string; note?: string; confidence: string };
const SPEC = specJson as unknown as { params: SpecRow[]; sources: Record<string, { title: string }> };
function source(id?: string) {
  if (!id) return '';
  const r = SPEC.params.find((p) => p.id === id);
  if (!r) return '';
  const from = r.sources.map((s) => SPEC.sources[s]?.title ?? s).join('; ');
  return `\n\nSource (${id}, confidence ${r.confidence}): ${from || 'none'}${r.note ? `. ${r.note}` : ''}${r.stand_in ? `\nSTAND-IN: ${r.stand_in_reason}` : ''}`;
}

const hex = (c: [number, number, number]) => '#' + c.map((v) => Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, '0')).join('');
const unhex = (h: string): [number, number, number] => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255) as [number, number, number];
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));

export function startDve(root: HTMLElement) {
  // ---------- state ----------
  let saved: Partial<Saved> = {};
  try { saved = JSON.parse(localStorage.getItem(STORE) || '{}'); } catch { /* */ }
  let mine: DvePreset[] = [];
  try { mine = JSON.parse(localStorage.getItem(MINE) || '[]'); } catch { /* */ }
  const all = () => [...LIBRARY, ...mine];
  const find = (id: string) => all().find((p) => p.id === id);
  let base = find(saved.presetId ?? '') ?? find('page-br')!;
  let fx: DvePreset = clone(base);           // the effect being shown and edited (a copy: the library never changes)
  let edited = false;
  let picA: PicKind = saved.a ?? 'testA', picB: PicKind = saved.b ?? 'testB';
  let matteA = saved.matteA ?? '#1a2a6a', matteB = saved.matteB ?? '#6a1a2a';
  let fileA: KeyPlanes | null = null, fileB: KeyPlanes | null = null, fileNameA = '', fileNameB = '';
  let interlaced = saved.interlaced ?? false, loop = saved.loop ?? true, reverse = saved.reverse ?? false;
  let outSize = saved.outSize ?? '1536';
  let frame = 0, playing = false, chanNo = 0, keyNo = -1;
  let category = 'All', search = '', jobFilter: Job | 'any' = 'any';
  let view: 'list' | 'pics' = saved.view ?? 'list';
  const guides: Guides = { ...GUIDES0, ...(saved.guides ?? {}) };
  let allOpen = saved.allOpen ?? false;          // the "All controls" fold under "In this effect"
  let dir = 1;                                   // playing forwards (L) or backwards (J)
  let markIn: number | null = null, markOut: number | null = null; // I and O: play round just this part
  const loadList = (k: string): string[] => { try { const v = JSON.parse(localStorage.getItem(k) || '[]'); return Array.isArray(v) ? v : []; } catch { return []; } };
  const favs = new Set<string>(loadList(FAV));
  let recent: string[] = loadList(RECENT);
  /** which families are unfolded in the library list (MolkeFKIC, 3 Dec: fold by family, no endless scrolling) */
  const openCats = new Set<string>(loadList(OPEN));
  const storeOpen = () => { try { localStorage.setItem(OPEN, JSON.stringify([...openCats])); } catch { /* */ } };
  const storeFavs = () => { try { localStorage.setItem(FAV, JSON.stringify([...favs])); localStorage.setItem(RECENT, JSON.stringify(recent)); } catch { /* */ } };
  const frames = () => Math.max(1, Math.round(fx.fields / 2));
  const persist = () => { try { localStorage.setItem(STORE, JSON.stringify({ presetId: base.id, a: picA, b: picB, matteA, matteB, interlaced, loop, outSize, reverse, view, guides, allOpen } as Saved)); } catch { /* */ } };

  // ---------- undo and redo (Ctrl+Z, Ctrl+Y): snapshots of the effect, a slider drag counts as one step ----------
  let committed = JSON.stringify(fx), lastPush = 0, actionLabel = 'Change';
  let undoS: { s: string; label: string }[] = [], redoS: { s: string; label: string }[] = [];
  const act = (label: string) => { actionLabel = label; };
  function noteHistory() {
    const now = JSON.stringify(fx);
    if (now === committed) return;
    const t = performance.now(), top = undoS[undoS.length - 1];
    if (!top || t - lastPush > 700 || top.label !== actionLabel) { undoS.push({ s: committed, label: actionLabel }); if (undoS.length > 200) undoS.shift(); }
    lastPush = t; committed = now; redoS = [];
  }
  function restore(from: typeof undoS, to: typeof undoS, word: string) {
    const u = from.pop();
    if (!u) { status(word === 'UNDONE' ? 'NOTHING TO UNDO' : 'NOTHING TO REDO'); hold = true; return; }
    to.push({ s: committed, label: u.label });
    fx = JSON.parse(u.s); committed = u.s; edited = u.s !== JSON.stringify(base);
    chanNo = Math.min(chanNo, Math.max(0, fx.channels.length - 1)); keyNo = -1;
    frame = Math.min(frame, frames() - 1);
    changed(true); status(`${word}: ${u.label.toUpperCase()} (${undoS.length} TO UNDO, ${redoS.length} TO REDO)`); hold = true;
  }
  const undo = () => restore(undoS, redoS, 'UNDONE'), redo = () => restore(redoS, undoS, 'REDONE');

  // ---------- worker and the frame cache ----------
  const worker: Worker = new DveWorker();
  const send = (m: ToWorker, t: Transferable[] = []) => worker.postMessage(m, t);
  let job = 0, busy = false, hold = false; // hold: keep an export's result on the display until something changes
  const cache = new Map<number, ImageBitmap>();
  // Compare: the library's original drawn beside your version (its own frames)
  const CMP = 1e9, origCache = new Map<number, ImageBitmap>();
  let cmpJob = 0;
  const resetCompare = () => { cmpJob++; origCache.forEach((b) => b.close()); origCache.clear(); };
  let lastMs = 0;
  let exportCb: ((m: Extract<FromWorker, { type: 'frame' }>) => void) | null = null;
  worker.onmessage = async (e: MessageEvent<FromWorker>) => {
    const m = e.data;
    busy = false;
    if (m.type === 'error') { status(`ERROR: ${m.message}`, true); return; }
    if (exportCb && m.job < 0) { const cb = exportCb; exportCb = null; cb(m); return; }
    if (m.job === CMP + cmpJob) { origCache.set(m.frame, await createImageBitmap(new ImageData(new Uint8ClampedArray(m.rgba.buffer as ArrayBuffer), m.w, m.h))); if (m.frame === frame) draw(); pump(); return; }
    if (m.job === job) {
      lastMs = m.ms;
      cache.set(m.frame, await createImageBitmap(new ImageData(new Uint8ClampedArray(m.rgba.buffer as ArrayBuffer), m.w, m.h)));
      if (m.frame === frame) draw();
      drawStrip();
    }
    pump();
  };
  /** ask the worker for the next frame we need: the one on screen first, then ahead of the playhead */
  function pump() {
    if (busy || exportCb) return;
    const n = frames();
    let want = -1;
    if (!cache.has(frame)) want = frame;
    else for (let k = 1; k < n; k++) { const f = (((frame + dir * k) % n) + n) % n; if (!cache.has(f)) { if (playing || k < 4) want = f; break; } }
    if (want < 0 && guides.compare && edited && !origCache.has(frame)) {
      busy = true;
      send({ type: 'frame', job: CMP + cmpJob, preset: base, frame, frames: n, interlaced, reverse, w: 720, h: 576 });
      return;
    }
    if (want < 0) { if (!playing && !hold) status(readyLine()); return; }
    busy = true;
    send({ type: 'frame', job, preset: fx, frame: want, frames: n, interlaced, reverse, w: 720, h: 576 });
    status(`DRAWING FRAME ${want + 1} OF ${n}${lastMs ? ` · ${Math.round(lastMs)} MS A FRAME` : ''}`);
  }
  /** the effect or the pictures changed: forget the drawn frames */
  function changed(rebuild = false) {
    job++; cache.forEach((b) => b.close()); cache.clear(); busy = false; hold = false;
    noteHistory();
    // a slider that starts being used joins "In this effect": that needs the boxes rebuilt
    if (!rebuild && usedKey() !== shownUsed) rebuild = true;
    persist(); if (rebuild) refreshConsole(); else refreshValues();
    draw(); drawStrip(); pump();
  }
  const usedKey = () => [...usedProps(fx)].sort().join(',');
  let shownUsed = '';

  // ---------- pictures ----------
  function planesOf(kind: PicKind, which: 'A' | 'B'): KeyPlanes | null {
    const toKey = (p: { w: number; h: number; r: Float32Array; g: Float32Array; b: Float32Array }): KeyPlanes => ({ ...p, a: new Float32Array(p.w * p.h).fill(1) });
    const tp = testPictures(true);
    if (kind === 'testA') return toKey(tp.a);
    if (kind === 'testB') return toKey(tp.b);
    if (kind === 'bars') return toKey(colourBars(75));
    if (kind === 'card') return toKey(testCard());
    if (kind === 'none') return null;
    if (kind === 'black' || kind === 'matte') {
      const p = toKey(tp.a), c = kind === 'black' ? [0, 0, 0] : unhex(which === 'A' ? matteA : matteB);
      p.r.fill(c[0]); p.g.fill(c[1]); p.b.fill(c[2]); return p;
    }
    if (kind === 'file') return which === 'A' ? fileA : fileB;
    if (kind.startsWith('offer:')) {
      const o = dveOffers().find((x) => `offer:${x.id}` === kind)?.get();
      if (!o) return null;
      if (o.width === 720 && o.height === 576) { // already the 601 grid (the paint store)
        const n = 720 * 576, p: KeyPlanes = { w: 720, h: 576, r: new Float32Array(n), g: new Float32Array(n), b: new Float32Array(n), a: new Float32Array(n) };
        for (let i = 0; i < n; i++) { p.r[i] = o.data[i * 4] / 255; p.g[i] = o.data[i * 4 + 1] / 255; p.b[i] = o.data[i * 4 + 2] / 255; p.a[i] = o.data[i * 4 + 3] / 255; }
        return p;
      }
      return captionPlanes(o.data, o.width, o.height);
    }
    return null;
  }
  function sendPictures() {
    const a = planesOf(picA, 'A') ?? planesOf('testA', 'A')!;
    const b = planesOf(picB, 'B');
    send({ type: 'pics', a, b });
    resetCompare(); changed();
  }
  async function loadFile(f: File | Blob, name: string, which: 'A' | 'B') {
    const bmp = await createImageBitmap(f);
    // fit the picture into the 4:3 page (letterboxed, keeping its own transparency), then onto the 601 grid
    const c = document.createElement('canvas'); c.width = 1536; c.height = 1152;
    const g = c.getContext('2d')!;
    const s = Math.min(1536 / bmp.width, 1152 / bmp.height), w = bmp.width * s, h = bmp.height * s;
    g.imageSmoothingQuality = 'high'; g.drawImage(bmp, (1536 - w) / 2, (1152 - h) / 2, w, h);
    const d = g.getImageData(0, 0, 1536, 1152);
    const p = captionPlanes(d.data, 1536, 1152);
    if (which === 'A') { fileA = p; fileNameA = name; picA = 'file'; } else { fileB = p; fileNameB = name; picB = 'file'; }
    void noteRecent(f instanceof File ? f : name, 'picture');
    sendPictures(); refreshConsole();
  }
  registerOpener({ mode: 'dve', label: 'DVE (as picture A)', accepts: (k) => k === 'picture', async open(path) {
    if (!bridge) return;
    const bytes = await bridge.readFile(path);
    await loadFile(new Blob([bytes as BlobPart]), path.split(/[\\/]/).pop() || path, 'A');
  } });

  // ---------- layout ----------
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
  const canvas = el('canvas', { width: 768, height: 576, tabIndex: 0, 'aria-label': 'DVE monitor' }) as HTMLCanvasElement;
  const g = canvas.getContext('2d')!;
  const monitor = el('div', { class: 'monitor chain-monitor dve-monitor' }, el('div', { class: 'chain-view' }, canvas));
  const strip = el('canvas', { class: 'dve-strip', width: 1200, height: 64, title: 'The timeline. Drag to move through the effect. Diamonds are keyframes: click one to pick it, drag it to change its time.' }) as HTMLCanvasElement;
  const statusEl = el('div', { class: 'panel-display' }, 'READY');
  const status = (msg: string, warn = false) => tabStatus(statusEl, 'DVE', msg, warn);
  const readyLine = () => `${fx.name.toUpperCase()}${edited ? ' (CHANGED)' : ''} · FRAME ${frame + 1} OF ${frames()} · ${(frames() / 25).toFixed(2)} S${interlaced ? ' · 25I FIELDS' : ''}${reverse ? ' · REVERSED' : ''}`;
  const keyBtn = (label: string, title: string, onclick: () => void, cls = 'key') => el('button', { class: cls, title, onclick }, label) as HTMLButtonElement;
  const playBtn = keyBtn('▶ Play', 'Play the effect (Space, or L; J plays it backwards, K stops)', () => { dir = 1; setPlaying(!playing); }, 'key red');
  const transport = el('div', { class: 'keys dve-transport' },
    keyBtn('|◀', 'To the start (Home)', () => goto(markIn ?? 0)),
    keyBtn('◀', 'Back one frame (Left arrow or ,)', () => goto(frame - 1)),
    playBtn,
    keyBtn('▶', 'On one frame (Right arrow or .)', () => goto(frame + 1)),
    keyBtn('▶|', 'To the end (End)', () => goto(markOut ?? frames() - 1)));
  const markRow = el('div', { class: 'keys dve-transport dve-marks' },
    keyBtn('In (I)', 'Mark where the loop starts: Play then goes round just this part', () => setMark('in')),
    keyBtn('Out (O)', 'Mark where the loop ends', () => setMark('out')),
    keyBtn('Clear in/out', 'Play the whole effect again (X)', () => setMark('clear'), 'key dark'));
  // the monitor's helpers: guides and handles are drawn on the monitor only, never in an export
  const GUIDE_BTNS: [keyof Guides, string, string][] = [
    ['handles', 'Handles', 'Drag the picture to move it, a corner to size it, the round handle to spin it, a side to crop it, the sun to aim the light, the grey square to move the shadow (H)'],
    ['path', 'Path', 'Show the route the picture travels, with a dot at each key: drag a dot to move that key (P)'],
    ['safe', 'Safe areas', '4:3 action safe (outer) and title safe (inner): keep words inside the inner box (S)'],
    ['wide', '16:9', 'Where a 16:9 crop of this 4:3 picture would cut: top and bottom lines'],
    ['grid', 'Grid', 'The machine\'s 8 x 6 unit grid (one square = one unit)'],
    ['ghosts', 'Ghosts', 'Faint copies of the frames two before and two after (onion skin)'],
    ['compare', 'Compare', 'Your version on the left, the library original on the right (only when you have changed it)'],
  ];
  const guideBtns = GUIDE_BTNS.map(([k, label, tip]) => {
    const b = el('button', { class: 'key' + (guides[k] ? ' on' : ''), title: tip }, label) as HTMLButtonElement;
    b.onclick = () => setGuide(k, !guides[k]);
    return b;
  });
  function setGuide(k: keyof Guides, v: boolean) {
    guides[k] = v; guideBtns[GUIDE_BTNS.findIndex((x) => x[0] === k)].classList.toggle('on', v); persist();
    if (k === 'compare') pump();
    draw();
  }
  const guideRow = el('div', { class: 'keys dve-guides' }, ...guideBtns);
  const hint = el('div', { class: 'hint' }, 'Pick an effect on the right and it plays here. Drag the picture (or change a slider) and a keyframe is made at the playhead, or the key there changes. Space or L plays, J plays backwards, K stops, arrows or , . step a frame, I / O mark a loop, Ctrl+Z undoes. The mouse wheel over the monitor or timeline scrubs.');
  const side = el('main', { class: 'monitor-side', 'data-title': 'DVE monitor' }, monitor, strip, transport, markRow, guideRow, statusEl, hint);
  const con = el('aside', { class: 'console', 'data-title': 'DVE controls' });
  root.append(side, con);

  // ---------- drawing ----------
  const SX = 768 / 702;                                   // 601 samples to monitor pixels
  const toMon = (p: { x: number; y: number }) => ({ x: (p.x - 9) * SX, y: p.y });
  function draw() {
    const W = canvas.width, H = canvas.height;
    for (let y = 0; y < H; y += 24) for (let x = 0; x < W; x += 24) { g.fillStyle = ((x + y) / 24) % 2 ? '#5a5a5a' : '#7a7a7a'; g.fillRect(x, y, 24, 24); }
    const bmp = cache.get(frame);
    // the 601 grid is 720 samples, of which 702 are the 4:3 picture: show those 702 at 768 square pixels
    if (bmp) g.drawImage(bmp, 9, 0, 702, 576, 0, 0, W, H);
    drawOverlays();
  }
  function drawOverlays() {
    const W = canvas.width, H = canvas.height;
    g.save();
    if (guides.ghosts) {
      g.globalAlpha = 0.28;
      for (const d of [-2, 2]) { const b = cache.get(frame + d); if (b) g.drawImage(b, 9, 0, 702, 576, 0, 0, W, H); }
      g.globalAlpha = 1;
    }
    if (guides.compare && edited) {
      const o = origCache.get(frame);
      g.save(); g.beginPath(); g.rect(W / 2, 0, W / 2, H); g.clip();
      for (let y = 0; y < H; y += 24) for (let x = 0; x < W; x += 24) { g.fillStyle = ((x + y) / 24) % 2 ? '#5a5a5a' : '#7a7a7a'; g.fillRect(x, y, 24, 24); }
      if (o) g.drawImage(o, 9, 0, 702, 576, 0, 0, W, H);
      g.restore();
      g.fillStyle = '#fff'; g.fillRect(W / 2 - 1, 0, 2, H);
      g.font = 'bold 13px sans-serif'; g.fillStyle = '#000'; g.fillRect(6, 6, 50, 18); g.fillRect(W / 2 + 6, 6, 74, 18);
      g.fillStyle = '#fff'; g.fillText('YOURS', 11, 20); g.fillText('ORIGINAL', W / 2 + 11, 20);
    }
    g.lineWidth = 1;
    if (guides.grid) {
      g.strokeStyle = 'rgba(255,255,255,0.35)'; g.beginPath();
      for (let i = 1; i < 8; i++) { g.moveTo(i * W / 8 + 0.5, 0); g.lineTo(i * W / 8 + 0.5, H); }
      for (let j = 1; j < 6; j++) { g.moveTo(0, j * H / 6 + 0.5); g.lineTo(W, j * H / 6 + 0.5); }
      g.stroke();
    }
    if (guides.safe) {
      g.strokeStyle = 'rgba(255,255,0,0.8)'; g.setLineDash([6, 4]);
      g.strokeRect(W * 0.05, H * 0.05, W * 0.9, H * 0.9); g.strokeRect(W * 0.1, H * 0.1, W * 0.8, H * 0.8); g.setLineDash([]);
    }
    if (guides.wide) {
      const h169 = W * 9 / 16, top = (H - h169) / 2;
      g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(0, 0, W, top); g.fillRect(0, H - top, W, top);
      g.strokeStyle = 'rgba(0,255,255,0.8)'; g.beginPath(); g.moveTo(0, top + 0.5); g.lineTo(W, top + 0.5); g.moveTo(0, H - top - 0.5); g.lineTo(W, H - top - 0.5); g.stroke();
    }
    if (!playing) drawHandles();
    g.restore();
  }
  // ---------- handles and the motion path ----------
  type Hit = { kind: 'move' | 'size' | 'spin' | 'crop' | 'light' | 'shadow' | 'pathkey' | 'wipe'; side?: 'L' | 'R' | 'T' | 'B'; key?: number; x: number; y: number };
  let hits: Hit[] = [];
  let quad: { x: number; y: number }[] | null = null;
  const crops = (s: ChannelState) => ({ l: Math.min(s.cropL, s.cropR), r: Math.max(s.cropL, s.cropR), t: Math.max(s.cropT, s.cropB), b: Math.min(s.cropT, s.cropB) });
  function drawHandles() {
    hits = []; quad = null;
    const box = (x: number, y: number, r = 5, fill = '#fff') => { g.fillStyle = fill; g.strokeStyle = '#000'; g.lineWidth = 1; g.fillRect(x - r, y - r, 2 * r, 2 * r); g.strokeRect(x - r + 0.5, y - r + 0.5, 2 * r - 1, 2 * r - 1); };
    if (fx.wipe && guides.handles) {
      const w = wipeAt(fx.wipe, tNow()), x = ((w.x + 4) / 8) * 768, y = ((3 - w.y) / 6) * 576;
      g.strokeStyle = '#000'; g.lineWidth = 3; g.beginPath(); g.moveTo(x - 12, y); g.lineTo(x + 12, y); g.moveTo(x, y - 12); g.lineTo(x, y + 12); g.stroke();
      g.strokeStyle = '#ff0'; g.lineWidth = 1; g.beginPath(); g.moveTo(x - 12, y); g.lineTo(x + 12, y); g.moveTo(x, y - 12); g.lineTo(x, y + 12); g.stroke();
      hits.push({ kind: 'wipe', x, y });
      if (fx.wipe.path?.length && guides.path) {
        g.fillStyle = '#ff0';
        for (const q of fx.wipe.path) { const px = ((q.x + 4) / 8) * 768, py = ((3 - q.y) / 6) * 576; g.beginPath(); g.arc(px, py, 3, 0, 2 * Math.PI); g.fill(); }
      }
      return;
    }
    const c = chan(); if (!c) return;
    const s = stateAt(c.keys, tNow());
    const n = frames();
    if (guides.path) {
      // where the picture's centre travels, frame by frame; a dot per key you can drag
      g.strokeStyle = 'rgba(255,255,0,0.9)'; g.setLineDash([3, 3]); g.beginPath();
      const cp = crops(s);
      let started = false;
      for (let f = 0; f < n; f++) {
        const st = stateAt(c.keys, n > 1 ? f / (n - 1) : 0), cc = crops(st);
        const p = projectPoint(st, (cc.l + cc.r) / 2, (cc.t + cc.b) / 2); if (!p) { started = false; continue; }
        const m = toMon(p); if (!started) { g.moveTo(m.x, m.y); started = true; } else g.lineTo(m.x, m.y);
      }
      g.stroke(); g.setLineDash([]);
      c.keys.forEach((k, i) => {
        const st = stateAt(c.keys, k.t), cc = crops(st), p = projectPoint(st, (cc.l + cc.r) / 2, (cc.t + cc.b) / 2); if (!p) return;
        const m = toMon(p);
        g.fillStyle = i === keyNo ? '#ff00aa' : '#ff0'; g.strokeStyle = '#000'; g.beginPath(); g.arc(m.x, m.y, 6, 0, 2 * Math.PI); g.fill(); g.stroke();
        hits.push({ kind: 'pathkey', key: i, x: m.x, y: m.y });
      });
      void cp;
    }
    if (!guides.handles) return;
    const cc = crops(s);
    const corners = [[cc.l, cc.t], [cc.r, cc.t], [cc.r, cc.b], [cc.l, cc.b]].map(([u, v]) => projectPoint(s, u, v));
    if (corners.some((p) => !p)) return;
    const q = corners.map((p) => toMon(p!));
    quad = q;
    g.strokeStyle = '#000'; g.lineWidth = 3; g.beginPath(); q.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y))); g.closePath(); g.stroke();
    g.strokeStyle = '#fff'; g.lineWidth = 1; g.stroke();
    q.forEach((p) => { box(p.x, p.y); hits.push({ kind: 'size', x: p.x, y: p.y }); });
    const mid = (a: { x: number; y: number }, b: { x: number; y: number }) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
    const sides: ['T' | 'R' | 'B' | 'L', { x: number; y: number }][] = [['T', mid(q[0], q[1])], ['R', mid(q[1], q[2])], ['B', mid(q[2], q[3])], ['L', mid(q[3], q[0])]];
    for (const [sd, p] of sides) { box(p.x, p.y, 4, '#aaa'); hits.push({ kind: 'crop', side: sd, x: p.x, y: p.y }); }
    // the spin handle: out from the top edge
    const ctr = mid(mid(q[0], q[2]), mid(q[1], q[3])), top = sides[0][1];
    const dx = top.x - ctr.x, dy = top.y - ctr.y, len = Math.hypot(dx, dy) || 1;
    const sp = { x: top.x + dx / len * 28, y: top.y + dy / len * 28 };
    g.strokeStyle = '#fff'; g.beginPath(); g.moveTo(top.x, top.y); g.lineTo(sp.x, sp.y); g.stroke();
    g.fillStyle = '#fff'; g.strokeStyle = '#000'; g.beginPath(); g.arc(sp.x, sp.y, 6, 0, 2 * Math.PI); g.fill(); g.stroke();
    hits.push({ kind: 'spin', x: sp.x, y: sp.y });
    if (s.shadow > 0.001) {
      const sh = { x: ctr.x + s.shadowX * 96 * SX * s.size, y: ctr.y - s.shadowY * 96 * s.size };
      box(sh.x, sh.y, 5, '#444'); hits.push({ kind: 'shadow', x: sh.x, y: sh.y });
    }
    if (s.light > 0.001) {
      const lx = ctr.x + Math.sin(s.lightAz * 2 * Math.PI) * 120, ly = ctr.y - Math.sin(s.lightEl * 2 * Math.PI) * 120;
      g.fillStyle = '#ffd400'; g.strokeStyle = '#000'; g.beginPath(); g.arc(lx, ly, 8, 0, 2 * Math.PI); g.fill(); g.stroke();
      for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4; g.beginPath(); g.moveTo(lx + Math.cos(a) * 10, ly + Math.sin(a) * 10); g.lineTo(lx + Math.cos(a) * 14, ly + Math.sin(a) * 14); g.stroke(); }
      hits.push({ kind: 'light', x: lx, y: ly });
    }
  }
  const insideQuad = (x: number, y: number) => {
    if (!quad) return false;
    let inside = false;
    for (let i = 0, j = quad.length - 1; i < quad.length; j = i++) {
      const a = quad[i], b = quad[j];
      if ((a.y > y) !== (b.y > y) && x < (b.x - a.x) * (y - a.y) / (b.y - a.y) + a.x) inside = !inside;
    }
    return inside;
  };
  type Drag = { hit: Hit; x0: number; y0: number; s0: ChannelState; w0?: { x: number; y: number }; key0?: Keyframe };
  let drag: Drag | null = null;
  const monPt = (e: PointerEvent) => { const r = canvas.getBoundingClientRect(); return { x: (e.clientX - r.left) / r.width * canvas.width, y: (e.clientY - r.top) / r.height * canvas.height }; };
  canvas.addEventListener('pointerdown', (e) => {
    if (playing || e.button !== 0) return;
    const { x, y } = monPt(e);
    let hit = hits.find((h) => Math.hypot(h.x - x, h.y - y) < 10) ?? null;
    if (!hit && !fx.wipe && guides.handles && insideQuad(x, y)) hit = { kind: 'move', x, y };
    if (!hit) return;
    canvas.setPointerCapture(e.pointerId); e.preventDefault();
    const c = chan();
    drag = { hit, x0: x, y0: y, s0: c ? stateAt(c.keys, tNow()) : { ...IDENTITY } };
    if (hit.kind === 'wipe' && fx.wipe) { const w = wipeAt(fx.wipe, tNow()); drag.w0 = { x: w.x, y: w.y }; }
    if (hit.kind === 'pathkey' && c) { keyNo = hit.key!; drag.key0 = clone(c.keys[keyNo]); drag.s0 = stateAt(c.keys, c.keys[keyNo].t); }
    act({ move: 'Move', size: 'Size', spin: 'Spin', crop: 'Crop', light: 'Light', shadow: 'Shadow', pathkey: 'Move a key', wipe: 'Wipe centre' }[hit.kind]);
  });
  canvas.addEventListener('pointermove', (e) => {
    const { x, y } = monPt(e);
    if (!drag) {
      if (playing) { canvas.style.cursor = ''; return; }
      const h = hits.find((q) => Math.hypot(q.x - x, q.y - y) < 10);
      canvas.style.cursor = h ? (h.kind === 'size' ? 'nwse-resize' : h.kind === 'spin' ? 'grab' : h.kind === 'crop' ? (h.side === 'L' || h.side === 'R' ? 'ew-resize' : 'ns-resize') : 'move') : (!fx.wipe && guides.handles && insideQuad(x, y) ? 'move' : '');
      return;
    }
    const d = drag, s0 = d.s0, dxu = (x - d.x0) / SX / (702 / 8), dyu = -(y - d.y0) / (576 / 6);
    // how much a unit on screen is a unit of the picture's place, with perspective (z away = smaller moves)
    const ww = s0.persp > 1e-6 ? (1 / s0.persp + s0.z) * s0.persp : 1;
    const c = chan();
    if (d.hit.kind === 'wipe' && fx.wipe && d.w0) {
      const w = fx.wipe, nx = Math.max(-4, Math.min(4, d.w0.x + dxu)), ny = Math.max(-3, Math.min(3, d.w0.y + dyu));
      if (w.path?.length) {
        const t = tNow(), half = 0.5 / Math.max(1, frames() - 1); let kk = w.path.find((q) => Math.abs(q.t - t) <= half);
        if (!kk) { const now = wipeAt(w, t); kk = { t, x: now.x, y: now.y, angle: now.angle, aspect: now.aspect }; w.path.push(kk); w.path.sort((a, b) => a.t - b.t); }
        kk.x = nx; kk.y = ny;
      } else { w.x = nx; w.y = ny; }
      markEdited(); changed(); return;
    }
    if (!c) return;
    if (d.hit.kind === 'pathkey' && d.key0) {
      const k = c.keys[d.hit.key!]; k.s = { ...IDENTITY, ...d.key0.s, x: s0.x + dxu * ww, y: s0.y + dyu * ww }; markEdited(); changed(); return;
    }
    if (d.hit.kind === 'move') setValues({ x: s0.x + dxu * ww, y: s0.y + dyu * ww });
    else if (d.hit.kind === 'size' && quad) {
      const cx = (quad[0].x + quad[2].x) / 2, cy = (quad[0].y + quad[2].y) / 2;
      const r0 = Math.hypot(d.x0 - cx, d.y0 - cy) || 1, r1 = Math.hypot(x - cx, y - cy);
      setValues({ size: Math.max(0, +(s0.size * r1 / r0).toFixed(4)) });
    } else if (d.hit.kind === 'spin' && quad) {
      const cx = (quad[0].x + quad[2].x) / 2, cy = (quad[0].y + quad[2].y) / 2;
      const a0 = Math.atan2(d.y0 - cy, d.x0 - cx), a1 = Math.atan2(y - cy, x - cx);
      let da = (a0 - a1) / (2 * Math.PI); // screen y is down, so anticlockwise on screen = positive spin
      if (e.shiftKey) da = Math.round(da * 24) / 24; // Shift: 15° steps
      setValues({ rz: s0.rz + da });
    } else if (d.hit.kind === 'crop') {
      const sd = d.hit.side!, k = sd === 'L' || sd === 'R' ? 'x' : 'y';
      const amt = (k === 'x' ? dxu : dyu) / Math.max(0.05, s0.size * Math.abs(k === 'x' ? s0.ax || 1 : s0.ay || 1));
      if (sd === 'L') setValues({ cropL: Math.max(-4, Math.min(s0.cropR, s0.cropL + amt)) });
      if (sd === 'R') setValues({ cropR: Math.min(4, Math.max(s0.cropL, s0.cropR + amt)) });
      if (sd === 'T') setValues({ cropT: Math.min(3, Math.max(s0.cropB, s0.cropT + amt)) });
      if (sd === 'B') setValues({ cropB: Math.max(-3, Math.min(s0.cropT, s0.cropB + amt)) });
    } else if (d.hit.kind === 'shadow') {
      setValues({ shadowX: +(s0.shadowX + dxu / Math.max(0.05, s0.size)).toFixed(3), shadowY: +(s0.shadowY + dyu / Math.max(0.05, s0.size)).toFixed(3) });
    } else if (d.hit.kind === 'light') {
      const clampT = (v: number) => Math.max(-0.25, Math.min(0.25, v));
      setValues({ lightAz: clampT(s0.lightAz + (x - d.x0) / 480), lightEl: clampT(s0.lightEl - (y - d.y0) / 480) });
    }
  });
  const endDrag = () => { if (drag) { drag = null; refreshConsole(); } };
  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', endDrag);
  canvas.addEventListener('wheel', (e) => { e.preventDefault(); if (playing) setPlaying(false); goto(frame + (e.deltaY > 0 ? 1 : -1)); }, { passive: false });
  strip.addEventListener('wheel', (e) => { e.preventDefault(); if (playing) setPlaying(false); goto(frame + (e.deltaY > 0 ? 1 : -1)); }, { passive: false });

  function drawStrip() {
    const sg = strip.getContext('2d')!, W = strip.width, H = strip.height, n = frames();
    const css = getComputedStyle(document.documentElement);
    const face = css.getPropertyValue('--field').trim() || '#fff', text = css.getPropertyValue('--field-text').trim() || '#000', sel = css.getPropertyValue('--select').trim() || '#008';
    sg.fillStyle = face; sg.fillRect(0, 0, W, H);
    const xOf = (f: number) => 12 + (W - 24) * (n > 1 ? f / (n - 1) : 0);
    // the in / out loop range
    if (markIn !== null || markOut !== null) {
      const a = xOf(markIn ?? 0), b = xOf(markOut ?? n - 1);
      sg.fillStyle = 'rgba(228,6,162,0.18)'; sg.fillRect(a, 0, Math.max(2, b - a), H);
      sg.fillStyle = '#e406a2'; sg.fillRect(a - 1, 0, 2, H); sg.fillRect(b - 1, 0, 2, H);
    }
    // drawn frames
    sg.fillStyle = '#7fbf7f';
    for (const f of cache.keys()) sg.fillRect(xOf(f) - (W - 24) / Math.max(1, n) / 2, H - 6, Math.max(1, (W - 24) / Math.max(1, n)), 4);
    // ticks: every frame when there's room, every second labelled
    sg.fillStyle = text; sg.font = '11px sans-serif';
    for (let f = 0; f < n; f++) {
      const x = xOf(f), sec = f % 25 === 0;
      if (sec || (W - 24) / n > 4) sg.fillRect(x, 0, 1, sec ? 12 : 6);
      if (sec) sg.fillText(`${f / 25}s`, x + 2, 11);
    }
    // keyframes of every channel (the picked channel solid); a wipe's positioner keys
    fx.channels.forEach((c, ci) => c.keys.forEach((k, ki) => {
      const x = xOf(k.t * (n - 1)), y = 34 + ci * 12;
      sg.fillStyle = ci === chanNo ? (ki === keyNo ? sel : text) : '#999';
      sg.beginPath(); sg.moveTo(x, y - 6); sg.lineTo(x + 6, y); sg.lineTo(x, y + 6); sg.lineTo(x - 6, y); sg.closePath(); sg.fill();
    }));
    fx.wipe?.path?.forEach((k) => {
      const x = xOf(k.t * (n - 1)), y = 34;
      sg.fillStyle = text; sg.beginPath(); sg.moveTo(x, y - 6); sg.lineTo(x + 6, y); sg.lineTo(x, y + 6); sg.lineTo(x - 6, y); sg.closePath(); sg.fill();
    });
    // playhead
    sg.fillStyle = '#d02020'; sg.fillRect(xOf(frame) - 1, 0, 2, H);
  }
  let stripDrag: 'head' | number | null = null;
  const stripFrame = (e: PointerEvent) => { const r = strip.getBoundingClientRect(), n = frames(); return Math.round(Math.min(1, Math.max(0, ((e.clientX - r.left) / r.width * strip.width - 12) / (strip.width - 24))) * (n - 1)); };
  strip.addEventListener('pointerdown', (e) => {
    strip.setPointerCapture(e.pointerId);
    const r = strip.getBoundingClientRect(), x = (e.clientX - r.left) / r.width * strip.width, y = (e.clientY - r.top) / r.height * strip.height, n = frames();
    const c = fx.channels[chanNo];
    const hit = c ? c.keys.findIndex((k) => Math.abs(12 + (strip.width - 24) * k.t - x) < 8 && Math.abs(y - (34 + chanNo * 12)) < 10) : -1;
    if (hit >= 0) { keyNo = hit; stripDrag = hit; act('Retime a key'); goto(Math.round(c.keys[hit].t * (n - 1))); refreshConsole(); }
    else { stripDrag = 'head'; goto(stripFrame(e)); }
  });
  strip.addEventListener('pointermove', (e) => {
    if (stripDrag === null) return;
    const f = stripFrame(e), n = frames();
    if (stripDrag === 'head') goto(f);
    else {
      const c = fx.channels[chanNo], k = c.keys[stripDrag];
      const lo = stripDrag > 0 ? c.keys[stripDrag - 1].t : 0, hi = stripDrag < c.keys.length - 1 ? c.keys[stripDrag + 1].t : 1;
      const t = Math.min(hi, Math.max(lo, n > 1 ? f / (n - 1) : 0));
      if (t !== k.t) { k.t = t; frame = f; markEdited(); changed(); }
    }
  });
  strip.addEventListener('pointerup', () => { stripDrag = null; });

  // ---------- transport ----------
  let timer = 0, lastTick = 0;
  const lo = () => Math.max(0, Math.min(frames() - 1, markIn ?? 0)), hi = () => Math.max(lo(), Math.min(frames() - 1, markOut ?? frames() - 1));
  function setMark(which: 'in' | 'out' | 'clear') {
    if (which === 'in') markIn = frame; else if (which === 'out') markOut = frame; else markIn = markOut = null;
    if (markIn !== null && markOut !== null && markOut < markIn) [markIn, markOut] = [markOut, markIn];
    drawStrip(); status(which === 'clear' ? 'IN AND OUT CLEARED' : `${which.toUpperCase()} AT FRAME ${frame + 1}`); hold = true;
  }
  function goto(f: number) {
    const n = frames(); hold = false;
    frame = loop && playing ? ((f % n) + n) % n : Math.min(n - 1, Math.max(0, f));
    draw(); drawStrip(); if (!playing) refreshValues(); pump();
    if (!playing) status(cache.has(frame) ? readyLine() : `DRAWING FRAME ${frame + 1}`);
  }
  function setPlaying(on: boolean) {
    playing = on; playBtn.textContent = on ? '■ Stop' : '▶ Play'; playBtn.classList.toggle('on', on);
    cancelAnimationFrame(timer);
    if (on) { if (dir > 0 && frame >= hi()) frame = lo(); if (dir < 0 && frame <= lo()) frame = hi(); lastTick = performance.now(); tick(); pump(); }
    else { refreshValues(); status(readyLine()); }
    draw();
  }
  function tick() {
    if (!playing) return;
    const now = performance.now();
    if (now - lastTick >= 40) { // 25 frames a second; wait for frames that aren't drawn yet
      let next = frame + dir;
      if (next > hi() || next < lo()) { if (!loop) { setPlaying(false); return; } next = dir > 0 ? lo() : hi(); }
      if (cache.has(next)) { frame = next; lastTick = now; draw(); drawStrip(); status(`PLAYING${dir < 0 ? ' BACKWARDS' : ''} · ${readyLine()}`); }
      else status(`BUILDING THE PREVIEW · ${cache.size} OF ${frames()} FRAMES DRAWN`);
    }
    timer = requestAnimationFrame(tick);
  }
  window.addEventListener('keydown', (e) => {
    if (root.hidden || (e.target as HTMLElement).closest('input, select, textarea')) return;
    const k = e.key.toLowerCase();
    if ((e.ctrlKey || e.metaKey) && k === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo(); return; }
    if ((e.ctrlKey || e.metaKey) && k === 'y') { e.preventDefault(); redo(); return; }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === ' ') { e.preventDefault(); dir = 1; setPlaying(!playing); }
    else if (k === 'l') { dir = 1; setPlaying(true); }
    else if (k === 'j') { dir = -1; setPlaying(true); }
    else if (k === 'k') setPlaying(false);
    else if (e.key === 'ArrowLeft' || e.key === ',') { e.preventDefault(); if (playing) setPlaying(false); goto(frame - 1); }
    else if (e.key === 'ArrowRight' || e.key === '.') { e.preventDefault(); if (playing) setPlaying(false); goto(frame + 1); }
    else if (e.key === 'Home') goto(markIn ?? 0);
    else if (e.key === 'End') goto(markOut ?? frames() - 1);
    else if (k === 'i') setMark('in');
    else if (k === 'o') setMark('out');
    else if (k === 'x') setMark('clear');
    else if (k === 'h') setGuide('handles', !guides.handles);
    else if (k === 'p') setGuide('path', !guides.path);
    else if (k === 's') setGuide('safe', !guides.safe);
  });

  // ---------- editing: keyframes ----------
  const tNow = () => (frames() > 1 ? frame / (frames() - 1) : 0);
  const chan = () => fx.channels[chanNo];
  function markEdited() { if (!edited) { edited = true; } }
  /** the key at the playhead (made from the moving picture if there isn't one), so a slider can change it */
  function keyHere(): Keyframe {
    const c = chan(), t = tNow(), half = 0.5 / Math.max(1, frames() - 1);
    let i = c.keys.findIndex((k) => Math.abs(k.t - t) <= half);
    if (i < 0) {
      const s = stateAt(c.keys, t, filled(c.keys));
      const prev = [...c.keys].reverse().find((k) => k.t < t);
      const k: Keyframe = { t, path: prev?.path ?? 'smooth', s: { ...s } };
      c.keys.push(k); c.keys.sort((a, b) => a.t - b.t); i = c.keys.indexOf(k);
    }
    keyNo = i;
    return c.keys[i];
  }
  const valueNow = (p: keyof ChannelState) => { const c = chan(); return c ? stateAt(c.keys, tNow())[p] : IDENTITY[p]; };
  function setValue(p: keyof ChannelState, v: number) { setValues({ [p]: v }); }
  /** several values at once on the key at the playhead (one drawing, one undo step) */
  function setValues(vals: Partial<ChannelState>) {
    if (!chan()) return; // this effect has no moving picture (a wipe): nothing to move
    const k = keyHere();
    k.s = { ...IDENTITY, ...k.s, ...vals };
    markEdited(); changed();
  }

  // ---------- controls ----------
  type Num = { label: string; min: number; max: number; step: number; get: () => number; put: (v: number) => void; help: string; unit?: string; id?: string; scale?: number };
  const updaters: (() => void)[] = [];
  function slider(n: Num) {
    const sc = n.scale ?? 1; // shown value = stored x scale (turns shown as degrees)
    const range = el('input', { type: 'range', min: n.min, max: n.max, step: n.step, value: n.get() * sc }) as HTMLInputElement;
    const box = el('input', { type: 'number', min: n.min, max: n.max, step: n.step, value: +(n.get() * sc).toFixed(4) }) as HTMLInputElement;
    const applyV = (v: number) => { if (!Number.isFinite(v)) return; n.put(v / sc); range.value = String(v); box.value = String(+v.toFixed(4)); };
    range.oninput = () => applyV(Number(range.value));
    box.onchange = () => applyV(Number(box.value)); // typed values may go past the slider's ends (the machine allowed more)
    const nudge = (d: number) => applyV(+(n.get() * sc + d * n.step).toFixed(6));
    const minus = el('button', { class: 'nudge', title: `One step down (${n.step})`, onclick: (e: Event) => { e.preventDefault(); nudge(-1); } }, '−');
    const plus = el('button', { class: 'nudge', title: `One step up (${n.step})`, onclick: (e: Event) => { e.preventDefault(); nudge(1); } }, '+');
    updaters.push(() => { const v = n.get() * sc; if (document.activeElement !== box) box.value = String(+v.toFixed(4)); range.value = String(v); });
    return el('label', { class: 'f slider', title: n.help + source(n.id) }, `${n.label}${n.unit ? ` (${n.unit})` : ''}`, el('span', { class: 'slider-row' }, minus, range, plus, box));
  }
  const ps = (p: keyof ChannelState, label: string, min: number, max: number, step: number, help: string, unit = '', id?: string, scale = 1) =>
    slider({ label, min, max, step, unit, id, scale, help, get: () => valueNow(p), put: (v) => { act(label); setValue(p, v); } });
  function choice<T extends string>(label: string, opts: [T, string][], get: () => T, put: (v: T) => void, help: string, id?: string) {
    const s = el('select', { title: help + source(id) }, ...opts.map(([v, t]) => el('option', { value: v, textContent: t, selected: v === get() }))) as HTMLSelectElement;
    s.onchange = () => put(s.value as T);
    return el('label', { class: 'f' }, label, s);
  }
  function toggle(label: string, get: () => boolean, put: (v: boolean) => void, help: string) {
    const b = el('button', { class: 'key' + (get() ? ' on' : ''), title: help }, label) as HTMLButtonElement;
    b.onclick = () => { put(!get()); b.classList.toggle('on', get()); };
    return b;
  }
  const box = (legend: string, ...kids: (Node | string)[]) => el('fieldset', {}, el('legend', {}, legend), ...kids);
  function refreshValues() { for (const u of updaters) u(); }

  // ---------- every picture control, by property (used by "In this effect" and "All controls") ----------
  type PK = keyof ChannelState;
  const colourPick = (label: string, r: PK, gk: PK, b: PK, help: string, id?: string) => {
    const cIn = el('input', { type: 'color', value: hex([valueNow(r), valueNow(gk), valueNow(b)]), title: help + source(id) }) as HTMLInputElement;
    cIn.onchange = () => { act(label); const [rr, gg, bb] = unhex(cIn.value); setValues({ [r]: rr, [gk]: gg, [b]: bb }); };
    updaters.push(() => { if (document.activeElement !== cIn) cIn.value = hex([valueNow(r), valueNow(gk), valueNow(b)]); });
    return el('label', { class: 'f', title: help + source(id) }, label, cIn);
  };
  const flag = (p: PK, label: string, help: string, id: string) => {
    const b = el('button', { class: 'key', title: help + source(id) }, label) as HTMLButtonElement;
    b.onclick = () => { act(label); setValue(p, valueNow(p) >= 0.5 ? 0 : 1); };
    updaters.push(() => b.classList.toggle('on', valueNow(p) >= 0.5));
    return el('label', { class: 'f', title: help + source(id) }, label, b);
  };
  const PROP_MAKERS: Partial<Record<PK, () => Node>> = {
    x: () => ps('x', 'Across', -12, 12, 0.05, 'Left (−) and right (+). The picture is 8 units wide: ±8 is just off the screen. Or drag the picture on the monitor.', 'units', 'D.picture_units'),
    y: () => ps('y', 'Up and down', -9, 9, 0.05, 'Down (−) and up (+). The picture is 6 units high.', 'units', 'D.picture_units'),
    z: () => ps('z', 'Distance', -12, 120, 0.25, 'Away from you (+) or toward you (−). Needs perspective to look smaller.', 'units', 'D.picture_units'),
    size: () => ps('size', 'Size', 0, 8, 0.01, '1 = full screen, 0 = gone. Or drag a corner on the monitor.', '×', 'D.size'),
    ax: () => ps('ax', 'Width (aspect)', -4, 4, 0.01, '1 = normal. 0 = squeezed to a line. Negative = mirrored.', '×', 'D.aspect'),
    ay: () => ps('ay', 'Height (aspect)', -4, 4, 0.01, '1 = normal. 0 = squeezed flat. Negative = upside down.', '×', 'D.aspect'),
    skew: () => ps('skew', 'Skew', -2, 2, 0.01, 'Leans the picture sideways.', ''),
    rx: () => ps('rx', 'Turn over (X)', -1080, 1080, 1, 'Tips the top toward or away from you.', '°', 'D.rotate', 360),
    ry: () => ps('ry', 'Turn round (Y)', -1080, 1080, 1, 'Turns like a door or a card.', '°', 'D.rotate', 360),
    rz: () => ps('rz', 'Spin (Z)', -1080, 1080, 1, 'Spins flat like a wheel. Or drag the round handle on the monitor.', '°', 'D.rotate', 360),
    axX: () => ps('axX', 'Axis across', -12, 12, 0.05, 'Moves the point it turns about: ±4 = an edge (a door hinge).', 'units', 'D.rotate'),
    axY: () => ps('axY', 'Axis up/down', -9, 9, 0.05, 'Moves the turning point up or down: ±3 = top or bottom edge.', 'units', 'D.rotate'),
    axZ: () => ps('axZ', 'Axis depth', -12, 12, 0.05, 'Moves the turning point behind (+) the picture: 4 = the middle of a cube.', 'units', 'D.rotate'),
    persp: () => ps('persp', 'Perspective', 0, 1, 0.01, '0 = flat (no perspective), 0.06 = the machine\'s normal (about a 46° view). More = closer, stronger.', '', 'D.perspective'),
    cropL: () => ps('cropL', 'Crop left', -4, 4, 0.05, 'Cut in from the left edge (−4 = no crop). Or drag the side handle on the monitor.', 'units', 'D.picture_units'),
    cropR: () => ps('cropR', 'Crop right', -4, 4, 0.05, 'Cut in from the right edge (4 = no crop).', 'units', 'D.picture_units'),
    cropT: () => ps('cropT', 'Crop top', -3, 3, 0.05, 'Cut down from the top (3 = no crop).', 'units', 'D.picture_units'),
    cropB: () => ps('cropB', 'Crop bottom', -3, 3, 0.05, 'Cut up from the bottom (−3 = no crop).', 'units', 'D.picture_units'),
    border: () => ps('border', 'Border', 0, 3, 0.01, 'A solid border inside the edge. 3 = all border, no picture.', 'units', 'D.border'),
    borderR: () => colourPick('Border colour', 'borderR', 'borderG', 'borderB', 'The border\'s colour.', 'D.border'),
    soft: () => ps('soft', 'Soft edge', 0, 1, 0.01, 'Softens the picture\'s edge.', 'units'),
    opacity: () => ps('opacity', 'Opacity', 0, 1, 0.01, '1 = solid, 0 = see-through.', '', 'D.shadow'),
    shadow: () => ps('shadow', 'Drop shadow', 0, 1, 0.01, 'How dark the shadow behind the picture is. Drag the small grey square on the monitor to move it.', '', 'D.shadow'),
    shadowX: () => ps('shadowX', 'Shadow across', -2, 2, 0.01, 'Where the shadow falls. Key it moving for a shadow fly-by.', 'units', 'D.shadow'),
    shadowY: () => ps('shadowY', 'Shadow up/down', -2, 2, 0.01, 'Where the shadow falls.', 'units', 'D.shadow'),
    shadowSoft: () => ps('shadowSoft', 'Shadow softness', 0, 1, 0.01, 'Blur on the shadow.', 'units', 'D.shadow'),
    light: () => ps('light', 'Light', 0, 1, 0.01, 'A light: the picture darkens as it turns away from it.', '', 'D.light'),
    lightAz: () => ps('lightAz', 'Light from the side', -90, 90, 1, 'Where the light comes from, left (−) or right (+). 0 = from where you stand. Or drag the sun on the monitor.', '°', 'D.light_angle', 360),
    lightEl: () => ps('lightEl', 'Light from above', -90, 90, 1, 'Light from above (+) or below (−).', '°', 'D.light_angle', 360),
    warp: () => ps('warp', 'Warp amount', 0, 1, 0.01, 'How far the warp has gone: 0 = flat, 1 = all the way (page turned off, fully a ball...).', '', 'D.warps'),
    warpAngle: () => ps('warpAngle', 'Warp direction', -720, 720, 1, 'Which way a page turns or a split opens (0 = to the left... 90 = down). For a ripple it moves the waves.', '°', 'D.warps', 360),
    warpRadius: () => ps('warpRadius', 'Warp radius', -3, 3, 0.01, 'Size of the page curl, the ripple waves; negative bends a barrel into a curved wall.', 'units', 'D.warps'),
    mosaicH: () => ps('mosaicH', 'Mosaic across', 1, 64, 1, 'Blocks this many samples wide (1 = off).', 'samples', 'D.mosaic'),
    mosaicV: () => ps('mosaicV', 'Mosaic down', 1, 64, 1, 'Blocks this many lines high (1 = off).', 'lines', 'D.mosaic'),
    posterise: () => ps('posterise', 'Posterise', 0, 32, 1, 'Flat steps of brightness and colour (0 = off, 2 = harshest).', 'levels', 'D.posterise'),
    solarise: () => ps('solarise', 'Solarise', 0, 1, 0.01, 'Turns highlights over into darks.', '', 'D.solarise'),
    negative: () => ps('negative', 'Negative', 0, 1, 0.01, 'Luminance reversal.', '', 'D.posterise'),
    mono: () => ps('mono', 'Black and white', 0, 1, 0.01, 'Takes the colour out.', ''),
    colourise: () => ps('colourise', 'Colour wash', 0, 1, 0.01, 'Keeps the brightness, puts the whole picture in one colour (sepia, night blue, your pink...).', '', 'D.colourise'),
    colR: () => colourPick('Wash colour', 'colR', 'colG', 'colB', 'The colour of the wash.', 'D.colourise'),
    defocus: () => ps('defocus', 'Defocus', 0, 24, 0.5, 'Blur, like a lens out of focus (Y blur).', 'samples'),
    trails: () => ps('trails', 'Trails', 0, 0.97, 0.01, 'Leaves fading copies behind a moving picture: how much is kept each field.', '', 'D.trails'),
    strobe: () => ps('strobe', 'Strobe', 0, 25, 1, 'The move only steps every this many fields and holds in between: the jerky replay look (0 = smooth).', 'fields', 'D.strobe'),
    mirrorH: () => flag('mirrorH', 'Mirror left / right', 'The left half reflected onto the right, like a fold.', 'D.mirror'),
    mirrorV: () => flag('mirrorV', 'Mirror top / bottom', 'The top half reflected onto the bottom.', 'D.mirror'),
    tile: () => ps('tile', 'Multi-image', 1, 8, 1, 'The picture repeated this many times across and down inside its frame (1 = off).', '×', 'D.tile'),
  };
  const GROUPS: [string, PK[]][] = [
    ['Position and size', ['x', 'y', 'z', 'size', 'ax', 'ay', 'skew']],
    ['Rotation and perspective', ['rx', 'ry', 'rz', 'axX', 'axY', 'axZ', 'persp']],
    ['Crop, border and edge', ['cropL', 'cropR', 'cropT', 'cropB', 'border', 'borderR', 'soft', 'opacity']],
    ['Shadow and light', ['shadow', 'shadowX', 'shadowY', 'shadowSoft', 'light', 'lightAz', 'lightEl']],
    ['Warp (page turns, ball, burst...)', ['warp', 'warpAngle', 'warpRadius']],
    ['Picture effects', ['mosaicH', 'mosaicV', 'posterise', 'solarise', 'negative', 'mono', 'colourise', 'colR', 'defocus', 'trails']],
    ['Mirror, multi-image and strobe', ['mirrorH', 'mirrorV', 'tile', 'strobe']],
  ];
  const PROP_ORDER: PK[] = GROUPS.flatMap(([, p]) => p);
  const propControl = (p: PK) => (PROP_MAKERS[p] ?? (() => el('span')))();

  // ---------- the library: moving thumbnails, favourites, recent, a filter by job (3 Dec 2026) ----------
  const MODERN_ALL = 'Modern extras (all)';
  const isModern = (p: DvePreset) => /^Modern extras/.test(p.category);
  // The box is built once and kept, so clicking an effect never loses your place in the list (MolkeFKIC, 3 Dec).
  const searchBox = el('input', { type: 'search', placeholder: 'Search: page, spin, cube, wipe 119, caption...', title: 'Type part of a name, a family or a wipe number' }) as HTMLInputElement;
  const list = el('div', { class: 'dve-list' });
  let listScroll = 0;
  list.addEventListener('scroll', () => { listScroll = list.scrollTop; });
  searchBox.oninput = () => { search = searchBox.value.trim().toLowerCase(); fillList(); };
  const jobsCache = new Map<string, Job[]>();
  const jobsFor = (p: DvePreset) => { let j = jobsCache.get(p.id); if (!j) { j = jobsOf(p); jobsCache.set(p.id, j); } return j; };
  const catSel = el('select', { title: 'Show one family of effects, your favourites (★) or the ones you used last' }) as HTMLSelectElement;
  const fillCats = () => {
    catSel.replaceChildren(...['All', '★ Favourites', 'Recent', ...CATEGORIES.filter((c) => !/^Modern extras/.test(c)), ...(CATEGORIES.some((c) => /^Modern extras/.test(c)) ? [MODERN_ALL, ...CATEGORIES.filter((c) => /^Modern extras/.test(c))] : []), ...(mine.length ? ['My effects'] : [])].map((c) => el('option', { value: c, textContent: c, selected: c === category })));
  };
  catSel.onchange = () => { category = catSel.value; listScroll = 0; list.scrollTop = 0; fillList(); };
  const jobSel = el('select', { title: 'Show only effects for one job: transitions between two pictures, moves on or off, loops for idents and loading emblems, caption straps, see-through overlays, or picture looks' },
    el('option', { value: 'any', textContent: 'Any job' }), ...JOBS.map(([v, t]) => el('option', { value: v, textContent: t }))) as HTMLSelectElement;
  jobSel.onchange = () => { jobFilter = jobSel.value as Job | 'any'; listScroll = 0; list.scrollTop = 0; fillList(); };
  const viewBtns = (['list', 'pics'] as const).map((v) => el('button', { class: 'key' + (view === v ? ' on' : ''), title: v === 'list' ? 'A list of names with small pictures' : 'Big moving pictures (hover to play them)', onclick: () => { view = v; viewBtns.forEach((b, i) => b.classList.toggle('on', ['list', 'pics'][i] === v)); persist(); fillList(); } }, v === 'list' ? 'List' : 'Pictures') as HTMLButtonElement);
  const io = new IntersectionObserver((ents) => {
    for (const e of ents) {
      if (!e.isIntersecting) continue;
      const item = e.target as HTMLElement, c = item.querySelector('canvas') as HTMLCanvasElement | null, p = find(item.dataset.id ?? '');
      io.unobserve(item);
      if (c && p) void still(p).then((b) => { if (!item.matches(':hover')) paintThumb(c, b); c.dataset.still = '1'; stills.set(p.id, b); });
    }
  }, { root: list, rootMargin: '200px' });
  const stills = new Map<string, ImageBitmap>();
  let anim = 0;
  function hoverPlay(item: HTMLElement, p: DvePreset, c: HTMLCanvasElement) {
    window.clearInterval(anim);
    let f = 0, stop = false;
    const leave = () => { stop = true; window.clearInterval(anim); paintThumb(c, stills.get(p.id) ?? null); item.removeEventListener('pointerleave', leave); };
    item.addEventListener('pointerleave', leave);
    void loopOf(p).then((fr) => { if (stop) return; window.clearInterval(anim); anim = window.setInterval(() => { paintThumb(c, fr[f++ % fr.length]); }, 80); });
  }
  function itemsNow(): DvePreset[] {
    let items = all();
    if (category === '★ Favourites') items = items.filter((p) => favs.has(p.id));
    else if (category === 'Recent') items = recent.map((id) => find(id)).filter((p): p is DvePreset => !!p);
    else if (category === MODERN_ALL) items = items.filter(isModern);
    else if (category !== 'All') items = items.filter((p) => p.category === category);
    if (jobFilter !== 'any') items = items.filter((p) => jobsFor(p).includes(jobFilter as Job));
    if (search) items = items.filter((p) => `${p.name} ${p.category} ${p.id}`.toLowerCase().includes(search));
    return items;
  }
  function fillList() {
    clearQueue(); io.disconnect();
    list.replaceChildren();
    list.classList.toggle('pics', view === 'pics');
    const items = itemsNow();
    let last = '', modernShown = false;
    // families fold: in All, Favourites and Modern extras each family is a heading you click to open or close.
    // Typing in Find opens every family that has a match.
    const grouped = category === 'All' || category === '★ Favourites' || category === MODERN_ALL;
    // a family whose effects sit in two places in the library still gets one heading
    if (grouped) { const order = new Map(CATEGORIES.map((c, i) => [c, i])); items.sort((p, q) => (order.get(p.category) ?? 1e9) - (order.get(q.category) ?? 1e9)); }
    const counts = new Map<string, number>();
    for (const p of items) counts.set(p.category, (counts.get(p.category) ?? 0) + 1);
    const isOpen = (cat: string) => !grouped || !!search || openCats.has(cat) || (category === '★ Favourites');
    for (const p of items) {
      if (grouped && p.category !== last) {
        last = p.category;
        if (isModern(p) && !modernShown && category !== MODERN_ALL) {
          modernShown = true;
          list.append(el('div', { class: 'dve-modern-banner', title: 'Everything below is a modern effect (after 1995). The period effects are above.' }, 'MODERN EXTRAS: not something a 1985-95 machine could do'));
        }
        const cat = p.category, open = isOpen(cat);
        const head = el('div', { class: 'dve-cat fold' + (open ? ' open' : '') + (isModern(p) ? ' modern' : ''), role: 'button', tabIndex: 0,
          title: search ? 'Families with a match are open while you search' : open ? 'Fold this family away' : 'Open this family' },
          el('span', { class: 'dve-fold' }, open ? '▾' : '▸'), el('span', {}, cat), el('span', { class: 'dve-count' }, String(counts.get(cat) ?? 0)));
        head.onclick = () => { if (search) return; if (openCats.has(cat)) openCats.delete(cat); else openCats.add(cat); storeOpen(); const st = list.scrollTop; fillList(); list.scrollTop = st; };
        head.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); head.click(); } };
        list.append(head);
      }
      if (grouped && !isOpen(p.category)) continue;
      const big = view === 'pics';
      const c = el('canvas', { width: big ? TW : 64, height: big ? TH : 48, class: 'dve-thumb' }) as HTMLCanvasElement;
      const known = stills.get(p.id); paintThumb(c, known ?? null);
      const star = el('button', { class: 'dve-star' + (favs.has(p.id) ? ' on' : ''), title: favs.has(p.id) ? 'Take it out of your favourites' : 'Add it to your favourites (★ Favourites in the Family list)' }, favs.has(p.id) ? '★' : '☆') as HTMLButtonElement;
      star.onclick = (e) => { e.stopPropagation(); if (favs.has(p.id)) favs.delete(p.id); else favs.add(p.id); storeFavs(); star.classList.toggle('on', favs.has(p.id)); star.textContent = favs.has(p.id) ? '★' : '☆'; if (category === '★ Favourites') fillList(); };
      const kind = p.kind === 'transition' ? 'A→B' : p.kind === 'move' ? 'MOVE' : 'FX';
      const item = el('div', { class: 'dve-item' + (p.id === base.id ? ' on' : ''), tabIndex: 0, role: 'button', 'data-id': p.id,
        title: `${p.about || p.name}\n${p.kind === 'transition' ? 'Transition: A to B' : p.kind === 'move' ? 'A move' : 'An effect on one picture'} · ${Math.round(p.fields / 2)} frames${/modern/i.test(p.category) ? '\nMODERN EXTRA: not something a 1985-95 machine did.' : ''}` },
        c, el('span', { class: 'dve-name' }, p.name), el('span', { class: 'dve-kind' }, kind), star);
      item.onclick = () => pick(p);
      item.onkeydown = (e) => { if (e.key === 'Enter') pick(p); };
      item.addEventListener('pointerenter', () => hoverPlay(item, p, c));
      list.append(item);
      if (!known) io.observe(item);
    }
    if (!items.length) list.append(el('div', { class: 'hint' }, category === '★ Favourites' ? 'No favourites yet: press ☆ on any effect.' : 'Nothing matches.'));
  }
  function markPicked() { list.querySelectorAll<HTMLElement>('.dve-item').forEach((n) => n.classList.toggle('on', n.dataset.id === base.id)); }
  function pick(p: DvePreset) {
    base = p; fx = clone(p); edited = false; chanNo = 0; keyNo = -1; frame = 0; markIn = markOut = null;
    committed = JSON.stringify(fx); undoS = []; redoS = []; resetCompare();
    recent = [p.id, ...recent.filter((id) => id !== p.id)].slice(0, 30); storeFavs();
    if (category === 'Recent') fillList(); else markPicked();
    changed(true); setPlaying(true);
  }
  fillCats();
  const libBox = el('fieldset', {}, el('legend', {}, 'Effects library'),
    el('div', { class: 'hint' }, `${LIBRARY.length} effects. Click one to play it; hover to see it move; ☆ keeps it in your favourites.`),
    el('label', { class: 'f' }, 'Family', catSel), el('label', { class: 'f' }, 'Job', jobSel), el('label', { class: 'f' }, 'Find', searchBox),
    el('div', { class: 'keys col4' }, ...viewBtns,
      el('button', { class: 'key', title: 'Open every family in the list', onclick: () => { CATEGORIES.forEach((c) => openCats.add(c)); storeOpen(); fillList(); } }, 'Open all'),
      el('button', { class: 'key', title: 'Fold every family, so you see just their names', onclick: () => { openCats.clear(); storeOpen(); list.scrollTop = 0; fillList(); } }, 'Fold all')), list);

  const offerOpts = (): [PicKind, string][] => [
    ['testA', 'Test picture A'], ['testB', 'Test picture B'], ['bars', 'Colour bars'], ['card', 'Test card'], ['black', 'Black'], ['matte', 'Colour (matte)'],
    ...dveOffers().map((o) => [`offer:${o.id}`, o.label] as [PicKind, string]),
    ['file', 'Picture file…'],
  ];
  function picRow(which: 'A' | 'B') {
    const get = () => (which === 'A' ? picA : picB);
    const opts = offerOpts(); if (which === 'B') opts.unshift(['none', 'Nothing (see-through)']);
    const sel = choice(`Picture ${which}`, opts, get, (v) => {
      if (v === 'file') { openFile(which); return; }
      if (which === 'A') picA = v; else picB = v;
      sendPictures(); refreshConsole();
    }, which === 'A' ? 'The picture the effect starts on (and the one a move or effect works on).' : 'The picture a transition goes to (it is behind A, or comes on over it). Nothing = see-through, so a move exports with a clean key.');
    const kids: Node[] = [sel];
    if (get() === 'matte') {
      const c = el('input', { type: 'color', value: which === 'A' ? matteA : matteB, title: 'The matte colour' }) as HTMLInputElement;
      c.onchange = () => { if (which === 'A') matteA = c.value; else matteB = c.value; sendPictures(); };
      kids.push(el('label', { class: 'f' }, 'Colour', c));
    }
    if (get() === 'file') kids.push(el('div', { class: 'hint' }, `${which === 'A' ? fileNameA : fileNameB} `, keyBtn('Open another…', 'Open a PNG or JPEG (transparency kept)', () => openFile(which), 'key dark')));
    if (get().startsWith('offer:')) kids.push(keyBtn('Grab it again', 'Take the picture from that tab again (after you change it there)', () => sendPictures(), 'key dark'));
    return kids;
  }
  function openFile(which: 'A' | 'B') {
    const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/png,image/jpeg,image/webp,image/bmp';
    inp.onchange = () => { const f = inp.files?.[0]; if (f) void loadFile(f, f.name, which); };
    inp.click();
  }

  /** A MODERN EXTRA's own settings (its author's names and ranges, from the gl-transitions catalog). */
  function modernBox(g: NonNullable<DvePreset['glx']>) {
    const info = modernInfo(g.name);
    const kids: Node[] = [el('div', { class: 'hint modern-note' }, `MODERN EXTRA, not period. "${g.name}" by ${info?.author ?? '?'} (gl-transitions, ${info?.license ?? 'MIT'}). Drawn by the graphics card.`)];
    if (info?.description) kids.push(el('div', { class: 'hint' }, info.description));
    const val = (k: string, d: unknown) => (g.params?.[k] ?? d) as number | number[];
    const put = (k: string, v: number | number[]) => { act('Modern setting'); g.params = { ...(g.params ?? {}), [k]: v }; markEdited(); changed(); };
    for (const [k, d] of Object.entries(info?.params ?? {})) {
      const label = k.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());
      const help = d.description ?? '';
      const ty = d.type;
      if (ty === 'bool') {
        kids.push(toggle(label, () => !!val(k, d.default), (v) => put(k, v ? 1 : 0), help));
      } else if ((ty === 'vec3' || ty === 'vec4') && (d.color || /colou?r/i.test(k))) {
        const v = val(k, d.default) as number[];
        const c = el('input', { type: 'color', value: hex([v[0], v[1], v[2]]) }) as HTMLInputElement;
        c.onchange = () => { const rgb = unhex(c.value); put(k, ty === 'vec4' ? [...rgb, (val(k, d.default) as number[])[3] ?? 1] : rgb); };
        kids.push(el('label', { class: 'f', title: help }, label, c));
      } else if (ty === 'float' || ty === 'int') {
        const def = Number(d.default);
        const min = d.min ?? (def < 0 ? def * 3 : 0), max = d.max ?? (def === 0 ? 1 : Math.abs(def) * 3);
        kids.push(slider({ label, min, max, step: d.step ?? (ty === 'int' ? 1 : +((max - min) / 100).toPrecision(2)), help, get: () => Number(val(k, d.default)), put: (v) => put(k, ty === 'int' ? Math.round(v) : v) }));
      } else if (/^(vec|ivec)[234]$/.test(ty)) {
        const n = Number(ty.slice(-1)), isInt = ty.startsWith('i');
        const def = d.default as number[];
        for (let i = 0; i < n; i++) {
          const lo = d.min ?? (isInt ? 1 : Math.min(-1, def[i] * 2)), hi = d.max ?? (isInt ? Math.max(20, def[i] * 2) : Math.max(1, def[i] * 2));
          kids.push(slider({ label: `${label} ${'XYZW'[i]}`, min: lo, max: hi, step: isInt ? 1 : 0.01, help,
            get: () => (val(k, d.default) as number[])[i], put: (v) => { const arr = [...(val(k, d.default) as number[])]; arr[i] = isInt ? Math.round(v) : v; put(k, arr); } }));
        }
      }
    }
    kids.push(el('details', { class: 'hint' }, el('summary', {}, 'Licence (MIT)'), el('pre', { class: 'dve-licence' }, GLT_LICENCE)));
    kids.push(el('div', { class: 'keys two' }, keyBtn('Its own settings', 'Put every setting back to the author\'s', () => { act('Modern settings reset'); delete g.params; markEdited(); changed(true); }, 'key dark')));
    return box('Modern extra settings', ...kids);
  }
  function refreshConsole() {
    updaters.length = 0;
    const conScroll = con.scrollTop;
    const kids: Node[] = [];
    // 1. library (built once, kept: see libBox)
    searchBox.value = search;
    if (catSel.options.length !== 3 + CATEGORIES.length + (CATEGORIES.some((c) => /^Modern extras/.test(c)) ? 1 : 0) + (mine.length ? 1 : 0)) fillCats();
    if (!list.childElementCount) fillList();
    kids.push(libBox);
    // 2. pictures
    kids.push(box('Pictures', ...picRow('A'), ...picRow('B'),
      el('div', { class: 'keys two' }, keyBtn('Swap A and B', 'Swap the two pictures', () => { [picA, picB] = [picB === 'none' ? 'testA' : picB, picA]; [fileA, fileB] = [fileB, fileA]; [fileNameA, fileNameB] = [fileNameB, fileNameA]; [matteA, matteB] = [matteB, matteA]; sendPictures(); refreshConsole(); }, 'key dark'))));
    // 3. timing
    kids.push(box('Timing',
      slider({ label: 'Length', unit: 'frames', min: 2, max: 250, step: 1, get: () => frames(), put: (v) => { act('Length'); fx.fields = Math.max(2, Math.round(v)) * 2; frame = Math.min(frame, frames() - 1); markEdited(); changed(); },
        help: 'How long the effect runs, in whole frames (25 a second). Keyframes stay at the same place in the effect, so the whole move stretches.', id: 'D.durations' }),
      el('div', { class: 'keys col3' },
        toggle('Loop', () => loop, (v) => { loop = v; persist(); }, 'Play round and round'),
        toggle('Reverse', () => reverse, (v) => { reverse = v; changed(); }, 'Run the effect backwards (B to A), as the machine could run any effect in reverse.'),
        toggle('Fields (25i)', () => interlaced, (v) => { interlaced = v; changed(); }, 'Draw each frame as two fields half a frame apart, woven together like PAL tape: fast moves show the period combing. Off = 50 frames a second... shown at 25, one picture per frame.'))));
    // 4. history
    kids.push(box('History',
      el('div', { class: 'hint' }, undoS.length ? `Last change: ${undoS[undoS.length - 1].label}. ${undoS.length} step${undoS.length === 1 ? '' : 's'} to undo${redoS.length ? `, ${redoS.length} to redo` : ''}.` : 'Nothing changed yet. Ctrl+Z undoes, Ctrl+Y redoes.'),
      el('div', { class: 'keys col3' },
        keyBtn('↶ Undo', 'Undo the last change (Ctrl+Z)', undo), keyBtn('↷ Redo', 'Redo it (Ctrl+Y or Ctrl+Shift+Z)', redo),
        keyBtn('Back to original', 'Put the library effect back as it came (you can undo this too)', () => { act('Back to the original'); fx = clone(base); keyNo = -1; chanNo = 0; edited = false; changed(true); }, 'key dark'))));
    // 5. keyframes (channel effects)
    if (fx.channels.length) {
      const c = chan();
      const chSel = fx.channels.length > 1 ? choice('Channel', fx.channels.map((ch, i) => [String(i), `Channel ${i + 1} (picture ${ch.src})`] as [string, string]), () => String(chanNo), (v) => { chanNo = Number(v); keyNo = -1; refreshConsole(); draw(); drawStrip(); },
        'This effect uses two channels (two pictures moved separately, put together by depth, as on a two-channel machine).', 'D.channels') : el('span');
      const k = keyNo >= 0 ? c.keys[keyNo] : null;
      const pathBtns = (['smooth', 'linear', 'hold'] as Path[]).map((p) => el('button', { class: 'key' + (k?.path === p ? ' on' : ''), title: ({ smooth: 'Speeds up and slows down along the smoothest curve through the keys', linear: 'Constant speed to the next key', hold: 'Stays still, then jumps at the next key' })[p] + source('D.paths'),
        onclick: () => { act('Key path'); const kk = k ?? keyHere(); kk.path = p; markEdited(); changed(true); } }, p === 'smooth' ? 'Smooth' : p === 'linear' ? 'Linear' : 'Hold'));
      const keyList = el('div', { class: 'keys col3' }, ...c.keys.map((kk, i) => el('button', { class: 'key dark' + (i === keyNo ? ' on' : ''), title: 'Go to this keyframe', onclick: () => { keyNo = i; goto(Math.round(kk.t * (frames() - 1))); refreshConsole(); } },
        `Key ${i + 1} · fr ${Math.round(kk.t * (frames() - 1)) + 1} · ${kk.path === 'smooth' ? 'smooth' : kk.path === 'linear' ? 'linear' : 'hold'}${kk.brk ? ', break' : ''}`)));
      let easeKind: Ease = 'overshoot';
      const easeSel = choice('Ease to the next key', EASES.map(([v, t]) => [v, t] as [Ease, string]), () => easeKind, (v) => { easeKind = v; },
        'Adds the extra keyframes an operator would have punched in by hand for an overshoot, a bounce or a settle, between the picked key and the next one. They are ordinary keys you can change or delete.\n' + EASES.map(([, t, h]) => `${t}: ${h}`).join('\n'));
      kids.push(box('Keyframes', chSel,
        el('div', { class: 'hint' }, `${c.keys.length} keys on this channel. Each key holds the whole picture state at its moment (like the period machine). Change any slider, or drag the picture on the monitor, and the key at the playhead changes (or a new one is made there).`),
        keyList,
        el('div', { class: 'keys col3' },
          keyBtn('Add key here', 'Make a keyframe at the playhead from where the picture is now', () => { act('Add key'); keyHere(); markEdited(); changed(true); }),
          keyBtn('Delete key', 'Remove the picked keyframe', () => { if (keyNo >= 0 && c.keys.length > 1) { act('Delete key'); c.keys.splice(keyNo, 1); keyNo = -1; markEdited(); changed(true); } }),
          keyBtn('Copy to here', 'Put a copy of the picked key at the playhead (to hold a position)', () => { if (keyNo < 0) return; act('Copy key'); const src = c.keys[keyNo]; const kk = keyHere(); kk.s = clone(src.s); kk.path = src.path; markEdited(); changed(true); })),
        el('div', { class: 'keys col3' }, ...pathBtns),
        el('div', { class: 'keys two' },
          toggle('Break here', () => !!k?.brk, (v) => { act('Break'); const kk = k ?? keyHere(); kk.brk = v; markEdited(); changed(true); }, 'End the smooth curve at this key: it stops dead here instead of sweeping through (no overshoot).' + source('D.paths')),
          keyBtn('Reset this key', 'Put this key back to full screen, no effects', () => { act('Reset key'); const kk = k ?? keyHere(); kk.s = { ...IDENTITY }; markEdited(); changed(true); }, 'key dark')),
        easeSel,
        el('div', { class: 'keys two' }, keyBtn('Add the ease', 'Pick a key first (click its diamond or its button above); the ease goes from it to the next key', () => {
          const i = keyNo >= 0 ? keyNo : c.keys.findIndex((kk, j) => kk.t <= tNow() && (c.keys[j + 1]?.t ?? 2) > tNow());
          act(`Ease: ${EASES.find((e) => e[0] === easeKind)![1]}`);
          if (applyEase(c.keys, i, easeKind)) { keyNo = -1; markEdited(); changed(true); status(`ADDED ${easeKind.toUpperCase()} AFTER KEY ${i + 1}`); hold = true; }
          else { status('PICK A KEY THAT HAS ANOTHER KEY AFTER IT', true); hold = true; }
        }))));
      // 6. behaviours: keys for the whole effect in one go
      let bh: Behaviour = 'spin', amt = 1, cyc = 2;
      const bhAmt = slider({ label: 'Amount', min: -8, max: 8, step: 0.05, get: () => amt, put: (v) => { amt = v; }, help: BEHAVIOURS.map(([, t, h]) => `${t}: ${h}`).join('\n') });
      const bhCyc = slider({ label: 'Times round', min: 0.5, max: 12, step: 0.5, get: () => cyc, put: (v) => { cyc = v; }, help: 'How many times a wobble, pulse or orbit repeats over the whole effect. Whole numbers loop seamlessly.' });
      kids.push(box('Behaviours',
        el('div', { class: 'hint' }, 'Writes ordinary keyframes for the whole effect on top of what it already does: a spinning logo or a pulsing loading emblem in one click. Undo takes it off.'),
        choice('Behaviour', BEHAVIOURS.map(([v, t]) => [v, t] as [Behaviour, string]), () => bh, (v) => { bh = v; amt = v === 'wobble' ? 10 : v === 'pulse' ? 0.1 : v === 'orbit' ? 0.5 : v === 'drift' ? 4 : 1; refreshValues(); }, BEHAVIOURS.map(([, t, h]) => `${t}: ${h}`).join('\n')),
        bhAmt, bhCyc,
        el('div', { class: 'keys two' }, keyBtn('Add the behaviour', 'Write the keys on this channel', () => {
          act(`Behaviour: ${BEHAVIOURS.find((b) => b[0] === bh)![1]}`);
          c.keys = applyBehaviour(c.keys, bh, amt, cyc); keyNo = -1; markEdited(); changed(true);
        }))));
      // 7. the sliders: the ones this effect uses first, then everything in a fold
      const used = usedProps(fx);
      const order = PROP_ORDER.filter((p) => used.has(p));
      kids.push(box('In this effect', ...(order.length
        ? [el('div', { class: 'hint' }, 'Only the controls this effect changes. Everything else is under All controls.'), ...order.map((p) => propControl(p))]
        : [el('div', { class: 'hint' }, 'This effect leaves the picture as it is. Open All controls to start a move, or drag the picture on the monitor.')])));
      const det = el('details', { class: 'dve-all', open: allOpen }) as HTMLDetailsElement;
      det.ontoggle = () => { allOpen = det.open; persist(); };
      det.append(el('summary', {}, 'All controls'), ...GROUPS.map(([title, props]) => el('div', { class: 'dve-group' }, el('div', { class: 'dve-group-t' }, title), ...props.map((p) => propControl(p)),
        ...(title.startsWith('Warp') ? [choice('Shape', ([['none', 'Flat'], ['pageturn', 'Page turn'], ['pageroll', 'Page roll (blind)'], ['sphere', 'Ball'], ['circle', 'Ring (circle)'], ['barrel', 'Barrel / curved wall'], ['ripple', 'Ripple'], ['burst', 'Burst'], ['split', 'Split'], ['tear', 'Tear']] as [WarpShape, string][]),
          () => c.warp, (v) => { act('Warp shape'); c.warp = v; markEdited(); changed(true); }, 'The warp option the picture is bent with.', 'D.warps'),
          el('div', { class: 'keys two' }, toggle('Two-sided', () => !!c.twoSided, (v) => { act('Two-sided'); c.twoSided = v; c.back = c.back ?? (c.src === 'A' ? 'B' : 'A'); markEdited(); changed(true); }, 'Show the other picture on the back when it turns over.'))] : []))));
      kids.push(box('All controls', det));
    }
    // wipes
    if (fx.wipe) {
      const w = fx.wipe;
      const moving = !!w.path?.length;
      const wipeKeyHere = () => {
        const t = tNow(), half = 0.5 / Math.max(1, frames() - 1), now = wipeAt(w, t);
        w.path = w.path ?? [];
        let kk = w.path.find((q) => Math.abs(q.t - t) <= half);
        if (!kk) { kk = { t, x: now.x, y: now.y, angle: now.angle, aspect: now.aspect }; w.path.push(kk); w.path.sort((a, b) => a.t - b.t); }
        return kk;
      };
      const wnum = (label: string, key: 'soft' | 'border' | 'x' | 'y' | 'aspect' | 'replicate' | 'angle' | 'wave', min: number, max: number, step: number, help: string, unit = '', scale = 1) => {
        const pathed = key === 'x' || key === 'y' || key === 'angle' || key === 'aspect';
        return slider({ label, min, max, step, unit, scale, help: help + (pathed ? '\nWith "Moves during the wipe" on, this sets the key at the playhead.' : ''), id: pathed && moving ? 'D.wipe_path' : 'D.wipe_modifiers',
          get: () => (pathed && w.path?.length ? wipeAt(w, tNow())[key] as number : w[key] as number),
          put: (v) => { act(`Wipe ${label.toLowerCase()}`); if (pathed && w.path?.length) (wipeKeyHere()[key as 'x'] as number) = v; else (w[key] as number) = v; markEdited(); changed(); } });
      };
      const pat = choice('Pattern', [...WIPES.map((p) => [String(p.code), `${p.code}: ${p.name}`] as [string, string]),
        ...LUMAS.map((l) => [`luma:${l.id}`, `MODERN luma: ${l.name}`] as [string, string]), ...(w.lumaPic ? [['own', 'MODERN luma: your own picture'] as [string, string]] : [])],
        () => (w.lumaPic ? 'own' : w.luma ? `luma:${w.luma}` : String(w.code)),
        (v) => { act('Wipe pattern'); if (v === 'own') return; delete w.lumaPic; if (v.startsWith('luma:')) w.luma = v.slice(5); else { delete w.luma; w.code = Number(v); } markEdited(); changed(true); },
        'The wipe pattern, by its SMPTE number. The MODERN luma ones (after the numbers) are one grey picture: dark parts go over first.', 'D.wipes');
      const bc = el('input', { type: 'color', value: hex(w.borderRGB), title: 'Border colour' }) as HTMLInputElement;
      bc.onchange = () => { act('Wipe border colour'); w.borderRGB = unhex(bc.value); markEdited(); changed(); };
      kids.push(box('Wipe', pat,
        el('div', { class: 'keys col3' },
          keyBtn('Open a luma…', 'MODERN: use any grey picture as the wipe (a luma pack you downloaded, a Photoshop gradient). Dark parts go over to B first, light parts last.', () => openLuma()),
          keyBtn('Draw your own…', 'MODERN: paint your own wipe in grey: dark goes first, light last. Starts from the wipe you have now.', () => drawLuma()),
          keyBtn('One-picture wipe…', 'Save this wipe as ONE grey picture (PNG) for Unity\'s Luma Wipe shader, Premiere\'s Gradient Wipe, Resolve, Shotcut or OBS. Black goes first, white last.', () => exportLuma())),
        wnum('Soft edge', 'soft', 0, 0.5, 0.01, 'Softens the wipe\'s edge.'),
        wnum('Border', 'border', 0, 0.25, 0.005, 'A coloured band on the edge.'),
        el('label', { class: 'f' }, 'Border colour', bc),
        wnum('Centre across', 'x', -4, 4, 0.05, 'Moves the pattern\'s centre (the positioner). You can also drag the cross on the monitor.', 'units'),
        wnum('Centre up/down', 'y', -3, 3, 0.05, 'Moves the pattern\'s centre.', 'units'),
        wnum('Aspect', 'aspect', 0.2, 4, 0.05, 'Stretches the shapes (circle into oval).'),
        wnum('Replicate', 'replicate', 1, 8, 1, 'Repeats the pattern across the screen.'),
        wnum('Rotary angle', 'angle', -180, 180, 1, 'Turns the pattern.', '°', 360),
        wnum('Wavy edge', 'wave', 0, 0.1, 0.005, 'Modulates the edge with a sine wave.'),
        el('div', { class: 'keys two' },
          toggle('Reverse', () => w.reverse, (v) => { act('Wipe reverse'); w.reverse = v; markEdited(); changed(); }, 'Run the pattern the other way (an opening circle becomes a closing one).'),
          toggle('Moves during the wipe', () => moving, (v) => {
            act('Wipe path');
            if (v) { const t = tNow(); w.path = [{ t: 0, x: w.x, y: w.y, angle: w.angle, aspect: w.aspect }, { t: 1, x: w.x, y: w.y, angle: w.angle, aspect: w.aspect }]; if (t > 0 && t < 1) w.path.splice(1, 0, { t, x: w.x, y: w.y, angle: w.angle, aspect: w.aspect }); }
            else delete w.path;
            markEdited(); changed(true);
          }, 'Keyframe the positioner, as an operator moved the joystick during the wipe: an iris that follows something, a box that travels while it opens. Move the playhead, then drag the cross on the monitor or use the sliders.' + source('D.wipe_path'))),
        ...(moving ? [el('div', { class: 'hint' }, `${w.path!.length} positioner keys: ${w.path!.map((q) => `fr ${Math.round(q.t * (frames() - 1)) + 1}`).join(', ')}.`),
          el('div', { class: 'keys two' }, keyBtn('Add key here', 'A positioner key at the playhead', () => { act('Wipe key'); wipeKeyHere(); markEdited(); changed(true); }),
            keyBtn('Delete key here', 'Remove the positioner key at the playhead', () => { const t = tNow(), half = 0.5 / Math.max(1, frames() - 1); const i = w.path!.findIndex((q) => Math.abs(q.t - t) <= half); if (i >= 0 && w.path!.length > 1) { act('Delete wipe key'); w.path!.splice(i, 1); markEdited(); changed(true); } }, 'key dark'))] : [])));
    }
    if (fx.mix) {
      kids.push(box('Mix', choice('Kind', [['dissolve', 'Mix (dissolve)'], ['nam', 'Non-additive mix'], ['dip', 'Dip through a colour'], ['cut', 'Cut']], () => fx.mix!, (v) => { act('Mix kind'); fx.mix = v; markEdited(); changed(true); }, 'How the mixer goes from A to B.'),
        ...(fx.mix === 'dip' ? [(() => { const c = el('input', { type: 'color', value: hex(fx.dip ?? [0, 0, 0]) }) as HTMLInputElement; c.onchange = () => { act('Dip colour'); fx.dip = unhex(c.value); markEdited(); changed(); }; return el('label', { class: 'f' }, 'Dip colour', c); })()] : [])));
    }
    if (fx.glx) kids.push(modernBox(fx.glx));
    if (!fx.wipe && !fx.mix && !fx.glx) {
      kids.push(box('Background', choice('Behind the pictures', [['A', 'Picture A'], ['B', 'Picture B'], ['none', 'Nothing (see-through)'], ['black', 'Black'], ['matte', 'A colour']], () => fx.bg, (v) => { act('Background'); fx.bg = v; markEdited(); changed(true); },
        'What shows where no channel covers the screen. See-through exports the key as alpha (for Unity).'),
        ...(fx.bg === 'matte' ? [(() => { const c = el('input', { type: 'color', value: hex(fx.matte ?? [0, 0, 0]) }) as HTMLInputElement; c.onchange = () => { act('Background colour'); fx.matte = unhex(c.value); markEdited(); changed(); }; return el('label', { class: 'f' }, 'Colour', c); })()] : []),
        choice('DVE reads', [['frame', 'Whole frames (graphics)'], ['field', 'One field (moving video)']], () => fx.sourceMode ?? 'frame', (v) => { act('DVE reads'); fx.sourceMode = v; markEdited(); changed(); },
          'How the machine read its input: whole frames suit graphics; one field (the other made from the two nearest lines) avoids combing on moving video.', 'D.interlace')));
    }
    // export
    const nameIn = el('input', { type: 'text', value: safeName(fx.name), title: 'The file name for exports' }) as HTMLInputElement;
    kids.push(box('Export',
      el('label', { class: 'f' }, 'Name', nameIn),
      choice('Size', [['1536', '1536 x 1152 (game screens, 4:3)'], ['720', '720 x 576 (the PAL grid, non-square)']], () => outSize, (v) => { outSize = v; persist(); }, 'The export contract\'s size for Unity is 1536 x 1152 (every line twice).'),
      el('div', { class: 'keys two' },
        keyBtn('PNG sequence (.zip)', 'Every frame as a PNG with the key as alpha, and a .json saying the frame rate, for Unity', () => exportSeq(nameIn.value), 'key red'),
        keyBtn('This frame (PNG)', 'Save the frame on the monitor', () => exportStill(nameIn.value)),
        keyBtn('Video…', 'MP4 (or MOV ProRes 4444 with alpha) through FFmpeg: desktop app only', () => exportVideo(nameIn.value)),
        keyBtn('Add frames to EDIT', 'Render it with these pictures and put the frames in the EDIT tab\'s bin and timeline as a graphic', () => sendToEdit(nameIn.value))),
      el('div', { class: 'keys two' },
        keyBtn('OBS stinger…', 'A stinger for OBS (desktop app): WebM with see-through, 1920 x 1080 (the 4:3 picture in the middle) plus a note of the transition point. Use picture B = Nothing for a logo or graphic that flies over the cut.', () => exportStinger(nameIn.value, false)),
        keyBtn('OBS track matte…', 'A track matte stinger for OBS (desktop app): the effect\'s overlay on the left, the matte on the right (white = the new scene). Best for wipes and luma wipes.', () => exportStinger(nameIn.value, true)),
        keyBtn('Batch export…', 'Export every effect the library list shows now (or your favourites) in one go: a PNG sequence each, or a one-picture wipe each.', () => batchDialog())),
      el('div', { class: 'keys two' },
        keyBtn('Use on EDIT clip', 'Put this effect on the clip selected in the EDIT tab: a transition becomes a PICTURE B clip\'s way in, a move becomes what the clip does. The EDIT tab renders it with its own pictures. Library effects and My effects (changed one? Save to My effects first).', () => useInEdit('in')),
        keyBtn('…as its way out', 'Put this transition on the selected PICTURE B clip\'s way out', () => useInEdit('out'))),
      el('div', { class: 'hint' }, 'For Unity: put the PNGs in Assets/_Game/UI/Sprites/Screens/<Name>/ (Sprite, no compression, no mip maps) and play them at the .json\'s frame rate. With "Fields (25i)" on, each PNG has two moments woven in, like tape.'),
      el('div', { class: 'keys two' },
        keyBtn('Save to My effects', 'Keep this effect (with your changes) in the library under My effects', () => saveMine(nameIn.value)),
        keyBtn('Save effect file…', 'Save the effect as a .dve.json file to share or keep', () => saveEffectFile(nameIn.value)),
        keyBtn('Open effect file…', 'Open a .dve.json effect', () => openEffectFile()),
        keyBtn('Back to the original', 'Undo all changes to this effect', () => pick(base), 'key dark'),
        ...(mine.some((m) => m.id === base.id) ? [keyBtn('Remove from My effects', 'Take this one out of My effects', () => { mine = mine.filter((m) => m.id !== base.id); storeMine(); pick(LIBRARY[0]); }, 'key dark')] : []))));
    con.replaceChildren(...kids);
    shownUsed = usedKey();
    // keep your place: the controls' scroll and the library list's scroll (MolkeFKIC, 3 Dec)
    con.scrollTop = conScroll; list.scrollTop = listScroll;
    requestAnimationFrame(() => { con.scrollTop = conScroll; list.scrollTop = listScroll; });
    refreshValues();
  }

  // ---------- stage 4 (3 Dec 2026): luma wipes, one-picture wipes, OBS stingers, batch export ----------
  /** make the effect a wipe (keeping its name and length) so a luma can go on it */
  function asWipe() {
    if (!fx.wipe) { fx = { ...fx, kind: 'transition', bg: 'A', channels: [], wipe: { ...WIPE_DEFAULT } }; delete fx.mix; delete fx.glx; }
    return fx.wipe!;
  }
  const LUMA_W = 320, LUMA_H = 240;
  function useLuma(grey: Uint8Array, label: string) {
    act(label); const w = asWipe(); w.lumaPic = packLuma(LUMA_W, LUMA_H, grey); delete w.luma; markEdited(); changed(true);
    status('YOUR LUMA IS ON THE WIPE. SAVE TO MY EFFECTS TO KEEP IT (IT TRAVELS INSIDE THE EFFECT).');
  }
  function openLuma() {
    const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/*';
    inp.onchange = async () => {
      const f = inp.files?.[0]; if (!f) return;
      try {
        const bmp = await createImageBitmap(f);
        const c = document.createElement('canvas'); c.width = LUMA_W; c.height = LUMA_H;
        const g = c.getContext('2d')!; g.imageSmoothingQuality = 'high'; g.drawImage(bmp, 0, 0, LUMA_W, LUMA_H);
        const d = g.getImageData(0, 0, LUMA_W, LUMA_H).data, grey = new Uint8Array(LUMA_W * LUMA_H);
        for (let i = 0; i < grey.length; i++) grey[i] = Math.round(0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2]);
        useLuma(grey, 'Open a luma');
      } catch (e) { status(`COULD NOT OPEN IT: ${(e as Error).message}`, true); }
    };
    inp.click();
  }
  /** Draw your own wipe in grey (MODERN EXTRA): dark goes over first, light last. Starts from the wipe you have. */
  function drawLuma() {
    const grey = new Float32Array(LUMA_W * LUMA_H);
    if (fx.wipe) grey.set(switchTimes(fx.wipe, LUMA_W, LUMA_H)); else grey.fill(0.5);
    const cv = el('canvas', { width: LUMA_W, height: LUMA_H, class: 'dve-luma-canvas' }) as HTMLCanvasElement;
    const g = cv.getContext('2d')!;
    const paint = () => { const im = g.createImageData(LUMA_W, LUMA_H); for (let i = 0; i < grey.length; i++) { const v = Math.round(Math.max(0, Math.min(1, grey[i])) * 255); im.data[i * 4] = im.data[i * 4 + 1] = im.data[i * 4 + 2] = v; im.data[i * 4 + 3] = 255; } g.putImageData(im, 0, 0); };
    let size = 24, shade = 0, soft = 0.6;
    const num = (label: string, min: number, max: number, step: number, get: () => number, put: (v: number) => void, help: string) => {
      const r = el('input', { type: 'range', min, max, step, value: get() }) as HTMLInputElement; r.oninput = () => put(Number(r.value));
      return el('label', { class: 'f', title: help }, label, r);
    };
    const fill = (f: (x: number, y: number) => number) => { for (let y = 0; y < LUMA_H; y++) for (let x = 0; x < LUMA_W; x++) grey[y * LUMA_W + x] = f((x + 0.5) / LUMA_W, (y + 0.5) / LUMA_H); paint(); };
    const blur = () => { const tmp = new Float32Array(grey.length); for (let pass = 0; pass < 3; pass++) { for (let y = 0; y < LUMA_H; y++) for (let x = 0; x < LUMA_W; x++) { let s = 0, n = 0; for (let k = -3; k <= 3; k++) { const xx = x + k; if (xx >= 0 && xx < LUMA_W) { s += grey[y * LUMA_W + xx]; n++; } } tmp[y * LUMA_W + x] = s / n; } for (let y = 0; y < LUMA_H; y++) for (let x = 0; x < LUMA_W; x++) { let s = 0, n = 0; for (let k = -3; k <= 3; k++) { const yy = y + k; if (yy >= 0 && yy < LUMA_H) { s += tmp[yy * LUMA_W + x]; n++; } } grey[y * LUMA_W + x] = s / n; } } paint(); };
    let down = false;
    const dab = (e: PointerEvent) => {
      const r = cv.getBoundingClientRect(), cx = ((e.clientX - r.left) / r.width) * LUMA_W, cy = ((e.clientY - r.top) / r.height) * LUMA_H;
      const rad = size, p = e.pressure > 0 && e.pointerType === 'pen' ? e.pressure : 1;
      for (let y = Math.max(0, Math.floor(cy - rad)); y < Math.min(LUMA_H, Math.ceil(cy + rad)); y++) for (let x = Math.max(0, Math.floor(cx - rad)); x < Math.min(LUMA_W, Math.ceil(cx + rad)); x++) {
        const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy) / rad; if (d >= 1) continue;
        const a = (d < 1 - soft ? 1 : (1 - d) / Math.max(1e-3, soft)) * 0.35 * p, i = y * LUMA_W + x;
        grey[i] += (shade - grey[i]) * a;
      }
      paint();
    };
    cv.onpointerdown = (e) => { down = true; cv.setPointerCapture(e.pointerId); dab(e); };
    cv.onpointermove = (e) => { if (down) dab(e); };
    cv.onpointerup = () => { down = false; };
    const close = () => back.remove();
    const back = el('div', { class: 'ui-dlg-back' },
      el('div', { class: 'ui-dlg wide' },
        el('div', { class: 'ui-dlg-title' }, 'Draw your own wipe (MODERN EXTRA)'),
        el('div', { class: 'hint' }, 'Paint in grey: BLACK goes over to picture B first, WHITE last, greys in between. It starts from the wipe you have now. A pen tablet\'s pressure works.'),
        el('div', { class: 'dve-luma-row' }, cv,
          el('div', { class: 'dve-luma-tools' },
            num('Brush size', 3, 80, 1, () => size, (v) => (size = v), 'How big the brush is'),
            num('Shade (dark = first)', 0, 1, 0.01, () => shade, (v) => (shade = v), 'The grey the brush paints: 0 = black (goes first), 1 = white (goes last)'),
            num('Soft brush', 0, 1, 0.05, () => soft, (v) => (soft = v), 'How soft the brush edge is'),
            el('div', { class: 'keys two' },
              el('button', { class: 'key', title: 'Black on the left to white on the right', onclick: () => fill((x) => x) }, 'Left → right'),
              el('button', { class: 'key', title: 'Black at the top to white at the bottom', onclick: () => fill((_, y) => y) }, 'Top → bottom'),
              el('button', { class: 'key', title: 'Black in the middle to white at the corners', onclick: () => fill((x, y) => Math.min(1, Math.hypot((x - 0.5) * 4 / 3, y - 0.5) / 0.834)) }, 'Middle out'),
              el('button', { class: 'key', title: 'One flat grey (everything at once: a dissolve)', onclick: () => fill(() => 0.5) }, 'Clear'),
              el('button', { class: 'key', title: 'Soften everything', onclick: blur }, 'Smooth'),
              el('button', { class: 'key', title: 'Swap dark and light: the order runs backwards', onclick: () => { for (let i = 0; i < grey.length; i++) grey[i] = 1 - grey[i]; paint(); } }, 'Invert')),
            el('div', { class: 'keys two' },
              el('button', { class: 'key red', onclick: () => { const b = new Uint8Array(grey.length); for (let i = 0; i < b.length; i++) b[i] = Math.round(Math.max(0, Math.min(1, grey[i])) * 255); useLuma(b, 'Draw your own luma'); close(); } }, 'Use it'),
              el('button', { class: 'key dark', onclick: close }, 'Cancel'))))));
    document.body.append(back);
    paint();
  }
  async function lumaPng(w0: NonNullable<DvePreset['wipe']>, wide: boolean) {
    const [w, h] = wide ? [1920, 1080] : outWH();
    return pngBytes(lumaRgba(switchTimes(w0, w, h, wide), w, h), w, h);
  }
  async function exportLuma() {
    if (!fx.wipe) { status('A ONE-PICTURE WIPE NEEDS A WIPE OR A LUMA WIPE (MOVES AND MODERN TRANSITIONS CAN\'T BE ONE PICTURE: USE THE PNG SEQUENCE)', true); return; }
    const shape = await askChoice('One-picture wipe', 'Black switches first, white last. Pick the shape of the picture:', [['43', `4:3 (${outWH().join(' x ')}): The game's screens`], ['169', '16:9 (1920 x 1080): YouTube, OBS, Premiere']]);
    if (!shape) return;
    status('WORKING OUT THE WIPE…');
    const data = await lumaPng(fx.wipe, shape === '169');
    const where = await saveOut(new Blob([data as BlobPart], { type: 'image/png' }), `${safeName(fx.name)}_luma${shape === '169' ? '_16x9' : ''}.png`, { name: 'PNG picture', extensions: ['png'] });
    status(where ? `SAVED ${where}` : 'NOT SAVED');
  }
  /** grey or see-through flat pictures, for the matte and overlay passes of a track matte stinger */
  function flat(v: number, alpha: number): KeyPlanes {
    const n = 720 * 576, f = (x: number) => new Float32Array(n).fill(x);
    return { w: 720, h: 576, r: f(v), g: f(v), b: f(v), a: f(alpha) };
  }
  /** the 4:3 frame into a 1920 x 1080 one (see-through sides; the matte's sides carry on its edge columns) */
  function pillar(src: Uint8ClampedArray, matte: boolean): Uint8ClampedArray {
    const o = new Uint8ClampedArray(1920 * 1080 * 4), x0 = 240;
    for (let y = 0; y < 1080; y++) {
      o.set(src.subarray(y * 1440 * 4, (y + 1) * 1440 * 4), (y * 1920 + x0) * 4);
      if (matte) for (let x = 0; x < 1920; x++) { if (x >= x0 && x < x0 + 1440) continue; const s = (y * 1440 + (x < x0 ? 0 : 1439)) * 4, d = (y * 1920 + x) * 4; o[d] = src[s]; o[d + 1] = src[s + 1]; o[d + 2] = src[s + 2]; o[d + 3] = 255; }
    }
    return o;
  }
  async function exportStinger(name: string, matteMode: boolean) {
    if (!bridge) { status('OBS STINGERS NEED THE DESKTOP APP (FFMPEG). THE PNG SEQUENCE WORKS IN THE BROWSER.', true); return; }
    if (exporting) return; exporting = true; setPlaying(false);
    try {
      const info = await bridge.mediaInfo();
      if (!info.ok) throw new Error(info.error || 'FFmpeg missing');
      const vp9 = (info.encoders ?? []).some((e: string) => /libvpx-vp9/.test(e));
      const ext = vp9 ? 'webm' : 'mov';
      const file = await exportPath(`${safeName(name)}${matteMode ? '_matte' : ''}_stinger.${ext}`, { name: vp9 ? 'WebM with see-through (VP9)' : 'MOV with see-through (ProRes 4444)', extensions: [ext] }, matteMode ? 'Save the track matte stinger' : 'Save the stinger');
      if (!file) { exporting = false; return; }
      const W2 = matteMode ? 3840 : 1920, n = frames();
      const args = vp9 ? ['-c:v', 'libvpx-vp9', '-pix_fmt', 'yuva420p', '-b:v', '0', '-crf', '24', '-row-mt', '1', '-auto-alt-ref', '0', '-r', '25']
        : ['-c:v', 'prores_ks', '-profile:v', '4', '-pix_fmt', 'yuva444p10le', '-vendor', 'apl0', '-r', '25'];
      // the track matte needs two passes with plain pictures: the overlay (both pictures see-through, so only borders,
      // shadows and colours of the effect itself are left) and the matte (A black, B white: white = the new scene)
      const overlays: Uint8ClampedArray[] = [], mattes: Uint8ClampedArray[] = [];
      if (matteMode) {
        send({ type: 'pics', a: flat(0, 0), b: flat(0, 0) });
        for (let f = 0; f < n; f++) { status(`STINGER: OVERLAY ${f + 1} OF ${n}`); overlays.push(pillar(await renderOne(f, 1440, 1080), false)); }
        send({ type: 'pics', a: flat(0, 1), b: flat(1, 1) });
        for (let f = 0; f < n; f++) { status(`STINGER: MATTE ${f + 1} OF ${n}`); mattes.push(pillar(await renderOne(f, 1440, 1080), true)); }
        sendPictures();
      }
      const id = await bridge.encodeOpen({ file, width: W2, height: 1080, fps: 25, pixFmt: 'rgba', outArgs: args });
      for (let f = 0; f < n; f++) {
        status(`STINGER: FRAME ${f + 1} OF ${n}`);
        let px: Uint8ClampedArray;
        if (matteMode) {
          px = new Uint8ClampedArray(3840 * 1080 * 4);
          for (let y = 0; y < 1080; y++) { px.set(overlays[f].subarray(y * 1920 * 4, (y + 1) * 1920 * 4), y * 3840 * 4); px.set(mattes[f].subarray(y * 1920 * 4, (y + 1) * 1920 * 4), (y * 3840 + 1920) * 4); }
        } else px = pillar(await renderOne(f, 1440, 1080), false);
        await bridge.encodeWrite(id, new Uint8Array(px.buffer));
      }
      const r = await bridge.encodeFinish(id);
      const ms = Math.round((Math.floor(n / 2) / 25) * 1000);
      const note = matteMode
        ? `OBS track matte stinger made by MolkeFKIC Studio's DVE tab.\n\nIn OBS: Scene Transitions > + > Stinger. Video File: this file. Tick "Use a Track Matte". Matte Layout: "Same file (side-by-side)". Transition point is not used with a track matte (the matte decides the change).\nLength ${n} frames at 25 a second (${(n / 25).toFixed(2)} s). Left half = what is laid over the change, right half = the matte (white = the new scene).\n`
        : `OBS stinger made by MolkeFKIC Studio's DVE tab.\n\nIn OBS: Scene Transitions > + > Stinger. Video File: this file. Transition Point Type: Time (milliseconds). Transition Point: ${ms}.\nLength ${n} frames at 25 a second (${(n / 25).toFixed(2)} s). The 4:3 picture sits in the middle of 1920 x 1080; the sides are see-through.\n`;
      await bridge.writeFile(file.replace(/\.[^.]+$/, '') + '_OBS.txt', new TextEncoder().encode(note));
      status(r.ok ? `SAVED ${file}${matteMode ? '' : ` (TRANSITION POINT ${ms} MS, SEE THE _OBS.TXT)`}` : `FFMPEG: ${r.error}`, !r.ok);
    } catch (e) { status(`ERROR: ${(e as Error).message}`, true); sendPictures(); }
    exporting = false; hold = true; pump();
  }
  async function batchDialog() {
    if (exporting) return;
    const shown = itemsNow(), favList = all().filter((p) => favs.has(p.id));
    const which = await askChoice('Batch export', 'Which effects?', [['shown', `The ones the library list shows now (${shown.length})`], ['favs', `Your favourites (${favList.length})`]]);
    if (!which) return;
    const set = which === 'favs' ? favList : shown;
    if (!set.length) { status('NOTHING TO EXPORT', true); return; }
    const what = await askChoice('Batch export', `${set.length} effects, each with the pictures, size and Fields setting you have now.`, [['seq', 'A PNG sequence each'], ['luma', `A one-picture wipe each (the ${set.filter((p) => p.wipe).length} wipes only, 4:3)`], ['luma169', 'A one-picture wipe each (wipes only, 16:9)']]);
    if (!what) return;
    if (what === 'seq' && set.length > 40 && !bridge) { status('MORE THAN 40 SEQUENCES IS TOO BIG FOR ONE ZIP IN THE BROWSER: NARROW THE LIST (FAMILY, JOB OR FIND) OR USE THE DESKTOP APP', true); return; }
    exporting = true; setPlaying(false);
    try {
      const folder = bridge ? await exportFolder(`DVE_batch_${set.length}`) : null;
      if (bridge && !folder) { exporting = false; return; }
      const [w, h] = outWH(), files: { name: string; data: Uint8Array }[] = [];
      const put = async (dir: string, nm: string, data: Uint8Array) => { if (folder) await bridge!.writeFile(`${folder}/${dir}_${nm}`, data); else files.push({ name: `${dir}/${nm}`, data }); };
      let k = 0;
      for (const p of set) {
        k++;
        const dir = safeName(p.name);
        if (what === 'seq') {
          const n = Math.max(2, Math.round(p.fields / 2));
          for (let f = 0; f < n; f++) { status(`BATCH ${k} OF ${set.length}: ${p.name.toUpperCase()}, FRAME ${f + 1} OF ${n}`); await put(dir, `${String(f).padStart(4, '0')}.png`, await pngBytes(await renderOne(f, w, h, p, n), w, h)); }
          await put(dir, 'info.json', new TextEncoder().encode(JSON.stringify({ fps: 25, frames: n, interlaced, machine: 'dve', effect: p.name, kind: p.kind, width: w, height: h, keyed: true, modern: !!(p.glx || /^Modern/.test(p.category)) }, null, 1)));
        } else if (p.wipe) {
          status(`BATCH ${k} OF ${set.length}: ${p.name.toUpperCase()}`);
          await put(dir, `luma${what === 'luma169' ? '_16x9' : ''}.png`, await lumaPng(p.wipe, what === 'luma169'));
        }
      }
      if (folder) status(`BATCH SAVED TO ${folder}`);
      else { const where = await saveOut(zip(files), `DVE_batch_${set.length}.zip`, { name: 'Zip', extensions: ['zip'] }); status(where ? `SAVED ${files.length} FILES TO ${where}` : 'NOT SAVED'); }
    } catch (e) { status(`ERROR: ${(e as Error).message}`, true); }
    exporting = false; hold = true; pump();
  }

  // ---------- my effects and effect files ----------
  function safeName(s: string) { return s.replace(/[^A-Za-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 60) || 'DVE'; }
  function storeMine() { try { localStorage.setItem(MINE, JSON.stringify(mine)); } catch { /* */ } }
  function saveMine(name: string) {
    const p: DvePreset = { ...clone(fx), id: `my-${Date.now()}`, name: name.replace(/_/g, ' ') || fx.name, category: 'My effects', about: `Made from "${base.name}".` };
    mine.push(p); storeMine(); base = p; fx = clone(p); edited = false; category = 'My effects'; fillCats(); fillList(); refreshConsole(); status(`SAVED TO MY EFFECTS: ${p.name.toUpperCase()}`);
  }
  async function saveEffectFile(name: string) {
    const data = new Blob([JSON.stringify({ schema: 'molkefkic-dve-effect', version: 1, effect: fx }, null, 1)], { type: 'application/json' });
    const where = await saveOut(data, `${safeName(name)}.dve.json`, { name: 'DVE effect', extensions: ['json'] });
    if (where) status(`SAVED ${where}`);
  }
  function openEffectFile() {
    const inp = document.createElement('input'); inp.type = 'file'; inp.accept = '.json,application/json';
    inp.onchange = async () => {
      const f = inp.files?.[0]; if (!f) return;
      try {
        const j = JSON.parse(await f.text()), e = (j.effect ?? j) as DvePreset;
        if (!e || !Array.isArray(e.channels) || typeof e.fields !== 'number') throw new Error('not a DVE effect file');
        for (const c of e.channels) for (const k of c.keys) for (const key of Object.keys(k.s)) if (!STATE_KEYS.includes(key as keyof ChannelState)) delete (k.s as Record<string, unknown>)[key];
        if (e.wipe) e.wipe = { ...WIPE_DEFAULT, ...e.wipe };
        e.id = `file-${Date.now()}`; e.category = 'My effects';
        mine.push(e); storeMine(); pick(e);
      } catch (err) { status(`COULD NOT OPEN IT: ${(err as Error).message}`, true); }
    };
    inp.click();
  }

  // ---------- export ----------
  const outWH = () => (outSize === '720' ? [720, 576] : [1536, 1152]);
  function renderOne(f: number, w: number, h: number, preset: DvePreset = fx, nFrames = frames()): Promise<Uint8ClampedArray> {
    return new Promise((res) => {
      const go = () => { exportCb = (m) => res(m.rgba); busy = true; send({ type: 'frame', job: -1, preset, frame: f, frames: nFrames, interlaced, reverse, w, h }); };
      // wait for the preview frame in flight to come back first
      const wait = () => (busy ? setTimeout(wait, 20) : go());
      wait();
    });
  }
  async function pngBytes(rgba: Uint8ClampedArray, w: number, h: number) { return new Uint8Array(await (await pngBlob(new ImageData(new Uint8ClampedArray(rgba), w, h))).arrayBuffer()); }
  let exporting = false;
  async function renderAll(name: string): Promise<{ name: string; data: Uint8Array }[]> {
    const [w, h] = outWH(), n = frames(), files: { name: string; data: Uint8Array }[] = [];
    const base = safeName(name);
    for (let f = 0; f < n; f++) {
      status(`EXPORTING FRAME ${f + 1} OF ${n}`);
      files.push({ name: `${base}_${String(f).padStart(4, '0')}.png`, data: await pngBytes(await renderOne(f, w, h), w, h) });
    }
    const side = { fps: 25, frames: n, loopFrom: 0, interlaced, machine: 'dve', effect: fx.name, kind: fx.kind, width: w, height: h, keyed: true,
      note: interlaced ? 'Each frame holds two fields (even lines first, then odd lines half a frame later), like PAL tape.' : 'One moment per frame.' };
    files.push({ name: `${base}.json`, data: new TextEncoder().encode(JSON.stringify(side, null, 1)) });
    return files;
  }
  async function exportSeq(name: string) {
    if (exporting) return; exporting = true; setPlaying(false);
    try {
      const files = await renderAll(name);
      const where = await saveOut(zip(files), `${safeName(name)}.zip`, { name: 'PNG sequence (zip)', extensions: ['zip'] });
      status(where ? `SAVED ${files.length - 1} FRAMES TO ${where}` : 'NOT SAVED');
    } catch (e) { status(`ERROR: ${(e as Error).message}`, true); }
    exporting = false; hold = true; pump();
  }
  async function exportStill(name: string) {
    const [w, h] = outWH();
    const data = await pngBytes(await renderOne(frame, w, h), w, h);
    const where = await saveOut(new Blob([data as BlobPart], { type: 'image/png' }), `${safeName(name)}_${String(frame).padStart(4, '0')}.png`, { name: 'PNG picture', extensions: ['png'] });
    status(where ? `SAVED ${where}` : 'NOT SAVED'); pump();
  }
  async function exportVideo(name: string) {
    if (!bridge) { status('VIDEO NEEDS THE DESKTOP APP (THE BROWSER CAN SAVE THE PNG SEQUENCE).', true); return; }
    if (exporting) return; exporting = true; setPlaying(false);
    try {
      const info = await bridge.mediaInfo();
      if (!info.ok) throw new Error(info.error || 'FFmpeg missing');
      const file = await exportPath(`${safeName(name)}.mov`, [{ name: 'MOV with alpha (ProRes 4444)', extensions: ['mov'] }, { name: 'MP4 (H.264, no alpha)', extensions: ['mp4'] }], 'Save the video');
      if (!file) { exporting = false; return; }
      const mp4 = file.toLowerCase().endsWith('.mp4');
      const [w, h] = outWH();
      const args = mp4 ? ['-vf', 'format=yuv420p', ...h264(info.encoders).args, '-movflags', '+faststart', '-r', '25']
        : ['-c:v', 'prores_ks', '-profile:v', '4', '-pix_fmt', 'yuva444p10le', '-vendor', 'apl0', '-r', '25'];
      const id = await bridge.encodeOpen({ file, width: w, height: h, fps: 25, pixFmt: 'rgba', outArgs: args });
      for (let f = 0; f < frames(); f++) {
        status(`VIDEO: FRAME ${f + 1} OF ${frames()}`);
        await bridge.encodeWrite(id, new Uint8Array((await renderOne(f, w, h)).buffer));
      }
      const r = await bridge.encodeFinish(id);
      status(r.ok ? `SAVED ${file}` : `FFMPEG: ${r.error}`, !r.ok);
    } catch (e) { status(`ERROR: ${(e as Error).message}`, true); }
    exporting = false; hold = true; pump();
  }
  async function useInEdit(at: 'in' | 'out') {
    if (edited || !dvePreset(fx.id)) { status('USE ON EDIT CLIP TAKES A LIBRARY EFFECT OR ONE OF MY EFFECTS: PRESS SAVE TO MY EFFECTS FIRST, OR BACK TO THE ORIGINAL', true); hold = true; return; }
    if (at === 'out' && fx.kind !== 'transition') { status('ONLY A TRANSITION HAS A WAY OUT: USE ON EDIT CLIP FOR A MOVE', true); hold = true; return; }
    status(String(await useDveInEdit({ id: fx.id, at })).toUpperCase()); hold = true;
  }
  async function sendToEdit(name: string) {
    if (exporting) return; exporting = true; setPlaying(false);
    try {
      const files = await renderAll(name);
      const msg = await addToEdit({ kind: 'caption', name: safeName(name), files, frames: frames(), note: `DVE: ${fx.name}` });
      status(String(msg || 'ADDED TO THE EDIT').toUpperCase());
    } catch (e) { status(`ERROR: ${(e as Error).message}`, true); }
    exporting = false; hold = true; pump();
  }

  // ---------- start ----------
  sendPictures();
  refreshConsole();
  draw(); drawStrip();
  return {
    refresh() { draw(); drawStrip(); pump(); },
    /** for test scripts */
    test: { pick: (id: string) => { const p = find(id); if (p) pick(p); }, goto, stop: () => setPlaying(false), get cached() { return cache.size; }, get fx() { return fx; } },
  };
}
