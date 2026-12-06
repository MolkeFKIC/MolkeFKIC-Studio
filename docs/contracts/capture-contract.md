# Capture contract (Unity → StudioCG TV Chain)

**Version 1, 1 Dec 2026.** Shared between `the game repo` (writes captures) and `MolkeFKIC/StudioCG`
(the TV Chain mode reads them). **Change both sides together** and bump `contractVersion` when a field changes meaning.
A copy lives in the project files at `contracts/capture-contract.md`.

Written by: `Assets/_Game/Scripts/Look/Capture/TvChainCapture.cs` (+ `TvChainCapturePass.cs`). How to use it: `tv-chain-capture.md`.

## 1. Folder

One folder per capture:

```
TVChainCaptures/
  2026-12-01_17-05-33_Pub/          <local date>_<time>_<active scene, spaces → _>
    capture.json
    frame_000000.exr
    frame_000001.exr
    ...
```

- Frames are numbered from **0**, six digits, with no gaps except those listed in `frames.lostFrames`.
- `capture.json` is written when the capture starts (`complete: false`) and again when the last frame is on disk
  (`complete: true`). A folder with `complete: false` was cut short (game stopped, scene changed): its frames are still good.

## 2. The frames (EXR)

| Property | Value |
|---|---|
| File | OpenEXR, scanline, **ZIP** compression, one file per frame |
| Channels | **R, G, B, A** as **half float** (16-bit). **A is always 1.0: ignore it** |
| Size | the game's render size (`image.width` × `image.height`), e.g. 1920 × 1080. Not resampled |
| Orientation | standard EXR: first row = top of the picture |
| Encoding | **linear scene light**: no tonemap, no grade, no LUT, no gamma. Values above 1.0 are kept (HDR) |
| Primaries / white | **Rec. 709 / sRGB primaries, D65** (Unity's linear colour space) |
| Scale | Unity's own units: 1.0 = "diffuse white" as the game's lighting is set up. No exposure applied (see `notAppliedGrade.postExposureEV`) |
| What's in it | the **world camera only**, read **before URP post-processing**: opaques, sky and transparents are in. **Not** in it: Volume colour grade, tonemapping, bloom, the Broadcast look (source, transmission, tape), screen effects, FXAA/SMAA, and every UI canvas |
| Precision | while capturing, the colour buffer is switched to 64-bit (RGBA16F) unless `image.hdrPrecisionWhileCapturing` says 32-bit (R11G11B10F: ~6-bit mantissa, no negatives) |

## 3. Timing

- `frames.fps` is **50** (one frame per PAL field time) or **25** (one per frame).
- Game time is locked with `Time.captureFramerate`: **frame n is exactly n / fps seconds of game time after frame 0**,
  however slowly the PC saved them. Real time is irrelevant.
- 50 fps captures are **progressive frames at field rate**, not interlaced fields. The app makes the fields
  (frame 2k → field 1, frame 2k+1 → field 2, or line-select as it sees fit).
- A Burst capture is `burstFrames` long (50 by default = 1 s at 50 fps).

## 4. capture.json

Unity's `JsonUtility` writes it: field names exactly as below, colours as `{"r","g","b","a"}` (linear, 0–1+), vectors
as `{"x","y","z"}`. Readers must **ignore unknown fields** (so Unity can add fields without a version bump).

```jsonc
{
  "contractVersion": 1,
  "tool": "Unity TV Chain Capture",
  "complete": true,
  "dateLocal": "2026-12-01T17:05:33+00:00",
  "dateUtc": "2026-12-01T17:05:33Z",
  "unityVersion": "6000.3.28f1",
  "appVersion": "0.1",
  "buildHash": "5644880…",          // Git commit in the Editor; "build:<buildGUID>" in a Development build
  "gitBranch": "main",
  "scene": "Pub",
  "loadedScenes": ["Bootstrap", "Pub"],
  "image": {
    "width": 1920, "height": 1080,             // the real size of the frames
    "screenWidth": 1920, "screenHeight": 1080,
    "renderScale": 1.0,
    "file": "…", "colourEncoding": "…", "capturePoint": "…", "orientation": "…",   // human-readable reminders of section 2
    "hdr": true,
    "hdrPrecisionWhileCapturing": "64-bit (RGBA 16-bit float)",
    "sourceBufferFormat": "R16G16B16A16_SFloat",  // the camera buffer Unity actually rendered into
    "flippedBySetting": false
  },
  "frames": {
    "fps": 50, "mode": "Burst", "count": 50, "durationSeconds": 1.0,
    "filePattern": "frame_{index:000000}.exr", "firstIndex": 0,
    "lostFrames": [],                          // indices that failed to save, if any
    "timing": "…",
    "unityFrameAtStart": 1234, "gameTimeAtStart": 56.78
  },
  "camera": {
    "name": "PlayerCamera",
    "verticalFovDegrees": 60, "horizontalFovDegrees": 91.5, "aspect": 1.777,
    "nearClip": 0.05, "farClip": 300,
    "physicalCamera": false, "focalLengthMm": 0, "sensorSizeMm": {"x": 0, "y": 0},
    "positionAtStart": {…}, "rotationAtStart": {…}    // world metres / Euler degrees
  },
  "antiAliasing": {
    "msaaSamples": 1,
    "postAntiAliasing": "None",               // FXAA / SMAA / TAA setting on the camera (they run in post: not in frames)
    "inFrames": "none"                         // what actually affects the frames (MSAA, TAA jitter)
  },
  "notAppliedGrade": {                         // what the game would do next. NOT in the frames. For reference / fitting
    "note": "…", "lookProfile": "Look_7_Example_v2",
    "postExposureEV": 0, "contrast": 0, "saturation": 0, "hueShift": 0, "colorFilter": {…},
    "whiteBalanceTemperature": 0, "whiteBalanceTint": 0,
    "tonemapping": "None",
    "broadcastActive": true, "broadcastSource": "StudioCamera", "broadcastTransmission": true
  },
  "ambient": {
    "mode": "Trilight", "skyColor": {…}, "equatorColor": {…}, "groundColor": {…}, "intensity": 1,
    "skybox": "", "fog": false, "fogColor": {…}, "fogMode": "Exponential", "fogDensity": 0.01,
    "fogStart": 0, "fogEnd": 300, "lightmapCount": 4
  },
  "lights": [                                  // every enabled light at the start of the capture
    { "name": "Bar Lamp", "type": "Point", "bakeMode": "Baked",   // Realtime / Mixed / Baked
      "shadows": "Soft", "color": {…}, "intensity": 2.5,
      "useColorTemperature": true, "colorTemperatureK": 2700, "range": 6, "position": {…} }
  ]
}
```

## 5. What the app should do with it

- Read the EXRs as **stage A input (scene light)** of the chain. The app supplies its own exposure / white balance;
  `notAppliedGrade` and `lights[].colorTemperatureK` are hints for a starting point (e.g. balance to the lamps' Kelvin).
- Refuse or warn when `contractVersion` is higher than it knows, `image.hdr` is false (highlights clipped at 1.0),
  or `hdrPrecisionWhileCapturing` is 32-bit (banding in lifted shadows).
- Treat `complete: false` as a usable but short capture.

## 6. Change log

| Version | Date | Change |
|---|---|---|
| 1 | 1 Dec 2026 | First version |
