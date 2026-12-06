// EDIT mode: the clean picture on the graphics card (WebGL 2). Each layer is a texture (a video's current frame, a
// photo, a caption or graphic, a generator) drawn as a fine mesh in its shape (layerfx.ts: the same 16 points as
// PAINT), with its crop, chroma key, exposure trim and level, laid over what is under it. This is the fast picture
// for cutting and playing, and the plain export's picture (TV look off). It is never the TV look: the look and its
// export run the full chain in src/chain/engine.ts (mix.ts), on the graphics card for a one-clip frame (onCardPlan)
// and on the processor otherwise.
import { mapper, shapePts, isWarped, type XfState, type ChromaKey, type Pt } from './layerfx';

export interface Rect { x0: number; y0: number; x1: number; y1: number }
/** How one layer is drawn. Positions are fractions of the frame (0..1 from the top left). */
export interface Draw {
  tex: WebGLTexture;
  /** where the picture sits in the frame before its shape (fitted, moved and zoomed); its shape and crop are
   *  fractions of this rectangle */
  base: Rect;
  shape?: XfState | null;
  alpha: number;          // level x opacity
  chroma?: ChromaKey | null;
  gain?: number;          // exposure trim as a linear gain (1 = none)
  /** the texture already has its alpha multiplied in (canvas uploads) */
  premul?: boolean;
}

const VS = `#version 300 es
in vec2 pos; in vec2 uv; in vec2 q; uniform float flipY;
out vec2 vUv; out vec2 vQ;
void main() { vUv = uv; vQ = q; gl_Position = vec4(pos.x * 2.0 - 1.0, (1.0 - pos.y * 2.0) * flipY, 0.0, 1.0); }`;
const FS = `#version 300 es
precision highp float;
in vec2 vUv; in vec2 vQ; out vec4 o;
uniform sampler2D tex; uniform float alpha; uniform vec4 crop; uniform float gain; uniform float premul;
uniform float ckOn; uniform vec2 ckCbCr; uniform float ckStrength; uniform float ckTol; uniform float ckSoft; uniform float ckSpill; uniform int ckDom;
float cb(vec3 c) { return -0.168736 * c.r - 0.331264 * c.g + 0.5 * c.b; }
float cr(vec3 c) { return 0.5 * c.r - 0.418688 * c.g - 0.081312 * c.b; }
void main() {
  if (vQ.x < crop.x || vQ.x > crop.z || vQ.y < crop.y || vQ.y > crop.w) discard;
  vec4 t = texture(tex, vUv);
  vec3 c = premul > 0.5 && t.a > 0.0 ? t.rgb / t.a : t.rgb;
  float a = t.a;
  if (gain != 1.0) c = pow(pow(max(c, 0.0), vec3(2.4)) * gain, vec3(1.0 / 2.4));
  if (ckOn > 0.5) {
    float d = length(vec2(cb(c), cr(c)) - ckCbCr) / ckStrength;
    a *= clamp((d - ckTol) / max(1e-4, ckSoft), 0.0, 1.0);
    // spill: the key's strongest primary held down to the larger of the other two (layerfx.ts chromaSample)
    if (ckDom == 1) { float l = max(c.r, c.b); if (c.g > l) c.g -= (c.g - l) * ckSpill; }
    else if (ckDom == 2) { float l = max(c.r, c.g); if (c.b > l) c.b -= (c.b - l) * ckSpill; }
    else { float l = max(c.g, c.b); if (c.r > l) c.r -= (c.r - l) * ckSpill; }
  }
  a *= alpha;
  o = vec4(c * a, a);
}`;

const N_MESH = 24;

export class Compositor {
  readonly gl: WebGL2RenderingContext;
  private prog: WebGLProgram;
  private vbuf: WebGLBuffer;
  private ibuf1: WebGLBuffer; private ibufN: WebGLBuffer; private nIdx = 0;
  private u: Record<string, WebGLUniformLocation | null> = {};
  private fbo: WebGLFramebuffer | null = null; private fboTex: WebGLTexture | null = null; private fboSize = [0, 0];
  aspect = 16 / 9;

  constructor(readonly canvas: HTMLCanvasElement | OffscreenCanvas) {
    const gl = canvas.getContext('webgl2', { premultipliedAlpha: true, alpha: false, antialias: false, preserveDrawingBuffer: true }) as WebGL2RenderingContext | null;
    if (!gl) throw new Error('This computer\'s graphics card can\'t draw the preview (WebGL 2 is off).');
    this.gl = gl;
    const sh = (type: number, src: string) => { const o = gl.createShader(type)!; gl.shaderSource(o, src); gl.compileShader(o); if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(o) ?? 'shader'); return o; };
    this.prog = gl.createProgram()!;
    gl.attachShader(this.prog, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(this.prog, sh(gl.FRAGMENT_SHADER, FS));
    gl.linkProgram(this.prog);
    if (!gl.getProgramParameter(this.prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(this.prog) ?? 'link');
    gl.useProgram(this.prog);
    for (const n of ['flipY', 'tex', 'alpha', 'crop', 'gain', 'premul', 'ckOn', 'ckCbCr', 'ckStrength', 'ckTol', 'ckSoft', 'ckSpill', 'ckDom']) this.u[n] = gl.getUniformLocation(this.prog, n);
    gl.uniform1i(this.u.tex, 0);
    this.vbuf = gl.createBuffer()!;
    const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbuf);
    const stride = 24;
    for (const [name, off] of [['pos', 0], ['uv', 8], ['q', 16]] as const) {
      const l = gl.getAttribLocation(this.prog, name); gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, 2, gl.FLOAT, false, stride, off);
    }
    const idx = (n: number) => { const a: number[] = []; for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const p = j * (n + 1) + i, b = p + 1, c = p + n + 1, d = c + 1; a.push(p, b, d, p, d, c); } return new Uint16Array(a); };
    this.ibuf1 = gl.createBuffer()!; gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.ibuf1); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx(1), gl.STATIC_DRAW);
    this.ibufN = gl.createBuffer()!; gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.ibufN); const ni = idx(N_MESH); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, ni, gl.STATIC_DRAW); this.nIdx = ni.length;
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  }

  /** start a picture (black), on the screen or into the readback target */
  begin(w: number, h: number, target: 'screen' | 'fbo' = 'screen') {
    const gl = this.gl;
    if (target === 'fbo') this.bindFbo(w, h); else { gl.bindFramebuffer(gl.FRAMEBUFFER, null); if (this.canvas.width !== w || this.canvas.height !== h) { this.canvas.width = w; this.canvas.height = h; } }
    gl.viewport(0, 0, w, h);
    // into the readback target the picture is drawn upside down, so that it reads back top line first
    gl.uniform1f(this.u.flipY, target === 'fbo' ? -1 : 1);
    gl.clearColor(0, 0, 0, target === 'fbo' ? 0 : 1); gl.clear(gl.COLOR_BUFFER_BIT);
  }
  private bindFbo(w: number, h: number) {
    const gl = this.gl;
    if (!this.fbo || this.fboSize[0] !== w || this.fboSize[1] !== h) {
      if (this.fboTex) gl.deleteTexture(this.fboTex);
      this.fboTex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, this.fboTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      this.fbo ??= gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.fboTex, 0);
      this.fboSize = [w, h];
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
  }
  /** the picture drawn into the readback target, top line first, premultiplied RGBA */
  read(w: number, h: number): Uint8Array {
    const gl = this.gl, d = new Uint8Array(w * h * 4);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, d);
    return d;   // top line first (begin() drew it upside down)
  }

  /** one layer over what is already there */
  draw(d: Draw) {
    const gl = this.gl;
    const warped = !!d.shape && isWarped(d.shape);
    const meshed = !!d.shape;
    const n = meshed ? N_MESH : 1;
    // the shape works on the picture's own rectangle (where it sits before its shape): fractions of it, and its own
    // aspect for turning, so a picture keeps its proportions when rotated (the TV look's frame is its whole picture)
    const b = d.base, bw = b.x1 - b.x0, bh = b.y1 - b.y0;
    const M = d.shape ? mapper(shapePts(d.shape, this.aspect * bw / bh), warped) : null;
    const v = new Float32Array((n + 1) * (n + 1) * 6);
    let k = 0;
    for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) {
      const u = i / n, w = j / n;
      const p: Pt = M ? M(u, w) : { x: u, y: w };
      v[k++] = b.x0 + p.x * bw; v[k++] = b.y0 + p.y * bh; v[k++] = u; v[k++] = w; v[k++] = u; v[k++] = w;
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbuf); gl.bufferData(gl.ARRAY_BUFFER, v, gl.DYNAMIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, meshed ? this.ibufN : this.ibuf1);
    const cr = d.shape?.crop;
    gl.uniform4f(this.u.crop, cr ? cr.l : -1, cr ? cr.t : -1, cr ? 1 - cr.r : 2, cr ? 1 - cr.b : 2);
    gl.uniform1f(this.u.alpha, d.alpha); gl.uniform1f(this.u.gain, d.gain ?? 1); gl.uniform1f(this.u.premul, d.premul ? 1 : 0);
    const ck = d.chroma?.on ? d.chroma : null;
    gl.uniform1f(this.u.ckOn, ck ? 1 : 0);
    if (ck) {
      const [r, g, bb] = ck.rgb, kb = -0.168736 * r - 0.331264 * g + 0.5 * bb, kr = 0.5 * r - 0.418688 * g - 0.081312 * bb;
      gl.uniform2f(this.u.ckCbCr, kb, kr); gl.uniform1f(this.u.ckStrength, Math.hypot(kb, kr) || 1e-6);
      gl.uniform1f(this.u.ckTol, ck.tol); gl.uniform1f(this.u.ckSoft, ck.soft); gl.uniform1f(this.u.ckSpill, ck.spill);
      gl.uniform1i(this.u.ckDom, g >= r && g >= bb ? 1 : bb >= r ? 2 : 0);
    }
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, d.tex);
    gl.drawElements(gl.TRIANGLES, meshed ? this.nIdx : 6, gl.UNSIGNED_SHORT, 0);
  }

  // ---------- textures ----------
  texture(): WebGLTexture {
    const gl = this.gl, t = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  }
  /** a video's current frame, a picture or a canvas into a texture */
  upload(t: WebGLTexture, src: TexImageSource) {
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
  }
  /** straight-alpha RGBA bytes into a texture */
  uploadBytes(t: WebGLTexture, w: number, h: number, d: Uint8Array | Uint8ClampedArray) {
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, d instanceof Uint8ClampedArray ? new Uint8Array(d.buffer, d.byteOffset, d.byteLength) : d);
  }
  drop(t: WebGLTexture) { this.gl.deleteTexture(t); }
}

/** Where a picture of aspect `a` (width / height) sits in a frame of aspect `frame` when fitted whole (letter- or
 *  pillar-boxed), then moved and zoomed by its `place` (zoom 1 = fitted; x, y = fractions of the frame). */
export function fitRect(a: number, frame: number, place?: { zoom: number; x: number; y: number } | null): Rect {
  let w = 1, h = 1;
  if (a > frame) h = frame / a; else w = a / frame;
  const z = place?.zoom ?? 1;
  w *= z; h *= z;
  const cx = 0.5 + (place?.x ?? 0), cy = 0.5 + (place?.y ?? 0);
  return { x0: cx - w / 2, y0: cy - h / 2, x1: cx + w / 2, y1: cy + h / 2 };
}
