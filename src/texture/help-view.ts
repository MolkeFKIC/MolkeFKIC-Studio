// TEXTURE tab: help text for the picture area's tile preview and wireframe buttons. src/help/manual.ts shows it in the HELP window.
export const VIEW_HELP: { title: string; items: [string, string][] } = {
  title: 'Tile preview and wireframe',
  items: [
    ['Tile preview (T)', 'Repeats the picture to check the seams. A set that tiles sideways (a trim sheet) shows 5 copies across and 1 high. A set that tiles up and down shows 5 high. Everything else shows 3 by 3. The copies are dimmed so the middle one stays clear. The Tiled view tick in the View box does the same thing.'],
    ['Wireframe (W)', 'Draws every edge of your model\'s UV layout over the picture, so you can see where each island sits. It needs a loaded model or a UV layout PNG. With Tile preview on, the wires show over the middle copy only. The Show UVs tick in the Model box does the same thing.'],
  ],
};
