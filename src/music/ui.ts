// MUSIC tab (MolkeFKIC, 4 Dec 2026): make tunes simply. A band of period instruments, song blocks you copy and paste, a
// piano roll for notes, a 16-step beat grid for drums, the on-screen keyboard (or your MIDI keyboard, or the computer
// keys A to L), six sliders per instrument, an era picker that swaps the band for that era's machines, and Send /
// Export (SOUND, EDIT, WAV, MP3, MIDI for Cakewalk). The sound comes from the period music engine in
// src/audio/music/ (rendered in its worker); live notes while you play are rendered one at a time here.
import { el, slider, choice, btn, chips, css, stamp, safeName, hash } from '../audio/kit';
import { Tune, Inst, Pattern, Place, Role, EraPick, BEATS, NOTE_NAMES, SECTION_NAMES, MAIN_DRUMS, DRUM_LABEL, KIT_NAMES, ROLE_ICON, ROLE_NAME, ERA_PICKS,
  inKey, colourOf, newTune, newInst, applyEra, eraBand, toSong, fromSong, toMidi, tuneBars, cleanTune, uid } from './model';
import { PATCHES, PATCH_NAMES } from '../audio/music/patches';
import { DRUM_NAMES, DrumKit, DrumName, drumHit } from '../audio/music/drums';
import { drumSpec } from '../audio/music/song';
import { renderNote, SR } from '../audio/music/synth';
import { shapePatch, SHAPE_PRESETS, Shape } from '../audio/music/shape';
import type { ToMusic, FromMusic } from '../audio/music/worker';
import MusicWorker from '../audio/music/worker?worker&inline';
import { writeWav } from '../audio/wav';
import { onMusic, sendToSound } from '../audio/inbox';
import { addToEdit } from '../edit/inbox';
import { saveOut, exportPath } from '../desktop/save';
import { bridge } from '../desktop/bridge';
import { History, historyList } from '../ui/history';
import { tabStatus } from '../log';

const TUNE_STORE = 'fkic.music.tune', UI_STORE = 'fkic.music.ui';
const ROW = 30, RUL = 20, KEY_ROW = 13;
const KEYMAP = 'awsedftgyhujkolp;';   // computer keys: A = C, W = C#, S = D ... (like a piano keyboard on the home row)
type Snap = { label: string; s: string };

export function startMusic(root: HTMLElement) {
  // ---------- state ----------
  let tune: Tune = newTune();
  try { const t = cleanTune(JSON.parse(localStorage.getItem(TUNE_STORE) || 'null')); if (t) tune = t; } catch { /* */ }
  let ui = { quant: 4 as 0 | 2 | 4, click: true, loop: true, keepKey: true, rollLo: 48, kbLo: 48, fmt: 'mp3' as 'mp3' | 'wav', vel: 0.8, moreDrums: false };
  try { ui = { ...ui, ...JSON.parse(localStorage.getItem(UI_STORE) || '{}') }; } catch { /* */ }
  const saveUi = () => { try { localStorage.setItem(UI_STORE, JSON.stringify(ui)); } catch { /* */ } };
  const keep = () => { try { localStorage.setItem(TUNE_STORE, JSON.stringify(tune)); } catch { /* */ } };
  let selInst = tune.insts[0]?.id ?? '', selPlace = tune.insts[0]?.places[0]?.id ?? '';
  let lastSynth = tune.insts.find((i) => i.kind === 'synth')?.places[0]?.id ?? '', lastDrum = tune.insts.find((i) => i.kind === 'drums')?.places[0]?.id ?? '';
  let playBar = 0, clipboard: { inst: string; p: string } | null = null, lastLen = 1;

  // ---------- engine ----------
  const worker = new MusicWorker();
  let job = 0, renderTimer = 0, rendered: { key: string; chs: Float64Array[] } | null = null, rendering: Promise<void> | null = null;
  const pending = new Map<number, (m: FromMusic) => void>();
  worker.onmessage = (e: MessageEvent<FromMusic>) => { const m = e.data; if (m.t === 'progress') return; pending.get(m.job)?.(m); pending.delete(m.job); };
  const ask = (msg: ToMusic & { job: number }) => new Promise<FromMusic>((res) => { pending.set(msg.job, res); worker.postMessage(msg); });
  async function render(): Promise<Float64Array[] | null> {
    const song = toSong(tune), key = hash(JSON.stringify(song));
    if (rendered?.key === key) return rendered.chs;
    status('PLAYING THE BAND…');
    const r = await ask({ t: 'song', job: ++job, key: `tune-${key}`, name: tune.name, song });
    if (r.t === 'error') { status(`ENGINE ERROR · ${r.error}`, true); return null; }
    if (r.t !== 'song') return null;
    rendered = { key, chs: r.channels }; buf = null;
    status(`READY · ${tune.name} · ${tuneBars(tune)} bars · ${r.seconds.toFixed(1)} s · made in ${(r.ms / 1000).toFixed(1)} s`);
    return r.channels;
  }
  function changed(rerender = true) {
    keep(); drawAll();
    if (!rerender) return;
    clearTimeout(renderTimer);
    renderTimer = window.setTimeout(() => { rendering = render().then((c) => { rendering = null; if (c && playing) { const at = posBeats(); stop(); void play(at); } }); }, 350);
  }

  // ---------- undo ----------
  const hist = new History<Snap>({
    take: (label) => ({ label, s: JSON.stringify(tune) }),
    put: (h) => { tune = cleanTune(JSON.parse(h.s)) ?? tune; fixSel(); changed(); buildConsole(); },
    depth: () => 200, say: (m) => status(m),
  });
  const histUI: { list: HTMLElement; foot: HTMLElement; fill: () => void } = historyList(hist, { changed: (): void => histUI.fill() });
  const step = (label: string) => { hist.push(label); histUI.fill(); };
  const stepOnce = (label: string) => { hist.once(label); histUI.fill(); };
  function fixSel() {
    const ok = (id: string) => tune.insts.some((i) => i.places.some((p) => p.id === id));
    if (!tune.insts.some((i) => i.id === selInst)) selInst = tune.insts[0]?.id ?? '';
    if (!ok(selPlace)) selPlace = ''; if (!ok(lastSynth)) lastSynth = ''; if (!ok(lastDrum)) lastDrum = '';
  }

  // ---------- lookups ----------
  const inst = (id = selInst) => tune.insts.find((i) => i.id === id) ?? null;
  const placeOf = (pid: string) => { for (const i of tune.insts) { const pl = i.places.find((p) => p.id === pid); if (pl) return { i, pl, p: i.patterns.find((x) => x.id === pl.p)! }; } return null; };
  const linkedCount = (i: Inst, p: Pattern) => i.places.filter((x) => x.p === p.id).length;
  const spb = () => 60 / tune.bpm;

  // ---------- the monitor side ----------
  const side = el('main', { class: 'monitor-side', 'data-title': 'Music' });
  const con = el('aside', { class: 'console', 'data-title': 'Music' });
  root.append(side, con);
  const arr = el('canvas', { class: 'mus-canvas', 'aria-label': 'Song: a row per instrument, blocks by bar. Double-click empty space for a new block; drag blocks to move them; drag a block\'s right edge to make it longer.' }) as HTMLCanvasElement;
  const roll = el('canvas', { class: 'mus-canvas', 'aria-label': 'Notes: click to add a note, drag to move it, drag its right end to lengthen, double-click or right-click to delete.' }) as HTMLCanvasElement;
  const grid = el('canvas', { class: 'mus-canvas', 'aria-label': 'Beats: click a square for a hit, right-click for a soft hit, click again to remove.' }) as HTMLCanvasElement;
  const kb = el('canvas', { class: 'mus-canvas mus-kb', 'aria-label': 'Keyboard: click keys to play. Your MIDI keyboard and the computer keys A to L play too.' }) as HTMLCanvasElement;
  const statusEl = el('div', { class: 'panel-display' }, 'CLICK A BLOCK, THEN CLICK IN NOTES OR BEATS. SPACE PLAYS.');
  const posEl = el('div', { class: 'panel-display snd-clock' }, '001.1');
  const playBtn = btn('▶ Play', 'red', 'Play (Space). With Loop on and a block picked, it plays that block round and round.', () => (playing ? stop() : play()));
  const recBtn = btn('● Record', 'rec', 'Record what you play on the keyboard into the picked block while it loops (R)', () => toggleRec());
  const loopBtn = btn('Loop block', ui.loop ? 'on' : '', 'Play the picked block round and round (off: play the song from the playhead)', () => { ui.loop = !ui.loop; saveUi(); loopBtn.classList.toggle('on', ui.loop); if (playing) { const b = posBeats(); stop(); void play(b); } });
  const clickBtn = btn('Click', ui.click ? 'on' : '', 'A click on every beat while it plays', () => { ui.click = !ui.click; saveUi(); clickBtn.classList.toggle('on', ui.click); });
  const tempo = el('input', { type: 'number', min: 40, max: 220, step: 1, value: tune.bpm, title: 'Tempo, beats a minute' }) as HTMLInputElement;
  tempo.onchange = () => { step('Tempo'); tune.bpm = Math.min(220, Math.max(40, Math.round(+tempo.value || 120))); tempo.value = String(tune.bpm); changed(); };
  const taps: number[] = [];
  const tapBtn = btn('Tap', '', 'Tap four times in time to set the tempo', () => { const t = performance.now(); if (taps.length && t - taps[taps.length - 1] > 2000) taps.length = 0; taps.push(t); if (taps.length >= 3) { const d = (taps[taps.length - 1] - taps[0]) / (taps.length - 1); step('Tempo'); tune.bpm = Math.round(Math.min(220, Math.max(40, 60000 / d))); tempo.value = String(tune.bpm); changed(); } });
  const keySel = el('select', { title: 'The key: notes outside it are greyed in Notes' }) as HTMLSelectElement;
  for (let r = 0; r < 12; r++) for (const sc of ['major', 'minor'] as const) keySel.append(el('option', { value: `${r}:${sc}` }, `${NOTE_NAMES[r]} ${sc}`));
  keySel.value = `${tune.root}:${tune.scale}`;
  keySel.onchange = () => { step('Key'); const [r, sc] = keySel.value.split(':'); tune.root = +r; tune.scale = sc as 'major' | 'minor'; changed(false); };
  const keepBtn = btn('Keep in key', ui.keepKey ? 'on' : '', 'New notes snap to the key (greyed rows are outside it)', () => { ui.keepKey = !ui.keepKey; saveUi(); keepBtn.classList.toggle('on', ui.keepKey); });
  const box = (title: string, ...kids: Node[]) => el('div', { class: 'mus-box' }, el('div', { class: 'mus-title' }, title), ...kids);
  const rollTitle = el('span', {}, 'Notes'), gridTitle = el('span', {}, 'Beats');
  side.append(
    box('Song · double-click for a new block, drag to move, Ctrl+C / Ctrl+V to copy (copies stay linked)', arr,
      el('div', { class: 'keys snd-transport' }, playBtn, btn('■', '', 'Stop and go back to the start of the block or the playhead', () => { stop(); drawAll(); }), recBtn, loopBtn, clickBtn,
        el('span', { class: 'snd-zoom' }, 'Tempo', tempo, tapBtn), el('span', { class: 'snd-zoom' }, 'Key', keySel), keepBtn, el('span', { class: 'snd-gap' }), posEl)),
    el('div', { class: 'mus-box' }, el('div', { class: 'mus-title' }, rollTitle, el('span', { class: 'snd-gap' }),
      el('button', { class: 'nudge', title: 'Show higher notes', onclick: () => { ui.rollLo = Math.min(96, ui.rollLo + 12); saveUi(); drawRoll(); } }, '▲'),
      el('button', { class: 'nudge', title: 'Show lower notes', onclick: () => { ui.rollLo = Math.max(12, ui.rollLo - 12); saveUi(); drawRoll(); } }, '▼')), roll),
    el('div', { class: 'mus-box' }, el('div', { class: 'mus-title' }, gridTitle, el('span', { class: 'snd-gap' }),
      el('button', { class: 'nudge', title: 'Show every drum (or just the main eight)', onclick: () => { ui.moreDrums = !ui.moreDrums; saveUi(); drawGrid(); } }, '±')), grid),
    el('div', { class: 'mus-box' }, el('div', { class: 'mus-title' }, el('span', {}, 'Keyboard · your MIDI keyboard lights up here; no keyboard? click the keys, or the computer keys A to L (Z / X change octave)'), el('span', { class: 'snd-gap' }),
      el('button', { class: 'nudge', title: 'Octave down (Z)', onclick: () => octave(-1) }, '−'), el('button', { class: 'nudge', title: 'Octave up (X)', onclick: () => octave(1) }, '+')), kb),
    statusEl);
  function status(t: string, warn = false) { tabStatus(statusEl, 'MUSIC', t, warn); }
  const octave = (d: number) => { ui.kbLo = Math.max(12, Math.min(96, ui.kbLo + d * 12)); saveUi(); drawKb(); };
  new ResizeObserver(() => drawAll()).observe(side);

  // ---------- canvases ----------
  function fit(c: HTMLCanvasElement, h: number) {
    const dpr = window.devicePixelRatio || 1, w = Math.max(200, c.clientWidth || 800);
    if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); c.style.height = `${h}px`; }
    const g = c.getContext('2d')!; g.setTransform(dpr, 0, 0, dpr, 0, 0); return { g, w, h };
  }
  const LABEL_W = 92;
  const shownBars = () => Math.max(16, tuneBars(tune) + 4);
  const barW = (w: number) => (w - LABEL_W) / shownBars();
  function drawArr() {
    const { g, w, h } = fit(arr, RUL + Math.max(4, tune.insts.length) * ROW + 4), bw = barW(w), bg = css('--lcd-bg'), fg = css('--lcd-text'), acc = css('--accent');
    g.fillStyle = bg; g.fillRect(0, 0, w, h); g.font = '12px monospace';
    for (let b = 0; b <= shownBars(); b++) { const x = LABEL_W + b * bw; g.fillStyle = fg; g.globalAlpha = b % 4 ? 0.12 : 0.3; g.fillRect(x, RUL, 1, h - RUL); g.globalAlpha = 0.9; if (b < shownBars()) g.fillText(String(b + 1), x + 3, 14); }
    g.globalAlpha = 1;
    tune.insts.forEach((i, r) => {
      const y = RUL + r * ROW;
      if (i.id === selInst) { g.fillStyle = fg; g.globalAlpha = 0.08; g.fillRect(0, y, w, ROW); g.globalAlpha = 1; }
      g.fillStyle = i.mute ? fg + '66' : fg; g.fillText(`${i.name}${i.mute ? ' (M)' : i.solo ? ' (S)' : ''}`.slice(0, 12), 4, y + 19);
      for (const pl of i.places) {
        const p = i.patterns.find((x) => x.id === pl.p); if (!p) continue;
        const x = LABEL_W + pl.bar * bw, bwid = p.bars * bw - 3;
        g.fillStyle = colourOf(p.name); g.globalAlpha = i.mute ? 0.4 : 1; g.fillRect(x + 1, y + 3, bwid, ROW - 6); g.globalAlpha = 1;
        // a tiny picture of the notes or hits inside
        g.fillStyle = 'rgba(0,0,0,.45)';
        if (i.kind === 'drums') for (const hh of p.hits) g.fillRect(x + 1 + hh.t / (p.bars * BEATS) * bwid, y + 20, 2, 5);
        else { const ms = p.notes.map((n) => n.m), lo = Math.min(...ms, 60), hi = Math.max(...ms, 61); for (const n of p.notes) g.fillRect(x + 1 + n.t / (p.bars * BEATS) * bwid, y + 22 - (n.m - lo) / Math.max(1, hi - lo) * 14, Math.max(2, n.d / (p.bars * BEATS) * bwid), 2); }
        g.fillStyle = '#000'; g.font = 'bold 11px sans-serif'; g.fillText(`${p.name}${linkedCount(i, p) > 1 ? ' 🔗' : ''}`, x + 5, y + 14); g.font = '12px monospace';
        if (pl.id === selPlace) { g.strokeStyle = acc; g.lineWidth = 2; g.strokeRect(x + 1, y + 2, bwid, ROW - 4); }
      }
    });
    const pb = playing ? posBeats() / BEATS : playBar;
    g.fillStyle = acc; g.fillRect(LABEL_W + pb * bw, 0, 2, h);
    posEl.textContent = `${String(Math.floor(pb) + 1).padStart(3, '0')}.${Math.floor((pb % 1) * BEATS) + 1}`;
  }
  const rollRows = () => 30;
  const synthBlock = () => { const s = placeOf(selPlace); if (s?.i.kind === 'synth') return s; return placeOf(lastSynth); };
  const drumBlock = () => { const s = placeOf(selPlace); if (s?.i.kind === 'drums') return s; return placeOf(lastDrum); };
  function drawRoll() {
    const { g, w, h } = fit(roll, rollRows() * KEY_ROW), sb = synthBlock(), bg = css('--lcd-bg'), fg = css('--lcd-text');
    g.fillStyle = bg; g.fillRect(0, 0, w, h);
    rollTitle.textContent = sb ? `Notes · ${sb.i.name}, block "${sb.p.name}" (${sb.p.bars} bar${sb.p.bars > 1 ? 's' : ''}) · click to add, drag to move, drag the end to lengthen, double-click to delete` : 'Notes · pick a block on an instrument row (not drums) in the Song';
    const hiM = ui.rollLo + rollRows() - 1;
    for (let r = 0; r < rollRows(); r++) {
      const m = hiM - r, black = [1, 3, 6, 8, 10].includes(m % 12), y = r * KEY_ROW;
      g.fillStyle = fg; g.globalAlpha = inKey(tune, m) ? 0.1 : 0.02; g.fillRect(44, y, w - 44, KEY_ROW); g.globalAlpha = 1;
      g.fillStyle = black ? '#111' : '#fff'; g.fillRect(0, y, black ? 28 : 44, KEY_ROW - 1);
      if (m % 12 === 0) { g.fillStyle = '#666'; g.font = '9px sans-serif'; g.fillText(`C${Math.floor(m / 12) - 1}`, 30, y + 10); }
    }
    if (!sb) return;
    const steps = sb.p.bars * BEATS * 4, sw = (w - 44) / steps;
    for (let s = 0; s <= steps; s++) { g.fillStyle = fg; g.globalAlpha = s % 16 === 0 ? 0.45 : s % 4 === 0 ? 0.22 : 0.07; g.fillRect(44 + s * sw, 0, 1, h); }
    g.globalAlpha = 1;
    for (const n of sb.p.notes) {
      const r = hiM - n.m; if (r < 0 || r >= rollRows()) continue;
      g.fillStyle = colourOf(sb.p.name); g.globalAlpha = 0.45 + 0.55 * n.v;
      g.fillRect(44 + n.t * 4 * sw + 1, r * KEY_ROW + 1, Math.max(3, n.d * 4 * sw - 2), KEY_ROW - 2);
      g.globalAlpha = 1; g.strokeStyle = '#000'; g.strokeRect(44 + n.t * 4 * sw + 1, r * KEY_ROW + 1, Math.max(3, n.d * 4 * sw - 2), KEY_ROW - 2);
    }
    playLine(g, sb.pl, sb.p, 44, w, h);
    g.fillStyle = css('--lcd-text'); g.font = '11px sans-serif'; g.fillText(`Greyed rows = outside ${NOTE_NAMES[tune.root]} ${tune.scale}`, w - 190, h - 4);
  }
  function playLine(g: CanvasRenderingContext2D, pl: Place, p: Pattern, x0: number, w: number, h: number) {
    if (!playing) return;
    const b = posBeats() - pl.bar * BEATS; if (b < 0 || b > p.bars * BEATS) return;
    g.fillStyle = css('--accent'); g.fillRect(x0 + b / (p.bars * BEATS) * (w - x0), 0, 2, h);
  }
  const drumRows = (): DrumName[] => (ui.moreDrums ? DRUM_NAMES : MAIN_DRUMS);
  function drawGrid() {
    const db = drumBlock(), rows = drumRows(), { g, w, h } = fit(grid, rows.length * 20 + 6), bg = css('--lcd-bg'), fg = css('--lcd-text');
    g.fillStyle = bg; g.fillRect(0, 0, w, h);
    gridTitle.textContent = db ? `Beats · ${db.i.name}, block "${db.p.name}" · click a square for a hit, right-click for a soft hit` : 'Beats · pick a drums block in the Song';
    if (!db) return;
    const steps = db.p.bars * 16, sw = (w - 90) / steps;
    rows.forEach((d, r) => {
      const y = 3 + r * 20; g.fillStyle = fg; g.font = 'bold 12px sans-serif'; g.fillText(DRUM_LABEL[d], 4, y + 14);
      for (let s = 0; s < steps; s++) {
        const hit = db.p.hits.find((x) => x.drum === d && Math.round(x.t * 4) === s);
        g.fillStyle = hit ? colourOf(db.p.name) : fg; g.globalAlpha = hit ? 0.35 + 0.65 * hit.v : s % 4 === 0 ? 0.16 : 0.08;
        g.fillRect(90 + s * sw + 1, y, Math.max(2, sw - 2), 17); g.globalAlpha = 1;
      }
    });
    playLine(g, db.pl, db.p, 90, w, h);
  }
  const held = new Set<number>();
  const kbKeys = () => { const out: { m: number; black: boolean; x: number; w: number }[] = []; const W = Math.max(200, kb.clientWidth || 800), whites = 21, ww = W / whites; let wi = 0;
    for (let m = ui.kbLo; m < ui.kbLo + 36; m++) { const black = [1, 3, 6, 8, 10].includes(m % 12); if (black) out.push({ m, black, x: wi * ww - ww * 0.3, w: ww * 0.6 }); else { out.push({ m, black, x: wi * ww, w: ww }); wi++; } }
    return out; };
  function drawKb() {
    const { g, w, h } = fit(kb, 96), keys = kbKeys(), i = keyInst();
    g.fillStyle = '#2b2b2b'; g.fillRect(0, 0, w, h);
    for (const k of keys.filter((k) => !k.black)) { g.fillStyle = held.has(k.m) ? '#00ff11' : '#fff'; g.fillRect(k.x + 1, 2, k.w - 2, h - 4); if (k.m % 12 === 0) { g.fillStyle = '#666'; g.font = '10px sans-serif'; g.fillText(`C${Math.floor(k.m / 12) - 1}`, k.x + 4, h - 8); } }
    for (const k of keys.filter((k) => k.black)) { g.fillStyle = held.has(k.m) ? '#0a0' : '#111'; g.fillRect(k.x, 2, k.w, h * 0.6); }
    if (i?.kind === 'drums') { g.fillStyle = '#000'; g.font = '10px sans-serif'; keys.filter((k) => !k.black).forEach((k, j) => { const d = DRUM_NAMES[j]; if (d) g.fillText(DRUM_LABEL[d].slice(0, 6), k.x + 3, 16); }); }
  }
  function drawAll() { drawArr(); drawRoll(); drawGrid(); drawKb(); }

  // ---------- mouse: song ----------
  type ADrag = { kind: 'move' | 'size'; pid: string; dx: number; was: string } | null;
  let adrag: ADrag = null;
  const pos = (c: HTMLCanvasElement, e: MouseEvent) => { const r = c.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  function arrHit(x: number, y: number) {
    const r = Math.floor((y - RUL) / ROW), i = tune.insts[r]; if (!i) return null;
    const bw = barW(arr.clientWidth), bar = (x - LABEL_W) / bw;
    for (const pl of [...i.places].reverse()) { const p = i.patterns.find((q) => q.id === pl.p)!; if (bar >= pl.bar && bar < pl.bar + p.bars) return { i, pl, p, edge: x > LABEL_W + (pl.bar + p.bars) * bw - 7, bar }; }
    return { i, pl: null, p: null, edge: false, bar };
  }
  arr.addEventListener('mousedown', (e) => {
    const { x, y } = pos(arr, e);
    if (y < RUL) { playBar = Math.max(0, Math.floor((x - LABEL_W) / barW(arr.clientWidth))); if (playing) { stop(); void play(); } drawAll(); return; }
    const h = arrHit(x, y); if (!h) return;
    selInst = h.i.id;
    if (h.pl) {
      pick(h.pl.id);
      adrag = { kind: h.edge ? 'size' : 'move', pid: h.pl.id, dx: h.bar - h.pl.bar, was: JSON.stringify(tune) };
    } else { selPlace = ''; buildConsole(); }
    drawAll();
  });
  arr.addEventListener('dblclick', (e) => {
    const { x, y } = pos(arr, e), h = arrHit(x, y); if (!h || h.pl) return;
    newBlock(h.i, Math.max(0, Math.floor(h.bar)));
  });
  arr.addEventListener('mousemove', (e) => { if (adrag) return; const { x, y } = pos(arr, e), h = y >= RUL ? arrHit(x, y) : null; arr.style.cursor = y < RUL ? 'text' : h?.pl ? (h.edge ? 'ew-resize' : 'grab') : 'copy'; });
  window.addEventListener('mousemove', (e) => {
    if (!adrag) return; const s = placeOf(adrag.pid); if (!s) return;
    const bar = (pos(arr, e).x - LABEL_W) / barW(arr.clientWidth);
    if (adrag.kind === 'move') s.pl.bar = Math.max(0, Math.round(bar - adrag.dx));
    else s.p.bars = Math.max(1, Math.min(32, Math.round(bar - s.pl.bar)));
    drawAll();
  });
  window.addEventListener('mouseup', () => {
    if (!adrag) return; const d = adrag; adrag = null;
    if (JSON.stringify(tune) !== d.was) { hist.undo.push({ label: d.kind === 'move' ? 'Moved a block' : 'Changed a block\'s length', s: d.was }); hist.redo.length = 0; histUI.fill(); changed(); buildConsole(); }
  });
  function pick(pid: string) {
    selPlace = pid; const s = placeOf(pid); if (!s) return;
    selInst = s.i.id; if (s.i.kind === 'synth') lastSynth = pid; else lastDrum = pid;
    if (s.i.kind === 'synth' && s.p.notes.length) { const lo = Math.min(...s.p.notes.map((n) => n.m)), hi = Math.max(...s.p.notes.map((n) => n.m)); if (lo < ui.rollLo || hi > ui.rollLo + rollRows() - 1) ui.rollLo = Math.max(12, Math.floor((lo + hi) / 2 / 12) * 12 - 12); }
    buildConsole();
    if (playing && ui.loop) { stop(); void play(); }
  }
  function newBlock(i: Inst, bar: number) {
    // name it after what other instruments have at that bar (so a new Bass block in the Chorus is a "Chorus")
    const other = tune.insts.flatMap((j) => j.places.map((pl) => ({ pl, p: j.patterns.find((q) => q.id === pl.p)! }))).find((o) => bar >= o.pl.bar && bar < o.pl.bar + o.p.bars);
    step(`New block on ${i.name}`);
    const p: Pattern = { id: uid('p'), name: other?.p.name ?? 'Verse', bars: other ? Math.max(1, other.p.bars - (bar - other.pl.bar)) : 2, notes: [], hits: [] };
    i.patterns.push(p); const pl: Place = { id: uid('b'), p: p.id, bar }; i.places.push(pl);
    pick(pl.id); changed();
  }
  function copyBlock() { const s = placeOf(selPlace); if (!s) return status('Pick a block first.', true); clipboard = { inst: s.i.id, p: s.p.id }; status(`COPIED "${s.p.name}" · Ctrl+V puts a linked copy after it`); }
  function pasteBlock() {
    if (!clipboard) return status('Copy a block first (Ctrl+C).', true);
    const i = inst(clipboard.inst), p = i?.patterns.find((q) => q.id === clipboard!.p); if (!i || !p) return;
    const sel = placeOf(selPlace);
    let bar = sel && sel.i === i ? sel.pl.bar + sel.p.bars : playBar;
    while (i.places.some((pl) => { const q = i.patterns.find((x) => x.id === pl.p)!; return bar < pl.bar + q.bars && bar + p.bars > pl.bar; })) bar++;
    step(`Pasted "${p.name}"`);
    const pl: Place = { id: uid('b'), p: p.id, bar }; i.places.push(pl); pick(pl.id); changed();
  }
  function deleteBlock() {
    const s = placeOf(selPlace); if (!s) return;
    step(`Deleted a "${s.p.name}" block`);
    s.i.places = s.i.places.filter((x) => x.id !== s.pl.id);
    if (!s.i.places.some((x) => x.p === s.p.id)) s.i.patterns = s.i.patterns.filter((x) => x.id !== s.p.id);
    selPlace = ''; fixSel(); changed(); buildConsole();
  }
  function makeOwn() {
    const s = placeOf(selPlace); if (!s) return;
    if (linkedCount(s.i, s.p) < 2) return status('This block is already its own.');
    step('Made a block its own');
    const p: Pattern = { ...JSON.parse(JSON.stringify(s.p)), id: uid('p') };
    s.i.patterns.push(p); s.pl.p = p.id; changed(); buildConsole();
    status(`"${p.name}" here is now its own: changing it won't change the others.`);
  }

  // ---------- mouse: notes ----------
  type NDrag = { kind: 'move' | 'size'; note: { t: number; d: number; m: number; v: number }; dt: number; was: string; fresh: boolean } | null;
  let ndrag: NDrag = null;
  const rollAt = (e: MouseEvent) => {
    const sb = synthBlock(); if (!sb) return null;
    const { x, y } = pos(roll, e), steps = sb.p.bars * BEATS * 4, sw = (roll.clientWidth - 44) / steps;
    return { sb, beat: Math.max(0, (x - 44) / sw / 4), m: ui.rollLo + rollRows() - 1 - Math.floor(y / KEY_ROW), sw, x };
  };
  const q = (b: number) => (ui.quant ? Math.round(b * ui.quant) / ui.quant : b);
  const qFloor = (b: number) => (ui.quant ? Math.floor(b * ui.quant) / ui.quant : b);
  function snapKey(m: number) { if (!ui.keepKey || inKey(tune, m)) return m; return inKey(tune, m + 1) ? m + 1 : m - 1; }
  roll.addEventListener('contextmenu', (e) => e.preventDefault());
  roll.addEventListener('mousedown', (e) => {
    const a = rollAt(e); if (!a) return status('Pick a block on an instrument (not drums) in the Song first.', true);
    if (a.x < 44) { monitorOn(a.m, ui.vel); setTimeout(() => monitorOff(a.m), 300); return; }
    const was = JSON.stringify(tune), notes = a.sb.p.notes;
    const hit = [...notes].reverse().find((n) => n.m === a.m && a.beat >= n.t && a.beat <= n.t + n.d);
    if (hit && (e.button === 2)) { step('Deleted a note'); a.sb.p.notes = notes.filter((n) => n !== hit); changed(); return; }
    if (hit) { const nearEnd = (hit.t + hit.d - a.beat) * 4 * a.sw < 7; ndrag = { kind: nearEnd ? 'size' : 'move', note: hit, dt: a.beat - hit.t, was, fresh: false }; monitorOn(hit.m, hit.v); setTimeout(() => monitorOff(hit.m), 250); return; }
    if (e.button !== 0) return;
    const m = snapKey(a.m), n = { t: qFloor(a.beat), d: lastLen, m, v: ui.vel };
    if (n.t >= a.sb.p.bars * BEATS) return;
    notes.push(n); ndrag = { kind: 'size', note: n, dt: 0, was, fresh: true };
    monitorOn(m, ui.vel); setTimeout(() => monitorOff(m), 250); drawRoll();
  });
  roll.addEventListener('dblclick', (e) => {
    const a = rollAt(e); if (!a) return;
    const hit = a.sb.p.notes.find((n) => n.m === a.m && a.beat >= n.t && a.beat <= n.t + n.d);
    if (hit) { step('Deleted a note'); a.sb.p.notes = a.sb.p.notes.filter((n) => n !== hit); changed(); }
  });
  roll.addEventListener('mousemove', (e) => {
    const a = rollAt(e); if (!a) return;
    if (!ndrag) { const hit = a.sb.p.notes.find((n) => n.m === a.m && a.beat >= n.t && a.beat <= n.t + n.d); roll.style.cursor = hit ? ((hit.t + hit.d - a.beat) * 4 * a.sw < 7 ? 'ew-resize' : 'grab') : 'crosshair'; }
  });
  window.addEventListener('mousemove', (e) => {
    if (!ndrag) return; const a = rollAt(e); if (!a) return;
    const len = a.sb.p.bars * BEATS, n = ndrag.note;
    if (ndrag.kind === 'size') n.d = Math.max(ui.quant ? 1 / ui.quant : 0.05, Math.min(len - n.t, q(a.beat) - n.t || (ui.quant ? 1 / ui.quant : 0.05)));
    else { n.t = Math.max(0, Math.min(len - n.d, qFloor(a.beat - ndrag.dt + (ui.quant ? 0.5 / ui.quant : 0)))); const m = snapKey(a.m); if (m !== n.m) { n.m = m; monitorOn(m, n.v); setTimeout(() => monitorOff(m), 200); } }
    drawRoll();
  });
  window.addEventListener('mouseup', () => {
    if (!ndrag) return; const d = ndrag; ndrag = null;
    if (JSON.stringify(tune) === d.was) return;
    if (d.kind === 'size') lastLen = d.note.d;
    hist.undo.push({ label: d.fresh ? 'Added a note' : d.kind === 'move' ? 'Moved a note' : 'Changed a note\'s length', s: d.was }); hist.redo.length = 0; histUI.fill(); changed();
  });

  // ---------- mouse: beats ----------
  grid.addEventListener('contextmenu', (e) => e.preventDefault());
  grid.addEventListener('mousedown', (e) => {
    const db = drumBlock(); if (!db) return status('Pick a drums block in the Song first.', true);
    const { x, y } = pos(grid, e), rows = drumRows(), r = Math.floor((y - 3) / 20), d = rows[r]; if (!d || x < 90) { if (d) monitorDrum(d, 0.9); return; }
    const steps = db.p.bars * 16, s = Math.floor((x - 90) / ((grid.clientWidth - 90) / steps)); if (s < 0 || s >= steps) return;
    const hit = db.p.hits.find((hh) => hh.drum === d && Math.round(hh.t * 4) === s);
    step(hit ? `Removed a ${DRUM_LABEL[d]}` : `Added a ${DRUM_LABEL[d]}`);
    if (hit) db.p.hits = db.p.hits.filter((hh) => hh !== hit);
    else { const v = e.button === 2 ? 0.5 : 0.9; db.p.hits.push({ t: s / 4, drum: d, v }); monitorDrum(d, v, db.i.kit); }
    changed();
  });

  // ---------- live notes (what you hear while you click and play) ----------
  let actx: AudioContext | null = null;
  const live = new Map<number, { src: AudioBufferSourceNode; g: GainNode; release: number }>();
  const audio = () => { actx ??= new AudioContext({ sampleRate: SR }); if (actx.state === 'suspended') void actx.resume(); return actx; };
  const toBuf = (chs: Float64Array[]) => { const c = audio(), b = c.createBuffer(2, chs[0].length, SR); for (let i = 0; i < 2; i++) b.copyToChannel(Float32Array.from(chs[Math.min(i, chs.length - 1)]), i); return b; };
  const keyInst = () => { const s = placeOf(selPlace); return s?.i ?? inst(); };
  let dspec: ReturnType<typeof drumSpec> | null = null;
  function monitorDrum(d: DrumName, v: number, kit?: DrumKit) {
    const i = keyInst(); dspec ??= drumSpec();
    const x = drumHit(kit ?? i?.kit ?? 'linn', d, v, dspec, 7, 0);
    const c = audio(), s = c.createBufferSource(), g = c.createGain(); s.buffer = toBuf([x]); g.gain.value = 10 ** ((i?.gainDb ?? 0) / 20) * 0.8; s.connect(g).connect(c.destination); s.start();
  }
  function monitorOn(m: number, v: number) {
    const i = keyInst(); if (!i) return;
    if (i.kind === 'drums') { const d = DRUM_NAMES[kbKeys().filter((k) => !k.black).findIndex((k) => k.m === m)] ?? 'kick'; monitorDrum(d, v); return; }
    const raw = PATCHES[i.patch ?? '']; if (!raw) return;
    const p = shapePatch(raw, i.shape), x = renderNote(p, m, v, 3, 11);
    const c = audio(), s = c.createBufferSource(), g = c.createGain(); s.buffer = toBuf([x]); g.gain.value = 10 ** (i.gainDb / 20) * 0.9; s.connect(g).connect(c.destination); s.start();
    monitorOff(m); live.set(m, { src: s, g, release: p.kind === 'fm' ? Math.max(...p.ops.map((o) => o.env.release)) : p.kind === 'ana' ? p.aenv.release : p.env.release });
  }
  function monitorOff(m: number) {
    const n = live.get(m); if (!n || !actx) return; live.delete(m);
    const t = actx.currentTime; n.g.gain.setTargetAtTime(0, t, Math.max(0.01, n.release / 4)); n.src.stop(t + n.release + 0.3);
  }

  // ---------- keyboard input: on-screen, computer keys, MIDI ----------
  const recHeld = new Map<number, { beat: number; v: number }>();
  function noteOn(m: number, v: number) {
    if (held.has(m)) return; held.add(m); drawKb(); monitorOn(m, v);
    if (rec && playing) recHeld.set(m, { beat: posBeats(), v });
  }
  function noteOff(m: number) {
    if (!held.delete(m)) return; drawKb(); monitorOff(m);
    const r = recHeld.get(m); if (!r) return; recHeld.delete(m);
    const s = placeOf(selPlace); if (!s) return;
    const len = s.p.bars * BEATS, start = (((r.beat - s.pl.bar * BEATS) % len) + len) % len;
    let end = posBeats() - r.beat; if (end <= 0) end += len;
    const t = ui.quant ? Math.round(start * ui.quant) / ui.quant % len : start, d = Math.max(ui.quant ? 1 / ui.quant : 0.05, ui.quant ? Math.round(end * ui.quant) / ui.quant : end);
    if (!recStepTaken) { step(`Recorded into "${s.p.name}"`); recStepTaken = true; }
    if (s.i.kind === 'drums') { const dn = DRUM_NAMES[kbKeys().filter((k) => !k.black).findIndex((k) => k.m === m)] ?? 'kick'; s.p.hits.push({ t, drum: dn, v: r.v }); }
    else s.p.notes.push({ t, d: Math.min(d, len - t), m, v: r.v });
    keep(); drawRoll(); drawGrid(); drawArr(); pendingRender = true;
  }
  let pendingRender = false, recStepTaken = false;
  kb.addEventListener('mousedown', (e) => {
    const { x, y } = pos(kb, e), keys = kbKeys();
    const k = (y < 96 * 0.6 ? keys.find((k) => k.black && x >= k.x && x <= k.x + k.w) : undefined) ?? keys.find((k) => !k.black && x >= k.x && x <= k.x + k.w);
    if (!k) return; noteOn(k.m, ui.vel);
    const up = () => { noteOff(k.m); window.removeEventListener('mouseup', up); }; window.addEventListener('mouseup', up);
  });
  window.addEventListener('keydown', (e) => {
    if (root.hidden || (e.target as HTMLElement)?.closest?.('input, select, textarea')) return;
    const mod = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
    if (e.code === 'Space') { e.preventDefault(); if (playing) stop(); else void play(); return; }
    if (mod && k === 'z' && !e.shiftKey) { e.preventDefault(); if (hist.back()) histUI.fill(); return; }
    if (mod && (k === 'y' || (k === 'z' && e.shiftKey))) { e.preventDefault(); if (hist.forward()) histUI.fill(); return; }
    if (mod && k === 'c') { e.preventDefault(); copyBlock(); return; }
    if (mod && k === 'v') { e.preventDefault(); pasteBlock(); return; }
    if (mod) return;
    if (e.key === 'Delete') { e.preventDefault(); deleteBlock(); return; }
    if (k === 'z') { octave(-1); return; } if (k === 'x') { octave(1); return; }
    if (k === 'r' && !e.repeat) { toggleRec(); return; }
    const i = KEYMAP.indexOf(k); if (i >= 0 && !e.repeat) { e.preventDefault(); noteOn(ui.kbLo + 12 + i, ui.vel); }
  });
  window.addEventListener('keyup', (e) => { const i = KEYMAP.indexOf(e.key.toLowerCase()); if (i >= 0) noteOff(ui.kbLo + 12 + i); });
  let midiName = 'No MIDI keyboard found (plug one in, then press Look again)';
  async function connectMidi() {
    const nav = navigator as Navigator & { requestMIDIAccess?: () => Promise<MIDIAccess> };
    if (!nav.requestMIDIAccess) { midiName = 'This browser has no MIDI (the desktop app does)'; buildConsole(); return; }
    try {
      const acc = await nav.requestMIDIAccess(), names: string[] = [];
      acc.inputs.forEach((inp) => { names.push(inp.name ?? 'MIDI input'); inp.onmidimessage = (ev: MIDIMessageEvent) => {
        const [s, d1, d2] = ev.data ?? []; const cmd = s & 0xf0;
        if (cmd === 0x90 && d2 > 0) noteOn(d1, d2 / 127); else if (cmd === 0x80 || (cmd === 0x90 && d2 === 0)) noteOff(d1);
      }; });
      midiName = names.length ? `${names.join(', ')} ✓ connected` : 'No MIDI keyboard found (plug one in, then press Look again)';
      acc.onstatechange = () => { void connectMidi(); };
    } catch (e) { midiName = `MIDI not allowed: ${(e as Error).message}`; }
    buildConsole();
  }

  // ---------- playing the tune ----------
  let src: AudioBufferSourceNode | null = null, buf: AudioBuffer | null = null, playing = false, startAt = 0, loopA = 0, loopB = 0, fromSec = 0, rec = false, nextClick = 0;
  const posBeats = () => {
    if (!playing || !actx) return playBar * BEATS;
    let t = Math.max(0, actx.currentTime - startAt) + fromSec; // the first 30 ms after Play are still before the start
    if (loopB > loopA && t >= loopB) t = loopA + ((t - loopA) % (loopB - loopA));
    return t / spb();
  };
  async function play(atBeat?: number) {
    if (rendering) await rendering;
    const chs = await render(); if (!chs) return;
    const c = audio(); buf ??= toBuf(chs);
    const s = placeOf(selPlace);
    if (ui.loop && s) { loopA = s.pl.bar * BEATS * spb(); loopB = (s.pl.bar + s.p.bars) * BEATS * spb(); }
    else { loopA = loopB = 0; }
    fromSec = atBeat !== undefined ? atBeat * spb() : loopB > loopA ? loopA : playBar * BEATS * spb();
    if (!(fromSec >= 0) || fromSec >= buf.duration - 0.01) fromSec = 0;
    src = c.createBufferSource(); src.buffer = buf;
    if (loopB > loopA) { src.loop = true; src.loopStart = loopA; src.loopEnd = Math.min(loopB, buf.duration); }
    src.connect(c.destination);
    startAt = c.currentTime + 0.03; src.start(startAt, fromSec);
    const me = src; src.onended = () => { if (src === me) { playing = false; src = null; playBtn.textContent = '▶ Play'; playBtn.classList.remove('on'); drawAll(); } };
    playing = true; nextClick = Math.ceil(posBeats()); playBtn.textContent = '■ Stop'; playBtn.classList.add('on');
    const tick = () => {
      if (!playing) return;
      if (ui.click && actx) {   // the click: a short pip on every beat, scheduled a little ahead
        const b = posBeats();
        if (nextClick < b - 1 || nextClick > b + 2) nextClick = Math.ceil(b);
        while (nextClick < b + 0.25) {
          const when = actx.currentTime + (nextClick - b) * spb();
          if (when >= actx.currentTime) { const o = actx.createOscillator(), g = actx.createGain(); o.frequency.value = nextClick % BEATS === 0 ? 1500 : 1000; g.gain.setValueAtTime(0.18, when); g.gain.exponentialRampToValueAtTime(0.001, when + 0.04); o.connect(g).connect(actx.destination); o.start(when); o.stop(when + 0.05); }
          nextClick++;
        }
      }
      drawArr(); drawRoll(); drawGrid();
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }
  function stop() {
    if (src) { const s = src; src = null; try { s.stop(); } catch { /* */ } }
    playing = false; playBtn.textContent = '▶ Play'; playBtn.classList.remove('on');
    if (pendingRender) { pendingRender = false; recStepTaken = false; changed(); }
  }
  function toggleRec() {
    if (!placeOf(selPlace)) return status('Pick the block to record into first (click it in the Song).', true);
    rec = !rec; recBtn.classList.toggle('on', rec); recBtn.textContent = rec ? '● Recording' : '● Record';
    if (rec) { recStepTaken = false; if (!ui.loop) { ui.loop = true; loopBtn.classList.add('on'); } if (!playing) void play(); status('RECORDING · play your keyboard; it loops the block. Press R or Record again to stop.'); }
    else status('Recording stopped.');
  }

  // ---------- the console ----------
  const tuneIn = el('input', { type: 'file', accept: '.json', hidden: true, onchange: async () => { const f = tuneIn.files?.[0]; tuneIn.value = ''; if (!f) return; try { const t = cleanTune(JSON.parse(await f.text())); if (!t) throw new Error('not a tune file'); step('Opened a tune'); tune = t; fixSel(); tempo.value = String(tune.bpm); keySel.value = `${tune.root}:${tune.scale}`; changed(); buildConsole(); status(`OPENED · ${tune.name}`); } catch (e) { status(`COULD NOT OPEN · ${(e as Error).message}`, true); } } }) as HTMLInputElement;
  function buildConsole() {
    const i = inst(), s = placeOf(selPlace);
    const shapeSlider = (label: string, k: keyof Shape, help: string) => slider(label, '', 0, 1, 0.05, () => inst()?.shape[k] ?? 0.5, (v) => { const x = inst(); if (x) { x.shape[k] = v; changed(); } }, help, () => stepOnce(`${label} on ${inst()?.name}`));
    const instOpts: [string, string][] = i?.kind === 'drums' ? (Object.keys(KIT_NAMES) as DrumKit[]).map((k) => [k, KIT_NAMES[k]]) : PATCH_NAMES.map((n) => [n, n]);
    const band = el('fieldset', { 'data-dock': 'left' }, el('legend', {}, 'Band'),
      ...tune.insts.map((x, r) => {
        const lv = el('input', { type: 'range', min: -40, max: 6, step: 0.5, value: x.gainDb, title: `${x.name} level (dB)` }) as HTMLInputElement;
        lv.oninput = () => { stepOnce(`${x.name} level`); x.gainDb = +lv.value; changed(); };
        const t = (lbl: string, on: () => boolean, flip: () => void, help: string) => { const b = btn(lbl, on() ? 'on' : '', help, () => { step(help); flip(); b.classList.toggle('on', on()); changed(); }); return b; };
        return el('div', { class: 'mus-inst' + (x.id === selInst ? ' sel' : ''), onmousedown: (e: Event) => { if ((e.target as HTMLElement).closest('input, button')) return; selInst = x.id; const pl = x.places[0]; if (pl) pick(pl.id); else buildConsole(); drawAll(); } },
          el('div', { class: 'mus-ico' }, ROLE_ICON[x.role]),
          el('div', {}, el('b', {}, x.name), el('div', { class: 'small' }, x.kind === 'drums' ? KIT_NAMES[x.kit ?? 'linn'] : x.patch ?? ''),
            el('div', { class: 'snd-head-keys' }, t('M', () => x.mute, () => { x.mute = !x.mute; }, `Mute ${x.name}`), t('S', () => x.solo, () => { x.solo = !x.solo; }, `Solo ${x.name}`),
              r > 0 ? btn('▲', '', 'Move up', () => { step('Moved an instrument'); tune.insts.splice(r - 1, 0, tune.insts.splice(r, 1)[0]); changed(); buildConsole(); }) : el('span'), lv)));
      }),
      (() => { const add = el('select', { title: 'Add an instrument to the band' }) as HTMLSelectElement; add.append(el('option', { value: '' }, '+ Add instrument…'), ...(Object.keys(ROLE_NAME) as Role[]).map((r) => el('option', { value: r }, `${ROLE_ICON[r]} ${ROLE_NAME[r]}`)));
        add.onchange = () => { const r = add.value as Role; if (!r) return; step(`Added ${ROLE_NAME[r]}`); const x = newInst(r, tune.era); if (r === 'other') x.patch = 'FM Bells'; tune.insts.push(x); selInst = x.id; newBlock(x, playBar); buildConsole(); }; return add; })(),
      i ? btn(`Remove ${i.name}`, 'dark', 'Take this instrument out of the band (Undo brings it back)', () => { step(`Removed ${i.name}`); tune.insts = tune.insts.filter((x) => x !== i); fixSel(); changed(); buildConsole(); }) : el('span'),
      el('div', { class: 'hint small' }, 'Every instrument is our own model of a period machine (DX7-type FM, Juno-type analogue, Linn / 808 / 909 / SP-1200-type drums). No samples are copied.'));
    con.replaceChildren(
      band,
      i ? el('fieldset', {}, el('legend', {}, `Sound of: ${i.name}`),
        choice(i.kind === 'drums' ? 'Drum machine' : 'Instrument', instOpts, () => (i.kind === 'drums' ? i.kit ?? 'linn' : i.patch ?? PATCH_NAMES[0]), (v) => { step(`${i.name}: ${v}`); if (i.kind === 'drums') i.kit = v as DrumKit; else i.patch = v; changed(); buildConsole(); }, 'Which machine plays this part'),
        el('label', { class: 'f', title: 'The instrument\'s name in the band' }, 'Name', (() => { const n = el('input', { type: 'text', value: i.name }) as HTMLInputElement; n.onchange = () => { step('Renamed an instrument'); i.name = n.value.slice(0, 20) || ROLE_NAME[i.role]; changed(); buildConsole(); }; return n; })()),
        ...(i.kind === 'synth' ? [shapeSlider('Fade in', 'attack', 'How slowly each note fades in (left: instant, right: slow swell)'),
          shapeSlider('Sustain', 'sustain', 'How much a held note keeps sounding (left: dies away like a pluck, right: holds like an organ)'),
          shapeSlider('Fade out', 'release', 'How long a note rings after you let go')] : []),
        shapeSlider('Bright', 'bright', 'Dark to bright'),
        slider('Room', '', 0, 0.8, 0.05, () => inst()?.room ?? 0, (v) => { const x = inst(); if (x) { x.room = v; changed(); } }, 'Dry to a big reverb (the era\'s reverb unit)', () => stepOnce(`Room on ${inst()?.name}`)),
        shapeSlider('Tape', 'tape', 'Clean to worn tape (saturation and hiss)'),
        i.kind === 'synth' ? el('div', { class: 'keys chips' }, ...SHAPE_PRESETS.map((pr) => btn(pr.name, '', pr.help, () => { step(`${i.name}: ${pr.name}`); i.shape = { ...i.shape, ...pr.s }; changed(); buildConsole(); }))) : el('span'),
        slider('Pan', 'L-R', -1, 1, 0.05, () => inst()?.pan ?? 0, (v) => { const x = inst(); if (x) { x.pan = v; changed(); } }, 'Left to right', () => stepOnce(`Pan on ${inst()?.name}`)),
        btn('Reset sound', 'dark', 'Put this instrument\'s fades, bright, room, tape, pan and level back to how a new one starts. Its instrument, name and notes stay.', () => {
          step(`Reset ${i.name}`); const d = newInst(i.role, tune.era); i.shape = { ...d.shape }; i.room = d.room; i.pan = d.pan; i.gainDb = d.gainDb; changed(); buildConsole(); }))
        : el('fieldset', {}, el('legend', {}, 'Sound'), el('div', { class: 'hint' }, 'Add an instrument to the band.')),
      el('fieldset', {}, el('legend', {}, 'Block'),
        s ? el('div', {}, el('label', { class: 'f' }, 'Name', (() => { const n = el('select', {}) as HTMLSelectElement; for (const nm of [...new Set([...SECTION_NAMES, s.p.name])]) n.append(el('option', { value: nm }, nm)); n.value = s.p.name; n.onchange = () => { step('Renamed a block'); s.p.name = n.value; changed(false); }; return n; })()),
          slider('Length', 'bars', 1, 32, 1, () => placeOf(selPlace)?.p.bars ?? 1, (v) => { const x = placeOf(selPlace); if (x) { x.p.bars = v; changed(); } }, 'How many bars the block lasts (every linked copy changes)', () => stepOnce('Block length')),
          el('div', { class: 'hint small' }, linkedCount(s.i, s.p) > 1 ? `🔗 Linked: ${linkedCount(s.i, s.p)} copies share these notes. Change one and they all change.` : 'This block is its own.'),
          el('div', { class: 'keys two' }, btn('Copy (Ctrl+C)', 'dark', 'Copy this block', copyBlock), btn('Paste (Ctrl+V)', 'dark', 'A linked copy after it', pasteBlock),
            btn('Make this one its own', 'dark', 'Unlink this copy so its notes can be different', makeOwn), btn('Delete (Del)', 'dark', 'Take this block off the song', deleteBlock),
            btn('Clear notes', 'dark', 'Empty this block', () => { step('Cleared a block'); s.p.notes = []; s.p.hits = []; changed(); })))
          : el('div', { class: 'hint' }, 'Click a block in the Song to pick it. Double-click an empty space on an instrument\'s row for a new block.'),
        el('label', { class: 'f', title: 'New and recorded notes land on this grid' }, 'Fix timing', chips([['4', '1/16'], ['2', '1/8'], ['0', 'Off']], () => String(ui.quant) as '4' | '2' | '0', (v) => { ui.quant = +v as 0 | 2 | 4; saveUi(); })),
        slider('Note loudness', '', 0.1, 1, 0.05, () => ui.vel, (v) => { ui.vel = v; saveUi(); }, 'How hard new notes are played (velocity)')),
      el('fieldset', {}, el('legend', {}, 'Era'),
        chips(ERA_PICKS, () => tune.era, (v) => { step(`Era: ${v}`); applyEra(tune, v as EraPick); tempo.value = String(tune.bpm); changed(); buildConsole(); }),
        el('div', { class: 'hint small' }, `${eraBand(tune.era).about} Picking an era swaps every instrument for that era's machine (by its job: bass, pad, keys...). Your notes stay. You can still pick any instrument by hand.`),
        btn(`Use ${eraBand(tune.era).bpm} bpm (the era's usual tempo)`, 'dark', 'Set the tempo the library uses for this era', () => { step('Tempo'); tune.bpm = eraBand(tune.era).bpm; tempo.value = String(tune.bpm); changed(); })),
      el('fieldset', {}, el('legend', {}, 'MIDI keyboard'),
        el('div', { class: 'hint' }, midiName),
        btn('Look for MIDI keyboards', 'dark', 'Connect any MIDI keyboard plugged into this computer', () => void connectMidi()),
        el('div', { class: 'hint small' }, 'Play along while a block loops, press Record (R) to keep what you play. Wrong note? Drag it in Notes or press Undo.')),
      el('fieldset', {}, el('legend', {}, 'Send it'),
        el('label', { class: 'f' }, 'Format', chips([['mp3', 'MP3'], ['wav', 'WAV']], () => ui.fmt, (v) => { ui.fmt = v; saveUi(); })),
        el('div', { class: 'keys two' },
          btn('To SOUND', 'red', 'Put the finished tune on the SOUND tab\'s MUSIC track at its playhead', () => void toSound()),
          btn('To EDIT', 'dark', 'Save the tune and put it on the EDIT tab\'s sound track (desktop app)', () => void toEdit()),
          btn('Export', 'dark', 'Save the tune as MP3 or WAV', () => void exportAudio()),
          btn('Export MIDI', 'dark', 'Save the notes as a MIDI file for Cakewalk or any music program (drums on channel 10)', () => void exportMidi()))),
      el('fieldset', {}, el('legend', {}, 'Tune'),
        el('label', { class: 'f' }, 'Name', (() => { const n = el('input', { type: 'text', value: tune.name }) as HTMLInputElement; n.onchange = () => { tune.name = n.value.slice(0, 40) || 'My tune'; keep(); }; return n; })()),
        el('div', { class: 'keys col3' },
          btn('New', 'dark', 'Start a new tune (Undo brings this one back)', () => { step('New tune'); tune = newTune(tune.era); fixSel(); selPlace = tune.insts[0].places[0].id; tempo.value = String(tune.bpm); changed(); buildConsole(); }),
          btn('Save', 'dark', 'Save the tune as a file', () => void saveTune()),
          btn('Open', 'dark', 'Open a saved tune', () => tuneIn.click())),
        el('div', { class: 'hint small' }, 'Your tune is also kept automatically between sessions.'), tuneIn),
      el('fieldset', {}, el('legend', {}, 'History'), histUI.list, histUI.foot));
    histUI.fill(); drawAll();
  }

  // ---------- send and export ----------
  async function mixed(): Promise<Float64Array[] | null> { const c = await render(); if (!c) status('Nothing to send yet.', true); return c; }
  async function toSound() { const c = await mixed(); if (!c) return; status(await sendToSound({ name: tune.name, rate: SR, channels: c.map((x) => x.slice()) })); }
  async function toEdit() {
    const c = await mixed(); if (!c) return;
    if (!bridge) return status('Sending to the EDIT tab needs the desktop app. Use Export, then add the file in EDIT.', true);
    const nm = `${safeName(tune.name)}_${stamp()}.wav`;
    const where = await saveOut(new Blob([writeWav({ rate: SR, channels: c }, 24, 1)], { type: 'audio/wav' }), nm, { name: 'WAV sound', extensions: ['wav'] }); if (!where) return;
    status(await addToEdit({ kind: 'sound', name: nm, path: where, frames: Math.max(1, Math.round(c[0].length / SR * 25)), audio: true, note: 'MUSIC tab' }));
  }
  async function exportAudio() {
    const c = await mixed(); if (!c) return;
    const base = `${safeName(tune.name)}_${stamp()}`;
    if (ui.fmt === 'mp3' && bridge?.encodeMp3) {
      const out = await exportPath(`${base}.mp3`, { name: 'MP3 sound', extensions: ['mp3'] }); if (!out) return;
      const r = await bridge.encodeMp3({ out, wav: writeWav({ rate: SR, channels: c }, 16, 1) });
      return status(r.ok ? `SAVED · ${out}` : `MP3 FAILED · ${r.error}`, !r.ok);
    }
    const where = await saveOut(new Blob([writeWav({ rate: SR, channels: c }, 16, 1)], { type: 'audio/wav' }), `${base}.wav`, { name: 'WAV sound', extensions: ['wav'] });
    if (where) status(`SAVED · ${where}${ui.fmt === 'mp3' ? ' (WAV: MP3 needs the desktop app)' : ''}`);
  }
  async function exportMidi() { const where = await saveOut(new Blob([toMidi(tune)], { type: 'audio/midi' }), `${safeName(tune.name)}.mid`, { name: 'MIDI file', extensions: ['mid'] }); if (where) status(`SAVED · ${where} · open it in Cakewalk and pick any instruments there`); }
  async function saveTune() { const where = await saveOut(new Blob([JSON.stringify(tune)], { type: 'application/json' }), `${safeName(tune.name)}.tune.json`, { name: 'Tune', extensions: ['json'] }); if (where) status(`SAVED · ${where}`); }

  // ---------- a library jingle from SOUND ----------
  onMusic(async ({ name, song }) => {
    step(`Opened ${name}`); stop();
    tune = fromSong(song, name); fixSel(); selPlace = tune.insts[0]?.places[0]?.id ?? ''; selInst = tune.insts[0]?.id ?? '';
    lastSynth = tune.insts.find((x) => x.kind === 'synth')?.places[0]?.id ?? ''; lastDrum = tune.insts.find((x) => x.kind === 'drums')?.places[0]?.id ?? '';
    tempo.value = String(tune.bpm); changed(); buildConsole();
    return `${name} is open in MUSIC: one block per part. Change notes, instruments, tempo or key.`;
  });

  buildConsole(); changed();
  void connectMidi();
  return {
    refresh() { drawAll(); },
    stop,
    test: { get tune() { return tune; }, set tune(t: Tune) { tune = t; fixSel(); changed(); buildConsole(); }, render, pick, newBlock, copyBlock, pasteBlock, makeOwn, noteOn, noteOff, toMidi: () => toMidi(tune), hist, play, stop },
  };
}
