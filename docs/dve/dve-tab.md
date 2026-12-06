# DVE tab (digital video effects, 1985-1995)

The DVE tab is a model of the digital effects units and vision-mixer wipes British and Irish TV used from the
mid 1980s to the mid 1990s: the picture flying, squeezing, spinning, tumbling, turning like a page, folding onto a
cube or ball, bursting into pieces, picture-in-picture boxes, mosaic and trails, and every standard wipe. It works
on any picture the studio makes (CAPTION page, PAINT picture, a PNG / JPEG, test pictures, bars) and exports for
Unity or the EDIT tab. The app never names the real machines; this doc may.

- **Sources and stand-ins:** `docs/dve/dve-research-and-effects-spec.md` (the machines, what each source says, what is a stand-in).
- **Numbers:** `docs/dve-spec.json` (32 `D.` rows, checked by `npm run check:spec` through `tools/check-dve-spec.mjs`).
- **Golden check:** `npm run test:dve` (`tools/dve-golden.ts`, `docs/dve/golden.json`): 64 outputs, plus a NaN sweep of
  every library effect at its start, middle and end. Re-record only for a DVE maths change MolkeFKIC approved.
  New cases for new features: `npm run test:dve -- --add` records only the missing ones and leaves the old ones alone.
  It does not touch the TV Chain: `npm run test:golden` stays bit-identical.

## Code

| File | What it is |
|---|---|
| `src/dve/types.ts` | The effect model: channels, keyframes (each holds the whole picture state), warps, wipes, presets |
| `src/dve/keys.ts` | Keyframe interpolation: Smooth (Hermite, Catmull-Rom tangents, zero at the ends and Break keys), Linear, Hold |
| `src/dve/engine.ts` | The renderer: `renderDve(preset, t, a, b, opts)` on the 720 x 576 Rec. 601 grid (pure, deterministic), `renderFrame` (frames or woven fields), `toRgba` |
| `src/dve/wipes.ts` | The SMPTE wipe patterns (about 100 codes) and their modifiers |
| `src/dve/library.ts` | The library: 453 period effects in 28 families, then the Modern extras (443 modern transitions, 22 luma wipes) |
| `src/dve/worker.ts` | Renders frames off the main thread so the interface stays smooth |
| `src/dve/sources.ts` | Lets other tabs offer pictures (main.ts offers the CAPTION page and PAINT picture) |
| `src/dve/ui.ts` | The tab |
| `src/dve/testpics.ts` | The A / B test pictures (the tab shows them in MolkeFKIC's pink and green; the golden checks keep the original colours) |
| `src/dve/helpers.ts` | The library's job filter, "only the sliders this effect uses", ease helpers and behaviours (they only write ordinary keyframes) |
| `src/dve/glx.ts`, `glxhook.ts` | MODERN EXTRAS: draws the gl-transitions shaders (`src/dve/modern/`, MIT) on the graphics card with WebGL 2, on the same grid. Installed in the DVE workers, the TV Chain workers and the main window (for EDIT) |
| `src/dve/lumas.ts` | Luma wipes: the 22 built-in shapes (our own code) and your own grey pictures carried inside an effect |
| `src/dve/lumaexport.ts` | One-picture wipes: any wipe as one grey picture (switch times), fixed or moving |
| `tools/build-modern.mjs`, `tools/check-modern.mjs` | Builds the Modern extras list from the gl-transitions package; `npm run test:modern` checks all of them in a browser (compile, start on A, end on B) |
| `src/dve/thumbs.ts` | Library thumbnails: a still for each effect and a 12-frame loop on hover, drawn by their own worker |
| `tools/dve-sheet.ts` | A contact sheet of the library, every effect at three moments, for checking by eye (how to run it: its first lines) |

## Added 3 Dec 2026 (stages 1-3 of the DVE study)

- **Library:** Pictures view with moving thumbnails, Favourites (star) and Recent, a job filter (transitions, moves on /
  off, loops, captions, see-through overlays, looks). Clicking in the list no longer jumps it back to the top.
- **Driving it:** undo / redo (Ctrl+Z / Ctrl+Y) with a History box, J / K / L, in and out marks (I / O / X), wheel scrub.
  The sliders box shows only what the effect uses ("All controls" folds the rest away).
- **On the monitor:** handles (move, size, crop, spin, shadow, light), the motion path with draggable keys, wipe centre and
  wipe path; guides for safe areas, a 16:9 frame, a grid, ghosts of each key and Compare against the library original.
  PAINT's handles are 2D corner pins, so the DVE has its own handles drawn in the same style.
- **New controls:** mirror, multi-image, strobe, colour wash, light direction, wipes that move (see `dve-research-and-effects-spec.md` section 6).
- **Helpers:** ease helpers and behaviours in the Keyframes and Behaviours boxes.

## Added 3 Dec 2026 (stage 4)

- **Families fold** in the library list (Open all / Fold all; Find opens the families with a match).
- **Modern extras**, after every period family under a pink banner, never mixed in: 443 modern transitions
  (gl-transitions 3.5.0, MIT, author and licence shown on each) and 22 luma wipes of our own. Each modern transition
  has its own settings box. The node golden check can't draw graphics-card effects: `npm run test:modern` checks them.
- **Luma wipes:** built-in shapes, **Open a luma…** (any grey picture) and **Draw your own…**. Your picture travels
  inside the effect (`wipe.lumaPic`), so My effects, effect files and EDIT all carry it.
- **One-picture wipe…** (Wipe box): the wipe as one grey PNG, 4:3 or 16:9. Unity side: the game project
  `Docs/Claude/look/luma-wipes.md` (`UI Luma Wipe` shader + `LumaWipe` component).
- **OBS stinger… / OBS track matte…** (desktop app): WebM VP9 with alpha (ProRes 4444 MOV if this FFmpeg has no VP9),
  1920 x 1080 with the 4:3 picture in the middle, plus an `_OBS.txt` with the settings. Track matte = overlay left,
  matte right (white = new scene), 3840 x 1080.
- **Batch export…**: the effects the list shows now, or your favourites: PNG sequences or one-picture wipes.
- **EDIT:** the DVE in / out lists start with your DVE favourites and My effects; modern families are labelled
  modern. "Use on EDIT clip" takes My effects too.

## Using it (for MolkeFKIC)

1. **Pick an effect** in Effects library (family list or Find). It plays on the monitor.
2. **Pick pictures** in Pictures. A moves or starts the transition; B is underneath or comes in. B = Nothing keeps a
   see-through background, which is what you want for a game overlay.
3. **Change it.** Length in frames (25 = 1 second). Keyframes: pick a key, then any slider changes that key (or makes a
   new key at the playhead). Drag the diamonds on the strip under the monitor to retime them. Smooth / Linear / Hold
   is how the move travels to the next key; Break stops smoothly on that key, as on the period machines.
4. **Export.**
   - **PNG sequence (.zip):** one PNG per frame with the see-through kept, plus a `.json` saying `fps: 25`, the frame
     count and whether frames hold woven fields. 1536 x 1152 (the game's caption size, 4:3) or 720 x 576 (the machine grid).
   - **Video…** (desktop app, uses FFmpeg): ProRes 4444 `.mov` with alpha, or MP4.
   - **Add frames to EDIT:** puts the rendered frames in the EDIT tab's bin as a graphic.
   - **Use on EDIT clip** (and **…as its way out**): puts the effect itself on the clip selected in the EDIT tab. A transition
     goes on a PICTURE B clip; a move becomes what the clip does. Library effects as they come (the editor looks them up by id).
   - **Save to My effects / Save effect file:** keep your version (a `.dve.json` file you can open again).

### Into Unity

Unzip the PNG sequence into `Assets/_Game/UI/...`, select the PNGs, Texture Type **Sprite (2D and UI)**, Alpha Is
Transparency on, compression None (or High Quality). Drag them all into the Scene to make an animation clip, or play them
from a script at the `fps` in the `.json`. For full-screen programmes the 1536 x 1152 size matches the CAPTION exports.
Leave **Fields** off for game use (clean whole frames); turn it on only for a "shot off air" look, where each frame
holds two moments.

## Hooks for other tabs

- EDIT: the editor calls `renderFrame` for DVE transitions and moves in its vision mixer (`dveIn` / `dveOut` on
  PICTURE B clips, `move` on any clip; `src/edit/dvemix.ts`), so `npm run test:editor` also catches engine changes, and receives rendered frames through `addToEdit()` and effects by id through `useDveInEdit({ id, at })` (`src/edit/inbox.ts`).
- Any tab can offer a picture: `offerToDve({ id, label, get })` from `src/dve/sources.ts`.
