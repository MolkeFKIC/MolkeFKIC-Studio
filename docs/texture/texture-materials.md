# TEXTURE materials tools (5 Dec 2026, ticket T10)

Tools for the Materials view plus eight starter smart materials. All the logic is plain functions in
`src/texture/tools/`. The panel (`src/texture/panels/materials.ts`) is not wired into the tab yet, so the tab looks
and is wired in (5 Dec 2026).

## Files

| File | Owns |
|---|---|
| `tools/anchor.ts` | Anchor point: scale and turn round it (`forward`, `backward`, `moveAnchor`). |
| `tools/path.ts` | `flattenPath` (Catmull-Rom smoothing), `polygonCoverage` (4 by 4 samples, even-odd). |
| `tools/fill.ts` | `fillPolygon`, `strokePath` (path stroke with any brush, optional symmetry). |
| `tools/symmetry.ts` | `copies`, `SymmetricStroke`: mirror left and right, top and bottom, both, or radial 2 to 32 arms. Mirror lines sit anywhere. |
| `tools/picker.ts` | `pickMaterial` (every map at a spot), `materialBrush` (a brush that paints it). |
| `tools/quickmask.ts` | `QuickMask`: dabs, invert, to selection, to layer mask, red overlay. |
| `tools/levels.ts` | `levelsLayer` on one map or the mask, `autoLevels`. |
| `tools/projection.ts` | `projectMaterial`: lay a material picture through move, scale and turn, repeating or not, limited by polygon or selection. |
| `tools/brushes.ts` | `smudgeBrush`, `cloneBrush`, `cloneOffset`. Smudge and clone already live in `brush.ts`. |
| `tools/smart.ts` | The eight smart materials, `renderSmart`, `applySmart`. |
| `tools/over.ts` | Shared pixel "over" maths for straight-alpha layers. |

## Smart materials

Brick, plaster, wood planks, concrete, rusty metal, floor tile, fabric, cobblestone. Each fills Colour, Height,
Roughness, Metal and AO, and repeats without a seam (the test checks `px(u + 1, v)` equals `px(u, v)` at scale 1 and
2). They come from our own noise code, so no asset needs a licence row. `applySmart` adds one paint layer with
`material: true`, then calls `setWorkflow(s, workflowOf(s))` as `texture-layers.md` asks. Maps the set has switched
off are skipped and returned in `skipped`.

Options: seed, scale (cell counts round to whole numbers, which keeps the repeat seamless), wear, colours.
The pattern is made at 256 to 2048 pixels square and repeats over the sheet. Cost grows with the square of the size.

R5 named CC0 photo sets (ambientCG, Poly Haven) for bundled materials. T10 ships none: the starter pack is
generated, and T11 imports photo sets.

## How the tools handle the maps

- Path, polygon fill and projection write with straight-alpha "over", so see-through edges stay clean.
- `pickMaterial` reads the flattened set through `composite` with a one pixel wide proxy, so a pick never allocates a
  full sheet.
- Clone offset follows the brush engine: it reads from `x - dx`, so `dx` is start minus copy-from spot.


## Not done here

- Brush stamping with symmetry in the live canvas (wired: `painting.ts` uses `SymmetricStroke` when the Symmetry setting is on).
- Bezier handles on path points. Points plus smoothing cover the same lines with one click per point.
- Smart materials from photos: that is the existing material bench (`material.ts`) and T11.

## Checks

`tools/texture-materials-test.ts` (98 checks). Run it with `npm run test:texture-materials`. Without the script:

```
npx esbuild tools/texture-materials-test.ts --bundle --platform=node --format=esm --outfile=node_modules/.cache/texture-materials-test.mjs
node node_modules/.cache/texture-materials-test.mjs
```

`npm run test:texture`, `npm run test:golden` and the T1 Unity freeze test pass unchanged.
