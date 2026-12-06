# Export contract: StudioCG → the game (Unity)

**Shared file.** The same text lives in StudioCG `docs/contracts/export-contract.md` and the game project
`Docs/Claude/contracts/export-contract.md`. Change both together.

## Stills
- **PNG, 8-bit RGBA, 1536 x 1152, square pixels, 4:3** (changed 30 Nov 2026 from 1440 x 1080: 576 lines x 2 = 1152,
  so every scan line is exactly 2 pixels and thin lines stay even). Unity scales it to the 1440 x 1080 page.
- Resample from the machine raster (D-8800 1486 x 576, Paintbox 720 x 576). D-8800: each line repeated twice,
  area-average horizontally. Paintbox: bilinear; "export key" takes alpha from the store's key channel, "export" is opaque full frame. A "native" export (1486 x 576, not square) is also offered.
- The key colour (D-8800) and empty layers export as alpha 0. No pre-multiplied alpha.
- **Clean picture only:** no PAL blur, scanlines or tape baked in. The game's Broadcast pass adds them.
- Colour space: sRGB.

## Layers (for parts that move separately in the game)
- One PNG per layer, all the same 1440 x 1080 size so they line up: `<Screen>_<Layer>.png` (e.g. `Ident_Logo.png`).

## Sequences (frame-by-frame animation)
- Numbered PNGs for Paintbox animation at 25 fps with frame repeat (was 15 fps before 30 Nov 2026) (`Ident_Logo_000.png`, `_001`...), or at the page rate for D-8800
  animation mode (3-20 pages/s; write the rate into the sidecar).
- Roll and crawl: export either a sequence, or (better) the **whole tall/wide caption as one PNG** plus the
  sidecar's rate, so the game can roll it itself.
- **D-8800 sequences (since 30 Nov 2026):** "Export page" / "Export anim" give a .zip of `<Name>_0000.png`... and
  `<Name>.json`. Either 25 fps with the two fields woven into each frame like tape (`"fps": 25, "interlaced": true`;
  fast movement shows interlace combing, as on a real recording) or 50 fps, one frame per field (`"fps": 50,
  "interlaced": false`). The key mix fade is baked into the alpha. Sidecar extras: `roll: { dir, linesPerField }`,
  `crawl: { dir, stepsPerField }`, `pagesPerSecond`, `keyMix: { in, out }`.
- **D-8800 strip (since 30 Nov 2026):** "Export strip" gives `<Name>_text.png` (the moving text only, transparent
  elsewhere, same scale as a frame: 1536/1486 pixels per step, 2 pixels per line), `<Name>_background.png` (the still
  background and zones) and `<Name>.json` with `start` (top-left of the text PNG on the frame at field 0, pixels),
  `pixelsPerField`, `dir`, `window` (where the text is visible), `fields`, `keyMix` and `flash`.
- **Sidecar `<Name>.json`:** `{ "fps": 15, "frames": 48, "loopFrom": 0, "machine": "d8800" | "paintbox",
  "roll": { "dir": "up", "linesPerField": 4 } }` (roll/crawl optional). Paintbox animation (since 30 Nov 2026) plays at
  the PAL 25 frames a second with each frame repeated `repeat` times, so its sidecar says `"fps": 25 / repeat` and adds
  `"palFps": 25, "repeat": n, "loop": true|false`. The frames and the sidecar come together in one .zip.

## Timing
- Plan in bars: at 120 BPM one bar = 2 s = 30 frames at 15 fps. Screens are never under 8 s.

## In Unity
- Files go in `Assets/_Game/UI/Sprites/Screens/<ScreenName>/`. Import: Texture Type Sprite (2D and UI),
  Compression None, Mip Maps off. The screens' art slots (being built in the Unity project) read these.
