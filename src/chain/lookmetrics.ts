// TV Chain M5: the look measurements shared with Unity (docs/contracts/measurement-checks.md, section 1). This is a
// line-for-line copy of Unity's Look Lab > Measure Game View (LookLabMeasureWindow.Measure, the game project commit
// 616a627): same 8-bit sRGB input, same float32 arithmetic, same histogram percentiles, same rounding (Unity's
// Mathf.RoundToInt rounds halves to even), so both sides give the same numbers for the same frame.
// Plus the planned metrics deltaE2000Mean / deltaE2000P95 (section 2), defined here first.

/** Metric ids (the keys of a look file's `measurements` and `tolerance.metrics`). */
export const METRIC_IDS = ['pctBelow16', 'yP05', 'yP10', 'yP25', 'yP50', 'yP95', 'labBlackL', 'labMedianL', 'labWhiteL',
  'chromaDark', 'chromaMid', 'chromaBright', 'castShadowA', 'castShadowB', 'castMidA', 'castMidB', 'castHighA', 'castHighB',
  'sharpness576'] as const;
export type MetricId = typeof METRIC_IDS[number];
/** One measured set. `null` = no pixels in that band (Unity shows "-"), not compared. */
export type MetricSet = Record<MetricId, number | null> & { source?: string; frames: number; width: number; height: number };

/** Default tolerances (measurement-checks.md, all stand-ins). */
export const DEFAULT_TOLERANCE: Record<string, { abs?: number; rel?: number; max?: number }> = {
  pctBelow16: { abs: 2 }, yP05: { abs: 3 }, yP10: { abs: 3 }, yP25: { abs: 3 }, yP50: { abs: 3 }, yP95: { abs: 3 },
  labBlackL: { abs: 1.5 }, labMedianL: { abs: 2 }, labWhiteL: { abs: 2 }, chromaDark: { abs: 2 }, chromaMid: { abs: 2 },
  chromaBright: { abs: 2 }, castShadowA: { abs: 1.5 }, castShadowB: { abs: 1.5 }, castMidA: { abs: 1.5 }, castMidB: { abs: 1.5 },
  castHighA: { abs: 1.5 }, castHighB: { abs: 1.5 }, sharpness576: { rel: 0.05 }, deltaE2000Mean: { max: 2 }, deltaE2000P95: { max: 5 },
};

/** The rows Unity's window shows, in its order, for tables and reports. */
export const METRIC_ROWS: [string, MetricId[], number][] = [
  ['% of picture <= 16/255', ['pctBelow16'], 1], ['Y\' 5% / 10% / 25%', ['yP05', 'yP10', 'yP25'], 0], ['Y\' 50% / 95%', ['yP50', 'yP95'], 0],
  ['Lab black / median / white', ['labBlackL', 'labMedianL', 'labWhiteL'], 1], ['Chroma dark / mid / bright', ['chromaDark', 'chromaMid', 'chromaBright'], 1],
  ['Cast shadows a, b', ['castShadowA', 'castShadowB'], 1], ['Cast mids a, b', ['castMidA', 'castMidB'], 1],
  ['Cast highlights a, b', ['castHighA', 'castHighB'], 1], ['Sharpness at 576 lines', ['sharpness576'], 3],
];

export const DEFINITIONS =
  'Y\' = 0.299R + 0.587G + 0.114B on the 8-bit picture. Lab is D65 from sRGB. Black / median / white = Lab L at 1% / 50% / 99%. ' +
  'Chroma = mean Lab chroma for L < 30 (dark), 30-70 (mid), > 70 (bright). Casts = mean a, b of neutral pixels (chroma < 10) ' +
  'with L 5-25, 35-60 and 70-90. Sharpness = mean |Laplacian| / standard deviation of the luma, area-averaged to 576 lines.';

const f = Math.fround;
/** Unity's Mathf.RoundToInt: System.Math.Round on a float, halves to the even neighbour. */
export function roundEven(x: number): number {
  const r = Math.round(x);
  return Math.abs(x % 1) === 0.5 && r % 2 !== 0 ? r - 1 : r;
}
const SRGB_LIN = (() => {
  const t = new Float32Array(256);
  for (let i = 0; i < 256; i++) { const c = f(i / 255); t[i] = c <= f(0.04045) ? f(c / f(12.92)) : f(Math.pow(f(f(c + f(0.055)) / f(1.055)), 2.4)); }
  return t;
})();
const F = (t: number) => t > f(0.008856) ? f(Math.cbrt(t)) : f(f(f(7.787) * t) + f(16 / 116));
const K = { r: f(0.299), g: f(0.587), b: f(0.114) };
const M = [f(0.4124), f(0.3576), f(0.1805), f(0.2126), f(0.7152), f(0.0722), f(0.0193), f(0.1192), f(0.9505)];
const WX = f(0.95047), WZ = f(1.08883);

/** Lab of one 8-bit sRGB pixel, float32 as Unity does it. */
export function lab8(r8: number, g8: number, b8: number): [number, number, number] {
  const r = SRGB_LIN[r8], g = SRGB_LIN[g8], b = SRGB_LIN[b8];
  const x = f(f(f(f(M[0] * r) + f(M[1] * g)) + f(M[2] * b)) / WX);
  const y = f(f(f(M[3] * r) + f(M[4] * g)) + f(M[5] * b));
  const z = f(f(f(f(M[6] * r) + f(M[7] * g)) + f(M[8] * b)) / WZ);
  const fx = F(x), fy = F(y), fz = F(z);
  return [f(f(116 * fy) - 16), f(500 * f(fx - fy)), f(200 * f(fy - fz))];
}

function percentile(hist: Int32Array, n: number, q: number) {
  const target = Math.ceil(f(f(q) * n)); let acc = 0;
  for (let i = 0; i < hist.length; i++) { acc += hist[i]; if (acc >= target) return i; }
  return hist.length - 1;
}

/** Measure an 8-bit RGBA picture (top-down rows; Unity's bottom-up order gives the same numbers). */
export function measure(data: Uint8ClampedArray | Uint8Array, w: number, h: number, source?: string): MetricSet {
  const n = w * h, yHist = new Int32Array(256), lHist = new Int32Array(1001), luma = new Float32Array(n);
  let below16 = 0, cD = 0, cM = 0, cB = 0, nD = 0, nM = 0, nB = 0;
  let sA = 0, sB = 0, mA = 0, mB = 0, hA = 0, hB = 0, sN = 0, mN = 0, hN = 0;
  for (let i = 0; i < n; i++) {
    const r8 = data[i * 4], g8 = data[i * 4 + 1], b8 = data[i * 4 + 2];
    const yv = f(f(f(K.r * r8) + f(K.g * g8)) + f(K.b * b8));
    luma[i] = f(yv / 255);
    if (yv <= 16) below16++;
    yHist[Math.min(255, Math.max(0, roundEven(yv)))]++;
    const [L, A, B] = lab8(r8, g8, b8);
    lHist[Math.min(1000, Math.max(0, roundEven(f(L * 10))))]++;
    const C = f(Math.sqrt(f(f(A * A) + f(B * B))));
    if (L < 30) { cD += C; nD++; } else if (L > 70) { cB += C; nB++; } else { cM += C; nM++; }
    if (C < 10) {
      if (L >= 5 && L <= 25) { sA += A; sB += B; sN++; }
      else if (L >= 35 && L <= 60) { mA += A; mB += B; mN++; }
      else if (L >= 70 && L <= 90) { hA += A; hB += B; hN++; }
    }
  }
  const mean = (s: number, k: number) => k > 0 ? f(s / k) : null;
  return {
    source, frames: 1, width: w, height: h,
    pctBelow16: f(f(100 * below16) / n),
    yP05: percentile(yHist, n, 0.05), yP10: percentile(yHist, n, 0.10), yP25: percentile(yHist, n, 0.25),
    yP50: percentile(yHist, n, 0.50), yP95: percentile(yHist, n, 0.95),
    labBlackL: f(percentile(lHist, n, 0.01) / 10), labMedianL: f(percentile(lHist, n, 0.5) / 10), labWhiteL: f(percentile(lHist, n, 0.99) / 10),
    chromaDark: mean(cD, nD), chromaMid: mean(cM, nM), chromaBright: mean(cB, nB),
    castShadowA: mean(sA, sN), castShadowB: mean(sB, sN), castMidA: mean(mA, mN), castMidB: mean(mB, mN),
    castHighA: mean(hA, hN), castHighB: mean(hB, hN),
    sharpness576: sharpness576(luma, w, h),
  };
}

function sharpness576(luma: Float32Array, w: number, h: number) {
  const nh = Math.min(576, h), nw = Math.max(1, roundEven(f(f(w * nh) / h)));
  const img = nh === h && nw === w ? luma : areaResize(luma, w, h, nw, nh);
  let sum = 0, sum2 = 0, lap = 0, cnt = 0;
  for (let i = 0; i < img.length; i++) { sum += img[i]; sum2 += img[i] * img[i]; }
  const m = sum / img.length, std = Math.sqrt(Math.max(0, sum2 / img.length - m * m));
  for (let y = 1; y < nh - 1; y++) for (let x = 1; x < nw - 1; x++) {
    const i = y * nw + x;
    lap += Math.abs(f(f(f(f(f(4 * img[i]) - img[i - 1]) - img[i + 1]) - img[i - nw]) - img[i + nw]));
    cnt++;
  }
  return std > 1e-6 && cnt > 0 ? f(lap / cnt / std) : 0;
}
function areaResize(src: Float32Array, w: number, h: number, nw: number, nh: number) {
  const tmp = new Float32Array(nw * h);
  for (let y = 0; y < h; y++) resample1D(src, y * w, 1, w, tmp, y * nw, 1, nw);
  const dst = new Float32Array(nw * nh);
  for (let x = 0; x < nw; x++) resample1D(tmp, x, nw, h, dst, x, nw, nh);
  return dst;
}
function resample1D(s: Float32Array, sOff: number, sStr: number, sn: number, d: Float32Array, dOff: number, dStr: number, dn: number) {
  const scale = sn / dn;
  for (let j = 0; j < dn; j++) {
    const x0 = j * scale, x1 = (j + 1) * scale; let acc = 0;
    for (let i = Math.floor(x0); i < Math.ceil(x1) && i < sn; i++) { const wgt = Math.min(i + 1, x1) - Math.max(i, x0); if (wgt > 0) acc += wgt * s[sOff + i * sStr]; }
    d[dOff + j * dStr] = acc / (x1 - x0);
  }
}

/** Average a folder's sets (each metric over the frames where it is defined), as Unity's "Reference folder". */
export function average(list: MetricSet[], source?: string): MetricSet {
  const out = { source, frames: list.length, width: list[0].width, height: list[0].height } as MetricSet;
  for (const id of METRIC_IDS) {
    const v = list.map((m) => m[id]).filter((x): x is number => x !== null && !Number.isNaN(x));
    out[id] = v.length ? f(v.reduce((a, b) => a + b, 0) / v.length) : null;
  }
  return out;
}

/** Pass or fail of one metric against a target (measurement-checks.md "Tolerances"). */
export function within(id: string, value: number | null, target: number | null, tol = DEFAULT_TOLERANCE[id]) {
  if (value === null || tol === undefined) return null;
  if (tol.max !== undefined) return value <= tol.max;
  if (target === null) return null;
  if (tol.abs !== undefined) return Math.abs(value - target) <= tol.abs;
  if (tol.rel !== undefined) return Math.abs(value - target) <= tol.rel * Math.abs(target);
  return null;
}

// ---------- planned metrics (section 2), defined here first ----------

/** CIEDE2000 (Sharma, Wu and Dalal 2005, kL = kC = kH = 1) between two Lab colours, in double precision. */
export function deltaE2000(L1: number, a1: number, b1: number, L2: number, a2: number, b2: number) {
  const rad = Math.PI / 180, C1 = Math.hypot(a1, b1), C2 = Math.hypot(a2, b2), Cm = (C1 + C2) / 2;
  const G = 0.5 * (1 - Math.sqrt(Cm ** 7 / (Cm ** 7 + 25 ** 7)));
  const a1p = (1 + G) * a1, a2p = (1 + G) * a2, C1p = Math.hypot(a1p, b1), C2p = Math.hypot(a2p, b2);
  const hp = (a: number, b: number) => { if (a === 0 && b === 0) return 0; const h = Math.atan2(b, a) / rad; return h < 0 ? h + 360 : h; };
  const h1p = hp(a1p, b1), h2p = hp(a2p, b2);
  const dLp = L2 - L1, dCp = C2p - C1p;
  let dhp = 0;
  if (C1p * C2p !== 0) { dhp = h2p - h1p; if (dhp > 180) dhp -= 360; else if (dhp < -180) dhp += 360; }
  const dHp = 2 * Math.sqrt(C1p * C2p) * Math.sin(dhp * rad / 2);
  const Lmp = (L1 + L2) / 2, Cmp = (C1p + C2p) / 2;
  let hmp = h1p + h2p;
  if (C1p * C2p !== 0) { if (Math.abs(h1p - h2p) > 180) hmp += h1p + h2p < 360 ? 360 : -360; hmp /= 2; }
  const T = 1 - 0.17 * Math.cos((hmp - 30) * rad) + 0.24 * Math.cos(2 * hmp * rad) + 0.32 * Math.cos((3 * hmp + 6) * rad) - 0.20 * Math.cos((4 * hmp - 63) * rad);
  const dTh = 30 * Math.exp(-(((hmp - 275) / 25) ** 2));
  const Rc = 2 * Math.sqrt(Cmp ** 7 / (Cmp ** 7 + 25 ** 7));
  const Sl = 1 + (0.015 * (Lmp - 50) ** 2) / Math.sqrt(20 + (Lmp - 50) ** 2), Sc = 1 + 0.045 * Cmp, Sh = 1 + 0.015 * Cmp * T;
  const Rt = -Math.sin(2 * dTh * rad) * Rc;
  return Math.sqrt((dLp / Sl) ** 2 + (dCp / Sc) ** 2 + (dHp / Sh) ** 2 + Rt * (dCp / Sc) * (dHp / Sh));
}

/** deltaE2000Mean and deltaE2000P95: per-pixel CIEDE2000 between two same-size 8-bit sRGB pictures (Lab as in
 *  section 1); P95 = the value at the ceil(0.95 N)-th smallest. */
export function deltaE(a: Uint8ClampedArray | Uint8Array, b: Uint8ClampedArray | Uint8Array, w: number, h: number) {
  const n = w * h, d = new Float64Array(n);
  let s = 0;
  for (let i = 0; i < n; i++) {
    const p = lab8(a[i * 4], a[i * 4 + 1], a[i * 4 + 2]), q = lab8(b[i * 4], b[i * 4 + 1], b[i * 4 + 2]);
    d[i] = deltaE2000(p[0], p[1], p[2], q[0], q[1], q[2]); s += d[i];
  }
  d.sort();
  return { deltaE2000Mean: s / n, deltaE2000P95: d[Math.max(0, Math.ceil(0.95 * n) - 1)] };
}

/** A plain-text report like Unity's "Copy report", one column per set. */
export function report(sets: MetricSet[], title: string): string {
  const fmt = (v: number | null, dp: number) => v === null ? '-' : v.toFixed(dp);
  const lines = [title, ['Metric'.padEnd(30), ...sets.map((s) => s.source ?? '')].join(' | ')];
  for (const [label, ids, dp] of METRIC_ROWS) lines.push([label.padEnd(30), ...sets.map((s) => ids.map((id) => fmt(s[id], dp)).join(label.startsWith('Cast') ? ', ' : ' / '))].join(' | '));
  lines.push(['Size (frames)'.padEnd(30), ...sets.map((s) => `${s.width} x ${s.height} (${s.frames})`)].join(' | '));
  lines.push('', DEFINITIONS);
  return lines.join('\n');
}
