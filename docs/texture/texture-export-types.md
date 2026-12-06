# TEXTURE: export types and presets

Ticket T12 (#55). The Export box has three types. Export for Unity is the frozen export and is untouched. PBR and
Non-PBR are new.

## Code

- `src/texture/export-presets.ts`: `KINDS`, `LOOKS`, `FORMATS`, `SIZES`, `planExport` (what an export will do, with
  warnings), `exportAny` (every file of an export), `resizePx`, `tga`. EXR comes from `writeExr` in
  `src/chain/exr.ts`.
- `src/texture/export.ts`: `ExportOpts` gained optional `kind`, `look`, `format`, `size`, `heightBits`,
  `normalBits`, `smooth`. `OutMap` is now exported. `exportFiles` and `packSet` did not change.
- `src/texture/panels/export.ts`: Type, Look, File type, Size, Height bits and Normal bits. The Unity type shows the
  old controls.
- Help text: `src/texture/help-export.ts`. Check: `tools/texture-export-test.ts`.

## Rules

- `kind` left out or `unity` calls `exportFiles` and returns its files byte for byte. The new settings do nothing
  there. `tools/texture-unity-test.ts` (T1) must pass unchanged.
- Names keep the Unity pattern `MolkeFKIC_Textures/<Name>/<Name>_<Map>.<ext>`. New types add `<Name>_export.json`,
  not `texset.json`, so the Unity importer ignores them. `docs/contracts/export-contract.md` does not cover TEXTURE
  (R2, #39), so no contract change is needed.
- Looks. PBR: Unreal (ORM, DirectX normal, Height), Blender / glTF / Godot (ORM), Every map on its own. Non-PBR:
  Diffuse only, Diffuse and bump, Diffuse, normal, specular (Specular is 1 minus Roughness).
- Sizes 64, 128 to 4096, 8192. The size is the longer side, the shape stays. 64 is only for Diffuse only (pixel art).
  Another look asked for 64 gets the smallest size it allows, with a warning. 8192 and above 4096 warn about memory
  (a Float32 map at 8192 is about 1 GB, R3 #40). Shrinking averages a box of pixels, growing is bilinear, and pixel
  art look uses nearest pixel. The set is never resized.
- Bits. Height and Normal each choose 8 or 16. Other maps follow `bits` (Auto is the set's depth). TGA is always
  8-bit and warns when 16 was asked. EXR is always half float and linear: sRGB maps (colour, emission) are decoded to
  linear, data maps are written as they are. EXR drops alpha and warns.
- Normal maps are made unit length again after a resize.
- No JPEG.

## Known limits

- EXR writes three channels only (no alpha), because `writeExr` does.
- Non-PBR and PBR kinds do not write the importer scripts or PSD files. Use Export for Unity for those.
- The Export colour PNG button still writes a PNG colour map at set size.
