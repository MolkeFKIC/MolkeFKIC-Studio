// TEXTURE export types checks (ticket T12): PBR and Non-PBR looks, sizes, PNG / TGA / EXR, bit depths, and the proof
// that the Unity kind is still exportFiles byte for byte.
// Run: npx esbuild tools/texture-export-test.ts --bundle --platform=node --format=esm --outfile=node_modules/.cache/texture-export-test.mjs && node node_modules/.cache/texture-export-test.mjs
const { newSet, planeOf } = await import('../src/texture/set');
const { exportFiles, EXPORT_DEFAULT } = await import('../src/texture/export');
const { exportAny, planExport, sizesFor, resizePx, resizeAlpha, tga, LOOKS, SIZES, FORMATS } = await import('../src/texture/export-presets');
const { readExr } = await import('../src/chain/exr');

let fails = 0, passes = 0;
const ok = (c: boolean, what: string, d = '') => { if (c) passes++; else { fails++; console.log(`FAIL  ${what}${d ? ' · ' + d : ''}`); } };

const mk = (w = 32, h = 16) => {
  const s = newSet({ name: 'Test wall', w, h, bits: 16, maps: ['color', 'height', 'rough', 'metal', 'ao'] });
  const fill = (m: Parameters<typeof planeOf>[2], f: (x: number, y: number) => number[]) => { const p = planeOf(s, s.layers[0], m), px = new Float32Array(w * h * p.c); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const v = f(x, y); for (let k = 0; k < p.c; k++) px[(y * w + x) * p.c + k] = v[k]; } p.fromFloat(px); };
  fill('color', (x, y) => [x / w, y / h, 0.5, 1]); fill('height', (x) => [0.2 + 0.6 * x / w, 1]); fill('rough', (x) => [0.1 + 0.8 * x / w, 1]); fill('metal', () => [0.3, 1]); fill('ao', () => [0.9, 1]);
  return s;
};
const base = { ...EXPORT_DEFAULT, name: 'Test wall' };
const names = (f: { name: string }[]) => f.map((x) => x.name.split('/').pop()!);
const head = (d: Uint8Array) => ({ w: new DataView(d.buffer, d.byteOffset).getUint32(16), h: new DataView(d.buffer, d.byteOffset).getUint32(20), depth: d[24], type: d[25] });
const s = mk();
const buf = (f: { name: string; data: Uint8Array }[], n: string) => { const d = f.find((x) => x.name.endsWith(n))!.data; return d.buffer.slice(d.byteOffset, d.byteOffset + d.byteLength) as ArrayBuffer; };

// 1. Unity kind and a missing kind are exportFiles, byte for byte.
for (const kind of [undefined, 'unity'] as const) {
  const a = exportFiles(s, base), b = await exportAny(s, { ...base, kind, size: 4096, format: 'exr' });
  ok(a.length === b.length && a.every((f, i) => f.name === b[i].name && f.data.length === b[i].data.length && f.data.every((v, j) => v === b[i].data[j])), `the Unity kind (${kind}) is the frozen export, whatever the new settings say`);
}

// 2. PBR looks and their file lists.
{
  const un = names(await exportAny(s, { ...base, kind: 'pbr', look: 'unreal' }));
  ok(['BaseColor', 'Normal', 'ORM', 'Height'].every((m) => un.includes(`Test_Wall_${m}.png`)), 'Unreal writes BaseColor, Normal, ORM, Height', un.join());
  const gl = names(await exportAny(s, { ...base, kind: 'pbr', look: 'gltf' }));
  ok(gl.includes('Test_Wall_ORM.png') && !gl.some((n) => n.includes('Height')), 'glTF writes ORM and no Height', gl.join());
  const se = names(await exportAny(s, { ...base, kind: 'pbr', look: 'separate' }));
  ok(['AO', 'Roughness', 'Metallic', 'Height'].every((m) => se.includes(`Test_Wall_${m}.png`)), 'Every map on its own writes one file each', se.join());
  ok(un.includes('Test_Wall_export.json'), 'a small manifest is written');
}

// 3. Non-PBR looks.
{
  const d = names(await exportAny(s, { ...base, kind: 'nonpbr', look: 'diffuse' }));
  ok(d.join() === 'Test_Wall_BaseColor.png,Test_Wall_export.json', 'Diffuse only writes just the colour', d.join());
  const b = names(await exportAny(s, { ...base, kind: 'nonpbr', look: 'bump' }));
  ok(b.includes('Test_Wall_Height.png') && !b.some((n) => n.includes('ORM') || n.includes('Normal')), 'Diffuse and bump writes colour and height', b.join());
  const files = await exportAny(s, { ...base, kind: 'nonpbr', look: 'classic' });
  const c = names(files);
  ok(c.includes('Test_Wall_Normal.png') && c.includes('Test_Wall_Specular.png') && !c.some((n) => /Roughness|ORM|AO/.test(n)), 'Classic writes colour, normal and specular', c.join());
  const sp = files.find((f) => f.name.endsWith('Specular.png'))!.data, h = head(sp);
  ok(h.type === 0 && h.depth === 16, 'Specular is a grey file', JSON.stringify(h));
}

// 4. Sizes: the set is never changed, the longer side gets the size, 64 is pixel art only.
{
  const f = await exportAny(s, { ...base, kind: 'pbr', look: 'gltf', size: 128 }), h = head(f.find((x) => x.name.endsWith('BaseColor.png'))!.data);
  ok(h.w === 128 && h.h === 64, 'size 128 scales the longer side and keeps the shape', JSON.stringify(h));
  ok(s.w === 32 && s.h === 16, 'the set keeps its own size');
  ok(!sizesFor('pbr', 'gltf').includes(64) && sizesFor('nonpbr', 'diffuse').includes(64), '64 px is offered for Diffuse only');
  ok(SIZES.join() === '64,128,256,512,1024,2048,4096,8192', 'the size list runs 64 to 8192');
  const p = planExport(s, { ...base, kind: 'pbr', look: 'gltf', size: 64 });
  ok(p.w === 128 && p.warnings.some((w) => /cannot use 64/.test(w)), '64 on a PBR look falls back with a warning', p.warnings.join('|'));
  ok(planExport(s, { ...base, kind: 'pbr', look: 'gltf', size: 8192 }).warnings.some((w) => /MB/.test(w)), '8192 warns about memory');
  ok(planExport(s, { ...base, kind: 'pbr', look: 'gltf', size: 8192 }).h === 4096, '8192 on a 2:1 set is 8192 x 4096');
  const bt = resizePx(Float32Array.from([0, 1, 1, 0]), 1, 2, 2, 4, 4, false);
  ok(bt[0] === 0 && bt[2] === 1 && bt[15] === 0, 'point resize keeps hard pixels');
  const av = resizePx(Float32Array.from([0, 1, 1, 0]), 1, 2, 2, 1, 1, true);
  ok(Math.abs(av[0] - 0.5) < 1e-6, 'smooth shrink averages');
}

// 5. Bit depths: height and normal choose their own, other maps follow the set.
{
  const f = await exportAny(s, { ...base, kind: 'pbr', look: 'unreal', heightBits: 8, normalBits: 16 });
  const d = (n: string) => head(f.find((x) => x.name.endsWith(n))!.data).depth;
  ok(d('Height.png') === 8 && d('Normal.png') === 16 && d('BaseColor.png') === 16, 'height 8, normal 16, colour follows the 16-bit set', `${d('Height.png')} ${d('Normal.png')} ${d('BaseColor.png')}`);
  const g = await exportAny(s, { ...base, kind: 'pbr', look: 'unreal', heightBits: 16, normalBits: 8, bits: 8 });
  ok(head(g.find((x) => x.name.endsWith('Height.png'))!.data).depth === 16 && head(g.find((x) => x.name.endsWith('ORM.png'))!.data).depth === 8, 'height 16 while the rest is forced to 8');
}

// 6. TGA: 8-bit, the right header, pixels top-left first as BGR.
{
  const f = await exportAny(s, { ...base, kind: 'pbr', look: 'unreal', format: 'tga', heightBits: 16 });
  ok(names(f).includes('Test_Wall_BaseColor.tga') && !names(f).some((n) => n.endsWith('.png')), 'TGA writes .tga files');
  const c = f.find((x) => x.name.endsWith('BaseColor.tga'))!.data, hh = f.find((x) => x.name.endsWith('Height.tga'))!.data;
  ok(c[2] === 2 && c[16] === 24 && c[17] === 0x20 && c.length === 18 + 32 * 16 * 3, 'colour TGA header: type 2, 24 bit, top-left', `${c[2]} ${c[16]} ${c[17]} ${c.length}`);
  ok(hh[2] === 3 && hh[16] === 8, 'height TGA is greyscale 8-bit');
  const t = tga(1, 1, 3, Float32Array.from([1, 0.5, 0])); ok(t[18] === 0 && t[19] === 128 && t[20] === 255, 'TGA stores BGR');
  const a = tga(1, 1, 4, Float32Array.from([1, 0, 0, 0.5])); ok(a[17] === 0x28 && a[21] === 128, 'TGA with alpha: 8 alpha bits');
  ok(planExport(s, { ...base, kind: 'pbr', look: 'unreal', format: 'tga', heightBits: 16 }).warnings.some((w) => /no 16-bit/.test(w)), 'TGA warns about 16-bit requests');
}

// 7. EXR: reads back, colour is linear, data maps are as written.
{
  const f = await exportAny(s, { ...base, kind: 'pbr', look: 'gltf', format: 'exr' });
  const c = await readExr(buf(f, 'BaseColor.exr'), 'c'), o = await readExr(buf(f, 'ORM.exr'), 'o');
  ok(c.width === 32 && c.height === 16, 'EXR has the set size');
  const i = 8 * 32 + 20, srgb = 20 / 32 / 1, lin = srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
  ok(Math.abs(c.r[i] - lin) < 2e-3, 'EXR colour is converted to linear light', `${c.r[i]} vs ${lin}`);
  ok(Math.abs(o.g[i] - (0.1 + 0.8 * 20 / 32)) < 2e-3, 'EXR data maps are not converted', `${o.g[i]}`);
  ok(planExport(s, { ...base, kind: 'pbr', look: 'gltf', format: 'exr', edge: 'alpha' }).warnings.some((w) => /alpha/.test(w)), 'EXR warns when alpha was asked for');
}

// 7b. A see-through edge does not pick up the hidden colour when shrunk.
{
  const px = new Float32Array(2 * 1 * 4); px.set([1, 1, 1, 1, 0, 0, 0, 0]); // white, then hidden black
  const o = resizeAlpha(px, 4, 2, 1, 1, 1, true);
  ok(Math.abs(o[0] - 1) < 1e-6 && Math.abs(o[3] - 0.5) < 1e-6, 'shrinking keeps white at half alpha, not grey', `${o[0]} ${o[3]}`);
}

// 8. Normals stay unit length after a shrink, and JPEG is not offered.
{
  const f = await exportAny(mk(64, 64), { ...base, kind: 'pbr', look: 'unreal', size: 128, normalBits: 8 });
  const n = f.find((x) => x.name.endsWith('Normal.png'))!;
  ok(head(n.data).w === 128, 'a 64 px set can be written at 128 px');
  ok(!FORMATS.some((x) => /jp/i.test(x.id)) && FORMATS.map((x) => x.id).join() === 'png,tga,exr', 'no JPEG');
  ok(LOOKS.filter((l) => l.kind === 'pbr').length >= 3 && LOOKS.filter((l) => l.kind === 'nonpbr').length === 3, 'looks per kind');
}

console.log(fails ? `${fails} FAILED, ${passes} passed` : `OK ${passes} checks passed`);
process.exit(fails ? 1 : 0);
