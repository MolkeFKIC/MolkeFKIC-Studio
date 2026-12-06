// TEXTURE tab: a Photoshop-style colour picker. A square for saturation and brightness, a strip for hue, number
// boxes for red, green and blue (0 to 255) and a hex box. It reaches every colour of the 8-bit range.
import { rgbHex } from './composite';

export type Rgb = number[];

export function rgbToHsv([r, g, b]: Rgb): [number, number, number] {
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  let hue = 0;
  if (d > 0) hue = mx === r ? ((g - b) / d + 6) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [hue * 60, mx ? d / mx : 0, mx];
}
export function hsvToRgb(hue: number, s: number, v: number): Rgb {
  const h6 = (((hue % 360) + 360) % 360) / 60, c = v * s, x = c * (1 - Math.abs((h6 % 2) - 1)), m = v - c, i = Math.floor(h6);
  const [r, g, b] = [[c, x, 0], [x, c, 0], [0, c, x], [0, x, c], [x, 0, c], [c, 0, x]][i % 6];
  return [r + m, g + m, b + m];
}
export const toHex = (c: Rgb) => rgbHex(c).toUpperCase();
/** "#RGB", "#RRGGBB" (the # is optional) or null. */
export function fromHex(s: string): Rgb | null {
  let t = s.trim().replace(/^#/, '');
  if (/^[0-9a-f]{3}$/i.test(t)) t = t.split('').map((c) => c + c).join('');
  return /^[0-9a-f]{6}$/i.test(t) ? [0, 2, 4].map((i) => parseInt(t.slice(i, i + 2), 16) / 255) : null;
}

/** Build the picker into `host`. `get` reads the colour, `put` receives each change. Returns a function that redraws it. */
export function buildPicker(host: HTMLElement, get: () => Rgb, put: (c: Rgb) => void): () => void {
  const mk = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string) => { const e = document.createElement(tag); if (cls) e.className = cls; return e; };
  const sv = mk('canvas'), hue = mk('canvas'), hex = mk('input'), nums = (['R', 'G', 'B'] as const).map(() => mk('input'));
  sv.width = sv.height = 160; hue.width = 16; hue.height = 160;
  sv.style.cssText = 'cursor:crosshair;touch-action:none'; hue.style.cssText = 'cursor:ns-resize;touch-action:none';
  hex.type = 'text'; hex.maxLength = 7; hex.size = 7; hex.title = 'Colour as hex: #RRGGBB';
  nums.forEach((n, i) => { n.type = 'number'; n.min = '0'; n.max = '255'; n.step = '1'; n.style.width = '48px'; n.title = ['Red', 'Green', 'Blue'][i] + ' (0 to 255)'; });
  let H = 0, S = 0, V = 0;
  const draw = () => {
    const q = sv.getContext('2d')!, d = q.createImageData(160, 160);
    for (let y = 0; y < 160; y++) for (let x = 0; x < 160; x++) { const c = hsvToRgb(H, x / 159, 1 - y / 159), j = (y * 160 + x) * 4; d.data[j] = c[0] * 255; d.data[j + 1] = c[1] * 255; d.data[j + 2] = c[2] * 255; d.data[j + 3] = 255; }
    q.putImageData(d, 0, 0); q.strokeStyle = V > 0.5 ? '#000' : '#fff'; q.beginPath(); q.arc(S * 159, (1 - V) * 159, 5, 0, Math.PI * 2); q.stroke();
    const p = hue.getContext('2d')!;
    for (let y = 0; y < 160; y++) { const c = hsvToRgb(y / 160 * 360, 1, 1); p.fillStyle = toHex(c); p.fillRect(0, y, 16, 1); }
    p.fillStyle = '#fff'; p.fillRect(0, Math.round(H / 360 * 159) - 1, 16, 3); p.fillStyle = '#000'; p.fillRect(0, Math.round(H / 360 * 159), 16, 1);
  };
  const fields = (c: Rgb) => { hex.value = toHex(c); nums.forEach((n, i) => { n.value = String(Math.round(c[i] * 255)); }); };
  const commit = () => { const c = hsvToRgb(H, S, V); fields(c); draw(); put(c); };
  const sync = () => {
    const c = get(), [h0, s0, v0] = rgbToHsv(c);
    if (s0 > 0 && v0 > 0) H = h0;            // grey and black keep the hue you were on
    S = s0; V = v0; fields(c); draw();
  };
  const drag = (el: HTMLCanvasElement, f: (x: number, y: number) => void) => {
    const at = (e: PointerEvent) => { const r = el.getBoundingClientRect(); f(Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (e.clientY - r.top) / r.height))); commit(); };
    el.onpointerdown = (e) => { el.setPointerCapture(e.pointerId); at(e); el.onpointermove = at; };
    el.onpointerup = el.onpointercancel = () => { el.onpointermove = null; };
  };
  drag(sv, (x, y) => { S = x; V = 1 - y; });
  drag(hue, (_x, y) => { H = y * 360; });
  hex.onchange = () => { const c = fromHex(hex.value); if (c) { put(c); sync(); } else fields(get()); };
  nums.forEach((n) => { n.onchange = () => { const c = nums.map((m) => Math.min(255, Math.max(0, Math.round(+m.value || 0))) / 255); put(c); sync(); }; });
  const row = mk('div', 'row wrap'), side = mk('div');
  side.append(hex, ...nums);
  row.append(sv, hue, side); host.append(row);
  sync();
  return sync;
}
