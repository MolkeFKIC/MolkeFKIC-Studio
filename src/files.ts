// The file manager (FILE menu in the menu bar): recent files, a project folder to browse, and the output folder
// exports go to. In the desktop app it uses the small file bridge (electron/preload.cjs); in a plain browser it can
// only remember names and save through the browser's downloads.
// Each mode registers what it can open; picking a file switches to that mode and opens it there.
import { bridge, type FilesState, type FolderEntry } from './desktop/bridge';
import { join } from './desktop/save';
import { log } from './log';

export type Kind = 'picture' | 'exr' | 'video' | 'capture' | 'folder' | 'look' | 'lut' | 'other';
type State = FilesState;
type Entry = FolderEntry;
const fb = bridge?.files ?? null;

export interface Opener { mode: string; label: string; accepts: (kind: Kind) => boolean; open: (path: string, kind: Kind) => void | Promise<void> }
const openers: Opener[] = [];
// Speed (4 Dec 2026): tabs start when first needed (main.ts), so openers can arrive in any order. They are kept in the
// order the tabs always started in (the first tab that accepts a file opens it), and every tab is started before the
// list is used.
const MODE_ORDER = ['paint', 'chain', 'edit', 'audio', 'music', 'dve', 'texture', 'home', 'print', 'camcorder'];
const rank = (o: Opener) => { const r = MODE_ORDER.indexOf(o.mode); return r < 0 ? MODE_ORDER.length : r; };
export function registerOpener(o: Opener) { openers.push(o); openers.sort((a, b) => rank(a) - rank(b)); }
let startTabs: (() => void) | null = null, tabsStarted: Promise<void> = Promise.resolve();
/** main.ts: how to start every tab now (so each has registered what it opens), and when the idle start-up is done */
export function setTabStarter(now: () => void, done: Promise<void>) { startTabs = now; tabsStarted = done; }
const allOpeners = () => { startTabs?.(); return openers; };

export function kindOf(name: string, dir = false): Kind {
  if (dir) return 'folder';
  const n = name.toLowerCase();
  if (n.endsWith('.exr')) return 'exr';
  if (/\.(png|jpe?g|webp|bmp|gif)$/.test(n)) return 'picture';
  if (/\.(mp4|mov|m4v|mkv|avi|mts|m2ts|mxf|webm|mpg|mpeg|dv|wmv|tiff?)$/.test(n)) return 'video';
  if (n.endsWith('.json')) return 'look';
  if (n.endsWith('.cube')) return 'lut';
  return 'other';
}
const KIND_TAG: Record<string, string> = { picture: 'PIC', exr: 'EXR', video: 'VID', capture: 'CAP', folder: 'DIR', look: 'LOOK', lut: 'LUT', other: '?' };
const baseName = (p: string) => p.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || p;
const dirName = (p: string) => p.replace(/[\\/][^\\/]*$/, '');

// ---------- state ----------
const LOCAL = 'fkic.files'; // the browser's fallback: names only
let state: State = { recent: [], projectFolder: '', outputFolder: '', straightToOutput: false };
if (!fb) { try { state.recent = JSON.parse(localStorage.getItem(LOCAL) || '[]'); } catch { /* */ } }
const ready = fb ? fb.state().then((s) => { state = s; }) : Promise.resolve();
let redraw = () => {};

/** Remember a file or folder that was just opened (by path in the desktop app; a File from a picker or a drop). */
export async function noteRecent(f: File | string, kind?: Kind) {
  const p = typeof f === 'string' ? f : bridge?.pathOf(f) || '';
  const k = kind ?? kindOf(typeof f === 'string' ? f : f.name);
  if (fb && p) { state = await fb.addRecent(p, k); redraw(); return; }
  if (!fb) {
    const name = typeof f === 'string' ? f : f.name;
    state.recent = [{ path: name, kind: k, when: new Date().toISOString() }, ...state.recent.filter((r) => r.path !== name)].slice(0, 30);
    try { localStorage.setItem(LOCAL, JSON.stringify(state.recent)); } catch { /* */ }
    redraw();
  }
}


// ---------- the panel ----------
type Tab = 'recent' | 'project' | 'output';
export function startFileManager(button: HTMLElement, panel: HTMLElement, setMode: (m: string) => void) {
  let tab: Tab = 'recent', browsing = '', listing: { dir: string; parent: string; entries: Entry[] } | null = null, filter: Kind | 'all' = 'all', note = '';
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
  const ago = (iso: string) => {
    const s = (Date.now() - Date.parse(iso)) / 1000;
    return s < 90 ? 'just now' : s < 5400 ? `${Math.round(s / 60)} min ago` : s < 129600 ? `${Math.round(s / 3600)} h ago` : `${Math.round(s / 86400)} days ago`;
  };
  const size = (b: number) => (b > 1e9 ? `${(b / 1e9).toFixed(1)} GB` : b > 1e6 ? `${(b / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1e3))} KB`);

  async function open(path: string, kind: Kind) {
    const o = allOpeners().find((x) => x.accepts(kind));
    if (!o) { note = `Nothing in the app opens ${baseName(path)} yet.`; return draw(); }
    setMode(o.mode); show(false);
    try { await o.open(path, kind); } catch (e) { note = `Couldn't open ${baseName(path)}: ${(e as Error).message}`; log.warn('FILE', note); show(true); }
  }
  async function browse(dir: string) {
    if (!fb) return;
    try { listing = await fb.browse(dir); browsing = listing.dir; note = ''; }
    catch (e) { listing = null; note = (e as Error).message; }
    draw();
  }
  const isCapture = (l: { entries: Entry[] } | null) => !!l && l.entries.some((e) => /^frame_\d+\.exr$/i.test(e.name));

  function row(name: string, sub: string, kind: string, onOpen: (() => void) | null, extra: Node[] = [], dim = false) {
    return el('div', { class: 'fm-row' + (dim ? ' dim' : ''), title: onOpen ? 'Open' : '' },
      el('span', { class: `fm-tag k-${kind}` }, KIND_TAG[kind] ?? '?'),
      el('button', { class: 'fm-name', disabled: !onOpen, onclick: () => onOpen?.() }, el('b', {}, name), el('small', {}, sub)),
      ...extra);
  }

  function draw() {
    const tabs = el('div', { class: 'fm-tabs' }, ...([['recent', 'Recent'], ['project', 'Project folder'], ['output', 'Output']] as [Tab, string][]).map(([t, label]) =>
      el('button', { class: 'fm-tab' + (tab === t ? ' on' : ''), onclick: () => { tab = t; note = ''; if (t === 'project' && state.projectFolder && !listing) void browse(browsing || state.projectFolder); else draw(); } }, label)));
    const body = el('div', { class: 'fm-body' });
    if (tab === 'recent') {
      if (!state.recent.length) body.append(el('p', { class: 'fm-empty' }, 'Nothing opened yet. Pictures, videos and capture folders you open show up here.'));
      for (const r of state.recent) {
        const k = (r.kind || kindOf(r.path)) as Kind;
        const can = !!fb && !r.missing && allOpeners().some((o) => o.accepts(k));
        const extra: Node[] = fb ? [
          el('button', { class: 'nudge', title: 'Show it in Explorer', onclick: () => bridge!.showInFolder(r.path) }, '⌕'),
          el('button', { class: 'nudge', title: 'Take it off this list (the file itself is not touched)', onclick: async () => { state = await fb.forget(r.path); draw(); } }, '×')] : [];
        body.append(row(baseName(r.path), `${r.missing ? 'MISSING · ' : ''}${fb ? dirName(r.path) + ' · ' : ''}${ago(r.when)}`, k, can ? () => open(r.path, k) : null, extra, !can));
      }
      if (!fb && state.recent.length) body.append(el('p', { class: 'fm-empty' }, 'In the browser the app only knows the names: open or drop the file again. The desktop app reopens them with one click.'));
      if (state.recent.length) body.append(el('div', { class: 'fm-foot' }, ...(fb ? [el('button', { class: 'key red', title: 'See them all as previews, full screen (Ctrl+Shift+B)', onclick: () => { show(false); openBrowser('', 'recent'); } }, 'Previews ⤢'), ' '] : []), el('button', { class: 'key dark', onclick: async () => {
        if (fb) state = await fb.forget(''); else { state.recent = []; try { localStorage.removeItem(LOCAL); } catch { /* */ } }
        draw();
      } }, 'Clear list')));
    } else if (tab === 'project') {
      if (!fb) body.append(el('p', { class: 'fm-empty' }, 'Browsing folders works in the desktop app (MolkeFKIC Studio for Windows).'));
      else {
        body.append(el('div', { class: 'fm-bar' },
          ...(state.projectFolder ? [el('button', { class: 'key red', title: 'Full-screen browser with previews of every picture, EXR frame, video and capture (Ctrl+Shift+B)', onclick: () => { show(false); openBrowser(browsing || state.projectFolder); } }, 'Previews ⤢')] : []),
          el('button', { class: 'key', title: 'Pick the folder you keep this job\'s pictures, videos and captures in', onclick: async () => { state = await fb.pickProject(); listing = null; if (state.projectFolder) void browse(state.projectFolder); else draw(); } }, state.projectFolder ? 'Change folder' : 'Pick folder'),
          ...(listing?.parent ? [el('button', { class: 'key dark', title: 'Up one folder', onclick: () => browse(listing!.parent) }, '▲ Up')] : []),
          ...(listing ? [el('button', { class: 'key dark', title: 'Show this folder in Explorer', onclick: () => bridge!.showInFolder(join(listing!.dir, '.')) }, 'Explorer')] : []),
          el('select', { title: 'Show only one kind of file', onchange: (e: Event) => { filter = (e.target as HTMLSelectElement).value as Kind | 'all'; draw(); } },
            ...([['all', 'All'], ['picture', 'Pictures'], ['exr', 'EXR'], ['video', 'Videos'], ['look', 'Looks']] as [string, string][]).map(([v, t]) => el('option', { value: v, textContent: t, selected: filter === v })))));
        if (!state.projectFolder) body.append(el('p', { class: 'fm-empty' }, 'Pick a project folder and its pictures, videos and capture folders list here. Click one to open it.'));
        else if (listing) {
          body.append(el('div', { class: 'fm-path', title: listing.dir }, listing.dir));
          if (isCapture(listing)) body.append(row(`Open this folder as a capture`, `${listing.entries.filter((e) => /^frame_\d+\.exr$/i.test(e.name)).length} frames`, 'capture', () => open(listing!.dir, 'capture')));
          const shown = listing.entries.filter((e) => e.dir || filter === 'all' || kindOf(e.name) === filter);
          if (!shown.length) body.append(el('p', { class: 'fm-empty' }, 'Nothing here the app can open.'));
          for (const e of shown) {
            const k = kindOf(e.name, e.dir);
            if (e.dir) body.append(row(e.name, 'folder', 'folder', () => browse(e.path)));
            else {
              const can = allOpeners().some((o) => o.accepts(k));
              body.append(row(e.name, `${size(e.size)} · ${new Date(e.mtime).toLocaleString()}`, k, can ? () => open(e.path, k) : null, [], !can));
            }
          }
        }
      }
    } else {
      body.append(el('p', { class: 'fm-empty' }, 'Where pictures, videos, Run Logs and LUTs are saved. Every Save dialog starts here.'));
      if (!fb) body.append(el('p', { class: 'fm-empty' }, 'In the browser, saves go to your Downloads folder. The desktop app can use any folder.'));
      else {
        body.append(el('div', { class: 'fm-path', title: state.outputFolder }, state.outputFolder || 'No output folder yet (Save dialogs start where Windows last left them).'),
          el('div', { class: 'fm-bar' },
            el('button', { class: 'key', onclick: async () => { state = await fb.pickOutput(); draw(); } }, state.outputFolder ? 'Change folder' : 'Pick folder'),
            ...(state.outputFolder ? [el('button', { class: 'key dark', title: 'Open it in Explorer', onclick: () => bridge!.showInFolder(join(state.outputFolder, '.')) }, 'Explorer')] : [])),
          el('label', { class: 'fm-check', title: 'On: stills, Run Logs, LUTs and measurements save straight into the output folder with their automatic names, with no Save dialog. Videos and frame sequences still ask, so you can name them.' },
            el('input', { type: 'checkbox', checked: state.straightToOutput, disabled: !state.outputFolder, onchange: async (e: Event) => { state = await fb.setStraight((e.target as HTMLInputElement).checked); draw(); } }),
            ' Save stills and logs straight here (no Save dialog)'));
      }
    }
    panel.replaceChildren(el('h2', {}, 'FILES'), tabs, body, ...(note ? [el('p', { class: 'fm-note' }, note)] : []));
  }
  redraw = () => { if (!panel.hidden) draw(); };

  function show(open: boolean) {
    if (open) { draw(); if (tab === 'project' && state.projectFolder) void browse(browsing || state.projectFolder); }
    panel.hidden = !open; button.classList.toggle('on', open); button.setAttribute('aria-expanded', String(open));
  }
  button.addEventListener('click', (e) => { e.stopPropagation(); void ready.then(() => show(panel.hidden)); });
  document.addEventListener('mousedown', (e) => { if (!panel.hidden && !panel.contains(e.target as Node) && e.target !== button) show(false); });
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !panel.hidden) { show(false); e.stopImmediatePropagation(); }
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'o' && e.shiftKey) { e.preventDefault(); void ready.then(() => show(panel.hidden)); }
  }, true);
  // ---------- the full-screen file browser, with previews ----------
  let fbEl: HTMLElement | null = null;
  const PREF = 'fkic.files.browser';
  const pref: { previews: boolean; tile: number; sort: 'name' | 'new' | 'size' } = { previews: true, tile: 220, sort: 'name' };
  try { Object.assign(pref, JSON.parse(localStorage.getItem(PREF) || '{}')); } catch { /* */ }
  const savePref = () => { try { localStorage.setItem(PREF, JSON.stringify(pref)); } catch { /* */ } };
  const thumbs = new Map<string, Promise<string | null>>(); // this session's previews (the app also keeps them on disk)
  const thumbOf = (p: string, w: number) => {
    const k = `${p}|${w}`;
    if (!thumbs.has(k)) thumbs.set(k, fb ? fb.thumb(p, w).catch(() => null) : Promise.resolve(null));
    return thumbs.get(k)!;
  };

  function openBrowser(dir: string, mode: 'folder' | 'recent' = 'folder') {
    if (!fb) return;
    let cur: { dir: string; parent: string; entries: Entry[] } | null = null, sel: Entry | null = null, search = '', view = mode;
    let kindFilter: Kind | 'all' = 'all', msg = '';
    fbEl?.remove();
    const root = el('div', { class: 'fb-screen', tabIndex: -1 });
    fbEl = root; document.body.append(root);
    const io = new IntersectionObserver((list) => {
      for (const it of list) if (it.isIntersecting) { io.unobserve(it.target); load(it.target as HTMLElement); }
    }, { root, rootMargin: '300px' });
    function load(box: HTMLElement) {
      const p = box.dataset.thumb!;
      void thumbOf(p, 320).then((u) => { if (u) box.replaceChildren(el('img', { src: u, alt: '', draggable: false })); else box.classList.add('none'); });
    }
    const close = () => { io.disconnect(); root.remove(); fbEl = null; window.removeEventListener('keydown', keys, true); };
    async function go(d: string) {
      try { cur = await fb!.browse(d); sel = null; msg = ''; view = 'folder'; } catch (e) { msg = (e as Error).message; }
      draw();
    }
    const asEntries = (): Entry[] => state.recent.filter((r) => !r.missing).map((r) => ({ name: baseName(r.path), path: r.path, dir: r.kind === 'capture' || r.kind === 'folder', size: 0, mtime: Date.parse(r.when) }));
    const kindOfEntry = (e: Entry): Kind => e.dir ? (e.frames ? 'capture' : (view === 'recent' ? 'capture' : 'folder')) : kindOf(e.name);
    const openEntry = async (e: Entry) => {
      const k = kindOfEntry(e);
      if (k === 'folder') return go(e.path);
      if (!allOpeners().some((o) => o.accepts(k))) { msg = `Nothing in the app opens ${e.name} yet.`; return draw(); }
      close(); await open(e.path, k);
    };
    function tile(e: Entry) {
      const k = kindOfEntry(e), can = k === 'folder' || allOpeners().some((o) => o.accepts(k));
      const pic = el('div', { class: 'fb-pic' });
      const src = k === 'capture' ? e.first : !e.dir && k !== 'look' && k !== 'lut' && k !== 'other' ? e.path : '';
      if (pref.previews && src) { pic.dataset.thumb = src; io.observe(pic); }
      else pic.append(el('span', { class: 'fb-icon' }, k === 'folder' ? '📁' : KIND_TAG[k] ?? '?'));
      const sub = k === 'capture' ? `${e.frames ? `${e.frames} frames` : 'capture'}` : e.dir ? 'folder' : `${size(e.size)} · ${new Date(e.mtime).toLocaleDateString()}`;
      const t: HTMLElement = el('button', { class: 'fb-tile' + (sel === e ? ' sel' : '') + (can ? '' : ' dim'), title: `${e.name}\n${e.path}\nClick to see it bigger, double-click to open`,
        onclick: () => { sel = e; root.querySelectorAll('.fb-tile.sel').forEach((x) => x.classList.remove('sel')); t.classList.add('sel'); root.querySelector('.fb-side')?.replaceWith(detail()); },
        ondblclick: () => openEntry(e) },
        pic, el('span', { class: `fm-tag k-${k}` }, KIND_TAG[k] ?? '?'), el('b', {}, e.name), el('small', {}, sub));
      return t;
    }
    function detail(): HTMLElement {
      if (!sel) return el('aside', { class: 'fb-side' }, el('p', { class: 'fm-empty' }, 'Click a file to see it bigger here. Double-click (or Open) to open it in the app.'));
      const e = sel, k = kindOfEntry(e);
      const big = el('div', { class: 'fb-big' });
      const src = k === 'capture' ? e.first : !e.dir ? e.path : '';
      if (src && k !== 'look' && k !== 'lut') void thumbOf(src, 640).then((u) => { if (u && sel === e) big.replaceChildren(el('img', { src: u, alt: '' })); });
      return el('aside', { class: 'fb-side' }, big,
        el('h3', {}, e.name),
        el('div', { class: 'fm-path' }, e.path),
        el('p', {}, k === 'capture' ? `Capture folder, ${e.frames ?? '?'} frames` : e.dir ? 'Folder' : `${KIND_TAG[k]} · ${size(e.size)} · ${new Date(e.mtime).toLocaleString()}`),
        el('div', { class: 'fm-bar' },
          el('button', { class: 'key red', onclick: () => openEntry(e) }, k === 'folder' ? 'Go in' : 'Open'),
          el('button', { class: 'key dark', title: 'Show it in Explorer', onclick: () => bridge!.showInFolder(e.path) }, 'Explorer')));
    }
    function draw() {
      const all = view === 'recent' ? asEntries() : cur?.entries ?? [];
      const q = search.trim().toLowerCase();
      let list = all.filter((e) => (!q || e.name.toLowerCase().includes(q)) && (kindFilter === 'all' || e.dir || kindOf(e.name) === kindFilter));
      if (view === 'folder') {
        const by = { name: (a: Entry, b: Entry) => a.name.localeCompare(b.name, undefined, { numeric: true }), new: (a: Entry, b: Entry) => b.mtime - a.mtime, size: (a: Entry, b: Entry) => b.size - a.size }[pref.sort];
        list = [...list].sort((a, b) => (a.dir === b.dir ? by(a, b) : a.dir ? -1 : 1));
      }
      root.style.setProperty('--tile', `${pref.tile}px`);
      const head = el('div', { class: 'fb-head' },
        el('h2', {}, 'FILE BROWSER'),
        el('div', { class: 'fm-tabs' },
          el('button', { class: 'fm-tab' + (view === 'folder' ? ' on' : ''), onclick: () => { view = 'folder'; sel = null; if (!cur) void go(state.projectFolder); else draw(); } }, 'Project folder'),
          el('button', { class: 'fm-tab' + (view === 'recent' ? ' on' : ''), onclick: () => { view = 'recent'; sel = null; draw(); } }, 'Recent')),
        el('div', { class: 'fm-bar' },
          ...(view === 'folder' && cur?.parent ? [el('button', { class: 'key dark', title: 'Up one folder (Backspace)', onclick: () => go(cur!.parent) }, '▲ Up')] : []),
          ...(view === 'folder' ? [el('button', { class: 'key', onclick: async () => { state = await fb!.pickProject(); if (state.projectFolder) void go(state.projectFolder); } }, 'Change folder')] : []),
          el('input', { type: 'search', placeholder: 'Find by name…', value: search, class: 'fb-search', oninput: (ev: Event) => { search = (ev.target as HTMLInputElement).value; drawGrid(); } }),
          el('select', { title: 'Show only one kind of file', onchange: (ev: Event) => { kindFilter = (ev.target as HTMLSelectElement).value as Kind | 'all'; draw(); } },
            ...([['all', 'All files'], ['picture', 'Pictures'], ['exr', 'EXR'], ['video', 'Videos'], ['look', 'Looks']] as [string, string][]).map(([v, t]) => el('option', { value: v, textContent: t, selected: kindFilter === v }))),
          ...(view === 'folder' ? [el('select', { title: 'Order', onchange: (ev: Event) => { pref.sort = (ev.target as HTMLSelectElement).value as typeof pref.sort; savePref(); draw(); } },
            ...([['name', 'By name'], ['new', 'Newest first'], ['size', 'Biggest first']] as [string, string][]).map(([v, t]) => el('option', { value: v, textContent: t, selected: pref.sort === v })))] : []),
          el('label', { class: 'fm-check', title: 'Previews of pictures, EXR frames, videos and captures. They are made once and kept, so a folder opens quickly the next time.' },
            el('input', { type: 'checkbox', checked: pref.previews, onchange: (ev: Event) => { pref.previews = (ev.target as HTMLInputElement).checked; savePref(); draw(); } }), ' Previews'),
          el('span', { class: 'fm-check fb-size', title: 'How big the previews are (− / + for one step)' }, 'Preview size ',
            el('button', { class: 'nudge', title: 'Smaller previews', onclick: (ev: Event) => { ev.preventDefault(); setTile(pref.tile - 20); } }, '−'),
            el('input', { type: 'range', min: 120, max: 400, step: 10, value: pref.tile, oninput: (ev: Event) => setTile(Number((ev.target as HTMLInputElement).value), false), onchange: savePref }),
            el('button', { class: 'nudge', title: 'Bigger previews', onclick: (ev: Event) => { ev.preventDefault(); setTile(pref.tile + 20); } }, '+')),
          el('button', { class: 'key dark fb-close', title: 'Close (Esc)', onclick: close }, 'Close ✕')),
        el('div', { class: 'fm-path' }, view === 'recent' ? 'Everything you opened lately' : cur?.dir ?? ''));
      const grid = el('div', { class: 'fb-grid' });
      function fill() {
        grid.replaceChildren(...list.map(tile));
        if (!list.length) grid.append(el('p', { class: 'fm-empty' }, msg || (q ? 'Nothing matches that name.' : 'Nothing here the app can open.')));
      }
      drawGrid = () => {
        const q2 = search.trim().toLowerCase();
        list = all.filter((e) => (!q2 || e.name.toLowerCase().includes(q2)) && (kindFilter === 'all' || e.dir || kindOf(e.name) === kindFilter));
        fill();
      };
      fill();
      root.replaceChildren(head, el('div', { class: 'fb-main' }, grid, detail()), ...(msg && list.length ? [el('p', { class: 'fm-note' }, msg)] : []));
    }
    let drawGrid = () => {};
    function setTile(v: number, keep = true) {
      pref.tile = Math.min(400, Math.max(120, v)); root.style.setProperty('--tile', `${pref.tile}px`);
      const r = root.querySelector<HTMLInputElement>('.fb-size input[type=range]'); if (r) r.value = String(pref.tile);
      if (keep) savePref();
    }
    function keys(e: KeyboardEvent) {
      if (!fbEl) return;
      if (e.key === 'Escape') { e.stopImmediatePropagation(); close(); }
      else if (e.key === 'Enter' && sel && !(e.target instanceof HTMLInputElement)) { e.preventDefault(); void openEntry(sel); }
      else if (e.key === 'Backspace' && view === 'folder' && cur?.parent && !(e.target instanceof HTMLInputElement)) { e.preventDefault(); void go(cur.parent); }
    }
    window.addEventListener('keydown', keys, true);
    if (mode === 'recent') draw(); else void go(dir);
    root.focus();
  }
  window.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'b' && fb) { e.preventDefault(); void ready.then(() => { show(false); openBrowser(state.projectFolder, state.projectFolder ? 'folder' : 'recent'); }); }
  }, true);

  /** for the landing page: the recent list, whether this app can reopen an item, and reopening it */
  // the START page's list waits for the idle start-up rather than starting every tab at once
  const recent = async () => { await ready; await tabsStarted; return state.recent.map((r) => { const k = (r.kind || kindOf(r.path)) as Kind; return { name: baseName(r.path), path: r.path, kind: k, when: r.when, ago: ago(r.when), mode: openers.find((o) => o.accepts(k))?.mode ?? '', canOpen: !!fb && !r.missing && openers.some((o) => o.accepts(k)) }; }); };
  return { show, openBrowser, recent, open, hasFolders: !!fb, projectFolder: () => state.projectFolder };
}
