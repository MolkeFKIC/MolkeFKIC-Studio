import { defineConfig, type Plugin } from 'vite';
import { readFileSync } from 'node:fs';
import { execSync } from 'node:child_process';

// The app's version, shown on the top bar and the loading window. It comes from package.json, plus the day it was
// built and the code revision, so two builds of the same version can be told apart.
const version: string = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')).version;
let revision = '';
try { revision = execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim(); } catch { /* not a git checkout */ }
const built = new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const label = `v${version} · ${built}${revision ? ` · ${revision}` : ''}`;

function appVersion(): Plugin {
  return {
    name: 'app-version',
    // %APP_VERSION% in index.html becomes the label
    transformIndexHtml: (html) => html.replaceAll('%APP_VERSION%', label),
    // dist/build-info.json: the Electron loading window reads the same label from it
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'build-info.json', source: JSON.stringify({ version, built, revision, label }, null, 2) });
    },
  };
}

// Speed (4 Dec 2026): Vite keeps each inline worker's code as base64 and turns it back into bytes, one character at a
// time, as soon as the app loads: eight workers, about 4.6 MB, a quarter of a second at start-up. This keeps the code
// as plain text instead (a quarter smaller, nothing to turn back) and makes its Blob the first time the worker is
// started. Only how the worker's code is carried changes, not the code itself. If Vite's wrapper ever changes, the
// plugin leaves it alone.
function plainInlineWorkers(): Plugin {
  const make = 'const blob = typeof self !== "undefined" && self.Blob && new Blob([';
  const use = 'objURL = blob && (self.URL || self.webkitURL).createObjectURL(blob);';
  return {
    name: 'plain-inline-workers',
    enforce: 'post',
    transform(code, id) {
      if (!/[?&]worker&inline$/.test(id)) return null;
      const m = /const encodedJs = "([A-Za-z0-9+/=]*)";/.exec(code);
      const parts = [make, use, 'decodeBase64(encodedJs)', '"data:text/javascript;base64," + encodedJs', '{ type: "text/javascript;charset=utf-8" });'];
      if (!m || parts.some((x) => !code.includes(x))) return null;
      const text = Buffer.from(m[1], 'base64').toString('utf8');
      const out = code
        .replace(m[0], () => `const encodedJs = ${JSON.stringify(text)};`)
        .replace('const decodeBase64 = (base64) => Uint8Array.from(atob(base64), c => c.charCodeAt(0));', '')
        .replace(make, 'let blob0; const getBlob = () => blob0 ??= (typeof self !== "undefined" && self.Blob && new Blob([')
        .replace('decodeBase64(encodedJs)', 'encodedJs')
        .replace('{ type: "text/javascript;charset=utf-8" });', '{ type: "text/javascript;charset=utf-8" }));')
        .replace(use, 'const blob = getBlob(); ' + use)
        .replace('"data:text/javascript;base64," + encodedJs', '"data:text/javascript;charset=utf-8," + encodeURIComponent(encodedJs)');
      return { code: out, map: { mappings: '' } };
    },
  };
}

// base './' so the built page loads from a file inside the Windows app
export default defineConfig({ base: './', build: { outDir: 'dist', assetsInlineLimit: 0 }, plugins: [appVersion(), plainInlineWorkers()] });
