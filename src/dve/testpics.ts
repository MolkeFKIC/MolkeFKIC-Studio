// Two plain test pictures for the DVE, drawn on the 720 x 576 Rec. 601 grid so every move and edge is easy to read.
// The tab shows them in MolkeFKIC's brand colours (A pink, B green; MolkeFKIC, 3 Dec 2026). The golden checks keep the original
// warm / cool pair, so the recorded outputs never move: testPictures() = checks, testPictures(true) = the tab.
import { planes, Planes } from '../chain/planes';

const W = 720, H = 576, X0 = 9, PW = 702;
// 5 x 7 dot letters
const GLYPH: Record<string, string[]> = {
  A: ['01110', '10001', '10001', '11111', '10001', '10001', '10001'],
  B: ['11110', '10001', '10001', '11110', '10001', '10001', '11110'],
};
function picture(letter: 'A' | 'B', brand: boolean): Planes {
  const p = planes(W, H);
  const [c1, c2] = brand
    ? (letter === 'A' ? [[0.894, 0.024, 0.635], [1, 0.45, 0.82]] : [[0, 0.62, 0.06], [0.2, 1, 0.3]]) // pink #E406A2, green #00FF11
    : (letter === 'A' ? [[0.75, 0.32, 0.12], [0.95, 0.78, 0.25]] : [[0.12, 0.3, 0.65], [0.3, 0.75, 0.85]]);
  const g = GLYPH[letter];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const u = (x - X0) / PW, v = y / H, i = y * W + x;
    const cell = (Math.floor(u * 8) + Math.floor(v * 6)) & 1;
    let c = cell ? c1 : c2;
    const line = Math.abs(u * 8 - Math.round(u * 8)) < 0.02 || Math.abs(v * 6 - Math.round(v * 6)) < 0.02;
    if (line) c = [0.95, 0.95, 0.95];
    if (u < 0.03 || u > 0.97 || v < 0.04 || v > 0.96) c = [0.1, 0.1, 0.1];
    const gx = Math.floor((u - 0.35) / 0.3 * 5), gy = Math.floor((v - 0.22) / 0.56 * 7);
    if (gx >= 0 && gx < 5 && gy >= 0 && gy < 7 && g[gy][gx] === '1') c = [1, 1, 1];
    p.r[i] = c[0]; p.g[i] = c[1]; p.b[i] = c[2];
  }
  return p;
}
export function testPictures(brand = false) { return { a: picture('A', brand), b: picture('B', brand) }; }
