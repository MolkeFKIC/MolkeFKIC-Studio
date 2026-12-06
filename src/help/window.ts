// The HELP window (3 Dec 2026, MolkeFKIC: "a seriously robust help system"). A Windows 98 help window with a folder per tab
// on the left (no folders in folders) and that tab's manual on the right: chapters that fold out, Expand all /
// Collapse all, pictures, tips and every key. It can float over the app, or go in its own window on another monitor
// ("Own window"), where it follows the tab you are on. Search looks through every tab's manual and keys; the Shortcuts
// page lists every key in every tab and prints.
//
// Where the words come from: src/help.ts (HELP: each tab's sections and their lines), src/help/manual.ts (the
// overview chapters with pictures and steps) and src/help/shortcuts.ts (the keys, filled in by src/keys/). Change a
// line there, never here. It only ever shows text: nothing here touches a picture or an export.
import { HELP } from '../help';
import { MANUAL, type Block, type Chapter } from './manual';
import { shortcutsFor, TAB_ORDER, TAB_NAMES, type HelpTab, type Shortcut } from './shortcuts';
import '../keys';
import TOURS from './tour.json';

type View = { kind: 'tab'; tab: HelpTab; chapter?: string } | { kind: 'keys' } | { kind: 'search'; q: string };
interface Stored { x: number; y: number; w: number; h: number; follow: boolean; open: Record<string, string[]>; folders: string[]; own: boolean; side: 'contents' | 'keys' }
const STORE = 'fkic.help';
const st: Stored = { x: 80, y: 70, w: 1100, h: 760, follow: true, open: {}, folders: [], own: false, side: 'contents' };
try { Object.assign(st, JSON.parse(localStorage.getItem(STORE) || '{}')); } catch { /* */ }
const save = () => { try { localStorage.setItem(STORE, JSON.stringify(st)); } catch { /* */ } };

/** a picture in public/help/, as a full address (so it also loads in the window of its own) */
export const pic = (f: string) => new URL(`help/${f}`, document.baseURI).href;

/** Every chapter of one tab's manual, in order: the overview chapters, the tab's HELP sections, then every key. */
export function chaptersOf(tab: HelpTab): Chapter[] {
  const m = MANUAL[tab];
  const fromHelp: Chapter[] = (HELP[tab] ?? []).map((s) => ({ title: s.title, blocks: [{ rows: s.items }] }));
  const keys: Chapter[] = shortcutsFor(tab).length ? [{ title: tab === 'both' ? 'Keys that work everywhere' : 'Every key in this tab', blocks: [{ keys: tab }] }] : [];
  return [...(m?.before ?? []), ...fromHelp, ...keys, ...(m?.after ?? [])];
}

type El = HTMLElement;
function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}, ...kids: (Node | string | null | false)[]): HTMLElementTagNameMap[K] {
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

/** **bold** and `key` in the manual's words */
function rich(s: string): Node[] {
  const out: Node[] = [];
  for (const part of s.split(/(\*\*[^*]+\*\*|`[^`]+`)/)) {
    if (!part) continue;
    if (part.startsWith('**')) out.push(el('b', {}, part.slice(2, -2)));
    else if (part.startsWith('`')) out.push(el('kbd', {}, part.slice(1, -1)));
    else out.push(document.createTextNode(part));
  }
  return out;
}
/** "Ctrl + Shift + Z / Ctrl + Y" as key caps */
function keyCaps(keys: string): Node[] {
  const out: Node[] = [];
  keys.split(' / ').forEach((alt, i) => {
    if (i) out.push(document.createTextNode(' or '));
    alt.split(' + ').forEach((k, j) => {
      if (j) out.push(document.createTextNode(' + '));
      out.push(/^(click|drag|double-click|mouse wheel|space \+ drag|middle-drag)/i.test(k) || k.length > 18 ? el('span', { class: 'kw' }, k) : el('kbd', {}, k));
    });
  });
  return out;
}

function keysTable(list: Shortcut[], filter = ''): El {
  const f = filter.trim().toLowerCase();
  const rows = list.filter((s) => !f || `${s.keys} ${s.does} ${s.group ?? ''} ${s.when ?? ''}`.toLowerCase().includes(f));
  const t = el('table', { class: 'help-keys' }, el('thead', {}, el('tr', {}, el('th', {}, 'Key'), el('th', {}, 'Does'))));
  const body = el('tbody');
  let group: string | undefined = '\0';
  for (const s of rows) {
    if (s.group !== group) { group = s.group; if (group) body.append(el('tr', { class: 'grp' }, el('td', { colSpan: 2 }, group))); }
    body.append(el('tr', {}, el('td', {}, ...keyCaps(s.keys)), el('td', {}, s.does, s.when ? el('span', { class: 'when' }, ` (when ${s.when})`) : null)));
  }
  t.append(body);
  return rows.length ? t : el('p', { class: 'small' }, 'No keys match.');
}

/** a tip from Molke (the M badge in a speech bubble, his own Clippy) */
export function molkeTip(text: string, warn = false): El {
  return el('div', { class: 'help-tip' + (warn ? ' warn' : '') }, el('img', { class: 'molke', src: pic('molke.png'), alt: '' }),
    el('div', { class: 'bubble' }, el('b', {}, warn ? 'Careful! ' : 'Tip! '), ...rich(text)));
}

/** a tour picture: a screenshot of the tab with its boxes numbered (made by tools/help-shots.cjs) */
interface Tour { w: number; h: number; boxes: { n: number; title: string; x: number; y: number; w: number; h: number }[] }
const tours = TOURS as Record<string, Tour>;

function block(b: Block, tab: HelpTab, go: (v: View) => void): El {
  if ('p' in b) return el('p', {}, ...rich(b.p));
  if ('steps' in b) return el('ol', { class: 'help-steps' }, ...b.steps.map((s) => el('li', {}, ...rich(s))));
  if ('list' in b) return el('ul', {}, ...b.list.map((s) => el('li', {}, ...rich(s))));
  if ('tip' in b) return molkeTip(b.tip, b.warn);
  if ('rows' in b) {
    const dl = el('dl', { class: 'help-rows' });
    for (const [k, v] of b.rows) dl.append(el('dt', {}, k), el('dd', {}, v));
    return dl;
  }
  if ('keys' in b) return keysTable(shortcutsFor(b.keys));
  if ('see' in b) {
    return el('p', { class: 'help-see' }, 'See also: ', ...b.see.flatMap(([t, ch], i) => [i ? ' · ' : '',
      el('a', { href: '#', onclick: (e: Event) => { e.preventDefault(); go({ kind: 'tab', tab: t, chapter: ch }); } }, `${TAB_NAMES[t]}: ${ch}`)]));
  }
  if ('pic' in b) {
    const fig = el('figure', { class: 'help-fig' + (b.wide ? ' wide' : '') }, el('img', { src: pic(b.pic), alt: b.caption, loading: 'lazy' }), el('figcaption', {}, b.caption));
    return fig;
  }
  if ('tour' in b) {
    const wrap = el('div', { class: 'help-tour' });
    const draw = () => {
      const t = tours?.[b.tour];
      const notes = MANUAL[tab]?.boxes ?? {};
      if (!t) { wrap.replaceChildren(el('p', { class: 'small' }, 'The tour picture is not in this build.')); return; }
      const fig = el('figure', { class: 'help-fig wide tour' }, el('img', { src: pic(`tour/${b.tour}.jpg`), alt: `The ${TAB_NAMES[tab]} tab` }));
      for (const x of t.boxes) {
        fig.append(el('span', { class: 'tour-n', style: `left:${Math.min(96, (x.x / t.w) * 100)}%;top:${Math.min(94, (x.y / t.h) * 100)}%`, title: x.title }, String(x.n)));
      }
      fig.append(el('figcaption', {}, `The ${TAB_NAMES[tab]} tab. The numbers match the list below; every box can be folded, moved or docked.`));
      const list = el('ol', { class: 'tour-list' }, ...t.boxes.map((x) => el('li', {}, el('b', {}, x.title), notes[x.title] ? ` · ${notes[x.title]}` : '')));
      wrap.replaceChildren(fig, list);
    };
    draw();
    return wrap;
  }
  return el('div');
}

/** Start the HELP window. `button` is the HELP key on the top bar; `currentTab` says which tab is showing. */
export function startHelp(button: HTMLElement, currentTab: () => HelpTab) {
  // ---------- the window frame ----------
  const win = el('div', { class: 'helpwin', hidden: true, role: 'dialog', 'aria-label': 'Help' });
  const title = el('div', { class: 'win-title helpwin-title' }, el('span', { class: 'helpwin-name' }, 'MolkeFKIC Studio Help'));
  const ownBtn = el('button', { class: 'tbtn', title: 'Put Help in a window of its own, which can go on another monitor. It follows the tab you are on.', onclick: () => popOut() }, '↗ Own window');
  const closeBtn = el('button', { class: 'tbtn', title: 'Close Help (F1 or Esc)', onclick: () => show(false) }, '×');
  title.append(el('span', { class: 'helpwin-btns' }, ownBtn, closeBtn));

  const back = el('button', { class: 'key', title: 'Back', onclick: () => step(-1) }, el('b', {}, '◀'), 'Back');
  const fwd = el('button', { class: 'key', title: 'Forward', onclick: () => step(1) }, el('b', {}, '▶'), 'Forward');
  const here = el('button', { class: 'key', title: 'The manual of the tab you are on', onclick: () => go({ kind: 'tab', tab: currentTab() }) }, el('b', {}, '⌂'), 'This tab');
  const printBtn = el('button', { class: 'key', title: 'Print this page (or save it as a PDF from the print box)', onclick: () => printPage() }, el('b', {}, '🖶'), 'Print');
  const search = el('input', { type: 'search', class: 'helpwin-search', placeholder: 'Search every tab…', title: 'Search every manual and every key' }) as HTMLInputElement;
  const follow = el('input', { type: 'checkbox', checked: st.follow }) as HTMLInputElement;
  follow.onchange = () => { st.follow = follow.checked; save(); if (st.follow) go({ kind: 'tab', tab: currentTab() }); };
  const tools = el('div', { class: 'helpwin-tools' }, back, fwd, here, printBtn, el('span', { class: 'grow' }), search,
    el('label', { class: 'follow', title: 'Open the manual of whichever tab you switch to' }, follow, ' Follow the tab I\'m on'));

  const sideTabs = el('div', { class: 'helpwin-sidetabs' });
  const tree = el('div', { class: 'helpwin-tree' });
  const nav = el('nav', { class: 'helpwin-nav' }, sideTabs, tree);
  const page = el('article', { class: 'helpwin-page' });
  const body = el('div', { class: 'helpwin-body' }, nav, page);
  const grip = el('div', { class: 'helpwin-grip', title: 'Drag to size the window' });
  win.append(title, tools, body, grip);
  document.body.append(win);

  // ---------- moving and sizing the floating window ----------
  const place = () => {
    const W = window.innerWidth, H = window.innerHeight;
    st.w = Math.max(520, Math.min(st.w, W - 10)); st.h = Math.max(320, Math.min(st.h, H - 10));
    st.x = Math.max(0, Math.min(st.x, W - 120)); st.y = Math.max(0, Math.min(st.y, H - 40));
    Object.assign(win.style, { left: `${st.x}px`, top: `${st.y}px`, width: `${st.w}px`, height: `${st.h}px` });
  };
  const dragWith = (e: PointerEvent, move: (dx: number, dy: number) => void) => {
    if (popup) return;
    e.preventDefault();
    const x0 = e.clientX, y0 = e.clientY;
    const mv = (ev: PointerEvent) => { move(ev.clientX - x0, ev.clientY - y0); place(); };
    const up = () => { window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); save(); };
    window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up);
  };
  title.addEventListener('pointerdown', (e) => {
    if ((e.target as El).closest('button')) return;
    const { x, y } = st; dragWith(e, (dx, dy) => { st.x = x + dx; st.y = y + dy; });
  });
  title.addEventListener('dblclick', (e) => { if (!(e.target as El).closest('button') && !popup) { st.x = 40; st.y = 50; st.w = window.innerWidth - 80; st.h = window.innerHeight - 70; place(); save(); } });
  grip.addEventListener('pointerdown', (e) => { const { w, h } = st; dragWith(e, (dx, dy) => { st.w = w + dx; st.h = h + dy; }); });
  window.addEventListener('resize', () => { if (!win.hidden && !popup) place(); });

  // ---------- where you are: a page, with Back and Forward ----------
  const hist: View[] = []; let at = -1;
  let view: View = { kind: 'tab', tab: currentTab() };
  function go(v: View, push = true) {
    view = v;
    if (push) { hist.splice(at + 1); hist.push(v); at = hist.length - 1; }
    back.disabled = at <= 0; fwd.disabled = at >= hist.length - 1;
    if (v.kind === 'tab' && !st.folders.includes(v.tab)) { st.folders.push(v.tab); save(); }
    drawSide(); drawPage();
  }
  function step(d: number) { const n = at + d; if (n < 0 || n >= hist.length) return; at = n; go(hist[at], false); }

  // ---------- the left side: Contents (a folder per tab) or Shortcuts ----------
  function drawSide() {
    const tabBtn = (k: Stored['side'], label: string) => el('button', { class: 'stab' + (st.side === k ? ' on' : ''), onclick: () => {
      st.side = k; save();
      if (k === 'keys') go({ kind: 'keys' }); else drawSide();
    } }, label);
    sideTabs.replaceChildren(tabBtn('contents', 'Contents'), tabBtn('keys', 'Shortcuts'));
    const now = currentTab();
    const items: Node[] = [];
    for (const t of TAB_ORDER) {
      const open = st.folders.includes(t);
      const curTab = view.kind === 'tab' && view.tab === t;
      items.push(el('div', { class: 'fo' + (curTab ? ' sel' : ''), title: open ? 'Click to close this folder' : 'Click to open this folder',
        onclick: () => {
          if (open && curTab) st.folders = st.folders.filter((x) => x !== t); else if (!open) st.folders.push(t);
          save(); go({ kind: 'tab', tab: t });
        } }, el('span', { class: 'ico' }, open ? '📂' : '📁'), ` ${TAB_NAMES[t]}`, t === now ? el('span', { class: 'here' }, ' ◂ you are here') : null));
      if (open) for (const ch of chaptersOf(t)) {
        const cur = curTab && view.kind === 'tab' && view.chapter === ch.title;
        items.push(el('div', { class: 'pg' + (cur ? ' cur' : ''), onclick: () => go({ kind: 'tab', tab: t, chapter: ch.title }) }, el('span', { class: 'ico' }, '📄'), ` ${ch.title}`));
      }
    }
    items.push(el('div', { class: 'fo' + (view.kind === 'keys' ? ' sel' : ''), onclick: () => { st.side = 'keys'; save(); go({ kind: 'keys' }); } }, el('span', { class: 'ico' }, '⌨'), ' Every shortcut, every tab'));
    tree.replaceChildren(...items);
    tree.querySelector('.pg.cur, .fo.sel')?.scrollIntoView({ block: 'nearest' });
  }

  // ---------- the right side: the page ----------
  const openOf = (tab: HelpTab) => (st.open[tab] ??= chaptersOf(tab).slice(0, 1).map((c) => c.title));
  function banner(name: string, sub: string) {
    return el('header', { class: 'help-banner' }, el('div', { class: 'help-banner-name' }, ...name.split(' ').map((w, i) => (i ? el('span', {}, ` ${w}`) : w))), el('div', { class: 'help-banner-sub' }, sub));
  }
  function drawPage() {
    page.scrollTop = 0;
    if (view.kind === 'keys') return drawKeys();
    if (view.kind === 'search') return drawSearch(view.q);
    const tab = view.tab, chs = chaptersOf(tab), m = MANUAL[tab];
    const open = openOf(tab);
    if (view.chapter && !open.includes(view.chapter)) open.push(view.chapter);
    const details: HTMLDetailsElement[] = [];
    const sections = chs.map((ch) => {
      const d = el('details', { class: 'help-ch', open: open.includes(ch.title) }) as HTMLDetailsElement;
      d.dataset.title = ch.title;
      const fill = () => { if (d.open && d.childElementCount < 2) d.append(el('div', { class: 'help-ch-body' }, ...ch.blocks.map((b) => block(b, tab, go)))); };
      d.append(el('summary', {}, ch.title));
      d.addEventListener('toggle', () => {
        fill();
        const list = openOf(tab), i = list.indexOf(ch.title);
        if (d.open && i < 0) list.push(ch.title); else if (!d.open && i >= 0) list.splice(i, 1);
        save();
      });
      fill(); details.push(d);
      return d;
    });
    const all = (o: boolean) => { for (const d of details) d.open = o; };
    page.replaceChildren(
      banner(TAB_NAMES[tab] + (tab === 'both' ? '' : ' MANUAL'), m?.blurb ?? ''),
      el('div', { class: 'help-pagetools' },
        el('button', { class: 'key', onclick: () => all(true), title: 'Open every chapter, to read the whole manual top to bottom' }, '⊞ Expand all'),
        el('button', { class: 'key', onclick: () => all(false), title: 'Close every chapter' }, '⊟ Collapse all'),
        el('span', { class: 'small' }, `${chs.length} chapters · click a heading to open or close it`)),
      ...sections);
    if (view.chapter) {
      const d = details.find((x) => x.dataset.title === (view as { chapter?: string }).chapter);
      if (d) { d.open = true; requestAnimationFrame(() => { d.scrollIntoView({ block: 'start' }); d.classList.add('flash'); setTimeout(() => d.classList.remove('flash'), 1200); }); }
    }
  }
  function drawKeys() {
    const filter = el('input', { type: 'search', placeholder: 'Find a key or what it does…', class: 'helpwin-search' }) as HTMLInputElement;
    const holder = el('div');
    const now = currentTab();
    const order = [now, ...TAB_ORDER.filter((t) => t !== now)];
    const fill = () => holder.replaceChildren(...order.filter((t) => shortcutsFor(t).length).map((t) => el('section', { class: 'help-keysec' },
      el('h3', {}, TAB_NAMES[t], t === now ? el('span', { class: 'here' }, '  (the tab you are on)') : null), keysTable(shortcutsFor(t), filter.value))));
    filter.oninput = fill; fill();
    page.replaceChildren(banner('EVERY SHORTCUT', 'Every key in every tab, the tab you are on first. Print it to keep by the keyboard.'),
      el('div', { class: 'help-pagetools' }, filter), holder);
  }
  function drawSearch(q: string) {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    const hits: { tab: HelpTab; chapter: string; text: string; score: number }[] = [];
    const textOf = (b: Block): string => ('p' in b ? b.p : 'steps' in b ? b.steps.join(' ') : 'list' in b ? b.list.join(' ') : 'tip' in b ? b.tip
      : 'rows' in b ? b.rows.map((r) => r.join(' ')).join(' ') : 'keys' in b ? shortcutsFor(b.keys).map((s) => `${s.keys} ${s.does}`).join(' ') : 'pic' in b ? b.caption : '');
    for (const tab of TAB_ORDER) for (const ch of chaptersOf(tab)) {
      const parts = ch.blocks.flatMap((b) => ('rows' in b ? b.rows.map((r) => `${r[0]}: ${r[1]}`) : 'keys' in b ? shortcutsFor(b.keys).map((s) => `${s.keys}: ${s.does}`) : [textOf(b)]));
      const hay = (ch.title + ' ' + parts.join(' ')).toLowerCase();
      if (!words.every((w) => hay.includes(w))) continue;
      const best = parts.find((p) => words.some((w) => p.toLowerCase().includes(w))) ?? parts[0] ?? '';
      hits.push({ tab, chapter: ch.title, text: best, score: words.filter((w) => ch.title.toLowerCase().includes(w)).length * 5 + (tab === currentTab() ? 2 : 0) });
    }
    hits.sort((a, b) => b.score - a.score);
    const mark = (s: string) => {
      const out: Node[] = []; let rest = s.length > 220 ? s.slice(0, 220) + '…' : s;
      const re = new RegExp(`(${words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'ig');
      for (const part of rest.split(re)) out.push(re.test(part) ? el('mark', {}, part) : document.createTextNode(part)), re.lastIndex = 0;
      rest = ''; return out;
    };
    page.replaceChildren(banner('SEARCH', `${hits.length} chapter${hits.length === 1 ? '' : 's'} mention “${q}”`),
      hits.length ? el('div', { class: 'help-hits' }, ...hits.map((h) => el('a', { href: '#', class: 'help-hit', onclick: (e: Event) => { e.preventDefault(); go({ kind: 'tab', tab: h.tab, chapter: h.chapter }); } },
        el('b', {}, `${TAB_NAMES[h.tab]} › ${h.chapter}`), el('span', {}, ...mark(h.text)))))
        : el('p', {}, 'Nothing found. Try fewer or shorter words (“wipe”, “undo”, “export”).'));
  }
  let searchT = 0;
  search.addEventListener('input', () => {
    clearTimeout(searchT);
    searchT = window.setTimeout(() => { const q = search.value.trim(); if (q.length >= 2) go({ kind: 'search', q }, view.kind !== 'search'); else if (!q && view.kind === 'search') step(-1); }, 200);
  });

  // ---------- printing: just the page, opened out ----------
  function printPage() {
    const doc = win.ownerDocument, w = (doc.defaultView ?? window).open('', '_blank', 'width=900,height=900');
    if (!w) return;
    w.document.write('<!doctype html><html><head><meta charset="utf-8"><title>MolkeFKIC Studio Help</title></head><body class="help-print"></body></html>'); w.document.close();
    for (const s of Array.from(document.querySelectorAll('link[rel=stylesheet], style'))) {
      const c = s.cloneNode(true) as HTMLElement; if (c instanceof HTMLLinkElement) c.href = (s as HTMLLinkElement).href; w.document.head.append(c);
    }
    const copy = page.cloneNode(true) as HTMLElement;
    copy.querySelectorAll('details').forEach((d) => { if (d.open || view.kind !== 'tab') d.setAttribute('open', ''); });
    copy.querySelectorAll('.help-pagetools').forEach((n) => n.remove());
    w.document.body.append(copy);
    setTimeout(() => { w.focus(); w.print(); }, 500);
  }

  // ---------- its own window (another monitor) ----------
  let popup: Window | null = null;
  function popOut() {
    if (popup && !popup.closed) { popup.focus(); return; }
    const w = window.open('', 'fkic-help', `popup,width=${Math.round(st.w)},height=${Math.round(st.h)}`);
    if (!w) return;
    const d = w.document;
    d.open(); d.write('<!doctype html><html><head><meta charset="utf-8"><title>Help · MolkeFKIC Studio</title></head><body class="popup help-popup"></body></html>'); d.close();
    for (const s of Array.from(document.querySelectorAll('link[rel=stylesheet], style'))) {
      const c = s.cloneNode(true) as HTMLElement; if (c instanceof HTMLLinkElement) c.href = (s as HTMLLinkElement).href; d.head.append(c);
    }
    d.documentElement.setAttribute('style', document.documentElement.getAttribute('style') ?? '');
    popup = w; st.own = true; save();
    win.classList.add('own'); win.hidden = false;
    ownBtn.textContent = '⇲ Back in the app'; ownBtn.title = 'Put Help back inside the app window';
    ownBtn.onclick = () => { popup?.close(); };
    d.body.append(win);
    button.classList.add('on');
    w.addEventListener('keydown', (e) => { if (e.key === 'F1') e.preventDefault(); });
    w.addEventListener('pagehide', () => {
      popup = null; st.own = false; save();
      win.classList.remove('own'); document.body.append(win);
      ownBtn.textContent = '↗ Own window'; ownBtn.title = 'Put Help in a window of its own, which can go on another monitor. It follows the tab you are on.';
      ownBtn.onclick = () => popOut();
      show(false);
    });
    const theme = () => d.documentElement.setAttribute('style', document.documentElement.getAttribute('style') ?? '');
    window.addEventListener('fkic-theme', theme);
    window.addEventListener('beforeunload', () => w.close());
  }

  // ---------- opening and closing ----------
  function show(open: boolean) {
    if (popup && !popup.closed) { if (open) popup.focus(); else popup.close(); return; }
    if (open) { place(); if (at < 0 || st.follow) go({ kind: 'tab', tab: currentTab() }); }
    win.hidden = !open; button.classList.toggle('on', open); button.setAttribute('aria-expanded', String(open));
    if (open) setTimeout(() => page.focus(), 0);
  }
  button.addEventListener('click', (e) => { e.stopPropagation(); show(win.hidden && !popup); });
  window.addEventListener('keydown', (e) => {
    if (e.key === 'F1') { e.preventDefault(); show(win.hidden || !!popup); }
    else if (e.key === 'Escape' && !win.hidden && !popup && win.contains(document.activeElement)) { show(false); e.stopImmediatePropagation(); }
  }, true);
  page.tabIndex = -1;
  if (st.own) { /* a window of its own can't be reopened without a click (pop-up rules): start inside the app */ st.own = false; save(); }

  return {
    show,
    /** the app switched tabs: an open Help that follows the tab shows the new tab's manual */
    tabChanged(tab: HelpTab) { if ((!win.hidden || popup) && st.follow && !(view.kind === 'tab' && view.tab === tab)) go({ kind: 'tab', tab }); else if (!win.hidden || popup) drawSide(); },
    /** open Help at one tab's manual (and a chapter), e.g. from the landing page */
    open(tab: HelpTab, chapter?: string) { show(true); go({ kind: 'tab', tab, chapter }); },
    openKeys() { show(true); st.side = 'keys'; save(); go({ kind: 'keys' }); },
  };
}
