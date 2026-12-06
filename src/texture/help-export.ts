// TEXTURE tab: help text for the export types. src/help/manual.ts shows it in the HELP window.
export const HELP_EXPORT = {
  title: 'Export: PBR, Non-PBR and Unity',
  body: [
    'The Type list picks what kind of export you want. PBR writes physically based maps. Non-PBR writes the older, hand-painted looks. Export for Unity is the original export and writes exactly the files it always did.',
    'PBR looks: Unreal Engine (BaseColor, Normal with green down, ORM, Height), Blender / glTF / Godot (BaseColor, Normal, ORM), and Every map on its own (one grey file for AO, Roughness, Metallic and Height). Non-PBR looks: Diffuse only, Diffuse and bump, and Diffuse, normal, specular. Specular is 1 minus roughness.',
    'File type: PNG (8 or 16 bit), TGA (8 bit only, because TGA has no 16-bit mode) or EXR (half float, linear light). Colour maps are converted from sRGB to linear in EXR. EXR does not carry alpha. There is no JPEG on purpose, since it throws detail away.',
    'Size is the longer side of the written files, from 128 to 8192. 64 appears only for Diffuse only, for pixel art, and is resized with hard pixels. 8192 is a large setting: each map needs about 1 GB of memory while it writes, so use it only when you need it. Your set is never changed. Making a file larger than the set adds no detail.',
    'Height bits and Normal bits choose 8 or 16 bit for those two maps. Normal maps are set back to full length after a resize. Other maps follow the Other maps bits list, which defaults to the set\'s own depth.',
    'Files are named Name_Map.png (or .tga, .exr) inside MolkeFKIC_Textures/Name/, with a Name_export.json that lists each file, its bits and the size.',
  ],
};
