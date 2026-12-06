// Checks docs/print-lab-spec.json (every number the PRINT LAB tab uses). Run by npm run check:spec.
//  1. ids unique and start with "P."   2. every source exists and its route is on MolkeFKIC's precedence list
//  3. a stand-in says why; a value that is not a stand-in names a source   4. confidence H, M or L
//  5. every id the engine reads (src/print/*.ts, spec('P.x')) exists in the table
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const x = JSON.parse(readFileSync(join(root, 'docs/print-lab-spec.json'), 'utf8'));
const routes = new Set(['owner_period_document', 'claude_research', 'google_note']);
const errors = [], seen = new Set();
for (const [k, s] of Object.entries(x.sources)) if (!routes.has(s.route)) errors.push(`source ${k}: route "${s.route}" is not on the precedence list`);
for (const p of x.params) {
  if (seen.has(p.id)) errors.push(`${p.id}: id used twice`);
  seen.add(p.id);
  if (!p.id.startsWith('P.')) errors.push(`${p.id}: print lab ids start with "P."`);
  for (const s of p.sources) if (!x.sources[s]) errors.push(`${p.id}: unknown source "${s}"`);
  if (!['H', 'M', 'L'].includes(p.confidence)) errors.push(`${p.id}: confidence must be H, M or L`);
  if (p.stand_in && !p.stand_in_reason) errors.push(`${p.id}: a stand-in must say why`);
  if (!p.stand_in && !p.sources.length) errors.push(`${p.id}: not a stand-in, so it needs a source`);
  if (p.value === null && p.values === undefined && typeof p.parameter !== 'string') errors.push(`${p.id}: no value`);
}
const used = new Set();
for (const f of readdirSync(join(root, 'src/print'))) {
  if (!f.endsWith('.ts')) continue;
  for (const m of readFileSync(join(root, 'src/print', f), 'utf8').matchAll(/(?:spec|num|vals(?:<[^>]*>)?|describe)\('(P\.[\w.]+)'\)/g)) used.add(m[1]);
}
for (const id of used) if (!seen.has(id)) errors.push(`engine reads ${id}, which is not in the table`);
if (errors.length) { console.log(`Print Lab spec: ${errors.length} problem(s)\n` + errors.map((e) => '  ' + e).join('\n')); process.exit(1); }
console.log(`Print Lab spec OK: ${x.params.length} rows, ${Object.keys(x.sources).length} sources, ${x.params.filter((p) => p.stand_in).length} stand-ins (labelled), ${used.size} read by the engine.`);
