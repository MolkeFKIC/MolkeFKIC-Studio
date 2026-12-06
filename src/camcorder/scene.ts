// CAMCORDER tab: the built-in test scene, so the tab (and the golden checks) work with no picture loaded.
import { LinearImage } from '../chain/exr';

/** A wide test scene in linear light (a room with a window, colour patches, fine lines, a face-tone card). */
export function testScene(w = 1280, h = 720): LinearImage {
  const n = w * h, r = new Float32Array(n), g = new Float32Array(n), b = new Float32Array(n);
  const patches = [[0.4, 0.05, 0.05], [0.05, 0.35, 0.06], [0.04, 0.06, 0.4], [0.45, 0.4, 0.05], [0.05, 0.35, 0.4], [0.4, 0.06, 0.35], [0.42, 0.27, 0.2], [0.18, 0.18, 0.18]];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, u = x / w, v = y / h;
    let c: number[];
    if (u > 0.62 && u < 0.9 && v > 0.1 && v < 0.5) c = (Math.abs(u - 0.76) < 0.006 || Math.abs(v - 0.3) < 0.01) ? [0.05, 0.04, 0.03] : [2.2, 2.4, 2.8];   // a bright window
    else if (v < 0.08) c = [u * 1.1, u * 1.1, u * 1.1];
    else if (v > 0.58 && v < 0.78 && u > 0.08 && u < 0.56) c = patches[Math.min(7, Math.floor((u - 0.08) / 0.48 * 8))];
    else if (v > 0.12 && v < 0.5 && u > 0.08 && u < 0.3) { const s = (x >> 1) & 1 ? 0.6 : 0.04; c = [s, s, s]; }
    else if (v > 0.12 && v < 0.5 && u > 0.34 && u < 0.56) { const f = (x >> (1 + Math.floor((v - 0.12) / 0.38 * 4))) & 1 ? 0.55 : 0.05; c = [f, f * 0.85, f * 0.7]; }
    else if (v >= 0.82) c = [0.09 + 0.03 * Math.sin(x * 0.05), 0.06, 0.035];       // a wooden floor
    else c = [0.16, 0.14, 0.11];                                                       // the wall
    r[i] = c[0]; g[i] = c[1]; b[i] = c[2];
  }
  return { width: w, height: h, r, g, b, source: 'test scene', hdr: true };
}

