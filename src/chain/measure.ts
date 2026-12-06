// TV Chain: the M1 "done" test. Colour bars go through the PAL encoder (stage H) and back through the decoder,
// and every number is measured off the signal itself, then checked against BT.470 (via the spec table).
// Where BT.470 gives no tolerance, the check says "our tolerance" so nobody mistakes it for the standard's.
import { SpecTable } from './spec';
import { ChainSettings, defaults } from './settings';
import { encode, decode, palConsts, lineOf, phase, Composite, F601 } from './pal';
import { colourBars, barCentre, BAR_NAMES } from './signals';

export interface Check { name: string; measured: number; target: number; tol: number; unit: string; basis: string; pass: boolean }

const check = (name: string, measured: number, target: number, tol: number, unit: string, basis: string): Check =>
  ({ name, measured: +measured.toFixed(6), target, tol, unit, basis, pass: Math.abs(measured - target) <= tol });

/** Find where `a` crosses `level` going from index i0 to i1 (linear interpolation), in fractional samples. */
function crossing(a: ArrayLike<number>, level: number, i0: number, i1: number): number {
  for (let i = i0; i < i1; i++) {
    const x = a[i] - level, y = a[i + 1] - level;
    if (x === 0) return i;
    if ((x < 0) !== (y < 0)) return i + x / (x - y);
  }
  return NaN;
}

export function barsTest(s: SpecTable): { checks: Check[]; decoded: { level: number; bars: { name: string; in: number[]; out: number[] }[] }[] } {
  const set: ChainSettings = defaults(s, 'studio');
  const p = palConsts(s);
  const checks: Check[] = [];
  const bt = 'BT.470 (spec)';
  const ours = 'our tolerance (BT.470 gives none)';

  const c100: Composite = encode(colourBars(100), s, set);
  const row = 101, line = c100.lines[row];
  const { abs, s: sw } = lineOf(row, 0);
  const idx = (t: number) => (t - p.t0) * p.fs;
  const barI = (k: number) => idx(p.tA + barCentre(k) / F601);

  // levels
  const mean = (i0: number, i1: number) => { let a = 0; for (let i = i0; i < i1; i++) a += line[i]; return a / (i1 - i0); };
  const w = 24; // 24 samples = 6 subcarrier cycles: chroma averages out exactly
  checks.push(check('White bar level', mean(Math.round(barI(0)) - w / 2, Math.round(barI(0)) + w / 2), 1, 0.01, '× white', ours));
  checks.push(check('Black bar level', mean(Math.round(barI(7)) - w / 2, Math.round(barI(7)) + w / 2), 0, 0.01, '× white', ours));
  checks.push(check('Sync tip', mean(Math.round(idx(1e-6)), Math.round(idx(3.5e-6))), p.sync, 0.01, '× white', ours + '; 300 mV of 700'));

  // sync width at half amplitude
  const half = p.sync / 2;
  const sw0 = crossing(line, half, 0, Math.round(idx(1e-6))), sw1 = crossing(line, half, Math.round(idx(2e-6)), Math.round(idx(6e-6)));
  checks.push(check('Line sync width (half amplitude)', (sw1 - sw0) / p.fs * 1e6, s.v('H.line_timing', 'sync_us'), s.v('H.line_timing', 'sync_tol_us'), 'µs', bt));

  // burst: envelope from the 4-sample (one cycle) quadrature sum, start at half amplitude, cycles = width / period
  const env = new Float32Array(p.n);
  for (let i = 2; i < p.n - 2; i++) {
    let a = 0, b = 0;
    for (let k = -2; k < 2; k++) { const ph = phase(p, abs, i + k); a += line[i + k] * Math.sin(ph); b += line[i + k] * Math.cos(ph); }
    env[i] = Math.hypot(a, b) / 2;
  }
  const bMid = Math.round(idx(p.burstStart + 1.1e-6));
  const bAmp = env[bMid];
  const bs = crossing(env, bAmp / 2, Math.round(idx(5.0e-6)), bMid), be = crossing(env, bAmp / 2, bMid, Math.round(idx(9.5e-6)));
  checks.push(check('Burst start (from 0H, half amplitude)', (bs / p.fs + p.t0) * 1e6, s.v('H.burst', 'start_us'), s.v('H.burst', 'start_tol_us'), 'µs', bt));
  checks.push(check('Burst length', (be - bs) / p.fs * p.fsc, s.v('H.burst', 'cycles'), s.v('H.burst', 'cycles_tol'), 'cycles', bt));
  const ampPP = 2 * bAmp, ampTarget = s.v('H.burst', 'amp_num') / s.v('H.burst', 'amp_den');
  checks.push(check('Burst amplitude (peak to peak)', ampPP, ampTarget, ampTarget * s.v('H.burst', 'amp_tol_pct') / 100, '× white', bt + ' (300 mV ±3 %)'));
  // burst phase against +U: demodulate the burst's middle
  const burstVec = (ln: Float32Array, ab: number) => {
    let u = 0, v = 0, i0 = Math.round(idx(p.burstStart + 0.6e-6)), i1 = Math.round(idx(p.burstStart + 1.65e-6));
    i1 = i0 + Math.floor((i1 - i0) / 4) * 4;
    for (let i = i0; i < i1; i++) { const ph = phase(p, ab, i); u += ln[i] * Math.sin(ph); v += ln[i] * Math.cos(ph); }
    return [2 * u / (i1 - i0), 2 * v / (i1 - i0)];
  };
  const [bu, bv] = burstVec(line, abs);
  const bPh = ((Math.atan2(bv, bu) * 180) / Math.PI + 360) % 360;
  checks.push(check(`Burst phase (this line, V-switch ${sw > 0 ? '+' : '−'})`, bPh, sw > 0 ? 135 : 225, 1, '°', ours));

  // subcarrier frequency from the burst's phase drift: lines two apart in time (frame rows 4 apart, same field)
  let sum = 0, cnt = 0;
  const T2 = 2 * p.lineUs * 1e-6, ftrial = 4.4336e6;
  for (let r = 1; r + 4 < 576; r += 2) {
    const ph = (ln: Float32Array, ab: number) => {
      let a = 0, b = 0, i0 = Math.round(idx(p.burstStart + 0.6e-6));
      for (let i = i0; i < i0 + 16; i++) { const t = ab * p.lineUs * 1e-6 + p.t0 + i / p.fs; const q = 2 * Math.PI * ftrial * t; a += ln[i] * Math.sin(q); b += ln[i] * Math.cos(q); }
      return Math.atan2(b, a);
    };
    const A = lineOf(r, 0).abs, Bb = lineOf(r + 4, 0).abs;
    if (Bb - A !== 2) continue;
    let d = ph(c100.lines[r + 4], Bb) - ph(c100.lines[r], A);
    d = ((d + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI;
    sum += d; cnt++;
  }
  const fMeasured = ftrial + (sum / cnt) / (2 * Math.PI * T2);
  checks.push(check('Subcarrier frequency (burst phase drift)', fMeasured, s.num('H.subcarrier_fsc'), s.v('H.subcarrier_fsc', 'tol_hz'), 'Hz', bt));

  // bars: luma, chroma amplitude and phase, and peaks
  const kr = p.kr, kg = p.kg, kb = p.kb;
  const rgbOf = [[1, 1, 1], [1, 1, 0], [0, 1, 1], [0, 1, 0], [1, 0, 1], [1, 0, 0], [0, 0, 1], [0, 0, 0]];
  for (let k = 1; k < 7; k++) {
    const [r, g, b] = rgbOf[k], y = kr * r + kg * g + kb * b, U = p.ku * (b - y), V = p.kv * (r - y);
    const c = Math.round(barI(k)), i0 = c - w / 2, i1 = c + w / 2;
    let u = 0, v = 0, pk = -9;
    for (let i = i0; i < i1; i++) { const ph = phase(p, abs, i); u += line[i] * Math.sin(ph); v += line[i] * Math.cos(ph) * sw; pk = Math.max(pk, line[i]); }
    u *= 2 / w; v *= 2 / w;
    const amp = Math.hypot(u, v), want = Math.hypot(U, V);
    checks.push(check(`${BAR_NAMES[k]} bar chroma amplitude`, amp / want, 1, 0.03, '× theory', ours + '; theory = BT.470 U/V equations'));
    const dph = ((Math.atan2(v, u) - Math.atan2(V, U)) * 180 / Math.PI + 540) % 360 - 180;
    checks.push(check(`${BAR_NAMES[k]} bar chroma phase error`, dph, 0, 2, '°', ours));
    if (k === 1 || k === 2) {
      // 4 fsc samples can miss the crest; the true peak is luma + chroma amplitude, measured
      checks.push(check(`${BAR_NAMES[k]} bar peak with chroma`, mean(i0, i1) + amp, s.v('H.peak_with_chroma', 'peak'), 0.013, '× white', bt + ' (133 %)'));
    }
  }

  // luma/chroma timing: white -> yellow edge. Luma = one-cycle mean, chroma = one-cycle amplitude; 50 % points.
  const lum = new Float32Array(p.n);
  for (let i = 2; i < p.n - 2; i++) lum[i] = (line[i - 2] + line[i - 1] + line[i] + line[i + 1]) / 4;
  const e0 = Math.round(barI(0)), e1 = Math.round(barI(1));
  const yl = (lum[e0] + lum[e1]) / 2, cl = (env[e0] + env[e1]) / 2;
  const ty = crossing(lum, yl, e0, e1), tc = crossing(env, cl, e0, e1);
  const lc = s.row('H.luma_chroma_timing_error').max ?? 50;
  checks.push(check('Luma / chroma timing (white→yellow edge)', ((tc - ty) / p.fs) * 1e9, 0, lc, 'ns', bt + ' (±50 ns)'));

  // encode -> decode round trip (studio monitor decoder, no noise), both bar levels
  const decoded = ([100, 75] as const).map((level) => {
    const out = decode(encode(colourBars(level), s, set), s, set).rgb;
    const a = level / 100, yrow = 300;
    const bars = BAR_NAMES.map((name, k) => {
      // average over 33 samples x 8 rows: the decoder's dot pattern (chroma leaking through the notch) cancels out
      const x = Math.round(barCentre(k)), acc = [0, 0, 0];
      let n = 0;
      for (let y = yrow; y < yrow + 8; y++) for (let dx = -16; dx <= 16; dx++) {
        const i = y * 720 + x + dx; acc[0] += out.r[i]; acc[1] += out.g[i]; acc[2] += out.b[i]; n++;
      }
      const amp = k === 0 ? 1 : a;
      const inp = rgbOf[k].map((q) => q * amp);
      const o = acc.map((q) => +(q / n).toFixed(4));
      return { name, in: inp, out: o };
    });
    for (const bar of bars) {
      const err = Math.max(...bar.out.map((q, j) => Math.abs(q - bar.in[j])));
      checks.push(check(`${level}% ${bar.name} bar after encode + decode (worst of R'G'B')`, err, 0, 0.02, 'error', ours));
    }
    return { level, bars };
  });
  return { checks, decoded };
}
