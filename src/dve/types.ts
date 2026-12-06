// DVE: the shapes of an effect. One effect = up to two channels (each a flat picture moved in 3D, keyframed) over a
// background, or a vision mixer wipe / mix between A and B. Numbers and their sources: docs/dve-spec.json.
// Picture space is the period machine's: X -4..4, Y -3..3 (8 x 6 units = 4:3), Z positive away from the viewer.

/** Everything a keyframe holds for one channel. Angles in turns (1 = 360°), like the period machine. */
export interface ChannelState {
  x: number; y: number; z: number;          // locate (units)
  size: number;                             // target size, 1 = full
  ax: number; ay: number;                   // source aspect X / Y (negative mirrors, 0 = squeezed flat)
  rx: number; ry: number; rz: number;       // rotate 3D (turns) about the axis below
  axX: number; axY: number; axZ: number;    // axis offset (units, in the picture's own space)
  skew: number;                             // horizontal skew (units of X per unit of Y)
  persp: number;                            // perspective, 1 / viewing distance (0 = none, period default 0.06)
  cropL: number; cropR: number; cropT: number; cropB: number; // crop (units, -4..4 / 3..-3)
  border: number;                           // border width inward from the crop edge (units, 0..3)
  borderR: number; borderG: number; borderB: number; // border colour R'G'B' 0-1
  soft: number;                             // edge softness (units)
  opacity: number;                          // 0..1
  shadow: number; shadowX: number; shadowY: number; shadowSoft: number; // drop shadow opacity and offset (units)
  light: number;                            // light source shading 0..1
  mosaicH: number; mosaicV: number;         // mosaic block (samples / lines, 1 = off)
  posterise: number;                        // levels (0 = off)
  solarise: number;                         // 0 = off, else the fold point 0..1
  negative: number;                         // 0..1 luminance reversal mix
  defocus: number;                          // blur radius (samples)
  mono: number;                             // 0..1 forced monochrome
  warp: number;                             // warp progress 0..1 (meaning depends on the channel's warp shape)
  warpAngle: number;                        // warp direction (turns)
  warpRadius: number;                       // warp radius (units)
  trails: number;                           // trail decay 0..1 (0 = none)
  // added 3 Dec 2026 (stage 3). Every one is an exact no-op at its IDENTITY value, so older effects draw bit for bit the same.
  mirrorH: number; mirrorV: number;         // mirror fold: >= 0.5 = the left (top) half reflected onto the right (bottom)
  tile: number;                             // multi-image: the picture repeated tile x tile times inside its frame (1 = off)
  strobe: number;                           // strobe: the move steps every this many fields (0 or 1 = smooth, off)
  colourise: number;                        // 0..1 colour wash (the picture's brightness in one colour)
  colR: number; colG: number; colB: number; // the wash colour R'G'B' 0-1
  lightAz: number; lightEl: number;         // where the light comes from (turns): 0, 0 = straight from the viewer
}

export type Path = 'smooth' | 'linear' | 'hold';
export interface Keyframe { t: number; path: Path; brk?: boolean; s: Partial<ChannelState> }

export type WarpShape = 'none' | 'pageturn' | 'pageroll' | 'sphere' | 'circle' | 'burst' | 'split' | 'tear' | 'barrel' | 'ripple';
export type Src = 'A' | 'B';
export interface Channel { src: Src; warp: WarpShape; twoSided?: boolean; back?: Src; keys: Keyframe[] }

export interface WipeSettings {
  code: number;             // SMPTE wipe code
  soft: number;             // softness (fraction of picture height)
  border: number;           // border width (fraction of picture height)
  borderRGB: [number, number, number];
  x: number; y: number;     // pattern centre offset (units)
  aspect: number;           // 1 = as drawn
  replicate: number;        // 1 = one pattern
  reverse: boolean;         // run the pattern backwards
  angle: number;            // rotary modifier (turns)
  wave: number;             // modulated edge amplitude (fraction of picture height)
  /** optional: the positioner moved during the wipe (3 Dec 2026). Each key sets the centre, angle and aspect at time t
   *  (0..1); between keys they ease smoothly. No path = the fixed settings above, exactly as before. */
  path?: WipeKey[];
  /** optional (3 Dec 2026, stage 4): a LUMA WIPE. `luma` = one of the built-in modern luma shapes (src/dve/lumas.ts);
   *  `lumaPic` = your own grey picture carried in the effect (8-bit grey, base64). Dark switches first. Either one
   *  replaces the SMPTE pattern; `code` is then ignored. */
  luma?: string;
  lumaPic?: { w: number; h: number; data: string };
}
export interface WipeKey { t: number; x: number; y: number; angle: number; aspect: number }

export type Background = 'A' | 'B' | 'none' | 'black' | 'matte';
export type Kind = 'transition' | 'move' | 'effect';
export interface DvePreset {
  id: string; name: string; category: string; kind: Kind; about?: string;
  fields: number;                     // default length in 50 Hz fields
  bg: Background; matte?: [number, number, number];
  channels: Channel[];
  wipe?: WipeSettings;                // a vision mixer wipe A -> B (no channels)
  mix?: 'dissolve' | 'nam' | 'dip' | 'cut'; // a mixer transition A -> B
  dip?: [number, number, number];     // colour for a dip
  sourceMode?: 'frame' | 'field';     // how the DVE reads its input (period: frame best for graphics)
  /** a MODERN EXTRA (3 Dec 2026): a gl-transitions shader by name, with its settings (missing = its defaults).
   *  Drawn on the graphics card (src/dve/glx.ts); not something a 1985-95 machine did. */
  glx?: { name: string; params?: Record<string, number | number[]> };
}

export const IDENTITY: ChannelState = {
  x: 0, y: 0, z: 0, size: 1, ax: 1, ay: 1, rx: 0, ry: 0, rz: 0, axX: 0, axY: 0, axZ: 0, skew: 0, persp: 0.06,
  cropL: -4, cropR: 4, cropT: 3, cropB: -3, border: 0, borderR: 0.9, borderG: 0.9, borderB: 0.9, soft: 0,
  opacity: 1, shadow: 0, shadowX: 0.15, shadowY: -0.15, shadowSoft: 0.1, light: 0,
  mosaicH: 1, mosaicV: 1, posterise: 0, solarise: 0, negative: 0, defocus: 0, mono: 0,
  warp: 0, warpAngle: 0, warpRadius: 0.6, trails: 0,
  mirrorH: 0, mirrorV: 0, tile: 1, strobe: 0, colourise: 0, colR: 0.9, colG: 0.65, colB: 0.35, lightAz: 0, lightEl: 0,
};
export const STATE_KEYS = Object.keys(IDENTITY) as (keyof ChannelState)[];

export const WIPE_DEFAULT: WipeSettings = {
  code: 1, soft: 0, border: 0, borderRGB: [0.9, 0.9, 0.9], x: 0, y: 0, aspect: 1, replicate: 1, reverse: false, angle: 0, wave: 0,
};
