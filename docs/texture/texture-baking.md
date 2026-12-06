# TEXTURE baking from the model (5 Dec 2026, ticket T8)

Reads the loaded model and writes new layers: ambient occlusion, curvature, thickness, position and world normal. A
second, high-detail model gives a normal map. It follows R3 (issue #40): the work stays on the graphics card, in
three.js, in tiles, with the ray passes spread over frames.

## Files

| File | Holds |
|---|---|
| `src/texture/bake.ts` | The baker (`bake()`), the shaders and the pure helpers (tiles, directions, tangents, writing a tile, resolving the ray sums). |
| `src/texture/maps.ts` | `bakePlan()` and `bakedLayer()`: which map and blend each bake lands in, and the layer made from it. |
| `src/texture/panels/bake.ts` | The Bake box: ticks, sliders, high model, Bake and Cancel, progress bar. |
| `src/texture/help-bake.ts` | Help text for the HELP window. |
| `tools/texture-bake-test.ts` | The checks. |

## What each bake means

| Bake | Value | Lands in |
|---|---|---|
| Ambient occlusion | White is open, dark is a crease. | The AO map if the set has one, else a multiply layer on Colour (0.85). |
| Curvature | 0.5 flat, lighter on convex edges, darker in cavities. Same maths as the Kit's edges. | Overlay layer on Colour (0.7). |
| Thickness | White is thick, black is thin. Capped at "Thickness reach" (a share of the diagonal of the model's bounding box). | Hidden grey layer on Colour. |
| Position | Red, green, blue are x, y, z across the model's bounding box. | Hidden layer on Colour. |
| World normal | Direction packed as colour, 0.5 is zero. | Hidden layer on Colour. |
| Normal map | Tangent space, green up (the convention `maps.ts` and Unity use). | The extra Normal map. |

Scalar bakes are stored as (value, cover), the same shape as the AO, Height and Roughness maps. Into Colour they turn
grey. Hidden layers change nothing you see until you switch them on or use them as a mask source.

## How it runs

- **Tiles.** The sheet is baked in tiles of 1024 x 1024 texels, each with 8 texels of padding so seams, curvature and the
  3-texel dilation match across tile edges. A tile goes straight into a `Plane` at the set's bit depth. No full-size
  float buffer exists, so 4096 needs about 35 MB of float targets (a 1040 x 1040 tile and a 1024 x 1024 depth map) instead of the 270 MB the old bake used, and 8192 is
  no longer a context-loss risk.
- **Rays over frames.** AO and thickness share one pass per direction: front-facing texels measure sky, back-facing
  texels measure the distance to the first surface in front of them. The loop hands the frame back every 12 ms, reports
  progress, and stops when Cancel is pressed. Cancel leaves the set untouched.
- **Thickness maths.** A texel facing away from a view sees a front surface at depth D and itself at depth z. The
  thickness along that view is z minus D, capped. Views are weighted by how squarely they face the texel. A solid
  sphere of radius 1 comes out at 4/3 on average, and the test checks that.
- **Normal map.** The high model is drawn from 48 directions (default) into a depth and normal map. Each low-model
  texel looks into every view that faces it within 60 degrees. If the high surface lies within the search distance, its
  normal is converted into the texel's tangent space and added, weighted by facing to the 8th power. The sum is
  normalised. Texels no view reached stay flat. The tangent frame comes from the low model's UVs (`tangentsFor`).
- **What it needs.** A graphics card that draws to float textures and blends them. If it cannot, `bake()` throws and
  the panel says so.

## Limits

- UVs must sit inside 0 to 1, the same as the Kit.
- The high model must sit exactly where the low model sits, at the same scale.
- The normal map is a many-view average, not a true ray cast. It is close on a bump over a flat base, and softer than a
  cast at sharp creases. Unity builds its own tangents, so a small tilt at hard edges is possible. Check it in the
  light box.
- Skinned meshes are skipped. A model with non-uniform scale on its nodes gets slightly skewed normals: apply the scale in Blender before export.
- Scalar bakes go into Colour as plain grey values, the same as the Kit's bakes, so the layer blends the way the Kit's do.
- The tile depth maps are drawn again for every tile (1024 x 1024 each). That costs time on a slow card and little on a
  fast one. Keeping one depth map per direction would be faster and uses 4 MB each.
- Bake size equals the sheet size. R3's "bake smaller and upscale" option is not built.

## Speed against R3

Measured here on software GL (no GPU, 4 CPU cores), a sphere, 4096 x 4096, 32 rays, tiles of 1024:

| Run | Time |
|---|---|
| AO alone, tiled, spread over frames | 13.6 s |
| AO, thickness, position, world normal, curvature | 30.7 s |
| R3, old AO, one blocking call, 32 rays | 8.2 s |

The tiled bake costs about 1.6 times the old one on software GL, because each of the 16 tiles redraws the depth maps.
In return the window keeps answering, Cancel works, and memory stays flat. MolkeFKIC's RTX 4070 should be far faster, but it
has not been measured. Running `tools/texture-bake-test.ts` on that PC (it needs Playwright) gives the real figure.


## Checks

`tools/texture-bake-test.ts`: 44 checks. The Node part covers tiles, directions, tangents, writing a tile, the ray sums,
the layer plans and curvature in tiles against curvature in one piece. The browser part runs the real bakes on a sphere
(AO, thickness, position, world normal, curvature), compares tiled with single-tile, bakes a normal map under a bump and
tests Cancel.
