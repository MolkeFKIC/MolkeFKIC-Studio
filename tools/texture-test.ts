// TEXTURE tab checks: the maths that decides what lands in your game files. Bleeding (dilation), map packing for each
// preset, the normal map from Height (OpenGL, green up, seamless when tiling), the PNG writer, saving and opening a
// set, the brush engine, effects, the material bench, trim edges, the atlas packer and the era looks. Golden outputs
// make sure later interface or speed work never changes them.
//
// Run: npm run test:texture               (fails if anything is wrong or any output moved)
//      npm run test:texture -- --record   (ONLY after a deliberate, reviewed change to what the tab outputs)
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { inflateSync } from 'node:zlib';

const { newSet, newLayer, planeOf, forkSet } = await import('../src/texture/set');
const { Plane } = await import('../src/texture/plane');
const { flatten } = await import('../src/texture/composite');
const { normalFromHeight } = await import('../src/texture/maps');
const { packSet, exportFiles, png, nearestKept, dilate, EXPORT_DEFAULT } = await import('../src/texture/export');
const { setJson, readSetJson } = await import('../src/texture/project');
const { Stroke, BRUSH_DEFAULT } = await import('../src/texture/brush');
const { BRUSHES } = await import('../src/texture/library');
const { FILTERS } = await import('../src/texture/filters');
const { makeMaterial, MAT_DEFAULT } = await import('../src/texture/material');
const { evenStrips, trimHeight, pack, atlasPicture } = await import('../src/texture/trim');
const { ERAS, applyEra } = await import('../src/texture/era');
const { TEMPLATES, fromTemplate, templateFile, readTemplateFile } = await import('../src/texture/templates');
const { psdOfMap } = await import('../src/texture/psd');

const FILE = 'docs/texture/golden.json';
const record = process.argv.includes('--record');
let fails = 0, passes = 0;
const ok = (cond: boolean, what: string, detail = '') => { if (cond) passes++; else { fails++; console.log(`FAIL  ${what}${detail ? ' · ' + detail : ''}`); } };
const hash = (a: ArrayBufferView | string) => createHash('sha256').update(typeof a === 'string' ? a : new Uint8Array(a.buffer, a.byteOffset, a.byteLength)).digest('hex').slice(0, 16);
const q8 = (f: Float32Array) => Uint8Array.from(f, (v) => Math.round(Math.min(1, Math.max(0, v)) * 255));
const gold: Record<string, string> = {};

// ---------- 1. bleeding ----------
{
  const w = 16, h = 8, keep = new Uint8Array(w * h), px = new Float32Array(w * h * 3);
  for (let y = 2; y < 5; y++) for (let x = 3; x < 6; x++) { keep[y * w + x] = 1; px[(y * w + x) * 3] = 1; }
  const near = nearestKept(keep, w, h, 0); dilate(px, 3, near, false);
  ok([...Array(w * h).keys()].every((i) => px[i * 3] === 1), 'bleeding fills every empty pixel from the nearest island');
  const near2 = nearestKept(keep, w, h, 2); ok(near2[0] < 0 && near2[2 * w + 1] >= 0, 'bleed padding stops at the set distance');
}
// ---------- 2. normal from height ----------
{
  const w = 32, h = 32, H = new Float32Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) H[(y * w + x) * 4] = x / w; // rises to the right
  const n = normalFromHeight(H, w, h, 4, false);
  const c = (16 * w + 16) * 4;
  ok(n[c] < 0.5 && Math.abs(n[c + 1] - 0.5) < 1e-6 && n[c + 2] > 0.5, 'a slope up to the right tilts the normal left (OpenGL)', `${n[c]} ${n[c + 1]}`);
  const V = new Float32Array(w * h * 4); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) V[(y * w + x) * 4] = y / h; // rises downward
  const nv = normalFromHeight(V, w, h, 4, false); ok(nv[c + 1] > 0.5, 'a slope up towards the bottom of the picture is green up (v runs up)');
  const T = new Float32Array(w * h * 4); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) T[(y * w + x) * 4] = 0.5 + 0.5 * Math.sin(x / w * Math.PI * 2);
  const nt = normalFromHeight(T, w, h, 4, true);
  ok(Math.abs(nt[0] - nt[(w - 1) * 4] - (nt[4] - nt[0])) < 0.05, 'tiling normals have no seam at the wrap');
  gold.normal = hash(q8(nt));
}
// ---------- 3. PNG writer ----------
{
  const f = new Float32Array(4 * 3 * 4).map((_, i) => (i % 7) / 6);
  for (const bits of [8, 16] as const) {
    const p = png(4, 3, 4, bits, f);
    ok(p[0] === 0x89 && p[1] === 0x50 && p[25] === 6 && p[24] === bits, `PNG ${bits}-bit header`);
    const idat = (() => { let o = 8, parts: Uint8Array[] = []; while (o < p.length) { const len = (p[o] << 24 | p[o + 1] << 16 | p[o + 2] << 8 | p[o + 3]) >>> 0, type = String.fromCharCode(...p.slice(o + 4, o + 8)); if (type === 'IDAT') parts.push(p.slice(o + 8, o + 8 + len)); o += 12 + len; } return Buffer.concat(parts); })();
    const raw = inflateSync(idat), bpp = 4 * bits / 8;
    ok(raw.length === 3 * (1 + 4 * bpp), `PNG ${bits}-bit holds every pixel`);
    const v0 = bits === 8 ? raw[1 + 1] : (raw[1 + 2] << 8 | raw[1 + 3]);
    ok(v0 === Math.round(f[1] * (bits === 8 ? 255 : 65535)), `PNG ${bits}-bit values exact`);
    gold[`png${bits}`] = hash(p);
  }
}
// ---------- 4. a set: layers, brush strokes, effects, packing for every preset ----------
const s = newSet({ name: 'Test set', w: 96, h: 64, bits: 16, maps: ['color', 'height', 'rough', 'metal', 'ao', 'emit'], tile: 'both' });
{
  const L = s.layers[0];
  const paint = (id: string, pts: number[][], values: Record<string, number[]>, into: string[]) => {
    const b = { ...(BRUSHES.find((x) => x.id === id) ?? BRUSH_DEFAULT) };
    const st = new Stroke(b, { set: s, layer: L, into: (b.into ?? into) as never, values: values as never, wrapX: true, wrapY: true, sample: (m) => flatten(s, m) });
    for (const [x, y, p] of pts) st.to(x, y, p);
  };
  const path = (x0: number, y0: number, x1: number, y1: number) => Array.from({ length: 30 }, (_, i) => [x0 + (x1 - x0) * i / 29, y0 + (y1 - y0) * i / 29, 0.5 + 0.5 * Math.sin(i / 5)]);
  paint('basic/hard-round', path(10, 10, 90, 50), { color: [0.8, 0.2, 0.1] }, ['color']);
  paint('material/brass', path(80, 5, 20, 60), {}, ['color']);
  paint('height-and-bump/raise-hard', path(0, 32, 95, 32), {}, ['height']);
  paint('dirt-and-grime/' + (BRUSHES.find((b) => b.cat === 'Dirt and grime')!.id.split('/')[1]), path(50, 0, 50, 63), { color: [0.2, 0.15, 0.1] }, ['color']);
  const blurB = BRUSHES.find((b) => b.tool === 'blur'); if (blurB) paint(blurB.id, path(10, 50, 60, 10), {}, ['color']);
  ok(!!L.maps.color && !!L.maps.metal && !!L.maps.height, 'one stroke of a material brush paints every map it names');
  // wrap-around: a stroke over the right edge comes back on the left
  const wrapL = newLayer(s, 'Wrap'); s.layers.push(wrapL);
  const st = new Stroke({ ...BRUSH_DEFAULT, size: 20 }, { set: s, layer: wrapL, into: ['color'], values: { color: [0, 1, 0] }, wrapX: true, wrapY: true });
  st.to(94, 30, 1); st.to(95, 30, 1);
  const P = wrapL.maps.color!, q = new Float32Array(4); P.px(2, 30, q);
  ok(q[3] > 0.5 && q[1] > 0.9, 'tiling sets paint round the edge');
  // an effect and a generator
  const fx = FILTERS.find((f) => f.id === 'gauss')!, gen = FILTERS.find((f) => f.gen)!;
  const gl = newLayer(s, 'Gen'); s.layers.push(gl); const gp = planeOf(s, gl, 'color');
  gp.fromFloat(gen.run(gp.toFloat(), s.w, s.h, 4, Object.fromEntries(gen.params.map((p) => [p.k, p.def])), { fg: [1, 1, 1], bg: [0, 0, 0], wrap: true, seed: 1 }));
  gl.opacity = 0.4; gl.blend = 'overlay';
  const cp = planeOf(s, L, 'color'); cp.fromFloat(fx.run(cp.toFloat(), s.w, s.h, 4, Object.fromEntries(fx.params.map((p) => [p.k, p.def])), { fg: [1, 1, 1], bg: [0, 0, 0], wrap: true, seed: 1 }));
  for (const m of s.maps) gold[`flat-${m}`] = hash(q8(flatten(s, m)));
  for (const preset of ['master', 'urp', 'gltf', 'hdrp', 'painted', 'separate'] as const) for (const edge of ['dilate', 'alpha', 'none'] as const) {
    const out = packSet(s, { ...EXPORT_DEFAULT, preset, edge, name: 'T' });
    gold[`pack-${preset}-${edge}`] = hash(out.map((m) => m.suffix + hash(q8(m.data))).join('|'));
    if (preset === 'master' && edge === 'dilate') ok(out.map((m) => m.suffix).join(',') === 'BaseColor,Normal,ORM,Height,Emission', 'Master preset writes BaseColor, Normal, ORM, Height, Emission', out.map((m) => m.suffix).join(','));
    if (preset === 'urp' && edge === 'dilate') { const ms = out.find((m) => m.suffix === 'MetallicSmoothness')!; const r = flatten(s, 'rough'); ok(Math.abs(ms.data[3] - (1 - r[0])) < 1e-6, 'URP smoothness = 1 − roughness'); }
  }
  const files = exportFiles(s, { ...EXPORT_DEFAULT, name: 'Test set' });
  ok(files.some((f) => f.name === 'MolkeFKIC_Textures/Test_Set/texset.json') && files.some((f) => f.name === 'MolkeFKIC_Textures/Editor/MolkeFKICTextureImporter.cs'), 'export folder layout for Unity');
}
// ---------- 5. save and open ----------
{
  const j = setJson(s), back = readSetJson(j);
  ok(s.maps.every((m) => hash(q8(flatten(back, m))) === hash(q8(flatten(s, m)))), 'a saved set opens identical');
  const f = forkSet(s), L = f.layers[0], before = hash(q8(flatten(s, 'color')));
  new Stroke({ ...BRUSH_DEFAULT, size: 30 }, { set: f, layer: L, into: ['color'], values: { color: [0, 0, 1] }, wrapX: false, wrapY: false }).to(40, 30, 1);
  ok(hash(q8(flatten(s, 'color'))) === before, 'History copies never share changed pixels');
}
// ---------- 6. material bench ----------
{
  const w = 64, h = 64, ph = new Float32Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = (y * w + x) * 4, mortar = y % 16 < 2 || (x + (Math.floor(y / 16) % 2) * 16) % 32 < 2; const l = mortar ? 0.8 : 0.45 + 0.1 * Math.sin(x * 1.7 + y); ph[i] = l; ph[i + 1] = l * 0.7; ph[i + 2] = l * 0.5; ph[i + 3] = 1; }
  const out = makeMaterial(ph, w, h, { ...MAT_DEFAULT, metalColour: [0.8, 0.56, 0.4] }, true);
  for (const k of ['color', 'height', 'rough', 'metal', 'ao'] as const) gold[`mat-${k}`] = hash(q8(out[k]));
  ok(out.report.length >= 2, 'the PBR check reports');
}
// ---------- 7. trims, atlas, eras, templates ----------
{
  const t = newSet({ name: 'Trim', w: 64, h: 64 }); t.trims = evenStrips(64, 4);
  const th = trimHeight(t); gold.trim = hash(q8(th));
  ok(th[(8 * 64 + 10) * 2] > th[(0 * 64 + 10) * 2], 'bevelled strips are higher in the middle than at the edge');
  const pics = [{ name: 'a', w: 20, h: 30, rgba: new Float32Array(20 * 30 * 4).fill(1) }, { name: 'b', w: 40, h: 10, rgba: new Float32Array(40 * 10 * 4).fill(0.5) }];
  const items = pack(pics, 64, 64, 2)!; ok(!!items && items.every((a, i) => a.w === pics[i].w), 'atlas packs the pictures');
  gold.atlas = hash(q8(atlasPicture(pics, items, 64, 64, 2)));
  const g = new Float32Array(32 * 32 * 4); for (let i = 0; i < 32 * 32; i++) { g[i * 4] = (i % 32) / 31; g[i * 4 + 1] = Math.floor(i / 32) / 31; g[i * 4 + 2] = 0.5; g[i * 4 + 3] = 1; }
  for (const e of ERAS) { const r = applyEra(g, 32, 32, e); gold[`era-${e.id}`] = hash(q8(r.rgba));
    if (e.colours) { const set2 = new Set<string>(); for (let i = 0; i < 32 * 32; i++) set2.add(`${r.rgba[i * 4]},${r.rgba[i * 4 + 1]},${r.rgba[i * 4 + 2]}`); ok(set2.size <= e.colours, `${e.name}: at most ${e.colours} colours`, String(set2.size)); } }
  for (const tp of TEMPLATES) { const ts = fromTemplate(tp); ok(ts.w === tp.w && ts.maps.length === tp.maps.length, `template ${tp.id}`); }
  // layered Photoshop files: read back the header, the layer names and flags, and the merged picture
  for (const bits of [8, 16] as const) {
    const ps = newSet({ name: 'Psd', w: 48, h: 32, bits, maps: ['color', 'rough'], base: { color: [0.2, 0.4, 0.6, 1] } });
    const A = newLayer(ps, 'Red square'); ps.layers.push(A); const pa = planeOf(ps, A, 'color');
    for (let y = 4; y < 20; y++) for (let x = 6; x < 30; x++) pa.put(x, y, [1, 0, 0, 1]);
    const B = newLayer(ps, 'Shade (multiply)'); B.blend = 'multiply'; B.opacity = 0.5; ps.layers.push(B); const pb = planeOf(ps, B, 'color');
    for (let y = 0; y < 32; y++) for (let x = 20; x < 48; x++) pb.put(x, y, [0.5, 0.5, 0.5, 1]);
    const C = newLayer(ps, 'Hidden'); C.visible = false; ps.layers.push(C); planeOf(ps, C, 'color').put(1, 1, [0, 1, 0, 1]);
    const D = newLayer(ps, 'Clipped'); D.clip = true; ps.layers.push(D); planeOf(ps, D, 'color').put(25, 10, [0, 0, 1, 1]);
    const E = newLayer(ps, 'Invert', 'adjust'); E.adjust = { kind: 'invert', p: {} }; E.opacity = 0.25; ps.layers.push(E);
    const R = newLayer(ps, 'Rough'); ps.layers.push(R); planeOf(ps, R, 'rough').put(3, 3, [0.7, 1]);
    const f = psdOfMap(ps, 'color'), dv = new DataView(f.buffer, f.byteOffset, f.byteLength);
    const sig = String.fromCharCode(...f.slice(0, 4));
    ok(sig === '8BPS' && dv.getUint16(4) === 1 && dv.getUint16(12) === 4 && dv.getUint32(14) === 32 && dv.getUint32(18) === 48 && dv.getUint16(22) === bits && dv.getUint16(24) === 3, `PSD ${bits}-bit header`);
    let p = 26 + 4 + dv.getUint32(26); p += 4 + dv.getUint32(p);          // skip colour mode data, image resources
    const lmLen = dv.getUint32(p), lmEnd = p + 4 + lmLen; p += 4;
    let li = p + 4;                                                         // layer info (8-bit) …
    if (bits === 16) { ok(dv.getUint32(p) === 0, 'PSD 16-bit: empty plain layer info'); li = p + 4 + 4 + 12; ok(String.fromCharCode(...f.slice(li - 8, li - 4)) === 'Lr16', 'PSD 16-bit layers in Lr16'); }
    const n = dv.getUint16(li); let q = li + 2; const names: string[] = [], flags: string[] = [];
    for (let k = 0; k < n; k++) {
      q += 16; const nc = dv.getUint16(q); q += 2 + nc * 6 + 4;
      const key = String.fromCharCode(...f.slice(q, q + 4)); const op = f[q + 4], clip = f[q + 5], fl = f[q + 6]; q += 8;
      const ex = dv.getUint32(q); q += 4; const nameAt = q + 4 + dv.getUint32(q) + 4; const nl = f[nameAt];
      names.push(String.fromCharCode(...f.slice(nameAt + 1, nameAt + 1 + nl))); flags.push(`${key}/${op}/${clip}/${fl}`); q += ex;
    }
    ok(names.join('|') === 'Base|Red square|Shade (multiply)|Hidden|Clipped|Invert (adjustment, baked)', `PSD ${bits}-bit layer names`, names.join('|'));
    ok(flags.join(' ') === 'norm/255/0/0 norm/255/0/0 mul /128/0/0 norm/255/0/2 norm/255/1/0 norm/255/0/0', `PSD ${bits}-bit blend, opacity, clip, hidden`, flags.join(' '));
    const img = lmEnd; ok(dv.getUint16(img) === 0, `PSD ${bits}-bit merged picture raw`);
    const flat = flatten(ps, 'color'), bpc = bits / 8, plane = 48 * 32 * bpc; let worst = 0;
    for (let c = 0; c < 4; c++) for (let i = 0; i < 48 * 32; i++) {
      const at = img + 2 + c * plane + i * bpc, v = bits === 8 ? f[at] / 255 : dv.getUint16(at) / 65535;
      worst = Math.max(worst, Math.abs(v - Math.min(1, Math.max(0, flat[i * 4 + c]))));
    }
    ok(worst <= 0.5 / (bits === 8 ? 255 : 65535) + 1e-9, `PSD ${bits}-bit merged picture = the set flattened`, String(worst));
    ok(f.length === img + 2 + 4 * plane, `PSD ${bits}-bit ends after the merged picture`);
    gold[`psd-${bits}`] = hash(f);
    if (!existsSync('node_modules/.cache')) mkdirSync('node_modules/.cache', { recursive: true });
    writeFileSync(`node_modules/.cache/texture-${bits}.psd`, f);
  }
  { const back = readTemplateFile(templateFile({ ...TEMPLATES[1], name: 'Mine' }));
    ok(back.name === 'Mine' && back.w === TEMPLATES[1].w && back.maps.join() === TEMPLATES[1].maps.join() && back.id !== TEMPLATES[1].id, 'own template file round trip');
    let bad = false; try { readTemplateFile('{"format":"other"}'); } catch { bad = true; } ok(bad, 'a wrong file is refused'); }
}

// ---------- golden ----------
if (record) {
  if (!existsSync('docs/texture')) mkdirSync('docs/texture', { recursive: true });
  writeFileSync(FILE, JSON.stringify(gold, null, 2) + '\n'); console.log(`Recorded ${Object.keys(gold).length} golden outputs in ${FILE}.`);
} else {
  const want = JSON.parse(readFileSync(FILE, 'utf8')) as Record<string, string>;
  for (const k of Object.keys(want)) ok(gold[k] === want[k], `golden: ${k}`, gold[k] === undefined ? 'missing' : 'output changed');
  for (const k of Object.keys(gold)) if (!(k in want)) ok(false, `golden: ${k}`, 'not recorded');
}
console.log(`${fails ? 'FAILED' : 'OK'}: ${passes} passed, ${fails} failed.`);
process.exit(fails ? 1 : 0);
