// Contact sheet of the DVE library (for checking by eye and for the docs): every effect at three moments.
// Run: npx esbuild tools/dve-sheet.ts --bundle --platform=node --format=esm --outfile=node_modules/.cache/dve-sheet.mjs && node node_modules/.cache/dve-sheet.mjs out.png [filter]
import { writeFileSync } from 'node:fs';
import { png } from './png';
import { LIBRARY } from '../src/dve/library';
import { renderDve } from '../src/dve/engine';
import { testPictures } from '../src/dve/testpics';

const [out = 'dve-sheet.png', filter = ''] = process.argv.slice(2);
const list = LIBRARY.filter((p) => !filter || p.id.includes(filter) || p.category.toLowerCase().includes(filter));
const { a, b } = testPictures();
const TW = 180, TH = 144, TS = [0.25, 0.5, 0.75], COLS = 3 * 2;
const rows = Math.ceil(list.length / 2), W = TW * COLS, Hh = TH * rows;
const data = new Uint8ClampedArray(W * Hh * 4);
list.forEach((p, idx) => {
  TS.forEach((t, j) => {
    const o = renderDve(p, t, a, b);
    const ox = ((idx % 2) * 3 + j) * TW, oy = Math.floor(idx / 2) * TH;
    for (let y = 0; y < TH; y++) for (let x = 0; x < TW; x++) {
      const sx = 9 + Math.floor(x * 702 / TW), sy = Math.floor(y * 576 / TH), i = sy * 720 + sx;
      const chk = ((x >> 3) + (y >> 3)) & 1 ? 0.35 : 0.5, al = o.a[i];
      const q = ((oy + y) * W + ox + x) * 4;
      data[q] = 255 * (o.r[i] * al + chk * (1 - al)); data[q + 1] = 255 * (o.g[i] * al + chk * (1 - al)); data[q + 2] = 255 * (o.b[i] * al + chk * (1 - al)); data[q + 3] = 255;
    }
  });
});
writeFileSync(out, png({ width: W, height: Hh, data }));
console.log(`${list.length} effects -> ${out}`);
