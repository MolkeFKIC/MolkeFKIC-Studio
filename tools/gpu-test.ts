// Runs in the browser (driven by tools/gpu-test.mjs): stages H to L on the graphics card against the CPU engine,
// for several pictures and settings. Pass = every decoded R'G'B' value within 1e-3 of the CPU's (a quarter of an
// 8-bit step) and the same ACC gain (looks with a digital quantiser: see `quant` below).
import { SpecTable, Spec } from '../src/chain/spec';
import { defaults, ChainSettings } from '../src/chain/settings';
import { colourBars, testCard } from '../src/chain/signals';
import { encode, transmit, reception, decode } from '../src/chain/pal';
import { compositeTape, vhs, FORMATS } from '../src/chain/tape';
import { GpuPal } from '../src/chain/gpu';
import { Planes } from '../src/chain/planes';
import { render } from '../src/chain/engine';
import { fullChain } from '../src/chain/gpufront';
import { sampleLooks } from '../src/chain/presets';
import { LinearImage } from '../src/chain/exr';
import { rng, seekRng } from '../src/chain/dsp';

/** A small HDR scene (the bench's pattern, with a highlight past the comet threshold), a moment apart for field 2. */
function scene(t: number, w = 960, h = 540): LinearImage {
  const n = w * h, img: LinearImage = { width: w, height: h, r: new Float32Array(n), g: new Float32Array(n), b: new Float32Array(n), source: `scene_${t}`, hdr: true };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, v = 0.5 + 0.5 * Math.cos(0.0012 * ((x - w / 2) ** 2 + (y - h / 2) ** 2) + t);
    img.r[i] = 0.05 + 0.7 * v * (x / w); img.g[i] = 0.05 + 0.6 * v; img.b[i] = 0.05 + 0.5 * (1 - v) * (y / h);
    if ((x - 150 - 20 * t) ** 2 + (y - 400) ** 2 < 225) { img.r[i] = 16; img.g[i] = 12; img.b[i] = 6; }
  }
  return img;
}

// quant: the case has a digital quantiser (stage G's 8-bit 4:2:2, 1-inch C's TBC, D-1, D-2): a value a hair from a code
// boundary can round to the next code on one engine and not the other, so there the rule is: at most 0.5 % of values
// more than 1e-3 apart, none more than two 8-bit codes apart (2 x 1.79 / 255), and a mean difference under 1e-4
type Case = { name: string; pic: Planes; path: 'studio' | 'home'; frame: number; tweak?: (s: ChainSettings) => void; quant?: boolean };

async function main() {
  const spec = new SpecTable(await (await fetch('spec.json')).json() as Spec);
  const gpu = await GpuPal.create();
  if (!gpu) return { ok: false, error: 'no WebGPU adapter' };
  const card = testCard();
  const cases: Case[] = [
    { name: 'bars 100, studio', pic: colourBars(100), path: 'studio', frame: 0 },
    { name: 'bars 75, home, clean', pic: colourBars(75), path: 'home', frame: 1, tweak: (s) => { s.K.snrDb = 100; } },
    { name: 'test card, home (snow)', pic: card, path: 'home', frame: 2 },
    { name: 'test card, home, echo + PAL-S + phase', pic: card, path: 'home', frame: 5, tweak: (s) => { s.K.echo = true; s.L.decoder = 'PAL-S'; s.L.phaseDeg = 10; } },
    { name: 'test card, studio, legaliser', pic: card, path: 'studio', frame: 7, tweak: (s) => { s.H.legaliser = true; } },
    // 4 Dec 2026: composite studio tape, the deflector and home VHS on the card
    { name: 'test card, studio, 1-inch C x3', pic: card, path: 'studio', frame: 3, tweak: (s) => { s.on.I = true; s.I.format = 'c1'; s.I.generations = 3; }, quant: true },
    { name: 'bars 75, studio, D-2', pic: colourBars(75), path: 'studio', frame: 4, tweak: (s) => { s.on.I = true; s.I.format = 'd2'; }, quant: true },
    { name: 'test card, home, 3/4-inch SP x2', pic: card, path: 'home', frame: 6, tweak: (s) => { s.on.I = true; s.I.format = 'umaticSP'; s.I.generations = 2; } },
    { name: 'test card, home, deflector + outage + impulses', pic: card, path: 'home', frame: 9, tweak: (s) => { s.K.deflector = true; s.K.outages = 1500; s.K.impulses = 6; } },
    { name: 'test card, home, VHS SP', pic: card, path: 'home', frame: 10, tweak: (s) => { s.on.N = true; s.N.speed = 'SP'; } },
    { name: 'bars 75, home, VHS LP, tracking, dropouts', pic: colourBars(75), path: 'home', frame: 11, tweak: (s) => { s.on.N = true; s.N.speed = 'LP'; s.N.tracking = 0.6; s.N.dropouts = 6000; } },
  ];
  const results: { name: string; worst: number; p999: number; share: number; mean: number; quant: boolean; accCpu: number; accGpu: number; pass: boolean; cpuMs: number; gpuMs: number; gpuMs2: number }[] = [];
  for (const c of cases) {
    const set = defaults(spec, c.path);
    c.tweak?.(set);
    const t0 = performance.now();
    const comp = encode(c.pic, spec, set, c.frame);
    const tape = set.on.I ? FORMATS[set.I.format] : null;
    if (tape && tape.kind !== 'component' && tape.kind !== 'digital-component') compositeTape(comp, spec, set);
    if (c.path === 'home') { if (set.on.J) transmit(comp, spec, set); if (set.on.K) reception(comp, spec, set); if (set.on.N) vhs(comp, spec, set); }
    const N = c.path === 'home' && set.on.N;
    const cpu = decode(comp, spec, set);
    const t1 = performance.now();
    const g = await gpu.decodeChain(c.pic, spec, set, c.frame, { J: c.path === 'home' && set.on.J, K: c.path === 'home' && set.on.K, N });
    const t2 = performance.now();
    await gpu.decodeChain(c.pic, spec, set, c.frame, { J: c.path === 'home' && set.on.J, K: c.path === 'home' && set.on.K, N });
    const t3 = performance.now();
    let worst = 0; const diffs: number[] = [];
    for (const k of ['r', 'g', 'b'] as const) for (let i = 0; i < cpu.rgb[k].length; i++) { const d = Math.abs(cpu.rgb[k][i] - g.rgb[k][i]) || (Number.isNaN(g.rgb[k][i]) ? 1 : 0); diffs.push(d); worst = Math.max(worst, d); }
    diffs.sort((a, b) => a - b); const p999 = diffs[Math.floor(diffs.length * 0.999)];
    const share = diffs.filter((d) => d > 1e-3).length / diffs.length, mean = diffs.reduce((a, b) => a + b, 0) / diffs.length;
    const accDiff = Math.abs(cpu.info.accGain - g.info.accGain);
    results.push({ name: c.name, worst, p999, quant: !!c.quant, accCpu: cpu.info.accGain, accGpu: g.info.accGain, pass: (c.quant ? share <= 0.005 && mean < 1e-4 && worst < 2 * 1.79 / 255 : worst < 1e-3) && accDiff < 1e-4, share, mean, cpuMs: Math.round(t1 - t0), gpuMs: Math.round(t2 - t1), gpuMs2: Math.round(t3 - t2) });
  }
  // the whole chain on the card (gpufront.ts) against render() on the processor: before, after and signal pictures.
  // Stage G quantises to 8 bits, so the quantiser rule applies to every case with G on.
  const img = scene(0), img2 = scene(1);
  const looks: { name: string; set: ChainSettings; src: 'scene' | 'card' }[] = [
    { name: 'whole chain: studio master', set: defaults(spec, 'studio'), src: 'scene' },
    { name: 'whole chain: home TV', set: defaults(spec, 'home'), src: 'scene' },
    ...sampleLooks(spec).map((p) => ({ name: `whole chain: ${p.name}`, set: p.settings, src: 'scene' as const })),
    { name: 'whole chain: CCD +9 dB, lens 1, centre fault, moved', set: (() => { const x = defaults(spec, 'home'); x.C.pickup = 'ccd'; x.C.gainDb = 9; x.B.amount = 1; x.B.centreFault = true; x.place = { zoom: 1.3, x: 0.1, y: -0.05 }; return x; })(), src: 'scene' },
    { name: 'whole chain: letterbox, camera and tube off, M off', set: (() => { const x = defaults(spec, 'studio'); x.framing = 'letterbox'; x.on.C = false; x.on.D = false; x.on.M = false; return x; })(), src: 'scene' },
    { name: 'whole chain: test card signal, D-1 tape', set: (() => { const x = defaults(spec, 'home'); x.on.I = true; x.I.format = 'd1'; return x; })(), src: 'card' },
  ];
  for (const L of looks) {
    const set = L.set, home = set.path === 'home';
    const pal = set.on.H ? { J: home && set.on.J, K: home && set.on.K, N: home && set.on.N } : null;
    const t0 = performance.now();
    const cpu = await render(L.src === 'card' ? { kind: 'signal', name: 'test card', rgb: card } : { kind: 'linear', img, img2 }, structuredClone(set), spec, () => {}, { frame: 3 });
    const t1 = performance.now();
    const gres = await fullChain(gpu, L.src === 'card' ? { kind: 'signal', rgb: card } : { kind: 'linear', img, img2 }, structuredClone(set), spec, 3, pal, () => {});
    const t2 = performance.now();
    let worst = 0; const diffs: number[] = [];
    let where = '';
    for (const [name, a, b] of [['before', cpu.before, gres.before], ['after', cpu.after, gres.after], ['signal', cpu.signal, gres.signal]] as const)
      for (const k of ['r', 'g', 'b'] as const) for (let i = 0; i < a[k].length; i++) {
        const d = Math.abs(a[k][i] - b[k][i]) || (Number.isNaN(b[k][i]) !== Number.isNaN(a[k][i]) ? 1 : 0);
        diffs.push(d); if (d > worst) { worst = d; where = `${name}.${k}[${i}]`; }
      }
    diffs.sort((a, b) => a - b); const p999 = diffs[Math.floor(diffs.length * 0.999)];
    const share = diffs.filter((d) => d > 1e-3).length / diffs.length, mean = diffs.reduce((a, b) => a + b, 0) / diffs.length;
    const accDiff = cpu.log.decoder && gres.info ? Math.abs(cpu.log.decoder.accGain - gres.info.accGain) : 0;
    results.push({ name: `${L.name} (worst at ${where})`, worst, p999, quant: true, accCpu: cpu.log.decoder?.accGain ?? 0, accGpu: gres.info?.accGain ?? 0,
      pass: share <= 0.005 && mean < 1e-4 && worst < 2 * 1.79 / 255 && accDiff < 1e-4, share, mean, cpuMs: Math.round(t1 - t0), gpuMs: Math.round(t2 - t1), gpuMs2: 0 });
  }
  // through render() with the card on: a still, and an edit's one clip cut in (the EDIT tab); same Run Log lines
  for (const [name, src] of [
    ['render() on the card: picture, home TV', { kind: 'linear', img, img2 }],
    ['render() on the card: an edit, one clip cut in', { kind: 'mix', name: 'edit', layers: [{ src: { kind: 'linear', img, img2 }, weight: 1, name: 'clip 1', frame: 7, pic: { exposureEV: 0.5 } }], keys: [] }],
  ] as [string, Parameters<typeof render>[0]][]) {
    const set = defaults(spec, 'home');
    const a = await render(src, structuredClone(set), spec, () => {}, { frame: 3 });
    const b = await render(src, structuredClone(set), spec, () => {}, { frame: 3, gpu });
    let worst = 0; const diffs: number[] = [];
    for (const [x, y] of [[a.before, b.before], [a.after, b.after], [a.signal, b.signal]] as const)
      for (const k of ['r', 'g', 'b'] as const) for (let i = 0; i < x[k].length; i++) { const d = Math.abs(x[k][i] - y[k][i]); diffs.push(d); worst = Math.max(worst, d); }
    const share = diffs.filter((d) => d > 1e-3).length / diffs.length, mean = diffs.reduce((p, q) => p + q, 0) / diffs.length;
    const sameLog = JSON.stringify(a.log.stages) === JSON.stringify(b.log.stages);
    const onCard = b.log.ran.startsWith('graphics card for the whole chain');
    if (!sameLog) console.log('Run Log differs:', JSON.stringify(a.log.stages), JSON.stringify(b.log.stages));
    results.push({ name: `${name} (Run Log lines ${sameLog ? 'the same' : 'DIFFER'}; ran: ${b.log.ran})`, worst, p999: 0, share, mean, quant: true,
      accCpu: a.log.decoder?.accGain ?? 0, accGpu: b.log.decoder?.accGain ?? 0,
      pass: sameLog && onCard && share <= 0.005 && mean < 1e-4 && worst < 2 * 1.79 / 255, cpuMs: 0, gpuMs: 0, gpuMs2: 0 });
  }
  // the random numbers themselves: runs made on the card (seekRng) against rng(), number for number, including runs
  // that start half way through a Box-Muller pair, odd lengths, and lines of zeros
  {
    const seed = 123457, a = rng(seed), b = seekRng(seed), want: number[] = [], lines: (Float32Array | null | ReturnType<typeof b.block>)[] = [];
    const m = 1001;
    for (let row = 0; row < 40; row++) {
      if (row % 7 === 3) { lines.push(null); for (let i = 0; i < m; i++) want.push(0); continue; }
      lines.push(b.block(m)); for (let i = 0; i < m; i++) want.push(Math.fround(a.gauss()));
      if (row % 5 === 1) { a.gauss(); b.gauss(); a.u(); b.u(); }   // single draws between runs
    }
    const temp: GPUBuffer[] = [];
    gpu.flag(true);
    const out = gpu.noise(lines as never, m, temp);
    const enc = gpu.submit(), st = gpu.dev.createBuffer({ size: want.length * 4, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
    enc.copyBufferToBuffer(out, 0, st, 0, want.length * 4); gpu.dev.queue.submit([enc.finish()]);
    await st.mapAsync(GPUMapMode.READ); const got = new Float32Array(st.getMappedRange().slice(0)); st.unmap(); st.destroy(); gpu.give(temp);
    let worst = 0; for (let i = 0; i < want.length; i++) worst = Math.max(worst, Math.abs(got[i] - want[i]));
    results.push({ name: 'random numbers made on the card = rng() (gaussian units)', worst, p999: 0, share: 0, mean: 0, quant: false, accCpu: 0, accGpu: 0, pass: worst < 1e-3, cpuMs: 0, gpuMs: 0, gpuMs2: 0 });
  }
  // the redo path (a thrown-away number): the frame made with the processor's own numbers matches as well
  {
    const set = defaults(spec, 'home'); set.on.N = true; set.N.speed = 'LP'; set.N.tracking = 0.6;
    const pal = { J: true, K: true, N: true };
    const x = await fullChain(gpu, { kind: 'linear', img, img2 }, structuredClone(set), spec, 3, pal, () => {});
    gpu.exact = true;
    const y = await fullChain(gpu, { kind: 'linear', img, img2 }, structuredClone(set), spec, 3, pal, () => {}).finally(() => { gpu.exact = false; });
    let worst = 0; const diffs: number[] = [];
    for (const k of ['r', 'g', 'b'] as const) for (let i = 0; i < x.after[k].length; i++) { const d = Math.abs(x.after[k][i] - y.after[k][i]); diffs.push(d); worst = Math.max(worst, d); }
    const share = diffs.filter((d) => d > 1e-3).length / diffs.length, mean = diffs.reduce((p, q) => p + q, 0) / diffs.length;
    results.push({ name: 'redo with the processor\'s numbers = card numbers (home, VHS LP)', worst, p999: 0, share, mean, quant: true, accCpu: 0, accGpu: 0,
      pass: share <= 0.005 && mean < 1e-4 && worst < 2 * 1.79 / 255, cpuMs: 0, gpuMs: 0, gpuMs2: 0 });
  }
  return { ok: results.every((r) => r.pass), adapter: gpu.name, results };
}
main().then((r) => { (window as unknown as { result: unknown }).result = r; }, (e) => { (window as unknown as { result: unknown }).result = { ok: false, error: String(e && e.stack || e) }; });
