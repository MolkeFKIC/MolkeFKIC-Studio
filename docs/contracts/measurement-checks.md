# Measurement checks (Unity Look Lab ⇄ StudioCG TV Chain)

**Version 1 (draft), 1 Dec 2026.** Shared between `the game repo` and `MolkeFKIC/StudioCG`, with a copy in
the project files at `contracts/measurement-checks.md`. **Change both sides together.** The metric ids below are the
keys of a look file's `tolerance.metrics` and `measurements` blocks (`look-file.schema.json`), and StudioCG's
`tools/check-look-file.mjs` checks that this table and the schema list the same ids.

Why this file exists: a look is matched by measurement, not by eye. Both sides must compute the **same numbers the same
way**, or "Unity is within tolerance of the TV Chain render" means nothing. Section 1 is exactly what Unity's
**Unity > Look Lab > Measure Game View** window reports today (`Assets/_Game/Scripts/Editor/LookLabMeasureWindow.cs`,
commit 616a627). StudioCG's measurement tool (M5) must reproduce these definitions exactly before adding its own.

## 1. What is measured (implemented in Unity today)

### Input

- An **8-bit sRGB picture**: the finished Game view (Broadcast look and UI included), a PNG/JPG reference frame, or the
  average of a folder of them (each metric averaged over frames, ignoring frames where it is undefined).
- No resizing before measuring, except for `sharpness576` (below).
- StudioCG must measure its render **after** converting to the same 8-bit sRGB picture a player would see
  (the TV Chain's display output, quantised to 8 bits), not its internal float buffer.

### Shared definitions

| Term | Definition |
|---|---|
| Y′ | `0.299 R′ + 0.587 G′ + 0.114 B′` on the 8-bit codes (0-255), no linearisation (Rec. 601 luma weights on gamma-encoded values) |
| Linear RGB | sRGB decode per channel: `c ≤ 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055)^2.4`, with `c = code / 255` |
| XYZ | `X = 0.4124 R + 0.3576 G + 0.1805 B`, `Y = 0.2126 R + 0.7152 G + 0.0722 B`, `Z = 0.0193 R + 0.1192 G + 0.9505 B` |
| Lab | CIE L\*a\*b\*, D65 white (0.95047, 1, 1.08883), `f(t) = t > 0.008856 ? t^(1/3) : 7.787 t + 16/116` |
| Chroma C | `sqrt(a² + b²)` |
| Percentile q | from a histogram: the first bin where the running count reaches `ceil(q × N)`. Y′ bins are whole codes (Y′ rounded); L bins are 0.1 L wide (L × 10 rounded, 0-1000) |

### Metrics

| Id | Window row | Unit | Definition | Default tolerance |
|---|---|---|---|---|
| `pctBelow16` | % of picture <= 16/255 | % of pixels | share of pixels with Y′ ≤ 16 (unrounded Y′) | abs 2 (percentage points) |
| `yP05` | Y′ 5% | 8-bit code | 5th percentile of Y′ | abs 3 |
| `yP10` | Y′ 10% | 8-bit code | 10th percentile of Y′ | abs 3 |
| `yP25` | Y′ 25% | 8-bit code | 25th percentile of Y′ | abs 3 |
| `yP50` | Y′ 50% | 8-bit code | median Y′ | abs 3 |
| `yP95` | Y′ 95% | 8-bit code | 95th percentile of Y′ | abs 3 |
| `labBlackL` | Lab black | L\* | 1st percentile of L | abs 1.5 |
| `labMedianL` | Lab median | L\* | 50th percentile of L | abs 2 |
| `labWhiteL` | Lab white | L\* | 99th percentile of L | abs 2 |
| `chromaDark` | Chroma dark | C\* | mean C of pixels with L < 30 | abs 2 |
| `chromaMid` | Chroma mid | C\* | mean C of pixels with 30 ≤ L ≤ 70 | abs 2 |
| `chromaBright` | Chroma bright | C\* | mean C of pixels with L > 70 | abs 2 |
| `castShadowA` | Cast shadows a | a\* | mean a of neutral pixels (C < 10) with 5 ≤ L ≤ 25 | abs 1.5 |
| `castShadowB` | Cast shadows b | b\* | mean b of the same pixels | abs 1.5 |
| `castMidA` | Cast mids a | a\* | mean a of neutral pixels with 35 ≤ L ≤ 60 | abs 1.5 |
| `castMidB` | Cast mids b | b\* | mean b of the same pixels | abs 1.5 |
| `castHighA` | Cast highlights a | a\* | mean a of neutral pixels with 70 ≤ L ≤ 90 | abs 1.5 |
| `castHighB` | Cast highlights b | b\* | mean b of the same pixels | abs 1.5 |
| `sharpness576` | Sharpness at 576 lines | ratio | luma = Y′/255; area-average (box resample, both axes) to 576 lines high (width scaled to keep the aspect, rounded) unless already ≤ 576 lines; then mean \|4-neighbour Laplacian\| over the interior pixels ÷ standard deviation of the resized luma (0 if the deviation is ≤ 1e-6) | rel 0.05 (5%) |

A metric with no pixels in its band is **undefined** (Unity shows "-", files write `null`) and is not compared.

### Tolerances

`abs n`: pass when |Unity − target| ≤ n. `rel r`: pass when |Unity − target| ≤ r × |target|. `max n`: pass when the
metric itself ≤ n (for difference metrics such as ΔE). **All default tolerances are stand-ins** (1 Dec 2026): they are
roughly what a viewer could just notice on a 576-line picture, not measured limits. Tighten them once both sides have
measured the same test clip (master brief 4.3). A look file can carry its own values in `tolerance.metrics`.

## 2. ΔE2000 (StudioCG TV Chain, M5, 1 Dec 2026; not in the Unity window yet)

Implemented in StudioCG (`src/chain/lookmetrics.ts`, `deltaE`), so this is now the exact definition; Unity copies it
when its window gets a compare mode.

| Id | Unit | Definition | Default tolerance |
|---|---|---|---|
| `deltaE2000Mean` | ΔE00 | Two frames of the same size, 8-bit sRGB. Each pixel of each frame goes to Lab exactly as in section 1 (float32, D65). Per pixel: CIEDE2000 (Sharma, Wu and Dalal 2005, kL = kC = kH = 1, worked in double precision). The mean over every pixel. | max 2.0 |
| `deltaE2000P95` | ΔE00 | The same per-pixel values sorted ascending; the value at index ceil(0.95 × n) − 1 (n = pixel count). | max 5.0 |

What the two frames are is said with the set: in StudioCG an "After" column is the chain's before picture against its
after picture; a "Unity" column is the Unity model against the TV chain's after picture of the same capture.

Also on the list, not yet given ids: MTF50 from a slanted edge (luma and chroma), noise σ on flat patches,
cross-colour energy at 4.43 MHz, black and white levels on the bars test card. Give each an id here before either side
writes it into a file.

## 3. Rules

1. Same input, same numbers: both sides measure the same 8-bit sRGB frames. Report frame count and size with every set.
2. A metric changes meaning → bump this file's version, rename the id (never reuse an id for a new definition), and
   update `look-file.schema.json` in both repos and the project files in the same turn.
3. Unity's window prints these definitions at the bottom of every report (`LookLabMeasureWindow.Definitions`); keep
   that text and this file in step.
