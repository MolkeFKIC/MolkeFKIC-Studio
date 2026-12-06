# TV Chain viewer: picture position, FILE menu, golden outputs (2 Dec 2026)

MolkeFKIC's rule for this work: **nothing may change the research, the maths or the emulation output.** These are
interface changes only, and three checks prove it.

## 1. Golden outputs

See `docs/tv-chain/golden-outputs-test.md`.

## 2. Picture position (a pre-step, like a rostrum camera)

- Settings: `ChainSettings.place?: { zoom, x, y }` (`src/chain/settings.ts`). Left out, or `{1, 0, 0}`, the picture
  is framed by the original code path, untouched (`test:chain` checks this is bit-identical; the golden outputs never
  set it).
- `src/chain/camera.ts`: `placedRect` moves / scales the framing's source rectangle; `toFramePlaced` resamples only
  the part of the frame the picture covers (same Lanczos resampler, same exposure) and leaves the rest black. Every
  stage after it is unchanged and doesn't know the picture moved.
- `zoom` 1 = the Framing choice's own size; `x`, `y` = the picture centre's offset as a fraction of the picture
  width (702 samples) and height (576 lines).
- It belongs to the picture, not the look: the UI keeps it per picture (`localStorage` `fkic.chain.place`, keyed by
  file name and size, video path or capture folder) and adds it at render time (`withPlace`). Saved looks, look
  files and LUTs never carry it (`lutSettings` deletes it). It is in the Run Log's settings and in video exports.
- Viewer: Move ✥ (M) or Alt: drag, wheel zoom about the pointer, arrows, + / −, 0. The last render slides at once
  (canvas transform); the chain re-renders on release. Position panel: Size / Across / Up-down, Reset, Fit whole,
  1:1 pixels, Centre.
- Resolution: stills load at up to 2048 px on the long side (as before) and videos decode at up to 1080 lines (as
  before); when zoomed past 100 % they reload at `2048 x` / `1080 x` the zoom (in half steps, up to the file's own
  size), so a zoomed 4K picture stays sharp. Back at 100 % they reload at the original size, so Reset is
  pixel-identical to never moving it (checked in the browser).
- Test signals (bars, test card) enter after the camera, so they can't move.

## 3. FILE menu (`src/files.ts`, `electron/main.cjs`, `electron/preload.cjs`)

- Recent files (30), a project folder to browse (folders, pictures, EXRs, videos, capture folders, `.tvlook.json`
  looks) and an output folder. Kept in the app's settings folder (`files.json` in Electron's userData).
- Security as before: the page only reads paths the person picked or opened, and only writes inside folders they
  picked. Recent paths, the project folder and the output folder keep that permission across restarts.
- Saves (stills, Run Logs, LUTs, measurements) go through `saveOut`: a Save dialog that starts in the output folder,
  or straight in with no dialog when that box is ticked. Video and frame-sequence exports start their dialogs there.
- Modes register what they open (`registerOpener`); the TV Chain opens pictures, EXRs, videos, capture folders and
  saved looks. Caption and Paint can register theirs later.

## 4. File browser with previews (FILE > Previews ⤢, Ctrl+Shift+B)

MolkeFKIC (2 Dec): nobody should have to remember file names. A full-screen browser of the project folder (or recent
files) shows a preview tile for every picture, EXR frame, video and capture folder (its first frame). Click = bigger
preview and details on the right; double-click / Enter / Open = open it in the app. Find by name, kind filter, sort
(name, newest, size), tile size, previews on/off (remembered). Previews are made by FFmpeg in the main process
(`media.thumb`: EXR through the sRGB curve, videos 1 s in), at most 4 at a time, and cached on disk in
`userData/thumbs` keyed by path, size and modified time, so a folder is quick the second time.

## Menu bar

`header.brand` is `position: sticky; top: 0`, so it stays at the top while the page scrolls. All menus go there.
