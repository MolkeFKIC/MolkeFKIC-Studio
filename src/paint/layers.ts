// Layers for the PAINT tab (MolkeFKIC, 3 Dec 2026: "modern comforts"; an app extra, not a machine feature).
// The machine had one frame store. Layers sit above it while you work and are pressed down into that same
// 720 x 576 4:2:2 store (Store.stick) for every export, so the output and its colour limits are unchanged.
//
// Every layer keeps its original pixels (`src`) for life: moving, sizing, rotating, perspective, warp and crop are
// all worked out again from those pixels, so nothing goes soft however often it is changed. Hiding pixels is done
// with the layer's own mask (erase hides, restore brings back); crop is four edges on the layer, nothing below is cut.
import { PW, PH, PA, rgbToYcc, yccToRgb } from './store';
import { canvas } from './cutout';
import * as T from '../ui/transform';
import { corners, mapper, unmap } from '../ui/transform';

export type { Pt } from '../ui/transform';
type Pt = T.Pt;
export type LayerKind = 'image' | 'text' | 'paint';
/** How a layer mixes with what is under it (app extras, screen and flatten alike). */
export type Blend = 'normal' | 'multiply' | 'screen' | 'add';
export const OPS: Record<Blend, GlobalCompositeOperation> = { normal: 'source-over', multiply: 'multiply', screen: 'screen', add: 'lighter' };
export interface TextLook {
  text: string; face: number; height: number; kern: number; space: number;
  fill: string; edge: 'solid' | 'outline' | 'surround' | 'shadow' | 'emboss'; edgeColour: string; edgeSize: number; edgeDir: number;
}
export interface Layer {
  id: number; name: string; kind: LayerKind;
  visible: boolean; opacity: number;                // 0..100
  src: HTMLCanvasElement;                           // the original pixels, never resampled
  mask: HTMLCanvasElement;                          // same size as src; alpha 255 = shown
  crop: { l: number; t: number; r: number; b: number };   // 0..1 of the source, kept edges
  pts: Pt[];                                        // 4 x 4 control points (row by row) in stored pixels
  warped: boolean;                                  // false: the shape is the perspective of the 4 corners
  text?: TextLook;
  locked: boolean;                                  // padlock: can't be moved, shaped or painted
  blend: Blend;
  clip: boolean;                                    // "fill the layer below": only shows where the layer under it is
  named: boolean;                                   // you gave it a name (so it stops naming itself)
  ver: number;                                      // bumped on every change; the drawn copy is kept until it moves on
}

/** Longest side a picture layer keeps (bigger pictures are scaled down once, on the way in). */
export const MAX_SRC = 2048;
let nextId = 1, V = 1;
/** a new version number (never reused, so a drawn copy is never mistaken for a newer one) */
export const nv = () => ++V;

export function makeMask(w: number, h: number) {
  const m = canvas(w, h), g = m.getContext('2d')!; g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); return m;
}

/** A new layer from a picture, fitted into the middle of the frame (80 % at most) at its own shape. */
export function newLayer(kind: LayerKind, src: HTMLCanvasElement, name: string, fill = 0.8): Layer {
  const L: Layer = { id: nextId++, name, kind, visible: true, opacity: 100, src, mask: makeMask(src.width, src.height),
    crop: { l: 0, t: 0, r: 1, b: 1 }, pts: [], warped: false, locked: false, blend: 'normal', clip: false, named: false, ver: nv() };
  fitLayer(L, fill);
  return L;
}
export function fitLayer(L: Layer, fill = 0.8) {
  const iw = L.src.width, ih = L.src.height;
  const s = Math.min(1, fill * PW * PA / iw, fill * PH / ih) || 1;   // never blown up past its own size on the way in
  const w = iw * s / PA, h = ih * s, x0 = (PW - w) / 2, y0 = (PH - h) / 2;
  setCorners(L, [{ x: x0, y: y0 }, { x: x0 + w, y: y0 }, { x: x0 + w, y: y0 + h }, { x: x0, y: y0 + h }]);
}
/** A blank see-through layer the size of the frame (for painting on). */
export function blankLayer(name: string): Layer {
  const L = newLayer('paint', canvas(Math.round(PW * PA), PH), name, 1);
  L.mask = makeMask(L.src.width, L.src.height);
  setCorners(L, [{ x: 0, y: 0 }, { x: PW, y: 0 }, { x: PW, y: PH }, { x: 0, y: PH }]);
  return L;
}
export function cloneLayer(L: Layer): Layer {
  const c = (s: HTMLCanvasElement) => { const n = canvas(s.width, s.height); n.getContext('2d')!.drawImage(s, 0, 0); return n; };
  return { ...L, id: nextId++, name: L.name, src: c(L.src), mask: c(L.mask), crop: { ...L.crop }, pts: L.pts.map((p) => ({ ...p })),
    text: L.text ? { ...L.text } : undefined, ver: nv() };
}
/** What undo keeps: the shape, crop and settings, and the very canvases (a stroke swaps in fresh ones first). */
export function snapLayer(L: Layer): Layer { return { ...L, crop: { ...L.crop }, pts: L.pts.map((p) => ({ ...p })), text: L.text ? { ...L.text } : undefined }; }

// ---------- geometry ----------
// The shape maths is shared with EDIT and CAPTION (src/ui/transform.ts); a layer is a Shape.
export { corners, mapper, unmap, centre } from '../ui/transform';
/** Put the layer on these 4 corners (flat, perspective allowed). */
export function setCorners(L: Layer, c: Pt[]) { T.setCorners(L, c); L.ver = nv(); }
/** How many source pixels one stored line covers at (u, v) (for brush sizes on a layer). */
export function srcPerLine(L: Layer, u: number, v: number) {
  const M = mapper(L), e = 1 / Math.max(L.src.width, L.src.height);
  const a = M(u, v), b = M(u + e, v), c = M(u, v + e);
  const du = Math.hypot((b.x - a.x) * PA, b.y - a.y) / (e * L.src.width), dv = Math.hypot((c.x - a.x) * PA, c.y - a.y) / (e * L.src.height);
  return 1 / Math.max(1e-6, (du + dv) / 2);
}

// ---------- drawing ----------
const work = new Map<number, { ver: number; hq: boolean; c: HTMLCanvasElement; m: HTMLCanvasElement }>();
/** The source with its mask and crop applied (alpha). */
function masked(L: Layer, slot: { m: HTMLCanvasElement }) {
  const w = L.src.width, h = L.src.height;
  if (slot.m.width !== w || slot.m.height !== h) { slot.m.width = w; slot.m.height = h; }
  const g = slot.m.getContext('2d')!;
  g.globalCompositeOperation = 'copy'; g.drawImage(L.src, 0, 0);
  g.globalCompositeOperation = 'destination-in'; g.drawImage(L.mask, 0, 0);
  const { l, t, r, b } = L.crop;
  g.globalCompositeOperation = 'destination-out'; g.fillStyle = '#000';
  if (l > 0) g.fillRect(0, 0, l * w, h);
  if (r < 1) g.fillRect(r * w, 0, w - r * w, h);
  if (t > 0) g.fillRect(0, 0, w, t * h);
  if (b < 1) g.fillRect(0, b * h, w, h - b * h);
  g.globalCompositeOperation = 'source-over';
  return slot.m;
}
// The graphics card draws layers (WebGL 2): the source and its mask are textures, and the shape is a fine mesh
// worked out from the 16 points, drawn in one go. Painting on a layer only sends the patch that changed.
// Without WebGL the slower 2D path below does the same job.
type Tex = { t: WebGLTexture; w: number; h: number; dirty: null | 'all' | { x0: number; y0: number; x1: number; y1: number }; mip: boolean; used: number };
let gl: WebGL2RenderingContext | null | undefined, glc: HTMLCanvasElement, prog: WebGLProgram, vbuf: WebGLBuffer, ibuf: WebGLBuffer;
let uInv: WebGLUniformLocation, uCrop: WebGLUniformLocation, uSrc: WebGLUniformLocation, uMask: WebGLUniformLocation;
const texs = new Map<HTMLCanvasElement, Tex>();
const MESH = 48;                                    // 48 x 48 squares: perspective and warp follow to a hair
let meshIdx = 0, clock = 0, texBytes = 0;
function setupGL(): WebGL2RenderingContext | null {
  if (gl !== undefined) return gl;
  glc = canvas(PW, PH);
  gl = glc.getContext('webgl2', { premultipliedAlpha: true, alpha: true, antialias: false, preserveDrawingBuffer: true });
  if (!gl) return null;
  const sh = (type: number, src: string) => { const o = gl!.createShader(type)!; gl!.shaderSource(o, src); gl!.compileShader(o); return o; };
  prog = gl.createProgram()!;
  gl.attachShader(prog, sh(gl.VERTEX_SHADER, `#version 300 es
in vec2 pos; in vec2 uv; out vec2 v;
void main() { v = uv; gl_Position = vec4(pos.x / ${PW}.0 * 2.0 - 1.0, 1.0 - pos.y / ${PH}.0 * 2.0, 0.0, 1.0); }`));
  gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, `#version 300 es
precision highp float; in vec2 v; out vec4 o; uniform sampler2D src; uniform sampler2D mask; uniform vec4 crop; uniform float inv;
void main() {
  if (v.x < crop.x || v.x > crop.z || v.y < crop.y || v.y > crop.w) discard;
  float m = texture(mask, v).a;
  o = texture(src, v) * mix(m, 1.0 - m, inv);
}`));
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) { gl = null; return null; }
  gl.useProgram(prog);
  uCrop = gl.getUniformLocation(prog, 'crop')!; uInv = gl.getUniformLocation(prog, 'inv')!; uSrc = gl.getUniformLocation(prog, 'src')!; uMask = gl.getUniformLocation(prog, 'mask')!;
  gl.uniform1i(uSrc, 0); gl.uniform1i(uMask, 1);
  vbuf = gl.createBuffer()!; ibuf = gl.createBuffer()!;
  const idx: number[] = [];
  for (let j = 0; j < MESH; j++) for (let i = 0; i < MESH; i++) {
    const a = j * (MESH + 1) + i, b = a + 1, c = a + MESH + 1, d = c + 1; idx.push(a, b, d, a, d, c);
  }
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibuf); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(idx), gl.STATIC_DRAW); meshIdx = idx.length;
  gl.bindBuffer(gl.ARRAY_BUFFER, vbuf);
  const lp = gl.getAttribLocation(prog, 'pos'), lu = gl.getAttribLocation(prog, 'uv');
  gl.enableVertexAttribArray(lp); gl.vertexAttribPointer(lp, 2, gl.FLOAT, false, 16, 0);
  gl.enableVertexAttribArray(lu); gl.vertexAttribPointer(lu, 2, gl.FLOAT, false, 16, 8);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
  return gl;
}
/** Mark part of a layer's source or mask as changed (in its own pixels), so only that patch is sent again. */
export function touch(cv: HTMLCanvasElement, x0 = 0, y0 = 0, x1 = cv.width, y1 = cv.height) {
  const t = texs.get(cv); if (!t) return;
  x0 = Math.max(0, Math.floor(x0)); y0 = Math.max(0, Math.floor(y0)); x1 = Math.min(cv.width, Math.ceil(x1)); y1 = Math.min(cv.height, Math.ceil(y1));
  if (x1 <= x0 || y1 <= y0) return;
  if (t.dirty === 'all') return;
  t.dirty = t.dirty ? { x0: Math.min(t.dirty.x0, x0), y0: Math.min(t.dirty.y0, y0), x1: Math.max(t.dirty.x1, x1), y1: Math.max(t.dirty.y1, y1) } : { x0, y0, x1, y1 };
}
function texOf(g: WebGL2RenderingContext, cv: HTMLCanvasElement, unit: number, quick: boolean) {
  let t = texs.get(cv);
  g.activeTexture(g.TEXTURE0 + unit);
  if (!t) {
    t = { t: g.createTexture()!, w: cv.width, h: cv.height, dirty: 'all', mip: false, used: 0 };
    texs.set(cv, t); texBytes += cv.width * cv.height * 4 * 1.34;
  }
  g.bindTexture(g.TEXTURE_2D, t.t);
  if (t.dirty === 'all') {
    g.texImage2D(g.TEXTURE_2D, 0, g.RGBA, g.RGBA, g.UNSIGNED_BYTE, cv);
    g.texParameteri(g.TEXTURE_2D, g.TEXTURE_WRAP_S, g.CLAMP_TO_EDGE); g.texParameteri(g.TEXTURE_2D, g.TEXTURE_WRAP_T, g.CLAMP_TO_EDGE);
    g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MAG_FILTER, g.LINEAR);
    t.mip = false;
  } else if (t.dirty) {
    const r = t.dirty, d = cv.getContext('2d')!.getImageData(r.x0, r.y0, r.x1 - r.x0, r.y1 - r.y0);
    g.texSubImage2D(g.TEXTURE_2D, 0, r.x0, r.y0, g.RGBA, g.UNSIGNED_BYTE, d);
    t.mip = false;
  }
  t.dirty = null; t.used = ++clock;
  // sharp minifying wants mip levels; while working they are skipped and made once you stop
  if (!t.mip && !quick) { g.generateMipmap(g.TEXTURE_2D); t.mip = true; }
  g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MIN_FILTER, t.mip ? g.LINEAR_MIPMAP_LINEAR : g.LINEAR);
  return t;
}
function evict(g: WebGL2RenderingContext, keep: Set<HTMLCanvasElement>) {
  if (texBytes < 768e6) return;
  for (const [cv, t] of [...texs].sort((a, b) => a[1].used - b[1].used)) {
    if (texBytes < 384e6) break;
    if (keep.has(cv)) continue;
    g.deleteTexture(t.t); texs.delete(cv); texBytes -= t.w * t.h * 4 * 1.34;
  }
}
function drawGL(g: WebGL2RenderingContext, L: Layer, out: HTMLCanvasElement, quick: boolean, inv = 0) {
  evict(g, new Set([L.src, L.mask]));
  texOf(g, L.src, 0, quick); texOf(g, L.mask, 1, quick);
  const M = mapper(L), v = new Float32Array((MESH + 1) * (MESH + 1) * 4);
  let k = 0;
  for (let j = 0; j <= MESH; j++) for (let i = 0; i <= MESH; i++) {
    const u = i / MESH, w = j / MESH, p = M(u, w); v[k++] = p.x; v[k++] = p.y; v[k++] = u; v[k++] = w;
  }
  g.useProgram(prog);
  g.bindBuffer(g.ARRAY_BUFFER, vbuf); g.bufferData(g.ARRAY_BUFFER, v, g.DYNAMIC_DRAW);
  g.bindBuffer(g.ELEMENT_ARRAY_BUFFER, ibuf);
  const c = L.crop; g.uniform4f(uCrop, c.l, c.t, c.r, c.b); g.uniform1f(uInv, inv);
  g.viewport(0, 0, PW, PH); g.disable(g.BLEND);
  g.clearColor(0, 0, 0, 0); g.clear(g.COLOR_BUFFER_BIT);
  g.drawElements(g.TRIANGLES, meshIdx, g.UNSIGNED_SHORT, 0);
  const o = out.getContext('2d')!;
  o.globalCompositeOperation = 'copy'; o.drawImage(glc, 0, 0); o.globalCompositeOperation = 'source-over';
}
/** The layer drawn into the frame (720 x 576 stored pixels, alpha), redrawn only when it has changed.
 *  quick: while you work (skips making the sharp mip levels; they are made the moment you stop). */
export function drawn(L: Layer, quick = false): HTMLCanvasElement {
  let slot = work.get(L.id);
  if (!slot) { slot = { ver: -1, hq: false, c: canvas(PW, PH), m: canvas(1, 1) }; work.set(L.id, slot); }
  if (slot.ver === L.ver && (slot.hq || quick)) return slot.c;
  slot.ver = L.ver; slot.hq = !quick;
  const G = setupGL();
  if (G) { drawGL(G, L, slot.c, quick); return slot.c; }
  return drawn2d(L, slot);
}
function drawn2d(L: Layer, slot: { c: HTMLCanvasElement; m: HTMLCanvasElement }): HTMLCanvasElement {
  const g = slot.c.getContext('2d')!;
  g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, PW, PH);
  g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
  const src = masked(L, slot), w = src.width, h = src.height;
  const c = corners(L);
  const affine = !L.warped && Math.abs(c[0].x + c[2].x - c[1].x - c[3].x) < 1e-3 && Math.abs(c[0].y + c[2].y - c[1].y - c[3].y) < 1e-3;
  if (affine) {        // move / size / turn / skew: one draw
    g.setTransform((c[1].x - c[0].x) / w, (c[1].y - c[0].y) / w, (c[3].x - c[0].x) / h, (c[3].y - c[0].y) / h, c[0].x, c[0].y);
    g.drawImage(src, 0, 0);
    g.setTransform(1, 0, 0, 1, 0, 0);
    return slot.c;
  }
  // perspective and warp: a fine mesh of triangles, each drawn with its own straight-line (affine) map
  const M = mapper(L), N = Math.max(8, Math.min(32, Math.round(Math.max(w, h) / 24)));
  const grid: Pt[] = [];
  for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) grid.push(M(i / N, j / N));
  const tri = (s0: Pt, s1: Pt, s2: Pt, d0: Pt, d1: Pt, d2: Pt) => {
    // grow the clip a hair round its middle so neighbouring triangles meet with no hairline gap
    const mx = (d0.x + d1.x + d2.x) / 3, my = (d0.y + d1.y + d2.y) / 3, grow = (p: Pt) => {
      const dx = p.x - mx, dy = p.y - my, l = Math.hypot(dx, dy) || 1; return { x: p.x + dx / l * 0.6, y: p.y + dy / l * 0.6 };
    };
    const e0 = grow(d0), e1 = grow(d1), e2 = grow(d2);
    g.save(); g.beginPath(); g.moveTo(e0.x, e0.y); g.lineTo(e1.x, e1.y); g.lineTo(e2.x, e2.y); g.closePath(); g.clip();
    const den = (s1.x - s0.x) * (s2.y - s0.y) - (s2.x - s0.x) * (s1.y - s0.y);
    if (Math.abs(den) > 1e-9) {
      const a = ((d1.x - d0.x) * (s2.y - s0.y) - (d2.x - d0.x) * (s1.y - s0.y)) / den;
      const b = ((d1.y - d0.y) * (s2.y - s0.y) - (d2.y - d0.y) * (s1.y - s0.y)) / den;
      const cc = ((d2.x - d0.x) * (s1.x - s0.x) - (d1.x - d0.x) * (s2.x - s0.x)) / den;
      const d = ((d2.y - d0.y) * (s1.x - s0.x) - (d1.y - d0.y) * (s2.x - s0.x)) / den;
      g.setTransform(a, b, cc, d, d0.x - a * s0.x - cc * s0.y, d0.y - b * s0.x - d * s0.y);
      g.drawImage(src, 0, 0);
    }
    g.restore();
  };
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const s = (ii: number, jj: number) => ({ x: ii / N * w, y: jj / N * h }), d = (ii: number, jj: number) => grid[jj * (N + 1) + ii];
    tri(s(i, j), s(i + 1, j), s(i + 1, j + 1), d(i, j), d(i + 1, j), d(i + 1, j + 1));
    tri(s(i, j), s(i + 1, j + 1), s(i, j + 1), d(i, j), d(i + 1, j + 1), d(i, j + 1));
  }
  g.setTransform(1, 0, 0, 1, 0, 0);
  return slot.c;
}
const ghosts = new Map<number, { ver: number; c: HTMLCanvasElement }>();
/** Only the parts of a layer its mask hides ("show hidden", screen only). Null without the graphics card. */
export function ghost(L: Layer): HTMLCanvasElement | null {
  const G = setupGL(); if (!G) return null;
  let g = ghosts.get(L.id);
  if (!g) { g = { ver: -1, c: canvas(PW, PH) }; ghosts.set(L.id, g); }
  if (g.ver !== L.ver) { g.ver = L.ver; drawGL(G, L, g.c, true, 1); }
  return g.c;
}
export function forget(L: Layer) { work.delete(L.id); ghosts.delete(L.id); clips.delete(L.id); }

/** The layer a "fill the layer below" layer shows through: the nearest ordinary layer under it. */
export function clipBase(L: Layer, list: Layer[]): Layer | null {
  if (!L.clip) return null;
  for (let i = list.indexOf(L) - 1; i >= 0; i--) if (!list[i].clip) return list[i];
  return null;
}
const clips = new Map<number, { key: string; c: HTMLCanvasElement }>();
/** How a layer looks in the frame: drawn, and cut to the layer below when it fills that layer. Null = shows nothing. */
export function look(L: Layer, list: Layer[], quick = false): { c: HTMLCanvasElement; key: string } | null {
  if (!L.visible || L.opacity <= 0) return null;
  const B = clipBase(L, list);
  if (!B) return { c: drawn(L, quick), key: `${L.id}.${L.ver}` };
  if (!B.visible) return null;
  const key = `${L.id}.${L.ver}/${B.id}.${B.ver}`;
  let s = clips.get(L.id);
  if (!s) { s = { key: '', c: canvas(PW, PH) }; clips.set(L.id, s); }
  if (s.key !== key && !(quick && s.key === key + 'q')) {
    const g = s.c.getContext('2d')!;
    g.globalCompositeOperation = 'copy'; g.drawImage(drawn(L, quick), 0, 0);
    g.globalCompositeOperation = 'destination-in'; g.drawImage(drawn(B, quick), 0, 0);
    g.globalCompositeOperation = 'source-over';
    s.key = key + (quick ? 'q' : '');
  }
  return { c: s.c, key };
}

/** All visible layers, bottom first, flattened into one 720 x 576 RGBA picture (for sticking into the store).
 *  under: the picture's own RGBA, needed when a layer multiplies, screens or adds onto what is below it.
 *  from, to: only the layers from index `from` up to (not including) `to`, for a picture sitting inside the stack. */
export function flattenRGBA(layers: Layer[], under?: Uint8ClampedArray, from = 0, to = layers.length): Uint8ClampedArray | null {
  const vis = layers.map((L, i) => ({ L, k: i >= from && i < to ? look(L, layers) : null })).filter((v) => v.k) as { L: Layer; k: { c: HTMLCanvasElement } }[];
  if (!vis.length) return null;
  const c = canvas(PW, PH), g = c.getContext('2d')!;
  for (const { L, k } of vis) { g.globalAlpha = L.opacity / 100; g.drawImage(k.c, 0, 0); }
  const cover = g.getImageData(0, 0, PW, PH).data;
  if (!under || vis.every((v) => v.L.blend === 'normal')) return cover;
  // Some layers mix with what is under them: work out the finished colours over the picture, then hand the store the
  // colour that, laid on at each pixel's cover, gives exactly that finish.
  const f = canvas(PW, PH), fg = f.getContext('2d')!;
  fg.putImageData(new ImageData(new Uint8ClampedArray(under), PW, PH), 0, 0);
  for (const { L, k } of vis) { fg.globalAlpha = L.opacity / 100; fg.globalCompositeOperation = OPS[L.blend]; fg.drawImage(k.c, 0, 0); }
  const F = fg.getImageData(0, 0, PW, PH).data, out = new Uint8ClampedArray(PW * PH * 4);
  for (let i = 0; i < out.length; i += 4) {
    const a = cover[i + 3] / 255; if (!a) continue;
    for (let ch = 0; ch < 3; ch++) out[i + ch] = under[i + ch] + (F[i + ch] - under[i + ch]) / a;
    out[i + 3] = cover[i + 3];
  }
  return out;
}

/** One soft round dab on a layer's mask (hide or show) or its pixels (paint), in source pixels. */
export function layerDab(L: Layer, target: 'hide' | 'show' | 'paint', u: number, v: number, radius: number, hardness: number, alpha: number, colour = '#ffffff', clip?: Path2D | null) {
  const cv = target === 'paint' ? L.src : L.mask, g = cv.getContext('2d')!;
  if (clip) { g.save(); g.clip(clip, 'evenodd'); }
  const x = u * cv.width, y = v * cv.height, r = Math.max(0.5, radius);
  const grad = g.createRadialGradient(x, y, 0, x, y, r);
  const col = target === 'paint' ? colour : '#ffffff';
  const rgb = (hex: string, a: number) => { const n = parseInt(hex.slice(1), 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`; };
  const h = Math.max(0, Math.min(0.999, hardness));
  grad.addColorStop(0, rgb(col, alpha)); grad.addColorStop(h, rgb(col, alpha));
  // the same fall-off as the brushes: (1 - t²)² from the hard part out to the rim
  for (let k = 1; k <= 4; k++) { const t = k / 5, f = (1 - t * t) ** 2; grad.addColorStop(h + (1 - h) * t, rgb(col, alpha * f)); }
  grad.addColorStop(1, rgb(col, 0));
  g.globalCompositeOperation = target === 'hide' ? 'destination-out' : 'source-over';
  g.fillStyle = grad; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
  g.globalCompositeOperation = 'source-over';
  if (clip) g.restore();
  touch(cv, x - r - 1, y - r - 1, x + r + 1, y + r + 1);
  L.ver = nv();
}
/** A fresh copy of a canvas (a stroke works on this, so undo still holds the old one). */
export function fresh(cv: HTMLCanvasElement) { const n = canvas(cv.width, cv.height); n.getContext('2d')!.drawImage(cv, 0, 0); return n; }

// ---------- keeping layers (library and project files) ----------
/** A layer as plain data: its settings plus its own pixels and mask as PNG data (nothing resampled). */
export interface Packed extends Omit<Layer, 'src' | 'mask' | 'id' | 'ver'> { src: string; mask: string }
export function pack(L: Layer): Packed {
  const { src, mask, id: _id, ver: _ver, ...rest } = L;
  void _id; void _ver;
  return { ...rest, crop: { ...L.crop }, pts: L.pts.map((p) => ({ ...p })), text: L.text ? { ...L.text } : undefined, src: src.toDataURL('image/png'), mask: mask.toDataURL('image/png') };
}
async function toCanvas(url: string) {
  const im = new Image(); im.src = url; await im.decode();
  const c = canvas(im.naturalWidth, im.naturalHeight); c.getContext('2d')!.drawImage(im, 0, 0); return c;
}
export async function unpack(P: Packed): Promise<Layer> {
  const { src, mask, ...rest } = P;
  return { ...(rest as Omit<Packed, 'src' | 'mask'>), id: nextId++, src: await toCanvas(src), mask: await toCanvas(mask), ver: nv() };
}

// ---------- GRAPHICS on a layer (fill, grad fill, key out), in the layer's own pixels ----------
export type SrcArea = { m: Uint8Array; w: number; x0: number; y0: number; x1: number; y1: number };
/** Every joined pixel of the layer's own picture (4-way) within the tolerance of the touched one (alpha counts). */
export function floodSrc(L: Layer, px: number, py: number, tol: number): SrcArea | null {
  const w = L.src.width, h = L.src.height, sx = Math.floor(px), sy = Math.floor(py);
  if (sx < 0 || sy < 0 || sx >= w || sy >= h) return null;
  const d = L.src.getContext('2d')!.getImageData(0, 0, w, h).data, s0 = (sy * w + sx) * 4;
  const r0 = d[s0], g0 = d[s0 + 1], b0 = d[s0 + 2], a0 = d[s0 + 3];
  const same = (i: number) => { const k = i * 4; return Math.abs(d[k + 3] - a0) <= tol && (a0 < 8 && d[k + 3] < 8 || Math.abs(d[k] - r0) + Math.abs(d[k + 1] - g0) + Math.abs(d[k + 2] - b0) <= tol); };
  const m = new Uint8Array(w * h), q = new Int32Array(w * h);
  let n = 0, x0 = sx, x1 = sx, y0 = sy, y1 = sy;
  m[sy * w + sx] = 1; q[n++] = sy * w + sx;
  while (n) {
    const i = q[--n], x = i % w, y = (i - x) / w;
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    const t = (j: number) => { if (!m[j] && same(j)) { m[j] = 1; q[n++] = j; } };
    if (x > 0) t(i - 1); if (x < w - 1) t(i + 1); if (y > 0) t(i - w); if (y < h - 1) t(i + w);
  }
  return { m, w, x0, y0, x1, y1 };
}
/** Lay colours (or "hide" through the mask) over an area of a layer canvas, inside the selection when there is one. */
export function applyArea(cv: HTMLCanvasElement, A: SrcArea, colour: ((x: number, y: number) => [number, number, number]) | 'hide', clip?: Path2D | null) {
  const pw = A.x1 - A.x0 + 1, ph = A.y1 - A.y0 + 1, patch = new ImageData(pw, ph), o = patch.data;
  for (let y = 0; y < ph; y++) for (let x = 0; x < pw; x++) {
    if (!A.m[(A.y0 + y) * A.w + A.x0 + x]) continue;
    const k = (y * pw + x) * 4;
    if (colour === 'hide') { o[k + 3] = 255; continue; }
    const c = colour(A.x0 + x, A.y0 + y); o[k] = c[0]; o[k + 1] = c[1]; o[k + 2] = c[2]; o[k + 3] = 255;
  }
  const t = canvas(pw, ph); t.getContext('2d')!.putImageData(patch, 0, 0);
  const g = cv.getContext('2d')!;
  g.save(); if (clip) g.clip(clip, 'evenodd');
  g.globalCompositeOperation = colour === 'hide' ? 'destination-out' : 'source-over';
  g.drawImage(t, A.x0, A.y0); g.restore();
}
/** A shape in frame points, drawn on a layer's own picture (stroked or filled), inside the selection when there is one. */
export function drawPath(L: Layer, cv: HTMLCanvasElement, pts: Pt[], colour: string, width: number, fill: boolean, clip?: Path2D | null) {
  const g = cv.getContext('2d')!, P = new Path2D();
  const at = (q: Pt) => { const { u, v } = unmap(L, q); return { x: u * cv.width, y: v * cv.height }; };
  const dense: Pt[] = [];
  pts.forEach((q, i) => { if (i) { const a = pts[i - 1]; for (let k = 1; k <= 6; k++) dense.push({ x: a.x + (q.x - a.x) * k / 6, y: a.y + (q.y - a.y) * k / 6 }); } else dense.push(q); });
  dense.map(at).forEach((q, i) => (i ? P.lineTo(q.x, q.y) : P.moveTo(q.x, q.y)));
  g.save(); if (clip) g.clip(clip, 'evenodd');
  if (fill) { P.closePath(); g.fillStyle = colour; g.fill(P); } else { g.strokeStyle = colour; g.lineWidth = width; g.lineCap = 'round'; g.lineJoin = 'round'; g.stroke(P); }
  g.restore();
}
/** A selection outline (frame points) as a clip path in a layer's own pixels. inv: everything except it. */
export function clipFor(L: Layer, cv: HTMLCanvasElement, poly: Pt[], inv: boolean): Path2D {
  const P = new Path2D();
  if (inv) P.rect(-1, -1, cv.width + 2, cv.height + 2);
  const dense: Pt[] = [];
  poly.forEach((q, i) => {
    const a = poly[(i + poly.length - 1) % poly.length], n = Math.max(1, Math.ceil(Math.hypot(q.x - a.x, q.y - a.y) / 8));
    for (let k = 1; k <= n; k++) dense.push({ x: a.x + (q.x - a.x) * k / n, y: a.y + (q.y - a.y) * k / n });
  });
  dense.forEach((q, i) => { const { u, v } = unmap(L, q), x = u * cv.width, y = v * cv.height; if (i) P.lineTo(x, y); else P.moveTo(x, y); });
  P.closePath();
  return P;
}

// ---------- handing layers to the other tabs ----------
/** The layer's own picture with its mask applied (uncropped, straight alpha), pressed through 4:2:2 at its own size:
 *  brightness per pixel, colour shared by each pair, as the frame store keeps it. */
export function ownPicture(L: Layer): ImageData {
  const w = L.src.width, h = L.src.height, c = canvas(w, h), g = c.getContext('2d')!;
  g.drawImage(L.src, 0, 0); g.globalCompositeOperation = 'destination-in'; g.drawImage(L.mask, 0, 0);
  const im = g.getImageData(0, 0, w, h), d = im.data;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x += 2) {
    const k0 = (y * w + x) * 4, k1 = x + 1 < w ? k0 + 4 : k0;
    const a = rgbToYcc(d[k0], d[k0 + 1], d[k0 + 2]), b = rgbToYcc(d[k1], d[k1 + 1], d[k1 + 2]);
    const wa = d[k0 + 3], wb = d[k1 + 3], ws = wa + wb || 1;
    const cb = (a[1] * wa + b[1] * wb) / ws, cr = (a[2] * wa + b[2] * wb) / ws;
    const r0 = yccToRgb(a[0], cb, cr), r1 = yccToRgb(b[0], cb, cr);
    for (let i = 0; i < 3; i++) { d[k0 + i] = Math.round(r0[i]); if (k1 !== k0) d[k1 + i] = Math.round(r1[i]); }
  }
  return im;
}
/** How the layer looks in the 720 x 576 frame (shape, crop, mask), as straight-alpha RGBA. */
export function inFrame(L: Layer, list: Layer[]): ImageData {
  const k = look(L, list) ?? { c: drawn(L) };
  return k.c.getContext('2d')!.getImageData(0, 0, PW, PH);
}
