# Golden outputs test (`npm run test:golden`)

MolkeFKIC's rule (2 Dec 2026): interface and speed work must never change the research, the maths or the emulation output.
This test is how that is proved. Every other doc points here instead of repeating it.

`npm run test:golden` (`tools/golden.ts`, fingerprints in `docs/tv-chain/golden.json`). `npm run verify` runs it before
every push (the pre-push hook) and in the Windows build:

- 82 cases: test card and bars, two real Pub captures (`tools/golden/pub_0.exr`, `pub_1.exr`, the project's
  `frame_000000/1.exr` halved to 960 x 540), a synthetic HDR scene, the first golden set's wide scene, every sample
  look (a to e) on both, every studio tape format, every telecine, nine film stocks, tube and CCD options, echo,
  deflector with an outage, VHS LP with tracking and dropouts, PAL-S and phase error, stages switched off, display
  options, letterbox, squeeze, picture move/zoom, frames 1-7 of PAL's 8-field sequence, the tube camera's lag and
  comet memory over three frames, a LUT patch chunk, and the Unity model.
- For each: SHA-256 of the exact bytes of the before picture, the after picture, the decoded signal, the 8-bit and
  16-bit export pixels and the Run Log's recorded values. **Bit for bit, no tolerance** on the processor (the reference
  engine). The graphics card keeps its own check against the processor (`npm run test:gpu`).
- Recorded from the engine as it was before any speed change (commit 3b9030c).
- `npm run test:golden -- --cache` runs every case through the preview's stage cache, plus 70 "move one control and
  back" renders, each compared with a fresh render.
- Re-recording (`--record --reason "..."`) is only for a research change MolkeFKIC has approved; the reason is kept in
  the file's history.

An exported video was also compared frame by frame (FFmpeg framemd5) before and after the change: identical.
