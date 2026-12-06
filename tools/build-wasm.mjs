// Builds src/chain/wasm/dsp-wasm.ts from src/chain/wasm/dsp.wat (the TV Chain's SIMD filters).
// Run after changing the .wat:  node tools/build-wasm.mjs   (downloads the WebAssembly text compiler `wabt` once via npx)
import { readFileSync, writeFileSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { createRequire } from 'node:module';
let wabtPath;
try { wabtPath = createRequire(import.meta.url).resolve('wabt'); } catch {
  const dir = new URL('../node_modules/.cache/wabt/', import.meta.url).pathname;
  execSync(`npm install --prefix "${dir}" --no-save --no-audit --no-fund wabt@1.0.36`, { stdio: 'inherit' });
  wabtPath = createRequire(dir + 'x.js').resolve('wabt');
}
const wabt = await (await import(wabtPath)).default();
const src = new URL('../src/chain/wasm/dsp.wat', import.meta.url);
const mod = wabt.parseWat('dsp.wat', readFileSync(src, 'utf8'), { simd: true });
mod.validate();
const bin = Buffer.from(mod.toBinary({}).buffer);
writeFileSync(new URL('../src/chain/wasm/dsp-wasm.ts', import.meta.url),
  `// Made by tools/build-wasm.mjs from dsp.wat: do not edit by hand.\nexport const DSP_WASM = '${bin.toString('base64')}';\n`);
console.log(`dsp-wasm.ts: ${bin.length} bytes of WebAssembly`);
