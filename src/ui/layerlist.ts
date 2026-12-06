// Shared Layers list (MolkeFKIC, 3 Dec 2026: one Layers box for PAINT, EDIT and CAPTION).
// Each row: show / hide, lock, a thumbnail, the name (click to work on it; Ctrl- or Shift-click to choose more),
// and ▲ ▼ to move it. The tab supplies the rows top first and says what each click does; this only draws them.
// `update` keeps names and thumbnails current in place, so the list never has to be rebuilt while you work.

export interface LayerRow {
  /** null for a tab's fixed row (PAINT's picture, the frame store) */
  id: number | null;
  label: () => string;
  help: string;
  on: boolean;
  picked?: boolean;
  visible?: { get: () => boolean; set: (v: boolean) => void };
  locked?: { get: () => boolean; toggle: () => void; help: string };
  /** draw the thumbnail; `ver` changes when it needs drawing again */
  thumb?: { draw: (g: CanvasRenderingContext2D, w: number, h: number) => void; ver: () => number };
  /** ▲ (1) / ▼ (-1) */
  move?: (dir: 1 | -1) => void;
}
export interface LayerListOptions {
  /** a click on a name: add = Ctrl / Shift held */
  pick: (id: number | null, add: boolean) => void;
  /** after any click (redraw the picture, rebuild panels…) */
  changed: () => void;
  hint?: (n: HTMLElement, help: string) => HTMLElement;
  /** false while the pen is busy: thumbnails wait until it settles */
  idle?: () => boolean;
  thumbW?: number; thumbH?: number;
}

export function layerList(rows: LayerRow[], o: LayerListOptions) {
  const hint = o.hint ?? ((n: HTMLElement, help: string) => { n.title = help; return n; });
  const TW = o.thumbW ?? 48, TH = o.thumbH ?? 38;
  const ups: (() => void)[] = [];
  const mk = <K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, text = '') => { const n = document.createElement(tag); n.className = cls; if (text) n.textContent = text; return n; };
  const button = (cls: string, text: string, help: string, act: () => void) => { const b = mk('button', cls, text); b.onclick = () => { act(); o.changed(); }; return hint(b, help); };
  const list = mk('div', 'ui-layers');
  for (const R of rows) {
    const r = mk('div', 'ui-layer' + (R.on ? ' on' : '') + (R.picked ? ' picked' : ''));
    if (R.visible) {
      const eye = document.createElement('input'); eye.type = 'checkbox'; eye.title = 'show / hide'; eye.checked = R.visible.get();
      eye.onchange = () => { R.visible!.set(eye.checked); o.changed(); };
      r.append(eye);
    } else r.append(mk('span', 'ui-layer-pad'));
    if (R.locked) {
      // a padlock shows only when the layer is locked; an unlocked one appears when you point at the row (or tab to it)
      const L = R.locked, on = L.get(), b = button(`nudge ui-lock${on ? ' on' : ' off'}`, on ? '🔒' : '🔓', L.help, L.toggle);
      r.append(b);
    }
    if (R.thumb) {
      const th = document.createElement('canvas'); th.className = 'ui-thumb'; th.width = TW; th.height = TH;
      let tv = NaN; const T = R.thumb;
      const draw = () => { const v = T.ver(); if (v === tv || (o.idle && !o.idle())) return; tv = v; const g = th.getContext('2d')!; g.clearRect(0, 0, TW, TH); T.draw(g, TW, TH); };
      ups.push(draw); draw(); r.append(th);
    }
    const name = mk('button', 'ui-layer-name', R.label());
    name.onclick = (e: MouseEvent) => { o.pick(R.id, e.ctrlKey || e.metaKey || e.shiftKey); o.changed(); };
    ups.push(() => { const t = R.label(); if (name.textContent !== t) name.textContent = t; });
    r.append(hint(name, R.help));
    if (R.move) {
      r.append(button('nudge', '▲', 'move this layer up.', () => R.move!(1)));
      r.append(button('nudge', '▼', 'move this layer down.', () => R.move!(-1)));
    }
    list.append(r);
  }
  return { el: list, update: () => ups.forEach((f) => f()) };
}
