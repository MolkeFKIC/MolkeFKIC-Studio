// CAMCORDER tab: a 1985-95 home video camera. Open a picture, a video or a capture folder (or use the test scene),
// pick a camcorder type, set the light, the autos, the zoom and the clock, arrange its on-screen display right on
// the picture (drag to move, drag the corner or scroll to scale), and export a video, a picture, the display alone
// for Unity, or send the clip to the EDIT tab. The engine runs in a worker (worker.ts); this file draws and listens.
import specData from '../../docs/tv-chain-spec.json';
import type { Spec } from '../chain/spec';
import { SpecTable } from '../chain/spec';
import { LinearImage, readExr } from '../chain/exr';
import { srgbDecode, visible, OUT_W, OUT_H } from '../chain/display';
import { Clip, videoClip, captureClip, CONTAINERS, SIZES, MOTIONS, Container, OutSize, OutMotion, VideoExport } from '../chain/media';
import { bridge, Probe } from '../desktop/bridge';
import { H601 } from '../chain/pal';
import { PIC_W } from '../chain/camera';
import { noteRecent, registerOpener } from '../files';
import { saveOut, exportPath } from '../desktop/save';
import { addToEdit } from '../edit/inbox';
import { zip } from '../paint/zip';
import { cspec, cstandIns } from './cspec';
import { CamSettings, STYLES, FORMATS, Format, OSD, OSD_IDS, OsdId, Where, camDefaults, applyStyle, mergeCam, styleOf, osdDefaults, DateFmt, View } from './models';
import { controlAt, sceneStats, SceneStats, FrameControl } from './autos';
import { osdLayout, LAYOUT_FORMAT } from './layout';
import { drawOsd, Box, dateText, timeText } from './osd';
import { renderCamClip, renderCamTape, runShots, soundInWorker, osdFrames, CamSource, TapeShot, makeCamSound, TapePlay, playFrames as tapePlayFrames } from './media';
import { PlaybackPlan, PLAYBACK_DEFAULT, Moment, MomentKind, BlankKind } from './playback';
import { sampleLooks, loadPresets, presetSettings } from '../chain/presets';
import { testScene } from './scene';
import type { ToCamWorker, FromCamWorker } from './worker';
import CamWorker from './worker?worker&inline';
import { History, historyList } from '../ui/history';
import { layerList, LayerRow } from '../ui/layerlist';
import { Shape, Drag, setCorners, corners, handles, startDrag, dragTo, dragChanged } from '../ui/transform';
import { tabStatus } from '../log';

const STORE = 'fkic.camcorder';
const VIDEO_EXT = /\.(mp4|mov|m4v|mkv|avi|mts|m2ts|mxf|webm|mpg|mpeg|dv|wmv)$/i;
const tvSpec = new SpecTable(specData as unknown as Spec);

export function startCamcorder(root: HTMLElement) {
  // ---------- state ----------
  let cam: CamSettings = camDefaults();
  let ui = { showBoxes: true, before: false, selected: 'date' as OsdId,
    exp: { container: 'mp4' as Container, size: 'sq768' as OutSize, motion: '25i' as OutMotion, sound: true, from: 0, seconds: 10 } };
  try { const s = JSON.parse(localStorage.getItem(STORE) || '{}'); if (s.cam) cam = mergeCam(s.cam); if (s.ui) ui = { ...ui, ...s.ui, exp: { ...ui.exp, ...s.ui.exp } }; } catch { /* */ }
  const persist = () => { try { localStorage.setItem(STORE, JSON.stringify({ cam, ui })); } catch { /* */ } };

  let srcName = 'test scene', still: LinearImage | null = null, stats: SceneStats | null = null, stillId = 0;
  let clip: Clip | null = null, probe: Probe | null = null, clipPath = '';
  let lastCtl: FrameControl | null = null, lastLog: Record<string, unknown> | null = null;
  let afterImg: ImageData | null = null, beforeImg: ImageData | null = null;
  let job = 0, busy = false, queued = false, exporting = false, cancelFlag = false, lastExport = '';
  let encoders: string[] = [];
  bridge?.mediaInfo().then((m) => { encoders = m.encoders; }).catch(() => { /* */ });

  const worker: Worker = new CamWorker();
  worker.postMessage({ type: 'spec', spec: specData } as ToCamWorker);
  worker.onmessage = (e: MessageEvent<FromCamWorker>) => {
    const m = e.data; busy = false;
    if (m.type === 'error') status(`ENGINE ERROR · ${m.message}`, true);
    else if (m.job === job) {
      afterImg = new ImageData(new Uint8ClampedArray(m.after!), OUT_W, OUT_H);
      beforeImg = m.before ? new ImageData(new Uint8ClampedArray(m.before), OUT_W, OUT_H) : null;
      lastLog = m.log; draw();
      const c = lastCtl!;
      status(`${styleOf(cam.style).name.toUpperCase()} · ${FORMATS[cam.format].label.toUpperCase()} · ${c.t.toFixed(2)} S · ${dateText(cam, c.t)} ${timeText(cam, c.t)}${c.gainDb > 0.5 ? ` · GAIN +${c.gainDb.toFixed(0)} DB` : ''}${c.lowLight ? ' · LOW LIGHT' : ''}${c.blur > 0.15 ? ' · FOCUS HUNTING' : ''} · ${Math.round(m.ms)} MS`);
    }
    if (queued) { queued = false; void requestRender(); }
  };
  const send = (m: ToCamWorker, t: Transferable[] = []) => worker.postMessage(m, t);
  const clipSeconds = () => clip ? Math.max(0.04, clip.fields / 50) : cam.clipSeconds;

  async function requestRender() {
    if (playing) stopPlay();
    persist();
    if (busy) { queued = true; return; }
    busy = true; job++;
    const my = job;
    try {
      let a: LinearImage | undefined, b: LinearImage | undefined, st = stats;
      if (clip) {
        const f = Math.min(Math.floor(clip.fields / 2) - 1, Math.round(cam.time * 25));
        const rd = await clip.reader(f * 2, 2);
        const x = await rd.next(), y = await rd.next(); rd.close();
        if (!x) throw new Error('could not read that frame');
        a = x; b = clip.interlacedSource && y && y !== x ? y : undefined; st = sceneStats(x);
      }
      if (!st) { busy = false; return; }
      const ctl = controlAt(cam, st, cam.time, clipSeconds());
      lastCtl = ctl;
      const t: Transferable[] = [];
      if (a) { t.push(a.r.buffer, a.g.buffer, a.b.buffer); if (b) t.push(b.r.buffer, b.g.buffer, b.b.buffer); }
      send({ type: 'frame', job: my, frame: Math.round(cam.time * 25), cam: structuredClone(cam), ctl, a, b, stillId: a ? undefined : stillId, want: { preview: true } }, t);
      status('RENDERING…');
    } catch (e) { busy = false; status(`Couldn't read the picture: ${(e as Error).message}`, true); }
  }

  // ---------- small DOM helpers (shared class names: docs/app/ui-theme-and-layout-kit.md) ----------
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}, ...kids: (Node | string)[]) => {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
      if (k === 'class') n.className = String(v);
      else if (k.startsWith('on')) n.addEventListener(k.slice(2), v as EventListener);
      else if (k in n && k !== 'list') (n as unknown as Record<string, unknown>)[k] = v;
      else n.setAttribute(k, String(v));
    }
    n.append(...kids);
    return n;
  };
  const tip = (help: string, id?: string) => (id ? `${help}\n\n${cspec.describe(id)}` : help);
  type Num = { label: string; min: number; max: number; step: number; get: () => number; put: (v: number) => void; help: string; unit?: string; id?: string; rebuild?: boolean };
  function slider(n: Num) {
    const range = el('input', { type: 'range', min: n.min, max: n.max, step: n.step, value: n.get() }) as HTMLInputElement;
    const box = el('input', { type: 'number', min: n.min, max: n.max, step: n.step, value: +n.get().toFixed(4) }) as HTMLInputElement;
    const apply = (v: number) => {
      if (!Number.isFinite(v)) return;
      v = Math.min(n.max, Math.max(n.min, v));
      if (v !== n.get()) hist.once(n.label);
      n.put(v); range.value = String(v); box.value = String(+v.toFixed(4)); void requestRender(); if (n.rebuild) refreshConsole();
    };
    range.oninput = () => apply(Number(range.value));
    box.onchange = () => apply(Number(box.value));
    const nudge = (d: number) => apply(+(n.get() + d * n.step).toFixed(6));
    return el('label', { class: 'f slider', title: tip(n.help, n.id) }, `${n.label}${n.unit ? ` (${n.unit})` : ''}`,
      el('span', { class: 'slider-row' },
        el('button', { class: 'nudge', title: `One step down (${n.step})`, onclick: (e: Event) => { e.preventDefault(); nudge(-1); } }, '−'), range,
        el('button', { class: 'nudge', title: `One step up (${n.step})`, onclick: (e: Event) => { e.preventDefault(); nudge(1); } }, '+'), box));
  }
  function toggle(label: string, get: () => boolean, put: (v: boolean) => void, help: string, id?: string, rebuild = false) {
    const b = el('button', { class: 'key' + (get() ? ' on' : ''), title: tip(help, id) }, label) as HTMLButtonElement;
    b.onclick = () => { hist.push(label); put(!get()); b.classList.toggle('on', get()); void requestRender(); if (rebuild) refreshConsole(); };
    return b;
  }
  function choice<T extends string>(label: string, opts: [T, string][], get: () => T, put: (v: T) => void, help: string, id?: string, rebuild = false) {
    const s = el('select', { title: tip(help, id) }, ...opts.map(([v, t]) => el('option', { value: v, textContent: t, selected: v === get() }))) as HTMLSelectElement;
    s.onchange = () => { hist.push(label); put(s.value as T); void requestRender(); if (rebuild) setTimeout(refreshConsole, 0); };
    return el('label', { class: 'f', title: tip(help, id) }, label, s);
  }
  const box = (legend: string, ...kids: (Node | string)[]) => el('fieldset', {}, el('legend', {}, legend), ...kids);
  const hint = (t: string) => el('div', { class: 'hint' }, t);

  // ---------- layout ----------
  const canvas = el('canvas', { width: OUT_W, height: OUT_H, tabIndex: 0, 'aria-label': 'Camcorder picture: drag an indicator to move it, drag its corner or scroll to scale it' }) as HTMLCanvasElement;
  const g = canvas.getContext('2d')!;
  const stage = el('div', { class: 'chain-view' }, canvas);
  const monitor = el('div', { class: 'monitor chain-monitor cam-monitor' }, stage);
  const statusEl = el('div', { class: 'panel-display' }, 'THE TEST SCENE IS LOADED. OPEN A PICTURE OR VIDEO (OR DROP ONE HERE).');
  const status = (msg: string, warn = false) => tabStatus(statusEl, 'CAMCORDER', msg, warn);
  // the shared undo / History (same as PAINT, EDIT and CAPTION): a step is the camcorder's settings as they were
  const hist = new History<{ label: string; s: string }>({
    take: (label) => ({ label, s: JSON.stringify({ cam, plan, routeName }) }),
    put: (x) => { const o = JSON.parse(x.s); cam = mergeCam(o.cam); Object.assign(plan, o.plan); routeName = o.routeName; syncKeys(); buildTimeRow(); refreshConsole(); void requestRender(); persist(); },
    depth: () => 200, say: (m) => status(m.toUpperCase()),
  });
  let histUi: ReturnType<typeof historyList> | null = null;
  /** UI only (never saved, never in an export): indicators you've locked so a drag on the picture can't move them */
  const locked = new Set<OsdId>();
  const progressEl = el('div', { class: 'panel-display', hidden: true }, '');
  const viewKeys = ([['tv', 'Home TV'], ['viewfinder', 'Viewfinder'], ['signal', 'Signal']] as [View, string][]).map(([v, t]) =>
    el('button', { class: 'key dark' + (cam.view === v ? ' on' : ''), title: { tv: 'The tape played back on a home TV (through the TV Chain\'s PAL decoder and picture tube)', viewfinder: 'What you saw through the camcorder: the live camera with every indicator', signal: 'The played-back signal shown directly, no TV set' }[v],
      onclick: () => { cam.view = v; syncKeys(); void requestRender(); } }, t) as HTMLButtonElement);
  const beforeKey = el('button', { class: 'key dark', title: 'Show the picture before the camcorder (B)', onclick: () => { ui.before = !ui.before; syncKeys(); draw(); } }, 'Before') as HTMLButtonElement;
  const boxesKey = el('button', { class: 'key dark', title: 'Show the outline of every indicator so you can drag it, even ones not shown in this view (H)', onclick: () => { ui.showBoxes = !ui.showBoxes; syncKeys(); draw(); persist(); } }, 'Handles') as HTMLButtonElement;
  // ---------- Play: the shot rendered once, then played at 25 frames a second (with the camcorder sound for a still) ----------
  const playKey = el('button', { class: 'key dark', title: 'Play the shot (Space). The first time it renders every frame (you see them arrive), then it plays at full speed and loops. Changing anything stops it.', onclick: () => (playing ? stopPlay() : startPlay()) }, '▶ Play') as HTMLButtonElement;
  let playing = false, playFrames: ImageData[] = [], playSig = '', playStop = false, playRaf = 0, playCtx: AudioContext | null = null, playSrc: AudioBufferSourceNode | null = null, playAudio: AudioBuffer | null = null;
  const sigOf = () => JSON.stringify({ c: { ...cam, time: 0 }, s: clip ? clipPath || srcName : `${stillId}` });
  function stopPlay() {
    playing = false; playStop = true; cancelAnimationFrame(playRaf);
    try { playSrc?.stop(); } catch { /* */ } playSrc = null;
    playKey.textContent = '▶ Play'; playKey.classList.remove('on');
  }
  async function startPlay() {
    if (playing || exporting) return;
    playing = true; playStop = false; playKey.textContent = '■ Stop'; playKey.classList.add('on');
    const sig = sigOf();
    const frames = Math.min(250, Math.max(1, Math.round(clipSeconds() * 25)));
    if (sig !== playSig || playFrames.length < frames) {
      playFrames = []; playAudio = null; playSig = sig;
      const src: CamSource = clip ? { kind: 'clip', clip } : { kind: 'still', img: still ?? testScene(), name: srcName };
      const t0 = performance.now();
      if (!clip && cam.sound.on) soundInWorker(null, cam, frames / 25).then((r) => {
        if (playSig !== sig) return;
        playCtx ??= new AudioContext();
        const buf = playCtx.createBuffer(r.channels.length, r.channels[0].length, r.rate);
        r.channels.forEach((c, k) => buf.copyToChannel(Float32Array.from(c), k));
        playAudio = buf;
      }).catch(() => { /* the picture still plays */ });
      try {
        await runShots([{ src, cam: structuredClone(cam), fromFrame: 0, frames }], specData as unknown as Spec, { rgb8: true }, (g, r) => {
          const img = new ImageData(new Uint8ClampedArray(r.after!), OUT_W, OUT_H);
          playFrames[g] = img; afterImg = img; draw();
          status(`PLAY: RENDERING FRAME ${g + 1} OF ${frames} · ${((g + 1) / ((performance.now() - t0) / 1000)).toFixed(1)} A SECOND`);
        }, () => playStop);
      } catch (e) { status(`PLAY: ${(e as Error).message}`, true); stopPlay(); return; }
      if (playStop || playFrames.length < frames) { playSig = ''; return; }
    }
    // play the frames at 25 a second, looping, with the sound from the start
    const start = performance.now();
    const startSound = () => { if (!playAudio || !playCtx) return; try { playSrc?.stop(); } catch { /* */ } playSrc = playCtx.createBufferSource(); playSrc.buffer = playAudio; playSrc.connect(playCtx.destination); playSrc.start(); };
    playCtx?.resume().catch(() => { /* */ });
    startSound();
    let last = -1;
    const tick = () => {
      if (!playing) return;
      const f = Math.floor((performance.now() - start) / 40) % playFrames.length;
      if (f < last) startSound();
      if (f !== last) { last = f; afterImg = playFrames[f]; draw(); status(`PLAYING · ${(f / 25).toFixed(2)} S OF ${(playFrames.length / 25).toFixed(2)} S${clip ? ' · THE CAMCORDER SOUND IS IN THE EXPORT' : ''}${playFrames.length >= 250 && clipSeconds() > 10 ? ' · FIRST 10 S' : ''}`); }
      playRaf = requestAnimationFrame(tick);
    };
    tick();
  }
  const syncKeys = () => {
    viewKeys.forEach((b, i) => b.classList.toggle('on', (['tv', 'viewfinder', 'signal'] as View[])[i] === cam.view));
    beforeKey.classList.toggle('on', ui.before); boxesKey.classList.toggle('on', ui.showBoxes);
  };
  syncKeys();
  const timeRow = el('div', { class: 'cam-time' });
  const bar = el('div', { class: 'keys col3 wipe-bar' }, ...viewKeys, beforeKey, boxesKey, playKey);
  const side = el('main', { class: 'monitor-side', 'data-title': 'Camcorder' }, monitor, bar, timeRow, statusEl, progressEl);
  const con = el('aside', { class: 'console', 'data-title': 'Camcorder controls' });
  root.append(side, con);
  const fileIn = el('input', { type: 'file', accept: 'image/*,.exr,video/*', hidden: true }) as HTMLInputElement;
  const folderIn = el('input', { type: 'file', hidden: true, webkitdirectory: true, multiple: true }) as HTMLInputElement;
  const lookIn = el('input', { type: 'file', accept: '.json', hidden: true }) as HTMLInputElement;
  root.append(fileIn, folderIn, lookIn);

  function buildTimeRow() {
    const len = clipSeconds();
    timeRow.replaceChildren(slider({ label: 'Time', unit: 's', min: 0, max: +len.toFixed(2), step: 0.04, get: () => cam.time, put: (v) => { cam.time = v; },
      help: 'The moment shown, from when REC was pressed. The clock, counter, auto focus, exposure, white balance, zoom, shake and fader all follow it. −/+ step one frame.' }));
  }

  // ---------- drawing the monitor and the indicator handles ----------
  const overscan = () => cam.view === 'tv' ? tvSpec.num('M.overscan') : 0;
  /** grid (720 x 576) <-> canvas (768 x 576) for the current view */
  const toCanvas = (x: number, y: number) => { const v = visible(overscan()); return [(x - v.x0) / v.w * OUT_W, (y - v.y0) / v.h * OUT_H]; };
  const toGrid = (x: number, y: number) => { const v = visible(overscan()); return [v.x0 + x / OUT_W * v.w, v.y0 + y / OUT_H * v.h]; };
  let boxes: Partial<Record<OsdId, Box>> = {};
  function fit() {
    const r = monitor.getBoundingClientRect(), bw = Math.max(200, r.width - 4), bh = Math.max(150, r.height - 4), s = Math.min(bw / OUT_W, bh / OUT_H);
    canvas.style.width = `${Math.round(OUT_W * s)}px`; canvas.style.height = `${Math.round(OUT_H * s)}px`;
  }
  function draw() {
    fit();
    histUi?.fill();
    g.fillStyle = '#000'; g.fillRect(0, 0, OUT_W, OUT_H);
    const img = ui.before ? beforeImg : afterImg;
    if (img) g.putImageData(img, 0, 0);
    if (!ui.showBoxes || ui.before || !lastCtl) return;
    const c = lastCtl;
    boxes = drawOsd(cam, { t: c.t, zoom: c.zoom, optical: c.optical, gainDb: c.gainDb, fading: c.fading, lowLight: c.lowLight }, 'all', true).boxes;
    g.save(); g.font = '11px sans-serif'; g.lineWidth = 1;
    for (const id of OSD_IDS) {
      const b = boxes[id]; if (!b) continue;
      const [x0, y0] = toCanvas(b.x, b.y), [x1, y1] = toCanvas(b.x + b.w, b.y + b.h);
      const sel = id === ui.selected, shown = cam.view === 'viewfinder' || cam.osd[id].where !== 'viewfinder';
      g.setLineDash(shown ? [] : [4, 3]);
      g.strokeStyle = sel ? '#ffd400' : shown ? 'rgba(0,255,17,.7)' : 'rgba(228,6,162,.8)';
      g.strokeRect(x0 - 2.5, y0 - 2.5, x1 - x0 + 5, y1 - y0 + 5);
      if (sel && !locked.has(id)) { g.fillStyle = '#ffd400'; for (const h of cornerHandles(b)) { const [hx, hy] = toCanvas(h.at.x, h.at.y); g.fillRect(hx - 4, hy - 4, 8, 8); } }
      if (sel || !shown) { g.fillStyle = sel ? '#ffd400' : 'rgba(228,6,162,.9)'; g.fillText(OSD[id].label + (shown ? '' : ' (viewfinder only)'), x0, y0 - 6); }
    }
    g.restore();
  }
  new ResizeObserver(() => { if (!root.hidden) draw(); }).observe(monitor);

  // dragging an indicator: the shared transform handles (src/ui/transform.ts, as PAINT, EDIT and CAPTION). A
  // character generator can only place and size its text, so only Move and the four corners (shape kept) are offered.
  const ASPECT = (4 / 3) * H601 / PIC_W;   // one Rec. 601 sample's width in lines (wider than tall)
  let drag: { id: OsdId; S: Shape; d: Drag; b0: Box; x0: number; y0: number; s0: number } | null = null;
  const gridAt = (e: PointerEvent | WheelEvent) => { const r = canvas.getBoundingClientRect(); return toGrid((e.clientX - r.left) / r.width * OUT_W, (e.clientY - r.top) / r.height * OUT_H); };
  const shapeOf = (b: Box): Shape => { const S: Shape = { pts: [], warped: false, crop: { l: 0, t: 0, r: 1, b: 1 } }; setCorners(S, [{ x: b.x, y: b.y }, { x: b.x + b.w, y: b.y }, { x: b.x + b.w, y: b.y + b.h }, { x: b.x, y: b.y + b.h }]); return S; };
  const cornerHandles = (b: Box) => handles(shapeOf(b), 'move', ASPECT).filter((h) => h.kind === 'corner');
  const hit = (gx: number, gy: number): { id: OsdId; corner: number } | null => {
    const pad = 4;
    const order = [ui.selected, ...OSD_IDS.filter((i) => i !== ui.selected)].filter((i) => !locked.has(i));
    for (const id of order) {
      const b = boxes[id]; if (!b) continue;
      if (id === ui.selected) for (const h of cornerHandles(b)) if (Math.abs(gx - h.at.x) < 8 && Math.abs(gy - h.at.y) < 8) return { id, corner: h.i };
      if (gx >= b.x - pad && gx <= b.x + b.w + pad && gy >= b.y - pad && gy <= b.y + b.h + pad) return { id, corner: -1 };
    }
    return null;
  };
  canvas.addEventListener('pointerdown', (e) => {
    if (!ui.showBoxes || ui.before) return;
    const [gx, gy] = gridAt(e), h = hit(gx, gy);
    if (!h) return;
    const o = cam.osd[h.id], b = boxes[h.id]!, S = shapeOf(b);
    ui.selected = h.id;
    hist.push(h.corner < 0 ? `Move ${OSD[h.id].label}` : `Size ${OSD[h.id].label}`);
    drag = { id: h.id, S, d: startDrag(S, h.corner < 0 ? 'move' : 'corner', Math.max(0, h.corner), { x: gx, y: gy }), b0: b, x0: o.x, y0: o.y, s0: o.scale };
    canvas.setPointerCapture(e.pointerId); draw();
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!drag) { if (ui.showBoxes) { const [gx, gy] = gridAt(e), h = hit(gx, gy); canvas.style.cursor = h ? (h.corner === 0 || h.corner === 2 ? 'nwse-resize' : h.corner > 0 ? 'nesw-resize' : 'move') : ''; } return; }
    const [gx, gy] = gridAt(e), o = cam.osd[drag.id], D = drag;
    dragTo(D.S, D.d, { x: gx, y: gy }, { aspect: ASPECT, lock: true, shift: e.shiftKey });
    const c = corners(D.S), x = Math.min(c[0].x, c[3].x), y = Math.min(c[0].y, c[1].y), w = Math.abs(c[1].x - c[0].x);
    if (D.d.kind === 'corner') o.scale = Math.min(6, Math.max(0.5, +(D.s0 * w / Math.max(1, D.b0.w)).toFixed(2)));
    o.x = Math.min(1, Math.max(-0.1, D.x0 + (x - D.b0.x) / PIC_W));
    o.y = Math.min(1, Math.max(-0.1, D.y0 + (y - D.b0.y) / H601));
    draw();
  });
  canvas.addEventListener('pointerup', () => { if (!drag) return; if (!dragChanged(drag.S, drag.d)) hist.drop(); drag = null; void requestRender(); refreshConsole(); });
  canvas.addEventListener('wheel', (e) => {
    if (!ui.showBoxes) return;
    const [gx, gy] = gridAt(e), h = hit(gx, gy); if (!h) return;
    e.preventDefault();
    const o = cam.osd[h.id]; ui.selected = h.id;
    hist.once(`Size ${OSD[h.id].label}`);
    o.scale = Math.min(6, Math.max(0.5, +(o.scale * (e.deltaY < 0 ? 1.1 : 1 / 1.1)).toFixed(2)));
    draw(); clearTimeout(wheelT); wheelT = window.setTimeout(() => { void requestRender(); refreshConsole(); }, 250);
  }, { passive: false });
  let wheelT = 0;
  // Ctrl+Z / Ctrl+Y (or Ctrl+Shift+Z): undo and redo anywhere in the tab, except while typing in a text box
  root.addEventListener('keydown', (e) => {
    if (!(e.ctrlKey || e.metaKey) || root.hidden) return;
    const t = e.target as HTMLElement;
    if (t instanceof HTMLInputElement && (t.type === 'text' || t.type === 'number') || t instanceof HTMLTextAreaElement) return;
    const k = e.key.toLowerCase();
    if (k === 'z' && !e.shiftKey) { e.preventDefault(); hist.back(); histUi?.fill(); }
    else if (k === 'y' || (k === 'z' && e.shiftKey)) { e.preventDefault(); hist.forward(); histUi?.fill(); }
  });
  canvas.addEventListener('keydown', (e) => {
    const o = cam.osd[ui.selected], d = e.shiftKey ? 0.02 : 0.004;
    const k = e.key;
    if (k === 'b' || k === 'B') { ui.before = !ui.before; syncKeys(); draw(); return; }
    if (k === 'h' || k === 'H') { ui.showBoxes = !ui.showBoxes; syncKeys(); draw(); return; }
    if (k === ' ') { e.preventDefault(); playKey.click(); return; }
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(k)) return;
    e.preventDefault();
    if (locked.has(ui.selected)) { status(`${OSD[ui.selected].label.toUpperCase()} IS LOCKED IN THE LAYERS LIST.`); return; }
    hist.once(`Nudge ${OSD[ui.selected].label}`);
    if (k === 'ArrowLeft') o.x -= d; if (k === 'ArrowRight') o.x += d; if (k === 'ArrowUp') o.y -= d; if (k === 'ArrowDown') o.y += d;
    draw(); clearTimeout(wheelT); wheelT = window.setTimeout(() => { void requestRender(); refreshConsole(); }, 250);
  });

  // ---------- opening pictures, videos and capture folders ----------
  function setStill(img: LinearImage, name: string, _path = '') {
    clip = null; probe = null; clipPath = ''; still = img; srcName = name;
    stats = sceneStats(img); stillId++;
    send({ type: 'still', id: stillId, img: { ...img, r: img.r.slice(), g: img.g.slice(), b: img.b.slice() } });
    cam.time = Math.min(cam.time, cam.clipSeconds);
    buildTimeRow(); refreshConsole(); void requestRender();
  }
  async function openFile(f: File, path = '') {
    const lower = f.name.toLowerCase();
    if (VIDEO_EXT.test(lower)) {
      const p = path || bridge?.pathOf(f) || '';
      if (bridge && p) return openVideo(p);
      return status(`${f.name}: videos open in the desktop app, which has FFmpeg built in.`, true);
    }
    try {
      if (lower.endsWith('.exr')) { setStill(await readExr(await f.arrayBuffer(), f.name), f.name, path); }
      else {
        const bmp = await createImageBitmap(f);
        const s = Math.min(1, 2048 / Math.max(bmp.width, bmp.height)), w = Math.round(bmp.width * s), h = Math.round(bmp.height * s);
        const c = new OffscreenCanvas(w, h), cg = c.getContext('2d')!; cg.drawImage(bmp, 0, 0, w, h);
        const d = cg.getImageData(0, 0, w, h).data, lut = Float32Array.from({ length: 256 }, (_, i) => srgbDecode(i));
        const r = new Float32Array(w * h), gg = new Float32Array(w * h), b = new Float32Array(w * h);
        for (let i = 0, j = 0; i < w * h; i++, j += 4) { r[i] = lut[d[j]]; gg[i] = lut[d[j + 1]]; b[i] = lut[d[j + 2]]; }
        setStill({ width: w, height: h, r, g: gg, b, source: f.name, hdr: false }, f.name, path);
      }
      void noteRecent(path || f);
    } catch (e) { status(`Couldn't open ${f.name}: ${(e as Error).message}`, true); }
  }
  async function openVideo(file: string) {
    if (!bridge) return;
    try {
      status('READING ' + (file.split(/[\\/]/).pop() || '').toUpperCase());
      probe = await bridge.probe(file);
      // a 25 or 50 fps video fits PAL as it is; 24 fps runs at 25 (as PAL telecine did); anything else is blended
      const f = probe.fps, rate = Math.abs(f - 25) < 0.2 || Math.abs(f - 50) < 0.2 ? 'native' : f > 23 && f < 24.5 ? 'speedup' : 'blend';
      clip = await videoClip(file, probe, rate, 'interlaced');
      clipPath = file; srcName = clip.name; still = null; stats = null; void noteRecent(file, 'video');
      cam.time = Math.min(cam.time, clipSeconds()); ui.exp.from = 0; ui.exp.seconds = Math.min(ui.exp.seconds, clipSeconds()) || clipSeconds();
      buildTimeRow(); refreshConsole(); void requestRender();
    } catch (e) { status(`Couldn't open that video: ${(e as Error).message}`, true); }
  }
  async function openFolder(files: File[]) {
    const frames = files.filter((f) => /^frame_\d+\.exr$/i.test(f.name)).sort((a, b) => a.name.localeCompare(b.name));
    if (!frames.length) return status('That folder has no frame_000000.exr files. Pick a capture folder from the game.', true);
    let meta: Record<string, unknown> | null = null;
    const json = files.find((f) => f.name === 'capture.json');
    if (json) { try { meta = JSON.parse(await json.text()); } catch { /* */ } }
    const rel = (frames[0] as File & { webkitRelativePath?: string }).webkitRelativePath || frames[0].name;
    clip = captureClip(rel.split('/').slice(-2, -1)[0] || 'capture', frames, meta); probe = null;
    const p0 = bridge?.pathOf(frames[0]); clipPath = p0 ? p0.replace(/[\\/][^\\/]*$/, '') : '';
    srcName = clip.name; still = null; stats = null;
    cam.time = Math.min(cam.time, clipSeconds()); buildTimeRow(); refreshConsole(); void requestRender();
  }
  fileIn.onchange = () => { const f = fileIn.files?.[0]; fileIn.value = ''; if (f) void openFile(f); };
  folderIn.onchange = () => { const fs = Array.from(folderIn.files ?? []); folderIn.value = ''; if (fs.length) void openFolder(fs); };
  monitor.addEventListener('dragover', (e) => e.preventDefault());
  monitor.addEventListener('drop', (e) => { e.preventDefault(); const f = e.dataTransfer?.files?.[0]; if (f) void openFile(f); });
  registerOpener({ mode: 'camcorder', label: 'Camcorder', accepts: (k) => k === 'picture' || k === 'exr' || k === 'video',
    async open(path, kind) {
      if (kind === 'video') return openVideo(path);
      const bytes = await bridge!.readFile(path);
      return openFile(new File([bytes.slice()], path.split(/[\\/]/).pop() || 'picture'), path);
    } });

  // ---------- the controls ----------
  const nowIso = () => { const d = new Date(), p = (n: number) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`; };
  function pictureBox() {
    return box('Picture',
      el('div', { class: 'keys col3' },
        el('button', { class: 'key red', title: 'Open a photo, a game screenshot or capture EXR, or (desktop app) a video. You can also drop one on the picture.', onclick: () => fileIn.click() }, 'Open…'),
        el('button', { class: 'key', title: 'Open a capture folder from the game (frame_000000.exr ...)', onclick: () => folderIn.click() }, 'Capture folder…'),
        el('button', { class: 'key dark', title: 'A room with a bright window, colour patches and fine lines', onclick: () => setStill(testScene(), 'test scene') }, 'Test scene')),
      hint(clip ? `${clip.name}: ${clip.describe}` : `${srcName}${still ? ` (${still.width} x ${still.height})` : ''}: a still picture, run as a ${cam.clipSeconds} s clip.`),
      ...(clip ? [] : [slider({ label: 'Clip length', unit: 's', min: 1, max: 120, step: 1, get: () => cam.clipSeconds, put: (v) => { cam.clipSeconds = v; cam.time = Math.min(cam.time, v); buildTimeRow(); },
        help: 'How long the still runs as a clip (the clock ticks, the camera shakes and hunts). Exports use this length.' })]));
  }
  function camBox() {
    const st = styleOf(cam.style);
    return box('Camcorder',
      choice('Type', STYLES.map((s) => [s.id, s.name] as [string, string]), () => cam.style, (v) => { cam = applyStyle(cam, v); }, 'A period camcorder type. It sets the tape format, the pickup, the lens, the low-light limit, the viewfinder and which indicators show. Change anything after.', undefined, true),
      hint(`${st.notes} Sources: ${st.sources.join(', ')}. Stand-ins: ${st.standIns}.`),
      choice<Format>('Tape format', (Object.keys(FORMATS) as Format[]).map((f) => [f, `${FORMATS[f].label}${FORMATS[f].from > st.year ? ` (from ${FORMATS[f].from})` : ''}`]), () => cam.format, (v) => { cam.format = v; cam.osd.badge.text = FORMATS[v].badge; },
        'The recording format. VHS and VHS-C are the same on tape; S-VHS-C and Hi8 have 400 lines; DV is digital (no tape noise).', 'CAM.luma_bandwidth', true),
      ...(cam.format === 'dv' ? [] : [choice<'SP' | 'LP'>('Tape speed', [['SP', 'SP (standard play)'], ['LP', 'LP (long play: softer, noisier, twice the time)']], () => cam.speed, (v) => { cam.speed = v; }, 'LP halves the tape speed.', 'CAM.lp_penalty')]));
  }
  function lightBox() {
    return box('Light and exposure',
      slider({ label: 'Scene light', unit: 'lux', min: 1, max: 20000, step: 1, get: () => cam.sceneLux, put: (v) => { cam.sceneLux = v; },
        help: 'How bright the place was: a dim pub 30-80, a living room 100-300, an office 500, overcast outside 5,000, sun 20,000+. Below the camcorder\'s minimum the gain comes up and the picture gets noisy.', id: 'CAM.full_video_factor' }),
      slider({ label: 'Light colour', unit: 'K', min: 2000, max: 9000, step: 50, get: () => cam.sceneK, put: (v) => { cam.sceneK = v; },
        help: 'The colour of the light the picture was made in. 6500 = as the picture is. 2800 = household bulbs, 3200 = video lamps, 5600 = daylight. With white balance on indoor or outdoor you see the cast a wrong setting gave.' }),
      choice<'auto' | 'manual'>('Exposure', [['auto', 'Auto (iris, then gain)'], ['manual', 'Manual']], () => cam.exposure, (v) => { cam.exposure = v; }, 'Auto: the iris closes in bright light and opens in the dark; when it is fully open the gain comes up (noise).', 'CAM.ae', true),
      ...(cam.exposure === 'manual' ? [slider({ label: 'Exposure', unit: 'stops', min: -6, max: 6, step: 0.1, get: () => cam.manualEV, put: (v) => { cam.manualEV = v; }, help: '0 = full video at the camcorder\'s full-light level.' })] : []),
      el('div', { class: 'keys two' }, toggle('Backlight (BLC)', () => cam.blc, (v) => { cam.blc = v; cam.osd.blc.on = v || cam.osd.blc.on; }, 'Backlight compensation: opens the exposure a stop for a subject against a window.', 'CAM.ae')));
  }
  function wbBox() {
    return box('White balance',
      choice<CamSettings['wb']>('White balance', [['auto', 'Auto (follows the scene, slowly)'], ['indoor', 'Indoor (3200 K)'], ['outdoor', 'Outdoor (5600 K)'], ['hold', 'Hold (locked at the start)']], () => cam.wb, (v) => { cam.wb = v; },
        'Auto averages the picture to grey over about a second and never quite gets there. Indoor and outdoor are fixed; the wrong one gives the classic orange or blue cast.', 'CAM.awb'));
  }
  function focusBox() {
    return box('Focus',
      choice<'auto' | 'manual'>('Focus', [['auto', 'Auto (hunts)'], ['manual', 'Manual']], () => cam.focus, (v) => { cam.focus = v; }, 'Auto focus hunts in and out when recording starts, when the picture changes a lot, and at times you set.', 'CAM.af_hunt', true),
      ...(cam.focus === 'manual' ? [slider({ label: 'Out of focus', unit: 'samples', min: 0, max: 8, step: 0.1, get: () => cam.manualBlur, put: (v) => { cam.manualBlur = v; }, help: '0 = sharp.' })]
        : [el('div', { class: 'keys col3' },
          toggle('Hunt at start', () => cam.huntAtStart, (v) => { cam.huntAtStart = v; }, 'The focus searches for a moment when REC is pressed.'),
          toggle('Hunt on change', () => cam.huntOnChange, (v) => { cam.huntOnChange = v; }, 'The focus searches when the picture changes a lot (videos).')),
        el('label', { class: 'f', title: 'Seconds from the start when the focus hunts, e.g. 2.5, 7' }, 'Hunt at (s)',
          el('input', { type: 'text', value: cam.huntTimes, placeholder: 'e.g. 2.5, 7', onchange: (e: Event) => { cam.huntTimes = (e.target as HTMLInputElement).value; void requestRender(); } }))]));
  }
  function zoomBox() {
    const st = styleOf(cam.style), max = st.zoom * Math.max(1, st.dzoom);
    return box('Zoom and handling',
      slider({ label: 'Zoom from', unit: 'x', min: 1, max, step: 0.1, get: () => cam.zoomFrom, put: (v) => { cam.zoomFrom = v; }, help: `1 = widest. This camcorder has ${st.zoom}x optical${st.dzoom > 1 ? ` and ${st.dzoom}x digital zoom (blocky)` : ''}.` }),
      slider({ label: 'Zoom to', unit: 'x', min: 1, max, step: 0.1, get: () => cam.zoomTo, put: (v) => { cam.zoomTo = v; }, help: 'Where the zoom ends. Same as "from" = no zoom move.' }),
      slider({ label: 'Zoom starts', unit: 's', min: 0, max: 60, step: 0.1, get: () => cam.zoomAt, put: (v) => { cam.zoomAt = v; }, help: 'When the power zoom starts.' }),
      slider({ label: 'Zoom takes', unit: 's', min: 0, max: 20, step: 0.1, get: () => cam.zoomSecs, put: (v) => { cam.zoomSecs = v; }, help: 'How long the zoom move takes (power zooms of the period took 3-8 s end to end).' }),
      slider({ label: 'Hand shake', unit: 'x', min: 0, max: 3, step: 0.05, get: () => cam.shake, put: (v) => { cam.shake = v; }, help: '1 = a normal handheld shot for this body (shoulder, compact or palm-sized). It grows as you zoom in. 0 = on a tripod.', id: 'CAM.shake' }),
      slider({ label: 'Shake pattern', min: 1, max: 99, step: 1, get: () => cam.seed, put: (v) => { cam.seed = v; }, help: 'A different number gives a different (but repeatable) wobble, tape noise and dropouts.' }),
      ...(st.eis ? [el('div', { class: 'keys two' }, toggle('Stabiliser (EIS)', () => cam.eis, (v) => { cam.eis = v; }, 'Electronic stabiliser: crops in about 10 % and takes out most of the shake.', 'CAM.shake'))] : []));
  }
  function recBox() {
    return box('Fader and recording',
      slider({ label: 'Fade in', unit: 's', min: 0, max: 10, step: 0.1, get: () => cam.fadeIn, put: (v) => { cam.fadeIn = v; }, help: 'The camcorder fader at the start of the shot. 0 = off.' }),
      slider({ label: 'Fade out', unit: 's', min: 0, max: 10, step: 0.1, get: () => cam.fadeOut, put: (v) => { cam.fadeOut = v; }, help: 'Fade out at the end of the shot. 0 = off.' }),
      choice<'black' | 'white'>('Fade to', [['black', 'Black'], ['white', 'White']], () => cam.fadeTo, (v) => { cam.fadeTo = v; }, 'Most faders went to black; some to white.'),
      el('div', { class: 'keys two' }, toggle('Record-start glitch', () => cam.recGlitch, (v) => { cam.recGlitch = v; }, 'The first frames after REC: a moment of lost colour and wobble, as the tape gets up to speed (analogue formats).')));
  }
  function tapeBox() {
    return box('Tape and copies',
      slider({ label: 'Copies onto VHS', min: 0, max: 3, step: 1, get: () => cam.copies, put: (v) => { cam.copies = v; }, help: 'How many times the tape was copied onto a home VHS (each copy softer, noisier and smearier). 0 = the camcorder tape itself.' }),
      slider({ label: 'Tracking error', min: 0, max: 1, step: 0.01, get: () => cam.tracking, put: (v) => { cam.tracking = v; }, help: 'A band of noise from mistracking.' }),
      slider({ label: 'Timebase wobble', unit: 'x', min: 0, max: 3, step: 0.05, get: () => cam.jitter, put: (v) => { cam.jitter = v; }, help: 'How much the lines wobble sideways on playback (no timebase corrector). 1 = the TV Chain\'s research figure for home VHS (100 ns). 0 = steady.' }),
      slider({ label: 'Dropouts', unit: 'a minute', min: 0, max: 200, step: 1, get: () => cam.dropouts, put: (v) => { cam.dropouts = v; }, help: 'White streaks where the tape lost its coating (the player repeats the line above).' }),
      el('div', { class: 'keys two' }, toggle('Tape noise', () => cam.tapeNoise, (v) => { cam.tapeNoise = v; }, 'Off = the tape\'s softness and colour smear without its noise.', 'CAM.luma_snr')));
  }
  function soundBox() {
    const so = cam.sound;
    return box('Camcorder sound',
      el('div', { class: 'keys two' }, toggle('Camcorder sound', () => so.on, (v) => { so.on = v; }, 'On: exported videos get the sound as the camcorder recorded it (its own mike, motors, auto level and tape track). Off: the source\'s sound is copied across untouched. A still gets the camcorder\'s own noises.', 'CAM.sound_track', true)),
      ...(so.on ? [
        choice<'auto' | 'mono' | 'stereo'>('Mike', [['auto', 'As this camcorder had'], ['mono', 'Mono'], ['stereo', 'Stereo']], () => so.mic, (v) => { so.mic = v; }, 'The built-in mike. The family VHS-C and first 8 mm camcorders were mono; hi-fi, Hi8 and DV models had stereo.', 'CAM.mic'),
        el('div', { class: 'keys two' }, toggle('Auto level (AGC)', () => so.alc, (v) => { so.alc = v; }, 'Every home camcorder had it: slow to react, it turns quiet moments (and the hiss and motors) right up. Off = the level below, as on enthusiast models.', 'CAM.alc', true)),
        ...(so.alc ? [] : [slider({ label: 'Record level', unit: 'dB', min: -24, max: 24, step: 0.5, get: () => so.levelDb, put: (v) => { so.levelDb = v; }, help: 'The manual record level when the AGC is off.' })]),
        slider({ label: 'Motor noise', unit: 'x', min: 0, max: 3, step: 0.05, get: () => so.motors, put: (v) => { so.motors = v; }, help: 'The tape transport hum and the zoom motor whine the built-in mike picks up (louder on palm-sized bodies). 0 = none.', id: 'CAM.motor_noise' }),
        slider({ label: 'Handling bumps', unit: 'x', min: 0, max: 3, step: 0.05, get: () => so.handling, put: (v) => { so.handling = v; }, help: 'Thumps from the hand on the body. They also follow the hand shake setting (0 shake = on a tripod, no bumps).', id: 'CAM.handling' }),
        slider({ label: 'Wind', min: 0, max: 2, step: 0.05, get: () => so.wind, put: (v) => { so.wind = v; }, help: '0 = indoors, 1 = a breezy day, 2 = a gale on the mike.', id: 'CAM.handling' }),
        el('div', { class: 'keys two' }, toggle('Wind cut', () => so.windCut, (v) => { so.windCut = v; }, 'The wind-cut switch: takes out the low rumble (and some voice body).', 'CAM.handling'))] : []));
  }
  function clockBox() {
    const [d, t] = cam.dateStart.split('T');
    return box('Date and clock',
      el('label', { class: 'f', title: 'The date the camcorder\'s clock was set to' }, 'Date', el('input', { type: 'date', value: d, min: '1980-01-01', max: '2030-12-31', onchange: (e: Event) => { const v = (e.target as HTMLInputElement).value; if (v) { cam.dateStart = `${v}T${t}`; void requestRender(); } } })),
      el('label', { class: 'f', title: 'The time when REC was pressed' }, 'Time', el('input', { type: 'time', step: 1, value: t, onchange: (e: Event) => { const v = (e.target as HTMLInputElement).value; if (v) { cam.dateStart = `${d}T${v.length === 5 ? v + ':00' : v}`; void requestRender(); } } })),
      el('div', { class: 'keys col3' },
        toggle('Clock runs', () => cam.clockRuns, (v) => { cam.clockRuns = v; }, 'On: the time ticks along with the clip, second by second. Off: frozen at the time set.'),
        toggle('Seconds', () => cam.seconds, (v) => { cam.seconds = v; }, 'Show the seconds on the clock.'),
        el('button', { class: 'key dark', title: 'Set the date and time to this computer\'s clock now', onclick: () => { cam.dateStart = nowIso(); void requestRender(); refreshConsole(); } }, 'Now')),
      choice<DateFmt>('Date style', [['dmy', '14.7.1991'], ['dmyy', '14.07.91'], ['dmon', '14 JUL 1991'], ['mdy', '7/14/91 (US)'], ['ymd', '1991.7.14']], () => cam.dateFmt, (v) => { cam.dateFmt = v; }, 'How the date is written.'),
      choice<'12' | '24'>('Clock', [['24', '24 hour'], ['12', '12 hour (AM / PM)']], () => cam.clock, (v) => { cam.clock = v; }, '12 or 24 hour clock.'),
      slider({ label: 'Counter starts at', unit: 's', min: 0, max: 10800, step: 1, get: () => cam.counterStart, put: (v) => { cam.counterStart = v; }, help: 'Where the tape counter (and the tape-remaining count) is when this shot starts.' }),
      slider({ label: 'Battery', unit: '%', min: 0, max: 100, step: 1, get: () => Math.round(cam.battery * 100), put: (v) => { cam.battery = v / 100; }, help: 'The battery gauge. Under 15 % it blinks.' }));
  }
  const whereOpts: [Where, string][] = [['tape', 'Burnt in'], ['output', 'On output'], ['viewfinder', 'Viewfinder']];
  function osdBox() {
    // the shared Layers list (as PAINT, EDIT and CAPTION): one row per indicator, top of the list = drawn last
    const rows: LayerRow[] = [...OSD_IDS].reverse().map((id) => ({
      id: OSD_IDS.indexOf(id), label: () => OSD[id].label + (cam.osd[id].where === 'tape' ? '' : cam.osd[id].where === 'output' ? ' (output)' : ' (viewfinder)'),
      help: `Click to choose it (move, size and colour it below or on the picture). ${OSD[id].help}`,
      on: ui.selected === id,
      visible: { get: () => cam.osd[id].on, set: (v) => { hist.push(`${v ? 'Show' : 'Hide'} ${OSD[id].label}`); cam.osd[id].on = v; ui.selected = id; void requestRender(); } },
      locked: { get: () => locked.has(id), toggle: () => { if (locked.has(id)) locked.delete(id); else locked.add(id); draw(); }, help: 'Lock it so a drag on the picture can\'t move it (the lock isn\'t saved).' },
    }));
    const list = layerList(rows, { pick: (i) => { if (i !== null) ui.selected = OSD_IDS[i]; }, changed: () => { draw(); refreshConsole(); } });
    const all = (on: boolean) => { hist.push(on ? 'All indicators on' : 'All indicators off'); OSD_IDS.forEach((i) => { cam.osd[i].on = on; }); void requestRender(); refreshConsole(); };
    return box('On-screen display',
      hint('Every indicator a 1985-95 camcorder might show, as layers: tick to show it, the lock stops a drag moving it, click a name to choose it. On the picture: drag to move, drag a yellow corner or scroll to size, arrow keys nudge. Ctrl+Z / Ctrl+Y undo and redo (History box). Pink dashed outlines are viewfinder-only in this view.'),
      list.el,
      choice<CamSettings['edge']>('Edge', [['border', 'Black border'], ['shadow', 'Drop shadow'], ['none', 'None']], () => cam.edge, (v) => { cam.edge = v; }, 'The character generator\'s edge around the letters.'),
      el('div', { class: 'keys col3' },
        el('button', { class: 'key dark', title: 'Turn every indicator on', onclick: () => all(true) }, 'All on'),
        el('button', { class: 'key dark', title: 'Turn every indicator off', onclick: () => all(false) }, 'All off'),
        el('button', { class: 'key dark', title: 'Put every indicator back where this camcorder type has it', onclick: () => { hist.push('Reset the display'); cam.osd = osdDefaults(styleOf(cam.style)); void requestRender(); refreshConsole(); } }, 'Reset')));
  }
  function historyBox() {
    histUi = historyList(hist, { changed: () => { draw(); }, foot: () => `${hist.undo.length} to undo, ${hist.redo.length} to redo · Ctrl+Z / Ctrl+Y` });
    return box('History', histUi.list, histUi.foot);
  }
  function selectedBox() {
    const id = ui.selected, e = cam.osd[id], info = OSD[id];
    const text = info.options || ['title', 'badge'].includes(id)
      ? [el('label', { class: 'f', title: id === 'title' ? 'The title. Use | for a new line. Capitals only (the character ROM has no small letters).' : 'What it says' }, 'Text',
        el('input', { type: 'text', value: e.text, list: `cam-opts-${id}`, onchange: (ev: Event) => { hist.push(`Text of ${info.label}`); e.text = (ev.target as HTMLInputElement).value.toUpperCase(); void requestRender(); } }),
        el('datalist', { id: `cam-opts-${id}` }, ...(info.options ?? []).map((o) => el('option', { value: o }))))] : [];
    return box('Selected indicator',
      el('div', { class: 'panel-display' }, info.label.toUpperCase()),
      hint(info.help),
      slider({ label: 'Across', unit: '%', min: -10, max: 100, step: 0.5, get: () => +(e.x * 100).toFixed(1), put: (v) => { e.x = v / 100; }, help: 'From the left edge of the 4:3 picture.' }),
      slider({ label: 'Down', unit: '%', min: -10, max: 100, step: 0.5, get: () => +(e.y * 100).toFixed(1), put: (v) => { e.y = v / 100; }, help: 'From the top of the picture.' }),
      slider({ label: 'Size', unit: 'x', min: 0.5, max: 6, step: 0.25, get: () => e.scale, put: (v) => { e.scale = v; }, help: '1 = the character generator\'s own dot size (2 samples by 2 lines a dot).', id: 'CAM.osd_dot' }),
      choice<Where>('Shown on', whereOpts, () => e.where, (v) => { e.where = v; draw(); }, 'Burnt in = recorded onto the tape (DATE REC). On output = shown on the camcorder\'s video out (its DISPLAY button), not on the tape. Viewfinder = only in the viewfinder view.', undefined, true),
      el('label', { class: 'f', title: 'Its colour (consumer titlers offered white, red, green, blue, yellow...)' }, 'Colour', el('input', { type: 'color', value: e.colour, oninput: (ev: Event) => { hist.once(`Colour of ${info.label}`); e.colour = (ev.target as HTMLInputElement).value; void requestRender(); } })),
      ...text,
      slider({ label: 'Shown for', unit: 's', min: 0, max: 60, step: 1, get: () => e.showFor, put: (v) => { e.showFor = v; }, help: 'Show it only for the first seconds of each shot, as many camcorders did with the date (DATE REC: AUTO). 0 = always.' }),
      el('div', { class: 'keys two' },
        toggle('Blink', () => e.blink, (v) => { e.blink = v; }, 'Blink once a second.'),
        toggle('Shown', () => e.on, (v) => { e.on = v; }, 'Show or hide it.', undefined, true)));
  }

  // ---------- saving and exporting ----------
  const stamp = () => { const d = new Date(), p = (n: number) => String(n).padStart(2, '0'); return `camcorder_${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`; };
  const pngOf = (img: ImageData) => { const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; c.getContext('2d')!.putImageData(img, 0, 0); return new Promise<Blob>((r) => c.toBlob((b) => r(b!), 'image/png')); };
  async function savePicture() {
    if (!afterImg) return;
    const where = await saveOut(await pngOf(afterImg), `${stamp()}.png`, { name: 'PNG picture', extensions: ['png'] });
    if (where) status(`SAVED ${where}`);
  }
  async function saveLook() {
    const data = { format: 'molkefkic-camcorder', version: 1, saved: new Date().toISOString(), settings: cam };
    const where = await saveOut(new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' }), `${stamp()}.camcorder.json`, { name: 'Camcorder settings', extensions: ['json'] });
    if (where) status(`SAVED ${where}`);
  }
  async function saveLayout() {
    const where = await saveOut(new Blob([JSON.stringify(osdLayout(cam), null, 1)], { type: 'application/json' }), `${stamp()}.camcorder-osd.json`, { name: 'Camcorder display layout', extensions: ['json'] });
    if (where) status(`SAVED ${where}. IN UNITY: DROP IT IN THE PROJECT, THEN ONTO THE CAMCORDER DISPLAY'S LAYOUT SLOT.`);
  }
  lookIn.onchange = async () => {
    const f = lookIn.files?.[0]; lookIn.value = ''; if (!f) return;
    try { const j = JSON.parse(await f.text()); if (j.format !== 'molkefkic-camcorder' && j.format !== LAYOUT_FORMAT) throw new Error('not a camcorder settings or display layout file'); cam = mergeCam(j.settings); syncKeys(); buildTimeRow(); refreshConsole(); void requestRender(); status(`LOADED ${f.name}`); }
    catch (e) { status(`Couldn't load ${f.name}: ${(e as Error).message}`, true); }
  };
  async function saveOsd() {
    const st = stats ?? (still ? sceneStats(still) : { y: 0.18, r: 0.18, g: 0.18, b: 0.18, detail: 0 });
    const frames = Math.max(1, Math.round((clip ? ui.exp.seconds : cam.clipSeconds) * 25));
    if (bridge) return saveOsdVideo(st, frames);
    if (frames > 1500) return status('In the browser the display sequence is limited to 60 seconds (1,500 frames). The desktop app saves it as a see-through video of any length.', true);
    status('MAKING THE DISPLAY FRAMES…');
    const files: { name: string; data: Uint8Array }[] = [];
    const c = document.createElement('canvas'); c.width = OUT_W; c.height = OUT_H; const cg = c.getContext('2d')!;
    const base = stamp();
    await osdFrames(cam, st, frames, async (f, rgba) => {
      cg.putImageData(new ImageData(rgba, OUT_W, OUT_H), 0, 0);
      const b = await new Promise<Blob>((r) => c.toBlob((x) => r(x!), 'image/png'));
      files.push({ name: `${base}_osd_${String(f).padStart(6, '0')}.png`, data: new Uint8Array(await b.arrayBuffer()) });
    });
    files.push({ name: `${base}_osd.json`, data: new TextEncoder().encode(JSON.stringify({ format: 'molkefkic-camcorder-osd', version: 1, fps: 25, frames, width: OUT_W, height: OUT_H,
      howToUse: 'See-through PNGs (straight alpha, sRGB), 768 x 576 square pixels covering the 4:3 picture. In Unity lay them over the game picture (a UI RawImage stretched to the 4:3 area, or a video texture) stepping one frame per 1/25 s.', settings: cam }, null, 1)) });
    const where = await saveOut(zip(files), `${base}_osd.zip`, { name: 'ZIP of PNG frames', extensions: ['zip'] });
    if (where) status(`SAVED ${frames} DISPLAY FRAMES: ${where}`);
  }
  /** Desktop app: the display alone as a see-through video (ProRes 4444 with alpha), any length, for editors. */
  async function saveOsdVideo(st: SceneStats, frames: number) {
    if (!bridge || exporting) return;
    const info = await bridge.mediaInfo();
    if (!info.ok) return status(`FFMPEG: ${info.error || 'missing'}`, true);
    const file = await exportPath(`${stamp()}_osd.mov`, { name: 'MOV with alpha (ProRes 4444)', extensions: ['mov'] }, 'Save the display as a see-through video');
    if (!file) return;
    exporting = true; cancelFlag = false; refreshConsole();
    try {
      const id = await bridge.encodeOpen({ file, width: OUT_W, height: OUT_H, fps: 25, pixFmt: 'rgba',
        outArgs: ['-c:v', 'prores_ks', '-profile:v', '4', '-pix_fmt', 'yuva444p10le', '-vendor', 'apl0', '-r', '25'] });
      await osdFrames(cam, st, frames, async (f, rgba) => {
        if (cancelFlag) throw new Error('stopped');
        if (f % 25 === 0) status(`DISPLAY VIDEO: FRAME ${f + 1} OF ${frames}`);
        await bridge!.encodeWrite(id, new Uint8Array(rgba.buffer));
      });
      const r = await bridge.encodeFinish(id);
      status(r.ok ? `SAVED ${file}` : `FFMPEG: ${r.error}`, !r.ok);
    } catch (e) { status(`DISPLAY VIDEO: ${(e as Error).message}`, true); }
    finally { exporting = false; refreshConsole(); }
  }
  async function exportVideo(preset?: 'youtube' | 'unity'): Promise<string> {
    if (!bridge || exporting) return '';
    const exp = preset === 'youtube' ? { ...ui.exp, container: 'mp4' as Container, size: 'hd1440' as OutSize, motion: '50p' as OutMotion, sound: true }
      : preset === 'unity' ? { ...ui.exp, container: 'mp4' as Container, size: 'sq768' as OutSize, motion: '25p' as OutMotion } : ui.exp;
    const name = `${stamp()}${preset ? '_' + preset : ''}.${exp.container}`;
    const file = await exportPath(name, { name: CONTAINERS[exp.container], extensions: [exp.container] }, 'Save the camcorder video');
    if (!file) return '';
    const src: CamSource = clip ? { kind: 'clip', clip } : { kind: 'still', img: still ?? testScene(), name: srcName };
    const from = clip ? Math.max(0, Math.round(ui.exp.from * 25)) : 0;
    const frames = clip ? Math.max(1, Math.min(Math.floor(clip.fields / 2) - from, Math.round(ui.exp.seconds * 25))) : Math.round(cam.clipSeconds * 25);
    const out: VideoExport = { kind: 'video', file, container: exp.container, size: exp.size, motion: exp.motion, sound: exp.sound && (cam.sound.on || !!clip?.audio) };
    exporting = true; cancelFlag = false; refreshConsole(); progressEl.hidden = false; progressEl.textContent = 'Starting…';
    const t0 = performance.now();
    try {
      let sound: { wav: string; notes: string[] } | undefined;
      if (out.sound && cam.sound.on) { progressEl.textContent = 'Making the camcorder sound…'; sound = await makeCamSound([{ src, cam, fromFrame: from, frames }], file); }
      const r = await renderCamClip(src, structuredClone(cam), from, frames, out, specData as unknown as Spec, encoders,
        (p) => { progressEl.textContent = `${p.done} / ${p.total} frames · ${p.fps.toFixed(2)} a second · about ${Math.round(p.eta)} s left`; }, () => cancelFlag, sound?.wav);
      await bridge.writeFile(file.replace(/\.[^.\\/]+$/, '') + '_runlog.json', new TextEncoder().encode(JSON.stringify({ ...(r.log as object ?? {}), export: { ...out, from, frames, sound: sound ? { file: sound.wav, chain: sound.notes } : 'as the source', cancelled: cancelFlag, seconds: (performance.now() - t0) / 1000 } }, null, 1)));
      status(cancelFlag ? 'EXPORT STOPPED. THE FRAMES SO FAR ARE SAVED.' : `EXPORTED: ${r.written}`, cancelFlag);
      if (!cancelFlag) { lastExport = file; void noteRecent(file, 'video'); }
      return cancelFlag ? '' : file;
    } catch (e) { status(`Export failed: ${(e as Error).message}`, true); return ''; }
    finally { exporting = false; progressEl.hidden = true; refreshConsole(); }
  }
  async function toEdit() {
    try {
      let msg: string;
      if (bridge) {
        const file = lastExport || await exportVideo();
        if (!file) return;
        msg = await addToEdit({ kind: 'video', name: file.split(/[\\/]/).pop() || 'camcorder', path: file, audio: !!clip?.audio, note: `CAMCORDER: ${styleOf(cam.style).name} (already through the camcorder and TV: set its look to off in the edit)` });
        lastExport = '';
      } else {
        if (!afterImg) return;
        const name = `${stamp()}.png`;
        msg = await addToEdit({ kind: 'photo', name, files: [{ name, data: new Uint8Array(await (await pngOf(afterImg)).arrayBuffer()) }], note: `CAMCORDER: ${styleOf(cam.style).name} (one frame; whole clips go across in the desktop app)` });
      }
      status(String(msg || 'ADDED TO THE EDIT').toUpperCase());
    } catch (e) { status(`ERROR: ${(e as Error).message}`, true); }
  }
  // ---------- the tape: several shots, one after another ----------
  interface Shot extends TapeShot { name: string }
  const tape: Shot[] = [];
  let tapeGap = 5;
  const shiftClock = (iso: string, secs: number) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?/.exec(iso);
    if (!m) return iso;
    return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] ?? 0)) + Math.round(secs) * 1000).toISOString().slice(0, 19);
  };
  function addShot() {
    const src: CamSource = clip ? { kind: 'clip', clip } : { kind: 'still', img: still ?? testScene(), name: srcName };
    const from = clip ? Math.max(0, Math.round(ui.exp.from * 25)) : 0;
    const frames = clip ? Math.max(1, Math.min(Math.floor(clip.fields / 2) - from, Math.round(ui.exp.seconds * 25))) : Math.round(cam.clipSeconds * 25);
    tape.push({ name: srcName, src, cam: structuredClone(cam), fromFrame: from, frames });
    // the camcorder's clock and counter carry on: the next shot starts after this one and the gap
    cam.dateStart = shiftClock(cam.dateStart, frames / 25 + tapeGap * 60);
    cam.counterStart = Math.round(cam.counterStart + frames / 25);
    status(`SHOT ${tape.length} ADDED TO THE TAPE. THE CLOCK MOVED ON ${tapeGap} MIN AND THE COUNTER WITH IT: SET UP THE NEXT SHOT.`);
    void requestRender(); refreshConsole();
  }
  function tapeBox2() {
    const total = tape.reduce((a, sh) => a + sh.frames, 0) / 25;
    const rows = tape.map((sh, k) => el('div', { class: 'keys', style: 'display:grid;grid-template-columns:minmax(0,1fr) auto auto auto auto;gap:4px;align-items:center' },
      el('span', { title: sh.cam.dateStart }, `${k + 1}. ${sh.name} · ${(sh.frames / 25).toFixed(1)} s · ${dateText(sh.cam, 0)} ${timeText(sh.cam, 0)}`),
      el('button', { class: 'key dark', title: 'Load this shot\'s settings back into the tab (the picture stays as it is)', onclick: () => { cam = structuredClone(sh.cam); syncKeys(); buildTimeRow(); refreshConsole(); void requestRender(); } }, 'Load'),
      el('button', { class: 'key dark', title: 'Move up', disabled: k === 0, onclick: () => { [tape[k - 1], tape[k]] = [tape[k], tape[k - 1]]; refreshConsole(); } }, '▲'),
      el('button', { class: 'key dark', title: 'Move down', disabled: k === tape.length - 1, onclick: () => { [tape[k + 1], tape[k]] = [tape[k], tape[k + 1]]; refreshConsole(); } }, '▼'),
      el('button', { class: 'key dark', title: 'Take this shot off the tape', onclick: () => { tape.splice(k, 1); refreshConsole(); } }, '✕')));
    return box('Tape: several shots',
      hint('Real home tapes are REC, pause, REC: shot after shot with the clock jumping on between them. Set up a shot, press Add this shot, set up the next, and export the whole tape as one video. Each join gets the record-start disturbance.'),
      slider({ label: 'Gap before the next shot', unit: 'min', min: 0, max: 600, step: 1, get: () => tapeGap, put: (v) => { tapeGap = v; }, help: 'How far the camcorder\'s clock jumps on after each shot you add (the counter only moves on by the shot\'s length, as REC pause stops the tape).' }),
      el('div', { class: 'keys two' },
        el('button', { class: 'key red', title: 'Put the shot set up here (picture, settings, start and length) on the tape', onclick: addShot }, 'Add this shot'),
        el('button', { class: 'key dark', title: 'Take every shot off the tape', disabled: !tape.length, onclick: () => { tape.length = 0; refreshConsole(); } }, 'Clear tape')),
      ...rows,
      ...(tape.length ? [el('div', { class: 'panel-display' }, `${tape.length} SHOT${tape.length > 1 ? 'S' : ''} · ${total.toFixed(1)} S`)] : []),
      ...(bridge && tape.length ? [el('div', { class: 'keys two' },
        el('button', { class: 'key red', title: 'Render every shot, one after another, into one video (with the choices in Save and export: format, size, motion, sound)', disabled: exporting, onclick: () => exportTape() }, 'Export tape'))] : []),
      ...(!bridge ? [hint('Exporting the tape needs the desktop app.')] : []));
  }
  // ---------- playing the tape back: a home VCR's moments, and the clip-show route ----------
  const plan: PlaybackPlan = structuredClone(PLAYBACK_DEFAULT);
  let routeName = '';   // '' = the home TV straight off the VCR; otherwise a TV Chain look
  const routeLooks = () => [...sampleLooks(tvSpec), ...loadPresets()];
  const tapePlay = (): TapePlay | undefined => {
    const look = routeName ? routeLooks().find((p) => p.name === routeName) : undefined;
    if (!plan.on && !look) return undefined;
    return { plan, route: look ? presetSettings(tvSpec, look) : undefined };
  };
  function playbackBox() {
    const KIND: Record<MomentKind, string> = { pause: 'Pause', cue: 'Search forward', review: 'Search back' };
    const add = (kind: MomentKind) => { const tot = tape.reduce((a, sh) => a + sh.frames, 0) / 25; plan.moments.push({ kind, at: +Math.min(tot, plan.moments.length ? plan.moments[plan.moments.length - 1].at + 2 : tot / 3).toFixed(1), secs: kind === 'pause' ? 2 : 1.5, speed: cspec.v('CAM.play_search', 'speed_default') }); plan.on = true; refreshConsole(); };
    const num = (m: Moment, k: 'at' | 'secs' | 'speed', step: number, min: number, max: number, help: string) => {
      const i = el('input', { type: 'number', step, min, max, value: m[k], title: help, style: 'width:4.5em' }) as HTMLInputElement;
      i.onchange = () => { m[k] = Math.max(min, Math.min(max, +i.value || 0)); i.value = String(m[k]); };
      return i;
    };
    const rows = plan.moments.map((m, k) => el('div', { class: 'keys', style: 'display:grid;grid-template-columns:minmax(0,1fr) auto auto auto auto;gap:4px;align-items:center' },
      el('span', {}, KIND[m.kind]),
      num(m, 'at', 0.1, 0, 3600, 'When, in seconds into the recording'),
      num(m, 'secs', 0.1, 0.1, 60, 'How long the button is held, in seconds'),
      m.kind === 'pause' ? el('span', { class: 'small' }, '') : num(m, 'speed', 1, 2, cspec.v('CAM.play_search', 'speed_max'), 'Search speed (times normal). Forward shows speed - 1 noise bars, back speed + 1'),
      el('button', { class: 'key dark', title: 'Take this moment out', onclick: () => { plan.moments.splice(k, 1); refreshConsole(); } }, '✕')));
    const looks = routeLooks();
    return box('Playing the tape back',
      hint('How the tape is watched. Switch on VCR playback for the moments people remember: the picture blanking for a moment after PLAY, pause with its noise bar, picture search with rolling bars, and blank tape before and after. "Watched on" sends the tape through a TV Chain look instead of straight to the home TV: a clip show, with the tape played into the studio and transmitted. Both go into Export tape.'),
      el('div', { class: 'keys two' },
        toggle('VCR playback', () => plan.on, (v) => { plan.on = v; }, 'Play the tape on a home VCR, with the moments below. Off: the tape plays straight through.', undefined, true),
        toggle('Loop', () => plan.loop, (v) => { plan.loop = v; if (v && plan.before <= 0) plan.before = 1; }, 'Start and end on blank tape snow so the video loops without a seam (for a found tape playing on a TV in the game).', undefined, true)),
      ...(plan.on ? [
        choice<'2' | '4'>('VCR', [['2', '2-head (pause bar)'], ['4', '4-head (clean pause)']], () => String(plan.heads) as '2' | '4', (v) => { plan.heads = +v as 2 | 4; }, 'A 2-head VCR cannot give a clean still on SP or LP; a 4-head one has extra heads for pause and search (CAM.play_still, CAM.play_search).'),
        slider({ label: 'Blank tape before', unit: 's', min: 0, max: 10, step: 0.5, get: () => plan.before, put: (v) => { plan.before = v; }, help: 'Snow from the blank tape before the recording starts.' }),
        toggle('Blank after PLAY', () => plan.squelch, (v) => { plan.squelch = v; }, `The VCR blanks the picture for a moment after PLAY while its servos settle (${cspec.v('CAM.play_squelch', 'blank_s')} s, CAM.play_squelch).`),
        choice<BlankKind>('After the recording', [['snow', 'Blank tape (snow)'], ['blue', 'The VCR\'s blue screen (later VCRs)'], ['black', 'Black']], () => plan.afterKind, (v) => { plan.afterKind = v; }, `What plays when the recording ends. Blue screens came on VCRs from about ${cspec.v('CAM.play_ends', 'blue_from_year')} (stand-in). Loop always ends on snow.`),
        slider({ label: 'After, for', unit: 's', min: 0, max: 20, step: 0.5, get: () => plan.after, put: (v) => { plan.after = v; }, help: 'How long it plays on after the recording ends.' }),
        slider({ label: 'Pause bar place (tracking)', unit: '', min: 0.05, max: 0.95, step: 0.01, get: () => plan.barY, put: (v) => { plan.barY = v; }, help: 'Where the 2-head pause bar sits: 0 the top of the picture, 1 the bottom. The tracking control moved it.' }),
        el('div', { class: 'keys col3' },
          el('button', { class: 'key', title: 'Add a pause', onclick: () => add('pause') }, '+ Pause'),
          el('button', { class: 'key', title: 'Add a picture search forward (cue)', onclick: () => add('cue') }, '+ Search ▶▶'),
          el('button', { class: 'key', title: 'Add a picture search back (review)', onclick: () => add('review') }, '+ Search ◀◀')),
        ...(rows.length ? [el('div', { class: 'small' }, 'Moment · at (s) · for (s) · speed (x)'), ...rows] : [])] : []),
      choice<string>('Watched on', [['', 'Home TV, straight off the VCR'], ...looks.map((p): [string, string] => [p.name, `Clip show: ${p.name}`])], () => routeName, (v) => { routeName = v; }, 'A clip show: the tape played into a studio, then the whole TV Chain look (studio, transmission, the viewer\'s set). Needs the Home TV view. Your saved TV CHAIN looks are listed after the samples.'),
      ...(tape.length && tapePlay() ? [el('div', { class: 'panel-display' }, `PLAYS AS ${(tapePlayFrames(tape, tapePlay()!).length / 25).toFixed(1)} S`)] : []));
  }
  async function exportTape() {
    if (!bridge || exporting || !tape.length) return;
    const file = await exportPath(`${stamp()}_tape.${ui.exp.container}`, { name: CONTAINERS[ui.exp.container], extensions: [ui.exp.container] }, 'Save the tape');
    if (!file) return;
    const shots: TapeShot[] = tape.map((sh, k) => ({ ...sh, cam: { ...structuredClone(sh.cam), recGlitch: k > 0 || sh.cam.recGlitch } }));
    const anySound = shots.some((sh) => sh.cam.sound.on || (sh.src.kind === 'clip' && !!sh.src.clip.audio));
    const out: VideoExport = { kind: 'video', file, container: ui.exp.container, size: ui.exp.size, motion: ui.exp.motion, sound: ui.exp.sound && anySound };
    exporting = true; cancelFlag = false; refreshConsole(); progressEl.hidden = false; progressEl.textContent = 'Starting…';
    const t0 = performance.now();
    try {
      let sound: { wav: string; notes: string[] } | undefined;
      const play = tapePlay();
      if (out.sound) { progressEl.textContent = 'Making the camcorder sound…'; sound = await makeCamSound(shots.map((sh) => sh.cam.sound.on ? sh : { ...sh, cam: { ...sh.cam, sound: { ...sh.cam.sound, on: true, motors: 0, handling: 0, wind: 0, alc: false } } }), file, play); }
      const r = await renderCamTape(shots, out, specData as unknown as Spec, encoders,
        (p) => { progressEl.textContent = `${p.done} / ${p.total} frames · ${p.fps.toFixed(2)} a second · about ${Math.round(p.eta)} s left`; }, () => cancelFlag, sound?.wav, play);
      await bridge.writeFile(file.replace(/\.[^.\\/]+$/, '') + '_runlog.json', new TextEncoder().encode(JSON.stringify({ ...(r.log as object ?? {}),
        tape: tape.map((sh) => ({ name: sh.name, from: sh.fromFrame, frames: sh.frames, settings: sh.cam })), playback: plan.on ? plan : 'straight through', route: routeName || 'home TV', export: { ...out, sound: sound ? { file: sound.wav, chain: sound.notes } : 'as the sources', cancelled: cancelFlag, seconds: (performance.now() - t0) / 1000 } }, null, 1)));
      status(cancelFlag ? 'EXPORT STOPPED. THE FRAMES SO FAR ARE SAVED.' : `EXPORTED THE TAPE: ${r.written}`, cancelFlag);
      if (!cancelFlag) { lastExport = file; void noteRecent(file, 'video'); }
    } catch (e) { status(`Tape export failed: ${(e as Error).message}`, true); }
    finally { exporting = false; progressEl.hidden = true; refreshConsole(); }
  }
  function exportBox() {
    const put = <K extends keyof typeof ui.exp>(k: K) => (v: (typeof ui.exp)[K]) => { ui.exp[k] = v; persist(); };
    const len = clipSeconds();
    return box('Save and export',
      el('div', { class: 'keys col3' },
        el('button', { class: 'key red', title: 'Save the picture on the monitor as a PNG', onclick: savePicture }, 'Save picture'),
        el('button', { class: 'key', title: 'Save every setting here (camcorder, clock, the display layout) as a .json file', onclick: saveLook }, 'Save settings'),
        el('button', { class: 'key', title: 'Load a .camcorder.json settings file (or a display layout saved for Unity)', onclick: () => lookIn.click() }, 'Load settings')),

      el('div', { class: 'keys col3' },
        el('button', { class: 'key red', title: bridge ? 'Render the clip (or the still as a clip) to a video and put it in the EDIT tab\'s bin' : 'Put the picture on the monitor in the EDIT tab (whole clips go across in the desktop app)', onclick: toEdit, disabled: exporting }, 'Add to edit'),
        el('button', { class: 'key', title: bridge ? 'The on-screen display alone as a see-through video (MOV ProRes 4444 with alpha), any length, to lay over footage in any editor' : 'The on-screen display alone, a see-through PNG per frame (25 a second) in a .zip (the desktop app saves a see-through video instead)', onclick: saveOsd }, 'Display alone'),
        el('button', { class: 'key red', title: 'For the game: the display as a layout file (.camcorder-osd.json). The game draws it live with the same character ROM: the clock really runs, REC blinks, the counter counts.', onclick: saveLayout }, 'Display for Unity')),
      ...(!bridge ? [hint('Video export runs in the desktop app (it has FFmpeg built in). Here you can save pictures, the display for Unity and settings.')] : [
        ...(clip ? [
          slider({ label: 'Start at', unit: 's', min: 0, max: +len.toFixed(2), step: 0.04, get: () => ui.exp.from, put: (v) => { ui.exp.from = v; }, help: 'Where in the video REC is pressed (the camcorder\'s clock and autos start here).' }),
          slider({ label: 'Length', unit: 's', min: 0.04, max: +len.toFixed(2), step: 0.04, get: () => ui.exp.seconds, put: (v) => { ui.exp.seconds = v; }, help: 'How much to record.' })] : []),
        choice<Container>('Video format', Object.entries(CONTAINERS) as [Container, string][], () => ui.exp.container, put('container'), 'MP4 plays anywhere. MOV ProRes keeps 10-bit quality for editing. MKV FFV1 loses nothing.'),
        choice<OutSize>('Size', Object.entries(SIZES) as [OutSize, string][], () => ui.exp.size, put('size'), '768 x 576 is the picture as made. The HD sizes upscale for YouTube and editing.'),
        choice<OutMotion>('Motion', Object.entries(MOTIONS) as [OutMotion, string][], () => ui.exp.motion, put('motion'), '25i keeps true interlace; 50p shows each field as its own frame (how a camcorder\'s motion looked on a TV).'),
        el('div', { class: 'keys col3' },
          toggle('Sound', () => ui.exp.sound, (v) => { ui.exp.sound = v; persist(); }, 'Keep the video\'s sound.'),
          el('button', { class: 'key red', title: 'Render the clip with the choices above', disabled: exporting, onclick: () => exportVideo() }, 'Export video'),
          el('button', { class: 'key dark', title: 'Stop the export', disabled: !exporting, onclick: () => { cancelFlag = true; } }, 'Cancel')),
        el('div', { class: 'keys two' },
          el('button', { class: 'key', title: 'YouTube: MP4 (H.264, AAC sound), 1440 x 1080 4:3, 50p so the camcorder motion stays smooth', disabled: exporting, onclick: () => exportVideo('youtube') }, 'Export for YouTube'),
          el('button', { class: 'key', title: 'Unity: MP4 768 x 576, 25p, for a Video Player or video texture', disabled: exporting, onclick: () => exportVideo('unity') }, 'Export for Unity')),
        hint('A Run Log (every setting and stage, the stand-ins) is saved beside every video.')]));
  }
  function sourcesBox() {
    return box('Sources and stand-ins',
      hint('Numbers come from docs/camcorder-spec.json (period manuals and spec sheets first, then research; Google notes only as leads) and the TV Chain\'s research table. Stand-ins, labelled:'),
      el('div', { class: 'small' }, ...cstandIns().map((t) => el('div', {}, '• ' + t))));
  }

  function refreshConsole() {
    const top = con.scrollTop;
    con.replaceChildren(pictureBox(), camBox(), lightBox(), wbBox(), focusBox(), zoomBox(), recBox(), tapeBox(), soundBox(), clockBox(), historyBox(), osdBox(), selectedBox(), exportBox(), tapeBox2(), playbackBox(), sourcesBox());
    con.scrollTop = top;
  }

  buildTimeRow();
  refreshConsole();
  setStill(testScene(), 'test scene');
  return {
    refresh() { draw(); void requestRender(); },
    test: { get cam() { return cam; }, set(c: unknown) { cam = mergeCam(c); syncKeys(); buildTimeRow(); refreshConsole(); void requestRender(); }, get busy() { return busy || queued; }, get log() { return lastLog; },
      loadUrl: async (u: string) => { const b = await (await fetch(u)).blob(); await openFile(new File([b], u.split('/').pop() || 'picture')); } },
  };
}
