// TEXTURE tab: help text for baking from the model. src/help/manual.ts shows it in the HELP window.
export const HELP_BAKE = {
  title: 'Bake maps from the model',
  body: [
    'Baking reads your loaded model and writes what it finds into new layers: ambient occlusion, curvature, thickness, position and world normal. A second, high-detail model gives a normal map. Load the model first in the Model and UVs box. The model\'s UVs must sit inside the sheet (0 to 1).',
    'Tick the maps you want and press Bake. The bake runs on the graphics card in tiles of 1024 x 1024 texels and spreads its ray passes over many frames, so the window keeps answering. A bar shows how far it has got, and Cancel stops it and leaves your set as it was.',
    'Ambient occlusion goes to the AO map if the set has one, otherwise onto Colour as a multiply layer. Curvature goes onto Colour as an overlay layer. Thickness, position and world normal arrive hidden on Colour, so they change nothing you see. Switch one on, or use it as a mask source for generators and smart materials.',
    'Rays sets how many directions AO and thickness look from. 32 is quick and a little grainy, 64 is the default, 128 is smooth. Thickness reach is how far a ray may travel inside the model before it counts as fully thick, as a share of the model\'s size.',
    'Normal map from a high model: press Load high model, pick an FBX, OBJ or glTF that sits exactly where the low model sits (same origin, same scale), and tick Normal map. The result is tangent space, green up, and lands on the extra Normal map. Search distance is how far the high surface may sit from the low one. Where the high model is out of reach, the normal stays flat.',
    'The normal map is a close match to a ray cast, not a copy of it: it looks at the high model from many directions and averages the views that face each texel. Check it in the light box before you rely on it. Unity builds its own tangents, so a very small tilt at hard edges is possible.',
    'Bakes need the graphics card to draw to float textures. If yours cannot, the bake says so and changes nothing.',
  ],
};
