// HOME COMPUTER tab: how the screen looked on the period set. The computer's picture goes into the TV Chain's own
// engine as a signal (it enters after the camera, like a signal generator), then through exactly the chain stages a
// home computer used: an RGB lead (SCART or a monitor: no PAL coding), composite video (PAL coded and decoded), or the
// UHF modulator into the aerial socket (PAL, modulated, received with some noise). The engine is only called, never
// changed: the TV Chain's own outputs stay exactly as they are.
import specJson from '../../docs/tv-chain-spec.json';
import { SpecTable, Spec } from '../chain/spec';
import { render } from '../chain/engine';
import { defaults, ChainSettings } from '../chain/settings';
import { planes, Planes } from '../chain/planes';
import { toRgb8 } from '../chain/display';
import { SPEC } from './machines';

export type Connection = 'monitor' | 'scart' | 'composite' | 'rf';
export const CONNECTIONS: [Connection, string, string][] = [
  ['monitor', 'RGB monitor', 'A colour monitor on the computer\'s RGB socket (the sharpest the picture ever looked). PC screens only ever used this.'],
  ['scart', 'TV by SCART (RGB)', 'A SCART TV on an RGB lead: sharp colours, but the TV\'s own overscan crops the edges.'],
  ['composite', 'TV or monitor by composite', 'One video lead: PAL coded and decoded, so colours smear and fine detail crawls.'],
  ['rf', 'TV by aerial lead (RF)', 'The UHF modulator into the aerial socket, as most people played: PAL, a modulated channel and a little noise.'],
];
const spec = new SpecTable(specJson as unknown as Spec);

export interface ViewOpts { connection: Connection; scanGap: number; snrDb: number; frame: number }
export const DEFAULT_VIEW: ViewOpts = { connection: 'rf', scanGap: SPEC.display.rgbScanGap.value, snrDb: SPEC.display.rfSnrDb.value, frame: 0 };

export function chainSettings(o: ViewOpts, pc: boolean): ChainSettings {
  const s = defaults(spec, 'home');
  const c: Connection = pc ? 'monitor' : o.connection;
  // nothing before the computer's output: no studio pass, no tape, no off-air recorder
  s.on.G = false; s.on.I = false; s.on.N = false;
  s.on.H = c === 'composite' || c === 'rf';
  s.on.J = c === 'rf'; s.on.K = c === 'rf';
  s.K.snrDb = o.snrDb; s.K.echo = false; s.K.deflector = false;
  s.on.M = true;
  if (c === 'monitor') { s.M.overscan = 0; s.M.phosphors = pc ? 'ebu' : 'home'; }
  return s;
}

/** The PAL frame (720 x 576 RGBA, 8-bit R'G'B' = the computer's output levels) as the engine's signal planes. */
export function toSignal(img: ImageData): Planes {
  const p = planes(720, 576), d = img.data;
  for (let i = 0; i < 720 * 576; i++) { const a = d[i * 4 + 3] / 255; p.r[i] = d[i * 4] / 255 * a; p.g[i] = d[i * 4 + 1] / 255 * a; p.b[i] = d[i * 4 + 2] / 255 * a; }
  return p;
}

/** Run the screen through the chain; returns the picture as the set showed it (768 x 576, square pixels). */
export async function tvView(img: ImageData, o: ViewOpts, pc: boolean, lineRepeat: number): Promise<{ image: ImageData; stages: string[] }> {
  const res = await render({ kind: 'signal', name: 'home computer', rgb: toSignal(img) }, chainSettings(o, pc), spec, () => {}, { frame: o.frame });
  // a 50 Hz picture that isn't interlaced draws every field on the same lines: the gaps between them show
  if (lineRepeat === 2 && o.scanGap > 0 && !pc) {
    const a = res.after, k = 1 - o.scanGap;
    for (let y = 1; y < a.h; y += 2) for (let x = 0; x < a.w; x++) { const i = y * a.w + x; a.r[i] *= k; a.g[i] *= k; a.b[i] *= k; }
  }
  const rgb = toRgb8(res.after);
  return { image: new ImageData(new Uint8ClampedArray(rgb.data), rgb.width, rgb.height), stages: (res.log as unknown as { stages?: string[] }).stages ?? [] };
}
