// DVE keyframes: where a channel is at time t (0..1 through the effect).
// Paths as on the period machine (ADO operator's guide p. 2-6): SMOOTH accelerates and decelerates along the
// smoothest curve through the keys; LINEAR runs at constant speed; HOLD jumps and stays; a BREAK key ends the smooth
// curve there (no overshoot). The path type of a key says how the move LEAVES that key.
// Smooth maths (stand-in, D.smooth_maths): cubic Hermite with Catmull-Rom tangents, zero tangents at the first, last
// and break keys, so a two-key smooth move eases in and out.
import { ChannelState, IDENTITY, Keyframe, STATE_KEYS } from './types';

/** The full state at each key. Like the period machine, a keyframe holds the whole picture state: anything a key
 *  doesn't list is at its normal (identity) value, so k(1, {}) means "back to full screen". */
export function filled(keys: Keyframe[]): ChannelState[] {
  return keys.map((k) => ({ ...IDENTITY, ...k.s }));
}

/** Channel state at t. `keys` must be sorted by t. */
export function stateAt(keys: Keyframe[], t: number, full = filled(keys)): ChannelState {
  const n = keys.length;
  if (!n) return { ...IDENTITY };
  if (n === 1 || t <= keys[0].t) return { ...full[0] };
  if (t >= keys[n - 1].t) return { ...full[n - 1] };
  let i = 0;
  while (i < n - 2 && t >= keys[i + 1].t) i++;
  const k0 = keys[i], k1 = keys[i + 1], span = k1.t - k0.t;
  const u = span > 0 ? (t - k0.t) / span : 1;
  if (k0.path === 'hold') return { ...full[i] };
  const out = { ...full[i] };
  if (k0.path === 'linear') {
    for (const p of STATE_KEYS) out[p] = full[i][p] + (full[i + 1][p] - full[i][p]) * u;
    return out;
  }
  // smooth: Hermite on value against time, tangents in value per unit t
  const h00 = 2 * u * u * u - 3 * u * u + 1, h10 = u * u * u - 2 * u * u + u, h01 = -2 * u * u * u + 3 * u * u, h11 = u * u * u - u * u;
  const tangent = (j: number, p: keyof ChannelState) => {
    if (j <= 0 || j >= n - 1 || keys[j].brk || keys[j].path === 'hold' || keys[j - 1].path === 'hold') return 0;
    const dt = keys[j + 1].t - keys[j - 1].t;
    return dt > 0 ? (full[j + 1][p] - full[j - 1][p]) / dt : 0;
  };
  for (const p of STATE_KEYS) {
    const a = full[i][p], b = full[i + 1][p];
    if (a === b && tangent(i, p) === 0 && tangent(i + 1, p) === 0) { out[p] = a; continue; }
    out[p] = h00 * a + h10 * span * tangent(i, p) + h01 * b + h11 * span * tangent(i + 1, p);
  }
  return out;
}
