# TEXTURE Unity export freeze

The Unity export of the TEXTURE tab is frozen. The overhaul may add new export types (T12), but every file the current
export writes must stay byte for byte the same.

## What is frozen

`exportFiles()` in `src/texture/export.ts`, with the Unity importer and Blender add-on text from `src/texture/scripts.ts`.
The check runs three fixed sets (a 96 x 64 16-bit tiling wall with trims, an atlas and a UV keep mask, a 48 x 48
see-through decal, and a Quake-era cave set with glow). Each goes through all 6 presets and 3 edge modes, plus padding,
DirectX normals, 8 and 16 bits, layered PSD files, no scripts, and every filter setting. That is over 600 fingerprints:
one for each file (name and exact bytes, SHA-256) and one for each whole export. Pictures come from formulas, so they
match on every machine.

The test also exports everything twice in one run. The two runs must match, which proves the export is repeatable.
Result today: repeatable, no differences.

## Re-run it

```
npx esbuild tools/texture-unity-test.ts --bundle --platform=node --format=esm --log-level=warning --outfile=node_modules/.cache/texture-unity-test.mjs
node node_modules/.cache/texture-unity-test.mjs
```

It prints `OK` or the files that moved. Run it with `npm run test:texture-unity`.

Fingerprints: `docs/texture/unity-export-golden.json`. Record again (`node node_modules/.cache/texture-unity-test.mjs --record`)
only after MolkeFKIC approves a change to what the export writes, never to make a refactor pass. The same rule as
`docs/tv-chain/golden-outputs-test.md`.

The pictures are painted through `planeOf` and `fromFloat`, so a change to those also moves every fingerprint. Check there first when everything fails at once.
