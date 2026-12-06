// "Add to edit": how the CAPTION, PAINT and TV CHAIN tabs hand things to the EDIT tab. They call addToEdit(); the
// EDIT tab puts the item in its bin and on the timeline. Kept tiny so the other tabs don't depend on the editor.
import type { MediaKind, PicSettings } from './project';
import type { StoredFile } from './store';
import type { RateMode } from '../chain/media';
import type { LiveCaption } from '../machine/live';

export interface Incoming {
  kind: MediaKind;
  name: string;
  /** captions and paint (and photos in the browser): the same files their export buttons make */
  files?: StoredFile[];
  /** desktop app: a video, photo, sound file or capture folder */
  path?: string;
  pic?: PicSettings;
  /** a caption page itself (CAPTION tab: Page to edit / Anim to edit), so its clip can be any length */
  live?: LiveCaption;
  rate?: RateMode;
  motion?: 'interlaced' | 'progressive';
  audio?: boolean;
  frames?: number;
  repeat?: number;
  loop?: boolean;
  note?: string;
  /** PAINT layers sent together (MolkeFKIC, 3 Dec 2026): one call per layer, bottom first; each goes on its own picture layer */
  stack?: { group: string; index: number; count: number };
  /** a PAINT layer's shape: its 16 points (row by row, stored pixels of the 720 x 576 store), warp, crop (0..1 of its
   *  own picture), opacity 0..1 and whether it shows. files[0] is then the layer's own picture, uncropped, straight alpha. */
  place?: { pts: { x: number; y: number }[]; warped: boolean; crop: { l: number; t: number; r: number; b: number }; opacity: number; visible: boolean };
}

let handler: ((m: Incoming) => Promise<string>) | null = null;
const waiting: { m: Incoming; done: (s: string) => void; fail: (e: unknown) => void }[] = [];

/** Add something to the edit. Resolves with a short message to show ("Added ... to the edit"). */
export function addToEdit(m: Incoming): Promise<string> {
  if (handler) return handler(m);
  return new Promise((done, fail) => waiting.push({ m, done, fail }));
}
export function onIncoming(h: (m: Incoming) => Promise<string>) {
  handler = h;
  for (const w of waiting.splice(0)) h(w.m).then(w.done, w.fail);
}

/** The DVE tab's "Use in EDIT": put an effect (by its library id) on the clip selected in the EDIT tab. A transition
 *  goes on a PICTURE B clip's way in (`at: 'out'` for its way out); a move or effect is a move the clip does.
 *  Resolves with a short message (or why it couldn't: no clip selected, a transition on a clip that isn't on B). */
export interface DveRequest { id: string; at?: 'in' | 'out' }
let dveHandler: ((d: DveRequest) => Promise<string>) | null = null;
export function useDveInEdit(d: DveRequest): Promise<string> {
  return dveHandler ? dveHandler(d) : Promise.resolve('Open the EDIT tab once and select a clip, then try again.');
}
export function onDve(h: (d: DveRequest) => Promise<string>) { dveHandler = h; }
