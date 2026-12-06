// SETTINGS > Performance (3 Dec 2026, MolkeFKIC: "control cache, storage and performance so we get the most out of the app").
// This computer (processor, memory, graphics card), how much of it exports may use (the TV Chain's own settings in
// src/chain/perf.ts: the same store, shared with the speed work), the desktop app's start-up switches
// (electron/performance.cjs: the high-performance graphics card) and every cache and
// store with its size, where it lives and a way to empty it. Your own saved work is only ever deleted after a second
// click, with a warning. Nothing here changes what the app makes: only how fast, and how much disk it uses.
import { bridge as desktop, type PerfInfo } from '../desktop/bridge';
import { loadPerf, storePerf, resolvePerf, getMachine, setMachine, clearPerfCaches, MAX_WORKERS } from '../chain/perf';

const bridge = desktop?.perf ?? null;

/** your own work kept in the app's storage (the tabs' IndexedDB databases), in plain words */
const DATABASES: Record<string, string> = {
  'fkic-edit': 'EDIT: the pictures and photos inside your edits',
  'fkic-home': 'COMPUTER: your saved pictures, units and maps',
  'fkic-paint-library': 'PAINT: the pictures in your LIBRARY',
};

const VENDORS: Record<number, string> = { 0x10de: 'NVIDIA', 0x1002: 'AMD', 0x8086: 'Intel', 0x1414: 'Microsoft (software)' };
const mb = (b: number) => (b >= 2 ** 30 ? `${(b / 2 ** 30).toFixed(1)} GB` : `${Math.max(0, b / 2 ** 20).toFixed(b < 10 * 2 ** 20 ? 1 : 0)} MB`);

type Kid = Node | string | null | false;
function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}, ...kids: Kid[]): HTMLElementTagNameMap[K] {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null) continue;
    if (k === 'class') n.className = String(v);
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v as EventListener);
    else if (k in n) (n as unknown as Record<string, unknown>)[k] = v;
    else n.setAttribute(k, String(v));
  }
  for (const c of kids) if (c !== null && c !== false) n.append(c);
  return n;
}
/** a slider with − / + and a number box (the app's usual control) */
function slider(label: string, min: number, max: number, step: number, value: number, put: (v: number) => void, help: string, unit = '') {
  const range = el('input', { type: 'range', min, max, step, value }) as HTMLInputElement;
  const box = el('input', { type: 'number', min, max, step, value }) as HTMLInputElement;
  const set = (v: number) => { v = Math.min(max, Math.max(min, Math.round(v / step) * step)); range.value = box.value = String(v); put(v); };
  range.oninput = () => set(Number(range.value)); box.onchange = () => set(Number(box.value));
  return el('label', { class: 'f slider', title: help }, label + unit, el('span', { class: 'slider-row' },
    el('button', { class: 'nudge', title: 'One step less', onclick: (e: Event) => { e.preventDefault(); set(Number(range.value) - step); } }, '−'), range,
    el('button', { class: 'nudge', title: 'One step more', onclick: (e: Event) => { e.preventDefault(); set(Number(range.value) + step); } }, '+'), box));
}
/** a button that asks "Sure?" on the first click and acts on the second (no pop-up boxes) */
function twice(label: string, ask: string, act: () => void | Promise<void>, title: string, cls = 'key') {
  const b = el('button', { class: cls, title }, label) as HTMLButtonElement;
  let armed = 0;
  b.onclick = async () => {
    if (!armed) { b.textContent = ask; b.classList.add('red'); armed = window.setTimeout(() => { armed = 0; b.textContent = label; b.classList.remove('red'); }, 3000); return; }
    clearTimeout(armed); armed = 0; b.disabled = true; b.textContent = 'Working…';
    try { await act(); } finally { b.disabled = false; b.textContent = label; b.classList.remove('red'); }
  };
  return b;
}

/** Build the Performance page. `redraw` draws it again (after a change that alters the numbers shown). */
export function perfPage(redraw: () => void): HTMLElement {
  const page = el('div', { class: 'perf-page' });
  const machine = getMachine();
  const perf = loadPerf();
  const r = resolvePerf(perf, machine);

  // ---------- this computer ----------
  const gpuLine = el('span', {}, 'looking…');
  const nav = navigator as unknown as { gpu?: { requestAdapter(o?: unknown): Promise<{ info?: { vendor?: string; architecture?: string; description?: string; device?: string } } | null> } };
  if (nav.gpu) nav.gpu.requestAdapter({ powerPreference: 'high-performance' }).then((a) => {
    const i = a?.info;
    gpuLine.textContent = a ? [i?.description || i?.device || '', i?.vendor ? i.vendor.toUpperCase() : '', i?.architecture || ''].filter(Boolean).join(' · ') || 'a graphics card (no name given)' : 'none the app can use (the processor does all the work)';
  }).catch(() => { gpuLine.textContent = 'none the app can use'; });
  else gpuLine.textContent = 'none the app can use (the processor does all the work)';
  const sysBox = el('fieldset', {}, el('legend', {}, 'This computer'),
    el('dl', { class: 'perf-sys' },
      el('dt', {}, 'Processor'), el('dd', {}, `${machine.cpu ? `${machine.cpu}, ` : ''}${machine.threads} threads`),
      el('dt', {}, 'Memory'), el('dd', { class: 'perf-mem' }, machine.totalGB ? `${Math.round(machine.totalGB)} GB` : 'the browser doesn\'t say (the desktop app does)'),
      el('dt', {}, 'Graphics card'), el('dd', {}, gpuLine)));

  // ---------- processing (the TV Chain's own settings, shared) ----------
  const gpuTick = el('input', { type: 'checkbox', checked: perf.gpu }) as HTMLInputElement;
  gpuTick.onchange = () => { perf.gpu = gpuTick.checked; put(); };
  const put = () => { storePerf(perf); redraw(); };   // storePerf tells the tabs (the TV CHAIN picks it up at once)
  const procBox = el('fieldset', {}, el('legend', {}, 'Processing'),
    el('p', { class: 'small' }, 'How much of the computer exports may use: the TV CHAIN, EDIT and the LUT maker. Each export thread works on whole frames, so more threads means more frames at once. The pictures are the same whatever these say, bit for bit.'),
    slider('Export threads (0 = automatic)', 0, Math.max(1, Math.min(MAX_WORKERS, machine.threads)), 1, perf.threads, (v) => { perf.threads = v; put(); },
      `Automatic uses every thread (${machine.threads} here), as memory allows. Fewer leaves the computer freer for other work while it exports.`),
    slider('Memory for exports and the preview, GB (0 = automatic)', 0, Math.max(2, Math.floor(machine.totalGB ?? 16)), 1, perf.ramGB, (v) => { perf.ramGB = v; put(); },
      'About 0.3 GB for each export thread, and a fifth for the TV CHAIN preview\'s stage cache (so moving one control only re-runs the stages after it). Automatic is half of this computer\'s memory.'),
    slider('Preview cache, GB (0 = automatic)', 0, 16, 0.25, perf.cacheGB, (v) => { perf.cacheGB = v; put(); },
      'Memory kept for the TV CHAIN preview\'s stages. More means more of your recent changes stay ready. Automatic is a fifth of the memory above (0.25 to 4 GB); at most half of it, and the export threads get the rest.'),
    el('label', { class: 'perf-tick', title: 'Run the PAL stages (encode, transmitter, reception, decoder) on the graphics card: the same pictures, much faster. Off = the processor only (the reference engine). With no usable card the app uses the processor anyway.' },
      gpuTick, ' Use the graphics card for the TV CHAIN\'s PAL stages'),
    el('div', { class: 'panel-display' }, `NOW: ${r.workers} THREAD${r.workers === 1 ? '' : 'S'} · ${r.ramGB} GB · ${(r.cacheMB / 1024).toFixed(1)} GB PREVIEW CACHE${r.limitedByRam ? ' · MORE MEMORY WOULD ALLOW MORE THREADS' : ''}`),
    el('div', { class: 'small' }, 'The speed test (frames a second, and where the time goes) is in TV CHAIN › Performance, with a clip open.'));

  // ---------- the graphics card and window memory (desktop app, start-up switches) ----------
  const gpuBox = el('fieldset', {}, el('legend', {}, 'Graphics card'));
  // ---------- storage and caches ----------
  const storeBox = el('fieldset', {}, el('legend', {}, 'Storage and caches'));
  const yourBox = el('fieldset', {}, el('legend', {}, 'Your saved work in the app'));
  page.append(sysBox, procBox, gpuBox, storeBox, yourBox);

  const cacheRow = (name: string, size: string, where: string, ...keys: Kid[]) => el('div', { class: 'perf-row' },
    el('div', {}, el('b', {}, name), el('div', { class: 'small' }, where)), el('span', { class: 'perf-size' }, size), el('div', { class: 'perf-keys' }, ...keys));

  // the TV CHAIN preview's stage cache lives in memory, in the chain's engine
  const stageRow = cacheRow('TV CHAIN preview stages', `up to ${mb(r.cacheMB * 2 ** 20)}`, 'In memory while the app runs. Each stage\'s last picture, so a change only re-runs what follows it.',
    el('button', { class: 'key', title: 'Empty it now (it fills again as you work; the next change runs the whole chain once)', onclick: () => clearPerfCaches() }, 'Empty'));

  if (!bridge) {
    gpuBox.append(el('p', { class: 'small' }, 'In the desktop app: always use the high-performance graphics card. A browser decides this itself.'));
    storeBox.append(stageRow);
  } else {
    gpuBox.append(el('p', { class: 'small' }, 'Loading…'));
    storeBox.append(stageRow, el('p', { class: 'small' }, 'Loading…'));
    bridge.get().then((info) => {
      setMachine({ threads: info.system.threads, totalGB: info.system.totalGB, cpu: info.system.cpu });
      page.querySelector('.perf-mem')!.textContent = `${Math.round(info.system.totalGB)} GB (${Math.round(info.system.freeGB)} GB free right now)`;
      const cards = info.gpus.map((g) => `${VENDORS[g.vendorId] ?? 'Card'} ${g.deviceId.toString(16).toUpperCase()}${g.active ? ' (in use)' : ''}${g.driver ? `, driver ${g.driver}` : ''}`);
      if (cards.length) gpuLine.after(el('div', { class: 'small' }, `Seen by the app: ${cards.join('; ')}. WebGPU: ${info.gpuStatus.webgpu ?? 'unknown'}.`));

      const s = { ...info.settings };
      const restart = el('div', { class: 'perf-restart', hidden: true }, el('span', {}, 'These take effect when the app starts. '),
        el('button', { class: 'key red', title: 'Close and reopen the app now (save your work first)', onclick: () => bridge.restart() }, 'Restart now'));
      const pending = () => { restart.hidden = s.gpuHighPerformance === info.running.gpuHighPerformance; };
      const save = async (patch: Partial<PerfInfo['settings']>) => { Object.assign(s, await bridge.set(patch)); pending(); };
      const hp = el('input', { type: 'checkbox', checked: s.gpuHighPerformance }) as HTMLInputElement;
      hp.onchange = () => save({ gpuHighPerformance: hp.checked });
      gpuBox.replaceChildren(el('legend', {}, 'Graphics card'),
        el('label', { class: 'perf-tick', title: 'On a computer with two graphics cards, always use the fast one. Your RTX 4070 is the only one in a desktop PC, so this just makes sure.' }, hp, ' Always use the high-performance graphics card'),
        el('p', { class: 'small' }, 'Memory: each window\'s own code is capped by Chromium at about 4 GB, whatever the computer has. The app uses your 64 GB through its export threads, each with memory of its own (Processing, above), so that is the setting to raise for big jobs.'),
        el('p', { class: 'small' }, 'PAINT layers and the DVE always draw on the graphics card; the TV CHAIN uses it for the PAL stages when that is ticked under Processing.'),
        restart);
      pending();

      const thumbsLimit = slider('Preview cache limit, MB', 128, 8192, 128, s.thumbCacheMB, (v) => save({ thumbCacheMB: v }), 'When the previews take more than this, the ones you looked at longest ago are removed (the next look makes them again).');
      storeBox.replaceChildren(el('legend', {}, 'Storage and caches'),
        el('p', { class: 'small' }, 'Caches only make things quicker: emptying one never loses work, it just fills up again as you go.'),
        stageRow,
        cacheRow('File browser previews', `${mb(info.thumbs.bytes)} · ${info.thumbs.count} pictures`, info.folders.thumbs,
          el('button', { class: 'key', title: 'Show the folder in Explorer', onclick: () => bridge.openFolder('thumbs') }, 'Open folder'),
          twice('Empty', 'Empty it?', async () => { await bridge.clearThumbs(); redraw(); }, 'Delete every preview (they are made again when needed)')),
        thumbsLimit,
        cacheRow('The app\'s own cache', mb(info.chromiumCacheBytes), 'Downloaded files and the graphics card\'s compiled programs (shaders). Never your work.',
          twice('Empty', 'Empty it?', async () => { await bridge.clearChromium(); redraw(); }, 'Empty it (the first effect after this may take a moment longer while the card compiles again)')),
        cacheRow('Settings folder', '', info.folders.settings,
          el('button', { class: 'key', title: 'Show the app\'s settings folder in Explorer (recent files, performance.json, previews)', onclick: () => bridge.openFolder('settings') }, 'Open folder')));
    }).catch((e) => { gpuBox.append(el('p', { class: 'small' }, `Couldn't read the desktop settings: ${(e as Error).message}`)); });
  }

  // ---------- your saved work (IndexedDB) ----------
  const est = el('div', { class: 'small' }, '');
  const list = el('div');
  yourBox.append(el('p', { class: 'small' }, 'These are your own work, kept inside the app between sessions. Deleting one can\'t be undone: export anything you want to keep first.'), est, list);
  navigator.storage?.estimate?.().then((e) => {
    const d = (e as { usageDetails?: Record<string, number> }).usageDetails;
    est.textContent = `In use: ${mb(e.usage ?? 0)}${d?.indexedDB ? ` (your saved work ${mb(d.indexedDB)})` : ''}, room for about ${mb(e.quota ?? 0)}.`;
  }).catch(() => { /* */ });
  const idb = indexedDB as IDBFactory & { databases?: () => Promise<{ name?: string }[]> };
  (idb.databases ? idb.databases() : Promise.resolve(Object.keys(DATABASES).map((name) => ({ name })))).then((dbs) => {
    const names = dbs.map((d) => d.name ?? '').filter((n) => n in DATABASES);
    if (!names.length) { list.replaceChildren(el('div', { class: 'small' }, 'Nothing saved inside the app yet.')); return; }
    list.replaceChildren(...names.map((n) => cacheRow(DATABASES[n], '', `Kept as "${n}"`,
      twice('Delete…', 'Really delete?', () => new Promise<void>((ok) => { const q = indexedDB.deleteDatabase(n); q.onsuccess = q.onerror = q.onblocked = () => { ok(); redraw(); }; }),
        'Delete this work for good (click twice). The tab starts empty next time it opens.', 'key dark'))));
  }).catch(() => { /* */ });
  return page;
}
