// How other tabs hand the CAPTION tab a picture (MolkeFKIC, 3 Dec 2026: PAINT layers into CAPTION as separate layers you
// can still edit). The picture becomes a logo layer in the caption on screen: the eight colour keys on the machine's
// grid, see-through where the picture was (src/caption/doc.ts, pictureToLogo). Nothing else in the caption changes.
export interface CaptionPicture {
  name: string;
  /** RGBA covering the whole 4:3 frame (720 x 576 from PAINT, or any size); alpha under 128 is see-through */
  data: Uint8ClampedArray;
  width: number;
  height: number;
}
let handler: ((p: CaptionPicture) => string) | null = null;
/** Called by the CAPTION tab when it starts. */
export function setCaptionInbox(h: (p: CaptionPicture) => string) { handler = h; }
/** Add a picture to the caption on screen as a logo layer. Returns a line to show the user. */
export function addToCaption(p: CaptionPicture): string {
  if (!handler) throw new Error('the CAPTION tab is not ready');
  return handler(p);
}
