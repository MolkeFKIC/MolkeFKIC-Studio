// PRINT LAB: the two kinds of lettering the processes draw themselves:
//  - seven-segment digits, as on a camera's quartz date back (the LCD that burns the date onto the film)
//  - a plain 5 x 7 dot-matrix alphabet, as a fax machine prints its header line (the TTI)

// segments a..g (a top, b top-right, c bottom-right, d bottom, e bottom-left, f top-left, g middle)
const SEG: Record<string, string> = {
  '0': 'abcdef', '1': 'bc', '2': 'abdeg', '3': 'abcdg', '4': 'bcfg', '5': 'acdfg', '6': 'acdefg', '7': 'abc', '8': 'abcdefg', '9': 'abcdfg', '-': 'g',
};

/** Draw seven-segment text, right-aligned so its bottom-right corner is at (right, bottom); h = digit height in px. */
export function drawSegments(m: Float32Array, w: number, h: number, text: string, right: number, bottom: number, hpx: number) {
  const dw = hpx * 0.55, gap = hpx * 0.32, t = Math.max(1, hpx * 0.14);
  const adv = (ch: string) => (ch === ' ' ? dw * 0.6 : ch === "'" ? dw * 0.45 : dw + gap);
  let x = right - [...text].reduce((s, c) => s + adv(c), 0);
  const top = bottom - hpx;
  const bar = (x0: number, y0: number, x1: number, y1: number) => {
    for (let y = Math.floor(y0); y <= Math.ceil(y1); y++) for (let xx = Math.floor(x0); xx <= Math.ceil(x1); xx++) {
      if (xx < 0 || y < 0 || xx >= w || y >= h) continue;
      const cov = Math.max(0, Math.min(1, Math.min(xx + 1, x1) - Math.max(xx, x0))) * Math.max(0, Math.min(1, Math.min(y + 1, y1) - Math.max(y, y0)));
      m[y * w + xx] = Math.min(1, m[y * w + xx] + cov);
    }
  };
  for (const ch of text) {
    if (ch === "'") { bar(x + dw * 0.1, top, x + dw * 0.1 + t, top + hpx * 0.28); x += adv(ch); continue; }
    const segs = SEG[ch];
    if (segs) {
      const sl = hpx * 0.06; // a slight italic, like the LCDs
      const X = (fx: number, fy: number) => x + fx * dw + (1 - fy / hpx) * sl;
      for (const s of segs) {
        const mid = top + hpx / 2;
        if (s === 'a') bar(X(0.12, 0), top, X(0.88, 0), top + t);
        if (s === 'g') bar(X(0.12, hpx / 2), mid - t / 2, X(0.88, hpx / 2), mid + t / 2);
        if (s === 'd') bar(X(0.12, hpx), bottom - t, X(0.88, hpx), bottom);
        if (s === 'f') bar(X(0, hpx * 0.25), top + t * 0.6, X(0, hpx * 0.25) + t, mid - t * 0.6);
        if (s === 'b') bar(X(1, hpx * 0.25) - t, top + t * 0.6, X(1, hpx * 0.25), mid - t * 0.6);
        if (s === 'e') bar(X(0, hpx * 0.75), mid + t * 0.6, X(0, hpx * 0.75) + t, bottom - t * 0.6);
        if (s === 'c') bar(X(1, hpx * 0.75) - t, mid + t * 0.6, X(1, hpx * 0.75), bottom - t * 0.6);
      }
    }
    x += adv(ch);
  }
}

// 5 x 7 dot-matrix characters: each a list of 7 rows, 5 bits each (bit 4 = left)
const F: Record<string, number[]> = {
  A: [14, 17, 17, 31, 17, 17, 17], B: [30, 17, 17, 30, 17, 17, 30], C: [14, 17, 16, 16, 16, 17, 14], D: [30, 17, 17, 17, 17, 17, 30],
  E: [31, 16, 16, 30, 16, 16, 31], F: [31, 16, 16, 30, 16, 16, 16], G: [14, 17, 16, 23, 17, 17, 15], H: [17, 17, 17, 31, 17, 17, 17],
  I: [14, 4, 4, 4, 4, 4, 14], J: [7, 2, 2, 2, 2, 18, 12], K: [17, 18, 20, 24, 20, 18, 17], L: [16, 16, 16, 16, 16, 16, 31],
  M: [17, 27, 21, 21, 17, 17, 17], N: [17, 17, 25, 21, 19, 17, 17], O: [14, 17, 17, 17, 17, 17, 14], P: [30, 17, 17, 30, 16, 16, 16],
  Q: [14, 17, 17, 17, 21, 18, 13], R: [30, 17, 17, 30, 20, 18, 17], S: [15, 16, 16, 14, 1, 1, 30], T: [31, 4, 4, 4, 4, 4, 4],
  U: [17, 17, 17, 17, 17, 17, 14], V: [17, 17, 17, 17, 17, 10, 4], W: [17, 17, 17, 21, 21, 21, 10], X: [17, 17, 10, 4, 10, 17, 17],
  Y: [17, 17, 10, 4, 4, 4, 4], Z: [31, 1, 2, 4, 8, 16, 31],
  '0': [14, 17, 19, 21, 25, 17, 14], '1': [4, 12, 4, 4, 4, 4, 14], '2': [14, 17, 1, 2, 4, 8, 31], '3': [31, 2, 4, 2, 1, 17, 14],
  '4': [2, 6, 10, 18, 31, 2, 2], '5': [31, 16, 30, 1, 1, 17, 14], '6': [6, 8, 16, 30, 17, 17, 14], '7': [31, 1, 2, 4, 8, 8, 8],
  '8': [14, 17, 17, 14, 17, 17, 14], '9': [14, 17, 17, 15, 1, 2, 12],
  ' ': [0, 0, 0, 0, 0, 0, 0], '.': [0, 0, 0, 0, 0, 12, 12], ':': [0, 12, 12, 0, 12, 12, 0], '-': [0, 0, 0, 31, 0, 0, 0],
  '/': [1, 1, 2, 4, 8, 16, 16], "'": [12, 4, 8, 0, 0, 0, 0], '+': [0, 4, 4, 31, 4, 4, 0], '(': [2, 4, 8, 8, 8, 4, 2], ')': [8, 4, 2, 2, 2, 4, 8],
  '#': [10, 10, 31, 10, 31, 10, 10], ',': [0, 0, 0, 0, 12, 4, 8], '&': [12, 18, 20, 8, 21, 18, 13], '!': [4, 4, 4, 4, 4, 0, 4],
};
/** Set bits for 5 x 7 text into a 0/1 grid (1 = black). x, y = top-left in grid cells; scale = cells per dot. */
export function drawDots(bits: Uint8Array, w: number, h: number, text: string, x: number, y: number, sx = 1, sy = 1) {
  for (const ch of text.toUpperCase()) {
    const g = F[ch] ?? F[' '];
    for (let r = 0; r < 7; r++) for (let c = 0; c < 5; c++) if (g[r] & (16 >> c))
      for (let yy = 0; yy < sy; yy++) for (let xx = 0; xx < sx; xx++) {
        const X = x + c * sx + xx, Y = y + r * sy + yy;
        if (X >= 0 && Y >= 0 && X < w && Y < h) bits[Y * w + X] = 1;
      }
    x += 6 * sx;
  }
  return x;
}
