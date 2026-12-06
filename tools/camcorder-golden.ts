// CAMCORDER golden outputs: the same rule as the TV Chain (MolkeFKIC, 2 Dec 2026). Interface and speed work may never
// change what the camcorder makes. This renders a fixed set of camcorders, formats and settings on a fixed scene and
// a Pub capture and compares every output, bit for bit, with docs/camcorder/golden.json. It also checks the clock
// and the display behave (the date ticks with the clip, every indicator draws), and that the camcorder only reads
// the TV Chain (npm run test:golden stays as it is).
//
// Run: npm run test:camcorder                 (fails if any output moved by even one bit)
//      npm run test:camcorder -- --png <dir>  (also writes each output as a PNG to look at)
//      npm run test:camcorder -- --record     (ONLY for a deliberate, owner-approved change to the research or maths)
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { SpecTable, Spec } from '../src/chain/spec';
import { readExr, LinearImage } from '../src/chain/exr';
import { toRgb8, toRgb16 } from '../src/chain/display';
import { camDefaults, applyStyle, CamSettings, OSD_IDS, STYLES } from '../src/camcorder/models';
import { controlAt, sceneStats, Autos } from '../src/camcorder/autos';
import { renderCam } from '../src/camcorder/engine';
import { drawOsd, dateText, timeText, clockAt } from '../src/camcorder/osd';
import { testScene } from '../src/camcorder/scene';
import { png } from './png';
import { camcorderSound, micIsStereo } from '../src/camcorder/sound';
import { osdLayout, LAYOUT_FORMAT } from '../src/camcorder/layout';
import { ROM } from '../src/camcorder/font';
import { timeline, barProfile, PLAYBACK_DEFAULT, Trick } from '../src/camcorder/playback';
import { render } from '../src/chain/engine';
import { sampleLooks, presetSettings } from '../src/chain/presets';

const FILE = 'docs/camcorder/golden.json';
const record = process.argv.includes('--record');
const pngDir = process.argv.includes('--png') ? process.argv[process.argv.indexOf('--png') + 1] : '';
const spec = new SpecTable(JSON.parse(readFileSync('docs/tv-chain-spec.json', 'utf8')) as Spec);
const hash = (a: ArrayBufferView) => createHash('sha256').update(new Uint8Array(a.buffer, a.byteOffset, a.byteLength)).digest('hex').slice(0, 32);

interface Case { name: string; pic: 'scene' | 'pub'; t: number; set: (c: CamSettings) => void }
const style = (id: string) => (c: CamSettings) => Object.assign(c, applyStyle(c, id));
const CASES: Case[] = [
  ...STYLES.map((s): Case => ({ name: `type ${s.id}, test scene, 2 s`, pic: 'scene', t: 2, set: style(s.id) })),
  { name: 'VHS-C on the Pub at 60 lux (gain up), indoor balance, 1 copy', pic: 'pub', t: 1.5, set: (c) => { style('vhsc87')(c); c.sceneLux = 60; c.wb = 'indoor'; c.copies = 1; } },
  { name: 'Hi8 LP, tracking and dropouts, wrong balance', pic: 'scene', t: 3, set: (c) => { style('hi8_89')(c); c.speed = 'LP'; c.tracking = 0.5; c.dropouts = 80; c.sceneK = 3000; c.wb = 'outdoor'; c.seed = 7; } },
  { name: 'palmcorder, digital zoom and stabiliser, viewfinder with every indicator', pic: 'scene', t: 2.4, set: (c) => { style('palm92')(c); c.zoomFrom = 4; c.zoomTo = 20; c.zoomAt = 0.5; c.zoomSecs = 2; c.view = 'viewfinder'; for (const k of OSD_IDS) c.osd[k].on = true; } },
  { name: 'S-VHS-C fade in, record-start glitch, frame 1', pic: 'scene', t: 0.04, set: (c) => { style('svhsc90')(c); c.fadeIn = 2; c.recGlitch = true; } },
  { name: 'DV, signal view, focus hunting at 0.3 s, display on output', pic: 'pub', t: 0.3, set: (c) => { style('dv95')(c); c.view = 'signal'; c.sceneLux = 150; for (const k of OSD_IDS) c.osd[k].where = c.osd[k].where === 'viewfinder' ? 'output' : c.osd[k].where; } },
  { name: '1985 tube, manual exposure, no shake, title moved and scaled', pic: 'scene', t: 4, set: (c) => { style('tube85')(c); c.exposure = 'manual'; c.manualEV = 1; c.shake = 0; c.osd.title.on = true; c.osd.title.x = 0.1; c.osd.title.y = 0.3; c.osd.title.scale = 2; c.osd.title.colour = '#ffff00'; c.edge = 'shadow'; } },
];

function fingerprint(c: Case, img: LinearImage) {
  const cam = camDefaults(); c.set(cam); cam.time = c.t;
  const ctl = controlAt(cam, sceneStats(img), c.t, 6);
  const r = renderCam(img, undefined, cam, ctl, spec, Math.round(c.t * 25));
  if (pngDir) { mkdirSync(pngDir, { recursive: true }); const p = toRgb8(r.after); writeFileSync(`${pngDir}/${c.name.replace(/[^a-z0-9]+/gi, "_")}.png`, png(p)); }
  return { after: hash(toRgb16(r.after)), before: hash(toRgb16(r.before)), stages: hash(new TextEncoder().encode(JSON.stringify((r.log as { stages: string[] }).stages))),
    control: hash(new TextEncoder().encode(JSON.stringify(ctl))) };
}

const fails: string[] = [];
const check = (ok: boolean, what: string) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}`); if (!ok) fails.push(what); };

// ---------- the clock and the display ----------
{
  const c = camDefaults('vhsc87'); c.dateStart = '1991-12-31T23:59:30'; c.clockRuns = true; c.dateFmt = 'dmon'; c.clock = '24'; c.seconds = true;
  check(dateText(c, 0) === '31 DEC 1991' && timeText(c, 0) === '23:59:30', 'clock: set date and time are shown as set');
  check(dateText(c, 31) === '1 JAN 1992' && timeText(c, 31) === '0:00:01', 'clock: runs in real time with the clip (over midnight and the new year)');
  c.clockRuns = false; check(timeText(c, 31) === '23:59:30', 'clock: frozen when "Clock runs" is off');
  c.clock = '12'; check(timeText(c, 0) === '11:59:30 PM', 'clock: 12-hour');
  check(clockAt(c, 0).getUTCFullYear() === 1991, 'clock: the year is kept');
  const all = camDefaults('palm92'); for (const k of OSD_IDS) all.osd[k].on = true;
  const layer = drawOsd(all, { t: 0.2, zoom: 30, optical: 12, gainDb: 12, fading: true, lowLight: true }, 'all');
  check(OSD_IDS.every((k) => !!layer.boxes[k]), `display: all ${OSD_IDS.length} indicators place a box`);
  const moved = structuredClone(all); moved.osd.date.x += 0.1; moved.osd.date.scale = 2;
  const b2 = drawOsd(moved, { t: 0.2, zoom: 30, optical: 12, gainDb: 12, fading: true, lowLight: true }, 'all', true).boxes;
  check(b2.date!.x > layer.boxes.date!.x && b2.date!.w === 2 * layer.boxes.date!.w, 'display: an indicator moves and scales on its own');
  const off = structuredClone(all); for (const k of OSD_IDS) off.osd[k].on = false;
  check(drawOsd(off, { t: 0, zoom: 1, optical: 1, gainDb: 0, fading: false, lowLight: false }, 'all').key === null, 'display: everything off draws nothing');
  // the autos are deterministic (the same clip gives the same moves)
  const a1 = new Autos(all), a2 = new Autos(all), st = { y: 0.05, r: 0.06, g: 0.05, b: 0.03, detail: 0.01 };
  let same = true; for (let f = 0; f < 50; f++) if (JSON.stringify(a1.step(st, f, 2)) !== JSON.stringify(a2.step(st, f, 2))) same = false;
  check(same, 'autos: the same clip gives the same exposure, balance, focus, zoom and shake');
  // the live display layout for Unity carries the whole ROM and every indicator
  const L = osdLayout(all);
  check(L.format === LAYOUT_FORMAT && L.glyphs.length === Object.keys(ROM).length && L.elements.length === OSD_IDS.length && JSON.parse(JSON.stringify(L)).elements[0].id === OSD_IDS[0],
    'display layout: carries the ROM, every indicator, and survives JSON');
  // camcorder sound
  const R = 48000, n = R * 4, tone = new Float64Array(n);
  for (let i = 0; i < n; i++) { const t = i / R; tone[i] = t > 1 && t < 2 ? 0.5 * Math.sin(2 * Math.PI * 440 * t) : 0; }
  const db = (x: Float64Array, a: number, b: number) => { let q = 0; for (let i = Math.round(a * R); i < Math.round(b * R); i++) q += x[i] * x[i]; return 10 * Math.log10(q / ((b - a) * R) + 1e-20); };
  const sc = camDefaults('vhsc87'); sc.zoomFrom = 1; sc.zoomTo = 6; sc.zoomAt = 2.5; sc.zoomSecs = 1;
  const s1 = camcorderSound({ rate: R, channels: [tone] }, sc, 4), s2 = camcorderSound({ rate: R, channels: [tone] }, sc, 4);
  check(s1.clip.channels[0].every((v, i) => v === s2.clip.channels[0][i]) && s1.clip.channels[0].every(Number.isFinite), 'sound: the same clip and settings give the same sound (no NaN)');
  check(!micIsStereo(sc) && micIsStereo(camDefaults('hi8_95')) && s1.clip.channels.length === 1, 'sound: VHS-C family camcorder mono, 1995 Hi8 stereo');
  const quiet = structuredClone(sc); quiet.zoomTo = 1;
  const sq = camcorderSound({ rate: R, channels: [tone] }, quiet, 4).clip.channels[0];
  check(db(s1.clip.channels[0], 2.6, 3.4) > db(sq, 2.6, 3.4) + 3, 'sound: the zoom motor whines only while the zoom moves');
  const noAgc = structuredClone(quiet); noAgc.sound.alc = false; noAgc.sound.levelDb = 0;
  const sn = camcorderSound({ rate: R, channels: [tone] }, noAgc, 4).clip.channels[0];
  check(db(sq, 0.2, 0.8) - db(sq, 1.2, 1.8) > db(sn, 0.2, 0.8) - db(sn, 1.2, 1.8) + 6, 'sound: the auto level turns quiet moments (the hiss) up');
}

// ---------- VCR playback (playback.ts): the timeline, the bars, the blank tape, the clip-show route ----------
{
  const plan = { ...structuredClone(PLAYBACK_DEFAULT), on: true, before: 1, after: 2, squelch: true,
    moments: [{ kind: 'pause' as const, at: 1, secs: 2, speed: 5 }, { kind: 'cue' as const, at: 2, secs: 1, speed: 5 }, { kind: 'review' as const, at: 6, secs: 1, speed: 5 }] };
  const tl = timeline(250, plan, false, 1);
  const count = (f: (x: typeof tl[0]) => boolean) => tl.filter(f).length;
  // 1 s snow, 2 s blank, play 0-25, pause 50, play 25-50, cue 25 (to 175), review 25 (back to 50), play 50-250, 2 s snow
  check(tl.length === 25 + 50 + 25 + 50 + 25 + 25 + 25 + 200 + 50 && tl[75 + 50 + 25 + 49].tape === 175 && tl[75 + 50 + 25 + 74].tape === 50 && count((x) => x.trick?.mode === 'snow') === 75 && count((x) => x.trick?.mode === 'black') === 50
    && count((x) => x.trick?.mode === 'pause') === 50 && tl.filter((x) => x.trick?.mode === 'pause').every((x) => x.tape === 25),
    'playback: snow, the blank after PLAY, pause holds one frame, search skips 5 a frame and review goes back');
  const bars = (t: Partial<Trick>) => { const f = barProfile({ mode: 'search', speed: 5, heads: 2, lp: false, barY: 0.78, n: 0, seed: 1, ...t } as Trick); let k = 0, was = f(0) > 0.5; for (let y = 1; y <= 2000; y++) { const now = f(y / 2000) > 0.5; if (now && !was) k++; was = now; } return k; };
  check(Math.abs(bars({ speed: 5 }) - 4) <= 1 && Math.abs(bars({ speed: -5 }) - 6) <= 1 && bars({ mode: 'pause', heads: 4 }) === 0 && bars({ mode: 'pause', heads: 2, barY: 0.5 }) === 1,
    'playback: search at 5 x shows 4 bars forward and 6 back; a 4-head pause is clean, a 2-head one has one bar');
  const img = testScene(), c = camDefaults('vhsc87'), ctl = controlAt(c, sceneStats(img), 2, 6);
  const T = (mode: Trick['mode'], speed = 0): Trick => ({ mode, speed, heads: 2, lp: false, barY: 0.78, n: 3, seed: 1 });
  const plain = renderCam(img, undefined, c, ctl, spec, 50), cue = renderCam(img, undefined, c, ctl, spec, 50, T('search', 5));
  const diff = (a: Float32Array, b: Float32Array) => { let d = 0; for (let i = 0; i < a.length; i++) d += Math.abs(a[i] - b[i]); return d / a.length; };
  check(diff(plain.after.g, cue.after.g) > 0.02, 'playback: picture search puts noise bars in the picture');
  const snow = renderCam(img, undefined, c, ctl, spec, 50, T('snow')).after, blue = renderCam(img, undefined, c, ctl, spec, 50, T('blue')).after;
  let chroma = 0, sd = 0, mean = 0; for (let i = 0; i < snow.g.length; i++) { chroma += Math.abs(snow.r[i] - snow.g[i]) + Math.abs(snow.b[i] - snow.g[i]); mean += snow.g[i]; } mean /= snow.g.length;
  for (let i = 0; i < snow.g.length; i++) sd += (snow.g[i] - mean) ** 2; sd = Math.sqrt(sd / snow.g.length);
  const mb = (P: Float32Array) => P.reduce((a, v) => a + v, 0) / P.length;
  check(sd > 0.08 && chroma / snow.g.length < sd * 0.6 && mb(blue.b) > 2 * mb(blue.r) && mb(blue.b) > 2 * mb(blue.g),
    'playback: blank tape is black-and-white snow; the blue screen is blue');
  const look = sampleLooks(spec)[0], played = renderCam(img, undefined, c, ctl, spec, 50, undefined, true).played!;
  const shown = await render({ kind: 'signal', name: 'camcorder tape', rgb: played }, presetSettings(spec, look), spec, () => {}, { frame: 50 });
  check(shown.after.w === plain.after.w && shown.after.h === plain.after.h && diff(shown.after.g, plain.after.g) > 0.001 && shown.after.g.every(Number.isFinite),
    'clip show: the tape played into a TV Chain look gives a full picture, changed by the studio and transmission');
}

// ---------- the pictures ----------
const pub = await readExr(readFileSync('tools/golden/pub_0.exr').buffer as ArrayBuffer, 'pub_0.exr');
const scene = testScene();
const got: Record<string, ReturnType<typeof fingerprint>> = {};
for (const c of CASES) {
  const t0 = Date.now();
  got[c.name] = fingerprint(c, c.pic === 'pub' ? pub : scene);
  process.stdout.write(`      ${c.name} (${Date.now() - t0} ms)\n`);
}
if (record) {
  writeFileSync(FILE, JSON.stringify({ recorded: new Date().toISOString().slice(0, 10), note: 'CAMCORDER golden outputs (tools/camcorder-golden.ts). Re-record only for an owner-approved research or maths change.', cases: got }, null, 1));
  console.log(`Recorded ${CASES.length} camcorder cases to ${FILE}.`);
} else {
  const want = JSON.parse(readFileSync(FILE, 'utf8')).cases as Record<string, ReturnType<typeof fingerprint>>;
  for (const c of CASES) {
    const w = want[c.name], g = got[c.name];
    const ok = !!w && w.after === g.after && w.before === g.before && w.stages === g.stages && w.control === g.control;
    check(ok, `golden: ${c.name}${w ? '' : ' (not recorded)'}`);
  }
}
if (fails.length) { console.log(`\n${fails.length} camcorder check(s) FAILED.`); process.exit(1); }
console.log(`\nCamcorder: all checks pass (${CASES.length} golden outputs bit-identical).`);
