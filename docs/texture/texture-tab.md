# TEXTURE tab (4 Dec 2026)

MolkeFKIC's brief (3 Dec): texture sheets, trim sheets and atlases for Blender models (FBX, hand-unwrapped, usually a
1024 sheet painted in Photoshop). Templates and custom sizes, the UV layout or FBX loaded, full painting with a huge
brush list, paste with resize, period palettes up to early PS2 plus free colour, export with bleed or kept alpha,
tiling in one or both directions, layers, PBR with a lit view and a movable light, painting on the model "like
Substance Painter", 8-bit and 16-bit, and his own templates.

Unlike the other tabs this one is a modern tool: only the **Era look** box is period-limited. Nothing here touches
the TV Chain or any other tab's output (`npm run test:golden` stays bit-identical).

## Where each part lives (`src/texture/`)

| File | What it does |
|---|---|
| `plane.ts` | Pixel storage: 64 x 64 tiles, 8 or 16-bit, copy-on-write (History keeps whole sets cheaply). |
| `set.ts` | A texture set: size, maps (colour, height, roughness, metal, AO, emission), layers, trims, atlas. |
| `composite.ts` | Layers: blend modes, masks, clipping, adjustment and fill layers. |
| `brush.ts`, `library.ts`, `tips.ts` | The brush engine (stroke buffer, flow, wet edges, smudge, clone, heal…) and the 173 brushes in 17 folders. |
| `filters.ts` | 67 effects and generators in 8 folders (blurs, noise, seamless, grunge, bricks, planks, …). |
| `maps.ts` | Normal from height (OpenGL, green up), seamless when the set tiles. |
| `templates.ts` | 18 templates (props, trims, tiling walls, atlases, decals, era sizes) and MolkeFKIC's own (Save as template; kept in app storage `fkic.texture.templates`; `.textemplate` files to export and import). |
| `lightbox.ts` | The 3D light box (three.js): lit / unlit / PBR, the movable sun, painting on the model by projection, the GPU bakes (normals, positions, AO). |
| `model.ts` | Loading FBX, OBJ and glTF; UV wires and islands. |
| `kit.ts` | Hand-painted kit: curvature, gradient, painted light, edge wear. |
| `material.ts` | Material from a photo: de-light, height from 7 band-pass levels, AO from height, roughness, metal by colour pick, PBR check. Ideas from Materialize (Bounding Box Software, GPL-3); fresh code, none of theirs. |
| `trim.ts` | Trim strips (flat, bevel, round, groove, step, ridge), trim JSON, the atlas packer (shelf packing, edges extruded). |
| `era.ts` | Era looks: PS1 4/8-bit, N64 16-bit and CI4, Quake-style and Doom-style shared palettes (stand-ins, not id Software's data; Quake's last 32 colours glow and export as Emission), 3dfx Voodoo 565 dithered, Dreamcast, PS2 4/8-bit, each with its texture-memory meter. |
| `export.ts` | PNG writer (8/16-bit), packing presets (master-material M_Master ORM, URP Lit, Blender/glTF, HDRP mask map, hand-painted, every map on its own), edge bleed or kept alpha, `texset.json`, `.trim.json`, `.atlas.json`, the Unity importer and the Blender add-on. |
| `psd.ts` | Layered Photoshop files (Export > Also layered Photoshop files): one `.psd` per map in `Photoshop~` (Unity skips folders ending in ~), every layer with its name, opacity, blend mode, clipping and hidden state; 16-bit sets in an `Lr16` block as Photoshop writes them; adjustment layers baked as pixels. Uncompressed. Checked by reading the file back and by ImageMagick. |
| `project.ts` | Save / open a set (`.texset`) and the autosave (IndexedDB `fkic-texture`). |
| `warp.ts` | Placing a pasted picture with warp handles. |
| `ui.ts` | Start-up only (about 30 lines): it runs the panels in `panels/index.ts`. Keys: `src/keys/texture.ts`. Help: the `texture` page of `src/help/manual.ts`, which lists every `help-*.ts` here. |
| `panels/` | One file per box or job (sets, tools, layers, painted, materials, generators, import, bake, export, light, docks, history). `context.ts` holds what they share. |
| `autosave.ts`, `hdr.ts`, `export-presets.ts`, `bake.ts`, `gen/`, `tools/` | Autosave of all slots, sky and .hdr, export types, GPU baking, the eight generators, the Materials tools. |

## Painting on the model

The light box renders the camera's depth, then draws every mesh in UV space writing each texel's screen position,
whether the camera sees it and how much it faces the camera. Dabs are applied to the texels under them (a 2-texel
grow covers seams). Smudge, blur and sharpen, and sets bigger than 2048, paint at the UV point under the pen
instead. UVs outside 0..1 (tiling, or slightly-out FBX UVs) are wrapped per triangle for these passes. A stroke may
start off the model; it begins where it first reaches it. F frames the model again.

## The overhaul docs (map #37)

Panels `texture-panels.md`, boxes and autosave `texture-docks-autosave.md`, layers `texture-layers.md`, Painted
`texture-painted.md`, Materials tools `texture-materials.md`, generators `texture-generators.md`, slots
`texture-sets.md`, import `texture-import.md`, baking `texture-baking.md`, export types `texture-export-types.md`,
the frozen Unity export `texture-unity-freeze.md`, light box and sky `texture-lighting.md`, tile preview and
wireframe `texture-viewport-toggles.md`. The tile preview (T) repeats the sheet to check seams; the wireframe (W)
draws the UV wires.

## Checks

`npm run test:texture` (`tools/texture-test.ts`, golden `docs/texture/golden.json`): bleed, normal from height,
the PNG writer, brush strokes with material brushes, wrap painting, filters, every export preset and edge mode, save
and open, History forks, the material bench, trims, the atlas, era colour counts and templates. 108 checks. Each area has its own test: `npm run test:texture-<area>` (autosave, bake, export, gen, import, layers, light, materials, painted, sets, unity, view). `verify` runs them all.
Re-record the golden only for a deliberate change to a TEXTURE output.

The 3D parts (light box, projection, GPU bakes) need a browser: they were checked with Playwright and Chromium
(swiftshader) on a cube, a cylinder, a sphere and MolkeFKIC-style FBX files.
