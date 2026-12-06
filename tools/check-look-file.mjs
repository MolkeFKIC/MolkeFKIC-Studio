// Checks the look-file contract (docs/contracts/look-file-contract.md).
// Run: node tools/check-look-file.mjs   (GitHub runs it before every Windows build)
//
// What it proves:
//  1. The schema is sound: every Broadcast setting has a unit, spec ids and a stand-in flag, the file-level
//     unit/specIds/standIn constants match them, every spec id exists in docs/tv-chain-spec.json, a setting
//     linked to a stand-in spec row is flagged stand-in, and every default sits inside its range.
//  2. The schema's tolerance metrics are exactly the metric ids in docs/contracts/measurement-checks.md.
//  3. Every example in docs/tv-chain/look-files/ is a valid look file.
//  4. The validator itself catches broken files (unknown setting, out of range, bad enum, wrong format, ...).
// It changes nothing. A failure prints what is wrong and exits with code 1.
//
// validate() below covers the JSON Schema keywords look-file.schema.json uses, so no npm package is needed.

import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(root, p), 'utf8');
const schema = JSON.parse(read('docs/tv-chain/look-file.schema.json'));
const spec = JSON.parse(read('docs/tv-chain-spec.json'));
const errors = [];
const fail = (msg) => errors.push(msg);

// ---------- a small JSON Schema validator (the subset the look-file schema uses) ----------
const typeOf = (v) => (v === null ? 'null' : Array.isArray(v) ? 'array' : Number.isInteger(v) ? 'integer' : typeof v);
const deepEqual = (a, b) => JSON.stringify(a) === JSON.stringify(b);
function resolve(s) {
  if (!s.$ref) return s;
  if (!s.$ref.startsWith('#/')) throw new Error(`only local $ref supported: ${s.$ref}`);
  return s.$ref.slice(2).split('/').reduce((o, k) => o[k], schema);
}
export function validate(v, s = schema, path = '$', out = []) {
  s = resolve(s);
  if (s.type) {
    const types = [].concat(s.type);
    const t = typeOf(v);
    if (!types.includes(t) && !(t === 'integer' && types.includes('number'))) { out.push(`${path}: expected ${types.join(' or ')}, got ${t}`); return out; }
  }
  if ('const' in s && !deepEqual(v, s.const)) out.push(`${path}: must be ${JSON.stringify(s.const)}, got ${JSON.stringify(v)}`);
  if (s.enum && !s.enum.some((e) => deepEqual(e, v))) out.push(`${path}: must be one of ${s.enum.join(', ')}, got ${JSON.stringify(v)}`);
  if (typeof v === 'number') {
    if (s.minimum !== undefined && v < s.minimum) out.push(`${path}: ${v} is below the minimum ${s.minimum}`);
    if (s.maximum !== undefined && v > s.maximum) out.push(`${path}: ${v} is above the maximum ${s.maximum}`);
  }
  if (typeof v === 'string') {
    if (s.minLength !== undefined && v.length < s.minLength) out.push(`${path}: too short`);
    if (s.pattern && !new RegExp(s.pattern, 'u').test(v)) out.push(`${path}: "${v}" doesn't match ${s.pattern}`);
  }
  if (Array.isArray(v) && s.items) v.forEach((x, i) => validate(x, s.items, `${path}[${i}]`, out));
  if (v && typeof v === 'object' && !Array.isArray(v)) {
    for (const r of s.required || []) if (!(r in v)) out.push(`${path}: missing "${r}"`);
    if (s.minProperties !== undefined && Object.keys(v).length < s.minProperties) out.push(`${path}: needs at least ${s.minProperties} field(s)`);
    for (const [k, x] of Object.entries(v)) {
      if (s.properties && k in s.properties) validate(x, s.properties[k], `${path}.${k}`, out);
      else if (s.additionalProperties === false) out.push(`${path}: unknown field "${k}"`);
      else if (s.additionalProperties && typeof s.additionalProperties === 'object') validate(x, s.additionalProperties, `${path}.${k}`, out);
    }
  }
  return out;
}

// ---------- 1. the schema itself ----------
const specRows = new Map([...spec.params, ...spec.conventions].map((p) => [p.id, p]));
const settings = schema.properties.broadcast.properties.settings.properties;
const names = Object.keys(settings);
if (names.length !== schema['x-broadcastFieldCount']) fail(`schema: x-broadcastFieldCount is ${schema['x-broadcastFieldCount']} but ${names.length} settings are listed`);
for (const [name, s] of Object.entries(settings)) {
  const where = `schema settings.${name}`;
  if (typeof s['x-unit'] !== 'string' || !s['x-unit']) fail(`${where}: no x-unit`);
  if (!Array.isArray(s['x-specIds'])) fail(`${where}: no x-specIds list`);
  if (typeof s['x-standIn'] !== 'boolean') fail(`${where}: no x-standIn flag`);
  if (!s['x-group']) fail(`${where}: no x-group`);
  const p = s.properties || {};
  if (!p.value) { fail(`${where}: no value`); continue; }
  if (!deepEqual(p.unit?.const, s['x-unit'])) fail(`${where}: properties.unit.const doesn't match x-unit`);
  if (!deepEqual(p.specIds?.const, s['x-specIds'])) fail(`${where}: properties.specIds.const doesn't match x-specIds`);
  if (!deepEqual(p.standIn?.const, s['x-standIn'])) fail(`${where}: properties.standIn.const doesn't match x-standIn`);
  for (const id of s['x-specIds'] || []) {
    const row = specRows.get(id);
    if (!row) fail(`${where}: spec id ${id} isn't in docs/tv-chain-spec.json`);
    else if (row.stand_in && !s['x-standIn']) fail(`${where}: linked spec row ${id} is a stand-in, so x-standIn must be true`);
    else if (row.status === 'superseded') fail(`${where}: spec id ${id} is superseded (use ${row.superseded_by})`);
  }
  if (s['x-standIn'] && !s['x-standInReason']) fail(`${where}: stand-in without x-standInReason`);
  const v = p.value;
  if (!('default' in v)) fail(`${where}: value has no default`);
  else if (validate(v.default, v).length) fail(`${where}: default ${JSON.stringify(v.default)} fails its own range or enum`);
  if (v.type === 'number' || v.type === 'integer') {
    if (v.minimum === undefined || v.maximum === undefined) fail(`${where}: numeric setting needs minimum and maximum (the slider clamp)`);
    else if (v.minimum > v.maximum) fail(`${where}: minimum above maximum`);
  }
}

// ---------- 2. tolerance metric ids == measurement-checks.md ----------
const checksMd = read('docs/contracts/measurement-checks.md');
const mdIds = [...checksMd.matchAll(/^\| `([A-Za-z0-9]+)` \|/gm)].map((m) => m[1]);
const tolIds = Object.keys(schema.properties.tolerance.properties.metrics.properties);
const setIds = Object.keys(schema.$defs.metricSet.properties).filter((k) => k !== 'source' && k !== 'frames');
if (new Set(mdIds).size !== mdIds.length) fail('measurement-checks.md: a metric id is listed twice');
for (const id of mdIds) if (!tolIds.includes(id)) fail(`measurement-checks.md metric ${id} is missing from the schema's tolerance.metrics`);
for (const id of tolIds) if (!mdIds.includes(id)) fail(`schema tolerance metric ${id} isn't in measurement-checks.md`);
if (!deepEqual([...tolIds].sort(), [...setIds].sort())) fail('schema: $defs.metricSet and tolerance.metrics list different metric ids');
const tolDefault = schema.properties.tolerance.default;
for (const e of validate(tolDefault, schema.properties.tolerance, '$.tolerance.default')) fail(`schema: ${e}`);
if (!deepEqual(Object.keys(tolDefault.metrics).sort(), [...tolIds].sort())) fail('schema: tolerance.default must give every metric a value');

// ---------- 3. the examples ----------
const exDir = 'docs/tv-chain/look-files';
const examples = readdirSync(join(root, exDir)).filter((f) => f.endsWith('.look.json'));
if (examples.length === 0) fail(`${exDir}: no examples`);
const parsed = {};
for (const f of examples) {
  let doc;
  try { doc = JSON.parse(read(`${exDir}/${f}`)); } catch (e) { fail(`${f}: not JSON (${e.message})`); continue; }
  parsed[f] = doc;
  for (const e of validate(doc)) fail(`${f}: ${e}`);
  if (doc.specVersion && doc.specVersion !== spec.version) fail(`${f}: specVersion ${doc.specVersion} but tv-chain-spec.json is ${spec.version}`);
}
const full = Object.values(parsed).find((d) => Object.keys(d.broadcast?.settings || {}).length === names.length);
if (!full) fail(`${exDir}: need at least one example with all ${names.length} Broadcast settings (as Unity exports)`);

// ---------- 4. the validator catches broken files ----------
if (full) {
  const broken = [
    ['unknown setting', (d) => { d.broadcast.settings.kneePointt = { value: 0.9 }; }],
    ['out of range', (d) => { d.broadcast.settings.kneePoint.value = 1.5; }],
    ['bad enum name', (d) => { d.broadcast.settings.source.value = 'Studio'; }],
    ['enum as a number', (d) => { d.broadcast.settings.source.value = 1; }],
    ['wrong unit', (d) => { d.broadcast.settings.chromaDelay.unit = 'us'; }],
    ['wrong stand-in flag', (d) => { d.broadcast.settings.kneeSlope.standIn = false; }],
    ['whole number setting given a fraction', (d) => { d.broadcast.settings.lines.value = 575.5; }],
    ['wrong format', (d) => { d.format = 'look'; }],
    ['unknown version', (d) => { d.lookFileVersion = 2; }],
    ['no broadcast block', (d) => { delete d.broadcast; }],
    ['unknown tolerance metric', (d) => { d.tolerance.metrics.medianL = { abs: 1 }; }],
    ['negative tolerance', (d) => { d.tolerance.metrics.labMedianL = { abs: -1 }; }],
    ['bad date', (d) => { d.createdBy.dateUtc = '1 Dec 2026'; }],
  ];
  for (const [what, mutate] of broken) {
    const d = structuredClone(full);
    mutate(d);
    if (validate(d).length === 0) fail(`validator: a file with "${what}" passed; it should fail`);
  }
}

if (errors.length) {
  console.error(`Look file check FAILED (${errors.length}):\n- ` + errors.join('\n- '));
  process.exit(1);
}
console.log(`Look file check passed: ${names.length} Broadcast settings, ${tolIds.length} metrics, ${examples.length} example(s), validator rejects every broken file.`);
