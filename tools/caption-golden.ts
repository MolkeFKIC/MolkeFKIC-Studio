// CAPTION golden outputs (3 Dec 2026). The same rule as the TV Chain: interface work on the CAPTION tab may never change
// a single pixel the caption machine makes. This builds a fixed set of pages (every template plus pages that use every
// edge, Logo Compose setting, flash, zone, box, tab, roll, crawl, mask and key mix), draws them with the machine's own
// functions and compares bit-exact hashes with docs/caption/golden.json.
//
// Run: npm run test:caption            (fails if any output moved)
//      npm run test:caption -- --record (ONLY for a deliberate, owner-approved change to the machine)
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { Page, Row, newPage, newRow, compose, textLayer, EDGE_POSITIONS } from '../src/machine/page';
import { Raster } from '../src/machine/raster';
import { prepare, field, mix, newMotion, Motion } from '../src/machine/motion';
import { render, renderLayer, weave, OUT_W } from '../src/machine/output';
import { LiveCaption, liveFrame, naturalFields, prepareLive } from '../src/machine/live';
import { TEMPLATES } from '../src/machine/templates';
import { pageToCaption, readCaptions, Caption, TextLayer, newCaption, newTextLayer, stillMotion, pictureToLogo } from '../src/caption/doc';
import { palette } from '../src/machine/colours';
import { prepareCaption, captionField, captionMix } from '../src/caption/render';

class ImageDataPoly { width: number; height: number; data: Uint8ClampedArray;
  constructor(a: number | Uint8ClampedArray, b: number, c?: number) {
    if (typeof a === 'number') { this.width = a; this.height = b; this.data = new Uint8ClampedArray(a * b * 4); }
    else { this.data = a; this.width = b; this.height = c ?? a.length / 4 / b; }
  } }
(globalThis as unknown as Record<string, unknown>).ImageData = ImageDataPoly;

const FILE = 'docs/caption/golden.json';
const record = process.argv.includes('--record');
const h = (...parts: ArrayBufferView[]) => { const c = createHash('sha256'); for (const p of parts) c.update(new Uint8Array(p.buffer, p.byteOffset, p.byteLength)); return c.digest('hex').slice(0, 32); };
const img = (i: ImageData) => i.data;

type R = Partial<Omit<Row, 'cells'>>;
const row = (text: string, chip: number, colour: number, o: R = {}): Row => ({ ...newRow(), ...o, cells: [...text].map((ch) => ({ ch, chip, colour })) });
function pg(rows: Row[], o: Partial<Page> = {}): Page {
  return { ...newPage(), chips: [{ face: 'helvetica-bold', size: 34 }, { face: 'helvetica-bold', size: 28 }, null, null], rows, ...o };
}
const mo = (o: Partial<Motion>): Motion => ({ ...newMotion(), ...o });

// ---------- the pages ----------
const pages: { name: string; page: Page }[] = TEMPLATES.map((t) => ({ name: 'template ' + t.id, page: t.make() }));
const edges = ['shadow', 'drop', 'outline', 'see-through'] as const;
for (const e of edges) for (const p of EDGE_POSITIONS) {
  if (e !== 'shadow' && e !== 'drop' && p.id !== 'dr') continue;
  pages.push({ name: `edge ${e} ${p.id}`, page: pg([row('Edge Ág 1990', 0, 5, { edge: e, edgePos: p.id, edgeSize: 3, edgeColour: 2 })], { background: 6 }) });
}
pages.push({ name: 'logo compose', page: pg([
  row('Italic +2', 0, 7, { italic: 2 }), row('Italic -1', 1, 3, { italic: -1, align: 'left' }),
  row('Condensed', 0, 4, { width: 'condensed', align: 'right' }), row('Extended', 1, 1, { width: 'extended' }),
  row('Cut 25', 0, 7, { heightCut: 25, edge: 'drop', edgeSize: 4 }), row('Cut 50', 0, 7, { heightCut: 50 }),
  row('Mirror', 0, 0, { mirror: true }), row('Flip', 1, 5, { flip: true, gapAbove: 10 }),
], { background: 2, lineSpacing: 6 }) });
pages.push({ name: 'zones boxes tabs key', page: (() => {
  const p = pg([row('A\tB\tC', 1, 7, { align: 'left' }), row('Name\t42', 0, 5, { align: 'left' })],
    { zones: [{ from: 400, to: 470, colour: 1 }, { from: 10, to: 20, colour: 3 }], boxes: [{ x0: 100, x1: 700, y0: 300, y1: 380, colour: 2 }],
      keyColour: 6, top: 200, tabs: [300, 600, 900] });
  return p;
})() });
pages.push({ name: 'flash still', page: (() => { const p = pg([row('FLASH word', 0, 0)], { motion: mo({ hold: 2 }) }); p.rows[0].cells.slice(0, 5).forEach((c) => { c.flash = true; }); return p; })() });
const credits = [row('PRODUCER', 1, 7, { gapAbove: 20 }), row('Declan Walsh', 0, 7), row('DIRECTOR', 1, 7, { gapAbove: 20 }), row('Úna Brennan', 0, 5, { edge: 'drop', edgeSize: 2 })];
for (const dir of ['up', 'down'] as const) for (const mask of ['blanking', 'safe', 'custom'] as const)
  pages.push({ name: `roll ${dir} ${mask}`, page: pg(credits.map((r) => ({ ...r })), { motion: mo({ kind: 'roll', dir, rate: dir === 'up' ? 7 : 10, mask, maskFrom: 2, maskTo: 6, fadeIn: 0.5, fadeOut: 1 }), zones: [{ from: 50, to: 90, colour: 5 }] }) });
for (const dir of ['left', 'right'] as const)
  pages.push({ name: `crawl ${dir}`, page: pg([row('NEWSFLASH: results from the count in Galway West tonight', 1, 7, { align: 'left' })], { top: 480, motion: mo({ kind: 'crawl', dir, rate: 10, mask: dir === 'left' ? 'safe' : 'custom', maskFrom: 1, maskTo: 7 }), zones: [{ from: 470, to: 520, colour: 2 }] }) });
pages.push({ name: 'still key mix', page: pg([row('Mix', 0, 7)], { keyColour: 6, motion: mo({ hold: 3, fadeIn: 1.5, fadeOut: 0.5 }) }) });

// ---------- fingerprints ----------
const raster = new Raster();
function still(p: Page) {
  compose(p, raster);
  return { raster: h(raster.data), png100: h(img(render(raster, p, 100, OUT_W, 2, true))), native75: h(img(render(raster, p, 75, 1486, 1, false))) };
}
function moving(p: Page) {
  const pr = prepare(p);
  const fs = [0, 1, 2, 7, 31, Math.floor(pr.fields / 2), pr.fields - 2, pr.fields - 1].filter((f, i, a) => f >= 0 && a.indexOf(f) === i);
  const c = createHash('sha256');
  for (const f of fs) { field(pr, f, raster); c.update(raster.data); c.update(String(mix(pr, f))); }
  const out: Record<string, unknown> = { fields: pr.fields, sampled: c.digest('hex').slice(0, 32) };
  if (pr.m.kind !== 'still') { out.layer = h(textLayer(p).data); out.strip = h(img(renderLayer(pr.on, p, 100))); }
  const live: LiveCaption = { mode: 'page', pages: [p], animRate: 5, level: 100, fields: naturalFields('page', [pr], 5) };
  const preps = prepareLive(live), own = Math.ceil(live.fields / 2);
  out.live = h(img(liveFrame(live, preps, 0, own)), img(liveFrame(live, preps, Math.floor(own / 2), own)), img(liveFrame(live, preps, own - 1, own)), img(liveFrame(live, preps, 3, own * 2 + 7)));
  const a = new Raster(), b = new Raster(); field(pr, 4, a); field(pr, 5, b);
  out.woven = h(img(weave(render(a, p, 100, OUT_W, 2, true), render(b, p, 100, OUT_W, 2, true), 2)));
  return out;
}
const anim = (() => {
  const list = TEMPLATES.slice(0, 3).map((t) => t.make());
  const preps = list.map(prepare);
  const live: LiveCaption = { mode: 'anim', pages: list, animRate: 3, level: 75, fields: naturalFields('anim', preps, 3) };
  const own = Math.ceil(live.fields / 2);
  return { fields: live.fields, frames: h(...[0, 1, 2, own - 1, own + 5].map((t) => img(liveFrame(live, preps, t, own + 10)))) };
})();

const out: Record<string, unknown> = {};
for (const { name, page } of pages) out[name] = { ...still(page), ...(page.motion ? moving(page) : {}) };
out['animation mode'] = anim;

// ---------- the same pages as captions (layers, src/caption): every number must match the page's ----------
function asCaption(p: Page) {
  const c = pageToCaption(JSON.parse(JSON.stringify(p)));
  const pc = prepareCaption(c);
  const r: Record<string, unknown> = {};
  captionField(pc, 0, raster, { parked: true });
  r.raster = h(raster.data); r.png100 = h(img(render(raster, c, 100, OUT_W, 2, true))); r.native75 = h(img(render(raster, c, 75, 1486, 1, false)));
  if (!p.motion) return r;
  r.fields = pc.fields;
  const fs = [0, 1, 2, 7, 31, Math.floor(pc.fields / 2), pc.fields - 2, pc.fields - 1].filter((f, i, a) => f >= 0 && a.indexOf(f) === i);
  const hc = createHash('sha256');
  for (const f of fs) { captionField(pc, f, raster); hc.update(raster.data); hc.update(String(captionMix(pc, f))); }
  r.sampled = hc.digest('hex').slice(0, 32);
  const live: LiveCaption = { mode: 'caption', pages: [], caption: c, animRate: 5, level: 100, fields: 0 };
  const preps = prepareLive(live); live.fields = naturalFields('caption', preps, 5);
  const own = Math.ceil(live.fields / 2);
  r.live = h(img(liveFrame(live, preps, 0, own)), img(liveFrame(live, preps, Math.floor(own / 2), own)), img(liveFrame(live, preps, own - 1, own)), img(liveFrame(live, preps, 3, own * 2 + 7)));
  const a = new Raster(), b = new Raster(); captionField(pc, 4, a); captionField(pc, 5, b);
  r.woven = h(img(weave(render(a, c, 100, OUT_W, 2, true), render(b, c, 100, OUT_W, 2, true), 2)));
  return r;
}
// ---------- captions with layers (new 3 Dec 2026): recorded, and checked for what layers promise ----------
const capCases: { name: string; c: Caption }[] = [];
{
  const warn = newCaption(); warn.name = 'warning';
  const held = newTextLayer({ name: 'WARNING', top: 52, rows: [row('WARNING', 0, 0)] });
  const roll = newTextLayer({ name: 'roll', top: 152, rows: ['This programme contains scenes', 'which some viewers may find', 'disturbing.'].map((t) => row(t, 1, 7)),
    motion: { ...stillMotion(), kind: 'roll', dir: 'up', rate: 6, mask: 'custom', maskFrom: 2, maskTo: 8 } });
  warn.layers = [{ kind: 'band', id: 'b1', name: 'bar', from: 40, to: 110, colour: 5 }, held, roll];
  capCases.push({ name: 'layers: held WARNING over a roll', c: warn });
  const mix2 = JSON.parse(JSON.stringify(warn)) as Caption; mix2.name = 'order';
  (mix2.layers[2] as TextLayer).motion = { ...stillMotion(), kind: 'crawl', dir: 'left', rate: 9, mask: 'blanking', maskFrom: 0, maskTo: 8, start: 0.5 };
  (mix2.layers[1] as TextLayer).shiftX = -120;
  mix2.layers.push({ kind: 'box', id: 'x1', name: 'over', box: { x0: 600, x1: 900, y0: 60, y1: 90, colour: 2 } });
  mix2.fadeIn = 1; mix2.fadeOut = 0.5;
  capCases.push({ name: 'layers: crawl starting late, shifted text, box in front, key mix', c: mix2 });
  // a PAINT picture as a logo: a colour ramp disc, see-through outside it
  const pw = 720, ph = 576, px = new Uint8ClampedArray(pw * ph * 4);
  for (let y = 0; y < ph; y++) for (let x = 0; x < pw; x++) {
    const i = (y * pw + x) * 4, dx = x - 200, dy = y - 150;
    px[i] = x * 255 / pw; px[i + 1] = y * 255 / ph; px[i + 2] = (x + y) % 256; px[i + 3] = dx * dx + dy * dy < 90 * 90 ? 255 : 0;
  }
  const logo = JSON.parse(JSON.stringify(warn)) as Caption; logo.name = 'logo';
  const lg = pictureToLogo('disc', px, pw, ph, palette(100))!; lg.id = 'logo1';
  logo.layers.splice(1, 0, lg);
  capCases.push({ name: 'layers: PAINT picture as a logo layer', c: logo });
}
function capPrint(c: Caption) {
  const pc = prepareCaption(c), r: Record<string, unknown> = { fields: pc.fields };
  captionField(pc, 0, raster, { parked: true }); r.parked = h(raster.data);
  const hc = createHash('sha256');
  for (const f of [0, 1, 13, 40, Math.floor(pc.fields / 2), pc.fields - 1]) { captionField(pc, f, raster); hc.update(raster.data); hc.update(String(captionMix(pc, f))); }
  r.sampled = hc.digest('hex').slice(0, 32);
  return r;
}
for (const { name, c } of capCases) out[name] = capPrint(c);
let convFails = 0;
{
  // a held layer is the same in every field while the roll moves under it
  const pc = prepareCaption(capCases[0].c), a = new Raster();
  let same = true, moved = false;
  captionField(pc, 0, a);
  const top = (r: Raster) => r.data.subarray(0, 120 * 1486);
  for (const f of [10, 60, 120, pc.fields - 1]) { captionField(pc, f, raster); same &&= Buffer.compare(Buffer.from(top(a)), Buffer.from(top(raster))) === 0; moved ||= Buffer.compare(Buffer.from(a.data), Buffer.from(raster.data)) !== 0; }
  console.log(`${same && moved ? 'PASS' : 'FAIL'}  layers: the held WARNING and bar never move while the roll moves under them`);
  if (!(same && moved)) convFails++;
  // a moving layer that starts late shows nothing of itself before its start
  const pc2 = prepareCaption(capCases[1].c), b = new Raster();
  captionField(pc2, 0, a); captionField(pc2, 20, b);
  const ok2 = Buffer.compare(Buffer.from(a.data), Buffer.from(b.data)) === 0 && pc2.fields > pc2.text.get((capCases[1].c.layers[2] as TextLayer).id)!.fields;
  console.log(`${ok2 ? 'PASS' : 'FAIL'}  layers: a crawl that starts at 0.5 s hasn't moved at 0.4 s, and the caption lasts until it is done\n`);
  if (!ok2) convFails++;
}
if (!record) {
  console.log('Old pages opened as captions (layers): the same pixels\n');
  for (const { name, page } of pages) {
    const want = out[name] as Record<string, unknown>, got = asCaption(page);
    const bad = Object.keys(got).filter((f) => JSON.stringify(got[f]) !== JSON.stringify(want[f]));
    console.log(`${bad.length ? 'FAIL' : 'PASS'}  ${name} as a caption${bad.length ? ': differs in ' + bad.join(', ') : ': bit-identical'}`);
    if (bad.length) convFails++;
  }
  const disc = readCaptions({ version: 2, animRate: 5, pages: pages.slice(0, 3).map((x) => x.page) });
  const okDisc = disc.length === 3 && disc.every((c) => c.version === 3 && c.layers.some((l) => l.kind === 'text'));
  console.log(`${okDisc ? 'PASS' : 'FAIL'}  a saved disc of pages opens as one caption per page\n`);
  if (!okDisc) convFails++;
}

const old: Record<string, unknown> = (() => { try { return JSON.parse(readFileSync(FILE, 'utf8')).cases; } catch { return {}; } })();
console.log('CAPTION golden outputs\n');
let fails = convFails;
for (const [k, v] of Object.entries(out)) {
  if (record) continue;
  const want = old[k] as Record<string, unknown> | undefined;
  if (!want) { console.log(`FAIL  ${k}: no recorded output`); fails++; continue; }
  const bad = Object.keys({ ...want, ...(v as object) }).filter((f) => JSON.stringify((v as Record<string, unknown>)[f]) !== JSON.stringify(want[f]));
  console.log(`${bad.length ? 'FAIL' : 'PASS'}  ${k}${bad.length ? ': changed ' + bad.join(', ') : ': bit-identical'}`);
  if (bad.length) fails++;
}
if (record) {
  mkdirSync('docs/caption', { recursive: true });
  writeFileSync(FILE, JSON.stringify({ note: 'CAPTION golden outputs: bit-exact hashes. Re-record only for an owner-approved change to the caption machine (tools/caption-golden.ts).', recorded: new Date().toISOString().slice(0, 10), cases: out }, null, 1) + '\n');
  console.log(`Recorded ${Object.keys(out).length} cases to ${FILE}`);
} else {
  const missing = Object.keys(old).filter((k) => !(k in out));
  for (const k of missing) { console.log(`FAIL  ${k}: case missing from the test`); fails++; }
  console.log(`\n${fails ? fails + ' FAILED' : 'All ' + Object.keys(out).length + ' cases bit-identical'}`);
  if (fails) process.exit(1);
}
