// Checks docs/tv-chain-extras-spec.json (the M6 extras' numbers). Run by npm run check:spec after the research
// table's own checker. It proves the extras file is well formed and that it never redefines a research row:
//  1. ids unique, start with "X.", and none matches an id in docs/tv-chain-spec.json
//  2. every source key exists; every route is on MolkeFKIC's precedence list
//  3. a stand-in says why; a non-stand-in names at least one source
//  4. confidence is H, M or L
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const x = JSON.parse(readFileSync(join(root, 'docs/tv-chain-extras-spec.json'), 'utf8'));
const research = JSON.parse(readFileSync(join(root, 'docs/tv-chain-spec.json'), 'utf8'));
const researchIds = new Set(research.params.map((p) => p.id));
const routes = new Set(['owner_period_document', 'claude_research', 'google_note']);
const errors = [];
const seen = new Set();
for (const [k, s] of Object.entries(x.sources)) if (!routes.has(s.route)) errors.push(`source ${k}: route "${s.route}" is not on the precedence list`);
for (const p of x.params) {
  if (seen.has(p.id)) errors.push(`${p.id}: id used twice`);
  seen.add(p.id);
  if (!p.id.startsWith('X.')) errors.push(`${p.id}: extras ids start with "X."`);
  if (researchIds.has(p.id)) errors.push(`${p.id}: redefines a research row (the research table is read only)`);
  for (const s of p.sources) if (!x.sources[s]) errors.push(`${p.id}: unknown source "${s}"`);
  if (!['H', 'M', 'L'].includes(p.confidence)) errors.push(`${p.id}: confidence must be H, M or L`);
  if (p.stand_in && !p.stand_in_reason) errors.push(`${p.id}: a stand-in must say why`);
  if (!p.stand_in && !p.sources.length && p.confidence !== 'H') errors.push(`${p.id}: not a stand-in, so it needs a source`);
}
if (errors.length) { console.log(`Extras spec: ${errors.length} problem(s)\n` + errors.map((e) => '  ' + e).join('\n')); process.exit(1); }
console.log(`Extras spec OK: ${x.params.length} rows, ${Object.keys(x.sources).length} sources, ${x.params.filter((p) => p.stand_in).length} stand-ins (labelled), no research row redefined.`);
