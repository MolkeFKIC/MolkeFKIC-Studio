// TEXTURE tab: your model. Loads FBX (what MolkeFKIC exports from Blender), OBJ or glTF, and reads its UVs: the wires drawn
// over the canvas, the islands (for "paint only inside this island" and fill island), and a picture of which pixels
// the model really uses (so export knows what to dilate). The light box shows the same model.
import * as THREE from 'three';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

export interface ModelInfo {
  name: string;
  root: THREE.Object3D;
  meshes: THREE.Mesh[];
  uv: Float32Array;          // 6 per triangle (u0 v0 u1 v1 u2 v2), v up as in Blender
  tri: Int32Array;           // island number per triangle
  islands: number;
  segs: Float32Array;        // UV wire segments (x0 y0 x1 y1), v up
  tris: number; verts: number;
  area3d: number;            // surface area (model units²)
  areaUv: number;            // UV area used (0..1)
}

export async function loadModel(file: File): Promise<ModelInfo> {
  const name = file.name, ext = name.toLowerCase().split('.').pop();
  let root: THREE.Object3D;
  if (ext === 'fbx') root = new FBXLoader().parse(await file.arrayBuffer(), '');
  else if (ext === 'obj') root = new OBJLoader().parse(await file.text());
  else if (ext === 'glb' || ext === 'gltf') {
    const buf = ext === 'glb' ? await file.arrayBuffer() : await file.text();
    root = await new Promise<THREE.Object3D>((res, rej) => new GLTFLoader().parse(buf, '', (g) => res(g.scene), rej));
  } else throw new Error('Pick an FBX, OBJ or glTF (.glb) file.');
  return fromObject(root, name);
}

/** Read the UVs of every mesh under root. */
export function fromObject(root: THREE.Object3D, name: string): ModelInfo {
  root.updateMatrixWorld(true);
  const meshes: THREE.Mesh[] = [];
  root.traverse((o) => { if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh); });
  const uvs: number[] = []; let area3d = 0, verts = 0;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (const m of meshes) {
    const g = m.geometry as THREE.BufferGeometry, uv = g.getAttribute('uv'), pos = g.getAttribute('position');
    if (!uv || !pos) continue;
    verts += pos.count;
    const idx = g.getIndex(), n = idx ? idx.count : pos.count;
    for (let i = 0; i + 2 < n; i += 3) {
      const i0 = idx ? idx.getX(i) : i, i1 = idx ? idx.getX(i + 1) : i + 1, i2 = idx ? idx.getX(i + 2) : i + 2;
      uvs.push(uv.getX(i0), uv.getY(i0), uv.getX(i1), uv.getY(i1), uv.getX(i2), uv.getY(i2));
      a.fromBufferAttribute(pos, i0).applyMatrix4(m.matrixWorld); b.fromBufferAttribute(pos, i1).applyMatrix4(m.matrixWorld); c.fromBufferAttribute(pos, i2).applyMatrix4(m.matrixWorld);
      area3d += b.clone().sub(a).cross(c.clone().sub(a)).length() / 2;
    }
  }
  const uv = new Float32Array(uvs), T = uv.length / 6;
  // islands: triangles that share a UV corner are joined
  const parent = new Int32Array(T).map((_, i) => i);
  const find = (x: number): number => { while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; } return x; };
  const key = (u: number, v: number) => `${Math.round(u * 1e5)},${Math.round(v * 1e5)}`;
  const seen = new Map<string, number>();
  for (let t = 0; t < T; t++) for (let k = 0; k < 3; k++) {
    const kk = key(uv[t * 6 + k * 2], uv[t * 6 + k * 2 + 1]), o = seen.get(kk);
    if (o === undefined) seen.set(kk, t); else { const ra = find(o), rb = find(t); if (ra !== rb) parent[ra] = rb; }
  }
  const tri = new Int32Array(T), ids = new Map<number, number>();
  for (let t = 0; t < T; t++) { const r = find(t); let id = ids.get(r); if (id === undefined) { id = ids.size; ids.set(r, id); } tri[t] = id; }
  // wires: every edge once
  const edges = new Map<string, number[]>(); let areaUv = 0;
  for (let t = 0; t < T; t++) {
    const p = [0, 1, 2].map((k) => [uv[t * 6 + k * 2], uv[t * 6 + k * 2 + 1]]);
    areaUv += Math.abs((p[1][0] - p[0][0]) * (p[2][1] - p[0][1]) - (p[2][0] - p[0][0]) * (p[1][1] - p[0][1])) / 2;
    for (let k = 0; k < 3; k++) { const A = p[k], B = p[(k + 1) % 3], kk = [key(A[0], A[1]), key(B[0], B[1])].sort().join('|'); if (!edges.has(kk)) edges.set(kk, [A[0], A[1], B[0], B[1]]); }
  }
  const segs = new Float32Array(edges.size * 4); let i = 0; for (const e of edges.values()) { segs.set(e, i); i += 4; }
  return { name, root, meshes, uv, tri, islands: ids.size, segs, tris: T, verts, area3d, areaUv };
}

/** Which island covers each pixel of a w x h texture (-1 = none). Pixels a triangle touches count (half a pixel of slack),
 *  so thin triangles are never lost. UVs outside 0..1 are wrapped (repeating textures). */
export function islandMap(m: ModelInfo, w: number, h: number): Int32Array {
  const out = new Int32Array(w * h).fill(-1), uv = m.uv;
  for (let t = 0; t < m.tris; t++) {
    let x0 = uv[t * 6] * w, y0 = (1 - uv[t * 6 + 1]) * h, x1 = uv[t * 6 + 2] * w, y1 = (1 - uv[t * 6 + 3]) * h, x2 = uv[t * 6 + 4] * w, y2 = (1 - uv[t * 6 + 5]) * h;
    // shift a triangle that sits in another tile back into 0..1
    const ox = Math.floor(Math.min(x0, x1, x2) / w) * w, oy = Math.floor(Math.min(y0, y1, y2) / h) * h;
    x0 -= ox; x1 -= ox; x2 -= ox; y0 -= oy; y1 -= oy; y2 -= oy;
    const d = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0); if (Math.abs(d) < 1e-12) continue;
    const s = d > 0 ? 1 : -1, id = m.tri[t];
    const e = (ax: number, ay: number, bx: number, by: number, px: number, py: number) => ((bx - ax) * (py - ay) - (by - ay) * (px - ax)) * s;
    const L = [[x0, y0, x1, y1], [x1, y1, x2, y2], [x2, y2, x0, y0]].map(([ax, ay, bx, by]) => Math.hypot(bx - ax, by - ay));
    const bx0 = Math.max(0, Math.floor(Math.min(x0, x1, x2) - 1)), bx1 = Math.min(w * 2, Math.ceil(Math.max(x0, x1, x2) + 1));
    const by0 = Math.max(0, Math.floor(Math.min(y0, y1, y2) - 1)), by1 = Math.min(h * 2, Math.ceil(Math.max(y0, y1, y2) + 1));
    for (let y = by0; y < by1; y++) for (let x = bx0; x < bx1; x++) {
      const px = x + 0.5, py = y + 0.5;
      if (e(x0, y0, x1, y1, px, py) >= -0.71 * L[0] && e(x1, y1, x2, y2, px, py) >= -0.71 * L[1] && e(x2, y2, x0, y0, px, py) >= -0.71 * L[2]) out[(y % h) * w + (x % w)] = id;
    }
  }
  return out;
}

/** Texel density of the whole model at size w (pixels per model unit, e.g. per metre). */
export const texelDensity = (m: ModelInfo, w: number, h: number) => m.area3d > 0 ? Math.sqrt(m.areaUv * w * h / m.area3d) : 0;

/** The copies the tile preview draws, as offsets from the centre copy. A trim sheet that tiles sideways repeats 5 across and
 *  one high; one that tiles up and down repeats 5 high; everything else repeats 3 by 3. Off draws the centre copy only. */
const ONE = [0], THREE3 = [-1, 0, 1], FIVE = [-2, -1, 0, 1, 2];
const OFFSETS = { off: { ox: ONE, oy: ONE }, both: { ox: THREE3, oy: THREE3 }, x: { ox: FIVE, oy: ONE }, y: { ox: ONE, oy: FIVE } };
export function tileOffsets(tile: 'none' | 'both' | 'x' | 'y', on: boolean): { ox: readonly number[]; oy: readonly number[] } {
  return OFFSETS[!on ? 'off' : tile === 'x' || tile === 'y' ? tile : 'both'];
}
