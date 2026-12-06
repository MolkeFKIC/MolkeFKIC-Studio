// TV Chain M6 extras: checks for each extra (npm run test:extras). The research looks themselves are guarded by
// npm run test:golden; these check that each extra does what its spec rows say, and does nothing when it is off.
import { readFileSync } from 'node:fs';
import { SpecTable, Spec } from '../src/chain/spec';
import { render, Source } from '../src/chain/engine';
import { defaults, ChainSettings } from '../src/chain/settings';
import { toRgb16 } from '../src/chain/display';
import { SAMPLE, totalFrames, sequenceWav, sequenceFrame, clockPicture, itemAt } from '../src/chain/extras/sequence';
import { captionPlanes, keyIn } from '../src/chain/extras/caption';
import { W601, H601 } from '../src/chain/pal';
import { Watcher, kindOf } from '../src/chain/extras/batchlogic';
import { rowBytes, bytesRow, pageFromMarkup, markupFromPage, readTti, writeTti, bitErrorRate, receive, teletextOver, SAMPLE_PAGE, TeletextJob } from '../src/chain/extras/teletext';
import { applyEdits, editLines, readEditsFile, editsFile, rangeNote } from '../src/chain/extras/specedit';
import { colourBars } from '../src/chain/signals';
import { clearPalFilters } from '../src/chain/pal';
import { clearTapeFilters } from '../src/chain/tape';
import { temporalTaps, mix16, linesTo, lumaLowPass, momentsPerSecond, SYSTEM_M } from '../src/chain/extras/convert';
import { addHelper, palplusGeometry } from '../src/chain/extras/palplus';
import { soundLevels, SOUND_DEFAULT } from '../src/chain/extras/soundcarrier';
import { encode, palConsts } from '../src/chain/pal';
import { flatScene, quietSettings, steadySettings, makePlate, plateScene } from '../src/chain/extras/noiseplates';

const spec = new SpecTable(JSON.parse(readFileSync('docs/tv-chain-spec.json', 'utf8')) as Spec);
let fails = 0, count = 0;
const ok = (name: string, pass: boolean, detail = '') => { count++; if (!pass) fails++; console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? `: ${detail}` : ''}`); };
const run = async (src: Source, set: ChainSettings, frame = 0) => render(src, set, spec, () => {}, { frame });
const flat = (v: number): Source => ({ kind: 'linear', img: flatScene(v) });

console.log('TV Chain M6 extras\n');
// ---------- noise plates ----------
{
  const v = plateScene('mid');
  for (const path of ['studio', 'home'] as const) {
    const set = steadySettings(defaults(spec, path)), quiet = quietSettings(set);
    const clean = toRgb16((await run(flat(v), quiet)).after);
    const clean2 = toRgb16((await run(flat(v), quiet, 4)).after);  // PAL's 8-field sequence repeats every 4 frames
    const n1 = toRgb16((await run(flat(v), set, 4)).after), n2 = toRgb16((await run(flat(v), set, 8)).after);
    const p1 = makePlate(n1, clean, 768, 576), p2 = makePlate(n2, clean, 768, 576), z = makePlate(clean2, clean, 768, 576);
    ok(`noise plate ${path}: clean render repeats with PAL's 4-frame sequence (nothing random left)`, z.stats.sigma.every((s) => s === 0), `sigma ${z.stats.sigma.map((s) => s.toExponential(1)).join(', ')}`);
    ok(`noise plate ${path}: plate has noise`, p1.stats.sigma.every((s) => s > 1 / 65535), `sigma ${p1.stats.sigma.map((s) => (s * 255).toFixed(3)).join(', ')} of an 8-bit step`);
    ok(`noise plate ${path}: plate averages to zero`, p1.stats.mean.every((m) => Math.abs(m) < 0.5 / 255), `mean ${p1.stats.mean.map((m) => (m * 255).toFixed(3)).join(', ')} of an 8-bit step`);
    let diff = 0; for (let i = 0; i < p1.png.length; i++) if (p1.png[i] !== p2.png[i]) diff++;
    ok(`noise plate ${path}: a new pattern every frame`, diff > p1.png.length / 2, `${(100 * diff / p1.png.length).toFixed(0)} % of values differ`);
  }
}
// ---------- start-up and closedown ----------
{
  const wav = sequenceWav(SAMPLE), v = new DataView(wav.buffer);
  const n = v.getUint32(40, true) / 4, frames = totalFrames(SAMPLE);
  ok('start-up: sound track as long as the pictures', n === frames / 25 * 48000, `${n} samples for ${frames} frames`);
  // tone rms over the bars item (frames 75 to 324: 3 s black then 10 s bars)
  let s2 = 0, c = 0; for (let i = 4 * 48000; i < 12 * 48000; i++) { const x = v.getInt16(44 + i * 4, true) / 32767; s2 += x * x; c++; }
  const dbfs = 20 * Math.log10(Math.sqrt(s2 / c) * Math.SQRT2);
  ok('start-up: line-up tone at -18 dBFS peak (X.lineup_tone)', Math.abs(dbfs + 18) < 0.05, `${dbfs.toFixed(2)} dBFS`);
  let silent = true; for (let i = 0; i < 2 * 48000; i++) if (v.getInt16(44 + i * 4, true) !== 0) silent = false;
  ok('start-up: silence under black', silent);
  // zero-crossing count = 1 kHz
  let zc = 0, prev = 0; for (let i = 4 * 48000; i < 5 * 48000; i++) { const x = v.getInt16(44 + i * 4, true); if (prev < 0 && x >= 0) zc++; prev = x; }
  ok('start-up: tone is 1 kHz', Math.abs(zc - 1000) <= 1, `${zc} cycles in a second`);
  // clock at 18:00:00: minute hand straight up, hour hand straight down... at 6:00 the hour hand points down
  const clk = clockPicture(18 * 3600, 'black', false);
  const at = (dx: number, dy: number) => clk.r[(288 + dy) * W601 + 360 + dx];
  ok('start-up: clock at 18:00 has the minute hand at 12', at(0, -150) > 0.9 && at(0, 100) > 0.9 && at(110, 0) < 0.1, `up ${at(0, -150).toFixed(2)}, down ${at(0, 100).toFixed(2)}, right ${at(110, 0).toFixed(2)}`);
  const f = itemAt(SAMPLE, 75 + 10);
  ok('start-up: item timing (frame 85 is in the bars)', f?.item.kind === 'bars75' && Math.abs(f.t - 0.4) < 1e-9);
  const sameA = sequenceFrame(SAMPLE, 1300, new Map()), sameB = sequenceFrame(SAMPLE, 1300, new Map());
  ok('start-up: clock frames are repeatable', sameA.r.every((x, i) => x === sameB.r[i]));
}
// ---------- caption keyer ----------
{
  const w = 1536, h = 1152, d = new Uint8ClampedArray(w * h * 4);
  for (let y = 400; y < 600; y++) for (let x = 0; x < w; x++) { const i = (y * w + x) * 4; d[i] = 255; d[i + 1] = 255; d[i + 2] = 0; d[i + 3] = 255; }
  const k = captionPlanes(d, w, h);
  ok('caption: page fills the 702-sample picture', k.a[250 * W601 + 9] > 0.99 && k.a[250 * W601 + 710] > 0.99 && k.a[250 * W601 + 8] === 0 && k.a[250 * W601 + 711] === 0);
  ok('caption: 2 page pixels a line (rows 200-299 keyed)', k.a[199 * W601 + 300] === 0 && k.a[200 * W601 + 300] === 1 && k.a[299 * W601 + 300] === 1 && k.a[300 * W601 + 300] === 0);
  const sig = { w: W601, h: H601, r: new Float32Array(W601 * H601).fill(0.2), g: new Float32Array(W601 * H601).fill(0.2), b: new Float32Array(W601 * H601).fill(0.2) };
  keyIn(sig, k);
  ok('caption: keyed fill replaces the picture, the rest untouched', Math.abs(sig.r[250 * W601 + 300] - 1) < 1e-6 && Math.abs(sig.b[250 * W601 + 300]) < 1e-6 && Math.abs(sig.r[100 * W601 + 300] - 0.2) < 1e-7);
}
// ---------- teletext ----------
{
  const row = '{red}HELLO {gyellow}{7f}{sep}{23} £½#{{';
  ok('teletext: markup round trip', bytesRow(rowBytes(bytesRow(rowBytes(row)))) === bytesRow(rowBytes(row)) && rowBytes('£')[0] === 0x23 && rowBytes('#')[0] === 0x5f, bytesRow(rowBytes(row)));
  const page = pageFromMarkup(SAMPLE_PAGE);
  ok('teletext: sample page fits 40 cells a row', SAMPLE_PAGE.split('\n').every((l) => markupFromPage(pageFromMarkup(l)).length > 0 || l === ''));
  const back = readTti(writeTti(page, '100', 'test'));
  ok('teletext: .tti save and open give the same page', back.page.every((b, i) => i < 40 || b === page[i]) && back.pageNo === '100');
  const studio = defaults(spec, 'studio'), home = defaults(spec, 'home');
  const deflector = structuredClone(home); deflector.K.deflector = true;
  const vhs = structuredClone(home); vhs.on.N = true;
  const pS = bitErrorRate(spec, studio).p, pH = bitErrorRate(spec, home).p, pD = bitErrorRate(spec, deflector).p, pV = bitErrorRate(spec, vhs).p;
  ok('teletext: studio signal has no errors', pS === 0);
  ok('teletext: off air at 44 dB is all but clean (DTI margin 65 %)', pH < 1e-6, bitErrorRate(spec, home).why);
  ok('teletext: the deflector (transposer margin 54 %, snow, ghosts) breaks characters', pD > 1e-4, bitErrorRate(spec, deflector).why);
  ok('teletext: a home video recording carries no teletext', pV === 0.5);
  const once = receive(page, 0.02, 1, 3), many = receive(page, 0.02, 6, 3);
  const wrong = (a: Uint8Array) => a.reduce((n, b, i) => n + (i >= 40 && b !== page[i] ? 1 : 0), 0);
  ok('teletext: more receptions mend more characters', wrong(many) < wrong(once) / 3, `${wrong(once)} wrong after one pass, ${wrong(many)} after six`);
  ok('teletext: no errors = the page exactly', receive(page, 0, 1, 1) === page);
  const job: TeletextJob = { page, pageNo: '100', service: 'TEST', clockStart: 0, mode: 'text', reveal: false, receptions: 1, seed: 1 };
  const sig = { w: W601, h: H601, r: new Float32Array(W601 * H601).fill(0.5), g: new Float32Array(W601 * H601).fill(0.5), b: new Float32Array(W601 * H601).fill(0.5) };
  teletextOver(sig, { ...job, page: pageFromMarkup('{blue}{newbg}' + ' '.repeat(38)) }, spec, studio, 0);
  // row 1 (lines 58-77 of the frame) is blue from the {newbg} cell (set-at) to the end: 40 µs page, centred
  const y = 38 + 20 + 10;
  let first = -1, last = -1; for (let x = 0; x < W601; x++) if (sig.b[y * W601 + x] > 0.99 && sig.r[y * W601 + x] < 0.01) { if (first < 0) first = x; last = x; }
  const x0 = 9 + Math.round((702 - 540) / 2);
  ok('teletext: page is 40 µs wide (540 samples), centred (X.teletext_geometry)', Math.abs(first - (x0 + 13.5)) <= 1 && Math.abs(last - (x0 + 539)) <= 1, `blue from sample ${first} to ${last}`);
  ok('teletext: text mode blanks the picture outside the page', sig.r[5 * W601 + 300] === 0 && sig.r[300 * W601 + 20] === 0);
}
// ---------- batch and watch folder ----------
{
  const e = (name: string, size: number, extra: Partial<{ dir: boolean; frames: number; mtime: number }> = {}) => ({ name, path: '/in/' + name, size, mtime: extra.mtime ?? 1, dir: !!extra.dir, frames: extra.frames });
  ok('batch: knows pictures, EXRs, videos and capture folders', kindOf(e('a.PNG', 1)) === 'picture' && kindOf(e('b.exr', 1)) === 'exr' && kindOf(e('c.mov', 1)) === 'video'
    && kindOf(e('cap', 0, { dir: true, frames: 50 })) === 'capture' && kindOf(e('plain', 0, { dir: true })) === null && kindOf(e('notes.txt', 1)) === null);
  const w = new Watcher(['/in/old.mp4']);
  const r1 = w.ready([e('old.mp4', 5), e('new.mp4', 100)]);
  const r2 = w.ready([e('old.mp4', 5), e('new.mp4', 200, { mtime: 2 })]);
  const r3 = w.ready([e('old.mp4', 5), e('new.mp4', 200, { mtime: 2 })]);
  const r4 = w.ready([e('old.mp4', 5), e('new.mp4', 200, { mtime: 2 })]);
  ok('watch: leaves what was there, waits until a new file stops growing, runs it once', r1.length === 0 && r2.length === 0 && r3.length === 1 && r3[0].name === 'new.mp4' && r4.length === 0);
}
// ---------- the spec table editor ----------
{
  const shipped = spec.spec, before = JSON.stringify(shipped);
  const edits = { on: false, rows: { 'H.video_bandwidth': { value: 3.0 } } };
  ok('spec edits: switch off = the shipped table itself', applyEdits(shipped, edits) === shipped && applyEdits(shipped, { on: true, rows: {} }) === shipped);
  ok('spec edits: an edit equal to the research value is not an edit', applyEdits(shipped, { on: true, rows: { 'H.video_bandwidth': { value: 5.5 } } }) === shipped);
  const mine = applyEdits(shipped, { ...edits, on: true }), t = new SpecTable(mine);
  ok('spec edits: switch on = a copy with your number, and it says so', mine !== shipped && t.num('H.video_bandwidth') === 3 && /your edits \(1\)/.test(String(mine.version)) && mine.edits?.length === 1 && mine.edits[0].shipped === 5.5);
  ok('spec edits: the shipped table is untouched', JSON.stringify(shipped) === before && spec.num('H.video_bandwidth') === 5.5);
  ok('spec edits: unknown rows and non-numbers are ignored', editLines(shipped, { on: true, rows: { 'Z.nothing': { value: 1 }, 'H.video_bandwidth': { value: NaN } } }).length === 0);
  const back = readEditsFile(editsFile(shipped, edits), shipped);
  ok('spec edits: save and open round trip', back['H.video_bandwidth']?.value === 3);
  ok('spec edits: says when a number is outside the research range', rangeNote({ ...spec.row('C.ccd_s_n'), min: 50, max: 60 }, 'value', 70) !== '' && rangeNote({ ...spec.row('C.ccd_s_n'), min: 50, max: 60 }, 'value', 55) === '');
  // the safety check: render with the shipped table, then with an edit, then with the shipped table again (as the
  // worker does when the switch goes off) and the picture is bit for bit the first one: no built filter outlives its table
  const bars: Source = { kind: 'signal', name: 'bars', rgb: colourBars(75) };
  const home = defaults(spec, 'home');
  const a = toRgb16((await render(bars, home, spec, () => {}, { frame: 0 })).after);
  clearPalFilters(); clearTapeFilters();
  const b = toRgb16((await render(bars, home, t, () => {}, { frame: 0 })).after);
  const log = (await render(bars, home, t, () => {}, { frame: 0 })).log;
  clearPalFilters(); clearTapeFilters();
  const c = toRgb16((await render(bars, home, spec, () => {}, { frame: 0 })).after);
  let ab = 0, ac = 0; for (let i = 0; i < a.length; i++) { if (a[i] !== b[i]) ab++; if (a[i] !== c[i]) ac++; }
  ok('spec edits: an edited number reaches the engine, and the Run Log lists it', ab > 0 && log.specEdits?.length === 1 && log.standIns[0].startsWith('YOUR EDITED SPEC TABLE'), `${ab} values differ`);
  ok('spec edits: switching back gives the research picture bit for bit', ac === 0, `${ac} values differ`);
}
// ---------- standards conversion 525/60 -> 625/50 ----------
{
  const M = SYSTEM_M(), R = M.fieldHz;
  ok('convert: System M numbers from the extras table', M.lines === 485 && Math.abs(R - 59.94) < 1e-9 && M.lumaMhz === 4.2);
  ok('convert: a 29.97 interlaced file is 59.94 moments a second, 59.94p the same, 29.97p half', momentsPerSecond(29.97, true) === 59.94 && momentsPerSecond(59.94, false) === 59.94 && momentsPerSecond(29.97, false) === 29.97);
  // one second of output fields: nearest drops about one source field in six (59.94 -> 50), linear never repeats or skips
  const near = Array.from({ length: 50 }, (_, k) => temporalTaps(k / 50, R, 'nearest'));
  const steps = near.slice(1).map((t, i) => t.a - near[i].a);
  ok('convert nearest: fields only, jumps of 1 or 2 source fields (the judder)', near.every((t) => t.w === 0 && t.a === t.b) && steps.every((d) => d === 1 || d === 2) && steps.filter((d) => d === 2).length >= 8 && steps.filter((d) => d === 2).length <= 10, `${steps.filter((d) => d === 2).length} skips a second`);
  const lin = Array.from({ length: 50 }, (_, k) => temporalTaps(k / 50, R, 'linear'));
  ok('convert linear: the two nearest fields, weighted by time', lin.every((t, k) => t.b === t.a + 1 && Math.abs(t.a + t.w - k / 50 * R) < 1e-6));
  const a = new Uint16Array([0, 1000, 60000]), b = new Uint16Array([1000, 1000, 0]);
  const m = mix16(a, b, 0.25);
  ok('convert: field mix', m[0] === 250 && m[1] === 1000 && m[2] === 45000 && mix16(a, b, 0) === a);
  const W = 8, img = new Uint16Array(W * 485 * 3);
  for (let y = 0; y < 485; y++) for (let i = 0; i < W * 3; i++) img[y * W * 3 + i] = y * 100;
  const up = linesTo(img, W, 485, 576);
  const mid = up[288 * W * 3], expect = ((288 + 0.5) * 485 / 576 - 0.5) * 100;
  ok('convert: 485 -> 576 lines, 2-tap linear', up.length === W * 576 * 3 && Math.abs(mid - expect) <= 1 && up[0] === 0 && up[up.length - 1] === 48400, `line 288 = ${mid}, expected ${expect.toFixed(1)}`);
  const w = 640, h = 485, pic = new Uint16Array(w * h * 3);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const o = (y * w + x) * 3, v = x & 1 ? 50000 : 10000; pic[o] = v; pic[o + 1] = v; pic[o + 2] = v + 5000; }
  const flatPic = new Uint16Array(w * h * 3).fill(30000), flatCopy = flatPic.slice();
  lumaLowPass(flatPic, w, h, M.lumaMhz);
  const before = Math.abs(pic[3 * 320] - pic[3 * 321]); lumaLowPass(pic, w, h, M.lumaMhz);
  const after = Math.abs(pic[3 * 320] - pic[3 * 321]);
  ok('convert: 4.2 MHz luma limit softens the finest detail, leaves flat areas and colour difference alone', flatPic.every((v, i) => v === flatCopy[i]) && after < before && pic[3 * 320 + 2] - pic[3 * 320] === 5000, `finest detail ${before} -> ${after}`);
}
// ---------- PALplus ----------
{
  const g = palplusGeometry();
  ok('palplus: 432 picture lines, 72 above and below, 144 helper lines', g.lines === 432 && g.top === 72 && g.bottom === 504 && g.helperLines === 144);
  const wide = (stripes: boolean) => {
    const w = 1024, hh = 576, n = w * hh, r = new Float32Array(n), gg = new Float32Array(n), b = new Float32Array(n);
    for (let y = 0; y < hh; y++) for (let x = 0; x < w; x++) { const v = stripes ? ((y >> 1) & 1 ? 0.6 : 0.05) : 0.18; r[y * w + x] = v; gg[y * w + x] = v; b[y * w + x] = v; }
    return { kind: 'linear', img: { width: w, height: hh, r, g: gg, b, source: 'wide', hdr: false } } as Source;
  };
  const set = { ...defaults(spec, 'studio'), framing: 'letterbox' as const };
  const plain = await render(wide(true), set, spec, () => {}, { frame: 0 });
  const withPp = await render(wide(true), set, spec, () => {}, { frame: 0, x: { palplus: { on: true } } });
  const flatPp = await render(wide(false), set, spec, () => {}, { frame: 0, x: { palplus: { on: true } } });
  // the bars of the decoded signal: colour difference B'-R' (the helper is on U)
  const barChroma = (sig: { r: Float32Array; b: Float32Array }) => { let m = 0; for (let y = 4; y < 68; y++) for (let x = 100; x < 600; x++) { const i = y * W601 + x; m = Math.max(m, Math.abs(sig.b[i] - sig.r[i])); } return m; };
  const picSame = (() => { let d = 0; for (let y = 200; y < 380; y++) for (let x = 100; x < 600; x++) { const i = y * W601 + x; d = Math.max(d, Math.abs(plain.signal.g[i] - withPp.signal.g[i])); } return d; })();
  ok('palplus: helper shows in the bars of a picture with vertical detail', barChroma(withPp.signal) > 0.1 && barChroma(plain.signal) < 0.02, `bar colour difference ${barChroma(plain.signal).toFixed(3)} -> ${barChroma(withPp.signal).toFixed(3)}`);
  ok('palplus: no detail, no helper (the bars stay black)', barChroma(flatPp.signal) < 0.02, barChroma(flatPp.signal).toFixed(4));
  ok('palplus: the letterboxed picture itself is left alone', picSame < 0.02, `largest change in the picture ${picSame.toFixed(4)}`);
  ok('palplus: the Run Log says so', withPp.log.stages.some((t) => t.startsWith('PALplus')));
  const sig = { w: W601, h: H601, r: new Float32Array(W601 * H601), g: new Float32Array(W601 * H601), b: new Float32Array(W601 * H601) };
  for (let y = 72; y < 504; y++) for (let x = 0; x < W601; x++) { const v = (y - 72) % 3 === 1 ? 1 : 0; sig.r[y * W601 + x] = v; sig.g[y * W601 + x] = v; sig.b[y * W601 + x] = v; }
  ok('palplus: full helper is 300 mV peak', Math.abs(addHelper(sig, spec).peakMv - 300) < 0.5);
}
// ---------- the sound carrier on the picture ----------
{
  const c = encode(colourBars(75), spec, defaults(spec, 'home'), 0);
  const L = (country: 'uk' | 'ireland', trap: 'good' | 'average' | 'poor') => soundLevels(c, { ...SOUND_DEFAULT, country, trap }, spec).fm * 700;
  const tipMv = (1 - palConsts(spec).sync) / 0.8 * 700;
  ok('sound: beat level = sync-tip carrier / sqrt(ratio) x trap', Math.abs(L('uk', 'good') - tipMv / Math.sqrt(5) / 100) < 0.01 && Math.abs(L('ireland', 'poor') - tipMv / Math.sqrt(10) * Math.pow(10, -24 / 20)) < 0.01,
    `UK good ${L('uk', 'good').toFixed(1)} mV, Ireland average ${L('ireland', 'average').toFixed(1)} mV, Ireland poor ${L('ireland', 'poor').toFixed(1)} mV`);
  const home = defaults(spec, 'home');
  const grey: Source = { kind: 'linear', img: flatScene(plateScene('mid')) };
  const quiet = { ...home, K: { ...home.K, snrDb: 99, echo: false, deflector: false } };
  const plain = await render(grey, quiet, spec, () => {}, { frame: 0 });
  const poor = await render(grey, quiet, spec, () => {}, { frame: 0, x: { sound: { ...SOUND_DEFAULT, trap: 'poor', audio: 'silence' } } });
  const good = await render(grey, quiet, spec, () => {}, { frame: 0, x: { sound: { ...SOUND_DEFAULT, trap: 'good', audio: 'silence' } } });
  const rmsDiff = (a: Float32Array, b: Float32Array) => { let s2 = 0, n = 0; for (let y = 100; y < 476; y++) for (let x = 60; x < 660; x++) { const i = y * W601 + x; s2 += (a[i] - b[i]) ** 2; n++; } return Math.sqrt(s2 / n); };
  const dp = rmsDiff(poor.signal.g, plain.signal.g), dg = rmsDiff(good.signal.g, plain.signal.g);
  ok('sound: a poor trap patterns the picture, a good one barely', dp > 4 * dg && dp > 0.001, `rms change ${dp.toFixed(4)} (poor) vs ${dg.toFixed(4)} (good)`);
  ok('sound: the Run Log says so, and it runs on the processor', poor.log.stages.some((t) => t.startsWith('sound carrier')));
  const studio = await render(grey, defaults(spec, 'studio'), spec, () => {}, { frame: 0, x: { sound: SOUND_DEFAULT } });
  const studio0 = await render(grey, defaults(spec, 'studio'), spec, () => {}, { frame: 0 });
  ok('sound: nothing on the studio path (no transmission)', rmsDiff(studio.signal.g, studio0.signal.g) === 0);
}
console.log(`\n${count - fails} of ${count} extras checks pass`);
process.exit(fails ? 1 : 0);
