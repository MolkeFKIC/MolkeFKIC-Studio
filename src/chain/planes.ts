// TV Chain: a picture as three float planes (R, G, B), row 0 at the top. What each plane holds (scene light,
// gamma-corrected signal, display light) depends on the stage; the stage functions say which.
export interface Planes { w: number; h: number; r: Float32Array; g: Float32Array; b: Float32Array }

export function planes(w: number, h: number): Planes {
  return { w, h, r: new Float32Array(w * h), g: new Float32Array(w * h), b: new Float32Array(w * h) };
}
export function clonePlanes(p: Planes): Planes {
  return { w: p.w, h: p.h, r: p.r.slice(), g: p.g.slice(), b: p.b.slice() };
}
/** An 8-bit picture ready for the screen or a PNG (RGBA, like ImageData). */
export interface Rgb8 { width: number; height: number; data: Uint8ClampedArray }
