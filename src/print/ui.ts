// PRINT LAB tab: open a picture, pick a period process (35mm print, instant, press, photocopy, fax) or a recipe,
// adjust, and save a PNG (for a Unity texture) or send it to the EDIT tab. The engine runs in a worker (worker.ts).
import { bridge } from '../desktop/bridge';
import { PrintSettings, PROCESSES, Process, defaults, merge, safeDpi, sheetMm } from './engine';
import { RECIPES, GROUPS, apply, Recipe } from './presets';
import { STOCK_KEYS, describeStock, stock, CameraKind, PrintSize, Surface, Storage, FilmFormat, SceneLight, BwFilter, BwPaper, SlidePrint } from './film';
import { InstantFilm } from './instant';
import { PressKind, Dot, defaultGain } from './press';
import { describe, vals } from './spec';
import { blank, toRgba } from './image';
import { noteRecent, registerOpener } from '../files';
import { saveOut } from '../desktop/save';
import { addToEdit } from '../edit/inbox';
import type { ToWorker, FromWorker } from './worker';
import PrintWorker from './worker?worker&inline';
import { tabStatus } from '../log';

const STORE = 'fkic.print';
type Wipe = 'split' | 'before' | 'after';

/** The built-in test scene (grey ramp, colour patches, fine lines, a red rug), so the tab works with no picture. */
function testScene(w = 900, h = 600) {
  const o = blank(w, h);
  const patches = [[0.40, 0.05, 0.05], [0.05, 0.35, 0.06], [0.04, 0.06, 0.40], [0.45, 0.40, 0.05], [0.05, 0.35, 0.40], [0.40, 0.06, 0.35], [0.42, 0.27, 0.20], [0.18, 0.18, 0.18]];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const u = x / w, v = y / h, i = y * w + x;
    let c: number[];
    if (v < 0.2) c = [u * 1.1, u * 1.1, u * 1.1];
    else if (v < 0.45) c = patches[Math.min(7, Math.floor(u * 8))];
    else if (v < 0.7) { const s = (x >> 1) & 1 ? 0.7 : 0.03; c = u < 0.5 ? [s, s, s] : (u < 0.75 ? [0.01, 0.01, 0.01] : [0.9, 0.9, 0.9]); }
    else { const dx = u - 0.5, dy = v - 0.85; c = dx * dx * 2 + dy * dy * 8 < 0.03 ? [0.42, 0.27, 0.2] : [0.35, 0.04, 0.03]; }
    o.r[i] = c[0]; o.g[i] = c[1]; o.b[i] = c[2];
  }
  return o;
}

export function startPrintLab(root: HTMLElement) {
  // ---------- state ----------
  let set: PrintSettings = defaults();
  let wipePos = 0.5, wipeMode: Wipe = 'after', zoom = 'fit';
  try {
    const s = JSON.parse(localStorage.getItem(STORE) || '{}');
    set = merge(defaults(), s.set); wipePos = s.wipe ?? 0.5; wipeMode = s.wipeMode ?? 'after'; zoom = s.zoom ?? 'fit';
  } catch { /* */ }
  let recipeName = '', recipeFind = '';
  const persist = () => { try { localStorage.setItem(STORE, JSON.stringify({ set, wipe: wipePos, wipeMode, zoom })); } catch { /* */ } };
  let srcId = 0, srcName = 'test scene', srcW = 0, srcH = 0;
  let srcBitmap: ImageBitmap | null = null;
  let outBitmap: ImageBitmap | null = null, outRgba: Uint8ClampedArray | null = null, outW = 0, outH = 0, outMm: [number, number] = [0, 0];
  let notes: string[] = [];
  let job = 0, busy = false, queued = false, fullJob = -1;
  let fullCb: ((m: FromWorker) => void) | null = null;

  const worker: Worker = new PrintWorker();
  worker.onmessage = (e: MessageEvent<FromWorker>) => {
    const m = e.data;
    if (m.job === fullJob && fullCb) { const cb = fullCb; fullCb = null; fullJob = -1; cb(m); return; }
    busy = false;
    if (m.type === 'error') { status(`ERROR: ${m.message}`, true); }
    else if (m.job === job) {
      outRgba = m.rgba; outW = m.w; outH = m.h; outMm = m.mm; notes = m.notes;
      void createImageBitmap(new ImageData(new Uint8ClampedArray(m.rgba), m.w, m.h)).then((b) => { outBitmap?.close(); outBitmap = b; draw(); });
      status(`${PROCESSES.find((p) => p.id === set.process)!.label.toUpperCase()} · ${m.mm[0].toFixed(0)} x ${m.mm[1].toFixed(0)} MM · PREVIEW ${m.w} x ${m.h} PX · ${Math.round(m.ms)} MS`);
      info.textContent = notes.join(' ');
    }
    if (queued) { queued = false; requestRender(); }
  };
  const send = (m: ToWorker, t: Transferable[] = []) => worker.postMessage(m, t);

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
  const canvas = el('canvas', { width: 900, height: 600, tabIndex: 0, 'aria-label': 'Print Lab picture: drag to move the before/after wipe' }) as HTMLCanvasElement;
  const g = canvas.getContext('2d')!;
  const stage = el('div', { class: 'chain-view' }, canvas);
  const monitor = el('div', { class: 'monitor chain-monitor print-monitor' }, stage);
  const statusEl = el('div', { class: 'panel-display' }, 'OPEN A PICTURE (OR DROP ONE HERE). THE TEST SCENE IS LOADED.');
  const status = (msg: string, warn = false) => tabStatus(statusEl, 'PRINT LAB', msg, warn);
  const info = el('div', { class: 'hint' }, '');
  const modeKeys = (['before', 'split', 'after'] as Wipe[]).map((w) => el('button', { class: 'key dark', textContent: w === 'split' ? 'Wipe' : w === 'before' ? 'Before' : 'After',
    title: { before: 'Show the picture you opened (B)', split: 'Before on the left, the print on the right: drag on the picture (W)', after: 'Show only the finished print (A)' }[w],
    onclick: () => { wipeMode = w; persist(); syncKeys(); draw(); } }) as HTMLButtonElement);
  const zoomSel = el('select', { title: 'Fit the window, or exact pixels of the preview (scroll to look around)' },
    ...[['fit', 'Fit'], ['1', '100 %'], ['2', '200 %']].map(([v, t]) => el('option', { value: v, textContent: t, selected: v === zoom }))) as HTMLSelectElement;
  zoomSel.onchange = () => { zoom = zoomSel.value; persist(); draw(); };
  const bar = el('div', { class: 'keys col3 wipe-bar' }, ...modeKeys, el('label', { class: 'f' }, 'View', zoomSel));
  const side = el('main', { class: 'monitor-side', 'data-title': 'Print Lab' }, monitor, bar, statusEl, info);
  const con = el('aside', { class: 'console', 'data-title': 'Print and photo lab' });
  root.append(side, con);
  const syncKeys = () => modeKeys.forEach((b, i) => b.classList.toggle('on', (['before', 'split', 'after'] as Wipe[])[i] === wipeMode));
  syncKeys();

  // ---------- drawing ----------
  function draw() {
    const pic = outBitmap;
    const W = pic ? pic.width : 900, H = pic ? pic.height : 600;
    if (zoom === 'fit') {
      monitor.classList.remove('zoomed');
      const box = monitor.getBoundingClientRect(), bw = Math.max(200, box.width - 4), bh = Math.max(150, box.height - 4);
      const s = Math.min(bw / W, bh / H);
      canvas.width = Math.max(1, Math.round(W * s * devicePixelRatio)); canvas.height = Math.max(1, Math.round(H * s * devicePixelRatio));
      canvas.style.width = `${Math.round(W * s)}px`; canvas.style.height = `${Math.round(H * s)}px`;
    } else {
      monitor.classList.add('zoomed');
      const z = Number(zoom); canvas.width = W * z; canvas.height = H * z; canvas.style.width = `${(W * z) / devicePixelRatio}px`; canvas.style.height = `${(H * z) / devicePixelRatio}px`;
    }
    g.imageSmoothingEnabled = zoom === 'fit';
    g.fillStyle = '#3a3a3a'; g.fillRect(0, 0, canvas.width, canvas.height);
    if (!pic) return;
    const cw = canvas.width, ch = canvas.height;
    const drawBefore = () => {
      if (!srcBitmap) return;
      const s = Math.min(cw / srcBitmap.width, ch / srcBitmap.height), w = srcBitmap.width * s, h = srcBitmap.height * s;
      g.drawImage(srcBitmap, (cw - w) / 2, (ch - h) / 2, w, h);
    };
    if (wipeMode === 'before') drawBefore();
    else if (wipeMode === 'after') g.drawImage(pic, 0, 0, cw, ch);
    else {
      const x = Math.round(cw * wipePos);
      g.save(); g.beginPath(); g.rect(0, 0, x, ch); g.clip(); drawBefore(); g.restore();
      g.save(); g.beginPath(); g.rect(x, 0, cw - x, ch); g.clip(); g.drawImage(pic, 0, 0, cw, ch); g.restore();
      g.fillStyle = '#ffffff'; g.fillRect(x - 1, 0, 2, ch);
    }
  }
  new ResizeObserver(() => { if (!root.hidden) draw(); }).observe(monitor);
  const wipeAt = (e: PointerEvent) => { const r = canvas.getBoundingClientRect(); wipePos = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)); draw(); };
  canvas.addEventListener('pointerdown', (e) => { if (wipeMode !== 'split') { wipeMode = 'split'; syncKeys(); } canvas.setPointerCapture(e.pointerId); wipeAt(e); });
  canvas.addEventListener('pointermove', (e) => { if (canvas.hasPointerCapture(e.pointerId)) wipeAt(e); });
  canvas.addEventListener('pointerup', () => persist());
  canvas.addEventListener('keydown', (e) => {
    const k = e.key.toLowerCase();
    if (k === '[' || k === ']') { e.preventDefault(); stepRecipe(k === ']' ? 1 : -1); return; }
    if (k === 'b') wipeMode = 'before'; else if (k === 'w') wipeMode = 'split'; else if (k === 'a') wipeMode = 'after'; else return;
    syncKeys(); draw(); persist();
  });

  // ---------- rendering ----------
  let timer = 0;
  function previewSettings(): PrintSettings {
    // the preview keeps the long side near 2400 px; Save renders at the full dots per inch
    const s = structuredClone(set);
    s.dpi = safeDpi(s, srcW / srcH, 2400);
    return s;
  }
  function requestRender() {
    clearTimeout(timer);
    if (srcW) status('PRINTING…');
    timer = window.setTimeout(() => {
      if (!srcW) return;
      if (busy) { queued = true; return; }
      busy = true; job++;
      send({ type: 'render', job, id: srcId, settings: previewSettings() });
    }, 60);
    persist(); sizeLine();
  }
  function loadImage(img: ImageBitmap | HTMLImageElement, name: string) {
    const c = document.createElement('canvas');
    // big photos are brought down to 3000 px on the long side: more than any print here needs
    const s = Math.min(1, 3000 / Math.max(img.width, img.height));
    c.width = Math.max(1, Math.round(img.width * s)); c.height = Math.max(1, Math.round(img.height * s));
    const cx = c.getContext('2d')!; cx.drawImage(img, 0, 0, c.width, c.height);
    const data = cx.getImageData(0, 0, c.width, c.height);
    srcId++; srcName = name; srcW = c.width; srcH = c.height;
    void createImageBitmap(c).then((b) => { srcBitmap?.close(); srcBitmap = b; draw(); });
    send({ type: 'load', id: srcId, rgba: data.data, w: c.width, h: c.height }, [data.data.buffer]);
    requestRender(); refreshConsole();
  }
  function loadTestScene() {
    const sc = testScene(), rgba = toRgba(sc);
    srcId++; srcName = 'test scene'; srcW = sc.w; srcH = sc.h;
    void createImageBitmap(new ImageData(new Uint8ClampedArray(rgba), sc.w, sc.h)).then((b) => { srcBitmap?.close(); srcBitmap = b; draw(); });
    send({ type: 'load', id: srcId, rgba, w: sc.w, h: sc.h, linear: { r: sc.r, g: sc.g, b: sc.b } });
    requestRender(); refreshConsole();
  }
  async function openFile(f: File | Blob, name: string) {
    try { const bmp = await createImageBitmap(f); loadImage(bmp, name); bmp.close(); }
    catch { status(`COULD NOT READ ${name.toUpperCase()}: PNG, JPEG, BMP OR WEBP PICTURES ONLY`, true); }
  }
  const fileIn = el('input', { type: 'file', accept: '.png,.jpg,.jpeg,.webp,.bmp,image/*', hidden: true }) as HTMLInputElement;
  fileIn.onchange = () => { const f = fileIn.files?.[0]; if (f) { void noteRecent(f, 'picture'); void openFile(f, f.name); } fileIn.value = ''; };
  root.append(fileIn);
  monitor.addEventListener('dragover', (e) => { e.preventDefault(); monitor.classList.add('drop'); });
  monitor.addEventListener('dragleave', () => monitor.classList.remove('drop'));
  monitor.addEventListener('drop', (e) => { e.preventDefault(); monitor.classList.remove('drop'); const f = e.dataTransfer?.files?.[0]; if (f) { void noteRecent(f, 'picture'); void openFile(f, f.name); } });
  registerOpener({ mode: 'print', label: 'Print Lab', accepts: (k) => k === 'picture', async open(p) {
    const bytes = await bridge!.readFile(p);
    await openFile(new Blob([bytes as BlobPart]), p.split(/[\\/]/).pop() || 'picture');
  } });

  // ---------- saving ----------
  function renderFull(): Promise<Extract<FromWorker, { type: 'done' }>> {
    return new Promise((res, rej) => {
      fullJob = ++job + 100000; // its own number, so a preview finishing meanwhile is not mistaken for it
      fullCb = (m) => (m.type === 'done' ? res(m) : rej(new Error(m.message)));
      const s = structuredClone(set); s.dpi = safeDpi(s, srcW / srcH, 9000);
      send({ type: 'render', job: fullJob, id: srcId, settings: s });
    });
  }
  async function pngBytes(m: { rgba: Uint8ClampedArray; w: number; h: number }): Promise<Uint8Array> {
    const c = document.createElement('canvas'); c.width = m.w; c.height = m.h;
    c.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(m.rgba), m.w, m.h), 0, 0);
    const blob: Blob = await new Promise((r) => c.toBlob((b) => r(b!), 'image/png'));
    return new Uint8Array(await blob.arrayBuffer());
  }
  const baseName = () => `${srcName.replace(/\.[^.]+$/, '').replace(/[^\w-]+/g, '_')}_${set.process}${recipeName ? '_' + recipeName.replace(/[^\w]+/g, '_').slice(0, 30) : ''}`;
  async function save() {
    status('PRINTING AT FULL SIZE…');
    try {
      const m = await renderFull();
      const where = await saveOut(new Blob([(await pngBytes(m)) as BlobPart], { type: 'image/png' }), `${baseName()}.png`, { name: 'PNG picture', extensions: ['png'] });
      status(where ? `SAVED ${m.w} x ${m.h} PX (${set.dpi} DPI) TO ${where.toUpperCase()}` : 'SAVE CANCELLED');
    } catch (e) { status(`ERROR: ${(e as Error).message}`, true); }
  }
  async function toEdit() {
    status('PRINTING AT FULL SIZE FOR THE EDIT…');
    try {
      const m = await renderFull();
      const name = `${baseName()}.png`;
      const msg = await addToEdit({ kind: 'photo', name, files: [{ name, data: await pngBytes(m) }], note: `PRINT LAB: ${recipeName || set.process}` });
      status(String(msg || 'ADDED TO THE EDIT').toUpperCase());
    } catch (e) { status(`ERROR: ${(e as Error).message}`, true); }
  }

  // ---------- controls ----------
  type Num = { label: string; min: number; max: number; step: number; get: () => number; put: (v: number) => void; help: string; unit?: string; id?: string };
  const tip = (help: string, id?: string) => (id ? `${help}\n\n${describe(id)}` : help);
  function slider(n: Num) {
    const range = el('input', { type: 'range', min: n.min, max: n.max, step: n.step, value: n.get() }) as HTMLInputElement;
    const box = el('input', { type: 'number', min: n.min, max: n.max, step: n.step, value: n.get() }) as HTMLInputElement;
    const applyV = (v: number) => {
      if (!Number.isFinite(v)) return;
      v = Math.min(n.max, Math.max(n.min, v));
      n.put(v); range.value = String(v); box.value = String(+v.toFixed(4)); recipeName = ''; requestRender();
    };
    range.oninput = () => applyV(Number(range.value));
    box.onchange = () => applyV(Number(box.value));
    const nudge = (d: number) => applyV(+(n.get() + d * n.step).toFixed(6));
    const minus = el('button', { class: 'nudge', title: `One step down (${n.step})`, onclick: (e: Event) => { e.preventDefault(); nudge(-1); } }, '−');
    const plus = el('button', { class: 'nudge', title: `One step up (${n.step})`, onclick: (e: Event) => { e.preventDefault(); nudge(1); } }, '+');
    return el('label', { class: 'f slider', title: tip(n.help, n.id) }, `${n.label}${n.unit ? ` (${n.unit})` : ''}`, el('span', { class: 'slider-row' }, minus, range, plus, box));
  }
  function toggle(label: string, get: () => boolean, put: (v: boolean) => void, help: string, id?: string, rebuild = false) {
    const b = el('button', { class: 'key' + (get() ? ' on' : ''), title: tip(help, id) }, label) as HTMLButtonElement;
    b.onclick = () => { put(!get()); b.classList.toggle('on', get()); recipeName = ''; requestRender(); if (rebuild) refreshConsole(); };
    return b;
  }
  function choice<T extends string>(label: string, opts: [T, string][], get: () => T, put: (v: T) => void, help: string, id?: string, rebuild = false) {
    const s = el('select', { title: tip(help, id) }, ...opts.map(([v, t]) => el('option', { value: v, textContent: t, selected: v === get() }))) as HTMLSelectElement;
    s.onchange = () => { put(s.value as T); recipeName = ''; requestRender(); if (rebuild) setTimeout(refreshConsole, 0); };
    return el('label', { class: 'f' }, label, s);
  }
  const box = (legend: string, ...kids: (Node | string)[]) => el('fieldset', {}, el('legend', {}, legend), ...kids);
  const sizeEl = el('div', { class: 'panel-display' }, '');
  function sizeLine() {
    if (!srcW) return;
    const [w, h] = sheetMm(set, srcW / srcH), d = safeDpi(set, srcW / srcH, 9000);
    sizeEl.textContent = `SHEET ${w.toFixed(0)} x ${h.toFixed(0)} MM · SAVES AT ${Math.round((w / 25.4) * d)} x ${Math.round((h / 25.4) * d)} PX (${d} DPI)`;
  }

  function pictureBox() {
    return box('Picture',
      el('div', { class: 'keys two' },
        el('button', { class: 'key red', title: 'Open a picture: a photo, a game screenshot, a PAINT or CAPTION export (PNG, JPEG, BMP, WebP). You can also drop one on the monitor.', onclick: () => fileIn.click() }, 'Open picture…'),
        el('button', { class: 'key dark', title: 'Grey ramp, colour patches, fine lines and a red rug: handy for seeing what a process does', onclick: loadTestScene }, 'Test scene')),
      el('div', { class: 'small' }, `Now: ${srcName}${srcW ? ` (${srcW} x ${srcH})` : ''}`));
  }
  function processBox() {
    return box('Process',
      el('div', { class: 'keys col3' }, ...PROCESSES.map((p) => el('button', { class: 'key' + (set.process === p.id ? ' on' : ''), title: p.help,
        onclick: () => { set.process = p.id as Process; recipeName = ''; requestRender(); refreshConsole(); } }, p.label))));
  }
  function recipeBox() {
    const sel = el('select', { title: 'Period recipes: each one only sets the controls below, so you can start from it and adjust.' },
      el('option', { value: '', textContent: recipeName ? recipeName : '— pick a recipe —' }),
      ...GROUPS.map((gname) => el('optgroup', { label: gname } as Record<string, unknown>, ...RECIPES.filter((r) => r.group === gname)
        .map((r) => el('option', { value: r.name, textContent: `${r.name} (${r.year})`, selected: r.name === recipeName }))))) as HTMLSelectElement;
    sel.onchange = () => { const r = RECIPES.find((x) => x.name === sel.value); if (r) useRecipe(r); };
    const cur = RECIPES.find((r) => r.name === recipeName);
    const find = el('input', { type: 'search', placeholder: 'Find a recipe (e.g. slide, sepia, 110)', value: recipeFind,
      oninput: (e: Event) => { recipeFind = (e.target as HTMLInputElement).value; const q = recipeFind.toLowerCase();
        for (const o of Array.from(sel.querySelectorAll('option'))) if (o.value) (o as HTMLOptionElement).hidden = !!q && !`${o.value} ${(o.parentElement as HTMLOptGroupElement).label}`.toLowerCase().includes(q);
        for (const g of Array.from(sel.querySelectorAll('optgroup'))) (g as HTMLElement).hidden = !Array.from(g.querySelectorAll('option')).some((o) => !(o as HTMLOptionElement).hidden); } }) as HTMLInputElement;
    if (recipeFind) setTimeout(() => find.dispatchEvent(new Event('input')), 0);
    return box('Recipes (period looks)', el('label', { class: 'f' }, 'Recipe', sel),
      el('label', { class: 'f', title: 'Type part of a name, a film or a group to shorten the list.' }, 'Find', find),
      el('div', { class: 'keys two' },
        el('button', { class: 'key', title: 'The previous recipe in the list ([ on the picture)', onclick: () => stepRecipe(-1) }, '◀ Previous'),
        el('button', { class: 'key', title: 'The next recipe in the list: step through them all (] on the picture)', onclick: () => stepRecipe(1) }, 'Next ▶')),
      el('div', { class: 'hint' }, cur ? cur.note : `${RECIPES.length} recipes from 1985-95: prints, instants, newspapers, posters, copies and faxes. They set the controls; nothing is hidden.`));
  }
  /** Step through the recipes in list order (the [ and ] keys, and the Previous / Next buttons). */
  function stepRecipe(d: number) { const i = RECIPES.findIndex((r) => r.name === recipeName); useRecipe(RECIPES[i < 0 ? (d > 0 ? 0 : RECIPES.length - 1) : (i + d + RECIPES.length) % RECIPES.length]); }
  function useRecipe(r: Recipe) { set = apply(set, r); recipeName = r.name; requestRender(); refreshConsole(); }

  function photoBoxes(): HTMLElement[] {
    const p = set.photo;
    const kinds: [string, string][] = [['colour', 'Colour negative'], ['slide', 'Slide (reversal)'], ['bw', 'Black and white']];
    const filmSel = el('select', { title: tip('The film stock: its speed sets the grain, its make the colour. Grouped: colour negative, slide, B&W.', `P.stock.${p.stock}`) },
      ...kinds.map(([kd, label]) => el('optgroup', { label } as Record<string, unknown>, ...STOCK_KEYS.filter((k) => stock(k).kind === kd)
        .map((k) => { const row = describeStock(k); return el('option', { value: k, textContent: `${row.parameter} (${row.years?.[0]}-)`, selected: k === p.stock }); })))) as HTMLSelectElement;
    filmSel.onchange = () => { p.stock = filmSel.value; recipeName = ''; requestRender(); setTimeout(refreshConsole, 0); };
    const st = stock(p.stock), isBw = st.kind === 'bw', isSlide = st.kind === 'slide';
    return [
      box('Camera and film',
        choice<CameraKind>('Camera', [['disposable', 'Single-use (plastic lens)'], ['compact', 'Compact 35mm'], ['slr', 'SLR, 50 mm lens']], () => p.camera, (v) => { p.camera = v; },
          'The lens: soft corners, light fall-off and colour fringes come from it.', p.camera === 'disposable' ? 'P.cam.disposable' : p.camera === 'compact' ? 'P.cam.compact' : 'P.cam.slr'),
        el('label', { class: 'f' }, 'Film', filmSel),
        el('div', { class: 'hint' }, describeStock(p.stock).note ?? ''),
        slider({ label: 'Exposure', unit: 'stops', min: -4, max: 4, step: 0.5, get: () => p.exposure, put: (v) => { p.exposure = v; }, help: 'Over or under exposed. Negative film forgives over-exposure more than under (thin negatives print grainy and flat).', id: 'P.neg.latitude' }),
        el('div', { class: 'keys two' },
          toggle('Flash', () => p.flash, (v) => { p.flash = v; }, 'On-camera flash: a bright middle and dark surroundings (art control, not measured).'),
          toggle('Date stamp', () => p.date, (v) => { p.date = v; }, 'The quartz date back burns the date in orange in the corner.', 'P.cam.date_imprint', true)),
        ...(p.date ? [el('label', { class: 'f', title: 'Digits, spaces and an apostrophe, e.g. \'94 7 12' }, 'Date', el('input', { type: 'text', value: p.dateText, maxLength: 12,
          oninput: (e: Event) => { p.dateText = (e.target as HTMLInputElement).value.replace(/[^0-9' -]/g, ''); requestRender(); } }))] : []),
        slider({ label: 'Grain', unit: '× data sheet', min: 0, max: 3, step: 0.1, get: () => p.grain, put: (v) => { p.grain = v; }, help: '1 = the grain the film stock really has at this print size (from its RMS granularity).', id: 'P.neg.selwyn' }),
        slider({ label: 'Lens softness', unit: '× camera', min: 0, max: 3, step: 0.1, get: () => p.lens, put: (v) => { p.lens = v; }, help: '1 = the camera\'s own lens.' }),
        slider({ label: 'Dust on the negative', min: 0, max: 3, step: 0.1, get: () => p.dust, put: (v) => { p.dust = v; }, help: 'Dust and hairs on the negative block the printer\'s light, so they print as WHITE specks (art amount).' })),
      box('Minilab print',
        choice<PrintSize>('Print size', [['enprint', 'Enprint 5 x 3½ in'], ['6x4', '6 x 4 in'], ['7x5', '7 x 5 in'], ['8x10', '10 x 8 in']], () => p.size, (v) => { p.size = v; }, 'The paper size.', 'P.paper.sizes'),
        choice<Surface>('Surface', [['F', 'Glossy (F)'], ['E', 'Lustre (E)'], ['N', 'Matt (N)']], () => p.surface, (v) => { p.surface = v; }, 'Glossy gives the deepest black.', 'P.paper.surfaces'),
        slider({ label: 'White border', unit: 'mm', min: 0, max: 10, step: 0.5, get: () => p.border, put: (v) => { p.border = v; }, help: '0 = borderless.' }),
        slider({ label: 'Auto correction', unit: '0-1', min: 0, max: 1, step: 0.05, get: () => p.correction, put: (v) => { p.correction = v; },
          help: 'How hard the printer pulls every negative toward grey. 1 = full integration to grey: a red rug turns the faces cyan, a dark background makes faces too light.', id: 'P.lab.correction' }),
        slider({ label: 'Density buttons', min: -9, max: 9, step: 1, get: () => p.density, put: (v) => { p.density = v; }, help: 'The operator\'s density keys: + prints darker.', id: 'P.lab.button' }),
        slider({ label: 'Cyan buttons', min: -9, max: 9, step: 1, get: () => p.cyan, put: (v) => { p.cyan = v; }, help: '+ adds cyan to the print (− adds red).', id: 'P.lab.button' }),
        slider({ label: 'Magenta buttons', min: -9, max: 9, step: 1, get: () => p.magenta, put: (v) => { p.magenta = v; }, help: '+ adds magenta (− adds green).', id: 'P.lab.button' }),
        slider({ label: 'Yellow buttons', min: -9, max: 9, step: 1, get: () => p.yellow, put: (v) => { p.yellow = v; }, help: '+ adds yellow (− adds blue).', id: 'P.lab.button' }),
        el('div', { class: 'keys two' }, toggle(isSlide ? 'Show the slide' : 'Show negative', () => p.negative, (v) => { p.negative = v; }, isSlide ? 'Show the slide itself on a lightbox instead of the print.' : 'Show the negative itself instead of the print.'))),
      box('Film, light and processing',
        choice<FilmFormat>('Negative size', [['135', '35 mm (36 x 24)'], ['half', 'Half frame (18 x 24)'], ['110', '110 pocket (13 x 17)'], ['disc', 'Disc (8 x 10)'], ['645', '120, 6 x 4.5'], ['66', '120, 6 x 6'], ['67', '120, 6 x 7']],
          () => p.format, (v) => { p.format = v; }, 'A smaller negative is enlarged more, so the same film prints grainier and softer.', 'P.neg.formats'),
        choice<SceneLight>('Light it was taken in', [['daylight', 'Daylight / flash'], ['tungsten', 'Household bulbs (tungsten)'], ['fluorescent', 'Strip lights (fluorescent)']],
          () => p.light, (v) => { p.light = v; }, 'Daylight film under bulbs goes orange, under tubes green; tungsten film outside goes blue. The minilab pulls a negative most of the way back; a slide keeps it.', 'P.light.cast'),
        slider({ label: 'Push / pull', unit: 'stops', min: -1, max: 4, step: 1, get: () => p.push, put: (v) => { p.push = v; }, help: 'Rated faster and developed longer: more contrast and grain, and the shadows are lost.', id: 'P.neg.push' }),
        slider({ label: 'Expired', unit: 'years', min: 0, max: 40, step: 1, get: () => p.expired, put: (v) => { p.expired = v; }, help: 'Film shot years past its date: fog, lost speed, flatter and grainier.', id: 'P.neg.expired' }),
        ...(isSlide ? [
          el('div', { class: 'keys two' }, toggle('Cross-process', () => p.crossProcess, (v) => { p.crossProcess = v; }, 'Slide film developed as a negative (C-41) and printed on a minilab.', 'P.slide.xpro', true)),
          ...(p.crossProcess ? [] : [choice<SlidePrint>('Printed on', [['ilfochrome', 'Dye-bleach (glossy, contrasty)'], ['rtype', 'Type R (softer)']], () => p.slidePrint, (v) => { p.slidePrint = v; }, 'Reversal paper for prints from slides.', 'P.slide.print')])] : []),
        ...(isBw ? [
          choice<BwFilter>('Lens filter', [['none', 'None'], ['yellow', 'Yellow (8)'], ['orange', 'Orange (21)'], ['red', 'Red (25)'], ['green', 'Green (11)']], () => p.filter, (v) => { p.filter = v; }, 'Coloured filters change which colours print light or dark: red turns blue skies black.', 'P.bw.filters'),
          choice<BwPaper>('Printed on', [['colour', 'Minilab colour paper'], ['rc', 'Darkroom RC (resin coated)'], ['fibre', 'Darkroom fibre'], ['warm', 'Warm-tone fibre'], ['cool', 'Cool-tone paper'], ['sepia', 'Sepia toned'], ['selenium', 'Selenium toned'], ['lith', 'Lith print']],
            () => p.bwPaper, (v) => { p.bwPaper = v; }, 'The chemist printed B&W on colour paper; a darkroom used silver paper, toned if you liked.', 'P.bw.papers', true),
          ...(p.bwPaper !== 'colour' ? [slider({ label: 'Paper grade', min: 0, max: 5, step: 1, get: () => p.grade, put: (v) => { p.grade = v; }, help: '0 = soft and grey, 2 = normal, 5 = blacks and whites only.', id: 'P.bw.grades' })] : [])] : [])),
    ];
  }
  function instantBoxes(): HTMLElement[] {
    const p = set.instant;
    return [box('Instant film',
      choice<InstantFilm>('Film', [['600', 'Square (1981)'], ['sx70', 'Early square (1972)'], ['spectra', 'Wide (1986)'], ['captiva', 'Small (1993)']], () => p.film, (v) => { p.film = v; }, 'The film and its frame.',
        p.film === '600' ? 'P.inst.600' : p.film === 'sx70' ? 'P.inst.sx70' : p.film === 'spectra' ? 'P.inst.spectra' : 'P.inst.captiva'),
      slider({ label: 'Exposure', unit: 'stops', min: -3, max: 3, step: 0.33, get: () => p.exposure, put: (v) => { p.exposure = v; }, help: 'The scene\'s brightness for the camera\'s automatic exposure.' }),
      slider({ label: 'Lighten / darken wheel', min: -3, max: 3, step: 1, get: () => p.lightenDarken, put: (v) => { p.lightenDarken = v; }, help: 'The camera\'s wheel, in marks.', id: 'P.inst.lighten_darken' }),
      slider({ label: 'Temperature', unit: '°C', min: 5, max: 38, step: 1, get: () => p.tempC, put: (v) => { p.tempC = v; }, help: 'Where it developed: cold = lighter and bluer, warm = darker and warmer.', id: 'P.inst.tone' }),
      slider({ label: 'Developed', unit: '0-1', min: 0.2, max: 1, step: 0.05, get: () => p.developed, put: (v) => { p.developed = v; }, help: '1 = fully developed. Lower = looked at too soon (art control).' }),
      slider({ label: 'Chemistry marks', min: 0, max: 1, step: 0.05, get: () => p.chemistry, put: (v) => { p.chemistry = v; }, help: 'Uneven reagent at the edges (art control).' }),
      slider({ label: 'Frame grime', min: 0, max: 1, step: 0.05, get: () => p.frameShade, put: (v) => { p.frameShade = v; }, help: 'The white frame gone grubby (art control).' }))];
  }
  function pressBoxes(): HTMLElement[] {
    const p = set.press, sp = p.kind === 'screenprint';
    const kinds: [PressKind, string][] = [['newspaper', 'Newspaper (newsprint)'], ['magazine', 'Magazine (coated)'], ['poster', 'Poster (offset, uncoated)'], ['screenprint', 'Poster (screen print)']];
    const out = [box('Press',
      choice<PressKind>('Printed as', kinds, () => p.kind, (v) => {
        p.kind = v; p.gain = defaultGain(v);
        p.lpi = v === 'newspaper' ? vals<{ choices: number[] }>('P.ht.news_lpi').choices[1] : v === 'magazine' ? 150 : 100;
        if (v !== 'newspaper') p.colour = true;
      }, 'Which press and paper.', 'P.ht.inks', true),
      ...(p.kind === 'newspaper' ? [el('div', { class: 'keys two' }, toggle('Four colour', () => p.colour, (v) => { p.colour = v; }, 'Off = black ink only (most newspaper photos of the period).', undefined, true))] : []),
      slider({ label: 'Picture width', unit: 'mm', min: 30, max: 600, step: 5, get: () => p.widthMm, put: (v) => { p.widthMm = v; }, help: 'How wide the picture is printed. A newspaper column is about 40 mm.' }),
      slider({ label: 'Paper margin', unit: 'mm', min: 0, max: 30, step: 1, get: () => p.margin, put: (v) => { p.margin = v; }, help: 'Bare paper round the picture.' }))];
    if (sp) {
      out.push(box('Spot inks', el('div', { class: 'hint' }, 'Darkest ink first. Each ink prints the tones darker than its step.'),
        ...p.spots.map((c, i) => el('label', { class: 'f' }, `Ink ${i + 1}`, el('span', { class: 'slider-row' },
          el('input', { type: 'color', value: c, oninput: (e: Event) => { p.spots[i] = (e.target as HTMLInputElement).value; requestRender(); } }),
          el('button', { class: 'nudge', title: 'Remove this ink', onclick: () => { if (p.spots.length > 1) { p.spots.splice(i, 1); requestRender(); refreshConsole(); } } }, '×')))),
        el('div', { class: 'keys two' }, el('button', { class: 'key dark', onclick: () => { if (p.spots.length < 5) { p.spots.push('#888888'); requestRender(); refreshConsole(); } } }, 'Add ink'))));
    } else {
      out.push(box('Screen and ink',
        slider({ label: 'Screen ruling', unit: 'lpi', min: 40, max: 200, step: 5, get: () => p.lpi, put: (v) => { p.lpi = v; }, help: 'Lines of dots per inch.', id: p.kind === 'newspaper' ? 'P.ht.news_lpi' : p.kind === 'magazine' ? 'P.ht.mag_lpi' : 'P.ht.poster_lpi' }),
        choice<Dot>('Dot shape', [['round', 'Round'], ['square', 'Square'], ['elliptical', 'Elliptical (chain)']], () => p.dot, (v) => { p.dot = v; }, 'Where the dots join.', 'P.ht.dot_shapes'),
        slider({ label: 'Dot gain at 50 %', unit: 'points', min: 0, max: 45, step: 1, get: () => p.gain, put: (v) => { p.gain = v; }, help: 'How much the dots spread on the press.', id: 'P.ht.dot_gain' }),
        slider({ label: 'Pre-press allowance', unit: '0-1', min: 0, max: 1, step: 0.05, get: () => p.compensate, put: (v) => { p.compensate = v; }, help: 'How much of the gain the films were made to allow for.' }),
        slider({ label: 'Misregister', unit: 'mm', min: 0, max: 1.5, step: 0.05, get: () => p.register, put: (v) => { p.register = v; }, help: 'Worst plate offset.', id: 'P.ht.register' }),
        slider({ label: 'Ink weight', unit: '× solid density', min: 0.5, max: 1.5, step: 0.05, get: () => p.ink, put: (v) => { p.ink = v; }, help: '1 = the spec\'s solid ink density.', id: 'P.ht.inks' }),
        ...(p.colour ? [slider({ label: 'Black replaces colour', unit: '0-1', min: 0, max: 1, step: 0.05, get: () => p.gcr, put: (v) => { p.gcr = v; }, help: 'Grey component replacement.', id: 'P.ht.tac' })] : []),
        ...(p.kind === 'newspaper' ? [slider({ label: 'Show-through', unit: '0-1', min: 0, max: 1, step: 0.05, get: () => p.showThrough, put: (v) => { p.showThrough = v; }, help: 'The other side of thin newsprint showing (art control).' })] : [])));
    }
    return out;
  }
  function copyBoxes(): HTMLElement[] {
    const p = set.copy;
    return [box('Photocopier',
      slider({ label: 'Generations', min: 1, max: 8, step: 1, get: () => p.generations, put: (v) => { p.generations = v; }, help: 'A copy of a copy of a copy...' }),
      slider({ label: 'Darker / lighter', min: -3, max: 3, step: 0.5, get: () => p.darkness, put: (v) => { p.darkness = v; }, help: 'The machine\'s darkness keys.' }),
      slider({ label: 'Contrast', unit: '× normal', min: 0.5, max: 2, step: 0.05, get: () => p.contrast, put: (v) => { p.contrast = v; }, help: 'How hard the toner switches between white and black.' }),
      el('div', { class: 'keys two' }, toggle('Development electrode', () => p.electrode, (v) => { p.electrode = v; }, 'Off = an older or cheaper machine: big black areas print only at their edges.', 'P.copy.edge_effect')),
      slider({ label: 'Stray toner', min: 0, max: 1, step: 0.05, get: () => p.toner, put: (v) => { p.toner = v; }, help: 'Specks on the white.' }),
      slider({ label: 'Drum streaks', min: 0, max: 1, step: 0.05, get: () => p.streaks, put: (v) => { p.streaks = v; }, help: 'A scratched drum or dirty glass: lines down the page (art control).' }),
      slider({ label: 'Crooked on the glass', unit: '°', min: 0, max: 4, step: 0.1, get: () => p.skew, put: (v) => { p.skew = v; }, help: 'Most each pass is turned.' }),
      slider({ label: 'Picture width', unit: 'mm', min: 40, max: 280, step: 5, get: () => p.widthMm, put: (v) => { p.widthMm = v; }, help: 'Width on the copy.', id: 'P.copy.optics' }))];
  }
  function faxBoxes(): HTMLElement[] {
    const p = set.fax;
    return [box('Fax',
      el('div', { class: 'keys two' },
        toggle('Fine', () => p.fine, (v) => { p.fine = v; }, 'Fine resolution: 7.7 lines per mm instead of 3.85.', 'P.fax.vertical'),
        toggle('Photo', () => p.photo, (v) => { p.photo = v; }, 'Photo mode: greys as a dot pattern.', 'P.fax.photo_mode')),
      slider({ label: 'Lighter / darker', min: -1, max: 1, step: 0.1, get: () => p.threshold, put: (v) => { p.threshold = v; }, help: 'Where grey turns black.' }),
      el('label', { class: 'f', title: 'The sending machine\'s header line across the top' }, 'Header', el('input', { type: 'text', value: p.header, maxLength: 60,
        oninput: (e: Event) => { p.header = (e.target as HTMLInputElement).value; requestRender(); } })),
      choice<'white' | 'beige' | 'yellow'>('Thermal paper', [['white', 'White'], ['beige', 'Beige'], ['yellow', 'Yellow']], () => p.paper, (v) => { p.paper = v; }, 'The roll in the machine.', 'P.fax.thermal'),
      slider({ label: 'Line errors', unit: 'per page', min: 0, max: 60, step: 1, get: () => p.errors, put: (v) => { p.errors = v; }, help: 'A noisy phone line: repeated or broken lines.' }),
      slider({ label: 'Years since', min: 0, max: 30, step: 1, get: () => p.years, put: (v) => { p.years = v; }, help: 'Thermal paper fades and browns within about five years.', id: 'P.fax.thermal' }),
      slider({ label: 'Picture width', unit: 'mm', min: 40, max: 205, step: 5, get: () => p.widthMm, put: (v) => { p.widthMm = v; }, help: 'Width on the page (the page is 215 mm).', id: 'P.fax.line' }))];
  }
  function ageBox() {
    const a = set.age, w = set.wear;
    const kids: (Node | string)[] = [];
    if (set.process !== 'copy' && set.process !== 'fax') kids.push(
      slider({ label: 'Years', min: 0, max: 40, step: 1, get: () => a.years, put: (v) => { a.years = v; }, help: 'Years since it was printed.', id: 'P.age.fade' }),
      ...(set.process !== 'press' ? [choice<Storage>('Kept', [['album', 'In an album (dark)'], ['display', 'On a wall indoors'], ['sunny', 'In a sunny window']], () => a.storage, (v) => { a.storage = v; }, 'Dark storage and light fade different dyes.', 'P.age.fade')] : []));
    kids.push(el('div', { class: 'hint' }, 'Wear below is art control, not measured.'),
      slider({ label: 'Creases', min: 0, max: 4, step: 1, get: () => w.creases, put: (v) => { w.creases = v; }, help: 'Folds across the sheet.' }),
      slider({ label: 'Pin holes', min: 0, max: 4, step: 1, get: () => w.pins, put: (v) => { w.pins = v; }, help: 'Drawing pins in the corners.' }),
      slider({ label: 'Worn corners', min: 0, max: 1, step: 0.05, get: () => w.corners, put: (v) => { w.corners = v; }, help: 'Rubbed corners and edges.' }),
      slider({ label: 'Mug ring', min: 0, max: 1, step: 0.05, get: () => w.ring, put: (v) => { w.ring = v; }, help: 'A tea or pint ring.' }),
      slider({ label: 'Smoke and grime', min: 0, max: 1, step: 0.05, get: () => w.grime, put: (v) => { w.grime = v; }, help: 'Years on a pub wall.' }));
    return box('Age and wear', ...kids);
  }
  function outputBox() {
    return box('Save',
      slider({ label: 'Dots per inch', min: 72, max: 1200, step: 12, get: () => set.dpi, put: (v) => { set.dpi = v; }, help: 'Saving resolution. 300 is plenty for a texture; halftone screens need 600 or more to keep their dots crisp. Very big sheets are capped at 9000 px.' }),
      slider({ label: 'Random seed', min: 1, max: 9999, step: 1, get: () => set.seed, put: (v) => { set.seed = v; }, help: 'Grain, dust and errors come from this number: the same number always makes the same print.' }),
      sizeEl,
      el('div', { class: 'keys two' },
        el('button', { class: 'key red', title: 'Save the finished sheet as a PNG at the dots per inch above (sRGB; ready for a Unity texture)', onclick: save }, 'Save PNG…'),
        el('button', { class: 'key red', title: 'Put the finished sheet in the EDIT tab\'s bin', onclick: toEdit }, 'Add to edit'),
        el('button', { class: 'key dark', title: 'Back to the starting settings for every process', onclick: () => { set = defaults(); recipeName = ''; requestRender(); refreshConsole(); } }, 'Reset all')));
  }
  function refreshConsole() {
    const top = con.scrollTop;
    con.replaceChildren(pictureBox(), processBox(), recipeBox(),
      ...(set.process === 'photo' ? photoBoxes() : set.process === 'instant' ? instantBoxes() : set.process === 'press' ? pressBoxes() : set.process === 'copy' ? copyBoxes() : faxBoxes()),
      ageBox(), outputBox());
    con.scrollTop = top; sizeLine();
  }

  refreshConsole();
  loadTestScene();
  return {
    refresh() { draw(); requestRender(); },
    test: { get settings() { return set; }, set(s: PrintSettings) { set = merge(defaults(), s); refreshConsole(); requestRender(); }, useRecipe: (name: string) => { const r = RECIPES.find((x) => x.name === name); if (r) useRecipe(r); },
      get busy() { return busy; }, get out() { return { w: outW, h: outH, mm: outMm, rgba: outRgba }; }, loadUrl: async (u: string) => { const b = await (await fetch(u)).blob(); await openFile(b, u.split('/').pop() || 'picture'); } },
  };
}
