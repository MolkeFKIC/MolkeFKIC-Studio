# TV Chain speed: how it works now (rounds 1-4, 2-4 Dec 2026)

MolkeFKIC's ask: make the app, and the TV Chain most of all, fast for large and long videos on a PC (64 GB, Ryzen 9,
RTX 4070). His rule: **no change may alter the research, the maths or the output** (`docs/tv-chain/golden-outputs-test.md`).
The round-by-round history is in git.

## Where a frame runs

- **Graphics card, whole chain** (`src/chain/gpufront.ts`, `gpu.ts`, `gpukit.ts`): framing, A to D, E and F, G, I
  (component and composite studio tape), H, J, K (with the deflector), N (home VHS), L and M, with one upload and one
  read-back per frame. `render()` uses it for a picture, a signal, or an EDIT frame with one full-strength clip
  (`onCardPlan` in `src/chain/engine.ts`). Mixes, keys and extras run on the processor. The Run Log says which
  ("graphics card for the whole chain (card name)").
- **Random numbers on the card** (`dsp.ts` `seekRng`, `gpu.ts` `gauss`): Mulberry32 jumps to any point in its
  sequence, so the card makes the same snow, tape noise, film grain and pickup noise as the processor (same seed,
  same order: `receptionDraws` and `colourUnderDraws` list every draw). When Box-Muller meets an exact 0 (once in 4
  billion) the card flags it and that frame is made again with the processor's numbers.
- **Card memory** is reused between frames (`GpuPal.take/give`).
- **Processor engine** stays the reference. Its two busiest filters (`convolve`, `resamplePlane`) run as WebAssembly
  SIMD (`src/chain/wasm/dsp.wat`, built by `tools/build-wasm.mjs`), adding in the same order as the JavaScript. The
  app checks the two match at start-up and falls back to JavaScript if they differ. `npm run bench -- --no-simd`
  runs without it. `convolve` also keeps four running sums at once in the JavaScript path, same order, same bits.

## Threads, workers and memory

- Exports, Make LUT, noise plates and the speed test use every processor thread but one (up to 32), as memory allows
  (`src/chain/perf.ts`).
- Videos (16-bit RGB from FFmpeg) and capture EXRs go to the engine workers as they come from the file and are
  unpacked there (`src/chain/frames.ts`). The same holds for EDIT export (`src/edit/sources.ts`) and for scrubbing.
  A tube-camera look still unpacks on the main thread (its memory of earlier fields lives there).
- The next four frames are read ahead while the current one is handed out, in order. Workers hand the encoder its
  R G B bytes directly. Exports stream frame by frame, so memory depends on the thread count, not the clip's length.
- EDIT playback (`src/edit/preview.ts`, `clean.ts`, `cleanworker.ts`) unpacks and frames the clean picture on
  background workers, three frames in flight, and never unpacks a skipped frame.
- Every `ImageBitmap` made for the screen is closed as soon as the next replaces it. Every FFmpeg the app started is
  stopped on reload, crash or quit (`electron/media.cjs`, `main.cjs`). HOME COMPUTER colour cycling stops while
  another tab shows.

## Preview stage cache

`src/chain/cache.ts`: moving one control re-runs only the stages that read it. A stage is reused only when every
setting it could read is unchanged (keys list what a stage must NOT read, so a new setting counts by default), and
results are copied in and out, never shared.

## Start-up

Tabs start when first needed and the rest one at a time while the app is idle (`src/main.ts`, `src/files.ts`).
Inline workers are carried as plain text and become a worker when first started (`vite.config.ts`).

## Performance box

TV CHAIN tab, bottom: export threads and memory (both automatic by default), and a **Speed test** that runs 50
frames of the open clip as an export does, writes nothing, and shows frames a second and where each frame's time goes.

## Measured (cloud test machine, 4 threads, no graphics card)

| What | Before the speed work | Now |
|---|---|---|
| Six looks, one 1080p picture, processor (`npm run bench`), round 2 four-sum filters | 10.2 s | 6.5 s |
| Same, round 4 SIMD (a separate run) | 7.6 s | 4.9 s |
| Noise per frame on the processor (home TV + VHS LP + camera) | 131 ms | 0.5 ms |
| Page ready after the loading window | 1.49 s | 0.57 s |
| Longest freeze at start | 1,071 ms | 226 ms |
| Pauses over 50 ms in an 80-step session | 6 | 1 (longest 56 ms) |
| Whole-app memory over a 4-minute session | | flat, about 950 MB |

Card speed must be read on the owner's PC (the cloud's software card checks the maths, not the speed): the Run Log shows
where a frame ran and how long it took.

## How it is checked

`npm run test:golden` bit for bit with and without the cache; `npm run test:gpu` checks every card stage against the
processor (decoded pictures within 1e-3; looks with a digital quantiser: at most 0.5 % of values over 1e-3, mean
under 1e-4, none over two 8-bit codes; random numbers within 1e-3 of `rng()`; a redone frame matches).

## Next options

- A RAM cache of finished preview frames for scrubbing back and forth through a video.
