# TEXTURE layer stack (5 Dec 2026, ticket T3)

One layer stack serves both workflows. The switch at the top of the Layers box (Painted, Materials) changes how the
stack is shown. It never changes a pixel, a mask or a setting, so the flattened maps and every export stay the same.

## What counts as a material layer

`isMaterialLayer` in `src/texture/set.ts`: fill layers, adjustment layers, and paint layers with `material: true`
(a generator or smart material sets that flag, tickets T9 and T10).

## The two views

| View | Material layers | Other layers |
|---|---|---|
| Painted | Locked and shown as pictures. The Layers box offers no "+ Fill" or "+ Adjust". | Normal paint layers, editable. |
| Materials | Fully editable. | Same as in Painted. |

`setWorkflow` does the switch. In Painted it sets `locked`, `readOnly` and `wasLocked` on each material layer, so the
existing painting, place and filter checks (`L.locked`) block edits without any change to those files. Materials puts
each padlock back from `wasLocked`.

`workflowOf` gives the open view. A set saved before the switch has no `workflow` field. It opens in Materials when it
holds material layers, and in Painted otherwise, so no old file locks by surprise. Saved files that never chose a view
write no new field. `readSetJson` drops an unknown view name and releases a padlock left behind by Painted in a set
that is not in Painted.

## Layer actions (Layers box)

- **Make picture copy** (`bakeMaterialLayer`, `composite.ts`): a paint layer holding the material layer's pixels with
  its mask and opacity applied, same blend and clip. It sits above the original, and the original is hidden, not
  deleted. It returns nothing for adjustment layers (they act on what lies under them), layers that set the Normal map
  (they need a base to mix against) and layers with a clipped layer above (it would lose its base). A Replace blend
  becomes Normal in the copy, which gives the same result over a solid base.
- **Scale layer** (`scaleLayer`): scales one paint layer about the middle of the sheet. Smooth blends by coverage so
  see-through edges stay clean. Smooth off keeps hard pixels for pixel art. Other layers and the mask stay put.
- **Crop layer** (`cropLayer`): keeps a rectangle of one layer and clears the rest.
- **Apply mask** (`applyMask`): multiplies the layer's coverage by its mask, then removes the mask.
- A locked (Painted view) layer hides its mask buttons, and Merge down refuses locked layers.
- Add, invert, delete and "from islands" masks, add, duplicate, merge and delete layers already existed.

## Checks

`tools/texture-layers-test.ts` (24 checks). Run it with `npm run test:texture-layers`. Without the script:

```
npx esbuild tools/texture-layers-test.ts --bundle --platform=node --format=esm --outfile=node_modules/.cache/texture-layers-test.mjs
node node_modules/.cache/texture-layers-test.mjs
```

Also unchanged and passing: `npm run test:texture`, the T1 Unity freeze test, `npm run test:golden`.

## For T9 and T10 (generators and smart materials)

Set `material: true` on every paint layer you create. After adding layers, call `setWorkflow(s, workflowOf(s))` so a
layer made while the Painted view is open comes out locked. `merge down` refuses locked layers.
