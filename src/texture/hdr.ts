// TEXTURE tab: the sky behind the light box. Three skies: the old grey room, a Unity-default sky made in code (no
// photo, no licence), and your own Radiance .hdr file. Also the Unity-style lighting preset and the single-map views.
// Preview only: nothing here touches the TV Chain or the Unity export.
import * as THREE from 'three';
import { RGBELoader } from 'three/examples/jsm/loaders/RGBELoader.js';
import type { MapId } from './set';

export type SkyKind = 'room' | 'unity' | 'custom';
export type ViewKind = 'lit' | 'color' | 'normal' | 'ao' | 'rough' | 'metal' | 'emit';
export type ToneKind = 'none' | 'neutral';

/** Unity's default sky is a plain gradient (blue top, pale horizon, grey ground). These three colours are a stand-in
 *  eyeballed against a default Unity scene, in linear light. They are not measured. */
export const UNITY_SKY = { zenith: [0.17, 0.36, 0.75], horizon: [0.65, 0.75, 0.85], ground: [0.37, 0.35, 0.33] } as const;

/** The Unity-style preset: a new Unity scene's sun (rotation 50, -30, warm white, intensity 1), the default sky as
 *  ambient and reflections, neutral tone mapping. Tone mapping choice is a guess until checked against Unity. */
export const UNITY_PRESET = { sunPitch: 50, sunYaw: -30, sunColor: 0xfff4d6, unityIntensity: 1, envPower: 1, sky: 'unity' as SkyKind, tone: 'neutral' as ToneKind, lighting: 'pbr' as const };

/** three.js light intensity for a Unity intensity. Unity's lit shader does not divide by pi, three does, so 1 becomes pi. */
export const threeIntensity = (unity: number) => unity * Math.PI;

/** The sun's place in this tab's terms (azimuth and height in degrees, as the Light direction and Light height sliders
 *  use them) from Unity's rotation fields. Unity looks down +Z and is left-handed, this scene is right-handed, so Z flips. */
export function unitySun(pitch: number, yaw: number): { az: number; el: number } {
  const p = pitch * Math.PI / 180, y = yaw * Math.PI / 180;
  const x = -Math.sin(y) * Math.cos(p), z = -(-Math.cos(y) * Math.cos(p));
  return { az: Math.atan2(z, x) * 180 / Math.PI, el: pitch };
}

/** Sky turn in radians for a slider in degrees. Wraps into -180..180 so the number never grows. */
export const skyTurn = (deg: number) => (((deg + 180) % 360 + 360) % 360 - 180) * Math.PI / 180;

/** The Unity-default sky as an equirectangular picture, RGBA floats, row 0 = straight up. */
export function unitySkyPixels(w = 128, h = 64): Float32Array {
  const out = new Float32Array(w * h * 4), { zenith: Z, horizon: H, ground: G } = UNITY_SKY;
  for (let y = 0; y < h; y++) {
    const el = (0.5 - (y + 0.5) / h) * Math.PI;                 // +90 degrees at the top row
    const up = Math.sin(el), k = Math.pow(Math.abs(up), 0.6);   // 0 at the horizon, 1 straight up or down
    const c = up >= 0 ? [0, 1, 2].map((i) => H[i] + (Z[i] - H[i]) * k) : [0, 1, 2].map((i) => H[i] + (G[i] - H[i]) * Math.min(1, k * 3));
    for (let x = 0; x < w; x++) { const o = (y * w + x) * 4; out[o] = c[0]; out[o + 1] = c[1]; out[o + 2] = c[2]; out[o + 3] = 1; }
  }
  return out;
}

function equirect(data: Float32Array | Uint16Array, w: number, h: number, type: THREE.TextureDataType): THREE.DataTexture {
  // Both sources have the top row first. A texture's first row is the bottom (v = 0), so the rows are turned here.
  const flip = new (data.constructor as Float32ArrayConstructor)(data.length), row = w * 4;
  for (let y = 0; y < h; y++) flip.set(data.subarray((h - 1 - y) * row, (h - y) * row), y * row);
  const t = new THREE.DataTexture(flip, w, h, THREE.RGBAFormat, type);
  t.mapping = THREE.EquirectangularReflectionMapping; t.colorSpace = THREE.LinearSRGBColorSpace;
  t.magFilter = t.minFilter = THREE.LinearFilter; t.generateMipmaps = false; t.flipY = false; t.needsUpdate = true;
  return t;
}
export const unitySkyTexture = () => equirect(unitySkyPixels(), 128, 64, THREE.FloatType);

/** Read a Radiance .hdr file into floats. Throws a plain message if the file is not one. */
export function decodeHdr(buf: ArrayBuffer): { data: Float32Array; width: number; height: number } {
  let r: { data: Float32Array | Uint16Array; width: number; height: number };
  try { r = new RGBELoader().setDataType(THREE.FloatType).parse(buf) as typeof r; } catch { throw new Error('That is not a Radiance .hdr file.'); }
  if (!(r.data instanceof Float32Array) || r.width < 2 || r.height < 2) throw new Error('That .hdr file is empty or unreadable.');
  return { data: r.data, width: r.width, height: r.height };
}
export async function loadHdrFile(f: File): Promise<THREE.DataTexture> {
  const d = decodeHdr(await f.arrayBuffer());
  return equirect(d.data, d.width, d.height, THREE.FloatType);
}

/** Single-map views: which maps the set must have, and what the Light box shows. */
export const VIEWS: [ViewKind, string, MapId | null][] = [
  ['lit', 'Lit (as the Lighting box says)', null], ['color', 'Colour only, flat', 'color'], ['normal', 'Normal map only', 'normal'],
  ['ao', 'AO only', 'ao'], ['rough', 'Roughness only', 'rough'], ['metal', 'Metal only', 'metal'], ['emit', 'Emission only', 'emit'],
];
/** The views a set can show: Lit and Colour always, the others only when the set has that map (normal also from a height map). */
export const viewsFor = (maps: readonly MapId[]) => VIEWS.filter(([, , m]) => !m || m === 'color' || maps.includes(m) || (m === 'normal' && maps.includes('height')));

/** Grey RGBA from one channel (0 red, 1 green, 2 blue) of an RGBA float map, for the AO, roughness and metal views. */
export function channelGrey(src: Float32Array, ch: 0 | 1 | 2): Float32Array {
  const o = new Float32Array(src.length);
  for (let i = 0; i < src.length; i += 4) { const v = src[i + ch]; o[i] = o[i + 1] = o[i + 2] = v; o[i + 3] = 1; }
  return o;
}
