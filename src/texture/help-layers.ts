// TEXTURE tab: help text for the shared layer stack. src/help/manual.ts shows it in the HELP window.
export const HELP_LAYERS = {
  title: 'Layers: one stack, two views',
  body: [
    'Painted and Materials share one layer stack. The switch at the top of the Layers box changes only how it is shown.',
    'Painted: fill, adjustment and generator layers are locked and show as flat pictures. You can still hide and move them.',
    'Materials: every layer is editable again, with its padlock as you left it. Switching never changes a pixel, a mask or a setting.',
    'Make picture copy turns a fill or generator layer into a normal paint layer above it. The original stays, hidden.',
    'Scale layer and Crop layer change the chosen paint layer only. Apply mask cuts the mask into the layer.',
  ],
};
