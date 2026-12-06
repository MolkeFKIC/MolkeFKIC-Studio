# TEXTURE light box: sky, Unity look and views (5 Dec 2026, ticket T13)

The light box (the 3D view beside the picture) gets a sky, a Unity-style preset, single-map views and a model
wireframe. All of it is preview only. The TV Chain, the export and the Unity freeze test never see it.

## What it does

- **Unity look** (button): sun at rotation 50, -30 (height 50, azimuth 60 here), warm white `#FFF4D6`, intensity 1
  (three.js value pi, because Unity's lit shader does not divide by pi), Unity-default sky for ambient light and
  reflections, Full PBR, neutral tone mapping. The sliders move to match. **Plain light** puts the old grey room back.
- **Sky**: Grey room (the old one), Unity default sky, or Your picture. Import takes a Radiance `.hdr`, read on
  your PC, never saved with the set.
- **Sky turn**: turns reflections and ambient light round the model. **Show the sky behind** draws it as the backdrop.
- **View**: Lit, Colour only, Normal, AO, Roughness, Metal, Emission. Each shows one map alone, unlit and not tone
  mapped. They show the stored number through the sRGB curve of the screen, so a roughness of 0.5 looks lighter than mid grey. A set lists only the maps it has (a height map also gives a Normal view).
- **Wireframe on the model**: green edges over the surface. The 2D picture keeps its own button (ticket T5).

## Where each value comes from

| Value | Status |
|---|---|
| Sun 50, -30, intensity 1, warm white | Unity's new-scene defaults, from memory of a default scene (guessed, check in Unity) |
| Intensity times pi | Reasoned from the shaders (three.js divides diffuse by pi, Unity does not). Check by eye against Unity |
| Sky colours (`UNITY_SKY` in `hdr.ts`) | Stand-in gradient eyeballed to a default Unity sky. Not measured |
| Neutral tone mapping | Guess. A default URP project may use none or ACES. Switch in `setTone()` if the Unity look is off |

## Sky files and licences

No sky picture ships. The Unity sky is a gradient generated in `unitySkyPixels()`, so there are no HDR licence rows
to copy (MolkeFKIC chose this on #56). Poly Haven skies (CC0, see R5 on #42) work through Import.

## Not saved

The sky choice, sky turn, view and wireframe live on the light box for the session. `ui` settings and `context.ts`
are outside this ticket, so the Unity look sliders (direction, height, strength, room light) save as before and the
rest resets on restart.

## Files

| File | Owns |
|---|---|
| `src/texture/hdr.ts` | Sky maths, the generated sky, .hdr reading, preset numbers, view list |
| `src/texture/lightbox.ts` | Sky, tone mapping, single-map material, 3D wires |
| `src/texture/panels/dock-light.ts` | The controls |
| `src/texture/help-lighting.ts` | Help text. |
| `tools/texture-light-test.ts` | Sun maths, sky colours, .hdr reading, views |


## Check

```
npx esbuild tools/texture-light-test.ts --bundle --platform=node --format=esm --log-level=warning --outfile=node_modules/.cache/texture-light-test.mjs && node node_modules/.cache/texture-light-test.mjs
```

It runs in `npm run verify`. A browser run on 5 Dec 2026 (software WebGL) clicked Unity look, the wireframe tick
and the View select with no errors.
