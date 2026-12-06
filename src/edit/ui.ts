// EDIT mode: the editor tab (rebuild, 3 Dec 2026). A monitor (the clean picture on the graphics card, or one frame
// through the TV look), the bin, the clip's own controls, transitions, the export, and a timeline with as many picture
// layers and sound tracks as you like. MolkeFKIC's asks: cut or delete just this layer or every layer at once, layers
// that can be moved, sized, turned, warped and keyed with keyframes, DVE transitions dragged onto a cut, simple fades
// and crossfades, MP4 in and MP4 or MP3 out, with or without the TV look.
// The look itself is the TV CHAIN tab's: the editor never changes it; the look export runs the programme through it once.
import type { Spec } from '../chain/spec';
import type { ChainSettings } from '../chain/settings';
import { Pool, rateChoices, CONTAINERS, MOTIONS, SIZES, type Container, type OutMotion, type OutSize } from '../chain/media';
import { bridge } from '../desktop/bridge';
import { exportPath, exportFolder } from '../desktop/save';
import { readCaption } from '../chain/extras/caption';
import { ITEM_KINDS, type ItemKind, type ClockFace } from '../chain/extras/sequence';
import { noteRecent } from '../files';
import { askText } from '../ui/dialog';
import {
  Project, Media, Clip, TrackId, Track, MediaKind, KIND_TAG, FPS, newProject, uid, defaultTrack, defaultLength,
  maxLength, endOf, projectLength, tc, parseTc, readProject, picOf, envelope, trackOf, fits, addTrack, kindsFor,
  before, after, joinSpan, overwrite, audioTracks, isAudioTrack, isKeyMedia, sourceLength, sourceRange, openGap,
  volAt, duckLine, DUCK_DEFAULT, type TrackRole,
} from './project';
import { handles as tHandles, inside as tInside, type Shape as TShape } from '../ui/transform';
import { xfAt, shapePts, mapper, isWarped, shapeFromPoints, CHROMA_DEFAULT, type XfState, type XfKey, type Pt } from './layerfx';
import { putFiles, saveProject, loadProject, tidyFiles, packProject, unpackProject, type StoredFile } from './store';
import { Sources } from './sources';
import { buildMix } from './mix';
import { Preview } from './preview';
import { Thumbs } from './thumbs';
import { newSubs, fromSrt, toSrt, wordsOf, SUB_PRESETS, SUB_FONTS, type SubItem, type Subs } from './subs';
import { exportEdit, editRange } from './render';
import { hearSpeech, speechTracks, SPEECH_MODELS, SPEECH_LANGS } from './speech';
import { exportPlain, exportMp3 } from './plain';
import { onIncoming, onDve, type Incoming } from './inbox';
import { audioLookPicker } from '../audio';
import { LIBRARY, CATEGORIES, dvePreset, myEffects } from '../dve/library';
import type { DvePreset } from '../dve/types';
import type { Kind as DveKind } from '../dve/types';
import { tabStatus } from '../log';

/** What the editor needs from the TV CHAIN tab: its current look, and the machine's facts. */
export interface EditHost {
  spec: Spec;
  settings(): ChainSettings;
  lookName(): string;
  useGpu(): boolean;
  ffmpegOk(): boolean;
  encoders(): string[];
  showMode(mode: string): void;
}

type El = <K extends keyof HTMLElementTagNameMap>(tag: K, props?: Record<string, unknown>, ...kids: (Node | string | null | false)[]) => HTMLElementTagNameMap[K];
const el: El = (tag, props = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v === undefined || v === null) continue;
    if (k.startsWith('on') && typeof v === 'function') (e as unknown as Record<string, unknown>)[k] = v;
    else if (k in e && k !== 'list') (e as unknown as Record<string, unknown>)[k] = v;
    else e.setAttribute(k, String(v));
  }
  for (const c of kids) if (c !== null && c !== false) e.append(c);
  return e;
};
const VIDEO = ['mp4', 'mov', 'm4v', 'mkv', 'avi', 'mts', 'm2ts', 'mxf', 'webm', 'mpg', 'mpeg', 'dv', 'wmv'];
const PHOTO = ['png', 'jpg', 'jpeg', 'webp', 'bmp', 'tif', 'tiff'];
const SOUND = ['wav', 'mp3', 'aac', 'm4a', 'flac', 'ogg', 'aif', 'aiff'];
const ext = (n: string) => (n.split('.').pop() || '').toLowerCase();
const base = (p: string) => p.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || p;
const secs = (f: number) => `${(f / FPS).toFixed(f % FPS ? 2 : 0)} s`;
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
/** The plain export's picture sizes (TV look off). */
const CANVASES: [string, string][] = [['1920x1080', '1920 x 1080 (16:9, HD)'], ['1280x720', '1280 x 720 (16:9)'], ['1440x1080', '1440 x 1080 (4:3)'],
  ['1080x1920', '1080 x 1920 (upright, phones)'], ['1080x1080', '1080 x 1080 (square)']];
/** PAINT's tools for a layer, by the same names (src/paint/app.ts), so the two tabs work alike. */
type LTool = 'move' | 'rotate' | 'skew' | 'persp' | 'warp' | 'crop';
const LTOOLS: [LTool, string, string][] = [
  ['move', 'move / size', 'move / size: drag inside to move; corners size it, side handles stretch it; the round handle turns it. Shift: free shape.'],
  ['rotate', 'rotate', 'rotate: drag anywhere to turn it round its middle (Shift: 15° steps).'],
  ['skew', 'skew', 'skew: drag the top or bottom handle along its side to slant it.'],
  ['persp', 'perspective', 'perspective: drag any corner on its own.'],
  ['warp', 'warp', 'warp: drag any of the 16 points to bend it.'],
  ['crop', 'crop', 'crop: drag its edges in. Nothing is thrown away: drag them out again any time.'],
];

export function startEdit(root: HTMLElement, host: EditHost) {
  // ---------- state ----------
  let proj: Project = newProject();
  let head = 0;                          // the playhead (frame)
  let sel = new Set<string>();           // selected clips
  let selJoin: string | null = null;     // a selected cut (the clip after it)
  let curTrack: TrackId | null = null;   // the layer you're on (last clicked)
  let binSel: string | null = null;
  // the source viewer (the monitor's other side): a bin item on its own, with its own playhead and in / out marks
  let selSub: string | null = null;      // a selected subtitle line
  let view: 'prog' | 'src' = 'prog', srcId: string | null = null, srcHead = 0, binFind = '';
  let ppf = 4;                           // timeline pixels per frame
  let tool: 'select' | 'blade' = 'select', snapOn = true, ltool: LTool = 'move', shapeLock = true;
  let lookView = false;
  let picking = false;                   // the chroma key's colour picker is armed
  const undo: string[] = [], redo: string[] = [];
  const src = new Sources('preview');
  const ui = { lookOn: true, container: 'mp4' as Container, motion: '25i' as OutMotion, size: 'sq768' as OutSize, sound: true, tcat: '', binSort: 'added' as 'added' | 'name' | 'length' | 'kind', speechModel: 'large-v3-turbo-q5_0', speechLang: 'auto', speechReplace: true };
  try { Object.assign(ui, JSON.parse(localStorage.getItem('fkic.edit.ui') || '{}')); ppf = Number(JSON.parse(localStorage.getItem('fkic.edit.ppf') || '4')) || 4; } catch { /* */ }
  let exporting = false, cancel = false;

  const media = (id: string) => proj.media.find((m) => m.id === id);
  const clipById = (id: string | null) => proj.clips.find((c) => c.id === id) ?? null;
  const selected = () => proj.clips.filter((c) => sel.has(c.id));
  const one = () => { const s = selected(); return s.length === 1 ? s[0] : null; };
  const linked = (c: Clip) => (c.link ? proj.clips.filter((o) => o.link === c.link) : [c]);
  const withLinks = (cs: Clip[]) => [...new Set(cs.flatMap(linked))];
  const lockedT = (t: TrackId) => !!trackOf(proj, t)?.lock;
  let saveTimer = 0;
  const persist = () => { clearTimeout(saveTimer); saveTimer = window.setTimeout(() => { saveProject(proj).catch(() => {}); }, 300); };
  const snapshot = () => { undo.push(JSON.stringify(proj)); if (undo.length > 200) undo.shift(); redo.length = 0; };
  const changed = (redrawSide = true) => { persist(); pv.edited(); drawTimeline(); if (redrawSide) refreshSide(); void showFrame(); };
  const edit = (fn: () => void) => { snapshot(); fn(); changed(); };

  // ---------- layout ----------
  const glCanvas = el('canvas', { width: 1024, height: 576, tabindex: 0, 'aria-label': 'Programme monitor', class: 'edit-gl' }) as HTMLCanvasElement;
  const lookCanvas = el('canvas', { width: 768, height: 576, class: 'edit-lookpic', hidden: true }) as HTMLCanvasElement;
  const overlay = el('canvas', { class: 'edit-overlay' }) as HTMLCanvasElement;
  const decksHost = el('div', { hidden: true });
  const monitor = el('div', { class: 'monitor edit-monitor' }, glCanvas, lookCanvas, overlay, decksHost);
  const statusEl = el('div', { class: 'panel-display' }, 'EDIT · READY');
  const status = (msg: string, warn = false) => tabStatus(statusEl, 'EDIT', msg, warn);
  const meterEl = el('div', { class: 'edit-meter', title: 'The frame-time meter: pictures shown a second while playing, how long each took to draw, and frames dropped to keep time with the sound.' }, '');
  const tcEl = el('div', { class: 'edit-tc', title: 'Where the playhead is (hours:minutes:seconds:frames, 25 frames a second). Click to type a time.' }, tc(0));
  const viewKey = el('button', { class: 'key dark', title: 'Clean: the programme off the vision mixer, on the graphics card (fast, for cutting and playing). Through the look: this frame run through the whole TV Chain look, exactly as the look export will be (L).' }, 'Clean') as HTMLButtonElement;
  const playKey = el('button', { class: 'key red', title: 'Play / stop (Space), with the sound.' }, '▶ Play') as HTMLButtonElement;
  const transport = el('div', { class: 'edit-transport' },
    el('button', { class: 'key dark', title: 'To the start (Home)', onclick: () => seek(0) }, '|◀'),
    el('button', { class: 'key dark', title: 'Back one frame (←; Shift: one second)', onclick: () => seek(cur() - 1) }, '◀'),
    playKey,
    el('button', { class: 'key dark', title: 'On one frame (→; Shift: one second)', onclick: () => seek(cur() + 1) }, '▶'),
    el('button', { class: 'key dark', title: 'To the end (End)', onclick: () => seek(view === 'src' ? Infinity : projectLength(proj)) }, '▶|'),
    tcEl, viewKey);
  const progKey = el('button', { class: 'key dark on', title: 'Programme: the edit as it plays out (Q switches)' }, 'Programme') as HTMLButtonElement;
  const srcKey = el('button', { class: 'key dark', title: 'Source: one thing from the bin on its own, to find and mark the part you want before it goes on the timeline (double-click it in the bin; Q switches)' }, 'Source') as HTMLButtonElement;
  const viewSwitch = el('div', { class: 'edit-viewsw' }, srcKey, progKey);
  const srcBar = el('div', { class: 'edit-srcbar', title: 'Click or drag to move through the source. The lit part is what goes on the timeline.' });
  const srcInfo = el('div', { class: 'small edit-srcinfo' });
  const srcDrag = el('div', { class: 'edit-srcdrag', draggable: 'true', title: 'Drag the marked part onto a layer (it goes over what is there)' }, '⇩ Drag to a layer');
  const srcRow = el('div', { class: 'edit-srcrow', hidden: true },
    srcBar,
    el('div', { class: 'edit-transport' },
      el('button', { class: 'key dark', title: 'Mark the start of the part you want here (I)', onclick: () => markSrc('in') }, 'Mark in'),
      el('button', { class: 'key dark', title: 'Mark the end of the part you want here (O)', onclick: () => markSrc('out') }, 'Mark out'),
      el('button', { class: 'key dark', title: 'Take the marks away (all of it is used)', onclick: () => markSrc('clear') }, 'Clear marks'),
      el('button', { class: 'key', title: 'Insert (,): put the marked part at the programme playhead on the layer you\'re on, pushing everything after it on every unlocked layer later', onclick: () => placeSource('insert') }, 'Insert'),
      el('button', { class: 'key', title: 'Overwrite (.): put the marked part at the programme playhead on the layer you\'re on, over what is there', onclick: () => placeSource('overwrite') }, 'Overwrite'),
      srcDrag),
    srcInfo);
  const side = el('aside', { class: 'console edit-console', 'data-title': 'Edit controls' });
  const left = el('main', { class: 'monitor-side edit-left', 'data-title': 'Programme' }, viewSwitch, monitor, transport, srcRow, meterEl, statusEl);
  const tlBar = el('div', { class: 'tl-bar' });
  const tl = el('div', { class: 'edit-timeline' });
  root.append(el('div', { class: 'edit-top', id: 'edit-desk' }, left, side), el('div', { class: 'edit-tl-window' }, el('div', { class: 'pane-title' }, 'Timeline'), tlBar, tl));

  const pv = new Preview(glCanvas, src, () => host.settings(), decksHost);
  const thumbs = new Thumbs(() => host.settings(), () => !pv.playing && !exporting, () => { if (!side.contains(document.activeElement) || document.activeElement?.tagName !== 'INPUT') refreshSide(); });
  const frameAspect = () => (ui.lookOn ? 4 / 3 : proj.canvas.w / proj.canvas.h);
  function fitMonitor() {
    pv.setFrame(frameAspect());
    monitor.style.aspectRatio = `${pv.w} / ${pv.h}`;
    monitor.style.maxWidth = `calc((100vh - 470px) * ${pv.w / pv.h})`;
  }

  // ---------- the monitor ----------
  let showing = false, showAgain = false, showTicket = 0;
  async function showFrame() {
    if (pv.playing) return;
    if (showing) { showAgain = true; return; }
    showing = true;
    const ticket = ++showTicket;
    try {
      const lv = lookView && view === 'prog';
      glCanvas.hidden = lv; lookCanvas.hidden = !lv;
      const sp = view === 'src' ? srcProject() : null;
      if (view === 'src') {
        fitMonitor();
        if (sp) await pv.show(sp, srcHead, false); else await pv.show(newProject(), 0, false);
        const m = sp && media(srcId!);
        status(m ? `SOURCE · ${m.name.toUpperCase()} · ${tc(srcHead)}${m.kind === 'sound' ? ' · SOUND ONLY' : ''}` : 'SOURCE · DOUBLE-CLICK SOMETHING IN THE BIN TO OPEN IT HERE');
      } else if (lv) await showThroughLook(ticket);
      else {
        fitMonitor();
        const t0 = performance.now();
        await pv.show(proj, head, false);
        status(`EDIT · ${tc(head)} · CLEAN (TV LOOK OFF) · ${(performance.now() - t0).toFixed(0)} MS${proj.clips.length ? '' : ' · ADD SOMETHING FROM THE BIN'}`);
      }
    } catch (e) { status((e as Error).message, true); }
    finally { showing = false; }
    drawOverlay();
    if (showAgain) { showAgain = false; void showFrame(); }
  }
  let lookPool: Pool | null = null;
  async function showThroughLook(ticket: number) {
    status(`EDIT · ${tc(head)} · RUNNING THIS FRAME THROUGH THE LOOK (${host.lookName().toUpperCase()})…`);
    lookPool ??= new Pool(host.spec, 1);
    const full = new Sources('full');
    const s = await buildMix(proj, head, full);
    const t0 = performance.now();
    const r = await lookPool.frame({ type: 'mixframe', job: ticket, frame: head, settings: structuredClone(host.settings()), src: s, want: { rgb8: true }, gpu: host.useGpu() });
    if (ticket !== showTicket) return;
    monitor.style.aspectRatio = '4 / 3';
    lookCanvas.getContext('2d')!.putImageData(new ImageData(r.rgb8!, r.width, r.height), 0, 0);
    status(`EDIT · ${tc(head)} · THROUGH THE LOOK: ${host.lookName().toUpperCase()} · ${((performance.now() - t0) / 1000).toFixed(1)} S`);
  }
  viewKey.onclick = () => setLookView(!lookView);
  function setLookView(on: boolean) { lookView = on; viewKey.textContent = on ? 'Through the look' : 'Clean'; viewKey.classList.toggle('on', on); if (on && pv.playing) stop(); void showFrame(); }

  /** the playhead of the side the monitor shows */
  const cur = () => (view === 'src' ? srcHead : head);
  function seek(f: number) {
    if (view === 'src') {
      const m = srcId ? media(srcId) : null;
      srcHead = m ? clamp(Math.round(f), 0, sourceLength(m) - 1) : 0;
      tcEl.textContent = tc(srcHead); drawSrcBar();
      if (!pv.playing) void showFrame();
      return;
    }
    head = Math.max(0, Math.round(f));
    tcEl.textContent = tc(head);
    placeHead();
    if (!pv.playing) void showFrame();
  }
  tcEl.onclick = async () => {
    const t = await askText('Go to', 'Go to (frames, seconds like 12s, or 00:00:12:05)', tc(cur()));
    const f = t === null ? null : parseTc(t);
    if (f !== null) seek(f);
  };

  // ---------- playing (the clean picture with its sound, kept to the sound's clock) ----------
  function play() {
    if (pv.playing) return stop();
    if (view === 'src') return playSource();
    if (head >= projectLength(proj)) head = 0;
    if (lookView) setLookView(false);
    fitMonitor();
    playKey.textContent = '■ Stop'; playKey.classList.add('on');
    overlay.getContext('2d')!.clearRect(0, 0, overlay.width, overlay.height);
    pv.play(() => proj, head, (f) => {
      head = f; tcEl.textContent = tc(f); placeHead();
      const s = pv.stats;
      meterEl.textContent = `PLAYING · ${s.fps.toFixed(1)} FRAMES A SECOND · ${s.drawMs.toFixed(1)} MS A FRAME · ${s.dropped} DROPPED${s.late ? ` · ${s.late} DVE FRAMES HELD` : ''}`;
      meterEl.classList.toggle('warn', s.fps < 24 && s.frames > 25);
    }, () => stop()).catch((e) => { status((e as Error).message, true); stop(); });
  }
  function stop() {
    pv.stop(); playKey.textContent = '▶ Play'; playKey.classList.remove('on');
    const s = pv.stats;
    if (s.frames) meterEl.textContent = `LAST PLAY · ${s.fps.toFixed(1)} FRAMES A SECOND · ${s.drawMs.toFixed(1)} MS A FRAME · ${s.dropped} DROPPED`;
    void showFrame();
  }
  playKey.onclick = () => play();

  // ---------- the source viewer ----------
  /** the bin item on its own: a little edit of just it (its sound too), shown and played by the same preview */
  function srcProject(): Project | null {
    const m = srcId ? media(srcId) : null;
    if (!m) return null;
    const p = newProject();
    p.tracks = [{ id: 'src-v', kind: 'video', name: 'S' }, { id: 'src-a', kind: 'audio', name: 'SA' }];
    p.media = [m]; p.canvas = proj.canvas;
    const len = sourceLength(m), c = (id: string, track: string): Clip => ({ id, media: m.id, track, start: 0, in: 0, len, fadeIn: 0, fadeOut: 0 });
    if (m.kind !== 'sound') p.clips.push(c(`src-${m.id}`, 'src-v'));
    if (m.kind === 'sound' || (m.kind === 'video' && m.audio)) p.clips.push(c(`srca-${m.id}`, 'src-a'));
    return p;
  }
  function setView(v: 'prog' | 'src') {
    if (pv.playing) stop();
    view = v;
    srcKey.classList.toggle('on', v === 'src'); progKey.classList.toggle('on', v === 'prog');
    left.dataset.title = v === 'src' ? 'Source' : 'Programme';
    const pt = left.querySelector(':scope > .pane-title');
    if (pt?.firstChild?.nodeType === Node.TEXT_NODE) pt.firstChild.textContent = left.dataset.title;
    left.classList.toggle('edit-src', v === 'src');
    srcRow.hidden = v !== 'src'; viewKey.disabled = v === 'src';
    tcEl.textContent = tc(cur());
    drawSrcBar(); void showFrame();
  }
  srcKey.onclick = () => setView('src');
  progKey.onclick = () => setView('prog');
  /** open a bin item in the source viewer, where its marks left it */
  function openSource(m: Media) {
    srcId = m.id; binSel = m.id;
    srcHead = clamp(m.mark?.in ?? 0, 0, sourceLength(m) - 1);
    refreshSide(); setView('src');
  }
  function playSource() {
    const sp = srcProject();
    if (!sp) return status('Double-click something in the bin to open it here first.', true);
    if (srcHead >= sourceLength(sp.media[0]) - 1) srcHead = 0;
    fitMonitor();
    playKey.textContent = '■ Stop'; playKey.classList.add('on');
    overlay.getContext('2d')!.clearRect(0, 0, overlay.width, overlay.height);
    pv.play(() => sp, srcHead, (f) => { srcHead = f; tcEl.textContent = tc(f); drawSrcBar(); }, () => stop())
      .catch((e) => { status((e as Error).message, true); stop(); });
  }
  function markSrc(which: 'in' | 'out' | 'clear') {
    const m = srcId ? media(srcId) : null;
    if (!m) return status('Double-click something in the bin to open it here first.', true);
    snapshot();
    const k = { ...m.mark };
    if (which === 'clear') delete m.mark;
    else {
      if (which === 'in') { k.in = srcHead; if (k.out !== undefined && k.out <= srcHead) delete k.out; }
      else { k.out = srcHead + 1; if (k.in !== undefined && k.in > srcHead) delete k.in; }
      m.mark = k;
    }
    persist(); drawSrcBar(); refreshSide();
    const r = sourceRange(m);
    status(which === 'clear' ? 'MARKS TAKEN AWAY: ALL OF IT GOES ON' : `MARKED ${tc(r.in)} TO ${tc(r.in + r.len)} (${secs(r.len)})`);
  }
  function drawSrcBar() {
    const m = srcId ? media(srcId) : null;
    if (!m) { srcBar.replaceChildren(); srcInfo.textContent = 'Nothing open: double-click something in the bin.'; return; }
    const n = sourceLength(m), r = sourceRange(m), pc = (f: number) => `${(f / n) * 100}%`;
    srcBar.replaceChildren(
      el('div', { class: 'mk', style: `left:${pc(m.frames > 0 ? r.in : m.mark?.in ?? 0)};width:${pc(r.len)}` }),
      el('div', { class: 'hd', style: `left:${pc(srcHead)}` }));
    srcInfo.textContent = `${m.name} · ${m.frames > 0 ? `${secs(n)} long` : 'a still: mark how long you want it'} · ${m.mark ? `marked ${tc(m.frames > 0 ? r.in : m.mark.in ?? 0)} to ${tc((m.frames > 0 ? r.in : m.mark.in ?? 0) + r.len)}` : 'no marks (all of it)'} · ${secs(r.len)} goes on`;
  }
  srcBar.onpointerdown = (e) => {
    const m = srcId ? media(srcId) : null;
    if (!m) return;
    srcBar.setPointerCapture(e.pointerId);
    const go = (ev: PointerEvent) => { const b = srcBar.getBoundingClientRect(); seek(((ev.clientX - b.left) / b.width) * sourceLength(m)); };
    go(e);
    srcBar.onpointermove = (ev) => { if (ev.buttons) go(ev); };
  };
  srcDrag.ondragstart = (e) => { if (srcId) e.dataTransfer?.setData('text/fkic-source', srcId); };
  /** The source's marked part onto the timeline at `at` (the programme playhead) on `track` (the layer you're on).
   *  Overwrite lays it over what is there; insert cuts every unlocked layer there and pushes what follows later. */
  function placeSource(how: 'insert' | 'overwrite', track?: TrackId, at = head) {
    const m = srcId ? media(srcId) : null;
    if (!m) return status('Double-click something in the bin to open it in the source viewer first.', true);
    const t = track ?? (curTrack && fits(proj, m, curTrack) && !lockedT(curTrack) ? curTrack : defaultTrack(proj, m.kind));
    if (lockedT(t)) return status(`${trackName(t)} is locked.`, true);
    if (!fits(proj, m, t)) return status(`${KIND_TAG[m.kind]} can't go on ${trackName(t)}.`, true);
    const r = sourceRange(m);
    snapshot();
    if (how === 'insert') {
      const ts = new Set(proj.tracks.filter((x) => !x.lock).map((x) => x.id));
      const relink = new Map<string, string>();
      for (const c of proj.clips.filter((x) => ts.has(x.track) && at > x.start && at < endOf(x))) {
        const b = splitAt(c, at);
        if (b && c.link) { if (!relink.has(c.link)) relink.set(c.link, uid()); b.link = relink.get(c.link); }
      }
      openGap(proj, at, r.len, ts);
    }
    const c = putClip(m, t, at, r);
    status(`${how === 'insert' ? 'INSERTED' : 'PUT'} ${secs(r.len)} OF "${m.name.toUpperCase()}" ON ${trackName(c.track)} AT ${tc(at)}`);
    changed();
  }

  // ---------- adding things ----------
  async function addMedia(m: Media, place: 'head' | 'end' | 'none' = 'end', track?: TrackId): Promise<Clip | null> {
    snapshot();
    proj.media.push(m);
    if (m.path && bridge) bridge.keepReadable([m.path]).catch(() => {});
    let c: Clip | null = null;
    if (place !== 'none') c = putClip(m, track ?? defaultTrack(proj, m.kind), place === 'head' ? head : null);
    binSel = m.id;
    changed();
    return c;
  }
  /** A clip of `m` on `track` at `at` (null: after the last clip on that track), laid over what is there. A video
   *  with sound on a picture layer brings its sound too, as a linked clip on the first sound track. */
  function putClip(m: Media, track: TrackId, at: number | null, r = { in: 0, len: defaultLength(m) }): Clip {
    const endOn = (t: TrackId) => proj.clips.filter((c) => c.track === t).reduce((a, c) => Math.max(a, endOf(c)), 0);
    const start = at ?? endOn(track);
    const c: Clip = { id: uid(), media: m.id, track, start, in: r.in, len: r.len, fadeIn: 0, fadeOut: 0,
      ...(m.kind === 'generator' && m.gen && m.gen.kind !== 'black' && m.gen.kind !== 'clock' ? { tone: true } : {}) };
    proj.clips.push(c); overwrite(proj, c);
    if (m.kind === 'video' && m.audio && !isAudioTrack(proj, track)) {
      const at2 = audioTracks(proj).find((t) => !t.lock && !proj.clips.some((o) => o.track === t.id && o.start < endOf(c) && endOf(o) > c.start)) ?? audioTracks(proj)[0] ?? addTrack(proj, 'audio');
      c.link = uid();
      const s: Clip = { id: uid(), media: m.id, track: at2.id, start, in: c.in, len: c.len, fadeIn: 0, fadeOut: 0, link: c.link };
      proj.clips.push(s); overwrite(proj, s);
    }
    sel = new Set([c.id]); selJoin = null; curTrack = track;
    return c;
  }
  async function storeFiles(files: StoredFile[]) { const key = uid(); await putFiles(key, files); return key; }
  const trackName = (t: TrackId) => trackOf(proj, t)?.name ?? t;

  /** the DVE tab's "Use in EDIT" */
  onDve(async ({ id, at }) => {
    const p = dvePreset(id), c = one();
    if (!p) return `THE EDIT HAS NO EFFECT CALLED ${id}`;
    if (!c || isAudioTrack(proj, c.track)) return 'SELECT A PICTURE, CAPTION OR GRAPHIC CLIP IN THE EDIT TAB FIRST';
    if (p.kind === 'transition') { edit(() => applyTransition(c, at === 'out' ? 'out' : 'in', id)); return `${p.name.toUpperCase()} PUT ON THE ${at === 'out' ? 'END' : 'START'} OF "${media(c.media)!.name.toUpperCase()}"`; }
    edit(() => { c.move = id; });
    return `"${media(c.media)!.name.toUpperCase()}" NOW DOES ${p.name.toUpperCase()}`;
  });
  /** from the other tabs' "Add to edit" buttons */
  onIncoming(async (inc: Incoming) => {
    const m: Media = { id: uid(), kind: inc.kind, name: inc.name, frames: inc.frames ?? 0, added: new Date().toISOString(),
      path: inc.path, pic: inc.pic, rate: inc.rate, motion: inc.motion, audio: inc.audio, repeat: inc.repeat, loop: inc.loop, note: inc.note };
    if (inc.live) { m.live = inc.live; m.frames = 0; m.note ??= 'live caption, any length'; }
    if (inc.files?.length) m.blob = await storeFiles(inc.files);
    if (inc.kind === 'caption' && inc.files) {
      const c = await readCaption(inc.files);
      const n = c.frames.length;
      m.fps = c.fps; m.interlaced = c.interlaced;
      m.frames = n <= 1 ? 0 : c.fps >= 49 ? Math.ceil(n / 2) : Math.ceil(n * 25 / c.fps);
    }
    if (inc.kind === 'video' && inc.path) await probeVideo(m);
    if (inc.stack) return addStacked(m, inc);
    const keyed = isKeyMedia(inc.kind);
    const c = await addMedia(m, keyed ? 'head' : 'end');
    return `ADDED "${m.name.toUpperCase()}" TO THE EDIT (${c ? `${trackName(c.track)} AT ${tc(c.start)}` : 'THE BIN'})`;
  });

  /** PAINT's layers, sent together: each on its own new picture layer on top, all starting at the same frame, each
   *  with the shape it had in PAINT (so it can be moved, warped and keyframed on from there). */
  const stacks = new Map<string, number>();
  async function addStacked(m: Media, inc: Incoming): Promise<string> {
    const st = inc.stack!;
    if (!stacks.has(st.group)) stacks.set(st.group, head);
    const at = stacks.get(st.group)!;
    snapshot();
    proj.media.push(m);
    const t = addTrack(proj, 'video');
    t.name = `${t.name} ${m.name}`.slice(0, 24);
    const c = putClip(m, t.id, at);
    const pl = inc.place;
    if (pl) {
      // the store's samples to fractions of the 4:3 picture (702 samples from sample 9, 576 lines)
      const P = pl.pts.map((q) => ({ x: (q.x - 9) / 702, y: q.y / 576 }));
      setShape(c, shapeFromPoints(P, pl.warped, pl.crop, pl.opacity));
      if (!pl.visible) t.hide = true;
    }
    if (st.index === st.count - 1) stacks.delete(st.group);
    changed();
    return `ADDED "${m.name.toUpperCase()}" AS ITS OWN LAYER (${t.name.toUpperCase()}) AT ${tc(at)}`;
  }
  async function probeVideo(m: Media) {
    const p = await src.probe(m);
    m.audio = p.audio; m.fps = p.fps; m.w = p.width; m.h = p.height;
    m.rate ??= rateChoices(p)[0].mode;
    m.motion ??= 'interlaced';
    const v = await src.movie(m);
    m.frames = Math.max(1, Math.floor(v.fields / 2));
  }

  async function importPaths(paths: string[]) {
    for (const p of paths) {
      const e = ext(p);
      try {
        if (VIDEO.includes(e) || e === 'tif' || e === 'tiff') {
          const m: Media = { id: uid(), kind: 'video', name: base(p), path: p, frames: 0, added: new Date().toISOString() };
          if (e === 'tif' || e === 'tiff') { const pr = await bridge!.probe(p); if (pr.still) { m.kind = 'photo'; } }
          if (m.kind === 'video') await probeVideo(m);
          await addMedia(m);
        } else if (PHOTO.includes(e)) await addMedia({ id: uid(), kind: 'photo', name: base(p), path: p, frames: 0, added: new Date().toISOString() }, 'head');
        else if (SOUND.includes(e)) {
          const pr = await bridge!.probe(p).catch(() => null);
          await addMedia({ id: uid(), kind: 'sound', name: base(p), path: p, frames: Math.max(1, Math.round((pr?.duration ?? 5) * FPS)), audio: true, added: new Date().toISOString() }, 'head');
        } else status(`${base(p)}: not a video, photo or sound file.`, true);
        noteRecent(p).catch(() => {});
      } catch (err) { status(`${base(p)}: ${(err as Error).message}`, true); }
    }
  }
  const fileIn = el('input', { type: 'file', multiple: true, accept: '.png,.jpg,.jpeg,.webp,.bmp,.zip,image/*', hidden: true }) as HTMLInputElement;
  root.append(fileIn);
  fileIn.onchange = async () => {
    const files = Array.from(fileIn.files ?? []); fileIn.value = '';
    for (const f of files) {
      const p = bridge?.pathOf(f);
      if (p) { await importPaths([p]); continue; }
      const data = new Uint8Array(await f.arrayBuffer());
      try {
        if (/\.zip$/i.test(f.name)) {
          const { unzip } = await import('../chain/extras/caption');
          const inside = await unzip(data.slice().buffer);
          const sidecar = inside.find((x) => /\.json$/i.test(x.name));
          const j = sidecar ? JSON.parse(new TextDecoder().decode(sidecar.data)) : {};
          if (j.machine === 'paintbox') await addIncoming({ kind: 'caption', name: f.name.replace(/\.zip$/i, ''), files: inside, note: `paint sequence from a .zip (${inside.filter((x) => /\.png$/i.test(x.name)).length} pictures)`, repeat: j.repeat, loop: j.loop });
          else await addIncoming({ kind: 'caption', name: f.name.replace(/\.zip$/i, ''), files: [{ name: f.name, data }] });
        } else await addMedia({ id: uid(), kind: 'photo', name: f.name, blob: await storeFiles([{ name: f.name, data }]), frames: 0, added: new Date().toISOString() }, 'head');
      } catch (err) { status(`${f.name}: ${(err as Error).message}`, true); }
    }
  };
  async function addIncoming(inc: Incoming) { const { addToEdit } = await import('./inbox'); status(await addToEdit(inc)); }
  async function importFiles() {
    if (!bridge) { fileIn.click(); return; }
    const p = await bridge.pickOpen({ title: 'Add a video, photo or sound', filters: [{ name: 'Video, photo or sound', extensions: [...VIDEO, ...PHOTO, ...SOUND] }] });
    if (p) await importPaths([p]);
  }
  async function importCapture() {
    if (!bridge) return status('Capture folders open in the desktop app here.', true);
    const dir = await bridge.pickOpen({ title: 'Pick a capture folder (frame_000000.exr ...)', folder: true });
    if (!dir) return;
    const names = await bridge.listFolder(dir);
    if (!names.some((x) => /^frame_\d+\.exr$/i.test(x))) return status('That folder has no frame_000000.exr files.', true);
    const m: Media = { id: uid(), kind: 'capture', name: base(dir), path: dir, frames: 0, added: new Date().toISOString() };
    const v = await src.movie(m);
    m.frames = Math.max(1, Math.floor(v.fields / 2));
    await addMedia(m);
  }
  function addGenerator(kind: ItemKind) {
    const label = ITEM_KINDS.find(([k]) => k === kind)![1];
    void addMedia({ id: uid(), kind: 'generator', name: label, frames: 0, added: new Date().toISOString(),
      gen: { kind, ...(kind === 'clock' ? { clock: { time: '17:59:30', face: 'blue' as ClockFace, sweep: true } } : {}) } }, 'head');
  }

  // ---------- editing: cut, delete, close gaps ----------
  /** Cut one clip in two at frame `at`; the second half is returned. */
  function splitAt(c: Clip, at: number): Clip | null {
    if (at <= c.start || at >= endOf(c)) return null;
    const cut = at - c.start;
    const b: Clip = { ...structuredClone(c), id: uid(), start: at, in: c.in + cut, len: c.len - cut, fadeIn: 0 };
    delete b.join; delete b.dveIn; delete c.dveOut;
    if (c.xf?.keys.length) b.xf = { keys: [{ ...stateKey(xfAt(c.xf, cut)), t: 0 }, ...c.xf.keys.filter((k) => k.t > cut).map((k) => ({ ...k, t: k.t - cut }))] };
    c.len = cut; c.fadeOut = 0;
    proj.clips.push(b);
    return b;
  }
  /** Cut at the playhead: just this layer (the selected clips, or the layer you're on), or every layer. Linked
   *  clips (a video and its sound) are cut together. */
  function cut(all: boolean) {
    let targets = all ? proj.clips.filter((c) => head > c.start && head < endOf(c) && !lockedT(c.track))
      : selected().filter((c) => head > c.start && head < endOf(c));
    if (!all && !targets.length) targets = proj.clips.filter((c) => c.track === curTrack && head > c.start && head < endOf(c));
    targets = withLinks(targets).filter((c) => !lockedT(c.track));
    if (!targets.length) return status(all ? 'Nothing under the playhead to cut.' : 'Put the playhead over a clip on the layer you\'re on (click it first), then cut (S). Shift+S cuts every layer.', true);
    snapshot();
    const relink = new Map<string, string>(), news: Clip[] = [];
    for (const c of targets) { const b = splitAt(c, head); if (!b) continue; if (c.link) { if (!relink.has(c.link)) relink.set(c.link, uid()); b.link = relink.get(c.link); } news.push(b); }
    sel = new Set(news.map((b) => b.id));
    status(`CUT ${news.length} CLIP${news.length === 1 ? '' : 'S'} AT ${tc(head)}${all ? ' ON EVERY LAYER' : ''}`);
    changed();
  }
  /** a cut made by clicking a clip with the blade */
  function bladeAt(c: Clip, at: number, all: boolean) {
    const h = head; head = at; if (all) cut(true); else { sel = new Set([c.id]); cut(false); } head = h; placeHead();
  }
  /** Delete the selected clips (and their linked sound). `ripple`: the clips after them on their layers close up. */
  function remove(ripple = false) {
    const cs = withLinks(selected()).filter((c) => !lockedT(c.track));
    if (!cs.length) return status('Click a clip first (Shift-click for more).', true);
    snapshot();
    proj.clips = proj.clips.filter((c) => !cs.includes(c));
    if (ripple) {
      // each layer closes up by what came out of it (later clips first, so the sums don't trip over each other)
      for (const c of [...cs].sort((a, b) => b.start - a.start)) for (const o of proj.clips) if (o.track === c.track && o.start >= endOf(c)) o.start -= c.len;
    }
    sel = new Set();
    status(`DELETED ${cs.length} CLIP${cs.length === 1 ? '' : 'S'}${ripple ? ' AND CLOSED THE GAP' : ''}`);
    changed();
  }
  /** Delete a whole column: everything on every (unlocked) layer between two frames, and close it up. The span is the
   *  selected clips' (or the in / out marks when nothing is selected). */
  function removeColumn() {
    const cs = selected();
    const span = cs.length ? [Math.min(...cs.map((c) => c.start)), Math.max(...cs.map(endOf))] : proj.range ? [proj.range.from, proj.range.to] : null;
    if (!span || span[1] <= span[0]) return status('Select a clip (its length is the column), or mark in and out (I, O), then delete across every layer.', true);
    const [a, b] = span;
    snapshot();
    for (const c of [...proj.clips]) { if (lockedT(c.track)) continue; splitAt(c, a); }
    for (const c of [...proj.clips]) { if (lockedT(c.track)) continue; splitAt(c, b); }
    proj.clips = proj.clips.filter((c) => lockedT(c.track) || !(c.start >= a && endOf(c) <= b));
    for (const c of proj.clips) if (!lockedT(c.track) && c.start >= b) c.start -= b - a;
    sel = new Set(); if (proj.range && cs.length === 0) proj.range = null;
    status(`DELETED ${tc(a)} TO ${tc(b)} (${secs(b - a)}) ON EVERY LAYER AND CLOSED IT UP`);
    changed();
  }
  /** Close the gap at the playhead on the layer you're on (or on every layer, when it's empty on all of them). */
  function closeGap(all: boolean) {
    const tracks = all ? proj.tracks.filter((t) => !t.lock).map((t) => t.id) : curTrack ? [curTrack] : [];
    if (!tracks.length) return status('Click the layer first.', true);
    const on = (t: TrackId) => proj.clips.filter((c) => c.track === t);
    let a = 0, b = Infinity;
    for (const t of tracks) {
      for (const c of on(t)) { if (endOf(c) <= head) a = Math.max(a, endOf(c)); if (c.start > head) b = Math.min(b, c.start); if (c.start <= head && endOf(c) > head) return status('The playhead is on a clip, not in a gap.', true); }
    }
    if (!Number.isFinite(b) || b <= a) return status('No gap there.', true);
    edit(() => { for (const c of proj.clips) if (tracks.includes(c.track) && c.start >= b) c.start -= b - a; });
    status(`CLOSED A GAP OF ${secs(b - a)}`);
  }
  function link(on: boolean) {
    const cs = selected();
    if (on && cs.length < 2) return status('Select two or more clips (Shift-click) to link them.', true);
    edit(() => { const id = uid(); for (const c of on ? cs : withLinks(cs)) { if (on) c.link = id; else delete c.link; } });
  }
  function removeMedia(id: string) {
    snapshot();
    proj.clips = proj.clips.filter((c) => c.media !== id);
    proj.media = proj.media.filter((m) => m.id !== id);
    src.forget(id); pv.forget(id); thumbs.forget(id); armedRemove = ''; binSel = null;
    if (srcId === id) { srcId = null; srcHead = 0; drawSrcBar(); }
    changed();
    tidyFiles(proj).catch(() => {});
  }
  let armedRemove = '';
  function doUndo(back = true) {
    const from = back ? undo : redo, to = back ? redo : undo;
    const s = from.pop();
    if (!s) return;
    to.push(JSON.stringify(proj));
    proj = readProject(JSON.parse(s));
    changed();
  }

  // ---------- transitions ----------
  const dveLen = (id: string) => Math.max(2, Math.round((dvePreset(id)?.fields ?? 50) / 2));
  /** Put a transition (a DVE by id, or '' for a mix / crossfade) on a clip's start or end: on the cut when another
   *  clip on its layer meets it there, else from (or back to) what is under it. */
  function applyTransition(c: Clip, at: 'in' | 'out', id: string) {
    const audio = isAudioTrack(proj, c.track);
    const len = id ? dveLen(id) : FPS;
    const other = at === 'in' ? before(proj, c) : after(proj, c);
    if (other) { const b = at === 'in' ? c : other; b.join = { len: Math.min(len, b.len + (at === 'in' ? before(proj, b)!.len : c.len)), ...(id && !audio ? { dve: id } : {}) }; selJoin = b.id; return; }
    if (audio || !id) { if (at === 'in') c.fadeIn = Math.min(c.len, len); else c.fadeOut = Math.min(c.len, len); return; }
    if (at === 'in') { c.dveIn = id; c.fadeIn = Math.min(c.len, len); } else { c.dveOut = id; c.fadeOut = Math.min(c.len, len); }
  }
  /** The nearest cut to the playhead on the layer you're on: a mix put on it (T). */
  function mixAtHead() {
    const t = curTrack ?? one()?.track;
    const b = proj.clips.filter((c) => c.track === t && before(proj, c)).sort((x, y) => Math.abs(x.start - head) - Math.abs(y.start - head))[0];
    if (!b) return status('No cut on this layer: two clips must meet (drag one up to the other).', true);
    edit(() => { b.join = { len: FPS }; selJoin = b.id; sel = new Set(); });
  }

  // ---------- the side panel ----------
  function field(label: string, input: HTMLElement, title = '') { return el('label', { class: 'f', title }, label, input); }
  function timeInput(value: number, on: (f: number) => void, title: string) {
    const i = el('input', { type: 'text', value: tc(value), title, class: 'tc-in' }) as HTMLInputElement;
    i.onchange = () => { const f = parseTc(i.value); if (f === null) { i.value = tc(value); return; } on(f); };
    return i;
  }
  function select<T extends string>(opts: [T, string][], value: T, on: (v: T) => void) {
    const s = el('select', {}, ...opts.map(([v, t]) => el('option', { value: v, textContent: t, selected: v === value }))) as HTMLSelectElement;
    s.onchange = () => on(s.value as T); return s;
  }
  function num(value: number, min: number, max: number, step: number, on: (v: number) => void, title = '') {
    const i = el('input', { type: 'number', min, max, step, value: +value.toFixed(4), title }) as HTMLInputElement;
    i.onchange = () => { const v = Math.min(max, Math.max(min, Number(i.value) || 0)); i.value = String(v); on(v); }; return i;
  }
  const key = (label: string, on: boolean, title: string, act: () => void, cls = '') => el('button', { class: `key${on ? ' on' : ''}${cls ? ' ' + cls : ''}`, title, onclick: act }, label);

  // keyframes: with none (or one), a change is the clip's shape all through; once it has two or more, a change makes
  // (or moves) the keyframe at the playhead
  const stateKey = (s: XfState): Omit<XfKey, 't'> => ({ x: s.x, y: s.y, sx: s.sx, sy: s.sy, rot: s.rot, skew: s.skew, crop: { ...s.crop }, corners: s.corners.slice(), ...(s.warp ? { warp: s.warp.slice() } : {}), opacity: s.opacity });
  const tIn = (c: Clip) => clamp(head - c.start, 0, c.len - 1);
  function setShape(c: Clip, s: XfState) {
    const ks = c.xf?.keys ?? [];
    if (ks.length <= 1) { c.xf = { keys: [{ t: 0, ...stateKey(s) }] }; return; }
    const t = tIn(c), k = ks.find((x) => x.t === t);
    if (k) Object.assign(k, stateKey(s)); else { ks.push({ t, ...stateKey(s) }); ks.sort((a, b) => a.t - b.t); }
  }
  function shapeBox(c: Clip, m: Media): HTMLElement {
    const t = tIn(c), s = xfAt(c.xf, t);
    const S = (fn: (s: XfState) => void) => edit(() => { const n = structuredClone(xfAt(c.xf, tIn(c))); fn(n); setShape(c, n); });
    const ks = c.xf?.keys ?? [];
    const fs = el('fieldset', {}, el('legend', {}, 'Picture: move, size, warp, key'),
      el('div', { class: 'small' }, 'Use the handles on the monitor (the same tools as PAINT), or type numbers. Positions are fractions of the picture; 1 = its own size.'),
      el('div', { class: 'keys col3' }, ...LTOOLS.map(([k, label, help]) => key(label, ltool === k, help, () => { ltool = k; refreshSide(); drawOverlay(); }))),
      el('div', { class: 'keys two' }, key(shapeLock ? '🔒 shape' : '🔓 shape', shapeLock, 'shape lock: sizing keeps its shape (hold Shift for the other way).', () => { shapeLock = !shapeLock; refreshSide(); }),
        key('Reset shape', false, 'Back to where it was put, unmoved (its keyframes too).', () => edit(() => { delete c.xf; }))),
      field('Opacity', num(s.opacity * 100, 0, 100, 1, (v) => S((n) => { n.opacity = v / 100; }), '%'), '0 = gone, 100 = solid. Its own fades still work on top.'),
      field('Across', num(s.x, -4, 4, 0.01, (v) => S((n) => { n.x = v; })), '+ = right (fractions of the picture)'),
      field('Down', num(s.y, -4, 4, 0.01, (v) => S((n) => { n.y = v; })), '+ = down'),
      field('Size', num(s.sx * 100, 1, 1000, 1, (v) => S((n) => { const k = v / 100 / (n.sx || 1); n.sx = v / 100; n.sy *= k; }), '%'), 'Both ways (keeps its shape)'),
      field('Width', num(s.sx * 100, 1, 1000, 1, (v) => S((n) => { n.sx = v / 100; })), 'Stretch across (%)'),
      field('Height', num(s.sy * 100, 1, 1000, 1, (v) => S((n) => { n.sy = v / 100; })), 'Stretch down (%)'),
      field('Turn', num(s.rot, -3600, 3600, 1, (v) => S((n) => { n.rot = v; })), 'Degrees, clockwise'),
      field('Skew', num(s.skew, -4, 4, 0.01, (v) => S((n) => { n.skew = v; })), 'Slant'),
      el('div', { class: 'small' }, `Keyframes: ${ks.length < 2 ? 'none (it stays put). Add one at the start and one later, then change it: it moves between them.' : `${ks.length}. A change at the playhead makes or moves the keyframe there.`}`),
      el('div', { class: 'keys col3' },
        key('◆ Add keyframe', false, 'A keyframe at the playhead with the shape it has now (K)', () => edit(() => addKey(c))),
        key('◀ ◆', false, 'To the keyframe before', () => { const k = [...ks].reverse().find((x) => c.start + x.t < head); if (k) seek(c.start + k.t); }),
        key('◆ ▶', false, 'To the keyframe after', () => { const k = ks.find((x) => c.start + x.t > head); if (k) seek(c.start + k.t); })),
      ...(ks.some((k) => k.t === t) && ks.length > 1 ? [el('div', { class: 'keys two' }, key('Delete this keyframe', false, 'Take the keyframe at the playhead away', () => edit(() => { c.xf!.keys = ks.filter((k) => k.t !== t); })))] : []));
    // the chroma key
    const k = c.key;
    fs.append(el('div', { class: 'keys col3' },
      key('Chroma key', !!k?.on, 'Key out a colour (a green screen; captions that arrive on solid green). Then Pick colour if it isn\'t pure green.', () => edit(() => { c.key = k ? { ...k, on: !k.on } : { ...CHROMA_DEFAULT }; })),
      key(picking ? 'Click the monitor…' : 'Pick colour', picking, 'Click the colour to take out on the monitor (the key is off while you pick).', () => { picking = !picking; if (picking && !c.key) { snapshot(); c.key = { ...CHROMA_DEFAULT }; } refreshSide(); drawOverlay(); void showFrame(); }),
      el('span', { class: 'edit-swatch', style: `background: rgb(${(k?.rgb ?? CHROMA_DEFAULT.rgb).map((v) => Math.round(v * 255)).join(',')})`, title: 'The colour keyed out' })));
    if (k?.on) fs.append(
      field('Tolerance', num(k.tol * 100, 0, 100, 1, (v) => edit(() => { k.tol = v / 100; })), 'How far from the colour still goes (raise it if green shows; lower it if the picture goes)'),
      field('Softness', num(k.soft * 100, 0, 100, 1, (v) => edit(() => { k.soft = v / 100; })), 'A soft edge beyond that'),
      field('Spill', num(k.spill * 100, 0, 100, 1, (v) => edit(() => { k.spill = v / 100; })), 'How much green fringe is taken off what stays'));
    void m;
    return fs;
  }
  function addKey(c: Clip) {
    const t = tIn(c), s = xfAt(c.xf, t);
    const ks = c.xf?.keys ?? [{ t: 0, ...stateKey(s) }];
    if (!ks.some((k) => k.t === t)) ks.push({ t, ...stateKey(s) });
    if (ks.length === 1 && t !== 0) ks.unshift({ ...ks[0], t: 0 });
    ks.sort((a, b) => a.t - b.t); c.xf = { keys: ks };
  }

  function clipBox(): HTMLElement {
    const fs = el('fieldset', {}, el('legend', {}, 'Clip'));
    const cs = selected();
    if (selJoin) return joinBox();
    if (cs.length > 1) {
      fs.append(el('div', { class: 'small' }, `${cs.length} clips selected.`),
        el('div', { class: 'keys two' },
          key('Link', false, 'Move, trim and cut them together (like a video and its sound)', () => link(true)),
          key('Unlink', false, 'Let them go their own way', () => link(false))),
        delKeys());
      return fs;
    }
    const c = cs[0];
    if (!c) { fs.append(el('div', { class: 'small' }, 'Click a clip to set it here (Shift-click for more). Drag a clip to move it, its ends to trim it, the little squares on top to fade it. Where two clips meet, drag a transition onto the cut.')); return fs; }
    const m = media(c.media)!;
    const audio = isAudioTrack(proj, c.track);
    const camera = m.kind === 'video' || m.kind === 'photo' || m.kind === 'capture';
    const pic = picOf(c, m);
    fs.append(el('div', { class: 'small' }, `${KIND_TAG[m.kind]} · ${m.name} · on ${trackName(c.track)}${c.link ? ' · linked' : ''}${m.note ? ` · ${m.note}` : ''}`),
      field('Starts at', timeInput(c.start, (f) => edit(() => { const d = Math.max(0, f) - c.start; for (const o of linked(c)) o.start += d; }), 'Where the clip starts on the timeline')),
      field('Length', timeInput(c.len, (f) => edit(() => { for (const o of linked(c)) o.len = Math.max(1, Math.min(f, maxLength(m, o.in))); }), 'How long it lasts (frames, 2s, or a timecode)')),
      ...(m.frames > 0 && !(m.kind === 'paint' && m.loop) ? [field('From its frame', timeInput(c.in, (f) => edit(() => { for (const o of linked(c)) { o.in = Math.max(0, Math.min(f, m.frames - 1)); o.len = Math.min(o.len, maxLength(m, o.in)); } }), 'Which frame of the source the clip starts on'))] : []),
      field(audio ? 'Fade up' : 'Fade in', num(c.fadeIn, 0, c.len, 1, (v) => edit(() => { c.fadeIn = v; }), 'Frames (25 a second). Or drag the little square at the clip\'s top left.')),
      field(audio ? 'Fade down' : 'Fade out', num(c.fadeOut, 0, c.len, 1, (v) => edit(() => { c.fadeOut = v; }), 'Frames. Or drag the square at its top right.')));
    if (audio || m.kind === 'sound') fs.append(field('Volume', num(c.gainDb ?? 0, -60, 12, 0.5, (v) => edit(() => { c.gainDb = v; }), 'dB. 0 = as recorded.'), 'Sound level in dB'));
    if (audio) fs.append(el('div', { class: 'small' }, c.vol?.length ? `Volume line: ${c.vol.length} point${c.vol.length > 1 ? 's' : ''}. Drag a point up or down; double-click it to take it away.` : 'Volume line: click the line on the clip to add a point, then drag it up or down.'),
      ...(c.vol?.length ? [el('div', { class: 'keys two' }, key('Flatten the line', false, 'Take every point away (back to its Volume above)', () => edit(() => { delete c.vol; })))] : []));
    if (c.link) fs.append(el('div', { class: 'keys two' }, key('Unlink', false, 'Picture and sound go their own way (move one without the other)', () => link(false))));
    if (m.live) {
      const own = Math.ceil(m.live.fields / 2);
      fs.append(el('div', { class: 'small' }, `Live caption: drag its end for any length. Its own length is ${secs(own)}.`),
        el('div', { class: 'keys two' }, key('Its own length', false, 'Back to the length it had in the CAPTION tab', () => edit(() => { c.len = own; }))));
    }
    if (!audio) {
      fs.append(field('DVE move', dveSelect(['move', 'effect'], c.move, (v) => edit(() => { if (v) c.move = v; else delete c.move; })),
        'The picture does this move over the clip\'s length, over what is under it (a box, a fly-in, a spinning cube...).'));
      if (!before(proj, c)) fs.append(field('Way in', dveSelect(['transition'], c.dveIn, (v) => edit(() => { if (v) { c.dveIn = v; if (!c.fadeIn) c.fadeIn = Math.min(c.len, dveLen(v)); } else delete c.dveIn; })), 'A DVE from what is under it, over its fade in'));
      if (!after(proj, c)) fs.append(field('Way out', dveSelect(['transition'], c.dveOut, (v) => edit(() => { if (v) { c.dveOut = v; if (!c.fadeOut) c.fadeOut = Math.min(c.len, dveLen(v)); } else delete c.dveOut; })), 'A DVE back to what is under it, over its fade out'));
    }
    if (camera && !audio) {
      const P = (k: keyof NonNullable<Clip['pic']>, v: unknown) => edit(() => { c.pic = { ...(c.pic ?? {}), [k]: v } as Clip['pic']; if (v === '') delete (c.pic as Record<string, unknown>)[k]; });
      fs.append(field('Framing', select<string>([['', 'The look\'s'], ['cut', 'Fill (cut the sides)'], ['letterbox', 'Whole picture'], ['squeeze', 'Squeeze']], pic.framing ?? '', (v) => P('framing', v)), 'How a picture of another shape goes into the frame'),
        field('Shot on', select<string>([['', 'The look\'s'], ['camera', 'Video camera'], ['film', '16mm film + telecine']], pic.origin ?? '', (v) => P('origin', v)), 'For the TV look: a video camera, or 16mm film through a telecine'),
        field('Exposure trim', num(pic.exposureEV ?? 0, -4, 4, 0.1, (v) => P('exposureEV', v || '')), 'EV (this picture only)'));
      if (m.kind === 'video') fs.append(field('Frame rate', select<string>(rateChoices({ fps: m.fps ?? 25 } as Parameters<typeof rateChoices>[0]).map((x) => [x.mode, x.label] as [string, string]), m.rate ?? 'native', (v) => edit(() => { m.rate = v as Media['rate']; src.forget(m.id); pv.forget(m.id); })), 'How the video\'s rate becomes 25 frames a second'));
    }
    if (m.kind === 'generator') {
      fs.append(el('div', { class: 'keys two' }, key('Line-up tone', !!c.tone, '1 kHz line-up tone under this clip (-18 dBFS)', () => edit(() => { c.tone = !c.tone; }))));
      if (m.gen?.kind === 'clock') {
        const k = m.gen.clock ??= { time: '17:59:30', face: 'blue', sweep: true };
        const t = el('input', { type: 'text', value: k.time, title: 'The time on the clock when the clip starts (HH:MM:SS)' }) as HTMLInputElement;
        t.onchange = () => edit(() => { if (/^\d{1,2}:\d{2}(:\d{2})?$/.test(t.value)) k.time = t.value; });
        fs.append(field('Clock time', t), field('Face', select<ClockFace>([['blue', 'Blue'], ['black', 'Black'], ['grey', 'Grey']], k.face, (v) => edit(() => { k.face = v; }))),
          el('div', { class: 'keys two' }, key('Sweep', k.sweep, 'On: the second hand sweeps. Off: it ticks.', () => edit(() => { k.sweep = !k.sweep; }))));
      }
    }
    fs.append(el('div', { class: 'keys two' }, key('Reset clip', false, 'Take away this clip\'s fades, volume and volume line, DVE move, ways in and out, picture settings, shape, keyframes and chroma key. Where it sits, its length and its frames stay.', () => edit(() => {
      c.fadeIn = 0; c.fadeOut = 0; delete c.gainDb; delete c.vol; delete c.move; delete c.dveIn; delete c.dveOut; delete c.pic; delete c.xf; delete c.key;
    }))));
    fs.append(delKeys());
    const out = el('div', {}, fs);
    if (!audio) out.append(shapeBox(c, m));
    return out;
  }
  const delKeys = () => el('div', { class: 'keys col3' },
    key('Delete', false, 'Take the selected clips off (Delete). They stay in the bin; a gap is left.', () => remove(false), 'red'),
    key('Delete + close up', false, 'Take them off and close the gap on their layers (Shift+Delete)', () => remove(true)),
    key('Delete column', false, 'Take out everything on every layer for the selected clip\'s length, and close it up (Ctrl+Delete)', () => removeColumn()));

  function joinBox(): HTMLElement {
    const b = clipById(selJoin)!, a = b && before(proj, b);
    const fs = el('fieldset', {}, el('legend', {}, 'Transition (on a cut)'));
    if (!b || !a) { selJoin = null; return clipBox(); }
    const audio = isAudioTrack(proj, b.track);
    const j = b.join;
    fs.append(el('div', { class: 'small' }, `The cut at ${tc(b.start)} on ${trackName(b.track)}: "${media(a.media)?.name}" to "${media(b.media)?.name}". ${audio ? 'A crossfade: equal power, so the sound doesn\'t dip in the middle.' : 'A mix (dissolve) or a DVE between the two.'}`));
    if (!j) fs.append(el('div', { class: 'keys two' }, key(audio ? 'Add a crossfade' : 'Add a mix', false, 'One second, centred on the cut (T)', () => edit(() => { b.join = { len: FPS }; }))));
    else {
      fs.append(field('Length', timeInput(j.len, (f) => edit(() => { j.len = Math.max(2, f); }), 'How long, centred on the cut. The clips\' frames either side are used (held if they run out).')));
      if (!audio) fs.append(field('Type', (() => { const s = dveSelect(['transition'], j.dve, (v) => edit(() => { if (v) j.dve = v; else delete j.dve; })); (s.firstChild as HTMLOptionElement).textContent = 'Mix (dissolve)'; return s; })(), 'A mix, or any DVE transition from the DVE tab\'s library'));
      fs.append(el('div', { class: 'keys two' }, key('Remove', false, 'Back to a straight cut', () => edit(() => { delete b.join; }), 'red')));
    }
    return fs;
  }

  // the DVE tab's effects, grouped as in its library
  function dveSelect(kinds: DveKind[], value: string | undefined, on: (id: string) => void) {
    const s = el('select', {}, el('option', { value: '', textContent: 'None', selected: !value })) as HTMLSelectElement;
    // your DVE favourites (★ in the DVE tab) and your saved effects come first; Modern extras are marked as modern
    let favIds: string[] = []; try { const v = JSON.parse(localStorage.getItem('fkic.dve.fav') || '[]'); if (Array.isArray(v)) favIds = v; } catch { /* */ }
    const opt = (p: DvePreset) => el('option', { value: p.id, textContent: p.name, selected: p.id === value, title: p.about ?? '' });
    const favs = favIds.map((id) => dvePreset(id)).filter((p): p is DvePreset => !!p && kinds.includes(p.kind));
    if (favs.length) s.append(el('optgroup', { label: '★ Your DVE favourites' }, ...favs.map(opt)));
    const mine = myEffects().filter((p) => kinds.includes(p.kind));
    if (mine.length) s.append(el('optgroup', { label: 'My effects' }, ...mine.map(opt)));
    for (const cat of CATEGORIES) {
      const list = LIBRARY.filter((p) => p.category === cat && kinds.includes(p.kind));
      if (list.length) s.append(el('optgroup', { label: /^Modern extras/.test(cat) ? `${cat.toUpperCase()} (MODERN, NOT PERIOD)` : cat }, ...list.map(opt)));
    }
    s.onchange = () => on(s.value); return s;
  }
  /** Transitions: drag one onto a cut (or a clip's start or end), or double-click to put it on the selected one. */
  function transitionsBox(): HTMLElement {
    const cats = CATEGORIES.filter((c) => LIBRARY.some((p) => p.category === c && p.kind === 'transition'));
    if (!cats.includes(ui.tcat)) ui.tcat = cats[0] ?? '';
    const list = el('div', { class: 'edit-bin edit-tr' });
    const row = (id: string, name: string, about: string) => {
      const r = el('div', { class: 'edit-bin-row', draggable: 'true', title: `${about}\nDrag onto a cut or a clip's start or end. Double-click: onto the selected cut or clip.` }, el('span', { class: 'fm-tag edit-k-tr' }, id ? 'DVE' : 'MIX'), el('span', { class: 'edit-bin-name' }, name));
      r.ondragstart = (e) => { e.dataTransfer?.setData('text/fkic-dve', id || 'mix'); };
      r.ondblclick = () => {
        const j = clipById(selJoin), c = one();
        if (j) edit(() => { j.join = { len: j.join?.len ?? (id ? dveLen(id) : FPS), ...(id && !isAudioTrack(proj, j.track) ? { dve: id } : {}) }; });
        else if (c) edit(() => applyTransition(c, head - c.start > c.len / 2 ? 'out' : 'in', id));
        else status('Click a cut or a clip first.', true);
      };
      return r;
    };
    list.append(row('', 'Mix / dissolve (crossfade on sound)', 'The vision mixer\'s mix; on a sound track an equal-power crossfade.'));
    for (const p of LIBRARY.filter((x) => x.category === ui.tcat && x.kind === 'transition')) list.append(row(p.id, p.name, p.about ?? ''));
    return el('fieldset', {}, el('legend', {}, 'Transitions'),
      field('Group', select<string>(cats.map((c) => [c, c]), ui.tcat, (v) => { ui.tcat = v; saveUi(); refreshSide(); }), 'The DVE tab\'s library, by group'),
      list);
  }

  function binBox(): HTMLElement {
    const fs = el('fieldset', {}, el('legend', {}, 'Bin (everything in this edit)'));
    let gen: ItemKind = 'bars75';
    fs.append(el('div', { class: 'keys col3' },
      el('button', { class: 'key', title: bridge ? 'Add a video (MP4 straight from OBS is fine: nothing is converted), photo or sound file' : 'Add a photo, a caption PNG or .zip, or a paint .zip (videos need the desktop app)', onclick: importFiles }, 'Add file'),
      el('button', { class: 'key', title: 'Add a capture folder from the game (frame_000000.exr ...)', disabled: !bridge, onclick: importCapture }, 'Add capture'),
      el('button', { class: 'key dark', title: 'Put the selected bin item at the playhead, on the layer you\'re on if it can go there (double-click opens it in the source viewer instead)', disabled: !binSel, onclick: () => { const m = binSel && media(binSel); if (m) atHead(m); } }, 'Put at playhead')),
      el('div', { class: 'keys two' },
        select<ItemKind>(ITEM_KINDS, gen, (v) => { gen = v; }),
        el('button', { class: 'key dark', title: 'Add a signal generator: black, colour bars, our test card or the station clock', onclick: () => addGenerator(gen) }, 'Add generator')));
    const find = el('input', { type: 'search', value: binFind, placeholder: 'Find in the bin…', title: 'Show only things whose name has these letters' }) as HTMLInputElement;
    const list = el('div', { class: 'edit-bin' });
    const fill = () => {
      list.replaceChildren();
      if (!proj.media.length) { list.append(el('div', { class: 'small' }, 'Empty. Use "Add to edit" in CAPTION, PAINT or TV CHAIN, or the keys above.')); return; }
      const q = binFind.trim().toLowerCase();
      const by: Record<typeof ui.binSort, (a: Media, b: Media) => number> = {
        added: () => 0, name: (a, b) => a.name.localeCompare(b.name), length: (a, b) => defaultLength(b) - defaultLength(a),
        kind: (a, b) => a.kind.localeCompare(b.kind) || a.name.localeCompare(b.name) };
      const shown = proj.media.filter((m) => !q || m.name.toLowerCase().includes(q)).sort(by[ui.binSort]);
      if (!shown.length) list.append(el('div', { class: 'small' }, `Nothing called "${binFind}".`));
      for (const m of shown) list.append(binRow(m));
    };
    find.oninput = () => { binFind = find.value; fill(); };
    fs.append(el('div', { class: 'keys two' }, find,
      select<typeof ui.binSort>([['added', 'In the order added'], ['name', 'By name'], ['length', 'Longest first'], ['kind', 'By kind']], ui.binSort, (v) => { ui.binSort = v; saveUi(); fill(); })));
    fill();
    fs.append(list);
    return fs;
  }
  function binRow(m: Media): HTMLElement {
    const used = proj.clips.filter((c) => c.media === m.id).length;
    const pic = thumbs.get(m);
    const r = el('div', { class: 'edit-bin-row' + (binSel === m.id ? ' on' : '') + (srcId === m.id ? ' src' : ''), draggable: 'true', title: `${m.path ?? m.name}${m.note ? `\n${m.note}` : ''}\nDouble-click to open it in the source viewer (mark the part you want). Drag onto a layer to put all of it there.` },
      pic ? el('img', { class: 'edit-thumb', src: pic, alt: '' }) : el('span', { class: `fm-tag edit-k-${m.kind}` }, KIND_TAG[m.kind]),
      el('span', { class: 'edit-bin-name' }, m.name),
      el('span', { class: 'small' }, `${m.frames ? secs(m.frames) : m.live ? `${secs(Math.ceil(m.live.fields / 2))}, any length` : 'still'}${m.mark ? ' · marked' : ''}${used ? ` · ${used} on` : ''}`),
      el('button', { class: 'nudge', title: armedRemove === m.id ? 'Click again to remove it and its clips' : 'Remove from the edit', onclick: (e: Event) => {
        e.stopPropagation();
        if (used && armedRemove !== m.id) { armedRemove = m.id; refreshSide(); return status(`It is used by ${used} clip${used > 1 ? 's' : ''}: click × again to take them out too.`, true); }
        removeMedia(m.id);
      } }, armedRemove === m.id ? 'sure?' : '×'));
    r.onclick = () => { binSel = m.id; refreshSide(); };
    r.ondblclick = () => openSource(m);
    r.ondragstart = (e) => { e.dataTransfer?.setData('text/fkic-media', m.id); binSel = m.id; };
    return r;
  }
  function atHead(m: Media) { snapshot(); putClip(m, curTrack && fits(proj, m, curTrack) && !lockedT(curTrack) ? curTrack : defaultTrack(proj, m.kind), head); changed(); }

  function projectBox(): HTMLElement {
    const name = el('input', { type: 'text', value: proj.name, title: 'The edit\'s name (used for file names)' }) as HTMLInputElement;
    name.onchange = () => edit(() => { proj.name = name.value.trim() || 'Untitled edit'; });
    let armedNew = false;
    const newKey = el('button', { class: 'key dark', title: 'Start a new empty edit (click twice). Save this one first if you want to keep it.' }, 'New') as HTMLButtonElement;
    newKey.onclick = () => { if (!armedNew) { armedNew = true; newKey.textContent = 'Sure?'; return; } snapshot(); proj = newProject(); sel = new Set(); binSel = selJoin = null; head = 0; changed(); tidyFiles(proj).catch(() => {}); };
    return el('fieldset', {}, el('legend', {}, 'Edit'),
      field('Name', name),
      el('div', { class: 'keys' },
        newKey,
        el('button', { class: 'key dark', title: 'Open a saved edit (.fkicedit)', onclick: openProject }, 'Open'),
        el('button', { class: 'key dark', title: 'Save this edit as one .fkicedit file (captions, paint and browser photos go inside; videos and sound stay where they are)', onclick: saveProjectFile }, 'Save'),
        el('button', { class: 'key dark', title: 'Undo (Ctrl+Z). Redo: Ctrl+Y', disabled: !undo.length, onclick: () => doUndo(true) }, 'Undo')),
      el('div', { class: 'small' }, `${proj.clips.length} clip${proj.clips.length === 1 ? '' : 's'} · ${tc(projectLength(proj))} long · kept in the app automatically`));
  }

  function exportBox(): HTMLElement {
    const r = editRange(proj);
    const set = host.settings();
    const ok = !!bridge && host.ffmpegOk() && !exporting && r.to > r.from;
    const fs = el('fieldset', {}, el('legend', {}, 'Export'),
      el('div', { class: 'keys two' },
        key('TV look on', ui.lookOn, `Through the look: ${host.lookName()} (${set.path === 'home' ? 'home TV, off air' : 'studio master'}), 4:3 PAL, run once after the vision mixer like a real programme. Change the look in the TV CHAIN tab.`, () => { ui.lookOn = true; saveUi(); refreshSide(); void showFrame(); }),
        key('TV look off', !ui.lookOn, 'Plain: exactly what the clean monitor shows, at the size below. No TV Chain.', () => { ui.lookOn = false; saveUi(); refreshSide(); void showFrame(); })),
      el('div', { class: 'keys col3' },
        el('button', { class: 'key dark', title: 'Mark the start of the part to export (I)', onclick: () => markIn() }, 'Mark in'),
        el('button', { class: 'key dark', title: 'Mark the end of the part to export (O)', onclick: () => markOut() }, 'Mark out'),
        el('button', { class: 'key dark', title: 'Export the whole edit', disabled: !proj.range, onclick: () => edit(() => { proj.range = null; }) }, 'Whole edit')),
      el('div', { class: 'small' }, `Exports ${tc(r.from)} to ${tc(r.to)} (${secs(r.to - r.from)}). The timeline counts 25 frames a second; ${ui.lookOn ? 'the TV look export is PAL (25 frames, or 50 fields).' : `this MP4 is ${proj.canvas.fps ?? FPS} frames a second.`}`));
    if (ui.lookOn) fs.append(
      field('Video format', select<Container>(Object.entries(CONTAINERS) as [Container, string][], ui.container, (v) => { ui.container = v; saveUi(); })),
      field('Motion', select<OutMotion>(Object.entries(MOTIONS) as [OutMotion, string][], ui.motion, (v) => { ui.motion = v; saveUi(); })),
      field('Size', select<OutSize>(Object.entries(SIZES) as [OutSize, string][], ui.size, (v) => { ui.size = v; saveUi(); })));
    else fs.append(field('Picture size', select<string>(CANVASES, `${proj.canvas.w}x${proj.canvas.h}`, (v) => edit(() => { const [w, h] = v.split('x').map(Number); proj.canvas = { ...proj.canvas, w, h }; })), 'The MP4\'s size. The monitor shows this shape.'),
      field('Frame rate', select<string>([['25', '25 frames a second (PAL, the timeline\'s own)'], ['30', '30 frames a second'], ['50', '50 frames a second'], ['60', '60 frames a second (smooth: OBS recordings at 60 stay 60)']], String(proj.canvas.fps ?? FPS), (v) => edit(() => { proj.canvas = { ...proj.canvas, fps: Number(v) }; if (proj.canvas.fps === FPS) delete proj.canvas.fps; })), 'The MP4\'s frames a second. Videos are read at this rate; fades, moves and keyframes are worked out between the timeline\'s frames.'));
    fs.append(el('div', { class: 'keys col3' },
        key('Sound', ui.sound, 'Include the sound (every sound track, with its fades and crossfades)', () => { ui.sound = !ui.sound; saveUi(); refreshSide(); }),
        el('button', { class: 'key red', title: bridge ? 'Export the edit as a video' : 'Exporting needs the desktop app (FFmpeg)', disabled: !ok, onclick: () => runExport('video') }, ui.lookOn ? 'Export video' : 'Export MP4'),
        el('button', { class: 'key', title: 'Just the sound, as an MP3 (320 kbit/s)', disabled: !ok, onclick: () => runExport('mp3') }, 'Export MP3')),
      ...(ui.lookOn ? [el('div', { class: 'keys two' }, el('button', { class: 'key', title: 'Every frame through the look as a 16-bit PNG in a folder you pick', disabled: !ok, onclick: () => runExport('png16') }, 'Export frames'))] : []),
      ...(ui.sound ? [soundLook.element] : []),
      ...(exporting ? [el('button', { class: 'key', onclick: () => { cancel = true; } }, 'Stop the export')] : []),
      progressEl);
    if (!bridge) fs.append(el('div', { class: 'small warn' }, 'Exporting and videos need the desktop app (MolkeFKIC Studio for Windows).'));
    return fs;
  }
  const markIn = () => edit(() => { proj.range = { from: head, to: proj.range?.to && proj.range.to > head ? proj.range.to : projectLength(proj) }; });
  const markOut = () => edit(() => { proj.range = { from: proj.range && proj.range.from < head ? proj.range.from : 0, to: head }; });
  const progressEl = el('div', { class: 'export-progress', hidden: true });
  const soundLook = audioLookPicker();
  soundLook.element.title = 'The 1985-95 TV sound chain from the AUDIO tab, applied once to the whole programme\'s sound, after the mix.';
  const saveUi = () => { try { localStorage.setItem('fkic.edit.ui', JSON.stringify(ui)); } catch { /* */ } };

  function refreshSide() { side.replaceChildren(projectBox(), binBox(), clipBox(), subtitlesBox(), soundBox(), transitionsBox(), exportBox()); }

  // ---------- saving and opening ----------
  async function saveProjectFile() {
    const blob = await packProject(proj);
    const name = `${proj.name.replace(/[^\p{L}\p{N} _-]+/gu, '_') || 'edit'}.fkicedit`;
    if (bridge) {
      const f = await bridge.pickSave({ title: 'Save the edit', name, filters: [{ name: 'MolkeFKIC edit', extensions: ['fkicedit'] }] });
      if (!f) return;
      await bridge.writeFile(f, new Uint8Array(await blob.arrayBuffer()));
      status(`SAVED ${f}`);
    } else {
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click();
      status(`SAVED ${name} (YOUR DOWNLOADS)`);
    }
  }
  const projIn = el('input', { type: 'file', accept: '.fkicedit,.zip', hidden: true }) as HTMLInputElement;
  root.append(projIn);
  projIn.onchange = async () => { const f = projIn.files?.[0]; projIn.value = ''; if (f) await openProjectBytes(await f.arrayBuffer(), f.name); };
  async function openProject() {
    if (!bridge) return projIn.click();
    const f = await bridge.pickOpen({ title: 'Open an edit', filters: [{ name: 'MolkeFKIC edit', extensions: ['fkicedit'] }] });
    if (f) await openProjectBytes((await bridge.readFile(f)).slice().buffer as ArrayBuffer, f);
  }
  async function openProjectBytes(buf: ArrayBuffer, name: string) {
    try {
      const p = await unpackProject(buf);
      snapshot();
      proj = p; sel = new Set(); binSel = selJoin = null; head = 0; src.forget(); pv.forget();
      if (bridge) for (const m of p.media) if (m.path && m.kind !== 'capture') await bridge.probe(m.path).catch(() => status(`${m.name} isn't at ${m.path} any more.`, true));
      changed();
      status(`OPENED ${base(name).toUpperCase()}`);
    } catch (e) { status((e as Error).message, true); }
  }

  // ---------- export ----------
  async function runExport(kind: 'video' | 'png16' | 'mp3') {
    if (!bridge || exporting) return;
    const set = structuredClone(host.settings());
    const safe = proj.name.replace(/[^\p{L}\p{N} _-]+/gu, '_') || 'edit';
    const t0 = performance.now();
    const prog = (p: { done: number; total: number; fps: number; eta: number }) => { progressEl.textContent = `${p.done} / ${p.total} frames · ${p.fps.toFixed(1)} a second · about ${Math.round(p.eta)} s left`; };
    const begin = () => { if (pv.playing) stop(); exporting = true; cancel = false; progressEl.hidden = false; progressEl.textContent = 'Starting…'; refreshSide(); };
    const done = (written: string, extra = '') => {
      progressEl.textContent = cancel ? 'Stopped.' : `Done in ${((performance.now() - t0) / 1000).toFixed(0)} s: ${written}${extra}.`;
      status(cancel ? 'EXPORT STOPPED' : `EXPORTED: ${written}`);
      if (!cancel) void bridge!.showInFolder(written.replace(/%06d/, String(editRange(proj).from).padStart(6, '0')));
    };
    try {
      if (kind === 'mp3') {
        const file = await exportPath(`${safe}.mp3`, { name: 'MP3 sound', extensions: ['mp3'] }, 'Export the sound');
        if (!file) return;
        begin(); progressEl.textContent = 'Mixing the sound…';
        done(await exportMp3(proj, file, soundLook.get()));
      } else if (kind === 'video' && !ui.lookOn) {
        const file = await exportPath(`${safe}.mp4`, { name: 'MP4 video', extensions: ['mp4'] }, 'Export the edit (TV look off)');
        if (!file) return;
        begin();
        const r = await exportPlain(proj, () => set, { file, w: proj.canvas.w, h: proj.canvas.h, fps: proj.canvas.fps, sound: ui.sound, soundLook: ui.sound ? soundLook.get() : null }, host.encoders(), prog, () => cancel);
        done(r.written);
      } else {
        let out: Parameters<typeof exportEdit>[3];
        if (kind === 'video') {
          const file = await exportPath(`${safe}.${ui.container}`, { name: CONTAINERS[ui.container], extensions: [ui.container] }, 'Export the edit through the look');
          if (!file) return;
          out = { kind: 'video', file, container: ui.container, size: ui.size, motion: ui.motion, sound: ui.sound };
        } else {
          const folder = await exportFolder(safe.replace(/ /g, '_'));
          if (!folder) return;
          out = { kind: 'png16', folder, base: safe.replace(/ /g, '_') };
        }
        begin();
        const r = await exportEdit(proj, set, host.spec, out, host.encoders(), host.useGpu(), prog, () => cancel, kind === 'video' && ui.sound ? soundLook.get() : null);
        done(r.written, r.sound ? ' (and its sound as a WAV beside it)' : '');
      }
    } catch (e) { progressEl.textContent = `Failed: ${(e as Error).message}`; status(`Export failed: ${(e as Error).message}`, true); }
    finally { exporting = false; refreshSide(); }
  }

  // ---------- the timeline ----------
  const labels = el('div', { class: 'tl-labels' });
  const scroller = el('div', { class: 'tl-scroll' });
  const inner = el('div', { class: 'tl-inner' });
  const ruler = el('div', { class: 'tl-ruler' });
  const rows = new Map<TrackId, HTMLElement>();
  const headEl = el('div', { class: 'tl-head' });
  const rangeEl = el('div', { class: 'tl-range' });
  scroller.append(inner);
  tl.append(labels, scroller);
  const xToFrame = (clientX: number) => (clientX - inner.getBoundingClientRect().left) / ppf;
  function zoom(k: number, aroundX?: number) {
    const before0 = aroundX ?? (head * ppf - scroller.scrollLeft);
    const f = (scroller.scrollLeft + before0) / ppf;
    ppf = Math.min(24, Math.max(0.05, ppf * k));
    try { localStorage.setItem('fkic.edit.ppf', JSON.stringify(ppf)); } catch { /* */ }
    drawTimeline();
    scroller.scrollLeft = f * ppf - before0;
  }
  function fit() { const len = Math.max(FPS * 10, projectLength(proj)); ppf = Math.min(24, Math.max(0.05, (scroller.clientWidth - 40) / len)); drawTimeline(); scroller.scrollLeft = 0; }
  scroller.addEventListener('wheel', (e) => { if (e.ctrlKey || e.metaKey) { e.preventDefault(); zoom(e.deltaY < 0 ? 1.25 : 0.8, e.clientX - scroller.getBoundingClientRect().left); } }, { passive: false });

  function drawBar() {
    const b = (label: string, on: boolean, title: string, act: () => void, cls = 'dark') => el('button', { class: `key ${cls}${on ? ' on' : ''}`, title, onclick: act }, label);
    tlBar.replaceChildren(
      b('▲ Select', tool === 'select', 'Select (V): click a clip, Shift-click for more; drag to move, drag ends to trim', () => { tool = 'select'; drawBar(); drawTimeline(); }),
      b('✂ Blade', tool === 'blade', 'Blade (B): click a clip to cut it there. Shift-click cuts every layer there.', () => { tool = 'blade'; drawBar(); drawTimeline(); }),
      b('Snap', snapOn, 'Snap (N): clips, cuts and the playhead pull together when close', () => { snapOn = !snapOn; drawBar(); }),
      el('span', { class: 'tl-sep' }),
      b('Cut this layer', false, 'Cut the selected clip (or the layer you\'re on) at the playhead (S)', () => cut(false), ''),
      b('Cut all layers', false, 'Cut every layer at the playhead, straight down (Shift+S)', () => cut(true), ''),
      el('span', { class: 'tl-sep' }),
      b('Delete', false, 'Delete the selected clips, leaving a gap (Delete)', () => remove(false), ''),
      b('Delete + close up', false, 'Delete the selected clips and close the gap on their layers (Shift+Delete)', () => remove(true), ''),
      b('Delete column', false, 'Delete everything on every layer for the selected clip\'s length and close it up (Ctrl+Delete)', () => removeColumn(), ''),
      b('Close gap', false, 'Close the empty space at the playhead on the layer you\'re on (G; Shift+G: on every layer)', () => closeGap(false), ''),
      el('span', { class: 'tl-sep' }),
      b('+ Picture layer', false, 'Add a picture layer on top (as many as you like)', () => edit(() => { curTrack = addTrack(proj, 'video').id; }), ''),
      b('+ Sound track', false, 'Add a sound track', () => edit(() => { curTrack = addTrack(proj, 'audio').id; }), ''),
      el('span', { class: 'tl-sep' }),
      b('−', false, 'Zoom out (-, Ctrl+scroll)', () => zoom(1 / 1.5)),
      b('+', false, 'Zoom in (+, Ctrl+scroll)', () => zoom(1.5)),
      b('↔ Fit', false, 'Fit the whole edit', () => fit()));
  }

  function placeHead() {
    headEl.style.left = `${head * ppf}px`;
    if (pv.playing) { const x = head * ppf - scroller.scrollLeft; if (x > scroller.clientWidth - 40 || x < 0) scroller.scrollLeft = head * ppf - 40; }
  }
  function drawRuler(width: number) {
    ruler.replaceChildren();
    const stepS = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600].find((s) => s * FPS * ppf >= 70) ?? 1200;
    for (let s = 0; s * FPS * ppf < width; s += stepS) ruler.append(el('div', { class: 'tl-tick', style: `left:${s * FPS * ppf}px` }, tc(s * FPS).replace(/^00:/, '').replace(/:00$/, '')));
  }
  function trackLabel(t: Track): HTMLElement {
    const audio = t.kind === 'audio';
    const empty = !proj.clips.some((c) => c.track === t.id) && proj.tracks.filter((x) => x.kind === t.kind).length > 1;
    const tg = (label: string, on: boolean, title: string, fn: () => void) => el('button', { class: `tl-tg${on ? ' on' : ''}`, title, onclick: (e: Event) => { e.stopPropagation(); edit(fn); } }, label);
    const l = el('div', { class: `tl-label${audio ? ' tl-aud' : ''}${curTrack === t.id ? ' cur' : ''}`, title: audio ? 'A sound track: all sound tracks play together.' : 'A picture layer: higher layers lie over lower ones.' },
      el('span', { class: 'tl-tname' }, t.name),
      audio ? tg('M', !!t.mute, 'Mute this track', () => { t.mute = !t.mute; }) : tg('👁', !t.hide, 'Show / hide this layer', () => { t.hide = !t.hide; }),
      audio ? tg('S', !!t.solo, 'Solo: only soloed tracks play', () => { t.solo = !t.solo; }) : null,
      audio ? tg(t.role === 'voice' ? 'VO' : t.role === 'music' ? 'MU' : '··', !!t.role, `Ducking: ${t.role === 'voice' ? 'a VOICE track (music dips while it plays)' : t.role === 'music' ? 'a MUSIC track (it dips under the voice tracks)' : 'not part of it'}. Click: voice, then music, then neither.`, () => {
        const order: (TrackRole | undefined)[] = [undefined, 'voice', 'music'];
        t.role = order[(order.indexOf(t.role) + 1) % 3]; if (!t.role) delete t.role;
        proj.duck ??= { ...DUCK_DEFAULT };
      }) : null,
      tg('🔒', !!t.lock, 'Lock: nothing on it can be moved, cut or deleted', () => { t.lock = !t.lock; }),
      empty ? tg('×', false, 'Remove this empty track', () => { proj.tracks = proj.tracks.filter((x) => x !== t); }) : null);
    l.onclick = () => { curTrack = t.id; drawTimeline(); };
    return l;
  }
  function drawTimeline() {
    const len = projectLength(proj);
    const width = Math.max(scroller.clientWidth || 800, (len + FPS * 10) * ppf);
    inner.style.width = `${width}px`;
    drawRuler(width);
    labels.replaceChildren(el('div', { class: 'tl-corner' }, tool === 'blade' ? 'BLADE' : 'LAYERS'));
    inner.replaceChildren(ruler);
    rows.clear();
    labels.append(subLabel()); inner.append(subRow());
    let picEnd = false;
    for (const t of proj.tracks) {
      if (t.kind === 'audio' && !picEnd) { picEnd = true; labels.append(el('div', { class: 'tl-split' })); inner.append(el('div', { class: 'tl-split' })); }
      labels.append(trackLabel(t));
      const r = el('div', { class: `tl-row${t.kind === 'audio' ? ' tl-aud' : ''}${curTrack === t.id ? ' cur' : ''}${t.lock ? ' locked' : ''}${t.hide || t.mute ? ' off' : ''}` });
      r.dataset.track = t.id;
      r.ondragover = (e) => { if (['text/fkic-media', 'text/fkic-dve', 'text/fkic-source'].some((k) => e.dataTransfer?.types.includes(k))) { e.preventDefault(); r.classList.add('drop'); } };
      r.ondragleave = () => r.classList.remove('drop');
      r.ondrop = (e) => onDrop(e, t, r);
      for (const c of proj.clips.filter((x) => x.track === t.id)) r.append(clipEl(c));
      rows.set(t.id, r); inner.append(r);
    }
    inner.append(rangeEl, headEl);
    const range = proj.range;
    rangeEl.hidden = !range;
    if (range) { rangeEl.style.left = `${range.from * ppf}px`; rangeEl.style.width = `${(range.to - range.from) * ppf}px`; }
    placeHead();
  }
  function onDrop(e: DragEvent, t: Track, r: HTMLElement) {
    e.preventDefault(); r.classList.remove('drop');
    if (t.lock) return status(`${t.name} is locked.`, true);
    const f = Math.max(0, Math.round(xToFrame(e.clientX)));
    const dve = e.dataTransfer?.getData('text/fkic-dve');
    if (dve) {
      const id = dve === 'mix' ? '' : dve;
      // onto a clip: its start half or end half; onto the cut between two: that cut
      const c = proj.clips.filter((x) => x.track === t.id).sort((a, b) => Math.abs(a.start - f) - Math.abs(b.start - f)).find((x) => (f >= x.start - 6 / ppf && f < endOf(x)));
      if (!c) return status('Drop a transition onto a clip or the cut between two.', true);
      return edit(() => applyTransition(c, f - c.start > c.len / 2 ? 'out' : 'in', id));
    }
    if (e.dataTransfer?.getData('text/fkic-source')) return placeSource('overwrite', t.id, f);
    const m = media(e.dataTransfer?.getData('text/fkic-media') || '');
    if (!m) return;
    if (!fits(proj, m, t.id)) return status(`${KIND_TAG[m.kind]} can't go on ${t.name}: ${kindsFor(m.kind).includes('video') ? 'put it on a picture layer' : 'put it on a sound track'}.`, true);
    snapshot(); putClip(m, t.id, f); changed();
  }
  // ---------- subtitles: one track over everything (src/edit/subs.ts) ----------
  const subsOf = (): Subs => (proj.subs ??= newSubs());
  const subById = (id: string | null) => proj.subs?.items.find((i) => i.id === id) ?? null;
  function subLabel(): HTMLElement {
    const on = proj.subs?.on ?? true;
    const l = el('div', { class: 'tl-label tl-sub', title: 'Subtitles: a line of words over the whole programme. Add them in the Subtitles box.' },
      el('span', { class: 'tl-tname' }, 'SUB'),
      el('button', { class: `tl-tg${on ? ' on' : ''}`, title: 'Show / hide the subtitles (hidden ones are not exported)', onclick: (e: Event) => { e.stopPropagation(); edit(() => { subsOf().on = !on; }); } }, '👁'));
    return l;
  }
  function subRow(): HTMLElement {
    const r = el('div', { class: `tl-row tl-sub${proj.subs?.on === false ? ' off' : ''}` });
    for (const it of proj.subs?.items ?? []) {
      const b = el('div', { class: `tl-clip tl-subline${selSub === it.id ? ' on' : ''}`, style: `left:${it.start * ppf}px;width:${Math.max(2, it.len * ppf)}px`, title: `${it.text}\n${tc(it.start)} to ${tc(it.start + it.len)}. Drag to move, drag its ends to change when it starts or stops; double-click to change the words.` },
        el('span', { class: 'tl-name' }, it.text));
      b.onpointerdown = (ev) => subDrag(ev, it, b);
      b.ondblclick = () => { selSub = it.id; refreshSide(); (side.querySelector('textarea.sub-text') as HTMLTextAreaElement | null)?.focus(); };
      r.append(b);
    }
    return r;
  }
  function subDrag(ev: PointerEvent, it: SubItem, b: HTMLElement) {
    ev.stopPropagation(); ev.preventDefault();
    sel = new Set(); selJoin = null; selSub = it.id;
    const box = b.getBoundingClientRect(), x0 = ev.clientX, s0 = it.start, l0 = it.len;
    const mode = ev.clientX - box.left < 6 ? 'in' : box.right - ev.clientX < 6 ? 'out' : 'move';
    snapshot();
    b.setPointerCapture(ev.pointerId);
    let moved = false;
    const mv = (pe: PointerEvent) => {
      const d = Math.round((pe.clientX - x0) / ppf);
      if (d) moved = true;
      if (mode === 'move') it.start = Math.max(0, s0 + d);
      else if (mode === 'in') { const a = clamp(s0 + d, 0, s0 + l0 - 1); it.len = l0 + (s0 - a); it.start = a; it.words = undefined; }
      else { it.len = Math.max(1, l0 + d); it.words = undefined; }
      b.style.left = `${it.start * ppf}px`; b.style.width = `${Math.max(2, it.len * ppf)}px`;
    };
    const up = () => { b.removeEventListener('pointermove', mv); b.removeEventListener('pointerup', up); if (!moved) undo.pop(); proj.subs!.items.sort((x, y) => x.start - y.start); changed(); };
    b.addEventListener('pointermove', mv); b.addEventListener('pointerup', up);
  }
  /** a new line at the playhead (2 s, or up to the next line), ready to type in */
  function addSubLine() {
    const s = subsOf(), nx = s.items.filter((i) => i.start > head).sort((a, b) => a.start - b.start)[0];
    if (subAtHead()) return status('There is a line at the playhead already: change its words in the Subtitles box.', true);
    const it: SubItem = { id: uid(), start: head, len: Math.max(1, Math.min(2 * FPS, (nx?.start ?? Infinity) - head)), text: 'New line' };
    edit(() => { s.items.push(it); s.items.sort((a, b) => a.start - b.start); selSub = it.id; sel = new Set(); });
    (side.querySelector('textarea.sub-text') as HTMLTextAreaElement | null)?.select();
  }
  const subAtHead = () => proj.subs?.items.find((i) => head >= i.start && head < i.start + i.len) ?? null;
  /** split the selected line at the playhead: the words before it stay, the rest go on a new line */
  function splitSub() {
    const it = subById(selSub) ?? subAtHead();
    if (!it || head <= it.start || head >= it.start + it.len) return status('Put the playhead inside a subtitle line to split it.', true);
    const ws = wordsOf(it), now = head - it.start, k = Math.max(1, Math.min(ws.length - 1, ws.findIndex((q) => q.t + q.len / 2 > now)));
    if (ws.length < 2) return status('One word can\'t be split.', true);
    edit(() => {
      const cut = head - it.start;
      const b: SubItem = { id: uid(), start: head, len: it.len - cut, text: ws.slice(k).map((q) => q.w).join(' '),
        ...(it.words ? { words: it.words.slice(k).map((q) => ({ ...q, t: q.t - cut })) } : {}) };
      it.len = cut; it.text = ws.slice(0, k).map((q) => q.w).join(' '); if (it.words) it.words = it.words.slice(0, k);
      proj.subs!.items.push(b); proj.subs!.items.sort((x, y) => x.start - y.start); selSub = b.id;
    });
  }
  function joinSub() {
    const it = subById(selSub); const s = proj.subs;
    const nx = it && s ? s.items.filter((i) => i.start >= it.start + it.len).sort((a, b) => a.start - b.start)[0] : null;
    if (!it || !nx) return status('Select a line with another after it.', true);
    edit(() => {
      const off = nx.start - it.start;
      it.words = it.words && nx.words ? [...it.words, ...nx.words.map((q) => ({ ...q, t: q.t + off }))] : undefined;
      it.text = `${it.text} ${nx.text}`; it.len = nx.start + nx.len - it.start;
      s!.items = s!.items.filter((i) => i !== nx);
    });
  }
  async function loadSrt() {
    let text = '';
    if (bridge) {
      const f = await bridge.pickOpen({ title: 'Load subtitles', filters: [{ name: 'Subtitles', extensions: ['srt', 'vtt'] }] });
      if (!f) return;
      text = new TextDecoder().decode(await bridge.readFile(f));
    } else {
      const i = el('input', { type: 'file', accept: '.srt,.vtt' }) as HTMLInputElement;
      const f = await new Promise<File | null>((res) => { i.onchange = () => res(i.files?.[0] ?? null); i.click(); });
      if (!f) return; text = await f.text();
    }
    const items = fromSrt(text);
    if (!items.length) return status('No subtitle lines found in that file.', true);
    edit(() => { const s = subsOf(); s.items = [...s.items.filter((a) => !items.some((b) => a.start < b.start + b.len && b.start < a.start + a.len)), ...items].sort((a, b) => a.start - b.start); });
    status(`LOADED ${items.length} SUBTITLE LINES`);
  }
  async function saveSrt() {
    if (!proj.subs?.items.length) return status('No subtitles to save yet.', true);
    const txt = new TextEncoder().encode(toSrt(proj.subs)), name = `${proj.name.replace(/[^\p{L}\p{N} _-]+/gu, '_') || 'edit'}.srt`;
    if (bridge) { const f = await exportPath(name, { name: 'Subtitles', extensions: ['srt'] }, 'Save subtitles'); if (!f) return; await bridge.writeFile(f, txt); status(`SAVED ${f}`); }
    else { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([txt])); a.download = name; a.click(); }
  }
  function subtitlesBox(): HTMLElement {
    const s = proj.subs, st = s?.style ?? newSubs().style, it = subById(selSub);
    const setSt = (fn: (x: Subs['style']) => void) => edit(() => fn(subsOf().style));
    const fs = el('fieldset', {}, el('legend', {}, 'Subtitles'));
    fs.append(el('div', { class: 'keys col3' },
      key('+ Line at playhead', false, 'A new subtitle line at the playhead (2 seconds): type its words below', addSubLine),
      key('Load .srt', false, 'Load subtitles from an .srt or .vtt file', () => { void loadSrt(); }),
      key('Save .srt', false, 'Save the subtitles as an .srt file (exports save one beside the video too)', () => { void saveSrt(); })),
      el('div', { class: 'keys two' },
        key(hearing ? 'Hearing the speech…' : 'From speech…', speechOpen || hearing, 'Automatic subtitles: Whisper hears the speech on this PC and writes the lines, word by word', () => { speechOpen = !speechOpen; refreshSide(); }),
        key(s?.burn ?? true ? 'Burned into exports' : 'Not burned in (.srt only)', s?.burn ?? true, 'Burned in: the words are part of the exported picture. Off: the video is clean and only the .srt beside it has them.', () => edit(() => { subsOf().burn = !(s?.burn ?? true); }))));
    if (speechOpen || hearing) fs.append(speechBox());
    if (it) {
      const ta = el('textarea', { class: 'sub-text', rows: 2, title: 'The words of this line' }) as HTMLTextAreaElement;
      ta.value = it.text;
      ta.onchange = () => edit(() => { const t = ta.value.replace(/\s+/g, ' ').trim(); if (t) { if (t.split(' ').length !== it.text.split(' ').length) it.words = undefined; it.text = t; } });
      fs.append(el('div', { class: 'small' }, 'This line:'), ta,
        field('Starts at', timeInput(it.start, (f) => edit(() => { it.start = Math.max(0, f); }), 'When it comes up')),
        field('Length', timeInput(it.len, (f) => edit(() => { it.len = Math.max(1, f); it.words = undefined; }), 'How long it stays up')),
        el('div', { class: 'keys col3' },
          key('Split at playhead', false, 'The words before the playhead stay; the rest go on a new line', splitSub),
          key('Join with next', false, 'Put the next line\'s words on the end of this one', joinSub),
          key('Delete line', false, 'Take this line away (Delete)', () => edit(() => { proj.subs!.items = proj.subs!.items.filter((i) => i !== it); selSub = null; }))));
    } else fs.append(el('div', { class: 'small' }, s?.items.length ? `${s.items.length} line${s.items.length > 1 ? 's' : ''}. Click one on the SUB track to change it.` : 'No lines yet: + Line at playhead, or Load .srt.'));
    // the look of every line
    const colour = (v: string, on: (c: string) => void, title: string) => { const i = el('input', { type: 'color', value: /^#[0-9a-f]{6}$/i.test(v) ? v : '#000000', title }) as HTMLInputElement; i.onchange = () => on(i.value); return i; };
    const boxes: [string, string][] = [['', 'None'], ['rgba(0,0,0,0.6)', 'See-through black'], ['#000000', 'Black'], ['rgba(170,0,85,0.9)', 'Strap Magenta'], ['rgba(85,0,170,0.9)', 'Deep Violet'], ['#ffffff', 'White']];
    if (st.box && !boxes.some(([v]) => v === st.box)) boxes.push([st.box, 'Your colour']);
    fs.append(el('div', { class: 'small' }, 'How every line looks:'),
      field('Style', select<string>([['', 'Pick a ready-made style…'], ...SUB_PRESETS.map(([k, n]) => [k, n] as [string, string])], '', (k) => { const pr = SUB_PRESETS.find(([id]) => id === k); if (pr) setSt((x) => Object.assign(x, pr[2])); }), 'Sets every setting below at once'),
      field('Font', select<string>(SUB_FONTS.map((f) => [f, f]), st.font, (v) => setSt((x) => { x.font = v; })), 'Windows fonts'),
      field('Size', num(st.size, 2, 15, 0.5, (v) => setSt((x) => { x.size = v; }), '% of the picture\'s height')),
      el('div', { class: 'keys col3' },
        key('Bold', st.bold, 'Heavy letters', () => setSt((x) => { x.bold = !x.bold; })),
        key('CAPITALS', st.caps, 'All in capitals', () => setSt((x) => { x.caps = !x.caps; })),
        key('Shadow', st.shadow, 'A soft drop shadow', () => setSt((x) => { x.shadow = !x.shadow; }))),
      field('Letters', colour(st.fill, (c) => setSt((x) => { x.fill = c; }), 'The letters\' colour')),
      field('Outline', colour(st.outline, (c) => setSt((x) => { x.outline = c; }), 'The outline\'s colour')),
      field('Outline width', num(st.outlineW, 0, 40, 1, (v) => setSt((x) => { x.outlineW = v; }), '% of the letter height; 0 = none')),
      field('Box behind', select<string>(boxes, st.box, (v) => setSt((x) => { x.box = v; })), 'A box behind each line'),
      field('Word being said', select<string>([['', 'Not lit up'], ['#ffde00', 'Yellow'], ['#00ff11', 'Green'], ['#e406a2', 'Pink'], ['#00ffff', 'Cyan'], ...(st.highlight && !['#ffde00', '#00ff11', '#e406a2', '#00ffff'].includes(st.highlight) ? [[st.highlight, 'Your colour'] as [string, string]] : [])], st.highlight, (v) => setSt((x) => { x.highlight = v; })), 'The word being spoken in another colour (word by word, like CapCut)'),
      el('div', { class: 'keys two' }, key('Word pops up', st.pop, 'The word being spoken a little bigger', () => setSt((x) => { x.pop = !x.pop; }))),
      field('Height on screen', num(st.y, 10, 98, 1, (v) => setSt((x) => { x.y = v; }), '% from the top to the bottom of the words')),
      field('Widest', num(st.maxW, 20, 100, 5, (v) => setSt((x) => { x.maxW = v; }), '% of the width a line may take')),
      field('Lines', num(st.lines, 1, 4, 1, (v) => setSt((x) => { x.lines = v; }), 'At most this many lines (the letters shrink to fit)')));
    return fs;
  }

  // ---------- automatic subtitles from speech (src/edit/speech.ts, electron/whisper.cjs) ----------
  let speechOpen = false, hearing = false;
  const speechProg = el('div', { class: 'export-progress', hidden: true });
  function speechBox(): HTMLElement {
    const box = el('div', { class: 'speech' });
    if (!bridge?.whisper) { box.append(el('div', { class: 'small warn' }, 'Automatic subtitles need the desktop app (MolkeFKIC Studio for Windows).')); return box; }
    const { voiceOnly } = speechTracks(proj), r = editRange(proj);
    box.append(
      el('div', { class: 'small' }, `Hears ${voiceOnly ? 'the VO tracks' : 'every sound (mark the voice tracks VO to hear only those)'}, ${proj.range ? 'from In to Out' : 'the whole edit'} (${tc(r.from)} to ${tc(r.to)}). It all happens on this PC; the first time, Whisper and the speech model download (once).`),
      field('Speech model', select<string>(SPEECH_MODELS.map(([k, n]) => [k, n] as [string, string]), ui.speechModel, (v) => { ui.speechModel = v; saveUi(); }), 'Bigger hears better; Best runs fast on an NVIDIA graphics card'),
      field('Language', select<string>(SPEECH_LANGS.map(([k, n]) => [k, n] as [string, string]), ui.speechLang, (v) => { ui.speechLang = v; saveUi(); }), 'What is being said (Whisper has no Irish)'),
      el('div', { class: 'keys two' },
        key(ui.speechReplace ? 'Replaces lines there' : 'Adds to the lines', ui.speechReplace, 'Replace: lines already in that part go first. Add: they stay and the new ones go in too.', () => { ui.speechReplace = !ui.speechReplace; saveUi(); refreshSide(); }),
        hearing ? key('Stop', false, 'Stop hearing', () => { void bridge!.whisper!.cancel(); }) : key('Make subtitles', false, 'Hear the speech and make the lines', () => { void runSpeech(); })),
      speechProg,
      el('div', { class: 'keys two' }, key('Whisper folder', false, 'Where Whisper and its speech models are kept (delete them there to free the space)', () => { void bridge!.whisper!.openFolder(); })));
    return box;
  }
  async function runSpeech() {
    if (hearing) return;
    if (pv.playing) stop();
    hearing = true; speechProg.hidden = false; speechProg.textContent = 'Starting…'; refreshSide();
    const t0 = performance.now();
    const tell = (stage: string, got?: number, total?: number) => {
      const mb = (b: number) => (b / 1048576).toFixed(0);
      speechProg.textContent = !total ? stage : total > 100 ? `${stage} ${mb(got ?? 0)} / ${mb(total)} MB` : `${stage} ${got ?? 0}%`;
    };
    try {
      const { items, from, to } = await hearSpeech(proj, ui.speechModel, ui.speechLang, tell);
      snapshot();
      const s = subsOf();
      if (ui.speechReplace) s.items = s.items.filter((i) => i.start + i.len <= from || i.start >= to);
      s.items.push(...items); s.items.sort((a, b) => a.start - b.start); s.on = true;
      selSub = null;
      speechProg.textContent = `${items.length} line${items.length === 1 ? '' : 's'} heard in ${((performance.now() - t0) / 1000).toFixed(0)} s. Check the words: click a line on the SUB track to change it.`;
      status(`SUBTITLES: ${items.length} LINES FROM SPEECH`);
      changed();
    } catch (e) {
      speechProg.textContent = (e as Error).message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
      status('AUTOMATIC SUBTITLES STOPPED', true);
    } finally { hearing = false; refreshSide(); }
  }

  // ---------- the volume line on a sound clip ----------
  const VOL_TOP = 12, VOL_BOT = -48, VOL_H = 24;    // dB at the top and bottom of the line's strip; its height (px)
  const volY = (db: number) => ((VOL_TOP - db) / (VOL_TOP - VOL_BOT)) * VOL_H;
  const yVol = (y: number) => Math.round(clamp(VOL_TOP - (y / VOL_H) * (VOL_TOP - VOL_BOT), VOL_BOT, VOL_TOP) * 2) / 2;
  const SVG = 'http://www.w3.org/2000/svg';
  const svgEl = (tag: string, at: Record<string, string | number>) => { const n = document.createElementNS(SVG, tag); for (const [k, v] of Object.entries(at)) n.setAttribute(k, String(v)); return n; };
  /** The clip's own line (solid; points to drag) and, on a music track with ducking on, what it plays at (dashed). */
  function volLine(c: Clip): SVGSVGElement {
    const w = c.len * ppf;
    const svg = svgEl('svg', { class: 'tl-vol', width: w, height: VOL_H, viewBox: `0 0 ${w} ${VOL_H}` }) as SVGSVGElement;
    const draw = () => {
      svg.replaceChildren();
      const own = c.vol ?? [];
      const xs = (t: number) => t * ppf;
      const ptsOwn = [{ t: 0, db: volAt(own, 0) }, ...own.filter((q) => q.t > 0 && q.t < c.len), { t: c.len, db: volAt(own, c.len) }];
      const duck = trackOf(proj, c.track)?.role === 'music' ? duckLine(proj) : [];
      if (duck.length) {
        const ts = [...new Set([0, c.len, ...own.map((q) => q.t), ...duck.map((q) => q.t - c.start)].filter((t) => t >= 0 && t <= c.len))].sort((a, b) => a - b);
        svg.append(svgEl('polyline', { class: 'eff', points: ts.map((t) => `${xs(t)},${volY(volAt(own, t) + volAt(duck, c.start + t))}`).join(' ') }));
      }
      const pl = ptsOwn.map((q) => `${xs(q.t)},${volY(q.db)}`).join(' ');
      svg.append(svgEl('polyline', { class: 'own', points: pl }));
      const line = svgEl('polyline', { class: 'hit', points: pl });
      line.appendChild(svgEl('title', {})).textContent = 'Click to add a volume point here';
      line.addEventListener('pointerdown', (ev) => {
        if (tool === 'blade' || lockedT(c.track)) return;
        ev.stopPropagation(); ev.preventDefault();
        const b = svg.getBoundingClientRect(), t = clamp(Math.round((ev.clientX - b.left) / ppf), 0, c.len);
        snapshot();
        const pts = [...own.filter((q) => q.t !== t), { t, db: volAt(own, t) }].sort((x, y) => x.t - y.t);
        c.vol = pts;
        dragPoint(ev as PointerEvent, pts.findIndex((q) => q.t === t), true);
      });
      svg.append(line);
      own.forEach((q, i) => {
        const dot = svgEl('circle', { cx: xs(q.t), cy: volY(q.db), r: 4 });
        dot.appendChild(svgEl('title', {})).textContent = `${q.db > 0 ? '+' : ''}${q.db} dB at ${tc(c.start + q.t)}. Drag; double-click to take it away.`;
        dot.addEventListener('pointerdown', (ev) => { if (tool === 'blade' || lockedT(c.track)) return; ev.stopPropagation(); ev.preventDefault(); dragPoint(ev as PointerEvent, i, false); });
        dot.addEventListener('dblclick', (ev) => { ev.stopPropagation(); edit(() => { c.vol = own.filter((_, k) => k !== i); if (!c.vol.length) delete c.vol; }); });
        svg.append(dot);
      });
    };
    /** drag point i of the clip's line (snapshot already taken when it was just made) */
    const dragPoint = (ev: PointerEvent, i: number, made: boolean) => {
      if (!made) snapshot();
      const pts = c.vol!, b = svg.getBoundingClientRect(), x0 = ev.clientX, t0 = pts[i].t;
      svg.setPointerCapture(ev.pointerId);
      const mv = (pe: PointerEvent) => {
        const lo = i > 0 ? pts[i - 1].t + 1 : 0, hi = i < pts.length - 1 ? pts[i + 1].t - 1 : c.len;
        if (!pe.shiftKey) pts[i].t = clamp(Math.round(t0 + (pe.clientX - x0) / ppf), lo, hi);
        pts[i].db = yVol(pe.clientY - b.top);
        status(`VOLUME ${pts[i].db > 0 ? '+' : ''}${pts[i].db} DB AT ${tc(c.start + pts[i].t)}`);
        draw();
      };
      const up = () => { svg.removeEventListener('pointermove', mv); svg.removeEventListener('pointerup', up); changed(); };
      svg.addEventListener('pointermove', mv); svg.addEventListener('pointerup', up);
    };
    draw();
    return svg;
  }
  /** SOUND box: ducking (music dips under the voice) */
  function soundBox(): HTMLElement {
    const d = proj.duck ?? { ...DUCK_DEFAULT, on: false };
    const set = (fn: (x: NonNullable<Project['duck']>) => void) => edit(() => { proj.duck ??= { ...d }; fn(proj.duck); });
    const voice = proj.tracks.filter((t) => t.role === 'voice').map((t) => t.name), music = proj.tracks.filter((t) => t.role === 'music').map((t) => t.name);
    return el('fieldset', {}, el('legend', {}, 'Sound: ducking'),
      el('div', { class: 'small' }, `Music dips while someone speaks. Mark each sound track with the button on its name: VO for voice, MU for music. Voice: ${voice.join(', ') || 'none yet'}. Music: ${music.join(', ') || 'none yet'}.`),
      el('div', { class: 'keys two' }, key(d.on ? 'Ducking on' : 'Ducking off', d.on, 'Turn ducking on or off (the dashed line on music clips shows what it does)', () => set((x) => { x.on = !x.on; }))),
      field('Dip by', num(d.db, -40, -1, 1, (v) => set((x) => { x.db = v; }), 'dB the music goes down by (−12 is about a quarter as loud)'), 'How far the music dips'),
      field('Down in', num(d.attack, 0, 50, 1, (v) => set((x) => { x.attack = v; }), 'Frames before the voice starts (25 a second)'), 'How long the music takes to dip'),
      field('Back up in', num(d.release, 0, 100, 1, (v) => set((x) => { x.release = v; }), 'Frames after the voice stops'), 'How long it takes to come back'));
  }
  function clipEl(c: Clip): HTMLElement {
    const m = media(c.media)!;
    const audio = isAudioTrack(proj, c.track);
    const dves = [['way in', c.dveIn], ['way out', c.dveOut], ['move', c.move], ['cut', c.join?.dve]].filter(([, v]) => v);
    const e = el('div', { class: `tl-clip edit-k-${audio ? 'sound' : m.kind}${sel.has(c.id) ? ' on' : ''}${tool === 'blade' ? ' blade' : ''}`, style: `left:${c.start * ppf}px;width:${Math.max(2, c.len * ppf)}px`,
      title: `${m.name}\n${tc(c.start)} to ${tc(endOf(c))} (${secs(c.len)})${c.fadeIn ? `\nfade in ${c.fadeIn}` : ''}${c.fadeOut ? `\nfade out ${c.fadeOut}` : ''}${dves.map(([k, v]) => `\n${k}: ${dvePreset(v!)?.name ?? v}`).join('')}${c.link ? '\nlinked' : ''}` },
      el('span', { class: 'tl-name' }, `${c.link ? '🔗 ' : ''}${c.move || c.dveIn || c.dveOut ? 'DVE · ' : ''}${c.key?.on ? 'KEY · ' : ''}${m.name}`));
    if (c.fadeIn) e.append(el('div', { class: 'tl-fade in', style: `width:${c.fadeIn * ppf}px` }));
    if (c.fadeOut) e.append(el('div', { class: 'tl-fade out', style: `width:${c.fadeOut * ppf}px` }));
    // the fade handles: the little squares on top
    if (c.len * ppf > 24) {
      const fh = (side: 'in' | 'out') => { const h = el('div', { class: `tl-fh ${side}`, title: `Drag to fade ${side === 'in' ? 'in' : 'out'}`, style: side === 'in' ? `left:${c.fadeIn * ppf}px` : `right:${c.fadeOut * ppf}px` }); h.onpointerdown = (ev) => fadeDrag(ev, c, side); return h; };
      e.append(fh('in'), fh('out'));
    }
    for (const k of c.xf?.keys.length && c.xf.keys.length > 1 ? c.xf.keys : []) e.append(el('div', { class: 'tl-kf', style: `left:${k.t * ppf}px` }));
    if (c.tone) e.append(el('span', { class: 'tl-tone', title: 'line-up tone' }, '♪'));
    if (audio && c.len * ppf > 12) e.append(volLine(c));
    // the cut with the clip before: a marker, and the transition's span
    if (before(proj, c)) {
      const [a, b] = joinSpan(c);
      const j = el('div', { class: `tl-join${c.join ? ' has' : ''}${selJoin === c.id ? ' on' : ''}`, title: c.join ? `${c.join.dve ? dvePreset(c.join.dve)?.name : audio ? 'Crossfade' : 'Mix'} · ${secs(c.join.len)}. Click to set it.` : 'A cut. Click it (then T for a mix), or drag a transition onto it.',
        style: c.join ? `left:${(a - c.start) * ppf}px;width:${Math.max(6, (b - a) * ppf)}px` : 'left:-5px;width:10px' }, c.join ? (c.join.dve ? 'DVE' : audio ? 'X' : 'MIX') : '');
      j.onpointerdown = (ev) => { ev.stopPropagation(); selJoin = c.id; sel = new Set(); curTrack = c.track; refreshSide(); drawTimeline(); };
      e.append(j);
    }
    e.onpointerdown = (ev) => startDrag(ev, c, e);
    return e;
  }
  function fadeDrag(ev: PointerEvent, c: Clip, side: 'in' | 'out') {
    ev.stopPropagation(); ev.preventDefault();
    if (lockedT(c.track)) return;
    snapshot();
    const mv = (pe: PointerEvent) => {
      const f = Math.round(xToFrame(pe.clientX));
      if (side === 'in') c.fadeIn = clamp(f - c.start, 0, c.len); else c.fadeOut = clamp(endOf(c) - f, 0, c.len);
      status(`FADE ${side.toUpperCase()} · ${secs(side === 'in' ? c.fadeIn : c.fadeOut)}`);
      drawTimeline();
    };
    const up = () => { window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); changed(); };
    window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up);
  }

  // dragging clips: the middle moves them (and up or down to another layer they can go on), the ends trim
  function startDrag(ev: PointerEvent, c: Clip, e: HTMLElement) {
    ev.stopPropagation(); ev.preventDefault();
    curTrack = c.track; selJoin = null; selSub = null;
    if (tool === 'blade') { bladeAt(c, Math.round(xToFrame(ev.clientX)), ev.shiftKey); return; }
    if (ev.shiftKey || ev.ctrlKey || ev.metaKey) { if (sel.has(c.id)) sel.delete(c.id); else sel.add(c.id); refreshSide(); drawTimeline(); return; }
    if (!sel.has(c.id)) sel = new Set([c.id]);
    refreshSide();
    tl.querySelectorAll('.tl-clip.on').forEach((x) => x.classList.remove('on'));
    e.classList.add('on');
    if (lockedT(c.track)) { seekIfOutside(c); return status(`${trackName(c.track)} is locked.`, true); }
    const m = media(c.media)!;
    const r = e.getBoundingClientRect();
    const edge = Math.min(8, r.width / 3);
    const mode = ev.clientX - r.left < edge ? 'start' : r.right - ev.clientX < edge ? 'end' : 'move';
    // what goes with it: the other selected clips and everything linked
    const group = mode === 'move' ? withLinks(selected()).filter((o) => !lockedT(o.track)) : linked(c).filter((o) => o.start === c.start && o.len === c.len);
    const orig = new Map(group.map((o) => [o.id, { start: o.start, in: o.in, len: o.len, track: o.track }]));
    const o0 = orig.get(c.id)!;
    const x0 = ev.clientX;
    let moved = false;
    const others = proj.clips.filter((o) => !group.includes(o));
    const snapPts = [head, 0, ...others.flatMap((o) => [o.start, endOf(o)]), ...(proj.range ? [proj.range.from, proj.range.to] : [])];
    const snap = (f: number) => { if (snapOn) for (const s of snapPts) if (Math.abs(s - f) * ppf < 8) return s; return f; };
    snapshot();
    const onMove = (pe: PointerEvent) => {
      const df = Math.round((pe.clientX - x0) / ppf);
      if (!moved && Math.abs(pe.clientX - x0) < 3 && Math.abs(pe.clientY - ev.clientY) < 3) return;
      moved = true;
      if (mode === 'move') {
        // the dragged clip's start or end snaps; the group moves by the same amount
        let s = Math.max(0, o0.start + df);
        const sS = snap(s), sE = snap(s + o0.len) - o0.len; s = sS !== s ? sS : sE !== s ? Math.max(0, sE) : s;
        const d = Math.max(s - o0.start, -Math.min(...group.map((o) => orig.get(o.id)!.start)));
        for (const o of group) o.start = orig.get(o.id)!.start + d;
        // another layer under the pointer (one clip, or a picture with its own sound)
        const under = document.elementFromPoint(pe.clientX, pe.clientY)?.closest('.tl-row') as HTMLElement | null;
        const t = under?.dataset.track;
        if (t && t !== c.track && fits(proj, m, t) && !lockedT(t) && trackOf(proj, t)!.kind === trackOf(proj, o0.track)!.kind) c.track = t;
      } else if (mode === 'start') {
        const lim = m.frames > 0 && !(m.kind === 'paint' && m.loop) ? -o0.in : -Infinity;
        const d = Math.max(lim, -o0.start, Math.min(o0.len - 1, snap(o0.start + df) - o0.start));
        for (const o of group) { const g = orig.get(o.id)!; o.start = g.start + d; o.in = Math.max(0, g.in + d); o.len = g.len - d; }
      } else {
        const len = Math.max(1, Math.min(maxLength(m, o0.in), snap(o0.start + o0.len + df) - o0.start));
        for (const o of group) o.len = len;
      }
      drawTimeline();
      status(`${mode === 'move' ? 'MOVE' : 'TRIM'} · ${tc(c.start)} TO ${tc(endOf(c))} (${secs(c.len)})`);
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove); window.removeEventListener('pointerup', onUp);
      if (!moved) { undo.pop(); seekIfOutside(c); drawTimeline(); return; }
      // laid over what was there, on each clip's layer (the overwrite edit: what was under is trimmed)
      for (const o of group) overwrite(proj, o);
      changed();
    };
    window.addEventListener('pointermove', onMove); window.addEventListener('pointerup', onUp);
  }
  const seekIfOutside = (c: Clip) => { if (head < c.start || head >= endOf(c)) seek(c.start); else void showFrame(); };
  inner.addEventListener('pointerdown', (ev) => {
    const t = ev.target as HTMLElement;
    if (t.closest('.tl-clip')) return;
    const row = t.closest('.tl-row') as HTMLElement | null;
    if (row) { curTrack = row.dataset.track ?? curTrack; sel = new Set(); selJoin = null; refreshSide(); drawTimeline(); }
    const go = (x: number) => seek(Math.max(0, Math.round(xToFrame(x))));
    go(ev.clientX);
    const mv = (pe: PointerEvent) => go(pe.clientX);
    const up = () => { window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up);
  });

  // ---------- the monitor's handles (PAINT's tools on the selected picture) ----------
  type HK = 'corner' | 'edge' | 'rot' | 'skew' | 'persp' | 'warp' | 'crop';
  interface Geo { c: Clip; s: XfState; b: { x0: number; y0: number; x1: number; y1: number }; A: number; P: (u: number, v: number) => Pt; pts: Pt[] }
  function geo(): Geo | null {
    const c = one();
    if (!c || lookView || view === 'src' || pv.playing || isAudioTrack(proj, c.track) || head < c.start || head >= endOf(c)) return null;
    const b = pv.bases.get(c.id);
    if (!b) return null;
    const s = xfAt(c.xf, tIn(c)), bw = b.x1 - b.x0, bh = b.y1 - b.y0, A = (pv.w / pv.h) * bw / bh;
    const sp = shapePts(s, A), M = mapper(sp, isWarped(s));
    const toF = (p: Pt): Pt => ({ x: b.x0 + p.x * bw, y: b.y0 + p.y * bh });
    return { c, s, b, A, P: (u, v) => toF(M(u, v)), pts: sp.map(toF) };
  }
  /** the shape as the shared handle code (src/ui/transform.ts, PAINT's own) sees it: frame fractions, crop as edges */
  const tshape = (g: Geo): TShape => ({ pts: g.pts, warped: isWarped(g.s), crop: { l: g.s.crop.l, t: g.s.crop.t, r: 1 - g.s.crop.r, b: 1 - g.s.crop.b } });
  /** the handles, placed by the shared code; the left and right slant handles are left out (a shape slants only sideways) */
  function handles(g: Geo): { k: HK; i: number; at: Pt }[] {
    return tHandles(tshape(g), ltool, pv.w / pv.h, 26 / Math.max(1, overlay.clientHeight))
      .filter((h) => !(h.kind === 'skew' && h.i % 2) && h.kind !== 'move').map((h) => ({ k: h.kind as HK, i: h.i, at: h.at }));
  }
  function drawOverlay() {
    const W = overlay.clientWidth, H = overlay.clientHeight;
    if (overlay.width !== W || overlay.height !== H) { overlay.width = W; overlay.height = H; }
    const x = overlay.getContext('2d')!;
    x.clearRect(0, 0, W, H);
    overlay.style.pointerEvents = picking || geo() ? 'auto' : 'none';
    overlay.style.cursor = picking ? 'crosshair' : 'default';
    const g = geo();
    if (!g) return;
    const S = (p: Pt) => [p.x * W, p.y * H] as const;
    x.strokeStyle = '#00ff11'; x.lineWidth = 1.5; x.setLineDash([5, 3]);
    x.beginPath();
    const N = 16, edgePts: Pt[] = [];
    for (let i = 0; i <= N; i++) edgePts.push(g.P(i / N, 0));
    for (let i = 0; i <= N; i++) edgePts.push(g.P(1, i / N));
    for (let i = N; i >= 0; i--) edgePts.push(g.P(i / N, 1));
    for (let i = N; i >= 0; i--) edgePts.push(g.P(0, i / N));
    edgePts.forEach((p, i) => (i ? x.lineTo(...S(p)) : x.moveTo(...S(p))));
    x.closePath(); x.stroke(); x.setLineDash([]);
    if (ltool === 'warp') { x.strokeStyle = 'rgba(0,255,17,.5)'; for (let j = 0; j < 4; j++) { x.beginPath(); for (let i = 0; i < 4; i++) { const p = S(g.pts[j * 4 + i]); if (i) x.lineTo(...p); else x.moveTo(...p); } x.stroke(); x.beginPath(); for (let i = 0; i < 4; i++) { const p = S(g.pts[i * 4 + j]); if (i) x.lineTo(...p); else x.moveTo(...p); } x.stroke(); } }
    for (const h of handles(g)) {
      const [px, py] = S(h.at);
      x.fillStyle = h.k === 'rot' ? '#e406a2' : '#fff'; x.strokeStyle = '#000';
      if (h.k === 'rot') { x.beginPath(); x.arc(px, py, 6, 0, Math.PI * 2); x.fill(); x.stroke(); }
      else { x.fillRect(px - 5, py - 5, 10, 10); x.strokeRect(px - 5, py - 5, 10, 10); }
    }
  }
  /** a change of place (frame fractions) as a change in the picture's own units (its size, turn and slant undone) */
  function toPic(g: Geo, dx: number, dy: number, s: XfState) {
    const bw = g.b.x1 - g.b.x0, bh = g.b.y1 - g.b.y0;
    const X = dx / bw * g.A, Y = dy / bh, a = s.rot * Math.PI / 180, cs = Math.cos(a), sn = Math.sin(a);
    const rx = X * cs + Y * sn, ry = -X * sn + Y * cs;
    const dv = ry / (s.sy || 1e-6), du = (rx - s.skew * ry * g.A) / ((s.sx || 1e-6) * g.A);
    return { du, dv, rx, ry };
  }
  const framePt = (e: PointerEvent): Pt => { const r = overlay.getBoundingClientRect(); return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height }; };
  overlay.addEventListener('pointerdown', async (ev) => {
    const p = framePt(ev);
    if (picking) {
      // the colour under the pointer, with the key off for a moment
      const c = one(); picking = false;
      if (!c?.key) { refreshSide(); drawOverlay(); return; }
      const k = c.key, was = k.on; k.on = false;
      await pv.show(proj, head, false);
      const gl = pv.comp.gl, d = new Uint8Array(4);
      gl.readPixels(Math.floor(p.x * pv.w), Math.floor((1 - p.y) * pv.h), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, d);
      k.on = was || true; k.rgb = [d[0] / 255, d[1] / 255, d[2] / 255];
      status(`KEY COLOUR R ${d[0]} G ${d[1]} B ${d[2]}`);
      changed();
      return;
    }
    const g = geo();
    if (!g) return;
    ev.preventDefault(); overlay.setPointerCapture(ev.pointerId);
    const near = (a: Pt) => Math.hypot((a.x - p.x) * overlay.clientWidth, (a.y - p.y) * overlay.clientHeight) < 12;
    const h = handles(g).find((x) => near(x.at));
    const inside = tInside(tshape(g), p);
    const kind: HK | 'move' | null = h ? h.k : inside ? (ltool === 'rotate' ? 'rot' : 'move') : null;
    if (!kind) return;
    const i = h?.i ?? 0, s0 = structuredClone(g.s), c = g.c;
    const cen = g.P(0.5, 0.5);
    snapshot();
    const mv = (pe: PointerEvent) => {
      const q = framePt(pe), dx = q.x - p.x, dy = q.y - p.y;
      const s = structuredClone(s0), bw = g.b.x1 - g.b.x0, bh = g.b.y1 - g.b.y0;
      const lock = shapeLock !== pe.shiftKey;
      if (kind === 'move') { let ddx = dx, ddy = dy; if (pe.shiftKey) { if (Math.abs(dx * pv.w) > Math.abs(dy * pv.h)) ddy = 0; else ddx = 0; } s.x = s0.x + ddx / bw; s.y = s0.y + ddy / bh; }
      else if (kind === 'rot') {
        const a0 = Math.atan2((p.y - cen.y) * pv.h, (p.x - cen.x) * pv.w), a1 = Math.atan2((q.y - cen.y) * pv.h, (q.x - cen.x) * pv.w);
        let d = (a1 - a0) * 180 / Math.PI; if (pe.shiftKey) d = Math.round((s0.rot + d) / 15) * 15 - s0.rot;
        s.rot = s0.rot + d;
      } else if (kind === 'corner' || kind === 'edge') {
        // size about the opposite corner (or side), along the picture's own sides
        const from = toPic(g, p.x - cen.x, p.y - cen.y, s0), to = toPic(g, q.x - cen.x, q.y - cen.y, s0);
        const anchorU = kind === 'corner' ? [0.5, -0.5, -0.5, 0.5][i] : [0, -0.5, 0, 0.5][i], anchorV = kind === 'corner' ? [0.5, 0.5, -0.5, -0.5][i] : [0.5, 0, -0.5, 0][i];
        let ku = Math.abs(from.du - anchorU) > 1e-6 ? (to.du - anchorU) / (from.du - anchorU) : 1, kv = Math.abs(from.dv - anchorV) > 1e-6 ? (to.dv - anchorV) / (from.dv - anchorV) : 1;
        if (kind === 'edge') { if (i % 2 === 0) ku = lock ? Math.abs(kv) : 1; else kv = lock ? Math.abs(ku) : 1; }
        else if (lock) ku = kv = (ku + kv) / 2;
        s.sx = s0.sx * ku; s.sy = s0.sy * kv;
        // the anchor stays put: the centre moves by what the anchor would have
        const shift = (u: number, v: number, sx: number, sy: number) => { const a = s0.rot * Math.PI / 180, px = u * sx * g.A + s0.skew * v * sy * g.A, py = v * sy; return { x: (px * Math.cos(a) - py * Math.sin(a)) / g.A, y: px * Math.sin(a) + py * Math.cos(a) }; };
        const a0 = shift(anchorU, anchorV, s0.sx, s0.sy), a1 = shift(anchorU, anchorV, s.sx, s.sy);
        s.x = s0.x + a0.x - a1.x; s.y = s0.y + a0.y - a1.y;
      } else if (kind === 'skew') {
        const d = toPic(g, dx, dy, s0);
        s.skew = s0.skew + (i === 0 ? -2 : 2) * d.rx / ((s0.sy || 1e-6) * g.A);
      } else if (kind === 'persp') {
        const d = toPic(g, dx, dy, s0); s.corners[i * 2] = s0.corners[i * 2] + d.du; s.corners[i * 2 + 1] = s0.corners[i * 2 + 1] + d.dv;
      } else if (kind === 'warp') {
        const d = toPic(g, dx, dy, s0); s.warp = (s0.warp ?? new Array(32).fill(0)).slice(); s.warp[i * 2] += d.du; s.warp[i * 2 + 1] += d.dv;
      } else if (kind === 'crop') {
        const d = toPic(g, dx, dy, s0), cr = s.crop, c0 = s0.crop, gap = 0.02;
        const L = () => { cr.l = clamp(c0.l + d.du, 0, 1 - cr.r - gap); }, R = () => { cr.r = clamp(c0.r - d.du, 0, 1 - cr.l - gap); };
        const T = () => { cr.t = clamp(c0.t + d.dv, 0, 1 - cr.b - gap); }, B = () => { cr.b = clamp(c0.b - d.dv, 0, 1 - cr.t - gap); };
        [[L, T], [R, T], [R, B], [L, B], [T], [R], [B], [L]][i].forEach((f) => f());
      }
      setShape(c, s);
      void pv.show(proj, head, false).then(drawOverlay);
    };
    const up = () => { overlay.removeEventListener('pointermove', mv); overlay.removeEventListener('pointerup', up); changed(); };
    overlay.addEventListener('pointermove', mv); overlay.addEventListener('pointerup', up);
  });
  new ResizeObserver(() => drawOverlay()).observe(monitor);

  // ---------- keys (only while the EDIT tab is showing and you're not typing) ----------
  window.addEventListener('keydown', (e) => {
    if (root.hidden || (e.target as HTMLElement).closest?.('input, select, textarea')) return;
    const k = e.key, ctrl = e.ctrlKey || e.metaKey;
    if (k === ' ') play();
    else if (k === 'ArrowLeft' || k === 'ArrowRight') seek(cur() + (k === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? FPS : 1));
    else if (k === 'Home') seek(0);
    else if (k === 'End') seek(view === 'src' ? Infinity : projectLength(proj));
    else if (ctrl && (k === 'z' || k === 'Z')) doUndo(!e.shiftKey);
    else if (ctrl && (k === 'y' || k === 'Y')) doUndo(false);
    else if (ctrl && (k === 'Delete' || k === 'Backspace')) removeColumn();
    else if (ctrl) return;
    else if (k === 's' || k === 'S') cut(e.shiftKey);
    else if ((k === 'Delete' || k === 'Backspace') && selSub && subById(selSub)) edit(() => { proj.subs!.items = proj.subs!.items.filter((i) => i.id !== selSub); selSub = null; });
    else if (k === 'Delete' || k === 'Backspace') { if (selJoin) edit(() => { delete clipById(selJoin)!.join; }); else remove(e.shiftKey); }
    else if (k === 'g' || k === 'G') closeGap(e.shiftKey);
    else if (k === 't' || k === 'T') mixAtHead();
    else if (k === 'k' || k === 'K') { const c = one(); if (c && !isAudioTrack(proj, c.track)) edit(() => addKey(c)); }
    else if (k === 'v' || k === 'V') { tool = 'select'; drawBar(); drawTimeline(); }
    else if (k === 'b' || k === 'B') { tool = 'blade'; drawBar(); drawTimeline(); }
    else if (k === 'n' || k === 'N') { snapOn = !snapOn; drawBar(); }
    else if (k === 'q' || k === 'Q') setView(view === 'src' ? 'prog' : 'src');
    else if ((k === 'i' || k === 'I') && view === 'src') markSrc('in');
    else if ((k === 'o' || k === 'O') && view === 'src') markSrc('out');
    else if (k === ',') placeSource('insert');
    else if (k === '.') placeSource('overwrite');
    else if (k === 'i' || k === 'I') markIn();
    else if (k === 'o' || k === 'O') markOut();
    else if ((k === 'l' || k === 'L') && view === 'prog') setLookView(!lookView);
    else if (k === 'Escape') { sel = new Set(); selJoin = null; selSub = null; picking = false; refreshSide(); drawTimeline(); drawOverlay(); }
    else if (k === '+' || k === '=') zoom(1.5);
    else if (k === '-') zoom(1 / 1.5);
    else return;
    e.preventDefault();
  });
  window.addEventListener('resize', () => { if (!root.hidden) { drawTimeline(); drawOverlay(); } });

  // ---------- start: the edit kept from last time ----------
  void loadProject().then((p) => { if (p) proj = p; refreshSide(); drawTimeline(); void showFrame(); });
  drawBar(); refreshSide(); drawTimeline();

  return {
    refresh() { drawTimeline(); refreshSide(); void showFrame(); },
    /** for test scripts */
    test: {
      get project() { return proj; }, set project(p: Project) { proj = readProject(p); changed(); },
      seek, setLookView, cut, remove, removeColumn, closeGap, get head() { return head; }, envelope,
      select(ids: string[]) { sel = new Set(ids); refreshSide(); drawTimeline(); drawOverlay(); },
      set track(t: string) { curTrack = t; },
      add: (m: Media, track?: TrackId, at?: number) => { proj.media.push(m); const c = putClip(m, track ?? defaultTrack(proj, m.kind), at ?? null); changed(); return c; },
      openSource: (id: string) => { const m = media(id); if (m) openSource(m); }, setView, markSrc, placeSource, get srcHead() { return srcHead; },
      showFrame, get canvas() { return glCanvas; }, get preview() { return pv; }, play, stop,
      get lookOn() { return ui.lookOn; }, set lookOn(v: boolean) { ui.lookOn = v; void showFrame(); },
      exportPlain: (file: string, onP?: (x: unknown) => void) => exportPlain(proj, () => host.settings(), { file, w: proj.canvas.w, h: proj.canvas.h, fps: proj.canvas.fps, sound: true, soundLook: null }, host.encoders(), onP ?? (() => {}), () => false),
      exportMp3: (file: string) => exportMp3(proj, file, null),
      exportLook: (file: string) => exportEdit(proj, host.settings(), host.spec, { kind: 'video', file, container: 'mp4', size: ui.size, motion: ui.motion, sound: false }, host.encoders(), host.useGpu(), () => {}, () => false),
    },
  };
}
export type { MediaKind };
