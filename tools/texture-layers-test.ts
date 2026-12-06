// TEXTURE layer stack checks (ticket T3): the Painted and Materials views, picture copies, single-layer scale and
// crop, apply mask, and opening old saved sets.
// Run: npx esbuild tools/texture-layers-test.ts --bundle --platform=node --format=esm --outfile=node_modules/.cache/texture-layers-test.mjs && node node_modules/.cache/texture-layers-test.mjs
// (T14 adds the npm script.)
const { newSet, newLayer, planeOf, setWorkflow, workflowOf, isMaterialLayer, scaleLayer, cropLayer, applyMask } = await import('../src/texture/set');
const { Plane } = await import('../src/texture/plane');
const { flatten, bakeMaterialLayer } = await import('../src/texture/composite');
const { setJson, readSetJson } = await import('../src/texture/project');

let fails = 0, passes = 0;
const ok = (c: boolean, what: string, d = '') => { if (c) passes++; else { fails++; console.log(`FAIL  ${what}${d ? ' · ' + d : ''}`); } };
const same = (a: Float32Array, b: Float32Array) => a.length === b.length && a.every((v, i) => v === b[i]);

function stack() {
  const s = newSet({ name: 't', w: 64, h: 64, maps: ['color', 'rough'] });
  const a = s.layers[0]; planeOf(s, a, 'color').fromFloat(Float32Array.from({ length: 64 * 64 * 4 }, (_, i) => i % 4 === 3 ? 1 : i % 4 === 0 ? 0.8 : 0.2));
  const f = newLayer(s, 'Fill', 'fill'); f.fill = { color: [0.1, 0.6, 0.3], rough: [0.4] };
  f.mask = Plane.filled(64, 64, 2, 8, [0, 1]); const mf = f.mask.toFloat(); for (let y = 0; y < 32; y++) for (let x = 0; x < 64; x++) mf[(y * 64 + x) * 2] = 1; f.mask.fromFloat(mf);
  f.opacity = 0.8; f.blend = 'multiply';
  const adj = newLayer(s, 'Adj', 'adjust'); adj.adjust = { kind: 'hsl', p: { hue: 30, sat: 0, light: 0 } };
  s.layers.push(f, adj);
  return { s, a, f, adj };
}

// 1. The view switch never changes the flattened maps, and gives every padlock back.
{
  const { s, a, f, adj } = stack();
  f.locked = true;
  const before = [flatten(s, 'color'), flatten(s, 'rough')];
  ok(workflowOf(s) === 'materials', 'a set with material layers and no saved view opens in Materials');
  setWorkflow(s, 'painted');
  ok(workflowOf(s) === 'painted' && f.locked && adj.locked && f.readOnly && adj.readOnly && !a.locked && !a.readOnly, 'Painted locks the material layers only');
  ok(same(before[0], flatten(s, 'color')) && same(before[1], flatten(s, 'rough')), 'Painted view leaves the flattened maps identical');
  setWorkflow(s, 'materials');
  ok(f.locked && !adj.locked && !f.readOnly && f.wasLocked === undefined, 'Materials gives each padlock back as it was');
  ok(same(before[0], flatten(s, 'color')), 'Materials view leaves the flattened maps identical');
  setWorkflow(s, 'painted'); setWorkflow(s, 'painted');
  setWorkflow(s, 'materials');
  ok(f.locked && !adj.locked, 'switching twice to the same view does not lose the padlock');
}
// 2. Saving: both views survive, an old file opens, and a stray padlock is released.
{
  const { s, f } = stack();
  const old = JSON.parse(setJson(s));
  ok(!('workflow' in old.set), 'a set that never chose a view saves no workflow field (old files and new files look alike)');
  const o = readSetJson(JSON.stringify(old));
  ok(workflowOf(o) === 'materials' && o.layers.length === 3 && same(flatten(o, 'color'), flatten(s, 'color')), 'old saved set opens with the same picture');
  setWorkflow(s, 'painted');
  const r = readSetJson(setJson(s));
  ok(workflowOf(r) === 'painted' && r.layers[1].readOnly === true && r.layers[1].locked, 'Painted view round-trips through a saved file');
  setWorkflow(r, 'materials');
  ok(!r.layers[1].locked && same(flatten(r, 'color'), flatten(s, 'color')), 'a reopened Painted set switches back with nothing lost');
  const bad = JSON.parse(setJson(s)); bad.set.workflow = 'materials';
  ok(!readSetJson(JSON.stringify(bad)).layers[1].locked, 'a padlock left by Painted in a Materials file is released');
  bad.set.workflow = 'nonsense';
  ok(workflowOf(readSetJson(JSON.stringify(bad))) === 'materials', 'an unknown view name is ignored');
  void f;
}
// 3. Picture copy of a material layer.
{
  const { s, f, adj } = stack();
  const before = flatten(s, 'color'), beforeR = flatten(s, 'rough');
  const n = bakeMaterialLayer(s, f)!;
  ok(!!n && n.kind === 'paint' && !isMaterialLayer(n) && n.blend === 'multiply' && n.opacity === 1 && !n.mask, 'picture copy is a plain paint layer with the same blend');
  f.visible = false; s.layers.splice(s.layers.indexOf(f) + 1, 0, n);
  const d = (x: Float32Array, y: Float32Array) => x.reduce((m, v, i) => Math.max(m, Math.abs(v - y[i])), 0);
  ok(d(before, flatten(s, 'color')) < 0.01 && d(beforeR, flatten(s, 'rough')) < 0.01, 'picture copy looks the same as the fill layer (8-bit rounding only)');
  ok(bakeMaterialLayer(s, adj) === null, 'an adjustment layer cannot become a picture on its own');
}
{ // Replace blend and clipped layers above
  const { s, f } = stack(); f.blend = 'replace'; f.opacity = 0.5;
  const before = flatten(s, 'color'), n = bakeMaterialLayer(s, f)!;
  f.visible = false; s.layers.splice(s.layers.indexOf(f) + 1, 0, n);
  ok(f.blend === 'replace' && n.blend === 'normal', 'baking leaves the original blend alone and gives Replace as Normal');
  ok(before.every((v, i) => Math.abs(v - flatten(s, 'color')[i]) < 0.01), 'a half-opacity Replace layer looks the same as a picture copy');
  const g = stack(); const c = newLayer(g.s, 'clipped'); c.clip = true; g.s.layers.splice(g.s.layers.indexOf(g.f) + 1, 0, c);
  ok(bakeMaterialLayer(g.s, g.f) === null, 'a layer with a clipped layer above it cannot become a picture');
}
// 4. Scale and crop touch one layer only; apply mask.
{
  const s = newSet({ name: 't', w: 64, h: 64 });
  const a = s.layers[0], b = newLayer(s, 'B'); s.layers.push(b);
  for (const L of [a, b]) { const f = new Float32Array(64 * 64 * 4); for (let y = 16; y < 48; y++) for (let x = 16; x < 48; x++) { const i = (y * 64 + x) * 4; f[i] = 1; f[i + 1] = 0.5; f[i + 3] = 1; } planeOf(s, L, 'color').fromFloat(f); }
  const keepA = a.maps.color!.toFloat();
  scaleLayer(b, 0.5, 0.5, 32, 32, false);
  const fb = b.maps.color!.toFloat(), cov = (f: Float32Array) => { let n = 0; for (let i = 3; i < f.length; i += 4) if (f[i] > 0.5) n++; return n; };
  ok(cov(fb) === 16 * 16, 'scale 50 % about the middle halves the layer width and height', String(cov(fb)));
  ok(same(keepA, a.maps.color!.toFloat()), 'the other layer is untouched by scale');
  scaleLayer(b, 2, 2, 32, 32, true);
  ok(Math.abs(cov(b.maps.color!.toFloat()) - 32 * 32) <= 80, 'scaling back up with smoothing restores about the same area');
  const edge = b.maps.color!.toFloat(); let darkEdge = false; for (let i = 0; i < edge.length; i += 4) if (edge[i + 3] > 0.05 && edge[i] < 0.9) darkEdge = true;
  ok(!darkEdge, 'smooth scaling does not darken see-through edges');
  cropLayer(a, { x: 16, y: 16, w: 16, h: 16 });
  ok(cov(a.maps.color!.toFloat()) === 16 * 16, 'crop keeps only the rectangle');
  const m = Plane.filled(64, 64, 2, 8, [1, 1]); const mf = m.toFloat(); for (let i = 0; i < 64 * 64; i++) if (i % 64 >= 32) mf[i * 2] = 0; m.fromFloat(mf); b.mask = m;
  applyMask(b);
  ok(b.mask === null && b.maps.color!.toFloat().every((v, i) => i % 4 !== 3 || (i / 4) % 64 < 32 || v === 0), 'apply mask cuts the picture where the mask was black and removes the mask');
}
console.log(`${fails ? 'FAILED' : 'ok'}: ${passes} passed, ${fails} failed`);
process.exit(fails ? 1 : 0);
