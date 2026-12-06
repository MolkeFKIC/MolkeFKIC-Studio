// TV Chain M5: fit a Unity look to the TV chain, by measurement.
//
// The target is each capture rendered through the exact chain (Studio master or Home TV, at the given exposure). The
// candidate is the same capture through the Unity model with the look file's settings. The fit moves a few of the
// look's settings until the Unity model's picture is as close as it gets to the chain's (mean CIEDE2000, pixel by
// pixel, on the framed 768 x 576 pictures), then reports every Look Lab number for both and writes the fitted look file.
//
//   npm run fit:look -- --captures DIR --look FILE.look.json [--lut LUT.png] [--path studio|home] [--ev 0.7]
//                       [--out DIR] [--fit] [--scale 0.5] [--params cameraExposure,kneeSlope,...] [--no-tube] [--component]
//
// --ev is the exposure trim for BOTH sides (the chain's exposure, and the Unity camera exposure the fit starts from).
import { readFileSync, writeFileSync, readdirSync, mkdirSync } from 'node:fs';
import { SpecTable, Spec } from '../src/chain/spec';
import { render } from '../src/chain/engine';
import { defaults, Path, ChainSettings } from '../src/chain/settings';
import { readExr, LinearImage } from '../src/chain/exr';
import { toRgb8, sceneView } from '../src/chain/display';
import { toFrame } from '../src/chain/camera';
import { readLookFile, unityModel, UnityLook } from '../src/chain/unitymodel';
import { fromStrip } from '../src/chain/lut';
import { measure, average, report, deltaE, MetricSet } from '../src/chain/lookmetrics';
import { png, readPng } from './png';

const args = process.argv.slice(2);
const opt = (k: string) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : undefined; };
const capDir = opt('--captures'), lookPath = opt('--look');
if (!capDir || !lookPath) { console.log('usage: npm run fit:look -- --captures DIR --look FILE.look.json [--lut LUT.png] [--path studio|home] [--ev 0.7] [--out DIR] [--fit]'); process.exit(2); }
const out = opt('--out') ?? 'fit-out', path = (opt('--path') ?? 'studio') as Path, ev = Number(opt('--ev') ?? 0), scale = Number(opt('--scale') ?? 0.5);
mkdirSync(out, { recursive: true });
const spec = new SpecTable(JSON.parse(readFileSync('docs/tv-chain-spec.json', 'utf8')) as Spec);
const lookJson = JSON.parse(readFileSync(lookPath, 'utf8'));
const lutFile = opt('--lut');
const lut = lutFile ? (() => { const p = readPng(readFileSync(lutFile)); return fromStrip(p.data, p.width, p.height); })() : null;

/** Box-average a capture down (the fit runs at half size for speed; the report runs at full size). */
function shrink(img: LinearImage, s: number): LinearImage {
  if (s >= 1) return img;
  const f = Math.round(1 / s), w = Math.floor(img.width / f), h = Math.floor(img.height / f);
  const pl = [img.r, img.g, img.b].map((src) => {
    const d = new Float32Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let a = 0; for (let yy = 0; yy < f; yy++) for (let xx = 0; xx < f; xx++) a += src[(y * f + yy) * img.width + x * f + xx];
      d[y * w + x] = a / (f * f);
    }
    return d;
  });
  return { ...img, width: w, height: h, r: pl[0], g: pl[1], b: pl[2] };
}

const set: ChainSettings = defaults(spec, path);
set.exposureEV = ev;
// --no-tube: compare with the decoded signal itself (what a DVD of the programme holds), not with light off a picture tube
if (args.includes('--no-tube')) set.on.M = false;
// --component: the studio master watched in component (no PAL encode and decode, so no dot pattern), as a DVD made from it
if (args.includes('--component')) set.on.H = false;
const files = readdirSync(capDir).filter((f) => /\.exr$/i.test(f)).sort();
const caps: { name: string; full: LinearImage; small: LinearImage; target: Uint8ClampedArray; tset: MetricSet }[] = [];
for (const f of files) {
  const b = readFileSync(`${capDir}/${f}`);
  const img = await readExr(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer, f);
  const r = await render({ kind: 'linear', img }, structuredClone(set), spec);
  const t8 = toRgb8(r.after), name = f.replace(/\.exr$/i, '');
  writeFileSync(`${out}/${name}_chain.png`, png(t8));
  caps.push({ name, full: img, small: shrink(img, scale), target: t8.data, tset: measure(t8.data, t8.width, t8.height, `Chain: ${name}`) });
  console.log(`chain ${name} done`);
}

const frame = (img: LinearImage) => toRgb8(sceneView(toFrame(img, { ...set, exposureEV: 0 }), set.on.M ? set.M.overscan : 0));
function runModel(look: UnityLook, full: boolean) {
  let de = 0; const sets: MetricSet[] = [], pics: Uint8ClampedArray[] = [];
  for (const c of caps) {
    const u = frame(unityModel(full ? c.full : c.small, look, lut).out);
    const d = deltaE(c.target, u.data, u.width, u.height);
    de += d.deltaE2000Mean;
    if (full) { sets.push({ ...measure(u.data, u.width, u.height, `Unity: ${c.name}`), }); pics.push(u.data); }
  }
  return { de: de / caps.length, sets, pics };
}

// the settings the fit may move, with their ranges (BroadcastSettings / URP ranges)
type P = { key: string; where: 'b' | 'post'; lo: number; hi: number; step: number };
const ALL: P[] = [
  { key: 'cameraExposure', where: 'b', lo: -4, hi: 4, step: 0.5 },
  { key: 'kneePoint', where: 'b', lo: 0.5, hi: 1, step: 0.05 },
  { key: 'kneeSlope', where: 'b', lo: 0.05, hi: 1, step: 0.1 },
  { key: 'whiteClip', where: 'b', lo: 0.8, hi: 1.08, step: 0.02 },
  { key: 'cameraSaturation', where: 'b', lo: 0.5, hi: 1.5, step: 0.1 },
  { key: 'shadowSaturation', where: 'b', lo: 0, hi: 1.5, step: 0.1 },
  { key: 'highlightSaturation', where: 'b', lo: 0, hi: 1.5, step: 0.1 },
  { key: 'blackStretch', where: 'b', lo: 4.5, hi: 8, step: 0.5 },
  { key: 'detail', where: 'b', lo: -1, hi: 2, step: 0.2 },
  { key: 'detailLimit', where: 'b', lo: 0, hi: 0.5, step: 0.04 },
  { key: 'contrast', where: 'post', lo: -100, hi: 100, step: 10 },
  { key: 'saturation', where: 'post', lo: -100, hi: 100, step: 10 },
  { key: 'lutContribution', where: 'post', lo: 0, hi: 1, step: 0.25 },
];
const want = (opt('--params') ?? 'cameraExposure,kneeSlope,cameraSaturation,shadowSaturation,highlightSaturation,contrast,saturation,lutContribution').split(',');
const params = ALL.filter((p) => want.includes(p.key));

const look = readLookFile(lookJson);
const get = (l: UnityLook, p: P) => p.where === 'b' ? Number(l.b[p.key]) : (l.post as unknown as Record<string, number>)[p.key];
const put = (l: UnityLook, p: P, v: number) => { if (p.where === 'b') l.b[p.key] = v; else (l.post as unknown as Record<string, number>)[p.key] = v; };

const before = runModel(look, true);
console.log(`\nUnity look as it is: mean ΔE2000 ${before.de.toFixed(2)} against the chain`);
let fitted = look;
const log: string[] = [];
if (args.includes('--fit')) {
  // coordinate descent with step halving: try each setting up and down by its step, keep what lowers ΔE
  let best = runModel(look, false).de, steps = params.map((p) => p.step);
  console.log(`fitting ${params.map((p) => p.key).join(', ')} at ${scale} size; start ΔE ${best.toFixed(3)}`);
  for (let round = 0; round < 5; round++) {
    let moved = false;
    for (const [i, p] of params.entries()) {
      for (const dir of [1, -1]) {
        for (;;) {
          const cur = get(fitted, p), v = Math.min(p.hi, Math.max(p.lo, cur + dir * steps[i]));
          if (v === cur) break;
          const trial = structuredClone(fitted); put(trial, p, v);
          const d = runModel(trial, false).de;
          if (d < best - 1e-4) { best = d; fitted = trial; moved = true; log.push(`${p.key} ${+cur.toFixed(3)} -> ${+v.toFixed(3)}: ΔE ${d.toFixed(3)}`); console.log(log[log.length - 1]); }
          else break;
        }
      }
    }
    steps = steps.map((s) => s / 2);
    if (!moved && round > 1) break;
  }
}
const after = args.includes('--fit') ? runModel(fitted, true) : before;
caps.forEach((c, i) => writeFileSync(`${out}/${c.name}_unity${args.includes('--fit') ? '_fitted' : ''}.png`, png({ width: 768, height: 576, data: after.pics[i] })));
const cols = [average(caps.map((c) => c.tset), `Chain (target), ${caps.length}`), average(before.sets, 'Unity look as it is')];
if (args.includes('--fit')) cols.push(average(after.sets, 'Unity look, fitted'));
const text = [report(cols, `Fit: ${look.name} vs the ${path === 'home' ? 'Home TV' : 'Studio master'} chain, exposure ${ev} EV${set.on.M ? '' : ', signal (no picture tube)'}${set.on.H ? '' : ', component (no PAL)'}, ${caps.length} captures`),
  '', `Mean ΔE2000 against the chain: as it is ${before.de.toFixed(2)}${args.includes('--fit') ? `, fitted ${after.de.toFixed(2)}` : ''}`,
  ...(log.length ? ['', 'Fit steps:', ...log] : []),
  ...(fitted.notes.length ? ['', 'Not in the model: ' + fitted.notes.join(' ')] : [])].join('\n');
writeFileSync(`${out}/fit-report.txt`, text);
console.log('\n' + text);

if (args.includes('--fit')) {
  // the fitted look as a look file (a NEW look: never overwrites Profiles 8, 9 or 10)
  const j = structuredClone(lookJson);
  j.name = `${j.name}_fitted`.replace(/[^A-Za-z0-9_. ()+-]/g, '_'); j.displayName = `${j.displayName ?? j.name} (fitted to the TV chain)`;
  j.createdBy = { app: 'StudioCG TV Chain', version: 'M5 fit', dateUtc: new Date().toISOString().replace(/\.\d+Z$/, 'Z') };
  j.origin = { ...(j.origin ?? {}), signedOff: false, fittedFrom: `${capDir} (${caps.length} captures, ${path}, ${ev} EV)` };
  for (const p of params) {
    const v = +get(fitted, p).toFixed(4);
    if (p.where === 'b') j.broadcast.settings[p.key] = { ...(j.broadcast.settings[p.key] ?? {}), value: v, override: true };
    else {
      const type = p.key === 'lutContribution' ? 'UnityEngine.Rendering.Universal.ColorLookup' : 'UnityEngine.Rendering.Universal.ColorAdjustments';
      const comp = j.unityPost?.components?.find((c: { type: string }) => c.type === type);
      if (comp) comp.parameters[p.key === 'lutContribution' ? 'contribution' : p.key] = { value: v, override: true };
    }
  }
  j.measurements = { target: { ...cols[0], source: 'TV chain' }, unity: { ...cols[cols.length - 1], source: 'Unity model, fitted' } };
  for (const m of Object.values(j.measurements) as Record<string, unknown>[]) { delete m.width; delete m.height; m.deltaE2000Mean = +after.de.toFixed(4); }
  writeFileSync(`${out}/${j.name}.look.json`, JSON.stringify(j, null, 1));
  console.log(`\nwrote ${out}/${j.name}.look.json`);
}
