// TEXTURE tab: the brush library (MolkeFKIC, 3 Dec 2026: "an absolutely colossal collection of brushes and effects...
// I use everything"). Every brush is a recipe for the engine in brush.ts: a tip, a grain, pen pressure, jitter and a
// tool. Pick one, change anything, save it as your own; your own sit in their own folder and survive updates.
import { Brush, BRUSH_DEFAULT, TOOL_NAMES } from './brush';
import { TIP_KINDS, GRAIN_KINDS } from './tips';
import { BLENDS } from './set';
import { tipFromText } from './import';

type B = Partial<Brush> & { name: string };
const make = (cat: string, list: B[]): Brush[] => list.map((b, i) => ({ ...BRUSH_DEFAULT, seed: i + 1, ...b, cat, id: `${cat}/${b.name}`.toLowerCase().replace(/[^a-z0-9/]+/g, '-') }));

export const BRUSHES: Brush[] = [
  ...make('Basic', [
    { name: 'Hard round', tip: 'round', hard: 0.92, size: 20 },
    { name: 'Soft round', tip: 'round', hard: 0, size: 60, flow: 0.4 },
    { name: 'Medium round', tip: 'round', hard: 0.6, size: 32 },
    { name: 'Hard square', tip: 'square', hard: 0.95, size: 20 },
    { name: 'Soft square', tip: 'square', hard: 0.3, size: 40, flow: 0.5 },
    { name: 'Flat ellipse', tip: 'round', hard: 0.8, round: 0.35, follow: true, size: 30 },
    { name: 'Solid fill brush', tip: 'round', hard: 1, size: 80, pSize: 0 },
    { name: 'Size by pressure', tip: 'round', hard: 0.8, size: 40, pSize: 1, pOpacity: 0 },
    { name: 'Opacity by pressure', tip: 'round', hard: 0.8, size: 30, pSize: 0, pOpacity: 1 },
  ]),
  ...make('Pencil and ink', [
    { name: 'Pencil 2H', tip: 'round', hard: 0.7, size: 3, opacity: 0.45, grain: 'paper', grainDepth: 0.7, pOpacity: 0.7 },
    { name: 'Pencil HB', tip: 'round', hard: 0.7, size: 4, opacity: 0.7, grain: 'paper', grainDepth: 0.6, pOpacity: 0.6 },
    { name: 'Pencil 2B', tip: 'round', hard: 0.6, size: 6, opacity: 0.85, grain: 'paper', grainDepth: 0.55, pOpacity: 0.5 },
    { name: 'Pencil 6B', tip: 'chalk', hard: 0.5, size: 10, grain: 'rough', grainDepth: 0.6, pOpacity: 0.5 },
    { name: 'Technical pen', tip: 'round', hard: 1, size: 3, pSize: 0 },
    { name: 'Ballpoint', tip: 'round', hard: 0.9, size: 2.5, opacity: 0.85, grain: 'noise', grainDepth: 0.25 },
    { name: 'Fine liner', tip: 'round', hard: 1, size: 4, pSize: 0.3 },
    { name: 'Felt tip', tip: 'round', hard: 0.85, size: 10, opacity: 0.8, flow: 0.7, blend: 'multiply' },
    { name: 'Marker', tip: 'square', hard: 0.7, round: 0.5, angle: 30, size: 18, opacity: 0.6, blend: 'multiply' },
    { name: 'Brush pen', tip: 'round', hard: 0.9, size: 16, pSize: 1, spacing: 0.04 },
    { name: 'Ink nib', tip: 'round', hard: 0.95, round: 0.3, angle: 45, size: 12, pSize: 1 },
    { name: 'Dry ink', tip: 'bristle', hard: 0.7, size: 22, follow: true, grain: 'rough', grainDepth: 0.4 },
  ]),
  ...make('Paint', [
    { name: 'Oil round', tip: 'bristle', size: 30, follow: true, spacing: 0.05, wet: 0.25, tool: 'wet' },
    { name: 'Oil flat', tip: 'rake', size: 36, follow: true, round: 0.6, spacing: 0.04, tool: 'wet', wet: 0.3 },
    { name: 'Gouache', tip: 'round', hard: 0.75, size: 28, grain: 'paper', grainDepth: 0.2 },
    { name: 'Acrylic', tip: 'bristle', size: 26, follow: true, spacing: 0.05, grain: 'canvas', grainDepth: 0.25 },
    { name: 'Watercolour wash', tip: 'cloud', hard: 0, size: 90, flow: 0.18, opacity: 0.7, grain: 'paper', grainDepth: 0.35, tool: 'wet', wet: 0.6, blend: 'multiply' },
    { name: 'Watercolour edge', tip: 'ring', hard: 0.3, size: 60, flow: 0.25, opacity: 0.6, blend: 'multiply' },
    { name: 'Dry brush', tip: 'bristle', size: 34, follow: true, grain: 'rough', grainDepth: 0.75, spacing: 0.06 },
    { name: 'Impasto', tip: 'rake', size: 30, follow: true, tool: 'wet', wet: 0.45, into: ['color', 'height'], mat: { height: [0.62] } },
    { name: 'Palette knife', tip: 'square', hard: 0.9, round: 0.25, follow: true, size: 40, tool: 'wet', wet: 0.7 },
    { name: 'Fan brush', tip: 'rake', size: 50, follow: true, angle: 90, opacity: 0.6, spacing: 0.08 },
    { name: 'Filbert', tip: 'round', hard: 0.55, round: 0.6, follow: true, size: 30, tool: 'wet', wet: 0.2 },
    { name: 'Rigger', tip: 'round', hard: 0.9, size: 5, pSize: 1, spacing: 0.03 },
    { name: 'Sable', tip: 'round', hard: 0.65, size: 14, pSize: 1, pOpacity: 0.4 },
    { name: 'Scumble', tip: 'grunge', size: 60, jAngle: 1, opacity: 0.5, flow: 0.5 },
    { name: 'Glaze', tip: 'round', hard: 0.2, size: 70, flow: 0.2, opacity: 0.5, blend: 'multiply' },
    { name: 'Blender (wet)', tip: 'round', hard: 0.3, size: 40, tool: 'wet', wet: 0.95, flow: 0.5 },
  ]),
  ...make('Chalk and charcoal', [
    { name: 'Chalk', tip: 'chalk', size: 22, grain: 'paper', grainDepth: 0.6, jAngle: 1 },
    { name: 'Soft pastel', tip: 'chalk', hard: 0.3, size: 40, grain: 'paper', grainDepth: 0.7, flow: 0.6 },
    { name: 'Oil pastel', tip: 'chalk', hard: 0.7, size: 26, grain: 'canvas', grainDepth: 0.4 },
    { name: 'Charcoal stick', tip: 'charcoal', size: 30, follow: true, grain: 'rough', grainDepth: 0.5 },
    { name: 'Willow charcoal', tip: 'charcoal', size: 18, opacity: 0.7, grain: 'paper', grainDepth: 0.7 },
    { name: 'Conte', tip: 'square', hard: 0.6, round: 0.5, follow: true, size: 20, grain: 'paper', grainDepth: 0.6 },
    { name: 'Crayon', tip: 'chalk', hard: 0.8, size: 14, grain: 'rough', grainDepth: 0.55 },
    { name: 'Smudged charcoal', tip: 'cloud', size: 60, flow: 0.3, grain: 'paper', grainDepth: 0.5 },
  ]),
  ...make('Air and spray', [
    { name: 'Soft airbrush', tip: 'round', hard: 0, size: 80, flow: 0.08, build: true, pSize: 0, pFlow: 1 },
    { name: 'Hard airbrush', tip: 'round', hard: 0.5, size: 40, flow: 0.12, build: true, pFlow: 1 },
    { name: 'Spray can', tip: 'speckle', size: 70, flow: 0.5, build: true, jAngle: 1, count: 2 },
    { name: 'Spatter', tip: 'splatter', size: 80, jAngle: 1, jSize: 0.5, spacing: 0.6, jScatter: 0.6 },
    { name: 'Mist', tip: 'cloud', size: 140, flow: 0.06, build: true, jAngle: 1 },
    { name: 'Fine stipple', tip: 'stipple', size: 40, jAngle: 1, spacing: 0.3 },
    { name: 'Grit spray', tip: 'speckle', size: 50, jAngle: 1, count: 3, spacing: 0.2, jSize: 0.4 },
    { name: 'Stencil edge spray', tip: 'round', hard: 0.15, size: 50, flow: 0.15, build: true, grain: 'noise', grainDepth: 0.4 },
  ]),
  ...make('Dirt and grime', [
    { name: 'Dirt', tip: 'grunge', size: 80, jAngle: 1, jSize: 0.3, opacity: 0.6, flow: 0.5, blend: 'multiply', grain: 'fbm', grainDepth: 0.4 },
    { name: 'Dust', tip: 'speckle', size: 90, jAngle: 1, opacity: 0.35, flow: 0.4, blend: 'screen' },
    { name: 'Grime', tip: 'cloud', size: 100, opacity: 0.5, flow: 0.3, blend: 'multiply', grain: 'rough', grainDepth: 0.6 },
    { name: 'Soot', tip: 'cloud', size: 120, flow: 0.2, build: true, blend: 'multiply', grain: 'fbm', grainDepth: 0.5 },
    { name: 'Mud splash', tip: 'splatter', size: 70, jAngle: 1, jSize: 0.5, spacing: 0.7, jScatter: 0.4 },
    { name: 'Nicotine stain', tip: 'cloud', size: 160, flow: 0.12, opacity: 0.6, blend: 'multiply', build: true },
    { name: 'Water stain', tip: 'ring', hard: 0.2, size: 120, flow: 0.4, opacity: 0.45, blend: 'multiply', jSize: 0.4, spacing: 0.9 },
    { name: 'Damp patch', tip: 'blot', hard: 0.1, size: 140, opacity: 0.4, flow: 0.3, blend: 'multiply', grain: 'plaster', grainDepth: 0.5 },
    { name: 'Drips and runs', tip: 'drip', size: 60, spacing: 1.2, jSize: 0.3, opacity: 0.6, blend: 'multiply' },
    { name: 'Fingerprints', tip: 'ring', hard: 0.5, size: 18, spacing: 2.5, jScatter: 1, opacity: 0.25, blend: 'multiply', grain: 'lines', grainDepth: 0.6 },
  ]),
  ...make('Wear and damage', [
    { name: 'Scratches', tip: 'scratch', size: 70, jAngle: 1, spacing: 0.8, jScatter: 0.5 },
    { name: 'Fine scratches', tip: 'hair', size: 50, jAngle: 1, spacing: 0.6, opacity: 0.6 },
    { name: 'Chips', tip: 'flake', size: 40, jAngle: 1, jSize: 0.6, spacing: 0.5, jScatter: 0.5 },
    { name: 'Cracks', tip: 'crack', size: 90, jAngle: 1, spacing: 1, jSize: 0.3 },
    { name: 'Peeling paint', tip: 'rock', size: 60, jAngle: 1, spacing: 0.4, grain: 'cells', grainDepth: 0.4 },
    { name: 'Rust', tip: 'grunge', size: 70, jAngle: 1, grain: 'rust', grainDepth: 0.7, jHue: 0.04, jLight: 0.15, into: ['color', 'rough', 'metal'], mat: { color: [0.45, 0.2, 0.08], rough: [0.9], metal: [0] } },
    { name: 'Edge wear', tip: 'chalk', size: 12, grain: 'rough', grainDepth: 0.7, blend: 'screen', opacity: 0.8 },
    { name: 'Scuffs', tip: 'charcoal', size: 30, follow: true, opacity: 0.4, blend: 'multiply', jAngle: 0.2 },
    { name: 'Dents', tip: 'round', hard: 0, size: 30, spacing: 1.5, jSize: 0.5, jScatter: 0.6, into: ['height'], rel: { height: -0.08 } },
    { name: 'Bullet holes', tip: 'ring', hard: 0.6, size: 14, spacing: 3, jScatter: 1, jSize: 0.4 },
  ]),
  ...make('Surfaces', [
    { name: 'Concrete', tip: 'round', hard: 0.6, size: 80, grain: 'concrete', grainDepth: 0.8 },
    { name: 'Plaster', tip: 'round', hard: 0.5, size: 80, grain: 'plaster', grainDepth: 0.7 },
    { name: 'Stone', tip: 'rock', size: 70, jAngle: 1, grain: 'stone', grainDepth: 0.4 },
    { name: 'Brick', tip: 'square', hard: 0.9, size: 90, grain: 'brick', grainDepth: 0.9, pSize: 0 },
    { name: 'Wood grain', tip: 'square', hard: 0.8, size: 80, grain: 'wood', grainDepth: 0.7, pSize: 0 },
    { name: 'Bark', tip: 'round', hard: 0.6, size: 70, grain: 'bark', grainDepth: 0.8 },
    { name: 'Fabric', tip: 'round', hard: 0.7, size: 70, grain: 'fabric', grainDepth: 0.5 },
    { name: 'Leather', tip: 'round', hard: 0.6, size: 70, grain: 'cells', grainDepth: 0.45, grainScale: 0.5 },
    { name: 'Scales', tip: 'round', hard: 0.7, size: 70, grain: 'scales', grainDepth: 0.7 },
    { name: 'Moss', tip: 'sponge', size: 60, jAngle: 1, jHue: 0.06, jLight: 0.2, grain: 'fbm', grainDepth: 0.5 },
    { name: 'Lichen', tip: 'blot', size: 30, jSize: 0.6, jScatter: 0.8, spacing: 0.6, jHue: 0.05 },
    { name: 'Sponge', tip: 'sponge', size: 50, jAngle: 1, spacing: 0.3 },
  ]),
  ...make('Nature', [
    { name: 'Grass', tip: 'grass', size: 70, jSize: 0.4, jHue: 0.05, jLight: 0.2, spacing: 0.25 },
    { name: 'Leaves', tip: 'leaf', size: 30, jAngle: 1, jSize: 0.5, jScatter: 1, jHue: 0.08, jLight: 0.25, spacing: 0.4 },
    { name: 'Foliage clump', tip: 'cloud', size: 60, jAngle: 1, jScatter: 0.5, jLight: 0.3, grain: 'cells', grainDepth: 0.6 },
    { name: 'Flowers', tip: 'star', size: 16, jAngle: 1, jScatter: 1.5, jSize: 0.5, jHue: 0.3, spacing: 0.8 },
    { name: 'Pebbles', tip: 'blot', hard: 0.8, size: 14, jSize: 0.6, jScatter: 1.2, jLight: 0.3, spacing: 0.6 },
    { name: 'Twigs', tip: 'hair', size: 60, jAngle: 1, spacing: 0.7 },
    { name: 'Clouds', tip: 'cloud', size: 150, jAngle: 1, flow: 0.3, spacing: 0.15 },
    { name: 'Snow', tip: 'speckle', size: 80, jAngle: 1, blend: 'screen', count: 2 },
  ]),
  ...make('Hand-painted', [
    { name: 'Flat colour', tip: 'round', hard: 1, size: 40, pSize: 0.3 },
    { name: 'Soft shading', tip: 'round', hard: 0.1, size: 70, flow: 0.25, opacity: 0.6, blend: 'multiply' },
    { name: 'Soft light', tip: 'round', hard: 0.1, size: 70, flow: 0.25, opacity: 0.6, blend: 'screen' },
    { name: 'Rim light', tip: 'round', hard: 0.8, size: 8, blend: 'screen', pSize: 1 },
    { name: 'Edge highlight', tip: 'square', hard: 0.9, round: 0.3, follow: true, size: 10, blend: 'screen', opacity: 0.8 },
    { name: 'Gradient blend', tip: 'round', hard: 0, size: 120, flow: 0.1, opacity: 0.8, build: true },
    { name: 'Cel shadow', tip: 'round', hard: 1, size: 30, opacity: 0.5, blend: 'multiply' },
    { name: 'Stylised stone', tip: 'rock', size: 50, jAngle: 1, jLight: 0.15 },
    { name: 'Stylised wood', tip: 'square', hard: 0.9, round: 0.2, follow: true, size: 24, jLight: 0.1 },
    { name: 'Glow', tip: 'round', hard: 0, size: 80, flow: 0.2, blend: 'add', build: true },
    { name: 'Colour wash', tip: 'round', hard: 0.1, size: 100, flow: 0.3, opacity: 0.5, blend: 'colour' },
    { name: 'Overlay light', tip: 'round', hard: 0.2, size: 80, flow: 0.3, opacity: 0.6, blend: 'overlay' },
  ]),
  ...make('Height and bump', [
    { name: 'Raise soft', tip: 'round', hard: 0, size: 50, flow: 0.4, into: ['height'], rel: { height: 0.15 } },
    { name: 'Lower soft', tip: 'round', hard: 0, size: 50, flow: 0.4, into: ['height'], rel: { height: -0.15 } },
    { name: 'Raise hard', tip: 'round', hard: 0.9, size: 30, into: ['height'], rel: { height: 0.12 } },
    { name: 'Carve groove', tip: 'round', hard: 0.6, size: 6, into: ['height'], rel: { height: -0.25 } },
    { name: 'Rivets', tip: 'round', hard: 0.4, size: 10, spacing: 3, into: ['height'], rel: { height: 0.3 } },
    { name: 'Seam line', tip: 'line', hard: 0.8, size: 12, follow: true, angle: 90, into: ['height'], rel: { height: -0.12 } },
    { name: 'Bump noise', tip: 'round', hard: 0.4, size: 70, grain: 'rough', grainDepth: 1, into: ['height'], rel: { height: 0.1 } },
    { name: 'Chisel', tip: 'square', hard: 0.95, round: 0.15, follow: true, size: 26, into: ['height'], rel: { height: -0.2 } },
    { name: 'Set height', tip: 'round', hard: 0.8, size: 40, into: ['height'] },
    { name: 'Flatten', tip: 'round', hard: 0.5, size: 60, into: ['height'], mat: { height: [0.5] } },
  ]),
  ...make('Material', [
    { name: 'Rough up', tip: 'round', hard: 0.3, size: 60, flow: 0.4, into: ['rough'], rel: { rough: 0.2 } },
    { name: 'Polish', tip: 'round', hard: 0.3, size: 60, flow: 0.4, into: ['rough'], rel: { rough: -0.2 } },
    { name: 'Bare metal', tip: 'round', hard: 0.8, size: 30, into: ['color', 'metal', 'rough'], mat: { color: [0.56, 0.57, 0.58], metal: [1], rough: [0.35] } },
    { name: 'Brass', tip: 'round', hard: 0.8, size: 30, into: ['color', 'metal', 'rough'], mat: { color: [0.91, 0.78, 0.42], metal: [1], rough: [0.3] } },
    { name: 'Copper', tip: 'round', hard: 0.8, size: 30, into: ['color', 'metal', 'rough'], mat: { color: [0.95, 0.64, 0.54], metal: [1], rough: [0.3] } },
    { name: 'Wet surface', tip: 'blot', hard: 0.3, size: 80, opacity: 0.8, into: ['rough', 'color'], mat: { rough: [0.08] }, blend: 'multiply' },
    { name: 'Paint chip (shows metal)', tip: 'flake', size: 30, jAngle: 1, jSize: 0.5, spacing: 0.6, into: ['color', 'metal', 'rough', 'height'], mat: { color: [0.55, 0.56, 0.57], metal: [1], rough: [0.45], height: [0.45] } },
    { name: 'Glowing paint', tip: 'round', hard: 0.7, size: 24, into: ['color', 'emit'] },
    { name: 'Occlusion (darken creases)', tip: 'round', hard: 0, size: 40, flow: 0.4, into: ['ao'], mat: { ao: [0.3] } },
  ]),
  ...make('Pixel and retro', [
    { name: 'Pixel 1', tool: 'pixel', tip: 'pixel', size: 1, pSize: 0, pixel: true },
    { name: 'Pixel 2', tool: 'pixel', tip: 'pixel', size: 2, pSize: 0, pixel: true },
    { name: 'Pixel 3', tool: 'pixel', tip: 'round', hard: 1, size: 3, pSize: 0, pixel: true },
    { name: 'Pixel 4', tool: 'pixel', tip: 'round', hard: 1, size: 4, pSize: 0, pixel: true },
    { name: 'Pixel 8 square', tool: 'pixel', tip: 'pixel', size: 8, pSize: 0, pixel: true },
    { name: 'Dither 25 %', tool: 'dither', tip: 'square', hard: 1, size: 12, opacity: 0.25, pSize: 0 },
    { name: 'Dither 50 %', tool: 'dither', tip: 'square', hard: 1, size: 12, opacity: 0.5, pSize: 0 },
    { name: 'Dither 75 %', tool: 'dither', tip: 'square', hard: 1, size: 12, opacity: 0.75, pSize: 0 },
    { name: 'Dither soft', tool: 'dither', tip: 'round', hard: 0, size: 40, pSize: 0 },
    { name: 'Dither by pressure', tool: 'dither', tip: 'round', hard: 0.5, size: 20, pSize: 0, pOpacity: 1 },
    { name: 'Checker', tool: 'pattern', tip: 'square', hard: 1, size: 16, grain: 'bayer', grainScale: 1, pixel: true },
    { name: 'Scanlines', tool: 'pattern', tip: 'square', hard: 1, size: 24, grain: 'lines', pixel: true },
  ]),
  ...make('Effects', [
    { name: 'Smudge', tool: 'smudge', tip: 'round', hard: 0.4, size: 30, strength: 0.6 },
    { name: 'Smudge hard', tool: 'smudge', tip: 'round', hard: 0.9, size: 20, strength: 0.85 },
    { name: 'Smudge bristle', tool: 'smudge', tip: 'bristle', size: 34, follow: true, strength: 0.7 },
    { name: 'Blur', tool: 'blur', tip: 'round', hard: 0.3, size: 40, strength: 0.6, spacing: 0.2 },
    { name: 'Sharpen', tool: 'sharpen', tip: 'round', hard: 0.3, size: 40, strength: 0.4, spacing: 0.3 },
    { name: 'Dodge shadows', tool: 'dodge', range: 'shadows', tip: 'round', hard: 0.1, size: 60, strength: 0.25 },
    { name: 'Dodge mids', tool: 'dodge', range: 'mids', tip: 'round', hard: 0.1, size: 60, strength: 0.25 },
    { name: 'Dodge highlights', tool: 'dodge', range: 'highlights', tip: 'round', hard: 0.1, size: 60, strength: 0.25 },
    { name: 'Burn shadows', tool: 'burn', range: 'shadows', tip: 'round', hard: 0.1, size: 60, strength: 0.25 },
    { name: 'Burn mids', tool: 'burn', range: 'mids', tip: 'round', hard: 0.1, size: 60, strength: 0.25 },
    { name: 'Burn highlights', tool: 'burn', range: 'highlights', tip: 'round', hard: 0.1, size: 60, strength: 0.25 },
    { name: 'Sponge less colour', tool: 'sponge', tip: 'round', hard: 0.2, size: 60, strength: 0.4 },
    { name: 'Sponge more colour', tool: 'saturate', tip: 'round', hard: 0.2, size: 60, strength: 0.4 },
    { name: 'Noise', tool: 'noise', tip: 'round', hard: 0.4, size: 50, strength: 0.3, spacing: 0.4 },
    { name: 'Tint (keeps shading)', tool: 'tint', tip: 'round', hard: 0.4, size: 50 },
    { name: 'Colour replace', tool: 'replace', tip: 'round', hard: 0.6, size: 40 },
    { name: 'Lighten only', tool: 'lighten', tip: 'round', hard: 0.5, size: 40 },
    { name: 'Darken only', tool: 'darken', tip: 'round', hard: 0.5, size: 40 },
  ]),
  ...make('Clone and heal', [
    { name: 'Clone', tool: 'clone', tip: 'round', hard: 0.6, size: 40 },
    { name: 'Clone soft', tool: 'clone', tip: 'round', hard: 0, size: 70, flow: 0.5 },
    { name: 'Clone textured', tool: 'clone', tip: 'grunge', size: 70, jAngle: 1 },
    { name: 'Heal', tool: 'heal', tip: 'round', hard: 0.3, size: 40 },
    { name: 'Pattern stamp', tool: 'pattern', tip: 'round', hard: 0.7, size: 60, grain: 'brick' },
  ]),
  ...make('Erasers', [
    { name: 'Eraser hard', tool: 'erase', tip: 'round', hard: 0.95, size: 30 },
    { name: 'Eraser soft', tool: 'erase', tip: 'round', hard: 0, size: 70, flow: 0.4 },
    { name: 'Eraser chalk', tool: 'erase', tip: 'chalk', size: 30, grain: 'paper', grainDepth: 0.5 },
    { name: 'Eraser grunge', tool: 'erase', tip: 'grunge', size: 70, jAngle: 1 },
    { name: 'Eraser scratches', tool: 'erase', tip: 'scratch', size: 60, jAngle: 1, spacing: 0.7 },
    { name: 'Eraser pixel', tool: 'erase', tip: 'pixel', size: 1, pixel: true, pSize: 0 },
  ]),
  ...make('Stamps and shapes', [
    { name: 'Star', tip: 'star', size: 40, spacing: 1.5 },
    { name: 'Ring', tip: 'ring', hard: 0.8, size: 40, spacing: 1.5 },
    { name: 'Triangle', tip: 'triangle', hard: 0.95, size: 40, spacing: 1.5, follow: true },
    { name: 'Diamond', tip: 'diamond', hard: 0.95, size: 40, spacing: 1.5 },
    { name: 'Cross', tip: 'cross', hard: 0.95, size: 40, spacing: 1.5 },
    { name: 'Ink blot', tip: 'blot', hard: 0.9, size: 40, spacing: 1.5, jAngle: 1 },
    { name: 'Leaf stamp', tip: 'leaf', size: 40, spacing: 1.5, follow: true },
    { name: 'Hatching', tip: 'rake', size: 40, angle: 45, spacing: 0.5, grain: 'crosshatch', grainDepth: 0.5 },
  ]),
];
export const CATS = [...new Set(BRUSHES.map((b) => b.cat))];

// ---------- brush files: your own brushes to keep, share or load ----------
const BRUSH_FORMAT = 'molkefkic-texbrush';
const KEYS = new Set<string>([...Object.keys(BRUSH_DEFAULT), 'image', 'into', 'mat', 'rel']);
const num = (v: unknown, d: number) => typeof v === 'number' && Number.isFinite(v) ? v : d;
/** Brushes as a file. `tips` holds the picture of every brush that uses one (name to tipToText text). */
export const brushFile = (brushes: Brush[], tips: Record<string, string> = {}) => JSON.stringify({ format: BRUSH_FORMAT, version: 1, brushes, tips }, null, 1);
/**
 * Read a brush file. Unknown settings are dropped, numbers fall back to the default when they are not numbers, and
 * every brush lands in "My brushes" with a new id. Tips that are not 128 x 128 are left out.
 */
export function readBrushFile(text: string): { brushes: Brush[]; tips: Record<string, string> } {
  const j = JSON.parse(text);
  if (j?.format !== BRUSH_FORMAT || !Array.isArray(j.brushes)) throw new Error('That file is not a MolkeFKIC brush file.');
  const stamp = Date.now().toString(36), brushes: Brush[] = [];
  for (const raw of j.brushes) {
    if (!raw || typeof raw.name !== 'string' || !Object.prototype.hasOwnProperty.call(TOOL_NAMES, raw.tool) || !TIP_KINDS.some(([k]) => k === raw.tip)) continue;
    const b: Record<string, unknown> = { ...BRUSH_DEFAULT };
    for (const k of Object.keys(raw)) {
      if (!KEYS.has(k)) continue;
      const d = BRUSH_DEFAULT[k as keyof Brush];
      if (typeof d === 'number') b[k] = num(raw[k], d);
      else if (typeof d === 'boolean') b[k] = typeof raw[k] === 'boolean' ? raw[k] : d;
      else if (k === 'tip' || k === 'tool') b[k] = raw[k];   // both checked above
      else if (k === 'grain') b[k] = GRAIN_KINDS.some(([g]) => g === raw[k]) ? raw[k] : d;
      else if (k === 'blend') b[k] = BLENDS.some(([g]) => g === raw[k]) ? raw[k] : d;
      else if (k === 'range') b[k] = ['shadows', 'mids', 'highlights'].includes(raw[k]) ? raw[k] : d;
      else if (k === 'image') { if (typeof raw[k] === 'string') b[k] = raw[k]; }
      else if (k === 'into' || k === 'mat' || k === 'rel') { if (raw[k] && typeof raw[k] === 'object') b[k] = raw[k]; }
    }
    brushes.push({ ...(b as unknown as Brush), name: raw.name.slice(0, 80), cat: 'My brushes', id: `my/${stamp}-${brushes.length}` });
  }
  const tips: Record<string, string> = {};
  for (const b of brushes) { const t = j.tips?.[b.image ?? '']; if (b.tip === 'image' && b.image && tipFromText(t)) tips[b.image] = t; }
  return { brushes, tips };
}
/** A brush that paints with a tip picture of your own. */
export const brushFromTip = (name: string, tipName: string): Brush => ({ ...BRUSH_DEFAULT, name, tip: 'image', image: tipName, size: 40, spacing: 0.25, hard: 1, cat: 'My brushes', id: `my/${Date.now().toString(36)}-${tipName}` });
