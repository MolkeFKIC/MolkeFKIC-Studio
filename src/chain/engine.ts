// TV Chain: runs a picture through the stages in order and writes the Run Log.
// Studio master: A-C camera (or E-F film) -> D -> G studio digital -> I component tape -> H PAL encode
//                -> I composite tape -> monitor's PAL decode -> M studio monitor.
// Home TV:       ... -> H -> I composite tape -> J transmitter -> K reception (or a deflector) -> N home recorder
//                -> L the set's PAL decoder -> M home picture tube.
import { SpecTable, Spec } from './spec';
import { LinearImage } from './exr';
import { Planes, clonePlanes } from './planes';
import { ChainSettings, SOURCE } from './settings';
import { toFrame, rec709ToEbu, applyMatrix, camera } from './camera';
import { studioDigital } from './digital';
import { encode, transmit, reception, decode, DecodeInfo, Composite, pictureGrade, snrSum, lineOf } from './pal';
import { FORMATS, componentTape, compositeTape, vhs } from './tape';
import { crt, signalView, sceneView, brightnessFor } from './display';
import type { GpuPal } from './gpu';
import { fullChain, type CardSource } from './gpufront';
import type { StageCache } from './cache';
import { KeyPlanes, keyIn } from './extras/caption';
import { TeletextJob, teletextOver } from './extras/teletext';
import { PalplusJob, addHelper } from './extras/palplus';
import { SoundJob, addSoundCarrier } from './extras/soundcarrier';
import { xspec } from './extras/xspec';
import { lighting, applyGains, lens, pickupSpatial, pickupNoise, filmTelecine, stockEI, grainSigma, tubeMtf, cometThreshold } from './front';
import { enforceEra, STOCKS, MACHINES } from './era';
import { planes } from './planes';
import { W601, H601 } from './pal';
import { dveCompose, dveKey, needsCompose, type DveUse, type DveTransition, type LayerOn } from '../edit/dvemix';

/** A picture to run. For moving pictures `img2` is the picture 20 ms later: field 1 (the even rows, lines 23-310)
 *  comes from `img`, field 2 (the odd rows, lines 336-623) from `img2`, as a real interlaced camera saw them. */
export type Source =
  | { kind: 'linear'; img: LinearImage; img2?: LinearImage; meta?: Record<string, unknown> }
  | { kind: 'signal'; name: string; rgb: Planes }
  | MixSource;

/** One picture source on the vision mixer: a camera (or film) picture that runs its own stages A to F, or a signal
 *  that enters after the camera (a generator, a still store). `weight` is its share of the mix (1 = cut to it).
 *  `pic` is the picture's own framing, move / zoom, exposure trim and origin (camera or film): each source had its
 *  own camera or telecine; everything else comes from the look. `frame` seeds its noise and grain (default: the
 *  programme frame), so two cameras in a dissolve don't share one noise pattern. */
/** A picture on the vision mixer. `role` and `dve`: the EDIT tab's DVE; `over`, `alpha`, `tin`, `held`: the EDIT
 *  tab's layers (keyed over what is under them, joins), both in src/edit/dvemix.ts. */
export interface MixLayer extends LayerOn { role?: 'A' | 'B'; dve?: DveUse;
  src: { kind: 'linear'; img: LinearImage; img2?: LinearImage } | { kind: 'signal'; name: string; rgb: Planes };
  weight: number;
  pic?: Partial<Pick<ChainSettings, 'framing' | 'place' | 'exposureEV' | 'origin'>>;
  frame?: number;
  name?: string;
}
/** A key on the vision mixer: a caption or graphic (fill R'G'B' and key 0-1 on the 601 grid), faded by `mix`. */
export interface MixKey { k: KeyPlanes; mix: number; name?: string; dve?: DveUse }
/** The output of a vision mixer (an edit): picture sources mixed, then keys on top, entering stage G. */
export interface MixSource { kind: 'mix'; name: string; layers: MixLayer[]; keys: MixKey[]; transition?: DveTransition; meta?: Record<string, unknown> }

export interface RenderOptions {
  /** frame number in the sequence: sets the subcarrier's place in PAL's 8-field sequence and the snow pattern */
  frame?: number;
  /** run stages H to L on this graphics card (falls back to the CPU if it fails) */
  gpu?: GpuPal | null;
  /** keep each stage's result and reuse it while the settings it reads are unchanged (the preview; never an export) */
  cache?: StageCache | null;
  /** M6 extras for this frame (captions keyed in, ...). Absent = the research chain exactly as it is. */
  x?: RenderExtras;
}
/** The M6 extras that ride along with a render (src/chain/extras/). Every one is optional and off when absent. */
export interface RenderExtras {
  key?: KeyPlanes; keyName?: string; keyMix?: number;
  teletext?: TeletextJob;
  palplus?: PalplusJob;
  sound?: SoundJob;
}

export interface RunLog {
  app: string; engine: string; date: string; specVersion: string | number; specUpdated: string;
  specEdits?: Spec['edits'];
  source: Record<string, unknown>; path: string; ran: string; stages: string[]; settings: ChainSettings;
  sources: Record<string, string>; derived: Record<string, number | number[]>; decoder?: DecodeInfo;
  standIns: string[]; pendingProposals: string[]; seconds: number;
  era: { year: number; lock: boolean; outOfEra: string[] };
}

/** before / after: linear display light (Rec. 709 primaries, 1 = peak white), 768 x 576. signal: the decoded
 *  R'G'B' on the 720 x 576 grid (what a waveform monitor would see). */
/** Field 1 (even rows) from a, field 2 (odd rows) from b. */
function weave(a: Planes, b: Planes): Planes {
  const out = clonePlanes(a);
  for (let y = 1; y < a.h; y += 2) {
    const o = y * a.w;
    out.r.set(b.r.subarray(o, o + a.w), o); out.g.set(b.g.subarray(o, o + a.w), o); out.b.set(b.b.subarray(o, o + a.w), o);
  }
  return out;
}

/** Stages A to F for one camera (or film) picture: framing, light, lens, pickup, camera processing or film and
 *  telecine. Returns the camera's signal (R'G'B' on the 601 grid) and the BEFORE picture. Moved here unchanged from
 *  render() so the vision mixer (an edit, below) can run it once per picture source. */
function cameraFront(img: LinearImage, img2: LinearImage | undefined, set: ChainSettings, s: SpecTable, frame: number,
  overscan: number, stages: string[], progress: (msg: string) => void): { sig: Planes; before: Planes } {
  let sig: Planes;
  progress('Framing the picture');
  const film = set.origin === 'film';
  // film: both fields come from one frame (25 fps, 2:2); a camera's second field is the moment 20 ms later
  const f1 = toFrame(img, set), f2 = img2 && !film ? toFrame(img2, set) : null;
  const before = sceneView(f2 ? weave(f1, f2) : f1, overscan);
  const lit = lighting(s, set), m709 = rec709ToEbu(s);
  const lines = cameraFrontLines(set, s);
  stages.push(...lines.pre);
  const front = (p: Planes) => {
    applyGains(p, lit.gain); applyMatrix(p, m709);
    if (set.on.B) lens(p, s, set);
    if (!film && set.on.C) pickupSpatial(p, s, set);
    return p;
  };
  progress('A to C: light, lens, pickup');
  const lin = f2 ? weave(front(f1), front(f2)) : front(f1);
  if (film) {
    progress('E, F: film and telecine');
    sig = filmTelecine(lin, s, set, frame);
  } else {
    if (set.on.C) pickupNoise(lin, s, set, frame);
    if (set.on.D) { progress('D: camera'); sig = camera(lin, s, set); }
    else {
      // camera off: a plain Rec. 709-style gamma so there is still a signal to send
      for (const pl of [lin.r, lin.g, lin.b]) for (let i = 0; i < pl.length; i++) pl[i] = Math.min(1.03, 1.0993 * Math.pow(Math.max(0, pl[i]), 0.45) - 0.0993);
      sig = lin;
    }
  }
  stages.push(...lines.post);
  return { sig, before };
}

/** The Run Log lines for stages A to F (shared by the processor and the graphics card): `pre` before the work,
 *  `post` after it, in the order the processor engine has always written them. */
function cameraFrontLines(set: ChainSettings, s: SpecTable): { pre: string[]; post: string[] } {
  const film = set.origin === 'film', lit = lighting(s, set), pre: string[] = [], post: string[] = [];
  pre.push(`A: key ${set.A.keyLux} lux, fader ${set.A.fader} (${Math.round(lit.lampK)} K lamps${film ? '' : `, camera balanced to ${set.A.balanceK} K`})${set.exposureEV ? `, trim ${set.exposureEV} EV` : ''}${film && !set.E.autoStop ? `, EI ${+stockEI(s, set).toFixed(0)}` : ''}`);
  if (set.on.B) pre.push(`B: lens${set.B.amount ? ` (vignetting, lateral colour, corner softness ${set.B.amount})` : ' (clean)'}${set.B.centreFault ? ', centre-softness fault' : ''}`);
  if (!film && set.on.C) pre.push(set.C.pickup === 'tube'
    ? `C: 3-tube camera (target gamma, ${set.C.mtf ? 'tube MTF, ' : ''}blooming above ${cometThreshold(s, set)} x white, registration ${set.C.tubeReg} %, ${set.C.tubeSnr} dB noise)`
    : `C: CCD camera (${set.C.fieldIntegration ? 'field integration, ' : ''}${set.C.smear.toUpperCase()} smear, registration ${set.C.ccdReg} %, ${set.C.ccdSnr} dB noise${set.C.gainDb ? ` at +${set.C.gainDb} dB gain` : ''})`);
  if (film) {
    const st = STOCKS.find((x) => x[0] === set.E.stock)!, mc = MACHINES.find((x) => x[0] === set.F.machine)!;
    post.push(`E: 16mm ${set.E.stock} ${st[1]}${set.E.filter85 ? ', 85 filter' : ''}, negative gamma ${set.E.gamma}, grain x${set.E.grain}, weave ${set.E.weave} %, dirt ${set.E.dirt}/frame`);
    post.push(`F: telecine ${mc[1]}, gamma ${set.F.gamma}, gain ${set.F.gainDb} dB, lift ${set.F.lift} %, transfer lift ${set.F.transferLift} %${set.F.weaveCorrection ? ', weave correction' : ''}${set.F.grainReduction ? ', grain reducer' : ''}`);
    post.push('D: not used (the telecine makes the signal)');
  } else post.push(set.on.D ? 'D: camera processing' : 'D: off (plain 0.45 gamma only)');
  return { pre, post };
}

/** The vision mixer: each picture source through its own front end (or straight in, for a signal), mixed by its
 *  weight in R'G'B' (as the mixer's crosspoints and faders did), then the keys laid on in order. A single source at
 *  weight 1 with no keys is exactly that source on its own (the editor test checks this bit for bit). */
function visionMixer(src: MixSource, set: ChainSettings, s: SpecTable, frame: number, overscan: number,
  stages: string[], progress: (msg: string) => void): { sig: Planes; before: Planes } {
  const live = src.layers.filter((l) => l.weight > 0);
  const run = (l: MixLayer, tag: string): { sig: Planes; before: Planes } => {
    const sub: string[] = [];
    let r: { sig: Planes; before: Planes };
    if (l.src.kind === 'linear') r = cameraFront(l.src.img, l.src.img2, { ...set, ...l.pic }, s, l.frame ?? frame, overscan, sub, (m) => progress(`${tag}${m}`));
    else { r = { sig: clonePlanes(l.src.rgb), before: signalView(l.src.rgb, overscan) }; sub.push(`signal generator: ${l.src.name} (enters after the camera)`); }
    stages.push(...sub.map((x) => `${tag}${x}`));
    return r;
  };
  let sig: Planes, before: Planes;
  if (src.transition || needsCompose(live)) {
    // the DVE in the mixer's effects bank, or layers keyed over each other (only when a clip has one: otherwise the
    // sums below, unchanged)
    const sigs = live.map((l, k) => ({ sig: run(l, `${l.name ?? `source ${k + 1}`}: `).sig, weight: l.weight, role: l.role ?? 'A', dve: l.dve, name: l.name,
      over: l.over, alpha: l.alpha, tin: l.tin, held: l.held }));
    sig = dveCompose(sigs, src.transition);
    const t = src.transition;
    stages.push(t ? `vision mixer: DVE ${t.preset.name}, ${t.out ? 'B back to A' : 'A to B'}, frame ${t.frame + 1} of ${t.frames}`
      : `vision mixer: ${sigs.map((l) => `${l.name ?? l.role}${l.dve ? ` (DVE ${l.dve.preset.name}, frame ${l.dve.frame + 1} of ${l.dve.frames})` : ''} ${Math.round(l.weight * 100)} %`).join(' + ')}`);
    before = signalView(sig, overscan);
  } else if (live.length === 1 && live[0].weight === 1) {
    ({ sig, before } = run(live[0], live[0].name ? `${live[0].name}: ` : ''));
    stages.push(`vision mixer: ${live[0].name ?? 'one source'}, cut`);
  } else {
    sig = planes(W601, H601);
    live.forEach((l, k) => {
      const r = run(l, `${l.name ?? `source ${k + 1}`}: `);
      const w = l.weight;
      for (let i = 0; i < sig.r.length; i++) { sig.r[i] += w * r.sig.r[i]; sig.g[i] += w * r.sig.g[i]; sig.b[i] += w * r.sig.b[i]; }
    });
    stages.push(live.length ? `vision mixer: ${live.map((l, k) => `${l.name ?? `source ${k + 1}`} ${Math.round(l.weight * 100)} %`).join(' + ')}` : 'vision mixer: black');
    before = signalView(sig, overscan);
  }
  const keys = src.keys.filter((k) => k.mix > 0);
  for (const k of keys) {
    const a = k.mix;
    keyIn(sig, k.dve ? dveKey(k.k, k.dve) : k.k, a);   // the same keyer as the start-up builder's captions (X.caption_key)
    stages.push(`vision mixer: key ${k.name ?? 'caption'}${a < 1 ? ` at ${Math.round(a * 100)} %` : ''}${k.dve ? ` (DVE ${k.dve.preset.name}, frame ${k.dve.frame + 1} of ${k.dve.frames})` : ''}`);
  }
  if (keys.length) before = signalView(sig, overscan);
  return { sig, before };
}

export interface Result { before: Planes; after: Planes; signal: Planes; log: RunLog }

/** What stages A to G hand on: the picture up to the PAL encoder, the before picture, and their Run Log lines. */
interface Front { before: Planes; sig: Planes; stages: string[] }
interface Decoded { rgb: Planes; info: DecodeInfo; ran: string }
const cloneFront = (f: Front): Front => ({ before: clonePlanes(f.before), sig: clonePlanes(f.sig), stages: [...f.stages] });
const cloneComposite = (c: Composite): Composite => ({ p: c.p, frame: c.frame, lines: c.lines.map((l) => l.slice()) });

/** The settings stages A to G may read: everything except what belongs to later stages (so a setting added later
 *  is counted by default, never missed). */
export function frontKey(set: ChainSettings) {
  const { H: _h, K: _k, N: _n, L: _l, M, on, ...rest } = set;
  return { ...rest, on: { ...on, H: null, J: null, K: null, N: null }, overscan: on.M ? M.overscan : 0 };
}
/** The settings H to K (and N) may read: everything except the decoder (L) and the display (M). */
export function midKey(set: ChainSettings) {
  const { L: _l, M: _m, on, ...rest } = set;
  return { ...rest, on: { ...on, M: null } };
}

export const ENGINE_VERSION = 'M4 engine (TypeScript reference on the processor; H to L, composite tape, the deflector and VHS also on the graphics card, WebGPU), 4 Dec 2026';

/** Stages A to G (and a component tape, which records before the PAL encoder): the picture up to the composite
 *  encoder, plus the before picture. Reads only the settings in `frontKey`. */
function frontStages(src: Source, set: ChainSettings, s: SpecTable, frame: number, progress: (msg: string) => void, opt: RenderOptions): Front {
  const stages: string[] = [];
  let sig: Planes;
  let before: Planes;
  const overscan = set.on.M ? set.M.overscan : 0;
  if (src.kind === 'linear') {
    ({ sig, before } = cameraFront(src.img, src.img2, set, s, frame, overscan, stages, progress));
  } else if (src.kind === 'mix') {
    ({ sig, before } = visionMixer(src, set, s, frame, overscan, stages, progress));
  } else {
    sig = clonePlanes(src.rgb);
    before = signalView(src.rgb, overscan);
    stages.push(`signal generator: ${src.name} (enters after the camera)`);
  }
  // extra: a caption keyed in at the vision mixer, before the studio's 4:2:2 pass (X.caption_key)
  if (opt.x?.key) { keyIn(sig, opt.x.key, opt.x.keyMix ?? 1); stages.push(`G: caption keyed in (${opt.x.keyName ?? 'caption'}, linear key${(opt.x.keyMix ?? 1) < 1 ? ` at ${Math.round(100 * (opt.x.keyMix ?? 1))} %` : ''})`); }
  if (set.on.G) { progress('G: studio digital (Rec. 601, 4:2:2)'); studioDigital(sig, s); stages.push('G: Rec. 601 8-bit 4:2:2 pass'); }
  const tape = set.on.I ? FORMATS[set.I.format] : null;
  const tapeComponent = !!tape && (tape.kind === 'component' || tape.kind === 'digital-component');
  const tapeText = tape ? `I: studio tape, ${tape.label}, ${set.I.generations} generation${set.I.generations === 1 ? '' : 's'}` : '';
  // component formats record Y and colour difference, before the PAL encoder
  if (tapeComponent) { progress('I: studio videotape'); componentTape(sig, s, set, frame); stages.push(tapeText); }
  return { before, sig, stages };
}

/** The Run Log lines for stages H to L (shared by the processor and the graphics card). */
function palLines(set: ChainSettings): string[] {
  const out: string[] = [];
  const tape = set.on.I ? FORMATS[set.I.format] : null;
  const tapeComponent = !!tape && (tape.kind === 'component' || tape.kind === 'digital-component');
  const J = set.path === 'home' && set.on.J, K = set.path === 'home' && set.on.K, N = set.path === 'home' && set.on.N;
  out.push('H: PAL System I encode');
  if (tape && !tapeComponent) out.push(`I: studio tape, ${tape.label}, ${set.I.generations} generation${set.I.generations === 1 ? '' : 's'}`);
  if (J) out.push('J: transmitter (5.5 MHz, negative modulation)');
  if (K && !set.K.deflector) out.push(`K: reception (${set.K.snrDb} dB weighted${set.K.echo ? `, echo ${set.K.echoUs} µs ${set.K.echoDb} dB` : ''})`);
  if (K && set.K.deflector) out.push(`K: deflector, hop 1 ${set.K.hop1Snr} dB with a ${set.K.hop1EchoUs} µs ${set.K.hop1EchoDb} dB ghost, hop 2 ${set.K.hop2Snr} dB with a ${set.K.hop2EchoUs} µs ${set.K.hop2EchoDb} dB ghost, ${set.K.impulses} impulses a frame, ${set.K.outages} outages a minute`);
  if (N) out.push(`N: home video recorder, ${set.N.speed}, off air and played back (emphasis, ${set.N.overshoot} % clip, colour-under, ${set.N.jitterNs} ns jitter, head switch ${set.N.headShiftUs} µs${set.N.tracking ? `, tracking ${set.N.tracking}` : ''}, ${set.N.dropouts} dropouts a minute)`);
  out.push(`L: ${set.path === 'home' ? "TV set's" : "studio monitor's"} ${set.L.decoder} decoder`);
  return out;
}

/** What the graphics card can run whole (gpufront.ts): one picture or signal, or an edit that is one picture cut in,
 *  with no keys, DVE or extras riding along. Null = the processor's front end (and the card for H to L). */
function onCardPlan(src: Source, set: ChainSettings, s: SpecTable, frame: number, opt: RenderOptions):
  { cs: CardSource; front: { set: ChainSettings; frame: number }; pre: string[] } | null {
  if (!opt.gpu || opt.gpu.lost || opt.x) return null;
  const lines = (st: ChainSettings) => { const l = cameraFrontLines(st, s); return [...l.pre, ...l.post]; };
  if (src.kind === 'linear') return { cs: { kind: 'linear', img: src.img, img2: src.img2 }, front: { set, frame }, pre: lines(set) };
  if (src.kind === 'signal') return { cs: { kind: 'signal', rgb: src.rgb }, front: { set, frame }, pre: [`signal generator: ${src.name} (enters after the camera)`] };
  // an edit: exactly one picture cut in at full level, nothing keyed over it (visionMixer's "cut" case)
  const live = src.layers.filter((l) => l.weight > 0);
  if (src.transition || needsCompose(live) || live.length !== 1 || live[0].weight !== 1 || src.keys.some((k) => k.mix > 0)) return null;
  const l = live[0], tag = l.name ? `${l.name}: ` : '', st = { ...set, ...l.pic };
  const sub = l.src.kind === 'linear' ? lines(st) : [`signal generator: ${l.src.name} (enters after the camera)`];
  return {
    cs: l.src.kind === 'linear' ? { kind: 'linear', img: l.src.img, img2: l.src.img2 } : { kind: 'signal', rgb: l.src.rgb },
    front: { set: st, frame: l.frame ?? frame }, pre: [...sub.map((x) => `${tag}${x}`), `vision mixer: ${l.name ?? 'one source'}, cut`],
  };
}

export async function render(src: Source, set: ChainSettings, s: SpecTable, progress: (msg: string) => void = () => {}, opt: RenderOptions = {}): Promise<Result> {
  const frame = opt.frame ?? 0;
  const t0 = Date.now();
  // the graphics card runs the whole chain when it can (4 Dec 2026): one upload, one read-back
  const card = onCardPlan(src, set, s, frame, opt);
  let cardError = '';
  if (card) {
    try {
      const home = set.path === 'home';
      const pal = set.on.H ? { J: home && set.on.J, K: home && set.on.K, N: home && set.on.N } : null;
      const r = await fullChain(opt.gpu!, card.cs, set, s, frame, pal, progress, card.front);
      const tape = set.on.I ? FORMATS[set.I.format] : null;
      const stages = [...card.pre];
      if (set.on.G) stages.push('G: Rec. 601 8-bit 4:2:2 pass');
      if (tape && (tape.kind === 'component' || tape.kind === 'digital-component')) stages.push(`I: studio tape, ${tape.label}, ${set.I.generations} generation${set.I.generations === 1 ? '' : 's'}`);
      if (set.on.H) stages.push(...palLines(set));
      stages.push(mLine(set));
      return { before: r.before, after: r.after, signal: r.signal, log: makeLog(src, set, s, frame, stages, `graphics card for the whole chain (${opt.gpu!.name})`, r.info, t0) };
    } catch (e) { cardError = (e as Error).message; }
  }
  // with an M6 extra riding along (a caption keyed in, teletext) or an edit's vision mixer, every stage runs fresh: the
  // cache keys on settings and one picture only
  const cache = opt.x || src.kind === 'mix' ? null : opt.cache ?? null;
  // the stage cache (preview only): a stage is run again only when a setting it reads has changed
  const kFront = cache ? cache.key('front', src, frame, frontKey(set)) : '';
  let fr = cache?.get<Front>(kFront);
  if (fr) { progress('Stages A to G: unchanged (kept from the last render)'); fr = cloneFront(fr); }
  else { fr = frontStages(src, set, s, frame, progress, opt); cache?.put(kFront, cloneFront(fr)); }
  const { before } = fr, stages = fr.stages;
  let sig = fr.sig;
  const tape = set.on.I ? FORMATS[set.I.format] : null;
  const tapeComponent = !!tape && (tape.kind === 'component' || tape.kind === 'digital-component');
  // extra: PALplus encoder, the vertical helper in the letterbox bars (X.palplus_*), just before the PAL encoder
  if (opt.x?.palplus && set.on.H) {
    const r = addHelper(sig, s), from = xspec.v('X.palplus_years', 'from');
    stages.push(`PALplus: 432-line letterbox, vertical helper in the bars (peak ${Math.round(r.peakMv)} mV; level a stand-in)${set.year < from ? ` OUT OF ERA: PALplus began in ${from}` : ''}`);
  }
  let info: DecodeInfo | undefined;
  let ran = 'processor';
  if (set.on.H) {
    const J = set.path === 'home' && set.on.J, K = set.path === 'home' && set.on.K;
    const N = set.path === 'home' && set.on.N;
    let d: { rgb: Planes; info: DecodeInfo } | null = null;
    // the graphics card runs H to L, composite tape, the deflector and VHS included (4 Dec 2026); only the sound
    // carrier extra stays on the processor
    const sound = K && opt.x?.sound ? opt.x.sound : null;   // extra: the sound carrier (processor only)
    const cpuOnly = !!sound;
    const onCard = !cpuOnly && !!opt.gpu && !opt.gpu.lost;
    // cache keys: the composite signal before the decoder (processor path) reads every setting except L and M; the
    // decoded signal every setting except M, and which engine made it (the card agrees with the processor only to
    // float rounding, so their results are never mixed)
    const kMid = cache ? `${kFront}|mid|${JSON.stringify(midKey(set))}` : '';
    const kDec = (card: boolean) => `${kMid}|dec|${JSON.stringify(set.L)}|${card ? `card ${opt.gpu!.name}` : 'processor'}`;
    const hit = cache?.get<Decoded>(kDec(onCard));
    if (hit) { progress('H to L: unchanged (kept from the last render)'); d = { rgb: clonePlanes(hit.rgb), info: { ...hit.info } }; ran = hit.ran; }
    else {
      if (cpuOnly && opt.gpu && !opt.gpu.lost) ran = 'processor (the sound carrier extra runs on the processor only)';
      else if (onCard) {
        progress('H to L on the graphics card');
        try { d = await opt.gpu!.decodeChain(sig, s, set, frame, { J, K, N }); ran = `graphics card for H to L (${opt.gpu!.name})`; }
        catch (e) { ran = `processor (graphics card failed: ${(e as Error).message})`; }
      }
      const madeOnCard = !!d;
      if (!d) {
        let c = cache?.get<Composite>(kMid);
        if (c) { progress('H to K: unchanged (kept from the last render)'); c = cloneComposite(c); }
        else {
          progress('H: PAL encode'); c = encode(sig, s, set, frame);
          if (tape && !tapeComponent) { progress('I: studio videotape'); compositeTape(c, s, set); }
          if (J) { progress('J: transmitter'); transmit(c, s, set); }
          if (K) { progress('K: reception'); reception(c, s, set); }
          if (sound) {
            const r = addSoundCarrier(c, sound, s, (row) => lineOf(row, frame).abs);
            stages.push(`sound carrier: FM ${sound.audio === 'tone' ? '400 Hz tone' : 'silence'}${sound.nicam ? ' + NICAM' : ''}, ${sound.country} ratio, ${sound.trap} trap (beat ${r.fmMv.toFixed(1)} mV${sound.nicam ? `, NICAM ${r.nicamMv.toFixed(1)} mV rms` : ''}; trap a stand-in)`);
          }
          if (N) { progress('N: home video recorder'); vhs(c, s, set); }
          cache?.put(kMid, cloneComposite(c));
        }
        progress('L: PAL decode');
        d = decode(c, s, set);
      }
      cache?.put(kDec(madeOnCard), { rgb: clonePlanes(d.rgb), info: { ...d.info }, ran });
    }
    sig = d.rgb; info = d.info;
    stages.push(...palLines(set));
  }
  // extra: the set's teletext decoder drives the tube's R, G, B directly, after the PAL decoder (X.teletext_display_path)
  if (opt.x?.teletext) { const t = opt.x.teletext, r = teletextOver(sig, t, s, set, frame); stages.push(`teletext: page ${t.pageNo}, ${t.mode} mode (${r.why})`); }
  progress('M: picture tube');
  const signal = sig;
  const after = set.on.M ? crt(sig, s, set) : signalView(sig, 0);
  stages.push(mLine(set));
  if (cardError && ran === 'processor') ran = `processor (graphics card failed: ${cardError})`;
  return { before, after, signal, log: makeLog(src, set, s, frame, stages, ran, info, t0) };
}

const mLine = (set: ChainSettings) => set.on.M ? `M: ${set.M.phosphors === 'home' ? 'home set (Philips 1986 phosphors)' : 'studio monitor (EBU phosphors)'}` : 'M: off (signal values shown directly)';

/** The Run Log (shared by the processor and the graphics card). */
function makeLog(src: Source, set: ChainSettings, s: SpecTable, frame: number, stages: string[], ran: string, info: DecodeInfo | undefined, t0: number): RunLog {
  const tape = set.on.I ? FORMATS[set.I.format] : null;

  const standIns = Object.entries(SOURCE)
    .filter(([, id]) => { try { return s.row(id).stand_in; } catch { return false; } })
    .map(([k, id]) => `${k} (${id})`);
  const cameraSource = src.kind === 'linear' || (src.kind === 'mix' && src.layers.some((l) => l.src.kind === 'linear'));
  if (cameraSource) {
    standIns.push('lamp colour between the spec\'s 3200 / 2950 / 2750 K points: interpolated on log output');
    if (set.on.B) standIns.push('lens model (no period lens data): cos^4 vignetting, 0.15 % lateral colour and corner softness at amount 1; centre fault = Gaussian defocus');
    if (set.origin === 'film') standIns.push('film: no colour cast (light assumed to match the stock)', 'negative toe and shoulder not modelled', 'grain: same in every layer and at every density (only 7248 has data)', 'gate weave shape: random walk, 0.9 kept per frame, weave = 3 sd; across = half of up/down; weave correction = 0.3x', 'dirt specks 0.6-2 samples', 'grain reducer = half the grain', 'flying-spot afterglow / aperture correction and spot noise not modelled (no data)', 'CCD line array (1024 samples) finer than the picture: no loss modelled');
    else if (set.on.C && set.C.pickup === 'tube') standIns.push('tube blooming above the comet threshold: Gaussian 2 samples', 'tube registration: red / blue scanned bigger / smaller', 'tube vertical resolution: not in the spec, not modelled', 'tube noise spectrum: rising linearly to 5.5 MHz');
    else if (set.on.C) standIns.push('CCD smear reference: highlight 10 % of the picture high');
  }
  if (tape) {
    if (set.I.format === 'mii') standIns.push('MII: bandwidth points taken as -3 dB (the spec gives frequencies only)');
    if (tape.kind === 'colour-under') standIns.push('3/4-inch cassette: colour bandwidth 0.5 MHz, colour S/N 40 dB, recorder chroma band-pass Q 4; no emphasis or FM clip data');
    if (tape.kind === 'component') standIns.push('component tape noise: white, band-limited by the channel; colour-difference S/N on the full colour-difference range');
  }
  if (set.path === 'home' && set.on.K && set.K.deflector) standIns.push('deflector: every number from look d (no measured deflector in the sources); impulse length 0.3-1 µs; outage = one frame of snow');
  if (set.path === 'home' && set.on.N) standIns.push('home video: LP noise 3 dB worse than SP; colour S/N 40 dB; recorder chroma band-pass Q 4; jitter as a line-to-line random walk (0.7), 10 % of it reaching the colour phase; tracking band 0.5 x intensity of white; dropouts 5-35 % of a line; coring at 1.5 sigma');
  standIns.push('picture gate / burst rise time 0.3 µs', 'line-end ramp 4 samples', '4:2:2 -> 4:4:4 interpolator (neighbour mean)',
    'detail coring 1 %', 'demodulator low-pass 2 MHz', 'studio monitor decoder = same filters as a TV set, no peaking');
  if (s.spec.edits?.length) standIns.unshift(`YOUR EDITED SPEC TABLE: ${s.spec.edits.length} number(s) differ from the research (${s.spec.edits.map((e) => e.key === 'value' ? e.id : `${e.id}.${e.key}`).join(', ')})`);
  const pending = [23, 25].map((g) => s.proposal(g)).filter(Boolean).map((p) => `gap ${p!.gap}: ${p!.text}`);
  const log: RunLog = {
    app: 'MolkeFKIC Studio, TV Chain', engine: ENGINE_VERSION, date: new Date().toISOString(),
    specVersion: s.spec.version, specUpdated: s.spec.updated, ...(s.spec.edits ? { specEdits: s.spec.edits } : {}),
    source: src.kind === 'linear'
      ? { kind: 'picture', file: src.img.source, width: src.img.width, height: src.img.height, hdr: src.img.hdr, interlaced: !!src.img2, frame, capture: src.meta ?? null }
      : src.kind === 'mix'
        ? { kind: 'edit', name: src.name, frame, sources: src.layers.map((l) => ({ name: l.name ?? '', weight: l.weight, kind: l.src.kind, file: l.src.kind === 'linear' ? l.src.img.source : l.src.name, picture: l.pic ?? null })), keys: src.keys.map((k) => ({ name: k.name ?? '', mix: k.mix })), edit: src.meta ?? null }
        : { kind: 'test signal', name: src.name },
    path: set.path, ran, stages, settings: set, sources: SOURCE,
    derived: {
      crtBrightnessOffset: +brightnessFor(set.M.gamma).toFixed(4),
      ...(cameraSource ? { lampK: Math.round(lighting(s, set).lampK), lightLevel: +lighting(s, set).level.toFixed(4) } : {}),
      ...(set.origin === 'film' ? { grainSigmaDensity: +(set.E.grain * grainSigma(s)).toFixed(5), stockEI: +stockEI(s, set).toFixed(1) } : {}),
      ...(set.origin === 'camera' && set.C.pickup === 'tube' ? { tubeMtfA: tubeMtf(s).map((m) => +m.a.toFixed(5)) } : {}),
      ...(set.path === 'home' && set.on.K ? (() => {
        const K = set.K, snr = K.deflector ? snrSum(K.hop1Snr, K.hop2Snr) : K.snrDb;
        const echo = K.deflector ? Math.max(K.hop1EchoDb, K.hop2EchoDb) : K.echo ? K.echoDb : null;
        return { receivedSnrDb: +snr.toFixed(2), pictureGrade: +pictureGrade(s, snr, echo).toFixed(2) };
      })() : {}),
    },
    era: { year: set.year, lock: set.eraLock, outOfEra: enforceEra({ ...structuredClone(set), eraLock: true }) },
    decoder: info, standIns, pendingProposals: pending, seconds: (Date.now() - t0) / 1000,
  };
  return log;
}
