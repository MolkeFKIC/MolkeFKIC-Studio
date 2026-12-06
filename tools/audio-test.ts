// AUDIO tab measurement checks: runs test tones through each stage and compares what comes out with the spec
// numbers (docs/audio-chain-spec.json). Like test:chain for the picture. Run: npm run test:audio
import { processAudio, pml, RATE, j17 } from '../src/audio/engine';
import { LOOK_DEFAULT, AudioLook, aspec } from '../src/audio/look';
import { tone } from '../src/audio/signals';
import { rms, dbToGain } from '../src/audio/dsp';
import { writeWav, readWav, Clip } from '../src/audio/wav';
import { createHash } from 'node:crypto';

let fails = 0;
const check = (name: string, got: number, want: number, tol: number, unit = 'dB') => {
  const ok = Math.abs(got - want) <= tol;
  if (!ok) fails++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}: ${got.toFixed(2)} ${unit} (want ${want.toFixed(2)} ± ${tol})`);
};
const yes = (name: string, ok: boolean, detail = '') => { if (!ok) fails++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ': ' + detail : ''}`); };
const db = (x: number) => 20 * Math.log10(x);
const OFF: AudioLook = { ...LOOK_DEFAULT, tape: 'none', transmit: 'line', vcr: 'none', set: 'line', buzz: false, limiter: true };
const look = (o: Partial<AudioLook>) => ({ ...OFF, ...o });
/** level of the steady middle of a processed tone, in dB against its own input */
function gainAt(hz: number, l: AudioLook, dbAboveLineup = 0, seconds = 1.5) {
  const src = tone(hz, seconds, dbAboveLineup), out = processAudio(src, l).clip.channels[0];
  const a = Math.round(0.4 * RATE), b = Math.round((seconds - 0.2) * RATE);
  return db(rms(out, a, b) / rms(src.channels[0], a, b));
}
function silence(seconds = 2): Clip { return { rate: RATE, channels: [new Float64Array(Math.round(seconds * RATE))] }; }
const P = pml();

console.log('AUDIO chain measurement checks\n');
// 0. with every stage off the chain is an exact pass-through
{
  const src = tone(997, 0.5, -3), out = processAudio(src, OFF).clip.channels[0];
  let same = out.length === src.channels[0].length; for (let i = 0; same && i < out.length; i++) same = out[i] === src.channels[0][i];
  yes('every stage off = bit-exact pass-through', same);
}
// 1. FM transmitter + receiver
const fm = look({ transmit: 'fm', reception: 'good', limiter: false });
check('FM: 100 Hz against 1 kHz (flat in band)', gainAt(100, fm) - gainAt(1000, fm), 0, 0.3);
check('FM: 10 kHz against 1 kHz (pre/de-emphasis cancel)', gainAt(10000, fm, -12) - gainAt(1000, fm, -12), 0, 0.3);
check('FM: 15 kHz is the -3 dB point (SC.max_audio)', gainAt(15000, fm, -12) - gainAt(1000, fm, -12), -3, 0.5);
yes('FM: 17 kHz at least 10 dB down', gainAt(17000, fm, -12) - gainAt(1000, fm, -12) < -10);
// limiter: 400 Hz at permitted maximum = 42.7 kHz deviation, under the ±50 kHz limit: untouched
const fmL = look({ transmit: 'fm', reception: 'good', limiter: true });
check('Limiter: 400 Hz at PPM 6 passes (42.7 of 50 kHz)', gainAt(400, fmL, 8), 0, 0.3);
// 10 kHz at PPM 6: pre-emphasis lifts it by |g| = sqrt(1 + (2 pi 50us 10k)^2), so the limiter must take off the excess
const lift = db(Math.sqrt(1 + (2 * Math.PI * 50e-6 * 10000) ** 2)), excess = lift - aspec.num('SC.full_deviation_db');
check('Limiter: 10 kHz at PPM 6 is pulled down by the pre-emphasis excess', gainAt(10000, fmL, 8), -excess, 1.0);
// hiss
{ const o = processAudio(silence(), look({ transmit: 'fm', reception: 'fringe' })).clip.channels[0];
  check('FM fringe hiss below full deviation (SE.reception_snr)', db(rms(o, RATE / 2) / (P.peak * dbToGain(aspec.num('SC.full_deviation_db')) / Math.SQRT2)), -aspec.v('SE.reception_snr', 'fringe'), 0.5); }
// 2. NICAM
const ni = look({ transmit: 'nicam' });
check('NICAM: 1 kHz line-up level unchanged', gainAt(1000, ni), 0, 0.1);
check('NICAM: 100 Hz flat', gainAt(100, ni), 0, 0.2);
check('NICAM: 14 kHz flat (15 kHz band)', gainAt(14000, ni, -10), 0, 0.5);
yes('NICAM: 15.8 kHz cut by the anti-alias filter (> 20 dB down)', gainAt(15800, ni, -10) < -20);
{ // near-instantaneous companding: 10 coded bits, but the error stays about as far below the signal at every level
  // (plain 10-bit would lose 6 dB of S/N for every 6 dB quieter)
  const snr = (lv: number) => { const src = tone(1000, 1, lv), out = processAudio(src, ni).clip.channels[0];
    let e = 0, s = 0; for (let i = RATE / 4; i < RATE * 0.8; i++) { const d = out[i] - src.channels[0][i]; e += d * d; s += src.channels[0][i] ** 2; }
    return 10 * Math.log10(s / e); };
  const a = snr(0), b = snr(-18);
  yes('NICAM: coding S/N at line-up above 50 dB', a > 50, `${a.toFixed(1)} dB`);
  yes('NICAM: 18 dB quieter keeps its S/N (companded, within 6 dB)', Math.abs(a - b) < 6, `${b.toFixed(1)} dB`);
}
{ // the J.17 filter as built at 32 kHz against Table 1/J.17 (tolerance ± 0.25 dB)
  // the built filter is scaled to 0 dB at 800 Hz, so compare differences from 800 Hz with the table's
  const fs = RATE, pre = j17(fs, false);
  const gain = (f: number) => { const x = new Float64Array(fs); for (let i = 0; i < fs; i++) x[i] = Math.sin(2 * Math.PI * f * i / fs); pre(x); return db(rms(x, fs / 2) * Math.SQRT2); };
  const g800 = gain(800);
  for (const [f, key] of [[2000, 'loss_2khz'], [4000, 'loss_4khz'], [10000, 'loss_10khz']] as const)
    check(`J.17 loss at ${f} Hz against 800 Hz (Table 1/J.17)`, aspec.v('SD.j17', 'loss_800hz') - (gain(f) - g800), aspec.v('SD.j17', key), aspec.v('SD.j17', 'tolerance_db'));
  check('J.17 0 dB at 800 Hz (alignment)', g800, 0, 0.05);
}
// 3. VHS linear SP
const vs = look({ vcr: 'linear-sp' });
check('VHS linear SP: 50 Hz is -3 dB (SF.vhs_linear)', gainAt(50, vs, 0, 2) - gainAt(1000, vs), -3, 0.6);
check('VHS linear SP: 8 kHz is -3 dB (SF.vhs_linear)', gainAt(8000, vs, -10) - gainAt(1000, vs, -10), -3, 0.6);
{ const o = processAudio(silence(), vs).clip.channels[0];
  check('VHS linear SP: hiss = 45 dB below the saturation point', db(rms(o, RATE / 2) / P.rms), aspec.v('SF.tape_character', 'saturation_db') - aspec.v('SF.vhs_linear', 'range_db'), 0.5); }
// 4. VHS Hi-Fi
const hf = look({ vcr: 'hifi' });
check('VHS Hi-Fi: 1 kHz line-up through the compander', gainAt(1000, hf), 0, 0.5);
check('VHS Hi-Fi: 20 Hz to 1 kHz', gainAt(20, hf, 0, 3) - gainAt(1000, hf), -3, 1.0);
check('VHS Hi-Fi: 15 kHz flat', gainAt(15000, hf, -10) - gainAt(1000, hf, -10), 0, 0.6);
check('VHS Hi-Fi: 20 kHz is -3 dB', gainAt(20000, hf, -10) - gainAt(1000, hf, -10), -3, 1.0);
{ const o = processAudio(silence(3), hf).clip.channels[0];
  const hiss = aspec.v('SF.tape_character', 'saturation_db') - aspec.v('SF.hifi', 'range_db'), sw = -aspec.v('SF.hifi_extras', 'switch_db');
  check('VHS Hi-Fi: idle hiss (80 dB range) + head-switch buzz', db(rms(o, RATE) / P.rms), db(Math.hypot(dbToGain(hiss), dbToGain(sw))), 1.0); }
// 5. intercarrier buzz on silence (with hiss): the two add as powers
{ const l = look({ transmit: 'fm', reception: 'good', buzz: true }), o = processAudio(silence(), l).clip.channels[0];
  const hiss = P.peak * dbToGain(aspec.num('SC.full_deviation_db')) / Math.SQRT2 * dbToGain(-aspec.v('SE.reception_snr', 'good'));
  const buzz = P.rms * dbToGain(-aspec.num('SE.buzz_level'));
  check('Buzz + hiss on silence', db(rms(o, RATE / 2)), db(Math.hypot(hiss, buzz)), 0.5);
  // its period is a field: 1/50 s
  let best = 0, at = 0; const a = RATE / 2, n = RATE;
  for (let lag = 600; lag < 1400; lag++) { let s = 0; for (let i = a; i < a + n - lag; i++) s += o[i] * o[i + lag]; if (s > best) { best = s; at = lag; } }
  check('Buzz repeats every field (SE.buzz_shape)', RATE / at, aspec.num('SE.buzz_shape'), 0.1, 'Hz');
}
// 6. the same input gives the same file, and WAV in/out round trip
{ const pr = LOOK_DEFAULT, src = tone(440, 0.5, 0);
  const h = () => createHash('sha256').update(writeWav(processAudio(src, pr).clip)).digest('hex');
  yes('Deterministic: two runs, same bytes', h() === h());
  const back = readWav(writeWav(src, 24));
  let worst = 0; for (let i = 0; i < back.channels[0].length; i++) worst = Math.max(worst, Math.abs(back.channels[0][i] - src.channels[0][i]));
  yes('WAV 24-bit round trip within one step', worst <= 1 / 8388608 + 1e-12);
  const s441: Clip = { rate: 44100, channels: [tone(1000, 1, 0).channels[0].slice(0, 44100)] };
  yes('44.1 kHz files come in at 48 kHz', processAudio(s441, OFF).clip.rate === 48000 && Math.abs(processAudio(s441, OFF).clip.channels[0].length - 48000) <= 1);
}
console.log(fails ? `\n${fails} check(s) FAILED` : '\nAll audio checks passed.');
process.exit(fails ? 1 : 0);
