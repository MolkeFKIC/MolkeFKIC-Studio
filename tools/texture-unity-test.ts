// TEXTURE tab: Unity export freeze check. The TEXTURE overhaul must never change the files the Unity export writes.
// Three fixed sets (a painted 16-bit tiling set with trims and an atlas, a see-through decal, a Quake-era set with
// glow) go through every preset, edge mode, bit depth and normal direction, with the Unity importer, the Blender
// add-on, the manifest and the layered Photoshop files switched on. Every file is fingerprinted by name and exact
// bytes (SHA-256). The fingerprints live in docs/texture/unity-export-golden.json. Pictures come from formulas, so
// they are the same on every machine. The whole run is also done twice in one process and the two runs must match
// byte for byte (the export must be repeatable).
//
// Run: esbuild tools/texture-unity-test.ts --bundle --platform=node --format=esm --outfile=node_modules/.cache/texture-unity-test.mjs && node node_modules/.cache/texture-unity-test.mjs
//      add --record only for a deliberate, owner-approved change to what the Unity export writes.
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

const { newSet, planeOf } = await import('../src/texture/set');
const { exportFiles, EXPORT_DEFAULT, PRESETS } = await import('../src/texture/export');
const { evenStrips } = await import('../src/texture/trim');
type TSet = ReturnType<typeof newSet>;
type Opts = Parameters<typeof exportFiles>[1];

const FILE = 'docs/texture/unity-export-golden.json';
const record = process.argv.includes('--record');
let fails = 0, passes = 0;
const ok = (cond: boolean, what: string, detail = '') => { if (cond) passes++; else { fails++; console.log(`FAIL  ${what}${detail ? ' · ' + detail : ''}`); } };
const sha = (a: Uint8Array) => createHash('sha256').update(a).digest('hex').slice(0, 16);

/** Fill a map of the set's first layer from a formula f(x, y) giving one value per channel. */
function fill(s: TSet, m: Parameters<typeof planeOf>[2], f: (x: number, y: number) => number[]) {
  const p = planeOf(s, s.layers[0], m), px = new Float32Array(s.w * s.h * p.c);
  for (let y = 0; y < s.h; y++) for (let x = 0; x < s.w; x++) { const v = f(x, y); for (let k = 0; k < p.c; k++) px[(y * s.w + x) * p.c + k] = v[k]; }
  p.fromFloat(px);
}
const disc = (x: number, y: number, w: number, h: number) => Math.hypot(x - w / 2, y - h / 2) < Math.min(w, h) * 0.38;

/** The three fixed sets, made fresh each time so hidden state would show up as a difference. */
function sets(): { id: string; s: TSet; keep: Uint8Array | null }[] {
  const a = newSet({ name: 'Brick wall', w: 96, h: 64, bits: 16, maps: ['color', 'height', 'rough', 'metal', 'ao', 'emit'], tile: 'both' });
  fill(a, 'color', (x, y) => [0.2 + 0.6 * (x / 96), 0.3 + 0.5 * (y / 64), 0.5 + 0.4 * Math.sin(x / 7), 1]);
  fill(a, 'height', (x, y) => [0.5 + 0.4 * Math.sin(x / 5) * Math.cos(y / 6), 1]);
  fill(a, 'rough', (x) => [0.3 + 0.6 * (x / 96), 1]);
  fill(a, 'metal', (x, y) => [(x + y) % 16 < 8 ? 0.9 : 0.1, 1]);
  fill(a, 'ao', (_x, y) => [1 - 0.5 * (y / 64), 1]);
  fill(a, 'emit', (x, y) => [x > 80 ? 1 : 0, 0.4, 0.1, y > 50 ? 1 : 0]);
  a.trims = evenStrips(64, 4); a.atlas = [{ name: 'door', x: 2, y: 2, w: 30, h: 40 }, { name: 'sign', x: 40, y: 8, w: 20, h: 10 }];
  const keep = new Uint8Array(96 * 64); for (let y = 0; y < 64; y++) for (let x = 0; x < 96; x++) if (x > 6 && x < 60 && y > 5 && y < 50) keep[y * 96 + x] = 1;
  const b = newSet({ name: 'Poster decal', w: 48, h: 48, bits: 8, maps: ['color'], tile: 'none' });
  fill(b, 'color', (x, y) => [x / 48, 0.2, 1 - y / 48, disc(x, y, 48, 48) ? (0.5 + 0.5 * (x / 48)) : 0]);
  const c = newSet({ name: 'Cave 01', w: 64, h: 64, bits: 8, maps: ['color', 'height'], tile: 'both' });
  c.era = 'quake';
  fill(c, 'color', (x, y) => [(x % 32) / 31, (y % 32) / 31, 0.5, 1]);
  fill(c, 'height', (x, y) => [0.5 + 0.3 * Math.sin((x + y) / 6), 1]);
  return [{ id: 'wall', s: a, keep }, { id: 'decal', s: b, keep: null }, { id: 'cave', s: c, keep: null }];
}

/** Every file of every export, as name, byte count and SHA-256, in the order the export wrote them. */
function run(): Record<string, string> {
  const out: Record<string, string> = {};
  for (const { id, s, keep } of sets()) {
    const cases: [string, Partial<Opts>][] = [];
    for (const p of PRESETS) for (const edge of ['dilate', 'alpha', 'none'] as const) cases.push([`${p.id}-${edge}`, { preset: p.id, edge }]);
    cases.push(['master-pad8', { preset: 'master', edge: 'dilate', pad: 8 }], ['master-directx', { preset: 'master', directX: true }],
      ['urp-8bit', { preset: 'urp', bits: 8 }], ['urp-16bit', { preset: 'urp', bits: 16 }], ['master-psd', { preset: 'master', psd: true }],
      ['master-noscripts', { preset: 'master', scripts: false }], ['hdrp-point-nomips', { preset: 'hdrp', filter: 'point', mipmaps: false, compress: false }],
      ['master-trilinear', { preset: 'master', filter: 'trilinear' }]);
    if (keep) cases.push(['master-keep', { preset: 'master', keep }], ['urp-keep-pad4', { preset: 'urp', keep, pad: 4 }]);
    for (const [name, o] of cases) {
      const files = exportFiles(s, { ...EXPORT_DEFAULT, name: s.name, ...o });
      const hashes = files.map((f) => sha(f.data));
      out[`${id}/${name}`] = sha(new TextEncoder().encode(files.map((f, i) => `${f.name}:${f.data.length}:${hashes[i]}`).join('\n')));
      files.forEach((f, i) => { out[`${id}/${name}/${f.name}`] = hashes[i]; });
    }
  }
  return out;
}

const first = run(), second = run();
const keys = Object.keys(first);
ok(keys.length > 300, 'the freeze check covers every preset, edge mode and option', String(keys.length));
const drift = keys.filter((k) => first[k] !== second[k]);
ok(drift.length === 0 && Object.keys(second).length === keys.length, 'the same input writes byte-identical files twice in one run', drift.slice(0, 5).join(', '));
ok(keys.some((k) => k.endsWith('Editor/MolkeFKICTextureImporter.cs')) && keys.some((k) => k.endsWith('texset.json')) && keys.some((k) => k.endsWith('molkefkic_texture_sets.py')), 'the importer, the manifest and the Blender add-on are fingerprinted');

if (record) {
  writeFileSync(FILE, JSON.stringify(first, null, 2) + '\n'); console.log(`Recorded ${keys.length} export fingerprints in ${FILE}.`);
} else {
  const want = JSON.parse(readFileSync(FILE, 'utf8')) as Record<string, string>;
  const moved = Object.keys(want).filter((k) => first[k] !== want[k]), extra = keys.filter((k) => !(k in want));
  for (const k of moved.slice(0, 20)) console.log(`      moved: ${k} · ${first[k] === undefined ? 'missing' : 'output changed'}`);
  for (const k of extra.slice(0, 20)) console.log(`      new: ${k} · not recorded`);
  ok(moved.length === 0 && extra.length === 0, `all ${Object.keys(want).length} recorded export fingerprints match`, `${moved.length} changed, ${extra.length} new`);
}
console.log(`${fails ? 'FAILED' : 'OK'}: ${passes} passed, ${fails} failed.`);
process.exit(fails ? 1 : 0);
