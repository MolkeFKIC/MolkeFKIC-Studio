// The shared layout kit (2 Dec 2026). Any screen built from a `.monitor-side` next to a `.console` (in the same parent)
// gets, with no extra code:
//   - a splitter between them: drag to make the controls wider or narrower, double-click to reset; a wide controls
//     window lays its boxes out in a grid
//   - group boxes (fieldsets with a legend) that fold when you click their title
//   - a bottom edge on each box to drag it shorter (it scrolls inside), double-click the edge to reset
//   - a column edge in every "label + control" row (label.f) to drag the names column wider or narrower
//   - docking, like Unity's panels: drag a box by its title, or use its title buttons, to put it in the dock on the
//     left of the picture, back in the controls on the right, in a floating window over the screen, or in its own
//     window that can go on another monitor. Closing that window puts the box back.
// It is all remembered per screen in this computer's app storage (fkic.layout). The parent element's id names the
// screen (#app = caption, #chain = TV Chain); give a new screen's parent an id. See docs/app/ui-theme-and-layout-kit.md.
//
// Every box has one place: a side (left dock or right column) with an order, a floating window, or its own window.
// Docking always adds to a dock and never removes another box; a drop lands above or below the box under the pointer.
// Every drag ends on pointerup, pointercancel or a lost pointer, so a pen that cancels a drag cannot leave a cursor stuck.
//
// How docking survives the tabs rebuilding their controls: a tab always builds every box into its .console; each
// time it does, the kit moves the boxes that live elsewhere to their place (replacing the older copy there).

const STORE = 'fkic.layout';
type Place = { at: 'right' } | { at: 'left' } | { at: 'float'; x: number; y: number; w: number; h: number } | { at: 'window'; w: number; h: number };
interface Saved {
  pane: Record<string, number>; label: Record<string, number>; folded: Record<string, string[]>;
  height: Record<string, Record<string, number>>; dock: Record<string, Record<string, Place>>;
  /** box titles top to bottom in each dock (optional: older saves and profiles have none and keep the build order) */
  order?: Record<string, { left?: string[]; right?: string[] }>;
}
const blank = (): Saved => ({ pane: {}, label: {}, folded: {}, height: {}, dock: {} });
let saved: Saved = blank();
try { saved = { ...saved, ...JSON.parse(localStorage.getItem(STORE) || '{}') }; } catch { /* */ }
const save = () => { try { localStorage.setItem(STORE, JSON.stringify(saved)); } catch { /* */ } };

const TITLES: Record<string, [string, string]> = { app: ['Monitor', 'Caption controls'], chain: ['Picture', 'TV Chain controls'] };
type Spot = { ref: HTMLElement | null; after: boolean };
const wired = new WeakSet<HTMLElement>();
const screens = new Map<string, { resetDocks: () => void; applySaved: () => void }>();
const BODY_CLASSES = ['resizing', 'resizing-row', 'dragging-box'];
const live = new Set<() => void>();

/**
 * One way to run every drag. Calls `move` for each pointermove on `target` and `end` once: with `ok` true on pointerup,
 * false on pointercancel, a lost pointer or a window blur (a pen on Windows can end a drag that way). The body cursor
 * class `cls` is always removed, so a drag can never leave a move or stretch arrow stuck on the page.
 */
function trackDrag(target: EventTarget, cls: string | null, move: (e: PointerEvent) => void, end: (e: PointerEvent | null, ok: boolean) => void) {
  if (cls) document.body.classList.add(cls);
  let over = false;
  const finish = (ev: PointerEvent | null, ok: boolean) => {
    if (over) return;
    over = true; live.delete(cancel);
    target.removeEventListener('pointermove', move as EventListener); target.removeEventListener('pointerup', onUp as EventListener);
    target.removeEventListener('pointercancel', onCancel as EventListener); target.removeEventListener('lostpointercapture', onCancel as EventListener);
    if (cls) document.body.classList.remove(cls);
    end(ev, ok);
  };
  const onUp = (ev: PointerEvent) => finish(ev, true);
  const onCancel = (ev: PointerEvent) => finish(ev, false);
  const cancel = () => finish(null, false);
  target.addEventListener('pointermove', move as EventListener); target.addEventListener('pointerup', onUp as EventListener);
  target.addEventListener('pointercancel', onCancel as EventListener); target.addEventListener('lostpointercapture', onCancel as EventListener);
  live.add(cancel);
}
// safety net: a new press or a lost window focus ends any drag still running and clears the cursor classes
document.addEventListener('pointerdown', () => { for (const c of [...live]) c(); document.body.classList.remove(...BODY_CLASSES); }, true);
window.addEventListener('blur', () => { for (const c of [...live]) c(); });
const popups = new Set<Window>();

/** a box's name: its legend's own text (not the dock buttons) */
function titleOf(fs: Element): string {
  const lg = fs.querySelector(':scope > legend');
  if (!lg) return '';
  let t = '';
  lg.childNodes.forEach((n) => { if (!(n instanceof Element && n.classList.contains('dock-btns'))) t += n.textContent ?? ''; });
  return t.trim();
}
const mk = (doc: Document, tag: string, cls: string, text = '') => { const n = doc.createElement(tag); n.className = cls; if (text) n.textContent = text; return n; };

/** Wire one screen: `side` (.monitor-side) and `con` (.console) share a parent. Safe to call again. */
export function wirePanes(side: HTMLElement, con: HTMLElement, key: string) {
  if (wired.has(con)) return;
  wired.add(con);
  const screen = con.parentElement as HTMLElement;
  const [sideTitle, conTitle] = TITLES[key] ?? ['Picture', 'Controls'];
  if (!side.dataset.title) side.dataset.title = sideTitle;
  if (!con.dataset.title) con.dataset.title = conTitle;
  con.classList.add('boxhost');
  let places = (saved.dock[key] ??= {});
  // a box can ask to start in the left dock (`data-dock="left"` on its fieldset) until the user moves it
  const starts: Record<string, 'left'> = {};
  const placeOf = (t: string): Place => places[t] ?? (starts[t] ? { at: 'left' } : { at: 'right' });

  // ---------- widths ----------
  const setPane = (el: HTMLElement, w: number | undefined) => { if (w) el.style.setProperty('--pane-w', `${w}px`); else el.style.removeProperty('--pane-w'); };
  setPane(con, saved.pane[key]);
  const setLabel = (w: number | undefined) => {
    for (const el of [screen, ...[...popups].map((p) => p.document.documentElement)]) {
      if (w) el.style.setProperty('--label-w', `${w}px`); else el.style.removeProperty('--label-w');
    }
  };
  setLabel(saved.label[key]);
  const labelW = () => saved.label[key] ?? 110;

  // ---------- the left dock (empty and hidden until a box goes there) ----------
  const left = mk(document, 'aside', 'dock dock-left boxhost');
  left.dataset.title = 'Dock';
  left.append(paneTitle('Dock'));
  const leftSplit = splitterFor(left, `${key}:left`, +1);
  side.before(left, leftSplit);
  setPane(left, saved.pane[`${key}:left`]);
  const rightSplit = splitterFor(con, key, -1);
  con.before(rightSplit);

  function splitterFor(pane: HTMLElement, k: string, dir: 1 | -1) {
    const split = mk(document, 'div', 'splitter');
    split.title = 'Drag to make this side wider or narrower. Double-click: back to normal.';
    split.addEventListener('pointerdown', (e) => {
      e.preventDefault(); split.setPointerCapture(e.pointerId); split.classList.add('drag');
      const x0 = e.clientX, w0 = pane.getBoundingClientRect().width;
      const move = (ev: PointerEvent) => {
        const max = Math.max(260, screen.clientWidth - 320);
        const w = Math.round(Math.min(max, Math.max(200, w0 + dir * (ev.clientX - x0))));
        saved.pane[k] = w; setPane(pane, w); window.dispatchEvent(new Event('resize'));
      };
      trackDrag(split, 'resizing', move, () => { split.classList.remove('drag'); save(); });
    });
    split.addEventListener('dblclick', () => { delete saved.pane[k]; setPane(pane, undefined); save(); window.dispatchEvent(new Event('resize')); });
    return split;
  }

  // ---------- floating windows and own windows ----------
  const floats = new Map<string, { win: HTMLElement; body: HTMLElement }>();
  const wins = new Map<string, { w: Window; body: HTMLElement }>();
  let zTop = 60;

  function floatHost(t: string, p: Extract<Place, { at: 'float' }>) {
    let f = floats.get(t);
    if (f) return f.body;
    const win = mk(document, 'div', 'float-win'), bar = mk(document, 'div', 'float-title'), body = mk(document, 'div', 'float-body boxhost');
    const name = mk(document, 'span', 'float-name', t);
    bar.append(name, dockButtons(document, t, 'float'));
    win.append(bar, body);
    Object.assign(win.style, { left: `${Math.max(0, Math.min(window.innerWidth - 120, p.x))}px`, top: `${Math.max(40, Math.min(window.innerHeight - 40, p.y))}px`, width: `${p.w}px`, height: `${p.h}px`, zIndex: String(++zTop) });
    win.addEventListener('pointerdown', () => { win.style.zIndex = String(++zTop); });
    // move it by its title bar
    bar.addEventListener('pointerdown', (e) => {
      if ((e.target as HTMLElement).closest('button')) return;
      e.preventDefault(); bar.setPointerCapture(e.pointerId);
      const x0 = e.clientX - win.offsetLeft, y0 = e.clientY - win.offsetTop;
      const move = (ev: PointerEvent) => { win.style.left = `${ev.clientX - x0}px`; win.style.top = `${Math.max(0, ev.clientY - y0)}px`; };
      trackDrag(bar, null, move, (ev, ok) => {
        // dropped on a dock: dock it there, above or below the box under the pointer
        const target = ok && ev ? dropTarget(ev.clientX, ev.clientY) : null;
        if (target && ev) return setPlace(t, { at: target }, dropSpot(ev.clientY, target, body.querySelector<HTMLElement>(':scope > fieldset')));
        places[t] = { at: 'float', x: win.offsetLeft, y: win.offsetTop, w: win.offsetWidth, h: win.offsetHeight }; save();
      });
    });
    new ResizeObserver(() => {
      const pl = places[t];
      if (pl?.at === 'float' && win.isConnected) { pl.w = win.offsetWidth; pl.h = win.offsetHeight; save(); }
    }).observe(win);
    screen.append(win);
    floats.set(t, f = { win, body });
    watch(body); wireEvents(body);
    return body;
  }

  function windowHost(t: string, p: Extract<Place, { at: 'window' }>): HTMLElement | null {
    const have = wins.get(t);
    if (have && !have.w.closed) return have.body;
    const w = window.open('', `fkic-${key}-${t}`.replace(/[^\w-]/g, '_'), `popup,width=${Math.round(p.w)},height=${Math.round(p.h)}`);
    if (!w) return null;
    const d = w.document;
    d.open(); d.write('<!doctype html><html><head><meta charset="utf-8"></head><body></body></html>'); d.close();
    d.title = `${t} · MolkeFKIC Studio`;
    for (const s of Array.from(document.querySelectorAll('link[rel=stylesheet], style'))) {
      const c = s.cloneNode(true) as HTMLElement;
      if (c instanceof HTMLLinkElement) c.href = (s as HTMLLinkElement).href; // absolute, so it loads in the new window
      d.head.append(c);
    }
    d.documentElement.setAttribute('style', document.documentElement.getAttribute('style') ?? '');
    const lw = saved.label[key]; if (lw) d.documentElement.style.setProperty('--label-w', `${lw}px`);
    const bar = mk(d, 'div', 'pane-title win-title'), body = mk(d, 'div', 'popup-body boxhost');
    bar.append(mk(d, 'span', 'float-name', t), dockButtons(d, t, 'window'));
    d.body.className = 'popup'; d.body.append(bar, body);
    popups.add(w);
    // closing the window puts the box back in the controls
    w.addEventListener('pagehide', () => {
      popups.delete(w);
      if (wins.get(t)?.w !== w) return; // closed by a reset or a profile: the new layout already decided where the box goes
      wins.delete(t);
      const fs = body.querySelector(':scope > fieldset');
      if (places[t]?.at === 'window' && !closingAll) { places[t] = { at: 'right' }; save(); if (fs) returnToCon(fs as HTMLElement); }
    });
    w.addEventListener('resize', () => { const pl = places[t]; if (pl?.at === 'window') { pl.w = w.innerWidth; pl.h = w.innerHeight; save(); } });
    wins.set(t, { w, body });
    watch(body); wireEvents(body);
    return body;
  }
  let closingAll = false;
  window.addEventListener('beforeunload', () => { closingAll = true; for (const { w } of wins.values()) w.close(); });

  function hostFor(t: string): HTMLElement | null {
    const p = placeOf(t);
    if (p.at === 'left') return left;
    if (p.at === 'float') return floatHost(t, p);
    if (p.at === 'window') return windowHost(t, p) ?? floatHost(t, (places[t] = { at: 'float', x: 200, y: 120, w: p.w, h: p.h }));
    return null;
  }

  /** where a box sits in a dock: the saved order first, then the order the tab built the boxes in */
  const rank = (fs: HTMLElement, side: 'left' | 'right') => {
    const i = saved.order?.[key]?.[side]?.indexOf(titleOf(fs)) ?? -1;
    return i >= 0 ? i : 1e6 + Number(fs.dataset.order ?? 1e5);
  };
  const dockOf = (host: HTMLElement) => host === left ? 'left' : 'right';
  /** put a box into a dock (the left dock or the controls on the right) at its rank */
  function seat(host: HTMLElement, fs: HTMLElement) {
    const side = dockOf(host), r = rank(fs, side);
    const after = Array.from(host.querySelectorAll<HTMLElement>(':scope > fieldset')).find((x) => x !== fs && rank(x, side) > r);
    if (after) after.before(fs); else host.append(fs);
  }
  /** put a box back into the controls */
  function returnToCon(fs: HTMLElement) { seat(con, fs); }
  /** the box titles of a dock, top to bottom, with `t` taken out */
  const titlesOf = (host: HTMLElement, t: string) => Array.from(host.querySelectorAll<HTMLElement>(':scope > fieldset')).map(titleOf).filter((x) => x && x !== t);
  /** remember that `t` sits above or below another box in a dock */
  function setOrder(t: string, side: 'left' | 'right', spot?: Spot | null) {
    const o = ((saved.order ??= {})[key] ??= {});
    for (const s of ['left', 'right'] as const) if (o[s]) o[s] = o[s]!.filter((x) => x !== t);
    const list = titlesOf(side === 'left' ? left : con, t), at = spot?.ref ? list.indexOf(titleOf(spot.ref)) : -1;
    if (at < 0) list.push(t); else list.splice(spot!.after ? at + 1 : at, 0, t);
    o[side] = list;
  }

  function setPlace(t: string, p: Place, spot?: Spot | null) {
    const old = placeOf(t);
    places[t] = p; if (p.at === 'right' && !starts[t]) delete places[t];
    if (p.at === 'left' || p.at === 'right') setOrder(t, p.at, spot);
    save();
    // find the box wherever it lives now
    const fs = findBox(t);
    if (old.at === 'float' && p.at !== 'float') { floats.get(t)?.win.remove(); floats.delete(t); }
    if (old.at === 'window' && p.at !== 'window') { const w = wins.get(t); wins.delete(t); if (fs) returnToCon(fs); w?.w.close(); }
    if (!fs) return;
    if (p.at === 'right') returnToCon(fs);
    else {
      const h = hostFor(t);
      if (h) {
        // a dock keeps its other boxes; a floating or own window holds one box, so an older copy goes
        for (const x of Array.from(h.querySelectorAll<HTMLElement>(':scope > fieldset'))) if (x !== fs && (h !== left || titleOf(x) === t)) x.remove();
        place(h, fs);
      }
    }
    tidy();
  }
  function findBox(t: string): HTMLElement | null {
    const hosts: HTMLElement[] = [con, left, ...[...floats.values()].map((f) => f.body), ...[...wins.values()].map((w) => w.body)];
    for (const h of hosts) for (const fs of Array.from(h.querySelectorAll<HTMLElement>(':scope > fieldset'))) if (titleOf(fs) === t) return fs;
    return null;
  }
  function place(host: HTMLElement, fs: HTMLElement) { if (host === left) seat(left, fs); else host.append(fs); }
  /** hide the empty left dock; drop floating windows whose box has gone */
  function tidy() {
    const empty = !left.querySelector(':scope > fieldset');
    left.hidden = empty; leftSplit.hidden = empty;
    for (const [t, f] of floats) if (!f.body.querySelector('fieldset') && placeOf(t).at !== 'float') { f.win.remove(); floats.delete(t); }
  }

  // ---------- title buttons ----------
  function dockButtons(doc: Document, t: string, where: Place['at']) {
    const span = mk(doc, 'span', 'dock-btns');
    const b = (label: string, tip: string, to: () => Place) => {
      const x = mk(doc, 'button', 'dock-btn', label) as HTMLButtonElement;
      x.type = 'button'; x.title = tip;
      x.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); setPlace(t, to()); });
      x.addEventListener('pointerdown', (e) => e.stopPropagation());
      return x;
    };
    if (where !== 'left') span.append(b('«', 'Dock on the left of the picture', () => ({ at: 'left' })));
    if (where !== 'right') span.append(b('»', 'Dock back in the controls on the right', () => ({ at: 'right' })));
    if (where !== 'float') span.append(b('□', 'Float it in its own window over the screen (drag its title bar to move it, its corner to size it)', () => {
      const fs = findBox(t), r = fs?.getBoundingClientRect();
      return { at: 'float', x: Math.max(20, (r?.left ?? 300) - 30), y: Math.max(60, (r?.top ?? 120) - 10), w: Math.max(280, r?.width ?? 360), h: Math.min(window.innerHeight - 120, Math.max(160, (r?.height ?? 300) + 40)) };
    }));
    if (where !== 'window') span.append(b('↗', 'Open it in a window of its own, which can go on another monitor (close that window to bring the box back)', () => {
      const fs = findBox(t), r = fs?.getBoundingClientRect();
      return { at: 'window', w: Math.max(320, (r?.width ?? 380) + 30), h: Math.min(900, Math.max(200, (r?.height ?? 300) + 60)) };
    }));
    return span;
  }

  // ---------- after every rebuild: titles, folds, heights, grips, dock buttons, and boxes to their places ----------
  const decorate = () => {
    if (!side.querySelector(':scope > .pane-title')) side.prepend(paneTitle(side.dataset.title!));
    if (!con.querySelector(':scope > .pane-title')) con.prepend(paneTitle(con.dataset.title!));
    const fresh = Array.from(con.querySelectorAll<HTMLFieldSetElement>(':scope > fieldset'));
    fresh.forEach((fs, i) => { if (fs.dataset.order === undefined) fs.dataset.order = String(i); if (fs.dataset.dock === 'left') { const t = titleOf(fs); if (t) starts[t] = 'left'; } });
    const all: HTMLElement[] = [con, left, ...[...floats.values()].map((f) => f.body), ...[...wins.values()].map((w) => w.body)];
    const folded = new Set(saved.folded[key] ?? []), heights = saved.height[key] ?? {};
    for (const host of all) host.querySelectorAll<HTMLFieldSetElement>(':scope > fieldset').forEach((fs) => {
      const t = titleOf(fs);
      if (!t) return;
      fs.classList.toggle('folded', folded.has(t));
      const h = heights[t];
      if (h) { fs.style.maxHeight = `${h}px`; fs.classList.add('boxed-h'); }
      if (!fs.querySelector(':scope > .box-grip')) {
        const grip = mk(fs.ownerDocument, 'div', 'box-grip');
        grip.title = 'Drag to make this box shorter or taller (it scrolls inside). Double-click: full height.';
        fs.append(grip);
      }
      const lg = fs.querySelector(':scope > legend')!;
      const where = host === con ? 'right' : host === left ? 'left' : 'inner';
      const btns = lg.querySelector(':scope > .dock-btns');
      if (where === 'inner') btns?.remove(); // the floating / own window carries the buttons on its title bar
      else if (!btns || btns.getAttribute('data-where') !== where) {
        btns?.remove();
        const nb = dockButtons(fs.ownerDocument, t, where); nb.setAttribute('data-where', where);
        lg.append(nb);
      }
      if (!lg.hasAttribute('title')) lg.setAttribute('title', 'Click to fold. Drag to move this box: onto the left of the picture, back to the controls, or anywhere to float it.');
    });
    // boxes that live somewhere else move there (replacing their older copy)
    for (const fs of fresh) {
      const t = titleOf(fs);
      if (!t || placeOf(t).at === 'right') continue;
      const host = hostFor(t);
      if (!host) continue;
      for (const old of Array.from(host.querySelectorAll<HTMLElement>(':scope > fieldset'))) if (old !== fs && titleOf(old) === t) old.remove();
      place(host, fs);
    }
    // the right column follows the saved order too
    if (saved.order?.[key]?.right?.length) {
      const boxes = Array.from(con.querySelectorAll<HTMLElement>(':scope > fieldset'));
      const want = [...boxes].sort((a, b) => rank(a, 'right') - rank(b, 'right'));
      if (want.some((b, i) => b !== boxes[i])) for (const b of want) con.append(b);
    }
    for (const host of all) host.querySelectorAll<HTMLElement>('label.f').forEach((l) => {
      if (l.querySelector(':scope > .label-grip')) return;
      const g = mk(l.ownerDocument, 'span', 'label-grip');
      g.title = 'Drag to make the names column wider or narrower. Double-click: back to normal.';
      l.append(g);
    });
    for (const host of all) host.querySelectorAll<HTMLElement>('.label-grip').forEach((g) => { g.style.left = `${labelW()}px`; });
    tidy();
  };
  const targets = new Set<HTMLElement>([con, left]);
  const mo = new MutationObserver(() => { mo.disconnect(); decorate(); for (const t of targets) if (t.isConnected) mo.observe(t, { childList: true, subtree: true }); });
  function watch(el: HTMLElement) { targets.add(el); mo.observe(el, { childList: true, subtree: true }); }
  new MutationObserver(() => decorate()).observe(side, { childList: true });
  for (const t of targets) mo.observe(t, { childList: true, subtree: true });

  // ---------- mouse: fold, drag a box, grips ----------
  let dragged = false;
  function wireEvents(root: HTMLElement) {
    root.addEventListener('click', (e) => {
      const tEl = e.target as HTMLElement;
      if (tEl.classList.contains('label-grip')) { e.preventDefault(); return; }
      const lg = tEl.closest('legend');
      if (!lg || tEl.closest('.dock-btns') || !(lg.parentElement?.parentElement as HTMLElement)?.classList.contains('boxhost')) return;
      if (dragged) { dragged = false; return; }
      const t = titleOf(lg.parentElement!), list = new Set(saved.folded[key] ?? []);
      if (list.has(t)) list.delete(t); else list.add(t);
      saved.folded[key] = [...list]; lg.parentElement!.classList.toggle('folded', list.has(t)); save();
    }, true);
    root.addEventListener('pointerdown', (e) => {
      const tEl = e.target as HTMLElement;
      const lg = tEl.closest('legend');
      if (lg && !tEl.closest('.dock-btns') && (lg.parentElement?.parentElement as HTMLElement)?.classList.contains('boxhost') && root.ownerDocument === document) return dragBox(e, lg.parentElement as HTMLElement);
      if (tEl.classList.contains('box-grip')) {
        e.preventDefault(); tEl.setPointerCapture(e.pointerId);
        const fs = tEl.parentElement as HTMLElement, name = titleOf(fs), y0 = e.clientY, h0 = fs.getBoundingClientRect().height;
        const move = (ev: PointerEvent) => {
          const h = Math.round(Math.max(60, h0 + ev.clientY - y0));
          fs.style.maxHeight = `${h}px`; fs.classList.add('boxed-h');
          (saved.height[key] ??= {})[name] = h;
        };
        trackDrag(tEl, 'resizing-row', move, () => save());
      } else if (tEl.classList.contains('label-grip')) {
        e.preventDefault(); e.stopPropagation(); tEl.setPointerCapture(e.pointerId);
        const x0 = e.clientX, w0 = labelW();
        const move = (ev: PointerEvent) => { const w = Math.round(Math.min(260, Math.max(50, w0 + ev.clientX - x0))); saved.label[key] = w; setLabel(w); decorate(); };
        trackDrag(tEl, 'resizing', move, () => save());
      }
    });
    root.addEventListener('dblclick', (e) => {
      const tEl = e.target as HTMLElement;
      if (tEl.classList.contains('box-grip')) {
        const fs = tEl.parentElement as HTMLElement; fs.style.maxHeight = ''; fs.classList.remove('boxed-h');
        delete saved.height[key]?.[titleOf(fs)]; save();
      } else if (tEl.classList.contains('label-grip')) { e.preventDefault(); delete saved.label[key]; setLabel(undefined); decorate(); save(); }
    });
  }
  wireEvents(con); wireEvents(left);

  /** which dock is under the pointer (or none: float it there) */
  function dropTarget(x: number, y: number): 'left' | 'right' | null {
    const inside = (el: HTMLElement) => { if (el.hidden) return false; const r = el.getBoundingClientRect(); return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom; };
    if (inside(con)) return 'right';
    if (inside(left)) return 'left';
    // the left edge of the picture opens the left dock
    const sr = side.getBoundingClientRect();
    if (x >= sr.left && x <= sr.left + 60 && y >= sr.top && y <= sr.bottom) return 'left';
    return null;
  }
  /** the box under the pointer in a dock and whether the pointer is in its lower half (a drop lands above or below it) */
  function dropSpot(y: number, side: 'left' | 'right', skip: HTMLElement | null): Spot {
    const boxes = Array.from((side === 'left' ? left : con).querySelectorAll<HTMLElement>(':scope > fieldset')).filter((b) => b !== skip);
    let best: Spot = { ref: null, after: true }, dist = Infinity;
    for (const b of boxes) {
      const r = b.getBoundingClientRect(), d = y < r.top ? r.top - y : y > r.bottom ? y - r.bottom : 0;
      if (d < dist) { dist = d; best = { ref: b, after: y > r.top + r.height / 2 }; }
    }
    return best;
  }
  function dragBox(e: PointerEvent, fs: HTMLElement) {
    const t = titleOf(fs), x0 = e.clientX, y0 = e.clientY;
    let ghost: HTMLElement | null = null;
    const zoneL = mk(document, 'div', 'drop-zone'); zoneL.textContent = 'Dock here';
    const line = mk(document, 'div', 'drop-line');
    const clear = () => { ghost?.remove(); zoneL.remove(); line.remove(); con.classList.remove('drop-here'); left.classList.remove('drop-here'); };
    const move = (ev: PointerEvent) => {
      if (!ghost && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 8) return;
      if (!ghost) {
        ghost = mk(document, 'div', 'drag-ghost', t); document.body.append(ghost);
        const sr = side.getBoundingClientRect();
        if (left.hidden) { Object.assign(zoneL.style, { left: `${sr.left}px`, top: `${sr.top}px`, height: `${sr.height}px` }); document.body.append(zoneL); }
        document.body.classList.add('dragging-box');
      }
      ghost.style.left = `${ev.clientX + 12}px`; ghost.style.top = `${ev.clientY + 8}px`;
      const d = dropTarget(ev.clientX, ev.clientY);
      con.classList.toggle('drop-here', d === 'right'); left.classList.toggle('drop-here', d === 'left'); zoneL.classList.toggle('drop-here', d === 'left');
      // a line shows where the box will land
      const sp = d && !(d === 'left' && left.hidden) ? dropSpot(ev.clientY, d, fs) : null;
      if (sp?.ref) {
        const r = sp.ref.getBoundingClientRect();
        Object.assign(line.style, { left: `${r.left}px`, width: `${r.width}px`, top: `${(sp.after ? r.bottom : r.top) - 1}px` }); document.body.append(line);
      } else line.remove();
    };
    trackDrag(document, null, move, (ev, ok) => {
      const moved = !!ghost;
      document.body.classList.remove('dragging-box');
      clear();
      if (!moved || !ok || !ev) return; // a click, or a drag the system cancelled: nothing moves
      dragged = true; setTimeout(() => { dragged = false; }, 0);
      const d = dropTarget(ev.clientX, ev.clientY), r = fs.getBoundingClientRect();
      if (d) setPlace(t, { at: d }, d === 'left' && left.hidden ? null : dropSpot(ev.clientY, d, fs));
      else setPlace(t, { at: 'float', x: ev.clientX - 20, y: ev.clientY - 12, w: Math.max(280, r.width), h: Math.min(window.innerHeight - 120, Math.max(160, r.height + 40)) });
    });
  }

  // ---------- apply the saved layout in place: Reset docks, Reset layout and profiles all run this ----------
  /** Put every box where `saved` says, with its widths, folds and heights. Reloads nothing and touches no picture. */
  function applySaved() {
    const hosts: HTMLElement[] = [con, left, ...[...floats.values()].map((f) => f.body), ...[...wins.values()].map((w) => w.body)];
    const boxes = hosts.flatMap((h) => Array.from(h.querySelectorAll<HTMLElement>(':scope > fieldset')));
    for (const f of floats.values()) f.win.remove();
    floats.clear();
    const old = [...wins.values()]; wins.clear();
    for (const { w } of old) { popups.delete(w); w.close(); }
    places = (saved.dock[key] ??= {});
    setPane(con, saved.pane[key]); setPane(left, saved.pane[`${key}:left`]); setLabel(saved.label[key]);
    for (const b of boxes) {
      b.style.maxHeight = ''; b.classList.remove('boxed-h');
      const t = titleOf(b), at = placeOf(t).at;
      const host = at === 'left' ? left : at === 'right' ? con : hostFor(t);
      place(host ?? con, b);
    }
    tidy(); decorate(); window.dispatchEvent(new Event('resize'));
  }
  /** Put one screen's boxes back where they started (its places, widths and box heights). Folds stay. */
  function resetDocks() {
    delete saved.dock[key]; delete saved.pane[key]; delete saved.pane[`${key}:left`]; delete saved.height[key]; if (saved.order) delete saved.order[key];
    save(); applySaved();
  }
  screens.set(key, { resetDocks, applySaved });

  // theme changes reach boxes in their own windows
  window.addEventListener('fkic-theme', () => { for (const p of popups) p.document.documentElement.setAttribute('style', document.documentElement.getAttribute('style') ?? ''); setLabel(saved.label[key]); });

  decorate();
}

function paneTitle(text: string) {
  const d = document.createElement('div');
  d.className = 'pane-title'; d.textContent = text;
  return d;
}

/** Find every `.monitor-side` + `.console` pair (now and when new screens appear) and wire it. */
export function startLayout() {
  // every DOM change in the app reaches this observer (a slider's panel rebuilding, a status line...), so the
  // whole-page search only runs when what arrived can hold a new picture / console pair
  const PAIR = '.console, .monitor-side';
  const scan = (changes?: MutationRecord[]) => {
    if (changes && !changes.some((c) => Array.prototype.some.call(c.addedNodes, (n: Node) => n.nodeType === 1 && ((n as Element).matches(PAIR) || !!(n as Element).querySelector(PAIR))))) return;
    document.querySelectorAll<HTMLElement>('.console').forEach((con) => {
      const parent = con.parentElement, side = parent?.querySelector<HTMLElement>(':scope > .monitor-side');
      if (parent && side) wirePanes(side, con, parent.id || 'screen');
    });
  };
  scan();
  new MutationObserver(scan).observe(document.body, { childList: true, subtree: true });
}

/** Every width, fold, height and dock place, as saved (for SETTINGS > Profiles). */
export function getLayout(): unknown { return JSON.parse(JSON.stringify(saved)); }
/** Every screen on the page re-reads the saved layout and moves its boxes there. No reload. */
function applyAll() { for (const sc of screens.values()) sc.applySaved(); }
/** Put a saved layout back (SETTINGS > Profiles): stores it and moves the boxes in place. Pictures and projects are untouched. */
export function setLayout(l: unknown) {
  saved = { ...blank(), ...(l && typeof l === 'object' ? l as Partial<Saved> : {}) }; save();
  applyAll();
}

/** First run of one tab: fold these boxes, unless that tab already has a saved fold list. Other tabs are left alone. */
export function foldByDefault(key: string, titles: string[]) {
  if (saved.folded[key] !== undefined) return;
  saved.folded[key] = titles; save();
  screens.get(key)?.applySaved();
}

/** Forget every width, fold, height and dock place (Settings > Reset layout), in place. Pictures and projects are untouched. */
export function resetLayout() {
  saved = blank(); save();
  applyAll();
}

/** Put one screen's boxes back where they started (its places, widths and box heights). Reloads nothing, touches no picture. */
export function resetDocks(key: string) { screens.get(key)?.resetDocks(); }
