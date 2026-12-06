# TV Chain M1: the reference engine and viewer (1 Dec 2026)

M1 is the first working TV Chain: a picture goes in, the middle of the 1985-95 chain runs on it, and the TV CHAIN tab
shows it with a before/after wipe. Every number comes from `docs/tv-chain-spec.json`; the code never retypes one.

## How to use it (MolkeFKIC)

1. Open MolkeFKIC Studio and click **TV CHAIN** at the top.
2. **Open capture** and pick a folder inside `TVChainCaptures` (made with the Home key in the game's Play mode), or
   **Open picture** for one EXR, PNG or JPEG, or drop a file on the picture. **Bars 100**, **Bars 75** and **Test card**
   are built in.
3. Pick **Studio master** (gameplay target) or **Home TV** (menus, title cards, screens).
4. Drag the green wipe line (or the slider under the picture): **before** on the left, **after** on the right.
   B / W / A show before, wipe or after; D turns the wipe up and down.
5. Hover any control: the tooltip says what it does, its spec value, how sure we are and the source. **STAND-IN** means
   no period source yet.
6. **Save after / before / pair** write PNGs (768 x 576, 4:3) and the **Run Log** (every setting and stand-in) to Downloads.
7. **Bars test** measures the PAL encoder and decoder against BT.470. All checks should say PASS.

## The chain in M1

| Stage | What runs | Main spec rows |
|---|---|---|
| A (stand-in) | exposure in stops; framing into 4:3 (centre cut, 432-line letterbox, squeeze) onto the 702 x 576 picture of the Rec. 601 grid | `A.key_illuminance` (lighting itself is M3) |
| D camera | Rec. 709 → EBU camera RGB; gamma 0.45 with 4.5 toe (or the BBC 0.4 curve); knee 0.88, slope 0.21 (gamma domain); clip 1.03; saturation; H detail at 3.25 MHz (kept below 4.43), V detail [−¼, ½, −¼], coring | `D.*` |
| G studio digital | Y Cb Cr 8-bit codes (1-254), period luma FIR, period chroma FIR 4:4:4 → 4:2:2, line-end ramp, back to R'G'B' | `G.*` |
| H PAL encode | full 64 µs lines at 4 fsc (17.734475 MHz): sync 4.7 µs, burst 10 cycles at 5.6 µs ±135°, Y' 5.5 MHz, U/V Gaussian (3 dB at 1.3 MHz), V-switch, fsc = 283.75 fH + 25 Hz; optional legaliser | `H.*` |
| J transmitter (Home TV) | 5.5 MHz band limit; negative modulation clip (carrier ≥ 0) | `J.modulation`, `H.video_bandwidth` |
| K reception (Home TV) | Gaussian noise in the video band at the weighted S/N (44 dB; weighted → unweighted by the UK budget's 8 dB); optional single echo | `K.*`, `J.uk_main_tx_budget` |
| L decoder | notch at fsc (−20 dB, 2.2 MHz), chroma band-pass (Q 3), burst-locked demodulation with V-switch, ACC from the burst, PAL-D delay line (or PAL-S), phase error, TDA8362 peaking, chroma delay 60 ns | `L.*` |
| M picture tube | 2.5 tube law + brightness giving effective 2.35 at mid grey; black floor peak/30 (home) or /160 (monitor); Philips 1986 or EBU phosphors, D65; overscan 6 % (home); then to sRGB for your screen | `M.*` |

**Studio master** = A, D, G, H, then the monitor's decoder (same filters, no peaking or delay) and an EBU monitor
(160:1, no overscan). **Home TV** = all of the above plus J and K, the set's decoder and the home tube (look a).

Not in M1 (later milestones): lighting, lens, tube/CCD pickup, film and telecine (M3); tape and VHS (M4); interlace
motion and field-by-field view (needs moving captures); waveform and vectorscope, video and sequence I/O, LUT export,
GPU engine (M2); measurement against reference frames (M5).

## The done test

`npm run test:chain` (also run by GitHub before every Windows build):

- 40 colour-bar checks: levels, sync width, burst start/length/amplitude/phase, subcarrier frequency measured from the
  burst's phase drift (4 433 618.75 Hz ± 1), chroma amplitude and phase of every bar, 133 % peaks, luma/chroma timing
  (±50 ns), and 100 % and 75 % bars after encode + decode. Rows marked "BT.470" use the standard's tolerance; the
  others say "our tolerance".
- EXR round trip (half-float ZIP, the capture tool's format).

Result on 1 Dec 2026: **41 of 41 pass**. The independent Python oracle (`tools/chain_oracle.py`, standard library only)
rebuilds the encoded bar line from the BT.470 equations and agrees to within 0.00004 of white on every bar, and
measures the sync (4.700 µs) and burst (0.4286 p-p, 225°) itself:

```
npm run test:chain -- --json bars.json --stills out/
python tools/chain_oracle.py bars.json
```

`--stills out/` writes before/after PNGs and Run Logs for the bars and the test card on both paths; add
`--exr capture/frame_000000.exr --ev 0` to do the same for a capture.

## Stand-ins added by the engine (listed in every Run Log)

Picture gate and burst envelope rise 0.3 µs; line-end ramp 4 samples; 4:2:2 → 4:4:4 interpolation by neighbour mean;
detail coring 1 % of white; detail band-pass Q 1.5; demodulator low-pass 2 MHz; studio monitor decoder uses the TV
set's filters without peaking. Two pending proposals are used as defaults and named in the Run Log: gap 23 (chroma
band-pass Q 3) and gap 25 (2.5 tube law + brightness). Each is one slider to change.

## Files

`src/chain/`: `spec.ts` (reads the spec table), `settings.ts` (defaults per look, which spec row each control uses),
`exr.ts` (EXR read/write), `dsp.ts` (filters, resampling, colour maths), `camera.ts` (A framing + D), `digital.ts` (G),
`pal.ts` (H, J, K, L), `display.ts` (M), `signals.ts` (bars, test card), `engine.ts` (runs the chain, Run Log),
`measure.ts` (bars test), `worker.ts` (runs the engine off the main thread), `ui.ts` (the TV CHAIN tab).
`tools/chain-test.ts` (test runner), `tools/chain_oracle.py` (independent check).
