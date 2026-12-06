// Builds src/dve/modern/catalog.json, the DVE tab's "Modern extras" family, from the gl-transitions package
// (MIT, https://github.com/gl-transitions/gl-transitions). MolkeFKIC, 3 Dec 2026: modern effects are welcome as long as they
// are legal and clearly kept apart from the period library. Only MIT transitions that need no extra picture are kept.
// Each keeps its author, licence and description, and its GLSL is used as written (only whole comment lines dropped).
//
// Run: npm pack gl-transitions && tar xzf gl-transitions-*.tgz && node tools/build-modern.mjs package [skip.json]
//   skip.json (optional) = names that failed the browser check (tools/check-modern.mjs), left out.
import fs from 'node:fs';
import path from 'node:path';

const dir = process.argv[2];
if (!dir) { console.error('usage: node tools/build-modern.mjs <unpacked gl-transitions package folder> [skip.json]'); process.exit(1); }
const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
const all = JSON.parse(fs.readFileSync(path.join(dir, 'gl-transitions.json'), 'utf8'));
const skip = new Set(process.argv[3] ? JSON.parse(fs.readFileSync(process.argv[3], 'utf8')) : []);

// families, first matching tag wins (tags come most telling first)
const FAMILIES = [
  ['3D, folds and flips', ['3d', 'fold', 'flip', 'rotate', 'paper', 'cube']],
  ['Wipes and reveals', ['wipe', 'reveal', 'iris', 'radial', 'circle', 'shape']],
  ['Slides and pushes', ['slide', 'push', 'split', 'directional']],
  ['Zooms and speed', ['zoom', 'motion-blur', 'blur']],
  ['Liquid and organic', ['liquid', 'water', 'organic', 'wave', 'swirl', 'spiral', 'gravity', 'physical']],
  ['Glitch and retro', ['glitch', 'retro', 'chromatic', 'game', 'poster', 'palette']],
  ['Light and lenses', ['light', 'glow', 'lens', 'refraction', 'reflection', 'shadow']],
  ['Tiles, grids and blocks', ['grid', 'tiles', 'blocks', 'squares', 'mosaic', 'stripes']],
  ['Dissolves and blends', ['dissolve', 'blend', 'fade', 'noise', 'color']],
];
const family = (tags) => {
  for (const t of tags) for (const [f, ts] of FAMILIES) if (ts.includes(t)) return f;
  return 'Patterns and abstract';
};
const words = (n) => n.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/([A-Z])([A-Z][a-z])/g, '$1 $2');
const nice = (n) => { const w = words(n); return w.charAt(0) + w.slice(1).toLowerCase(); };
const strip = (glsl) => glsl.split('\n').filter((l) => !/^\s*\/\//.test(l) || /^\s*\/\/\s*(Author|License)\s*:/i.test(l)).join('\n').replace(/\n{3,}/g, '\n\n');

const out = [];
for (const t of all) {
  if (t.license !== 'MIT') continue;
  if (t.textures && Object.keys(t.textures).length) continue;
  if (skip.has(t.name)) continue;
  const params = {};
  for (const [k, p] of Object.entries(t.params)) {
    const q = { type: p.type, default: p.default };
    for (const f of ['min', 'max', 'step', 'color', 'description']) if (p[f] !== undefined) q[f] = p[f];
    params[k] = q;
  }
  out.push({ name: t.name, label: nice(t.name), family: family(t.tags ?? []), author: String(t.author ?? '').replace(/\s*<[^>]*>/g, '').trim(), license: t.license,
    description: t.description ?? '', tags: t.tags ?? [], preview: t.preview ?? 0.5, params, glsl: strip(t.glsl) });
}
out.sort((a, b) => a.family.localeCompare(b.family) || a.label.localeCompare(b.label));
// two files: the list (names, families, settings: the library reads it) and the shaders (only the renderer reads them)
const shaders = {}; for (const o of out) { shaders[o.name] = o.glsl; delete o.glsl; }
const doc = { source: `gl-transitions ${pkg.version} (npm), MIT, https://github.com/gl-transitions/gl-transitions`, count: out.length, transitions: out };
fs.writeFileSync('src/dve/modern/catalog.json', JSON.stringify(doc));
fs.writeFileSync('src/dve/modern/shaders.json', JSON.stringify(shaders));
fs.copyFileSync(path.join(dir, 'LICENSE'), 'src/dve/modern/LICENCE-gl-transitions.txt');
const fams = {}; for (const o of out) fams[o.family] = (fams[o.family] ?? 0) + 1;
console.log(`${out.length} modern transitions written (list ${(fs.statSync('src/dve/modern/catalog.json').size / 1024).toFixed(0)} KB, shaders ${(fs.statSync('src/dve/modern/shaders.json').size / 1024).toFixed(0)} KB)`, fams);
