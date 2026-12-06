// TEXTURE tab: help text for the Materials tools. src/help/manual.ts shows it in the HELP window.
export const HELP_MATERIALS = {
  title: 'Materials tools and smart materials',
  body: [
    'These tools work in the Materials view. Each one paints into every map the open layer has, so colour, roughness, metal and height stay together.',
    'Smart material: pick one of eight starter materials (brick, plaster, wood planks, concrete, rusty metal, floor tile, fabric, cobblestone), set the colours, scale, wear and seed, then press Add smart material. It becomes one material layer over the whole sheet. Detail size is how big the pattern is made before it repeats: 1024 is a good start, 2048 is sharper and slower.',
    'Project into layer lays the same material on the open paint layer. Move, scale and turn work round the anchor point. Click a polygon first and the material only lands inside it. Repeat off gives one copy.',
    'Anchor: click the spot scale and turn should pivot on. Symmetry can use the same spot as its centre.',
    'Smudge drags pixels along in every map. Clone copies from another spot: Alt+click the copy-from spot, then paint.',
    'Material picker: click the picture and the brush takes every map at that spot, then paints that material.',
    'Path: click points, press Stroke path, and the open brush follows a smooth line through them. Path smoothing 0 gives straight corners. Polygon: click the corners and press Fill polygon. Edges are smoothed over 4 by 4 samples.',
    'Symmetry mirrors a path stroke left and right, top and bottom, both, or turns it round a centre (2 to 32 arms).',
    'Quick mask: paint a red area, then turn it into a selection or a layer mask. Invert flips it.',
    'Levels changes the pixels of the open layer: black point, white point, gamma and the output range, on any map or on the mask. Auto levels sets the points from what is painted.',
    'The starter materials are made by our own code from noise, so there is nothing to credit. Every one repeats without a seam at its own size.',
  ],
};
