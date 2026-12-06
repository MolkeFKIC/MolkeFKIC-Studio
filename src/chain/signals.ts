// TV Chain: electronic test signals, made straight on the 720 x 576 Rec. 601 grid as R'G'B' (0-1).
// They go in after the camera (stage D is skipped for them), like a signal generator in the studio.
// The test card is our own design (period practice, no copied card).
import { Planes, planes } from './planes';
import { W601, H601, F601 } from './pal';
import { PIC_X0, PIC_W } from './camera';

/** EBU bar order: white, yellow, cyan, green, magenta, red, blue, black. */
export const BAR_NAMES = ['white', 'yellow', 'cyan', 'green', 'magenta', 'red', 'blue', 'black'];
const BAR_RGB = [[1, 1, 1], [1, 1, 0], [0, 1, 1], [0, 1, 0], [1, 0, 1], [1, 0, 0], [0, 0, 1], [0, 0, 0]];

/** Colour bars: `level` 100 = 100/0/100/0, 75 = 100/0/75/0 (white bar stays at 100 %). */
export function colourBars(level: 100 | 75): Planes {
  const p = planes(W601, H601), a = level / 100;
  for (let y = 0; y < H601; y++) for (let x = 0; x < W601; x++) {
    const k = Math.floor((x - PIC_X0) / (PIC_W / 8));
    if (k < 0 || k > 7) continue;
    const c = BAR_RGB[k], amp = k === 0 ? 1 : a, i = y * W601 + x;
    p.r[i] = c[0] * amp; p.g[i] = c[1] * amp; p.b[i] = c[2] * amp;
  }
  return p;
}
/** Centre sample of bar k (for measuring). */
export const barCentre = (k: number) => PIC_X0 + (k + 0.5) * PIC_W / 8;

/** The test card: grey ground, white grid, a circle holding 75 % bars, frequency gratings (MHz marked by their
 *  position), a six-step grey scale and a centre cross. Every part shows one stage's job at a glance. */
export function testCard(): Planes {
  const p = planes(W601, H601);
  const set = (x: number, y: number, r: number, g: number, b: number) => { const i = y * W601 + x; p.r[i] = r; p.g[i] = g; p.b[i] = b; };
  const cx = PIC_X0 + PIC_W / 2, cy = H601 / 2;
  const par = 128 / 117;                       // circle drawn round on a 4:3 screen (non-square samples)
  const R = 230;                               // radius in lines
  const grates = [1.5, 2.5, 3.5, 4.0, 4.8, 5.5]; // MHz
  for (let y = 0; y < H601; y++) for (let x = PIC_X0; x < PIC_X0 + PIC_W; x++) {
    const dx = (x - cx) * par, dy = y - cy, d = Math.hypot(dx, dy);
    let v = 0.45;
    // grid (every 48 lines / 64 samples), 2 lines thick so it doesn't twitter
    const gx = Math.abs(((x - cx) % 64 + 64) % 64), gy = Math.abs(((y - cy) % 48 + 48) % 48);
    if (gx < 2 || gy < 2) v = 0.9;
    let rgb = [v, v, v];
    if (d < R) {
      const ny = (y - (cy - R)) / (2 * R);   // 0 top .. 1 bottom inside the circle
      if (ny < 0.28) {                       // 75 % bars
        const k = Math.min(7, Math.max(0, Math.floor((dx / R + 1) * 4)));
        const c = BAR_RGB[k], amp = k === 0 ? 1 : 0.75;
        rgb = [c[0] * amp, c[1] * amp, c[2] * amp];
      } else if (ny < 0.5) {                 // gratings: six bands of luma sine waves
        const k = Math.min(5, Math.max(0, Math.floor((dx / R + 1) * 3)));
        const ph = 2 * Math.PI * grates[k] * 1e6 * (x / F601);
        const s = 0.5 + 0.4 * Math.sin(ph);
        rgb = [s, s, s];
      } else if (ny < 0.72) {                // six-step grey scale, black to white
        const k = Math.min(5, Math.max(0, Math.floor((dx / R + 1) * 3)));
        const s = k / 5; rgb = [s, s, s];
      } else {                               // skin-ish, red, and a deep blue patch for chroma bandwidth
        const k = Math.min(2, Math.max(0, Math.floor((dx / R + 1) * 1.5)));
        rgb = [[0.8, 0.55, 0.42], [0.75, 0.1, 0.08], [0.1, 0.12, 0.6]][k];
      }
      if (Math.abs(d - R) < 2.5) rgb = [0.9, 0.9, 0.9];
    }
    if ((Math.abs(x - cx) < 1.5 && Math.abs(y - cy) < 24) || (Math.abs(y - cy) < 1 && Math.abs(x - cx) < 30)) rgb = [1, 1, 1];
    set(x, y, rgb[0], rgb[1], rgb[2]);
  }
  // PLUGE-style black strips at the far left and right of the picture: 2 % below and above black
  for (let y = 200; y < 376; y++) for (let x = 0; x < 24; x++) {
    const l = x < 12 ? -0.02 : 0.02;
    set(PIC_X0 + 6 + x, y, l, l, l); set(PIC_X0 + PIC_W - 30 + x, y, l, l, l);
  }
  return p;
}
