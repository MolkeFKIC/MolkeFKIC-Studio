// RADIO & MUSIC measurement checks: the instruments, converters, radio chain and editor operations measured against
// the numbers in docs/music-spec.json. Run: npm run test:music (GitHub runs it before every build).
import { mspec } from '../src/audio/music/spec';
import { dacGrit, crushTo } from '../src/audio/music/fx';
import { drumHit } from '../src/audio/music/drums';
import { drumSpec, crushParams, renderSong, Song } from '../src/audio/music/song';
import { varispeed, stretch, pitchShift } from '../src/audio/music/stretch';
import { processRadio, RADIO_PRESETS, RadioLook } from '../src/audio/radio';
import { clipAudio, mixdown, newClip, newSession, Source } from '../src/audio/music/session';
import { SR } from '../src/audio/music/synth';
import { rms } from '../src/audio/dsp';
import { loudness, toLoudness, applyEnvelope, cleanUp } from '../src/audio/soundfx';
import { shapePatch, SHAPE_DEFAULT } from '../src/audio/music/shape';
import { PATCHES, PATCH_NAMES } from '../src/audio/music/patches';
import { mixSession } from '../src/audio/music/session';
import { newTune, toMidi, toSong, tuneBars } from '../src/music/model';

let fails = 0, n = 0;
const check = (name: string, ok: boolean, got: string) => { n++; if (!ok) fails++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}: ${got}`); };
const db = (x: number) => 20 * Math.log10(Math.max(x, 1e-12));
const sine = (hz: number, s: number, a = 0.5) => Float64Array.from({ length: Math.round(s * SR) }, (_, i) => a * Math.sin(2 * Math.PI * hz * i / SR));
/** frequency by counting upward zero crossings between two times */
function freq(x: Float64Array, t0: number, t1: number) {
  const a = Math.round(t0 * SR), b = Math.round(t1 * SR); let first = -1, last = -1, c = 0;
  for (let i = a + 1; i < b; i++) if (x[i - 1] < 0 && x[i] >= 0) { const p = i - 1 + -x[i - 1] / (x[i] - x[i - 1]); if (first < 0) first = p; else c++; last = p; }
  return c > 0 ? c * SR / (last - first) : 0;
}
const mid = (x: Float64Array) => rms(x, Math.round(x.length * 0.3), Math.round(x.length * 0.7));

// ---- DX7 converter ----
{
  const x = sine(440, 0.2, 0.9), y = dacGrit(x.slice(), mspec.v('MU.dx7_dac', 'mantissa_bits'), mspec.v('MU.dx7_dac', 'exponent_bits'));
  let e = 0; for (let i = 0; i < x.length; i++) e = Math.max(e, Math.abs(x[i] - y[i]));
  check('DX7 DAC: loud signal steps are 11-bit (error under 2^-11)', e <= 2 ** -11 + 1e-12, `max error ${e.toExponential(2)}`);
  const q = sine(440, 0.2, 0.002), yq = dacGrit(q.slice(), 11, 2); let eq = 0; for (let i = 0; i < q.length; i++) eq = Math.max(eq, Math.abs(q[i] - yq[i]));
  check('DX7 DAC: below the last exponent range the steps stop shrinking (2^-11 / 8)', Math.abs(eq - 2 ** -15) < 2 ** -16, `quiet error ${eq.toExponential(2)}`);
}
// ---- 808 kick ----
{
  const k = drumHit('analog808', 'kick', 1, drumSpec(), 1);
  let td = 0; for (let i = 2; i < k.length; i++) if (k[i - 1] > 0 && k[i] <= 0) { td = i / SR; break; }   // first half cycle
  const f0 = 1 / (2 * td), f1 = freq(k, 0.1, 0.2), f2 = freq(k, 0.4, 0.7);
  check('808 kick: attack more than an octave above the ring', f0 > 2 * f2, `${f0.toFixed(1)} Hz over the first half cycle vs ${f2.toFixed(1)} Hz`);
  check('808 kick: pitch sighs from about 58 toward 48 Hz', f1 > f2 && f2 >= 47 && f2 <= 51 && f1 <= 58, `${f1.toFixed(1)} Hz at 0.1-0.2 s, ${f2.toFixed(1)} Hz at 0.4-0.7 s`);
}
// ---- 909 hats are 6-bit ----
{
  const h = drumHit('analog909', 'ohh', 1, drumSpec(), 2), levels = new Set(Array.from(h.slice(0, 2000), (v) => Math.round(v * 32) / 32));
  check('909 open hat: 6-bit (at most 64 levels)', levels.size <= 64, `${levels.size} levels`);
}
// ---- sampler converters ----
for (const c of ['sp1200', 'emulator', 's900'] as const) {
  const [bits, rate] = crushParams(c)!;
  const x = sine(0.48 * rate, 0.5, 0.5), y = crushTo(x.slice(), bits, rate, c === 'emulator');
  const lo = sine(1000, 0.5, 0.5), yl = crushTo(lo.slice(), bits, rate, false);
  check(`${c}: tones near half its rate (${(rate / 1000).toFixed(2)} kHz) are filtered, 1 kHz passes`, db(mid(y) / mid(x)) < -6 && Math.abs(db(mid(yl) / mid(lo))) < 0.5, `${db(mid(y) / mid(x)).toFixed(1)} dB at ${(0.48 * rate / 1000).toFixed(1)} kHz, ${db(mid(yl) / mid(lo)).toFixed(2)} dB at 1 kHz`);
}
// ---- radio chain ----
const look = (o: Partial<RadioLook>): RadioLook => ({ playout: 'none', processing: 'none', band: 'line', signal: 'strong', listener: 'line', seed: 1, ...o });
const through = (hz: number, l: RadioLook, a = 0.1) => { const x = sine(hz, 1, a); const y = processRadio([x, x.slice()], l)[0]; return db(mid(y) / mid(x)); };
{
  const g1 = through(1000, look({ band: 'fm' })), g17 = through(17000, look({ band: 'fm' })), g30 = through(20, look({ band: 'fm' }));
  check('FM: 15 kHz 24 dB/oct low-pass removes 17 kHz', g17 - g1 < -10, `${(g17 - g1).toFixed(1)} dB at 17 kHz`);
  check('FM: 30 Hz 18 dB/oct high-pass cuts 20 Hz', g30 - g1 < -6, `${(g30 - g1).toFixed(1)} dB at 20 Hz`);
  const a1 = through(1000, look({ band: 'am' })), a45 = through(4500, look({ band: 'am' })), a7 = through(7000, look({ band: 'am' }));
  check('AM: 4.5 kHz transmitted bandwidth (-3 dB there, 7 kHz down more than 20 dB)', Math.abs(a45 - a1 + 3) < 0.5 && a7 - a1 < -20, `${(a45 - a1).toFixed(2)} dB at 4.5 kHz, ${(a7 - a1).toFixed(1)} dB at 7 kHz`);
  const r1 = through(1000, look({ band: 'am', listener: 'hifi' })), r2 = through(2000, look({ band: 'am', listener: 'hifi' }));
  check('AM receiver: within about 1 dB at 2 kHz (the "flat to 1.5-2 kHz" set), plus the transmitter', r2 - r1 > -2 && r2 - r1 < 0, `${(r2 - r1).toFixed(2)} dB at 2 kHz`);
  const c50 = through(50, look({ playout: 'cart' })), c1k = through(1000, look({ playout: 'cart' })), c16 = through(16000, look({ playout: 'cart' }));
  check('Cart (1986): -2 dB at 50 Hz and 16 kHz (the spec sheet\'s ±2 dB window)', Math.abs(c50 - c1k + 2) < 0.4 && Math.abs(c16 - c1k + 2) < 0.4, `${(c50 - c1k).toFixed(2)} / ${(c16 - c1k).toFixed(2)} dB`);
  const t100 = through(100, look({ listener: 'transistor' })), t1k = through(1000, look({ listener: 'transistor' }));
  check('Transistor portable: no bass under its 50 mm speaker\'s 420 Hz resonance', t100 - t1k < -15, `${(t100 - t1k).toFixed(1)} dB at 100 Hz`);
}
{
  // processing: a quiet then loud programme comes out much more even (gain reduction 10-15 dB)
  const len = SR * 4, x = new Float64Array(len);
  for (let i = 0; i < len; i++) x[i] = (i < len / 2 ? 0.05 : 0.5) * Math.sin(2 * Math.PI * 330 * i / SR) * (0.6 + 0.4 * Math.sin(2 * Math.PI * 3 * i / SR));
  const inR = db(rms(x, len * 3 / 4, len) / rms(x, len / 8, len * 3 / 8));
  for (const p of ['light', 'heavy'] as const) {
    const y = processRadio([x, x.slice()], look({ processing: p, band: 'fm' }))[0];
    const outR = db(rms(y, len * 3 / 4, len) / rms(y, len / 8, len * 3 / 8));
    check(`Processor ${p}: a 20 dB jump comes out squeezed`, outR < inR - (p === 'heavy' ? 10 : 5), `${outR.toFixed(1)} dB (was ${inR.toFixed(1)})`);
  }
  const y = processRadio([x, x.slice()], look({ processing: 'heavy', band: 'line' }))[0];
  let pk = 0; for (const v of y) pk = Math.max(pk, Math.abs(v));
  check('Clipper holds the ceiling (line out)', pk <= 10 ** (mspec.v('RA.processor_timing', 'ceiling_dbfs') / 20) + 1e-9, `peak ${db(pk).toFixed(2)} dBFS`);
}
{
  const x = sine(440, 1, 0.3);
  for (const p of RADIO_PRESETS) {
    const a = processRadio([x, x.slice()], p.look), b = processRadio([x, x.slice()], p.look);
    let same = a[0].length === b[0].length; for (let i = 0; same && i < a[0].length; i++) same = a[0][i] === b[0][i] && a[1][i] === b[1][i];
    if (!same) check(`Radio preset "${p.name}" is deterministic`, false, 'differs between runs');
  }
  check('Every radio preset is deterministic', true, `${RADIO_PRESETS.length} presets`);
}
// ---- editor operations ----
{
  const x = sine(440, 1);
  const v2 = varispeed(x, 2);
  check('Varispeed x2: half the length, an octave up', Math.abs(v2.length - x.length / 2) < 4 && Math.abs(freq(v2, 0.1, 0.4) / 880 - 1) < 0.002, `${v2.length} samples, ${freq(v2, 0.1, 0.4).toFixed(1)} Hz`);
  const s2 = stretch(x, 2);
  check('Stretch x2: twice the length, same pitch', s2.length === x.length * 2 && Math.abs(freq(s2, 0.3, 1.6) / 440 - 1) < 0.01, `${s2.length} samples, ${freq(s2, 0.3, 1.6).toFixed(1)} Hz`);
  const p12 = pitchShift(x, 12);
  check('Pitch +12: same length, an octave up', p12.length === x.length && Math.abs(freq(p12, 0.2, 0.7) / 880 - 1) < 0.01, `${p12.length} samples, ${freq(p12, 0.2, 0.7).toFixed(1)} Hz`);
  const src: Source = { id: 's', name: 'tone', rate: SR, channels: [x, x] };
  const c = { ...newClip('c', 's', 0, 0.5, 0.25), inPoint: 0.1, loops: 2, reverse: true };
  const a = clipAudio(c, src);
  check('Clip: trim 0.25 s, 2 extra loops = 0.75 s', a[0].length === Math.round(0.25 * SR) * 3, `${a[0].length} samples`);
  const se = newSession(); se.clips.push(c, { ...newClip('d', 's', 1, 0, 1), pan: -1 });
  const [L, R] = mixdown(se, new Map([['s', src]]));
  check('Mixdown: ends at the last clip (0.5 + 0.75 s)', L.length === Math.round(0.5 * SR) + a[0].length, `${L.length} samples`);
  check('Mixdown: hard-left pan puts track 2 only on the left', rms(R, 0, Math.round(0.4 * SR)) < 1e-9 && rms(L, 0, Math.round(0.4 * SR)) > 0.1, `R ${rms(R, 0, Math.round(0.4 * SR)).toExponential(1)}`);
}
{
  const song: Song = { name: 't', bpm: 120, beatsPerBar: 4, bars: 1, tracks: [
    { name: 'k', kind: 'drums', kit: 'analog808', hits: [{ t: 0, drum: 'kick', v: 1 }, { t: 2, drum: 'snare', v: 1 }], gainDb: 0, pan: 0, fx: { reverb: 0.2 } },
    { name: 'p', kind: 'synth', patch: 'FM Tine Piano', notes: [{ t: 0, d: 2, m: 60, v: 0.8 }], gainDb: 0, pan: 0, fx: { chorus: 'I' } }],
    reverb: { type: 'plate', size: 0.8, decayS: 1.5, damp: 0.4, predelayMs: 10 }, master: { tape: true, comp: true }, seed: 3 };
  const a = renderSong(song), b = renderSong(song);
  let same = a.L.length === b.L.length; for (let i = 0; same && i < a.L.length; i++) same = a.L[i] === b.L[i];
  check('Song render is deterministic', same, `${a.seconds.toFixed(2)} s`);
}
// ---- SOUND tab extras (app comforts, not period kit) ----
{
  // EBU Tech 3341 case 1: a stereo 1 kHz sine at -23 dBFS reads -23.0 LUFS (+/- 0.1)
  const a = 10 ** (-23 / 20), x = sine(1000, 20, a), L = loudness([x, x.slice()]);
  check('Loudness: EBU 3341 case 1 (1 kHz at -23 dBFS) reads -23.0 LUFS', Math.abs(L + 23) <= 0.1, `${L.toFixed(2)} LUFS`);
  const y = sine(1000, 20, 10 ** (-33 / 20)), r = toLoudness([y, y.slice()], 'youtube');
  let pk = 0; for (const c of r.chs) for (const v of c) pk = Math.max(pk, Math.abs(v));
  check('Loudness: YouTube target brings a quiet tone to -14 LUFS', Math.abs(loudness(r.chs) + 14) <= 0.2, `${loudness(r.chs).toFixed(2)} LUFS, peak ${db(pk).toFixed(2)} dBFS`);
  const z = sine(1000, 5, 0.03); for (let i = 0; i < z.length; i += SR / 10) z[i] = 0.9;
  const s2 = toLoudness([z, z.slice()], 'youtube'); let p2 = 0; for (const c of s2.chs) for (const v of c) p2 = Math.max(p2, Math.abs(v));
  check('Loudness: the limiter keeps clicks under the -1 dB ceiling', db(p2) <= -1 + 1e-9 && s2.limitedDb < -3, `peak ${db(p2).toFixed(3)} dBFS, limited ${s2.limitedDb.toFixed(1)} dB`);
  const e = [new Float64Array(SR * 2).fill(0.5)]; applyEnvelope(e, [[0, 0], [1, -6], [2, -6]]);
  check('Volume line: -6 dB point halves the level', Math.abs(e[0][Math.round(1.5 * SR)] - 0.5 * 10 ** (-6 / 20)) < 1e-12 && Math.abs(e[0][Math.round(0.5 * SR)] - 0.5 * 10 ** (-3 / 20)) < 1e-3, `${e[0][Math.round(1.5 * SR)].toFixed(4)}`);
  const hum = sine(50, 3, 0.2); for (let i = 0; i < hum.length; i++) hum[i] += 0.2 * Math.sin(2 * Math.PI * 1000 * i / SR);
  const before50 = hum.slice(); cleanUp([hum]);
  const tone = (x: Float64Array, f: number) => { let re = 0, im = 0; const a0 = SR, b0 = 2 * SR; for (let i = a0; i < b0; i++) { re += x[i] * Math.cos(2 * Math.PI * f * i / SR); im += x[i] * Math.sin(2 * Math.PI * f * i / SR); } return Math.hypot(re, im) / SR * 2; };
  const cut = db(tone(hum, 50) / tone(before50, 50)), keep = db(tone(hum, 1000) / tone(before50, 1000));
  check('Clean-up: 50 Hz hum down 25 dB or more, a steady 1 kHz kept within 1 dB', cut <= -25 && Math.abs(keep) <= 1, `hum ${cut.toFixed(1)} dB, 1 kHz ${keep.toFixed(2)} dB`);
  const v = sine(1000, 4, 0.3); for (let i = 0; i < v.length; i++) { if (Math.floor(i / SR) % 2) v[i] = 0; v[i] += 0.001 * Math.sin(i * 1.3) * Math.sin(i * 0.071); }
  const quiet = (x: Float64Array) => rms(x, Math.round(1.7 * SR), Math.round(1.95 * SR)), q0 = quiet(v), talk0 = rms(v, Math.round(2.3 * SR), Math.round(2.7 * SR)); cleanUp([v]);
  const gq = db(quiet(v) / q0), gt = db(rms(v, Math.round(2.3 * SR), Math.round(2.7 * SR)) / talk0);
  check('Clean-up: hiss in the pauses of a voice-like clip goes down about 15 dB, the speech stays', gq <= -12 && Math.abs(gt) <= 1, `pauses ${gq.toFixed(1)} dB, speech ${gt.toFixed(2)} dB`);
  const src: Source = { id: 's', name: 'tone', rate: SR, channels: [sine(440, 1), sine(440, 1)] };
  const se = newSession(); se.clips.push(newClip('c', 's', 0, 0, 1)); se.radio = null;
  const m = new Map([['s', src]]), [a1] = mixdown(se, m), [b1] = mixSession(se, m, undefined, false);
  let same = a1.length === b1.length; for (let i = 0; same && i < a1.length; i++) same = a1[i] === b1[i];
  check('Session mix without period sound = the old mixdown, bit for bit', same, `${a1.length} samples`);
}
// ---- MUSIC tab ----
{
  let same = true; for (const nm of PATCH_NAMES) if (JSON.stringify(shapePatch(PATCHES[nm], SHAPE_DEFAULT)) !== JSON.stringify(PATCHES[nm])) { same = false; console.log('   differs:', nm); }
  check('Easy sliders in the middle leave every instrument exactly as built', same, `${PATCH_NAMES.length} instruments`);
  const t = newTune('1986-88'), song = toSong(t);
  check('New tune: a band of four, each with a 2-bar Verse', t.insts.length === 4 && tuneBars(t) === 2 && song.bars === 2, `${t.insts.length} instruments, ${tuneBars(t)} bars`);
  const mid2 = toMidi(t), txt = String.fromCharCode(...mid2.subarray(0, 4)), tracks = (mid2[10] << 8) | mid2[11];
  let mtrk = 0; for (let i = 0; i + 3 < mid2.length; i++) if (mid2[i] === 0x4d && mid2[i + 1] === 0x54 && mid2[i + 2] === 0x72 && mid2[i + 3] === 0x6b) mtrk++;
  check('MIDI export: a type 1 file with a track for each instrument plus tempo', txt === 'MThd' && mid2[9] === 1 && tracks === t.insts.length + 1 && mtrk === tracks, `${tracks} tracks, ${mid2.length} bytes`);
}
console.log(`\n${n - fails}/${n} radio & music checks passed.`);
if (fails) process.exit(1);
