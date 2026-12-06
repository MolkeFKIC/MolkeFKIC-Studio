// DVE "Modern extras" renderer (3 Dec 2026): draws the modern transitions (gl-transitions, MIT; see
// src/dve/modern/LICENCE-gl-transitions.txt) on the graphics card with WebGL 2, on the same 720 x 576 grid as the
// period engine, so they drop into previews, thumbnails, exports and the EDIT tab like any other effect.
// The 4:3 picture (702 samples from sample 9) is the transition's 0..1 space, as for every DVE effect.
// Colours go in premultiplied by their key and come out straight again, so see-through pictures stay clean.
import { setGlx, type Pic } from './glxhook';
import type { DvePreset } from './types';
import type { KeyPlanes } from '../chain/extras/caption';
import SHADERS from './modern/shaders.json';
import CATALOG from './modern/catalog.json';

const W = 720, H = 576, X0 = 9, PW = 702;
type Param = { type: string; default: number | number[] | boolean | boolean[] };
const PARAMS = new Map<string, Record<string, Param>>((CATALOG.transitions as unknown as { name: string; params: Record<string, Param> }[]).map((t) => [t.name, t.params]));

const VERT = `#version 300 es
in vec2 p; void main() { gl_Position = vec4(p, 0.0, 1.0); }`;
const frag = (glsl: string) => `#version 300 es
precision highp float;
precision highp int;
uniform sampler2D from, to;
uniform float progress, ratio;
out vec4 fkicOut;
#define texture2D texture
vec4 fkicGet(sampler2D s, vec2 uv) { return texture(s, vec2((${X0}.0 + uv.x * ${PW}.0) / ${W}.0, uv.y)); }
vec4 getFromColor(vec2 uv) { return fkicGet(from, uv); }
vec4 getToColor(vec2 uv) { return fkicGet(to, uv); }
${glsl}
void main() { fkicOut = transition(vec2((gl_FragCoord.x - ${X0}.0) / ${PW}.0, gl_FragCoord.y / ${H}.0)); }`;

let gl: WebGL2RenderingContext | null = null;
let floatOut = false, fbo: WebGLFramebuffer | null = null, quad: WebGLBuffer | null = null;
const progs = new Map<string, WebGLProgram | Error>();
const texs: { pic: Pic | null; tex: WebGLTexture }[] = [];

function context(): WebGL2RenderingContext {
  if (gl) return gl;
  const c = new OffscreenCanvas(W, H);
  const g = c.getContext('webgl2', { premultipliedAlpha: false, antialias: false, preserveDrawingBuffer: true }) as WebGL2RenderingContext | null;
  if (!g) throw new Error('This computer\'s graphics card can\'t draw the Modern extras (no WebGL 2)');
  gl = g;
  floatOut = !!g.getExtension('EXT_color_buffer_float');
  const rt = g.createTexture()!;
  g.bindTexture(g.TEXTURE_2D, rt);
  g.texStorage2D(g.TEXTURE_2D, 1, floatOut ? g.RGBA32F : g.RGBA8, W, H);
  fbo = g.createFramebuffer();
  g.bindFramebuffer(g.FRAMEBUFFER, fbo);
  g.framebufferTexture2D(g.FRAMEBUFFER, g.COLOR_ATTACHMENT0, g.TEXTURE_2D, rt, 0);
  quad = g.createBuffer();
  g.bindBuffer(g.ARRAY_BUFFER, quad);
  g.bufferData(g.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), g.STATIC_DRAW);
  for (let i = 0; i < 2; i++) texs.push({ pic: null, tex: g.createTexture()! });
  return g;
}

function program(name: string): WebGLProgram {
  const have = progs.get(name);
  if (have instanceof Error) throw have;
  if (have) return have;
  const g = context();
  const src = (SHADERS as unknown as Record<string, string>)[name];
  try {
    if (!src) throw new Error(`No modern transition called ${name}`);
    const sh = (type: number, s: string) => { const o = g.createShader(type)!; g.shaderSource(o, s); g.compileShader(o); if (!g.getShaderParameter(o, g.COMPILE_STATUS)) throw new Error(`${name}: ${g.getShaderInfoLog(o)}`); return o; };
    const p = g.createProgram()!;
    g.attachShader(p, sh(g.VERTEX_SHADER, VERT)); g.attachShader(p, sh(g.FRAGMENT_SHADER, frag(src)));
    g.bindAttribLocation(p, 0, 'p'); g.linkProgram(p);
    if (!g.getProgramParameter(p, g.LINK_STATUS)) throw new Error(`${name}: ${g.getProgramInfoLog(p)}`);
    progs.set(name, p); return p;
  } catch (e) { progs.set(name, e as Error); throw e; }
}

/** upload a picture (premultiplied, rows turned so the bottom line is first, as GL counts) */
function upload(unit: number, pic: Pic | null) {
  const g = gl!, slot = texs[unit];
  g.activeTexture(g.TEXTURE0 + unit);
  g.bindTexture(g.TEXTURE_2D, slot.tex);
  if (slot.pic === pic && pic) return;
  slot.pic = pic;
  const d = new Float32Array(W * H * 4);
  if (pic) for (let y = 0; y < H; y++) {
    const s = y * W, o = (H - 1 - y) * W * 4;
    for (let x = 0; x < W; x++) {
      const i = s + x, k = o + x * 4, a = pic.a ? pic.a[i] : 1;
      d[k] = pic.r[i] * a; d[k + 1] = pic.g[i] * a; d[k + 2] = pic.b[i] * a; d[k + 3] = a;
    }
  }
  g.texImage2D(g.TEXTURE_2D, 0, g.RGBA16F, W, H, 0, g.RGBA, g.FLOAT, d);
  g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MIN_FILTER, g.LINEAR); g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MAG_FILTER, g.LINEAR);
  g.texParameteri(g.TEXTURE_2D, g.TEXTURE_WRAP_S, g.CLAMP_TO_EDGE); g.texParameteri(g.TEXTURE_2D, g.TEXTURE_WRAP_T, g.CLAMP_TO_EDGE);
}

function setParams(p: WebGLProgram, name: string, chosen: Record<string, unknown> = {}) {
  const g = gl!;
  for (const [k, d] of Object.entries(PARAMS.get(name) ?? {})) {
    const loc = g.getUniformLocation(p, k); if (!loc) continue;
    const v = ([] as unknown[]).concat(chosen[k] ?? d.default ?? 0).map(Number);
    const n = v.length;
    if (/^(int|bool|ivec|bvec)/.test(d.type)) (g as unknown as Record<string, (l: WebGLUniformLocation, v: Int32Array) => void>)[`uniform${n}iv`].call(g, loc, new Int32Array(v));
    else (g as unknown as Record<string, (l: WebGLUniformLocation, v: Float32Array) => void>)[`uniform${n}fv`].call(g, loc, new Float32Array(v));
  }
}

function render(preset: DvePreset, t: number, a: Pic, b: Pic | null): KeyPlanes {
  const g = context(), name = preset.glx!.name, p = program(name);
  g.useProgram(p);
  upload(0, a); upload(1, b);
  g.uniform1i(g.getUniformLocation(p, 'from'), 0); g.uniform1i(g.getUniformLocation(p, 'to'), 1);
  g.uniform1f(g.getUniformLocation(p, 'progress'), t);
  g.uniform1f(g.getUniformLocation(p, 'ratio'), 4 / 3);
  setParams(p, name, preset.glx!.params);
  g.bindFramebuffer(g.FRAMEBUFFER, fbo);
  g.viewport(0, 0, W, H);
  g.disable(g.BLEND);
  g.bindBuffer(g.ARRAY_BUFFER, quad);
  g.enableVertexAttribArray(0);
  g.vertexAttribPointer(0, 2, g.FLOAT, false, 0, 0);
  g.drawArrays(g.TRIANGLES, 0, 3);
  const n = W * H, px = floatOut ? new Float32Array(n * 4) : new Uint8Array(n * 4);
  g.readPixels(0, 0, W, H, g.RGBA, floatOut ? g.FLOAT : g.UNSIGNED_BYTE, px);
  const sc = floatOut ? 1 : 1 / 255;
  const o: KeyPlanes = { w: W, h: H, r: new Float32Array(n), g: new Float32Array(n), b: new Float32Array(n), a: new Float32Array(n) };
  for (let y = 0; y < H; y++) {
    const s = y * W, q = (H - 1 - y) * W * 4;
    for (let x = 0; x < W; x++) {
      const i = s + x, k = q + x * 4;
      const al = Math.min(1, Math.max(0, px[k + 3] * sc));
      o.a[i] = al;
      if (al > 1e-5) { o.r[i] = Math.max(0, px[k] * sc / al); o.g[i] = Math.max(0, px[k + 1] * sc / al); o.b[i] = Math.max(0, px[k + 2] * sc / al); }
    }
  }
  return o;
}

/** Turn the modern renderer on in this browser window or worker (safe to call more than once). */
export function installGlx() {
  if (typeof OffscreenCanvas === 'undefined') return false;
  setGlx(render);
  return true;
}
