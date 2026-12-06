# TEXTURE Painted upgrades (ticket T6, 5 Dec 2026)

Four additions to the Painted view. Brushes stay unrestricted: nothing here limits a colour or a stroke.

## Where each part lives

| Part | File |
|---|---|
| Palette packs | `src/texture/palette.ts` |
| Colour picker | `src/texture/picker.ts` |
| Pixel grid and Shift line ends | `src/texture/pixelgrid.ts` |
| The panel that puts them in the Colour box and on the sheet | `src/texture/panels/painted.ts` |
| HELP text | `src/texture/help-painted.ts` |
| Checks | `tools/texture-painted-test.ts` |

`era.ts` now exports `fixedPalette`, so the Quake-style and Doom-style packs are the same colours as the Era box.

## Palette packs

Blocks of swatches under the colours. Click paints, Shift+click or right-click sets the background.

| Pack | Colours | Source |
|---|---|---|
| CGA 16 | 16 | RGBI wiring: steps of 55 and AA, colour 6 has half green (brown). Exact. |
| EGA 64 | 64 | 2 bits per channel: 00, 55, AA, FF. Exact. |
| Commodore 64 | 16 | Pepto's measured values. Stand-in: the chip made colour as a video signal, so a monitor shows them a little differently. Values written from memory, not yet checked against a period document. |
| Game Boy | 4 | The common emulator greens. Stand-in, same caveat. |
| Quake-style, Doom-style | 256 | Stand-ins from `era.ts`, not id Software's data. |

## Colour picker

Saturation and brightness square, hue strip, red, green and blue boxes (0 to 255) and a hex box. The check walks 8-bit
colours through RGB to HSV and back with no change. Grey and black keep the hue you were on.

## Pixel grid and Shift lines

- Grid cell: 1, 2, 4, 8, 16, 32, 64, 128 or 256 texture pixels. Cells under 4 screen pixels wide are not drawn.
- Shift+click with the brush draws a straight line from where the last stroke ended. Holding Shift previews it.
- "Shift lines snap to the grid" puts both ends on the middle of a grid cell. With no earlier stroke the click is one dab.
- A line on a tiling sheet wraps each end separately: it does not run across the seam.


## Checks

`tools/texture-painted-test.ts` (21 checks): pack sizes and exact CGA and EGA values, picker maths, hex parsing, grid
snap, Shift line ends, grid line counts, and no `prompt()` anywhere in `src/texture/`. Run:
`npx esbuild tools/texture-painted-test.ts --bundle --platform=node --format=esm --outfile=node_modules/.cache/texture-painted-test.mjs && node node_modules/.cache/texture-painted-test.mjs`
