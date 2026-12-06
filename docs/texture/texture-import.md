# TEXTURE: import PBR map folders and brushes

Ticket T11 (#54). The TEXTURE tab reads plain picture files only. It does not read `.sbsar` (compiled Substance
materials) or `.spsm` (Painter presets). R4 (#41) found the licence for reading `.sbsar` unclear and `.spsm` closed, so
the answer is to export plain map pictures from Painter instead. If MolkeFKIC wants `.sbsar` later, the licence question
goes to Adobe first.

## Code

- `src/texture/import.ts`: pure logic, checked by `tools/texture-import-test.ts`.
  - `roleOf(path)` finds the map from the file name. `groupFiles(paths)` makes one material per folder and name prefix.
  - `buildMaps` resizes the pictures (bilinear) and makes the float planes a layer holds. `addImportedLayer` switches on
    the maps it needs and adds a top layer. `importedSet` makes a new tiling set at the pictures' size.
  - `tipFromImage`, `tipToText`, `tipFromText`: brush tips, 128 x 128.
- `src/texture/library.ts`: `brushFile`, `readBrushFile`, `brushFromTip`. A brush file is `molkefkic-texbrush`, version 1.
- `src/texture/panels/import.ts`: the Import box. It sets `tex.importBox`. Picks a folder or files, lists the materials
  found, then Add as a layer or Open as the set. Brush pictures, Open brush file, Save my brushes.
- `src/texture/help-import.ts`: help text.

## Names that are found

| Map | File name endings (any case, `_`, `-`, `.` or space in between) |
|---|---|
| Colour | BaseColor, Albedo, Diffuse, Color, Col, Diff |
| Normal | Normal, Normals, Nor, Nrm, NormalGL (OpenGL), NormalDX or DirectX (green is flipped) |
| Roughness | Roughness, Rough, Rgh |
| Glossiness | Glossiness, Gloss, Smoothness: turned into roughness (1 minus the value). A real roughness map wins. |
| Metal | Metallic, Metalness, Metal, Met, Mtl |
| Occlusion | AmbientOcclusion, Occlusion, Mixed_AO, AO |
| Height | Height, Displacement, Disp, Bump, Hgt |
| Emission | Emissive, Emission, Emit, Glow |
| Packed | ORM, ARM, OcclusionRoughnessMetal: red is occlusion, green roughness, blue metal |

A name that ends in none of these is not used. It is listed under "Not used" for its material. If a folder holds both an
OpenGL and a DirectX normal map, the OpenGL one is used.

## Rules

- Colour and Emission keep their picture values as they are (sRGB). Scalar maps use the picture's brightness for the
  value and its alpha for coverage, the same as the existing Import into map button.
- Pictures are read at 8 bits a channel (the browser decodes them that way), even for 16-bit PNG files.
- Add as a layer resizes to the open set. Open as the set takes the Colour picture's size (else the biggest) and tiles
  both ways, and goes through History so Undo brings the old set back.
- A brush tip uses a picture's alpha when it has any see-through pixel. Otherwise it uses brightness, flipped when the
  picture is mostly light (dark marks on white paper). Brush files carry the tip pictures. Tips are also kept in app
  storage (`studiocg.texture.import.tips`) so they survive a restart.
- Brush files drop unknown settings, replace non-numbers with the default, and refuse tips that are not 128 x 128.
- Starter brushes and materials are not shipped here. R5 (#42) lists the CC0 sources. The ambientCG and David Revoy
  rows for `docs/project/licences-and-sources.md` belong to whichever ticket bundles them.
