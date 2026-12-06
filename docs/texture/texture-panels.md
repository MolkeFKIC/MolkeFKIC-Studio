# TEXTURE panels (5 Dec 2026, ticket T2)

`src/texture/ui.ts` used to be one 1,167 line function. It is now one small start-up file plus one file per panel in
`src/texture/panels/`. Nothing about how the tab looks or behaves changed.

## How it fits together

- `ui.ts` makes one shared object (`tex`, type `Ctx`), runs every panel in order, then restores the saved work and
  returns the test hooks.
- `panels/context.ts` holds the types and the `Ctx` list of everything the panels share.
- `panels/index.ts` lists the panels in the order they start.
- Each panel is one function, `xPanel(tex)`. It fills in its own part of `tex` (its functions and its values) and may
  read any other part. Panels call each other through `tex`, for example `tex.changed(['color'])`.
- A panel may use another panel's value while it starts only if that panel starts earlier in the list. In practice
  that means: `widgets` first, `state` and `viewport` next, then `console-boxes`, then the docks.

## Which file owns what

| File | Owns |
|---|---|
| `widgets.ts` | Small controls every box uses: `el`, `slider`, `key`, `select`, `tick`, `colourIn`, `box`, `fill`, `row`, `pickFile`. |
| `state.ts` | Start values: the UI settings, brushes, the set being painted, the layer in use, History, saving the work between sessions. |
| `viewport.ts` | The picture area: both canvases, zoom and pan, drawing, guides, pointer, wheel and keys, the status line. |
| `flatten.ts` | The flattened maps: composite the layers, the normal and lit previews, the era view, the on-screen picture. |
| `painting.ts` | Strokes, fill, gradient, pick colour, island pick, selection overlay. |
| `place.ts` | Placing a pasted or imported picture, paste from the clipboard, the Place box. |
| `console-boxes.ts` | The empty boxes of the side console, in order. |
| `dock-set.ts` | Set box: templates, your own templates, new, open, save, import a map. |
| `toolbar.ts` | Tools, Brush and Colour boxes. |
| `layers.ts` | Layers box: rows, masks, blend, add, merge. |
| `dock-fx.ts` | Effects box: filters on the layer or the selection. |
| `dock-model.ts` | Model box: FBX and UV layout. |
| `dock-view.ts` | The map bar over the picture and the View box. |
| `export.ts` | Export box: presets, edge mode, writing the files. |
| `dock-light.ts` | Light box (3D): lighting, split view, model shape. |
| `dock-material.ts` | Material bench: photo to PBR maps. |
| `dock-trim.ts` | Trim box: strips and baking. |
| `dock-atlas.ts` | Atlas box: pack pictures into one sheet. |
| `dock-era.ts` | Era box: period colour limits and the era look. |
| `dock-kit.ts` | Kit box: hand-painted bakes from the model. |
| `dock-history.ts` | History box and `refreshAll`. |

## Adding or changing a panel

- A new box gets its own `dock-<name>.ts` with a `buildX` function, a line in `console-boxes.ts` for its empty box,
  and one line in `panels/index.ts`. Add what it shares to the `Ctx` list in `context.ts`.
- Keep a function in the file that owns its box. If two panels need it, put it in the file that uses it most and call
  it as `tex.name`.

## Checks

`npm run test:texture`, the Unity export freeze test (`tools/texture-unity-test.ts`) and `npm run test:golden` do not
load these files, so they cannot catch a slip here. The browser click-through of the TEXTURE tab does: every button,
select, tick box and slider, a brush stroke, undo and redo, a placed picture, the material bench and the kit.
Compare the console HTML and the canvas pixels before and after a change.
