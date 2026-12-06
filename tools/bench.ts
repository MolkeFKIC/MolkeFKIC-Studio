// Speed bench for the TV Chain engine on the processor (the reference engine): where each stage's time goes, for
// the default looks and the sample looks, on a 1920 x 1080 HDR picture. Used to measure speed work before and after
// (the output itself is guarded by `npm run test:golden`).
//
//   npm run bench               every look, 3 runs each, median milliseconds per stage
//   npm run bench -- --only b   just the looks whose name contains "b"
//   npm run bench -- --runs 5
//   npm run bench -- --no-simd   the plain JavaScript filters (to compare with the WebAssembly SIMD ones)
import { readFileSync } from 'node:fs';
import { SpecTable, Spec } from '../src/chain/spec';
import { render } from '../src/chain/engine';
import { defaults, ChainSettings } from '../src/chain/settings';
import { sampleLooks } from '../src/chain/presets';
import { LinearImage } from '../src/chain/exr';
import { useSimd } from '../src/chain/dsp';

const args = process.argv.slice(2);
const arg = (k: string) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : undefined; };
const runs = Number(arg('--runs') ?? 3), only = arg('--only');
if (args.includes('--no-simd')) { useSimd(false); console.log('Filters: plain JavaScript (--no-simd)'); }
const spec = new SpecTable(JSON.parse(readFileSync('docs/tv-chain-spec.json', 'utf8')) as Spec);

function scene(t: number): LinearImage {
  const w = 1920, h = 1080, n = w * h;
  const img: LinearImage = { width: w, height: h, r: new Float32Array(n), g: new Float32Array(n), b: new Float32Array(n), source: `bench_${t}`, hdr: true };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, v = 0.5 + 0.5 * Math.cos(0.0003 * ((x - 960) ** 2 + (y - 540) ** 2) + t);
    img.r[i] = 0.05 + 0.7 * v * (x / w); img.g[i] = 0.05 + 0.6 * v; img.b[i] = 0.05 + 0.5 * (1 - v) * (y / h);
    if ((x - 300 - 40 * t) ** 2 + (y - 800) ** 2 < 900) { img.r[i] = 16; img.g[i] = 12; img.b[i] = 6; }
  }
  return img;
}
const img = scene(0), img2 = scene(1);
const looks: [string, ChainSettings][] = [['Studio master (default)', defaults(spec, 'studio')],
  ...sampleLooks(spec).map((p) => [p.name, p.settings] as [string, ChainSettings])];

const median = (a: number[]) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
let total = 0;
for (const [name, set] of looks) {
  if (only && !name.toLowerCase().includes(only.toLowerCase())) continue;
  const per: Record<string, number[]> = {}, all: number[] = [];
  for (let r = 0; r < runs; r++) {
    const ms: Record<string, number> = {};
    let last = performance.now(), stage = 'start';
    const t0 = last;
    await render({ kind: 'linear', img, img2 }, structuredClone(set), spec, (m) => { const now = performance.now(); ms[stage] = (ms[stage] ?? 0) + now - last; last = now; stage = m; }, { frame: r });
    const end = performance.now(); ms[stage] = (ms[stage] ?? 0) + end - last; all.push(end - t0);
    for (const [k, v] of Object.entries(ms)) (per[k] ??= []).push(v);
  }
  const m = median(all); total += m;
  console.log(`\n${name}: ${m.toFixed(0)} ms a frame`);
  for (const [k, v] of Object.entries(per)) { const x = median(v); if (x >= 5) console.log(`  ${x.toFixed(0).padStart(6)} ms  ${k}`); }
}
console.log(`\nTOTAL (sum of medians): ${total.toFixed(0)} ms`);
