// Small DOM helpers shared by the SOUND and MUSIC tabs (docs/app/ui-theme-and-layout-kit.md class names): every slider keeps its − / +
// buttons and a number box (MolkeFKIC's rule), choices are drop-downs, chips are rows of switch buttons.

export const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}, ...kids: (Node | string)[]) => {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined) continue;
    if (k === 'class') n.className = String(v);
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v as EventListener);
    else if (k in n) (n as unknown as Record<string, unknown>)[k] = v;
    else n.setAttribute(k, String(v));
  }
  n.append(...kids);
  return n;
};

/** A slider with − / + and a number box. `put` gets every change; `done` once a drag or typing ends (for undo). */
export function slider(label: string, unit: string, min: number, max: number, step: number, get: () => number, put: (v: number) => void, help: string, before?: () => void) {
  const range = el('input', { type: 'range', min, max, step, value: get() }) as HTMLInputElement;
  const box = el('input', { type: 'number', min, max, step, value: +get().toFixed(3) }) as HTMLInputElement;
  const apply = (v: number) => { if (!Number.isFinite(v)) return; v = Math.min(max, Math.max(min, v)); before?.(); put(v); range.value = String(v); box.value = String(+v.toFixed(3)); };
  range.oninput = () => apply(Number(range.value));
  box.onchange = () => apply(Number(box.value));
  const nudge = (d: number) => apply(+(get() + d * step).toFixed(6));
  return el('label', { class: 'f slider', title: help }, `${label}${unit ? ` (${unit})` : ''}`,
    el('span', { class: 'slider-row' },
      el('button', { class: 'nudge', title: `One step down (${step})`, onclick: (e: Event) => { e.preventDefault(); nudge(-1); } }, '−'), range,
      el('button', { class: 'nudge', title: `One step up (${step})`, onclick: (e: Event) => { e.preventDefault(); nudge(1); } }, '+'), box));
}
export function choice<T extends string>(label: string, opts: [T, string][], get: () => T, put: (v: T) => void, help: string) {
  const s = el('select', {}) as HTMLSelectElement;
  for (const [v, t] of opts) s.append(el('option', { value: v }, t));
  s.value = get(); s.onchange = () => put(s.value as T);
  return el('label', { class: 'f', title: help }, label, s);
}
export const btn = (label: string, cls: string, help: string, fn: () => void) => el('button', { class: `key ${cls}`, title: help, onclick: fn }, label) as HTMLButtonElement;
/** A row of switch buttons, one lit. */
export function chips<T extends string>(opts: [T, string, string?][], get: () => T, put: (v: T) => void) {
  const row = el('div', { class: 'keys chips' });
  const draw = () => row.replaceChildren(...opts.map(([v, t, help]) => el('button', { class: 'key' + (get() === v ? ' on' : ''), title: help ?? t, onclick: () => { put(v); draw(); } }, t)));
  draw();
  return row;
}
export const css = (n: string) => getComputedStyle(document.documentElement).getPropertyValue(n).trim() || '#000';
export const stamp = () => new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '');
export const safeName = (s: string) => s.replace(/[^A-Za-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'sound';
export function b64(u: Uint8Array) { let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); }
export function unb64(s: string) { const b = atob(s), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; }
export function hash(s: string) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36); }

/** Waveform overview of a sound: the lowest and highest sample in every block of `per` samples (all channels). */
export interface Peaks { rate: number; per: number; lo: Float32Array; hi: Float32Array }
export function peaksOf(chs: Float64Array[], rate: number, per = 256): Peaks {
  const n = chs[0].length, m = Math.ceil(n / per), lo = new Float32Array(m), hi = new Float32Array(m);
  for (let b = 0; b < m; b++) {
    let a = 0, z = 0; const end = Math.min(n, (b + 1) * per);
    for (const c of chs) for (let i = b * per; i < end; i++) { const v = c[i]; if (v < a) a = v; if (v > z) z = v; }
    lo[b] = a; hi[b] = z;
  }
  return { rate, per, lo, hi };
}
