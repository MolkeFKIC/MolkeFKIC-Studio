// TEXTURE panel, widgets
// Owns the small controls every box uses: el, slider, key, select, tick, colour input, box, row, file picker.
import { rgbHex, hexRgb } from '../composite';
import { Ctx, Num } from './context';

export function widgetsPanel(tex: Ctx) {
  Object.assign(tex, { slider, select });
  tex.el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}, ...kids: (Node | string)[]) => {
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

  function slider(n: Num) {
    const range = tex.el('input', { type: 'range', min: n.min, max: n.max, step: n.step, value: n.get() }) as HTMLInputElement;
    const box = tex.el('input', { type: 'number', min: n.min, max: n.max, step: n.step, value: +n.get().toFixed(3) }) as HTMLInputElement;
    const set = (v: number) => { v = Math.min(n.max, Math.max(n.min, v)); n.put(v); range.value = String(v); box.value = String(+v.toFixed(3)); };
    range.oninput = () => set(+range.value); box.onchange = () => set(+box.value);
    range.onchange = () => n.commit?.();
    const minus = tex.el('button', { class: 'nudge', title: 'less', onclick: () => { set(n.get() - n.step); n.commit?.(); } }, '−');
    const plus = tex.el('button', { class: 'nudge', title: 'more', onclick: () => { set(n.get() + n.step); n.commit?.(); } }, '+');
    return tex.el('label', { class: 'f slider', title: n.help }, n.label, tex.el('span', { class: 'slider-row' }, minus, range, plus, box));
  }

  tex.key = (label: string, on: boolean, act: () => void, title = '', cls = '') => tex.el('button', { class: `key ${cls}${on ? ' on' : ''}`, title, onclick: act }, label) as HTMLButtonElement;

  function select<T extends string | number>(label: string, opts: [T, string][], value: T, on: (v: T) => void, title = '') {
    const sl = tex.el('select', { title }) as HTMLSelectElement;
    for (const [v, t] of opts) { const o = tex.el('option', { value: String(v) }, t) as HTMLOptionElement; if (v === value) o.selected = true; sl.append(o); }
    sl.onchange = () => { const v = opts.find(([x]) => String(x) === sl.value)![0]; on(v); };
    return tex.el('label', { class: 'f', title }, label, sl);
  }

  tex.tick = (label: string, on: boolean, act: (v: boolean) => void, title = '') => { const c = tex.el('input', { type: 'checkbox', checked: on }) as HTMLInputElement; c.onchange = () => act(c.checked); return tex.el('label', { class: 'f tick', title }, c, label); };

  tex.colourIn = (label: string, rgb: number[], put: (v: number[]) => void, title = '') => { const c = tex.el('input', { type: 'color', value: rgbHex(rgb) }) as HTMLInputElement; c.oninput = () => put(hexRgb(c.value)); return tex.el('label', { class: 'f', title }, label, c); };

  tex.box = (legend: string, dock = '') => { const f = tex.el('fieldset', dock ? { 'data-dock': dock } : {}); f.append(tex.el('legend', {}, legend)); return f; };

  tex.fill = (f: HTMLElement, ...kids: (Node | string)[]) => { f.replaceChildren(f.firstElementChild!, ...kids); };

  tex.row = (...kids: (Node | string)[]) => tex.el('div', { class: 'row' }, ...kids);

  tex.pickFile = (accept: string, then: (f: File) => void) => { const i = tex.el('input', { type: 'file', accept }) as HTMLInputElement; i.onchange = () => { if (i.files?.[0]) then(i.files[0]); }; i.click(); };
}
