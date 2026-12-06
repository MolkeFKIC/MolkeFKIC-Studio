// Checks every DVE "Modern extras" transition in a real browser (they are drawn by the graphics card, so the node
// golden check can't): each one must compile, start on picture A (progress 0), end on picture B (progress 1) and
// draw no NaN in the middle. Writes the names that fail to node_modules/.cache/modern-fail.json; rebuild the
// catalog without them with: node tools/build-modern.mjs <package folder> node_modules/.cache/modern-fail.json
// Run: npm run test:modern
import { build } from 'esbuild';
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
// Playwright: the project's own if it has one, else the machine's global install
const req = createRequire(import.meta.url);
let pw; try { pw = req('playwright'); } catch { pw = createRequire(execSync('npm root -g').toString().trim() + '/')('playwright'); }
const { chromium } = pw;
import fs from 'node:fs';

const entry = `
import { installGlx } from '../../../src/dve/glx';
import { LIBRARY } from '../../../src/dve/library';
import { renderDve } from '../../../src/dve/engine';
import { testPictures } from '../../../src/dve/testpics';
window.runCheck = () => {
  const ok = installGlx();
  if (!ok) return { error: 'no OffscreenCanvas' };
  const tp = testPictures(true);
  const key = (p) => ({ ...p, a: new Float32Array(p.w * p.h).fill(1) });
  const A = key(tp.a), B = key(tp.b);
  const diff = (o, P) => { let s = 0, n = 0; for (let y = 8; y < 568; y += 7) for (let x = 20; x < 700; x += 7) { const i = y * 720 + x; s += Math.abs(o.r[i] - P.r[i]) + Math.abs(o.g[i] - P.g[i]) + Math.abs(o.b[i] - P.b[i]); n += 3; } return s / n; };
  const fails = [], soft = [];
  let count = 0;
  for (const p of LIBRARY) {
    if (!p.glx) continue;
    count++;
    try {
      const o0 = renderDve(p, 0, A, B), o1 = renderDve(p, 1, A, B), om = renderDve(p, 0.5, A, B);
      let nan = false; for (let i = 0; i < om.r.length; i += 97) if (Number.isNaN(om.r[i]) || Number.isNaN(om.a[i])) { nan = true; break; }
      const d0 = diff(o0, A), d1 = diff(o1, B);
      if (nan || d0 > 0.08 || d1 > 0.08) fails.push({ name: p.glx.name, why: nan ? 'NaN' : 'ends: ' + d0.toFixed(3) + ' / ' + d1.toFixed(3) });
      else if (d0 > 0.02 || d1 > 0.02) soft.push({ name: p.glx.name, d0: +d0.toFixed(3), d1: +d1.toFixed(3) });
    } catch (e) { fails.push({ name: p.glx.name, why: String(e.message).slice(0, 200) }); }
  }
  return { count, fails, soft };
};`;
fs.mkdirSync('node_modules/.cache/modern', { recursive: true });
fs.writeFileSync('node_modules/.cache/modern/entry.js', entry);
await build({ entryPoints: ['node_modules/.cache/modern/entry.js'], bundle: true, format: 'iife', outfile: 'node_modules/.cache/modern/bundle.js', logLevel: 'warning', loader: { '.json': 'json' } });
fs.writeFileSync('node_modules/.cache/modern/index.html', '<!doctype html><meta charset="utf-8"><script src="bundle.js"></script>');
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage();
page.on('pageerror', (e) => console.log('page error:', e.message));
await page.goto('file://' + process.cwd() + '/node_modules/.cache/modern/index.html');
const r = await page.evaluate(() => window.runCheck());
await browser.close();
if (r.error) { console.log(r.error); process.exit(1); }
fs.writeFileSync('node_modules/.cache/modern-fail.json', JSON.stringify(r.fails.map((f) => f.name)));
for (const f of r.fails) console.log(`FAIL  ${f.name}: ${f.why}`);
if (r.soft.length) console.log(`(${r.soft.length} end a little off A or B, within tolerance: ${r.soft.map((s) => s.name).join(', ')})`);
console.log(`${r.count - r.fails.length} of ${r.count} modern transitions draw and run from A to B.`);
if (r.fails.length) process.exit(1);
