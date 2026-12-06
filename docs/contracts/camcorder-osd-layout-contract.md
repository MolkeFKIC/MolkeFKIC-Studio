# Camcorder display layout (shared contract)

**Shared file.** The same text lives in StudioCG `docs/contracts/camcorder-osd-layout-contract.md` and the game project
`Docs/Claude/contracts/camcorder-osd-layout-contract.md`. Change both together.

## What it is

StudioCG's CAMCORDER tab can save its on-screen display (REC, counter, battery, date, time, titler and the other
indicators) as a **layout file**, `*.camcorder-osd.json`, with the button **Display for Unity**. The game's
`CamcorderDisplay` script reads it and draws the display **live**: the clock really runs, REC blinks in standby, the
counter counts while recording, the battery can run down. It replaces the baked 25-frames-a-second PNG zip for game
use (that zip has a fixed date and a 60-second limit).

The game draws it with the **same rules** as the tab (`src/camcorder/osd.ts` → `CamcorderOsd.cs`): the same 5 x 7
character ROM (carried in the file, so the two can't drift apart), dot size (CAM.osd_dot), black border or drop
shadow, positions (JavaScript rounding, halves up), texts, date and time styles, battery gauge, zoom bar, centre cross
and safe-area corners.

## MolkeFKIC's steps

1. StudioCG, CAMCORDER tab: pick the camcorder, arrange the indicators, set the date and time. Press
   **Display for Unity** and save the `.camcorder-osd.json`.
2. Unity: **Unity > Camcorder > 1. Create Camcorder Display** (once). It makes `Prefabs/UI/CamcorderDisplay`.
3. Drop your `.camcorder-osd.json` anywhere under `Assets/` and drag it onto the display's **Layout File** slot.
4. To try it, drag the prefab into a test scene (the Zoo) and press Play. Untick **Recording** to see STBY blink.

The tab's **Load settings** also loads a layout file back, so a layout is never a dead end.

## The file (version 1)

Plain JSON. Lists, not maps, so Unity's `JsonUtility` can read it. Unknown fields are ignored on both sides.

| Field | Meaning |
|---|---|
| `format`, `version` | `"molkefkic-camcorder-osd-layout"`, `1` |
| `gridW`, `gridH`, `picX0`, `picW` | the 720 x 576 Rec. 601 grid; the 4:3 picture is samples 9 to 711 |
| `dotSamples`, `dotLines` | one ROM dot at scale 1 (2 x 2) |
| `glyphW`, `glyphH`, `cellW`, `cellH` | 5 x 7 glyphs in 6 x 9 cells |
| `camcorder`, `badge` | the camcorder type's name and the tape format badge |
| `edge` | `border`, `shadow` or `none` |
| `dateFmt` | `dmy` 3.12.1994 · `dmyy` 03.12.94 · `mdy` 12/3/94 · `ymd` 1994.12.3 · `dmon` 3 DEC 1994 |
| `clock`, `seconds` | `"12"` or `"24"` hour; show seconds |
| `dateStart`, `clockRuns` | the date and time REC was pressed (`1994-12-03T21:30:00`, no time zone); whether it ticks |
| `counterStart`, `battery`, `tapeMinutes`, `speed` | counter at the start (s), battery 0 to 1, cassette length incl. LP, `SP`/`LP` |
| `wb`, `focus`, `eis`, `blc` | what the AWB/AF/stabiliser/backlight indicators show |
| `opticalZoom`, `maxZoom` | for the zoom bar (optical part, then digital) |
| `elements[]` | `id, on, where (tape/output/viewfinder), x, y (top left, fraction of the 4:3 picture), scale, colour (#rrggbb), blink, text, showFor` (seconds after REC it shows; 0 = always) |
| `glyphs[]` | the ROM: `ch` and 7 `rows` of 5 characters, `#` = dot |
| `settings` | the tab's full settings (for loading back into StudioCG; the game ignores it) |

## Live rules (game side)

- **REC**: recording shows `● REC` steady. In standby it blinks `STBY` (or the chosen text, e.g. `PAUSE`).
- **INDEX** shows for the first 3 seconds after REC. **Counter** and **tape remaining** follow the live counter,
  which only runs while recording.
- **Clock**: From Layout (the set date, ticking in real seconds), Computer Clock, or Computer Clock in the layout's
  year. Scripts can call `SetClock(...)`.
- **Show**: Viewfinder (every indicator that's on), On Tape (only `where = tape`), Playback (`tape` and `output`).
- The display is drawn into a 720 x 576 see-through texture only when something visible changes (about twice a
  second), and shown cropped to the 4:3 picture on a canvas that uses the UI camera, so it goes through the
  Broadcast picture.
