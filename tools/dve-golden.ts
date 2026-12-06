// DVE golden outputs: pins what the DVE engine draws, so later interface and speed work can't move it by accident
// (MolkeFKIC's rule, 2 Dec 2026, applied to the DVE tab too). Renders a fixed set of library effects at fixed moments on
// the two test pictures and compares them with docs/dve/golden.json. The TV Chain's own golden check is separate and
// untouched (npm run test:golden).
//
// Run: npm run test:dve               (fails if any output moved)
//      npm run test:dve -- --add      (records ONLY cases that have nothing recorded yet: new effects; old ones untouched)
//      npm run test:dve -- --record   (ONLY for a deliberate change to the DVE maths, noted for MolkeFKIC)
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dvePreset, LIBRARY } from '../src/dve/library';
import { renderDve, renderFrame } from '../src/dve/engine';
import { applyEase, applyBehaviour } from '../src/dve/helpers';
import { packLuma } from '../src/dve/lumas';
import { switchTimes } from '../src/dve/lumaexport';
import { WIPE_DEFAULT } from '../src/dve/types';
import { testPictures } from '../src/dve/testpics';
import type { KeyPlanes } from '../src/chain/extras/caption';

const FILE = 'docs/dve/golden.json';
const record = process.argv.includes('--record'), addNew = process.argv.includes('--add');
const { a, b } = testPictures();
const CASES: [string, number][] = [
  ['mix-25', 0.4], ['nam-25', 0.5], ['dip-black-25', 0.3], ['wipe-1', 0.5], ['wipe-119', 0.6], ['wipe-201', 0.3], ['wipe-310', 0.45],
  ['fw-border-circle', 0.5], ['fw-wavy-bar', 0.5], ['fw-rep-stars', 0.5], ['zoom-out-tl', 0.6], ['push-r', 0.5], ['flip-h', 0.4],
  ['spin-out-2', 0.5], ['door-open-left', 0.5], ['cube-left', 0.5], ['page-br', 0.4], ['roll-t', 0.5], ['ball-away', 0.6],
  ['ring-out', 0.5], ['barrel-spin', 0.6], ['ripple-out', 0.4], ['burst-out', 0.5], ['split-4', 0.5], ['tear-v', 0.6],
  ['pip-shrink-br', 0.7], ['mosaic-dissolve', 0.3], ['defocus-dissolve', 0.5], ['posterise-steps', 0.6], ['solarise-sweep', 0.5],
  ['trails-spin', 0.5], ['field-freeze-look', 0.5], ['cap-zoom-spin', 0.3], ['cap-roll-tilt', 0.5], ['loop-globe', 0.25], ['loop-cube', 0.4],
  // added 3 Dec 2026 (stage 3: mirror, multi-image, strobe, colour wash, light direction, moving wipes, straps)
  ['mirror-quad', 0.5], ['mirror-door', 0.5], ['multi-3', 0.5], ['multi-out', 0.7], ['strobe-6-push-l', 0.37], ['strobe-3-cube-left', 0.52],
  ['wash-sepia', 0.8], ['wash-dissolve', 0.5], ['shadow-flyby', 0.3], ['light-sweep', 0.6], ['light-cube', 0.5], ['wm-iris-zigzag', 0.5],
  ['wm-star-spin', 0.6], ['strap-flip-on', 0.2], ['strap-page-off', 0.8],
  // added 3 Dec 2026 (stage 4: MODERN EXTRAS luma wipes, our own shapes)
  ['luma-clouds', 0.5], ['luma-blocks', 0.4], ['luma-hexes', 0.6], ['luma-spiral', 0.5], ['luma-heart', 0.45],
];
function print(o: KeyPlanes) {
  const n = o.w * o.h, q = new Uint16Array(n * 4);
  for (let i = 0; i < n; i++) { q[i * 4] = Math.round(Math.min(1, Math.max(0, o.r[i])) * 65535); q[i * 4 + 1] = Math.round(Math.min(1, Math.max(0, o.g[i])) * 65535); q[i * 4 + 2] = Math.round(Math.min(1, Math.max(0, o.b[i])) * 65535); q[i * 4 + 3] = Math.round(o.a[i] * 65535); }
  const hash = createHash('sha256').update(new Uint8Array(q.buffer)).digest('hex');
  let sum = 0; for (let i = 0; i < q.length; i++) sum += q[i];
  return { hash, mean: +(sum / q.length / 65535).toFixed(6) };
}
const t0 = Date.now();
const old: Record<string, { hash: string; mean: number }> = (() => { try { return JSON.parse(readFileSync(FILE, 'utf8')).cases; } catch { return {}; } })();
const out: Record<string, { hash: string; mean: number }> = {};
let fails = 0;
const check = (key: string, o: KeyPlanes) => {
  out[key] = print(o);
  if (record) return;
  const w = old[key];
  if (!w && addNew) { console.log(`ADDED ${key}`); return; }
  if (!w) { console.log(`FAIL  ${key}: nothing recorded`); fails++; return; }
  if (w.hash === out[key].hash) console.log(`PASS  ${key}`);
  else if (Math.abs(w.mean - out[key].mean) < 2e-6) console.log(`PASS  ${key} (bytes differ by rounding only, mean ${out[key].mean})`);
  else { console.log(`FAIL  ${key}: mean ${w.mean} -> ${out[key].mean}`); fails++; }
};
for (const [id, t] of CASES) {
  const p = dvePreset(id);
  if (!p) { console.log(`FAIL  ${id}: not in the library`); fails++; continue; }
  check(`${id} @ ${t}`, renderDve(p, t, a, b));
}
check('push-r frame 6 of 25, interlaced', renderFrame(dvePreset('push-r')!, 6, 25, a, b, true));
check('cap-fly-in-l alone (key only), 0.2', renderDve(dvePreset('cap-fly-in-l')!, 0.2, a, null));
// the helpers write ordinary keys: an overshoot and a behaviour on known effects must stay the same keys forever
{
  const p = structuredClone(dvePreset('cap-fly-in-l')!); applyEase(p.channels[0].keys, 0, 'bounce');
  check('cap-fly-in-l with a bounce, 0.4', renderDve(p, 0.4, a, null));
  const q = structuredClone(dvePreset('loop-float')!); q.channels[0].keys = applyBehaviour(q.channels[0].keys, 'orbit', 0.5, 2);
  check('loop-float with an orbit, 0.3', renderDve(q, 0.3, a, null));
}
// stage 4: your own luma picture carried in the effect, and one-picture wipe exports (fixed and moving)
{
  const g = new Uint8Array(32 * 24); for (let y = 0; y < 24; y++) for (let x = 0; x < 32; x++) g[y * 32 + x] = Math.round(((x + y * 2) / 77) * 255);
  check('own luma picture, 0.5', renderDve({ ...dvePreset('wipe-1')!, wipe: { ...WIPE_DEFAULT, lumaPic: packLuma(32, 24, g), soft: 0.05 } }, 0.5, a, b));
  const asPlanes = (v: Float32Array, w: number, h: number): KeyPlanes => ({ w, h, r: v, g: v, b: v, a: new Float32Array(w * h).fill(1) });
  check('one-picture wipe: iris 119, 4:3', asPlanes(switchTimes(dvePreset('wipe-119')!.wipe!, 384, 288), 384, 288));
  check('one-picture wipe: clock 201, 16:9', asPlanes(switchTimes(dvePreset('wipe-201')!.wipe!, 320, 180, true), 320, 180));
  check('one-picture wipe: moving iris', asPlanes(switchTimes(dvePreset('wm-iris-zigzag')!.wipe!, 192, 144), 192, 144));
}
// every effect in the library must draw without errors or NaN at three moments
// (the Modern extras are drawn by the graphics card, so they are checked in the browser: tools/check-modern.mjs)
let bad = 0;
const PERIOD = LIBRARY.filter((p) => !p.glx);
for (const p of PERIOD) for (const t of [0, 0.5, 1]) {
  const o = renderDve(p, t, a, b);
  for (let i = 0; i < o.a.length; i += 97) if (!(o.a[i] >= 0 && o.a[i] <= 1.0001) || Number.isNaN(o.r[i])) { bad++; console.log(`FAIL  ${p.id} @ ${t}: bad value`); break; }
}
if (bad) fails += bad;
const secs = ((Date.now() - t0) / 1000).toFixed(1);
if (record || (addNew && !fails)) {
  if (addNew) for (const [k2, v] of Object.entries(old)) if (!out[k2]) out[k2] = v;
  writeFileSync(FILE, JSON.stringify({ note: 'Recorded DVE engine outputs. Re-record only for a deliberate change to the DVE maths (npm run test:dve -- --record).', recorded: new Date().toISOString(), cases: out }, null, 1) + '\n');
  console.log(`Recorded ${Object.keys(out).length} DVE outputs (${secs} s); all ${PERIOD.length} effects drew cleanly (the ${LIBRARY.length - PERIOD.length} graphics-card modern transitions: npm run test:modern).`);
} else {
  console.log(`\n${Object.keys(out).length - fails} of ${Object.keys(out).length} DVE outputs match; ${PERIOD.length} effects drawn at 0, 0.5, 1 (modern transitions: npm run test:modern) (${secs} s).`);
  if (fails) process.exit(1);
}
