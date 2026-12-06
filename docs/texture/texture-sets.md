# TEXTURE: material slots (several texture sets per model)

Ticket T7 (#50). One model can hold several material slots. Each slot is a normal `TextureSet` with its own layer
stack, and each exports into its own group named for its Unity material. The Unity export is frozen: slots add no
change to the files `exportFiles` writes for one set (checked by `tools/texture-unity-test.ts`, T1).

## Code

- `src/texture/set.ts`: `SetGroup` (sets plus the open index), `slotName`, `groupNames`, `addSet`, `blankSlot`,
  `copySlot`, `removeSet`. `TextureSet.slot` is the optional Unity material name.
- `src/texture/project.ts`: `groupJson` and `readGroupJson`. A group of one saves as the old `molkefkic-texset` file.
  Two or more slots save as `molkefkic-texsets` (version 1: `active` and a `sets` list, each with the same body as a
  single file). `readSetJson` still opens one set and, given a slot file, opens the slot that was open.
- `src/texture/panels/dock-set.ts`: the Material slot list, Unity material name, New, Copy and Remove slot.
  The open slot is always `tex.s`. Each slot keeps its own History (`stash` and `unstash`).
- Help text: `src/texture/help-sets.ts`.

## Rules

- Group names are `slotName` (letters, digits, underscores, no leading digit, empty becomes `Material`). A repeat
  gets `_2`, `_3`.
- `slotName` keeps letter case on purpose, since Unity material names are case-sensitive. `safeName` (export.ts) title-cases words for file names. Export folders use `groupNames` (then `safeName`, with a suffix if two still match).
- The last slot cannot be removed.
- Switching slots resets zoom and pan, because it reuses `afterSizeChange`.
- Old `.texset` files open as a group of one.

## How slots are exported and kept (wired 5 Dec 2026)

- Export: one slot writes exactly what it always did (the frozen Unity export). Two or more write one folder each,
  named by `groupNames`, into the same zip (`exportSlots` in `panels/export.ts`).
- Autosave keeps all slots (`tex.groupText`, `tex.restoreGroup` in `panels/dock-set.ts`). Opening a `.texset` clears
  the undo list, because its steps belong to the old slots.
- Any code that assigns `tex.s` outside `dock-set.ts` must also reset the group, or the next save writes the new set
  over the open slot. Use `tex.restoreGroup`.
