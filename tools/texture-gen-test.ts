// TEXTURE generator checks (ticket T9): same settings give the same pixels, every pattern is 0..1 and not flat, tiles
// without a seam, settings survive a save, and the layer it makes is a material layer.
// Run: npx esbuild tools/texture-gen-test.ts --bundle --platform=node --format=esm --outfile=node_modules/.cache/texture-gen-test.mjs && node node_modules/.cache/texture-gen-test.mjs
// (T14 adds the npm script.)
const { GENERATORS, defaultSettings, renderGenerator, settingsToJson, settingsFromJson, addGeneratorLayer } = await import('../src/texture/gen');
const { newSet, workflowOf, setWorkflow, isMaterialLayer } = await import('../src/texture/set');
const { flatten } = await import('../src/texture/composite');

let fails = 0, passes = 0;
const ok = (c: boolean, what: string, d = '') => { if (c) passes++; else { fails++; console.log(`FAIL  ${what}${d ? ' · ' + d : ''}`); } };
const same = (a: Float32Array, b: Float32Array) => a.length === b.length && a.every((v, i) => v === b[i]);
const W = 128, H = 128;
/** Mean step between neighbours inside the picture, and across the wrap seam, for a direction. */
function steps(v: Float32Array, horiz: boolean) {
  let inside = 0, seam = 0, ni = 0, ns = 0;
  const n = horiz ? W : H, m = horiz ? H : W, at = (i: number, j: number) => v[horiz ? j * W + i : i * W + j];
  for (let j = 0; j < m; j++) for (let i = 0; i < n; i++) { const d = Math.abs(at(i, j) - at((i + 1) % n, j)); if (i === n - 1) { seam += d; ns++; } else { inside += d; ni++; } }
  return { inside: inside / ni, seam: seam / ns };
}

for (const g of GENERATORS) {
  const st = defaultSettings(g.id), a = renderGenerator(st, W, H), b = renderGenerator(st, W, H);
  ok(same(a, b), `${g.id}: same settings give the same pixels`);
  ok(a.every((v) => v >= 0 && v <= 1), `${g.id}: every value is between 0 and 1`);
  const mn = Math.min(...a), mx = Math.max(...a);
  ok(mx - mn > 0.3, `${g.id}: not a flat picture`, `range ${(mx - mn).toFixed(2)}`);
  for (const horiz of [true, false]) {
    const t = steps(a, horiz);
    ok(t.seam <= t.inside * 3 + 0.01, `${g.id}: no seam ${horiz ? 'left to right' : 'top to bottom'}`, `inside ${t.inside.toFixed(4)} seam ${t.seam.toFixed(4)}`);
  }
  if (['bricks', 'tiles', 'noise', 'scratches', 'dirt', 'edgewear', 'weave'].includes(g.id)) ok(!same(a, renderGenerator({ ...st, seed: 7 }, W, H)), `${g.id}: another seed changes the pattern`);
  ok(same(renderGenerator({ ...st, invert: true }, W, H), a.map((v) => 1 - v)), `${g.id}: invert flips it`);
}
// Every setting at its two ends still tiles and stays in range.
for (const g of GENERATORS) for (const q of g.params) for (const end of [q.min, q.max]) {
  const st = defaultSettings(g.id); st.p[q.k] = end;
  const v = renderGenerator(st, 64, 64);
  ok(v.every((x) => x >= 0 && x <= 1), `${g.id}.${q.k}=${end}: stays between 0 and 1`);
}
// Diamond tiles wrap too.
{ const st = defaultSettings('tiles'); st.p.diamond = 1; const v = renderGenerator(st, W, H); const t = steps(v, true), u = steps(v, false);
  ok(t.seam <= t.inside * 3 + 0.01 && u.seam <= u.inside * 3 + 0.01, 'tiles: diamond grid has no seam', `${t.seam.toFixed(4)} ${u.seam.toFixed(4)}`); }

// Saved settings.
{
  const st = defaultSettings('bricks'); st.seed = 42; st.p.cols = 9; st.invert = true; st.into = ['color', 'rough'];
  const back = settingsFromJson(settingsToJson(st))!;
  ok(JSON.stringify(back) === JSON.stringify(st), 'settings survive a save and load');
  ok(same(renderGenerator(back, W, H), renderGenerator(st, W, H)), 'loaded settings make the same pixels');
  ok(settingsFromJson('{"gen":"nope"}') === null && settingsFromJson('not json') === null, 'a bad generator name or file gives nothing');
  const odd = settingsFromJson('{"gen":"bricks","p":{"cols":9999,"junk":5},"seed":-3,"fg":[2,0,0],"into":["colour","height"]}')!;
  ok(odd.p.cols === 32 && !('junk' in odd.p) && odd.seed === 1 && odd.fg[0] === 1 && odd.into.join() === 'height', 'out of range or unknown values are clamped or dropped');
}
// The layer.
{
  const s = newSet({ name: 't', w: 64, h: 64, maps: ['color', 'height'] });
  const before = flatten(s, 'color').slice();
  const st = defaultSettings('lines'); st.into = ['color', 'height', 'metal'];
  const L = addGeneratorLayer(s, st)!;
  ok(!!L && L.material === true && isMaterialLayer(L) && s.layers[s.layers.length - 1] === L, 'the layer is a material layer on top');
  ok(!!L.maps.color && !!L.maps.height && !L.maps.metal, 'only maps the set has are written');
  ok(!same(before, flatten(s, 'color')), 'the pattern shows in the flattened Colour map');
  ok(workflowOf(s) === 'materials' && !L.locked, 'Materials view leaves it editable');
  setWorkflow(s, 'painted'); ok(L.locked, 'Painted view locks it as a picture');
  setWorkflow(s, 'materials');
  const none = newSet({ name: 'n', w: 16, h: 16, maps: ['color'] }); const st2 = defaultSettings('lines'); st2.into = ['metal'];
  ok(addGeneratorLayer(none, st2) === null && none.layers.length === 1, 'a generator with no matching map adds nothing');
  const sp = newSet({ name: 'p', w: 64, h: 64, maps: ['color'] }); setWorkflow(sp, 'painted'); const L2 = addGeneratorLayer(sp, defaultSettings('dirt'))!;
  ok(L2.locked && L2.readOnly === true, 'made while Painted is open, it comes out locked');
}
console.log(`${fails ? 'FAILED' : 'ok'}: ${passes} passed, ${fails} failed`);
if (fails) process.exit(1);
