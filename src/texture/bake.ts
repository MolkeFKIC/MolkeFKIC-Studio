// TEXTURE tab: baking from the loaded model (ticket T8). Ambient occlusion, curvature, thickness, position and world
// normal come from the model; a normal map comes from a second, high-detail model. The work follows R3 (issue #40):
//  - it stays on the graphics card, in three.js, as render passes in UV space;
//  - the sheet is baked in tiles (1024 x 1024 by default), so a 4096 bake never holds a 270 MB float target, and each
//    finished tile goes straight into a 16 or 8 bit Plane;
//  - the ray passes (AO, thickness, high-detail normals) are spread over frames: the work yields to the browser every
//    `frameMs` milliseconds, reports progress, and stops when `signal.cancelled` turns true.
// It reads the model's meshes and never changes them. UVs must sit inside 0..1 (the same limit as the hand-painted kit).
import * as THREE from 'three';
import { Plane, Bits, T, Rect } from './plane';
import { grow, curvature } from './kit';
import type { ModelInfo } from './model';

export type BakeKind = 'ao' | 'curvature' | 'thickness' | 'position' | 'worldNormal' | 'normalMap';
export const BAKE_KINDS: { id: BakeKind; name: string; ch: 2 | 4; help: string }[] = [
  { id: 'ao', ch: 2, name: 'Ambient occlusion', help: 'How much sky each texel sees. White = open, dark = creases and tucked-away parts.' },
  { id: 'curvature', ch: 2, name: 'Curvature', help: 'Grey = flat, lighter = convex edges, darker = cavities.' },
  { id: 'thickness', ch: 2, name: 'Thickness', help: 'How far light would travel inside the model before leaving. White = thick, black = thin.' },
  { id: 'position', ch: 4, name: 'Position', help: 'Where each texel sits in the model, as red, green and blue across the model\'s bounding box (x, y, z).' },
  { id: 'worldNormal', ch: 4, name: 'World normal', help: 'The direction each texel faces in the world, packed as colour (0.5 = zero).' },
  { id: 'normalMap', ch: 4, name: 'Normal map from high model', help: 'Tangent-space normal map (green up, as Unity reads it) from a second, high-detail model that sits in the same place.' },
];

export interface BakeOpts {
  w: number; h: number; bits: Bits;
  tile?: number;          // tile edge in texels (default 1024)
  pad?: number;           // extra texels baked round each tile, so seams, curvature and dilation match across tiles (default 8)
  rays?: number;          // directions for AO and thickness (default 64)
  thickDist?: number;     // thickness cap, as a fraction of the model's size (default 0.5)
  curvStrength?: number;  // like the Kit's edge strength (default 2)
  high?: ModelInfo | null; // the high-detail model, for the normal map
  highViews?: number;     // directions the high model is looked at from (default 48)
  search?: number;        // how far the high surface may sit from the low one, as a fraction of the model's size (default 0.08)
  frameMs?: number;       // work this long, then hand the frame back (default 12)
  signal?: { cancelled: boolean };
  onProgress?: (done: number, total: number, label: string) => void;
  yieldFrame?: () => Promise<void>;
}
/** One finished bake. Scalars are 2 channels (value, cover), the rest 4 (r, g, b, cover): the same shapes the maps use. */
export interface BakedMap { kind: BakeKind; plane: Plane }
export interface BakeResult { maps: BakedMap[]; w: number; h: number; bits: Bits; ms: number; tiles: number; passes: number }

// ---------------------------------------------------------------- pure helpers (checked in tools/texture-bake-test.ts)

/** The tiles of a w x h sheet, row by row. */
export function planTiles(w: number, h: number, tile: number): Rect[] {
  const out: Rect[] = [];
  for (let y = 0; y < h; y += tile) for (let x = 0; x < w; x += tile) out.push({ x, y, w: Math.min(tile, w - x), h: Math.min(tile, h - y) });
  return out;
}
/** Evenly spread directions on a sphere (golden angle spiral). */
export function sphereDirs(n: number): [number, number, number][] {
  const ga = Math.PI * (3 - Math.sqrt(5)), out: [number, number, number][] = [];
  for (let k = 0; k < n; k++) { const y = 1 - (k + 0.5) / n * 2, r = Math.sqrt(1 - y * y), a = ga * k; out.push([Math.cos(a) * r, y, Math.sin(a) * r]); }
  return out;
}
/** Per-vertex tangents (x, y, z, handedness) from positions, normals and UVs: the direction u grows, with the sign that
 *  puts the bitangent along v ("green up"). */
export function tangentsFor(pos: ArrayLike<number>, nrm: ArrayLike<number>, uv: ArrayLike<number>, index: ArrayLike<number> | null): Float32Array {
  const n = pos.length / 3, tan = new Float32Array(n * 3), bit = new Float32Array(n * 3), out = new Float32Array(n * 4);
  const tris = index ? index.length / 3 : n / 3;
  for (let t = 0; t < tris; t++) {
    const i = index ? [index[t * 3], index[t * 3 + 1], index[t * 3 + 2]] : [t * 3, t * 3 + 1, t * 3 + 2];
    const e1 = [0, 1, 2].map((k) => pos[i[1] * 3 + k] - pos[i[0] * 3 + k]), e2 = [0, 1, 2].map((k) => pos[i[2] * 3 + k] - pos[i[0] * 3 + k]);
    const du1 = uv[i[1] * 2] - uv[i[0] * 2], dv1 = uv[i[1] * 2 + 1] - uv[i[0] * 2 + 1], du2 = uv[i[2] * 2] - uv[i[0] * 2], dv2 = uv[i[2] * 2 + 1] - uv[i[0] * 2 + 1];
    const d = du1 * dv2 - du2 * dv1; if (Math.abs(d) < 1e-20) continue;
    const r = 1 / d;
    for (const v of i) for (let k = 0; k < 3; k++) { tan[v * 3 + k] += (e1[k] * dv2 - e2[k] * dv1) * r; bit[v * 3 + k] += (e2[k] * du1 - e1[k] * du2) * r; }
  }
  for (let v = 0; v < n; v++) {
    const nx = nrm[v * 3], ny = nrm[v * 3 + 1], nz = nrm[v * 3 + 2];
    let tx = tan[v * 3], ty = tan[v * 3 + 1], tz = tan[v * 3 + 2];
    const dn = nx * tx + ny * ty + nz * tz; tx -= nx * dn; ty -= ny * dn; tz -= nz * dn;
    let L = Math.hypot(tx, ty, tz);
    if (L < 1e-12) { // no usable UVs: any direction across the normal
      if (Math.abs(nx) < 0.9) { tx = 0; ty = -nz; tz = ny; } else { tx = nz; ty = 0; tz = -nx; } L = Math.hypot(tx, ty, tz) || 1;
    }
    tx /= L; ty /= L; tz /= L;
    const cx = ny * tz - nz * ty, cy = nz * tx - nx * tz, cz = nx * ty - ny * tx;   // N x T
    out[v * 4] = tx; out[v * 4 + 1] = ty; out[v * 4 + 2] = tz; out[v * 4 + 3] = cx * bit[v * 3] + cy * bit[v * 3 + 1] + cz * bit[v * 3 + 2] < 0 ? -1 : 1;
  }
  return out;
}
/** Write a rect of 0..1 floats (rect.w x rect.h x c) into a plane. Tiles of the plane that stay all zero are not made. */
export function writeRect(p: Plane, f: Float32Array, r: Rect) {
  const c = p.c, m = p.max;
  for (let y = 0; y < r.h; y++) {
    const py = r.y + y; if (py < 0 || py >= p.h) continue;
    for (let x = 0; x < r.w; x++) {
      const px = r.x + x; if (px < 0 || px >= p.w) continue;
      const s = (y * r.w + x) * c; let any = false;
      for (let k = 0; k < c; k++) if (f[s + k] > 0.5 / m) { any = true; break; }
      if (!any && !p.tile(px >> 6, py >> 6)) continue;
      const t = p.wtile(px >> 6, py >> 6), o = (((py & (T - 1)) << 6) + (px & (T - 1))) * c;
      for (let k = 0; k < c; k++) t[o + k] = Math.round(Math.min(1, Math.max(0, f[s + k])) * m);
    }
  }
}
/** Turn the summed ray passes into maps. `acc` holds (lit sum, front weight, thickness sum, back weight) per texel. */
export function resolveRays(acc: Float32Array, n: number): { ao: Float32Array; thick: Float32Array } {
  const ao = new Float32Array(n * 2), thick = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) {
    const wf = acc[i * 4 + 1], wb = acc[i * 4 + 3], cover = wf + wb > 0 ? 1 : 0;
    ao[i * 2] = wf > 0 ? acc[i * 4] / wf : 1; ao[i * 2 + 1] = cover;
    thick[i * 2] = wb > 0 ? acc[i * 4 + 2] / wb : 0; thick[i * 2 + 1] = cover;
  }
  return { ao, thick };
}
/** Finish the summed high-detail normals: normalise, pack as colour, and give texels no view reached a flat normal. */
export function resolveNormals(acc: Float32Array, cover: Float32Array, n: number): Float32Array {
  const out = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    if (cover[i * 4 + 3] <= 0) continue;
    let x = 0, y = 0, z = 1; const w = acc[i * 4 + 3];
    if (w > 0) { x = acc[i * 4] / w; y = acc[i * 4 + 1] / w; z = acc[i * 4 + 2] / w; const L = Math.hypot(x, y, z) || 1; x /= L; y /= L; z /= L; }
    out[i * 4] = x * 0.5 + 0.5; out[i * 4 + 1] = y * 0.5 + 0.5; out[i * 4 + 2] = z * 0.5 + 0.5; out[i * 4 + 3] = 1;
  }
  return out;
}

// ---------------------------------------------------------------- shaders

const UV_VS = `
uniform vec4 tileRect; attribute vec4 btan;
varying vec3 vN; varying vec3 vW; varying vec3 vT; varying vec3 vB;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz;
  vN = normalize(mat3(modelMatrix) * normal); vT = normalize(mat3(modelMatrix) * btan.xyz); vB = cross(vN, vT) * btan.w;
  gl_Position = vec4((uv - tileRect.xy) / tileRect.zw * 2.0 - 1.0, 0.0, 1.0);
}`;
const NRM_FS = `varying vec3 vN; varying vec3 vW; varying vec3 vT; varying vec3 vB; void main() { gl_FragColor = vec4(normalize(vN), 1.0); }`;
const POS_FS = `uniform vec3 boxMin; uniform vec3 boxSize; varying vec3 vN; varying vec3 vW; varying vec3 vT; varying vec3 vB; void main() { gl_FragColor = vec4((vW - boxMin) / boxSize, 1.0); }`;
const DEPTH_VS = `varying float vZ; void main() { vec4 v = modelViewMatrix * vec4(position, 1.0); vZ = -v.z; gl_Position = projectionMatrix * v; }`;
const DEPTH_FS = `varying float vZ; void main() { gl_FragColor = vec4(vZ, 0.0, 0.0, 1.0); }`;
// AO from the front-facing side, thickness from the back-facing side, in one pass: (lit * w, w, thick * wb, wb), added up over every direction.
const RAY_FS = `
uniform mat4 shadowPV; uniform mat4 shadowV; uniform sampler2D depthTex; uniform vec3 dir; uniform float bias; uniform float texel; uniform float thickMax;
varying vec3 vN; varying vec3 vW; varying vec3 vT; varying vec3 vB;
void main() {
  vec3 n = normalize(vN); float d0 = dot(n, dir);
  vec3 p = vW + n * bias;
  vec4 c = shadowPV * vec4(p, 1.0); vec2 st = c.xy / c.w * 0.5 + 0.5;
  float z = -(shadowV * vec4(p, 1.0)).z, d = texture2D(depthTex, st).r;
  if (d0 > 0.0) {
    float lit = d <= 0.0 || z <= d + bias * 2.0 + texel * 1.5 / max(d0, 0.08) ? 1.0 : 0.0;
    gl_FragColor = vec4(lit * d0, d0, 0.0, 0.0);
  } else {
    float t = d <= 0.0 ? 0.0 : clamp(z - d, 0.0, thickMax) / thickMax;
    gl_FragColor = vec4(0.0, 0.0, t * -d0, -d0);
  }
}`;
const HIGH_VS = `varying vec3 vN; varying float vZ; void main() { vec4 v = modelViewMatrix * vec4(position, 1.0); vZ = -v.z; vN = normalize(mat3(modelMatrix) * normal); gl_Position = projectionMatrix * v; }`;
const HIGH_FS = `varying vec3 vN; varying float vZ; void main() { vec3 n = normalize(vN); gl_FragColor = vec4(gl_FrontFacing ? n : -n, vZ); }`;
// The low model's texel looks into one view of the high model: if the high surface is near, its normal (in the low
// texel's tangent space) is added, weighted by how squarely the view faces the texel.
const HIGHN_FS = `
uniform mat4 viewPV; uniform mat4 viewV; uniform sampler2D highTex; uniform vec3 dir; uniform float search;
varying vec3 vN; varying vec3 vW; varying vec3 vT; varying vec3 vB;
void main() {
  vec3 n = normalize(vN); float wt = dot(n, dir);
  if (wt < 0.5) { gl_FragColor = vec4(0.0); return; }
  vec4 c = viewPV * vec4(vW, 1.0); vec2 st = c.xy / c.w * 0.5 + 0.5;
  if (st.x < 0.0 || st.x > 1.0 || st.y < 0.0 || st.y > 1.0) { gl_FragColor = vec4(0.0); return; }
  vec4 h = texture2D(highTex, st); float z = -(viewV * vec4(vW, 1.0)).z;
  if (h.w <= 0.0 || abs(z - h.w) > search) { gl_FragColor = vec4(0.0); return; }
  vec3 t = normalize(vT), b = normalize(vB), hn = normalize(h.xyz);
  float k = pow(wt, 8.0);
  gl_FragColor = vec4(vec3(dot(hn, t), dot(hn, b), dot(hn, n)) * k, k);
}`;

// ---------------------------------------------------------------- the baker

const ADD = { blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneFactor };
const nextFrame = () => new Promise<void>((r) => setTimeout(r, 0));

/** A copy of a mesh the baker can draw in its own scene: same geometry data, world matrix baked in, plus tangents. */
function bakeMesh(src: THREE.Mesh, withTangents: boolean): THREE.Mesh | null {
  const g = src.geometry as THREE.BufferGeometry, pos = g.getAttribute('position');
  if (!pos || (src as THREE.SkinnedMesh).isSkinnedMesh) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', pos);
  if (g.getIndex()) geo.setIndex(g.getIndex());
  const nrm = g.getAttribute('normal');
  if (nrm) geo.setAttribute('normal', nrm); else geo.computeVertexNormals();
  const uv = g.getAttribute('uv');
  if (uv) geo.setAttribute('uv', uv); else geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(pos.count * 2), 2));
  if (withTangents) {
    const pa = geo.getAttribute('position'), na = geo.getAttribute('normal'), ua = geo.getAttribute('uv'), ix = geo.getIndex();
    const vec3 = (a: THREE.BufferAttribute | THREE.InterleavedBufferAttribute) => { const o = new Float32Array(a.count * 3); for (let i = 0; i < a.count; i++) { o[i * 3] = a.getX(i); o[i * 3 + 1] = a.getY(i); o[i * 3 + 2] = a.getZ(i); } return o; };
    const uvs = new Float32Array(ua.count * 2); for (let i = 0; i < ua.count; i++) { uvs[i * 2] = ua.getX(i); uvs[i * 2 + 1] = ua.getY(i); }
    geo.setAttribute('btan', new THREE.BufferAttribute(tangentsFor(vec3(pa), vec3(na), uvs, ix ? ix.array : null), 4));
  }
  const m = new THREE.Mesh(geo); m.matrixAutoUpdate = false; src.updateWorldMatrix(true, false); m.matrix.copy(src.matrixWorld); m.matrixWorld.copy(src.matrixWorld);
  m.frustumCulled = false;
  return m;
}

/** Bake the ticked maps. Returns null when `signal.cancelled` stopped it. Throws a plain-English error when the card cannot do it. */
export async function bake(low: ModelInfo, kinds: BakeKind[], o: BakeOpts): Promise<BakeResult | null> {
  const R = new THREE.WebGLRenderer({ canvas: document.createElement('canvas'), antialias: false, alpha: true });
  try { return await bakeOn(R, low, kinds, o); } finally { R.setRenderTarget(null); R.dispose(); R.forceContextLoss(); }   // the card's contexts are few: never leak one
}

async function bakeOn(R: THREE.WebGLRenderer, low: ModelInfo, kinds: BakeKind[], o: BakeOpts): Promise<BakeResult | null> {
  const t0 = performance.now(), { w, h } = o, tileN = o.tile ?? 1024, pad = o.pad ?? 8, rays = Math.max(4, o.rays ?? 64);
  const want = new Set(kinds), wantRays = want.has('ao') || want.has('thickness'), wantNm = want.has('normalMap');
  if (wantNm && !o.high) throw new Error('The normal map needs a high-detail model. Load one first.');
  if (!R.capabilities.isWebGL2 || !R.extensions.get('EXT_color_buffer_float') || !R.extensions.get('EXT_float_blend')) throw new Error('This graphics card cannot bake: it cannot draw and add up float textures.');
  const lowMeshes = low.meshes.map((m) => bakeMesh(m, true)).filter((m): m is THREE.Mesh => !!m);
  const highMeshes = wantNm ? o.high!.meshes.map((m) => bakeMesh(m, false)).filter((m): m is THREE.Mesh => !!m) : [];
  if (!lowMeshes.length) throw new Error('The model has no meshes with UVs to bake.');
  if (wantNm && !highMeshes.length) throw new Error('The high-detail model has no meshes to bake from (skinned meshes are skipped).');
  const sceneOf = (ms: THREE.Mesh[]) => { const s = new THREE.Scene(); for (const m of ms) s.add(m); return s; };
  const box = new THREE.Box3(); for (const m of [...lowMeshes, ...highMeshes]) { m.geometry.computeBoundingBox(); box.union(m.geometry.boundingBox!.clone().applyMatrix4(m.matrixWorld)); }
  const lowBox = new THREE.Box3(); for (const m of lowMeshes) lowBox.union(m.geometry.boundingBox!.clone().applyMatrix4(m.matrixWorld));
  const sph = box.getBoundingSphere(new THREE.Sphere()), size = lowBox.getSize(new THREE.Vector3()), diag = Math.max(size.length(), 1e-6);
  const boxSize = size.clone().max(new THREE.Vector3(1e-6, 1e-6, 1e-6));
  const lowScene = sceneOf(lowMeshes), highScene = sceneOf(highMeshes);

  const PW = tileN + pad * 2, RTN = new THREE.WebGLRenderTarget(PW, PW, { type: THREE.FloatType, format: THREE.RGBAFormat, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false });
  const DS = 1024, depthRT = new THREE.WebGLRenderTarget(DS, DS, { type: THREE.FloatType, format: THREE.RGBAFormat, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
  const cam = new THREE.OrthographicCamera(-sph.radius * 1.15, sph.radius * 1.15, sph.radius * 1.15, -sph.radius * 1.15, 0.001, sph.radius * 4);
  const point = (d: number[]) => { const v = new THREE.Vector3(d[0], d[1], d[2]); cam.position.copy(sph.center).addScaledVector(v, sph.radius * 2); cam.up.set(Math.abs(d[1]) > 0.9 ? 1 : 0, Math.abs(d[1]) > 0.9 ? 0 : 1, 0); cam.lookAt(sph.center); cam.updateMatrixWorld(); cam.updateProjectionMatrix(); return v; };
  const tileRect = { value: new THREE.Vector4() };
  const shader = (fs: string, u: Record<string, THREE.IUniform>, add = false) => new THREE.ShaderMaterial({ vertexShader: UV_VS, fragmentShader: fs, uniforms: { tileRect, ...u }, side: THREE.DoubleSide, depthTest: false, depthWrite: false, ...(add ? { ...ADD, transparent: true } : { blending: THREE.NoBlending }) });
  const depthMat = new THREE.ShaderMaterial({ vertexShader: DEPTH_VS, fragmentShader: DEPTH_FS, side: THREE.DoubleSide });
  const highMat = new THREE.ShaderMaterial({ vertexShader: HIGH_VS, fragmentShader: HIGH_FS, side: THREE.DoubleSide });
  const uni = { shadowPV: { value: new THREE.Matrix4() }, shadowV: { value: new THREE.Matrix4() }, depthTex: { value: depthRT.texture }, dir: { value: new THREE.Vector3() }, bias: { value: sph.radius * 0.004 }, texel: { value: sph.radius * 2.3 / DS }, thickMax: { value: Math.max(1e-6, diag * (o.thickDist ?? 0.5)) } };
  const hUni = { viewPV: { value: new THREE.Matrix4() }, viewV: { value: new THREE.Matrix4() }, highTex: { value: depthRT.texture }, dir: { value: new THREE.Vector3() }, search: { value: diag * (o.search ?? 0.08) } };
  const mats = { nrm: shader(NRM_FS, {}), pos: shader(POS_FS, { boxMin: { value: lowBox.min.clone() }, boxSize: { value: boxSize } }), ray: shader(RAY_FS, uni, true), hn: shader(HIGHN_FS, hUni, true) };

  /** Draw the low model into the padded tile with one material and read it back, row 0 on top. */
  const pass = (mat: THREE.ShaderMaterial, clear = true): void => {
    lowScene.overrideMaterial = mat; R.setRenderTarget(RTN);
    if (clear) { R.setClearColor(0x000000, 0); R.clear(); }
    R.autoClear = false; R.render(lowScene, cam); R.autoClear = true; lowScene.overrideMaterial = null;
  };
  const read = (): Float32Array => {
    const buf = new Float32Array(PW * PW * 4); R.readRenderTargetPixels(RTN, 0, 0, PW, PW, buf);
    const out = new Float32Array(PW * PW * 4), W4 = PW * 4;
    for (let y = 0; y < PW; y++) out.set(buf.subarray((PW - 1 - y) * W4, (PW - y) * W4), y * W4);
    return out;
  };
  const crop = (f: Float32Array, c: number, r: Rect): Float32Array => {   // padded tile -> tile (r.w x r.h x c)
    const out = new Float32Array(r.w * r.h * c);
    for (let y = 0; y < r.h; y++) out.set(f.subarray(((y + pad) * PW + pad) * c, ((y + pad) * PW + pad + r.w) * c), y * r.w * c);
    return out;
  };

  const tiles = planTiles(w, h, tileN), maps = new Map<BakeKind, Plane>();
  const plane = (k: BakeKind) => { let p = maps.get(k); if (!p) { p = new Plane(w, h, BAKE_KINDS.find((b) => b.id === k)!.ch, o.bits); maps.set(k, p); } return p; };
  /** Dilate a padded tile so seams stay painted, cut the padding off and write it into the kind's plane. */
  const emit = (k: BakeKind, f: Float32Array, r: Rect) => { const c = plane(k).c; grow(f, PW, PW, c, 3); writeRect(plane(k), crop(f, c, r), r); };
  const hViews = Math.max(8, o.highViews ?? 48);
  const needNP = want.has('curvature') || want.has('position') || want.has('worldNormal') || wantNm;
  const total = tiles.length * ((wantRays ? rays : 0) + (wantNm ? hViews : 0) + (needNP ? 1 : 0) + 1);
  let done = 0, passes = 0, last = performance.now(); const frameMs = o.frameMs ?? 12, yieldFrame = o.yieldFrame ?? nextFrame;
  const tick = async (label: string): Promise<boolean> => {
    done++; passes++; o.onProgress?.(done, total, label);
    if (performance.now() - last > frameMs) { await yieldFrame(); last = performance.now(); }
    return !!o.signal?.cancelled;
  };
  const dirs = sphereDirs(rays), hDirs = sphereDirs(hViews);
  let cancelled = false;
  try {
    outer: for (const r of tiles) {
      // the padded tile covers PW texels from x - pad across and from y - pad down (rows run down, v runs up)
      tileRect.value.set((r.x - pad) / w, 1 - (r.y - pad + PW) / h, PW / w, PW / h);
      let nrm: Float32Array | null = null, pos: Float32Array | null = null;
      if (needNP) { pass(mats.nrm); nrm = read(); if (await tick('normals')) { cancelled = true; break outer; } }
      if (want.has('position') || want.has('curvature')) { pass(mats.pos); pos = read(); }
      if (want.has('worldNormal') && nrm) { const f = nrm.slice(); for (let i = 0; i < PW * PW; i++) if (f[i * 4 + 3] > 0) { f[i * 4] = f[i * 4] * 0.5 + 0.5; f[i * 4 + 1] = f[i * 4 + 1] * 0.5 + 0.5; f[i * 4 + 2] = f[i * 4 + 2] * 0.5 + 0.5; } emit('worldNormal', f, r); }
      if (want.has('position') && pos) emit('position', pos.slice(), r);
      if (want.has('curvature') && nrm && pos) {
        // curvature wants world positions in model units; the position pass above is boxed to 0..1, so scale it back
        const wp = pos.slice(); for (let i = 0; i < PW * PW; i++) if (wp[i * 4 + 3] > 0) { wp[i * 4] = wp[i * 4] * boxSize.x + lowBox.min.x; wp[i * 4 + 1] = wp[i * 4 + 1] * boxSize.y + lowBox.min.y; wp[i * 4 + 2] = wp[i * 4 + 2] * boxSize.z + lowBox.min.z; }
        const f = curvature(nrm, wp, PW, PW, (o.curvStrength ?? 2) * Math.sqrt(w * h) / 512);
        writeRect(plane('curvature'), crop(f, 2, r), r);
      }
      if (wantRays) {
        R.setRenderTarget(RTN); R.setClearColor(0x000000, 0); R.clear();
        for (let k = 0; k < rays; k++) {
          const d = point(dirs[k]);
          lowScene.overrideMaterial = depthMat; R.setRenderTarget(depthRT); R.setClearColor(0x000000, 0); R.clear(); R.render(lowScene, cam); lowScene.overrideMaterial = null;
          uni.shadowPV.value.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); uni.shadowV.value.copy(cam.matrixWorldInverse); uni.dir.value.copy(d);
          pass(mats.ray, false);
          if (await tick('rays')) { cancelled = true; break outer; }
        }
        const acc = read(), res = resolveRays(acc, PW * PW);
        if (want.has('ao')) emit('ao', res.ao, r);
        if (want.has('thickness')) emit('thickness', res.thick, r);
      }
      if (wantNm && nrm) {
        R.setRenderTarget(RTN); R.setClearColor(0x000000, 0); R.clear();
        for (let k = 0; k < hViews; k++) {
          const d = point(hDirs[k]);
          highScene.overrideMaterial = highMat; R.setRenderTarget(depthRT); R.setClearColor(0x000000, 0); R.clear(); R.render(highScene, cam); highScene.overrideMaterial = null;
          hUni.viewPV.value.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); hUni.viewV.value.copy(cam.matrixWorldInverse); hUni.dir.value.copy(d);
          pass(mats.hn, false);
          if (await tick('normal map')) { cancelled = true; break outer; }
        }
        emit('normalMap', resolveNormals(read(), nrm, PW * PW), r);
      }
      if (await tick('tile')) { cancelled = true; break outer; }
    }
  } finally {
    RTN.dispose(); depthRT.dispose(); depthMat.dispose(); highMat.dispose(); for (const m of Object.values(mats)) m.dispose();
    for (const m of [...lowMeshes, ...highMeshes]) m.geometry.dispose();
  }
  if (cancelled) return null;
  return { w, h, bits: o.bits, maps: kinds.map((kind) => ({ kind, plane: plane(kind) })), ms: performance.now() - t0, tiles: tiles.length, passes };
}
