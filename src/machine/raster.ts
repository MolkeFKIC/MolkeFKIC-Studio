// The machine's picture grid.
// Across: characters are defined in 35 ns steps (brochure p.1). A PAL active line is 52 us,
// so 52 / 0.035 = 1486 steps. Down: 576 active PAL lines (a PAL version existed: the Camera
// Compose sheet quotes "PAL 16 to 460 TV scan lines").
export const W = 1486;
export const H = 576;
// Width of one step measured in line-heights on a 4:3 picture: (576 * 4/3) / 1486
export const STEP_ASPECT = (H * 4 / 3) / W;

// Safe areas (EBU 4:3): action 90%, title 80% [stand-in: the brochure says "designed-in Safe
// Title Area" without numbers].
export const TITLE_SAFE = { x0: Math.round(W * 0.1), x1: Math.round(W * 0.9), y0: Math.round(H * 0.1), y1: Math.round(H * 0.9) };
export const ACTION_SAFE = { x0: Math.round(W * 0.05), x1: Math.round(W * 0.95), y0: Math.round(H * 0.05), y1: Math.round(H * 0.95) };

export const NONE = 255; // "nothing here" in an index buffer

/** One page of the machine: a colour-key index (0-7) per step per line. */
export class Raster {
  data = new Uint8Array(W * H);
  fill(c: number) { this.data.fill(c); }
  set(x: number, y: number, c: number) {
    if (x >= 0 && y >= 0 && x < W && y < H) this.data[y * W + x] = c;
  }
}
