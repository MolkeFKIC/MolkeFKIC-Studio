// TEXTURE material slot checks (ticket T7): slot names, add, copy, remove, and saving and opening groups.
// Run: npx esbuild tools/texture-sets-test.ts --bundle --platform=node --format=esm --outfile=node_modules/.cache/texture-sets-test.mjs && node node_modules/.cache/texture-sets-test.mjs
const { newSet, newLayer, planeOf, newGroup, addSet, blankSlot, copySlot, removeSet, slotName, groupNames } = await import('../src/texture/set');
const { groupJson, readGroupJson, readSetJson, setJson } = await import('../src/texture/project');
const { flatten } = await import('../src/texture/composite');

let fails = 0, passes = 0;
const ok = (c: boolean, what: string, d = '') => { if (c) passes++; else { fails++; console.log(`FAIL  ${what}${d ? ' · ' + d : ''}`); } };
const same = (a: Float32Array, b: Float32Array) => a.length === b.length && a.every((v, i) => v === b[i]);
const paint = (s: ReturnType<typeof newSet>, v: number) => planeOf(s, s.layers[0], 'color').fromFloat(Float32Array.from({ length: s.w * s.h * 4 }, (_, i) => i % 4 === 3 ? 1 : v));

// 1. Unity-safe names, and repeats get a number.
{
  const mk = (name: string, slot?: string) => { const s = newSet({ name, w: 8, h: 8 }); s.slot = slot; return s; };
  ok(slotName(mk('Brick wall')) === 'Brick_wall', 'spaces become underscores');
  ok(slotName(mk('3 doors')) === 'M_3_doors', 'a leading digit is fixed');
  ok(slotName(mk('!!!')) === 'Material', 'an empty name becomes Material');
  ok(slotName(mk('Set', 'Glass-01')) === 'Glass_01', 'the Unity material name wins over the set name');
  const g = newGroup(mk('Wall')); addSet(g, mk('wall!')); addSet(g, mk('Wall')); addSet(g, mk('Roof'));
  ok(groupNames(g).join() === 'Wall,wall_2,Wall_3,Roof', 'repeats get _2 and _3, whatever the letter case', groupNames(g).join());
}

// 2. Slots have their own layer stacks. New is empty, copy is independent.
{
  const a = newSet({ name: 'Body', w: 16, h: 16, maps: ['color', 'rough'], tile: 'both' }); paint(a, 0.3);
  const g = newGroup(a);
  const b = blankSlot(a, 'Glass'); addSet(g, b);
  ok(g.sets.length === 2 && g.active === 1 && g.sets[1] === b, 'a new slot opens after the old one');
  ok(b.w === 16 && b.maps.join() === 'color,rough' && b.tile === 'both' && b.layers.length === 1, 'a new slot has the same size, maps and tiling and one empty layer');
  ok(same(flatten(b, 'color'), flatten(blankSlot(a, 'x'), 'color')) && !same(flatten(a, 'color'), flatten(b, 'color')), 'the new slot does not hold the old paint');
  const c = copySlot(a, 'Body copy'); addSet(g, c);
  ok(same(flatten(a, 'color'), flatten(c, 'color')), 'a copy flattens like the original');
  const before = flatten(a, 'color'); paint(c, 0.9);
  ok(same(before, flatten(a, 'color')) && !same(before, flatten(c, 'color')), 'painting the copy leaves the original alone');
  ok(c.layers[0].id !== a.layers[0].id && c.slot === undefined, 'a copy gets new layer ids and no Unity name');
  newLayer(c, 'extra'); c.layers.push(newLayer(c, 'more'));
  ok(a.layers.length === 1, 'adding layers to the copy leaves the original stack alone');
}

// 3. Remove: the last slot stays, the open slot moves sensibly.
{
  const mk = (n: string) => newSet({ name: n, w: 8, h: 8 });
  const g = newGroup(mk('A')); addSet(g, mk('B')); addSet(g, mk('C'));
  ok(g.active === 2, 'C is open');
  ok(removeSet(g, 2) && g.sets.map((s) => s.name).join() === 'A,B' && g.active === 1, 'removing the open last slot opens the one before');
  g.active = 1; ok(removeSet(g, 0) && g.active === 0 && g.sets[0].name === 'B', 'removing an earlier slot keeps the same slot open');
  ok(!removeSet(g, 0) && g.sets.length === 1, 'the last slot cannot be removed');
  ok(!removeSet(g, 5), 'a bad index removes nothing');
}

// 4. Saving and opening.
{
  const a = newSet({ name: 'Body', w: 16, h: 16, maps: ['color', 'rough'] }); paint(a, 0.3);
  ok(groupJson(newGroup(a)) === setJson(a), 'a group of one saves as the plain set file');
  const g = newGroup(a); const b = blankSlot(a, 'Glass'); b.slot = 'Glass_01'; paint(b, 0.7); addSet(g, b);
  const back = readGroupJson(groupJson(g));
  ok(back.sets.length === 2 && back.active === 1, 'a two-slot file opens as two slots with the same one open');
  ok(back.sets[1].slot === 'Glass_01' && back.sets[1].name === 'Glass', 'slot names survive');
  ok(same(flatten(back.sets[0], 'color'), flatten(a, 'color')) && same(flatten(back.sets[1], 'color'), flatten(b, 'color')), 'every slot flattens the same after a round trip');
  ok(readSetJson(groupJson(g)).name === 'Glass', 'readSetJson on a slot file opens the open slot');
  const old = readGroupJson(setJson(a));
  ok(old.sets.length === 1 && old.active === 0 && same(flatten(old.sets[0], 'color'), flatten(a, 'color')), 'an old single-set file opens as one slot');
  let bad = false; try { readGroupJson('{"format":"nope"}'); } catch { bad = true; }
  ok(bad, 'a file of another kind is refused');
  const odd = JSON.parse(groupJson(g)); odd.active = 9;
  ok(readGroupJson(JSON.stringify(odd)).active === 0, 'a bad open index falls back to the first slot');
}

console.log(fails ? `${fails} failed, ${passes} passed` : `texture sets: ${passes} checks passed`);
if (fails) process.exit(1);
