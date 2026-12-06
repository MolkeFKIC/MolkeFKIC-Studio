// TV Chain golden outputs: MolkeFKIC's rule (2 Dec 2026) is that interface and speed work may NEVER change what the
// emulation produces. This is the proof.
//
// Every case below (test signals, two Pub captures, a synthetic HDR scene, every sample look, every tape format,
// telecine, decoder and display option, several frames of PAL's 8-field sequence, the tube camera's memory, a LUT
// patch chunk) is run through the CPU engine, and every output (the before picture, the after picture, the decoded
// signal, the 8-bit and 16-bit export pixels and the Run Log's measured values) is fingerprinted with SHA-256 of
// its exact bytes. `docs/tv-chain/golden.json` holds the fingerprints recorded from the reference engine. On the
// processor (the reference path) every output must be bit-identical: there is no tolerance. The graphics card has its
// own check against the processor (`npm run test:gpu`).
//
//   npm run test:golden                    fails if any output differs by even one bit
//   npm run test:golden -- --cache         the same cases through the worker's stage cache, in an order that reuses
//                                          it (proves a cached render is bit-identical to a fresh one)
//   npm run test:golden -- --dump dir/     also write every output as raw float32 (for --compare)
//   npm run test:golden -- --compare dir/  report the largest difference from a dump, case by case
//   npm run test:golden -- --record --reason "..."   record new fingerprints. ONLY for a deliberate, owner-approved
//                                          change to the research or maths (a spec value, a new stage), never to make
//                                          interface or speed work pass. The reason is kept in the file's history.
//   --only "text"                          run just the cases whose name contains the text
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { cpus } from 'node:os';
import { fileURLToPath } from 'node:url';
import { SpecTable, Spec } from '../src/chain/spec';
import { render, Source } from '../src/chain/engine';
import { StageCache } from '../src/chain/cache';
import { defaults, ChainSettings, TapeFormat, Machine, Stock } from '../src/chain/settings';
import { sampleLooks } from '../src/chain/presets';
import { colourBars, testCard } from '../src/chain/signals';
import { readExr, LinearImage } from '../src/chain/exr';
import { toRgb8, toRgb16 } from '../src/chain/display';
import { TubeMemory } from '../src/chain/temporal';
import { lutSettings, lutChunk } from '../src/chain/lut';
import { Planes } from '../src/chain/planes';
import { unityModel, readLookFile } from '../src/chain/unitymodel';
import { toFrame } from '../src/chain/camera';
import { sceneView } from '../src/chain/display';

const MANIFEST = 'docs/tv-chain/golden.json';
const spec = new SpecTable(JSON.parse(readFileSync('docs/tv-chain-spec.json', 'utf8')) as Spec);

// ---------- pictures ----------
const pictures = async () => {
  const pub0 = await readExr(readFileSync('tools/golden/pub_0.exr').buffer as ArrayBuffer, 'pub_0.exr');
  const pub1 = await readExr(readFileSync('tools/golden/pub_1.exr').buffer as ArrayBuffer, 'pub_1.exr');
  return { pub0, pub1, scene: synthetic(0), scene2: synthetic(1) };
};

/** A 1920 x 1080 HDR test scene, made from formulas so it is the same everywhere: a grey ramp, colour patches,
 *  highlights up to 16 x white (knee, clip, blooming, comet tails), a zone plate (resolution, dot crawl, aliasing),
 *  thin lines and hard edges (ringing, detail), deep shadows (noise floor). `t` moves the bright patch (motion). */
function synthetic(t: number): LinearImage {
  const w = 1920, h = 1080, n = w * h;
  const img: LinearImage = { width: w, height: h, r: new Float32Array(n), g: new Float32Array(n), b: new Float32Array(n), source: `synthetic_${t}`, hdr: true };
  const patches = [[0.9, 0.9, 0.9], [0.8, 0.8, 0.1], [0.1, 0.8, 0.8], [0.1, 0.8, 0.1], [0.8, 0.1, 0.8], [0.8, 0.1, 0.1], [0.1, 0.1, 0.8], [0.02, 0.02, 0.02],
    [0.45, 0.25, 0.15], [0.2, 0.35, 0.15], [0.05, 0.3, 0.6], [0.18, 0.18, 0.18]];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    let r: number, g: number, b: number;
    if (y < 180) { const v = Math.pow(x / (w - 1), 2.2) * 1.2; r = g = b = v; }
    else if (y < 450) { const p = patches[Math.min(11, Math.floor(x / 160))]; [r, g, b] = p; }
    else if (y < 760) {
      if (x < 960) { const cx = x - 480, cy = y - 605, v = 0.5 + 0.5 * Math.cos(0.00045 * (cx * cx + cy * cy)); r = g = b = 0.05 + 0.6 * v; }
      else { const v = (Math.floor(x / 2) + Math.floor(y / 2)) % 2 ? 0.75 : 0.03; r = v; g = (x % 7 < 2) ? 0.9 : 0.1; b = (y % 9 < 3) ? 0.6 : 0.05; }
    } else {
      const sh = 0.002 * (1 + ((x * 31 + y * 17) % 13)); r = sh; g = sh * 0.9; b = sh * 1.1;
      if (x > 1100) { const k = Math.pow(2, (x - 1100) / 820 * 4); r = g = b = 0.25 * k; }
    }
    const bx = 300 + 40 * t, by = 900;
    if ((x - bx) ** 2 + (y - by) ** 2 < 900) { r = 16; g = 12; b = 6; }
    img.r[i] = r; img.g[i] = g; img.b[i] = b;
  }
  return img;
}

/** The first golden set's wide scene (2 Dec): grey ramp, colour patches, skin, fine lines, a highlight above white. */
function wideScene(w: number, h: number, shift = 0): LinearImage {
  const n = w * h, r = new Float32Array(n), g = new Float32Array(n), b = new Float32Array(n);
  const patches = [[0.4, 0.05, 0.05], [0.05, 0.35, 0.06], [0.04, 0.06, 0.4], [0.45, 0.4, 0.05], [0.05, 0.35, 0.4], [0.4, 0.06, 0.35],
    [0.42, 0.27, 0.2], [0.18, 0.18, 0.18], [0.9, 0.9, 0.9], [0.02, 0.02, 0.02]];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, u = x / w, v = y / h;
    let c: number[];
    if (v < 0.25) c = [u * 1.2, u * 1.2, u * 1.2];
    else if (v < 0.55) c = patches[Math.min(9, Math.floor(u * 10))];
    else if (v < 0.75) { const s = ((x + shift) >> 1) & 1 ? 0.7 : 0.03; const f = ((x + shift) >> (1 + Math.floor(u * 4))) & 1 ? 0.6 : 0.05; c = u < 0.5 ? [s, s, s] : [f, f * 0.8, f * 0.6]; }
    else { const dx = u - 0.7, dy = v - 0.87; c = dx * dx + dy * dy < 0.004 ? [6, 5.5, 4.5] : [0.12 + 0.1 * v, 0.1, 0.08 + 0.1 * u]; }
    r[i] = c[0]; g[i] = c[1]; b[i] = c[2];
  }
  return { width: w, height: h, r, g, b, source: 'golden scene', hdr: true };
}

// ---------- cases ----------
type Pics = Awaited<ReturnType<typeof pictures>>;
interface Case { name: string; src: (p: Pics) => Source; set: () => ChainSettings; frame?: number; tube?: boolean; unity?: string }
const home = () => defaults(spec, 'home'), studio = () => defaults(spec, 'studio');
const tweak = (base: () => ChainSettings, f: (s: ChainSettings) => void) => () => { const s = base(); f(s); return s; };
const pub = (p: Pics): Source => ({ kind: 'linear', img: p.pub0, img2: p.pub1 });
const scene = (p: Pics): Source => ({ kind: 'linear', img: p.scene, img2: p.scene2 });
const still = (p: Pics): Source => ({ kind: 'linear', img: p.pub0 });
const sig = (name: 'bars75' | 'bars100' | 'testcard') => (): Source => ({ kind: 'signal', name, rgb: name === 'testcard' ? testCard() : colourBars(name === 'bars75' ? 75 : 100) });

export function cases(): Case[] {
  const wide = (): Source => ({ kind: 'linear', img: wideScene(1280, 720) });
  const list: Case[] = [
    // the first golden set (2 Dec)
    { name: 'studio default, 16:9 centre cut', src: wide, set: studio },
    { name: 'home TV default, 16:9 centre cut', src: wide, set: home },
    { name: 'home TV, letterbox, interlaced pair, frame 3', frame: 3, src: () => ({ kind: 'linear', img: wideScene(1280, 720), img2: wideScene(1280, 720, 3) }), set: tweak(home, (s) => { s.framing = 'letterbox'; }) },
    { name: 'studio, squeeze, 1987 tube camera, exposure +0.5', src: () => ({ kind: 'linear', img: wideScene(1024, 768) }), set: tweak(studio, (s) => { s.framing = 'squeeze'; s.year = 1987; s.C.pickup = 'tube'; s.exposureEV = 0.5; }) },
    { name: 'studio, 16mm film and telecine', src: wide, set: tweak(studio, (s) => { s.origin = 'film'; s.year = 1990; }) },
    { name: 'home TV, deflector and VHS LP', frame: 1, src: wide, set: tweak(home, (s) => { s.K.deflector = true; s.on.N = true; s.N.speed = 'LP'; }) },
    { name: 'home TV, U-matic 3 generations, echo', src: wide, set: tweak(home, (s) => { s.I.format = 'umatic'; s.I.generations = 3; s.K.echo = true; s.year = 1985; }) },
    { name: 'Unity model, example-profile-8 on the wide scene', src: wide, set: home, unity: 'example-profile-8.look.json' },
    { name: 'Unity model, example-profile-8 on the Pub', src: still, set: home, unity: 'example-profile-8.look.json' },
    // signals, captures, sample looks
    { name: 'test card, studio', src: sig('testcard'), set: studio },
    { name: 'test card, home', src: sig('testcard'), set: home },
    { name: 'bars 75, studio', src: sig('bars75'), set: studio },
    { name: 'bars 100, home', src: sig('bars100'), set: home },
    { name: 'pub, studio', src: pub, set: studio },
    { name: 'pub, home', src: pub, set: home },
    { name: 'pub still (one moment), home', src: still, set: home },
    { name: 'scene, studio', src: scene, set: studio },
    { name: 'scene, home', src: scene, set: home },
  ];
  for (const s of sampleLooks(spec)) list.push({ name: `pub, ${s.name}`, src: pub, set: () => structuredClone(s.settings) });
  for (const s of sampleLooks(spec)) list.push({ name: `scene, ${s.name}`, src: scene, set: () => structuredClone(s.settings) });
  // PAL's 8-field sequence and the frame-seeded noise
  for (const f of [1, 2, 3, 5]) list.push({ name: `pub, home, frame ${f}`, src: pub, set: home, frame: f });
  list.push({ name: 'scene, sample d, frame 7', src: scene, set: () => structuredClone(sampleLooks(spec)[3].settings), frame: 7 });
  list.push({ name: 'scene, sample e, frame 6', src: scene, set: () => structuredClone(sampleLooks(spec)[4].settings), frame: 6 });
  // every studio tape format
  const tapes: TapeFormat[] = ['c1', 'umatic', 'umaticSP', 'betacam', 'betacamSP', 'mii', 'd1', 'd2', 'd3', 'd5', 'digibeta'];
  for (const t of tapes) list.push({ name: `scene, tape ${t} x3`, src: scene, set: tweak(home, (s) => { s.I.format = t; s.I.generations = 3; }) });
  list.push({ name: 'scene, tape off', src: scene, set: tweak(home, (s) => { s.on.I = false; }) });
  list.push({ name: 'scene, tape no noise', src: scene, set: tweak(home, (s) => { s.I.noise = false; s.I.format = 'betacamSP'; }) });
  // every telecine and some stocks
  const machines: Machine[] = ['fs1975', 'fs1987', 'fs1989', 'fs1993', 'ccd1979', 'ccd1989', 'ccd1993'];
  for (const m of machines) list.push({ name: `scene, film on ${m}`, src: scene, set: tweak(home, (s) => { s.origin = 'film'; s.F.machine = m; }), frame: 3 });
  const stocks: Stock[] = ['7291', '7294', '7292', '7297', '7245', '7296', '7293', '7298', '7287'];
  for (const k of stocks) list.push({ name: `pub, film stock ${k}`, src: pub, set: tweak(studio, (s) => { s.origin = 'film'; s.E.stock = k; }) });
  list.push({ name: 'scene, film options', src: scene, set: tweak(home, (s) => { s.origin = 'film'; s.E.filter85 = false; s.E.autoStop = false; s.E.gamma = 0.7; s.E.grain = 2; s.E.weave = 1; s.E.dirt = 20; s.F.weaveCorrection = true; s.F.grainReduction = true; s.F.lift = 3; s.F.transferLift = 2; }), frame: 4 });
  // cameras
  list.push({ name: 'scene, tube, unbiased lag, highlight', src: scene, set: tweak(home, (s) => { s.C.pickup = 'tube'; s.C.lag = 'unbiased'; s.C.highlight = 'dbc'; s.C.mtf = false; s.C.tubeReg = 0.2; }) });
  list.push({ name: 'scene, CCD interline, gain, frame integration', src: scene, set: tweak(home, (s) => { s.C.smear = 'it'; s.C.gainDb = 9; s.C.fieldIntegration = false; s.C.ccdReg = 0.2; }) });
  list.push({ name: 'scene, camera options', src: scene, set: tweak(studio, (s) => { s.D.gamma = 'bbc'; s.D.knee = false; s.D.clip = 1.05; s.D.saturation = 1.2; s.D.hDetail = 1; s.D.vDetail = 0.6; s.D.coring = 0.03; s.B.amount = 1; s.B.centreFault = true; s.A.fader = 5; s.A.keyLux = 800; s.exposureEV = 1; }) });
  list.push({ name: 'scene, stages B C D off', src: scene, set: tweak(home, (s) => { s.on.B = false; s.on.C = false; s.on.D = false; }) });
  // reception, recorder, decoder, display
  list.push({ name: 'scene, echo and low snow', src: scene, set: tweak(home, (s) => { s.K.echo = true; s.K.echoUs = 2.5; s.K.echoDb = -12; s.K.snrDb = 30; s.K.seed = 5; }) });
  list.push({ name: 'scene, deflector with an outage', src: scene, set: tweak(home, (s) => { s.K.deflector = true; s.K.outages = 1500; s.K.impulses = 40; }) });
  list.push({ name: 'scene, VHS LP, tracking, dropouts', src: scene, set: tweak(home, (s) => { s.on.N = true; s.N.speed = 'LP'; s.N.tracking = 0.6; s.N.dropouts = 60; s.N.jitterNs = 60; s.N.seed = 3; }), frame: 2 });
  list.push({ name: 'scene, VHS SP no noise', src: scene, set: tweak(home, (s) => { s.on.N = true; s.N.noise = false; }) });
  list.push({ name: 'scene, PAL-S, phase error, chroma delay, legaliser', src: scene, set: tweak(home, (s) => { s.L.decoder = 'PAL-S'; s.L.phaseDeg = 10; s.L.chromaDelayNs = 150; s.H.legaliser = true; s.L.peaking = 3; }) });
  list.push({ name: 'scene, no transmitter or reception', src: scene, set: tweak(home, (s) => { s.on.J = false; s.on.K = false; }) });
  list.push({ name: 'scene, G and H off', src: scene, set: tweak(home, (s) => { s.on.G = false; s.on.H = false; }) });
  list.push({ name: 'scene, M off', src: scene, set: tweak(home, (s) => { s.on.M = false; }) });
  list.push({ name: 'scene, studio monitor on home phosphors', src: scene, set: tweak(studio, (s) => { s.M.phosphors = 'home'; s.M.gamma = 2.6; s.M.contrast = 50; s.M.overscan = 5; }) });
  list.push({ name: 'pub, letterbox', src: pub, set: tweak(home, (s) => { s.framing = 'letterbox'; }) });
  list.push({ name: 'pub, picture moved and zoomed (place)', src: pub, set: tweak(home, (s) => { s.place = { zoom: 1.6, x: 0.12, y: -0.08 }; }) });
  list.push({ name: 'pub, squeeze, 1985', src: pub, set: tweak(home, (s) => { s.framing = 'squeeze'; s.year = 1985; s.exposureEV = -0.7; }) });
  // the tube camera's memory (lag, comet tails), run field by field the way an export does
  list.push({ name: 'scene, tube memory, 3 frames', src: scene, set: tweak(home, (s) => { s.C.pickup = 'tube'; s.C.highlight = 'dbc'; }), tube: true });
  // a LUT patch chunk (the LUT maker's settings)
  list.push({ name: 'LUT chunk 0, sample a', src: () => ({ kind: 'linear', img: lutChunk(0, 17) }), set: () => lutSettings(home()).set });
  return list;
}

// ---------- fingerprints ----------
const hash = (a: ArrayBufferView) => createHash('sha256').update(new Uint8Array(a.buffer, a.byteOffset, a.byteLength)).digest('hex').slice(0, 24);
const planesHash = (p: Planes) => `${p.w}x${p.h}:${hash(p.r)}${hash(p.g)}${hash(p.b)}`.slice(0, 40) + hash(new Float32Array([...hash(p.r), ...hash(p.g), ...hash(p.b)].map((c) => c.charCodeAt(0))));
type Fingerprint = Record<string, string>;
type Dump = (name: string, part: string, p: Planes) => void;

function logPart(log: Record<string, unknown>) {
  // the measured and recorded parts of the Run Log (not the date, the time taken or which processor ran it)
  const { stages, derived, standIns, decoder, era, pendingProposals, source } = log as Record<string, unknown>;
  return createHash('sha256').update(JSON.stringify({ stages, derived, standIns, decoder, era, pendingProposals, source })).digest('hex').slice(0, 24);
}

async function runCase(c: Case, pics: Pics, cache: StageCache | null, dump: Dump | null): Promise<Fingerprint> {
  const set = c.set();
  const fp: Fingerprint = {};
  const go = async (src: Source, frame: number, tag: string) => {
    const r = cache ? await cache.render(src, set, spec, () => {}, { frame }) : await render(src, set, spec, () => {}, { frame });
    fp[`${tag}before`] = planesHash(r.before); fp[`${tag}after`] = planesHash(r.after); fp[`${tag}signal`] = planesHash(r.signal);
    fp[`${tag}rgb8`] = hash(toRgb8(r.after).data); fp[`${tag}rgb16`] = hash(toRgb16(r.after));
    fp[`${tag}log`] = logPart(r.log as unknown as Record<string, unknown>);
    if (dump) { dump(c.name, `${tag}before`, r.before); dump(c.name, `${tag}after`, r.after); dump(c.name, `${tag}signal`, r.signal); }
  };
  const src = c.src(pics);
  if (c.unity && src.kind === 'linear') {
    // the game's look (Unity model) on the same picture, framed like the chain's before picture
    const look = readLookFile(JSON.parse(readFileSync(`docs/tv-chain/look-files/${c.unity}`, 'utf8')));
    const u = unityModel(src.img, look, null);
    const v = sceneView(toFrame(u.out, { ...set, exposureEV: 0 }), set.M.overscan);
    fp.unity = planesHash(v); fp.unityRgb16 = hash(toRgb16(v));
    return fp;
  }
  if (c.tube && src.kind === 'linear') {
    const tube = new TubeMemory(spec, set);
    const fields = [src.img, src.img2!, src.img, src.img2!, src.img, src.img2!];
    for (let f = 0; f < 3; f++) {
      const a = tube.field(fields[2 * f]), b = tube.field(fields[2 * f + 1]);
      fp[`f${f}.tubeA`] = hash(new Float32Array([...[a.r, a.g, a.b].map((x) => x.reduce((s, v) => s + v, 0))])) + hash(a.r) + hash(a.g) + hash(a.b);
      await go({ kind: 'linear', img: a, img2: b }, f, `f${f}.`);
    }
  } else await go(src, c.frame ?? 0, '');
  return fp;
}

// ---------- running ----------
const here = fileURLToPath(import.meta.url);
if (!isMainThread) {
  const { ids, useCache, dumpDir } = workerData as { ids: number[]; useCache: boolean; dumpDir: string | null };
  const pics = await pictures();
  const list = cases();
  const cache = useCache ? new StageCache(256 * 2 ** 20) : null;
  const dump: Dump | null = dumpDir ? (name, part, p) => {
    const f = `${dumpDir}/${name.replace(/[^a-z0-9]+/gi, '_')}.${part}.f32`;
    const buf = new Float32Array(p.r.length * 3); buf.set(p.r, 0); buf.set(p.g, p.r.length); buf.set(p.b, 2 * p.r.length);
    writeFileSync(f, new Uint8Array(buf.buffer));
  } : null;
  for (const i of ids) {
    const t0 = performance.now();
    const fp = await runCase(list[i], pics, cache, dump);
    parentPort!.postMessage({ i, fp, ms: performance.now() - t0 });
  }
  if (cache && workerData.sweep) {
    // a preview session: move one control at a time and back, each render through the cache, each compared with a
    // fresh render of the same settings
    const tweaks: [string, (s: ChainSettings) => void][] = [
      ['M gamma', (s) => { s.M.gamma = 2.8; }], ['M contrast', (s) => { s.M.contrast = 40; }], ['L peaking', (s) => { s.L.peaking = 2; }],
      ['L notch', (s) => { s.L.notchDb = -10; }], ['L PAL-S', (s) => { s.L.decoder = 'PAL-S'; }], ['K snow', (s) => { s.K.snrDb = 30; }],
      ['N on', (s) => { s.on.N = true; }], ['D detail', (s) => { s.D.hDetail = 1.2; }], ['exposure', (s) => { s.exposureEV = 0.5; }],
      ['back to base', () => {}], ['M overscan', (s) => { s.M.overscan = 0; }], ['back to base', () => {}],
      ['picture moved', (s) => { s.place = { zoom: 1.3, x: -0.1, y: 0.05 }; }], ['back to base', () => {}],
    ];
    let bad = 0, n = 0;
    for (const i of workerData.sweep as number[]) {
      const c = list[i];
      for (const [what, f] of tweaks) {
        const set = c.set(); f(set);
        const src = c.src(pics);
        const a = await cache.render(src, set, spec, () => {}, { frame: c.frame ?? 0 });
        const b = await render(src, set, spec, () => {}, { frame: c.frame ?? 0 });
        n++;
        const same = planesHash(a.after) === planesHash(b.after) && planesHash(a.signal) === planesHash(b.signal) && planesHash(a.before) === planesHash(b.before)
          && logPart(a.log as unknown as Record<string, unknown>) === logPart(b.log as unknown as Record<string, unknown>);
        if (!same) { bad++; console.log(`FAIL  cache sweep: ${c.name}, ${what}: cached render differs from a fresh one`); }
      }
    }
    parentPort!.postMessage({ sweepRuns: n, sweepBad: bad });
  }
  if (cache) parentPort!.postMessage({ hits: cache.hits, misses: cache.misses });
  if (workerData.edit) {
    // the EDIT tab: the same picture as one clip on an edit's timeline must come out bit for bit the same as on the
    // TV CHAIN tab (MolkeFKIC's rule: the editor adds cuts, mixes and keys around the chain, never changes it)
    const { buildMix, generatorPicture } = await import('../src/edit/mix');
    const { newProject } = await import('../src/edit/project');
    let bad = 0, n = 0;
    for (const name of ['studio default, 16:9 centre cut', 'home TV, letterbox, interlaced pair, frame 3', 'test card, home', 'pub, home']) {
      const c = list.find((x) => x.name === name)!;
      const set = c.set(), src = c.src(pics), frame = c.frame ?? 0;
      const isSignal = src.kind === 'signal';
      const med = { id: 'm', kind: isSignal ? 'generator' : 'photo', name: c.name, frames: 0, added: '', ...(isSignal ? { gen: { kind: 'testcard' } } : {}) } as const;
      const proj = { ...newProject(), media: [med as never], clips: [{ id: 'c', media: 'm', track: 'v1' as const, start: 0, in: 0, len: 25, fadeIn: 0, fadeOut: 0 }] };
      const mix = await buildMix(proj, frame, {
        picture: async (_m, tt) => (src.kind === 'signal' ? { kind: 'signal', name: src.name, rgb: generatorPicture(med as never, tt) } : src.kind === 'linear' ? { kind: 'linear', img: src.img, img2: src.img2 } : src.layers[0].src),
        key: async () => { throw new Error('no keys here'); },
      });
      const a = await render(mix, set, spec, () => {}, { frame }), b = await render(src, set, spec, () => {}, { frame });
      for (const part of ['after', 'before'] as const) {
        n++;
        const same = planesHash(a[part]) === planesHash(b[part]);
        if (!same) { bad++; console.log(`FAIL  EDIT tab, one clip: ${c.name} [${part}]: DIFFERENT from the TV CHAIN tab`); }
      }
    }
    parentPort!.postMessage({ editRuns: n, editBad: bad });
  }
} else {
  const args = process.argv.slice(2);
  const opt = (k: string) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : undefined; };
  const update = args.includes('--record'), useCache = args.includes('--cache');
  const dumpDir = opt('--dump') ?? null, compareDir = opt('--compare');
  if (dumpDir) mkdirSync(dumpDir, { recursive: true });
  const list = cases();
  const only = opt('--only');
  const ids = list.map((_, i) => i).filter((i) => !only || list[i].name.includes(only));
  const threads = Math.max(1, Math.min(Number(opt('--threads')) || cpus().length, ids.length));
  const results = new Map<number, { fp: Fingerprint; ms: number }>();
  let hits = 0, misses = 0, sweepRuns = 0, sweepBad = 0, editRuns = 0, editBad = 0;
  // the cache sweep's starting points: plain, VHS, deflector, film, a test signal
  const sweepNames = ['pub, home', 'scene, VHS LP, tracking, dropouts', 'home TV, deflector and VHS LP', 'scene, film on fs1987', 'test card, studio'];
  const sweep = useCache && !only ? sweepNames.map((n) => list.findIndex((c) => c.name === n)).filter((i) => i >= 0) : [];
  const t0 = performance.now();
  await Promise.all(Array.from({ length: threads }, (_, t) => new Promise<void>((ok, fail) => {
    // with the cache, each thread takes a run of neighbouring cases so the cache is reused (and stale entries would show)
    const mine = useCache ? ids.slice(Math.floor(t * ids.length / threads), Math.floor((t + 1) * ids.length / threads)) : ids.filter((_, k) => k % threads === t);
    const w = new Worker(here, { workerData: { ids: mine, useCache, dumpDir, sweep: sweep.filter((_, k) => k % threads === t), edit: !only && !update && t === threads - 1 } });
    w.on('message', (m: { i: number; fp: Fingerprint; ms: number; hits?: number; misses?: number; sweepRuns?: number; sweepBad?: number; editRuns?: number; editBad?: number }) => {
      if (m.sweepRuns !== undefined) { sweepRuns += m.sweepRuns; sweepBad += m.sweepBad!; }
      else if (m.editRuns !== undefined) { editRuns += m.editRuns; editBad += m.editBad!; }
      else if (m.hits !== undefined) { hits += m.hits; misses += m.misses!; } else results.set(m.i, m);
    });
    w.on('error', fail); w.on('exit', () => ok());
  })));
  const secs = (performance.now() - t0) / 1000;
  const fresh: Record<string, Fingerprint> = {};
  for (const i of ids) fresh[list[i].name] = results.get(i)!.fp;

  if (update) {
    const reason = opt('--reason');
    if (!reason) { console.log('--record needs --reason "why the output is meant to change" (it is written into the manifest).'); process.exit(1); }
    const old = existsSync(MANIFEST) ? JSON.parse(readFileSync(MANIFEST, 'utf8')) : { history: [] };
    const cases = only ? { ...old.cases, ...fresh } : fresh;
    const history = [...(old.history ?? []), { date: new Date().toISOString(), reason, cases: Object.keys(fresh).length }];
    writeFileSync(MANIFEST, JSON.stringify({ about: 'TV Chain golden fingerprints (tools/golden.ts). Change only for a deliberate research change.', specVersion: spec.spec.version, history, cases }, null, 1) + '\n');
    console.log(`Recorded ${Object.keys(fresh).length} cases in ${MANIFEST} (${secs.toFixed(1)} s).`);
    process.exit(0);
  }

  const golden = JSON.parse(readFileSync(MANIFEST, 'utf8')) as { cases: Record<string, Fingerprint> };
  let fails = 0, parts = 0;
  console.log(`TV Chain golden check${useCache ? ' (through the stage cache)' : ''}: ${ids.length} cases, ${threads} threads\n`);
  for (const i of ids) {
    const name = list[i].name, want = golden.cases[name], got = fresh[name];
    if (!want) { fails++; console.log(`FAIL  ${name}: not in the manifest (new case: record it with --record, see the top of tools/golden.ts)`); continue; }
    const bad = Object.keys({ ...want, ...got }).filter((k) => want[k] !== got[k]);
    parts += Object.keys(want).length;
    if (bad.length) fails++;
    console.log(`${bad.length ? 'FAIL' : 'PASS'}  ${name}${bad.length ? `: changed ${bad.join(', ')}` : ''} (${(results.get(i)!.ms / 1000).toFixed(1)} s)`);
  }
  if (compareDir) {
    // numbers for a failure: the largest difference from an earlier dump
    for (const i of ids) for (const part of ['before', 'after', 'signal', 'f0.after', 'f2.after']) {
      const f = `${list[i].name.replace(/[^a-z0-9]+/gi, '_')}.${part}.f32`;
      if (!dumpDir || !existsSync(`${compareDir}/${f}`) || !existsSync(`${dumpDir}/${f}`)) continue;
      const a = new Float32Array(readFileSync(`${compareDir}/${f}`).buffer.slice(0)), b = new Float32Array(readFileSync(`${dumpDir}/${f}`).buffer.slice(0));
      let worst = 0; for (let k = 0; k < a.length; k++) worst = Math.max(worst, Math.abs(a[k] - b[k]));
      if (worst) console.log(`      ${list[i].name} ${part}: largest difference ${worst.toExponential(3)}`);
    }
  }
  if (editRuns) {
    console.log(`${editBad ? 'FAIL' : 'PASS'}  EDIT tab: ${editRuns - editBad} of ${editRuns} one-clip edit pictures bit-identical to the TV CHAIN tab`);
    if (editBad) fails++;
  }
  if (useCache) {
    console.log(`\nStage cache: ${hits} stage results reused, ${misses} computed.`);
    if (sweep.length) console.log(`${sweepBad ? 'FAIL' : 'PASS'}  cache sweep: ${sweepRuns - sweepBad} of ${sweepRuns} control changes rendered through the cache are bit-identical to fresh renders`);
    if (sweepBad) fails++;
  }
  console.log(`\n${fails ? 'FAILED' : 'PASSED'}: ${ids.length - fails} of ${ids.length} cases identical to the reference (${parts} outputs, bit for bit) in ${secs.toFixed(1)} s`);
  process.exit(fails ? 1 : 0);
}
