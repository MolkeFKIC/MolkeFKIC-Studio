// TV Chain extra: PALplus (from 1994, X.palplus_years). A 16:9 picture sent letterboxed in 432 lines
// (X.palplus_letterbox), with a "vertical helper" in the 144 bar lines: the vertical detail the 432-line squeeze lost,
// near black, on the colour subcarrier's U axis (X.palplus_helper, level and filter stand-ins). This models what an
// ordinary 4:3 set showed: the letterboxed picture, and the helper as a faint moving pattern in the black bars.
// Added at the PALplus encoder, after the studio's 4:2:2 pass and before the PAL encoder.
import type { Planes } from '../planes';
import type { SpecTable } from '../spec';
import { W601, H601, palConsts } from '../pal';
import { PIC_X0, PIC_W } from '../camera';
import { xspec } from './xspec';

export interface PalplusJob { on: true }

export const palplusGeometry = () => {
  const lines = xspec.num('X.palplus_letterbox'), top = (H601 - lines) / 2;
  return { lines, top, bottom: top + lines, helperLines: xspec.v('X.palplus_letterbox', 'helper_lines') };
};

/** Write the helper into the bar lines of a letterboxed R'G'B' signal (in place). Returns the helper's peak, in mV. */
export function addHelper(sig: Planes, s: SpecTable): { peakMv: number } {
  const p = palConsts(s), g = palplusGeometry();
  const fullMv = xspec.v('X.palplus_helper', 'peak_mv'), white = s.v('H.levels', 'white_mv');
  const uMax = fullMv / white;                         // 300 mV on 700 mV white: U amplitude at full helper
  const groups = g.lines / 3;                          // the stand-in "4:3 line split": one helper line per 3 picture lines
  let peak = 0;
  for (let j = 0; j < g.helperLines && j < groups; j++) {
    const row = j < g.helperLines / 2 ? j : g.bottom + (j - g.helperLines / 2);
    const a = (g.top + 3 * j) * W601, b = a + W601, c = b + W601, o = row * W601;
    for (let x = 0; x < W601; x++) {
      if (x < PIC_X0 || x >= PIC_X0 + PIC_W) { sig.r[o + x] = 0; sig.g[o + x] = 0; sig.b[o + x] = 0; continue; }
      const y = (i: number) => p.kr * sig.r[i + x] + p.kg * sig.g[i + x] + p.kb * sig.b[i + x];
      const detail = Math.max(-1, Math.min(1, y(b) - (y(a) + y(c)) / 2));   // vertical high band of the 3-line group
      const u = detail * uMax;                                                // on the U axis, around black
      const B = u / p.ku, G = -p.kb * B / p.kg;                              // Y' = 0, V = 0, U = u
      sig.r[o + x] = 0; sig.g[o + x] = G; sig.b[o + x] = B;
      peak = Math.max(peak, Math.abs(u) * white);
    }
  }
  return { peakMv: peak };
}
