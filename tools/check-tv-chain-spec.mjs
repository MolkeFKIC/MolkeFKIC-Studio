// Checks docs/tv-chain-spec.json against the research report it was built from.
// Run: npm run check:spec   (GitHub runs it before every Windows build)
//
// What it proves:
//  1. The report and findings files are the exact versions the spec was built from (sha256).
//  2. Every table row in the report appears exactly once in the spec, word for word.
//  3. Every number in the report (tables and text) appears in the spec.
//  4. Every machine number (value, min, max, values, options) can be found in its own report row,
//     or in the 1 Dec findings for rows changed or added from MolkeFKIC's documents. Typos can't slip in.
//  5. The shape is right: ids unique, confidence H/M/L, stand-in true/false, every source key exists,
//     value inside min..max, years in order, links between entries point somewhere real.
// It changes nothing. A failure prints what is wrong and exits with code 1.

import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(root, p), 'utf8');
const sha = (p) => createHash('sha256').update(readFileSync(join(root, p))).digest('hex');
const spec = JSON.parse(read('docs/tv-chain-spec.json'));
const errors = [];
const fail = (msg) => errors.push(msg);

// ---------- 1. document hashes ----------
for (const [name, doc] of Object.entries(spec.documents)) {
  if (!doc.sha256) continue;
  if (sha(doc.file) !== doc.sha256) fail(`${name}: ${doc.file} has changed since the spec was built. Re-sync the spec with it, then update documents.${name}.sha256.`);
}
const report = read(spec.documents.report.file);
const findings = read(spec.documents.findings.file);

// ---------- number reading (shared by checks 3 and 4) ----------
const SUPER = { '²': '^2', '³': '^3', '½': ' 0.5 ', '¼': ' 0.25 ', '¾': ' 0.75 ' };
function numbersIn(text) {
  let t = String(text).replace(/[−–]/g, '-').replace(/[²³½¼¾]/g, (c) => SUPER[c]);
  t = t.replace(/(?<!\d)(\d{1,3})((?:[ ,]\d{3})+)(\.\d+)?(?!\d)/g, (m, a, b, c) => (/^(?:,\d{3})+$|^(?: \d{3})+$/.test(b) ? a + b.replace(/[ ,]/g, '') + (c || '') : m));
  const out = [];
  for (const m of t.matchAll(/\d+(?:\.\d+)?(?:e-?\d+)?/g)) out.push(parseFloat(m[0]));
  for (const m of t.matchAll(/(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)/g)) out.push(parseFloat(m[1]) / parseFloat(m[2]));
  for (const m of t.matchAll(/\b(1[89]\d\d)\s*-\s*(\d\d)\b(?!\d)/g)) out.push(parseFloat(m[1].slice(0, 2) + m[2]));
  return out;
}
const key = (n) => Math.abs(n).toPrecision(9);
const has = (set, n) => set.has(key(n));
function numberSet(...texts) { const s = new Set(); for (const t of texts) for (const n of numbersIn(t)) s.add(key(n)); return s; }
function machineNumbers(x, out = []) {
  if (typeof x === 'number') out.push(x);
  else if (Array.isArray(x)) x.forEach((v) => machineNumbers(v, out));
  else if (x && typeof x === 'object') Object.values(x).forEach((v) => machineNumbers(v, out));
  return out;
}

// ---------- 2. every report table row appears exactly once ----------
const lines = report.split('\n');
const tables = [];
let sec = '', sub = '', cur = null;
lines.forEach((l, i) => {
  if (l.startsWith('## ')) { sec = l.slice(3).trim(); sub = ''; }
  else if (l.startsWith('### ')) sub = l.slice(4).trim();
  if (l.startsWith('|')) {
    const cells = l.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
    if (!cur) { cur = { sec, sub, header: cells, rows: [] }; tables.push(cur); }
    else if (!/^[-: ]+$/.test(cells.join(''))) cur.rows.push({ line: i + 1, cells });
  } else cur = null;
});
const sig = (cells) => cells.map((c) => String(c ?? '').trim()).join(' | ');
const specRows = new Map();
const addSig = (kind, cells) => { const s = kind + ' :: ' + sig(cells); specRows.set(s, (specRows.get(s) || 0) + 1); };
for (const p of spec.params) if (p.report) addSig('param', Object.values(p.report.cells));
for (const r of spec.paths) addSig('paths', [r.stage, r.studio_video, r.film_origination, r.off_air_home, r.home_vhs]);
for (const r of spec.unity_checks) addSig('unity', [r.unity_setting, r.sources_say, r.verdict]);
for (const w of spec.era.windows) addSig('era', [w.option, w.first_text, w.last_text, w.sources_text, w.confidence_text]);
for (const r of spec.era.year_by_year) addSig('years', [r.year, r.cameras, r.pro_tape, r.telecine_film, r.transmission_home]);
for (const look of spec.looks) for (const r of look.rows) addSig('look ' + look.id, [r.stage, r.setting, r.update ? r.update.report_value : r.value, r.basis]);
for (const r of spec.preview_options) addSig('preview', [r.option, r.shows, r.why]);
for (const r of spec.extras) addSig('extras', [r.extra, r.what, r.period_basis]);
for (const r of spec.report_gaps) addSig('gaps', [r.gap, r.obtain, r.where, r.closes]);
for (const r of spec.implementation_refs) addSig('impl', [r.project, r.use, r.licence]);
for (const [k, s] of Object.entries(spec.sources)) if (s.report_row) addSig('source', s.report_row);

let reportRows = 0;
for (const t of tables) {
  const h = t.header[0];
  let kind = null;
  if (t.sec.startsWith('2.')) kind = 'paths';
  else if (h === 'Parameter') kind = 'param';
  else if (h === 'Unity setting') kind = 'unity';
  else if (t.sub.startsWith('Availability')) kind = 'era';
  else if (t.sub === 'Year by year') kind = 'years';
  else if (t.sec.startsWith('5.')) kind = 'look ' + t.sub[1];
  else if (t.sec.startsWith('7.')) kind = 'preview';
  else if (t.sec.startsWith('8.')) kind = 'extras';
  else if (t.sec.startsWith('9.')) kind = 'gaps';
  else if (h === 'Project') kind = 'impl';
  else if (h === 'Key') kind = 'source';
  if (!kind) { fail(`Report table at line ${t.rows[0]?.line} (${t.sec} / ${t.sub}) is not handled by the checker.`); continue; }
  for (const r of t.rows) {
    reportRows++;
    const s = kind + ' :: ' + sig(r.cells);
    const n = specRows.get(s) || 0;
    if (n === 0) fail(`Report line ${r.line} (${kind}) is missing from the spec, or its words differ: "${sig(r.cells).slice(0, 120)}"`);
    else if (n > 1) fail(`Report line ${r.line} (${kind}) appears ${n} times in the spec.`);
    else specRows.set(s, -1);
  }
}
for (const [s, n] of specRows) if (n > 0) fail(`Spec row not found in the report: "${s.slice(0, 140)}"`);

// ---------- 3. every number in the report is in the spec ----------
const specText = [];
(function walk(x) {
  if (typeof x === 'string') specText.push(x);
  else if (typeof x === 'number') specText.push(String(x));
  else if (Array.isArray(x)) x.forEach(walk);
  else if (x && typeof x === 'object') Object.values(x).forEach(walk);
})(spec);
const specNums = numberSet(...specText);
let section = '', inCode = false, reportNumbers = 0;
const missingNums = [];
lines.forEach((l, i) => {
  if (l.startsWith('```')) { inCode = !inCode; return; }
  if (l.startsWith('## ')) section = l.slice(3);
  if (inCode || section.startsWith('6.') || section.startsWith('10.') || /^\[[^\]]+\]: </.test(l) || l.startsWith('#')) return;
  const text = l.replace(/\]\([^)]*\)/g, ']').replace(/\]\[[^\]]+\]/g, ']');
  for (const n of numbersIn(text)) { reportNumbers++; if (!has(specNums, n)) missingNums.push(`${n} (report line ${i + 1})`); }
});
if (missingNums.length) fail(`${missingNums.length} report numbers are not in the spec: ${missingNums.slice(0, 20).join(', ')}`);

// ---------- 4. machine numbers trace back to their evidence ----------
const findingsNums = numberSet(findings);
let machineCount = 0, textOnly = 0, rowNumbers = 0;
for (const p of spec.params) {
  const own = p.report ? numberSet(...Object.values(p.report.cells)) : new Set();
  const extra = p.update ? numberSet(p.update.why || '') : new Set();
  const nums = machineNumbers([p.value, p.min, p.max, p.values, p.options]);
  for (const n of nums) {
    machineCount++;
    if (n === 0 || n === 1) continue; // on/off, unity: always fine
    const ok = has(own, n) || has(extra, n) || ((p.update || p.origin) && has(findingsNums, n));
    if (!ok) fail(`${p.id}: machine number ${n} is not in its report row${p.update ? ' or the 1 Dec findings' : ''}.`);
  }
  if (p.report) {
    const mset = new Set(nums.map(key));
    for (const n of numbersIn(Object.values(p.report.cells).join(' '))) { rowNumbers++; if (!mset.has(key(n))) textOnly++; }
  }
}

// ---------- 5. shape ----------
const ids = new Set();
const STAGES = new Set(Object.keys(spec.stages));
const STATUS = new Set(['active', 'option', 'data', 'superseded']);
for (const p of spec.params) {
  if (ids.has(p.id)) fail(`Duplicate id ${p.id}`); ids.add(p.id);
  if (!STAGES.has(p.stage)) fail(`${p.id}: unknown stage ${p.stage}`);
  if (!['H', 'M', 'L'].includes(p.confidence)) fail(`${p.id}: confidence must be H, M or L (got ${p.confidence})`);
  if (typeof p.stand_in !== 'boolean') fail(`${p.id}: stand_in must be true or false`);
  if (p.stand_in && !p.stand_in_reason) fail(`${p.id}: a stand-in needs a stand_in_reason`);
  if (!STATUS.has(p.status)) fail(`${p.id}: unknown status ${p.status}`);
  if (p.status === 'superseded' && !p.superseded_by) fail(`${p.id}: superseded but no superseded_by`);
  for (const s of p.sources) if (!spec.sources[s]) fail(`${p.id}: source key "${s}" is not in sources`);
  if (!p.report && !p.origin) fail(`${p.id}: needs either a report row or an origin`);
  if (p.update && p.update.approved === undefined) fail(`${p.id}: update needs an approved field (null if not changed)`);
  const v = p.value, lo = p.min, hi = p.max;
  if (typeof lo === 'number' && typeof hi === 'number' && lo > hi) fail(`${p.id}: min ${lo} is above max ${hi}`);
  if (typeof v === 'number' && typeof lo === 'number' && v < lo) fail(`${p.id}: value ${v} is below min ${lo}`);
  if (typeof v === 'number' && typeof hi === 'number' && v > hi) fail(`${p.id}: value ${v} is above max ${hi}`);
  const y = p.years;
  if (y.from != null && y.to != null && y.from > y.to) fail(`${p.id}: years run backwards`);
}
for (const p of spec.params) if (p.superseded_by && !ids.has(p.superseded_by)) fail(`${p.id}: superseded_by ${p.superseded_by} does not exist`);
for (const c of spec.conventions) for (const s of c.sources) if (!spec.sources[s]) fail(`${c.id}: source key "${s}" missing`);
for (const x of [...spec.proposals, ...spec.conflicts]) for (const id of x.ids || [x.id]) if (!ids.has(id)) fail(`proposal/conflict points at unknown id ${id}`);
for (const x of spec.proposals) for (const s of x.sources) if (!spec.sources[s]) fail(`proposal for ${x.id}: source key "${s}" missing`);
for (const w of spec.era.windows) {
  for (const s of w.sources) if (!spec.sources[s]) fail(`era "${w.option}": source key "${s}" missing`);
  if (w.first_year != null && w.last_year != null && w.first_year > w.last_year) fail(`era "${w.option}": years run backwards`);
}
for (const look of spec.looks) for (const r of look.rows) for (const s of r.sources) if (!spec.sources[s]) fail(`look ${look.id} line ${r.line}: source key "${s}" missing`);
const ROUTES = new Set(['owner_period_document', 'claude_research', 'google_note']);
for (const [k, s] of Object.entries(spec.sources)) {
  if (!ROUTES.has(s.route)) fail(`source ${k}: route must be one of ${[...ROUTES].join(', ')}`);
  if (s.route === 'google_note') fail(`source ${k}: Google notes are leads only and can't be a source (MolkeFKIC's rule)`);
}

// ---------- result ----------
const stand = spec.params.filter((p) => p.stand_in).length;
const conf = { H: 0, M: 0, L: 0 }; spec.params.forEach((p) => conf[p.confidence]++);
console.log(`TV Chain spec ${spec.version} (${spec.updated})`);
console.log(`  report rows matched: ${reportRows}   report numbers found: ${reportNumbers - missingNums.length}/${reportNumbers}`);
console.log(`  parameters: ${spec.params.length} (H ${conf.H}, M ${conf.M}, L ${conf.L}; stand-ins ${stand})   machine numbers checked: ${machineCount}`);
console.log(`  numbers in report rows also held as machine numbers: ${rowNumbers - textOnly}/${rowNumbers} (the rest live in equations and notes)`);
console.log(`  updates from 1 Dec findings: ${spec.params.filter((p) => p.update).length}   proposals waiting for MolkeFKIC: ${spec.proposals.length}`);
if (errors.length) {
  console.error(`\nFAILED: ${errors.length} problem(s)`);
  for (const e of errors.slice(0, 60)) console.error('  - ' + e);
  process.exit(1);
}
console.log('\nPASSED');
