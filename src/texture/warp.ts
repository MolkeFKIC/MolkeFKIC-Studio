// TEXTURE tab: drawing a picture through a transform shape (paste, place, perspective, warp). The shape comes from
// the shared transform handles (src/ui/transform.ts). The picture is cut into a grid of small triangles and each is
// drawn with an affine transform, which follows perspective and the warp patch closely at texture sizes.
import { Shape, mapper, Pt } from '../ui/transform';

type Img = CanvasImageSource & { width: number; height: number };

/** Draw one source triangle (picture pixels) onto one destination triangle. */
function tri(g: CanvasRenderingContext2D, img: Img, s: Pt[], d: Pt[]) {
  // grow the destination a hair so neighbouring triangles meet with no hairline gaps
  const cx = (d[0].x + d[1].x + d[2].x) / 3, cy = (d[0].y + d[1].y + d[2].y) / 3;
  const grow = (p: Pt) => { const dx = p.x - cx, dy = p.y - cy, l = Math.hypot(dx, dy) || 1; return { x: p.x + dx / l * 0.6, y: p.y + dy / l * 0.6 }; };
  const D = d.map(grow);
  const [s0, s1, s2] = s, [d0, d1, d2] = d;
  const den = (s1.x - s0.x) * (s2.y - s0.y) - (s2.x - s0.x) * (s1.y - s0.y);
  if (Math.abs(den) < 1e-9) return;
  const a = ((d1.x - d0.x) * (s2.y - s0.y) - (d2.x - d0.x) * (s1.y - s0.y)) / den;
  const c = ((d2.x - d0.x) * (s1.x - s0.x) - (d1.x - d0.x) * (s2.x - s0.x)) / den;
  const b = ((d1.y - d0.y) * (s2.y - s0.y) - (d2.y - d0.y) * (s1.y - s0.y)) / den;
  const dd = ((d2.y - d0.y) * (s1.x - s0.x) - (d1.y - d0.y) * (s2.x - s0.x)) / den;
  const e = d0.x - a * s0.x - c * s0.y, f = d0.y - b * s0.x - dd * s0.y;
  g.save();
  g.beginPath(); g.moveTo(D[0].x, D[0].y); g.lineTo(D[1].x, D[1].y); g.lineTo(D[2].x, D[2].y); g.closePath(); g.clip();
  g.transform(a, b, c, dd, e, f);
  g.drawImage(img, 0, 0);
  g.restore();
}

/** Draw `img` through shape S. `to` turns texture pixels into the canvas's own pixels (view zoom and pan). */
export function drawWarped(g: CanvasRenderingContext2D, img: Img, S: Shape, to: (p: Pt) => Pt = (p) => p, n = 0) {
  const M = mapper(S), N = n || (S.warped ? 16 : 10), W = img.width, H = img.height;
  const P: Pt[] = [];
  for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) P.push(to(M(i / N, j / N)));
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const k = j * (N + 1) + i, a = P[k], b = P[k + 1], c = P[k + N + 1], d = P[k + N + 2];
    const sa = { x: i / N * W, y: j / N * H }, sb = { x: (i + 1) / N * W, y: j / N * H }, sc = { x: i / N * W, y: (j + 1) / N * H }, sd = { x: (i + 1) / N * W, y: (j + 1) / N * H };
    tri(g, img, [sa, sb, sc], [a, b, c]);
    tri(g, img, [sb, sd, sc], [b, d, c]);
  }
}
