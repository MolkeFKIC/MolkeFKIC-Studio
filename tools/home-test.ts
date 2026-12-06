// HOME COMPUTER tab checks: the spec table's numbers, the machines' colour rules (attribute clash, half-brite, HAM),
// the files it writes, and golden outputs of every template (so later interface or speed work can't change them).
//
// Run: npm run test:home               (fails if anything is wrong or any output moved)
//      npm run test:home -- --record   (ONLY after a deliberate, reviewed change to the research or the templates)
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

// the tab draws into ImageData; node has none
class ImageDataPoly { width: number; height: number; data: Uint8ClampedArray;
  constructor(a: number | Uint8ClampedArray, b: number, c?: number) {
    if (typeof a === 'number') { this.width = a; this.height = b; this.data = new Uint8ClampedArray(a * b * 4); }
    else { this.data = a; this.width = b; this.height = c ?? a.length / 4 / b; }
  } }
(globalThis as unknown as Record<string, unknown>).ImageData = ImageDataPoly;

const { MODES, modeById, master, vgaDefault, placement, SPEC, defaultRegisters } = await import('../src/home/machines');
const { newProject, paint, renderFrame, hamEncode, hamDecode, cellSlots, cellsAcross, cellsDown, regsFor } = await import('../src/home/picture');
const { TEMPLATES } = await import('../src/home/templates');
const { ilbm, sheet, palFrame, mapImage, projectJson, readProjectJson, tileSource, frameImage } = await import('../src/home/export');
const { flat, blankFrame, copperEvents, inkSecond, flashSwapped } = await import('../src/home/picture');
const anim = await import('../src/home/anim');
const kitM = await import('../src/home/kit');
const { teamRegs } = await import('../src/home/team');
const { unityKit } = await import('../src/home/unity');
const { aseprite } = await import('../src/home/aseprite');
const { moveStep } = await import('../src/home/move');
const { sortTurnaround } = await import('../src/home/blender');
const { autoPaint } = await import('../src/home/maps');
const zlibN = await import('node:zlib');
const { convert } = await import('../src/home/convert');
const { tvView, DEFAULT_VIEW } = await import('../src/home/display');

const FILE = 'docs/home-computer/golden.json';
const record = process.argv.includes('--record');
let fails = 0, passes = 0;
const ok = (cond: boolean, what: string, detail = '') => { if (cond) passes++; else { fails++; console.log(`FAIL  ${what}${detail ? ' · ' + detail : ''}`); } };
const near = (a: number, b: number, tol: number) => Math.abs(a - b) <= tol;

// ---------- 1. the spec table ----------
for (const m of SPEC.modes) {
  ok(!!SPEC.sources[m.source], `mode ${m.id} has a known source`);
  ok(!!SPEC.masters[m.master], `mode ${m.id} has a known master palette`);
}
const sizes: Record<string, number> = { amiga12: 4096, aga24: 16777216, st9: 512, ste12: 4096, vga18: 262144, ega64: 64, cga16: 16, c64: 16, zx: 16, bbc8: 8, cpc27: 27 };
for (const [id, n] of Object.entries(sizes)) ok(master(id).size === n, `master ${id} has ${n} colours`, String(master(id).size));
const distinct = (id: string) => new Set(Array.from({ length: master(id).size }, (_, k) => master(id).rgb(k).join(','))).size;
ok(distinct('zx') === 15, 'Spectrum: 15 different colours (bright black = black)');
ok(distinct('cpc27') === 27, 'CPC: 27 different colours');
ok(master('cga16').rgb(6).join() === '170,85,0', 'CGA colour 6 is brown (AA5500)');
ok(master('zx').rgb(2).join() === '215,0,0' && master('zx').rgb(10).join() === '255,0,0', 'Spectrum red normal 215, bright 255');
ok(master('vga18').rgb((63 << 12) | (42 << 6) | 21).join() === '255,170,85', 'VGA DAC 6 bits: 63 = 255, 42 = 170, 21 = 85');
ok(master('amiga12').rgb(0x5a).join() === '0,85,170', 'Amiga 12-bit 05A = 0,85,170');
// CPC firmware numbering: 9 G + 3 R + B
ok(master('cpc27').rgb(24).join() === '255,255,0' && master('cpc27').rgb(1).join() === '0,0,128' && master('cpc27').rgb(13).join() === '128,128,128', 'CPC firmware colours 24 yellow, 1 blue, 13 grey');
// VGA default table (IBM BIOS rule)
const v = vgaDefault();
ok(v.length === 256, 'VGA default table has 256 entries');
const vgaChecks: [number, number[]][] = [[6, [42, 21, 0]], [9, [21, 21, 63]], [16, [0, 0, 0]], [23, [24, 24, 24]], [31, [63, 63, 63]], [32, [0, 0, 63]], [36, [63, 0, 63]], [40, [63, 0, 0]],
  [44, [63, 63, 0]], [48, [0, 63, 0]], [52, [0, 63, 63]], [55, [0, 16, 63]], [56, [31, 31, 63]], [80, [45, 45, 63]], [104, [0, 0, 28]], [120, [0, 28, 0]], [176, [0, 0, 16]], [247, [11, 12, 16]], [248, [0, 0, 0]]];
for (const [i, c] of vgaChecks) ok(v[i].join() === c.join(), `VGA default colour ${i} = ${c.join(',')}`, v[i].join());
// C64: the measured RGB table's brightness order agrees with the chip's 9 luma levels (two independent sources)
{
  const m = SPEC.masters.c64 as unknown as { fixed: string[]; luma: number[] };
  const Y = m.fixed.map((h) => { const r = parseInt(h.slice(0, 2), 16), g = parseInt(h.slice(2, 4), 16), b = parseInt(h.slice(4, 6), 16); return 0.299 * r + 0.587 * g + 0.114 * b; });
  let bad = 0; for (let a = 0; a < 16; a++) for (let b = 0; b < 16; b++) if (m.luma[a] < m.luma[b] && Y[a] > Y[b] + 6) bad++;
  ok(bad === 0, 'C64: RGB table brightness follows the VIC-II luma levels', `${bad} pairs out of order`);
}

// ---------- 2. pixel shapes and placement on the PAL grid ----------
const par = (id: string) => modeById(id).par;
ok(near(par('ocs-lo'), 13.5 / 7.09379 * (4 / 3 * 576 / 702) / 2, 1e-9), 'Amiga low res pixel aspect from the clocks', par('ocs-lo').toFixed(4));
ok(near(par('ocs-lo'), 1.041, 0.001) && near(par('zx'), 1.055, 0.001) && near(par('c64-hires'), 0.937, 0.001) && near(par('st-lo'), 0.923, 0.001), 'pixel aspects: Amiga 1.041, Spectrum 1.055, C64 0.937, ST 0.923');
ok(near(par('c64-multi') / par('c64-hires'), 2, 1e-9), 'C64 multicolour pixels are exactly twice as wide');
ok(near(par('vga-13h'), 5 / 6, 1e-9), 'VGA 320 x 200 pixel aspect 5:6 on a 4:3 screen');
const seen: [string, number[]][] = [['ocs-lo', [1, 1]], ['ocs-hi', [1, 2]], ['c64-multi', [2, 1]], ['vga-13h', [5, 6]], ['bbc-2', [2, 1]], ['st-med', [1, 2]], ['zx', [1, 1]]];
for (const [id, s] of seen) ok(modeById(id).seen.join() === s.join(), `${id} exports "as seen" at ${s.join(' x ')}`, modeById(id).seen.join());
const pw = (id: string) => modeById(id).w * placement(modeById(id)).sx;
ok(near(pw('ocs-lo'), 609.0, 0.5) && near(pw('zx'), 493.7, 0.5) && near(pw('c64-hires'), 548.1, 0.5) && near(pw('st-lo'), 540, 0.01), 'screen widths on the 13.5 MHz grid: Amiga 609, Spectrum 494, C64 548, ST 540 samples');
ok(modeById('ocs-lo').h * placement(modeById('ocs-lo')).sy === 512 && modeById('zx').h * placement(modeById('zx')).sy === 384, 'screen heights: Amiga 512 lines, Spectrum 384 of 576');

// ---------- 3. colour rules ----------
{ // Spectrum attribute clash
  const mo = modeById('zx'), p = newProject(mo, 'screen', 256, 192, []), f = p.frames[0];
  paint(p, mo, f, 1, 1, 2); paint(p, mo, f, 2, 2, 2);                 // red ink in cell 0
  paint(p, mo, f, 5, 5, 1);                                           // blue: the cell's INK becomes blue
  const col = (x: number, y: number) => renderFrame(p, mo, f).data.slice((y * 256 + x) * 4, (y * 256 + x) * 4 + 3).join();
  ok(col(1, 1) === master('zx').rgb(1).join() && col(2, 2) === master('zx').rgb(1).join(), 'Spectrum: a new INK recolours the cell\'s earlier ink (attribute clash)');
  paint(p, mo, f, 3, 3, 10);                                          // bright red: BRIGHT for the whole cell
  ok(col(0, 0) === master('zx').rgb(15).join(), 'Spectrum: BRIGHT ink makes the cell\'s paper bright too', col(0, 0));
  ok(col(9, 0) === master('zx').rgb(7).join(), 'Spectrum: the next cell is untouched');
}
{ // C64 hi-res: 2 a cell
  const mo = modeById('c64-hires'), p = newProject(mo, 'screen', 320, 200, []), f = p.frames[0];
  paint(p, mo, f, 0, 0, 2); paint(p, mo, f, 1, 0, 2); paint(p, mo, f, 2, 0, 2); paint(p, mo, f, 3, 0, 5);
  const set = new Set<string>(); const img = renderFrame(p, mo, f);
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) set.add(img.data.slice((y * 320 + x) * 4, (y * 320 + x) * 4 + 3).join());
  ok(set.size <= 2, 'C64 hi-res: never more than 2 colours in an 8 x 8 cell', String(set.size));
}
{ // C64 multicolour: background + 3, the 4th colour clashes
  const mo = modeById('c64-multi'), p = newProject(mo, 'screen', 160, 200, []), f = p.frames[0];
  [2, 5, 7, 4].forEach((c, k) => { paint(p, mo, f, k, 0, c); paint(p, mo, f, k, 1, c); });
  const sl = cellSlots(p, mo, f, 0);
  ok(sl.length === 4 && sl[0] === 0, 'C64 multicolour: slot 0 is the shared background');
  const img = renderFrame(p, mo, f), set = new Set<string>();
  for (let y = 0; y < 8; y++) for (let x = 0; x < 4; x++) set.add(img.data.slice((y * 160 + x) * 4, (y * 160 + x) * 4 + 3).join());
  ok(set.size <= 4, 'C64 multicolour: at most 4 colours in a 4 x 8 cell', String(set.size));
}
{ // register modes: no clash, and half-brite
  const mo = modeById('ocs-ehb'), p = newProject(mo, 'screen', 320, 256, defaultRegisters(mo)), f = p.frames[0];
  p.regs[1] = 0xfff; paint(p, mo, f, 0, 0, 33);
  ok(renderFrame(p, mo, f).data.slice(0, 3).join() === '119,119,119', 'Extra half-brite: colour 33 = register 1 (FFF) halved = 777');
}
{ // HAM: decoding the encoder's pixel values gives exactly what it says it shows; base colours are exact
  for (const id of ['ocs-ham6', 'aga-ham8']) {
    const mo = modeById(id), p = newProject(mo, 'screen', 64, 8, defaultRegisters(mo)), f = p.frames[0], m = mo.m;
    for (let x = 0; x < 64; x++) for (let y = 0; y < 8; y++) {
      const t = x / 63, [r, g, b] = y < 4 ? [255 * t, 60, 200 * (1 - t)] : [80 + 100 * Math.sin(x / 5), 255 * t, 40];
      f.ham![y * 64 + x] = m.nearest(r, g, b);
    }
    f.ham![0] = p.regs[3];
    const e = hamEncode(p, mo, f, regsFor(p, mo)), d = hamDecode(64, 8, e.ctrl, regsFor(p, mo), m, mo.hamBits!);
    ok(d.every((c, i) => c === e.shown[i]), `${id}: decode(encode) = what the screen shows`);
    ok(e.shown[0] === p.regs[3], `${id}: a base colour is shown exactly`);
    ok(e.ctrl.every((c) => c < (1 << (mo.hamBits! + 2))), `${id}: pixel values fit ${mo.hamBits! + 2} bitplanes`);
  }
}

// ---------- 4. templates obey their machines ----------
const tps = TEMPLATES.map((t) => ({ t, p: t.make() }));
for (const { t, p } of tps) {
  const mo = modeById(p.modeId);
  ok(p.w <= mo.w && p.h <= mo.h, `template ${t.id}: canvas fits the screen`);
  if (mo.kind === 'registers' || mo.kind === 'ehb') ok(p.frames.every((f) => f.px.every((v) => v < mo.pens)), `template ${t.id}: every pixel is a real register`);
  if (mo.cell) {
    let worst = 0;
    for (const f of p.frames) { const img = renderFrame(p, mo, f); for (let cy = 0; cy < cellsDown(p, mo); cy++) for (let cx = 0; cx < cellsAcross(p, mo); cx++) {
      const s = new Set<string>(); for (let y = cy * mo.cell[1]; y < Math.min(p.h, (cy + 1) * mo.cell[1]); y++) for (let x = cx * mo.cell[0]; x < Math.min(p.w, (cx + 1) * mo.cell[0]); x++) s.add(img.data.slice((y * p.w + x) * 4, (y * p.w + x) * 4 + 3).join());
      worst = Math.max(worst, s.size); } }
    ok(worst <= mo.slots!, `template ${t.id}: no cell has more than ${mo.slots} colours`, String(worst));
  }
  // every colour on screen is one the machine can make
  const allowed = new Set(Array.from({ length: mo.m.fixed ? mo.m.size : 0 }, (_, k) => mo.m.rgb(k).join()));
  if (mo.m.fixed) { const img = renderFrame(p, mo, p.frames[0]); let bad = 0; for (let i = 0; i < img.data.length; i += 4) if (!allowed.has(`${img.data[i]},${img.data[i + 1]},${img.data[i + 2]}`)) bad++; ok(bad === 0, `template ${t.id}: only the machine's own colours`, `${bad} pixels`); }
}

// ---------- 5. files ----------
{
  const { p } = tps.find((x) => x.t.id === 'title')!, mo = modeById(p.modeId), b = ilbm(p, mo, 0);
  const s = (o: number, n: number) => String.fromCharCode(...b.subarray(o, o + n)), u32 = (o: number) => (b[o] << 24 | b[o + 1] << 16 | b[o + 2] << 8 | b[o + 3]) >>> 0;
  ok(s(0, 4) === 'FORM' && s(8, 4) === 'ILBM' && u32(4) === b.length - 8, 'IFF: FORM ILBM with the right length');
  const chunks: Record<string, Uint8Array[]> = {};
  for (let o = 12; o < b.length;) { const id = s(o, 4), n = u32(o + 4); (chunks[id] ??= []).push(b.subarray(o + 8, o + 8 + n)); o += 8 + n + (n & 1); }
  const bm = chunks.BMHD[0];
  ok((bm[0] << 8 | bm[1]) === 320 && (bm[2] << 8 | bm[3]) === 256 && bm[8] === 5, 'IFF BMHD: 320 x 256, 5 bitplanes');
  ok(chunks.CMAP[0].length === 96 && chunks.CMAP[0][0] === 0, 'IFF CMAP: 32 colours');
  const cr = chunks.CRNG[0];
  ok(chunks.CRNG.length === 2 && (cr[2] << 8 | cr[3]) === Math.round(8 * 16384 / 60) && cr[6] === 28 && cr[7] === 31 && (cr[5] & 1) === 1, 'IFF CRNG: range 28-31 at 8 steps a second, active');
  const body = chunks.BODY[0], rb = 40; let same = true;
  for (let y = 0; y < 256 && same; y++) for (let x = 0; x < 320; x++) { let val = 0; for (let pl = 0; pl < 5; pl++) if (body[(y * 5 + pl) * rb + (x >> 3)] & (0x80 >> (x & 7))) val |= 1 << pl; if (val !== p.frames[0].px[y * 320 + x]) { same = false; break; } }
  ok(same, 'IFF BODY: the bitplanes give back every pixel');
  const back = readProjectJson(projectJson(p));
  ok(back.frames[0].px.every((x, i) => x === p.frames[0].px[i]) && back.regs.join() === p.regs.join(), 'project file: saves and opens back the same');
}
{
  const { p } = tps.find((x) => x.t.id === 'infantry')!, mo = modeById(p.modeId), s = sheet(p, mo, { seen: false, zoom: 1 });
  ok(s.img.width === 64 && s.img.height === 128 && (s.json.frames as unknown[]).length === 32, 'sprite sheet: 8 directions x 4 frames of 16 x 16 = 64 x 128');
  const pf = palFrame(p, mo, 0);
  ok(pf.width === 720 && pf.height === 576 && pf.data[3] === 0, 'PAL frame of a unit: 720 x 576, see-through round it');
}
{ // converting a picture keeps the machine's rules
  const mo = modeById('zx'), p = newProject(mo, 'screen', 256, 192, []), img = new ImageData(256, 192);
  for (let i = 0; i < 256 * 192; i++) { img.data[i * 4] = (i * 7) & 255; img.data[i * 4 + 1] = (i >> 8) & 255; img.data[i * 4 + 2] = (i * 3) & 255; img.data[i * 4 + 3] = 255; }
  const f = convert(p, mo, img, { dither: 'diffusion', newPalette: true, strength: 1 }); p.frames[0] = f;
  const out = renderFrame(p, mo, f); let worst = 0;
  for (let cy = 0; cy < 24; cy++) for (let cx = 0; cx < 32; cx++) { const s = new Set<string>(); for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) { const i = ((cy * 8 + y) * 256 + cx * 8 + x) * 4; s.add(`${out.data[i]},${out.data[i + 1]},${out.data[i + 2]}`); } worst = Math.max(worst, s.size); }
  ok(worst <= 2, 'picture in (Spectrum, error diffusion): 2 colours a cell at most', String(worst));
}

// ---------- 5b. the 3 Dec additions (layers, loops, timing, kit, Unity, Aseprite, FLASH, copper, CGA composite) ----------
const extra: Record<string, Uint8ClampedArray> = {};
{ // layers: drawn as intent, flattened through the machine's rules (Spectrum clash still applies)
  const mo = modeById('zx'), p = newProject(mo, 'screen', 256, 192, []);
  p.layers = [{ name: 'Top', visible: true, lockAlpha: false }];
  const f = blankFrame(p, mo); ok(!!f.over && f.over.length === 1 && f.over[0] === null, 'layers: a new frame has an empty slot per layer');
  const base = f.px.slice(); f.over = [new Int32Array(256 * 192).fill(-1)];
  f.over[0][0] = 2; f.over[0][1] = 4; // red then green in one cell: the cell can hold two colours only
  const g = flat(p, mo, f); ok(g !== f && f.px.every((v, i) => v === base[i]), 'layers: flattening leaves the base untouched');
  ok(cellSlots(p, mo, g, 0).filter((c) => c === 2 || c === 4).length >= 1, 'layers: flattened pixels obey the cell colours');
  p.layers[0].visible = false; ok(flat(p, mo, f).px.every((v, i) => v === base[i]), 'layers: a hidden layer is not drawn');
  p.layers[0].visible = true; p.frames[0] = f;
  const back = readProjectJson(projectJson(p));
  ok(!!back.frames[0].over?.[0] && back.frames[0].over![0]![1] === 4 && back.frames[0].over![0]![2] === -1, 'layers: the project file keeps layer pixels');
}
{ // Spectrum FLASH: INK and PAPER swap every 16 fields
  const mo = modeById('zx'), p = newProject(mo, 'screen', 256, 192, []), f = p.frames[0];
  paint(p, mo, f, 0, 0, 2); f.flash = new Uint8Array(cellsAcross(p, mo) * cellsDown(p, mo)); f.flash[0] = 1;
  const a = renderFrame(p, mo, f, 0).data, b = renderFrame(p, mo, f, 16 / 50).data;
  ok(!flashSwapped(15 / 50) && flashSwapped(16 / 50) && !flashSwapped(32 / 50), 'FLASH: swaps at field 16, back at 32');
  ok(a[0] !== b[0] || a[1] !== b[1] || a[2] !== b[2], 'FLASH: the flashing cell changes');
  ok(a[8 * 4] === b[8 * 4] && a[8 * 4 + 1] === b[8 * 4 + 1], 'FLASH: the next cell does not');
  ok(readProjectJson(projectJson(p)).frames[0].flash?.[0] === 1, 'FLASH: kept in the project file');
  extra['FLASH: frame at field 16'] = b;
}
{ // CPC flashing inks with SPEED INK
  const mo = modeById('cpc-1'), p = newProject(mo, 'screen', mo.w, mo.h, defaultRegisters(mo));
  p.inkFlash = [-1, 6, -1, -1]; p.speedInk = [10, 5];
  ok(!inkSecond(p, 9 / 50) && inkSecond(p, 10 / 50) && !inkSecond(p, 15 / 50), 'CPC: SPEED INK 10,5 = 10 fields first, 5 second');
  ok(regsFor(p, mo, 10 / 50)[1] === 6 && regsFor(p, mo, 0)[1] === p.regs[1], 'CPC: ink 1 shows its second colour in the second part');
}
{ // Amiga copper: a register changes from a line down, the second change on a line one MOVE (8 low-res pixels) later
  const mo = modeById('ocs-lo'), p = newProject(mo, 'screen', mo.w, mo.h, defaultRegisters(mo));
  p.copper = [{ line: 10, reg: 0, colour: 0xf00 }, { line: 10, reg: 1, colour: 0x0f0 }];
  const ev = copperEvents(p, mo).get(10)!;
  ok(ev.length === 2 && ev[0][0] === 0 && ev[1][0] === 8, 'copper: first change at the left edge, the next 8 pixels on');
  const img = renderFrame(p, mo, p.frames[0]).data, px = (x: number, y: number) => Array.from(img.subarray((y * mo.w + x) * 4, (y * mo.w + x) * 4 + 3)).join();
  ok(px(5, 9) === mo.m.rgb(p.regs[0]).join() && px(5, 10) === mo.m.rgb(0xf00).join() && px(5, 200) === mo.m.rgb(0xf00).join(), 'copper: the colour holds from its line down');
  extra['copper: frame'] = img;
}
{ // CGA composite (NTSC only): solid colours stay, two-pixel stripes make a new colour
  const mo = modeById('cga-4'), p = newProject(mo, 'screen', 320, 200, [0]); p.cgaPalette = 'p1hi';
  const f = p.frames[0];
  for (let y = 0; y < 20; y++) for (let x = 0; x < 320; x++) f.px[y * 320 + x] = 3; // white band
  for (let y = 100; y < 120; y++) for (let x = 0; x < 320; x++) f.px[y * 320 + x] = x & 1 ? 1 : 0; // cyan / black stripes
  const rgbI = renderFrame(p, mo, f).data; p.cgaComposite = true; const co = renderFrame(p, mo, f).data;
  const at = (d: Uint8ClampedArray, x: number, y: number) => [d[(y * 320 + x) * 4], d[(y * 320 + x) * 4 + 1], d[(y * 320 + x) * 4 + 2]];
  ok(at(co, 160, 10).every((v) => v === 255), 'CGA composite: solid white stays white', at(co, 160, 10).join());
  const st = at(co, 160, 110), a = at(rgbI, 160, 110), b = at(rgbI, 161, 110);
  ok(at(co, 161, 110).join() === st.join(), 'CGA composite: a stripe pattern reads as one even colour');
  ok(st.join() !== a.join() && st.join() !== b.join(), 'CGA composite: and it is neither of the two drawn colours', st.join());
  ok(Math.abs(SPEC.cga.composite.hdotMHz.value / SPEC.cga.composite.subcarrierMHz.value - 4) < 1e-4, 'CGA composite: 4 dots a colour cycle');
  extra['CGA composite: frame'] = co;
}
{ // the timeline: reordering keeps loops, timing and points with their frames
  const mo = modeById('ocs-lo'), p = newProject(mo, 'unit', 16, 16, defaultRegisters(mo));
  p.dirs = 2; p.frames = Array.from({ length: 8 }, () => blankFrame(p, mo));
  p.frames.forEach((f, k) => { f.px[0] = k + 1; });
  p.holds = [1, 2, 3, 4]; p.tags = [{ name: 'Walk', from: 1, to: 3, mode: 'loop' }];
  p.points = [{ name: 'Hand', box: false, at: p.frames.map((_, k) => ({ x: k, y: 0 })) }];
  anim.reorder(p, mo, anim.moveTo(4, [0], 3));
  ok(p.frames.map((f) => f.px[0]).join() === '2,3,4,1,6,7,8,5', 'timeline: moving column 0 to the end moves it in every direction', p.frames.map((f) => f.px[0]).join());
  ok(p.holds!.join() === '2,3,4,1' && p.tags![0].from === 0 && p.tags![0].to === 2, 'timeline: timing and loops follow their frames');
  ok(p.points![0].at[3]!.x === 0 && p.points![0].at[7]!.x === 4, 'timeline: points follow their frames');
  anim.reorder(p, mo, anim.insertAfter(4, 1, true));
  ok(p.frames.length === 10 && p.frames[2].px[0] === p.frames[1].px[0] && p.frames[2] !== p.frames[1], 'timeline: insert a copy (its own pixels)');
  const seq = anim.sequence(p, p.tags![0]);
  ok(seq.length === 4 && seq.reduce((s, q) => s + q.fields, 0) === 2 + 3 + 3 + 4, 'loops: a loop plays its frames for their own holds');
  ok(anim.colAt(seq, 0) === seq[0].col && anim.colAt(seq, 2.5 / 50) === seq[1].col, 'loops: the preview picks the frame by time');
  ok(anim.mirrorPlan(8).join(';') === '3,5;2,6;1,7' && anim.mirrorPlan(4).join(';') === '1,3', 'west side: which directions mirror which');
  const f = blankFrame(p, mo); f.px[0] = 5; const m = anim.mirrored(p, mo, f);
  ok(m.px[15] === 5 && m.px[0] === 0, 'west side: a mirrored frame is flipped left to right');
}
{ // team colours: only the team run changes
  const mo = modeById('ocs-lo'), p = newProject(mo, 'unit', 16, 16, defaultRegisters(mo)); p.team = { lo: 4, hi: 6 };
  const r = teamRegs(p, mo, 220);
  ok(r.every((c, k) => (k >= 4 && k <= 6) || c === p.regs[k]), 'team colours: registers outside the run stay');
  ok(r.slice(4, 7).every((c) => c >= 0 && c < 4096), 'team colours: new colours are real machine colours');
}
{ // tile maps: flips and turns, edge painting
  ok(tileSource(15, 0, 16, 16, 4).join() === '0,0' && tileSource(0, 0, 16, 16, 1).join() === '15,0' && tileSource(0, 0, 16, 16, 2).join() === '0,15', 'tile map: turn and flips pick the right source pixel');
  const t = new Array(9).fill(-1); autoPaint(t, 3, 3, 1, 1, 16, false); autoPaint(t, 3, 3, 2, 1, 16, false);
  ok(t[4] === 16 + 2 && t[5] === 16 + 8, 'edge painting: neighbours pick tiles by which sides have ground', t.join());
}
{ // block pen: one dab fills its whole snapped square, through the machine's rules
  const { put } = await import('../src/home/draw');
  const mo = modeById('ocs-lo'), p = newProject(mo, 'screen', mo.w, mo.h, defaultRegisters(mo)), f = p.frames[0];
  put({ p, mo, f, size: 1, round: false, mirrorX: false, mirrorY: false, block: 4 }, 6, 9, 3);
  let n = 0, inside = true; for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) if (f.px[y * mo.w + x] === 3) { n++; if (x < 4 || x > 7 || y < 8 || y > 11) inside = false; }
  ok(n === 16 && inside, 'block pen: pixel (6, 9) with 4 x 4 blocks fills the square from (4, 8) to (7, 11)', String(n));
  const zm = modeById('zx'), zp = newProject(zm, 'screen', 256, 192, []), zf = zp.frames[0];
  put({ p: zp, mo: zm, f: zf, size: 1, round: false, mirrorX: false, mirrorY: false, block: 8 }, 3, 3, 2);
  ok(cellSlots(zp, zm, zf, 0).includes(2) && zf.px.slice(0, 8).every((v) => v === zf.px[0]), 'block pen: an 8 x 8 block on the Spectrum is one whole attribute cell');
}
{ // Move (Deluxe-style): no turn, no travel = the same brush
  const b = { w: 4, h: 2, pens: Int32Array.from([1, 2, 3, 4, 5, 6, 7, 8]) };
  const r = moveStep(b, { frames: 1, dx: 0, dy: 0, spinX: 0, spinY: 0, spinZ: 0, scaleFrom: 1, scaleTo: 1, ease: 'none', depth: 3 }, 0);
  ok(r.brush.w === 4 && r.brush.h === 2 && Array.from(r.brush.pens).join() === '1,2,3,4,5,6,7,8', 'Move: step 0 with nothing set is the brush itself');
  const h = moveStep(b, { frames: 3, dx: 10, dy: 0, spinX: 0, spinY: 0, spinZ: 180, scaleFrom: 1, scaleTo: 1, ease: 'none', depth: 3 }, 2);
  ok(Array.from(h.brush.pens).join() === '8,7,6,5,4,3,2,1', 'Move: a half turn flat turns the brush upside down', Array.from(h.brush.pens).join());
}
{ // Blender turnaround names
  const files = ['dir01_f001.png', 'dir00_f001.png', 'dir01_f000.png', 'dir00_f000.png'].map((name) => ({ name }));
  ok(sortTurnaround(files, 2).map((d) => d.map((f) => f.name).join('+')).join(' | ') === 'dir00_f000.png+dir00_f001.png | dir01_f000.png+dir01_f001.png', 'Blender: renders sorted into directions and frames');
}
{ // the Game Kit: presets, Unity names, keeping it
  ok(kitM.unityName('pick up') === 'PickUp' && kitM.unityName('2nd floor!') === '_2ndFloor' && kitM.unityName('Café bottle') === 'CafeBottle', 'Unity names: PascalCase, no leading digit, no accents');
  ok(kitM.uniqueNames(['Car', 'car', 'Car']).join() === 'Car,car2,Car3', 'Unity names: no two the same (as Windows sees them)');
  const mo = modeById('ocs-lo'), k = kitM.newKit(mo, 'Test kit');
  const side = kitM.PRESETS.find((q) => q.id === 'character-side')!, st = kitM.PRESETS.find((q) => q.id === 'states')!, ter = kitM.PRESETS.find((q) => q.id === 'terrain')!;
  const hero = kitM.newItem(k, side, 'Hero'), bottle = kitM.newItem(k, st, 'Bottle'), land = kitM.newItem(k, ter, 'Grass');
  ok(hero.tags!.length === 13 && hero.frames.length === side.loops.reduce((s, l) => s + l.count, 0), 'kit: a side-view character starts with all 13 poses as loops');
  ok(kitM.progress(hero).join() === '0,13', 'kit: nothing ticked yet');
  hero.frames[0].px[17] = 1; land.frames[0].px[0] = 1; land.map!.tiles[0] = 0; bottle.frames[1].px[0] = 2;
  k.folders.push({ name: 'Player characters', preset: side, items: [{ name: 'Hero', project: hero }] }, { name: 'Items with states', preset: st, items: [{ name: 'Bottle', project: bottle }] }, { name: 'Terrain', preset: ter, items: [{ name: 'Grass', project: land }] });
  const back = kitM.readKitJson(kitM.kitJson(k));
  ok(back.folders.length === 3 && back.folders[0].items[0].project.frames[0].px[17] === 1 && back.folders[0].items[0].project.tags!.length === 13, 'kit: saves and opens back the same');
  const files = await unityKit(k, async (img) => new Uint8Array(img.data.buffer.slice(0, 8)));
  const names = files.map((f) => f.name);
  ok(names.includes('TestKit/kit.json') && names.includes('TestKit/Editor/MolkeFKICKitImporter.cs') && names.some((n) => n.startsWith('TestKit/Scripts/')), 'Unity: kit.json, the importer and the scripts', names.slice(0, 6).join(' '));
  ok(names.every((n) => /^[A-Za-z0-9_\-./]+$/.test(n) && !n.includes(' ')), 'Unity: every file name is Unity-safe');
  ok(names.some((n) => /^TestKit\/PlayerCharacters\/Hero\/Hero_Idle_00\.png$/.test(n)), 'Unity: frames are named Item_Loop_00.png', names.filter((n) => n.includes('Hero')).slice(0, 3).join(' '));
  const kj = JSON.parse(new TextDecoder().decode(files.find((f) => f.name === 'TestKit/kit.json')!.data));
  const kh = kj.items.find((i: { name: string }) => i.name === 'Hero'), kb = kj.items.find((i: { name: string }) => i.name === 'Bottle'), kg = kj.items.find((i: { name: string }) => i.name === 'Grass');
  ok(kh.clips.length === 13 && kh.clips[0].name === 'Idle', 'Unity: one clip per pose');
  ok(kb.states.map((s: { name: string }) => s.name).join() === 'Full,Half,Empty', 'Unity: an item with states lists them');
  ok(kg.tiles.length === 16 && kg.maps[0].tiles[0] === 0, 'Unity: a tile set and its map');
  const cs = new TextDecoder().decode(files.find((f) => f.name.endsWith('MolkeFKICKitImporter.cs'))!.data);
  ok(cs.includes('AssetPostprocessor') && cs.includes('FilterMode.Point') && cs.includes('TextureImporterCompression.Uncompressed'), 'Unity: the importer sets Point filter and no compression');
  ok((cs.match(/\{/g) ?? []).length === (cs.match(/\}/g) ?? []).length, 'Unity: the importer\'s braces balance');
  // Aseprite: header, frames, layer, tags, a cel that inflates to the frame's pixels
  const a = await aseprite(hero, mo, { seen: false, zoom: 1 }), dv = new DataView(a.buffer, a.byteOffset, a.byteLength);
  ok(dv.getUint32(0, true) === a.length && dv.getUint16(4, true) === 0xa5e0 && dv.getUint16(6, true) === hero.frames.length && dv.getUint16(12, true) === 32, 'Aseprite: header (size, magic, frames, 32-bit colour)');
  ok(dv.getUint16(128 + 4, true) === 0xf1fa, 'Aseprite: first frame magic');
  const kinds: number[] = []; let o = 128 + 16, celOk = false; const nch = dv.getUint16(128 + 6, true);
  for (let c = 0; c < nch; c++) { const sz = dv.getUint32(o, true), ty = dv.getUint16(o + 4, true); kinds.push(ty);
    if (ty === 0x2005) { const w = dv.getUint16(o + 6 + 16, true), h = dv.getUint16(o + 6 + 18, true); const raw = zlibN.inflateSync(a.subarray(o + 6 + 20, o + sz)); const img = frameImage(hero, mo, 0, 0, { seen: false, zoom: 1 }); celOk = w === 32 && h === 32 && raw.length === w * h * 4 && raw.every((v, i) => v === img.data[i]); }
    o += sz; }
  ok(kinds.includes(0x2019) && kinds.includes(0x2004) && kinds.includes(0x2018) && kinds.includes(0x2005), 'Aseprite: palette, layer, tags and cel chunks', kinds.map((k) => k.toString(16)).join());
  ok(celOk, 'Aseprite: the cel inflates to the frame exactly');
}

// ---------- 6. golden outputs ----------
const sha = (u: Uint8ClampedArray | Uint8Array) => createHash('sha256').update(u).digest('hex').slice(0, 32);
const golden: Record<string, string | number[]> = {};
for (const { t, p } of tps) {
  const mo = modeById(p.modeId);
  golden[`${t.id}: frame 0`] = sha(renderFrame(p, mo, p.frames[0], 0, p.transparent0).data);
  golden[`${t.id}: all frames`] = sha(new Uint8Array(p.frames.flatMap((f) => Array.from(renderFrame(p, mo, f, 0, p.transparent0).data))));
  golden[`${t.id}: PAL frame`] = sha(palFrame(p, mo, 0, 0.5).data);
  if (p.map) golden[`${t.id}: map`] = sha(mapImage(p, mo, { seen: true, zoom: 1 }).data);
  if (p.make !== 'screen') golden[`${t.id}: sheet as seen x2`] = sha(sheet(p, mo, { seen: true, zoom: 2 }).img.data);
  if (mo.kind === 'registers' || mo.kind === 'ehb' || mo.kind === 'ham') golden[`${t.id}: IFF`] = sha(ilbm(p, mo, 0));
}
for (const [k, d] of Object.entries(extra)) golden[k] = sha(d);
// the TV view (through the TV Chain engine): a 24 x 18 grid of block averages, compared with a tolerance
{
  const { p } = tps.find((x) => x.t.id === 'title')!, mo = modeById(p.modeId);
  for (const conn of ['monitor', 'composite', 'rf'] as const) {
    const r = await tvView(palFrame(p, mo, 0), { ...DEFAULT_VIEW, connection: conn }, false, mo.lineRepeat);
    const gx = 24, gy = 18, out: number[] = [];
    for (let j = 0; j < gy; j++) for (let i = 0; i < gx; i++) { let s = 0, n = 0; for (let y = Math.floor(j * 576 / gy); y < Math.floor((j + 1) * 576 / gy); y++) for (let x = Math.floor(i * 768 / gx); x < Math.floor((i + 1) * 768 / gx); x++) { const k = (y * 768 + x) * 4; s += r.image.data[k] + r.image.data[k + 1] + r.image.data[k + 2]; n += 3; } out.push(+(s / n).toFixed(3)); }
    golden[`TV view (${conn}): block averages`] = out;
  }
}
if (record) {
  writeFileSync(FILE, JSON.stringify({ about: 'HOME COMPUTER tab golden outputs (npm run test:home). Re-record only after a reviewed change to the research or the templates, never for interface or speed work.', recorded: new Date().toISOString(), cases: golden }, null, 1) + '\n');
  console.log(`RECORDED ${Object.keys(golden).length} golden outputs to ${FILE}`);
} else {
  let saved: Record<string, string | number[]> = {};
  try { saved = JSON.parse(readFileSync(FILE, 'utf8')).cases; } catch { ok(false, `golden file ${FILE} missing (run with --record once)`); }
  for (const [k, val] of Object.entries(golden)) {
    const s = saved[k];
    if (Array.isArray(val)) ok(Array.isArray(s) && s.length === val.length && val.every((x, i) => Math.abs(x - (s as number[])[i]) <= 0.25), `golden: ${k}`, 'moved by more than 1/4 of an 8-bit step');
    else ok(s === val, `golden: ${k}`, `${s} -> ${val}`);
  }
}
console.log(`${fails ? 'FAILED' : 'PASSED'} · ${passes} checks passed, ${fails} failed`);
process.exit(fails ? 1 : 0);
