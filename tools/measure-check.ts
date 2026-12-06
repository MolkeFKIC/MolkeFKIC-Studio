// TV Chain M5: checks src/chain/lookmetrics.ts against the independent Python oracle (tools/lookmetrics_oracle.py)
// on the same 8-bit pixels. Every metric must agree to float precision (percentiles exactly).
//   python3 tools/lookmetrics_oracle.py OUT pictures...   then   npm run test:measure -- OUT
import { readFileSync, readdirSync } from 'node:fs';
import { measure, average, report, METRIC_IDS, MetricSet } from '../src/chain/lookmetrics';

const dir = process.argv[2];
if (!dir) { console.log('usage: npm run test:measure -- OUT_DIR (made by tools/lookmetrics_oracle.py)'); process.exit(2); }
const oracle = JSON.parse(readFileSync(`${dir}/oracle.json`, 'utf8')) as Record<string, Record<string, number | null>>;
let fails = 0, worst = 0;
const sets: MetricSet[] = [];
for (const file of readdirSync(dir).filter((f) => f.endsWith('.rgba')).sort()) {
  const b = readFileSync(`${dir}/${file}`), w = b.readUInt32LE(0), h = b.readUInt32LE(4);
  const name = file.replace(/\.rgba$/, '');
  const m = measure(new Uint8Array(b.buffer, b.byteOffset + 8, w * h * 4), w, h, name);
  sets.push(m);
  const o = oracle[name];
  for (const id of METRIC_IDS) {
    const a = m[id], e = o[id];
    const exact = id.startsWith('yP') || id.startsWith('lab');
    const d = a === null || e === null ? (a === e ? 0 : Infinity) : Math.abs(a - e);
    const ok = exact ? d === 0 : d <= 1e-4 * Math.max(1, Math.abs(e ?? 0));
    if (!exact && Number.isFinite(d)) worst = Math.max(worst, d);
    if (!ok) { fails++; console.log(`FAIL  ${name} ${id}: app ${a}, oracle ${e}`); }
  }
}
console.log(report([...sets, average(sets, `average of ${sets.length}`)], `Look measurements, ${dir}`));
console.log(`\n${sets.length} pictures x ${METRIC_IDS.length} metrics: ${fails ? `${fails} FAIL` : 'all agree with the oracle'} (percentiles exact; worst other difference ${worst.toExponential(2)})`);
process.exit(fails ? 1 : 0);
