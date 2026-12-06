# TEXTURE generators (5 Dec 2026, ticket T9)

Eight built-in generators make a tiling grey pattern from numbers. A generator layer is a material layer
(`material: true`, see `texture-layers.md`).

## The generators

All in `src/texture/gen/`, one file each. White means "marked", black means "empty or gap".

| Id | What it makes | Tiling rule |
|---|---|---|
| `bricks` | Rows of bricks, mortar, rounded edges, tone per brick | Rows kept even |
| `tiles` | Square or diamond tiles with grout | Whole counts, diamond folds both wraps |
| `lines` | Stripes at a whole-number slope, optional wobble | Whole repeat counts |
| `weave` | Plain or twill cloth, thread dips, fuzz | Threads kept to a multiple of four |
| `clouds` | Clouds, ridges or cells | Lattice wraps |
| `scratches` | Thin wandering lines | Drawn with wrap |
| `dirt` | Blotches with grain, stretchable into streaks | Lattice wraps |
| `edgewear` | Worn borders around random patches, with chips | Cell noise wraps |

Edge wear here follows random patches, not the model. Wear that follows the model's edges comes from T8's baked maps.

## Stored settings

`GenSettings` (`gen/types.ts`) is plain JSON: `{ v: 1, gen, seed, p, invert, fg, bg, into }`. `p` holds one number per
slider. `settingsToJson` and `settingsFromJson` (`gen/index.ts`) save and load it. Loading clamps numbers to the
slider range, drops unknown keys, and returns `null` for an unknown generator, so a smart material (T10) can store
the same text. `renderGenerator(settings, w, h)` gives the grey pattern. Same settings, same pixels: nothing uses
`Math.random` or the clock.

## The layer

`addGeneratorLayer(set, settings, name?)` writes the pattern on a new top layer.

- Colour runs from `bg` (black) to `fg` (white), alpha 1.
- Height, Roughness, Metal and AO get the grey as it is.
- Only maps the set has switched on are written. It returns `null` when none apply.
- It sets `material: true`, then calls `setWorkflow(set, workflowOf(set))`, so a layer made in the Painted view comes
  out locked.

## Panel and help

`src/texture/panels/generators.ts` exports `generatorsPanel(tex)`. It returns `{ box, build, make }`. Its settings
persist in local storage under `fkic.texture.generators`. `src/texture/help-generators.ts` holds `HELP_GENERATORS`.

## Checks

`tools/texture-gen-test.ts` (155 checks): same pixels twice, range 0 to 1, not flat, no seam in both directions,
another seed differs, invert, every slider at both ends, settings round trip, the layer is a material layer. Run it with
`npm run test:texture-gen`, or without the script:

```
npx esbuild tools/texture-gen-test.ts --bundle --platform=node --format=esm --outfile=node_modules/.cache/texture-gen-test.mjs
node node_modules/.cache/texture-gen-test.mjs
```

`npm run test:texture` and `npm run test:golden` pass unchanged.


## For T10 (smart materials)

Store a `GenSettings` per generator layer and call `addGeneratorLayer` to rebuild it.
