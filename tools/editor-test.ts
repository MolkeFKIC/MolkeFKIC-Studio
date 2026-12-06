// EDIT mode checks (npm run test:editor). MolkeFKIC's rule: the editor may never change what the captions, the paint or
// the TV Chain produce. So the key checks are equalities: a clip on its own through the editor must give exactly the
// picture the TV CHAIN tab gives for it, and a caption keyed in the editor exactly what the start-up builder keys.
// Then the timeline maths (fades, mixes, timecode) is checked on its own.
import { readFileSync } from 'node:fs';
import { SpecTable, Spec } from '../src/chain/spec';
import { render, Source } from '../src/chain/engine';
import { defaults, ChainSettings, Path } from '../src/chain/settings';
import { toRgb16 } from '../src/chain/display';
import { LinearImage } from '../src/chain/exr';
import { colourBars, testCard } from '../src/chain/signals';
import { keyIn, KeyPlanes } from '../src/chain/extras/caption';
import { W601, H601 } from '../src/chain/pal';
import { PIC_X0, PIC_W } from '../src/chain/camera';
import { newProject, Project, Media, Clip, envelope, parseTc, tc, fitClip, toneSpans, uid, readProject, soundPlan, overwrite, programmeAt, sourceRange, openGap, volAt, duckLine } from '../src/edit/project';
import { buildMix, Fetch, generatorPicture, SEED_B, planFrame } from '../src/edit/mix';
import { renderFrame } from '../src/dve/engine';
import { dvePreset } from '../src/dve/library';
import { dveKey } from '../src/edit/dvemix';
import { place, chroma, xfAt, CHROMA_DEFAULT, shapePts, XF_IDENTITY, shapeFromPoints, mapper } from '../src/edit/layerfx';
import { paintPlanes } from '../src/edit/paintpic';
import { fromSrt, toSrt, wordsOf, subAt, newSubs, fromWhisper } from '../src/edit/subs';
import { planes } from '../src/chain/planes';
import { newPage, WHITE } from '../src/machine/page';
import { prepare, field, mix, animPage, Prepared } from '../src/machine/motion';
import { render as renderPage, weave, OUT_W } from '../src/machine/output';
import { Raster } from '../src/machine/raster';
import { LiveCaption, liveFrame, naturalFields, prepareLive, fieldSig, fieldsFor } from '../src/machine/live';

// the caption machine draws into ImageData; node has none
class ImageDataPoly { width: number; height: number; data: Uint8ClampedArray;
  constructor(a: number | Uint8ClampedArray, b: number, c?: number) {
    if (typeof a === 'number') { this.width = a; this.height = b; this.data = new Uint8ClampedArray(a * b * 4); }
    else { this.data = a; this.width = b; this.height = c ?? a.length / 4 / b; }
  } }
(globalThis as unknown as Record<string, unknown>).ImageData = ImageDataPoly;

const spec = new SpecTable(JSON.parse(readFileSync('docs/tv-chain-spec.json', 'utf8')) as Spec);
let fails = 0, count = 0;
const ok = (name: string, pass: boolean, detail = '') => { count++; if (!pass) fails++; console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? `: ${detail}` : ''}`); };
const same = (a: Uint16Array, b: Uint16Array) => a.length === b.length && a.every((v, i) => v === b[i]);
const run = (src: Source, set: ChainSettings, frame: number) => render(src, set, spec, () => {}, { frame });

/** A wide scene (the golden test's kind): ramp, patches, fine lines, a highlight. `shift` moves the fine lines. */
function scene(w: number, h: number, shift = 0): LinearImage {
  const n = w * h, r = new Float32Array(n), g = new Float32Array(n), b = new Float32Array(n);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, u = x / w, v = y / h;
    let c: number[];
    if (v < 0.3) c = [u * 1.2, u * 1.1, u];
    else if (v < 0.6) c = [[0.4, 0.05, 0.05], [0.05, 0.35, 0.06], [0.04, 0.06, 0.4], [0.42, 0.27, 0.2]][Math.min(3, Math.floor(u * 4))];
    else { const s = ((x + shift) >> 1) & 1 ? 0.7 : 0.03; c = u > 0.8 && v > 0.85 ? [5, 4.5, 4] : [s, s * 0.9, s * 0.8]; }
    r[i] = c[0]; g[i] = c[1]; b[i] = c[2];
  }
  return { width: w, height: h, r, g, b, source: 'editor test scene', hdr: true };
}
/** A caption: a white box with a soft edge, keyed (like a strap) on the 601 grid. */
function caption(): KeyPlanes {
  const n = W601 * H601, k: KeyPlanes = { w: W601, h: H601, r: new Float32Array(n), g: new Float32Array(n), b: new Float32Array(n), a: new Float32Array(n) };
  for (let y = 400; y < 470; y++) for (let x = PIC_X0 + 60; x < PIC_X0 + PIC_W - 60; x++) {
    const i = y * W601 + x; k.r[i] = 1; k.g[i] = 1; k.b[i] = 0.2; k.a[i] = y === 400 || y === 469 ? 0.5 : 1;
  }
  return k;
}

const media = (kind: Media['kind'], extra: Partial<Media> = {}): Media => ({ id: uid(), kind, name: kind, frames: 0, added: '', ...extra });
const clip = (m: Media, track: Clip['track'], start: number, len: number, extra: Partial<Clip> = {}): Clip =>
  ({ id: uid(), media: m.id, track, start, in: 0, len, fadeIn: 0, fadeOut: 0, ...extra });

const wide = scene(1280, 720), wide2 = scene(1280, 720, 3);
const cap = caption();
const fetch: Fetch = {
  async picture(m, t) {
    if (m.kind === 'generator') return { kind: 'signal', name: m.name, rgb: generatorPicture(m, t) };
    return m.name === 'interlaced' ? { kind: 'linear', img: wide, img2: wide2 } : { kind: 'linear', img: wide };
  },
  async key() { return cap; },
};

console.log('EDIT mode\n');
// ---------- one clip through the editor = the TV CHAIN tab, bit for bit ----------
for (const path of ['studio', 'home'] as Path[]) {
  const set = defaults(spec, path);
  for (const [label, name, f, pic] of [
    ['a picture, frame 0', 'photo', 0, undefined],
    ['an interlaced pair, frame 3', 'interlaced', 3, undefined],
    ['letterboxed, moved and zoomed, film origin, frame 2', 'photo', 2, { framing: 'letterbox' as const, place: { zoom: 1.3, x: 0.1, y: -0.05 }, origin: 'film' as const }],
  ] as const) {
    const m = media('photo', { name, pic });
    const p: Project = { ...newProject(), media: [m], clips: [clip(m, 'v1', 0, 10)] };
    const direct = await run(m.name === 'interlaced' ? { kind: 'linear', img: wide, img2: wide2 } : { kind: 'linear', img: wide }, { ...set, ...(pic ?? {}) }, f);
    const edit = await run(await buildMix(p, f, fetch), set, f);
    ok(`${path}: ${label} through the editor = the TV CHAIN tab (after)`, same(toRgb16(edit.after), toRgb16(direct.after)));
    ok(`${path}: ${label} through the editor = the TV CHAIN tab (before)`, same(toRgb16(edit.before), toRgb16(direct.before)));
  }
  for (const [kind, label, rgb] of [['bars75', '75 % bars', colourBars(75)], ['testcard', 'test card', testCard()]] as const) {
    const m = media('generator', { name: label, gen: { kind } });
    const p: Project = { ...newProject(), media: [m], clips: [clip(m, 'v1', 0, 10)] };
    const direct = await run({ kind: 'signal', name: label, rgb }, set, 1);
    const edit = await run(await buildMix(p, 1, fetch), set, 1);
    ok(`${path}: ${label} generator through the editor = the TV CHAIN tab's ${label}`, same(toRgb16(edit.after), toRgb16(direct.after)));
  }
  {
    // a caption keyed over bars: the same keyer and numbers as the start-up builder (bars + caption, then the look)
    const bars = media('generator', { name: 'bars', gen: { kind: 'bars75' } }), c = media('caption', { name: 'strap' });
    const p: Project = { ...newProject(), media: [bars, c], clips: [clip(bars, 'v1', 0, 10), clip(c, 'v3', 0, 10)] };
    const sig = colourBars(75); keyIn(sig, cap);
    const direct = await run({ kind: 'signal', name: 'bars + caption', rgb: sig }, set, 2);
    const edit = await run(await buildMix(p, 2, fetch), set, 2);
    ok(`${path}: a caption keyed in the editor = the start-up builder's keyed caption`, same(toRgb16(edit.after), toRgb16(direct.after)));
  }
}

// ---------- the timeline ----------
{
  const m = media('photo');
  const c = clip(m, 'v1', 10, 50, { fadeIn: 25, fadeOut: 10 });
  ok('envelope: off before the clip and after it', envelope(c, 9) === 0 && envelope(c, 60) === 0);
  ok('envelope: a 25-frame fade starts at 0.02 and reaches 0.98', Math.abs(envelope(c, 10) - 0.02) < 1e-12 && Math.abs(envelope(c, 34) - 0.98) < 1e-12, `${envelope(c, 10)}, ${envelope(c, 34)}`);
  ok('envelope: full between the fades', envelope(c, 35) === 1 && envelope(c, 49) === 1);
  ok('envelope: fade out mirrors fade in', Math.abs(envelope(c, 59) - 0.05) < 1e-12, `${envelope(c, 59)}`);

  const a = media('photo', { name: 'A' }), b = media('photo', { name: 'B' });
  const p: Project = { ...newProject(), media: [a, b], clips: [clip(a, 'v1', 0, 100), clip(b, 'v2', 50, 100, { fadeIn: 20 })] };
  const mid = planFrame(p, 59), w = mid.layers.map((l) => l.weight);
  ok('mix: A and B add up to full picture during a dissolve', Math.abs(w[0] + w[1] - 1) < 1e-12 && w[0] > 0 && w[1] > 0, w.map((x) => x.toFixed(3)).join(' + '));
  ok('mix: after the dissolve only B is on air', planFrame(p, 75).layers.length === 1 && planFrame(p, 75).layers[0].pic.media.name === 'B');
  ok('mix: source frames count from the clip start', planFrame(p, 75).layers[0].pic.srcFrame === 25);
  const fb: Project = { ...newProject(), media: [a], clips: [clip(a, 'v1', 0, 50, { fadeOut: 25 })] };
  ok('fade to black: the picture falls with nothing under it', Math.abs(planFrame(fb, 49).layers[0].weight - 0.02) < 1e-12);
  ok('nothing on the timeline = black', planFrame(fb, 80).layers.length === 0);

  const two: Project = { ...newProject(), media: [a, b], clips: [clip(a, 'v1', 0, 50), clip(b, 'v2', 0, 50, { fadeIn: 20 })] };
  const mixSrc = await buildMix(two, 5, fetch);
  ok('mix: picture B gets its own noise seed', mixSrc.layers[0].frame === 5 && mixSrc.layers[1].frame === 5 + SEED_B);

  const q: Project = { ...newProject(), media: [a], clips: [clip(a, 'v1', 0, 50)] };
  const n = fitClip(q, clip(a, 'v1', 20, 100));
  ok('a clip dropped onto another on the same track moves to the gap after it', n.start === 50 && n.len === 100);
  const q2: Project = { ...newProject(), media: [a], clips: [clip(a, 'v1', 100, 50)] };
  const n2 = fitClip(q2, clip(a, 'v1', 20, 200));
  ok('a clip dropped before another is trimmed to the gap', n2.start === 20 && n2.len === 80);

  ok('timecode', tc(0) === '00:00:00:00' && tc(25 * 3661 + 7) === '01:01:01:07');
  ok('typed times', parseTc('50') === 50 && parseTc('2s') === 50 && parseTc('1:12') === 37 && parseTc('00:00:02:00') === 50 && parseTc('x') === null);
  const g = media('generator', { gen: { kind: 'bars75' } });
  const tp: Project = { ...newProject(), media: [g], clips: [clip(g, 'v1', 0, 50, { tone: true }), clip(g, 'v2', 40, 30, { tone: true }), clip(g, 'v1', 100, 10, { tone: true })] };
  ok('line-up tone spans merge', JSON.stringify(toneSpans(tp)) === '[[0,70],[100,110]]', JSON.stringify(toneSpans(tp)));
}

// ---------- the DVE in the vision mixer (the DVE tab's engine, used as it is) ----------
{
  const set = defaults(spec, 'home');
  const bars = media('generator', { name: 'bars', gen: { kind: 'bars75' } }), card = media('generator', { name: 'card', gen: { kind: 'testcard' } });
  const wipeId = 'wipe-1', moveId = 'pip-shrink-tl', capMove = 'cap-zoom-up';
  ok('DVE: the library has the effects these checks use', !!dvePreset(wipeId) && !!dvePreset(moveId) && !!dvePreset(capMove));
  const p: Project = { ...newProject(), media: [bars, card], clips: [clip(bars, 'v1', 0, 100), clip(card, 'v2', 20, 60, { fadeIn: 10, fadeOut: 10, dveIn: wipeId, dveOut: wipeId })] };
  const m = planFrame(p, 24);
  ok('DVE in: a transition replaces the mix, A and B both at full level', m.transition?.id === wipeId && m.transition.frame === 4 && m.transition.frames === 10 && m.layers.map((l) => l.weight).join() === '1,1');
  const mo = planFrame(p, 75);
  ok('DVE out: the transition back runs over the fade out', mo.transition?.out === true && mo.transition.frame === 5 && mo.transition.frames === 10);
  ok('DVE: after the transition, B alone (a plain cut, no DVE)', !planFrame(p, 40).transition && planFrame(p, 40).layers.length === 1);
  // through the engine: the mix = the DVE tab's own frame of the two generators, then the look, bit for bit
  const A = generatorPicture(bars, 24), B = generatorPicture(card, 4);
  const want = planes(W601, H601);
  keyIn(want, renderFrame(dvePreset(wipeId)!, 4, 10, A, B, true));
  const direct = await run({ kind: 'signal', name: 'dve', rgb: want }, set, 24);
  const edit = await run(await buildMix(p, 24, fetch), set, 24);
  ok('DVE transition through the editor = the DVE tab\'s frame through the look', same(toRgb16(edit.after), toRgb16(direct.after)));
  // a move on picture B: keyed over A (A not dimmed)
  const pm: Project = { ...newProject(), media: [bars, card], clips: [clip(bars, 'v1', 0, 100), clip(card, 'v2', 0, 100, { move: moveId })] };
  const mm = planFrame(pm, 50);
  ok('DVE move on B: A stays at full level under it', mm.layers.map((l) => l.weight).join() === '1,1' && mm.layers[1].dve?.id === moveId);
  const want2 = planes(W601, H601);
  { const a = generatorPicture(bars, 50); for (let i = 0; i < a.r.length; i++) { want2.r[i] = a.r[i]; want2.g[i] = a.g[i]; want2.b[i] = a.b[i]; } }
  keyIn(want2, renderFrame(dvePreset(moveId)!, 50, 100, generatorPicture(card, 50), want2, true));
  const d2 = await run({ kind: 'signal', name: 'dve', rgb: want2 }, set, 50);
  const e2 = await run(await buildMix(pm, 50, fetch), set, 50);
  ok('DVE move through the editor = the DVE tab\'s frame through the look', same(toRgb16(e2.after), toRgb16(d2.after)));
  // a caption with a move: its fill and key go through the DVE, then the same keyer
  const c = media('caption', { name: 'strap' });
  const pc: Project = { ...newProject(), media: [bars, c], clips: [clip(bars, 'v1', 0, 50), clip(c, 'v3', 0, 50, { move: capMove })] };
  const want3 = generatorPicture(bars, 10);
  keyIn(want3, dveKey(cap, { preset: dvePreset(capMove)!, frame: 10, frames: 50 }));
  const d3 = await run({ kind: 'signal', name: 'dve', rgb: want3 }, set, 10);
  const e3 = await run(await buildMix(pc, 10, fetch), set, 10);
  ok('caption with a DVE move through the editor = keyed by hand, through the look', same(toRgb16(e3.after), toRgb16(d3.after)));
  // no DVE set: nothing changes (no role, no DVE on the mixer's input)
  const plain = await buildMix({ ...p, clips: p.clips.map((x) => ({ ...x, dveIn: undefined, dveOut: undefined })) }, 24, fetch);
  ok('without a DVE the mixer\'s input is as before', !plain.transition && plain.layers.every((l) => l.role === undefined && l.dve === undefined));
}

// ---------- the rebuilt editor's layers (3 Dec 2026): any number of tracks, shapes, keys, joins ----------
console.log('\nLayers\n');
{
  const set = defaults(spec, 'home');
  const bars = media('generator', { name: 'bars', gen: { kind: 'bars75' } }), card = media('generator', { name: 'card', gen: { kind: 'testcard' } });
  const same3 = async (p: Project, f: number, want: ReturnType<typeof planes>) => {
    const d = await run({ kind: 'signal', name: 'want', rgb: want }, set, f), e = await run(await buildMix(p, f, fetch), set, f);
    return same(toRgb16(e.after), toRgb16(d.after));
  };
  // an old (version 1) edit comes in on V1 / V2 / V3 / V4 / A1, with a video's own sound as a linked clip on A2
  const vid = media('video', { name: 'vid', audio: true, frames: 100 });
  const old = readProject({ format: 'molkefkic-edit', version: 1, name: 'old', media: [bars, card, vid], range: null,
    clips: [clip(bars, 'picA' as never, 0, 50), clip(card, 'picB' as never, 20, 30, { fadeIn: 10 }), clip(vid, 'picA' as never, 50, 40, { fadeOut: 5, gainDb: -3 })] });
  const snd = old.clips.find((c) => c.track === 'a2');
  ok('an old edit: picture A and B land on V1 and V2', old.clips.filter((c) => c.track === 'v1').length === 2 && old.clips.some((c) => c.track === 'v2'));
  ok('an old edit: a video\'s own sound becomes a linked clip on A2 with its fades and level', !!snd && snd.link === old.clips.find((c) => c.media === vid.id && c.track === 'v1')?.link && snd.fadeOut === 5 && snd.gainDb === -3);
  const ow = planFrame(old, 25).layers.map((l) => l.weight), nw = (() => { const lb = envelope(old.clips[1], 25); return [1 * (1 - lb), lb]; })();
  ok('an old edit: the mix is the same sums as before', ow.length === 2 && ow[0] === nw[0] && ow[1] === nw[1], ow.join());
  // a shape that leaves the picture where it is changes nothing (the plain sum, bit for bit)
  const idp: Project = { ...newProject(), media: [bars, card], clips: [clip(bars, 'v1', 0, 50), clip(card, 'v2', 0, 50, { xf: { keys: [{ t: 0 }] } })] };
  const plainCard = generatorPicture(card, 5);
  ok('a picture whose shape is left alone = the plain picture', await same3(idp, 5, plainCard));
  // a smaller, turned picture over bars = the picture placed by hand and keyed over the bars
  const sm: Project = { ...newProject(), media: [bars, card], clips: [clip(bars, 'v1', 0, 50), clip(card, 'v2', 0, 50, { xf: { keys: [{ t: 0, sx: 0.5, sy: 0.5, rot: 12, x: 0.1 }] } })] };
  const want = generatorPicture(bars, 5); keyIn(want, place(generatorPicture(card, 5), xfAt(sm.clips[1].xf, 5)));
  ok('a smaller, turned picture over another = placed and keyed by hand', await same3(sm, 5, want));
  const pts = shapePts({ ...XF_IDENTITY, sx: 0.5, sy: 0.5 }, 4 / 3);
  ok('shape: half size sits in the middle quarter', Math.abs(pts[0].x - 0.25) < 1e-12 && Math.abs(pts[15].y - 0.75) < 1e-12);
  // a chroma key: bars with their green bar keyed out over the test card
  const ck: Project = { ...newProject(), media: [card, bars], clips: [clip(card, 'v1', 0, 50), clip(bars, 'v2', 0, 50, { key: { ...CHROMA_DEFAULT, rgb: [0, 0.75, 0] } })] };
  const want2 = generatorPicture(card, 3); keyIn(want2, chroma(generatorPicture(bars, 3), { ...CHROMA_DEFAULT, rgb: [0, 0.75, 0] }));
  ok('a chroma-keyed picture over another = keyed by hand', await same3(ck, 3, want2));
  const kk = chroma(generatorPicture(bars, 3), { ...CHROMA_DEFAULT, rgb: [0, 0.75, 0] });
  const midGreen = 288 * W601 + PIC_X0 + Math.round(PIC_W * 3.5 / 8), midWhite = 288 * W601 + PIC_X0 + 20;
  ok('chroma key: the green bar goes, white stays', kk.a[midGreen] === 0 && kk.a[midWhite] === 1, `${kk.a[midGreen]}, ${kk.a[midWhite]}`);
  // a caption under a picture (on V1), the picture smaller on V2
  const cm = media('caption', { name: 'strap' });
  const cu: Project = { ...newProject(), media: [cm, card], clips: [clip(cm, 'v1', 0, 50), clip(card, 'v2', 0, 50, { xf: { keys: [{ t: 0, sx: 0.4, sy: 0.4, y: -0.25 }] } })] };
  const want3 = planes(W601, H601); keyIn(want3, cap); keyIn(want3, place(generatorPicture(card, 7), xfAt(cu.clips[1].xf, 7)));
  ok('a caption under a smaller picture = keyed by hand in that order', await same3(cu, 7, want3));
  // a join on one track: a mix centred on the cut, the two shares adding up to the whole picture
  const j: Project = { ...newProject(), media: [bars, card], clips: [clip(bars, 'v1', 0, 50), clip(card, 'v1', 50, 50, { join: { len: 10 } })] };
  const jw = planFrame(j, 49).layers;
  ok('a mix on a join: both sides on air, adding up to the whole', jw.length === 2 && Math.abs(jw[0].weight + jw[1].weight - 1) < 1e-12 && Math.abs(jw[1].weight - 0.45) < 1e-12, jw.map((x) => x.weight).join());
  ok('a mix on a join: before it and after it, one picture', planFrame(j, 44).layers.length === 1 && planFrame(j, 55).layers.length === 1 && planFrame(j, 45).layers.length === 2);
  ok('a mix on a join: the outgoing clip runs on past its end (its last frame held)', planFrame(j, 54).layers[0].pic.srcFrame === 54);
  // a join done by a DVE = the DVE tab's frame of the two pictures
  const wipeId = 'wipe-1';
  const jd: Project = { ...newProject(), media: [bars, card], clips: [clip(bars, 'v1', 0, 50), clip(card, 'v1', 50, 50, { join: { len: 10, dve: wipeId } })] };
  const want4 = planes(W601, H601); keyIn(want4, renderFrame(dvePreset(wipeId)!, 6, 10, generatorPicture(bars, 51), generatorPicture(card, 1), true));
  ok('a DVE on a join = the DVE tab\'s frame through the look', await same3(jd, 51, want4));
  // a picture with a DVE move on V3 over two others (MolkeFKIC's cube over a video)
  const cube = 'pip-shrink-tl';
  const three: Project = { ...newProject(), media: [bars, card], clips: [clip(bars, 'v1', 0, 50), clip(card, 'v2', 0, 50, { xf: { keys: [{ t: 0, sx: 0.5, sy: 0.5 }] } }), clip(card, 'v3', 0, 50, { move: cube })] };
  const want5 = generatorPicture(bars, 9); keyIn(want5, place(generatorPicture(card, 9), xfAt(three.clips[1].xf, 9)));
  keyIn(want5, renderFrame(dvePreset(cube)!, 9, 50, generatorPicture(card, 9), want5, true));
  ok('three layers, the top one with a DVE move = built by hand', await same3(three, 9, want5));
  // sound: a crossfade on a join plays both sides over its span with the equal-power curve
  const s1 = media('sound', { name: 's1', frames: 500, path: 'x' }), s2 = media('sound', { name: 's2', frames: 500, path: 'y' });
  const sp: Project = { ...newProject(), media: [s1, s2], clips: [clip(s1, 'a1', 0, 100), clip(s2, 'a1', 100, 100, { in: 50, join: { len: 20 } })] };
  const parts = soundPlan(sp);
  ok('a crossfade: the first sound runs 10 frames on and fades over the 20', parts[0].dur === 110 && parts[0].fadeOut === 20 && parts[0].outCurve === 'power', JSON.stringify(parts[0], ['dur', 'fadeOut', 'outCurve']));
  ok('a crossfade: the second starts 10 frames early from 10 frames before its in point', parts[1].at === 90 && parts[1].from === 40 && parts[1].fadeIn === 20 && parts[1].inCurve === 'power', JSON.stringify(parts[1], ['at', 'from', 'fadeIn']));
  sp.tracks.find((t) => t.id === 'a1')!.mute = true;
  ok('a muted sound track plays nothing', soundPlan(sp).length === 0);
  // overwrite: a clip laid over the middle of another splits it
  const ov: Project = { ...newProject(), media: [bars, card], clips: [clip(bars, 'v1', 0, 100)] };
  const nc = clip(card, 'v1', 40, 20); ov.clips.push(nc); overwrite(ov, nc);
  const v1 = ov.clips.filter((c) => c.track === 'v1').sort((a, b) => a.start - b.start);
  ok('overwrite: the clip under is cut round the new one', v1.length === 3 && v1[0].len === 40 && v1[2].start === 60 && v1[2].in === 60 && v1[2].len === 40);
  ok('a hidden track is left out', (() => { const h = structuredClone(sm); h.tracks.find((t) => t.id === 'v2')!.hide = true; return programmeAt(h, 5).length === 1; })());
}

// ---------- live captions: a caption page whose clip can be any length ----------
console.log('\nLive captions (Page to edit / Anim to edit)\n');
{
  const page = (text: string, motion: Partial<NonNullable<ReturnType<typeof newPage>['motion']>>, flash = false) => {
    const pg = newPage();
    pg.rows[0].cells = [...text].map((ch, i) => ({ ch, chip: 0, colour: WHITE, ...(flash && i === 0 ? { flash: true } : {}) }));
    pg.keyColour = pg.background;
    pg.motion = { kind: 'still', dir: 'up', rate: 3, mask: 'blanking', maskFrom: 0, maskTo: 8, fadeIn: 0, fadeOut: 0, hold: 4, ...motion };
    return pg;
  };
  const sameImg = (a: ImageData, b: ImageData) => a.data.length === b.data.length && a.data.every((v, i) => v === b.data[i]);
  // the CAPTION tab's Export page / Export anim as they were written before live captions (the reference)
  const r = new Raster();
  const oldExport = (mode: 'page' | 'anim', preps: Prepared[], rate: number, n: number) => {
    const fields = naturalFields(mode, preps, rate);
    const pic = (f: number) => {
      const pp = mode === 'page' ? preps[0] : preps[animPage(rate, preps.length, f)];
      const at = Math.min(f, fields - 1);
      field(pp, mode === 'page' ? at : f, r);
      return renderPage(r, pp.page, 100, OUT_W, 2, true, mode === 'page' ? mix(pp, at) : 1);
    };
    return weave(pic(n * 2), pic(n * 2 + 1), 2);
  };
  const cases: [string, LiveCaption['mode'], ReturnType<typeof newPage>[], number][] = [
    ['still page, mix in 0.5 s, out 1 s', 'page', [page('HELLO', { hold: 3, fadeIn: 0.5, fadeOut: 1 })], 3],
    ['still page with a flashing letter', 'page', [page('FLASH', { hold: 2, fadeIn: 1 }, true)], 3],
    ['odd number of fields (hold 1.5 s, mix in 0.5 s)', 'page', [page('ODD', { hold: 1.5, fadeIn: 0.5 })], 3],
    ['roll up, rate 10', 'page', [page('ROLL', { kind: 'roll', dir: 'up', rate: 10 })], 3],
    ['Animation Mode, 3 pages', 'anim', [page('ONE', {}), page('TWO', {}), page('THREE', {})], 4],
  ];
  for (const [label, mode, pages, rate] of cases) {
    const preps0 = mode === 'page' ? [prepare(pages[0])] : pages.map(prepare);
    const l: LiveCaption = { mode, pages, animRate: rate, level: 100, fields: naturalFields(mode, preps0, rate) };
    const preps = prepareLive(l);
    const own = Math.ceil(l.fields / 2);
    // 1. at its own length: exactly the frames the export wrote
    let eq = true;
    for (let t = 0; t < own && eq; t += Math.max(1, Math.floor(own / 12))) eq = sameImg(liveFrame(l, preps, t, own), oldExport(mode, preps0, rate, t));
    eq &&= sameImg(liveFrame(l, preps, own - 1, own), oldExport(mode, preps0, rate, own - 1));
    ok(`${label}: at its own length (${own} frames) = Export ${mode} frame for frame`, eq);
    // 2. stretched to three times: the way in is the same frames at the start, the way out the same frames at the end
    const long = own * 3, m = pages[0].motion!;
    if (mode === 'page' && m.kind === 'still') {
      const inF = Math.ceil(m.fadeIn * 25) + 1, outF = Math.ceil(m.fadeOut * 25) + 1;
      let a = true, b = true;
      for (let t = 0; t < inF && a; t++) a = sameImg(liveFrame(l, preps, t, long), liveFrame(l, preps, t, own));
      for (let t = 1; t <= outF && b; t++) b = sameImg(liveFrame(l, preps, long - t, long), liveFrame(l, preps, own - t, own));
      ok(`${label}: stretched to ${long} frames, the mix in is unchanged`, a);
      ok(`${label}: stretched to ${long} frames, the mix out is unchanged at the end`, b);
      if (preps[0].hasFlash) continue;   // a flash keeps its own rhythm, so its phase at the end differs (checked at its own length above)
      // the hold: the same picture as the hold at its own length, and recognised as one picture (made once)
      const mid = Math.floor(long / 2), total = fieldsFor(l, long);
      ok(`${label}: the stretched hold shows the held page`, sameImg(liveFrame(l, preps, mid, long), liveFrame(l, preps, inF + 2, own)));
      ok(`${label}: held frames are recognised as the same picture`, fieldSig(l, preps, mid * 2, total) === fieldSig(l, preps, (mid + 20) * 2, total));
    } else {
      // a roll or crawl goes round again; an animation keeps cycling
      const period = mode === 'page' ? preps[0].fields : 0;
      if (period % 2 === 0 && period) ok(`${label}: stretched, the second time round = the first`, sameImg(liveFrame(l, preps, period / 2 + 3, long), liveFrame(l, preps, 3, long)));
      else ok(`${label}: stretched, the start is unchanged`, sameImg(liveFrame(l, preps, 3, long), liveFrame(l, preps, 3, own)));
    }
  }
  // the clip's length and frame go through the mixer to the source (key gets the clip)
  const lm = media('caption', { name: 'live' });
  const pl: Project = { ...newProject(), media: [lm], clips: [clip(lm, 'v3', 10, 80, { in: 5 })] };
  let seen: { t: number; len: number } | null = null;
  await buildMix(pl, 30, { ...fetch, async key(_m, t, c) { seen = { t: t - c.in, len: c.len }; return cap; } });
  ok('the editor asks a live caption for its frame within the clip and the clip\'s length', !!seen && (seen as { t: number }).t === 20 && (seen as { len: number }).len === 80);
}

// ---------- PAINT layers sent to EDIT (MolkeFKIC, 3 Dec 2026): each its own layer, with the shape it had ----------
console.log('\nPAINT layers\n');
{
  // a layer's 16 points (a turned, skewed quad, then warped) come back exactly as the layer's shape
  const quad = [{ x: 0.2, y: 0.1 }, { x: 0.7, y: 0.18 }, { x: 0.75, y: 0.8 }, { x: 0.15, y: 0.7 }];
  const flat = shapeFromPoints(Array.from({ length: 16 }, (_, k) => { const u = (k % 4) / 3, v = Math.floor(k / 4) / 3; return { x: (1 - u) * (1 - v) * quad[0].x + u * (1 - v) * quad[1].x + u * v * quad[2].x + (1 - u) * v * quad[3].x, y: (1 - u) * (1 - v) * quad[0].y + u * (1 - v) * quad[1].y + u * v * quad[2].y + (1 - u) * v * quad[3].y }; }), false);
  const M = mapper(shapePts(flat, 4 / 3), false);
  const near = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y) < 1e-9;
  ok('a layer\'s corners are where they were in PAINT', near(M(0, 0), quad[0]) && near(M(1, 0), quad[1]) && near(M(1, 1), quad[2]) && near(M(0, 1), quad[3]));
  const bent = shapePts(flat, 4 / 3).map((q, k) => ({ x: q.x + (k === 5 ? 0.05 : 0), y: q.y + (k === 10 ? -0.04 : 0) }));
  const w = shapeFromPoints(bent, true, { l: 0.1, t: 0, r: 0.9, b: 1 }, 0.5);
  ok('a warped layer\'s 16 points are where they were', shapePts(w, 4 / 3).every((q, k) => near(q, bent[k])));
  ok('its crop (PAINT\'s edges) and opacity come over', w.crop.l === 0.1 && Math.abs(w.crop.r - 0.1) < 1e-12 && w.opacity === 0.5);
  // its own picture (any size) spreads over the 4:3 picture area; a 720 x 576 paint picture is unchanged (one sample each)
  const d = new Uint8ClampedArray(4 * 4 * 4); for (let i = 0; i < 16; i++) { d[i * 4] = 255; d[i * 4 + 3] = 255; }
  const k = paintPlanes(d, 4, 4);
  ok('a small layer picture fills the picture area (702 samples from sample 9) and nothing else', k.a[300 * W601 + 9] === 1 && k.a[300 * W601 + 710] === 1 && k.a[300 * W601 + 8] === 0 && k.a[300 * W601 + 711] === 0 && k.r[100 * W601 + 400] === 1);
  const full = new Uint8ClampedArray(W601 * H601 * 4); full[(10 * W601 + 3) * 4] = 255; full[(10 * W601 + 3) * 4 + 3] = 255;
  const kf = paintPlanes(full, W601, H601);
  ok('a 720 x 576 paint picture still goes on one sample each', kf.r[10 * W601 + 3] === 1 && kf.a[10 * W601 + 3] === 1 && kf.a[10 * W601 + 4] === 0);
}

// ---------- the source viewer's marks and the insert edit (4 Dec 2026) ----------
console.log('\nSource viewer\n');
{
  const vid: Media = { id: 'v', kind: 'video', name: 'v', frames: 250, added: '' };
  ok('no marks: all of a video goes on', JSON.stringify(sourceRange(vid)) === JSON.stringify({ in: 0, len: 250 }));
  vid.mark = { in: 50, out: 100 };
  ok('marked: just the marked part (in at its frame, out after the out frame)', JSON.stringify(sourceRange(vid)) === JSON.stringify({ in: 50, len: 50 }));
  vid.mark = { in: 200 };
  ok('only an in mark: from there to the end', JSON.stringify(sourceRange(vid)) === JSON.stringify({ in: 200, len: 50 }));
  const still: Media = { id: 's', kind: 'photo', name: 's', frames: 0, added: '', mark: { in: 25, out: 100 } };
  ok('a still: the marked length, from its only picture', JSON.stringify(sourceRange(still)) === JSON.stringify({ in: 0, len: 75 }));
  const p = newProject();
  p.media = [vid];
  const mk = (id: string, track: string, start: number, len: number): Clip => ({ id, media: 'v', track, start, in: 0, len, fadeIn: 0, fadeOut: 0 });
  p.clips = [mk('a', 'v1', 0, 100), mk('b', 'v1', 100, 50), mk('c', 'v2', 120, 10), mk('d', 'a1', 100, 50)];
  p.clips[1].join = { len: 10 };
  p.tracks.find((t) => t.id === 'v2')!.lock = true;
  openGap(p, 100, 40, new Set(p.tracks.filter((t) => !t.lock).map((t) => t.id)));
  const at = (id: string) => p.clips.find((c) => c.id === id)!;
  ok('an insert pushes what follows on every unlocked layer later, together', at('a').start === 0 && at('b').start === 140 && at('d').start === 140);
  ok('a locked layer stays put; the pushed clip loses its transition (nothing is before it now)', at('c').start === 120 && !at('b').join);
}

// ---------- sound tools: volume lines and ducking (4 Dec 2026) ----------
console.log('\nVolume lines and ducking\n');
{
  const line = [{ t: 10, db: 0 }, { t: 20, db: -12 }, { t: 40, db: -12 }];
  ok('a volume line is straight between its points and flat outside them', volAt(line, 0) === 0 && volAt(line, 15) === -6 && volAt(line, 30) === -12 && volAt(line, 99) === -12 && volAt(undefined, 5) === 0);
  const p = newProject();
  p.media = [{ id: 'm', kind: 'sound', name: 'm', frames: 1000, added: '', audio: true }];
  p.tracks.find((t) => t.id === 'a1')!.role = 'voice';
  p.tracks.find((t) => t.id === 'a2')!.role = 'music';
  const mk = (id: string, track: string, start: number, len: number): Clip => ({ id, media: 'm', track, start, in: 0, len, fadeIn: 0, fadeOut: 0 });
  p.clips = [mk('v1', 'a1', 100, 50), mk('v2', 'a1', 160, 40), mk('mus', 'a2', 0, 400)];
  ok('ducking off: the music has no line', !soundPlan(p).find((s) => s.clip.id === 'mus')!.vol && duckLine(p).length === 0);
  p.duck = { on: true, db: -12, attack: 5, release: 12 };
  const d = duckLine(p);
  ok('two voices closer than the ramps stay ducked between them (no pumping)', d.length === 4 && d[0].t === 95 && d[1].t === 100 && d[2].t === 200 && d[3].t === 212);
  const mus = soundPlan(p).find((s) => s.clip.id === 'mus')!, voice = soundPlan(p).find((s) => s.clip.id === 'v1')!;
  ok('the music dips by 12 dB under the voice, ramping down before it and up after it', volAt(mus.vol, 50) === 0 && volAt(mus.vol, 97.5) === -6 && volAt(mus.vol, 150) === -12 && volAt(mus.vol, 206) === -6 && volAt(mus.vol, 300) === 0);
  ok('the voice itself is not ducked', !voice.vol);
  p.clips[2].vol = [{ t: 0, db: -6 }];
  const mus2 = soundPlan(p, 120).find((s) => s.clip.id === 'mus')!;
  ok('a clip\'s own line adds to the ducking, counted from where the piece starts', volAt(mus2.vol, 0) === -18 && volAt(mus2.vol, 280 - 120) === -6);
}

// ---------- frame rate of the plain export (4 Dec 2026) ----------
{
  const p = readProject({ ...newProject(), canvas: { w: 1280, h: 720, fps: 60 } });
  ok('an edit keeps its export frame rate (60), and a strange one is dropped', p.canvas.fps === 60 && readProject({ ...newProject(), canvas: { w: 1280, h: 720, fps: 7 } }).canvas.fps === undefined);
}

// ---------- subtitles (4 Dec 2026) ----------
console.log('\nSubtitles\n');
{
  const srt = '1\n00:00:01,000 --> 00:00:03,500\nHello there\n\n2\n00:00:04,000 --> 00:00:05,000\nGoodnight <i>Ireland</i>\n';
  const items = fromSrt(srt);
  ok('an .srt comes in at 25 frames a second (times, words, tags taken off)', items.length === 2 && items[0].start === 25 && items[0].len === 63 && items[1].text === 'Goodnight Ireland');
  const s = newSubs(); s.items = items;
  ok('and goes out again the same', toSrt(s) === '1\n00:00:01,000 --> 00:00:03,520\nHello there\n\n2\n00:00:04,000 --> 00:00:05,000\nGoodnight Ireland\n');
  ok('an export of part of the edit counts its .srt from where it starts', toSrt(s, 50).startsWith('1\n00:00:00,000 --> 00:00:01,520\nHello there'));
  const w = wordsOf({ id: 'x', start: 0, len: 100, text: 'a bbb' });
  ok('words without times are spread over the line by their letters', w.length === 2 && w[0].t === 0 && Math.abs(w[0].len - 100 * 2 / 6) < 1e-9 && Math.abs(w[1].t + w[1].len - 100) < 1e-9);
  ok('recognised word times are kept', wordsOf({ id: 'x', start: 0, len: 50, text: 'one two', words: [{ t: 0, len: 10, w: 'one' }, { t: 30, len: 20, w: 'two' }] })[1].t === 30);
  s.on = false;
  ok('hidden subtitles show nothing', subAt(s, 30) === null && subAt({ ...s, on: true }, 30)?.text === 'Hello there');
  // automatic subtitles: whisper.cpp's -ojf JSON (tokens with ms offsets, special tokens, words split into pieces)
  const tk = (text: string, a: number, b: number, d = -1) => ({ text, offsets: { from: a, to: b }, id: 1, p: 0.9, t_dtw: d });
  const wj = { transcription: [
    { offsets: { from: 0, to: 3000 }, text: '', tokens: [tk('[_BEG_]', 0, 0), tk(' Hello', 0, 400), tk(' there', 400, 700), tk(',', 700, 720), tk(' wel', 800, 1000), tk('come', 1000, 1200), tk(' to', 1200, 1300), tk(' the', 1300, 1400), tk(' pub', 1400, 1700), tk('.', 1700, 1750), tk(' Grand', 2000, 2400), tk(' day', 2400, 2900), tk('[_TT_150]', 3000, 3000)] },
    { offsets: { from: 5000, to: 6000 }, text: '', tokens: [tk(' [', 5000, 5100), tk('Music', 5100, 5400), tk(']', 5400, 5500)] },
    { offsets: { from: 6000, to: 9000 }, text: '', tokens: 'One two three four five six seven eight'.split(' ').map((x, k) => tk(' ' + x, 6000 + k * 300, 6300 + k * 300, 600 + k * 30)) }] };
  const heard = fromWhisper(wj, 100);
  ok('heard speech: words joined from their pieces, noise like [Music] dropped, a new line after a full stop',
    heard.map((i) => i.text).join('|') === 'Hello there, welcome to the pub.|Grand day|One two three four five six|seven eight');
  ok('heard speech: lines start at the first word (frames from the range start), every word keeps its time',
    heard[0].start === 100 && heard[1].start === 150 && heard[0].words?.[2].w === 'welcome' && heard[0].words?.[2].t === 20 && heard[1].words?.length === 2);
  ok('heard speech: DTW word times are used when there, and no line runs over the next', heard[2].start === 250 && heard[3].start === 295 && heard.every((x, i) => i === 0 || heard[i - 1].start + heard[i - 1].len <= x.start));
}

console.log(`\n${count - fails} of ${count} checks pass.`);
if (fails) process.exit(1);
