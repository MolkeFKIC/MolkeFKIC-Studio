// PRINT LAB golden outputs: the same rule as the TV Chain (MolkeFKIC, 2 Dec 2026). Interface and speed work may never
// change what a process makes. This renders a fixed set of recipes on a fixed scene and compares them with
// docs/print-lab/golden.json.
//
// Run: npm run test:print            (fails if any output moved)
//      npm run test:print -- --record (ONLY for a deliberate, owner-approved change to the research or maths)
//      npm run test:print -- --png <folder>  (also writes each output as a PNG to look at)
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { render, defaults, PrintSettings } from '../src/print/engine';
import { RECIPES, apply } from '../src/print/presets';
import { Img, blank, toRgba } from '../src/print/image';
import { png } from './png';

const FILE = 'docs/print-lab/golden.json';
const GX = 24, GY = 16, TOL = 1 / 255 / 20;
const record = process.argv.includes('--record');
const pngDir = process.argv.includes('--png') ? process.argv[process.argv.indexOf('--png') + 1] : '';

/** A 3:2 scene in linear light: grey ramp, colour patches, a skin tone, fine lines, a red "rug" and a big black. */
export function scene(w = 600, h = 400): Img {
  const o = blank(w, h);
  const patches = [[0.40, 0.05, 0.05], [0.05, 0.35, 0.06], [0.04, 0.06, 0.40], [0.45, 0.40, 0.05], [0.05, 0.35, 0.40], [0.40, 0.06, 0.35], [0.42, 0.27, 0.20], [0.18, 0.18, 0.18]];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const u = x / w, v = y / h, i = y * w + x;
    let c: number[];
    if (v < 0.2) c = [u * 1.1, u * 1.1, u * 1.1];
    else if (v < 0.45) c = patches[Math.min(7, Math.floor(u * 8))];
    else if (v < 0.7) { const s = (x >> 1) & 1 ? 0.7 : 0.03; c = u < 0.5 ? [s, s, s] : (u < 0.75 ? [0.01, 0.01, 0.01] : [0.9, 0.9, 0.9]); }
    else { const dx = u - 0.5, dy = v - 0.85; c = dx * dx * 2 + dy * dy * 8 < 0.03 ? [0.42, 0.27, 0.2] : [0.35, 0.04, 0.03]; }
    o.r[i] = c[0]; o.g[i] = c[1]; o.b[i] = c[2];
  }
  return o;
}

function fingerprint(img: Img) {
  const q = new Uint16Array(img.w * img.h * 3);
  for (let i = 0; i < img.w * img.h; i++) { q[i * 3] = Math.round(Math.min(1, Math.max(0, img.r[i])) * 65535); q[i * 3 + 1] = Math.round(Math.min(1, Math.max(0, img.g[i])) * 65535); q[i * 3 + 2] = Math.round(Math.min(1, Math.max(0, img.b[i])) * 65535); }
  const hash = createHash('sha256').update(new Uint8Array(q.buffer)).digest('hex');
  const means = new Uint16Array(GX * GY * 3);
  for (let by = 0; by < GY; by++) for (let bx = 0; bx < GX; bx++) for (let c = 0; c < 3; c++) {
    let s = 0, n = 0;
    for (let y = Math.floor(by * img.h / GY); y < Math.floor((by + 1) * img.h / GY); y++) for (let x = Math.floor(bx * img.w / GX); x < Math.floor((bx + 1) * img.w / GX); x++) { s += q[(y * img.w + x) * 3 + c]; n++; }
    means[(by * GX + bx) * 3 + c] = Math.round(s / Math.max(1, n));
  }
  return { size: [img.w, img.h], hash, blocks: Buffer.from(means.buffer).toString('base64') };
}
type Print = ReturnType<typeof fingerprint>;

function compare(name: string, got: Print, want: Print | undefined): boolean {
  if (!want) { console.log(`FAIL  ${name}: no recorded output`); return false; }
  if (got.size[0] !== want.size[0] || got.size[1] !== want.size[1]) { console.log(`FAIL  ${name}: size ${got.size} instead of ${want.size}`); return false; }
  if (got.hash === want.hash) { console.log(`PASS  ${name}: bit-identical`); return true; }
  const a = new Uint16Array(Buffer.from(got.blocks, 'base64').buffer.slice(0)), bb = Buffer.from(want.blocks, 'base64');
  const b = new Uint16Array(bb.buffer, bb.byteOffset, bb.byteLength / 2);
  let worst = 0;
  for (let i = 0; i < b.length; i++) worst = Math.max(worst, Math.abs(a[i] - b[i]) / 65535);
  const pass = worst <= TOL;
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}: bytes differ, worst block ${(worst * 255).toFixed(4)} of an 8-bit step`);
  return pass;
}

// every recipe at a low resolution (fast), plus the defaults of each process at a higher one
const cases: { name: string; set: PrintSettings }[] = [];
for (const r of RECIPES) { const s = apply(defaults(), r); s.dpi = 60; cases.push({ name: `recipe: ${r.name}`, set: s }); }
for (const p of ['photo', 'instant', 'press', 'copy', 'fax'] as const) { const s = defaults(); s.process = p; s.dpi = p === 'press' ? 600 : 200; cases.push({ name: `default ${p} @ ${s.dpi} dpi`, set: s }); }

const t0 = Date.now();
const old: Record<string, Print> = (() => { try { return JSON.parse(readFileSync(FILE, 'utf8')).cases; } catch { return {}; } })();
const out: Record<string, Print> = {};
let fails = 0;
const src = scene();
if (pngDir) mkdirSync(pngDir, { recursive: true });
console.log('PRINT LAB golden outputs\n');
cases.forEach((c, i) => {
  const r = render(src, c.set);
  out[c.name] = fingerprint(r.img);
  if (pngDir) writeFileSync(`${pngDir}/${String(i).padStart(2, '0')}.png`, png({ width: r.img.w, height: r.img.h, data: toRgba(r.img) }));
  if (!record && !compare(c.name, out[c.name], old[c.name])) fails++;
});
const secs = ((Date.now() - t0) / 1000).toFixed(1);
if (record) {
  mkdirSync('docs/print-lab', { recursive: true });
  writeFileSync(FILE, JSON.stringify({ note: 'Recorded outputs of the PRINT LAB engine. Re-record ONLY for a deliberate, owner-approved change to the research or maths (npm run test:print -- --record).', recorded: new Date().toISOString(), grid: [GX, GY], cases: out }, null, 1) + '\n');
  console.log(`Recorded ${Object.keys(out).length} outputs to ${FILE} (${secs} s).`);
} else {
  const n = Object.keys(out).length;
  console.log(`\n${n - fails} of ${n} outputs match the recorded ones (${secs} s).`);
  if (fails) process.exit(1);
}
