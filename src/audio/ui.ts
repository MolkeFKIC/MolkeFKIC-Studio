// SOUND tab, TV SOUND LAB side: the 1985-95 television sound chain. Open a WAV (or make a test sound), pick a preset or set each
// stage, listen with a BEFORE / AFTER switch and a BBC-style PPM, and export the WAV for Unity. The engine runs in a
// worker (worker.ts); this file draws and plays.
import { aspec, AudioLook, PRESETS, cleanLook, LOOK_DEFAULT, STAGES } from './look';
import { readWav, writeWav, Clip } from './wav';
import { lineupTone, sweep, programme } from './signals';
import { storeAudioLook, LOOK_STORE, useInExport, setUseInExport } from './index';
import type { ToAudioWorker, FromAudioWorker } from './worker';
import AudioWorker from './worker?worker&inline';
import { noteRecent, registerOpener } from '../files';
import { saveOut } from '../desktop/save';
import { bridge } from '../desktop/bridge';
import { startSound } from './sound';
import { tabStatus } from '../log';

const UI_STORE = 'fkic.audio.ui';

export function startAudio(root: HTMLElement) {
  // ---------- state ----------
  let look: AudioLook = LOOK_DEFAULT;
  try { const s = localStorage.getItem(LOOK_STORE); if (s) look = cleanLook(JSON.parse(s)); } catch { /* */ }
  let ui = { bits: 16 as 16 | 24, loop: true, preset: '', pane: 'session' as 'tv' | 'session' };
  try { ui = { ...ui, ...JSON.parse(localStorage.getItem(UI_STORE) || '{}') }; } catch { /* */ }
  if ((ui.pane as string) === 'music') ui.pane = 'session';   // the old RADIO & MUSIC side is now the SESSION
  let src: Clip | null = null, out: Clip | null = null, notes: { stage: string; text: string }[] = [], lastMs = 0, outMono = false;
  let busy = false, queued = false, job = 0, timer = 0;
  const save = () => { storeAudioLook(look); try { localStorage.setItem(UI_STORE, JSON.stringify(ui)); } catch { /* */ } };

  const worker = new AudioWorker();
  worker.onmessage = (e: MessageEvent<FromAudioWorker>) => {
    const m = e.data; busy = false;
    if (m.job !== job) { if (queued) run(); return; }
    if (!m.ok) { status(`ENGINE ERROR · ${m.error}`, true); return; }
    out = { rate: m.rate, channels: m.channels, name: src?.name }; notes = m.notes; lastMs = m.ms; outMono = m.mono;
    afterBuf = null; buildBuffers(); drawWave(); showNotes();
    status(`READY · ${src?.name ?? ''} · ${(out.channels[0].length / out.rate).toFixed(2)} s · ${outMono ? 'MONO' : 'STEREO'} · processed in ${(lastMs / 1000).toFixed(2)} s`);
    if (playing) restart();
    if (queued) run();
  };
  function run() {
    if (!src) return;
    if (busy) { queued = true; return; }
    queued = false; busy = true; job++;
    status('PROCESSING…');
    const msg: ToAudioWorker = { job, rate: src.rate, channels: src.channels.map((c) => c.slice()), look };
    worker.postMessage(msg, msg.channels.map((c) => c.buffer as ArrayBuffer));
  }
  const changed = () => { save(); clearTimeout(timer); timer = window.setTimeout(run, 200); };

  // ---------- small DOM helpers (shared class names: docs/app/ui-theme-and-layout-kit.md) ----------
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
  const tip = (text: string, ...ids: string[]) => [text, ...ids.map((i) => aspec.describe(i))].join('\n\n');
  function slider(label: string, unit: string, min: number, max: number, step: number, get: () => number, put: (v: number) => void, help: string) {
    const range = el('input', { type: 'range', min, max, step, value: get() }) as HTMLInputElement;
    const box = el('input', { type: 'number', min, max, step, value: get() }) as HTMLInputElement;
    const apply = (v: number) => { if (!Number.isFinite(v)) return; v = Math.min(max, Math.max(min, v)); put(v); range.value = String(v); box.value = String(+v.toFixed(3)); changed(); };
    range.oninput = () => apply(Number(range.value));
    box.onchange = () => apply(Number(box.value));
    const nudge = (d: number) => apply(+(get() + d * step).toFixed(6));
    return el('label', { class: 'f slider', title: help }, `${label}${unit ? ` (${unit})` : ''}`,
      el('span', { class: 'slider-row' },
        el('button', { class: 'nudge', title: `One step down (${step})`, onclick: (e: Event) => { e.preventDefault(); nudge(-1); } }, '−'), range,
        el('button', { class: 'nudge', title: `One step up (${step})`, onclick: (e: Event) => { e.preventDefault(); nudge(1); } }, '+'), box));
  }
  function choice<T extends string>(label: string, opts: [T, string, boolean?][], get: () => T, put: (v: T) => void, help: string) {
    const sel = el('select', {}) as HTMLSelectElement;
    for (const [v, t, off] of opts) sel.append(el('option', { value: v, disabled: !!off }, t));
    sel.value = get();
    sel.onchange = () => { put(sel.value as T); changed(); buildConsole(); };
    return el('label', { class: 'f', title: help }, label, sel);
  }
  function toggle(label: string, get: () => boolean, put: (v: boolean) => void, help: string) {
    const b = el('button', { class: 'key' + (get() ? ' on' : ''), title: help }, label) as HTMLButtonElement;
    b.onclick = () => { put(!get()); b.classList.toggle('on', get()); changed(); };
    return b;
  }
  const stageBox = (code: keyof typeof STAGES | string, active: boolean, ...kids: Node[]) =>
    el('fieldset', { class: 'stage' + (active ? '' : ' off') }, el('legend', {}, `${code} · ${STAGES[code] ?? code}`), ...kids);

  // ---------- the monitor side: waveform, PPM, transport ----------
  const wave = el('canvas', { width: 1200, height: 360, 'aria-label': 'Waveform: BEFORE on top, AFTER below. Click to play from there.' }) as HTMLCanvasElement;
  const ppm = el('canvas', { width: 1200, height: 70, 'aria-label': 'PPM: British (Type IIa) peak programme meter, marks 1 to 7. 4 = line-up, 6 = permitted maximum.' }) as HTMLCanvasElement;
  const statusEl = el('div', { class: 'panel-display' }, 'OPEN A WAV OR MAKE A TEST SOUND');
  const notesEl = el('div', { class: 'hint' });
  const playBtn = el('button', { class: 'key red', title: 'Play or stop (Space)' }, 'Play') as HTMLButtonElement;
  const beforeBtn = el('button', { class: 'key', title: 'Hear the sound as it went in (B). Switches without stopping.' }, 'BEFORE') as HTMLButtonElement;
  const afterBtn = el('button', { class: 'key on', title: 'Hear it through the period chain (A). Switches without stopping.' }, 'AFTER') as HTMLButtonElement;
  const loopBtn = el('button', { class: 'key' + (ui.loop ? ' on' : ''), title: 'Play round and round' }, 'Loop') as HTMLButtonElement;
  const side = el('main', { class: 'monitor-side', 'data-title': 'Sound' },
    el('div', { class: 'audio-scope' }, wave, ppm),
    el('div', { class: 'keys' }, playBtn, beforeBtn, afterBtn, loopBtn),
    statusEl, notesEl,
    el('div', { class: 'hint' }, 'Space plays and stops. B and A switch between BEFORE and AFTER while it plays. Click the waveform to play from there. The meter is a British-style (Type IIa) PPM: 4 is line-up, 6 is the most a programme should reach.'));
  const con = el('aside', { class: 'console', 'data-title': 'Audio chain' });
  // the main side of the tab: the SESSION (sound.ts), built the first time it is shown; this file is the TV SOUND LAB
  const mSide = el('main', { class: 'monitor-side', 'data-title': 'Session' }), mCon = el('aside', { class: 'console', 'data-title': 'Sound' });
  let studio: ReturnType<typeof startSound> | null = null;
  const switcher = () => el('fieldset', {}, el('legend', {}, 'Sound'),
    el('div', { class: 'keys two' },
      el('button', { class: 'key' + (ui.pane === 'session' ? ' on' : ''), title: 'Edit and layer sound: voice-overs, atmospheres, sound effects, music, with period sound on a track or the whole mix', onclick: () => showPane('session') }, 'SESSION'),
      el('button', { class: 'key' + (ui.pane === 'tv' ? ' on' : ''), title: 'The TV SOUND LAB: one sound through every stage of the 1985-95 TV sound chain, set stage by stage', onclick: () => showPane('tv') }, 'TV SOUND LAB')));
  function showPane(p: 'tv' | 'session') {
    ui.pane = p; save();
    side.hidden = con.hidden = p !== 'tv'; mSide.hidden = mCon.hidden = p !== 'session';
    if (p === 'session') { stop(); studio ??= startSound(mSide, mCon, switcher, () => showPane('tv')); studio.refresh(); } else { studio?.stop(); buildConsole(); drawWave(); }
  }
  root.append(side, con, mSide, mCon);
  function status(t: string, warn = false) { tabStatus(statusEl, 'SOUND LAB', t, warn); }
  function showNotes() { notesEl.textContent = notes.map((n) => `${n.stage}: ${n.text}`).join(' · '); }

  // ---------- sources ----------
  async function openFile(f: File | string) {
    try {
      const name = typeof f === 'string' ? f.split(/[\\/]/).pop()! : f.name;
      const bytes = typeof f === 'string' ? await bridge!.readFile(f) : new Uint8Array(await f.arrayBuffer());
      setSource({ ...readWav(bytes), name });
      noteRecent(f, 'other').catch(() => {});
    } catch (e) { status(`COULD NOT OPEN · ${(e as Error).message}`, true); }
  }
  function setSource(c: Clip) {
    stop(); src = c; out = null; beforeBuf = afterBuf = null; pos = 0; drawWave();
    status(`LOADED · ${c.name} · ${c.rate} Hz · ${c.channels.length === 1 ? 'mono' : c.channels.length + ' channels'} · ${(c.channels[0].length / c.rate).toFixed(2)} s`);
    run();
  }
  registerOpener({ mode: 'audio', label: 'SOUND · TV SOUND LAB (WAV)', accepts: (k) => k === 'other', open: (p) => { if (!/\.wav$/i.test(p)) return; showPane('tv'); return openFile(p); } });
  const fileIn = el('input', { type: 'file', accept: '.wav,audio/wav', hidden: true, onchange: () => { const f = fileIn.files?.[0]; if (f) void openFile(f); fileIn.value = ''; } }) as HTMLInputElement;
  root.addEventListener('dragover', (e) => e.preventDefault());
  root.addEventListener('drop', (e) => { if (side.hidden) return; e.preventDefault(); const f = (e as DragEvent).dataTransfer?.files?.[0]; if (f) void openFile(f); });

  // ---------- the console ----------
  function buildConsole() {
    const nicamOk = look.year >= aspec.num('SD.first_year');
    const P = (k: keyof AudioLook) => (v: unknown) => { (look as unknown as Record<string, unknown>)[k] = v; ui.preset = ''; };
    const presetSel = el('select', {}) as HTMLSelectElement;
    presetSel.append(el('option', { value: '' }, '(your own settings)'), ...PRESETS.map((p, i) => el('option', { value: String(i) }, p.name)));
    presetSel.value = ui.preset;
    presetSel.onchange = () => { if (presetSel.value === '') return; ui.preset = presetSel.value; look = cleanLook({ ...PRESETS[Number(presetSel.value)], seed: look.seed }); changed(); buildConsole(); };
    const stand = (ids: string[]) => ids.some((i) => aspec.row(i).stand_in) ? el('div', { class: 'hint small' }, 'Some numbers here are STAND-INS (no period source yet). Hover for which.') : el('span');
    con.replaceChildren(
      switcher(),
      el('fieldset', {}, el('legend', {}, 'Source'),
        el('div', { class: 'keys two' },
          el('button', { class: 'key red', title: 'Open a WAV file (any rate, 8 to 32-bit, mono or stereo). Or drop one on the tab.', onclick: () => fileIn.click() }, 'Open WAV'),
          el('button', { class: 'key dark', title: '1 kHz at line-up (PPM 4): the tone stations played before programmes', onclick: () => setSource(lineupTone()) }, 'Line-up tone'),
          el('button', { class: 'key dark', title: 'A sweep from 20 Hz to 20 kHz at line-up: shows where each stage cuts the bass and treble', onclick: () => setSource(sweep()) }, 'Sweep'),
          el('button', { class: 'key dark', title: 'A short made-up programme: a voice-like sound, a chord, hi-hats, then near-silence where hiss and buzz show', onclick: () => setSource(programme()) }, 'Programme test')),
        fileIn),
      el('fieldset', {}, el('legend', {}, 'Preset'),
        el('label', { class: 'f', title: 'Ready-made paths from the studio to the viewer. Change any stage below to make your own.' }, 'Path', presetSel),
        slider('Year', '', 1985, 1995, 1, () => look.year, (v) => { const was = look.year >= aspec.num('SD.first_year'); look.year = v; ui.preset = ''; if (look.year < aspec.num('SD.first_year') && look.transmit === 'nicam') look.transmit = 'fm'; if (was !== look.year >= aspec.num('SD.first_year')) setTimeout(buildConsole, 0); },
          tip('Era lock: NICAM stereo only from its first broadcast.', 'SD.first_year'))),
      stageBox('SA', true,
        slider('Input gain', 'dB', -30, 30, 0.5, () => look.inputGainDb, P('inputGainDb') as (v: number) => void,
          tip('Your file into the desk. Line-up (PPM 4) is -18 dBFS; a programme should peak near PPM 6 (-10 dBFS). Watch the meter.', 'SA.digital_lineup', 'SA.pml_dbfs'))),
      stageBox('SB', look.tape !== 'none',
        choice('Studio tape', [['none', 'None (live)'], ['linear', 'Betacam SP, linear track'], ['afm', 'Betacam SP, FM (AFM) track']], () => look.tape, P('tape'),
          tip('The programme recorded and played back on studio videotape (Irish TV: Betacam then Betacam SP, 1985-2001).', 'SB.betacam_linear_band', 'SB.betacam_afm_band', 'SB.betacam_noise')),
        slider('Generations', '', 0, 4, 1, () => look.generations, P('generations') as (v: number) => void, tip('Copies of copies: each adds hiss and a little wobble.', 'SB.generations')),
        stand(['SB.betacam_noise'])),
      stageBox(look.transmit === 'nicam' ? 'SD' : 'SC', look.transmit !== 'line',
        choice('Transmission', [['line', 'None (studio line out)'], ['fm', 'FM mono sound (System I)'], ['nicam', `NICAM 728 stereo${nicamOk ? '' : ' (from 1986)'}`, !nicamOk]], () => look.transmit, P('transmit'),
          tip('How it left the station. FM: mono, 15 kHz, 50 µs pre-emphasis, a limiter on loud treble. NICAM: digital stereo, 32 kHz, 14 bits coded to 10.', 'SC.max_audio', 'SC.deviation', 'SC.pre_emphasis', 'SD.sample_rate', 'SD.bits')),
        look.transmit === 'fm' ? el('div', { class: 'keys' }, toggle('Programme limiter', () => look.limiter, P('limiter') as (v: boolean) => void,
          tip('The transmitter\'s limiter: stops pre-emphasised treble going past ±50 kHz. This is what squashes loud "s" sounds and cymbals on old TV.', 'SC.pml_deviation', 'SC.full_deviation_db', 'SC.limiter'))) : el('span'),
        stand(look.transmit === 'nicam' ? ['SD.full_scale'] : ['SC.limiter'])),
      stageBox('SE', look.transmit === 'fm',
        choice('Reception', [['good', 'Good'], ['average', 'Average'], ['fringe', 'Fringe (weak signal)']], () => look.reception, P('reception'),
          tip('How strong the signal was at the house: weaker means more hiss (FM only).', 'SE.reception_snr')),
        el('div', { class: 'keys' }, toggle('Intercarrier buzz', () => look.buzz, P('buzz') as (v: boolean) => void,
          tip('The 50 Hz buzz FM sets picked up from the picture.', 'SE.buzz_shape', 'SE.buzz_level'))),
        stand(['SE.reception_snr', 'SE.buzz_level'])),
      stageBox('SF', look.vcr !== 'none',
        choice('Home VCR', [['none', 'None (watched live)'], ['linear-sp', 'VHS linear track, standard play'], ['linear-lp', 'VHS linear track, long play'], ['hifi', 'VHS Hi-Fi']], () => look.vcr, P('vcr'),
          tip('Recorded off air on the family VCR and played back.', 'SF.vhs_linear', 'SF.vhs_linear_lp', 'SF.hifi', 'SF.hifi_switch')),
        stand(look.vcr === 'linear-lp' ? ['SF.vhs_linear_lp'] : look.vcr === 'hifi' ? ['SF.hifi_extras'] : look.vcr === 'none' ? [] : ['SF.tape_character'])),
      stageBox('SG', look.set === 'tv',
        choice('Listen through', [['tv', 'The TV set\'s speaker(s)'], ['line', 'Line out (no speaker)']], () => look.set, P('set'),
          tip('The small speaker in a period set (stereo sets have two). Pick Line out when Unity plays the sound through its own TV model.', 'SG.tv_speaker')),
        slider('Output gain', 'dB', -20, 20, 0.5, () => look.outputGainDb, P('outputGainDb') as (v: number) => void, tip('Level of the WAV you export.', 'SG.output_gain')),
        stand(look.set === 'tv' ? ['SG.tv_speaker'] : [])),
      el('fieldset', {}, el('legend', {}, 'Export'),
        choice('WAV', [['16', '16-bit (game ready)'], ['24', '24-bit']], () => String(ui.bits) as '16' | '24', (v) => { ui.bits = v === '24' ? 24 : 16; }, 'Bit depth of the exported file. 48 kHz always.'),
        el('div', { class: 'keys two' },
          el('button', { class: 'key red', title: 'Save the AFTER sound as a WAV (48 kHz) for Unity', onclick: () => exportWav() }, 'Export WAV'),
          el('button', { class: 'key dark', title: 'Save these settings as a small file (to share or keep)', onclick: () => saveLook() }, 'Save look'),
          el('button', { class: 'key dark', title: 'Open a saved look file', onclick: () => lookIn.click() }, 'Open look'),
          el('button', { class: 'key' + (useInExport() ? ' on' : ''), title: 'When on, video exports from the Editor use this sound chain on their sound track', onclick: (e: Event) => { setUseInExport(!useInExport()); (e.currentTarget as HTMLElement).classList.toggle('on', useInExport()); } }, 'Use in video exports')),
        el('div', { class: 'hint small' }, 'Different hiss each time? Change the seed.'),
        slider('Seed', '', 1, 99, 1, () => look.seed, P('seed') as (v: number) => void, 'Picks the pattern of hiss and wobble. The same seed always gives exactly the same file.')),
      lookIn);
  }
  const lookIn = el('input', { type: 'file', accept: '.json', hidden: true, onchange: async () => {
    const f = lookIn.files?.[0]; lookIn.value = ''; if (!f) return;
    try { const j = JSON.parse(await f.text()); look = cleanLook(j.look ?? j); ui.preset = ''; changed(); buildConsole(); status(`LOOK OPENED · ${look.name}`); }
    catch (e) { status(`NOT A LOOK FILE · ${(e as Error).message}`, true); }
  } }) as HTMLInputElement;

  async function exportWav() {
    if (!out) return status('Nothing to export yet: open a WAV or make a test sound.', true);
    const base = (src?.name ?? 'sound').replace(/\.[^.]+$/, '');
    const tag = look.name ? look.name.replace(/[^A-Za-z0-9]+/g, '_').replace(/^_|_$/g, '') : 'period';
    const name = `${base}_${tag}.wav`;
    const where = await saveOut(new Blob([writeWav(out, ui.bits, look.seed)], { type: 'audio/wav' }), name, { name: 'WAV sound', extensions: ['wav'] });
    if (where) status(`SAVED ${name.toUpperCase()} · ${where}`);
  }
  async function saveLook() {
    const name = `${(look.name || 'audio').replace(/[^A-Za-z0-9]+/g, '_')}.audiolook.json`;
    const body = { schema: 'studiocg.audiolook/1', saved: new Date().toISOString(), look, notes: 'MolkeFKIC Studio AUDIO tab settings. Numbers come from docs/audio-chain-spec.json.' };
    const where = await saveOut(new Blob([JSON.stringify(body, null, 1)], { type: 'application/json' }), name, { name: 'Audio look', extensions: ['json'] });
    if (where) status(`SAVED ${name.toUpperCase()} · ${where}`);
  }

  // ---------- playback (Web Audio): BEFORE and AFTER play together, the switch fades between them ----------
  let ctx: AudioContext | null = null, beforeBuf: AudioBuffer | null = null, afterBuf: AudioBuffer | null = null;
  let nodes: { a: AudioBufferSourceNode; b: AudioBufferSourceNode; ga: GainNode; gb: GainNode } | null = null;
  let analyser: AnalyserNode | null = null, meters: AnalyserNode[] = [], playing = false, startAt = 0, pos = 0, hearAfter = true;
  const toBuffer = (c: Clip) => {
    const b = ctx!.createBuffer(Math.max(2, c.channels.length), c.channels[0].length, c.rate);
    for (let i = 0; i < b.numberOfChannels; i++) b.copyToChannel(Float32Array.from(c.channels[Math.min(i, c.channels.length - 1)]), i);
    return b;
  };
  function buildBuffers() {
    if (!ctx) return;
    if (src && !beforeBuf) beforeBuf = toBuffer(src);
    if (out && !afterBuf) afterBuf = toBuffer(out);
  }
  const length = () => (src ? src.channels[0].length / src.rate : 0);
  const now = () => (playing && ctx ? (ctx.currentTime - startAt) : pos);
  function start(from: number) {
    if (!src || !out) return;
    ctx ??= new AudioContext();
    if (ctx.state === 'suspended') void ctx.resume();
    buildBuffers();
    if (!analyser) {   // a gain bus to the speakers, split left / right into the meter's two analysers
      analyser = Object.assign(ctx.createAnalyser(), { fftSize: 2048 });
      analyser.connect(ctx.destination);
      const split = ctx.createChannelSplitter(2); analyser.connect(split);
      meters = [0, 1].map((c) => { const a = Object.assign(ctx!.createAnalyser(), { fftSize: 2048 }); split.connect(a, c); return a; });
    }
    const mk = (buf: AudioBuffer, on: boolean) => {
      const s = ctx!.createBufferSource(); s.buffer = buf; s.loop = ui.loop;
      const g = ctx!.createGain(); g.gain.value = on ? 1 : 0; s.connect(g).connect(analyser!);
      return { s, g };
    };
    const A = mk(afterBuf!, hearAfter), B = mk(beforeBuf!, !hearAfter);
    from = Math.max(0, Math.min(from, length() - 0.01));
    const t = ctx.currentTime + 0.03;
    A.s.start(t, from); B.s.start(t, from);
    nodes = { a: A.s, b: B.s, ga: A.g, gb: B.g };
    startAt = t - from; playing = true; playBtn.textContent = 'Stop'; playBtn.classList.add('on');
    A.s.onended = () => { if (nodes?.a === A.s) { playing = false; nodes = null; pos = 0; playBtn.textContent = 'Play'; playBtn.classList.remove('on'); } };
    requestAnimationFrame(tick);
  }
  function stop() {
    if (nodes) { const n = nodes; nodes = null; try { n.a.stop(); n.b.stop(); } catch { /* */ } }
    if (playing) pos = now() % Math.max(0.001, length());
    playing = false; playBtn.textContent = 'Play'; playBtn.classList.remove('on');
  }
  function restart() { const p = now() % Math.max(0.001, length()); stop(); start(p); }
  function hear(after: boolean) {
    hearAfter = after; beforeBtn.classList.toggle('on', !after); afterBtn.classList.toggle('on', after);
    if (nodes && ctx) { const t = ctx.currentTime; nodes.ga.gain.setTargetAtTime(after ? 1 : 0, t, 0.005); nodes.gb.gain.setTargetAtTime(after ? 0 : 1, t, 0.005); }
    drawWave();
  }
  playBtn.onclick = () => (playing ? stop() : start(pos));
  beforeBtn.onclick = () => hear(false);
  afterBtn.onclick = () => hear(true);
  loopBtn.onclick = () => { ui.loop = !ui.loop; loopBtn.classList.toggle('on', ui.loop); save(); if (nodes) { nodes.a.loop = nodes.b.loop = ui.loop; } };
  wave.addEventListener('mousedown', (e) => {
    const r = wave.getBoundingClientRect(), p = (e.clientX - r.left) / r.width * length();
    if (playing) { stop(); start(p); } else { pos = p; drawWave(); }
  });
  window.addEventListener('keydown', (e) => {
    if (root.hidden || side.hidden || (e.target as HTMLElement)?.closest?.('input, select, textarea')) return;
    if (e.code === 'Space') { e.preventDefault(); if (playing) stop(); else start(pos); }
    else if (e.key === 'b' || e.key === 'B') hear(false);
    else if (e.key === 'a' || e.key === 'A') hear(true);
  });

  // ---------- drawing: the waveform and the PPM ----------
  const css = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim() || '#000';
  // the lowest and highest sample under each pixel column, worked out once per sound (not every frame while playing)
  const colCache = new WeakMap<Clip, Float32Array>();
  function columns(c: Clip): Float32Array {
    let cols = colCache.get(c);
    if (cols && cols.length === wave.width * 2) return cols;
    const ch = c.channels, n = ch[0].length, per = n / wave.width; cols = new Float32Array(wave.width * 2);
    for (let x = 0; x < wave.width; x++) {
      let lo = 0, hi = 0;
      for (let i = Math.floor(x * per); i < Math.min(n, Math.floor((x + 1) * per)); i++) for (const k of ch) { const v = k[i]; if (v < lo) lo = v; if (v > hi) hi = v; }
      cols[2 * x] = lo; cols[2 * x + 1] = hi;
    }
    colCache.set(c, cols); return cols;
  }
  function lane(g: CanvasRenderingContext2D, c: Clip | null, y0: number, h: number, label: string, lit: boolean) {
    g.fillStyle = css('--lcd-bg'); g.fillRect(0, y0, wave.width, h);
    g.fillStyle = css('--lcd-text'); g.globalAlpha = lit ? 1 : 0.45;
    g.font = '20px monospace'; g.fillText(label, 8, y0 + 22);
    if (c) {
      const cols = columns(c), mid = y0 + h / 2;
      for (let x = 0; x < wave.width; x++) { const lo = cols[2 * x], hi = cols[2 * x + 1]; g.fillRect(x, mid - hi * h / 2, 1, Math.max(1, (hi - lo) * h / 2)); }
      // permitted maximum lines (PPM 6)
      g.globalAlpha = 0.35; const p = Math.pow(10, aspec.num('SA.pml_dbfs') / 20) * h / 2;
      g.fillRect(0, mid - p, wave.width, 1); g.fillRect(0, mid + p, wave.width, 1);
    }
    g.globalAlpha = 1;
  }
  function drawWave() {
    const g = wave.getContext('2d')!, h = wave.height / 2;
    lane(g, src, 0, h - 2, 'BEFORE', !hearAfter); lane(g, out, h + 2, h - 2, out ? 'AFTER' : (src ? 'AFTER · processing…' : 'AFTER'), hearAfter);
    if (src) { g.fillStyle = css('--accent'); g.fillRect(Math.round((now() % length()) / length() * wave.width), 0, 2, wave.height); }
  }
  // BBC PPM (British Type II): 10 ms integration, 24 dB fall in 2.8 s. Marks 1-7, 4 dB apart, 4 = line-up.
  const ppmState = [-60, -60];
  let lastT = performance.now();
  function drawPpm(levels: number[] | null) {
    const g = ppm.getContext('2d')!, W = ppm.width, H = ppm.height;
    const lu = aspec.num('SA.digital_lineup'), step = 4;
    const xOf = (dbfs: number) => { const m = 4 + (dbfs - lu) / step; return Math.max(0, Math.min(1, (m - 0.5) / 7)) * W; };
    g.fillStyle = css('--lcd-bg'); g.fillRect(0, 0, W, H);
    const t = performance.now(), dt = (t - lastT) / 1000; lastT = t;
    const fall = aspec.v('SA.ppm_ballistics', 'fall_db') / aspec.v('SA.ppm_ballistics', 'fall_s');
    for (let c = 0; c < 2; c++) {
      const lv = levels ? levels[c] : -90;
      ppmState[c] = lv > ppmState[c] ? lv : Math.max(lv, ppmState[c] - fall * dt);
      const over = ppmState[c] > aspec.num('SA.pml_dbfs');
      g.fillStyle = over ? css('--accent') : css('--lcd-text');
      g.fillRect(0, 8 + c * 22, xOf(ppmState[c]), 16);
    }
    g.fillStyle = css('--lcd-text'); g.font = '16px monospace';
    for (let m = 1; m <= 7; m++) { const x = xOf(lu + (m - 4) * step); g.fillRect(x, 0, 2, 6); g.fillText(String(m), x + 3, H - 6); }
  }
  const buf = new Float32Array(2048);
  function tick() {
    if (!root.hidden) {
      let levels: number[] | null = null;
      if (playing && meters.length) {
        // ~10 ms integration (SA.ppm_ballistics): the peak of the last 10 ms of each channel
        const n = Math.round(aspec.num('SA.ppm_ballistics') * 1e-3 * (ctx?.sampleRate ?? 48000));
        levels = meters.map((m) => { m.getFloatTimeDomainData(buf); let p = 0; for (let i = buf.length - n; i < buf.length; i++) p = Math.max(p, Math.abs(buf[i])); return 20 * Math.log10(Math.max(p, 1e-6)); });
      }
      drawPpm(levels); drawWave();
    }
    if (playing || ppmState.some((v) => v > -59)) requestAnimationFrame(tick);
  }

  buildConsole(); drawWave(); drawPpm(null); showPane(ui.pane);
  return {
    refresh() { drawWave(); drawPpm(null); studio?.refresh(); },
    /** Stop anything playing (leaving the tab). */
    stop() { stop(); studio?.stop(); },
    get studio() { return studio?.test; },
    showPane,
    test: { setSource, get studio() { return studio?.test; }, get look() { return look; }, get out() { return out; }, setLook(l: Partial<AudioLook>) { look = cleanLook({ ...look, ...l }); changed(); buildConsole(); } },
  };
}
