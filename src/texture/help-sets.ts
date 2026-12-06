// TEXTURE tab: help text for material slots. src/help/manual.ts shows it in the HELP window.
export const HELP_SETS = {
  title: 'Material slots: several texture sets on one model',
  body: [
    'A model can use more than one material. Each material is a slot, and each slot is its own texture set with its own layers, maps and size.',
    'Pick a slot in the Material slot list at the top of the Texture set box. New slot adds an empty one with the same size and maps. Copy slot duplicates the open slot with all its layers. Remove slot deletes the open one for good, and the last slot cannot go.',
    'Unity material is the name the slot exports under: letters, digits and underscores. Leave it empty to use the set name. If two slots end up with the same name, the second becomes Name_2 so their files never mix.',
    'Each slot keeps its own undo list while you work in another one.',
    'Save set writes every slot into one .texset file. A model with one slot saves the plain file it always did, and old files open as a model with one slot.',
  ],
};
