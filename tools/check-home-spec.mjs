// Checks docs/home-computer/spec.json (the HOME COMPUTER tab's numbers): every mode, master and clock names a known
// source, the sizes add up, and every stand-in says what was chosen. Run by npm run check:spec.
import { readFileSync } from 'node:fs';
const s = JSON.parse(readFileSync('docs/home-computer/spec.json', 'utf8'));
const errs = [];
const need = (c, m) => { if (!c) errs.push(m); };
for (const [id, m] of Object.entries(s.masters)) { need(s.sources[m.source], `master ${id}: unknown source ${m.source}`); need(m.label, `master ${id}: no label`); }
for (const [id, c] of Object.entries(s.clocks)) { need(s.sources[c.source], `clock ${id}: unknown source`); need(c.mhz > 0, `clock ${id}: no MHz`); }
const ids = new Set();
for (const m of s.modes) {
  need(!ids.has(m.id), `mode ${m.id} twice`); ids.add(m.id);
  need(s.sources[m.source], `mode ${m.id}: unknown source ${m.source}`);
  need(s.masters[m.master], `mode ${m.id}: unknown master ${m.master}`);
  need(m.w > 0 && m.h > 0 && m.clock > 0 && (m.lineRepeat === 1 || m.lineRepeat === 2), `mode ${m.id}: size, clock or line repeat missing`);
  need(m.year >= 1980 && m.year <= 1995, `mode ${m.id}: year outside 1980-1995`);
  if (m.kind === 'cells' || m.kind === 'zx') need(m.cell && m.slots && m.shared !== undefined && m.shared < m.slots, `mode ${m.id}: cell rules incomplete`);
  if (m.kind === 'registers' || m.kind === 'ehb' || m.kind === 'ham' || m.kind === 'cga') need(m.registers > 0, `mode ${m.id}: no register count`);
  if (m.kind === 'ham') need(m.hamBits === 4 || m.hamBits === 6, `mode ${m.id}: HAM bits must be 4 or 6`);
  if (s.masters[m.master]?.fixed && m.registers) need(m.registers <= s.masters[m.master].fixed.length, `mode ${m.id}: more registers than colours`);
}
for (const [id, d] of Object.entries(s.display)) need(d.standIn && typeof d.value === 'number', `display ${id}: a stand-in must say what was chosen`);
for (const [id, d] of Object.entries(s.cga.composite ?? {})) { need(s.sources[d.source], `cga composite ${id}: unknown source`); need(d.value !== undefined && d.note, `cga composite ${id}: value and note`); }
need(Math.abs(s.cga.composite.hdotMHz.value / s.cga.composite.subcarrierMHz.value - 4) < 1e-4, 'cga composite: the dot clock must be 4 x the subcarrier');
need(s.cga.composite.hdotsPerLine.value % 4 === 0, 'cga composite: a line must be whole subcarrier cycles');
for (const [id, d] of Object.entries(s.flash ?? {})) { need(s.sources[d.source], `flash ${id}: unknown source`); need(d.value !== undefined && d.note, `flash ${id}: value and note`); }
const c64 = s.masters.c64; need(c64.fixed.length === 16 && c64.luma.length === 16 && c64.names.length === 16, 'c64: 16 colours, lumas and names');
const cga = s.masters.cga16; need(cga.fixed.length === 16 && cga.fixed[6] === 'AA5500', 'cga16: 16 colours, brown at 6');
for (const p of s.cga.palettes) need(p.colours.length === 3 && p.colours.every((c) => c >= 0 && c < 16), `cga palette ${p.id}`);
if (errs.length) { console.log(errs.map((e) => 'FAIL  ' + e).join('\n')); process.exit(1); }
console.log(`home computer spec: ${s.modes.length} modes, ${Object.keys(s.masters).length} master palettes, ${Object.keys(s.sources).length} sources: OK`);
