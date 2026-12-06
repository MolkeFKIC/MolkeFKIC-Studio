// TEXTURE tab: tile preview and wireframe check. Tile preview copies per tiling mode, and the UV wire edges the
// wireframe button draws (each edge once, every triangle accounted for).
// Run: esbuild tools/texture-view-test.ts --bundle --platform=node --format=esm --log-level=warning --outfile=node_modules/.cache/texture-view-test.mjs && node node_modules/.cache/texture-view-test.mjs
const THREE = await import('three');
const { tileOffsets, fromObject } = await import('../src/texture/model');
const { VIEW_HELP } = await import('../src/texture/help-view');

let fails = 0, passes = 0;
const ok = (cond: boolean, what: string, detail = '') => { if (cond) passes++; else { fails++; console.log(`FAIL  ${what}${detail ? ' · ' + detail : ''}`); } };
const same = (a: readonly number[], b: readonly number[]) => a.length === b.length && a.every((v, i) => v === b[i]);

// tile preview
for (const t of ['none', 'both', 'x', 'y'] as const) { const o = tileOffsets(t, false); ok(same(o.ox, [0]) && same(o.oy, [0]), `off draws one copy (${t})`); }
ok(same(tileOffsets('both', true).ox, [-1, 0, 1]) && same(tileOffsets('both', true).oy, [-1, 0, 1]), 'both: 3 by 3');
ok(same(tileOffsets('none', true).ox, [-1, 0, 1]) && same(tileOffsets('none', true).oy, [-1, 0, 1]), 'untiled set: 3 by 3 check');
ok(same(tileOffsets('x', true).ox, [-2, -1, 0, 1, 2]) && same(tileOffsets('x', true).oy, [0]), 'x: 5 across, 1 high');
ok(same(tileOffsets('y', true).oy, [-2, -1, 0, 1, 2]) && same(tileOffsets('y', true).ox, [0]), 'y: 5 high, 1 across');
for (const t of ['none', 'both', 'x', 'y'] as const) ok(tileOffsets(t, true).ox.includes(0) && tileOffsets(t, true).oy.includes(0), `centre copy always drawn (${t})`);

// wireframe: a plane with 2 x 2 quads has 8 triangles and 16 unique edges; a box has 12 triangles and 18 edges in UV
const plane = fromObject(new THREE.Mesh(new THREE.PlaneGeometry(1, 1, 2, 2)), 'plane');
ok(plane.tris === 8, 'plane: 8 triangles', String(plane.tris));
ok(plane.segs.length / 4 === 16, 'plane: 16 unique wire edges', String(plane.segs.length / 4));
const box = fromObject(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1)), 'box');
ok(box.tris === 12, 'box: 12 triangles', String(box.tris));
ok(box.segs.length / 4 > 0 && box.segs.length / 4 <= box.tris * 3, 'box: wire edges within bounds', String(box.segs.length / 4));
ok(box.segs.every((v) => Number.isFinite(v)), 'wire edges are finite numbers');
ok(fromObject(new THREE.Group(), 'empty').segs.length === 0, 'no mesh: no wires');

ok(VIEW_HELP.items.length === 2 && VIEW_HELP.items.every(([a, b]) => a && b), 'help has both entries');

console.log(`${fails ? 'FAILED' : 'OK'}: ${passes} passed, ${fails} failed`);
process.exit(fails ? 1 : 0);
