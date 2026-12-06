// TEXTURE tab: help text for importing PBR maps and brushes. src/help/manual.ts shows it in the HELP window.
export const HELP_IMPORT = {
  title: 'Import PBR maps and brushes',
  body: [
    'Pick a folder, or several files, of map pictures. The names decide which map each one is: BaseColor, Albedo, Diffuse or Color for Colour. Normal, Roughness, Metallic, Height or Displacement, AO or AmbientOcclusion, and Emissive for the rest. Painter, ambientCG and Poly Haven exports are found by their usual names.',
    'Add as a layer puts the maps on a new top layer of the open set and switches on the maps it needs. Pictures are resized to the set. Open as the set replaces the open set with a tiling set the size of the pictures. Undo brings the old set back.',
    'A DirectX normal map (a name ending in _DX or DirectX) has its green flipped so it matches the OpenGL style the tab uses. If a folder holds both, the OpenGL one is used. A Glossiness or Smoothness picture is turned into Roughness. A packed ORM or ARM picture is split: red is occlusion, green roughness, blue metal.',
    'Pictures come in at 8 bits a channel, because the browser reads them that way. Compiled Substance files and Painter presets are not read. Export plain map pictures from Painter instead.',
    'Brush pictures turns each picture into a brush tip in My brushes. A see-through picture uses its alpha. A picture with dark marks on white is flipped so the mark paints. Save my brushes writes a .texbrush file with the tips inside, and Open brush file loads one.',
  ],
};
