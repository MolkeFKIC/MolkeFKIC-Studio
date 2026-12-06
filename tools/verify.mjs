// npm run verify: every check a branch must pass before it reaches main.
// Prints one line per check and the tail of a failing check's output only, so a run costs few tokens.
//   npm run verify                  all checks
//   npm run verify -- --only=chain,golden   just those (names as in the list below)
//   npm run verify -- --ci          for the Windows build: skips its own build step and the checks needing the cloud
//                                   browser or Python
// A full pass stamps .git/verify-ok with the tree it checked; the pre-push hook (.githooks/pre-push) trusts that stamp.
import { spawnSync, execSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const npm = (s) => `npm run --silent ${s}`;
const measureDir = mkdtempSync(join(tmpdir(), 'verify-measure-'));
const measurePics = ['public/help/molke.png', 'public/help/tiles/edit.jpg', 'public/help/tiles/camcorder.jpg'];
// [name, command, skipped by --ci]
const CHECKS = [
  ['build', npm('build'), true],
  ['lint', npm('lint'), false],
  ['spec', npm('check:spec'), false],
  ['look-file', 'node tools/check-look-file.mjs', false],
  ['unity-model', 'node tools/check-unity-model.mjs', false],
  ['chain', npm('test:chain'), false],
  ['golden', npm('test:golden'), false],
  ['golden-cache', npm('test:golden -- --cache'), false],
  ['dve', npm('test:dve'), false],
  ['extras', npm('test:extras'), false],
  ['editor', npm('test:editor'), false],
  ['audio', npm('test:audio'), false],
  ['audio-golden', npm('test:audio-golden'), false],
  ['music', npm('test:music'), false],
  ['music-golden', npm('test:music-golden'), false],
  ['home', npm('test:home'), false],
  ['print', npm('test:print'), false],
  ['camcorder', npm('test:camcorder'), false],
  ['caption', npm('test:caption'), false],
  ['texture', npm('test:texture'), false],
  ['texture-autosave', npm('test:texture-autosave'), false],
  ['texture-bake', npm('test:texture-bake'), true],
  ['texture-export', npm('test:texture-export'), false],
  ['texture-gen', npm('test:texture-gen'), false],
  ['texture-import', npm('test:texture-import'), false],
  ['texture-layers', npm('test:texture-layers'), false],
  ['texture-light', npm('test:texture-light'), false],
  ['texture-materials', npm('test:texture-materials'), false],
  ['texture-painted', npm('test:texture-painted'), false],
  ['texture-sets', npm('test:texture-sets'), false],
  ['texture-unity', npm('test:texture-unity'), false],
  ['texture-view', npm('test:texture-view'), false],
  ['desktop', npm('test:desktop'), false],
  ['dock', npm('test:dock'), true],
  ['modern', npm('test:modern'), true],
  ['gpu', npm('test:gpu'), true],
  ['measure', `python3 tools/lookmetrics_oracle.py ${measureDir} ${measurePics.join(' ')} && ${npm(`test:measure -- ${measureDir}`)}`, true],
];

const args = process.argv.slice(2);
const only = args.find((a) => a.startsWith('--only='))?.slice(7).split(',');
const ci = args.includes('--ci');
const run = CHECKS.filter(([n, , cloud]) => (only ? only.includes(n) : !(ci && cloud)));
const unknown = only?.filter((n) => !CHECKS.some(([c]) => c === n));
if (unknown?.length) { console.log(`unknown check(s): ${unknown.join(', ')}`); process.exit(2); }

let failed = [];
for (const [name, cmd] of run) {
  const t = Date.now();
  const r = spawnSync(cmd, { shell: true, encoding: 'utf8', maxBuffer: 1 << 28 });
  const s = ((Date.now() - t) / 1000).toFixed(0);
  if (r.status === 0) { console.log(`ok   ${name} (${s}s)`); continue; }
  failed.push(name);
  console.log(`FAIL ${name} (${s}s)`);
  const out = `${r.stdout ?? ''}${r.stderr ?? ''}`.trimEnd().split('\n');
  console.log(out.slice(-25).map((l) => `     ${l}`).join('\n'));
}

if (failed.length) {
  console.log(`\n${failed.length} of ${run.length} failed. Re-run just those: npm run verify -- --only=${failed.join(',')}`);
  process.exit(1);
}
console.log(`\nall ${run.length} passed`);
if (!only && !ci) {
  // Stamp the tree the checked files would commit as (tracked and new files), so committing them afterwards keeps it valid.
  try {
    const gitDir = execSync('git rev-parse --absolute-git-dir').toString().trim();
    const env = { ...process.env, GIT_INDEX_FILE: join(gitDir, 'verify-index') };
    execSync('git read-tree HEAD && git add -A', { env, shell: true, stdio: 'ignore' });
    writeFileSync(join(gitDir, 'verify-ok'), execSync('git write-tree', { env }).toString());
    rmSync(env.GIT_INDEX_FILE, { force: true });
  } catch { /* not a git checkout: nothing to stamp */ }
}
