# HOME COMPUTER tab (2 Dec 2026)

A period paint program for the home computers of 1981 to 1995, for the game's in-game screens, arcade machines,
period titles and RTS-style graphics and animation. Pick a machine and a screen mode and its limits are enforced as
you draw: if the real computer couldn't show it, you can't draw it.

- Code: `src/home/` (`machines.ts` the table turned into colours and shapes, `picture.ts` the machines' colour rules,
  `draw.ts` the tools, `convert.ts` picture import, `templates.ts`, `export.ts`, `display.ts` the TV view, `ui.ts`;
  added 3 Dec: `anim.ts` the timeline and loops, `kit.ts` the Game Kit, `unity.ts` the Unity export, `aseprite.ts`,
  `team.ts` team colours, `move.ts` the Move dialog, `blender.ts` turnarounds, `maps.ts` edge painting). History and
  the Layers list are the shared `src/ui/history.ts` and `src/ui/layerlist.ts` (same as PAINT: change them together).
- Numbers: `docs/home-computer/spec.json`, every one with a source. `node tools/check-home-spec.mjs` (part of
  `npm run check:spec`) checks the table.
- Tests: `npm run test:home` (245 checks: the spec numbers, the colour rules, the files, the 3 Dec parts, and 46 golden outputs in
  `docs/home-computer/golden.json`). Re-record the golden outputs only after a reviewed change to the research or the
  templates (`npm run test:home -- --record`), never for interface or speed work. The TV Chain's own golden outputs
  are untouched: this tab only calls the engine.

## The machines and modes

| Machine | Modes | Colours | Source |
|---|---|---|---|
| Amiga OCS/ECS (1985) | 320 x 256 (2-32), extra half-brite (64), HAM6 (4096), 640 x 256 (16), 320 x 512 interlaced, hardware sprite 16 wide | 4096 (4 bits a gun), 32 registers | Amiga Hardware Reference Manual |
| Amiga AGA (1992) | 320 x 256 (256), HAM8, 640 x 256 (256) | 16.8 million, 256 registers | Commodore AA documentation |
| Atari ST / STE (1985 / 1989) | 320 x 200 (16), 640 x 200 (4) | 512 / 4096 | ST hardware registers, STE addendum |
| Commodore 64 (1982) | hi-res bitmap (2 per 8 x 8), multicolour (background + 3 per 4 x 8), sprites 24 x 21 and 12 x 21 | 16 fixed | Programmer's Reference Guide; RGB from Pepto's measurements |
| ZX Spectrum (1982) | 256 x 192, INK + PAPER per 8 x 8, BRIGHT per cell | 15 | BASIC manual ch. 16 and 24 |
| BBC Micro (1981) | MODE 0, 1, 2, 5 | 8 | User Guide, Advanced User Guide |
| Amstrad CPC (1984) | MODE 0 (16 of 27), MODE 1 (4 of 27) | 27 | CPC464 User Instructions |
| PC CGA / EGA / VGA (1981 / 1984 / 1987) | CGA 320 x 200 palettes, EGA 320 x 200 and 640 x 350, VGA 13h and 12h | RGBI 16, 64, 262,144 | IBM technical references; VGA BIOS default table |

## What was researched, and how sure we are

- **Confident (period documents):** resolutions, colour counts, register counts, bit depths, cell sizes and slot rules,
  HAM and half-brite rules, CGA palettes and brown, EGA's 200-line limit to RGBI colours, the VGA default table, CPC
  firmware colour numbers, Workbench 1.3 and TOS desktop default colours, pixel clocks, IFF ILBM / CRNG layout.
- **Measured by others (research, not period):** the C64's RGB. The chip only makes PAL luma and chroma, so no period
  document gives RGB. We use Pepto's measured table (the one FFmpeg and VICE use) and test that its brightness order
  agrees with the VIC-II's 9 luma levels from his oscilloscope work.
- **Stand-ins (no source gives the number; written in spec.json):** Spectrum normal level 215 of 255 (the ~85 %
  luminance voltage ratio); ST DAC steps taken as linear; CPC middle level 128; the TV view's scan-line gap (30 %),
  the RF lead's signal (42 dB) and where a PC screen sits in a PAL frame (90 %).
- **Added 3 Dec (MolkeFKIC's OK to re-record the golden outputs for these):** Spectrum FLASH (INK and PAPER swap every
  16 fields, from the ULA analysis), the CPC's flashing inks with SPEED INK (10 and 10 to start, a stand-in, adjustable),
  the Amiga copper (colour changes down the screen; each further change on a line lands one MOVE = 8 low-res pixels
  later, stand-in for where the first lands: the left edge), and CGA composite artefact colours as an **off by default,
  NTSC only** option (14.31818 MHz dots = 4 x the 3.579545 MHz subcarrier, 912 dots a line; decoded by a standard
  encoder and a one-cycle average, a stand-in written in spec.json `cga.composite`).
- **Not modelled:** sprite multiplexing, the C64 FLI tricks, CGA's 640 x 200 mode (the classic 16 artefact colours).

## Pixel shapes (from the clocks)

On a PAL screen one 13.5 MHz sample is 1.094 lines wide (702 samples x 576 lines = 4:3). A computer pixel is
13.5 / clock samples wide and 2 lines tall (50 Hz, not interlaced), so its width for each 1 of height is:
Amiga low res 1.041, Spectrum 1.055, C64 0.937, ST and CPC/BBC 320-wide 0.923, C64 multicolour 1.874. PC modes fill
4:3: 320 x 200 = 0.833 (5:6). The screen shows the true shape; exports can stay native or be stretched by whole
numbers ("as seen") so they stay crisp in Unity.

## Animation (3 Dec)

- **Timeline:** one row of thumbnails per direction, loops shown as a bar above. Click, Shift-click, Ctrl-click to
  select; drag to reorder (all directions move together). Each frame can have its own hold (in 1/50 s fields).
- **Loops:** named runs of frames (loop, ping-pong or once), ticked when finished. A preset's loops are the pose set.
- **Onion skin, live preview** (plays the chosen loop beside the canvas, or walks the unit across a kit map),
  **History** (100 steps, click a step to go back), **layers** (drawn as intent and flattened through the machine's
  rules, so clash and HAM still apply), **points per frame** (hand, muzzle, hit box), **Move** (Deluxe Paint style:
  travel, spin round 3 axes, grow, eased), **animated brushes**, **make west side** (mirrors E/NE/SE into W/NW/SW).
- **Block pen (4 Dec):** Pixel, 2 × 2, 4 × 4 or 8 × 8 under Pen size. Every pixel Draw, Dots, Line, Box, Circle or
  Airbrush puts down fills its whole square, snapped to a grid from the top left (green lines, white square under the
  pen). For blocking in characters, maps and mosaics; the machine's colour rules still apply. Fill, Gradient, Shade,
  Text and brushes stay per pixel.

## Game Kit and Unity (3 Dec)

A kit is one machine, one mode and one palette for a whole game, with folders made from presets: landscapes and
terrain (tiles + map), screens, static items, animated items, moving items (1, 4 or 8 directions), player characters
(side view: 13 poses; top-down: 8 directions x 9 poses), pick-ups, items with states. Add your own folders, and save
any item as a new preset. Each pose is ticked when done; the folder shows how many.

**Export for Unity** writes a zip. Unzip it anywhere under `Assets/` (we suggest `Assets/_Game/Art/2D/`). Inside:
`kit.json`, `Editor/MolkeFKICKitImporter.cs` (sets every PNG to Sprite, Point filter, no compression, the kit's
Pixels Per Unit and each frame's pivot, then builds an AnimationClip per loop, an Animator Controller and a prefab per
item, Tile assets and a map prefab), `Scripts/MolkeFKICSpriteStates.cs` (switch an item's state) and
`Scripts/MolkeFKICPoints.cs` (read marked points), and one PNG per frame named `Item_Loop_Dir_00.png`. All names are
made Unity-safe (PascalCase, no spaces or accents, never a leading digit, no repeats). **Aseprite files** writes one
`.aseprite` per item (frames, durations, loops as tags) for Unity's Aseprite Importer or Aseprite itself.

**Turnaround from Blender:** the Picture in box gives a Blender script (Blender 3.1+) that renders the selected model
from 4 or 8 directions, every animation frame, on a see-through background; pick all the PNGs and they are sorted into
directions and frames and made to obey the machine. **Team colours:** mark a run of registers as the team's and the
export adds a copy per side (red, blue and so on), as period RTS games did.

## Using it in Unity (single pictures)

Sprite sheet zip = `<name>_sheet.png` + `<name>_sheet.json` (one row per direction: N, NE, E, SE, S, SW, W, NW;
frames, pivot, fps from "Hold each frame", the palette). Import the PNG with Texture Type Sprite (2D and UI), Sprite
Mode Multiple, Filter Mode Point (no filter), Compression None, Pixels Per Unit = the cell height, then slice by
Grid By Cell Size. Tile sets also give the map as JSON and CSV (row 0 at the top, -1 = empty).

## Video and the EDIT tab

PAL frame = the screen on the 720 x 576 Rec. 601 grid at its true pixel clock with the border round it (sprites and
units see-through). Add to edit sends exactly these frames (`addToEdit`, kind paint): screens become a picture,
units and sprites a keyed graphic; a still screen with colour cycling on sends one turn of the cycling.
Open in TV Chain sends the screen to the TV CHAIN tab as a signal (it enters after the camera, like the test
signals). TV view runs the same engine with only the stages a home computer used: RGB monitor or SCART (no PAL),
composite (PAL coded and decoded) or the aerial lead (PAL, transmitter, reception).
