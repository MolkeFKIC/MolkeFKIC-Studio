// TEXTURE import checks (ticket T11): finding the map in a file name, grouping a folder, building the maps,
// flipping DirectX normals, packed maps, brush tips and brush files.
// Run: npx esbuild tools/texture-import-test.ts --bundle --platform=node --format=esm --log-level=warning --outfile=node_modules/.cache/texture-import-test.mjs && node node_modules/.cache/texture-import-test.mjs
const { roleOf, groupFiles, resample, buildMaps, addImportedLayer, importedSet, tipFromImage, tipToText, tipFromText, sizeOf } = await import('../src/texture/import');
const { newSet } = await import('../src/texture/set');
const { brushFile, readBrushFile, brushFromTip, BRUSHES } = await import('../src/texture/library');

let fails = 0, passes = 0;
const ok = (c: boolean, what: string, d = '') => { if (c) passes++; else { fails++; console.log(`FAIL  ${what}${d ? ' · ' + d : ''}`); } };
const img = (w: number, h: number, f: (x: number, y: number) => number[]) => {
  const rgba = new Float32Array(w * h * 4); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) rgba.set(f(x, y), (y * w + x) * 4);
  return { w, h, rgba };
};

// 1. File names
{
  const r = (n: string) => { const x = roleOf(n); return x ? `${x.role}${x.flipGreen ? '-dx' : ''}|${x.base}` : null; };
  ok(r('Brick_BaseColor.png') === 'color|Brick', 'Painter BaseColor', String(r('Brick_BaseColor.png')));
  ok(r('Brick_Normal.png') === 'normal|Brick', 'Painter Normal');
  ok(r('Brick_Roughness.png') === 'rough|Brick' && r('Brick_Metallic.png') === 'metal|Brick', 'roughness and metallic');
  ok(r('Brick_Ambient_occlusion.png') === 'ao|Brick' && r('Brick_Mixed_AO.png') === 'ao|Brick', 'Painter occlusion names');
  ok(r('Brick_Height.png') === 'height|Brick' && r('Brick_Emissive.png') === 'emit|Brick', 'height and emissive');
  ok(r('Bricks059_1K-JPG_Color.jpg') === 'color|Bricks059_1K-JPG', 'ambientCG Color', String(r('Bricks059_1K-JPG_Color.jpg')));
  ok(r('Bricks059_1K-JPG_NormalGL.jpg') === 'normal|Bricks059_1K-JPG' && r('Bricks059_1K-JPG_NormalDX.jpg') === 'normal-dx|Bricks059_1K-JPG', 'GL and DX normals');
  ok(r('Bricks059_1K-JPG_AmbientOcclusion.jpg') === 'ao|Bricks059_1K-JPG' && r('Bricks059_1K-JPG_Displacement.jpg') === 'height|Bricks059_1K-JPG', 'ambientCG occlusion and displacement');
  ok(r('plaster_diff_1k.png') === null, 'a resolution after the role is not guessed (no false hit)');
  ok(r('brick_wall_nor_gl_1k.png') === 'normal|brick_wall' || r('brick_wall_nor_gl_1k.png') === null, 'Poly Haven names do not crash');
  ok(r('Brick_ORM.png') === 'orm|Brick' && r('Brick_ARM.png') === 'orm|Brick', 'packed maps');
  ok(r('Brick_Glossiness.png') === 'gloss|Brick', 'glossiness');
  ok(r('Brick_preview.png') === null && r('albedo.png') === 'color|', 'unknown names are skipped, bare names work');
  ok(r('Armour.png') === null && r('Normality.png') === null, 'words that only end like a role are not read as one');
}

// 2. Grouping
{
  const g = groupFiles(['Brick/Brick_BaseColor.png', 'Brick/Brick_Normal.png', 'Brick/Brick_Roughness.png', 'Brick/readme.txt', 'Brick/Brick_preview.png',
    'Wood/Wood_BaseColor.png', 'Wood/Wood_NormalDX.png', 'Wood/Wood_NormalGL.png']);
  ok(g.length === 2 && g[0].name === 'Brick' && g[1].name === 'Wood', 'one group per folder and name', g.map((x) => x.name).join());
  ok(Object.keys(g[0].roles).sort().join() === 'color,normal,rough' && g[0].skipped.join() === 'Brick_preview.png', 'roles found, preview skipped');
  ok(g[1].roles.normal?.file.endsWith('NormalGL.png') && !g[1].roles.normal.flipGreen, 'the OpenGL normal beats the DirectX one');
  ok(groupFiles(['notes.txt', 'a.psd']).length === 0, 'no pictures, no groups');
  const bare = groupFiles(['Stone/albedo.png', 'Stone/normal.png']); ok(bare.length === 1 && bare[0].name === 'Stone', 'bare names take the folder name');
}

// 3. Resize and build
{
  const a = img(2, 2, (x, y) => [x, y, 0, 1]);
  ok(resample(a, 2, 2) === a, 'same size comes back untouched');
  const b = resample(a, 4, 4); ok(b.w === 4 && b.rgba[0] === 0 && Math.abs(b.rgba[(3 * 4 + 3) * 4] - 1) < 1e-6, 'bilinear keeps the corners');
  const col = img(4, 4, () => [0.2, 0.4, 0.6, 1]), nrm = img(4, 4, () => [0.5, 0.25, 1, 1]);
  const rough = img(4, 4, () => [0.8, 0.8, 0.8, 1]), gloss = img(4, 4, () => [0.8, 0.8, 0.8, 1]);
  const m = buildMaps({ color: col, normal: nrm, rough }, true, 4, 4);
  ok(Math.abs(m.maps.color![0] - 0.2) < 1e-6 && m.maps.color!.length === 64, 'colour copied');
  ok(Math.abs(m.maps.normal![1] - 0.75) < 1e-6 && m.maps.normal![3] === 1 && m.notes.some((n) => n.includes('DirectX')), 'DirectX normal has its green flipped');
  ok(Math.abs(m.maps.rough![0] - 0.8) < 1e-5 && m.maps.rough![1] === 1 && m.maps.rough!.length === 32, 'roughness is value and coverage');
  const gl = buildMaps({ gloss }, false, 4, 4); ok(Math.abs(gl.maps.rough![0] - 0.2) < 1e-5, 'glossiness is inverted into roughness');
  const both = buildMaps({ gloss, rough: img(4, 4, () => [0.1, 0.1, 0.1, 1]) }, false, 4, 4); ok(Math.abs(both.maps.rough![0] - 0.1) < 1e-5, 'a real roughness map beats glossiness');
  const orm = buildMaps({ orm: img(4, 4, () => [0.9, 0.5, 0.1, 1]) }, false, 4, 4);
  ok(Math.abs(orm.maps.ao![0] - 0.9) < 1e-5 && Math.abs(orm.maps.rough![0] - 0.5) < 1e-5 && Math.abs(orm.maps.metal![0] - 0.1) < 1e-5, 'ORM splits into occlusion, roughness, metal');
  const big = buildMaps({ color: img(8, 8, () => [1, 0, 0, 1]) }, false, 4, 4); ok(big.notes.some((n) => n.includes('resized')) && big.maps.color!.length === 64, 'a bigger picture is resized to the set');
  ok(sizeOf({ rough: img(8, 4, () => [0, 0, 0, 1]), color: img(16, 16, () => [0, 0, 0, 1]) }).w === 16, 'the set takes the colour picture\'s size');
}

// 4. Layers and sets
{
  const s = newSet({ name: 'T', w: 4, h: 4, maps: ['color'] }), before = s.layers.length;
  const L = addImportedLayer(s, 'Brick', buildMaps({ color: img(4, 4, () => [1, 0, 0, 1]), height: img(4, 4, () => [0.7, 0.7, 0.7, 1]) }, false, 4, 4));
  ok(s.layers.length === before + 1 && s.layers[s.layers.length - 1] === L && L.name === 'Brick', 'a layer is added on top');
  ok(s.maps.join() === 'color,height' && !!L.maps.color && !!L.maps.height && !L.maps.rough, 'only the maps given are switched on and filled', s.maps.join());
  const { set } = importedSet('Plank', { color: img(8, 4, () => [0, 1, 0, 1]), normal: img(8, 4, () => [0.5, 0.5, 1, 1]) }, false);
  ok(set.w === 8 && set.h === 4 && set.tile === 'both' && set.layers.length === 1 && set.maps.join() === 'color,normal', 'a new set has the pictures\' size, tiles, and one layer', `${set.w}x${set.h} ${set.maps.join()}`);
}

// 5. Brush tips and files
{
  const dark = img(8, 4, (x) => x < 4 ? [0, 0, 0, 1] : [1, 1, 1, 1]);   // opaque, mostly mid: left half black
  const lightPaper = img(4, 4, (x, y) => (x === 1 && y === 1) ? [0, 0, 0, 1] : [1, 1, 1, 1]);
  const t1 = tipFromImage(lightPaper); ok(t1.length === 128 * 128 && Math.max(...t1) > 0.9 && t1[0] < 1e-6, 'dark marks on white paint, the paper does not');
  const alpha = img(4, 4, (x) => [1, 1, 1, x === 2 ? 1 : 0]), t2 = tipFromImage(alpha);
  ok(t2[64 * 128 + 80] > 0.9 && t2[64 * 128 + 10] === 0, 'a see-through picture uses its alpha', `${t2[64 * 128 + 80]}`);
  const wide = tipFromImage(dark); let top = 0; for (let x = 0; x < 128; x++) top += wide[x]; ok(top === 0, 'a wide picture is fitted and centred (empty rows on top)');
  const text = tipToText(t2), back = tipFromText(text)!;
  ok(!!back && back.every((v, i) => Math.abs(v - t2[i]) < 1 / 255), 'a tip survives being written as text');
  ok(tipFromText('AAAA') === null && tipFromText(5) === null, 'a wrong tip is refused');
  const mine = [brushFromTip('Splat', 'splat'), { ...BRUSHES[0], name: 'Mine', cat: 'My brushes', id: 'my/x' }];
  const file = brushFile(mine, { splat: text }), r = readBrushFile(file);
  ok(r.brushes.length === 2 && r.brushes.every((b) => b.cat === 'My brushes' && b.id.startsWith('my/')), 'brushes come back in My brushes with new ids');
  ok(r.brushes[0].tip === 'image' && r.brushes[0].image === 'splat' && !!r.tips.splat, 'the tip comes back with its brush');
  ok(r.brushes[1].hard === BRUSHES[0].hard && r.brushes[1].size === BRUSHES[0].size, 'settings are kept');
  let threw = false; try { readBrushFile('{"format":"nope"}'); } catch { threw = true; } ok(threw, 'a wrong file is refused');
  const rough = readBrushFile(JSON.stringify({ format: 'molkefkic-texbrush', version: 1, brushes: [{ name: 'X', tool: 'paint', tip: 'round', size: 'big', evil: 1 }, { name: 'Y', tool: 'nope', tip: 'round' }, { name: 'Z', tool: 'paint', tip: 'image', image: 'q' }], tips: { q: 'AAAA' } }));
  ok(rough.brushes.length === 2 && rough.brushes[0].size === 24 && !('evil' in rough.brushes[0]) && Object.keys(rough.tips).length === 0, 'bad numbers fall back, unknown settings and bad tips are dropped');
}

console.log(`${fails ? 'FAIL' : 'PASS'}: ${passes} passed, ${fails} failed`);
process.exit(fails ? 1 : 0);
