// DVE library: the ready-made effects, built the way a period operator built them (keyframes on one or two channels,
// or a mixer wipe). Families from the period sources (docs/dve/dve-research-and-effects-spec.md): squeezes, zooms, pushes and slides
// (DPE 5000), flips, tumbles, rolls, spins, cubes, mosaics, posterisation, solarisation, mirror, blur (ADO 1000's 30
// presets), page turns, circles, bursts, splits (A53-D warp), tearing (NEC), sphere and shapes (Mirage), curved wall
// and barrel (Eclipse), drop shadows, borders, trails; and every SMPTE wipe. Durations: D.default_rate (stand-in).
import MODERN_CATALOG from './modern/catalog.json';
import { LUMAS } from './lumas';
import { Channel, ChannelState, DvePreset, Keyframe, Path, WarpShape, Src, WIPE_DEFAULT, WipeSettings, Background } from './types';
import { WIPES } from './wipes';

type S = Partial<ChannelState>;
const k = (t: number, s: S, path: Path = 'smooth', brk = false): Keyframe => ({ t, path, s, ...(brk ? { brk } : {}) });
const ch = (src: Src, keys: Keyframe[], warp: WarpShape = 'none', extra: Partial<Channel> = {}): Channel => ({ src, warp, keys, ...extra });
const L: DvePreset[] = [];
function add(id: string, name: string, category: string, kind: DvePreset['kind'], frames: number, bg: Background, channels: Channel[], about = '', more: Partial<DvePreset> = {}) {
  L.push({ id, name, category, kind, fields: frames * 2, bg, channels, about, ...more });
}

// eight directions and the centre; "off" places the picture just outside the frame that way
const DIRS: { id: string; name: string; dx: number; dy: number }[] = [
  { id: 'l', name: 'left', dx: -1, dy: 0 }, { id: 'r', name: 'right', dx: 1, dy: 0 }, { id: 't', name: 'top', dx: 0, dy: 1 }, { id: 'b', name: 'bottom', dx: 0, dy: -1 },
  { id: 'tl', name: 'top left', dx: -1, dy: 1 }, { id: 'tr', name: 'top right', dx: 1, dy: 1 }, { id: 'bl', name: 'bottom left', dx: -1, dy: -1 }, { id: 'br', name: 'bottom right', dx: 1, dy: -1 },
];
const off = (d: { dx: number; dy: number }, m = 1): S => ({ x: d.dx * 8 * m, y: d.dy * 6 * m });
const edgePt = (d: { dx: number; dy: number }): S => ({ x: d.dx * 4, y: d.dy * 3 });

// ---------- 1. Cuts, mixes and fades ----------
const MIX = 'Cuts, mixes and fades';
add('cut', 'Cut', MIX, 'transition', 2, 'A', [], 'A straight cut from A to B, half way through.', { mix: 'cut' });
for (const f of [10, 25, 50, 75]) add(`mix-${f}`, `Mix, ${f} frames`, MIX, 'transition', f, 'A', [], 'A dissolve: A fades as B fades up.', { mix: 'dissolve' });
for (const f of [25, 50]) add(`nam-${f}`, `Non-additive mix, ${f} frames`, MIX, 'transition', f, 'A', [], 'The brighter of the two pictures wins at each point: highlights of B punch through A first.', { mix: 'nam' });
for (const f of [25, 50]) add(`dip-black-${f}`, `Dip to black, ${f} frames`, MIX, 'transition', f, 'A', [], 'A fades to black, then B fades up.', { mix: 'dip', dip: [0, 0, 0] });
add('dip-white', 'Dip to white (flash)', MIX, 'transition', 12, 'A', [], 'A quick flash through white, as used for a shock cut.', { mix: 'dip', dip: [1, 1, 1] });
add('fade-out', 'Fade to black', MIX, 'effect', 50, 'black', [ch('A', [k(0, {}), k(1, { opacity: 0 }, 'linear')])], 'The picture fades to black.');
add('fade-in', 'Fade up from black', MIX, 'effect', 50, 'black', [ch('A', [k(0, { opacity: 0 }, 'linear'), k(1, {})])], 'The picture fades up from black.');

// ---------- 2. Every SMPTE wipe ----------
for (const w of WIPES) {
  add(`wipe-${w.code}`, `${w.code}: ${w.name}`, `Wipes: ${w.family.toLowerCase()}`, 'transition', 25, 'A', [],
    `Vision mixer wipe, SMPTE code ${w.code}${w.approx ? ' (shape is our reading of the SMIL drawing)' : ''}.`, { wipe: { ...WIPE_DEFAULT, code: w.code } });
}
// ---------- 3. Favourite wipes with soft edges, borders and modifiers ----------
const FAV = 'Wipes: soft, bordered and modulated';
const fav = (id: string, name: string, w: Partial<WipeSettings>, frames = 25, about = '') =>
  add(id, name, FAV, 'transition', frames, 'A', [], about || 'A period mixer wipe with its modifiers set.', { wipe: { ...WIPE_DEFAULT, ...w } });
const WHITE: [number, number, number] = [0.92, 0.92, 0.92], GOLD: [number, number, number] = [0.95, 0.75, 0.2], BLUE: [number, number, number] = [0.15, 0.25, 0.8];
fav('fw-soft-bar', 'Soft bar, left to right', { code: 1, soft: 0.25 });
fav('fw-soft-vbar', 'Soft bar, top to bottom', { code: 2, soft: 0.25 });
fav('fw-soft-circle', 'Soft circle iris', { code: 119, soft: 0.2 });
fav('fw-soft-box', 'Soft box iris', { code: 101, soft: 0.15 });
fav('fw-soft-diag', 'Soft diagonal', { code: 41, soft: 0.2 });
fav('fw-border-box', 'Box iris with white border', { code: 101, border: 0.04, borderRGB: WHITE });
fav('fw-border-circle', 'Circle with gold border', { code: 119, border: 0.05, soft: 0.02, borderRGB: GOLD });
fav('fw-border-diamond', 'Diamond with blue border', { code: 102, border: 0.04, borderRGB: BLUE });
fav('fw-border-bar', 'Bar with soft white border', { code: 1, border: 0.03, soft: 0.03, borderRGB: WHITE });
fav('fw-border-clock', 'Clock with border', { code: 201, border: 0.02, borderRGB: WHITE }, 50);
fav('fw-star-border', 'Star with gold border', { code: 128, border: 0.04, borderRGB: GOLD });
fav('fw-heart-soft', 'Soft heart', { code: 130, soft: 0.1 });
fav('fw-wavy-bar', 'Wavy (modulated) bar', { code: 1, wave: 0.03, soft: 0.02 }, 25, 'The bar edge rippled by a sine wave, the modulated wipe of the period mixers.');
fav('fw-wavy-circle', 'Wavy circle', { code: 119, wave: 0.03 });
fav('fw-rotary-box', 'Turned box iris (rotary)', { code: 101, angle: 0.125, border: 0.03, borderRGB: WHITE });
fav('fw-rotary-bar', 'Turned bar (rotary 30°)', { code: 1, angle: 30 / 360, soft: 0.05 });
fav('fw-rep-circles', 'Many circles (replicate 4)', { code: 119, replicate: 4, soft: 0.05 });
fav('fw-rep-diamonds', 'Many diamonds (replicate 4)', { code: 102, replicate: 4 });
fav('fw-rep-stars', 'Many stars (replicate 3)', { code: 127, replicate: 3, border: 0.03, borderRGB: WHITE });
fav('fw-offset-circle', 'Circle from the corner', { code: 119, x: -3, y: 2.2, soft: 0.05 });
fav('fw-wide-oval', 'Wide oval, soft', { code: 119, aspect: 1.8, soft: 0.1 });
fav('fw-rev-circle', 'Closing circle (reverse)', { code: 119, reverse: true, border: 0.03, borderRGB: WHITE });
fav('fw-rev-box', 'Closing box (reverse)', { code: 101, reverse: true, soft: 0.05 });
fav('fw-barn-soft', 'Soft barn doors', { code: 21, soft: 0.15 });

// ---------- 4. Squeezes and zooms (DPE 5000: compression to zero, squeeze on one axis, expansion) ----------
const SQ = 'Squeezes and zooms';
add('zoom-out-centre', 'Zoom out to the centre', SQ, 'transition', 25, 'B', [ch('A', [k(0, {}), k(1, { size: 0 })])], 'A shrinks to nothing in the middle, B is behind.');
add('zoom-in-centre', 'Zoom in from the centre', SQ, 'transition', 25, 'A', [ch('B', [k(0, { size: 0 }), k(1, {})])], 'B grows out of the middle over A.');
for (const d of DIRS) {
  add(`zoom-out-${d.id}`, `Zoom out to the ${d.name}`, SQ, 'transition', 25, 'B', [ch('A', [k(0, {}), k(1, { size: 0, ...edgePt(d) })])], `A shrinks away into the ${d.name}.`);
  add(`zoom-in-${d.id}`, `Zoom in from the ${d.name}`, SQ, 'transition', 25, 'A', [ch('B', [k(0, { size: 0, ...edgePt(d) }), k(1, {})])], `B grows out of the ${d.name}.`);
}
add('squeeze-h-centre', 'Squeeze to a vertical line', SQ, 'transition', 20, 'B', [ch('A', [k(0, {}), k(1, { ax: 0 })])], 'A squeezes sideways to a line in the middle.');
add('squeeze-v-centre', 'Squeeze to a horizontal line', SQ, 'transition', 20, 'B', [ch('A', [k(0, {}), k(1, { ay: 0 })])], 'A squeezes flat like a TV switching off.');
add('squeeze-h-left', 'Squeeze off to the left', SQ, 'transition', 20, 'B', [ch('A', [k(0, { axX: -4 }), k(1, { ax: 0, axX: -4 })])], 'A squeezes into its left edge.');
add('squeeze-h-right', 'Squeeze off to the right', SQ, 'transition', 20, 'B', [ch('A', [k(0, { axX: 4 }), k(1, { ax: 0, axX: 4 })])], 'A squeezes into its right edge.');
add('squeeze-v-top', 'Squeeze up to the top', SQ, 'transition', 20, 'B', [ch('A', [k(0, { axY: 3 }), k(1, { ay: 0, axY: 3 })])], 'A squeezes up into its top edge.');
add('squeeze-v-bottom', 'Squeeze down to the bottom', SQ, 'transition', 20, 'B', [ch('A', [k(0, { axY: -3 }), k(1, { ay: 0, axY: -3 })])], 'A squeezes down into its bottom edge.');
add('unsqueeze-h', 'Unsqueeze from a vertical line', SQ, 'transition', 20, 'A', [ch('B', [k(0, { ax: 0 }), k(1, {})])], 'B opens out sideways from a line.');
add('unsqueeze-v', 'Unsqueeze from a horizontal line', SQ, 'transition', 20, 'A', [ch('B', [k(0, { ay: 0 }), k(1, {})])], 'B opens out from a line like a TV warming up.');
add('unsqueeze-left', 'Unsqueeze from the left edge', SQ, 'transition', 20, 'A', [ch('B', [k(0, { ax: 0, axX: -4 }), k(1, { axX: -4 })])], 'B opens out from the left.');
add('unsqueeze-right', 'Unsqueeze from the right edge', SQ, 'transition', 20, 'A', [ch('B', [k(0, { ax: 0, axX: 4 }), k(1, { axX: 4 })])], 'B opens out from the right.');
add('tv-off', 'TV switch-off (line then dot)', SQ, 'transition', 25, 'black', [ch('A', [k(0, {}), k(0.6, { ay: 0.004 }), k(1, { ay: 0.004, ax: 0 })])], 'Squeeze to a line, then the line to a dot, over black.');
add('zoom-through', 'Zoom through the picture', SQ, 'transition', 25, 'B', [ch('A', [k(0, {}), k(1, { size: 6, opacity: 0 })])], 'A rushes past the camera and is gone.');
add('zoom-through-in', 'Zoom in through to B', SQ, 'transition', 25, 'A', [ch('B', [k(0, { size: 6, opacity: 0 }), k(1, {})])], 'B rushes in from behind the camera and settles.');
add('squeeze-diag', 'Squeeze into the corner', SQ, 'transition', 25, 'B', [ch('A', [k(0, { axX: 4, axY: -3 }), k(1, { ax: 0, ay: 0, axX: 4, axY: -3 })])], 'A folds into its bottom right corner.');
add('stretch-off-h', 'Stretch off sideways', SQ, 'transition', 20, 'B', [ch('A', [k(0, {}), k(1, { ax: 4, ay: 0.2, opacity: 0 })])], 'A stretches wide and thin and vanishes.');

// ---------- 5. Pushes and slides ----------
const PS = 'Pushes and slides';
for (const d of DIRS) {
  const from = { dx: -d.dx, dy: -d.dy };
  add(`push-${d.id}`, `Push to the ${d.name}`, PS, 'transition', 25, 'none', [ch('A', [k(0, {}), k(1, off(d))]), ch('B', [k(0, off(from)), k(1, {})])], `B pushes A off to the ${d.name}.`);
  add(`slide-on-${d.id}`, `Slide on from the ${d.name}`, PS, 'transition', 25, 'A', [ch('B', [k(0, off(d)), k(1, {})])], `B slides on over A from the ${d.name}.`);
  add(`slide-off-${d.id}`, `Slide off to the ${d.name}`, PS, 'transition', 25, 'B', [ch('A', [k(0, {}), k(1, off(d))])], `A slides off to the ${d.name}, B is behind.`);
}
add('push-bounce-l', 'Push left with overshoot', PS, 'transition', 30, 'none', [ch('A', [k(0, {}), k(0.8, { x: -8.6 }), k(1, { x: -8 })]), ch('B', [k(0, { x: 8 }), k(0.8, { x: -0.6 }), k(1, {})])], 'A smooth push that runs past and settles back, as the smooth path did without a break key.');
add('slide-diag-zoom', 'Slide on and zoom', PS, 'transition', 30, 'A', [ch('B', [k(0, { x: 7, y: -5, size: 0.2 }), k(1, {})])], 'B swoops in small from the corner and grows to full screen.');

// ---------- 6. Flips, spins and tumbles ----------
const FS = 'Flips, spins and tumbles';
const two = (keys: Keyframe[]) => ch('A', keys, 'none', { twoSided: true, back: 'B' });
add('flip-h', 'Flip over sideways (A front, B back)', FS, 'transition', 30, 'black', [two([k(0, {}), k(0.5, { size: 0.8, ry: 0.25 }), k(1, { ry: 0.5 })])], 'The picture turns over like a card: A on the front, B on the back.');
add('flip-v', 'Flip over top to bottom', FS, 'transition', 30, 'black', [two([k(0, {}), k(0.5, { size: 0.8, rx: 0.25 }), k(1, { rx: 0.5 })])], 'The picture turns over top to bottom: A on the front, B on the back.');
add('flip-h-squeeze', 'Squeeze flip sideways', FS, 'transition', 25, 'black', [ch('A', [k(0, {}), k(0.5, { ax: 0 }, 'linear')]), ch('B', [k(0, { ax: 0, opacity: 0 }, 'hold'), k(0.5, { ax: 0 }, 'linear'), k(1, {})])], 'The 2D flip of the early machines: squeeze to a line, open out as B (DPE 5000).');
add('flip-h-double', 'Double flip', FS, 'transition', 40, 'black', [two([k(0, {}), k(0.5, { size: 0.7, ry: 0.75 }), k(1, { ry: 1.5 })])], 'Turns over one and a half times.');
for (const turns of [1, 2, 3]) {
  add(`spin-out-${turns}`, `Spin out to the centre, ${turns} turn${turns > 1 ? 's' : ''}`, FS, 'transition', 25 + turns * 10, 'B', [ch('A', [k(0, {}), k(1, { rz: turns, size: 0 })])], 'A spins and shrinks away; B behind.');
  add(`spin-in-${turns}`, `Spin in from the centre, ${turns} turn${turns > 1 ? 's' : ''}`, FS, 'transition', 25 + turns * 10, 'A', [ch('B', [k(0, { rz: -turns, size: 0 }), k(1, {})])], 'B spins in and grows to full screen.');
}
add('spin-out-corner', 'Spin away to the top right', FS, 'transition', 35, 'B', [ch('A', [k(0, {}), k(1, { rz: 2, size: 0, x: 4, y: 3 })])]);
add('spin-in-corner', 'Spin in from the bottom left', FS, 'transition', 35, 'A', [ch('B', [k(0, { rz: -2, size: 0, x: -4, y: -3 }), k(1, {})])]);
add('tumble-out', 'Tumble away', FS, 'transition', 40, 'B', [ch('A', [k(0, {}), k(1, { rx: 0.75, ry: 1.25, rz: 0.5, z: 40 })])], 'A tumbles over and over into the distance.');
add('tumble-in', 'Tumble in', FS, 'transition', 40, 'A', [ch('B', [k(0, { rx: -0.75, ry: -1.25, rz: -0.5, z: 40 }), k(1, {})])], 'B tumbles in from the distance.');
add('corkscrew-out', 'Corkscrew into the distance', FS, 'transition', 50, 'B', [ch('A', [k(0, {}), k(1, { rz: 3, z: 60, x: 2 })])]);
add('corkscrew-in', 'Corkscrew in', FS, 'transition', 50, 'A', [ch('B', [k(0, { rz: -3, z: 60, x: -2 }), k(1, {})])]);
const DOORS: [string, string, S, S][] = [
  ['left', 'left', { axX: -4 }, { ry: -0.25 }], ['right', 'right', { axX: 4 }, { ry: 0.25 }],
  ['top', 'top', { axY: 3 }, { rx: 0.25 }], ['bottom', 'bottom', { axY: -3 }, { rx: -0.25 }],
];
for (const [id, name, axis, rot] of DOORS) {
  add(`door-open-${id}`, `Door opens on the ${name} hinge`, FS, 'transition', 30, 'B', [ch('A', [k(0, { ...axis, light: 0.5 }), k(1, { ...axis, ...rot, light: 0.5 })])], `A swings open like a door hinged on its ${name} edge.`);
  const back = Object.fromEntries(Object.entries(rot).map(([kk, v]) => [kk, -(v as number)])) as S;
  add(`door-close-${id}`, `Door closes on the ${name} hinge`, FS, 'transition', 30, 'A', [ch('B', [k(0, { ...axis, ...back, light: 0.5 }), k(1, { ...axis, light: 0.5 })])], `B swings shut over A, hinged on its ${name} edge.`);
}
add('swing-in-y', 'Swing in and settle', FS, 'transition', 40, 'A', [ch('B', [k(0, { ry: 0.25, z: 10 }), k(0.7, { ry: -0.03 }), k(1, {})])], 'B swings round to face you and settles.');
add('roll-over', 'Roll over forwards', FS, 'transition', 30, 'B', [ch('A', [k(0, { axY: -3 }), k(1, { axY: -3, rx: -0.25, light: 0.6 })])], 'A falls forward on its bottom edge.');
add('fall-back', 'Fall over backwards', FS, 'transition', 30, 'B', [ch('A', [k(0, { axY: -3 }), k(1, { axY: -3, rx: 0.25, light: 0.6 })])], 'A falls backwards on its bottom edge.');
add('spin-y-out', 'Spin on the upright and shrink', FS, 'transition', 35, 'B', [ch('A', [k(0, {}), k(1, { ry: 1.5, size: 0 })])]);
add('spin-x-out', 'Spin on the level and shrink', FS, 'transition', 35, 'B', [ch('A', [k(0, {}), k(1, { rx: 1.5, size: 0 })])]);

// ---------- 7. Cubes and boxes (ADO auto cube, NEC cube making) ----------
const CU = 'Cubes';
const cube = (id: string, name: string, axis: 'x' | 'y', sign: 1 | -1) => {
  const r = axis === 'y' ? 'ry' : 'rx', ax = axis === 'y' ? { axZ: 4 } : { axZ: 3 };
  add(id, name, CU, 'transition', 35, 'black', [
    ch('A', [k(0, { ...ax }), k(0.5, { ...ax, size: 0.72, [r]: sign * 0.125, light: 0.4 }), k(1, { ...ax, [r]: sign * 0.25, light: 0.4 })]),
    ch('B', [k(0, { ...ax, [r]: -sign * 0.25, light: 0.4 }), k(0.5, { ...ax, size: 0.72, [r]: -sign * 0.125, light: 0.4 }), k(1, { ...ax })]),
  ], 'A and B on two faces of a turning cube.');
};
cube('cube-left', 'Cube turns left', 'y', -1);
cube('cube-right', 'Cube turns right', 'y', 1);
cube('cube-up', 'Cube turns up', 'x', 1);
cube('cube-down', 'Cube turns down', 'x', -1);
add('cube-spin-away', 'Cube turns and shrinks away', CU, 'transition', 50, 'black', [
  ch('A', [k(0, { axZ: 4 }), k(1, { axZ: 4, ry: -0.25, size: 0.4, light: 0.4 })]),
  ch('B', [k(0, { axZ: 4, ry: 0.25, light: 0.4 }), k(1, { axZ: 4, size: 0.4, light: 0.4 })]),
], 'The cube turns and stays small (an ident move).');
add('cube-tumble', 'Cube tumbles over', CU, 'transition', 40, 'black', [
  ch('A', [k(0, { axZ: 3 }), k(0.5, { axZ: 3, rx: 0.125, size: 0.7, light: 0.5 }), k(1, { axZ: 3, rx: 0.25, light: 0.5 })]),
  ch('B', [k(0, { axZ: 3, rx: -0.25, light: 0.5 }), k(0.5, { axZ: 3, rx: -0.125, size: 0.7, light: 0.5 }), k(1, { axZ: 3 })]),
]);

// ---------- 8. Page turns and rolls (A53-D warp) ----------
const PT = 'Page turns and rolls';
const CORNERS: [string, string, number][] = [['br', 'bottom right', 0.375 + 0.5], ['bl', 'bottom left', 0.625 - 0.5], ['tr', 'top right', 0.125], ['tl', 'top left', 0.375]];
// warpAngle points the way the turn travels (from the corner it lifts at, across the page)
for (const [id, name, ang] of CORNERS) {
  const dirAng = (ang + 0.5) % 1;
  add(`page-${id}`, `Page turn from the ${name}`, PT, 'transition', 40, 'B', [ch('A', [k(0, { warpAngle: dirAng, light: 0.6, warpRadius: 0.6 }), k(1, { warp: 1, warpAngle: dirAng, light: 0.6, warpRadius: 0.6 })], 'pageturn')], `A lifts at the ${name} corner and turns over like a page, B underneath.`);
  add(`page-on-${id}`, `Page turns on to the ${name}`, PT, 'transition', 40, 'A', [ch('B', [k(0, { warp: 1, warpAngle: dirAng, light: 0.6 }), k(1, { warpAngle: dirAng, light: 0.6 })], 'pageturn')], `B turns down over A like a page laid flat.`);
}
const EDGES: [string, string, number][] = [['r', 'right edge', 0.5], ['l', 'left edge', 0], ['t', 'top edge', 0.75], ['b', 'bottom edge', 0.25]];
for (const [id, name, ang] of EDGES) {
  add(`page-edge-${id}`, `Page turn from the ${name}`, PT, 'transition', 40, 'B', [ch('A', [k(0, { warpAngle: ang, light: 0.6 }), k(1, { warp: 1, warpAngle: ang, light: 0.6 })], 'pageturn')]);
  add(`roll-${id}`, `Roll up from the ${name}`, PT, 'transition', 40, 'B', [ch('A', [k(0, { warpAngle: ang, light: 0.7, warpRadius: 0.4 }), k(1, { warp: 1, warpAngle: ang, light: 0.7, warpRadius: 0.4 })], 'pageroll')], `A rolls up like a blind from its ${name}.`);
  add(`unroll-${id}`, `Unroll from the ${name}`, PT, 'transition', 40, 'A', [ch('B', [k(0, { warp: 1, warpAngle: ang, light: 0.7, warpRadius: 0.4 }), k(1, { warpAngle: ang, light: 0.7, warpRadius: 0.4 })], 'pageroll')], `B unrolls over A.`);
}
add('page-small', 'Page turn, tight curl', PT, 'transition', 30, 'B', [ch('A', [k(0, { warpAngle: 0.875, warpRadius: 0.25, light: 0.6 }), k(1, { warp: 1, warpAngle: 0.875, warpRadius: 0.25, light: 0.6 })], 'pageturn')]);
add('page-big', 'Page turn, wide curl', PT, 'transition', 50, 'B', [ch('A', [k(0, { warpAngle: 0.875, warpRadius: 1.4, light: 0.6 }), k(1, { warp: 1, warpAngle: 0.875, warpRadius: 1.4, light: 0.6 })], 'pageturn')]);

// ---------- 9. Shapes (Mirage sphere, A53-D circles, Eclipse barrel and curved wall) ----------
const SH = 'Shapes: ball, ring, barrel, ripple';
add('ball-away', 'Wrap into a ball and fly away', SH, 'transition', 50, 'B', [ch('A', [k(0, { light: 0.6 }), k(0.5, { warp: 1, size: 1.6, light: 0.6 }), k(1, { warp: 1, size: 1.6, ry: 0.5, z: 80, light: 0.6 })], 'sphere')], 'A wraps itself round a ball, which spins off into the distance.');
add('ball-in', 'Ball flies in and opens out', SH, 'transition', 50, 'A', [ch('B', [k(0, { warp: 1, size: 1.6, ry: -0.5, z: 80, light: 0.6 }), k(0.5, { warp: 1, size: 1.6, light: 0.6 }), k(1, { light: 0.6 })], 'sphere')]);
add('ring-out', 'Bend into a ring', SH, 'transition', 50, 'B', [ch('A', [k(0, {}), k(0.6, { warp: 1, size: 0.45 }), k(1, { warp: 1, size: 0, rz: 0.5 })], 'circle')], 'A bends round into a ring that spins away (the period "circle" warp).');
add('ring-in', 'Ring opens out', SH, 'transition', 50, 'A', [ch('B', [k(0, { warp: 1, size: 0, rz: -0.5 }), k(0.4, { warp: 1, size: 0.45 }), k(1, {})], 'circle')]);
add('barrel-spin', 'Barrel roll away', SH, 'transition', 50, 'B', [ch('A', [k(0, { light: 0.5 }), k(0.4, { warp: 0.9, light: 0.5 }), k(1, { warp: 0.9, ry: 1, size: 0, light: 0.5 })], 'barrel')], 'A curves round a barrel and spins away.');
add('curved-wall', 'Curved wall turn', SH, 'transition', 40, 'B', [ch('A', [k(0, { warpRadius: -1, light: 0.5 }), k(0.5, { warp: 0.7, warpRadius: -1, ry: 0.1, light: 0.5 }), k(1, { warp: 0.7, warpRadius: -1, ry: 0.25, x: -8, light: 0.5 })], 'barrel')], 'A curves away like a wall and slides off.');
add('ripple-out', 'Ripple away', SH, 'transition', 50, 'B', [ch('A', [k(0, { warpRadius: 1.2 }), k(1, { warp: 1, warpAngle: 3, warpRadius: 1.2, opacity: 0 }, 'linear')], 'ripple')], 'A ripples like water and fades out.');
add('ripple-in', 'Ripple in', SH, 'transition', 50, 'A', [ch('B', [k(0, { warp: 1, warpAngle: -3, warpRadius: 1.2, opacity: 0 }, 'linear'), k(1, { warpRadius: 1.2 })], 'ripple')]);

// ---------- 10. Bursts, splits and tears ----------
const BS = 'Bursts, splits and tears';
add('burst-out', 'Burst into pieces', BS, 'transition', 40, 'B', [ch('A', [k(0, {}), k(1, { warp: 1 }, 'linear')], 'burst')], 'A breaks into tiles that fly out at you (the period "burst").');
add('burst-in', 'Pieces fly together', BS, 'transition', 40, 'A', [ch('B', [k(0, { warp: 1 }), k(1, {})], 'burst')], 'B flies together from tiles.');
add('split-v', 'Split down the middle', BS, 'transition', 30, 'B', [ch('A', [k(0, {}), k(1, { warp: 1 })], 'split')], 'A splits in two halves that slide off left and right.');
add('split-h', 'Split across the middle', BS, 'transition', 30, 'B', [ch('A', [k(0, { warpAngle: 0.25 }), k(1, { warp: 1, warpAngle: 0.25 })], 'split')]);
add('split-4', 'Split into four corners', BS, 'transition', 30, 'B', [ch('A', [k(0, { warpAngle: 0.125 }), k(1, { warp: 1, warpAngle: 0.125 })], 'split')]);
add('join-v', 'Halves slide together', BS, 'transition', 30, 'A', [ch('B', [k(0, { warp: 1 }), k(1, {})], 'split')]);
add('tear-v', 'Tear apart', BS, 'transition', 40, 'B', [ch('A', [k(0, {}), k(1, { warp: 1 }, 'linear')], 'tear')], 'A tears down the middle with a ragged edge (the period "tearing").');
add('tear-h', 'Tear apart, across', BS, 'transition', 40, 'B', [ch('A', [k(0, { warpAngle: 0.25 }), k(1, { warp: 1, warpAngle: 0.25 }, 'linear')], 'tear')]);

// ---------- 11. Picture in picture (moves) ----------
const PP = 'Picture in picture';
const box: S = { size: 0.38, border: 0.12, borderR: 0.92, borderG: 0.92, borderB: 0.92, shadow: 0.6 };
const CORN: [string, string, S][] = [['tl', 'top left', { x: -2.15, y: 1.55 }], ['tr', 'top right', { x: 2.15, y: 1.55 }], ['bl', 'bottom left', { x: -2.15, y: -1.55 }], ['br', 'bottom right', { x: 2.15, y: -1.55 }]];
for (const [id, name, pos] of CORN) {
  add(`pip-shrink-${id}`, `Shrink A to a box, ${name}`, PP, 'move', 30, 'B', [ch('A', [k(0, { border: 0, shadow: 0, borderR: 0.92, borderG: 0.92, borderB: 0.92 }), k(1, { ...box, ...pos })])], `A shrinks into a bordered box in the ${name}, B fills the screen.`);
  add(`pip-fly-${id}`, `Box flies in, ${name}`, PP, 'move', 30, 'A', [ch('B', [k(0, { ...box, x: (pos.x as number) * 3, y: (pos.y as number) * 3 }), k(1, { ...box, ...pos })])], `B flies in as a box and stops in the ${name}.`);
}
add('pip-news-l', 'News box, left (over the shoulder)', PP, 'move', 25, 'A', [ch('B', [k(0, { ...box, x: -2.2, y: 1.2, size: 0, ry: 0.06 }), k(1, { ...box, x: -2.2, y: 1.2, ry: 0.06, border: 0.08 })])], 'A newsreader box beside the presenter, turned slightly.');
add('pip-news-r', 'News box, right (over the shoulder)', PP, 'move', 25, 'A', [ch('B', [k(0, { ...box, x: 2.2, y: 1.2, size: 0, ry: -0.06 }), k(1, { ...box, x: 2.2, y: 1.2, ry: -0.06, border: 0.08 })])]);
add('pip-split-lr', 'Split screen, A left and B right', PP, 'move', 30, 'black', [ch('A', [k(0, {}), k(1, { x: -2, size: 0.5 })]), ch('B', [k(0, { x: 8, size: 0.5 }), k(1, { x: 2, size: 0.5 })])], 'A moves to the left half, B slides into the right half.');
add('pip-split-crop', 'Split screen with crops', PP, 'move', 30, 'black', [ch('A', [k(0, {}), k(1, { x: -2, cropL: -2, cropR: 2 })]), ch('B', [k(0, { x: 6, cropL: -2, cropR: 2 }), k(1, { x: 2, cropL: -2, cropR: 2 })])], 'Two half pictures side by side, cropped not shrunk.');
add('pip-perspective', 'Box swings in with perspective', PP, 'move', 35, 'A', [ch('B', [k(0, { ...box, x: 6, ry: 0.25 }), k(1, { ...box, x: 1.8, ry: -0.08 })])]);
add('pip-return', 'Box grows back to full screen', PP, 'move', 25, 'A', [ch('B', [k(0, { ...box, x: 2.15, y: 1.55 }), k(1, { border: 0, shadow: 0 })])], 'A box in the corner grows to fill the screen.');

// ---------- 12. Picture effects (ADO IVP option, ALTA, Quantafex) ----------
const PE = 'Picture effects: mosaic, posterise, trails';
add('mosaic-dissolve', 'Mosaic dissolve', PE, 'transition', 30, 'none', [
  ch('B', [k(0, { mosaicH: 48, mosaicV: 40 }), k(0.5, { mosaicH: 48, mosaicV: 40 }, 'linear'), k(1, {})]),
  ch('A', [k(0, {}, 'linear'), k(0.5, { mosaicH: 48, mosaicV: 40 }, 'linear'), k(0.5001, { mosaicH: 48, mosaicV: 40, opacity: 0 })]),
], 'A breaks into big blocks, the blocks change to B, and B comes back into focus.');
add('mosaic-out', 'Mosaic out (A to blocks)', PE, 'effect', 25, 'none', [ch('A', [k(0, {}, 'linear'), k(1, { mosaicH: 64, mosaicV: 48 })])], 'The picture breaks into blocks.');
add('mosaic-in', 'Mosaic in (blocks to picture)', PE, 'effect', 25, 'none', [ch('A', [k(0, { mosaicH: 64, mosaicV: 48 }, 'linear'), k(1, {})])]);
add('defocus-dissolve', 'Defocus dissolve', PE, 'transition', 30, 'none', [
  ch('B', [k(0, { defocus: 12 }), k(1, {})]),
  ch('A', [k(0, {}), k(1, { defocus: 12, opacity: 0 })]),
], 'A goes out of focus while B comes into focus (Y blur).');
add('posterise-flash', 'Posterise and back', PE, 'effect', 25, 'none', [ch('A', [k(0, {}, 'hold'), k(0.25, { posterise: 4 }, 'hold'), k(0.75, {}, 'hold'), k(1, {})])], 'The picture drops to four flat levels for half a second.');
add('posterise-steps', 'Posterise steps (32 down to 2)', PE, 'effect', 50, 'none', [ch('A', [k(0, { posterise: 32 }, 'linear'), k(1, { posterise: 2 })])]);
add('solarise-sweep', 'Solarise sweep', PE, 'effect', 50, 'none', [ch('A', [k(0, {}), k(0.5, { solarise: 0.8 }), k(1, {})])], 'Highlights turn over into darks and back (solarisation).');
add('negative-flash', 'Negative flash', PE, 'effect', 12, 'none', [ch('A', [k(0, {}, 'hold'), k(0.2, { negative: 1 }, 'hold'), k(0.6, {}, 'hold'), k(1, {})])], 'Luminance reversal for a moment.');
add('mono-fade', 'Fade to black and white', PE, 'effect', 50, 'none', [ch('A', [k(0, {}), k(1, { mono: 1 })])]);
add('trails-spin', 'Spin out with trails', PE, 'transition', 50, 'B', [ch('A', [k(0, { trails: 0.82 }), k(1, { rz: 2, size: 0, trails: 0.82 })])], 'A spins away leaving fading copies behind it.');
add('trails-fly', 'Fly across with trails', PE, 'move', 50, 'A', [ch('B', [k(0, { size: 0.35, x: -7, y: -2, trails: 0.85, border: 0.1 }), k(1, { size: 0.35, x: 7, y: 2, trails: 0.85, border: 0.1 })])], 'A box flies across leaving a decaying trail.');
add('trails-zoom', 'Zoom in with trails', PE, 'transition', 40, 'A', [ch('B', [k(0, { size: 0, rz: -1, trails: 0.8 }), k(1, { trails: 0.8 })])]);
add('trails-tumble', 'Tumble with trails', PE, 'transition', 50, 'B', [ch('A', [k(0, { trails: 0.8 }), k(1, { rx: 1, ry: 0.5, size: 0.1, x: 3, y: 2, trails: 0.8 })])]);
add('field-freeze-look', 'Field mode (half the lines)', PE, 'effect', 25, 'none', [ch('A', [k(0, {}), k(1, {})])], 'The DVE reading only one field: the other lines made from the two nearest (ADO field mode).', { sourceMode: 'field' });

// ---------- 13. Captions and titles (single picture with its key; for caption and paint exports) ----------
const CT = 'Captions and titles';
const hold = 0.45;
for (const d of DIRS.slice(0, 4)) {
  add(`cap-fly-in-${d.id}`, `Fly in from the ${d.name}`, CT, 'move', 50, 'none', [ch('A', [k(0, off(d)), k(hold, {}), k(1, {})])], `The caption flies in from the ${d.name} and stops.`);
  add(`cap-fly-out-${d.id}`, `Fly out to the ${d.name}`, CT, 'move', 50, 'none', [ch('A', [k(0, {}), k(1 - hold, {}), k(1, off(d))])]);
}
add('cap-zoom-up', 'Zoom up from nothing', CT, 'move', 40, 'none', [ch('A', [k(0, { size: 0 }), k(0.5, {}), k(1, {})])]);
add('cap-zoom-spin', 'Zoom up spinning', CT, 'move', 50, 'none', [ch('A', [k(0, { size: 0, rz: -1 }), k(0.6, {}), k(1, {})])]);
add('cap-flip-in', 'Flip in (turn to face you)', CT, 'move', 40, 'none', [ch('A', [k(0, { ry: 0.25, light: 0.4 }), k(0.5, { light: 0.4 }), k(1, { light: 0.4 })])]);
add('cap-flip-in-x', 'Flip down into place', CT, 'move', 40, 'none', [ch('A', [k(0, { rx: 0.25, light: 0.4 }), k(0.5, { light: 0.4 }), k(1, { light: 0.4 })])]);
add('cap-tumble-in', 'Tumble in from the distance', CT, 'move', 60, 'none', [ch('A', [k(0, { rx: -1, ry: 1, z: 60 }), k(0.6, {}), k(1, {})])]);
add('cap-squeeze-open', 'Squeeze open', CT, 'move', 30, 'none', [ch('A', [k(0, { ax: 0 }), k(0.5, {}), k(1, {})])]);
add('cap-squeeze-shut', 'Squeeze shut', CT, 'move', 30, 'none', [ch('A', [k(0, {}), k(0.5, {}), k(1, { ax: 0 })])]);
add('cap-swing-in', 'Swing in on the left hinge', CT, 'move', 40, 'none', [ch('A', [k(0, { axX: -4, ry: -0.25, light: 0.4 }), k(0.6, { axX: -4, light: 0.4 }), k(1, { axX: -4, light: 0.4 })])]);
add('cap-roll-tilt', 'Tilted roll (space crawl)', CT, 'move', 150, 'none', [ch('A', [k(0, { rx: -0.2, y: -9, persp: 0.15 }, 'linear'), k(1, { rx: -0.2, y: 9, z: 30, persp: 0.15 })])], 'The caption tilted back and crawling away up the screen.');
add('cap-page-off', 'Page turn off', CT, 'move', 40, 'none', [ch('A', [k(0, { warpAngle: 0.875, light: 0.6 }), k(1, { warp: 1, warpAngle: 0.875, light: 0.6 })], 'pageturn')]);
add('cap-drop-shadow-in', 'Fly in with drop shadow', CT, 'move', 50, 'none', [ch('A', [k(0, { x: -10, shadow: 0.7 }), k(hold, { shadow: 0.7 }), k(1, { shadow: 0.7 })])]);
add('cap-zoom-away', 'Zoom away into the distance', CT, 'move', 40, 'none', [ch('A', [k(0, {}), k(1, { z: 120 })])]);
add('cap-spin-out', 'Spin out', CT, 'move', 40, 'none', [ch('A', [k(0, {}), k(1, { rz: 1, size: 0 })])]);
add('cap-bounce-in', 'Drop in and bounce', CT, 'move', 40, 'none', [ch('A', [k(0, { y: 7 }, 'linear'), k(0.35, {}, 'linear'), k(0.5, { y: 0.8 }, 'smooth'), k(0.65, {}, 'linear', true), k(0.75, { y: 0.25 }), k(0.85, {}, 'smooth', true), k(1, {})])], 'The caption drops in and bounces twice (linear falls, smooth rises, break keys at each bounce).');

// ---------- 14. Idents and loops ----------
const ID = 'Idents and loops';
add('loop-spin-y', 'Logo spin (on the upright)', ID, 'effect', 100, 'none', [ch('A', [k(0, { size: 0.6, light: 0.4 }, 'linear'), k(1, { size: 0.6, ry: 1, light: 0.4 })], 'none', { twoSided: false })], 'A steady turn, loops cleanly (last frame meets the first).');
add('loop-spin-z', 'Slow wheel spin', ID, 'effect', 100, 'none', [ch('A', [k(0, { size: 0.6 }, 'linear'), k(1, { size: 0.6, rz: -1 })])]);
add('loop-globe', 'Globe (picture on a turning ball)', ID, 'effect', 125, 'none', [ch('A', [k(0, { warp: 1, size: 2, light: 0.7, ax: -1 }, 'linear'), k(1, { warp: 1, size: 2, light: 0.7, ax: -1, ry: 1 })], 'sphere')], 'The picture wrapped on a ball, turning (the period spinning globe).');
add('loop-wobble', 'Gentle wobble', ID, 'effect', 100, 'none', [ch('A', [k(0, { size: 0.7 }), k(0.25, { size: 0.7, ry: 0.04, rx: 0.02 }), k(0.5, { size: 0.7 }), k(0.75, { size: 0.7, ry: -0.04, rx: -0.02 }), k(1, { size: 0.7 })])]);
add('loop-float', 'Float up and down', ID, 'effect', 100, 'none', [ch('A', [k(0, { size: 0.7 }), k(0.5, { size: 0.7, y: 0.4 }), k(1, { size: 0.7 })])]);
add('loop-pulse', 'Pulse (zoom in and out)', ID, 'effect', 50, 'none', [ch('A', [k(0, { size: 0.65 }), k(0.5, { size: 0.75 }), k(1, { size: 0.65 })])]);
add('loop-orbit', 'Orbit round a centre', ID, 'effect', 100, 'none', [ch('A', [k(0, { size: 0.35, axX: -6 }, 'linear'), k(1, { size: 0.35, axX: -6, rz: 1 })])], 'Turns about an axis moved off the picture, so it circles the screen.');
add('loop-flag', 'Flag wave (ripple)', ID, 'effect', 50, 'none', [ch('A', [k(0, { size: 0.8, warp: 0.6, warpRadius: 2.5, light: 0.6 }, 'linear'), k(1, { size: 0.8, warp: 0.6, warpRadius: 2.5, warpAngle: 1, light: 0.6 })], 'ripple')]);
add('loop-tumble', 'Endless tumble', ID, 'effect', 150, 'none', [ch('A', [k(0, { size: 0.5, light: 0.4 }, 'linear'), k(1, { size: 0.5, rx: 1, ry: 2, light: 0.4 })])]);
add('loop-cube', 'Spinning cube (A and B faces)', ID, 'effect', 100, 'black', [
  ch('A', [k(0, { axZ: 4, size: 0.5, light: 0.4 }, 'linear'), k(1, { axZ: 4, size: 0.5, ry: -1, light: 0.4 })]),
  ch('B', [k(0, { axZ: 4, size: 0.5, ry: 0.25, light: 0.4 }, 'linear'), k(1, { axZ: 4, size: 0.5, ry: -0.75, light: 0.4 })]),
], 'Two faces of a turning box.');

// ======== added 3 Dec 2026 (MolkeFKIC's stage 3): every family below is new; nothing above changed ========
// Sources: docs/dve/dve-research-and-effects-spec.md section 6 and docs/dve-spec.json (D.mirror, D.tile, D.strobe, D.colourise,
// D.light_angle, D.wipe_path). Two channels at most, as before (MolkeFKIC, 3 Dec: two channels are enough).

// ---------- 15. Mirrors and multi-image ----------
const MI = 'Mirrors and multi-image';
add('mirror-fold-h', 'Mirror fold, left to right', MI, 'effect', 50, 'none', [ch('A', [k(0, { mirrorH: 1 }), k(1, { mirrorH: 1 })])], 'The left half of the picture reflected onto the right, like folding a wet painting.');
add('mirror-fold-v', 'Mirror fold, top to bottom', MI, 'effect', 50, 'none', [ch('A', [k(0, { mirrorV: 1 }), k(1, { mirrorV: 1 })])], 'The top half reflected onto the bottom.');
add('mirror-quad', 'Four-way mirror', MI, 'effect', 50, 'none', [ch('A', [k(0, { mirrorH: 1, mirrorV: 1 }), k(1, { mirrorH: 1, mirrorV: 1 })])], 'The top-left quarter mirrored into all four corners.');
add('mirror-spin', 'Mirror spin (loops)', MI, 'effect', 100, 'none', [ch('A', [k(0, { mirrorH: 1, mirrorV: 1, size: 0.75 }, 'linear'), k(1, { mirrorH: 1, mirrorV: 1, size: 0.75, rz: 1 })])], 'A four-way mirror turning slowly: a loading emblem or a title backing.');
add('mirror-zoom-in', 'Mirror zooms up', MI, 'transition', 40, 'A', [ch('B', [k(0, { mirrorH: 1, size: 0, rz: -0.5 }), k(0.7, { mirrorH: 1 }), k(1, {}, 'hold')])], 'B zooms up as a mirror fold, then snaps whole.');
add('mirror-door', 'Mirror doors open', MI, 'transition', 35, 'B', [
  ch('A', [k(0, { cropR: 0, axX: -4, light: 0.5 }), k(1, { cropR: 0, axX: -4, ry: -0.25, light: 0.5 })]),
  ch('A', [k(0, { cropL: 0, axX: 4, mirrorH: 1, light: 0.5 }), k(1, { cropL: 0, axX: 4, ry: 0.25, mirrorH: 1, light: 0.5 })]),
], 'A splits into two mirror-image doors that swing open on B.');
add('mirror-tumble', 'Mirror tumble (loops)', MI, 'effect', 125, 'none', [ch('A', [k(0, { mirrorH: 1, mirrorV: 1, size: 0.5, light: 0.4 }, 'linear'), k(1, { mirrorH: 1, mirrorV: 1, size: 0.5, rx: 1, ry: 1, light: 0.4 })])]);
for (const n of [2, 3, 4]) add(`multi-${n}`, `Multi-image, ${n} x ${n}`, MI, 'effect', 50, 'none', [ch('A', [k(0, { tile: n }), k(1, { tile: n })])], `The picture repeated ${n} times across and ${n} times down.`);
add('multi-build', 'Picture multiplies (1, 4, 9, 16)', MI, 'effect', 50, 'none', [ch('A', [k(0, {}, 'hold'), k(0.25, { tile: 2 }, 'hold'), k(0.5, { tile: 3 }, 'hold'), k(0.75, { tile: 4 }, 'hold'), k(1, { tile: 4 })])], 'Steps from one picture to sixteen, a quarter of a second each.');
add('multi-out', 'Multiply away to B', MI, 'transition', 40, 'B', [ch('A', [k(0, {}, 'hold'), k(0.2, { tile: 2 }, 'hold'), k(0.4, { tile: 3 }, 'hold'), k(0.6, { tile: 4 }), k(1, { tile: 4, size: 0, rz: 0.5 })])], 'A multiplies into a wall of pictures that spins away.');
add('multi-wall-fly', 'Wall of pictures flies in', MI, 'move', 40, 'none', [ch('A', [k(0, { tile: 3, size: 0.6, x: -9, ry: 0.15, light: 0.4 }), k(0.6, { tile: 3, size: 0.6, ry: -0.05, light: 0.4 }), k(1, { tile: 3, size: 0.6, light: 0.4 })])], 'A 3 x 3 wall of the picture swings in and settles.');
add('multi-spin', 'Multi-image spin (loops)', MI, 'effect', 100, 'none', [ch('A', [k(0, { tile: 3, size: 0.7 }, 'linear'), k(1, { tile: 3, size: 0.7, rz: -1 })])]);
add('multi-zoom-back', 'Zoom back into a wall', MI, 'effect', 50, 'none', [ch('A', [k(0, { tile: 1 }, 'hold'), k(0.3, { tile: 4, size: 4 }), k(1, { tile: 4, size: 1 })])], 'The picture jumps to a 4 x 4 wall seen close up, then pulls back to show it all.');
add('mirror-pip', 'Mirror box in the corner', MI, 'move', 30, 'A', [ch('B', [k(0, { ...{ size: 0.38, border: 0.12, borderR: 0.92, borderG: 0.92, borderB: 0.92, shadow: 0.6 }, x: 6.5, y: 1.55, mirrorH: 1 }), k(1, { size: 0.38, border: 0.12, borderR: 0.92, borderG: 0.92, borderB: 0.92, shadow: 0.6, x: 2.15, y: 1.55, mirrorH: 1 })])]);

// ---------- 16. Strobe moves (the jerky replay look: the move steps every few fields) ----------
const STR = 'Strobe moves';
for (const id of ['push-l', 'slide-on-r', 'zoom-in-centre', 'zoom-out-centre', 'spin-out-2', 'spin-in-2', 'tumble-in', 'flip-h', 'cube-left', 'pip-fly-br']) {
  const src = L.find((p) => p.id === id)!;
  for (const n of [3, 6]) {
    const chans = src.channels.map((c) => ({ ...c, keys: c.keys.map((kk) => ({ ...kk, s: { ...kk.s, strobe: n } })) }));
    add(`strobe-${n}-${id}`, `${src.name}, strobe ${n}`, STR, src.kind, src.fields / 2, src.bg, chans, `${src.about || src.name} The move steps every ${n} fields and holds in between (${n === 3 ? 'about 17' : 'about 8'} steps a second).`, src.wipe || src.mix ? {} : { ...(src.sourceMode ? { sourceMode: src.sourceMode } : {}) });
  }
}
add('strobe-fly-trails', 'Strobed fly with trails', STR, 'move', 50, 'A', [ch('B', [k(0, { size: 0.35, x: -7, y: -2, trails: 0.75, strobe: 4, border: 0.1 }), k(1, { size: 0.35, x: 7, y: 2, trails: 0.75, strobe: 4, border: 0.1 })])], 'A box steps across leaving a staircase of fading copies.');
add('strobe-cap-in', 'Caption strobes in', STR, 'move', 50, 'none', [ch('A', [k(0, { x: -9, strobe: 4 }), k(0.45, { strobe: 4 }), k(1, { strobe: 4 })])]);

// ---------- 17. Colour washes and tints ----------
const CW = 'Colour washes and tints';
const WASHES: [string, string, [number, number, number]][] = [
  ['sepia', 'sepia', [0.9, 0.65, 0.35]], ['night', 'night blue', [0.25, 0.4, 0.9]], ['magenta', 'strap magenta', [0.67, 0, 0.33]],
  ['green', 'bottle green', [0.1, 0.6, 0.25]], ['gold', 'gold', [1, 0.67, 0]], ['purple', 'broadcast purple', [0.67, 0, 1]],
];
for (const [id, name, [r, gg, b]] of WASHES) {
  const c = { colR: r, colG: gg, colB: b };
  add(`wash-${id}`, `Wash to ${name}`, CW, 'effect', 50, 'none', [ch('A', [k(0, { ...c }), k(1, { ...c, colourise: 1 })])], `The picture keeps its light and shade but turns all ${name}.`);
}
add('wash-dissolve', 'Sepia dissolve (flashback)', CW, 'transition', 50, 'none', [
  ch('B', [k(0, { colourise: 1, defocus: 6 }), k(1, { colourise: 1 })]),
  ch('A', [k(0, {}), k(1, { colourise: 1, defocus: 6, opacity: 0 })]),
], 'A turns sepia and soft as B comes in sepia: the "remember when" mix.');
add('wash-pulse', 'Colour pulse (loops)', CW, 'effect', 50, 'none', [ch('A', [k(0, { colR: 0.67, colG: 0, colB: 1 }), k(0.5, { colR: 0.67, colG: 0, colB: 1, colourise: 0.8 }), k(1, { colR: 0.67, colG: 0, colB: 1 })])]);
add('wash-flash', 'Colour flash', CW, 'effect', 12, 'none', [ch('A', [k(0, {}, 'hold'), k(0.2, { colourise: 1, colR: 1, colG: 1, colB: 0 }, 'hold'), k(0.6, {}, 'hold'), k(1, {})])], 'A yellow-washed frame or two, as a hit.');
add('wash-flashback', 'Flashback (sepia, strobe, trails)', CW, 'effect', 75, 'none', [ch('A', [k(0, { colourise: 1, strobe: 4, trails: 0.6, size: 0.9 }), k(1, { colourise: 1, strobe: 4, trails: 0.6, size: 1.05, rz: 0.01 })])]);
add('wash-mono-to-colour', 'Black and white to colour', CW, 'effect', 50, 'none', [ch('A', [k(0, { mono: 1 }), k(1, {})])]);
add('wash-negative-blue', 'Blue negative', CW, 'effect', 50, 'none', [ch('A', [k(0, { negative: 1, colourise: 0.7, colR: 0.2, colG: 0.4, colB: 1 }), k(1, { negative: 1, colourise: 0.7, colR: 0.2, colG: 0.4, colB: 1 })])]);

// ---------- 18. Light and shadow ----------
const LS = 'Light and shadow';
const card: S = { size: 0.6, shadow: 0.7, shadowSoft: 0.15 };
add('shadow-flyby', 'Shadow fly-by', LS, 'effect', 75, 'none', [ch('A', [k(0, { ...card, shadowX: -1.2, shadowY: -0.3 }, 'linear'), k(1, { ...card, shadowX: 1.2, shadowY: -0.3 })])], 'The picture stays still while its shadow sweeps across behind it, as if the light moved.');
add('shadow-lands', 'Lands with its shadow', LS, 'move', 40, 'A', [ch('B', [k(0, { ...card, size: 0.9, shadowX: 0.9, shadowY: -0.9, shadowSoft: 0.5, opacity: 0 }), k(0.6, { ...card, size: 0.62 }), k(1, { ...card })])], 'A box drops onto the screen from above you: its shadow closes in and sharpens as it lands.');
add('shadow-lift', 'Lifts off with its shadow', LS, 'move', 40, 'A', [ch('B', [k(0, { ...card }), k(0.4, { ...card, size: 0.62 }), k(1, { ...card, size: 0.9, shadowX: 0.9, shadowY: -0.9, shadowSoft: 0.5, opacity: 0 })])]);
add('light-sweep', 'Light sweeps a turned picture', LS, 'effect', 75, 'none', [ch('A', [k(0, { size: 0.8, ry: 0.12, rx: -0.04, light: 0.8, lightAz: -0.2 }, 'linear'), k(1, { size: 0.8, ry: 0.12, rx: -0.04, light: 0.8, lightAz: 0.2 })])], 'A turned picture with a light moving across it: it brightens as the light faces it.');
add('light-door', 'Door opens into the light', LS, 'transition', 30, 'B', [ch('A', [k(0, { axX: -4, light: 0.8, lightAz: -0.15 }), k(1, { axX: -4, ry: -0.25, light: 0.8, lightAz: -0.15 })])], 'A swings open, lit from the left so it darkens as it turns away.');
add('light-cube', 'Cube lit from above', LS, 'transition', 35, 'black', [
  ch('A', [k(0, { axZ: 3 }), k(0.5, { axZ: 3, rx: 0.125, size: 0.7, light: 0.7, lightEl: 0.15 }), k(1, { axZ: 3, rx: 0.25, light: 0.7, lightEl: 0.15 })]),
  ch('B', [k(0, { axZ: 3, rx: -0.25, light: 0.7, lightEl: 0.15 }), k(0.5, { axZ: 3, rx: -0.125, size: 0.7, light: 0.7, lightEl: 0.15 }), k(1, { axZ: 3 })]),
], 'The cube tumbles under a light from above: the top face bright, the front face dimming.');
add('shadow-float', 'Floating box with shadow (loops)', LS, 'effect', 100, 'none', [ch('A', [k(0, { ...card }), k(0.5, { ...card, y: 0.3, size: 0.63, shadowX: 0.3, shadowY: -0.45, shadowSoft: 0.25 }), k(1, { ...card })])], 'Bobs gently up and down; the shadow drops away as it rises.');
add('shadow-logo-turn', 'Logo turn with shadow (loops)', LS, 'effect', 100, 'none', [ch('A', [k(0, { size: 0.55, light: 0.4, shadow: 0.6, shadowSoft: 0.2 }, 'linear'), k(1, { size: 0.55, ry: 1, light: 0.4, shadow: 0.6, shadowSoft: 0.2 })])]);
add('shadow-cap-in', 'Caption in, shadow catches up', LS, 'move', 50, 'none', [ch('A', [k(0, { x: -10, shadow: 0.7, shadowX: -1.5, shadowY: 0 }), k(0.45, { shadow: 0.7, shadowX: 0.4, shadowY: -0.1 }), k(0.7, { shadow: 0.7, shadowX: 0.15, shadowY: -0.15 }), k(1, { shadow: 0.7, shadowX: 0.15, shadowY: -0.15 })])]);
add('light-spin-down', 'Spin down under a light', LS, 'move', 50, 'none', [ch('A', [k(0, { size: 0, rz: 1, ry: 0.25, light: 0.8, lightAz: 0.12 }), k(0.7, { light: 0.8, lightAz: 0.12 }), k(1, { light: 0.8, lightAz: 0.12 })])]);

// ---------- 19. Wipes that move (the positioner moved during the wipe) ----------
const WM = 'Wipes that move';
type WK = { t: number; x: number; y: number; angle: number; aspect: number };
const wk = (t: number, x: number, y: number, angle = 0, aspect = 1): WK => ({ t, x, y, angle, aspect });
const mw = (id: string, name: string, w: Partial<WipeSettings>, path: WK[], frames = 30, about = '') =>
  add(id, name, WM, 'transition', frames, 'A', [], about || 'A mixer wipe whose centre moves while it opens, as the operator swung the joystick.', { wipe: { ...WIPE_DEFAULT, ...w, path } });
mw('wm-iris-follow', 'Iris follows from the top left', { code: 119, border: 0.03, borderRGB: WHITE }, [wk(0, -3, 2), wk(1, 0, 0)]);
mw('wm-iris-across', 'Iris travels across', { code: 119, soft: 0.06 }, [wk(0, -3.5, 0), wk(1, 3.5, 0)]);
mw('wm-iris-zigzag', 'Iris zig-zags', { code: 119, border: 0.03, borderRGB: GOLD }, [wk(0, -3, 2), wk(0.33, 2, 1), wk(0.66, -2, -1), wk(1, 0, 0)], 40);
mw('wm-box-fly', 'Box opens from the bottom right', { code: 101, border: 0.04, borderRGB: WHITE }, [wk(0, 3.5, -2.5), wk(1, 0, 0)]);
mw('wm-box-spin', 'Box turns as it opens', { code: 101, border: 0.03, borderRGB: WHITE }, [wk(0, 0, 0, 0), wk(1, 0, 0, 0.25)]);
mw('wm-diamond-down', 'Diamond drops to the centre', { code: 102, border: 0.04, borderRGB: BLUE }, [wk(0, 0, 2.6), wk(1, 0, 0)]);
mw('wm-star-spin', 'Star spins open', { code: 128, border: 0.04, borderRGB: GOLD }, [wk(0, 0, 0, 0), wk(1, 0, 0, 0.5)], 40);
mw('wm-heart-rise', 'Heart rises', { code: 130, soft: 0.05 }, [wk(0, 0, -2.5), wk(1, 0, 0)]);
mw('wm-oval-round', 'Wide oval rounds out', { code: 119, soft: 0.08 }, [wk(0, 0, 0, 0, 3), wk(1, 0, 0, 0, 1)]);
mw('wm-bar-tilt', 'Bar tilts as it crosses', { code: 1, soft: 0.04 }, [wk(0, 0, 0, -0.06), wk(1, 0, 0, 0.06)]);
mw('wm-clock-wander', 'Clock from a moving centre', { code: 201, border: 0.02, borderRGB: WHITE }, [wk(0, -2, 1.5), wk(1, 1, -0.5)], 50);
mw('wm-circle-corners', 'Circle corner to corner', { code: 119, border: 0.03, borderRGB: WHITE }, [wk(0, -3.5, 2.5), wk(0.5, 3, 2), wk(1, 0, 0)], 40);
mw('wm-stars-drift', 'Many stars drift', { code: 127, replicate: 3, border: 0.02, borderRGB: GOLD }, [wk(0, -1, 0.5, 0), wk(1, 1, -0.5, 0.1)], 40);
mw('wm-box-squash', 'Box from a flat line', { code: 101, soft: 0.04 }, [wk(0, 0, 0, 0, 4), wk(1, 0, 0, 0, 1)]);

// ---------- 20. Caption straps (the lower third only: put the CAPTION page on A) ----------
const CS = 'Caption straps';
const ST: S = { cropT: -0.95, cropB: -2.35 };           // the lower-third band of a 4:3 caption page (units)
const SC = { axY: -1.65 };                              // its middle, for squeezes and flips
const strap = (id: string, name: string, keys: Keyframe[], frames = 50, about = '', warp: WarpShape = 'none') =>
  add(id, name, CS, 'move', frames, 'none', [ch('A', keys, warp)], about || 'A lower-third strap (the band from the caption page) coming on or going off. Put the CAPTION page on picture A.');
strap('strap-wipe-on-l', 'Strap wipes on from the left', [k(0, { ...ST, cropR: -4 }), k(0.4, { ...ST }), k(1, { ...ST })], 50, 'The strap is uncovered left to right (a crop wipe).');
strap('strap-wipe-on-r', 'Strap wipes on from the right', [k(0, { ...ST, cropL: 4 }), k(0.4, { ...ST }), k(1, { ...ST })]);
strap('strap-wipe-off-l', 'Strap wipes off to the left', [k(0, { ...ST }), k(0.6, { ...ST }), k(1, { ...ST, cropR: -4 })]);
strap('strap-wipe-off-r', 'Strap wipes off to the right', [k(0, { ...ST }), k(0.6, { ...ST }), k(1, { ...ST, cropL: 4 })]);
strap('strap-open-centre', 'Strap opens from the centre', [k(0, { ...ST, cropL: 0, cropR: 0 }), k(0.4, { ...ST }), k(1, { ...ST })]);
strap('strap-close-centre', 'Strap closes to the centre', [k(0, { ...ST }), k(0.6, { ...ST }), k(1, { ...ST, cropL: 0, cropR: 0 })]);
strap('strap-squeeze-on', 'Strap squeezes open', [k(0, { ...ST, ...SC, ay: 0 }), k(0.35, { ...ST, ...SC }), k(1, { ...ST, ...SC })]);
strap('strap-squeeze-off', 'Strap squeezes shut', [k(0, { ...ST, ...SC }), k(0.65, { ...ST, ...SC }), k(1, { ...ST, ...SC, ay: 0 })]);
strap('strap-flip-on', 'Strap flips down into place', [k(0, { ...ST, ...SC, rx: 0.25, light: 0.4 }), k(0.4, { ...ST, ...SC, light: 0.4 }), k(1, { ...ST, ...SC, light: 0.4 })]);
strap('strap-flip-off', 'Strap flips away', [k(0, { ...ST, ...SC, light: 0.4 }), k(0.6, { ...ST, ...SC, light: 0.4 }), k(1, { ...ST, ...SC, rx: -0.25, light: 0.4 })]);
strap('strap-fly-on-l', 'Strap flies on from the left', [k(0, { ...ST, x: -9 }), k(0.4, { ...ST }), k(1, { ...ST })]);
strap('strap-fly-on-r', 'Strap flies on from the right', [k(0, { ...ST, x: 9 }), k(0.4, { ...ST }), k(1, { ...ST })]);
strap('strap-fly-off-l', 'Strap flies off to the left', [k(0, { ...ST }), k(0.6, { ...ST }), k(1, { ...ST, x: -9 })]);
strap('strap-push-up', 'Strap rises from the bottom', [k(0, { ...ST, y: -2 }), k(0.4, { ...ST }), k(1, { ...ST })]);
strap('strap-spin-on', 'Strap spins round to face you', [k(0, { ...ST, ...SC, ry: 0.5, light: 0.4 }), k(0.45, { ...ST, ...SC, light: 0.4 }), k(1, { ...ST, ...SC, light: 0.4 })]);
strap('strap-strobe-on', 'Strap strobes on', [k(0, { ...ST, x: -9, strobe: 4 }), k(0.45, { ...ST, strobe: 4 }), k(1, { ...ST, strobe: 4 })]);
strap('strap-shadow-on', 'Strap flies on with a shadow', [k(0, { ...ST, x: 9, shadow: 0.7 }), k(0.4, { ...ST, shadow: 0.7 }), k(1, { ...ST, shadow: 0.7 })]);
strap('strap-page-off', 'Strap page turns off', [k(0, { ...ST, warpAngle: 0.5, light: 0.6, warpRadius: 0.3 }), k(0.5, { ...ST, warpAngle: 0.5, light: 0.6, warpRadius: 0.3 }), k(1, { ...ST, warp: 1, warpAngle: 0.5, light: 0.6, warpRadius: 0.3 })], 50, 'The strap curls off to the left like a page.', 'pageturn');

// ---------- MODERN EXTRAS (3 Dec 2026, MolkeFKIC: "if there are more modern effects, get them, but clearly state them") ----------
// Not period: modern transitions from the gl-transitions collection (MIT, each by its own author; licence in
// src/dve/modern/LICENCE-gl-transitions.txt), drawn by the graphics card (src/dve/glx.ts). They all live in families
// whose names start "Modern extras", after every period family, so the library never mixes the two.
export interface ModernInfo { name: string; label: string; family: string; author: string; license: string; description: string; tags: string[]; preview: number;
  params: Record<string, { type: string; default: number | number[] | boolean; min?: number; max?: number; step?: number; color?: boolean; description?: string }> }
export const MODERN: ModernInfo[] = (MODERN_CATALOG as unknown as { transitions: ModernInfo[] }).transitions;
const kebab = (s: string) => s.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase();
for (const m of MODERN) L.push({ id: `modern-${kebab(m.name)}`, name: m.label, category: `Modern extras: ${m.family}`, kind: 'transition', fields: 50, bg: 'B', channels: [],
  about: `${m.description} MODERN EXTRA (gl-transitions "${m.name}" by ${m.author}, ${m.license}).`, glx: { name: m.name } });
export const modernInfo = (name: string) => MODERN.find((m) => m.name === name);
// luma wipes made by our own code (src/dve/lumas.ts): the new picture comes through the dark parts first
for (const l of LUMAS) L.push({ id: `luma-${l.id}`, name: l.name, category: 'Modern extras: Luma wipes', kind: 'transition', fields: 50, bg: 'A', channels: [],
  about: `${l.about} MODERN EXTRA: a luma wipe (one grey picture decides where the new picture comes through first). Our own shape.`,
  wipe: { ...WIPE_DEFAULT, code: 1, luma: l.id, soft: /noise|blocks|scanlines|shards/.test(l.id) ? 0.02 : 0.08 } });

export const LIBRARY: DvePreset[] = L;
export const CATEGORIES: string[] = [...new Set(L.map((p) => p.category))];
/** Your saved effects (the DVE tab's My effects), so the EDIT tab can use them too (stage 4, 3 Dec 2026). */
let mineRaw: string | null = null, mineList: DvePreset[] = [];
export function myEffects(): DvePreset[] {
  try {
    const raw = typeof localStorage === 'undefined' ? null : localStorage.getItem('fkic.dve.mine');
    if (raw !== mineRaw) { mineRaw = raw; const v = raw ? JSON.parse(raw) : []; mineList = Array.isArray(v) ? v : []; }
  } catch { mineList = []; }
  return mineList;
}
export const dvePreset = (id: string): DvePreset | undefined => L.find((p) => p.id === id) ?? (/^(my|file)-/.test(id) ? myEffects().find((p) => p.id === id) : undefined);
