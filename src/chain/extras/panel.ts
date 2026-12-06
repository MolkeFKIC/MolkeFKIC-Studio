// TV Chain extras panel: the M6 extras, each opened from one EXTRAS box in the right-hand column. Everything here is
// additive: nothing changes a look unless you switch an extra on, and the research table is only ever read.
import type { Spec } from '../spec';
import type { ChainSettings } from '../settings';
import { Pool, outputArgs, CONTAINERS, MOTIONS, SIZES, Container, OutMotion, OutSize } from '../media';
import { bridge } from '../../desktop/bridge';
import { exportPath, exportFolder } from '../../desktop/save';
import { Planes, planes } from '../planes';
import { CaptionSource, readCaption, captionAt } from './caption';
import { TeletextJob, TeletextMode, pageFromMarkup, markupFromPage, readTti, writeTti, SAMPLE_PAGE, CODES, bitErrorRate } from './teletext';
import { SpecTable } from '../spec';
import { BatchItem, scan, kindOf, runItem, Watcher } from './batch';
import { loadPresets, sampleLooks, presetSettings } from '../presets';
import type { RenderExtras } from '../engine';
import { Sequence, SeqItem, ItemKind, ITEM_KINDS, ClockFace, SAMPLE, newItem, totalFrames, itemAt, sequenceFrame, sequenceWav, FPS } from './sequence';
import { writeExr } from '../exr';
import { xspec } from './xspec';
import { palplusGeometry } from './palplus';
import { SOUND_DEFAULT, SoundJob, Country, Trap } from './soundcarrier';
import { SpecEdits, loadEdits, saveEdits, editable, editLines, applyEdits, rangeNote, editsFile, readEditsFile } from './specedit';
import { PLATE_LEVELS, PlateLevel, plateScene, flatScene, quietSettings, steadySettings, makePlate, fieldOf, fieldPlanes, plateManifest, PlateStats } from './noiseplates';

type El = <K extends keyof HTMLElementTagNameMap>(tag: K, props?: Record<string, unknown>, ...kids: (Node | string)[]) => HTMLElementTagNameMap[K];

/** What the extras need from the TV Chain tab. */
export interface ExtrasHost {
  el: El;
  /** the shipped research table (never changed) and the one the app uses now */
  shipped: Spec;
  spec(): Spec;
  /** switch the app to a table (the shipped one, or a copy with your edits) */
  useSpec(s: Spec): void;
  settings(): ChainSettings;
  lookName(): string;
  status(msg: string, warn?: boolean): void;
  requestRender(now?: boolean): void;
  refresh(): void;
  useGpu(): boolean;
  ffmpegOk(): boolean;
  encoders(): string[];
  /** show an extra's own signal-generator picture in the viewer, through the current look */
  showSignal(title: string, rgb: Planes): void;
}

const tipX = (text: string, id: string) => `${text}\n\n${xspec.describe(id)}`;
const stamp = () => new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');

export function createExtras(h: ExtrasHost) {
  const { el } = h;
  const panel = el('div', { class: 'help-panel bars-panel extras-panel', hidden: true });
  document.body.append(panel);
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !panel.hidden && !busy) panel.hidden = true; });
  let busy = false, cancel = false;
  const show = (title: string, intro: string, ...body: Node[]) => {
    panel.replaceChildren(el('h2', {}, title), el('p', {}, intro), ...body);
    panel.hidden = false;
  };
  const closeKey = () => el('button', { class: 'key', onclick: () => { if (busy) cancel = true; else panel.hidden = true; } }, 'Close');
  const row = (label: string, input: HTMLElement, title = '') => el('label', { class: 'f', title }, label, input);
  const select = <T extends string>(opts: [T, string][], value: T, on: (v: T) => void) => {
    const s = el('select', {}, ...opts.map(([v, t]) => el('option', { value: v, textContent: t, selected: v === value }))) as HTMLSelectElement;
    s.onchange = () => on(s.value as T); return s;
  };
  const number = (value: number, min: number, max: number, step: number, on: (v: number) => void) => {
    const i = el('input', { type: 'number', min, max, step, value }) as HTMLInputElement;
    i.onchange = () => { const v = Math.min(max, Math.max(min, Number(i.value) || min)); i.value = String(v); on(v); }; return i;
  };
  const check = (label: string, value: boolean, on: (v: boolean) => void, title = '') => {
    const b = el('button', { class: 'key' + (value ? ' on' : ''), title }, label) as HTMLButtonElement;
    b.onclick = () => { value = !value; b.classList.toggle('on', value); on(value); }; return b;
  };
  const progress = el('div', { class: 'export-progress' });

  // ---------- 1. noise plates for Unity ----------
  const plate = { levels: new Set<PlateLevel>(['mid']), frames: 50, fps: 25 as 25 | 50, png: true, exr: false };
  function openPlates() {
    const levelKeys = PLATE_LEVELS.map((l) => check(`${l} (${plateScene(l)})`, plate.levels.has(l), (v) => { if (v) plate.levels.add(l); else plate.levels.delete(l); },
      tipX(`Make a plate at this scene grey (${plateScene(l)} of a white card under the key light).`, 'X.noise_plate_levels')));
    show('NOISE PLATES FOR UNITY',
      'The noise of the current look on its own, as a numbered sequence the game can lay over its picture. A flat grey goes through the look twice: as it is, and with every noise source off (camera noise, grain, tape noise, snow, VHS noise, dropouts). The plate is the difference. The look itself is not changed.',
      el('div', { class: 'keys col3' }, ...levelKeys),
      row('Frames', number(plate.frames, 1, 500, 1, (v) => { plate.frames = v; }), 'How many plate frames (they loop). 50 frames at 25 fps = 2 seconds.'),
      row('Rate', select<'25' | '50'>([['25', '25 frames a second (each frame holds both fields)'], ['50', '50 a second (each field on its own, line-doubled)']], String(plate.fps) as '25', (v) => { plate.fps = Number(v) as 25 | 50; })),
      el('div', { class: 'keys col3' },
        check('16-bit PNG', plate.png, (v) => { plate.png = v; }, tipX('16-bit sRGB PNGs, value = noise + 0.5.', 'X.noise_plate_encoding')),
        check('EXR', plate.exr, (v) => { plate.exr = v; }, tipX('Half-float EXRs holding the signed noise (no offset).', 'X.noise_plate_encoding'))),
      el('div', { class: 'small' }, `Look: ${h.lookName()}. ${bridge ? 'Writes into a folder you pick, with plates.json describing them for Unity.' : 'Making plates needs the desktop app (it writes files with FFmpeg).'}`),
      progress,
      el('div', { class: 'keys col3' },
        el('button', { class: 'key red', disabled: !bridge || !h.ffmpegOk(), onclick: () => runPlates() }, 'Make plates'), closeKey()));
  }

  async function runPlates() {
    if (!bridge || busy) return;
    const levels = PLATE_LEVELS.filter((l) => plate.levels.has(l));
    if (!levels.length || (!plate.png && !plate.exr)) { progress.textContent = 'Pick at least one grey and one file type.'; return; }
    const base = `noiseplate_${stamp()}`, W = 768, H = 576;
    const folder = await exportFolder(base);
    if (!folder) return;
    busy = true; cancel = false;
    const set = steadySettings(h.settings()), quiet = quietSettings(set);
    const pool = new Pool(h.spec());
    const stats: Record<string, PlateStats> = {}, files: Record<string, string> = {};
    const t0 = performance.now();
    try {
      for (const level of levels) {
        const v = plateScene(level);
        // the clean picture still has PAL's subcarrier pattern, which repeats every 4 frames (8 fields): one of each
        const clean = await Promise.all([0, 1, 2, 3].map((f) => pool.frame({ type: 'frame', job: -1 - f, frame: f, settings: quiet, a: { kind: 'image', img: flatScene(v) }, want: { rgb16: true }, gpu: h.useGpu() })));
        const name = `${base}_${level}`;
        let enc = 0;
        if (plate.png) enc = await bridge.encodeOpen({ file: `${folder}/${name}_%06d.png`, width: W, height: H, fps: plate.fps, pixFmt: 'rgb48le',
          outArgs: ['-c:v', 'png', '-pix_fmt', 'rgb48be', '-f', 'image2', '-start_number', '0'] });
        files[level] = `${name}_######.${plate.png ? 'png' : 'exr'}`;
        let out = 0, sums: PlateStats | null = null, frames = 0;
        // renders run on every core; written in order
        const want = Math.ceil(plate.frames / (plate.fps === 50 ? 2 : 1));
        const jobs = Array.from({ length: want }, (_, k) => k);
        const done = new Map<number, Uint16Array>();
        let next = 0;
        const inFlight = new Set<Promise<void>>();
        const flush = async () => {
          while (done.has(next)) {
            const noisy = done.get(next)!; done.delete(next);
            const p = makePlate(noisy, clean[(next + 1) % 4].rgb16!, W, H);
            frames++;
            sums = sums ? { mean: sums.mean.map((m, c) => m + p.stats.mean[c]) as PlateStats['mean'], sigma: sums.sigma.map((s, c) => s + p.stats.sigma[c]) as PlateStats['sigma'], cleanLevel: p.stats.cleanLevel } : p.stats;
            const pics = plate.fps === 50 ? [0, 1] as const : [null] as const;
            for (const f of pics) {
              if (out >= plate.frames) break;
              if (plate.png) await bridge!.encodeWrite(enc, f === null ? p.png : fieldOf(p.png, W, H, f));
              if (plate.exr) {
                const pl = f === null ? p.planes : fieldPlanes(p.planes, W, H, f);
                await bridge!.writeFile(`${folder}/${name}_${String(out).padStart(6, '0')}.exr`, await writeExr({ width: W, height: H, ...pl, source: name, hdr: true }));
              }
              out++;
            }
            next++;
            progress.textContent = `${level}: ${out} / ${plate.frames} plates · ${((performance.now() - t0) / 1000).toFixed(0)} s`;
          }
        };
        for (const k of jobs) {
          if (cancel) break;
          const p: Promise<void> = pool.frame({ type: 'frame', job: k + 1, frame: k + 1, settings: set, a: { kind: 'image', img: flatScene(v) }, want: { rgb16: true }, gpu: h.useGpu() })
            .then((r) => { done.set(k, r.rgb16!); return flush(); }).finally(() => { inFlight.delete(p); });
          inFlight.add(p);
          while (inFlight.size >= pool.size * 2) await Promise.race(inFlight);
        }
        await Promise.all(inFlight); await flush();
        if (enc) { const r = await bridge.encodeFinish(enc, cancel); if (!r.ok) throw new Error(r.error || 'FFmpeg could not write the plates.'); }
        const s = sums as PlateStats | null;
        if (s) stats[level] = { mean: s.mean.map((m) => m / frames) as PlateStats['mean'], sigma: s.sigma.map((m) => m / frames) as PlateStats['sigma'], cleanLevel: s.cleanLevel };
        if (cancel) break;
      }
      const manifest = plateManifest({ look: h.lookName(), fps: plate.fps, frames: plate.frames, levels: levels.filter((l) => stats[l]), stats, w: W, h: H, files });
      await bridge.writeFile(`${folder}/${base}_plates.json`, new TextEncoder().encode(JSON.stringify({ ...manifest, settings: set }, null, 1)));
      progress.textContent = cancel ? 'Stopped. The plates so far are saved.' : `Done in ${((performance.now() - t0) / 1000).toFixed(0)} s. Noise (sigma, mid grey): ${stats.mid ? stats.mid.sigma.map((v) => (v * 255).toFixed(2)).join(' / ') + ' of an 8-bit step' : 'see plates.json'}.`;
      h.status(cancel ? 'NOISE PLATES STOPPED' : `NOISE PLATES SAVED: ${folder}`);
      if (!cancel) void bridge.showInFolder(`${folder}/${base}_plates.json`);
    } catch (e) {
      progress.textContent = `Failed: ${(e as Error).message}`; h.status(`Noise plates failed: ${(e as Error).message}`, true);
    } finally { pool.close(); busy = false; }
  }

  // ---------- 2. start-up and closedown builder ----------
  const SEQ_STORE = 'fkic.chain.sequence';
  let seq: Sequence = (() => { try { const j = JSON.parse(localStorage.getItem(SEQ_STORE) || 'null'); if (j?.items) return j as Sequence; } catch { /* */ } return structuredClone(SAMPLE); })();
  const captions = new Map<string, CaptionSource>();
  const seqOut = { container: 'mp4' as Container, motion: '25i' as OutMotion, size: 'sq768' as OutSize };
  const saveSeq = () => { try { localStorage.setItem(SEQ_STORE, JSON.stringify(seq)); } catch { /* */ } };
  const capIn = el('input', { type: 'file', multiple: true, accept: '.png,.zip,.json', hidden: true }) as HTMLInputElement;
  const seqIn = el('input', { type: 'file', accept: '.json', hidden: true }) as HTMLInputElement;
  document.body.append(capIn, seqIn);
  let capDone: (() => void) | null = null, lastCaption = '';
  capIn.onchange = async () => {
    const files = Array.from(capIn.files ?? []); capIn.value = '';
    if (!files.length) return;
    try {
      const c = await readCaption(await Promise.all(files.map(async (f) => ({ name: f.name, data: new Uint8Array(await f.arrayBuffer()) }))));
      captions.set(c.name, c); lastCaption = c.name;
      h.status(`CAPTION LOADED: ${c.name.toUpperCase()} (${c.frames.length} PICTURE${c.frames.length > 1 ? 'S' : ''}${c.frames.length > 1 ? `, ${c.fps} FPS` : ''})${c.note ? ' · ' + c.note.toUpperCase() : ''}`);
    } catch (e) { h.status(`Caption: ${(e as Error).message}`, true); }
    capDone?.();
  };
  seqIn.onchange = async () => {
    const f = seqIn.files?.[0]; seqIn.value = '';
    if (!f) return;
    try { const j = JSON.parse(await f.text()); if (!Array.isArray(j.items)) throw new Error('no items'); seq = { name: String(j.name || f.name.replace(/\.json$/i, '')), items: j.items.map((it: SeqItem) => ({ ...newItem(ITEM_KINDS.some(([k]) => k === it.kind) ? it.kind : 'black'), ...it })) }; saveSeq(); openSequence(); }
    catch (e) { h.status(`That sequence file couldn't be read: ${(e as Error).message}`, true); }
  };
  const fmtLen = (frames: number) => { const s = frames / FPS; return `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}.${String(frames % FPS).padStart(2, '0')}`; };

  function previewAt(f: number) {
    const at = itemAt(seq, f);
    h.showSignal(`${seq.name}: ${at ? ITEM_KINDS.find(([k]) => k === at.item.kind)![1] : 'end'} at ${fmtLen(f)}`, sequenceFrame(seq, f, captions));
  }
  function openSequence() {
    const rows = seq.items.map((it, i) => {
      const redraw = () => { saveSeq(); openSequence(); };
      const startF = seq.items.slice(0, i).reduce((a, x) => a + Math.max(1, Math.round(x.seconds * FPS)), 0);
      const kind = select<ItemKind>(ITEM_KINDS, it.kind, (v) => { seq.items[i] = { ...newItem(v), seconds: it.seconds, caption: it.caption }; redraw(); });
      const secs = number(it.seconds, 0.04, 600, 0.04, (v) => { it.seconds = v; redraw(); });
      const parts: HTMLElement[] = [el('span', { class: 'small' }, `${i + 1}. ${fmtLen(startF)}`), kind, secs,
        check('Tone', it.tone, (v) => { it.tone = v; saveSeq(); }, tipX('1 kHz line-up tone under this item.', 'X.lineup_tone'))];
      if (it.kind === 'clock') {
        const c = it.clock ??= { time: '17:59:30', face: 'blue', sweep: true };
        const time = el('input', { type: 'text', value: c.time, size: 8, title: 'The time on the clock when this item starts (HH:MM:SS)' }) as HTMLInputElement;
        time.onchange = () => { c.time = /^\d{1,2}:\d{2}(:\d{2})?$/.test(time.value) ? time.value : c.time; time.value = c.time; saveSeq(); };
        parts.push(time, select<ClockFace>([['blue', 'Blue face'], ['black', 'Black face'], ['grey', 'Grey face']], c.face, (v) => { c.face = v; saveSeq(); }),
          check('Sweep', c.sweep, (v) => { c.sweep = v; saveSeq(); }, tipX('On: the second hand sweeps. Off: it ticks once a second.', 'X.station_clock')));
      }
      parts.push(select<string>([['', 'No caption'], ...[...captions.keys()].map((k) => [k, `Caption: ${k}`] as [string, string]),
        ...(it.caption && !captions.has(it.caption) ? [[it.caption, `${it.caption} (load it again)`] as [string, string]] : [])], it.caption ?? '', (v) => { it.caption = v || undefined; saveSeq(); }));
      parts.push(el('button', { class: 'nudge', title: 'Show this item in the viewer, through the current look', onclick: () => previewAt(startF + Math.min(Math.round(it.seconds * FPS) - 1, FPS)) }, '▶'),
        el('button', { class: 'nudge', title: 'Move up', disabled: i === 0, onclick: () => { [seq.items[i - 1], seq.items[i]] = [seq.items[i], seq.items[i - 1]]; redraw(); } }, '↑'),
        el('button', { class: 'nudge', title: 'Move down', disabled: i === seq.items.length - 1, onclick: () => { [seq.items[i + 1], seq.items[i]] = [seq.items[i], seq.items[i + 1]]; redraw(); } }, '↓'),
        el('button', { class: 'nudge', title: 'Remove this item', onclick: () => { seq.items.splice(i, 1); redraw(); } }, '×'));
      return el('div', { class: 'seq-row' }, ...parts);
    });
    let addKind: ItemKind = 'clock';
    const name = el('input', { type: 'text', value: seq.name }) as HTMLInputElement;
    name.onchange = () => { seq.name = name.value.trim() || 'Sequence'; saveSeq(); };
    show('START-UP AND CLOSEDOWN',
      'Build a station start-up or closedown: black, colour bars, the test card, the station clock and your own caption pages, each with or without line-up tone. Every picture is made by a signal generator (it enters after the camera, like the real station\'s) and runs through the current look. Our own card and clock: no real station\'s is copied.',
      row('Name', name),
      el('div', { class: 'seq-list' }, ...rows),
      el('div', { class: 'keys col3' },
        select<ItemKind>(ITEM_KINDS, addKind, (v) => { addKind = v; }),
        el('button', { class: 'key', onclick: () => { seq.items.push(newItem(addKind)); saveSeq(); openSequence(); } }, 'Add item'),
        el('button', { class: 'key', title: 'Load a caption page or animation from the CAPTION tab (its PNG, several PNGs, or the .zip from Export anim). Then pick it on an item.', onclick: () => { capDone = () => openSequence(); capIn.click(); } }, 'Load caption')),
      el('div', { class: 'small' }, `Length ${fmtLen(totalFrames(seq))} (${totalFrames(seq)} frames). Look: ${h.lookName()}. Captions are remembered by name: after reopening the app, load them again.`),
      el('div', { class: 'keys col3' },
        el('button', { class: 'key dark', title: 'Save this sequence as a .json file', onclick: () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(seq, null, 1)], { type: 'application/json' })); a.download = `${seq.name}.tvseq.json`; a.click(); } }, 'Save list'),
        el('button', { class: 'key dark', onclick: () => seqIn.click() }, 'Open list'),
        el('button', { class: 'key dark', title: 'Start again from the sample start-up', onclick: () => { seq = structuredClone(SAMPLE); saveSeq(); openSequence(); } }, 'Sample')),
      row('Video format', select<Container>(Object.entries(CONTAINERS) as [Container, string][], seqOut.container, (v) => { seqOut.container = v; })),
      row('Motion', select<OutMotion>(Object.entries(MOTIONS) as [OutMotion, string][], seqOut.motion, (v) => { seqOut.motion = v; })),
      row('Size', select<OutSize>(Object.entries(SIZES) as [OutSize, string][], seqOut.size, (v) => { seqOut.size = v; })),
      progress,
      el('div', { class: 'keys col3' },
        el('button', { class: 'key red', disabled: !bridge || !h.ffmpegOk() || !seq.items.length, title: bridge ? 'Render the whole sequence through the current look into one video with its tone' : 'Video export needs the desktop app', onclick: () => runSequence() }, 'Export video'),
        closeKey()));
  }

  async function runSequence() {
    if (!bridge || busy) return;
    const ext = seqOut.container;
    const file = await exportPath(`${seq.name}.${ext}`, { name: CONTAINERS[ext], extensions: [ext] }, 'Save the sequence');
    if (!file) return;
    busy = true; cancel = false;
    const set = structuredClone(h.settings()), total = totalFrames(seq), W = 768, H = 576;
    const wavFile = file.replace(/\.[^.\\/]+$/, '') + '_sound.wav';
    const pool = new Pool(h.spec());
    const t0 = performance.now();
    let enc = 0, log: unknown = null;
    try {
      await bridge.writeFile(wavFile, sequenceWav(seq));
      const o = outputArgs({ kind: 'video', file, container: ext, size: seqOut.size, motion: seqOut.motion, sound: true }, h.encoders());
      enc = await bridge.encodeOpen({ file, width: W, height: H, fps: 25, pixFmt: o.pixFmt, outArgs: o.args, audio: { file: wavFile, start: 0, duration: total / FPS } });
      const want = o.pixFmt === 'rgb24' ? { rgb8: true } : { rgb16: true };
      const done = new Map<number, { rgb8?: Uint8ClampedArray; rgb16?: Uint16Array }>();
      let next = 0;
      const flush = async () => {
        while (done.has(next)) {
          const r = done.get(next)!; done.delete(next);
          if (r.rgb8) { const rgb = new Uint8Array(W * H * 3); for (let i = 0, j = 0; i < W * H; i++, j += 4) { rgb[i * 3] = r.rgb8[j]; rgb[i * 3 + 1] = r.rgb8[j + 1]; rgb[i * 3 + 2] = r.rgb8[j + 2]; } await bridge!.encodeWrite(enc, rgb); }
          else await bridge!.encodeWrite(enc, r.rgb16!);
          next++;
          const secs = (performance.now() - t0) / 1000;
          progress.textContent = `${next} / ${total} frames · ${(next / secs).toFixed(1)} a second · about ${Math.round((total - next) / Math.max(1e-6, next / secs))} s left`;
        }
      };
      const inFlight = new Set<Promise<void>>();
      for (let f = 0; f < total && !cancel; f++) {
        const rgb = sequenceFrame(seq, f, captions);
        const p: Promise<void> = pool.frame({ type: 'sigframe', job: f, frame: f, settings: set, title: seq.name, rgb, want, gpu: h.useGpu() })
          .then((r) => { if (r.log && !log) log = r.log; done.set(r.frame, r); return flush(); }).finally(() => { inFlight.delete(p); });
        inFlight.add(p);
        while (inFlight.size >= pool.size * 2) await Promise.race(inFlight);
      }
      await Promise.all(inFlight); await flush();
      const r = await bridge.encodeFinish(enc, cancel); enc = 0;
      if (!r.ok) throw new Error(r.error || 'FFmpeg could not finish the file.');
      const runLog = { ...(log as object ?? {}), sequence: seq, captions: [...captions.values()].map((c) => ({ name: c.name, pictures: c.frames.length, fps: c.fps })),
        tone: { hz: xspec.num('X.lineup_tone'), dbfs: xspec.v('X.lineup_tone', 'dbfs'), source: xspec.describe('X.lineup_tone') }, sound: wavFile, seconds: (performance.now() - t0) / 1000 };
      await bridge.writeFile(file.replace(/\.[^.\\/]+$/, '') + '_runlog.json', new TextEncoder().encode(JSON.stringify(runLog, null, 1)));
      progress.textContent = cancel ? 'Stopped.' : `Done: ${file} (and its sound track as a WAV beside it).`;
      h.status(cancel ? 'SEQUENCE EXPORT STOPPED' : `SEQUENCE EXPORTED: ${file}`);
      if (!cancel) void bridge.showInFolder(file);
    } catch (e) {
      if (enc) await bridge.encodeFinish(enc, true).catch(() => {});
      progress.textContent = `Failed: ${(e as Error).message}`; h.status(`Sequence export failed: ${(e as Error).message}`, true);
    } finally { pool.close(); busy = false; }
  }

  // ---------- 3. captions keyed in at stage G ----------
  const key = { name: '', on: false, mix: 1, start: 0, loop: false };
  /** The extras for PAL frame f of the current picture or clip (undefined = the research chain exactly). */
  function x(f: number): RenderExtras | undefined {
    const out: RenderExtras = {};
    const c = key.on ? captions.get(key.name) : undefined;
    let local = f - key.start;
    if (c && local >= 0) {
      const len = c.frames.length > 1 ? Math.ceil(c.frames.length * 25 / c.fps) : 1;
      if (key.loop && len > 1) local %= len;
      Object.assign(out, { key: captionAt(c, local), keyName: c.name, keyMix: key.mix });
    }
    if (tt.on) out.teletext = teletextJob();
    if (pp.on) out.palplus = { on: true };
    if (snd.on) out.sound = { ...snd.job };
    return Object.keys(out).length ? out : undefined;
  }
  function openKey() {
    const names = [...captions.keys()];
    if (!captions.has(key.name)) key.name = names[0] ?? '';
    const c = captions.get(key.name);
    show('CAPTION KEYED IN',
      'Puts a page or animation from the CAPTION tab over the picture, the way the caption generator fed the vision mixer: its colours are the fill, its see-through parts are the key, and it goes in at stage G, before the studio\'s 4:2:2 pass. So it then goes through PAL, tape, transmission and the set like everything else (soft colour edges, dot crawl and snow on the caption are real). Captions are made and styled in the CAPTION tab.',
      el('div', { class: 'keys col3' },
        el('button', { class: 'key', title: 'Load a caption: one PNG (a page), several PNGs, or the .zip from Export anim', onclick: () => { capDone = () => { key.name = lastCaption; key.on = true; openKey(); h.requestRender(true); }; capIn.click(); } }, 'Load caption'),
        check('Key on', key.on, (v) => { key.on = v; h.requestRender(true); h.refresh(); }, tipX('Key the caption into the picture.', 'X.caption_key'))),
      names.length ? row('Caption', select<string>(names.map((n) => [n, n]), key.name, (v) => { key.name = v; openKey(); h.requestRender(true); })) : el('div', { class: 'small' }, 'No caption loaded yet.'),
      c ? el('div', { class: 'small' }, `${c.frames.length} picture${c.frames.length > 1 ? `s at ${c.fps} fps${c.interlaced ? '' : ' (one a field)'}` : ' (a still page)'}${c.note ? ` · ${c.note}` : ''}`) : el('span'),
      row('Key level (%)', number(Math.round(key.mix * 100), 0, 100, 1, (v) => { key.mix = v / 100; h.requestRender(true); }), 'The keyer\'s level: 100 = fully in. Lower to fade the caption (a mix on the vision mixer).'),
      row('Starts at frame', number(key.start, 0, 1e6, 1, (v) => { key.start = v; h.requestRender(true); }), 'For videos and captures: the PAL frame where the caption comes in (25 a second).'),
      el('div', { class: 'keys col3' }, check('Loop animation', key.loop, (v) => { key.loop = v; h.requestRender(true); }, 'Play an animated caption round and round. Off: it holds its last picture.')),
      el('div', { class: 'small' }, 'The key also goes into video exports and the start-up builder. The Run Log names the caption.'),
      el('div', { class: 'keys col3' }, closeKey()));
  }

  // ---------- 4. teletext pages ----------
  const TT_STORE = 'fkic.chain.teletext';
  const tt = Object.assign({ on: false, text: SAMPLE_PAGE, pageNo: '100', service: 'Studio', clock: '18:00:00', mode: 'text' as TeletextMode, reveal: false, receptions: 1, seed: 1 },
    (() => { try { return JSON.parse(localStorage.getItem(TT_STORE) || '{}'); } catch { return {}; } })(), { on: false });
  const saveTt = () => { try { localStorage.setItem(TT_STORE, JSON.stringify(tt)); } catch { /* */ } };
  const secsOf = (t: string) => { const [a = 0, b = 0, c = 0] = t.split(':').map(Number); return (a || 0) * 3600 + (b || 0) * 60 + (c || 0); };
  const teletextJob = (): TeletextJob => ({ page: pageFromMarkup(tt.text), pageNo: tt.pageNo, service: tt.service, clockStart: secsOf(tt.clock), mode: tt.mode, reveal: tt.reveal, receptions: tt.receptions, seed: tt.seed });
  const ttIn = el('input', { type: 'file', accept: '.tti,.ttix,.txt', hidden: true }) as HTMLInputElement;
  document.body.append(ttIn);
  ttIn.onchange = async () => {
    const f = ttIn.files?.[0]; ttIn.value = ''; if (!f) return;
    const r = readTti(new TextDecoder('latin1').decode(await f.arrayBuffer()));
    tt.text = markupFromPage(r.page); if (r.pageNo) tt.pageNo = r.pageNo; saveTt(); openTeletext(); if (tt.on) h.requestRender(true);
  };
  const xs = () => new SpecTable(h.spec());
  function openTeletext() {
    const area = el('textarea', { rows: 24, cols: 60, spellcheck: false, class: 'tt-edit', value: tt.text,
      title: 'Rows 1 to 24 of the page, one line a row (40 cells; each control code takes a cell). Codes in braces: {red} {yellow} ... text colours, {gred} {gyellow} ... mosaic colours, {newbg} background = current colour, {black} black background, {double} double height, {normal}, {flash}, {steady}, {conceal}, {sep} / {contig} graphics, {hold} / {release}, {start} / {end} a box. {7f} = any byte in hex.' }) as HTMLTextAreaElement;
    let t = 0;
    area.oninput = () => { tt.text = area.value; saveTt(); clearTimeout(t); t = window.setTimeout(() => { if (tt.on) h.requestRender(true); }, 400); };
    const ber = bitErrorRate(xs(), h.settings());
    show('TELETEXT',
      'A teletext page as the set\'s own decoder showed it: 40 x 25 characters in 8 colours with mosaic graphics, character rounding, flashing and double height, driven straight into the picture tube (sharp, pure colours, no PAL decode). The data rides in the hidden lines at the top of the picture, so a snowy or ghosty signal gives wrong or missing characters. Pages are your own: no real service\'s page is copied.',
      el('div', { class: 'keys col3' },
        check('Teletext on', tt.on, (v) => { tt.on = v; h.requestRender(true); h.refresh(); }, tipX('Show the page on the set.', 'X.teletext_display_path')),
        check('Reveal', tt.reveal, (v) => { tt.reveal = v; saveTt(); h.requestRender(true); }, 'The REVEAL button: shows concealed text (quiz answers).'),
        el('button', { class: 'key', title: 'Show the page on its own (the picture behind is black)', onclick: () => { tt.on = true; h.showSignal('Teletext (black picture)', planes(720, 576)); h.refresh(); openTeletext(); } }, 'Show page'),
        el('button', { class: 'key', title: 'Back to the sample page', onclick: () => { tt.text = SAMPLE_PAGE; saveTt(); openTeletext(); if (tt.on) h.requestRender(true); } }, 'Sample page')),
      row('Mode', select<TeletextMode>([['text', 'Text (the page on its own)'], ['mix', 'Mix (letters over the picture)'], ['box', 'Box (boxed parts only: subtitles, newsflash)']], tt.mode, (v) => { tt.mode = v; saveTt(); h.requestRender(true); })),
      row('Page number', (() => { const i = el('input', { type: 'text', value: tt.pageNo, maxLength: 3, size: 4 }) as HTMLInputElement; i.onchange = () => { tt.pageNo = /^[1-8][0-9a-fA-F]{2}$/.test(i.value) ? i.value.toUpperCase() : tt.pageNo; i.value = tt.pageNo; saveTt(); h.requestRender(true); }; return i; })()),
      row('Service name (header)', (() => { const i = el('input', { type: 'text', value: tt.service, maxLength: 22 }) as HTMLInputElement; i.onchange = () => { tt.service = i.value; saveTt(); h.requestRender(true); }; return i; })()),
      row('Header clock at frame 0', (() => { const i = el('input', { type: 'text', value: tt.clock, size: 8 }) as HTMLInputElement; i.onchange = () => { tt.clock = /^\d{1,2}:\d{2}(:\d{2})?$/.test(i.value) ? i.value : tt.clock; i.value = tt.clock; saveTt(); h.requestRender(true); }; return i; })()),
      row('Times received', number(tt.receptions, 1, 20, 1, (v) => { tt.receptions = v; saveTt(); h.requestRender(true); }), 'Each time the page comes round in the magazine cycle, characters that arrive good replace the ones that didn\'t. 1 = the first time.'),
      row('Error pattern', number(tt.seed, 1, 999, 1, (v) => { tt.seed = v; saveTt(); h.requestRender(true); })),
      el('div', { class: 'small' }, `Reception for this look: ${ber.why}.`),
      area,
      el('div', { class: 'small' }, `Codes: ${Object.keys(CODES).map((k) => `{${k}}`).join(' ')}. Mosaic blocks: in a {g...} colour, the characters ! to ? and \` to DEL (or {20} to {7f}) are the 2 x 3 blocks.`),
      el('div', { class: 'keys col3' },
        el('button', { class: 'key dark', title: 'Open a .tti page (the plain page format teletext editors save)', onclick: () => ttIn.click() }, 'Open .tti'),
        el('button', { class: 'key dark', title: 'Save this page as .tti', onclick: () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([writeTti(pageFromMarkup(tt.text), tt.pageNo, tt.service)], { type: 'text/plain' })); a.download = `P${tt.pageNo}.tti`; a.click(); } }, 'Save .tti'),
        closeKey()));
  }

  // ---------- 5. batch and watch folder ----------
  const B = { input: '', output: '', look: '', container: 'mp4' as Container, size: 'sq768' as OutSize, motion: '25i' as OutMotion, sound: true, extras: false, watch: false };
  try { Object.assign(B, JSON.parse(localStorage.getItem('fkic.chain.batch') || '{}'), { watch: false }); } catch { /* */ }
  const saveB = () => { try { localStorage.setItem('fkic.chain.batch', JSON.stringify(B)); } catch { /* */ } };
  let items: BatchItem[] = [], watcher: Watcher | null = null, watchTimer = 0, running = false;
  const listEl = el('div', { class: 'batch-list' });
  const drawList = () => listEl.replaceChildren(...(items.length ? items.map((it) => el('div', { class: `batch-row ${it.state}` },
    el('b', {}, it.state.toUpperCase()), el('span', {}, `${it.name} (${it.kind})`), el('small', {}, it.note))) : [el('div', { class: 'small' }, 'Nothing run yet.')]));
  const looks = () => {
    const list = [...loadPresets().map((p) => ({ name: p.name, p })), ...sampleLooks(xs()).map((p) => ({ name: p.name, p }))];
    return list;
  };
  function batchSettings(): { set: ChainSettings; name: string } {
    const l = looks().find((x) => x.name === B.look);
    return l ? { set: presetSettings(xs(), l.p), name: l.name } : { set: structuredClone(h.settings()), name: `${h.lookName()} (the tab's current look)` };
  }
  async function runQueue() {
    if (running || !bridge) return;
    running = true; busy = true; cancel = false;
    const { set, name } = batchSettings();
    const log: unknown[] = [];
    try {
      for (const it of items) {
        if (it.state !== 'waiting') continue;
        if (cancel) break;
        it.state = 'working'; it.note = 'starting'; drawList();
        try {
          it.out = await runItem(it, { input: B.input, output: B.output, settings: set, lookName: name, spec: h.spec(), encoders: h.encoders(), gpu: h.useGpu(),
            container: B.container, size: B.size, motion: B.motion, sound: B.sound, x: B.extras ? x : undefined },
            (m) => { it.note = m; drawList(); }, () => cancel);
          it.state = cancel ? 'skipped' : 'done'; it.note = cancel ? 'stopped part way' : `→ ${it.out}`;
        } catch (e) { it.state = 'failed'; it.note = (e as Error).message; }
        log.push({ ...it }); drawList();
      }
      if (log.length) await bridge.writeFile(`${B.output}${B.output.includes('\\') ? '\\' : '/'}batch_${stamp()}.json`,
        new TextEncoder().encode(JSON.stringify({ look: name, settings: set, input: B.input, output: B.output, items: log }, null, 1)));
      h.status(`BATCH: ${items.filter((i) => i.state === 'done').length} DONE, ${items.filter((i) => i.state === 'failed').length} FAILED${B.watch ? ' · WATCHING' : ''}`);
    } finally { running = false; busy = false; }
  }
  async function startBatch(watch: boolean) {
    if (!B.input || !B.output) { progress.textContent = 'Pick the folder to read and the folder to write first.'; return; }
    if (B.input === B.output) { progress.textContent = 'Use a different output folder (or the outputs would be read back in).'; return; }
    try {
      const entries = await scan(B.input);
      if (watch) {
        // watch: what's there now is left alone; only new arrivals run
        watcher = new Watcher(entries.map((e) => e.path)); B.watch = true;
        progress.textContent = `Watching ${B.input} every 10 s for new files.`;
        clearInterval(watchTimer);
        watchTimer = window.setInterval(async () => {
          if (!watcher) return;
          try {
            const fresh = watcher.ready(await scan(B.input));
            for (const e of fresh) items.push({ name: e.name, path: e.path, kind: kindOf(e)!, state: 'waiting', note: 'arrived' });
            if (fresh.length) { drawList(); void runQueue(); }
          } catch (e) { progress.textContent = `Watch: ${(e as Error).message}`; }
        }, 10000);
      } else {
        items = entries.map((e) => ({ name: e.name, path: e.path, kind: kindOf(e)!, state: 'waiting' as const, note: '' }));
        drawList();
        if (!items.length) { progress.textContent = 'No pictures, videos or capture folders in that folder.'; return; }
        await runQueue();
      }
      h.refresh();
    } catch (e) { progress.textContent = (e as Error).message; }
  }
  function stopWatch() { clearInterval(watchTimer); watcher = null; B.watch = false; progress.textContent = 'Watch stopped.'; h.refresh(); }
  function openBatch() {
    const lookSel = select<string>([['', 'The tab\'s current look'], ...looks().map((l) => [l.name, l.name] as [string, string])], B.look, (v) => { B.look = v; saveB(); });
    const pathRow = (label: string, get: () => string, pick: () => Promise<string | null>, put: (v: string) => void) =>
      row(label, el('span', { class: 'slider-row' }, el('span', { class: 'small' }, get() || 'not picked'),
        el('button', { class: 'key', onclick: async () => { const p = await pick(); if (p) { put(p); saveB(); openBatch(); } } }, 'Pick')));
    drawList();
    show('BATCH AND WATCH FOLDER',
      'Runs every picture, video and capture folder in one folder through one look, into another folder, each with its own Run Log. Watch keeps looking for new files every 10 seconds and runs them as they arrive (once they have finished copying). The look is used exactly as it is.',
      pathRow('Read from', () => B.input, () => bridge!.pickOpen({ title: 'Folder to read from', folder: true }), (v) => { B.input = v; }),
      pathRow('Write to', () => B.output, () => bridge!.pickFolder(), (v) => { B.output = v; }),
      row('Look', lookSel, 'Your saved looks and the sample looks, or whatever the tab is set to now.'),
      row('Video format', select<Container>(Object.entries(CONTAINERS) as [Container, string][], B.container, (v) => { B.container = v; saveB(); })),
      row('Size', select<OutSize>(Object.entries(SIZES) as [OutSize, string][], B.size, (v) => { B.size = v; saveB(); })),
      row('Motion', select<OutMotion>(Object.entries(MOTIONS) as [OutMotion, string][], B.motion, (v) => { B.motion = v; saveB(); })),
      el('div', { class: 'keys col3' },
        check('Sound', B.sound, (v) => { B.sound = v; saveB(); }, 'Keep each video\'s sound.'),
        check('Use caption / teletext', B.extras, (v) => { B.extras = v; saveB(); }, 'Also key in the caption and show the teletext page that are switched on in EXTRAS.')),
      el('div', { class: 'small' }, 'Pictures come out as PNG (768 x 576), videos and capture folders as video. Videos at 24 fps run at 25 (as PAL telecine did); 30 and 60 fps are standards-converted.'),
      progress, listEl,
      el('div', { class: 'keys col3' },
        el('button', { class: 'key red', disabled: !bridge || running, title: 'Run everything in the folder now', onclick: () => startBatch(false) }, 'Run folder'),
        B.watch ? el('button', { class: 'key', onclick: () => stopWatch() }, 'Stop watching')
          : el('button', { class: 'key', disabled: !bridge, title: 'Leave what is there now; run new files as they arrive', onclick: () => startBatch(true) }, 'Watch folder'),
        el('button', { class: 'key dark', disabled: !running, onclick: () => { cancel = true; } }, 'Stop'),
        closeKey()));
  }

  // ---------- 6. the spec table editor: your own copy, the research table is only read ----------
  const E: SpecEdits = loadEdits();
  const ed = { find: '', stage: '', mine: false };
  let edTimer = 0;
  const useEdits = () => { h.useSpec(applyEdits(h.shipped, E)); h.refresh(); };
  const edIn = el('input', { type: 'file', accept: '.json', hidden: true }) as HTMLInputElement;
  document.body.append(edIn);
  edIn.onchange = async () => {
    const f = edIn.files?.[0]; edIn.value = ''; if (!f) return;
    try { E.rows = readEditsFile(await f.text(), h.shipped); saveEdits(E); if (E.on) useEdits(); openSpec(); }
    catch (e) { progress.textContent = (e as Error).message; }
  };
  function openSpec() {
    const lines = editLines(h.shipped, E);
    const changed = new Set(lines.map((l) => `${l.id}|${l.key}`));
    const stages = Object.entries(h.shipped.stages ?? {});
    const listEl = el('div', { class: 'spec-list' });
    const draw = () => {
      const q = ed.find.toLowerCase();
      const rows = h.shipped.params.filter((p) => (p.status === 'active' || p.status === 'option') && editable(p).length
        && (!ed.stage || p.stage === ed.stage)
        && (!q || `${p.id} ${p.parameter} ${p.unit}`.toLowerCase().includes(q))
        && (!ed.mine || editable(p).some((f) => changed.has(`${p.id}|${f.key}`))));
      listEl.replaceChildren(...rows.slice(0, 120).map((p) => {
        const r = E.rows[p.id];
        const conf = { H: 'high', M: 'medium', L: 'low' }[p.confidence] ?? p.confidence;
        return el('div', { class: 'spec-row' + (editable(p).some((f) => changed.has(`${p.id}|${f.key}`)) ? ' changed' : '') },
          el('div', { class: 'spec-head', title: xdescribe(p.id) }, el('b', {}, p.id), ` ${p.parameter}`),
          el('div', { class: 'small' }, `Confidence ${conf}${p.stand_in ? ' · STAND-IN' : ''} · sources: ${p.sources.join(', ') || 'none'}`),
          ...editable(p).map((f) => {
            const mine = f.key === 'value' ? r?.value : r?.values?.[f.key];
            const cur = typeof mine === 'number' ? mine : f.v;
            const note = el('span', { class: 'small warn' }, rangeNote(p, f.key, cur));
            const inp = el('input', { type: 'number', step: 'any', value: cur }) as HTMLInputElement;
            inp.onchange = () => {
              const v = Number(inp.value);
              const row = E.rows[p.id] ??= {};
              if (!Number.isFinite(v) || v === f.v) { if (f.key === 'value') delete row.value; else delete row.values?.[f.key]; }
              else if (f.key === 'value') row.value = v; else (row.values ??= {})[f.key] = v;
              if (row.value === undefined && !Object.keys(row.values ?? {}).length) delete E.rows[p.id];
              saveEdits(E);
              if (E.on) { clearTimeout(edTimer); edTimer = window.setTimeout(useEdits, 300); }
              openSpec();
            };
            return el('label', { class: 'spec-num' }, el('span', {}, f.key === 'value' ? (p.unit || 'value') : f.key),
              el('span', { class: 'small' }, `research: ${f.v}`), inp,
              el('button', { class: 'key dark', disabled: cur === f.v, title: 'Put this number back to the research value', onclick: () => { inp.value = String(f.v); inp.onchange!(new Event('change')); } }, 'Reset'), note);
          }));
      }), ...(rows.length > 120 ? [el('div', { class: 'small' }, `${rows.length - 120} more: narrow the search.`)] : []),
      ...(rows.length ? [] : [el('div', { class: 'small' }, 'No rows match.')]));
    };
    const find = el('input', { type: 'search', placeholder: 'Search: an id, a word, a unit', value: ed.find }) as HTMLInputElement;
    find.oninput = () => { ed.find = find.value; draw(); };
    draw();
    show('SPEC TABLE (YOUR OWN COPY)',
      'Try your own numbers without touching the research. The shipped table is never changed: your edits are kept separately, and the app only uses them while "Use my edited table" is on. That switch is off every time the app starts, and every Run Log made with it on lists each number you changed.',
      el('div', { class: 'keys col3' },
        check(E.on ? 'Using my edited table' : 'Use my edited table', E.on, (v) => { E.on = v; useEdits(); openSpec(); },
          'On: the engine uses your copy (the research table with your numbers in). Off: the research table exactly as shipped.'),
        check('Only my changes', ed.mine, (v) => { ed.mine = v; draw(); })),
      el('div', { class: 'small' + (lines.length ? ' warn' : '') }, lines.length
        ? `${lines.length} number(s) differ from the research${E.on ? ' and are IN USE now' : ', not in use (switch off)'}.`
        : 'No edits: your copy is the research table.'),
      row('Find', find),
      row('Stage', select<string>([['', 'Every stage'], ...stages.map(([k, t]) => [k, `${k}: ${t}`] as [string, string])], ed.stage, (v) => { ed.stage = v; draw(); })),
      listEl, progress,
      el('div', { class: 'keys col3' },
        el('button', { class: 'key dark', disabled: !lines.length, title: 'Put every number back to the research values (your edits are cleared)', onclick: () => { E.rows = {}; saveEdits(E); if (E.on) useEdits(); openSpec(); } }, 'Reset all'),
        el('button', { class: 'key dark', disabled: !lines.length, title: 'Save your edits as a .json file (to keep, or to send to Claude)', onclick: () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([editsFile(h.shipped, E)], { type: 'application/json' })); a.download = `spec-edits_${stamp()}.json`; a.click(); } }, 'Save edits'),
        el('button', { class: 'key dark', title: 'Open a saved edits file (replaces your current edits)', onclick: () => edIn.click() }, 'Open edits'),
        closeKey()));
  }
  const xdescribe = (id: string) => new SpecTable(h.shipped).describe(id);

  // ---------- 8. PALplus: 16:9 in a 432-line letterbox with the vertical helper in the bars ----------
  const pp = { on: false };   // off at every start
  function openPalplus() {
    const g = palplusGeometry(), from = xspec.v('X.palplus_years', 'from'), set = h.settings();
    show('PALPLUS (WIDESCREEN PAL)',
      `From ${from}, some channels sent 16:9 programmes as PALplus: the wide picture letterboxed in ${g.lines} lines, with the vertical detail the squeeze lost (the "helper") hidden in the ${g.helperLines} lines of black bars, on the colour subcarrier. An ordinary 4:3 set shows the letterbox, and the helper as a faint moving pattern in the bars. This shows that 4:3 set.`,
      el('div', { class: 'keys col3' },
        check(pp.on ? 'PALplus on' : 'PALplus off', pp.on, (v) => {
          pp.on = v;
          if (v && set.framing !== 'letterbox') { set.framing = 'letterbox'; h.status('FRAMING SET TO LETTERBOX FOR PALPLUS'); }
          h.refresh(); h.requestRender(true); openPalplus();
        }, tipX('Adds the helper at the PALplus encoder, after the studio and before the PAL encoder.', 'X.palplus_helper'))),
      el('div', { class: 'small' }, `Use a 16:9 picture. Switching on sets Framing to Letterbox (16:9 lands in ${g.lines} lines). Needs PAL encode (H) on.${set.year < from ? ` This look's year is ${set.year}: PALplus began in ${from}.` : ''}`),
      el('div', { class: 'small warn' }, 'Stand-ins: the helper\'s level (300 mV peak) and its filter (one helper line for each 3 picture lines). A PALplus widescreen set rebuilt the full-height 16:9 picture; that needs a 16:9 output the app doesn\'t have yet.'),
      el('div', { class: 'keys col3' }, closeKey()));
  }

  // ---------- 9. the sound carrier patterning the picture ----------
  const snd: { on: boolean; job: SoundJob } = { on: false, job: { ...SOUND_DEFAULT } };   // off at every start
  function openSound() {
    const set = h.settings(), offAir = set.path === 'home' && set.on.K;
    const upd = () => { if (snd.on) h.requestRender(true); };
    show('SOUND CARRIER ON THE PICTURE',
      'The sound is sent on its own carrier 6 MHz above the picture (and NICAM stereo at 6.55 MHz). A set\'s sound trap keeps it out of the picture, but not completely: what gets through shows as a fine pattern, still on silence and wriggling (herringbone) when there is sound. Off air only.',
      el('div', { class: 'keys col3' },
        check(snd.on ? 'Sound carrier on' : 'Sound carrier off', snd.on, (v) => { snd.on = v; h.refresh(); h.requestRender(true); openSound(); },
          tipX('Adds the sound carrier to the signal after reception, before the set.', 'X.sound_carrier')),
        check('NICAM stereo', snd.job.nicam, (v) => { snd.job.nicam = v; upd(); }, tipX('Also the NICAM carrier: a band of noise-like data either side of 6.552 MHz.', 'X.nicam_carrier'))),
      row('Sound', select<'silence' | 'tone'>([['silence', 'Silence (a still pattern)'], ['tone', '400 Hz line-up tone (the pattern sways)']], snd.job.audio, (v) => { snd.job.audio = v; upd(); }), tipX('What the FM sound carries.', 'X.sound_fm')),
      row('Sound carrier level', select<Country>([['ireland', 'Ireland: picture 10 x the sound power'], ['uk', 'UK: picture 5 x the sound power'], ['bt470', 'BT.470 table: 20 x']], snd.job.country, (v) => { snd.job.country = v; upd(); }), tipX('The transmitter\'s vision to sound power ratio.', 'X.vision_sound_ratio')),
      row('The set\'s sound trap', select<Trap>([['good', 'Good (40 dB)'], ['average', 'Average (32 dB)'], ['poor', 'Poor (24 dB): plainly visible']], snd.job.trap, (v) => { snd.job.trap = v; upd(); }), tipX('How well the set keeps the sound out of the picture.', 'X.sound_trap')),
      el('div', { class: 'small' + (offAir ? '' : ' warn') }, offAir ? 'Shown on this look (home path, reception on). Runs on the processor.' : 'This look has no reception (K): switch to the home path with reception on to see it.'),
      el('div', { class: 'small warn' }, 'Stand-in: the set\'s trap figures (no measured set in the sources). The carrier frequencies, deviation and power ratios are from the DTI System I specification and ODTR.'),
      el('div', { class: 'keys col3' }, closeKey()));
  }

  // ---------- the EXTRAS box ----------
  function box(): HTMLElement {
    return el('fieldset', {}, el('legend', {}, 'Extras'),
      el('div', { class: 'small' }, 'Additions on top of the research chain. Each is off until you use it; none changes the looks.'),
      ...(E.on && editLines(h.shipped, E).length ? [el('div', { class: 'small warn' }, `USING YOUR EDITED SPEC TABLE: ${editLines(h.shipped, E).length} number(s) differ from the research.`)] : []),
      el('div', { class: 'keys col3' },
        el('button', { class: 'key dark', title: 'Make noise plates: the current look\'s noise on its own, as a sequence for Unity', onclick: () => openPlates() }, 'Noise plates'),
        el('button', { class: 'key dark', title: 'Build a start-up or closedown: bars, test card, clock and captions with line-up tone, made into one video through the current look', onclick: () => openSequence() }, 'Start-up'),
        el('button', { class: 'key dark' + (key.on && captions.has(key.name) ? ' on' : ''), title: 'Key a caption from the CAPTION tab into the picture at stage G', onclick: () => openKey() }, 'Caption key'),
        el('button', { class: 'key dark' + (tt.on ? ' on' : ''), title: 'Teletext pages: write a page and show it as the set\'s decoder did, with reception errors', onclick: () => openTeletext() }, 'Teletext'),
        el('button', { class: 'key dark' + (pp.on ? ' on' : ''), title: 'PALplus: 16:9 letterboxed in 432 lines with the vertical helper in the bars, as a 4:3 set showed it', onclick: () => openPalplus() }, 'PALplus'),
        el('button', { class: 'key dark' + (snd.on ? ' on' : ''), title: 'The sound carrier getting into the picture past the set\'s trap', onclick: () => openSound() }, 'Sound carrier'),
        el('button', { class: 'key dark' + (E.on ? ' on' : ''), title: 'Try your own numbers in a copy of the spec table (the research table is never changed)', onclick: () => openSpec() }, 'Spec table'),
        el('button', { class: 'key dark' + (B.watch ? ' on' : ''), title: bridge ? 'Run a whole folder through one look, or watch a folder and run new files as they arrive' : 'Batch needs the desktop app', disabled: !bridge, onclick: () => openBatch() }, B.watch ? 'Batch (watching)' : 'Batch')));
  }
  return { box, x };
}
