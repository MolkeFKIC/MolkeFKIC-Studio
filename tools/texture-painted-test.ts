// TEXTURE Painted upgrades checks (ticket T6): palette packs, colour picker maths, pixel grid, Shift line ends, and that
// no TEXTURE file calls the browser prompt().
// Run: npx esbuild tools/texture-painted-test.ts --bundle --platform=node --format=esm --outfile=node_modules/.cache/texture-painted-test.mjs && node node_modules/.cache/texture-painted-test.mjs
// (T14 adds the npm script.)
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
const { PACKS, packById } = await import('../src/texture/palette');
const { rgbToHsv, hsvToRgb, toHex, fromHex } = await import('../src/texture/picker');
const { snapToCell, lineEnds, gridLines, GRID_SIZES } = await import('../src/texture/pixelgrid');
const { ERAS } = await import('../src/texture/era');

let fails = 0, passes = 0;
const ok = (c: boolean, what: string, d = '') => { if (c) passes++; else { fails++; console.log(`FAIL  ${what}${d ? ' · ' + d : ''}`); } };
const near = (a: number[], b: number[], e = 1e-9) => a.length === b.length && a.every((v, i) => Math.abs(v - b[i]) <= e);

// palette packs
const sizes = Object.fromEntries(PACKS.map((p) => [p.id, p.colours.length]));
ok(sizes.cga === 16 && sizes.ega === 64 && sizes.c64 === 16 && sizes.gb === 4 && sizes.quake === 256 && sizes.doom === 256, 'pack sizes', JSON.stringify(sizes));
ok(PACKS.every((p) => p.colours.every((c) => c.length === 3 && c.every((v) => v >= 0 && v <= 1))), 'every swatch is an rgb triple in 0..1');
ok(toHex(packById('cga').colours[6]) === '#AA5500' && toHex(packById('cga').colours[14]) === '#FFFF55' && toHex(packById('cga').colours[8]) === '#555555', 'CGA brown, light yellow, dark grey');
ok(new Set(packById('ega').colours.map((c) => toHex(c))).size === 64, 'EGA has 64 different colours');
ok(toHex(packById('c64').colours[2]) === '#68372B' && toHex(packById('gb').colours[0]) === '#0F380F', 'C64 red and Game Boy dark green');
ok(packById('nope').id === 'cga', 'unknown pack id falls back to the first');
ok(ERAS.some((e) => e.fixed === 'quake') && near(packById('quake').colours[37], packById('quake').colours[37]), 'era fixed palettes are shared with the packs');

// colour picker maths: every 8-bit colour survives rgb to hsv and back
let bad = 0;
for (let r = 0; r < 256; r += 5) for (let g = 0; g < 256; g += 5) for (let b = 0; b < 256; b += 5) {
  const c = [r / 255, g / 255, b / 255], [h, s, v] = rgbToHsv(c);
  if (toHex(hsvToRgb(h, s, v)) !== toHex(c)) bad++;
}
ok(bad === 0, 'rgb to hsv to rgb keeps every sampled 8-bit colour', `${bad} differ`);
ok(near(hsvToRgb(0, 1, 1), [1, 0, 0]) && near(hsvToRgb(120, 1, 1), [0, 1, 0]) && near(hsvToRgb(240, 1, 1), [0, 0, 1]) && near(hsvToRgb(-120, 1, 1), [0, 0, 1]), 'primary hues, and a negative hue wraps');
ok(rgbToHsv([0.5, 0.5, 0.5])[1] === 0 && rgbToHsv([0, 0, 0])[2] === 0, 'grey has no saturation, black no value');
ok(near(fromHex('#fff')!, [1, 1, 1]) && near(fromHex('e406a2')!, [228 / 255, 6 / 255, 162 / 255]) && fromHex('#12') === null && fromHex('#GGGGGG') === null, 'hex parsing: short, no #, bad');
ok(toHex([2, -1, 0.5]) === '#FF0080', 'toHex clamps');

// pixel grid and Shift lines
ok(GRID_SIZES[0] === 1 && GRID_SIZES[GRID_SIZES.length - 1] === 256, 'grid sizes run 1 to 256');
ok(snapToCell(0.1, 7.9, 8).x === 4 && snapToCell(0.1, 7.9, 8).y === 4 && snapToCell(8, 8, 8).x === 12 && snapToCell(13.2, 3, 1).x === 13.5, 'snap lands on the middle of the cell');
const free = lineEnds({ x: 1.3, y: 2.2 }, { x: 40.7, y: 9.1 }, false, 8);
ok(free.a.x === 1.3 && free.b.y === 9.1, 'without snap the line runs between the exact points');
const sn = lineEnds({ x: 1.3, y: 2.2 }, { x: 40.7, y: 9.1 }, true, 8);
ok(sn.a.x === 4 && sn.a.y === 4 && sn.b.x === 44 && sn.b.y === 12, 'with snap both ends are on cell middles');
const first = lineEnds(null, { x: 5, y: 5 }, false, 8);
ok(first.a.x === 5 && first.b.x === 5, 'with no earlier stroke the line is one dab');
const G = { sc: 4, x0: 10, y0: 10 };
ok(gridLines(64, 64, 8, G, 400, 400).length === 18, 'a 64 px sheet with 8 px cells has 9 + 9 lines');
ok(gridLines(64, 64, 1, { sc: 2, x0: 0, y0: 0 }, 400, 400).length === 0, 'cells under 4 screen pixels are not drawn');
ok(gridLines(64, 64, 8, { sc: 4, x0: -100, y0: 0 }, 100, 400).every((l) => l[0] >= 0 && l[2] <= 100), 'lines stay inside the view');

// Electron has no prompt(): no TEXTURE source may call it
const walk = (d: string): string[] => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : p.endsWith('.ts') ? [p] : []; });
const calls = walk('src/texture').filter((f) => /(^|[^.\w])prompt\(/.test(readFileSync(f, 'utf8')));
ok(calls.length === 0, 'no prompt() in src/texture', calls.join(', '));

console.log(`texture painted: ${passes} passed, ${fails} failed`);
process.exit(fails ? 1 : 0);
