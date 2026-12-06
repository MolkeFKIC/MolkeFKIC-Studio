# EDIT tab: the editor

MolkeFKIC (2 Dec): "Text designs text elements, Paint designs graphics, TV sets the final grade, Editor pieces the video,
text and graphics together, Exporter combines the edit and applies the TV settings at export." His one restriction:
**the captions, the paint and the TV Chain must stay true to the data.** How the editor looks and works is ours.

## What it does, in the order a real gallery did it

1. **Each picture through its own camera.** Videos, photos and game captures on PICTURE A / B run the TV Chain's
   stages A to F (light, lens, pickup, camera, or 16mm film and a telecine) on their own, with their own framing,
   move / zoom, exposure trim and origin (Clip box). Generators (black, bars, test card, clock) and caption or paint
   pictures used as whole pictures enter after the camera, like the station's own generators and still store.
2. **The vision mixer.** Cuts, mixes (PICTURE B fading in over A) and fades to black, as weighted sums of the
   sources' R'G'B' signals. Then GRAPHICS (paint) and CAPTIONS are keyed on, in that order, with the same linear
   keyer as the start-up builder (`X.caption_key`), each key fading with its clip.
   **The DVE** (the DVE tab's engine, `renderFrame` from `src/dve/engine.ts`, used as it is) sits in the mixer like
   a real effects bank (`src/edit/dvemix.ts`). A PICTURE B clip can have a **DVE in** (a transition from A over its
   fade in, instead of the mix) and a **DVE out** (back to A over its fade out). Any clip can have a **DVE move** (a
   move or effect over its whole length, keyed over what is under it; on a caption or graphic its fill and key go
   through the DVE, then the same keyer). Drawn as two fields half a frame apart, as the machines did.
3. **The look, once.** The mixed programme goes through stage G onward (studio digital, tape, PAL, transmitter,
   reception, home VHS, the set) with the TV CHAIN tab's current look, frame by frame on every core.

Sound: each video's own sound, the SOUND track and the line-up tone (1 kHz, -18 dBFS, `X.lineup_tone`) under bars
and the test card, with the clips' fades and levels, mixed by FFmpeg into one 48 kHz WAV (saved beside the video).
Then the AUDIO tab's period sound (export box: Period sound = Off, Same as the AUDIO tab, or a preset) runs once on
the whole mix, in the AUDIO tab's own worker (`audioLook()` in `src/edit/render.ts`); a mono look goes to both sides.

Videos use the TV CHAIN tab's frame-rate choices (`rateChoices`), including the 525/60 standards converter.

## MolkeFKIC's rule: nothing changes the pictures

- The engine change is a new entry point only: `render()` takes a `mix` source (src/chain/engine.ts `visionMixer`),
  and the camera stages moved unchanged into `cameraFront()`. One picture at full level with no keys is exactly that
  picture through the old path.
- `npm run test:golden` (82 recorded outputs) also runs three of its pictures as a one-clip edit and fails unless
  they are **bit-identical** to the TV CHAIN tab's.
- `npm run test:editor`: a picture, an interlaced pair and a letterboxed, zoomed 16mm-film picture
  through the editor = the TV CHAIN tab, bit for bit, studio and home; bars and the test card = the TV CHAIN tab's;
  a caption keyed in the editor = the start-up builder's keyed caption; then fades, mixes, noise seeds, snapping,
  timecode and tone spans; and the DVE: a transition, a move on B and a moved caption through the editor = the DVE
  tab's own frame through the look, bit for bit.
- The editor reads media with the other tabs' own readers (`videoClip`, `captureClip`, `stillToLinear` from
  src/chain/media.ts; `readCaption` / `captionAt` for captions; paint's 720 x 576 store straight onto the 601 grid,
  one sample each), so a clip is the same picture everywhere.

One real-world choice, written down: two cameras in a mix have their own noise (picture B's camera is seeded with the
frame number + 1,000,003); picture A's uses the frame number, exactly as a clip on its own in the TV CHAIN tab does.

## Where things are

| File | What |
|---|---|
| `src/edit/project.ts` | the edit (tracks, media, clips, joins, links), fades, what is on air at a frame layer by layer (`programmeAt`), the sound plan (`soundPlan`), timecode, old-edit migration |
| `src/edit/layerfx.ts` | a layer's own controls: shape (move, size, turn, skew, perspective, warp, crop, opacity) with keyframes, the chroma key; the CPU renderer the look export uses |
| `src/edit/mix.ts` | one programme frame as the engine's `mix` source (`planFrame`: the layers in mixer order); generators |
| `src/edit/dvemix.ts` | the DVE and the layers in the vision mixer (keyed layers, joins, ways in and out, moves) |
| `src/edit/sources.ts`, `src/edit/paintpic.ts` | fetching each kind of media's picture at a frame; a paint picture as a key signal |
| `src/edit/gpu.ts` | the clean picture's compositor on the graphics card (WebGL 2): each layer a texture in its shape, with crop, key, exposure and level |
| `src/edit/decks.ts` | videos played by the computer's own decoder (one "deck" per clip on air) and the sound desk (Web Audio: fades, crossfades, levels, line-up tone) |
| `src/edit/preview.ts` | the clean picture for cutting and playing, and the plain export's picture; DVEs on a worker (`previewworker.ts`); the frame-time meter |
| `src/edit/plain.ts` | the export with the TV look off (MP4 at the edit's size, videos read straight through by FFmpeg) and the MP3 sound export |
| `src/edit/render.ts` | the export through the look: sound mix, then every frame through the look on the worker pool, Run Log |
| `src/edit/store.ts` | app storage (IndexedDB `fkic-edit`) and the `.fkicedit` file (zip: project.json + inside files) |
| `src/edit/inbox.ts` | `addToEdit()`: how any tab hands something to the editor (no runtime dependencies); PAINT layers with `stack` and `place` |
| `src/edit/subs.ts` | subtitles: drawing, styles, .srt in and out, lines from Whisper's words |
| `src/edit/speech.ts`, `electron/whisper.cjs` | automatic subtitles: Whisper on this PC (download once, hear the speech) |
| `src/edit/thumbs.ts` | the bin's small pictures, drawn off screen by their own preview |
| `src/edit/ui.ts` | the tab: monitor with handles, transport, meter, bin, Clip box, transitions, export, timeline |
| `electron/main.cjs` `fkic-media://` | videos and sound served to the page from disk (only files opened in the app), with seeking, for the decks |
| `electron/media.cjs` `mixAudio` | the sound mix (WAV, or MP3 at 320 kbit/s) |

## Layers, cutting, speed and export

MolkeFKIC: "fully functioning, easy to use, runs like a dream" (the Premiere gripes: project files
`edit/premiere-gripes.html`). App extras a real gallery didn't have; they never change the research maths:

- **Layers.** As many picture layers (V1 at the bottom) and sound tracks as you like (+ Picture layer, + Sound track).
  Each layer has hide, lock (and mute / solo on sound). Higher layers lie over lower ones. A video with sound brings
  its sound as a **linked** clip; linked clips move, trim and cut together (Unlink to part them). Edits from before
  layers (five fixed tracks) open on V1 to V4 and A1, with each video's own sound linked on A2.
- **Cutting (MolkeFKIC's ask).** Cut this layer (S) or cut all layers (Shift+S) at the playhead; the Blade (B) cuts where
  you click (Shift-click: every layer). Delete leaves a gap; Delete + close up closes it on that layer; **Delete
  column** (Ctrl+Delete) takes the selected clip's length out of every layer and closes it up. Close gap (G, Shift+G
  on every layer). Locked layers are never touched. Dropping or moving a clip lays it over what's there (overwrite).
- **Transitions on cuts.** Where two clips meet on a layer, the cut shows a marker: click it and press T for a mix
  (on sound: an equal-power crossfade), or drag any DVE transition from the Transitions box onto it. The DVE tab's
  **Use in EDIT** does the same from there (`useDveInEdit` in `src/edit/inbox.ts`). A transition is
  centred on the cut and uses the frames either side (held when a clip has none to spare). A clip with nothing before
  it can still have a way in / out from what is under it.
- **Fades.** Drag the little squares at a clip's top corners, or type frames.
- **The picture's own controls** (Clip box and the monitor's handles, PAINT's tools by the same names: move / size,
  rotate, skew, perspective, warp, crop): opacity, position, size, stretch, turn, slant, corners, 16-point warp,
  crop (the handles are placed and hit-tested by PAINT's shared `src/ui/transform.ts`, so they sit and feel the same;
  EDIT keeps its own move / size / turn / slant maths so a shape stays keyframable), and a **chroma key** (pick the colour on the monitor; tolerance, softness, spill). **Keyframes:** with none, a
  change holds for the whole clip; add one (K) at two times and the picture moves between them. Positions are
  fractions of the picture's own frame, so the same numbers work in the TV look (4:3) and the plain export.
- **Speed.** The clean monitor is drawn on the graphics card; videos (MP4 straight from OBS, nothing converted) play on
  the computer's own decoder, and the sound plays while you watch, on the same clock. The meter under the monitor
  says frames a second, ms a frame and dropped frames. A DVE is worked on a worker; while playing, a DVE frame that
  isn't ready holds the last one (the meter counts them). Measured here (no graphics card, software video): the
  compositing takes 0.3-3 ms a frame; video decoding is the computer's own and needs checking on the owner's PC.
- **Export.** TV look on: the whole programme through the TV CHAIN tab's look (4:3 PAL). TV look off: an
  MP4 of exactly what the clean monitor shows, at the edit's picture size (1920 x 1080 by default; 1280 x 720,
  1440 x 1080, upright and square too). Export MP3: the sound alone. The sound is the same mix either way.
  The timeline counts 25 frames a second. The plain export can be **25, 30, 50 or 60 frames a second** (`canvas.fps`): the programme is drawn at each export frame's moment (fractional timeline frames: fades, moves,
  keyframes and DVE transitions in between), each video read by FFmpeg at the export's rate (a 60 fps OBS recording
  keeps all 60 frames; checked: 180 different frames for 3 s). Captions, paint and captures hold their whole frame.
  The TV look export stays PAL.
- **PAINT layers** arrive as separate layers ("layers to EDIT" in PAINT): each on its own new picture layer at the same
  start, with the shape it had (its 16 points become an editable shape), opacity and crop. A layer's own picture is
  spread over the 4:3 picture area and its shape puts it back where it sat.
- **Bin and source viewer.** The bin has a small picture of each item (`src/edit/thumbs.ts`:
  its own off-screen preview, one at a time while nothing plays; videos read by FFmpeg, so only in the desktop app),
  a find box and a sort. Double-click opens an item in the **source viewer**: the monitor's Source side (Q switches),
  playing and scrubbing it on its own through the same preview, with **Mark in / Mark out** (I / O) kept on the media
  (`Media.mark`, saved with the edit). **Overwrite** (.) lays the marked part at the programme playhead on the layer
  you're on; **Insert** (,) cuts every unlocked layer there and pushes what follows later (`openGap`), so the layers
  stay in step; or drag it onto a layer. `sourceRange` / `sourceLength` in `project.ts`: a still gets a minute to
  mark in, and the marked length is how long it stays up.
- **Sound tools.** A volume line on every clip on a sound track (`Clip.vol`: points in frames
  from the clip's start, dB added to its level, straight between points, flat outside). **Ducking**: each sound track
  can be a voice (`role: 'voice'`, VO) or music (`'music'`, MU) track; with `Project.duck` on, music dips by `db`
  while any voice clip sounds, ramping over `attack` frames before and `release` frames after; voices closer than the
  two ramps are joined (`duckLine`). `soundPlan` gives each piece its whole line (`vol`, its own plus the ducking);
  the preview's SoundDesk follows it (`partLevel`) and the export's FFmpeg mix plays it as a `volume` expression
  (`electron/media.cjs`), so preview, MP4 and MP3 match. Measured: a -12 dB duck comes out at -11.7 dB in the MP3.
- **Subtitles.** `src/edit/subs.ts`: `Project.subs` (one track: `items` of start, length, words,
  optional word times; one `style`; `on`, `burn`). Drawn by Canvas 2D at the picture's size (`drawSubs`): the preview
  adds them as a top layer (`Preview.subs`, cached by line, lit word and style), the plain export through the same
  preview, the look export over the finished PAL frame (`burnSubs` in `render.ts`: an app extra after the look; with
  no subtitles the frame is untouched, so `test:golden` holds). Ready-made styles like CapCut's (`SUB_PRESETS`),
  word-by-word highlight and pop (word times from speech recognition, else spread by letters), `.srt` in and out, and
  every export with subtitles writes an `.srt` beside the video.
- **Automatic subtitles from speech (MolkeFKIC's choice: Whisper on the user's own PC).** Subtitles box > From speech…
  `electron/whisper.cjs` fetches whisper.cpp (MIT) from its GitHub releases the first time (the CUDA build for the
  NVIDIA card first, the plain x64 build if that won't start) and the picked speech model from Hugging Face (Best =
  large-v3-turbo q5_0, 547 MB; Good = small; Fast = base), into `<userData>/whisper` (the Whisper folder button opens
  it). After that it works offline and nothing is sent anywhere. `src/edit/speech.ts`: the VO tracks (or every sound
  when none is marked VO) in In to Out are mixed by FFmpeg to a 16 kHz mono WAV (`mixAudio` rate/channels), heard by
  `whisper-cli -ojf -sns -dtw <model>` (heard again without `-dtw` if that fails), and `subs.ts fromWhisper` turns the
  words, each with its time, into short CapCut-like lines (at most 6 words / 36 letters, a new line after a 0.7 s pause
  or a full stop; `[Music]`-style noise dropped). "Replaces lines there" or "Adds to the lines". Whisper has no Irish.
  While developing, `WHISPER_CLI` names a whisper-cli to use instead of the download.

Rules kept: `npm run test:golden` stays bit-identical (a one-clip edit = the TV CHAIN tab); `npm run test:editor`
checks the layer maths (migration, shapes, chroma key, layers in order, joins, crossfades, PAINT layers, source marks
and the insert edit).

## Add to edit (for other tabs)

```ts
import { addToEdit } from '../edit/inbox';
await addToEdit({ kind: 'paint', name, files: [{ name: '0000.png', data }], frames, repeat, loop });
```

`kind`: `caption` (the CAPTION tab's export PNG(s) or zip files, read by `readCaption`), `paint` (720 x 576 PNGs with
the key as alpha, 1:1 on the 601 grid), `photo`, `video`, `capture`, `sound` (by `path` in the desktop app).
`frames` = PAL frames it lasts (0 = a still), `repeat` = frames each picture is held, `loop`. It returns a status
line. Captions land on CAPTIONS and paint on GRAPHICS at the playhead; pictures at the end of PICTURE A.

## Live captions: any length

The CAPTION tab's **Send to EDIT** sends the whole caption (`live.mode = 'caption'`, `live.caption`, see
`src/caption/doc.ts`), not rendered frames. Drag the clip to any length (or type it in Length; **Its own length** in
the Clip box puts it back): held layers hold, the key mix in and out keep their length, a flash keeps its rate, and
moving layers (rolls, crawls) go round again when the clip is longer or are cut where it ends.

Every frame comes from `src/machine/live.ts`, which the CAPTION tab's exports also use, so at its own length a live
clip is exactly the exported frames (checked frame for frame in `npm run test:editor`). The editor keeps a few made
frames per clip, so a held layer is made once. Edits from before layers keep working: `live.ts` still plays `'page'`
and `'anim'` clips. An exported .zip comes in through **Add file**.
