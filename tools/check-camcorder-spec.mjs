// Checks docs/camcorder-spec.json (the CAMCORDER tab's numbers), run by npm run check:spec. Same rules as the
// extras file: ids unique and start with "CAM.", never redefine a TV Chain research row, every source known and on
// MolkeFKIC's precedence list, a stand-in says why, a non-stand-in names a source.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const x = JSON.parse(readFileSync(join(root, 'docs/camcorder-spec.json'), 'utf8'));
const research = JSON.parse(readFileSync(join(root, 'docs/tv-chain-spec.json'), 'utf8'));
const researchIds = new Set(research.params.map((p) => p.id));
const routes = new Set(['owner_period_document', 'claude_research', 'google_note']);
const errors = [];
const seen = new Set();
for (const [k, s] of Object.entries(x.sources)) if (!routes.has(s.route)) errors.push(`source ${k}: route "${s.route}" is not on the precedence list`);
for (const p of x.params) {
  if (seen.has(p.id)) errors.push(`${p.id}: id used twice`);
  seen.add(p.id);
  if (!p.id.startsWith('CAM.')) errors.push(`${p.id}: camcorder ids start with "CAM."`);
  if (researchIds.has(p.id)) errors.push(`${p.id}: redefines a research row`);
  for (const s of p.sources) if (!x.sources[s]) errors.push(`${p.id}: unknown source "${s}"`);
  if (!['H', 'M', 'L'].includes(p.confidence)) errors.push(`${p.id}: confidence must be H, M or L`);
  if (p.stand_in && !p.stand_in_reason) errors.push(`${p.id}: a stand-in must say why`);
  if (!p.stand_in && !p.sources.length) errors.push(`${p.id}: not a stand-in, so it needs a source`);
  // a Google note is a lead only: a value must also rest on something better
  if (!p.stand_in && p.sources.length && p.sources.every((s) => x.sources[s]?.route === 'google_note')) errors.push(`${p.id}: rests on Google notes only`);
}
if (errors.length) { console.log(`Camcorder spec: ${errors.length} problem(s)\n` + errors.map((e) => '  ' + e).join('\n')); process.exit(1); }
console.log(`Camcorder spec OK: ${x.params.length} rows, ${Object.keys(x.sources).length} sources, ${x.params.filter((p) => p.stand_in).length} stand-ins (labelled).`);
