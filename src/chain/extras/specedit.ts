// TV Chain extra: your own edits to the spec table. The shipped research table (docs/tv-chain-spec.json) is never
// written: edits live in a separate store, are applied to a copy only while "Use my edited table" is on, and the
// switch starts off every time the app opens. With it off, the engine gets the shipped table object itself.
import type { Spec, SpecParam } from '../spec';

export interface SpecEdit { value?: number; values?: Record<string, number>; note?: string }
export interface SpecEdits { on: boolean; rows: Record<string, SpecEdit> }
export interface EditLine { id: string; key: string; shipped: number; yours: number; note: string }

export const EDIT_STORE = 'fkic.chain.specEdits';
const num = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);

/** The numbers in a row you can edit: its single value and its named numbers (lists and words stay as they are). */
export function editable(p: SpecParam): { key: string; v: number }[] {
  const out: { key: string; v: number }[] = [];
  if (num(p.value)) out.push({ key: 'value', v: p.value });
  for (const [k, v] of Object.entries(p.values ?? {})) if (num(v)) out.push({ key: k, v });
  return out;
}

/** Edits that really differ from the shipped table, row by row (anything else is dropped). */
export function editLines(base: Spec, e: SpecEdits): EditLine[] {
  const lines: EditLine[] = [];
  for (const p of base.params) {
    const r = e.rows[p.id];
    if (!r) continue;
    for (const f of editable(p)) {
      const y = f.key === 'value' ? r.value : r.values?.[f.key];
      if (num(y) && y !== f.v) lines.push({ id: p.id, key: f.key, shipped: f.v, yours: y, note: r.note ?? '' });
    }
  }
  return lines;
}

/** The table the engine should use: the shipped one (the same object) unless the switch is on and there are edits. */
export function applyEdits(base: Spec, e: SpecEdits): Spec {
  const lines = e.on ? editLines(base, e) : [];
  if (!lines.length) return base;
  const s = structuredClone(base) as Spec;
  const byId = new Map(s.params.map((p) => [p.id, p]));
  for (const l of lines) {
    const p = byId.get(l.id)!;
    if (l.key === 'value') p.value = l.yours; else p.values[l.key] = l.yours;
  }
  s.version = `${base.version} + your edits (${lines.length})`;
  s.edits = lines;
  return s;
}

/** A warning when a number is outside the row's range (allowed, but said). */
export function rangeNote(p: SpecParam, key: string, v: number): string {
  if (key !== 'value') return '';
  if (p.min !== null && v < p.min) return `below the research range (${p.min})`;
  if (p.max !== null && v > p.max) return `above the research range (${p.max})`;
  return '';
}

export function loadEdits(): SpecEdits {
  try {
    const j = JSON.parse(localStorage.getItem(EDIT_STORE) ?? 'null');
    if (j && typeof j.rows === 'object') return { on: false, rows: j.rows }; // the switch always starts off
  } catch { /* none saved */ }
  return { on: false, rows: {} };
}
export function saveEdits(e: SpecEdits): void {
  try { localStorage.setItem(EDIT_STORE, JSON.stringify({ rows: e.rows })); } catch { /* not saved */ }
}

/** Your edits as a file (to keep, or to send to Claude), and back. */
export function editsFile(base: Spec, e: SpecEdits): string {
  return JSON.stringify({ schema: 'studiocg.tvchain.spec-edits/1', shippedVersion: base.version, edits: editLines(base, { ...e, on: true }) }, null, 1);
}
export function readEditsFile(text: string, base: Spec): Record<string, SpecEdit> {
  const j = JSON.parse(text);
  if (!Array.isArray(j.edits)) throw new Error('Not a spec edits file.');
  const ids = new Set(base.params.map((p) => p.id)), rows: Record<string, SpecEdit> = {};
  for (const l of j.edits as EditLine[]) {
    if (!ids.has(l.id) || !num(l.yours)) continue;
    const r = rows[l.id] ??= {};
    if (l.key === 'value') r.value = l.yours; else (r.values ??= {})[l.key] = l.yours;
    if (l.note) r.note = l.note;
  }
  return rows;
}
