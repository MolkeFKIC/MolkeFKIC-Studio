# TV Chain M2, part 1: video in and out (1 Dec 2026)

Part 1 of the app shell: ordinary videos and photos in, finished videos and image sequences out with the sound kept,
scopes, true interlace, and every processor core working. Part 2 moves the engine to the graphics card.

## Using it (MolkeFKIC)

1. **Open video** (or drop a video on the picture). MP4, MOV, MKV, AVI, MTS, MXF, WebM, MPEG, DV, WMV and 16-bit TIFF.
   Capture folders and EXR / PNG / JPEG open as before.
2. **Position** picks the frame to look at. **Frame rate** (shown when there's a choice) and **Motion** say how the video
   becomes PAL fields (below).
3. Set the look as usual, using the before/after wipe and **Scopes** (S).
4. **Export the clip**: pick From / To, the video format, size and motion, Sound on or off, then **Export video**. Or
   pick an image sequence type and **Export frames**. The progress line shows frames per second and time left;
   **Cancel** keeps what is written. A `_runlog.json` is saved beside every export.

## How a video becomes PAL fields

| Source | What happens | Why |
|---|---|---|
| 50 fps | each frame is one field | a 50 Hz camera already is |
| 25 fps interlaced (flagged tt / bb) | split into its 50 fields (`bwdif` send_field) | keeps the real motion |
| 25 fps progressive | each frame gives both fields | film / telecine 2:2 |
| 24 / 23.976 fps | **run at 25** (4 % fast, sound pitched up with `asetrate`), or blended to 50 fields | PAL telecine practice; blend as an option |
| 30 / 29.97 / 60 / 59.94 and others | **standards-converted to 50 fields with blending** (`framerate=fps=50`) | how imported American programmes looked (`G.standards_conversion_imports`: field blend) |

Motion **Film** takes every second field instead, so both fields of a frame are one moment.

The engine now weaves real fields: field 1 (picture rows 0, 2, 4..., lines 23-310) from one moment and field 2
(rows 1, 3, 5..., lines 336-623) from 20 ms later, and each output frame carries its place in PAL's 8-field
subcarrier sequence (the frame number sets the 625-line count), so dot crawl moves as it did.

Video is read as display-referred Rec. 709 (BT.1886, 2.4) to linear light, or sRGB when the file says so. HDR (HLG / PQ)
and log footage are read the same way for now, and the app warns that they will look wrong.

## Exports

| Choice | Options |
|---|---|
| Format | MP4 H.264 (`yuv420p`; libx264 where present, else a working hardware or Windows encoder, else MPEG-4), MOV ProRes 422 HQ (`prores_ks`, 10-bit 4:2:2, PCM sound), MKV FFV1 (10-bit 4:2:2, FLAC sound) |
| Size | 768 x 576 square; 720 x 576 with 702 picture samples and SAR 128/117 (`G.pixel_aspect_ratio_625`); 1440 x 1080; 1920 x 1080 pillarboxed |
| Motion | 25i (top field first, interlaced encode flags, field-aware scaling), 50p (`bwdif` send_field: each field a frame), 25p |
| Sequences | PNG 16-bit sRGB; EXR half-float ZIP of the light off the tube (linear, Rec. 709 primaries, 1 = peak white) |

SD files are tagged BT.601 (BT.470BG), HD BT.709; transfer is tagged sRGB because the pictures are what an sRGB screen
should show. Every combination of format, size and motion was checked with ffprobe on 1 Dec (36 of 36 encode with the
right size, pixel shape, field order and rate).

## FFmpeg

The Windows build downloads the **LGPL** FFmpeg 8.1 build from BtbN and ships it in `resources/ffmpeg` (see
`docs/project/licences-and-sources.md`). It has no x264, so the app tries each H.264 encoder once at start-up (NVENC, Quick Sync, AMF,
Windows Media Foundation, OpenH264) and uses one that works. In a plain browser (development) videos don't open; the
app says so.

The page talks to FFmpeg only through `electron/preload.cjs` (a fixed list of calls), and `electron/main.cjs` lets it
write only inside a file or folder picked in a save dialog this session, and read only files opened through the app.

## Speed (CPU, 1 Dec)

About 1.2 s per frame per core for Home TV at 768 x 576 after part 1's speed-ups (was 2.9 s). The app uses up to 8 cores
(cores - 1). On the 4-core test machine a 2 s clip (50 frames) took 35 s. Part 2 (graphics card) is the real fix.

## Tests run on 1 Dec

- `npm run test:chain`: 41 of 41 (bars against BT.470, EXR round trip) after the speed-ups.
- The packaged app's page driven in Electron (Xvfb + Playwright) on a 30 fps 1280 x 720 test video with sound: opened,
  blended to 50 fields, scopes drawn, MP4 export (768 x 576, H.264, `tt`, 25 fps, AAC, 2.00 s) plus Run Log, then an EXR
  sequence and a 16-bit PNG sequence (50 frames each, 768 x 576; EXR read back as float).

## Files

`electron/media.cjs` (FFmpeg: probe, decode, encode), `electron/preload.cjs` (the page's desktop calls),
`electron/main.cjs` (IPC, dialogs, write permissions), `src/chain/media.ts` (clips, field mapping, the worker pool,
`renderClip`), `src/chain/export.ts` (export choices and FFmpeg arguments), `src/chain/scopes.ts`, plus changes to
`engine.ts` (fields, frame number, linear outputs), `display.ts`, `pal.ts`, `dsp.ts` (speed), `worker.ts`, `ui.ts`,
`help.ts`, `style.css`, the build workflow (FFmpeg download), `package.json` (bundles it).

---

# TV Chain M2, part 2: graphics card, saved looks, exact steps (1 Dec 2026)

## The graphics card

Stages H (PAL encode), J (transmitter), K (reception) and L (the set's decoder) were about 80 % of each frame's time
(0.95 s of 1.2 s per frame on the processor). They now also run on the graphics card through WebGPU (`src/chain/gpu.ts`,
13 small compute shaders). The card uses exactly the same numbers as the processor engine: the same filters
(`palFilters`), line shapes, resampling weights, per-line subcarrier phases (worked out in double precision on the
processor) and the same snow (the same random numbers, generated on the processor and sent across).

**Measured against the processor engine** (`npm run test:gpu`, Chromium's software WebGPU, 1 Dec): five cases (bars
100 studio, bars 75 home clean, test card home with snow, test card with echo + PAL-S + 10° phase error, test card with
the legaliser, frames 0 to 7) all agree to within **6 millionths** (limit 0.001, a quarter of an 8-bit step), with the
same ACC gain to 5 decimal places.

The processor engine stays the reference and the fallback: if there is no usable card, or the card fails, the frame
renders on the processor and the Run Log's `ran` says which did the work. **Graphics card** (in Export the clip) turns
it off. The status line ends GRAPHICS CARD or PROCESSOR.

**Speed:** not measured on a real card yet (this machine has none; the software card is slower than the processor, as
expected). The work on the card is about 1.5 billion multiply-adds a frame, a few milliseconds on any gaming card, so
each frame should drop from about 1.2 s to about 0.3 s per core (the camera, studio digital and picture tube stages
still run on the processor). On an 8-core PC that is roughly 20 frames a second. MolkeFKIC's first real export will give the
real figure (frames a second is on the progress line). Porting D, G and M as well is the next speed step if needed.

Tested in the packaged app (Electron, software card): a still says GRAPHICS CARD; a 2 s MP4 export and an EXR
sequence ran with the Run Log saying `graphics card for H to L`; no errors.

## Saved looks

Look box: type a name, **Save** (the same name replaces it), pick from **Saved looks** to bring every control back,
**Delete**, **Export file** / **Import file** (`.tvlook.json`: `{ format: "molkefkic-tvchain-look", version: 1,
specVersion, name, path, saved, settings }`, `src/chain/presets.ts`). A look saved by an older version loads with any
new controls at their spec values. This is the app's own format; the Unity look file (`look-file.schema.json`) is
written from a fitted look in M5.

## Exact steps

Every slider has − and + buttons (one step) beside the typed number box.

## Not in part 2

**Era lock** moves to M3: it hides options that didn't exist in a chosen year (cameras, tape formats, film stocks,
telecines, NICAM, deflectors), and none of those options exist until M3 and M4 add those stages. The availability
windows are ready in `docs/tv-chain-spec.json` (`era`).

## Tests run on 1 Dec (part 2)

- `npm run test:chain`: 41 of 41. `npm run test:gpu`: 5 of 5.
- Packaged app (Xvfb + Playwright, software card): test card render, + button (exposure 0 to 0.3), save a look, switch
  to Studio master and back by picking it, export it to a file, delete it, import it back; video export and EXR sequence
  on the card.

## Files (part 2)

New: `src/chain/gpu.ts`, `src/chain/presets.ts`, `tools/gpu-test.ts`, `tools/gpu-test.mjs`. Changed: `pal.ts` (filters,
line shapes, noise scale and burst window shared with the card), `engine.ts` (render is async, `ran` in the Run Log),
`worker.ts`, `media.ts`, `ui.ts`, `dsp.ts` (resample plans shared), `help.ts`, `style.css`, `package.json`
(`test:gpu`, `@webgpu/types`), `vite-env.d.ts`.
