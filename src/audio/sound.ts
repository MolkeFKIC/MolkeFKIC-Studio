// SOUND tab, SESSION side (MolkeFKIC, 4 Dec 2026): edit and layer sound for videos and the game. Tracks of clips with
// their waveforms; drag a clip to move it, its edges to trim it, its top corners to fade it, overlap two clips on a
// track for an automatic crossfade, click the white line for a volume point. Record a voice-over, clean it up, put a
// period chain (the TV SOUND chain or the radio chain, unchanged) on one track or the whole mix, flip CLEAN / THROUGH
// while it plays, and export with, without or both, as MP3 or WAV, at YouTube or game loudness. Undo and History use
// the shared src/ui/history.ts. The mixing runs in music/worker.ts. Everything here is an app comfort: the chains'
// own output never changes (npm run test:audio-golden / test:music-golden).
import { libraryItems, LibItem, ERAS, Era } from './music/library';
import type { Song } from './music/song';
import { newClip, newSession, ClipSpec, Session, ChainRef, TrackSpec } from './music/session';
import { RADIO_PRESETS, RadioLook, PLAYOUT_NAMES, LISTENER_NAMES } from './radio';
import { PRESETS, cleanLook, AudioLook } from './look';
import { LOOK_STORE } from './index';
import { readWav, writeWav, Clip } from './wav';
import { EQ_NAMES, ROOM_NAMES, EqName, RoomName, LoudTarget, LOUD_TARGETS, toLoudness, loudness } from './soundfx';
import type { ToMusic, FromMusic } from './music/worker';
import MusicWorker from './music/worker?worker&inline';
import { registerOpener, noteRecent } from '../files';
import { saveOut, exportPath } from '../desktop/save';
import { bridge } from '../desktop/bridge';
import { addToEdit } from '../edit/inbox';
import { History, historyList } from '../ui/history';
import { onSound, openInMusic } from './inbox';
import { el, slider, choice, btn, chips, css, stamp, safeName, b64, unb64, hash, peaksOf, Peaks } from './kit';
import { tabStatus } from '../log';

const STORE = 'fkic.sound.ui';
const SR = 48000, LANE = 92, RUL = 24;
const OPEN_TYPES = '.wav,.mp3,.m4a,.aac,.flac,.ogg,.oga,.opus,.aif,.aiff,.mp4,.mov,.m4v,.mkv,.webm,.avi,.wma,.wmv';
const isSound = (n: string) => /\.(wav|mp3|m4a|aac|flac|ogg|oga|opus|aif|aiff|mp4|mov|m4v|mkv|webm|avi|wma|wmv|mts|m2ts|mpg|mpeg)$/i.test(n);
const TRACK_COLOURS = ['#00ff11', '#6ec6ff', '#ffd400', '#ef62ce', '#ff8a3a', '#9ef0ff', '#c9a0ff', '#ffffff'];

interface SrcInfo { key: string; name: string; seconds: number; peaks: Peaks; song?: Song; wav?: Uint8Array; path?: string; item?: string }
type Snap = { label: string; s: string };

export function startSound(side: HTMLElement, con: HTMLElement, switcher: () => HTMLElement, openLab: () => void) {
  // ---------- state ----------
  const items = libraryItems();
  let ui = { era: 'all' as Era | 'all', group: '', item: items[0].id, search: '', magnet: true, bits: 16 as 16 | 24,
    out: 'with' as 'with' | 'without' | 'both', fmt: 'mp3' as 'mp3' | 'wav', loud: 'youtube' as LoudTarget };
  try { ui = { ...ui, ...JSON.parse(localStorage.getItem(STORE) || '{}') }; } catch { /* */ }
  const save = () => { try { localStorage.setItem(STORE, JSON.stringify(ui)); } catch { /* */ } };
  const fresh = (): Session => ({ ...newSession(), chain: null,
    tracks: ['VOICE', 'ATMOS', 'SFX', 'MUSIC', 'TRACK 5', 'TRACK 6'].map((name) => ({ name, gainDb: 0, pan: 0, mute: false, solo: false, chain: null })) });
  let session: Session = fresh();
  const srcs = new Map<string, SrcInfo>();
  let sel: string | null = null, selTrack = 0, playhead = 0, uid = 1, takes = 0;
  let dry: Float64Array[] | null = null, wet: Float64Array[] | null = null, lufs: [number, number | null] = [-Infinity, null];
  let preview: Float64Array[] | null = null, arranged: Song | null = null;
  let job = 0, mixTimer = 0;
  const pending = new Map<number, (m: FromMusic) => void>();
  const worker = new MusicWorker();
  worker.onmessage = (e: MessageEvent<FromMusic>) => {
    const m = e.data;
    if (m.t === 'progress') { status(`RENDERING… ${Math.round(m.k * 100)}%`); return; }
    pending.get(m.job)?.(m); pending.delete(m.job);
  };
  const ask = (msg: ToMusic & { job: number }) => new Promise<FromMusic>((res) => { pending.set(msg.job, res); worker.postMessage(msg); });

  // ---------- undo / History (src/ui/history.ts) ----------
  const hist = new History<Snap>({
    take: (label) => ({ label, s: JSON.stringify({ session, sel, selTrack }) }),
    put: (h) => { const j = JSON.parse(h.s); session = j.session; sel = j.sel; selTrack = Math.min(j.selTrack, session.tracks.length - 1); remix(); buildHeads(); buildConsole(); },
    depth: () => 200, say: (m) => status(m),
  });
  const histUI: { list: HTMLElement; foot: HTMLElement; fill: () => void } = historyList(hist, { changed: (): void => histUI.fill() });
  const step = (label: string) => { hist.push(label); histUI.fill(); };
  const stepOnce = (label: string) => { hist.once(label); histUI.fill(); };

  // ---------- the monitor side ----------
  const heads = el('div', { class: 'snd-heads' });
  const tl = el('canvas', { 'aria-label': 'Session: tracks of clips. Drag a clip to move it, its edges to trim, its top corners to fade. Click the white line to add a volume point. Click empty space to move the playhead.' }) as HTMLCanvasElement;
  const tlWrap = el('div', { class: 'snd-canvas' }, tl);
  const scroller = el('input', { type: 'range', class: 'snd-scroll', min: 0, max: 1000, step: 1, value: 0, title: 'Scroll along the session (or use the mouse wheel)' }) as HTMLInputElement;
  const meter = el('canvas', { class: 'snd-meter', 'aria-label': 'Loudness of the mix (LUFS, for YouTube) and the British-style PPM while playing' }) as HTMLCanvasElement;
  const statusEl = el('div', { class: 'panel-display' }, 'IMPORT A SOUND, RECORD A VOICE-OVER OR ADD A LIBRARY SOUND');
  const clock = el('div', { class: 'panel-display snd-clock' }, '00:00.00');
  const playBtn = btn('▶ Play', 'red', 'Play or stop the session (Space)', () => (playing ? stop() : play('mix')));
  const stopBtn = btn('■', '', 'Stop and go back to where you started (Home goes to the start)', () => { const back = playing; stop(); if (back) playhead = playFrom; drawTimeline(); });
  const recBtn = btn('● Record voice', 'rec', 'Record from your microphone onto the selected track at the playhead. The session plays while you record (use headphones). Press again to stop.', () => void record());
  const undoBtn = btn('↶ Undo', '', 'Undo (Ctrl+Z)', () => { if (hist.back()) histUI.fill(); });
  const redoBtn = btn('↷ Redo', '', 'Redo (Ctrl+Y)', () => { if (hist.forward()) histUI.fill(); });
  const zoom = el('input', { type: 'range', min: 0, max: 100, step: 1, value: 40, title: 'Zoom (Ctrl + mouse wheel over the session)' }) as HTMLInputElement;
  const cleanBtn = btn('CLEAN', '', 'Hear the mix with no period sound (B). Switches without stopping.', () => hear(false));
  const thruBtn = btn('THROUGH THE CHAIN', 'on', 'Hear it through the period sound you chose (A). Switches without stopping.', () => hear(true));
  side.append(
    el('div', { class: 'snd-tl' }, heads, tlWrap), scroller,
    el('div', { class: 'keys snd-transport' }, playBtn, stopBtn, recBtn, undoBtn, redoBtn,
      el('span', { class: 'snd-zoom' }, 'Zoom', el('button', { class: 'nudge', title: 'Zoom out', onclick: () => setZoom(+zoom.value - 8) }, '−'), zoom, el('button', { class: 'nudge', title: 'Zoom in', onclick: () => setZoom(+zoom.value + 8) }, '+')),
      el('span', { class: 'snd-gap' }), el('b', {}, 'HEAR:'), cleanBtn, thruBtn, clock),
    meter, statusEl,
    el('div', { class: 'hint' }, 'Drag a clip to move it (up or down changes track). Drag its ends to trim. Drag the little squares at its top corners to fade. Overlap two clips on one track and they crossfade by themselves. Click the white line for a volume point, drag it, double-click to remove it. Space plays, S splits at the playhead, Delete removes, Ctrl+Z undoes, Ctrl + wheel zooms.'));
  function status(t: string, warn = false) { tabStatus(statusEl, 'SOUND', t, warn); }

  // ---------- view: zoom and scroll ----------
  let t0 = 0;
  const pps = () => 2 * Math.pow(1.085, +zoom.value);          // pixels per second (2 to about 7,000)
  const viewW = () => Math.max(100, tlWrap.clientWidth || 900);
  const span = () => Math.max(30, playhead + 5, ...session.clips.map((c) => c.start + clipSpan(c) + 5));
  const xOf = (t: number) => (t - t0) * pps(), tOf = (x: number) => t0 + x / pps();
  function setZoom(v: number, aroundX = viewW() / 2) {
    const t = tOf(aroundX); zoom.value = String(Math.max(0, Math.min(100, v))); t0 = Math.max(0, t - aroundX / pps()); syncScroll(); drawTimeline();
  }
  function syncScroll() { const max = Math.max(0, span() - viewW() / pps()); t0 = Math.min(t0, max); scroller.max = String(Math.max(1, Math.round(max * 100))); scroller.value = String(Math.round(t0 * 100)); scroller.disabled = max <= 0; }
  scroller.oninput = () => { t0 = +scroller.value / 100; drawTimeline(); };
  zoom.oninput = () => setZoom(+zoom.value);
  tl.addEventListener('wheel', (e) => {
    e.preventDefault();
    if (e.ctrlKey || e.metaKey) { const r = tl.getBoundingClientRect(); setZoom(+zoom.value + (e.deltaY < 0 ? 4 : -4), e.clientX - r.left); }
    else { t0 = Math.max(0, t0 + (e.deltaY + e.deltaX) / pps()); syncScroll(); drawTimeline(); }
  }, { passive: false });
  new ResizeObserver(() => drawTimeline()).observe(tlWrap);

  // ---------- sources ----------
  function addSource(name: string, channels: Float64Array[], rate: number, extra: Partial<SrcInfo> = {}): SrcInfo {
    const key = extra.key ?? `src-${uid++}-${hash(name + channels[0].length)}`;
    worker.postMessage({ t: 'source', key, name, rate, channels } satisfies ToMusic);
    const info: SrcInfo = { key, name, seconds: channels[0].length / rate, peaks: peaksOf(channels, rate), ...extra };
    srcs.set(key, info);
    return info;
  }
  function addClip(info: SrcInfo, track: number, at: number, label = `Added ${info.name}`) {
    step(label);
    const c = newClip(`c${uid++}`, info.key, track, Math.max(0, at), info.seconds);
    session.clips.push(c); sel = c.id; selTrack = track; crossfades(); remix(); buildHeads(); buildConsole();
    status(`ADDED · ${info.name} on ${session.tracks[track].name} at ${fmt(c.start)}`);
    return c;
  }
  /** Any sound file: WAV directly; anything else through FFmpeg in the desktop app, or the browser's own decoder. */
  async function decodeFile(f: File | string): Promise<{ name: string; channels: Float64Array[]; rate: number; wav?: Uint8Array; path?: string }> {
    const name = typeof f === 'string' ? f.split(/[\\/]/).pop()! : f.name;
    const path = typeof f === 'string' ? f : bridge?.pathOf(f) || undefined;
    if (/\.wav$/i.test(name)) {
      const bytes = typeof f === 'string' ? await bridge!.readFile(f) : new Uint8Array(await f.arrayBuffer());
      const c = readWav(bytes); return { name, channels: c.channels, rate: c.rate, wav: path ? undefined : bytes, path };
    }
    if (path && bridge?.decodeAudio) { const c = readWav(await bridge.decodeAudio(path)); return { name, channels: c.channels, rate: c.rate, path }; }
    if (typeof f === 'string') throw new Error('this file type needs the desktop app');
    const ac = new OfflineAudioContext(2, 1, SR);
    const b = await ac.decodeAudioData(await f.arrayBuffer());
    const channels = Array.from({ length: b.numberOfChannels }, (_, i) => Float64Array.from(b.getChannelData(i)));
    return { name, channels, rate: b.sampleRate, wav: writeWav({ rate: b.sampleRate, channels }, 24, 1) };
  }
  async function importFiles(list: (File | string)[], track?: number, at?: number) {
    let t = at ?? playhead, tr = track;
    for (const f of list) {
      const name = typeof f === 'string' ? f : f.name;
      try {
        status(`OPENING ${name.toUpperCase()}…`);
        const d = await decodeFile(f);
        const info = addSource(d.name, d.channels, d.rate, { wav: d.wav, path: d.path });
        if (tr === undefined) { const busy = new Set(session.clips.filter((x) => x.start <= t + 0.01 && x.start + clipSpan(x) > t).map((x) => x.track)); tr = busy.has(selTrack) ? (session.tracks.findIndex((_, i) => !busy.has(i)) + 1 || selTrack + 1) - 1 : selTrack; }
        addClip(info, tr, t, `Imported ${d.name}`);
        t += info.seconds; noteRecent(f, 'other').catch(() => {});
      } catch (e) { status(`COULD NOT OPEN ${name} · ${(e as Error).message}`, true); }
    }
  }
  const fileIn = el('input', { type: 'file', accept: OPEN_TYPES, multiple: true, hidden: true, onchange: async () => { const fs = Array.from(fileIn.files ?? []); fileIn.value = ''; await importFiles(fs); } }) as HTMLInputElement;
  async function pickImport() {
    if (bridge) { const p = await bridge.pickOpen({ title: 'Import a sound or a video\'s sound', filters: [{ name: 'Sound and video', extensions: OPEN_TYPES.replace(/\./g, '').split(',') }] }); if (p) await importFiles([p]); }
    else fileIn.click();
  }
  registerOpener({ mode: 'audio', label: 'SOUND (add to the session)', accepts: (k) => k === 'other' || k === 'video', open: (p) => (isSound(p) ? importFiles([p]) : status('SOUND opens sound files and the sound of videos.', true)) });

  // ---------- the library (857 newly composed period sounds) ----------
  const item = () => items.find((i) => i.id === ui.item) ?? items[0];
  async function renderItem(it: LibItem, song: Song): Promise<SrcInfo> {
    const key = `lib-${it.id}-${hash(JSON.stringify(song))}`;
    const have = srcs.get(key);
    status(`RENDERING ${it.name.toUpperCase()}…`);
    const r = await ask({ t: 'song', job: ++job, key, name: it.name, song });
    if (r.t !== 'song') throw new Error(r.t === 'error' ? r.error : 'render failed');
    preview = r.channels;
    const info = have ?? { key, name: it.name, seconds: r.seconds, peaks: peaksOf(r.channels, SR), song, item: it.id };
    srcs.set(key, info);
    status(`READY · ${it.name} · ${r.seconds.toFixed(2)} s`);
    return info;
  }
  async function previewItem() { try { const it = item(); await renderItem(it, arranged ?? it.song()); play('preview'); } catch (e) { status(`ENGINE ERROR · ${(e as Error).message}`, true); } }
  /** Library items and tunes go on the track called MUSIC (or the picked track when there is none). */
  const musicTrack = () => { const i = session.tracks.findIndex((t) => t.name === 'MUSIC'); return i >= 0 ? i : selTrack; };
  async function addItem() { try { const it = item(); const info = await renderItem(it, arranged ?? it.song()); addClip(info, musicTrack(), playhead); } catch (e) { status(`ENGINE ERROR · ${(e as Error).message}`, true); } }
  async function exportItem() {
    try {
      const it = item(); await renderItem(it, arranged ?? it.song()); if (!preview) return;
      const where = await saveOut(new Blob([writeWav({ rate: SR, channels: preview }, ui.bits, 1)], { type: 'audio/wav' }), `${safeName(it.name)}.wav`, { name: 'WAV sound', extensions: ['wav'] });
      if (where) status(`SAVED · ${where}`);
    } catch (e) { status(`ENGINE ERROR · ${(e as Error).message}`, true); }
  }

  // ---------- from the MUSIC tab ----------
  onSound(async (m) => {
    const info = addSource(m.name, m.channels, m.rate, { wav: writeWav({ rate: m.rate, channels: m.channels }, 24, 1) });
    const mt = musicTrack();
    addClip(info, mt, playhead, `From MUSIC: ${m.name}`);
    return `${m.name} is on the ${session.tracks[mt].name} track in SOUND.`;
  });

  // ---------- mixing (debounced, in the worker) ----------
  const anyChain = () => !!(session.chain || session.radio || session.tracks.some((t) => t.chain));
  function remix() {
    clearTimeout(mixTimer); drawTimeline();
    mixTimer = window.setTimeout(async () => {
      if (!session.clips.length) { dry = wet = null; lufs = [-Infinity, null]; dryBuf = wetBuf = null; drawMeter(); return; }
      status('MIXING…');
      const r = await ask({ t: 'mix', job: ++job, session: JSON.parse(JSON.stringify(session)) });
      if (r.t === 'error') return status(`ENGINE ERROR · ${r.error}`, true);
      if (r.t !== 'mix' || r.job !== job) return;
      dry = r.dry; wet = r.after; lufs = r.lufs; dryBuf = wetBuf = null; drawMeter();
      status(`MIX READY · ${fmt(dry[0].length / SR)} · ${anyChain() ? 'period sound on' : 'clean (no period sound chosen)'} · mixed in ${(r.ms / 1000).toFixed(1)} s`);
      if (playing && mode === 'mix') { const p = now(); stop(); play('mix', p); }
    }, 250);
  }

  // ---------- clips ----------
  const clip = () => session.clips.find((c) => c.id === sel) ?? null;
  const clipSpan = (c: ClipSpec) => c.length * (1 + c.loops);
  const srcPerOut = (c: ClipSpec) => c.speed / c.stretch;
  /** Overlapping clips on a track crossfade: the later one fades in and the earlier one fades out over the overlap
   *  (equal power). Fades set this way go back to a click-free 5 ms when the clips no longer overlap. */
  function crossfades() {
    for (const c of session.clips) { c.fadeIn = c.autoIn ? 0.005 : c.fadeIn; c.fadeOut = c.autoOut ? 0.005 : c.fadeOut; c.autoIn = c.autoOut = undefined; }
    for (let tr = 0; tr < session.tracks.length; tr++) {
      const cs = session.clips.filter((c) => c.track === tr).sort((a, b) => a.start - b.start);
      for (let i = 1; i < cs.length; i++) for (let j = 0; j < i; j++) {
        const a = cs[j], b = cs[i], aEnd = a.start + clipSpan(a), bEnd = b.start + clipSpan(b), o = aEnd - b.start;
        if (o > 0.01 && bEnd > aEnd && b.start > a.start) {
          if (!(b.fadeIn > 0.006 && !b.autoIn) || b.autoIn) { b.fadeIn = Math.max(b.autoIn ? b.fadeIn : 0, o); b.autoIn = true; b.fadeShape = 'equal-power'; }
          if (!(a.fadeOut > 0.006 && !a.autoOut) || a.autoOut) { a.fadeOut = Math.max(a.autoOut ? a.fadeOut : 0, o); a.autoOut = true; a.fadeShape = 'equal-power'; }
        }
      }
    }
  }
  function splitAt() {
    const c = clip(); if (!c) return status('Select a clip first.', true);
    const cut = playhead - c.start;
    if (c.loops || cut <= 0.01 || cut >= clipSpan(c) - 0.01) return status('Put the playhead inside the selected clip (without loops) to split it.', true);
    step(`Split ${name(c)}`);
    const b: ClipSpec = { ...c, id: `c${uid++}`, start: playhead, inPoint: c.inPoint + cut * srcPerOut(c), length: c.length - cut, autoIn: undefined, fadeIn: 0.005,
      env: c.env?.filter((p) => p[0] >= cut).map((p) => [p[0] - cut, p[1]] as [number, number]) };
    c.length = cut; c.fadeOut = 0.005; c.autoOut = undefined; if (c.env) c.env = c.env.filter((p) => p[0] <= cut);
    session.clips.push(b); sel = b.id; remix(); buildConsole();
  }
  function removeClip() { const c = clip(); if (!c) return; step(`Deleted ${name(c)}`); session.clips = session.clips.filter((x) => x.id !== sel); sel = null; crossfades(); remix(); buildConsole(); }
  function duplicate() { const c = clip(); if (!c) return; step(`Duplicated ${name(c)}`); const d = { ...c, id: `c${uid++}`, start: c.start + clipSpan(c), env: c.env?.map((p) => [...p] as [number, number]), fx: c.fx ? { ...c.fx } : undefined }; session.clips.push(d); sel = d.id; crossfades(); remix(); buildConsole(); }
  const name = (c: ClipSpec) => srcs.get(c.source)?.name ?? 'clip';
  const fmt = (t: number) => { const m = Math.floor(t / 60), s = t - m * 60; return `${String(m).padStart(2, '0')}:${s.toFixed(2).padStart(5, '0')}`; };

  // ---------- track headers ----------
  function buildHeads() {
    heads.replaceChildren(el('div', { class: 'snd-ruler-gap' }), ...session.tracks.map((t, i) => {
      const nm = el('input', { type: 'text', value: t.name, title: 'Track name' }) as HTMLInputElement;
      nm.onchange = () => { step('Renamed a track'); t.name = nm.value.slice(0, 24) || `TRACK ${i + 1}`; buildConsole(); drawTimeline(); };
      const lv = el('input', { type: 'range', min: -40, max: 12, step: 0.5, value: t.gainDb, title: `${t.name} level (dB). Double-click for 0 dB.` }) as HTMLInputElement;
      lv.oninput = () => { stepOnce(`${t.name} level`); t.gainDb = +lv.value; remix(); };
      lv.ondblclick = () => { t.gainDb = 0; lv.value = '0'; remix(); };
      const tog = (lbl: string, on: () => boolean, flip: () => void, help: string) => { const b = btn(lbl, on() ? 'on' : '', help, () => { step(help); flip(); b.classList.toggle('on', on()); remix(); drawTimeline(); }); return b; };
      return el('div', { class: 'snd-head' + (i === selTrack ? ' sel' : ''), style: `--trk:${TRACK_COLOURS[i % TRACK_COLOURS.length]}`, onmousedown: () => { if (selTrack !== i) { selTrack = i; buildHeads(); buildConsole(); drawTimeline(); } } },
        nm,
        el('div', { class: 'snd-head-keys' },
          tog('M', () => t.mute, () => { t.mute = !t.mute; }, `Mute ${t.name}`),
          tog('S', () => t.solo, () => { t.solo = !t.solo; }, `Solo ${t.name}: only soloed tracks play`),
          el('span', { class: 'snd-tag', title: t.chain ? `This track goes through: ${chainName(t.chain)}` : 'No period sound on this track' }, t.chain ? (t.chain.kind === 'tv' ? 'TV' : 'RADIO') : '')),
        lv);
    }), el('button', { class: 'key', title: 'Add another track (up to 16)', onclick: () => { if (session.tracks.length >= 16) return; step('Added a track'); session.tracks.push({ name: `TRACK ${session.tracks.length + 1}`, gainDb: 0, pan: 0, mute: false, solo: false, chain: null }); buildHeads(); drawTimeline(); } }, '+ Track'));
  }

  // ---------- drawing the session ----------
  const peakCanvasH = () => RUL + session.tracks.length * LANE;
  function drawTimeline() {
    const dpr = window.devicePixelRatio || 1, W = viewW(), H = peakCanvasH();
    if (tl.width !== Math.round(W * dpr) || tl.height !== Math.round(H * dpr)) { tl.width = Math.round(W * dpr); tl.height = Math.round(H * dpr); tl.style.height = `${H}px`; }
    const g = tl.getContext('2d')!; g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const bg = css('--lcd-bg'), fg = css('--lcd-text'), acc = css('--accent'), P = pps();
    g.fillStyle = bg; g.fillRect(0, 0, W, H);
    // lanes
    session.tracks.forEach((_t, i) => { if (i === selTrack) { g.fillStyle = fg; g.globalAlpha = 0.07; g.fillRect(0, RUL + i * LANE, W, LANE); } g.globalAlpha = 0.25; g.fillStyle = fg; g.fillRect(0, RUL + (i + 1) * LANE - 1, W, 1); g.globalAlpha = 1; });
    // ruler
    const stepS = [0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600].find((s) => s * P >= 80) ?? 600;
    g.font = '12px monospace'; g.fillStyle = fg;
    for (let t = Math.floor(t0 / stepS) * stepS; xOf(t) < W; t += stepS) {
      const x = Math.round(xOf(t)); if (x < 0) continue;
      g.globalAlpha = 0.18; g.fillRect(x, RUL, 1, H - RUL); g.globalAlpha = 0.9; g.fillRect(x, RUL - 7, 1, 7);
      g.fillText(stepS < 1 ? `${fmt(t)}` : fmt(t).replace(/\.00$/, ''), x + 3, 12);
    }
    g.globalAlpha = 1;
    // clips
    for (const c of session.clips) drawClip(g, c, c.id === sel);
    // recording in progress
    if (rec) { const x = xOf(rec.at), w = Math.max(2, (rec.ctx.currentTime - rec.started) * P); g.fillStyle = '#ff3030'; g.globalAlpha = 0.6; g.fillRect(x, RUL + rec.track * LANE + 3, w, LANE - 6); g.globalAlpha = 1; }
    // playhead
    const ph = playing && mode === 'mix' ? now() : rec ? rec.at + (rec.ctx.currentTime - rec.started) : playhead;
    g.fillStyle = acc; g.fillRect(Math.round(xOf(ph)), 0, 2, H);
    clock.textContent = fmt(ph);
  }
  const dbToY = (db: number, y: number, h: number) => y + 6 + (6 - Math.max(-40, Math.min(6, db))) / 46 * (h - 12);
  const yToDb = (py: number, y: number, h: number) => Math.max(-40, Math.min(6, 6 - (py - y - 6) / (h - 12) * 46));
  function gainAt(c: ClipSpec, u: number): number {
    const sp = clipSpan(c); let g = 1;
    const shape = (v: number) => (c.fadeShape === 'linear' ? v : c.fadeShape === 'log' ? v * v : Math.sin(v * Math.PI / 2));
    if (c.fadeIn > 0 && u < c.fadeIn) g *= shape(Math.max(0, u / c.fadeIn));
    if (c.fadeOut > 0 && sp - u < c.fadeOut) g *= shape(Math.max(0, (sp - u) / c.fadeOut));
    if (c.env?.length) g *= 10 ** (envDb(c, u) / 20);
    return g * 10 ** (c.gainDb / 20);
  }
  function envDb(c: ClipSpec, u: number): number {
    const p = c.env!; if (!p.length) return 0;
    if (u <= p[0][0]) return p[0][1];
    for (let k = 0; k < p.length - 1; k++) if (u <= p[k + 1][0]) return p[k][1] + (p[k + 1][1] - p[k][1]) * (u - p[k][0]) / Math.max(1e-9, p[k + 1][0] - p[k][0]);
    return p[p.length - 1][1];
  }
  function drawClip(g: CanvasRenderingContext2D, c: ClipSpec, picked: boolean) {
    const P = pps(), x = xOf(c.start), w = Math.max(3, clipSpan(c) * P), y = RUL + c.track * LANE + 3, h = LANE - 6, W = viewW();
    if (x > W || x + w < 0) return;
    const col = TRACK_COLOURS[c.track % TRACK_COLOURS.length], info = srcs.get(c.source), off = c.mute || session.tracks[c.track]?.mute;
    g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip();
    g.globalAlpha = off ? 0.15 : 0.22; g.fillStyle = col; g.fillRect(x, y, w, h);
    // waveform: the source's overview, read through the clip's trim, speed and loops, shaped by its fades and volume line
    if (info) {
      const pk = info.peaks, mid = y + h / 2, spo = srcPerOut(c), from = Math.max(0, Math.floor(-x)), to = Math.min(Math.ceil(w), Math.ceil(W - x));
      g.globalAlpha = off ? 0.35 : 0.95; g.fillStyle = col;
      for (let px = from; px < to; px++) {
        const u = px / P, v = u % c.length, u1 = (px + 1) / P - u;
        const s = c.inPoint + (c.reverse ? c.length - v : v) * spo, bi = Math.floor(s * pk.rate / pk.per), bj = Math.max(bi + 1, Math.floor((s + u1 * spo) * pk.rate / pk.per));
        let lo = 0, hi = 0; for (let b = Math.max(0, bi); b < Math.min(pk.lo.length, bj); b++) { if (pk.lo[b] < lo) lo = pk.lo[b]; if (pk.hi[b] > hi) hi = pk.hi[b]; }
        const k = gainAt(c, u) * (h / 2 - 3);
        g.fillRect(x + px, mid - Math.min(1, hi) * k, 1, Math.max(1, (Math.min(1, hi) - Math.max(-1, lo)) * k));
      }
      for (let k = 1; k <= c.loops; k++) { g.globalAlpha = 0.6; g.fillStyle = '#fff'; g.fillRect(x + c.length * k * P, y, 1, h); }
    }
    // fades (white lines from the corners) and their handles
    g.globalAlpha = 1; g.strokeStyle = '#fff'; g.lineWidth = 1.5;
    const fi = c.fadeIn * P, fo = c.fadeOut * P;
    g.beginPath(); g.moveTo(x, y + h); g.lineTo(x + fi, y + 2); g.lineTo(x + w - fo, y + 2); g.lineTo(x + w, y + h); g.stroke();
    // volume line
    const lineY = (u: number) => dbToY(c.env?.length ? envDb(c, u) : 0, y, h);
    g.strokeStyle = '#ffffff'; g.globalAlpha = c.env?.length ? 0.95 : 0.35; g.setLineDash(c.env?.length ? [] : [4, 4]); g.beginPath();
    g.moveTo(x, lineY(0));
    if (c.env?.length) for (const p of c.env) g.lineTo(x + p[0] * P, dbToY(p[1], y, h));
    g.lineTo(x + w, lineY(clipSpan(c))); g.stroke(); g.setLineDash([]); g.globalAlpha = 1;
    if (c.env) { g.fillStyle = '#fff'; for (const p of c.env) g.fillRect(x + p[0] * P - 3, dbToY(p[1], y, h) - 3, 7, 7); }
    // label
    g.fillStyle = 'rgba(0,0,0,.55)'; const label = `${info?.name ?? '?'}${c.reverse ? ' (reversed)' : ''}${c.fx?.clean ? ' · clean-up' : ''}${c.fx?.eq && c.fx.eq !== 'none' ? ' · EQ' : ''}${c.fx?.room && c.fx.room !== 'none' ? ' · room' : ''}`;
    g.font = 'bold 11px sans-serif'; const lw = g.measureText(label).width + 8; g.fillRect(x + Math.max(0, Math.min(w - lw, -x)) + 1, y + h - 16, lw, 15);
    g.fillStyle = '#fff'; g.fillText(label, x + Math.max(0, Math.min(w - lw, -x)) + 5, y + h - 5);
    g.restore();
    // handles (outside the clip mask so they're easy to see)
    g.fillStyle = '#fff'; g.strokeStyle = '#000';
    for (const hx of [x + fi, x + w - fo]) { g.fillRect(hx - 5, y - 1, 10, 10); g.strokeRect(hx - 5, y - 1, 10, 10); }
    // crossfade X where it overlaps a later clip on this track
    if (c.autoOut) { g.strokeStyle = '#fff'; g.lineWidth = 2; g.beginPath(); g.moveTo(x + w - fo, y + 2); g.lineTo(x + w, y + h); g.moveTo(x + w - fo, y + h); g.lineTo(x + w, y + 2); g.stroke(); }
    if (picked) { g.strokeStyle = css('--accent'); g.lineWidth = 2; g.strokeRect(x + 1, y + 1, w - 2, h - 2); }
  }

  // ---------- mouse ----------
  type Drag = { kind: 'move' | 'trimL' | 'trimR' | 'fadeIn' | 'fadeOut' | 'env' | 'scrub'; id?: string; dx?: number; pi?: number; was?: string };
  let drag: Drag | null = null;
  const at = (e: MouseEvent) => { const r = tl.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  function hitTest(px: number, py: number): Drag | null {
    if (py < RUL) return { kind: 'scrub' };
    const tr = Math.floor((py - RUL) / LANE), P = pps();
    const cs = session.clips.filter((c) => c.track === tr).sort((a, b) => (a.id === sel ? 1 : 0) - (b.id === sel ? 1 : 0));
    for (const c of cs.reverse()) {
      const x = xOf(c.start), w = Math.max(3, clipSpan(c) * P), y = RUL + tr * LANE + 3, h = LANE - 6;
      if (px < x - 6 || px > x + w + 6) continue;
      if (Math.abs(px - (x + c.fadeIn * P)) <= 7 && py < y + 12) return { kind: 'fadeIn', id: c.id };
      if (Math.abs(px - (x + w - c.fadeOut * P)) <= 7 && py < y + 12) return { kind: 'fadeOut', id: c.id };
      if (c.env) { const i = c.env.findIndex((p) => Math.abs(px - (x + p[0] * P)) <= 6 && Math.abs(py - dbToY(p[1], y, h)) <= 6); if (i >= 0) return { kind: 'env', id: c.id, pi: i }; }
      if (Math.abs(px - x) <= 6) return { kind: 'trimL', id: c.id };
      if (Math.abs(px - (x + w)) <= 6) return { kind: 'trimR', id: c.id };
      if (px >= x && px <= x + w) {
        const u = (px - x) / P, ly = dbToY(c.env?.length ? envDb(c, u) : 0, y, h);
        if (Math.abs(py - ly) <= 4) {
          if (!c.env?.length) c.env = [[0, 0], [clipSpan(c), 0]];
          const db = yToDb(py, y, h); c.env.push([u, db]); c.env.sort((a, b) => a[0] - b[0]);
          return { kind: 'env', id: c.id, pi: c.env.findIndex((p) => p[0] === u && p[1] === db), was: 'new' };
        }
        return { kind: 'move', id: c.id, dx: u };
      }
    }
    return null;
  }
  const CURSORS: Record<string, string> = { move: 'grab', trimL: 'ew-resize', trimR: 'ew-resize', fadeIn: 'col-resize', fadeOut: 'col-resize', env: 'ns-resize', scrub: 'text' };
  tl.addEventListener('mousemove', (e) => {
    if (drag) return; const p = at(e);
    if (p.y < RUL) { tl.style.cursor = 'text'; return; }
    const tr = Math.floor((p.y - RUL) / LANE), P = pps();
    const c = session.clips.find((c) => c.track === tr && p.x >= xOf(c.start) - 6 && p.x <= xOf(c.start) + clipSpan(c) * P + 6);
    if (!c) { tl.style.cursor = 'default'; return; }
    const x = xOf(c.start), w = clipSpan(c) * P, y = RUL + tr * LANE + 3;
    tl.style.cursor = p.y < y + 12 && (Math.abs(p.x - (x + c.fadeIn * P)) <= 7 || Math.abs(p.x - (x + w - c.fadeOut * P)) <= 7) ? 'col-resize'
      : Math.abs(p.x - x) <= 6 || Math.abs(p.x - (x + w)) <= 6 ? 'ew-resize' : Math.abs(p.y - dbToY(c.env?.length ? envDb(c, (p.x - x) / P) : 0, y, LANE - 6)) <= 4 ? 'copy' : 'grab';
  });
  tl.addEventListener('mousedown', (e) => {
    const p = at(e);
    const before = JSON.stringify({ session, sel, selTrack });
    const d = hitTest(p.x, p.y);
    if (!d) { sel = null; selTrack = Math.max(0, Math.min(session.tracks.length - 1, Math.floor((p.y - RUL) / LANE))); setPlayhead(tOf(p.x)); buildHeads(); buildConsole(); drawTimeline(); drag = { kind: 'scrub' }; return; }
    if (d.kind === 'scrub') { setPlayhead(tOf(p.x)); drag = d; return; }
    hist.undo.push({ label: ({ move: 'Moved', trimL: 'Trimmed', trimR: 'Trimmed', fadeIn: 'Faded in', fadeOut: 'Faded out', env: 'Volume line on', scrub: '' } as Record<string, string>)[d.kind] + ' ' + name(session.clips.find((c) => c.id === d.id)!), s: before });
    hist.redo.length = 0;
    sel = d.id!; const c = clip()!; selTrack = c.track; drag = { ...d, was: before };
    tl.style.cursor = CURSORS[d.kind] === 'grab' ? 'grabbing' : CURSORS[d.kind];
    buildHeads(); buildConsole(); drawTimeline();
  });
  tl.addEventListener('dblclick', (e) => {
    const p = at(e), d = hitTest(p.x, p.y);
    if (d?.kind === 'env') { const c = session.clips.find((x) => x.id === d.id)!; step('Removed a volume point'); c.env!.splice(d.pi!, 1); if (c.env!.length < 2 || c.env!.every((q) => Math.abs(q[1]) < 0.05)) c.env = undefined; remix(); }
  });
  function magnet(t: number, self: ClipSpec, alt: boolean): number {
    if (!ui.magnet || alt) return Math.max(0, t);
    const lim = 8 / pps(); let best = t, bd = lim;
    const edges = [0, playhead, ...session.clips.filter((c) => c !== self).flatMap((c) => [c.start, c.start + clipSpan(c)])];
    for (const e of edges) for (const cand of [e, e - clipSpan(self)]) if (Math.abs(cand - t) < bd) { bd = Math.abs(cand - t); best = cand; }
    return Math.max(0, best);
  }
  window.addEventListener('mousemove', (e) => {
    if (!drag) return;
    const p = at(e), t = tOf(p.x);
    if (drag.kind === 'scrub') { setPlayhead(t); return; }
    const c = session.clips.find((x) => x.id === drag!.id); if (!c) return;
    const sp = clipSpan(c), spo = srcPerOut(c), srcSec = srcs.get(c.source)?.seconds ?? 1e9;
    if (drag.kind === 'move') { c.start = magnet(t - drag.dx!, c, e.altKey); c.track = Math.max(0, Math.min(session.tracks.length - 1, Math.floor((p.y - RUL) / LANE))); }
    else if (drag.kind === 'trimL') {
      const end = c.start + c.length, earliest = c.reverse ? -Infinity : c.start - c.inPoint / spo;
      const ns = Math.min(end - 0.02, Math.max(earliest, magnet(t, { ...c, length: 0, loops: 0 }, e.altKey)));
      const d = ns - c.start; if (!c.reverse) c.inPoint = Math.max(0, c.inPoint + d * spo); c.length -= d; c.start = ns;
      if (c.env) c.env = c.env.map((q) => [q[0] - d, q[1]] as [number, number]);
    } else if (drag.kind === 'trimR') {
      if (c.loops) c.loops = Math.max(0, Math.round((t - c.start) / c.length) - 1);
      else c.length = Math.max(0.02, Math.min((srcSec - c.inPoint) / spo, magnet(t, { ...c, length: 0, loops: 0 }, e.altKey) - c.start));
    } else if (drag.kind === 'fadeIn') { c.fadeIn = Math.max(0, Math.min(sp - c.fadeOut, t - c.start)); c.autoIn = undefined; }
    else if (drag.kind === 'fadeOut') { c.fadeOut = Math.max(0, Math.min(sp - c.fadeIn, c.start + sp - t)); c.autoOut = undefined; }
    else if (drag.kind === 'env' && c.env) {
      const y = RUL + c.track * LANE + 3, q = c.env[drag.pi!];
      const lo = drag.pi! > 0 ? c.env[drag.pi! - 1][0] : 0, hi = drag.pi! < c.env.length - 1 ? c.env[drag.pi! + 1][0] : sp;
      q[0] = Math.max(lo, Math.min(hi, t - c.start)); q[1] = Math.round(yToDb(p.y, y, LANE - 6) * 2) / 2;
      status(`VOLUME POINT · ${q[1] > 0 ? '+' : ''}${q[1].toFixed(1)} dB at ${fmt(c.start + q[0])}`);
    }
    drawTimeline();
  });
  window.addEventListener('mouseup', () => {
    if (!drag) return; const d = drag; drag = null; tl.style.cursor = '';
    if (d.kind === 'scrub') { if (playing && mode === 'mix') { stop(); play('mix', playhead); } return; }
    if (JSON.stringify({ session, sel, selTrack }) === d.was) { hist.undo.pop(); return; }
    crossfades(); remix(); buildConsole(); histUI.fill(); syncScroll();
  });
  function setPlayhead(t: number) { playhead = Math.max(0, t); if (playing && mode === 'mix') { stop(); play('mix', playhead); } drawTimeline(); }
  tlWrap.addEventListener('dragover', (e) => e.preventDefault());
  tlWrap.addEventListener('drop', async (e) => {
    e.preventDefault(); const p = at(e as MouseEvent);
    const fs = Array.from((e as DragEvent).dataTransfer?.files ?? []).filter((f) => isSound(f.name));
    if (fs.length) await importFiles(fs, Math.max(0, Math.min(session.tracks.length - 1, Math.floor((p.y - RUL) / LANE))), Math.max(0, tOf(p.x)));
  });

  // ---------- playback: CLEAN and THROUGH play together, the switch fades between them ----------
  let ctx: AudioContext | null = null, dryBuf: AudioBuffer | null = null, wetBuf: AudioBuffer | null = null, analyser: AnalyserNode | null = null;
  let nodes: { s: AudioBufferSourceNode[]; g: GainNode[] } | null = null, playing = false, startAt = 0, playFrom = 0, hearAfter = true, mode: 'mix' | 'preview' = 'mix';
  const toBuf = (chs: Float64Array[]) => { const b = ctx!.createBuffer(2, Math.max(1, chs[0]?.length ?? 0), SR); // an empty mix still makes a (silent) one-sample buffer
    if (!chs[0]?.length) return b;
    for (let i = 0; i < 2; i++) b.copyToChannel(Float32Array.from(chs[Math.min(i, chs.length - 1)]), i); return b; };
  const now = () => (playing && ctx ? ctx.currentTime - startAt : playhead);
  function play(m: 'mix' | 'preview', from = playhead) {
    stop(); ctx ??= new AudioContext({ sampleRate: SR }); if (ctx.state === 'suspended') void ctx.resume();
    if (!analyser) { analyser = Object.assign(ctx.createAnalyser(), { fftSize: 2048 }); analyser.connect(ctx.destination); }
    mode = m;
    const bufs: [AudioBuffer, boolean][] = [];
    if (m === 'preview') { if (!preview) return; bufs.push([toBuf(preview), true]); from = 0; }
    else {
      if (!dry) return status('Nothing to play yet: import a sound, record or add a library sound.', true);
      dryBuf ??= toBuf(dry); if (wet) wetBuf ??= toBuf(wet);
      bufs.push([dryBuf, !(hearAfter && wet)]); if (wetBuf && wet) bufs.push([wetBuf, hearAfter]);
      if (from >= dryBuf.duration - 0.01) from = 0;
      playFrom = from;
    }
    const t = ctx.currentTime + 0.03, s: AudioBufferSourceNode[] = [], g: GainNode[] = [];
    for (const [b, on] of bufs) { const n = ctx.createBufferSource(); n.buffer = b; const gn = ctx.createGain(); gn.gain.value = on ? 1 : 0; n.connect(gn).connect(analyser); n.start(t, Math.max(0, Math.min(from, b.duration - 0.01))); s.push(n); g.push(gn); }
    s[0].onended = () => { if (nodes?.s[0] === s[0]) { if (mode === 'mix') playhead = now(); playing = false; nodes = null; playBtn.textContent = '▶ Play'; playBtn.classList.remove('on'); drawTimeline(); } };
    nodes = { s, g }; startAt = t - from; playing = true; playBtn.textContent = '❚❚ Pause'; playBtn.classList.add('on');
    const tick = () => {
      if (!playing && !rec) { drawMeter(); return; }
      const ph = playing && mode === 'mix' ? now() : rec ? rec.at + (rec.ctx.currentTime - rec.started) : playhead;
      if (xOf(ph) > viewW() - 40 || xOf(ph) < 0) { t0 = Math.max(0, ph - 40 / pps()); syncScroll(); }
      drawTimeline(); drawMeter(); requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }
  function stop() {
    if (nodes) { const n = nodes; nodes = null; for (const s of n.s) try { s.stop(); } catch { /* */ } }
    if (playing && mode === 'mix') playhead = now();
    playing = false; playBtn.textContent = '▶ Play'; playBtn.classList.remove('on');
  }
  function hear(after: boolean) {
    hearAfter = after; cleanBtn.classList.toggle('on', !after); thruBtn.classList.toggle('on', after);
    if (after && !anyChain()) status('No period sound chosen yet: pick one in the Period sound box (whole mix or a track).', true);
    if (nodes && ctx && mode === 'mix' && nodes.g.length === 2) { const t = ctx.currentTime; nodes.g[0].gain.setTargetAtTime(after ? 0 : 1, t, 0.005); nodes.g[1].gain.setTargetAtTime(after ? 1 : 0, t, 0.005); }
    drawMeter();
  }

  // ---------- meters: loudness of the whole mix (LUFS) and a live BBC-style PPM ----------
  const mbuf = new Float32Array(2048); let ppmDb = -60, lastT = performance.now();
  function drawMeter() {
    const dpr = window.devicePixelRatio || 1, W = Math.max(200, meter.clientWidth || 800), H = 74;
    if (meter.width !== Math.round(W * dpr)) { meter.width = Math.round(W * dpr); meter.height = Math.round(H * dpr); }
    const g = meter.getContext('2d')!; g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const bg = css('--lcd-bg'), fg = css('--lcd-text'), acc = css('--accent');
    g.fillStyle = bg; g.fillRect(0, 0, W, H); g.fillStyle = fg; g.font = 'bold 12px monospace';
    const L = hearAfter && lufs[1] !== null ? lufs[1] : lufs[0], tgt = LOUD_TARGETS[ui.loud].lufs;
    const txt = Number.isFinite(L) ? `LOUDNESS ${L.toFixed(1)} LUFS (${hearAfter && lufs[1] !== null ? 'through the chain' : 'clean'})${tgt !== null ? ` · export target ${tgt}: ${L < tgt ? 'lifts' : 'lowers'} it ${Math.abs(tgt - L).toFixed(1)} dB` : ''}` : 'LOUDNESS · nothing to measure yet';
    g.fillText(txt, 8, 15);
    const xL = (db: number) => 8 + Math.max(0, Math.min(1, (db + 40) / 40)) * (W - 16);
    g.globalAlpha = 0.2; g.fillRect(8, 22, W - 16, 12); g.globalAlpha = 1;
    if (Number.isFinite(L)) { g.fillStyle = fg; g.fillRect(8, 22, xL(L) - 8, 12); }
    if (tgt !== null) { g.fillStyle = acc; g.fillRect(xL(tgt) - 1, 19, 3, 18); }
    // PPM: marks 1-7, 4 = -18 dBFS line-up, 4 dB a mark; peak of the last 10 ms, falls 24 dB in 2.8 s
    const t = performance.now(), dt = (t - lastT) / 1000; lastT = t;
    let lv = -90;
    if (playing && analyser) { analyser.getFloatTimeDomainData(mbuf); let p = 0; for (let i = mbuf.length - 480; i < mbuf.length; i++) p = Math.max(p, Math.abs(mbuf[i])); lv = 20 * Math.log10(Math.max(p, 1e-6)); }
    ppmDb = lv > ppmDb ? lv : Math.max(lv, ppmDb - 24 / 2.8 * dt);
    const xP = (db: number) => 8 + Math.max(0, Math.min(1, ((4 + (db + 18) / 4) - 0.5) / 7)) * (W - 16);
    g.fillStyle = fg; g.globalAlpha = 0.2; g.fillRect(8, 44, W - 16, 10); g.globalAlpha = 1;
    g.fillStyle = ppmDb > -10 ? acc : fg; g.fillRect(8, 44, xP(ppmDb) - 8, 10);
    g.fillStyle = fg; g.font = '11px monospace'; g.fillText('PPM', 8, 69);
    for (let m = 1; m <= 7; m++) { const x = xP(-18 + (m - 4) * 4); g.fillRect(x, 56, 1, 4); g.fillText(String(m), x + 2, 69); }
  }

  // ---------- recording a voice-over ----------
  let rec: { ctx: AudioContext; stream: MediaStream; proc: ScriptProcessorNode; chunks: Float32Array[]; at: number; track: number; started: number } | null = null;
  async function record() {
    if (rec) return stopRecording();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
      const rctx = new AudioContext({ sampleRate: SR }), srcNode = rctx.createMediaStreamSource(stream), proc = rctx.createScriptProcessor(4096, 1, 1);
      const chunks: Float32Array[] = [];
      proc.onaudioprocess = (e) => { chunks.push(Float32Array.from(e.inputBuffer.getChannelData(0))); };
      srcNode.connect(proc); proc.connect(rctx.destination);
      rec = { ctx: rctx, stream, proc, chunks, at: playhead, track: selTrack, started: rctx.currentTime };
      recBtn.classList.add('on'); recBtn.textContent = '■ Stop recording';
      status(`RECORDING onto ${session.tracks[selTrack].name} from ${fmt(playhead)} · press Stop recording when done`);
      if (dry) play('mix', playhead); else { const tick = () => { if (rec) { drawTimeline(); requestAnimationFrame(tick); } }; requestAnimationFrame(tick); }
    } catch (e) { status(`COULD NOT USE THE MICROPHONE · ${(e as Error).message}`, true); }
  }
  async function stopRecording() {
    const r = rec; if (!r) return; rec = null; stop();
    r.proc.disconnect(); r.stream.getTracks().forEach((t) => t.stop()); const rate = r.ctx.sampleRate; await r.ctx.close();
    recBtn.classList.remove('on'); recBtn.textContent = '● Record voice';
    const n = r.chunks.reduce((a, c) => a + c.length, 0); if (n < rate * 0.1) return status('Recording too short: nothing added.', true);
    const x = new Float64Array(n); let o = 0; for (const c of r.chunks) { x.set(c, o); o += c.length; }
    const nm = `voice_take${++takes}`;
    const info = addSource(nm, [x], rate, { wav: writeWav({ rate, channels: [x] }, 24, 1) });
    addClip(info, r.track, r.at, `Recorded ${nm}`);
    playhead = r.at;
  }

  // ---------- period sound (the researched chains, unchanged) ----------
  const tvLab = (): AudioLook => { try { const s = localStorage.getItem(LOOK_STORE); return cleanLook(s ? JSON.parse(s) : PRESETS[1]); } catch { return cleanLook(PRESETS[1]); } };
  const CHAIN_OPTS: [string, string][] = [['none', 'None (clean)'],
    ...PRESETS.map((p, i) => [`tv:${i}`, `TV · ${p.name}`] as [string, string]), ['tvlab', 'TV · my TV SOUND LAB settings'],
    ...RADIO_PRESETS.slice(1).map((p, i) => [`radio:${i + 1}`, `Radio · ${p.name}`] as [string, string]), ['radio:own', 'Radio · my own settings (below)']];
  function makeChain(pick: string, keep?: ChainRef | null): ChainRef | null {
    if (pick === 'none') return null;
    if (pick === 'tvlab') return { kind: 'tv', look: tvLab(), pick };
    if (pick.startsWith('tv:')) return { kind: 'tv', look: cleanLook(PRESETS[+pick.slice(3)]), pick };
    if (pick === 'radio:own') return { kind: 'radio', look: keep?.kind === 'radio' ? { ...keep.look } : { ...RADIO_PRESETS[2].look }, pick };
    return { kind: 'radio', look: { ...RADIO_PRESETS[+pick.slice(6)].look }, pick };
  }
  const chainName = (c: ChainRef | null | undefined) => (c ? CHAIN_OPTS.find(([v]) => v === c.pick)?.[1] ?? (c.kind === 'tv' ? `TV · ${c.look.name}` : 'Radio') : 'None');
  function chainPicker(label: string, get: () => ChainRef | null | undefined, put: (c: ChainRef | null) => void, help: string) {
    return choice(label, CHAIN_OPTS, () => (get()?.pick ?? (get() ? (get()!.kind === 'radio' ? 'radio:own' : 'tvlab') : 'none')), (v) => { step(`${label}: ${CHAIN_OPTS.find(([k]) => k === v)?.[1]}`); put(makeChain(v, get())); remix(); buildHeads(); buildConsole(); }, help);
  }
  function radioControls(r: RadioLook) {
    const set = (fn: (r: RadioLook) => void) => { step('Changed the radio chain'); fn(r); if (session.chain) session.chain.pick = 'radio:own'; remix(); buildConsole(); };
    return [
      choice('Playout', (Object.keys(PLAYOUT_NAMES) as RadioLook['playout'][]).map((k) => [k, PLAYOUT_NAMES[k]]), () => r.playout, (v) => set((x) => { x.playout = v; }), 'What the station played it from.'),
      choice('Processing', [['none', 'None'], ['light', 'Light (two-band, 10 dB)'], ['heavy', 'Heavy (six-band + 15 dB)']], () => r.processing, (v) => set((x) => { x.processing = v; }), 'The station\'s broadcast processor.'),
      choice('Band', [['line', 'None (line)'], ['fm', 'FM stereo'], ['fm-mono', 'FM, mono set'], ['am', 'Medium wave (AM)']], () => r.band, (v) => set((x) => { x.band = v; }), 'How it reached the listener.'),
      choice('Signal', [['strong', 'Strong'], ['fringe', 'Fringe (weak)'], ['night', 'Night (MW fading)']], () => r.signal, (v) => set((x) => { x.signal = v; }), 'Reception.'),
      choice('Listener', (Object.keys(LISTENER_NAMES) as RadioLook['listener'][]).map((k) => [k, LISTENER_NAMES[k]]), () => r.listener, (v) => set((x) => { x.listener = v; }), 'The set it is heard on.'),
    ];
  }

  // ---------- the console ----------
  const sessIn = el('input', { type: 'file', accept: '.json', hidden: true, onchange: async () => { const f = sessIn.files?.[0]; sessIn.value = ''; if (f) await openSession(await f.text()); } }) as HTMLInputElement;
  function buildConsole() {
    const c = clip(), info = c ? srcs.get(c.source) : null, tr = session.tracks[selTrack];
    const editClip = (_label: string, fn: (c: ClipSpec) => void) => (v: number) => { void v; const x = clip(); if (x) { fn(x); crossfades(); remix(); } };
    const cs = (label: string, unit: string, min: number, max: number, stepv: number, get: (c: ClipSpec) => number, put: (c: ClipSpec, v: number) => void, help: string) =>
      slider(label, unit, min, max, stepv, () => (clip() ? get(clip()!) : 0), (v) => editClip(label, (x) => put(x, v))(v), help, () => stepOnce(`${label} of ${c ? name(c) : 'clip'}`));
    // library list
    const q = ui.search.trim().toLowerCase();
    const vis = items.filter((i) => ui.era === 'all' || i.era === ui.era);
    const groups = [...new Set(vis.map((i) => i.group))];
    if (!groups.includes(ui.group)) ui.group = groups[0] ?? '';
    const shown = q ? vis.filter((i) => `${i.name} ${i.group} ${i.about}`.toLowerCase().includes(q)).slice(0, 200) : vis.filter((i) => i.group === ui.group);
    const list = el('select', { size: 8, title: 'Double-click to preview. Arrow keys move and Enter previews.' }) as HTMLSelectElement;
    for (const i of shown) list.append(el('option', { value: i.id }, `${i.name} · ${i.seconds.toFixed(0)} s · ${i.bpm.toFixed(0)} bpm · ${i.key}`));
    list.value = ui.item;
    list.onchange = () => { ui.item = list.value; arranged = null; save(); aboutEl.textContent = item().about; };
    list.ondblclick = () => void previewItem();
    list.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); void previewItem(); } };
    const aboutEl = el('div', { class: 'hint small' }, item().about);
    const search = el('input', { type: 'search', value: ui.search, placeholder: 'Search: logo, bed, sting, news, 30…' }) as HTMLInputElement;
    search.oninput = () => { ui.search = search.value; save(); clearTimeout(searchT); searchT = window.setTimeout(() => { buildConsole(); (document.activeElement !== search) && search.focus(); }, 200); };
    const groupSel = el('select', {}) as HTMLSelectElement;
    for (const gname of groups) groupSel.append(el('option', { value: gname }, `${gname} (${vis.filter((x) => x.group === gname).length})`));
    groupSel.value = ui.group; groupSel.disabled = !!q; groupSel.onchange = () => { ui.group = groupSel.value; const f = vis.find((x) => x.group === ui.group); if (f) ui.item = f.id; save(); buildConsole(); };
    const mixChain = session.chain ?? (session.radio ? { kind: 'radio' as const, look: session.radio, pick: 'radio:own' } : null);

    con.replaceChildren(
      switcher(),
      el('fieldset', {}, el('legend', {}, 'Add sound'),
        el('div', { class: 'keys two' },
          btn('Import sounds…', 'red', 'Add sound files at the playhead: WAV, MP3, FLAC, OGG, AIFF, M4A, or the sound of a video (MP4, MOV, MKV...). Or drag them onto the session.', () => void pickImport()),
          btn(rec ? '■ Stop recording' : '● Record voice', 'rec' + (rec ? ' on' : ''), 'Record from your microphone onto the selected track at the playhead', () => void record())),
        fileIn),
      el('fieldset', {}, el('legend', {}, 'Period sound'),
        chainPicker('Whole mix', () => mixChain, (x) => { session.chain = x; session.radio = null; }, 'Put the whole mix through a period chain: a 1985-95 TV path from the TV SOUND LAB, or a radio path. Press CLEAN / THROUGH THE CHAIN while it plays to compare.'),
        chainPicker(`Track: ${tr?.name ?? ''}`, () => tr?.chain, (x) => { if (tr) tr.chain = x; }, 'Put only the selected track through a chain, like the TV in the corner of the pub, while the rest stays clean.'),
        ...(mixChain?.kind === 'radio' && mixChain.pick === 'radio:own' ? radioControls(mixChain.look) : []),
        el('div', { class: 'keys two' },
          btn('Edit TV chain in the LAB', 'dark', 'Open the TV SOUND LAB to set every stage of the TV chain. Then pick "TV · my TV SOUND LAB settings" here.', openLab),
          btn('Refresh LAB settings', 'dark', 'Use the TV SOUND LAB\'s current settings again (after you changed them there)', () => { let n = 0; for (const t of [session, ...session.tracks] as { chain?: ChainRef | null }[]) if (t.chain?.pick === 'tvlab') { t.chain = makeChain('tvlab'); n++; } remix(); status(n ? 'Took the TV SOUND LAB\'s settings again.' : 'Nothing uses the LAB settings yet.'); })),
        el('div', { class: 'hint small' }, 'The same researched chains as the TV SOUND LAB and the radio chain, untouched. Export lets you save with, without or both.')),
      c && info ? el('fieldset', {}, el('legend', {}, `Clip: ${info.name}`),
        cs('Level', 'dB', -40, 12, 0.5, (x) => x.gainDb, (x, v) => { x.gainDb = v; }, 'The clip\'s level.'),
        cs('Fade in', 's', 0, 30, 0.05, (x) => x.fadeIn, (x, v) => { x.fadeIn = v; x.autoIn = undefined; }, 'Or drag the square at the clip\'s top-left corner.'),
        cs('Fade out', 's', 0, 30, 0.05, (x) => x.fadeOut, (x, v) => { x.fadeOut = v; x.autoOut = undefined; }, 'Or drag the square at the clip\'s top-right corner.'),
        el('label', { class: 'f', title: 'How the fades curve. Smooth (equal power) is right for crossfades.' }, 'Fade shape',
          chips([['equal-power', 'Smooth'], ['linear', 'Straight'], ['log', 'Slow start']], () => clip()?.fadeShape ?? 'equal-power', (v) => { step('Fade shape'); const x = clip(); if (x) { x.fadeShape = v; remix(); } })),
        cs('Pan', 'L-R', -1, 1, 0.05, (x) => x.pan, (x, v) => { x.pan = v; }, '-1 left, 0 centre, 1 right.'),
        el('div', { class: 'keys' },
          (() => { const b = btn('Clean-up', c.fx?.clean ? 'on' : '', 'Removes mains hum (50 Hz), rumble, and hiss in the pauses. Plain filters, no AI.', () => { const x = clip(); if (!x) return; step('Clean-up'); x.fx = { ...x.fx, clean: !x.fx?.clean }; b.classList.toggle('on', !!x.fx.clean); remix(); }); return b; })(),
          btn('Clear volume line', 'dark', 'Take away every volume point on this clip', () => { const x = clip(); if (!x) return; step('Cleared the volume line'); x.env = undefined; remix(); }),
          btn('Reset clip', 'dark', 'Put this clip\'s sound settings back as they were when it was added: level, pan, fades, clean-up, EQ, room, volume line, reverse, pitch and loops. Where it sits, its trims and its speed stay.', () => {
            const x = clip(); if (!x) return; step('Reset the clip');
            Object.assign(x, { gainDb: 0, pan: 0, fadeIn: 0.005, fadeOut: 0.01, fadeShape: 'equal-power', reverse: false, pitch: 0, loops: 0, env: undefined, fx: undefined, autoIn: undefined, autoOut: undefined });
            crossfades(); remix(); buildConsole(); })),
        choice('EQ', (Object.keys(EQ_NAMES) as EqName[]).map((k) => [k, EQ_NAMES[k]]), () => c.fx?.eq ?? 'none', (v) => { const x = clip(); if (!x) return; step(`EQ: ${EQ_NAMES[v]}`); x.fx = { ...x.fx, eq: v }; remix(); }, 'A tone shape for the clip.'),
        choice('Room', (Object.keys(ROOM_NAMES) as RoomName[]).map((k) => [k, ROOM_NAMES[k]]), () => c.fx?.room ?? 'none', (v) => { const x = clip(); if (!x) return; step(`Room: ${ROOM_NAMES[v]}`); x.fx = { ...x.fx, room: v }; remix(); }, 'Put the clip in a space (the music engine\'s reverb).'),
        el('details', {}, el('summary', {}, 'More: speed, pitch, loops, trims'),
          cs('Varispeed', 'x', 0.25, 4, 0.01, (x) => x.speed, (x, v) => { x.speed = v; }, 'Speed and pitch together, like a tape machine (2 = double speed, an octave up).'),
          cs('Stretch', 'x', 0.25, 4, 0.01, (x) => x.stretch, (x, v) => { x.stretch = v; }, 'Length without changing pitch.'),
          cs('Pitch', 'semitones', -24, 24, 1, (x) => x.pitch, (x, v) => { x.pitch = v; }, 'Pitch without changing length.'),
          cs('Extra loops', '', 0, 64, 1, (x) => x.loops, (x, v) => { x.loops = v; }, 'Repeat the clip back to back.'),
          cs('Trim front', 's', 0, Math.max(0.01, info.seconds), 0.01, (x) => x.inPoint, (x, v) => { x.inPoint = v; }, 'Seconds skipped at the start of the sound.'),
          cs('Length', 's', 0.02, Math.max(0.05, info.seconds * 4), 0.01, (x) => x.length, (x, v) => { x.length = v; }, 'Seconds used (one loop).'),
          el('div', { class: 'keys' }, (() => { const b = btn('Reverse', c.reverse ? 'on' : '', 'Play it backwards', () => { const x = clip(); if (!x) return; step('Reverse'); x.reverse = !x.reverse; b.classList.toggle('on', x.reverse); remix(); }); return b; })())),
        el('div', { class: 'keys col3' }, btn('Split (S)', 'dark', 'Cut the clip in two at the playhead', splitAt), btn('Duplicate', 'dark', 'A copy straight after it (Ctrl+D)', duplicate), btn('Delete', 'dark', 'Remove the clip (Delete)', removeClip)))
        : el('fieldset', {}, el('legend', {}, 'Clip'), el('div', { class: 'hint' }, 'Click a clip on the session to change it here.')),
      el('fieldset', {}, el('legend', {}, `Track: ${tr?.name ?? ''}`),
        tr ? slider('Level', 'dB', -40, 12, 0.5, () => tr.gainDb, (v) => { tr.gainDb = v; remix(); buildHeads(); }, 'The whole track\'s level.', () => stepOnce(`${tr.name} level`)) : el('span'),
        tr ? slider('Pan', 'L-R', -1, 1, 0.05, () => tr.pan, (v) => { tr.pan = v; remix(); }, 'The whole track, left to right.', () => stepOnce(`${tr.name} pan`)) : el('span'),
        slider('Whole mix', 'dB', -30, 12, 0.5, () => session.masterDb, (v) => { session.masterDb = v; remix(); }, 'The whole mix, before any period sound on it.', () => stepOnce('Mix level'))),
      el('fieldset', {}, el('legend', {}, `Library · ${items.length} period sounds`),
        el('label', { class: 'f', title: 'Search names and descriptions in every group' }, 'Search', search),
        choice('Era', [['all', 'All eras (1982-98)'], ...ERAS.map((e) => [e, e] as [Era, string])], () => ui.era, (v) => { ui.era = v; save(); buildConsole(); }, 'Show sounds in one era\'s style.'),
        el('label', { class: 'f' }, 'Group', groupSel),
        list, aboutEl,
        el('div', { class: 'keys two' },
          btn('Preview', 'dark', 'Hear it on its own (double-click or Enter in the list)', () => void previewItem()),
          btn('Add to session', 'red', 'Put it on the MUSIC track at the playhead', () => void addItem()),
          btn('Open in MUSIC', 'dark', 'Open it in the MUSIC tab as blocks you can change (tempo, key, instruments, notes)', () => { const it = item(); void openInMusic(it.name, arranged ?? it.song()).then((m) => status(m)); }),
          btn('Export item WAV', 'dark', 'Save this item on its own as a WAV (48 kHz)', () => void exportItem())),
        el('div', { class: 'hint small' }, 'Every library sound is newly composed by period methods; nothing is copied from real jingles.')),
      el('fieldset', {}, el('legend', {}, 'Export'),
        el('label', { class: 'f', title: 'With the period sound you chose, without it (clean), or both files' }, 'Period sound',
          chips([['without', 'Without'], ['with', 'With'], ['both', 'Both']], () => ui.out, (v) => { ui.out = v; save(); })),
        el('label', { class: 'f', title: 'MP3 for YouTube and sharing (desktop app), WAV for Unity and editing' }, 'Format',
          chips([['mp3', 'MP3'], ['wav', 'WAV (Unity)']], () => ui.fmt, (v) => { ui.fmt = v; save(); buildConsole(); })),
        ui.fmt === 'wav' ? el('label', { class: 'f' }, 'WAV', chips([['16', '16-bit'], ['24', '24-bit']], () => String(ui.bits) as '16' | '24', (v) => { ui.bits = v === '24' ? 24 : 16; save(); })) : el('span'),
        el('label', { class: 'f', title: 'YouTube plays everything at about -14 LUFS. Game is a quieter house level (-18 LUFS, our choice) so the game\'s mixer has room. Peaks are kept under -1 dB.' }, 'Loudness',
          chips([['youtube', 'YouTube −14'], ['game', 'Game −18'], ['as-is', 'As it is']], () => ui.loud, (v) => { ui.loud = v; save(); drawMeter(); })),
        el('div', { class: 'keys two' }, btn('Export', 'red', 'Save the mix', () => void exportMix(false)), btn('Send to EDIT', 'dark', 'Save the mix (with the period sound if chosen) and put it on the EDIT tab\'s sound track (desktop app)', () => void exportMix(true)))),
      el('fieldset', {}, el('legend', {}, 'Session'),
        el('div', { class: 'keys two' },
          btn('New session', 'dark', 'Clear the session (Undo brings it back)', () => { step('New session'); session = fresh(); sel = null; selTrack = 0; playhead = 0; remix(); buildHeads(); buildConsole(); }),
          btn('Save session', 'dark', 'Save the session as one file (recordings go inside; files from disk are found again by their path)', () => void saveSession()),
          btn('Open session', 'dark', 'Open a saved session', () => sessIn.click()),
          (() => { const b = btn('Magnet', ui.magnet ? 'on' : '', 'Clips snap to other clips\' ends and the playhead while you drag (hold Alt to drag freely)', () => { ui.magnet = !ui.magnet; save(); b.classList.toggle('on', ui.magnet); }); return b; })()),
        sessIn),
      el('fieldset', {}, el('legend', {}, 'History'), histUI.list, histUI.foot),
    );
    histUI.fill();
  }
  let searchT = 0;

  // ---------- export ----------
  async function exportMix(toEdit: boolean) {
    if (!dry) return status('Nothing to export: add something to the session first.', true);
    let want = toEdit ? (ui.out === 'without' ? ['without'] : ['with']) : ui.out === 'both' ? ['without', 'with'] : [ui.out];
    // no period sound chosen: the clean mix is what there is, so export that (and say so) instead of doing nothing
    let noChain = '';
    if (want.includes('with') && !wet) { want = ['without']; noChain = ' · no period sound is chosen, so this is the clean mix'; }
    const base = `${safeName(session.name === 'Untitled' ? 'sound' : session.name)}_${stamp()}`;
    const done: string[] = [];
    for (const w of want) {
      const chs = w === 'with' ? wet : dry; if (!chs) continue;
      status(`EXPORTING ${w === 'with' ? 'WITH' : 'WITHOUT'} THE PERIOD SOUND…`);
      await new Promise((r) => setTimeout(r, 20));
      const L = toLoudness(chs, ui.loud), clipOut: Clip = { rate: SR, channels: L.chs };
      const nm = `${base}_${w === 'with' ? 'period' : 'clean'}`;
      const note = ui.loud === 'as-is' ? '' : ` (${L.gainDb >= 0 ? '+' : ''}${L.gainDb.toFixed(1)} dB to ${LOUD_TARGETS[ui.loud].lufs} LUFS${L.limitedDb < -0.1 ? `, peaks held ${(-L.limitedDb).toFixed(1)} dB` : ''})`;
      if (toEdit) {
        if (!bridge) return status('Sending sound to the EDIT tab needs the desktop app. Use Export, then add the file in EDIT.', true);
        const where = await saveOut(new Blob([writeWav(clipOut, 24, 1)], { type: 'audio/wav' }), `${nm}.wav`, { name: 'WAV sound', extensions: ['wav'] });
        if (!where) return;
        return status(await addToEdit({ kind: 'sound', name: `${nm}.wav`, path: where, frames: Math.max(1, Math.round(L.chs[0].length / SR * 25)), audio: true, note: 'SOUND session' }) + note + noChain);
      }
      if (ui.fmt === 'mp3' && bridge?.encodeMp3) {
        const out = await exportPath(`${nm}.mp3`, { name: 'MP3 sound', extensions: ['mp3'] }); if (!out) return;
        const r = await bridge.encodeMp3({ out, wav: writeWav(clipOut, 16, 1) });
        if (!r.ok) return status(`MP3 FAILED · ${r.error}`, true);
        done.push(out + note);
      } else {
        const where = await saveOut(new Blob([writeWav(clipOut, ui.fmt === 'mp3' ? 16 : ui.bits, 1)], { type: 'audio/wav' }), `${nm}.wav`, { name: 'WAV sound', extensions: ['wav'] });
        if (!where) return;
        done.push(where + note + (ui.fmt === 'mp3' ? ' · WAV, because MP3 needs the desktop app' : ''));
      }
    }
    if (done.length) status(`SAVED · ${done.join(' · ')}${noChain}`);
  }

  // ---------- session files ----------
  async function saveSession() {
    const used = new Set(session.clips.map((c) => c.source));
    const sources = [...srcs.values()].filter((s) => used.has(s.key)).map((s) => ({ key: s.key, name: s.name, seconds: s.seconds, song: s.song, item: s.item, path: s.path, wav: s.wav && !s.path ? b64(s.wav) : undefined }));
    const body = { schema: 'studiocg.audiosession/2', saved: new Date().toISOString(), session, sources };
    const where = await saveOut(new Blob([JSON.stringify(body)], { type: 'application/json' }), `session_${stamp()}.audiosession.json`, { name: 'Sound session', extensions: ['json'] });
    if (where) status(`SAVED · ${where}`);
  }
  async function openSession(text: string) {
    try {
      const j = JSON.parse(text);
      if (j.schema !== 'studiocg.audiosession/1' && j.schema !== 'studiocg.audiosession/2') throw new Error('not a session file');
      const missing: string[] = [];
      for (const s of j.sources as { key: string; name: string; song?: Song; item?: string; path?: string; wav?: string }[]) {
        if (s.wav) { const bytes = unb64(s.wav), c = readWav(bytes); addSource(s.name, c.channels, c.rate, { key: s.key, wav: bytes, song: s.song, item: s.item }); }
        else if (s.path && bridge) { try { const d = await decodeFile(s.path); addSource(s.name, d.channels, d.rate, { key: s.key, path: s.path }); } catch { missing.push(s.name); } }
        else if (s.song) { status(`RENDERING ${s.name.toUpperCase()}…`); const r = await ask({ t: 'song', job: ++job, key: s.key, name: s.name, song: s.song }); if (r.t === 'song') srcs.set(s.key, { key: s.key, name: s.name, seconds: r.seconds, peaks: peaksOf(r.channels, SR), song: s.song, item: s.item }); }
        else missing.push(s.name);
      }
      step('Opened a session');
      const se = j.session as Session;
      se.tracks = se.tracks.map((t: TrackSpec) => ({ chain: null, ...t })); se.chain ??= null;
      session = se; sel = null; selTrack = 0; remix(); buildHeads(); buildConsole();
      status(missing.length ? `SESSION OPENED · could not find: ${missing.join(', ')}` : 'SESSION OPENED', !!missing.length);
    } catch (e) { status(`COULD NOT OPEN THE SESSION · ${(e as Error).message}`, true); }
  }
  registerOpener({ mode: 'audio', label: 'SOUND (session)', accepts: (k) => k === 'look' || k === 'other', open: async (p) => { if (/\.audiosession\.json$/i.test(p) && bridge) await openSession(new TextDecoder().decode(await bridge.readFile(p))); } });

  // ---------- keys ----------
  window.addEventListener('keydown', (e) => {
    if (side.hidden || side.closest('[hidden]') || (e.target as HTMLElement)?.closest?.('input, select, textarea')) return;
    const k = e.key.toLowerCase(), mod = e.ctrlKey || e.metaKey;
    if (e.code === 'Space') { e.preventDefault(); if (playing) stop(); else play('mix'); }
    else if (mod && k === 'z' && !e.shiftKey) { e.preventDefault(); if (hist.back()) histUI.fill(); }
    else if (mod && (k === 'y' || (k === 'z' && e.shiftKey))) { e.preventDefault(); if (hist.forward()) histUI.fill(); }
    else if (mod && k === 'd') { e.preventDefault(); duplicate(); }
    else if (mod) return;
    else if (k === 'b') hear(false);
    else if (k === 'a') hear(true);
    else if ((e.key === 'Delete' || e.key === 'Backspace') && sel) { e.preventDefault(); removeClip(); }
    else if (k === 's' && sel) splitAt();
    else if (e.key === 'Home') { setPlayhead(0); t0 = 0; syncScroll(); drawTimeline(); }
  });

  buildHeads(); buildConsole(); drawTimeline(); drawMeter();
  return {
    refresh() { syncScroll(); drawTimeline(); drawMeter(); },
    stop() { stop(); },
    test: {
      get session() { return session; }, items, get mix() { return { dry, wet, lufs }; }, hist,
      addItem: async (id: string) => { ui.item = id; arranged = null; await addItem(); },
      addSound: (nm: string, channels: Float64Array[], rate = SR, track = selTrack, at = playhead) => addClip(addSource(nm, channels, rate), track, at),
      select: (id: string | null) => { sel = id; buildConsole(); drawTimeline(); }, setPlayhead, splitAt, crossfades, remix,
      setChain: (where: 'mix' | number, pick: string) => { if (where === 'mix') session.chain = makeChain(pick); else session.tracks[where].chain = makeChain(pick); remix(); buildHeads(); buildConsole(); },
      exportMix, loudness, setZoom,
    },
  };
}
