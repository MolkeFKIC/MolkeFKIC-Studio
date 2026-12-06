// The eight COLOR keys on the caption generator's console (brochure p.1, keypad photo):
// RED, MAGEN(TA), BLUE, CYAN, GREEN, YEL(LOW), BLACK, WHITE.
// Exact signal levels are not published; "100%" uses full-level primaries, "75%" matches
// broadcast 75% colour bars. Pick in Settings.

export const COLOUR_NAMES = ['Red', 'Magenta', 'Blue', 'Cyan', 'Green', 'Yellow', 'Black', 'White'] as const;
export const KEY_LABELS = ['RED', 'MAGEN', 'BLUE', 'CYAN', 'GREEN', 'YEL', 'BLACK', 'WHITE'];

const RGB_BITS: [number, number, number][] = [
  [1, 0, 0], [1, 0, 1], [0, 0, 1], [0, 1, 1], [0, 1, 0], [1, 1, 0], [0, 0, 0], [1, 1, 1],
];

export function palette(level: 100 | 75): [number, number, number][] {
  const v = level === 100 ? 255 : 191;
  return RGB_BITS.map(([r, g, b]) => [r * v, g * v, b * v]);
}

export const BLACK = 6;
export const WHITE = 7;
