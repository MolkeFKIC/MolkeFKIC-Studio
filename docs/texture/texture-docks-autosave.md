# TEXTURE boxes and autosave (5 Dec 2026, ticket T4)

The side console of the TEXTURE tab has 16 boxes. T4 sorts them into four groups, adds a Show list, folds the rarely used boxes on a first start, and saves your work when the window closes.

## Boxes

- `src/texture/panels/console-boxes.ts` owns the order. The groups are Paint (Texture set, Tools, Brush, Colour and material, Layers, Place picture, Effects and generators), Look and 3D (View, Light box, Model and UVs), Bake and generate (Material from a photo, Trim sheet, Atlas packer, Hand-painted kit, Era look) and Output (Export). History stays in the left dock.
- The Show list at the top of the console opens one group and folds the rest. It clicks each box title the way a person would, so the shared dock kit (`src/ui/layout.ts`, unchanged) saves the folds.
- First start only: if the kit has no saved folds for this screen, the boxes in `START_FOLDED` start folded. After the first click on any title the kit's saved list wins.
- Dragging a box to the left dock, floating it or opening it in its own window still works. A box that is floating or in its own window ignores the Show list.

## Autosave

- `src/texture/autosave.ts`. `createAutosave` holds the rules and has no browser calls. `autosavePanel` connects it to the tab and replaces `tex.persist`.
- Saving starts about half a second after the stored set has been read back at start-up. Before that, nothing is written, so the blank set made on start cannot cover your work.
- A change saves 2.5 seconds later. A stroke in progress holds the save until the pen lifts. When the window hides (`visibilitychange`) or unloads (`pagehide`), anything not yet saved is written at once.
- The work goes to the same app storage key (`current`) that `ui.ts` already restores on start, so no export file is written and old saves still open.
- A failed write says so on the status line and stays unsaved, so the next change retries.
- The write is asynchronous. If Windows ends the process before the storage write finishes, the last change can still be lost. The hide event fires earlier than the close, which covers most cases.

## Checks

- `tools/texture-autosave-test.ts` (12 checks): start-up guard, delay, close inside the delay, no change, stroke in progress, failed write, double flush.
- `npm run test:texture`, the Unity freeze test and `npm run test:golden` pass.
- Browser click-through: first start folds eight boxes, the Show list works for each group, no console errors, and the set comes back after closing the page 300 ms after a stroke.
