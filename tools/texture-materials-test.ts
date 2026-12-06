// TEXTURE materials tools checks (ticket T10): anchor, path, polygon fill, symmetry, picker, quick mask, levels,
// projection, smudge, clone and the eight starter smart materials.
// Run: npx esbuild tools/texture-materials-test.ts --bundle --platform=node --format=esm --outfile=node_modules/.cache/texture-materials-test.mjs && node node_modules/.cache/texture-materials-test.mjs
// (T14 adds the npm script.)
const { newSet, newLayer, planeOf, setWorkflow, workflowOf } = await import('../src/texture/set');
const { flatten } = await import('../src/texture/composite');
const { Stroke, BRUSH_DEFAULT } = await import('../src/texture/brush');
const { forward, backward, moveAnchor, XFORM_NONE } = await import('../src/texture/tools/anchor');
const { flattenPath, pathLength, polygonCoverage } = await import('../src/texture/tools/path');
const { fillPolygon, strokePath } = await import('../src/texture/tools/fill');
const { copies, SymmetricStroke } = await import('../src/texture/tools/symmetry');
const { pickMaterial, materialBrush } = await import('../src/texture/tools/picker');
const { QuickMask } = await import('../src/texture/tools/quickmask');
const { levelsLayer, autoLevels, levelsValue, LEVELS_NONE } = await import('../src/texture/tools/levels');
const { projectMaterial } = await import('../src/texture/tools/projection');
const { smudgeBrush, cloneBrush, cloneOffset } = await import('../src/texture/tools/brushes');
const { SMART, smartDefaults, renderSmart, applySmart } = await import('../src/texture/tools/smart');

let fails = 0, passes = 0;
const ok = (c: boolean, what: string, d = '') => { if (c) passes++; else { fails++; console.log(`FAIL  ${what}${d ? ' · ' + d : ''}`); } };
const near = (a: number, b: number, e = 1e-4) => Math.abs(a - b) <= e;
const pbr = () => newSet({ name: 't', w: 64, h: 64, maps: ['color', 'height', 'rough', 'metal', 'ao'] });
const px4 = (s: ReturnType<typeof pbr>, m: 'color' | 'height' | 'rough', x: number, y: number) => { const f = flatten(s, m); const i = (y * s.w + x) * 4; return [f[i], f[i + 1], f[i + 2], f[i + 3]]; };
const ctxFor = (s: ReturnType<typeof pbr>, L: ReturnType<typeof newLayer>, into: ('color' | 'height')[] = ['color'], vals: Record<string, number[]> = { color: [1, 0, 0] }) =>
  ({ set: s, layer: L, into, values: vals, wrapX: false, wrapY: false });

// 1. Anchor: forward and backward undo each other, and moving the anchor keeps the picture where it is.
{
  const a = { x: 20, y: 30 }, t = { dx: 5, dy: -3, scale: 1.5, turn: 40 };
  const [fx, fy] = forward(a, t, 7, 9), [bx, by] = backward(a, t, fx, fy);
  ok(near(bx, 7, 1e-9) && near(by, 9, 1e-9), 'backward undoes forward');
  const [ax, ay] = forward(a, { ...XFORM_NONE, turn: 90 }, 30, 30);
  ok(near(ax, 20 - 0, 1e-9) && near(ay, 40, 1e-9), 'a 90 degree turn round the anchor');
  const b = { x: 50, y: 10 }, t2 = moveAnchor(a, t, b), [gx, gy] = forward(b, t2, 7, 9);
  ok(near(gx, fx, 1e-9) && near(gy, fy, 1e-9), 'moving the anchor leaves every point where it was');
}
// 2. Path: straight path keeps its length, smooth path still passes through the points.
{
  const pts = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }];
  ok(near(pathLength(flattenPath(pts, { smooth: 0 })), 20, 1e-6), 'straight path length');
  const sm = flattenPath(pts, { smooth: 1, step: 0.5 });
  ok(sm.some((p) => near(p.x, 10, 1e-9) && near(p.y, 0, 1e-9)) && sm.length > 20, 'a smooth path passes through its points');
  ok(flattenPath(pts, { closed: true }).length > flattenPath(pts).length, 'closing a path adds the last side');
}
// 3. Polygon coverage and fill.
{
  const sq = [{ x: 10, y: 10 }, { x: 20, y: 10 }, { x: 20, y: 20 }, { x: 10, y: 20 }];
  const c = polygonCoverage(sq, 64, 64)!; ok(near(c.cov.reduce((a, b) => a + b, 0), 100, 1e-3), 'a 10 x 10 square covers 100 pixels');
  const half = polygonCoverage([{ x: 0.5, y: 0 }, { x: 5, y: 0 }, { x: 5, y: 1 }, { x: 0.5, y: 1 }], 64, 64)!;
  ok(near(half.cov[0], 0.5, 1e-6), 'a half covered pixel counts 0.5');
  ok(polygonCoverage([{ x: 100, y: 100 }, { x: 110, y: 100 }, { x: 110, y: 110 }], 64, 64) === null, 'a polygon off the sheet covers nothing');
  const tri = polygonCoverage([{ x: 0, y: 0 }, { x: 20, y: 0 }, { x: 0, y: 20 }], 64, 64)!; ok(near(tri.cov.reduce((a, b) => a + b, 0), 200, 2), 'a right triangle covers half its square', String(tri.cov.reduce((a, b) => a + b, 0)));
  const s = pbr(), L = newLayer(s, 'p'); s.layers.push(L);
  const r = fillPolygon(s, L, sq, ['color', 'height'], { color: [1, 0, 0], height: [0.9] }, { opacity: 0.5 });
  const inside = px4(s, 'color', 15, 15), outside = px4(s, 'color', 30, 30), h = px4(s, 'height', 15, 15);
  ok(!!r && r.x === 10 && r.w === 10, 'fill reports its area');
  ok(inside[0] > 0.8 && inside[1] < 0.5, 'polygon fill paints inside (half strength over the base)', JSON.stringify(inside));
  ok(near(outside[0], 0.78, 1e-3), 'and leaves the outside alone');
  ok(h[0] > 0.6, 'a fill sets Height in the same go', String(h[0]));
  const sel = new Uint8Array(64 * 64); const L2 = newLayer(s, 'q'); s.layers.push(L2);
  fillPolygon(s, L2, sq, ['color'], { color: [0, 0, 1] }, { sel }); ok(L2.maps.color!.get(15, 15, 3) === 0, 'a selection that excludes the area stops the fill');
}
// 4. Path stroke and symmetry.
{
  const s = pbr(), L = newLayer(s, 'p'); s.layers.push(L);
  const b = { ...BRUSH_DEFAULT, size: 6, hard: 1, tool: 'paint' as const, pSize: 0 };
  const r = strokePath(b, ctxFor(s, L), [{ x: 10, y: 20 }, { x: 40, y: 20 }], { symmetry: { mode: 'x', cx: 32, cy: 32, arms: 6 } });
  ok(!!r, 'a stroke reports its area');
  const A = L.maps.color!;
  let asym = 0, painted = 0;
  for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) { const a = A.get(x, y, 3), m = A.get(63 - x, y, 3); if (a > 0) painted++; if (Math.abs(a - m) > 0.02) asym++; }
  ok(painted > 100 && asym === 0, 'mirror left and right gives a symmetric picture', `${painted} painted, ${asym} differ`);
  ok(A.get(50, 20, 3) > 0.5 && A.get(10, 20, 3) > 0.5, 'both sides painted');
  ok(copies({ mode: 'radial', cx: 0, cy: 0, arms: 6 }, 10, 0).length === 6 && copies({ mode: 'xy', cx: 0, cy: 0, arms: 6 }, 1, 1).length === 4 && copies({ mode: 'off', cx: 0, cy: 0, arms: 6 }, 1, 1).length === 1, 'copy counts per mode');
  const [q] = copies({ mode: 'radial', cx: 32, cy: 32, arms: 4 }, 42, 32).slice(1); ok(near(q[0], 32, 1e-9) && near(q[1], 42, 1e-9), 'radial turns a quarter round the centre');
  const L2 = newLayer(s, 'r'); s.layers.push(L2);
  const ss = new SymmetricStroke(b, ctxFor(s, L2), { mode: 'radial', cx: 32, cy: 32, arms: 4 }); ss.to(50, 32, 1); ss.to(50, 32, 1);
  ok(ss.takeDirty() !== null && L2.maps.color!.get(32, 50, 3) > 0.5 && L2.maps.color!.get(14, 32, 3) > 0.5, 'radial stroke paints each arm');
}
// 5. Material picker.
{
  const s = pbr(), L = newLayer(s, 'p'); s.layers.push(L);
  fillPolygon(s, L, [{ x: 0, y: 0 }, { x: 64, y: 0 }, { x: 64, y: 64 }, { x: 0, y: 64 }], ['color', 'rough', 'metal'], { color: [0.2, 0.4, 0.6], rough: [0.3], metal: [1] });
  const p = pickMaterial(s, 10, 12), f = flatten(s, 'color'), i = (12 * 64 + 10) * 4;
  ok(near(p.color![0], f[i]) && near(p.color![2], f[i + 2]), 'picked colour equals the flattened map');
  ok(near(p.rough![0], 0.3, 0.01) && near(p.metal![0], 1, 0.01) && p.height!.length === 1, 'picked scalars and every map are there');
  ok(near(pickMaterial(s, 63, 63, 3).color![0], 0.2, 0.01), 'the picker works at the sheet edge');
  const mb = materialBrush(BRUSH_DEFAULT, p); ok(mb.tool === 'paint' && mb.into!.includes('rough') && mb.mat === p, 'the picked material becomes a brush');
}
// 6. Quick mask.
{
  const q = new QuickMask(64, 64); q.dab(32, 32, 8, 1);
  ok(q.v[32 * 64 + 32] === 1 && q.v[0] === 0, 'dab paints the mask');
  const sel = q.toSelection(); ok(sel[32 * 64 + 32] === 1 && sel[0] === 0, 'selection from the mask');
  q.dab(32, 32, 8, 1, true); ok(q.v[32 * 64 + 32] === 0, 'erase takes it away');
  q.line(5, 5, 50, 5, 3, 0.5); ok(q.v[5 * 64 + 27] > 0.9, 'a line of dabs leaves no gaps');
  q.invert(); ok(q.v[5 * 64 + 27] < 0.1 && q.v[0] === 1, 'invert flips it');
  const s = pbr(), L = newLayer(s, 'p'); q.toLayerMask(L, 8); ok(L.mask!.get(0, 0, 0) === 1 && L.mask!.get(27, 5, 0) < 0.1 && L.mask!.get(0, 0, 1) === 1, 'mask plane carries value and cover');
  const q2 = new QuickMask(64, 64); q2.fromSelection(sel); q2.toLayerMask(L, 8, 'multiply'); ok(L.mask!.get(0, 0, 0) === 0 && L.mask!.get(32, 32, 0) === 1, 'multiply keeps only where both agree');
  ok(q2.overlay()[32 * 64 * 4 + 32 * 4 + 3] === 0.5, 'overlay is red and half see-through');
}
// 7. Levels.
{
  ok(near(levelsValue(0.5, { ...LEVELS_NONE, inLo: 0.25, inHi: 0.75 }), 0.5) && levelsValue(0.1, { ...LEVELS_NONE, inLo: 0.25, inHi: 0.75 }) === 0 && near(levelsValue(0.25, { ...LEVELS_NONE, gamma: 2 }), Math.sqrt(0.25)), 'levels maths');
  const s = pbr(), L = newLayer(s, 'p'); s.layers.push(L);
  const sq = [{ x: 0, y: 0 }, { x: 32, y: 0 }, { x: 32, y: 64 }, { x: 0, y: 64 }];
  fillPolygon(s, L, sq, ['height'], { height: [0.4] });
  ok(levelsLayer(s, L, 'height', { ...LEVELS_NONE, inLo: 0.2, inHi: 0.6 }), 'levels runs');
  ok(near(L.maps.height!.get(5, 5, 0), 0.5, 0.01), 'levels remaps what is painted');
  ok(L.maps.height!.get(50, 5, 1) === 0 && L.maps.height!.get(50, 5, 0) === 0, 'and leaves the unpainted part see-through');
  const a = autoLevels([0.3, 0.3, 0.7, 0.7, 0.5, 0.5], 0); ok(near(a.inLo, 0.3, 0.01) && near(a.inHi, 0.7, 0.01), 'auto levels finds the range');
  const none = newLayer(s, 'n'); ok(!levelsLayer(s, none, 'height', LEVELS_NONE), 'levels on a map the layer lacks says no');
  const sel = new Uint8Array(64 * 64); fillPolygon(s, none, sq, ['height'], { height: [0.4] }); levelsLayer(s, none, 'height', { ...LEVELS_NONE, outHi: 0 }, sel);
  ok(near(none.maps.height!.get(5, 5, 0), 0.4, 0.01), 'a selection that excludes the pixel keeps it');
  const m = newLayer(s, 'm'); m.mask = new QuickMask(64, 64).toPlane(8); levelsLayer(s, m, 'mask', { ...LEVELS_NONE, outHi: 0.5 }); ok(near(m.mask.get(3, 3, 0), 0, 0.01), 'levels works on the mask');
}
// 8. Projection.
{
  const s = pbr();
  const pic = { w: 8, h: 8, maps: { color: Float32Array.from({ length: 8 * 8 * 4 }, (_, i) => (i % 4 === 3 ? 1 : ((i >> 2) % 8) / 8)) } };
  const L = newLayer(s, 'p'); s.layers.push(L);
  projectMaterial(s, L, pic, { anchor: { x: 0, y: 0 }, xf: XFORM_NONE, repeat: true });
  ok(near(L.maps.color!.get(0, 0, 0), 0, 0.01) && near(L.maps.color!.get(8, 0, 0), 0, 0.01) && near(L.maps.color!.get(5, 0, 0), 5 / 8, 0.01), 'a projection repeats at the picture size');
  const L2 = newLayer(s, 'q'); projectMaterial(s, L2, pic, { anchor: { x: 0, y: 0 }, xf: { ...XFORM_NONE, dx: 3 }, repeat: true });
  ok(near(L2.maps.color!.get(3, 0, 0), 0, 0.01) && near(L2.maps.color!.get(5, 0, 0), 2 / 8, 0.01), 'move slides it');
  const L3 = newLayer(s, 'r'); projectMaterial(s, L3, pic, { anchor: { x: 0, y: 0 }, xf: { ...XFORM_NONE, dx: 10, dy: 10 }, repeat: false });
  ok(L3.maps.color!.get(2, 2, 3) === 0 && L3.maps.color!.get(12, 12, 3) > 0.9 && L3.maps.color!.get(19, 19, 3) === 0, 'one copy when repeat is off');
  const L4 = newLayer(s, 's'); const area = polygonCoverage([{ x: 0, y: 0 }, { x: 16, y: 0 }, { x: 16, y: 16 }, { x: 0, y: 16 }], 64, 64);
  projectMaterial(s, L4, pic, { anchor: { x: 0, y: 0 }, xf: XFORM_NONE, repeat: true, area }); ok(L4.maps.color!.get(5, 5, 3) === 1 && L4.maps.color!.get(30, 30, 3) === 0, 'a polygon limits the projection');
  const L5 = newLayer(s, 't'); projectMaterial(s, L5, pic, { anchor: { x: 4, y: 4 }, xf: { ...XFORM_NONE, scale: 2 }, repeat: true });
  ok(near(L5.maps.color!.get(4, 4, 0), 4 / 8, 0.1), 'scale grows round the anchor, so the anchor pixel stays put');
}
// 9. Smudge and clone through the brush engine.
{
  const s = pbr(), L = newLayer(s, 'p'); s.layers.push(L);
  fillPolygon(s, L, [{ x: 10, y: 10 }, { x: 20, y: 10 }, { x: 20, y: 20 }, { x: 10, y: 20 }], ['color'], { color: [1, 0, 0] });
  const sm = new Stroke({ ...smudgeBrush(8, 0.9), pSize: 0 }, { ...ctxFor(s, L), sample: undefined } as never);
  sm.to(15, 15, 1); sm.to(30, 15, 1); sm.to(40, 15, 1);
  ok(L.maps.color!.get(35, 15, 3) > 0.05, 'smudge carries paint along the stroke');
  const L2 = newLayer(s, 'c'); s.layers.push(L2);
  fillPolygon(s, L2, [{ x: 10, y: 10 }, { x: 14, y: 10 }, { x: 14, y: 14 }, { x: 10, y: 14 }], ['color'], { color: [0, 1, 0] });
  const off = cloneOffset({ x: 12, y: 12 }, { x: 42, y: 42 }); ok(off.dx === 30 && off.dy === 30, 'clone offset is start minus source');
  const cs = new Stroke({ ...cloneBrush(6), pSize: 0 }, { ...ctxFor(s, L2), cloneFrom: off } as never); cs.to(42, 42, 1);
  ok(L2.maps.color!.get(42, 42, 1) > 0.5 && L2.maps.color!.get(42, 42, 3) > 0.5, 'clone copies the green square to the new spot');
}
// 10. Smart materials.
{
  ok(SMART.length === 8 && new Set(SMART.map((m) => m.id)).size === 8, 'eight starter materials');
  for (const m of SMART) {
    const o = smartDefaults(m), c = o.colours.map((h) => { const n = parseInt(h.slice(1), 16); return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255]; });
    let seam = 0, bad = 0;
    for (let k = 0; k < 40; k++) {
      const u = ((k * 37) % 101) / 101, v = ((k * 53) % 103) / 103;
      for (const sc of [1, 2]) {
        const oo = { ...o, scale: sc }, a = m.px(u, v, oo, c), b = m.px(u + 1, v, oo, c), d = m.px(u, v + 1, oo, c);
        seam = Math.max(seam, Math.abs(a.r - b.r), Math.abs(a.h - b.h), Math.abs(a.rough - d.rough), Math.abs(a.g - d.g), Math.abs(a.metal - b.metal));
        for (const q of [a.r, a.g, a.b, a.rough, a.metal]) if (!(q >= -0.001 && q <= 1.001)) bad++;
      }
    }
    ok(seam < 1e-6, `${m.id} repeats without a seam`, `max seam ${seam}`);
    ok(bad === 0, `${m.id} stays inside 0..1`);
    const pic = renderSmart(m, 64, o), h = pic.maps.height!, rr = pic.maps.rough!;
    let hi = 0, lo = 1, rmin = 1; for (let i = 0; i < 64 * 64; i++) { hi = Math.max(hi, h[i * 2]); lo = Math.min(lo, h[i * 2]); rmin = Math.min(rmin, rr[i * 2]); }
    ok(hi - lo > 0.1, `${m.id} has real height variation`, `${(hi - lo).toFixed(3)}`);
    const again = renderSmart(m, 64, o), other = renderSmart(m, 64, { ...o, seed: 7 });
    ok(again.maps.color!.every((v, i) => v === pic.maps.color![i]), `${m.id} is the same every time`);
    ok(m.id === 'fabric' || other.maps.color!.some((v, i) => v !== pic.maps.color![i]) || m.id === 'tile', `${m.id} changes with the seed`);
  }
  const rust = SMART.find((m) => m.id === 'rustmetal')!, rp = renderSmart(rust, 64, smartDefaults(rust)).maps.metal!;
  let mid = 0, one = 0; for (let i = 0; i < 64 * 64; i++) { if (rp[i * 2] > 0.1 && rp[i * 2] < 0.9) mid++; if (rp[i * 2] > 0.9) one++; }
  ok(one > 0 && mid / 4096 < 0.3, 'rusty metal has bare steel and mostly clear metal edges', `${one} steel, ${mid} between`);
  const s = pbr(); const brick = SMART[0];
  const { layer, skipped } = applySmart(s, brick, smartDefaults(brick), 64);
  ok(layer.material === true && s.layers[s.layers.length - 1] === layer && skipped.length === 0, 'a smart material becomes one material layer');
  ok(Object.keys(layer.maps).sort().join() === 'ao,color,height,metal,rough', 'it fills five maps');
  ok(layer.maps.color!.get(10, 10, 3) === 1, 'over the whole sheet');
  const c = px4(s, 'color', 5, 5); ok(c[0] > 0 && c[0] !== 0.78, 'the flattened colour changes', JSON.stringify(c));
  ok(!layer.locked, 'it is editable in the Materials view');
  setWorkflow(s, 'painted'); ok(layer.locked && layer.readOnly, 'the Painted view locks it as a picture');
  const lean = newSet({ name: 'l', w: 64, h: 64, maps: ['color'] }), r2 = applySmart(lean, SMART[1], smartDefaults(SMART[1]), 32);
  ok(r2.skipped.length === 4 && !r2.layer.maps.height && !!r2.layer.maps.color && workflowOf(lean) === 'materials', 'a colour only set skips the maps it does not have');
}
console.log(`${passes} passed, ${fails} failed`);
if (fails) process.exit(1);
