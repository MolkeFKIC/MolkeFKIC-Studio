// TEXTURE tab: help text for the generators. src/help/manual.ts shows it in the HELP window.
export const HELP_GENERATORS = {
  title: 'Generators: bricks, tiles, lines, weave, noise, scratches, dirt and edge wear',
  body: [
    'A generator makes a pattern from numbers, with no picture to start from. It always tiles, so it repeats without a seam, and the same settings and seed always make the same pixels.',
    'Pick a generator, move the sliders, then press Make on a new layer. The pattern lands on a new material layer. Black and white become your Dark and Light colours in the Colour map, and go in as plain grey in Height, Roughness, Metal and AO. Tick only the maps you want written.',
    'Because it is a material layer, the Layers box can show it as a picture (Painted view) or let you edit it (Materials view). Make picture copy turns it into plain paint you can brush over.',
    'Bricks, Tiles and Fabric weave round their counts to whole numbers so the edges meet. Rows are kept even in Bricks. Weave threads are kept to a multiple of four.',
    'Seed picks a different random layout, for example which bricks are darker or where the scratches fall.',
    'Edge wear here wears the borders of random patches. For wear that follows the edges of your model, bake the model maps first (Baking box) and use those.',
  ],
};
