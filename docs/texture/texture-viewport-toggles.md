# TEXTURE viewport toggles (5 Dec 2026, ticket T5)

Two buttons sit in a row over the picture: **Tile preview (T)** and **Wireframe (W)**. Both are also keys.

## What they do

- **Tile preview** repeats the picture to check seams. A set that tiles sideways (a trim sheet) shows 5 copies across
  and 1 high. A set that tiles up and down shows 5 high. Every other set shows 3 by 3. Copies are dimmed so the middle
  one stays clear. The rule lives in `tileOffsets()` in `src/texture/model.ts`.
- **Wireframe** draws every edge of the model's UV layout over the picture (the green wires). It needs a loaded model
  or a UV layout PNG. With Tile preview on, the wires and the UV picture show over the middle copy only.

## One setting, three places

The buttons flip `ui.tiled` and `ui.uvWires`. The Tiled view tick (View box) and the Show UVs tick (Model box) flip
the same two settings, so a change from any of them shows in all. The buttons re-read the settings on every draw.

## What is not here

Wireframe works on the 2D picture only. A wireframe on the 3D light box needs `src/texture/lightbox.ts`, which this
ticket may not touch. It is a small follow-up there.

## Files

| File | Owns |
|---|---|
| `src/texture/panels/viewport.ts` | The two buttons, the W key, the tile preview drawing and fit. |
| `src/texture/model.ts` | `tileOffsets()`. |
| `src/texture/help-view.ts` | Help text for both buttons. |
| `tools/texture-view-test.ts` | Copies per tiling mode, UV wire edge counts. |

## Check

```
npx esbuild tools/texture-view-test.ts --bundle --platform=node --format=esm --log-level=warning --outfile=node_modules/.cache/texture-view-test.mjs && node node_modules/.cache/texture-view-test.mjs
```

It runs in `npm run verify`. The browser click-through of both buttons and both keys passed on 5 Dec 2026.
