// Checks docs/dve-spec.json (the DVE tab's numbers): ids unique and start "D.", sources exist and their routes are
// on MolkeFKIC's precedence list, a stand-in says why, a non-stand-in names a source, confidence is H, M or L.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const x = JSON.parse(readFileSync(join(root, 'docs/dve-spec.json'), 'utf8'));
const routes = new Set(['owner_period_document', 'period_document', 'claude_research', 'google_note']);
const errors = [], seen = new Set();
for (const [k, s] of Object.entries(x.sources)) if (!routes.has(s.route)) errors.push(`source ${k}: route "${s.route}" is not on the precedence list`);
for (const p of x.params) {
  if (seen.has(p.id)) errors.push(`${p.id}: id used twice`);
  seen.add(p.id);
  if (!p.id.startsWith('D.')) errors.push(`${p.id}: DVE ids start with "D."`);
  for (const s of p.sources) if (!x.sources[s]) errors.push(`${p.id}: unknown source "${s}"`);
  if (!['H', 'M', 'L'].includes(p.confidence)) errors.push(`${p.id}: confidence must be H, M or L`);
  if (p.stand_in && !p.stand_in_reason) errors.push(`${p.id}: a stand-in must say why`);
  if (!p.stand_in && !p.sources.length) errors.push(`${p.id}: not a stand-in, so it needs a source`);
}
if (errors.length) { console.log(`DVE spec: ${errors.length} problem(s)\n` + errors.map((e) => '  ' + e).join('\n')); process.exit(1); }
console.log(`DVE spec OK: ${x.params.length} rows, ${Object.keys(x.sources).length} sources, ${x.params.filter((p) => p.stand_in).length} stand-ins (labelled).`);
