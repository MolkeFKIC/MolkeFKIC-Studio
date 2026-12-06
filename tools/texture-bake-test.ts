// TEXTURE baking checks (ticket T8). Two parts:
//  1. Pure maths in Node: tiles, directions, tangents, writing a tile into a plane, resolving the ray sums, the layer
//     plans, and that curvature baked in tiles matches curvature baked in one piece.
//  2. The real graphics-card bakes in headless Chromium (Playwright, software GL when there is no GPU): a sphere has
//     a known thickness (4/3 of its radius on average) and is fully open to the sky, and a flat quad under a bump
//     picks up the bump's tangent-space normal. The 4096 bake time is printed next to R3 (issue #40: 8.2 s for 32 AO rays).
//     The browser part is skipped, with a note, when Playwright or Chromium is missing.
// Run: npx esbuild tools/texture-bake-test.ts --bundle --platform=node --format=esm --external:playwright --external:esbuild --outfile=node_modules/.cache/texture-bake-test.mjs && node node_modules/.cache/texture-bake-test.mjs
// (T14 adds the npm script.) BAKE_4096=0 skips the long run, BAKE_BROWSER=0 skips the browser part, BAKE_ALL=1 also times five maps at 4096.
import { createRequire } from 'node:module';
import { writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const { planTiles, sphereDirs, tangentsFor, writeRect, resolveRays, resolveNormals } = await import('../src/texture/bake');
const { bakePlan, bakedLayer } = await import('../src/texture/maps');
const { Plane } = await import('../src/texture/plane');
const { newSet } = await import('../src/texture/set');
const { curvature } = await import('../src/texture/kit');

let fails = 0, passed = 0;
const ok = (c: boolean, what: string, d = '') => { if (c) passed++; else { fails++; console.log(`FAIL  ${what}${d ? ' · ' + d : ''}`); } };
const near = (a: number, b: number, e: number) => Math.abs(a - b) <= e;

// 1. Tiles cover the sheet once, edge tiles are cut short.
{
  const t = planTiles(2500, 1100, 1024);
  ok(t.length === 6, 'a 2500 x 1100 sheet makes 3 x 2 tiles', String(t.length));
  ok(t.reduce((a, r) => a + r.w * r.h, 0) === 2500 * 1100, 'the tiles add up to the whole sheet');
  ok(t[2].w === 452 && t[5].h === 76, 'edge tiles are cut short');
  ok(planTiles(4096, 4096, 1024).length === 16, '4096 at 1024 is 16 tiles');
}

// 2. Directions are unit length, spread over the whole sphere.
{
  const d = sphereDirs(64), mean = [0, 1, 2].map((k) => d.reduce((a, v) => a + v[k], 0) / d.length);
  ok(d.every((v) => near(Math.hypot(...v), 1, 1e-9)), 'directions are unit length');
  ok(mean.every((m) => Math.abs(m) < 0.05), 'directions balance out round the sphere', mean.map((m) => m.toFixed(3)).join());
  ok(d.filter((v) => v[1] > 0).length === 32, 'half point up');
}

// 3. Tangents: a quad in XY with u along +x, v along +y gives T = +x and a right-handed frame; mirrored u flips the sign.
{
  const pos = [0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0], nrm = [0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1], idx = [0, 1, 2, 0, 2, 3];
  const t = tangentsFor(pos, nrm, [0, 0, 1, 0, 1, 1, 0, 1], idx);
  ok(near(t[0], 1, 1e-6) && near(t[1], 0, 1e-6) && t[3] === 1, 'u along +x: tangent +x, handedness +1', Array.from(t.slice(0, 4)).join());
  const m = tangentsFor(pos, nrm, [1, 0, 0, 0, 0, 1, 1, 1], idx);
  ok(near(m[0], -1, 1e-6) && m[3] === -1, 'mirrored u: tangent -x, handedness -1', Array.from(m.slice(0, 4)).join());
  const rot = tangentsFor(pos, nrm, [0, 0, 0, 1, 1, 1, 1, 0], idx);   // u grows along +y, v along +x
  ok(near(rot[1], 1, 1e-6) && near(rot[0], 0, 1e-6) && rot[3] === -1, 'u along +y (v along +x): tangent +y, handedness -1', Array.from(rot.slice(0, 4)).join());
  const flat = tangentsFor(pos, nrm, new Array(8).fill(0), idx);
  ok(near(Math.hypot(flat[0], flat[1], flat[2]), 1, 1e-6) && near(flat[2], 0, 1e-6), 'no usable UVs still gives a unit tangent across the normal');
}

// 4. writeRect puts the floats where they belong, in 8 and 16 bit, and leaves empty tiles unmade.
for (const bits of [8, 16] as const) {
  const p = new Plane(200, 130, 2, bits), r = { x: 60, y: 70, w: 100, h: 50 }, f = new Float32Array(100 * 50 * 2);
  for (let i = 0; i < 100 * 50; i++) { f[i * 2] = (i % 100) / 100; f[i * 2 + 1] = 1; }
  writeRect(p, f, r);
  const q = [0, 0]; p.px(60 + 50, 70 + 10, q);
  ok(near(q[0], 0.5, 1 / p.max) && q[1] === 1, `${bits}-bit: a texel lands at its place`, q.join());
  p.px(10, 10, q);
  ok(q[0] === 0 && p.tile(0, 0) === null, `${bits}-bit: nothing is made outside the rect`);
  writeRect(p, new Float32Array(100 * 50 * 2), { x: 60, y: 70, w: 100, h: 50 });
  ok(p.get(110, 80, 0) === 0, `${bits}-bit: zeros written over a made tile clear it`);
}

// 5. Ray sums: AO = lit / weight, thickness = sum / weight, uncovered texels stay empty, open texels with no front weight are 1.
{
  const acc = new Float32Array([2, 4, 0, 0, 0, 0, 3, 6, 0, 0, 0, 0, 1, 1, 1, 1]), r = resolveRays(acc, 4);
  ok(r.ao[0] === 0.5 && r.ao[1] === 1 && r.thick[0] === 0, 'front-facing texel: AO half, no thickness');
  ok(r.ao[2] === 1 && r.thick[2] === 0.5 && r.thick[3] === 1, 'back-facing texel: AO open, thickness half');
  ok(r.ao[5] === 0 && r.thick[5] === 0, 'a texel no ray reached has no cover');
  ok(r.ao[6] === 1 && r.thick[6] === 1, 'a texel seen both ways gets both');
}

// 6. High-detail normals: summed tangent-space vectors are normalised and packed; untouched covered texels are flat; uncovered stay empty.
{
  const acc = new Float32Array([2, 0, 2, 4, 0, 0, 0, 0, 0, 0, 0, 0]), cover = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 0]), o = resolveNormals(acc, cover, 3);
  const L = Math.hypot(0.5, 0, 0.5);
  ok(near(o[0], 0.5 + 0.25 / L, 1e-6) && near(o[1], 0.5, 1e-6) && near(o[2], 0.5 + 0.25 / L, 1e-6) && o[3] === 1, 'a hit texel is normalised and packed', Array.from(o.slice(0, 4)).join());
  ok(o[4] === 0.5 && o[5] === 0.5 && o[6] === 1 && o[7] === 1, 'a covered texel no view reached is flat (0.5, 0.5, 1)');
  ok(o[11] === 0, 'an uncovered texel stays empty');
}

// 7. Where each bake lands, and that a scalar bake turns grey in a colour map.
{
  const withAo = newSet({ name: 'A', w: 16, h: 16, maps: ['color', 'ao'] }), noAo = newSet({ name: 'B', w: 16, h: 16, maps: ['color'] });
  ok(bakePlan('ao', withAo).map === 'ao' && bakePlan('ao', noAo).map === 'color' && bakePlan('ao', noAo).blend === 'multiply', 'AO goes to the AO map when there is one, else multiplies onto Colour');
  ok(bakePlan('thickness', noAo).visible === false && bakePlan('position', noAo).visible === false && bakePlan('worldNormal', noAo).visible === false, 'data bakes arrive hidden');
  ok(bakePlan('normalMap', noAo).map === 'normal' && bakePlan('curvature', noAo).blend === 'overlay', 'normal map goes to Normal, curvature overlays Colour');
  const sc = new Plane(16, 16, 2, withAo.bits); writeRect(sc, Float32Array.from({ length: 16 * 16 * 2 }, (_, i) => i % 2 ? 1 : 0.25), { x: 0, y: 0, w: 16, h: 16 });
  const L = bakedLayer(noAo, 'thickness', sc), c = [0, 0, 0, 0]; L.maps.color!.px(3, 3, c);
  ok(L.maps.color!.c === 4 && near(c[0], 0.25, 1 / 255) && c[0] === c[1] && c[1] === c[2] && c[3] === 1 && !L.visible, 'a scalar bake becomes grey in Colour', c.join());
  const L2 = bakedLayer(withAo, 'ao', sc); ok(L2.maps.ao === sc && L2.visible, 'AO into the AO map keeps the plane as it is');
  const sc8 = new Plane(16, 16, 2, withAo.bits === 8 ? 16 : 8); writeRect(sc8, new Float32Array(16 * 16 * 2).fill(0.5), { x: 0, y: 0, w: 16, h: 16 });
  ok(bakedLayer(withAo, 'ao', sc8).maps.ao!.bits === withAo.bits, 'a bake at another bit depth is converted to the set\'s');
}

// 8. Curvature baked tile by tile matches curvature baked whole (an analytic sphere: normals and positions are exact).
{
  const W = 96, pad = 8, tile = 48;
  const nrm = new Float32Array(W * W * 4), pos = new Float32Array(W * W * 4);
  for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) {
    const u = (x + 0.5) / W, v = 1 - (y + 0.5) / W, th = u * 2 * Math.PI, ph = v * Math.PI, i = (y * W + x) * 4;
    const nx = Math.sin(ph) * Math.cos(th), ny = Math.cos(ph), nz = Math.sin(ph) * Math.sin(th);
    nrm.set([nx, ny, nz, 1], i); pos.set([nx, ny, nz, 1], i);
  }
  const whole = curvature(nrm, pos, W, W, 2 * W / 512);
  let worst = 0;
  for (const r of planTiles(W, W, tile)) {
    const P = tile + pad * 2, tn = new Float32Array(P * P * 4), tp = new Float32Array(P * P * 4);
    for (let y = 0; y < P; y++) for (let x = 0; x < P; x++) { const sx = r.x - pad + x, sy = r.y - pad + y; if (sx < 0 || sy < 0 || sx >= W || sy >= W) continue; tn.set(nrm.subarray((sy * W + sx) * 4, (sy * W + sx) * 4 + 4), (y * P + x) * 4); tp.set(pos.subarray((sy * W + sx) * 4, (sy * W + sx) * 4 + 4), (y * P + x) * 4); }
    const c = curvature(tn, tp, P, P, 2 * W / 512);
    for (let y = 0; y < r.h; y++) for (let x = 0; x < r.w; x++) worst = Math.max(worst, Math.abs(c[((y + pad) * P + x + pad) * 2] - whole[((r.y + y) * W + r.x + x) * 2]));
  }
  ok(worst < 0.02, 'curvature in tiles matches curvature in one piece', `worst difference ${worst.toFixed(4)}`);
}

// 9. The graphics-card bakes, in a headless browser.
async function browserPart() {
  if (process.env.BAKE_BROWSER === '0') { console.log('note  browser part skipped (BAKE_BROWSER=0)'); return; }
  let chromium: { launch: (o: object) => Promise<any> };
  try { chromium = createRequire(import.meta.url)('playwright').chromium; } catch { console.log('note  browser part skipped: Playwright is not installed'); return; }
  const dir = mkdtempSync(join(tmpdir(), 'bake-test-')), entry = join(dir, 'entry.ts'), out = join(dir, 'page.js');
  writeFileSync(entry, `
import * as THREE from 'three';
import { bake } from '${join(process.cwd(), 'src/texture/bake').replace(/\\\\/g, '/')}';
import { fromObject } from '${join(process.cwd(), 'src/texture/model').replace(/\\\\/g, '/')}';
const model = (g: THREE.BufferGeometry) => { const o = new THREE.Group(); o.add(new THREE.Mesh(g, new THREE.MeshBasicMaterial())); return fromObject(o, 't'); };
(window as any).FIVE = ['ao', 'thickness', 'position', 'worldNormal', 'curvature'];
(window as any).sphere = async (n: number, tile: number, rays: number, kinds: string[]) => {
  const m = model(new THREE.SphereGeometry(1, 96, 64));
  const r = await bake(m, kinds as any, { w: n, h: n, bits: 16, tile, rays, thickDist: 0.5 });
  const s: Record<string, number[]> = {};
  for (const b of r!.maps) { const f = b.plane.toFloat(), c = b.plane.c; let sum = 0, cnt = 0, lo = 1, hi = 0; for (let i = 0; i < n * n; i++) if (f[i * c + c - 1] > 0.5) { const v = f[i * c]; sum += v; cnt++; lo = Math.min(lo, v); hi = Math.max(hi, v); } s[b.kind] = [sum / cnt, cnt / (n * n), lo, hi]; }
  return { ms: r!.ms, tiles: r!.tiles, passes: r!.passes, s };
};
(window as any).bump = async (cancelAt: number) => {
  const q = new THREE.PlaneGeometry(1, 1);   // XY plane, normal +z, u along +x, v along +y
  const low = model(q), high = model(new THREE.SphereGeometry(0.3, 64, 48));
  const ctl = { cancelled: false };
  const r = await bake(low, ['normalMap'], { w: 256, h: 256, bits: 16, tile: 256, high, highViews: 64, search: 0.3, signal: ctl, onProgress: (d) => { if (cancelAt && d >= cancelAt) ctl.cancelled = true; } });
  if (!r) return null;
  const p = r.maps[0].plane, px = (x: number, y: number) => { const o = [0, 0, 0, 0]; p.px(x, y, o); return o; };
  // texture row 0 is the top (v = 1, y = +0.5); x = 0.15 is texel 128 + 0.15 * 256
  return { bump: px(Math.round(128 + 0.15 * 256), 128), centre: px(128, 128), far: px(240, 128), yside: px(128, Math.round(128 - 0.15 * 256)) };
};
`);
  const esbuild = await import('esbuild');
  await esbuild.build({ entryPoints: [entry], bundle: true, format: 'iife', outfile: out, logLevel: 'error', nodePaths: [join(process.cwd(), 'node_modules')], absWorkingDir: process.cwd() });
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  try {
    const page = await browser.newPage(); page.on('pageerror', (e: Error) => console.log('page error', e.message));
    await page.setContent('<html><body></body></html>'); await page.addScriptTag({ path: out });
    // sphere at 512
    const sp = await page.evaluate(() => (window as any).sphere(512, 256, 64, (window as any).FIVE));
    const S = sp.s;
    ok(sp.tiles === 4, 'the 512 sphere bake ran as 4 tiles', String(sp.tiles));
    ok(S.ao[0] > 0.93 && S.ao[1] > 0.95, 'a sphere sees the whole sky: AO near 1', `mean ${S.ao[0].toFixed(3)}, cover ${S.ao[1].toFixed(3)}`);
    // thickness cap = bbox diagonal (2 sqrt 3) * 0.5; the average chord is 4/3 of the radius
    const want = (4 / 3) / (Math.sqrt(12) * 0.5);
    ok(near(S.thickness[0], want, 0.06), 'sphere thickness is 4/3 of its radius on average', `got ${S.thickness[0].toFixed(3)}, want ${want.toFixed(3)}`);
    ok(near(S.worldNormal[0], 0.5, 0.05) && S.worldNormal[3] > 0.95 && S.worldNormal[2] < 0.05, 'world normals span the whole range', `mean ${S.worldNormal[0].toFixed(3)} lo ${S.worldNormal[2].toFixed(3)} hi ${S.worldNormal[3].toFixed(3)}`);
    ok(S.position[2] < 0.03 && S.position[3] > 0.97, 'positions run across the whole bounding box', `red lo ${S.position[2].toFixed(3)} hi ${S.position[3].toFixed(3)}`);
    ok(near(S.curvature[0], 0.5, 0.2) && S.curvature[1] > 0.95, 'a sphere is evenly convex: curvature is one value', `mean ${S.curvature[0].toFixed(3)} range ${S.curvature[2].toFixed(3)}..${S.curvature[3].toFixed(3)}`);
    // the same sphere in one tile must match the tiled one
    const one = await page.evaluate(() => (window as any).sphere(512, 512, 64, (window as any).FIVE));
    ok(near(one.s.ao[0], S.ao[0], 0.01) && near(one.s.thickness[0], S.thickness[0], 0.01) && near(one.s.position[0], S.position[0], 0.002), 'tiled and single-tile bakes agree', `AO ${one.s.ao[0].toFixed(4)} vs ${S.ao[0].toFixed(4)}`);
    // normal map from a high model
    const nm = await page.evaluate(() => (window as any).bump(0));
    const e = { bump: [0.75, 0.5, 0.933], centre: [0.5, 0.5, 1], far: [0.5, 0.5, 1], yside: [0.5, 0.75, 0.933] } as Record<string, number[]>;
    for (const k of Object.keys(e)) ok(e[k].every((v, i) => near(nm[k][i], v, 0.07)), `normal map, ${k}: tilted like the bump`, `got ${nm[k].slice(0, 3).map((v: number) => v.toFixed(3))} want ${e[k]}`);
    ok((await page.evaluate(() => (window as any).bump(5))) === null, 'Cancel stops the bake and returns nothing');
    if (process.env.BAKE_4096 === '0') console.log('note  4096 timing skipped (BAKE_4096=0)');
    else {
      // like for like with R3: AO alone, 32 rays. BAKE_ALL=1 times all five maps too.
      const big = await page.evaluate(() => (window as any).sphere(4096, 1024, 32, ['ao']));
      ok(big.tiles === 16 && big.s.ao[1] > 0.95, '4096 bake finished in 16 tiles', `${big.tiles} tiles, cover ${big.s.ao[1].toFixed(3)}`);
      console.log(`time  4096 x 4096, AO, 32 rays, 16 tiles: ${(big.ms / 1000).toFixed(1)} s, ${big.passes} passes (R3: 8.2 s for the old single blocking call, same software GL)`);
      if (process.env.BAKE_ALL === '1') { const all = await page.evaluate(() => (window as any).sphere(4096, 1024, 32, (window as any).FIVE)); console.log(`time  4096 x 4096, all five maps, 32 rays: ${(all.ms / 1000).toFixed(1)} s`); }
    }
  } finally { await browser.close(); rmSync(dir, { recursive: true, force: true }); }
}
await browserPart();

console.log(`${passed} passed, ${fails} failed`);
process.exit(fails ? 1 : 0);
