// TEXTURE tab: the light box. Your model (FBX, OBJ, glTF) or a test shape, wearing the texture set as you paint it,
// lit like Unity's URP Lit (three.js's standard material is the same metal/roughness model), with a light you can
// move. Paint straight onto the model like Substance Painter: each dab is projected from the camera onto the surface,
// so it crosses UV seams, follows the shape and never paints the side you can't see.
//
// How the projection works: once per stroke the graphics card draws the model "in UV space" (every texel of the
// texture at its place on the sheet) and writes, for each texel, where it appears on screen, whether it is in view
// (a depth test against the camera's own picture of the model) and how square-on it faces the camera. During the
// stroke each dab simply finds the texels under it on screen.
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { Shape3d } from './templates';
import type { Stroke, Brush } from './brush';
import { type SkyKind, type ViewKind, type ToneKind, skyTurn, unitySkyTexture, channelGrey } from './hdr';

export type Lighting = 'pbr' | 'unlit' | 'lambert';
export interface LightMaps { w: number; h: number; tile: boolean; point: boolean; color: Float32Array; normal: Float32Array | null; orm: Float32Array | null; emit: Float32Array | null }
export interface LightHost {
  maps: () => LightMaps;
  /** start a stroke at texture pixel (x, y); null if the layer can't be painted */
  begin: (x: number, y: number) => Stroke | null;
  flush: () => void;
  end: () => void;
  brush: () => Brush;
  status: (m: string, warn?: boolean) => void;
  painting: () => boolean;            // is the brush tool chosen (paint on the model) or just looking?
}

const UV_VS = `
uniform mat4 camPV; uniform mat4 camV; uniform vec3 camPos;
varying vec4 vClip; varying vec3 vN; varying vec3 vW; varying float vZ;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vW = w.xyz; vClip = camPV * w; vZ = -(camV * w).z; vN = normalize(mat3(modelMatrix) * normal);
  gl_Position = vec4(uv * 2.0 - 1.0, 0.0, 1.0);
}`;
const UV_FS = `
uniform sampler2D depthTex; uniform vec2 view; uniform vec3 camPos;
varying vec4 vClip; varying vec3 vN; varying vec3 vW; varying float vZ;
void main() {
  vec2 ndc = vClip.xy / vClip.w;
  vec2 st = ndc * 0.5 + 0.5;
  float face = dot(normalize(vN), normalize(camPos - vW));
  float d = texture2D(depthTex, st).r;
  float vis = (vClip.w > 0.0 && st.x >= 0.0 && st.x <= 1.0 && st.y >= 0.0 && st.y <= 1.0 && vZ <= d * 1.004 + 0.002) ? 1.0 : 0.0;
  gl_FragColor = vec4(st.x * view.x, (1.0 - st.y) * view.y, vis * max(face, 0.0), 1.0);
}`;
const DEPTH_VS = `varying float vZ; void main() { vec4 v = modelViewMatrix * vec4(position, 1.0); vZ = -v.z; gl_Position = projectionMatrix * v; }`;
const DEPTH_FS = `varying float vZ; void main() { gl_FragColor = vec4(vZ, 0.0, 0.0, 1.0); }`;

const BAKE_VS = `
varying vec3 vN; varying vec3 vW;
void main() { vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; vN = normalize(mat3(modelMatrix) * normal); gl_Position = vec4(uv * 2.0 - 1.0, 0.0, 1.0); }`;
const NRM_FS = `varying vec3 vN; varying vec3 vW; void main() { gl_FragColor = vec4(normalize(vN), 1.0); }`;
const POS_FS = `varying vec3 vN; varying vec3 vW; void main() { gl_FragColor = vec4(vW, 1.0); }`;
const AO_FS = `
uniform mat4 shadowPV; uniform mat4 shadowV; uniform sampler2D depthTex; uniform vec3 dir; uniform float bias; uniform float texel;
varying vec3 vN; varying vec3 vW;
void main() {
  vec3 n = normalize(vN); float wt = dot(n, dir);
  if (wt <= 0.0) { gl_FragColor = vec4(0.0); return; }
  vec3 p = vW + n * bias;
  vec4 c = shadowPV * vec4(p, 1.0); vec2 st = c.xy / c.w * 0.5 + 0.5;
  float z = -(shadowV * vec4(p, 1.0)).z, d = texture2D(depthTex, st).r;
  float lit = d <= 0.0 || z <= d + bias * 2.0 + texel * 1.5 / max(wt, 0.08) ? 1.0 : 0.0;
  gl_FragColor = vec4(lit * wt, wt, 0.0, 1.0);
}`;

export class LightBox {
  readonly renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(35, 1, 0.01, 1000);
  private controls: OrbitControls;
  private sun = new THREE.DirectionalLight(0xffffff, 2.2);
  private sunDot: THREE.Mesh;
  private holder = new THREE.Group();
  private meshes: THREE.Mesh[] = [];
  private std = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 1 });
  private basic = new THREE.MeshBasicMaterial({ toneMapped: false });   // unlit: exactly the colours you painted
  private lam = new THREE.MeshLambertMaterial();
  /** Flat view of one map (colour, normal, AO, roughness, metal, emission): no light, no tone mapping, as stored. */
  private flat = new THREE.MeshBasicMaterial({ toneMapped: false });
  private tex: { color?: THREE.DataTexture; normal?: THREE.DataTexture; orm?: THREE.DataTexture; emit?: THREE.DataTexture; view?: THREE.DataTexture } = {};
  lighting: Lighting = 'pbr';
  /** which single map is shown alone ('lit' = the Lighting box decides) */
  view: ViewKind = 'lit';
  sky: SkyKind = 'room'; skyTurnDeg = 0; showSky = false; wire = false;
  private room: THREE.Texture; private skyTex: THREE.Texture | null = null; private unityTex: THREE.Texture | null = null; private customTex: THREE.Texture | null = null; private skyEnv: THREE.Texture | null = null;
  private pm: THREE.PMREMGenerator; private wires: THREE.LineSegments[] = [];
  lightAz = 135; lightEl = 40; lightPower = 1.6; envPower = 0.6;
  private dirtyT = 0; private lastUp = 0; private raf = 0;
  private proj: { w: number; h: number; buf: Float32Array; cell: number; cols: number; start: Int32Array; list: Int32Array } | null = null;
  private stroke: Stroke | null = null;
  private last: { x: number; y: number } | null = null; private carry = 0; private texScale = 1;
  private uvHitOnly = false;

  constructor(readonly canvas: HTMLCanvasElement, private host: LightHost) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.pm = new THREE.PMREMGenerator(this.renderer);
    this.room = this.pm.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environment = this.room;
    this.scene.background = new THREE.Color(0x2a2a2e);
    this.scene.add(this.holder, this.sun, this.sun.target, new THREE.HemisphereLight(0xffffff, 0x404040, 0.15));
    this.sunDot = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 8), new THREE.MeshBasicMaterial({ color: 0xffee88 }));
    this.scene.add(this.sunDot);
    // our pointer handler goes first, so Shift+drag (light) and painting can keep the orbit still
    canvas.addEventListener('pointerdown', (e) => this.down(e), { capture: true });
    canvas.addEventListener('pointermove', (e) => this.move(e));
    const up = () => this.up(); canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up);
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = false;
    this.controls.addEventListener('change', () => { this.proj = null; this.draw(); });
    new ResizeObserver(() => this.resize()).observe(canvas);
    this.setShape('cube');
    this.setMouse();
  }
  /** Left button orbits when you are only looking, paints when the brush is chosen. Right orbits, middle pans. */
  setMouse() {
    const paint = this.host.painting();
    this.controls.mouseButtons = { LEFT: paint ? (-1 as unknown as THREE.MOUSE) : THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.PAN, RIGHT: THREE.MOUSE.ROTATE };
    this.canvas.style.cursor = paint ? 'crosshair' : 'grab';
  }
  private resize() {
    const r = this.canvas.getBoundingClientRect(); if (r.width < 2 || r.height < 2) return;
    this.renderer.setPixelRatio(devicePixelRatio || 1);
    this.renderer.setSize(r.width, r.height, false);
    this.camera.aspect = r.width / r.height; this.camera.updateProjectionMatrix(); this.proj = null; this.draw();
  }

  // ---------- what is shown ----------
  setShape(kind: Shape3d) {
    if (kind === 'model') return;
    let geo: THREE.BufferGeometry;
    switch (kind) {
      case 'sphere': geo = new THREE.SphereGeometry(1, 96, 64); break;
      case 'cylinder': geo = new THREE.CylinderGeometry(0.8, 0.8, 2, 64, 1); remapGroups(geo, [[0, 0.5, 1, 0.5], [0, 0, 0.5, 0.5], [0.5, 0, 0.5, 0.5]]); break;
      case 'plane': geo = new THREE.PlaneGeometry(4, 4); geo.rotateX(-Math.PI / 2); scaleUv(geo, 2); break;
      case 'wall': geo = new THREE.PlaneGeometry(4, 4); scaleUv(geo, 2); break;
      default: geo = new THREE.BoxGeometry(1.6, 1.6, 1.6); remapGroups(geo, [0, 1, 2, 3, 4, 5].map((k) => [(k % 3) / 3, Math.floor(k / 3) / 2, 1 / 3, 1 / 2]));
    }
    this.setObject(new THREE.Mesh(geo), kind === 'plane' || kind === 'wall');
  }
  setModel(root: THREE.Object3D) { this.setObject(root.clone(true), false); }
  private setObject(o: THREE.Object3D, flat: boolean) {
    this.holder.clear(); this.meshes = [];
    this.dropWires();
    o.traverse((m) => { if ((m as THREE.Mesh).isMesh) { const me = m as THREE.Mesh; me.material = this.material(); this.meshes.push(me); } });
    if (this.wire) this.buildWires();
    this.holder.add(o);
    this.makeUvGeos();
    o.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(o), c = box.getCenter(new THREE.Vector3()), size = box.getSize(new THREE.Vector3()).length() || 1;
    o.position.sub(c); o.updateMatrixWorld(true);
    this.size = size;
    this.camera.near = size / 200; this.camera.far = size * 50; this.camera.updateProjectionMatrix();
    const dir = flat && size ? new THREE.Vector3(0.0001, 0.35, 1) : new THREE.Vector3(1, 0.7, 1.4);
    this.camera.position.copy(dir.normalize().multiplyScalar(this.fitDistance())); this.controls.target.set(0, 0, 0); this.controls.update();
    this.placeSun(); this.proj = null; this.draw();
  }
  /** How far back the camera sits so the whole model fits the window, tall or wide (F to frame again). */
  private fitDistance() {
    const v = THREE.MathUtils.degToRad(this.camera.fov / 2), h = Math.atan(Math.tan(v) * (this.camera.aspect || 1));
    return (this.size / 2) / Math.sin(Math.min(v, h)) * 1.1;
  }
  /** Frame the model again from where the camera now looks. */
  frame() {
    const d = this.camera.position.clone().sub(this.controls.target); if (d.lengthSq() < 1e-12) d.set(1, 0.7, 1.4);
    this.controls.target.set(0, 0, 0); this.camera.position.copy(d.normalize().multiplyScalar(this.fitDistance())); this.controls.update(); this.proj = null; this.draw();
  }
  private size = 3;
  private wireMat = new THREE.LineBasicMaterial({ color: 0x00ff11, toneMapped: false });
  /** Copies of each mesh for drawing in UV space: every triangle moved into 0..1 (tiling and slightly-out UVs). */
  private uvGeo = new Map<THREE.Mesh, THREE.BufferGeometry>();
  private makeUvGeos() {
    for (const g of this.uvGeo.values()) g.dispose();
    this.uvGeo.clear();
    for (const m of this.meshes) {
      const src = m.geometry as THREE.BufferGeometry; if (!src.getAttribute('uv')) continue;
      const g = src.index ? src.toNonIndexed() : src.clone(), uv = g.getAttribute('uv') as THREE.BufferAttribute;
      for (let i = 0; i + 2 < uv.count; i += 3) {
        const ou = Math.floor(Math.min(uv.getX(i), uv.getX(i + 1), uv.getX(i + 2)) + 1e-6), ov = Math.floor(Math.min(uv.getY(i), uv.getY(i + 1), uv.getY(i + 2)) + 1e-6);
        if (ou || ov) for (let k = 0; k < 3; k++) uv.setXY(i + k, uv.getX(i + k) - ou, uv.getY(i + k) - ov);
      }
      if (!g.getAttribute('normal')) g.computeVertexNormals();
      this.uvGeo.set(m, g);
    }
  }
  private swapUv(on: boolean) {
    for (const m of this.meshes) { const g = this.uvGeo.get(m); if (!g) continue;
      const u = m.userData as { realGeo?: THREE.BufferGeometry };
      if (on && !u.realGeo) { u.realGeo = m.geometry; m.geometry = g; } else if (!on && u.realGeo) { m.geometry = u.realGeo; u.realGeo = undefined; } }
  }
  private material(): THREE.Material { return this.view !== 'lit' ? this.flat : this.lighting === 'unlit' ? this.basic : this.lighting === 'lambert' ? this.lam : this.std; }
  setLighting(l: Lighting) { this.lighting = l; this.useMaterial(); }
  private useMaterial() { for (const m of this.meshes) m.material = this.material(); this.draw(); }
  /** Show one map alone (or 'lit'). The caller uploads again so the right map reaches the card. */
  setView(v: ViewKind) { this.view = v; this.useMaterial(); }
  /** The sun colour (Unity's default sun is warm white). */
  setSunColor(c: number) { this.sun.color.set(c); this.draw(); }
  /** Tone mapping for the lit views. Unlit and the single-map views are never tone mapped, so they show what is stored. */
  setTone(t: ToneKind) { this.renderer.toneMapping = t === 'neutral' ? THREE.NeutralToneMapping : THREE.NoToneMapping; for (const m of [this.std, this.lam]) m.needsUpdate = true; this.draw(); }
  /** Pick the sky: the old grey room, the Unity-default sky made in code, or your own HDR picture (custom). */
  setSky(kind: SkyKind, custom?: THREE.Texture) {
    if (custom) { this.customTex?.dispose(); this.customTex = custom; }
    if (kind === 'unity') this.unityTex ??= unitySkyTexture();
    const base = kind === 'unity' ? this.unityTex : kind === 'custom' ? this.customTex : null;
    this.sky = base ? kind : 'room'; this.skyTex = base ?? null;
    this.skyEnv?.dispose(); this.skyEnv = null;
    if (base) { this.skyEnv = this.pm.fromEquirectangular(base).texture; this.scene.environment = this.skyEnv; } else this.scene.environment = this.room;
    this.applySky();
  }
  /** Turn the sky round the model, and show or hide it behind the model. */
  setSkyTurn(deg: number, show = this.showSky) {
    this.skyTurnDeg = deg; this.showSky = show; this.applySky();
  }
  private applySky() {
    const r = skyTurn(this.skyTurnDeg), bg = this.sky !== 'room' && this.showSky && this.skyTex ? this.skyTex : null;
    this.scene.environmentRotation.set(0, r, 0); this.scene.backgroundRotation.set(0, r, 0);
    this.scene.background = bg ?? new THREE.Color(0x2a2a2e);
    this.draw();
  }
  /** Draw every edge of the model over the lit surface. */
  setWire(on: boolean) { this.wire = on; if (on) this.buildWires(); else this.dropWires(); this.draw(); }
  /** Wires are built only while they are on: a big model's edge list is not free. */
  private buildWires() { this.dropWires(); for (const me of this.meshes) { const w = new THREE.LineSegments(new THREE.WireframeGeometry(me.geometry), this.wireMat); me.add(w); this.wires.push(w); } }
  private dropWires() { for (const w of this.wires) { w.geometry.dispose(); w.removeFromParent(); } this.wires = []; }
  /** Hide the sun dot and wires while a bake or a paint pass renders the scene; returns the call that puts them back. */
  private hideOverlays() {
    const dot = this.sunDot.visible; this.sunDot.visible = false; for (const w of this.wires) w.visible = false;
    return () => { this.sunDot.visible = dot; for (const w of this.wires) w.visible = this.wire; };
  }
  placeSun() {
    const a = this.lightAz * Math.PI / 180, e = this.lightEl * Math.PI / 180, d = this.size * 2;
    this.sun.position.set(Math.cos(a) * Math.cos(e) * d, Math.sin(e) * d, Math.sin(a) * Math.cos(e) * d);
    this.sun.intensity = this.lightPower; this.sunDot.position.copy(this.sun.position).multiplyScalar(0.55); this.sunDot.scale.setScalar(this.size * 0.02);
    this.std.envMapIntensity = this.envPower;
    this.draw();
  }

  /** The texture changed: send it to the graphics card (at most every 60 ms while you paint). */
  dirty() {
    const now = performance.now(), wait = Math.max(0, 60 - (now - this.lastUp));
    clearTimeout(this.dirtyT); this.dirtyT = window.setTimeout(() => this.upload(), wait);
  }
  upload() {
    this.lastUp = performance.now();
    const M = this.host.maps();
    const make = (key: keyof LightBox['tex'], f: Float32Array | null, srgb: boolean) => {
      if (!f) { this.tex[key]?.dispose(); this.tex[key] = undefined; return undefined; }
      let t = this.tex[key];
      if (!t || t.image.width !== M.w || t.image.height !== M.h) { t?.dispose(); t = new THREE.DataTexture(new Uint8Array(M.w * M.h * 4), M.w, M.h, THREE.RGBAFormat); this.tex[key] = t; }
      const d = t.image.data as Uint8Array, W = M.w * 4;
      for (let y = 0; y < M.h; y++) { const so = y * W, dO = (M.h - 1 - y) * W; for (let i = 0; i < W; i++) d[dO + i] = f[so + i] * 255 + 0.5; } // rows flipped: v runs up
      t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      t.wrapS = t.wrapT = M.tile ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
      t.magFilter = M.point ? THREE.NearestFilter : THREE.LinearFilter; t.minFilter = M.point ? THREE.NearestMipmapNearestFilter : THREE.LinearMipmapLinearFilter;
      t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true;
      return t;
    };
    const vs = this.view;
    const viewSrc = vs === 'color' ? M.color : vs === 'normal' ? M.normal : vs === 'emit' ? M.emit : vs === 'ao' && M.orm ? channelGrey(M.orm, 0) : vs === 'rough' && M.orm ? channelGrey(M.orm, 1) : vs === 'metal' && M.orm ? channelGrey(M.orm, 2) : null;
    const vw = make('view', viewSrc, vs === 'color' || vs === 'emit');
    this.flat.map = vw ?? null; this.flat.alphaTest = 0.5; this.flat.needsUpdate = true;
    for (const m of [this.std, this.basic, this.lam, this.flat]) { m.polygonOffset = true; m.polygonOffsetFactor = 1; m.polygonOffsetUnits = 1; }  // wires sit on the surface without flicker
    const col = make('color', M.color, true), nrm = make('normal', M.normal, false), orm = make('orm', M.orm, false), emi = make('emit', M.emit, true);
    for (const m of [this.std, this.basic, this.lam]) { m.map = col ?? null; m.transparent = false; m.alphaTest = 0.5; m.needsUpdate = true; }
    this.std.normalMap = nrm ?? null; this.std.aoMap = orm ?? null; this.std.roughnessMap = orm ?? null; this.std.metalnessMap = orm ?? null;
    this.std.roughness = 1; this.std.metalness = orm ? 1 : 0; if (!orm) this.std.roughness = 0.7;
    this.std.emissiveMap = emi ?? null; this.std.emissive.set(emi ? 0xffffff : 0x000000);
    this.lam.normalMap = nrm ?? null;
    this.draw();
  }
  draw() { if (!this.raf) this.raf = requestAnimationFrame(() => { this.raf = 0; this.renderer.render(this.scene, this.camera); }); }

  // ---------- pointer: paint, move the light ----------
  private lightDrag: { x: number; y: number; az: number; el: number } | null = null;
  private down(e: PointerEvent) {
    if (e.button !== 0) return;
    if (e.shiftKey) { // move the light
      e.stopImmediatePropagation(); this.canvas.setPointerCapture(e.pointerId);
      this.lightDrag = { x: e.clientX, y: e.clientY, az: this.lightAz, el: this.lightEl }; return;
    }
    if (!this.host.painting()) return;
    e.stopImmediatePropagation(); this.canvas.setPointerCapture(e.pointerId);
    this.waiting = true; this.startAt(e); // a stroke that starts off the model begins where it first reaches it
  }
  private waiting = false;
  private startAt(e: PointerEvent) {
    const hit = this.pick(e); if (!hit) return false;
    this.waiting = false;
    const M = this.host.maps();
    this.stroke = this.host.begin(hit.x * M.w, (1 - hit.y) * M.h); if (!this.stroke) return true;
    this.uvHitOnly = !this.stroke.projects || M.w > 2048 || M.h > 2048;
    if (!this.uvHitOnly) { this.project(M.w, M.h); this.texScale = this.texelsPerPx(hit, M.w, M.h); }
    const p = this.px(e); this.last = p; this.carry = 0;
    this.dabAt(p.x, p.y, e.pointerType === 'pen' ? e.pressure : 1, hit);
    this.host.flush();
    return true;
  }
  private move(e: PointerEvent) {
    if (this.lightDrag) {
      const L = this.lightDrag; this.lightAz = L.az + (e.clientX - L.x) * 0.5; this.lightEl = Math.max(-80, Math.min(89, L.el + (e.clientY - L.y) * 0.4)); this.placeSun(); return;
    }
    if (this.waiting && !this.stroke) { for (const ev of e.getCoalescedEvents?.() ?? [e]) if (this.startAt(ev)) break; return; }
    if (!this.stroke || !this.last) return;
    const evs = e.getCoalescedEvents?.() ?? [e];
    for (const ev of evs) {
      const p = this.px(ev), pr = ev.pointerType === 'pen' ? ev.pressure : 1;
      const b = this.host.brush(), rad = this.radiusPx(b, pr), stepPx = Math.max(0.75, b.spacing * rad * 2);
      let dx = p.x - this.last.x, dy = p.y - this.last.y, len = Math.hypot(dx, dy);
      if (len <= 0) continue; dx /= len; dy /= len;
      let t = stepPx - this.carry;
      while (t <= len) { this.dabAt(this.last.x + dx * t, this.last.y + dy * t, pr); t += stepPx; }
      this.carry = len - (t - stepPx); this.last = p;
    }
    this.host.flush();
  }
  private up() {
    if (this.lightDrag) { this.lightDrag = null; return; }
    this.waiting = false;
    if (this.stroke) { this.stroke = null; this.last = null; this.host.end(); }
  }
  private px(e: { clientX: number; clientY: number }) { const r = this.canvas.getBoundingClientRect(), d = this.canvas.width / r.width; return { x: (e.clientX - r.left) * d, y: (e.clientY - r.top) * d }; }
  private ray = new THREE.Raycaster();
  /** UV under a canvas point (v up), or null. */
  private pick(e: { clientX: number; clientY: number }): THREE.Vector2 | null {
    const r = this.canvas.getBoundingClientRect();
    this.ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), this.camera);
    const h = this.ray.intersectObjects(this.meshes, false)[0];
    if (!h?.uv) return null;
    const u = h.uv.clone(); u.x -= Math.floor(u.x); u.y -= Math.floor(u.y); return u;
  }
  private pickPx(x: number, y: number) { const r = this.canvas.getBoundingClientRect(), d = this.canvas.width / r.width; return this.pick({ clientX: r.left + x / d, clientY: r.top + y / d }); }
  /** Brush radius on screen: the brush's size in texture pixels, as big as those texels look where the stroke began. */
  private radiusPx(b: Brush, p: number) { return Math.max(1, b.size * (1 - b.pSize * (1 - p)) / 2 / this.texScale); }
  private texelsPerPx(hit: THREE.Vector2, w: number, h: number) {
    const P = this.proj; if (!P) return 1;
    const x = Math.min(w - 2, Math.floor(hit.x * w)), y = Math.min(h - 2, Math.floor((1 - hit.y) * h)), i = (y * w + x) * 4;
    const a = P.buf, dx = Math.hypot(a[i + 4] - a[i], a[i + 5] - a[i + 1]), dy = Math.hypot(a[i + w * 4] - a[i], a[i + w * 4 + 1] - a[i + 1]);
    const px = (dx + dy) / 2; return px > 1e-4 && px < 1e4 ? 1 / px : 1;
  }
  private dabAt(x: number, y: number, p: number, hit?: THREE.Vector2 | null) {
    const st = this.stroke!, M = this.host.maps();
    const uv = hit ?? this.pickPx(x, y);
    if (this.uvHitOnly) { if (uv) st.to(uv.x * M.w, (1 - uv.y) * M.h, p); return; }
    const P = this.proj!, b = this.host.brush(), R = this.radiusPx(b, p), cs = Math.cos(-b.angle * Math.PI / 180), sn = Math.sin(-b.angle * Math.PI / 180), round = Math.max(0.05, b.round);
    const c0 = Math.max(0, Math.floor((x - R) / P.cell)), c1 = Math.min(P.cols - 1, Math.floor((x + R) / P.cell));
    const rows = Math.ceil(this.canvas.height / P.cell), r0 = Math.max(0, Math.floor((y - R) / P.cell)), r1 = Math.min(rows - 1, Math.floor((y + R) / P.cell));
    let n = 0;
    for (let cy = r0; cy <= r1; cy++) for (let cx = c0; cx <= c1; cx++) n += P.start[cy * P.cols + cx + 1] - P.start[cy * P.cols + cx];
    if (!n) return;
    const idx = new Int32Array(n), du = new Float32Array(n), dv = new Float32Array(n), face = new Float32Array(n); let k = 0;
    for (let cy = r0; cy <= r1; cy++) for (let cx = c0; cx <= c1; cx++) {
      const s0 = P.start[cy * P.cols + cx], s1 = P.start[cy * P.cols + cx + 1];
      for (let j = s0; j < s1; j++) {
        const i = P.list[j], ox = P.buf[i * 4] - x, oy = P.buf[i * 4 + 1] - y;
        if (ox * ox + oy * oy > R * R * 1.05) continue;
        idx[k] = i; du[k] = (ox * cs - oy * sn) / R; dv[k] = (ox * sn + oy * cs) / R / round; face[k] = Math.min(1, P.buf[i * 4 + 2] * 1.6); k++;
      }
    }
    const cxT = uv ? uv.x * M.w : 0, cyT = uv ? (1 - uv.y) * M.h : 0;
    st.projDab(k, idx, du, dv, face, p, cxT, cyT, R * this.texScale);
  }

  /** Draw the model in UV space: for each texel, where it is on screen and whether the camera sees it. */
  private project(w: number, h: number) {
    if (this.proj && this.proj.w === w && this.proj.h === h) return;
    const R = this.renderer, vw = this.canvas.width, vh = this.canvas.height;
    const depth = new THREE.WebGLRenderTarget(vw, vh, { type: THREE.FloatType, format: THREE.RGBAFormat, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
    const uvT = new THREE.WebGLRenderTarget(w, h, { type: THREE.FloatType, format: THREE.RGBAFormat, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
    const dMat = new THREE.ShaderMaterial({ vertexShader: DEPTH_VS, fragmentShader: DEPTH_FS, side: THREE.DoubleSide });
    this.camera.updateMatrixWorld(); this.camera.updateProjectionMatrix();
    const PV = new THREE.Matrix4().multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse);
    const uMat = new THREE.ShaderMaterial({ vertexShader: UV_VS, fragmentShader: UV_FS, side: THREE.DoubleSide, depthTest: false, depthWrite: false,
      uniforms: { camPV: { value: PV }, camV: { value: this.camera.matrixWorldInverse }, camPos: { value: this.camera.position }, depthTex: { value: depth.texture }, view: { value: new THREE.Vector2(vw, vh) } } });
    const keep = this.meshes.map((m) => m.material), bg = this.scene.background, restore = this.hideOverlays();
    this.scene.background = null;
    for (const m of this.meshes) m.material = dMat;
    R.setRenderTarget(depth); R.setClearColor(0x000000, 0); R.clear(); R.render(this.scene, this.camera);
    for (const m of this.meshes) m.material = uMat;
    this.swapUv(true);
    R.setRenderTarget(uvT); R.setClearColor(0x000000, 0); R.clear(); R.render(this.scene, this.camera); this.swapUv(false);
    const buf = new Float32Array(w * h * 4); R.readRenderTargetPixels(uvT, 0, 0, w, h, buf);
    R.setRenderTarget(null);
    this.meshes.forEach((m, i) => { m.material = keep[i]; }); this.scene.background = bg; restore();
    depth.dispose(); uvT.dispose(); dMat.dispose(); uMat.dispose();
    // the read-back rows run bottom up (v up): turn them so row 0 is the texture's top, like every other map
    const flip = new Float32Array(w * h * 4), W4 = w * 4;
    for (let y = 0; y < h; y++) flip.set(buf.subarray((h - 1 - y) * W4, (h - y) * W4), y * W4);
    // grow every island by two texels, so the seams get paint too
    for (let pass = 0; pass < 2; pass++) {
      const src = flip.slice();
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4; if (src[i + 3] > 0) continue;
        for (const [ox, oy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const X = x + ox, Y = y + oy; if (X < 0 || Y < 0 || X >= w || Y >= h) continue; const j = (Y * w + X) * 4; if (src[j + 3] > 0) { flip[i] = src[j]; flip[i + 1] = src[j + 1]; flip[i + 2] = src[j + 2]; flip[i + 3] = 0.5; break; } }
      }
    }
    // file the visible texels by screen cell (16 px)
    const cell = 16, cols = Math.ceil(vw / cell), rows = Math.ceil(vh / cell), count = new Int32Array(cols * rows + 1);
    const cellOf = (i: number) => { const X = Math.floor(flip[i * 4] / cell), Y = Math.floor(flip[i * 4 + 1] / cell); return X < 0 || Y < 0 || X >= cols || Y >= rows ? -1 : Y * cols + X; };
    for (let i = 0; i < w * h; i++) if (flip[i * 4 + 3] > 0 && flip[i * 4 + 2] > 0) { const c = cellOf(i); if (c >= 0) count[c + 1]++; }
    for (let c = 0; c < cols * rows; c++) count[c + 1] += count[c];
    const list = new Int32Array(count[cols * rows]), fillAt = count.slice();
    for (let i = 0; i < w * h; i++) if (flip[i * 4 + 3] > 0 && flip[i * 4 + 2] > 0) { const c = cellOf(i); if (c >= 0) list[fillAt[c]++] = i; }
    this.proj = { w, h, buf: flip, cell, cols, start: count, list };
  }
  // ---------- bakes for the hand-painted kit (Stage 6) ----------
  /** Can the shown object be baked? (UVs inside 0..1) */
  get bakeable() { return this.meshes.length > 0; }
  /** Render the model in UV space with a shader; returns w*h*4 floats (row 0 = texture top). */
  private uvRender(w: number, h: number, fs: string, uniforms: Record<string, THREE.IUniform>, passes: (draw: () => void) => void, additive = false): Float32Array {
    const R = this.renderer;
    const rt = new THREE.WebGLRenderTarget(w, h, { type: THREE.FloatType, format: THREE.RGBAFormat, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
    const mat = new THREE.ShaderMaterial({ vertexShader: BAKE_VS, fragmentShader: fs, uniforms, side: THREE.DoubleSide, depthTest: false, depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NoBlending, transparent: additive });
    const keep = this.meshes.map((m) => m.material), bg = this.scene.background, restore = this.hideOverlays();
    this.scene.background = null;
    R.setRenderTarget(rt); R.setClearColor(0x000000, 0); R.clear();
    passes(() => { for (const m of this.meshes) m.material = mat; this.swapUv(true); R.setRenderTarget(rt); R.render(this.scene, this.camera); this.swapUv(false); });
    const buf = new Float32Array(w * h * 4); R.readRenderTargetPixels(rt, 0, 0, w, h, buf); R.setRenderTarget(null);
    this.meshes.forEach((m, i) => { m.material = keep[i]; }); this.scene.background = bg; restore();
    rt.dispose(); mat.dispose();
    const out = new Float32Array(w * h * 4), W4 = w * 4;
    for (let y = 0; y < h; y++) out.set(buf.subarray((h - 1 - y) * W4, (h - y) * W4), y * W4);
    return out;
  }
  /** World normal (xyz) and cover (a) per texel. */
  bakeNormals(w: number, h: number) { return this.uvRender(w, h, NRM_FS, {}, (d) => d()); }
  /** World position (xyz) and cover (a) per texel. */
  bakePositions(w: number, h: number) { return this.uvRender(w, h, POS_FS, {}, (d) => d()); }
  /** Ambient occlusion: how much of the sky each texel sees, from `rays` directions (shadow maps from each). */
  bakeAO(w: number, h: number, rays = 96): Float32Array {
    const R = this.renderer, S = 1024;
    const box = new THREE.Box3().setFromObject(this.holder), sph = box.getBoundingSphere(new THREE.Sphere());
    const cam = new THREE.OrthographicCamera(-sph.radius * 1.15, sph.radius * 1.15, sph.radius * 1.15, -sph.radius * 1.15, 0.001, sph.radius * 4);
    const depth = new THREE.WebGLRenderTarget(S, S, { type: THREE.FloatType, format: THREE.RGBAFormat, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
    const dMat = new THREE.ShaderMaterial({ vertexShader: DEPTH_VS, fragmentShader: DEPTH_FS, side: THREE.DoubleSide });
    const uni = { shadowPV: { value: new THREE.Matrix4() }, shadowV: { value: new THREE.Matrix4() }, depthTex: { value: depth.texture }, dir: { value: new THREE.Vector3() }, bias: { value: sph.radius * 0.004 }, texel: { value: sph.radius * 2.3 / S } };
    const keep = this.meshes.map((m) => m.material);
    const out = this.uvRender(w, h, AO_FS, uni, (draw) => {
      const ga = Math.PI * (3 - Math.sqrt(5));
      for (let k = 0; k < rays; k++) {
        const y = 1 - (k + 0.5) / rays * 2, r = Math.sqrt(1 - y * y), a = ga * k, d = new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r);
        cam.position.copy(sph.center).addScaledVector(d, sph.radius * 2); cam.up.set(Math.abs(d.y) > 0.9 ? 1 : 0, Math.abs(d.y) > 0.9 ? 0 : 1, 0); cam.lookAt(sph.center); cam.updateMatrixWorld(); cam.updateProjectionMatrix();
        for (const m of this.meshes) m.material = dMat;
        this.scene.background = null; R.setRenderTarget(depth); R.setClearColor(0x000000, 0); R.clear(); R.render(this.scene, cam);
        uni.shadowPV.value.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); uni.shadowV.value.copy(cam.matrixWorldInverse); uni.dir.value.copy(d);
        draw();
      }
    }, true);
    this.meshes.forEach((m, i) => { m.material = keep[i]; });
    depth.dispose(); dMat.dispose();
    const ao = new Float32Array(w * h * 2);
    for (let i = 0; i < w * h; i++) { const wt = out[i * 4 + 1]; ao[i * 2] = wt > 0 ? out[i * 4] / wt : 1; ao[i * 2 + 1] = wt > 0 ? 1 : 0; }
    this.draw();
    return ao;
  }
  /** The light box's sun direction (towards the light), for baking painted light. */
  sunDir() { return this.sun.position.clone().normalize(); }

  /** A picture of the light box (tests, thumbnails). */
  snapshot() { this.renderer.render(this.scene, this.camera); return this.canvas.toDataURL('image/png'); }
  /** For tests: canvas pixels where a UV point shows (or null). */
  screenOf(u: number, v: number): { x: number; y: number } | null {
    const M = this.host.maps(); this.project(M.w, M.h); const P = this.proj!, x = Math.floor(u * M.w), y = Math.floor((1 - v) * M.h), i = (y * M.w + x) * 4;
    return P.buf[i + 2] > 0 ? { x: P.buf[i], y: P.buf[i + 1] } : null;
  }
}
function scaleUv(g: THREE.BufferGeometry, k: number) { const uv = g.getAttribute('uv'); for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * k, uv.getY(i) * k); uv.needsUpdate = true; }
/** Give each part of a test shape its own area of the sheet (three.js stacks them all on 0..1): [u0, v0, du, dv] per group. */
function remapGroups(g: THREE.BufferGeometry, cells: number[][]) {
  const uv = g.getAttribute('uv'), idx = g.getIndex()!, done = new Set<number>();
  g.groups.forEach((gr, k) => { const c = cells[k]; if (!c) return;
    for (let i = gr.start; i < gr.start + gr.count; i++) { const v = idx.getX(i); if (done.has(v)) continue; done.add(v);
      uv.setXY(v, c[0] + uv.getX(v) * c[2], c[1] + uv.getY(v) * c[3]); } });
  uv.needsUpdate = true;
}
