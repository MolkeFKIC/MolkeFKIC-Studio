// TV Chain mode: the viewer (before/after wipe), the source and stage controls, saving, and the bars test.
// The engine itself runs in a worker (worker.ts); this file only drives it and draws what comes back.
import specJson from '../../docs/tv-chain-spec.json';
import { transferables } from './frames';
import { SpecTable, Spec } from './spec';
import { ChainSettings, Path, Framing, defaults, merge, SOURCE, Pickup, Stock, Machine, TapeFormat, Place, PLACE_IDENTITY, isIdentityPlace } from './settings';
import { frameRect } from './camera';
import { visible } from './display';
import { FORMATS } from './tape';
import { pictureGrade, snrSum } from './pal';
import { measure, average, report, deltaE, within, METRIC_ROWS, METRIC_IDS, MetricSet, DEFINITIONS } from './lookmetrics';
import { ERA, STOCKS, MACHINES, inEra, eraText, enforceEra, Window as EraWindow } from './era';
import { lampK } from './front';
import { Preset, loadPresets, storePresets, putPreset, presetSettings, toFile, fromFile, cleanName, sampleLooks } from './presets';
import type { ToWorker, FromWorker } from './worker';
import ChainWorker from './worker?worker&inline';
import { bridge, type Probe } from '../desktop/bridge';
import {
  Clip, videoClip, captureClip, rateChoices, RateMode, Motion, renderClip, Container, OutSize, OutMotion,
  SIZES, CONTAINERS, MOTIONS, h264, makeLut, stillToLinear, speedTest,
} from './media';
import { LUT_SIZES, lutChunks, toCube, toStrip, fromStrip } from './lut';
import { readLookFile, UnityLook } from './unitymodel';
import { noteRecent, registerOpener, Kind } from '../files';
import { saveOut, exportPath, exportFolder } from '../desktop/save';
import { createExtras } from './extras/panel';
import type { Planes } from './planes';
import { loadPerf, storePerf, currentPerf, getMachine, setMachine, PERF_EVENT, PERF_CLEAR_EVENT } from './perf';
import { addToEdit } from '../edit/inbox';
import type { EditHost } from '../edit/ui';
import { tabStatus } from '../log';

const SHIPPED = specJson as unknown as Spec;   // the research table: only ever read
// the table the app uses: the shipped one, or a copy with your edits while EXTRAS > Spec table's switch is on
let specData: Spec = SHIPPED;
let spec = new SpecTable(specData);
const STORE = 'fkic.chain';
const PLACE_STORE = 'fkic.chain.place'; // each picture's move / zoom, by file name and size
type Wipe = 'split' | 'before' | 'after';

interface Export { container: Container; size: OutSize; motion: OutMotion; sound: boolean; seq: 'png16' | 'exr' }
interface Saved { path: Path; studio: unknown; home: unknown; wipe: number; vertical: boolean; zoom: string; scopes: boolean; exp: Export; gpu: boolean }
const VIDEO_EXT = /\.(mp4|mov|m4v|mkv|avi|mts|m2ts|mxf|webm|mpg|mpeg|dv|wmv|tif|tiff)$/i;

export function startChain(root: HTMLElement) {
  // ---------- state ----------
  let saved: Partial<Saved> = {};
  try { saved = JSON.parse(localStorage.getItem(STORE) || '{}'); } catch { /* */ }
  const per: Record<Path, ChainSettings> = {
    studio: merge(defaults(spec, 'studio'), saved.studio),
    home: merge(defaults(spec, 'home'), saved.home),
  };
  let path: Path = saved.path === 'studio' ? 'studio' : 'home';
  let set = per[path];
  let wipePos = typeof saved.wipe === 'number' ? saved.wipe : 0.5;
  let vertical = saved.vertical !== false;
  let wipeMode: Wipe = 'split';
  let zoom = saved.zoom ?? 'fit';
  let before: ImageBitmap | null = null, after: ImageBitmap | null = null;
  // the Unity model: the game's own look on the same picture, shown on the wipe's left side instead of BEFORE
  let unityLook: UnityLook | null = null, unityLut: { n: number; table: Float32Array } | null = null, unityLutName = '';
  let unityOn = false, unityBmp: ImageBitmap | null = null, unityData: ImageData | null = null, unityJob = 0, unityText = '', unityKey = '';
  let beforeData: ImageData | null = null, afterData: ImageData | null = null;
  let lastLog: Record<string, unknown> | null = null;
  // moving the picture in the frame (a pre-step; the chain itself never changes). Remembered per picture.
  let place: Place = { ...PLACE_IDENTITY }, placeKey = '', moveMode = false, canPlace = true; // test signals enter after the camera: they can't move
  let fullW = 0, fullH = 0;      // the file's own size
  let preview: { dx: number; dy: number; s: number; ox: number; oy: number } | null = null; // canvas-space preview while dragging
  let placeStore: Record<string, Place> = {};
  try { placeStore = JSON.parse(localStorage.getItem(PLACE_STORE) || '{}'); } catch { /* */ }
  /** the settings a render uses: the look, plus this picture's move / zoom when it has one */
  const withPlace = (s: ChainSettings): ChainSettings => (isIdentityPlace(place) ? s : { ...s, place: { ...place } });
  let srcId = 0, loadedId = -1, srcName = '', srcInfo = '';
  let job = 0, busy = false, queued = false;
  // a moving source: a video (desktop app) or a capture folder
  let clip: Clip | null = null, clipFrame = 0, probe: Probe | null = null, videoPath = '';
  let rate: RateMode = 'native', motion: Motion = 'interlaced';
  let showScopes = saved.scopes === true;
  let presets: Preset[] = loadPresets(), presetPick = '', presetDraft = '';
  let eraNote = '', eraNoteJob = 0; // what Era lock changed, shown with the next render that started after it
  const exp: Export = Object.assign({ container: 'mp4', size: 'sq768', motion: '25i', sound: true, seq: 'png16' } as Export, saved.exp ?? {});
  let exporting = false, cancelFlag = false, rangeFrom = 0, rangeTo = 0;
  let encoders: string[] = [], ffmpegOk = false, ffmpegMsg = 'FFmpeg not checked yet';
  if (bridge) void bridge.mediaInfo().then((r) => { encoders = r.encoders; ffmpegOk = r.ok; ffmpegMsg = r.ok ? r.version : (r.error || 'FFmpeg missing'); refreshConsole(); });

  // how much of the computer the TV Chain may use (Performance box); changes speed only, never the pictures
  let perf = loadPerf(), speedBusy = false, speedCancel = false, speedText = '';
  let useGpu = perf.gpu; // stages H to L on the graphics card when there is one (shared with SETTINGS > Performance)
  const sendPerf = () => send({ type: 'perf', cacheMB: currentPerf().cacheMB });
  // SETTINGS > Performance (or this tab) changed them: pick them up at once
  window.addEventListener(PERF_EVENT, () => { perf = loadPerf(); if (useGpu !== perf.gpu) { useGpu = perf.gpu; requestRender(true); } sendPerf(); refreshConsole(); });
  window.addEventListener(PERF_CLEAR_EVENT, () => send({ type: 'perf', cacheMB: currentPerf().cacheMB, clear: true }));
  if (bridge?.systemInfo) bridge.systemInfo().then((m) => { setMachine(m); sendPerf(); refreshConsole(); }).catch(() => { /* a browser: thread count only */ });
  const persist = () => {
    try { localStorage.setItem(STORE, JSON.stringify({ path, studio: per.studio, home: per.home, wipe: wipePos, vertical, zoom, scopes: showScopes, exp })); } catch { /* */ }
  };

  // ---------- worker ----------
  const worker: Worker = new ChainWorker();
  const send = (m: ToWorker, t: Transferable[] = []) => worker.postMessage(m, t);
  send({ type: 'spec', spec: specData });
  sendPerf();
  worker.onmessage = async (e: MessageEvent<FromWorker>) => {
    const m = e.data;
    if (m.type === 'loaded') {
      if (m.id !== srcId) return;
      loadedId = m.id;
      const hint = m.hdr ? ` · brightest ${m.peak.toFixed(2)}, middle ${m.median.toFixed(3)}` : '';
      if (!fullW) { fullW = m.width; fullH = m.height; }
      srcInfo = `${fullW} x ${fullH}${fullW !== m.width ? ` (working at ${m.width} x ${m.height})` : ''}${m.hdr ? ' · HDR linear' : ''}${hint}`;
      info.textContent = `${srcName} · ${srcInfo}`;
      requestRender(true);
    } else if (m.type === 'progress') {
      if (m.job === job) status(`RENDERING · ${m.msg.toUpperCase()}`);
    } else if (m.type === 'done') {
      busy = false;
      if (m.job === job) {
        beforeData = m.before; afterData = m.after; lastLog = m.log as Record<string, unknown>; preview = null;
        // the old pictures are freed straight away (an ImageBitmap holds its pixels, often on the graphics card, until
        // it is closed; left to the garbage collector, hundreds of renders pile up first)
        const [nb, na] = await Promise.all([createImageBitmap(m.before), createImageBitmap(m.after)]);
        before?.close(); after?.close();
        [before, after] = [nb, na];
        draw();
        if (unityOn) requestUnity();
        if (m.wave && m.vector) {
          waveCv.getContext('2d')!.putImageData(new ImageData(m.wave.data, m.wave.width, m.wave.height), 0, 0);
          vecCv.getContext('2d')!.putImageData(new ImageData(m.vector.data, m.vector.width, m.vector.height), 0, 0);
        }
        status(`READY · ${(lastLog.seconds as number).toFixed(1)} S · ${set.path === 'home' ? 'HOME TV (OFF AIR)' : 'STUDIO MASTER'} · ${String(lastLog.ran ?? '').startsWith('graphics') ? 'GRAPHICS CARD' : 'PROCESSOR'}${eraNote && m.job > eraNoteJob ? ` · ${eraNote}` : ''}`);
        if (m.job > eraNoteJob) eraNote = '';
      }
      if (queued) { queued = false; requestRender(true); }
    } else if (m.type === 'bars') {
      showBars(m.result);
    } else if (m.type === 'unity') {
      if (m.job !== unityJob) return;
      unityData = m.image; const ub = await createImageBitmap(m.image); unityBmp?.close(); unityBmp = ub;
      unityText = `${m.stages.join(' · ')}${m.notes.length ? `\nLeft out: ${m.notes.join(' ')}` : ''}`;
      draw(); refreshConsole();
      status(`UNITY MODEL READY · ${m.seconds.toFixed(1)} S · LEFT = UNITY (${unityLook?.name.toUpperCase()}), RIGHT = TV CHAIN`);
    } else if (m.type === 'error') {
      if (m.job !== undefined && m.job === unityJob && m.job < 0) { unityOn = false; refreshConsole(); status(m.message, true); return; }
    if (m.job === undefined) { if (m.id === srcId) info.textContent = `${srcName} · could not be opened`; status(m.message, true); return; }
      busy = false;
      status(m.message, true);
      if (queued) { queued = false; requestRender(true); }
    }
  };
  worker.onerror = (e) => { busy = false; status('The TV Chain engine stopped: ' + e.message, true); };

  let timer = 0;
  function requestRender(now = false) {
    persist();
    if (!srcId || loadedId !== srcId) return; // the picture is still loading; it renders as soon as it arrives
    clearTimeout(timer);
    timer = window.setTimeout(() => {
      if (busy) { queued = true; return; }
      busy = true; job++;
      send({ type: 'render', job, id: srcId, settings: withPlace(set), scopes: showScopes, gpu: useGpu, x: extras.x(clip ? clipFrame : 0) });
    }, now ? 0 : 250);
  }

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
  const tip = (text: string, id?: string) => (id ? `${text}\n\n${spec.describe(id)}` : text);

  const canvas = el('canvas', { width: 768, height: 576, tabIndex: 0, 'aria-label': 'TV Chain picture: drag to move the before/after wipe' }) as HTMLCanvasElement;
  const g = canvas.getContext('2d')!;
  const stage = el('div', { class: 'chain-view' }, canvas);
  const monitor = el('div', { class: 'monitor chain-monitor' }, stage);
  const statusEl = el('div', { class: 'panel-display' }, 'OPEN A PICTURE, OR PICK COLOUR BARS OR THE TEST CARD');
  const status = (msg: string, warn = false) => tabStatus(statusEl, 'TV CHAIN', msg, warn);
  const wipeRange = el('input', { type: 'range', min: 0, max: 1000, value: Math.round(wipePos * 1000), class: 'wipe-range',
    title: 'Before / after wipe: BEFORE shows on the left of the line, AFTER on the right. Drag here or on the picture.' }) as HTMLInputElement;
  const modeKeys = (['before', 'split', 'after'] as Wipe[]).map((w) => el('button', { class: 'key dark', textContent: w === 'split' ? 'Wipe' : w,
    title: { before: 'Show only the picture before the TV chain (B)', split: 'Before on one side, after on the other (W)', after: 'Show only the picture after the TV chain (A)' }[w],
    onclick: () => setWipe(w) }) as HTMLButtonElement);
  const dirKey = el('button', { class: 'key dark', title: 'Wipe across or up and down (D)', onclick: () => { vertical = !vertical; dirKey.textContent = vertical ? 'Wipe ↔' : 'Wipe ↕'; persist(); draw(); } }, vertical ? 'Wipe ↔' : 'Wipe ↕');
  const zoomSel = el('select', { title: 'Picture size: fit the window, or exact pixels (scroll to look around)' },
    ...[['fit', 'Fit'], ['1', '100 %'], ['2', '200 %']].map(([v, t]) => el('option', { value: v, textContent: t, selected: v === zoom }))) as HTMLSelectElement;
  zoomSel.onchange = () => { zoom = zoomSel.value; applyZoom(); persist(); };
  const scopeKey = el('button', { class: 'key dark' + (showScopes ? ' on' : ''), title: 'Waveform monitor and vectorscope of the decoded signal (S)',
    onclick: () => { showScopes = !showScopes; scopeKey.classList.toggle('on', showScopes); scopes.hidden = !showScopes; persist(); if (showScopes) requestRender(true); } }, 'Scopes');
  const moveKey = el('button', { class: 'key dark', title: 'Move the picture (M): drag to slide it, mouse wheel to zoom about the pointer, arrows to nudge (Shift = bigger), + and - to zoom, 0 or double-click to reset. Alt + drag / Alt + wheel work any time. The TV chain itself is untouched: this only lines the picture up before it goes in, like a rostrum camera.',
    onclick: () => { moveMode = !moveMode; moveKey.classList.toggle('on', moveMode); monitor.classList.toggle('moving', moveMode); canvas.focus(); } }, 'Move ✥') as HTMLButtonElement;
  // full screen: the picture fills the whole display (Esc or F to come back); the wipe and Move still work
  const fullKey = el('button', { class: 'key dark', title: 'Full screen (F): the picture fills the whole display. Esc or F comes back. The wipe, Move and zoom still work.',
    onclick: () => { if (document.fullscreenElement) void document.exitFullscreen(); else monitor.requestFullscreen().then(() => canvas.focus()).catch(() => status('Full screen is not allowed here.', true)); } }, 'Full screen ⛶') as HTMLButtonElement;
  document.addEventListener('fullscreenchange', () => { fullKey.classList.toggle('on', document.fullscreenElement === monitor); });
  const wipeBar = el('div', { class: 'wipe-bar' }, el('span', { class: 'wipe-tag' }, 'BEFORE'), wipeRange, el('span', { class: 'wipe-tag' }, 'AFTER'),
    ...modeKeys, dirKey, moveKey, zoomSel, scopeKey, fullKey);
  const waveCv = el('canvas', { width: 351, height: 240, title: 'Waveform: luma across the picture. Lines at 0 %, 50 %, 100 % and 103 % (the white clip).' }) as HTMLCanvasElement;
  const vecCv = el('canvas', { width: 240, height: 240, title: 'Vectorscope: colour (U across, V up). Boxes: outer 100 % bars, inner 75 % bars.' }) as HTMLCanvasElement;
  const scopes = el('div', { class: 'scopes', hidden: !showScopes },
    el('figure', {}, waveCv, el('figcaption', {}, 'WAVEFORM (Y′)')), el('figure', {}, vecCv, el('figcaption', {}, 'VECTORSCOPE (U, V)')));
  const info = el('div', { class: 'hint' }, 'No picture yet.');
  const progressEl = el('div', { class: 'export-progress', hidden: true });
  const side = el('main', { class: 'monitor-side' }, monitor, wipeBar, scopes, statusEl, progressEl, info);
  const con = el('aside', { class: 'console' });
  root.append(side, con);

  function applyZoom() {
    const fit = zoom === 'fit';
    monitor.classList.toggle('zoomed', !fit);
    canvas.style.width = fit ? '' : `${768 * Number(zoom)}px`;
    canvas.style.height = fit ? '' : `${576 * Number(zoom)}px`;
  }
  applyZoom();

  function setWipe(w: Wipe) {
    wipeMode = w;
    modeKeys.forEach((k, i) => k.classList.toggle('on', (['before', 'split', 'after'] as Wipe[])[i] === w));
    draw();
  }
  setWipe('split');

  // ---------- drawing ----------
  function draw() {
    g.fillStyle = '#000'; g.fillRect(0, 0, 768, 576);
    if (!after || !before) return;
    if (preview) {
      // moving the picture: show the last render slid / scaled into place at once; the chain re-renders on release
      g.save(); g.beginPath(); g.rect(0, 0, 768, 576); g.clip();
      g.translate(preview.ox + preview.dx, preview.oy + preview.dy); g.scale(preview.s, preview.s); g.translate(-preview.ox, -preview.oy);
      g.drawImage(wipeMode === 'before' ? before : after, 0, 0); g.restore();
      g.strokeStyle = '#00ff11'; g.lineWidth = 2; g.setLineDash([8, 6]); g.strokeRect(1, 1, 766, 574); g.setLineDash([]);
      return;
    }
    if (wipeMode === 'before') { g.drawImage(unityOn && unityBmp ? unityBmp : before, 0, 0); return; }
    g.drawImage(after, 0, 0);
    if (wipeMode === 'after') return;
    // BEFORE to the left of (above) the line, AFTER to the right (below)
    const x = Math.round(wipePos * 768), y = Math.round(wipePos * 576);
    g.save(); g.beginPath();
    if (vertical) g.rect(0, 0, x, 576); else g.rect(0, 0, 768, y);
    const left = unityOn && unityBmp ? unityBmp : before, leftTag = unityOn && unityBmp ? 'UNITY' : 'BEFORE';
    g.clip(); g.drawImage(left, 0, 0); g.restore();
    g.fillStyle = '#00ff11';
    if (vertical) g.fillRect(x - 1, 0, 2, 576); else g.fillRect(0, y - 1, 768, 2);
    g.font = 'bold 13px Segoe UI, sans-serif'; g.textBaseline = 'top';
    const tag = (t: string, tx: number, ty: number) => { g.fillStyle = 'rgba(0,0,0,.6)'; g.fillRect(tx, ty, g.measureText(t).width + 10, 18); g.fillStyle = '#fff'; g.fillText(t, tx + 5, ty + 2); };
    if (vertical) { if (x > 76) tag(leftTag, x - 70, 6); if (x < 700) tag('AFTER', x + 6, 6); }
    else { if (y > 30) tag(leftTag, 6, y - 22); if (y < 550) tag('AFTER', 6, y + 6); }
  }
  wipeRange.oninput = () => { wipePos = Number(wipeRange.value) / 1000; if (wipeMode !== 'split') setWipe('split'); draw(); persist(); };
  let dragging = false;
  const fromPointer = (e: PointerEvent) => {
    const r = canvas.getBoundingClientRect();
    wipePos = Math.min(1, Math.max(0, vertical ? (e.clientX - r.left) / r.width : (e.clientY - r.top) / r.height));
    wipeRange.value = String(Math.round(wipePos * 1000));
    if (wipeMode !== 'split') setWipe('split'); else draw();
  };
  let grab: { x: number; y: number } | null = null;
  const canvasXY = (e: { clientX: number; clientY: number }) => {
    const r = canvas.getBoundingClientRect();
    return { x: (e.clientX - r.left) / r.width * 768, y: (e.clientY - r.top) / r.height * 576 };
  };
  canvas.addEventListener('pointerdown', (e) => {
    canvas.setPointerCapture(e.pointerId); canvas.focus();
    if (canPlace && (moveMode || e.button === 1 || e.altKey)) { grab = canvasXY(e); preview ??= { dx: 0, dy: 0, s: 1, ox: 384, oy: 288 }; e.preventDefault(); return; }
    dragging = true; fromPointer(e);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (grab && preview) { const p = canvasXY(e); preview.dx += p.x - grab.x; preview.dy += p.y - grab.y; grab = p; draw(); return; }
    if (dragging) fromPointer(e);
  });
  canvas.addEventListener('pointerup', () => { dragging = false; if (grab) { grab = null; commitPreview(); } persist(); });
  // the mouse wheel zooms the picture about the pointer (in Move mode, or with Alt held)
  let wheelTimer = 0;
  canvas.addEventListener('wheel', (e) => {
    if (!canPlace || (!moveMode && !e.altKey)) return;
    e.preventDefault();
    const p = canvasXY(e), f = Math.exp(-e.deltaY * 0.0015);
    preview ??= { dx: 0, dy: 0, s: 1, ox: 384, oy: 288 };
    const s2 = Math.min(32 / place.zoom, Math.max(0.1 / place.zoom, preview.s * f)), k = s2 / preview.s;
    // keep the point under the pointer still: its offset from the zoom centre scales by k
    const cx = preview.ox + preview.dx, cy = preview.oy + preview.dy;
    preview.dx += (p.x - cx) * (1 - k); preview.dy += (p.y - cy) * (1 - k); preview.s = s2;
    draw(); clearTimeout(wheelTimer); wheelTimer = window.setTimeout(commitPreview, 350);
  }, { passive: false });
  canvas.addEventListener('dblclick', () => { if (moveMode) setPlace({ ...PLACE_IDENTITY }); });

  // ---------- moving the picture (canvas pixels <-> the place numbers) ----------
  /** canvas pixels per unit of place.x / place.y (the screen shows the visible part of the 720 x 576 grid) */
  const pxPerUnit = () => {
    const v = visible(set.on.M ? set.M.overscan : 0);
    return { x: 702 * 768 / v.w, y: 576 * 576 / v.h, cx: (360 - v.x0) * 768 / v.w, cy: (288 - v.y0) * 576 / v.h };
  };
  /** turn the on-screen preview into new place numbers and render */
  function commitPreview() {
    if (!preview) return;
    const u = pxPerUnit(), pv = preview;
    // a picture point at canvas c goes to o + d + s (c - o); the picture's centre is at frame centre + place * u
    const c0x = u.cx + place.x * u.x, c0y = u.cy + place.y * u.y;
    const c1x = pv.ox + pv.dx + pv.s * (c0x - pv.ox), c1y = pv.oy + pv.dy + pv.s * (c0y - pv.oy);
    setPlace({ zoom: place.zoom * pv.s, x: (c1x - u.cx) / u.x, y: (c1y - u.cy) / u.y }, true);
  }
  const tidy = (v: number, dp: number) => { const r = +v.toFixed(dp); return Math.abs(r) < 1e-9 ? 0 : r; };
  function setPlace(p: Place, keepPreview = false) {
    place = { zoom: tidy(Math.min(32, Math.max(0.1, p.zoom)), 4), x: tidy(p.x, 4), y: tidy(p.y, 4) };
    if (Math.abs(place.zoom - 1) < 5e-4 && Math.abs(place.x) < 5e-4 && Math.abs(place.y) < 5e-4) place = { ...PLACE_IDENTITY };
    if (!keepPreview) preview = null;
    savePlace();
    draw(); refreshConsole();
    if (!ensureResolution()) requestRender(true);
    if (unityOn) requestUnity();
  }
  function savePlace() {
    if (!placeKey) return;
    if (isIdentityPlace(place)) delete placeStore[placeKey]; else placeStore[placeKey] = place;
    const keys = Object.keys(placeStore); if (keys.length > 300) delete placeStore[keys[0]];
    try { localStorage.setItem(PLACE_STORE, JSON.stringify(placeStore)); } catch { /* */ }
  }
  /** zoom for: 'fill' the framing's own size, 'fit' the whole picture inside the frame, 'native' one file pixel per screen pixel */
  function zoomFor(kind: 'fill' | 'fit' | 'native') {
    if (kind === 'fill' || !fullW) return 1;
    const f = frameRect(fullW, fullH, set.framing);
    if (kind === 'fit') return Math.min(f.sw / fullW, f.sh / fullH);
    const v = visible(set.on.M ? set.M.overscan : 0);
    return f.sw / (768 * 702 / v.w);
  }
  /** a still or video is read at a size the zoom needs (identity: exactly as before). Returns true if it reloads. */
  const loadCap = (z: number) => Math.ceil(Math.max(1, z) * 2) / 2; // in steps of half a zoom, so small moves don't reload
  let loadedCap = 1;
  function ensureResolution(): boolean {
    const cap = loadCap(place.zoom);
    if (cap === loadedCap) return false;
    // reload only when the file has more pixels than the smaller of the two sizes (otherwise both read it whole)
    const lo = Math.min(cap, loadedCap);
    if (stillFile && Math.max(fullW, fullH) > 2048 * lo) { loadedCap = cap; reloadStill(); return true; }
    if (probe && clip?.kind === 'video' && fullH > 1080 * lo) { loadedCap = cap; void rebuildVideoClip(); return true; }
    loadedCap = cap; return false;
  }
  canvas.addEventListener('keydown', (e) => {
    const k = e.key.toLowerCase();
    if (k === 'b') setWipe('before'); else if (k === 'a') setWipe('after'); else if (k === 'w') setWipe('split');
    else if (k === 'd') dirKey.click();
    else if (k === 's') scopeKey.click();
    else if (k === 'm') moveKey.click();
    else if (k === 'f') fullKey.click();
    else if (moveMode && canPlace && (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      const st = e.shiftKey ? 0.05 : 0.005;
      setPlace({ ...place, x: place.x + (e.key === 'ArrowLeft' ? -st : e.key === 'ArrowRight' ? st : 0), y: place.y + (e.key === 'ArrowUp' ? -st : e.key === 'ArrowDown' ? st : 0) });
    } else if (moveMode && canPlace && (e.key === '+' || e.key === '=' || e.key === '-')) setPlace({ ...place, zoom: place.zoom * (e.key === '-' ? 1 / 1.1 : 1.1) });
    else if (moveMode && e.key === '0') setPlace({ ...PLACE_IDENTITY });
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      wipePos = Math.min(1, Math.max(0, wipePos + (e.key === 'ArrowLeft' ? -0.02 : 0.02)));
      wipeRange.value = String(Math.round(wipePos * 1000)); setWipe('split');
    } else return;
    e.preventDefault();
  });

  // ---------- sources ----------
  function newSource(name: string) { srcId++; srcName = name; info.textContent = `${name} · loading…`; status('LOADING ' + name.toUpperCase()); return srcId; }
  /** a new picture (not the next frame of the same clip): pick up its remembered move / zoom */
  function newPicture(key: string, w = 0, h = 0) {
    placeKey = key; fullW = w; fullH = h; preview = null; canPlace = !key.startsWith('signal|');
    place = placeStore[key] ? { ...PLACE_IDENTITY, ...placeStore[key] } : { ...PLACE_IDENTITY };
    loadedCap = loadCap(place.zoom); stillFile = null;
  }
  let stillFile: File | null = null, stillPath = '', recentCaptureDir = ''; // for "Add to edit"
  const remember = (f: File | string, kind?: Kind) => { noteRecent(f, kind).catch(() => {}); };
  /** a capture folder by its path (desktop app: the FILE menu) */
  async function openCaptureFolder(dir: string) {
    if (!bridge) return;
    const names = await bridge.listFolder(dir);
    const sep = dir.includes('\\') ? '\\' : '/';
    const frames = names.filter((n) => /^frame_\d+\.exr$/i.test(n)).sort().map((n) => dir + sep + n);
    if (!frames.length) return status('That folder has no frame_000000.exr files.', true);
    let meta: Record<string, unknown> | null = null;
    if (names.includes('capture.json')) { try { meta = JSON.parse(new TextDecoder().decode(await bridge.readFile(dir + sep + 'capture.json'))); } catch { /* frames still open */ } }
    const name = dir.split(/[\\/]/).pop() || 'capture';
    probe = null; newPicture(`capture|${name}|${frames.length}`); remember(dir, 'capture'); recentCaptureDir = dir;
    await setClip(captureClip(name, frames, meta));
  }
  /** a saved TV Chain look (.tvlook.json) from disk: added to Saved looks and picked */
  async function importLookPath(file: string) {
    try {
      const p = fromFile(await bridge!.readFile(file), file.replace(/^.*[\\/]/, '').replace(/(\.tvlook)?\.json$/i, ''));
      presets = putPreset(presets, p); storePresets(presets); presetPick = p.name;
      path = p.path; per[path] = presetSettings(spec, p); set = per[path]; presetDraft = p.name;
      persist(); refreshConsole(); requestRender(true);
      status(`LOOK "${p.name.toUpperCase()}" IMPORTED`);
      remember(file, 'look');
    } catch (e) { status((e as Error).message, true); }
  }
  registerOpener({ mode: 'chain', label: 'TV Chain look', accepts: (k) => k === 'look', open: (p) => importLookPath(p) });
  registerOpener({ mode: 'chain', label: 'TV Chain', accepts: (k) => k === 'picture' || k === 'exr' || k === 'video' || k === 'capture',
    async open(path, kind) {
      if (kind === 'video') return openVideo(path);
      if (kind === 'capture') return openCaptureFolder(path);
      const bytes = await bridge!.readFile(path);
      clip = null; probe = null; refreshConsole();
      return openFile(new File([bytes], path.split(/[\\/]/).pop() || 'picture'), undefined, path);
    } });
  function reloadStill() { if (stillFile) void loadStill(stillFile, srcId); }

  async function openFile(f: File, meta?: Record<string, unknown>, fromPath = '') {
    const lower = f.name.toLowerCase();
    if (bridge && VIDEO_EXT.test(lower)) {
      const p = bridge.pathOf(f);
      if (p) return openVideo(p);
    }
    if (lower.endsWith('.exr')) {
      newPicture(`${f.name}|${f.size}`);
      remember(fromPath || f);
      const id = newSource(f.name);
      const buf = await f.arrayBuffer();
      send({ type: 'exr', id, name: f.name, buf, meta }, [buf]);
    } else if (/\.(png|jpe?g|webp|bmp|gif)$/.test(lower) || f.type.startsWith('image/')) {
      newPicture(`${f.name}|${f.size}`);
      remember(fromPath || f);
      await loadStill(f);
      stillPath = fromPath;
    } else if (VIDEO_EXT.test(lower)) {
      status(`${f.name}: videos open in the desktop app (MolkeFKIC Studio for Windows), which has FFmpeg built in.`, true);
    } else {
      status(`${f.name}: open an EXR (from the capture tool), PNG, JPEG or a video.`, true);
    }
  }
  /** A photo: read at up to 2048 pixels on the long side (a 702-sample picture needs no more), or larger when the
   *  picture is zoomed in so far that 2048 would go soft. */
  async function loadStill(f: File, reuseId = 0) {
      stillFile = f;
      const id = reuseId || newSource(f.name);
      if (reuseId) { srcId++; loadedId = -1; }
      try {
        const { img, fullW: fw, fullH: fh } = await stillToLinear(f, f.name, 2048 * loadedCap);
        fullW = fw; fullH = fh;
        send({ type: 'image', id: reuseId ? srcId : id, img }, [img.r.buffer, img.g.buffer, img.b.buffer]);
        if (!reuseId) status('A PHOTO OR SCREENSHOT HAS ALREADY CLIPPED ITS HIGHLIGHTS: AN EXR CAPTURE GIVES THE TRUEST CAMERA KNEE', true);
      } catch { status(`Couldn't open ${f.name} as a picture.`, true); }
  }

  async function openVideo(file: string) {
    if (!bridge) return;
    status('READING ' + file.split(/[\\/]/).pop()!.toUpperCase());
    try {
      probe = await bridge.probe(file);
      videoPath = file;
      newPicture(file, Math.round(probe.width * (probe.sar || 1)), probe.height);
      remember(file, 'video');
      const choices = rateChoices(probe);
      rate = choices[0].mode; motion = 'interlaced';
      await setClip(await videoClip(file, probe, rate, motion, 1080 * loadedCap));
      if (/^(arib-std-b67|smpte2084|log)/.test(probe.transfer)) status('THIS VIDEO IS HDR OR LOG: IT IS READ AS ORDINARY VIDEO FOR NOW, SO IT WILL LOOK WRONG', true);
      else status('ORDINARY VIDEO HAS ALREADY CLIPPED ITS HIGHLIGHTS: LOG FOOTAGE OR AN EXR CAPTURE GIVES THE TRUEST KNEE', true);
    } catch (e) { status(`Couldn't open that video: ${(e as Error).message}`, true); }
  }
  async function rebuildVideoClip() {
    if (!probe) return;
    await setClip(await videoClip(videoPath, probe, rate, motion, 1080 * loadedCap), clipFrame);
  }

  async function openFolder(files: File[]) {
    const json = files.find((f) => f.name === 'capture.json');
    const frames = files.filter((f) => /^frame_\d+\.exr$/i.test(f.name)).sort((a, b) => a.name.localeCompare(b.name));
    if (!frames.length) return status('That folder has no frame_000000.exr files. Pick a folder inside TVChainCaptures.', true);
    let meta: Record<string, unknown> | null = null;
    if (json) {
      try { meta = JSON.parse(await json.text()); } catch { status('capture.json could not be read; the frames will still open.', true); }
    }
    const warn: string[] = [];
    if (meta) {
      if (Number(meta.contractVersion) > 1) warn.push(`capture.json is contract version ${meta.contractVersion}; this app knows version 1`);
      const img = meta.image as Record<string, unknown> | undefined;
      if (img && img.hdr === false) warn.push('the game camera had HDR off, so highlights are clipped at 1.0');
      if (meta.complete === false) warn.push('the capture was cut short (its frames are still good)');
    }
    const rel = (frames[0] as File & { webkitRelativePath?: string }).webkitRelativePath || frames[0].name;
    probe = null;
    newPicture(`capture|${rel.split('/').slice(-2, -1)[0] || 'capture'}|${frames.length}`);
    const p0 = bridge?.pathOf(frames[0]); if (p0) remember(p0.replace(/[\\/][^\\/]*$/, ''), 'capture');
    recentCaptureDir = p0 ? p0.replace(/[\\/][^\\/]*$/, '') : '';
    await setClip(captureClip(rel.split('/').slice(-2, -1)[0] || 'capture', frames, meta));
    if (warn.length) status(warn.join('; ').toUpperCase(), true);
  }

  /** Show a clip: the picture at `frame` (a 25 Hz frame: two fields). */
  async function setClip(c: Clip, frame = 0) {
    clip = c;
    const frames = Math.max(1, Math.floor(c.fields / 2));
    clipFrame = Math.min(frame, frames - 1);
    rangeFrom = 0; rangeTo = frames;
    refreshConsole();
    await showClipFrame();
  }
  let showing = 0;
  async function showClipFrame() {
    if (!clip) return;
    const ticket = ++showing, c = clip;
    const id = newSource(`${c.name} · frame ${clipFrame}`);
    try {
      // the raw fields go to the engine, which unpacks them to linear light itself: scrubbing never holds up the screen
      const rd = await c.rawFields(clipFrame * 2, 2);
      let a, b;
      try { a = await rd.next(); b = await rd.next(); } finally { rd.close(); } // FFmpeg stopped even if reading fails
      if (ticket !== showing || !a) return;
      const second = c.interlacedSource && b && b !== a ? b : undefined;
      const t = new Set([...transferables(a), ...(second ? transferables(second) : [])]);
      send({ type: 'fields', id, a, b: second, meta: { clip: c.meta ?? null, frame: clipFrame } }, [...t]);
    } catch (e) { status(`Couldn't read frame ${clipFrame}: ${(e as Error).message}`, true); }
  }

  function signal(name: 'bars100' | 'bars75' | 'testcard', title: string) {
    clip = null; probe = null;
    newPicture(`signal|${name}`, 720, 576); refreshConsole();
    const id = newSource(title);
    send({ type: 'signal', id, name });
  }

  const fileIn = el('input', { type: 'file', accept: '.exr,.png,.jpg,.jpeg,.webp,.bmp,image/*', hidden: true }) as HTMLInputElement;
  fileIn.onchange = () => { const f = fileIn.files?.[0]; if (f) { clip = null; probe = null; refreshConsole(); void openFile(f); } fileIn.value = ''; };
  const dirIn = el('input', { type: 'file', hidden: true }) as HTMLInputElement;
  dirIn.setAttribute('webkitdirectory', '');
  dirIn.onchange = () => { if (dirIn.files?.length) void openFolder(Array.from(dirIn.files)); dirIn.value = ''; };
  root.append(fileIn, dirIn);
  monitor.addEventListener('dragover', (e) => { e.preventDefault(); monitor.classList.add('drop'); });
  monitor.addEventListener('dragleave', () => monitor.classList.remove('drop'));
  monitor.addEventListener('drop', (e) => {
    e.preventDefault(); monitor.classList.remove('drop');
    const files = Array.from(e.dataTransfer?.files ?? []);
    if (files.length === 1) { clip = null; probe = null; refreshConsole(); void openFile(files[0]); }
    else if (files.length > 1) void openFolder(files);
  });

  // ---------- controls ----------
  type Num = { key: string; label: string; min: number; max: number; step: number; get: () => number; put: (v: number) => void; help: string; unit?: string;
    /** called when a change is finished (let go of the slider, typed, or a step), for controls that rebuild the panel */
    commit?: () => void };
  function slider(n: Num) {
    const range = el('input', { type: 'range', min: n.min, max: n.max, step: n.step, value: n.get() }) as HTMLInputElement;
    const box = el('input', { type: 'number', min: n.min, max: n.max, step: n.step, value: n.get() }) as HTMLInputElement;
    const apply = (v: number) => {
      if (!Number.isFinite(v)) return;
      v = Math.min(n.max, Math.max(n.min, v));
      n.put(v); range.value = String(v); box.value = String(+v.toFixed(4)); requestRender();
    };
    range.oninput = () => apply(Number(range.value));
    // commits rebuild the panel: run them after the event, never inside one (a rebuild blurs the box being typed in)
    const commit = () => { if (n.commit) setTimeout(n.commit, 0); };
    range.onchange = commit;
    box.onchange = () => { apply(Number(box.value)); commit(); };
    // one step down or up (exact steps, so a value can be set without dragging)
    const nudge = (d: number) => { apply(+(n.get() + d * n.step).toFixed(6)); commit(); };
    const minus = el('button', { class: 'nudge', title: `One step down (${n.step})`, onclick: (e: Event) => { e.preventDefault(); nudge(-1); } }, '−');
    const plus = el('button', { class: 'nudge', title: `One step up (${n.step})`, onclick: (e: Event) => { e.preventDefault(); nudge(1); } }, '+');
    return el('label', { class: 'f slider', title: tip(n.help, SOURCE[n.key]) }, `${n.label}${n.unit ? ` (${n.unit})` : ''}`,
      el('span', { class: 'slider-row' }, minus, range, plus, box));
  }
  function toggle(label: string, get: () => boolean, put: (v: boolean) => void, help: string, key?: string) {
    const b = el('button', { class: 'key' + (get() ? ' on' : ''), title: tip(help, key ? SOURCE[key] : undefined) }, label) as HTMLButtonElement;
    b.onclick = () => { put(!get()); b.classList.toggle('on', get()); requestRender(); refreshConsole(); };
    return b;
  }
  function choice<T extends string>(label: string, opts: [T, string][], get: () => T, put: (v: T) => void, help: string, key?: string, era?: (v: T) => EraWindow | undefined) {
    const s = el('select', { title: tip(help, key ? SOURCE[key] : undefined) }, ...opts.map(([v, t]) => {
      const w = era?.(v), out = w && !inEra(w, set.year);
      // Era lock: what didn't exist in the chosen year can't be picked (and says when it existed)
      return el('option', { value: v, textContent: out ? `${t} [${eraText(w!)}]` : t, selected: v === get(), disabled: !!out && set.eraLock });
    })) as HTMLSelectElement;
    s.onchange = () => { put(s.value as T); requestRender(); setTimeout(refreshConsole, 0); };
    return el('label', { class: 'f' }, label, s);
  }
  /** a toggle that Era lock can switch off (the feature didn't exist yet in the chosen year) */
  function eraToggle(label: string, w: EraWindow, get: () => boolean, put: (v: boolean) => void, help: string, key?: string) {
    const b = toggle(label, get, put, `${help} (${w.why})`, key);
    if (set.eraLock && !inEra(w, set.year)) { b.disabled = true; b.textContent = `${label} [${eraText(w)}]`; }
    return b;
  }
  function setYear(y: number) {
    set.year = y;
    const moved = enforceEra(set);
    refreshConsole(); requestRender();
    eraNote = moved.length ? `ERA ${y}: ${moved.join('; ').toUpperCase()}` : ''; eraNoteJob = job;
    if (eraNote) status(eraNote);
  }

  function stageBox(letter: string, name: string, onKey: keyof ChainSettings['on'] | null, help: string, ...kids: Node[]) {
    const head = el('legend', {}, `${letter} · ${name}`);
    const fs = el('fieldset', { class: 'stage' + (onKey && !set.on[onKey] ? ' off' : '') }, head);
    if (onKey) fs.append(el('div', { class: 'keys col3' }, toggle(set.on[onKey] ? 'On' : 'Off', () => set.on[onKey], (v) => { set.on[onKey] = v; }, help)));
    else fs.append(el('div', { class: 'small' }, help));
    if (!onKey || set.on[onKey]) fs.append(...kids);
    return fs;
  }

  /** Position: move and zoom the picture inside the 4:3 frame before the chain sees it (never part of a look) */
  function positionBox(): HTMLElement {
    const fs = el('fieldset', {}, el('legend', {}, 'Position (move the picture in the frame)'));
    if (!canPlace) { fs.append(el('div', { class: 'small' }, 'Test signals go in after the camera, so they always fill the frame.')); return fs; }
    const pct = (v: number) => +(v * 100).toFixed(2);
    const live = (p: Place) => { place = p; preview = null; savePlace(); draw(); if (unityOn) requestUnity(); };
    const big = fullW ? `${fullW} x ${fullH}` : 'the picture';
    fs.append(
      el('div', { class: 'small' }, `Line up ${big} in the 4:3 frame, like a rostrum camera: Move ✥ under the picture (or hold Alt) then drag, and use the mouse wheel to zoom. This happens before the TV chain; the chain itself is untouched, and each picture remembers its own position.`),
      el('div', { class: 'keys col3' },
        el('button', { class: 'key' + (isIdentityPlace(place) ? ' on' : ''), title: 'Back to the framing\'s own size, centred (exactly as if it was never moved)', onclick: () => setPlace({ ...PLACE_IDENTITY }) }, 'Reset'),
        el('button', { class: 'key', title: 'Shrink or grow it so the whole picture shows inside the frame (black bars where it doesn\'t reach)', onclick: () => setPlace({ zoom: zoomFor('fit'), x: 0, y: 0 }) }, 'Fit whole'),
        el('button', { class: 'key', title: 'One pixel of the file = one pixel on screen: for large photos and 4K video, pick the part you want', onclick: () => setPlace({ ...place, zoom: zoomFor('native') }) }, '1:1 pixels'),
        el('button', { class: 'key dark', title: 'Centre it again, keeping the size', onclick: () => setPlace({ ...place, x: 0, y: 0 }) }, 'Centre'),
        el('button', { class: 'key dark' + (moveMode ? ' on' : ''), title: 'Same as Move ✥ under the picture (M)', onclick: () => moveKey.click() }, 'Move ✥')),
      slider({ key: 'place.zoom', label: 'Size', unit: '%', min: 10, max: 800, step: 1, get: () => pct(place.zoom), put: (v) => live({ ...place, zoom: v / 100 }),
        commit: () => { if (ensureResolution()) return; refreshConsole(); }, help: '100 % = the framing\'s own size (Framing, below). Over 100 % zooms in; under 100 % shrinks the picture inside a black frame.' }),
      slider({ key: 'place.x', label: 'Across', unit: '% of the width', min: -150, max: 150, step: 0.1, get: () => pct(place.x), put: (v) => live({ ...place, x: v / 100 }),
        help: 'Slide the picture left (−) or right (+).' }),
      slider({ key: 'place.y', label: 'Up / down', unit: '% of the height', min: -150, max: 150, step: 0.1, get: () => pct(place.y), put: (v) => live({ ...place, y: v / 100 }),
        help: 'Slide the picture up (−) or down (+).' }));
    return fs;
  }

  function gradeNow() {
    const K = set.K, snr = K.deflector ? snrSum(K.hop1Snr, K.hop2Snr) : K.snrDb;
    return pictureGrade(spec, snr, K.deflector ? Math.max(K.hop1EchoDb, K.hop2EchoDb) : K.echo ? K.echoDb : null);
  }

  function refreshConsole() {
    const D = set.D, K = set.K, L = set.L, M = set.M;
    const home = set.path === 'home';
    const src = el('fieldset', {}, el('legend', {}, 'Source'),
      el('div', { class: 'keys col3' },
        el('button', { class: 'key', title: 'Open one picture: an EXR frame from the capture tool (best), or a PNG / JPEG photo or screenshot. You can also drop a file on the picture.', onclick: () => fileIn.click() }, 'Open picture'),
        el('button', { class: 'key', title: 'Open a whole capture folder from TVChainCaptures (its capture.json and frames). Then pick a frame below.', onclick: () => dirIn.click() }, 'Open capture'),
        el('button', { class: 'key dark', title: 'Run the picture again with the same settings', onclick: () => requestRender(true) }, 'Render'),
        el('button', { class: 'key dark', title: 'EBU colour bars at 100 % (100/0/100/0): the encoder\'s worst case, 133 % peaks', onclick: () => signal('bars100', 'Colour bars 100 %') }, 'Bars 100'),
        el('button', { class: 'key dark', title: 'EBU colour bars at 75 % (100/0/75/0): the everyday line-up signal', onclick: () => signal('bars75', 'Colour bars 75 %') }, 'Bars 75'),
        el('button', { class: 'key dark', title: 'Our own test card: grid, bars, frequency gratings (1.5 to 5.5 MHz), grey scale, skin and deep colours', onclick: () => signal('testcard', 'Test card') }, 'Test card')));
    if (bridge) src.append(el('div', { class: 'keys col3' },
      el('button', { class: 'key', title: 'Open a video (MP4, MOV, MKV, AVI, MTS...) or a 16-bit TIFF. The sound is kept when you export.',
        onclick: async () => { const p = await bridge!.pickOpen({ title: 'Open a video', filters: [{ name: 'Videos and TIFF', extensions: ['mp4', 'mov', 'm4v', 'mkv', 'avi', 'mts', 'm2ts', 'mxf', 'webm', 'mpg', 'mpeg', 'dv', 'wmv', 'tif', 'tiff'] }] }); if (p) void openVideo(p); } }, 'Open video')));
    else src.append(el('div', { class: 'small' }, 'Videos open in the desktop app (it has FFmpeg built in). Here: EXR, PNG, JPEG and capture folders.'));
    src.append(el('div', { class: 'keys two' }, el('button', { class: 'key dark', title: 'Put this picture (video, photo or capture, with its move / zoom and frame-rate choice) at the end of PICTURE A in the EDIT tab. The edit uses this tab\'s look when it exports.', onclick: () => sendToEdit() }, 'Add to edit')));
    if (clip) {
      const c = clip, frames = Math.max(1, Math.floor(c.fields / 2));
      src.append(el('div', { class: 'small' }, `${c.kind === 'video' ? 'Video' : 'Capture'}: ${c.describe}`));
      src.append(slider({ key: 'frame', label: `Position (frame of ${frames})`, min: 0, max: frames - 1, step: 1, get: () => clipFrame,
        put: (v) => { clipFrame = v; clearTimeout(frameTimer); frameTimer = window.setTimeout(showClipFrame, 200); },
        help: 'Which picture to look at, in PAL frames (25 a second; each frame is two fields 1/50 s apart).' }));
      if (probe) {
        const choices = rateChoices(probe);
        if (choices.length > 1) src.append(choice<RateMode>('Frame rate', choices.map((x) => [x.mode, x.label]), () => rate, (v) => { rate = v; void rebuildVideoClip(); },
          'How this video\'s frame rate becomes PAL\'s 50 fields a second. 24 fps film was run 4 % fast on PAL; 30 and 60 fps (American) programmes were standards-converted, which blends fields.', 'G.standards_conversion_imports'));
        else src.append(el('div', { class: 'small' }, choices[0].label));
        src.append(choice<Motion>('Motion', [['interlaced', 'Video camera: 50 fields a second (interlaced)'], ['progressive', 'Film: 25 whole frames a second']], () => motion, (v) => { motion = v; void rebuildVideoClip(); },
          'Interlaced: each frame\'s two fields are 1/50 s apart, like a TV camera (smooth motion, combing on a computer). Film: both fields from one moment, like a film or telecine.'));
      }
    }
    const look = el('fieldset', {}, el('legend', {}, 'Look'),
      el('div', { class: 'keys col3 two' },
        el('button', { class: 'key' + (!home ? ' on' : ''), title: 'Studio master: camera → studio digital → PAL encode → a studio monitor. The clean broadcast picture (gameplay target).', onclick: () => setPath('studio') }, 'Studio master'),
        el('button', { class: 'key' + (home ? ' on' : ''), title: 'Home TV: the studio picture sent from the transmitter, received off air and shown on a 1989 home TV set in a lit room (menus, title cards, screens).', onclick: () => setPath('home') }, 'Home TV')),
      choice<Framing>('Framing', [['cut', '4:3 centre cut'], ['letterbox', '16:9 letterbox (432 lines)'], ['squeeze', 'Squeeze to 4:3']], () => set.framing, (v) => { set.framing = v; },
        'How a wide picture fits the 4:3 frame. Centre cut is what a 4:3 camera saw; letterbox is how wide films were shown; squeeze is anamorphic.'),
      slider({ key: 'year', label: 'Year', min: 1985, max: 1995, step: 1, get: () => set.year, put: (v) => { set.year = v; }, commit: () => setYear(set.year),
        help: 'The year the programme is made in. With Era lock on, cameras, film stocks, telecines and features that didn\'t exist yet (or had gone) can\'t be picked.' }),
      el('div', { class: 'keys col3' }, toggle('Era lock', () => set.eraLock, (v) => { set.eraLock = v; if (v) setYear(set.year); }, 'On: only what existed in the chosen year. Off: anything goes (the Run Log still lists what is out of its time).')),
      el('div', { class: 'keys col3 two' },
        el('button', { class: 'key' + (set.origin === 'camera' ? ' on' : ''), title: 'Shot on a video camera in the studio (tube or CCD): stages C and D.', onclick: () => { set.origin = 'camera'; refreshConsole(); requestRender(true); } }, 'Video camera'),
        el('button', { class: 'key' + (set.origin === 'film' ? ' on' : ''), title: 'Shot on 16mm film (location inserts) and transferred on a telecine: stages E and F. Both fields of a frame are one moment (25 frames a second).', onclick: () => { set.origin = 'film'; refreshConsole(); requestRender(true); } }, '16mm film')),
      slider({ key: 'exposureEV', label: 'Exposure trim', unit: 'stops', min: -6, max: 6, step: 0.1, get: () => set.exposureEV, put: (v) => { set.exposureEV = v; },
        help: 'Extra light up or down on top of the lighting (stage A). +1 doubles it. Use it to place a game capture: faces and walls where you want them before the knee squashes the highlights.' }),
      presetBox());

    const A = set.A, B = set.B, C = set.C, E = set.E, F = set.F, film = set.origin === 'film', tube = C.pickup === 'tube';
    const front: HTMLElement[] = [
      stageBox('A', 'Lighting', null, 'The studio lighting: how much light, and its colour against the camera\'s white balance.',
        slider({ key: 'A.keyLux', label: 'Key light', unit: 'lux', min: 500, max: 3000, step: 50, get: () => A.keyLux, put: (v) => { A.keyLux = v; }, help: 'Key light on the faces. 1500 lux was typical (1000 to 2000). Twice the lux = one stop brighter.' }),
        slider({ key: 'A.fader', label: `Dimmer fader (${Math.round(lampK(spec, A.fader))} K)`, min: 3, max: 10, step: 0.1, get: () => A.fader, put: (v) => { A.fader = v; }, commit: () => refreshConsole(), help: 'Lighting desk fader for the lamps. Light goes with the square of the fader (7 = 49 %), and dimmed tungsten lamps get warmer: 3200 K at full, 2950 K at 7, 2750 K at 5.' }),
        ...(film ? [el('div', { class: 'small' }, 'On film the light is taken to match the stock (tungsten stock under lamps, daylight or the 85 filter under daylight), so there is no colour cast.')] : [
          slider({ key: 'A.balanceK', label: 'Camera white balance', unit: 'K', min: 2600, max: 3400, step: 10, get: () => A.balanceK, put: (v) => { A.balanceK = v; }, help: 'What the camera was lined up on (a grey scale under 2950 K lamps). Lamps warmer than this give an orange cast, cooler a blue one.' })])),
      stageBox('B', 'Lens', 'B', 'The zoom lens. The period lenses passed far more detail than 5.5 MHz needs, so it is clean by default.',
        slider({ key: 'B.amount', label: 'Lens character', min: 0, max: 1, step: 0.05, get: () => B.amount, put: (v) => { B.amount = v; }, help: 'STAND-IN (no period lens data): darker corners, colour fringes towards the edges, softer corners.' }),
        el('div', { class: 'keys col3' }, toggle('Centre fault', () => B.centreFault, (v) => { B.centreFault = v; }, 'A soft patch in the middle of the picture, a known fault of some early 1980s camera lenses. STAND-IN shape.', 'B.centreFault'))),
    ];
    if (!film) front.push(stageBox('C', 'Camera pickup', 'C', 'What turns light into signal: three camera tubes, or three CCD chips.',
      choice<Pickup>('Pickup', [['tube', '3 tubes (lead-oxide)'], ['ccd', 'CCD, 2/3 inch (FIT)']], () => C.pickup, (v) => { C.pickup = v; }, 'Tubes: soft, a little lag and comet tails on bright moving lights. CCD: sharp, clean, no lag.', 'C.pickup', (v) => ERA.pickup[v]),
      ...(tube ? [
        choice<'biased' | 'unbiased' | 'off'>('Lag', [['biased', 'With bias light (neutral)'], ['unbiased', 'No bias light (coloured trails)'], ['off', 'Off']], () => C.lag, (v) => { C.lag = v; }, 'Lag: a picture takes a few fields to fade. Bias light kept it small and grey; without it, blue and red trail more. Shows on moving pictures (exports).', 'C.lag'),
        ...(C.lag === 'biased' ? [slider({ key: 'C.lag60', label: 'Lag after 60 ms', unit: '%', min: 1, max: 6, step: 0.1, get: () => C.lag60, put: (v) => { C.lag60 = v; }, help: 'What is left of a picture 60 ms (three fields) after it goes. 2 to 4 % with bias light.' })] : []),
        el('div', { class: 'keys col3' },
          eraToggle('Highlight control', ERA.feature.dbc, () => C.highlight === 'dbc', (v) => { C.highlight = v ? 'dbc' : 'none'; }, 'Off: highlights over 2 x white bloom and leave comet tails. On: the tube copes up to 16 x white', 'C.highlight'),
          toggle('Tube MTF', () => C.mtf, (v) => { C.mtf = v; }, 'The tubes\' softness: at 5 MHz green keeps 40 %, red 35 %, blue 50 % (data sheet).', 'C.mtf')),
        slider({ key: 'C.tubeSnr', label: 'Noise (S/N)', unit: 'dB', min: 40, max: 62, step: 0.5, get: () => C.tubeSnr, put: (v) => { C.tubeSnr = v; }, help: 'Head-amplifier noise, rising with frequency ("fog" in the dark parts, more when detail is turned up). 55 to 58 dB late-studio tubes.' }),
        slider({ key: 'C.tubeReg', label: 'Registration error', unit: '% of width', min: 0, max: 0.3, step: 0.01, get: () => C.tubeReg, put: (v) => { C.tubeReg = v; }, help: 'Red and blue images not quite on top of green, worse towards the edges (colour fringes).' }),
      ] : [
        choice<'0' | '9' | '18'>('Gain', [['0', '0 dB'], ['9', '+9 dB'], ['18', '+18 dB (low light)']], () => String(C.gainDb) as '0', (v) => { C.gainDb = Number(v); }, 'Camera gain for low light: each step up makes the picture noisier (+18 dB = full picture at 7.5 lux).', 'C.gainDb'),
        slider({ key: 'C.ccdSnr', label: 'Noise (S/N at 0 dB)', unit: 'dB', min: 50, max: 65, step: 0.5, get: () => C.ccdSnr, put: (v) => { C.ccdSnr = v; }, help: 'CCD noise: 62 dB for a 1993 FIT camera (very clean).' }),
        choice<'fit' | 'it'>('Smear', [['fit', 'FIT chip (-140 dB)'], ['it', 'IT chip (-105 dB)']], () => C.smear, (v) => { C.smear = v; }, 'Vertical streaks above and below very bright lights. FIT studio chips have almost none; cheaper IT chips a little.', 'C.smear'),
        el('div', { class: 'keys col3' }, toggle('Field integration', () => C.fieldIntegration, (v) => { C.fieldIntegration = v; }, 'Each field line is two photosite rows added: the CCD\'s 450-line vertical resolution.', 'C.fieldIntegration')),
        slider({ key: 'C.ccdReg', label: 'Registration error', unit: '% of width', min: 0, max: 0.2, step: 0.01, get: () => C.ccdReg, put: (v) => { C.ccdReg = v; }, help: 'Red and blue chips a fraction of a sample off green (0.05 % = 0.36 samples).' }),
      ])));
    else front.push(
      stageBox('E', '16mm film', null, 'The camera negative: its speed, contrast, grain, weave in the gate and dirt.',
        choice<Stock>('Stock', STOCKS.map(([k, t, ei]) => [k, `${t}, EI ${ei}`]), () => E.stock, (v) => { E.stock = v; }, 'The negative stock. T = tungsten balanced, D = daylight. Faster stocks need less light.', 'E.stock', (v) => ERA.stock[v]),
        el('div', { class: 'keys col3' },
          toggle('85 filter', () => E.filter85, (v) => { E.filter85 = v; }, 'The orange filter for a tungsten stock in daylight: costs 2/3 stop (EI 100 -> 64).', 'E.filter85'),
          toggle('Stopped for stock', () => E.autoStop, (v) => { E.autoStop = v; }, 'On: the camera operator set the stop for the stock, so exposure is right. Off: exposure goes with the stock speed (EI / 100), as if the stop was set for EI 100.', 'E.autoStop')),
        slider({ key: 'E.gamma', label: 'Negative contrast', unit: 'gamma', min: 0.55, max: 0.65, step: 0.01, get: () => E.gamma, put: (v) => { E.gamma = v; }, help: 'Slope of the negative (0.6). The telecine undoes it, so it mainly sets how strong the grain looks.' }),
        slider({ key: 'E.grain', label: 'Grain', unit: 'x stock', min: 0, max: 3, step: 0.05, get: () => E.grain, put: (v) => { E.grain = v; }, help: '1 = the stock\'s measured granularity, scaled to a 576-line picture. Grain is film\'s signature on TV.' }),
        slider({ key: 'E.weave', label: 'Gate weave', unit: '% of height', min: 0, max: 0.5, step: 0.01, get: () => E.weave, put: (v) => { E.weave = v; }, help: 'The picture wandering a little in the camera and telecine gates (0.12 to 0.3 % of the height).' }),
        slider({ key: 'E.dirt', label: 'Dirt', unit: 'specks a frame', min: 0, max: 10, step: 0.5, get: () => E.dirt, put: (v) => { E.dirt = v; }, help: 'Dust on the negative shows as white specks. STAND-IN amount.' }),
        slider({ key: 'E.seed', label: 'Grain pattern', min: 1, max: 999, step: 1, get: () => E.seed, put: (v) => { E.seed = v; }, help: 'A different grain, weave and dirt pattern (same amounts).' })),
      stageBox('F', 'Telecine', null, 'The machine that scans the film into video: log, masking, gamma, gain and lift, then 5.5 MHz.',
        choice<Machine>('Machine', MACHINES, () => F.machine, (v) => { F.machine = v; }, 'Flying-spot telecines scan the film with a moving spot of light on a CRT; CCD machines with a line of sensors.', 'F.machine', (v) => ERA.machine[v]),
        choice<'0.4' | '0.33'>('Gamma', [['0.4', '0.4'], ['0.33', '0.33']], () => (F.gamma < 0.37 ? '0.33' : '0.4'), (v) => { F.gamma = Number(v); }, 'The telecine\'s gamma: 0.4 standard, 0.33 for a flatter, brighter-mid look.', 'F.gamma'),
        slider({ key: 'F.gainDb', label: 'Master gain', unit: 'dB', min: -2, max: 4, step: 0.1, get: () => F.gainDb, put: (v) => { F.gainDb = v; }, help: 'The colourist\'s gain on all colours (-2 to +4 dB).' }),
        slider({ key: 'F.lift', label: 'Master lift', unit: '%', min: -30, max: 30, step: 0.5, get: () => F.lift, put: (v) => { F.lift = v; }, help: 'The colourist\'s lift (black level).' }),
        slider({ key: 'F.transferLift', label: 'Transfer lift', unit: '%', min: 0, max: 15, step: 0.5, get: () => F.transferLift, put: (v) => { F.transferLift = v; }, help: 'Blacks raised on transfer to tape (10 % typical), the milky film-on-TV blacks.' }),
        el('div', { class: 'keys col3' },
          eraToggle('Weave correction', ERA.feature.weaveCorrection, () => F.weaveCorrection, (v) => { F.weaveCorrection = v; }, 'Electronic weave correction steadies the picture (STAND-IN: to 30 %)', 'F.weaveCorrection'),
          eraToggle('Grain reducer', ERA.feature.grainReduction, () => F.grainReduction, (v) => { F.grainReduction = v; }, 'A grain reducer on the telecine (STAND-IN: half the grain)', 'F.grainReduction'))));

    const stages: HTMLElement[] = [
      ...front,
      ...(film ? [] : [stageBox('D', 'Camera', 'D', 'The camera\'s processor: gamma, knee and white clip, colour, edge detail.',
        choice('Gamma curve', [['generic', '0.45 (most broadcasters)'], ['bbc', '0.4 (one UK broadcaster)']], () => D.gamma, (v) => { D.gamma = v; }, 'The camera\'s gamma correction. Most broadcasters used 0.45 with a linear toe.', 'D.gamma'),
        el('div', { class: 'keys col3' }, toggle('Knee', () => D.knee, (v) => { D.knee = v; }, 'The knee squashes highlights above the knee point so bright lamps keep some detail instead of clipping hard.', 'D.knee')),
        slider({ key: 'D.kneePoint', label: 'Knee point', min: 0.7, max: 1, step: 0.01, get: () => D.kneePoint, put: (v) => { D.kneePoint = v; }, help: 'Where the knee starts (fraction of white).' }),
        slider({ key: 'D.kneeSlope', label: 'Knee slope', min: 0.05, max: 1, step: 0.01, get: () => D.kneeSlope, put: (v) => { D.kneeSlope = v; }, help: 'How hard the knee squashes (lower = more highlight range).' }),
        slider({ key: 'D.clip', label: 'White clip', min: 1, max: 1.08, step: 0.005, get: () => D.clip, put: (v) => { D.clip = v; }, help: 'The hard limit on the signal (1.03 = 103 % of white).' }),
        slider({ key: 'D.saturation', label: 'Saturation', min: 0.5, max: 1.3, step: 0.01, get: () => D.saturation, put: (v) => { D.saturation = v; }, help: 'Colour amount in the camera (1 = as shot).' }),
        slider({ key: 'D.hDetail', label: 'Edge detail (across)', min: 0, max: 1, step: 0.01, get: () => D.hDetail, put: (v) => { D.hDetail = v; }, help: 'Horizontal edge enhancement: the bright and dark outlines on edges that cameras added.' }),
        slider({ key: 'D.vDetail', label: 'Edge detail (up/down)', min: 0, max: 1, step: 0.01, get: () => D.vDetail, put: (v) => { D.vDetail = v; }, help: 'Vertical edge enhancement over two lines.' }),
        slider({ key: 'D.coring', label: 'Detail coring', min: 0, max: 0.05, step: 0.001, get: () => D.coring, put: (v) => { D.coring = v; }, help: 'Edges smaller than this get no enhancement, so noise isn\'t sharpened. STAND-IN value.' }))]),
      stageBox('G', 'Studio digital', 'G', 'One pass through period digital kit (Rec. 601, 8-bit, 4:2:2): colour at half resolution, codes 1 to 254.'),
      stageBox('H', 'PAL encode', 'H', 'The PAL System I encoder: colour on a 4.43 MHz subcarrier, 1.3 MHz colour, 5.5 MHz picture. Turn off to skip PAL entirely.',
        el('div', { class: 'keys col3' }, toggle('Legaliser', () => set.H.legaliser, (v) => { set.H.legaliser = v; }, 'Clip the signal to PAL\'s own limits (-33 % to 133 %).', 'H.legaliser'))),
      stageBox('I', 'Studio videotape', 'I', 'The programme recorded on the studio\'s tape machines and copied for editing and transmission. Component formats (1/2-inch component, D-1, D-5) record before the PAL encoder; composite ones (1-inch C, D-2, D-3, 3/4-inch) record the PAL signal.',
        choice<TapeFormat>('Format', (Object.keys(FORMATS) as TapeFormat[]).map((k) => [k, FORMATS[k].label]), () => set.I.format, (v) => { set.I.format = v; },
          'Analogue formats lose a little sharpness and add noise on every copy. Digital copies are clones: one quantisation however many generations.', 'I.format', (v) => ERA.format[v]),
        slider({ key: 'I.generations', label: 'Generations', min: 1, max: 6, step: 1, get: () => set.I.generations, put: (v) => { set.I.generations = v; }, help: 'How many times the picture was recorded: camera master, edit, transmission copy. 3 was typical in 1990 (stand-in).' }),
        toggleBtn('Tape noise', () => set.I.noise, (v) => { set.I.noise = v; requestRender(true); }, 'The noise each analogue copy adds. Off = the copies still soften, but stay clean (useful for comparing colour).'),
        slider({ key: 'I.seed', label: 'Noise pattern', min: 1, max: 999, step: 1, get: () => set.I.seed, put: (v) => { set.I.seed = v; }, help: 'A different random tape noise (same amount).' })),
    ];
    if (home) {
      stages.push(
        stageBox('J', 'Transmitter', 'J', 'System I transmitter: 5.5 MHz video, negative modulation (the carrier can\'t go below zero, so the brightest colours clip).'),
        stageBox('K', 'Reception', 'K', 'The signal through the air to your aerial: snow and ghosts.',
          el('div', { class: 'keys col3' }, eraToggle('Deflector', ERA.feature.deflector, () => K.deflector, (v) => { K.deflector = v; setTimeout(refreshConsole, 0); },
            'A rural deflector: a community mast on a hill picks up a distant UK channel and re-broadcasts it to the houses, so the picture comes over two weak hops, each with its own snow and ghost. All numbers are look d stand-ins.', 'K.deflector')),
          ...(K.deflector ? [
            slider({ key: 'K.hop1Snr', label: 'Hop 1 (pick-up) S/N', unit: 'dB weighted', min: 20, max: 50, step: 0.5, get: () => K.hop1Snr, put: (v) => { K.hop1Snr = v; }, commit: () => refreshConsole(), help: 'The weak signal the deflector picks up on high ground (look d: 32 dB).' }),
            slider({ key: 'K.hop1EchoUs', label: 'Hop 1 ghost delay', unit: 'µs', min: 0.2, max: 10, step: 0.1, get: () => K.hop1EchoUs, put: (v) => { K.hop1EchoUs = v; }, help: 'Look d: 2 µs.' }),
            slider({ key: 'K.hop1EchoDb', label: 'Hop 1 ghost level', unit: 'dB', min: -40, max: -6, step: 1, get: () => K.hop1EchoDb, put: (v) => { K.hop1EchoDb = v; }, commit: () => refreshConsole(), help: 'Look d: -10 dB.' }),
            slider({ key: 'K.hop2Snr', label: 'Hop 2 (to the house) S/N', unit: 'dB weighted', min: 20, max: 50, step: 0.5, get: () => K.hop2Snr, put: (v) => { K.hop2Snr = v; }, commit: () => refreshConsole(), help: 'The re-broadcast to your aerial (look d: 38 dB).' }),
            slider({ key: 'K.hop2EchoUs', label: 'Hop 2 ghost delay', unit: 'µs', min: 0.2, max: 10, step: 0.1, get: () => K.hop2EchoUs, put: (v) => { K.hop2EchoUs = v; }, help: 'Look d: 0.5 µs.' }),
            slider({ key: 'K.hop2EchoDb', label: 'Hop 2 ghost level', unit: 'dB', min: -40, max: -6, step: 1, get: () => K.hop2EchoDb, put: (v) => { K.hop2EchoDb = v; }, commit: () => refreshConsole(), help: 'Look d: -14 dB.' }),
            slider({ key: 'K.impulses', label: 'Interference specks', unit: 'a frame', min: 0, max: 60, step: 1, get: () => K.impulses, put: (v) => { K.impulses = v; }, help: 'Car ignition and electric fences: short black specks (STAND-IN rate).' }),
            slider({ key: 'K.outages', label: 'Drop-outs', unit: 'a minute', min: 0, max: 20, step: 0.5, get: () => K.outages, put: (v) => { K.outages = v; }, help: 'The deflector losing its pick-up for a frame: a flash of snow (STAND-IN rate). Shows on moving pictures.' }),
          ] : [
            slider({ key: 'K.snrDb', label: 'Signal to noise', unit: 'dB weighted', min: 20, max: 60, step: 0.5, get: () => K.snrDb, put: (v) => { K.snrDb = v; }, commit: () => refreshConsole(), help: 'Lower = more snow. 44 dB is a good rural signal (about grade 4.5); 30 dB is poor; 25 dB very poor.' }),
            el('div', { class: 'keys col3' }, toggle('Ghost', () => K.echo, (v) => { K.echo = v; }, 'A reflected copy of the picture (a hill or building), arriving a little later.', 'K.echo')),
            ...(K.echo ? [
              slider({ key: 'K.echoUs', label: 'Ghost delay', unit: 'µs', min: 0.2, max: 10, step: 0.1, get: () => K.echoUs, put: (v) => { K.echoUs = v; }, help: 'How late the ghost arrives. 1 µs is about 300 m of extra path.' }),
              slider({ key: 'K.echoDb', label: 'Ghost level', unit: 'dB', min: -40, max: -6, step: 1, get: () => K.echoDb, put: (v) => { K.echoDb = v; }, commit: () => refreshConsole(), help: 'How strong the ghost is (-6 dB = half as strong).' }),
            ] : []),
          ]),
          el('div', { class: 'small', title: 'CCIR five-grade scale (1992 table in the spec): 5 imperceptible, 4 perceptible but not annoying, 3 slightly annoying, 2 annoying, 1 very annoying. From the snow and the strongest ghost, whichever is worse.' },
            `Picture grade about ${gradeNow().toFixed(1)} of 5`),
          slider({ key: 'K.seed', label: 'Snow pattern', min: 1, max: 999, step: 1, get: () => K.seed, put: (v) => { K.seed = v; }, help: 'A different random snow pattern (same amount).' })),
        stageBox('N', 'Home video recorder', 'N', 'An off-air recording on a home 1/2-inch video recorder, played back into the set: softer picture, smeared colour, noise, the head switch at the bottom, and the odd dropout.',
          choice<'SP' | 'LP'>('Speed', [['SP', 'SP (standard play)'], ['LP', 'LP (long play, half speed)']], () => set.N.speed, (v) => { set.N.speed = v; }, 'LP fits twice as much on a tape: less sharp (2.67 MHz, stand-in) and noisier (3 dB, stand-in).', 'N.speed'),
          toggleBtn('Tape noise', () => set.N.noise, (v) => { set.N.noise = v; requestRender(true); }, 'The recorder\'s picture and colour noise. Off = everything else stays (softness, smear, streaks).'),
          slider({ key: 'N.overshoot', label: 'Emphasis clip', unit: '%', min: 0, max: 40, step: 1, get: () => set.N.overshoot, put: (v) => { set.N.overshoot = v; }, help: 'How far the boosted edges may go before the recorder clips them. Lower = longer dark and white streaks after sharp edges. 10-20 % (STAND-IN).' }),
          slider({ key: 'N.jitterNs', label: 'Timebase jitter', unit: 'ns', min: 0, max: 400, step: 10, get: () => set.N.jitterNs, put: (v) => { set.N.jitterNs = v; }, help: 'Lines landing a little early or late: wobbly verticals (100 ns, STAND-IN).' }),
          slider({ key: 'N.headShiftUs', label: 'Head switch shift', unit: 'µs', min: 0, max: 10, step: 0.5, get: () => set.N.headShiftUs, put: (v) => { set.N.headShiftUs = v; }, help: 'The bottom 6-8 lines of each field, read by the other head, pushed sideways. Mostly hidden by the set\'s overscan.' }),
          slider({ key: 'N.tracking', label: 'Tracking error', min: 0, max: 1, step: 0.05, get: () => set.N.tracking, put: (v) => { set.N.tracking = v; }, help: 'A band of noise across the picture when the tracking is off (0 = tracked well).' }),
          slider({ key: 'N.dropouts', label: 'Dropouts', unit: 'a minute', min: 0, max: 60, step: 1, get: () => set.N.dropouts, put: (v) => { set.N.dropouts = v; }, help: 'Specks of oxide missing from the tape; the recorder repeats the line above (STAND-IN rate). Shows on moving pictures.' }),
          slider({ key: 'N.seed', label: 'Tape pattern', min: 1, max: 999, step: 1, get: () => set.N.seed, put: (v) => { set.N.seed = v; }, help: 'A different random tape noise and dropouts (same amounts).' })));
    }
    stages.push(
      stageBox('L', home ? 'TV set decoder' : 'Monitor decoder', null, home ? 'The set\'s PAL decoder (single-chip decoder ICs): notch, chroma filter, delay line, sharpness.' : 'The studio monitor\'s PAL decoder.',
        choice('Decoder', [['PAL-D', 'PAL-D (delay line)'], ['PAL-S', 'PAL-S (simple, no delay line)']], () => L.decoder, (v) => { L.decoder = v; }, 'PAL-D averages two lines to cancel phase errors; PAL-S shows them as Hanover bars.', 'L.decoder'),
        slider({ key: 'L.phaseDeg', label: 'Phase error', unit: '°', min: -30, max: 30, step: 0.5, get: () => L.phaseDeg, put: (v) => { L.phaseDeg = v; }, help: 'A mistuned colour reference. PAL-D turns it into less saturation; PAL-S into Hanover bars.' }),
        slider({ key: 'L.notchDb', label: 'Notch depth', unit: 'dB', min: -40, max: -10, step: 1, get: () => L.notchDb, put: (v) => { L.notchDb = v; }, help: 'How much colour subcarrier is removed from the picture. Shallower = more dot pattern.' }),
        slider({ key: 'L.notchMHz', label: 'Notch width', unit: 'MHz', min: 1, max: 3, step: 0.05, get: () => L.notchMHz, put: (v) => { L.notchMHz = v; }, help: 'Wider = softer picture, less dot pattern.' }),
        slider({ key: 'L.chromaQ', label: 'Colour filter Q', min: 1, max: 5, step: 0.1, get: () => L.chromaQ, put: (v) => { L.chromaQ = v; }, help: 'Sharpness of the colour band-pass filter: higher = narrower colour, softer colour edges. 3 is the spec proposal for gap 23 (TDA8362 data sheet), pending MolkeFKIC\'s OK.' }),
        slider({ key: 'L.peaking', label: 'Sharpness', min: 0, max: 1, step: 0.01, get: () => L.peaking, put: (v) => { L.peaking = v; }, help: 'The set\'s sharpness control (peaking around 3.1 MHz).' }),
        slider({ key: 'L.chromaDelayNs', label: 'Colour delay', unit: 'ns', min: -200, max: 200, step: 5, get: () => L.chromaDelayNs, put: (v) => { L.chromaDelayNs = v; }, help: 'Colour arriving later than the picture detail.' })),
      stageBox('M', home ? 'Picture tube (home)' : 'Studio monitor', 'M', 'The picture tube: its gamma, room light on the glass, phosphor colours, overscan.',
        slider({ key: 'M.gamma', label: 'Display gamma', min: 2.2, max: 2.8, step: 0.01, get: () => M.gamma, put: (v) => { M.gamma = v; }, help: 'Effective gamma at mid grey. Built as a 2.5 tube law plus brightness (spec proposal for gap 25, pending MolkeFKIC\'s OK).' }),
        slider({ key: 'M.contrast', label: 'Contrast ratio', unit: ':1', min: 10, max: 400, step: 1, get: () => M.contrast, put: (v) => { M.contrast = v; }, help: 'White over black. Room light on the glass lifts the blacks: about 30:1 at home, 160:1 or more for a studio monitor.' }),
        slider({ key: 'M.overscan', label: 'Overscan', unit: '% per edge', min: 0, max: 10, step: 0.5, get: () => M.overscan, put: (v) => { M.overscan = v; }, help: 'How much of the picture edge the set hides behind its bezel.' }),
        choice('Phosphors', [['home', 'Home set (1986)'], ['ebu', 'EBU (studio monitor)']], () => M.phosphors, (v) => { M.phosphors = v; }, 'The colours of the tube\'s red, green and blue phosphors.', 'M.phosphors')));

    const out = el('fieldset', {}, el('legend', {}, 'Save this picture'),
      el('div', { class: 'keys col3' },
        el('button', { class: 'key red', title: 'Save the AFTER picture as a PNG (768 x 576, 4:3 square pixels), plus its Run Log', onclick: () => save('after') }, 'Save after'),
        el('button', { class: 'key', title: 'Save the BEFORE picture as a PNG, framed the same way', onclick: () => save('before') }, 'Save before'),
        el('button', { class: 'key', title: 'Save before and after side by side in one PNG', onclick: () => save('pair') }, 'Save pair'),
        el('button', { class: 'key dark', title: 'Save the Run Log: every setting, stage, source and stand-in used for this picture', onclick: () => saveLog() }, 'Run Log'),
        el('button', { class: 'key dark', title: 'Run the colour bar test: PAL encode and decode measured against BT.470', onclick: () => { status('MEASURING COLOUR BARS…'); send({ type: 'bars', job: ++job }); } }, 'Bars test'),
        el('button', { class: 'key dark', title: 'Measure the picture with the same numbers as Unity\'s Look Lab > Measure Game View (black level, percentiles, Lab, chroma, casts, sharpness), and compare it with reference frames', onclick: () => measureAfter() }, 'Measure'),
        el('button', { class: 'key dark', title: 'Make a 3D LUT (.cube for editing apps, plus a lookup strip PNG for Unity URP) holding the colour part of this look, measured through the whole chain', onclick: () => { if (lutBusy) lutCancel = true; else openLut(); } }, 'Make LUT'),
        el('button', { class: 'key dark', title: 'Put every control on this look back to the spec table\'s values', onclick: () => { per[path] = defaults(spec, path); set = per[path]; refreshConsole(); requestRender(true); } }, 'Reset look')));
    const parts: HTMLElement[] = [src, positionBox(), look, ...stages, out, unityBox(), extras.box()];
    if (clip) parts.push(exportBox(clip));
    parts.push(perfBox());
    con.replaceChildren(...parts);
  }

  // ---------- exporting a clip (desktop app) ----------
  function exportBox(c: Clip): HTMLElement {
    const frames = Math.max(1, Math.floor(c.fields / 2));
    const fs = el('fieldset', {}, el('legend', {}, 'Export the clip'));
    if (!bridge) {
      fs.append(el('div', { class: 'small' }, 'Video and image-sequence export runs in the desktop app (it has FFmpeg built in). Here you can still save single pictures above.'));
      return fs;
    }
    if (!ffmpegOk) fs.append(el('div', { class: 'small warn' }, `FFmpeg isn't working: ${ffmpegMsg}`));
    const put = <K extends keyof Export>(k: K) => (v: Export[K]) => { exp[k] = v; persist(); refreshConsole(); };
    fs.append(
      slider({ key: 'from', label: 'From frame', min: 0, max: frames - 1, step: 1, get: () => rangeFrom, put: (v) => { rangeFrom = Math.min(v, rangeTo - 1); },
        help: 'First PAL frame to export (25 a second).' }),
      slider({ key: 'to', label: 'To frame', min: 1, max: frames, step: 1, get: () => rangeTo, put: (v) => { rangeTo = Math.max(v, rangeFrom + 1); },
        help: 'Export stops before this frame. The whole clip is the default.' }),
      el('div', { class: 'small' }, `${rangeTo - rangeFrom} frames = ${((rangeTo - rangeFrom) / 25).toFixed(2)} s`),
      choice<Container>('Video format', Object.entries(CONTAINERS) as [Container, string][], () => exp.container, put('container'),
        `MP4 plays anywhere (H.264 by ${h264(encoders).name}). MOV ProRes keeps 10-bit quality for editing. MKV FFV1 loses nothing (big files).`),
      choice<OutSize>('Size', Object.entries(SIZES) as [OutSize, string][], () => exp.size, put('size'),
        '768 x 576 is the chain\'s own picture. 720 x 576 is real PAL with non-square pixels. The HD sizes upscale for YouTube and editing.'),
      choice<OutMotion>('Motion', Object.entries(MOTIONS) as [OutMotion, string][], () => exp.motion, put('motion'),
        '25i keeps true interlace (combing on a computer, right on a TV). 50p shows each field as its own frame, which is how motion looked on a TV. 25p is for film-style material.'),
      el('div', { class: 'keys col3' },
        toggleBtn('Sound', () => exp.sound, (v) => { exp.sound = v; persist(); }, c.audio ? 'Keep the original sound (sped up and pitched up for 24 fps film run at 25).' : 'This source has no sound.'),
        toggleBtn('Graphics card', () => useGpu, (v) => { perf.gpu = v; storePerf(perf); }, 'Run the PAL encoder, studio tape, transmitter, reception (and the deflector), home VHS and the decoder on the graphics card: the same result to rounding, much faster. Off = processor only (the reference engine).'),
        el('button', { class: 'key red', title: 'Pick where to save, then render every frame through the chain into one video file', disabled: exporting || !ffmpegOk, onclick: () => startExport('video') }, 'Export video')),
      choice<'png16' | 'exr'>('Image sequence', [['png16', 'PNG, 16-bit (sRGB)'], ['exr', 'EXR, half float (linear light off the screen)']], () => exp.seq, put('seq'),
        'One file per frame. PNG 16-bit for editing and compositing; EXR keeps the light off the tube in linear values (for measuring against Unity).'),
      el('div', { class: 'keys col3' },
        el('button', { class: 'key', title: 'Pick a folder, then write one picture per frame', disabled: exporting || (exp.seq === 'png16' && !ffmpegOk), onclick: () => startExport('seq') }, 'Export frames'),
        el('button', { class: 'key dark', title: 'Stop the export (what is written so far stays)', disabled: !exporting, onclick: () => { cancelFlag = true; } }, 'Cancel')),
      el('div', { class: 'small' }, `Renders on ${currentPerf().workers} processor threads${useGpu ? ', with the graphics card doing the PAL stages (the processor takes over if there is none)' : ''} (see Performance). A Run Log is saved beside every export.`));
    return fs;
  }

  // ---------- performance (speed only: the pictures are the same whatever these say) ----------
  function perfBox(): HTMLElement {
    const m = getMachine(), r = currentPerf();
    const fs = el('fieldset', {}, el('legend', {}, 'Performance'));
    fs.append(
      el('div', { class: 'small' }, `This computer: ${m.cpu ? `${m.cpu}, ` : ''}${m.threads} processor threads${m.totalGB ? `, ${Math.round(m.totalGB)} GB memory` : ''}. Threads, memory, the graphics card and the caches are set in SETTINGS › Performance.`),
      el('div', { class: 'small' }, `Now: ${r.workers} export thread${r.workers === 1 ? '' : 's'}, ${r.ramGB} GB, ${(r.cacheMB / 1024).toFixed(1)} GB kept for the preview.${r.limitedByRam ? ' More memory would allow more threads.' : ''} These change only the speed: every picture is the same, bit for bit.`),
      el('div', { class: 'keys col3' },
        el('button', { class: 'key', title: clip ? 'Run 50 frames of this clip from the current frame through the chain on every export thread, writing nothing, and show the speed and where the time goes' : 'Open a video or a capture folder first', disabled: !clip || exporting, onclick: () => runSpeedTest() }, speedBusy ? 'Stop test' : 'Speed test')),
      ...(speedText ? [el('pre', { class: 'small speed-result', style: 'white-space: pre-wrap' }, speedText)] : []));
    return fs;
  }
  async function runSpeedTest() {
    if (speedBusy) { speedCancel = true; return; }
    if (!clip) return;
    speedBusy = true; speedCancel = false; speedText = 'Starting…'; refreshConsole();
    try {
      const r = await speedTest(clip, structuredClone(withPlace(set)), clipFrame, 50, specJson as unknown as Spec, useGpu,
        (d, n) => status(`SPEED TEST: ${d} / ${n} FRAMES`), () => speedCancel);
      const rows = r.stages.sort((a, b) => b[1] - a[1]).map(([k, v]) => `  ${k.padEnd(40).slice(0, 40)} ${v.toFixed(0).padStart(6)} ms`);
      speedText = [`${r.frames} frames in ${r.seconds.toFixed(1)} s = ${r.fps.toFixed(2)} frames a second (${(r.fps / 25 * 100).toFixed(0)} % of real time) on ${r.workers} threads`,
        `One frame takes ${(r.perFrame / 1000).toFixed(2)} s on one thread. ${r.ran ? `Stages H to L ran on the ${r.ran}.` : ''}`,
        `A minute of video at this speed: about ${fmtTime(1500 / r.fps)}.`, 'Where one frame\'s time goes:', ...rows].join('\n');
      status(`SPEED TEST: ${r.fps.toFixed(2)} FRAMES A SECOND`);
    } catch (e) { speedText = `The speed test stopped: ${(e as Error).message}`; }
    finally { speedBusy = false; refreshConsole(); }
  }
  function toggleBtn(label: string, get: () => boolean, put: (v: boolean) => void, help: string) {
    const b = el('button', { class: 'key' + (get() ? ' on' : ''), title: help }, label) as HTMLButtonElement;
    b.onclick = () => { put(!get()); b.classList.toggle('on', get()); };
    return b;
  }
  async function startExport(kind: 'video' | 'seq') {
    if (!clip || !bridge || exporting) return;
    const base = stamp();
    let target: Parameters<typeof renderClip>[3];
    if (kind === 'video') {
      const ext = exp.container;
      const file = await exportPath(`${base}.${ext}`, { name: CONTAINERS[exp.container], extensions: [ext] }, 'Save the video');
      if (!file) return;
      target = { kind: 'video', file, container: exp.container, size: exp.size, motion: exp.motion, sound: exp.sound && !!clip.audio };
    } else {
      const folder = await exportFolder(base);
      if (!folder) return;
      target = { kind: exp.seq, folder, base };
    }
    exporting = true; cancelFlag = false; refreshConsole();
    progressEl.hidden = false; progressEl.textContent = 'Starting…';
    const t0 = performance.now();
    try {
      const r = await renderClip(clip, structuredClone(withPlace(set)), { from: rangeFrom, to: rangeTo }, target, specData, encoders,
        (p) => { progressEl.textContent = `${p.done} / ${p.total} frames · ${p.fps.toFixed(2)} frames a second · about ${fmtTime(p.eta)} left`; },
        () => cancelFlag, useGpu, (f) => extras.x(f));
      const logFile = target.kind === 'video' ? target.file.replace(/\.[^.\\/]+$/, '') + '_runlog.json' : `${target.folder}/${target.base}_runlog.json`;
      const log = { ...(r.log as object ?? {}), export: { ...target, range: { from: rangeFrom, to: rangeTo }, cancelled: cancelFlag, seconds: (performance.now() - t0) / 1000 } };
      await bridge.writeFile(logFile, new TextEncoder().encode(JSON.stringify(log, null, 1)));
      status(cancelFlag ? 'EXPORT STOPPED. THE FRAMES SO FAR ARE SAVED.' : `EXPORTED IN ${fmtTime((performance.now() - t0) / 1000)}: ${r.written}`, cancelFlag);
      if (!cancelFlag) void bridge.showInFolder(target.kind === 'video' ? target.file : `${target.folder}/`);
    } catch (e) {
      status(`Export failed: ${(e as Error).message}`, true);
    } finally {
      exporting = false; progressEl.hidden = true; refreshConsole();
    }
  }
  const fmtTime = (s: number) => !Number.isFinite(s) ? '…' : s < 60 ? `${Math.round(s)} s` : s < 3600 ? `${Math.floor(s / 60)} min ${Math.round(s % 60)} s` : `${Math.floor(s / 3600)} h ${Math.round((s % 3600) / 60)} min`;
  let frameTimer = 0;

  // ---------- presets ----------
  function presetBox() {
    const label = (p: Preset) => `${p.name} (${p.path === 'home' ? 'Home TV' : 'Studio master'})`;
    const samples = sampleLooks(spec);
    const pick = el('select', { title: 'Your saved looks, and the spec\'s sample looks. Picking one puts every control back the way it was saved.' },
      el('option', { value: '', textContent: presets.length ? '— pick a look —' : '— pick a sample look —' }),
      ...presets.map((p) => el('option', { value: p.name, textContent: label(p), selected: p.name === presetPick })),
      ...samples.map((p) => el('option', { value: p.name, textContent: p.name, selected: p.name === presetPick }))) as HTMLSelectElement;
    pick.onchange = () => {
      const p = presets.find((x) => x.name === pick.value) ?? samples.find((x) => x.name === pick.value);
      presetPick = pick.value;
      if (!p) return;
      path = p.path; per[path] = presetSettings(spec, p); set = per[path]; presetDraft = p.name;
      persist(); refreshConsole(); requestRender(true);
      status(`LOOK "${p.name.toUpperCase()}" LOADED`);
    };
    const name = el('input', { type: 'text', placeholder: 'Name for this look', value: presetDraft, maxLength: 60 }) as HTMLInputElement;
    name.oninput = () => { presetDraft = name.value; };
    const save = () => {
      const nm = cleanName(name.value);
      if (!nm) { status('Type a name for the look first.', true); name.focus(); return; }
      const replacing = presets.some((x) => x.name.toLowerCase() === nm.toLowerCase());
      presets = putPreset(presets, { name: nm, path, settings: structuredClone(set), saved: new Date().toISOString() });
      storePresets(presets); presetPick = nm; presetDraft = nm; refreshConsole();
      status(`LOOK "${nm.toUpperCase()}" ${replacing ? 'UPDATED' : 'SAVED'}`);
    };
    const del = () => {
      const p = presets.find((x) => x.name === presetPick);
      if (!p) { status('Pick a saved look to delete.', true); return; }
      presets = presets.filter((x) => x !== p); storePresets(presets); presetPick = ''; refreshConsole();
      status(`LOOK "${p.name.toUpperCase()}" DELETED (ITS FILE, IF YOU EXPORTED ONE, IS KEPT)`);
    };
    const exportFile = async () => {
      const p = presets.find((x) => x.name === presetPick);
      if (!p || !bridge) { status('Pick a saved look to export.', true); return; }
      const file = await exportPath(`${p.name}.tvlook.json`, { name: 'TV Chain look', extensions: ['json'] }, 'Export the look');
      if (!file) return;
      await bridge.writeFile(file, toFile(p, spec));
      status(`LOOK EXPORTED: ${file}`);
    };
    const importFile = async () => {
      if (!bridge) return;
      const file = await bridge.pickOpen({ title: 'Import a look', filters: [{ name: 'TV Chain look', extensions: ['json'] }] });
      if (file) void importLookPath(file);
    };
    return el('div', { class: 'presets' },
      el('label', { class: 'f' }, 'Saved looks', pick),
      el('div', { class: 'preset-row' }, name,
        el('button', { class: 'key', title: 'Save every control of this look (Studio master or Home TV) under this name. The same name replaces it.', onclick: save }, 'Save')),
      el('div', { class: 'keys col3' },
        el('button', { class: 'key dark', title: 'Delete the picked look from the app (sample looks stay)', disabled: !presets.some((x) => x.name === presetPick), onclick: del }, 'Delete'),
        el('button', { class: 'key dark', title: 'Save the picked look as a small .tvlook.json file, to keep or share', disabled: !presets.some((x) => x.name === presetPick) || !bridge, onclick: exportFile }, 'Export file'),
        el('button', { class: 'key dark', title: 'Load a .tvlook.json file into your saved looks', disabled: !bridge, onclick: importFile }, 'Import file')));
  }

  function setPath(p: Path) { path = p; set = per[p]; refreshConsole(); requestRender(true); }

  // ---------- saving ----------
  const stamp = () => {
    const base = (clip?.name || srcName || 'tvchain').replace(/[\\/:*?"<>|]+/g, '_').replace(/\.(exr|png|jpe?g|webp|bmp|mp4|mov|m4v|mkv|avi|mts|m2ts|mxf|webm|mpg|mpeg|dv|wmv|tiff?)$/i, '');
    return `${base}_${set.path === 'home' ? 'hometv' : 'studio'}`;
  };
  function blobOf(img: ImageData | HTMLCanvasElement): Promise<Blob> {
    const c = img instanceof HTMLCanvasElement ? img : (() => { const k = document.createElement('canvas'); k.width = img.width; k.height = img.height; k.getContext('2d')!.putImageData(img, 0, 0); return k; })();
    return new Promise((res) => c.toBlob((b) => res(b!), 'image/png'));
  }
  /** save through the FILE menu's output folder (desktop) or the downloads folder (browser) */
  async function download(blob: Blob, name: string) {
    try { const where = await saveOut(blob, name); if (where) status(`SAVED ${name.toUpperCase()} · ${where}`); return where; }
    catch (e) { status(`Couldn't save ${name}: ${(e as Error).message}`, true); return ''; }
  }
  async function save(what: 'after' | 'before' | 'pair') {
    if (!afterData || !beforeData) return status('Nothing rendered yet.', true);
    if (what === 'pair') {
      const c = document.createElement('canvas'); c.width = 768 * 2 + 16; c.height = 576;
      const cg = c.getContext('2d')!; cg.fillStyle = '#000'; cg.fillRect(0, 0, c.width, c.height);
      cg.putImageData(beforeData, 0, 0); cg.putImageData(afterData, 768 + 16, 0);
      if (!await download(await blobOf(c), stamp() + '_before_after.png')) return;
    } else if (!await download(await blobOf(what === 'after' ? afterData : beforeData), `${stamp()}_${what}.png`)) return;
    if (what !== 'before') await saveLog();
  }
  async function saveLog() {
    if (!lastLog) return status('Nothing rendered yet.', true);
    await download(new Blob([JSON.stringify(lastLog, null, 1)], { type: 'application/json' }), stamp() + '_runlog.json');
  }

  // ---------- the Unity model ----------
  const lookIn = el('input', { type: 'file', accept: '.json,application/json', hidden: true }) as HTMLInputElement;
  const lutIn = el('input', { type: 'file', accept: 'image/png', hidden: true }) as HTMLInputElement;
  document.body.append(lookIn, lutIn);
  lookIn.onchange = async () => {
    const f = lookIn.files?.[0]; lookIn.value = '';
    if (!f) return;
    try {
      unityLook = readLookFile(JSON.parse(await f.text()));
      unityLut = null; unityLutName = ''; unityBmp?.close(); unityBmp = null; unityData = null; unityText = '';
      unityOn = true; refreshConsole(); requestUnity(true);
    } catch (e) { status(`That look file couldn't be read: ${(e as Error).message}`, true); }
  };
  lutIn.onchange = async () => {
    const f = lutIn.files?.[0]; lutIn.value = '';
    if (!f) return;
    try {
      const d = await pixelsOf(f);
      unityLut = fromStrip(d.data, d.width, d.height); unityLutName = f.name;
      refreshConsole(); if (unityOn) requestUnity(true);
    } catch (e) { status(`That LUT couldn't be read: ${(e as Error).message}`, true); }
  };
  function requestUnity(force = false) {
    if (!unityLook || !srcId || loadedId !== srcId) return;
    // it only depends on the picture, the look, and how the chain frames it: don't redo it for every slider move
    const key = `${srcId}|${set.framing}|${set.on.M ? set.M.overscan : 0}|${JSON.stringify(place)}`;
    if (!force && key === unityKey && unityBmp) return;
    unityKey = key;
    unityJob = -(Math.abs(unityJob) + 1); // its own (negative) numbers, so it never mixes with picture renders
    status('WORKING OUT THE UNITY MODEL…');
    send({ type: 'unity', job: unityJob, id: srcId, look: unityLook, lut: unityLut, settings: withPlace(set) });
  }
  function unityBox(): HTMLElement {
    const fs = el('fieldset', {}, el('legend', {}, 'Unity model (the game\'s look)'),
      el('div', { class: 'small' }, 'Runs the same picture through the game\'s own Broadcast look (a copy of the game\'s shader maths) so you can wipe between what the game does and what the TV chain says it should look like, and measure both.'),
      el('div', { class: 'keys col3' },
        el('button', { class: 'key', title: 'Open a look file exported from Unity (Unity > Look Lab > Broadcast > Export Look File), e.g. Profile_8b.look.json', onclick: () => lookIn.click() }, 'Open look file'),
        toggleBtn('Show on wipe', () => unityOn, (v) => { unityOn = v && !!unityLook; refreshConsole(); if (unityOn && !unityBmp) requestUnity(); draw(); }, 'Left of the wipe: the Unity model instead of BEFORE. Right: the TV chain.'),
        el('button', { class: 'key dark', title: 'Measure the Unity model picture (and its ΔE2000 against the TV chain picture)', onclick: () => measureUnity() }, 'Measure it')));
    if (unityLook) {
      fs.append(el('div', { class: 'small' }, `Look: ${unityLook.name}`));
      if (unityLook.lutPath) fs.append(el('div', { class: 'keys col3' },
        el('button', { class: 'key dark', title: `The look uses a Color Lookup texture (${unityLook.lutPath}). Open that PNG from the Unity project to include it.`, onclick: () => lutIn.click() }, unityLut ? 'Change LUT' : 'Open its LUT'),
        el('div', { class: 'small' }, unityLut ? `${unityLutName} (${unityLut.n})` : `needs ${unityLook.lutPath.split('/').pop()}`)));
      if (unityText) fs.append(el('div', { class: 'small', style: 'white-space: pre-line' }, unityText));
    }
    return fs;
  }
  function measureUnity() {
    if (!unityData) return status('Open a look file first (and wait for the Unity model).', true);
    const col: Col = measure(unityData.data, unityData.width, unityData.height, `Unity: ${unityLook?.name ?? ''}`);
    if (afterData) col.deltaE = deltaE(afterData.data, unityData.data, unityData.width, unityData.height);
    cols.push(col); showMeasure();
  }

  // ---------- LUT export ----------
  const lutPanel = el('div', { class: 'help-panel bars-panel', hidden: true });
  document.body.append(lutPanel);
  let lutSize = 32, lutBusy = false, lutCancel = false;
  function openLut() {
    const sel = el('select', { title: 'How many steps along each of red, green and blue' },
      ...LUT_SIZES.map(([n, t]) => el('option', { value: String(n), textContent: t, selected: n === lutSize }))) as HTMLSelectElement;
    const info = el('div', { class: 'small' });
    const say = () => { lutSize = Number(sel.value); info.textContent = `${lutSize} x ${lutSize} x ${lutSize} = ${lutSize ** 3} colours, ${lutChunks(lutSize)} renders.`; };
    sel.onchange = say; say();
    lutPanel.replaceChildren(
      el('h2', {}, 'MAKE A LUT'),
      el('p', {}, 'A LUT is a colour lookup table: for every colour going in, the colour that comes out. This one is measured: every colour of the table goes through the whole chain as a flat patch, and the middle of the patch is read back. So it holds what this look does to colour and tone (camera, tape, PAL, transmission, the set and the tube).'),
      el('p', {}, 'It can\'t hold anything spatial or random: sharpness, noise, dot crawl, ghosts, dropouts. Those are switched off while it is measured and listed in the file. It also stops at the screen\'s white: the knee and clip for brighter light are only in the full chain.'),
      el('p', {}, 'You get two files: a .cube (Resolve, Premiere, Photoshop, Lightroom profiles) and a lookup strip PNG for Unity URP\'s Color Lookup. In Unity, import the PNG with sRGB (Color Texture) off, Compression None, Generate Mip Maps off, Wrap Mode Clamp, Filter Bilinear; URP\'s LUT size must match (32).'),
      el('label', {}, 'Size ', sel), info,
      el('div', { class: 'keys col3' },
        el('button', { class: 'key red', onclick: () => { lutPanel.hidden = true; void runLut(lutSize); } }, 'Make it'),
        el('button', { class: 'key', onclick: () => { lutPanel.hidden = true; } }, 'Close')));
    lutPanel.hidden = false;
  }
  async function runLut(n: number) {
    if (lutBusy) { lutCancel = true; return; }
    lutBusy = true; lutCancel = false;
    const t0 = performance.now(), name = stamp();
    try {
      const r = await makeLut(structuredClone(set), n, specData,
        (d, t) => status(`MAKING LUT ${n}: ${d} / ${t} RENDERS (PRESS MAKE LUT AGAIN TO STOP)`), () => lutCancel, useGpu);
      if (!r) { status('LUT STOPPED.', true); return; }
      const notes = [
        'Made by MolkeFKIC Studio TV Chain, measured through the whole chain (one flat patch per entry).',
        `Look: ${set.path === 'home' ? 'Home TV' : 'Studio master'}. Input: sRGB scene picture (0-1 = black to the screen's white). Output: sRGB, what the screen shows.`,
        'Holds colour and tone only. Switched off while measuring: ' + (r.neutralised.join('; ') || 'nothing') + '.',
        'Light above scene white 1.0 (the knee and clip) is not in a LUT; use the full chain for that.',
      ];
      void download(new Blob([toCube(r.table, n, `${name} TV Chain`, notes)], { type: 'text/plain' }), `${name}_lut${n}.cube`);
      const st = toStrip(r.table, n);
      void download(await blobOf(new ImageData(st.data, st.width, st.height)), `${name}_urp${n}.png`);
      status(`LUT ${n} MADE IN ${fmtTime((performance.now() - t0) / 1000)} (CHECK YOUR DOWNLOADS FOLDER)`);
    } catch (e) {
      status(`LUT failed: ${(e as Error).message}`, true);
    } finally { lutBusy = false; }
  }

  // ---------- bars test result ----------
  const barsPanel = el('div', { class: 'help-panel bars-panel', hidden: true });
  document.body.append(barsPanel);
  function showBars(r: { checks: { name: string; measured: number; target: number; tol: number; unit: string; basis: string; pass: boolean }[] }) {
    const ok = r.checks.filter((c) => c.pass).length;
    const rows = r.checks.map((c) => el('tr', { class: c.pass ? '' : 'fail' }, el('td', {}, c.pass ? 'PASS' : 'FAIL'), el('td', {}, c.name),
      el('td', {}, `${+c.measured.toFixed(4)} ${c.unit}`), el('td', {}, `${+c.target.toFixed(4)} ± ${+c.tol.toFixed(4)}`), el('td', { class: 'small' }, c.basis)));
    barsPanel.replaceChildren(
      el('h2', {}, 'COLOUR BAR TEST'),
      el('p', {}, `${ok} of ${r.checks.length} checks pass. Colour bars go through the PAL encoder and the studio decoder; every number is measured off the signal. "BT.470" rows use the standard's own tolerance; the others say they are ours.`),
      el('table', { class: 'bars-table' }, ...rows),
      el('div', { class: 'keys col3' }, el('button', { class: 'key', onclick: () => { barsPanel.hidden = true; } }, 'Close')));
    barsPanel.hidden = false;
    status(`BARS TEST: ${ok} OF ${r.checks.length} PASS`, ok !== r.checks.length);
  }
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !barsPanel.hidden) barsPanel.hidden = true; if (e.key === 'Escape' && !lutPanel.hidden) lutPanel.hidden = true; });

  // ---------- look measurements (the same numbers as Unity's Measure Game View, measurement-checks.md) ----------
  const measPanel = el('div', { class: 'help-panel bars-panel meas-panel', hidden: true });
  document.body.append(measPanel);
  type Col = MetricSet & { ref?: boolean; deltaE?: { deltaE2000Mean: number; deltaE2000P95: number } };
  const cols: Col[] = [];
  const refIn = el('input', { type: 'file', accept: 'image/png,image/jpeg', multiple: true, hidden: true }) as HTMLInputElement;
  document.body.append(refIn);
  let refAverage = false;
  async function pixelsOf(file: File) {
    const bmp = await createImageBitmap(file);
    const c = new OffscreenCanvas(bmp.width, bmp.height), g = c.getContext('2d')!;
    g.drawImage(bmp, 0, 0); bmp.close();
    return g.getImageData(0, 0, c.width, c.height);
  }
  refIn.onchange = async () => {
    const files = Array.from(refIn.files ?? []); refIn.value = '';
    if (!files.length) return;
    status(`MEASURING ${files.length} REFERENCE FRAME${files.length > 1 ? 'S' : ''}…`);
    const sets: MetricSet[] = [];
    for (const f of files) { try { const d = await pixelsOf(f); sets.push(measure(d.data, d.width, d.height, 'Ref: ' + f.name.replace(/\.[^.]+$/, ''))); } catch { /* not a picture */ } }
    if (!sets.length) return status('No PNG or JPEG pictures could be read.', true);
    if (refAverage && sets.length > 1) cols.push({ ...average(sets, `Ref: average of ${sets.length}`), ref: true });
    else for (const s of sets) cols.push({ ...s, ref: true });
    showMeasure(); status(`MEASURED ${sets.length} REFERENCE FRAME${sets.length > 1 ? 'S' : ''}`);
  };
  function measureAfter(which: 'after' | 'before' = 'after') {
    const d = which === 'after' ? afterData : beforeData;
    if (!d) return status('Nothing rendered yet.', true);
    const name = `${which === 'after' ? 'After' : 'Before'}: ${presetLabel()}`;
    const col: Col = measure(d.data, d.width, d.height, name);
    if (which === 'after' && beforeData) col.deltaE = deltaE(beforeData.data, d.data, d.width, d.height);
    cols.push(col); showMeasure();
  }
  function presetLabel() { const f = (lastLog?.source as Record<string, unknown> | undefined)?.file; return `${set.path === 'home' ? 'Home TV' : 'Studio master'} ${set.year}${f ? ', ' + String(f).split(/[\\/]/).pop() : ''}`; }
  function measureJson() {
    const sets: Record<string, unknown> = {};
    cols.forEach((c, i) => {
      const o: Record<string, unknown> = { source: c.source, frames: c.frames };
      for (const id of METRIC_IDS) o[id] = c[id] === null ? null : +(c[id] as number).toFixed(4);
      if (c.deltaE) { o.deltaE2000Mean = +c.deltaE.deltaE2000Mean.toFixed(4); o.deltaE2000P95 = +c.deltaE.deltaE2000P95.toFixed(4); }
      sets[`${i + 1}`] = o;
    });
    return { format: 'molkefkic-tvchain-measurements', version: 1, date: new Date().toISOString(), definitions: DEFINITIONS,
      note: 'Each set is a look-file metricSet (look-file.schema.json $defs/metricSet). deltaE2000 = before vs after of the same render; on a Unity column, the Unity model vs the TV chain picture.', sets };
  }
  function showMeasure() {
    const ref = cols.find((c) => c.ref);
    const fmt = (v: number | null, dp: number) => v === null ? '-' : v.toFixed(dp);
    const head = el('tr', {}, el('td', {}, ''), ...cols.map((c, i) => el('td', { class: 'meas-head' }, c.source ?? '',
      el('button', { class: 'nudge', title: 'Remove this column', onclick: () => { cols.splice(i, 1); showMeasure(); } }, '×'))));
    const rows = METRIC_ROWS.map(([label, ids, dp]) => el('tr', {}, el('td', {}, label), ...cols.map((c) => {
      const bad = ref && c !== ref && ids.some((id) => within(id, c[id], ref[id]) === false);
      return el('td', { class: bad ? 'fail' : '', title: ref && c !== ref ? `against ${ref.source}` : '' }, ids.map((id) => fmt(c[id], dp)).join(label.startsWith('Cast') ? ', ' : ' / '));
    })));
    rows.push(el('tr', {}, el('td', { title: 'After columns: before against after. Unity columns: the Unity model against the TV chain picture.' }, 'ΔE2000 mean / 95 % (before → after; Unity ↔ chain)'), ...cols.map((c) => el('td', {}, c.deltaE ? `${c.deltaE.deltaE2000Mean.toFixed(2)} / ${c.deltaE.deltaE2000P95.toFixed(2)}` : '-'))));
    rows.push(el('tr', {}, el('td', {}, 'Size (frames)'), ...cols.map((c) => el('td', {}, `${c.width} x ${c.height} (${c.frames})`))));
    measPanel.replaceChildren(
      el('h2', {}, 'LOOK MEASUREMENTS'),
      el('p', {}, 'The same numbers as Unity\'s Look Lab > Measure Game View, worked out the same way on the 8-bit picture. With a reference frame in the table, numbers outside the tolerance in measurement-checks.md show in red.'),
      cols.length ? el('div', { class: 'meas-scroll' }, el('table', { class: 'bars-table meas-table' }, head, ...rows)) : el('p', { class: 'small' }, 'Nothing measured yet.'),
      el('div', { class: 'keys col3' },
        el('button', { class: 'key red', title: 'Measure the AFTER picture of the current render (and the before-to-after ΔE2000)', onclick: () => measureAfter('after') }, 'Add after'),
        el('button', { class: 'key', title: 'Measure the BEFORE picture of the current render', onclick: () => measureAfter('before') }, 'Add before'),
        el('button', { class: 'key', title: 'Measure the Unity model picture and its ΔE2000 against the TV chain', onclick: () => measureUnity() }, 'Add Unity'),
        el('button', { class: 'key', title: 'One or more reference stills (PNG or JPEG), one column each', onclick: () => { refAverage = false; refIn.click(); } }, 'Reference frames'),
        el('button', { class: 'key', title: 'Several reference stills averaged into one column, like Unity\'s "Reference folder (averaged)"', onclick: () => { refAverage = true; refIn.click(); } }, 'Reference average'),
        el('button', { class: 'key dark', title: 'Copy a text report (the same layout as Unity\'s) to paste to Claude', onclick: () => { navigator.clipboard?.writeText(report(cols, `TV Chain measurement, ${new Date().toISOString().slice(0, 16)}`)).then(() => status('REPORT COPIED'), () => status('Could not copy.', true)); } }, 'Copy report'),
        el('button', { class: 'key dark', title: 'Save every column as JSON (look-file metric sets)', onclick: () => download(new Blob([JSON.stringify(measureJson(), null, 1)], { type: 'application/json' }), stamp() + '_measurements.json') }, 'Save .json'),
        el('button', { class: 'key dark', onclick: () => { cols.length = 0; showMeasure(); } }, 'Clear'),
        el('button', { class: 'key', onclick: () => { measPanel.hidden = true; } }, 'Close')),
      el('p', { class: 'small' }, DEFINITIONS));
    measPanel.hidden = false;
  }
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !measPanel.hidden) measPanel.hidden = true; });

  // ---------- "Add to edit": the loaded picture into the EDIT tab ----------
  async function sendToEdit() {
    const pic = isIdentityPlace(place) ? undefined : { place: { ...place } };
    try {
      let msg: string;
      if (clip && probe) msg = await addToEdit({ kind: 'video', name: clip.name, path: videoPath, pic, rate, motion });
      else if (clip && clip.kind === 'capture' && bridge) {
        const dir = recentCaptureDir;
        if (!dir) return status('Open the capture folder from the FILE menu or Open capture in the desktop app to add it to the edit.', true);
        msg = await addToEdit({ kind: 'capture', name: clip.name, path: dir, pic });
      } else if (stillFile) {
        const p = bridge?.pathOf(stillFile) || stillPath;
        msg = await addToEdit(p ? { kind: 'photo', name: stillFile.name, path: p, pic } : { kind: 'photo', name: stillFile.name, files: [{ name: stillFile.name, data: new Uint8Array(await stillFile.arrayBuffer()) }], pic });
      } else return status('Open a video, photo or capture first (test signals are in the EDIT tab\'s generators).', true);
      status(msg);
    } catch (e) { status(`Couldn't add it to the edit: ${(e as Error).message}`, true); }
  }

  // ---------- M6 extras (src/chain/extras/): additive, off by default ----------
  const extras = createExtras({
    el, shipped: SHIPPED, spec: () => specData,
    useSpec: (s: Spec) => { if (s === specData) return; specData = s; spec = new SpecTable(s); send({ type: 'spec', spec: s }); refreshConsole(); requestRender(true); },
    settings: () => set, lookName: () => presetPick || presetLabel(), status, requestRender,
    refresh: () => refreshConsole(), useGpu: () => useGpu, ffmpegOk: () => ffmpegOk, encoders: () => encoders,
    showSignal: (title, rgb) => { clip = null; probe = null; refreshConsole(); const id = newSource(title); send({ type: 'custom', id, title, rgb }, [rgb.r.buffer, rgb.g.buffer, rgb.b.buffer]); },
  });

  refreshConsole();
  return {
    refresh() { draw(); },
    /** what the EDIT tab needs: this tab's look, and the machine's facts */
    editHost: (showMode: (m: string) => void): EditHost => ({
      spec: specJson as unknown as Spec, settings: () => set, lookName: () => presetPick || presetLabel(), useGpu: () => useGpu,
      ffmpegOk: () => ffmpegOk, encoders: () => encoders, showMode }),
    /** a picture made as a signal elsewhere (the HOME COMPUTER tab): shown through the current look, like the test signals */
    custom(title: string, rgb: Planes) { clip = null; probe = null; refreshConsole(); const id = newSource(title); send({ type: 'custom', id, title, rgb }, [rgb.r.buffer, rgb.g.buffer, rgb.b.buffer]); },
    /** for test scripts */
    test: { signal, setPath, get settings() { return set; }, get log() { return lastLog; }, openFile, setWipe, get busy() { return busy; } },
  };
}
