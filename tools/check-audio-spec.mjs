// Checks the AUDIO tab's two number tables against their research reports. Run by npm run check:spec (GitHub runs
// it before every build):
//  - docs/audio-chain-spec.json (TV sound) against docs/audio/research-tv-sound-chain-1985-1995.md (gaps A1..)
//  - docs/music-spec.json (RADIO & MUSIC) against docs/audio/research-radio-and-music-1982-1998.md (gaps R1..)
//
// What it proves:
//  1. The report is the exact version the spec was built from (sha256).
//  2. Every quote tag a row cites exists in the report's quotes section.
//  3. Every number of a sourced row (value, values) appears in the quotes it cites. Typos can't slip in.
//  4. Every derived row's sum ("verify") gives its value.
//  5. Every stand-in says why and names a gap that is listed in the report's gaps table.
//  6. Shape: ids unique, start with "S", don't clash with the TV Chain's ids, confidence H/M/L, sources exist,
//     routes are on MolkeFKIC's precedence list, value inside min..max.
// It changes nothing. A failure prints what is wrong and exits with code 1.
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(root, p), 'utf8');
function check(cfg) {
const spec = JSON.parse(read(cfg.file));
const otherIds = new Set(cfg.others.flatMap((f) => JSON.parse(read(f)).params.map((p) => p.id)));
const errors = [];
const fail = (m) => errors.push(`${cfg.label}: ${m}`);
const report = read(spec.documents.report.file);

const hash = createHash('sha256').update(readFileSync(join(root, spec.documents.report.file))).digest('hex');
if (hash !== spec.documents.report.sha256) fail(`report: ${spec.documents.report.file} has changed since the spec was built (sha256 ${hash}). Re-check the rows, then update documents.report.sha256.`);

// quotes: lines like - **[tag]** text
const quotes = new Map();
for (const l of report.split('\n')) { const m = l.match(/^- \*\*\[([^\]]+)\]\*\*\s*(.*)$/); if (m) quotes.set(m[1], m[2]); }
const gaps = new Set([...report.matchAll(/^\| ([AR]\d+) \|/gm)].map((m) => m[1]).filter((g) => g[0] === cfg.gap));

function numbersIn(text) {
  const t = String(text).replace(/[−–]/g, '-').replace(/(\d)·(\d)/g, '$1.$2');
  return [...t.matchAll(/\d+(?:\.\d+)?/g)].map((m) => parseFloat(m[0]));
}
const near = (a, b) => Math.abs(Math.abs(a) - Math.abs(b)) <= 1e-9 * Math.max(1, Math.abs(b)); // quotes carry signs as words ("-18 dBFS", "below")
function machineNumbers(x, out = []) {
  if (typeof x === 'number') out.push(x);
  else if (Array.isArray(x)) x.forEach((v) => machineNumbers(v, out));
  else if (x && typeof x === 'object') Object.values(x).forEach((v) => machineNumbers(v, out));
  return out;
}
const routes = new Set(['owner_period_document', 'claude_research', 'google_note']);
for (const [k, s] of Object.entries(spec.sources)) {
  if (!routes.has(s.route)) fail(`source ${k}: route "${s.route}" is not on the precedence list`);
  if (s.route === 'google_note') fail(`source ${k}: Google notes are leads only and can't be a source`);
}
const seen = new Set();
let sourced = 0, derived = 0, stand = 0;
for (const p of spec.params) {
  const where = p.id;
  if (seen.has(p.id)) fail(`${where}: id used twice`); seen.add(p.id);
  if (!cfg.ids.test(p.id)) fail(`${where}: id does not start with one of this table's stages`);
  if (!spec.stages[p.stage] || !p.id.startsWith(p.stage + '.')) fail(`${where}: stage "${p.stage}" unknown or not matching the id`);
  if (otherIds.has(p.id)) fail(`${where}: clashes with an id in another spec table`);
  if (!['H', 'M', 'L'].includes(p.confidence)) fail(`${where}: confidence must be H, M or L`);
  for (const s of p.sources) if (!spec.sources[s]) fail(`${where}: unknown source "${s}"`);
  for (const q of p.quotes) if (!quotes.has(q)) fail(`${where}: quote [${q}] is not in the report`);
  if (typeof p.value === 'number') {
    if (p.min !== null && p.value < p.min) fail(`${where}: value below min`);
    if (p.max !== null && p.value > p.max) fail(`${where}: value above max`);
  }
  if (p.stand_in) {
    stand++;
    if (!p.stand_in_reason) fail(`${where}: a stand-in must say why`);
    if (!p.gap || !gaps.has(p.gap)) fail(`${where}: a stand-in must name a gap in the report's gaps table (got "${p.gap}")`);
    continue;
  }
  if (p.control) continue; // a user control (gain, generations): its default is a choice, not a fact
  if (p.derived) {
    derived++;
    if (!p.verify) { fail(`${where}: a derived row needs a "verify" sum`); continue; }
    if (!/^[\d\s+\-*/().]*(Math\.log10[\d\s+\-*/().]*)*$/.test(p.verify)) { fail(`${where}: verify may only hold numbers, + - * / ( ) and Math.log10`); continue; }
    const got = Function(`return (${p.verify});`)();
    const dp = String(p.value).split('.')[1]?.length ?? 0;
    if (Math.abs(got - p.value) > 0.5 * 10 ** -dp + 1e-12) fail(`${where}: verify gives ${got}, the row says ${p.value}`);
    continue;
  }
  sourced++;
  if (!p.sources.length || !p.quotes.length) { fail(`${where}: a sourced row needs sources and quotes`); continue; }
  const inQuotes = p.quotes.flatMap((q) => numbersIn(quotes.get(q) ?? ''));
  for (const n of machineNumbers([p.value, p.values])) if (!inQuotes.some((x) => near(x, n))) fail(`${where}: ${n} is not in its quotes (${p.quotes.join(', ')})`);
}
if (errors.length) { console.log(`${cfg.label}: ${errors.length} problem(s)\n` + errors.map((e) => '  ' + e).join('\n')); return false; }
console.log(`${cfg.label} OK: ${spec.params.length} rows (${sourced} sourced, every number found in its quotes; ${derived} derived, sums checked; ${stand} stand-ins, labelled with gaps), ${quotes.size} quotes, ${Object.keys(spec.sources).length} sources.`);
return true;
}

const ok = [
  check({ label: 'Audio spec', file: 'docs/audio-chain-spec.json', ids: /^S[A-G]\./, gap: 'A', others: ['docs/tv-chain-spec.json', 'docs/music-spec.json'] }),
  check({ label: 'Radio & music spec', file: 'docs/music-spec.json', ids: /^(LB|MU|DR|SM|FX|RA)\./, gap: 'R', others: ['docs/tv-chain-spec.json', 'docs/audio-chain-spec.json'] }),
].every(Boolean);
if (!ok) process.exit(1);
