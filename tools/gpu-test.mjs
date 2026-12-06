// npm run test:gpu: the graphics-card engine against the CPU engine, in Chromium (Playwright). Without a graphics
// card it uses Chromium's software WebGPU (SwiftShader), which checks the maths but not the speed.
import { build } from 'esbuild';
import { createServer } from 'node:http';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright'); // the machine's Playwright (not a project dependency)

const dir = 'node_modules/.cache/gpu-test';
mkdirSync(dir, { recursive: true });
await build({ entryPoints: ['tools/gpu-test.ts'], bundle: true, format: 'iife', outfile: `${dir}/test.js`, logLevel: 'warning' });
writeFileSync(`${dir}/index.html`, '<!doctype html><script src="test.js"></script>');
const files = { '/': `${dir}/index.html`, '/test.js': `${dir}/test.js`, '/spec.json': 'docs/tv-chain-spec.json' };
const server = createServer((q, r) => { const f = files[q.url]; if (!f) { r.writeHead(404); r.end(); return; } r.end(readFileSync(f)); });
await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
const browser = await chromium.launch({ args: ['--enable-unsafe-webgpu', '--enable-features=Vulkan', '--use-webgpu-adapter=swiftshader'] });
let code = 1;
try {
  const page = await browser.newPage();
  page.on('console', (m) => console.log('[page]', m.text()));
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  const r = await page.waitForFunction(() => window.result, null, { timeout: 600000 }).then((h) => h.jsonValue());
  if (r.error) console.log('ERROR', r.error);
  console.log(`Graphics-card engine against the CPU engine (adapter: ${r.adapter})\n`);
  for (const x of r.results || []) {
    console.log(`${x.pass ? 'PASS' : 'FAIL'}  ${x.name}: worst difference ${x.worst.toExponential(2)}${x.quant ? ` (${(x.share * 100).toFixed(3)} % of values over 1e-3, limit 0.5 %; mean ${x.mean.toExponential(1)}; worst limit two codes)` : ' (limit 1e-3)'}, ACC ${x.accCpu.toFixed(5)} / ${x.accGpu.toFixed(5)}; CPU ${x.cpuMs} ms, card ${x.gpuMs} ms${x.gpuMs2 ? ` first, ${x.gpuMs2} ms again` : ''}`);
  }
  code = r.ok ? 0 : 1;
  console.log(r.ok ? '\nPASSED' : '\nFAILED');
} finally { await browser.close(); server.close(); }
process.exit(code);
