// HOME COMPUTER tab: turning a Blender model into a period unit, the way mid-1990s strategy games pre-rendered their
// units and then cleaned them up by hand. The script below renders the selected model from 4 or 8 directions (and
// every frame of its animation) with a see-through background; the tab sorts the pictures into directions and makes
// them obey the machine (size, palette, cells).

/** Sort rendered files into [direction][frame]. Names from the script look like dir03_f002.png; anything else is
 *  sorted by name and split evenly between the directions. */
export function sortTurnaround<T extends { name: string }>(files: T[], dirs: number): T[][] {
  const tagged = files.map((f) => { const m = /dir(\d+)_f(\d+)/i.exec(f.name); return { f, d: m ? +m[1] : -1, n: m ? +m[2] : -1 }; });
  if (tagged.every((t) => t.d >= 0)) {
    const out: T[][] = Array.from({ length: dirs }, () => []);
    for (const t of tagged.sort((a, b) => a.d - b.d || a.n - b.n)) if (t.d < dirs) out[t.d].push(t.f);
    return out;
  }
  const sorted = files.slice().sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  const per = Math.max(1, Math.floor(sorted.length / dirs));
  return Array.from({ length: dirs }, (_, d) => sorted.slice(d * per, d * per + per));
}

/** The Blender script (Blender 3.1 or later). MolkeFKIC: Scripting tab > Open > this file > Run Script. */
export const blenderScript = (dirs: number, size: number) => `# MolkeFKIC Studio: turnaround renders for the HOME COMPUTER tab.
# Renders the selected model from ${dirs} directions (N first, then clockwise), every frame of the scene's animation,
# on a see-through background. Then in the studio: HOME COMPUTER > Picture in > Turnaround from Blender, pick all the
# pictures in the "turnaround" folder.
#
# How to use: select your model (click it), go to the Scripting tab, Open this file, press Run Script (the play button).
# Lights stay where they are and the model turns, so the light falls the same way in every direction (as in the
# period games). The model should face Blender's front (-Y, what Front view shows) when it is "facing the viewer".
import bpy, math, os
from mathutils import Vector

DIRECTIONS = ${dirs}       # 4 (N E S W) or 8 (N NE E SE S SW W NW)
STILL = False        # True: only the current frame (a still item). False: every frame from Start to End.
SIZE = ${size}            # render size in pixels (square). Bigger than the unit is fine: the studio shrinks it.
ELEVATION = 30.0     # camera height in degrees: 30 for a 3/4 RTS view, 90 straight down, 0 side on
OUT = "//turnaround" # a folder next to your .blend file


def main():
    scene = bpy.context.scene
    obj = bpy.context.active_object
    if obj is None:
        raise Exception("Select the model first (click it in the viewport).")
    root = obj
    while root.parent is not None:
        root = root.parent
    parts = [o for o in [root] + list(root.children_recursive) if o.type == 'MESH']
    pts = [o.matrix_world @ Vector(c) for o in parts for c in o.bound_box] or [root.matrix_world.translation.copy()]
    lo = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
    hi = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    centre = (lo + hi) / 2
    radius = max((hi - lo).length / 2, 0.01)

    pivot = bpy.data.objects.new("MolkeFKIC_Turn", None)
    scene.collection.objects.link(pivot)
    pivot.location = centre
    bpy.context.view_layer.update()
    world = root.matrix_world.copy()
    root.parent = pivot
    root.matrix_parent_inverse = pivot.matrix_world.inverted()

    cam_data = bpy.data.cameras.new("MolkeFKIC_Cam")
    cam_data.type = 'ORTHO'
    cam_data.ortho_scale = radius * 2.2
    cam = bpy.data.objects.new("MolkeFKIC_Cam", cam_data)
    scene.collection.objects.link(cam)
    el = math.radians(ELEVATION)
    dist = radius * 10
    cam.location = centre + Vector((0.0, -dist * math.cos(el), dist * math.sin(el)))
    cam.rotation_mode = 'QUATERNION'
    cam.rotation_quaternion = (centre - cam.location).to_track_quat('-Z', 'Y')
    cam_data.clip_end = dist * 3

    r = scene.render
    keep = (scene.camera, r.resolution_x, r.resolution_y, r.resolution_percentage, r.film_transparent,
            r.image_settings.file_format, r.image_settings.color_mode, r.filepath, scene.frame_current)
    scene.camera = cam
    r.resolution_x = SIZE
    r.resolution_y = SIZE
    r.resolution_percentage = 100
    r.film_transparent = True
    r.image_settings.file_format = 'PNG'
    r.image_settings.color_mode = 'RGBA'
    frames = [scene.frame_current] if STILL else list(range(scene.frame_start, scene.frame_end + 1))
    out = bpy.path.abspath(OUT)
    os.makedirs(out, exist_ok=True)
    try:
        for i in range(DIRECTIONS):
            # facing the viewer is S; N faces away; clockwise on screen from N
            pivot.rotation_euler = (0.0, 0.0, math.radians(180.0 - i * 360.0 / DIRECTIONS))
            for n, f in enumerate(frames):
                scene.frame_set(f)
                r.filepath = os.path.join(out, "dir%02d_f%03d.png" % (i, n))
                bpy.ops.render.render(write_still=True)
    finally:
        (scene.camera, r.resolution_x, r.resolution_y, r.resolution_percentage, r.film_transparent,
         r.image_settings.file_format, r.image_settings.color_mode, r.filepath, current) = keep
        scene.frame_set(current)
        root.parent = None
        root.matrix_world = world
        bpy.data.objects.remove(pivot)
        bpy.data.objects.remove(cam)
        bpy.data.cameras.remove(cam_data)
    print("MolkeFKIC turnaround: %d directions x %d frames in %s" % (DIRECTIONS, len(frames), out))


main()
`;
