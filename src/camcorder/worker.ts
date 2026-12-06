// CAMCORDER tab: the engine runs here, off the main thread. The tab keeps one worker for the preview; exports use a
// pool of them (media.ts). The autos are worked out on the main thread, in frame order, and sent with each frame.
import { SpecTable, Spec } from '../chain/spec';
import { LinearImage } from '../chain/exr';
import { toRgb8, toRgb16 } from '../chain/display';
import { clearPalFilters } from '../chain/pal';
import { clearTapeFilters } from '../chain/tape';
import { CamSettings } from './models';
import { FrameControl } from './autos';
import { renderCam } from './engine';
import type { Trick } from './playback';
import { render } from '../chain/engine';
import type { ChainSettings } from '../chain/settings';

export type ToCamWorker =
  | { type: 'spec'; spec: Spec }
  | { type: 'still'; id: number; img: LinearImage }
  | { type: 'frame'; job: number; frame: number; cam: CamSettings; ctl: FrameControl; a?: LinearImage; b?: LinearImage; stillId?: number;
      /** playback.ts: how a home VCR plays this frame (absent = plain play) */
      trick?: Trick;
      /** the clip-show route: the tape's playback goes into this TV Chain look (studio, transmission, home TV) */
      route?: ChainSettings;
      want: { preview?: boolean; rgb8?: boolean; rgb16?: boolean } };
export type FromCamWorker =
  | { type: 'done'; job: number; frame: number; after?: Uint8ClampedArray; before?: Uint8ClampedArray; rgb16?: Uint16Array; log: Record<string, unknown>; ms: number }
  | { type: 'error'; job: number; message: string };

let spec: SpecTable | null = null;
const stills = new Map<number, LinearImage>();
const post = (m: FromCamWorker, t: Transferable[] = []) => (self as unknown as Worker).postMessage(m, t);

self.onmessage = async (e: MessageEvent<ToCamWorker>) => {
  const m = e.data;
  if (m.type === 'spec') { if (spec) { clearPalFilters(); clearTapeFilters(); } spec = new SpecTable(m.spec); return; }
  if (m.type === 'still') { stills.clear(); stills.set(m.id, m.img); return; }
  try {
    if (!spec) throw new Error('No spec table loaded.');
    const a = m.a ?? (m.stillId !== undefined ? stills.get(m.stillId) : undefined);
    if (!a) throw new Error('No picture loaded.');
    const t0 = performance.now();
    const routed = !!m.route && m.cam.view === 'tv';
    const r = renderCam(a, m.b, m.cam, m.ctl, spec, m.frame, m.trick, routed);
    if (routed && r.played) {
      // a clip show: the VCR feeds the studio like any other source (after the camera stages), then out to the viewer
      const res = await render({ kind: 'signal', name: 'camcorder tape', rgb: r.played }, m.route!, spec, () => {}, { frame: m.frame });
      r.after = res.after;
      (r.log.stages as string[]).splice(-1, 1, `clip show: the tape played into the studio, then the TV Chain look (${res.log.path}: ${res.log.stages.length} stages)`);
      r.log.route = res.log.stages;
    }
    const out: FromCamWorker = { type: 'done', job: m.job, frame: m.frame, log: r.log, ms: performance.now() - t0 };
    const t: Transferable[] = [];
    if (m.want.preview || m.want.rgb8) { out.after = toRgb8(r.after).data; t.push(out.after.buffer); }
    if (m.want.preview) { out.before = toRgb8(r.before).data; t.push(out.before.buffer); }
    if (m.want.rgb16) { out.rgb16 = toRgb16(r.after); t.push(out.rgb16.buffer); }
    post(out, t);
  } catch (err) {
    post({ type: 'error', job: m.job, message: String((err as Error)?.message ?? err) });
  }
};
