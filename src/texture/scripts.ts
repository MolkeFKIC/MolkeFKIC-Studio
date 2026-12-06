// TEXTURE tab: the two helper scripts that travel with every export.
//  - Unity: an AssetPostprocessor that reads texset.json and sets each picture's import settings, plus a menu that
//    builds the material (a variant of the project's M_Master when the project has one, else URP Lit).
//  - Blender: a small add-on (Sidebar > MolkeFKIC) that builds the same material on the selected object, and lays UV
//    islands onto the strips of a trim sheet (trim files from the Tile & Trim bench).

export const UNITY_CS = String.raw`// MolkeFKIC Studio TEXTURE tab: texture set importer for Unity 6 (URP).
// Keep the MolkeFKIC_Textures folder anywhere under Assets. Every PNG next to a texset.json gets the import settings
// written in that file: colour or data (sRGB on or off), normal map, alpha, filter, mipmaps, wrap and compression.
// Then right-click a texset.json (or its folder) > MolkeFKIC > Make Material From Texture Set.
// It makes a variant of the project's M_Master when the project has it, otherwise a URP Lit material.
#if UNITY_EDITOR
using System.IO;
using UnityEditor;
using UnityEngine;

public class MolkeFKICTextureImporter : AssetPostprocessor
{
    [System.Serializable] public class SetFile { public string file; public string kind; public bool srgb; public bool alpha; public int bits; public string channels; }
    [System.Serializable] public class TexSet { public string name; public int width; public int height; public string preset; public bool tiles; public string filter; public bool mipmaps; public bool compress; public string normal; public bool alpha; public SetFile[] files; }

    const string MasterPath = "Assets/_Game/Art/Materials/_Master/M_Master.mat";

    public override uint GetVersion() { return 2; }

    static TexSet ReadSet(string dir)
    {
        if (string.IsNullOrEmpty(dir)) return null;
        var json = Path.Combine(dir, "texset.json");
        if (!File.Exists(json)) return null;
        try { return JsonUtility.FromJson<TexSet>(File.ReadAllText(json)); } catch { return null; }
    }

    void OnPreprocessTexture()
    {
        var set = ReadSet(Path.GetDirectoryName(assetPath));
        if (set == null || set.files == null) return;
        var fileName = Path.GetFileName(assetPath);
        foreach (var f in set.files)
        {
            if (f.file != fileName) continue;
            var ti = (TextureImporter)assetImporter;
            ti.textureType = f.kind == "normal" ? TextureImporterType.NormalMap : TextureImporterType.Default;
            ti.sRGBTexture = f.srgb;
            ti.alphaSource = f.alpha ? TextureImporterAlphaSource.FromInput : TextureImporterAlphaSource.None;
            ti.alphaIsTransparency = f.alpha && f.kind == "color";
            ti.mipmapEnabled = set.mipmaps;
            ti.filterMode = set.filter == "point" ? FilterMode.Point : set.filter == "trilinear" ? FilterMode.Trilinear : FilterMode.Bilinear;
            ti.anisoLevel = set.filter == "point" ? 0 : 4;
            ti.wrapMode = set.tiles ? TextureWrapMode.Repeat : TextureWrapMode.Clamp;
            ti.npotScale = TextureImporterNPOTScale.None;
            ti.maxTextureSize = Mathf.Clamp(Mathf.NextPowerOfTwo(Mathf.Max(set.width, set.height)), 32, 16384);
            ti.textureCompression = set.compress ? TextureImporterCompression.CompressedHQ : TextureImporterCompression.Uncompressed;
        }
    }

    static void Put(Material m, string prop, Texture t, string keyword = null)
    {
        if (t == null || !m.HasProperty(prop)) return;
        m.SetTexture(prop, t);
        if (keyword != null) m.EnableKeyword(keyword);
    }

    [MenuItem("Assets/MolkeFKIC/Make Material From Texture Set")]
    static void MakeMaterial()
    {
        var path = AssetDatabase.GetAssetPath(Selection.activeObject);
        var dir = AssetDatabase.IsValidFolder(path) ? path : Path.GetDirectoryName(path).Replace('\\', '/');
        var set = ReadSet(dir);
        if (set == null) { EditorUtility.DisplayDialog("MolkeFKIC", "Pick a texset.json, or the folder it is in, first.", "OK"); return; }
        Texture2D Tex(string kind)
        {
            foreach (var f in set.files) if (f.kind == kind) return AssetDatabase.LoadAssetAtPath<Texture2D>(dir + "/" + f.file);
            return null;
        }
        var master = AssetDatabase.LoadAssetAtPath<Material>(MasterPath);
        Material m;
        if (master != null)
        {
            m = new Material(master);
            m.parent = master;
            Put(m, "_BaseMap", Tex("color"));
            Put(m, "_BumpMap", Tex("normal"), "_NORMALMAP");
            if (Tex("orm") != null)
            {
                Put(m, "_MaskMap", Tex("orm"), "_MASKMAP");
                m.SetFloat("_RoughnessRemapMin", 0f); m.SetFloat("_RoughnessRemapMax", 1f);
                m.SetFloat("_MetallicRemapMin", 0f); m.SetFloat("_MetallicRemapMax", 1f);
            }
            Put(m, "_MetallicMap", Tex("metal"), "_METALLICMAP");
            Put(m, "_RoughnessMap", Tex("rough"), "_ROUGHNESSMAP");
            Put(m, "_OcclusionMap", Tex("ao"), "_OCCLUSIONMAP");
            Put(m, "_ParallaxMap", Tex("height"), "_PARALLAXMAP");
            if (Tex("emit") != null) { Put(m, "_EmissionMap", Tex("emit"), "_EMISSION"); m.SetColor("_EmissionColor", Color.white); }
        }
        else
        {
            m = new Material(Shader.Find("Universal Render Pipeline/Lit"));
            Put(m, "_BaseMap", Tex("color"));
            Put(m, "_BumpMap", Tex("normal"), "_NORMALMAP");
            var ms = Tex("metalsmooth");
            if (ms != null)
            {
                Put(m, "_MetallicGlossMap", ms, "_METALLICSPECGLOSSMAP");
                Put(m, "_OcclusionMap", ms, "_OCCLUSIONMAP");
                m.SetFloat("_Smoothness", 1f);
            }
            Put(m, "_ParallaxMap", Tex("height"), "_PARALLAXMAP");
            if (Tex("emit") != null) { Put(m, "_EmissionMap", Tex("emit"), "_EMISSION"); m.SetColor("_EmissionColor", Color.white); }
        }
        var outPath = AssetDatabase.GenerateUniqueAssetPath(dir + "/M_" + set.name + ".mat");
        AssetDatabase.CreateAsset(m, outPath);
        AssetDatabase.SaveAssets();
        Selection.activeObject = m;
        EditorGUIUtility.PingObject(m);
        Debug.Log("MolkeFKIC: made " + outPath + (master != null ? " (a variant of M_Master)" : " (URP Lit)"));
    }

    [MenuItem("Assets/MolkeFKIC/Make Material From Texture Set", true)]
    static bool CanMake() { return Selection.activeObject != null; }
}
#endif
`;

export const BLENDER_PY = String.raw`# MolkeFKIC Studio TEXTURE tab: Blender add-on (Blender 3.6 to 5.x).
# Install: Edit > Preferences > Add-ons > Install... (pick this file), tick it. Then 3D View > Sidebar (N) > MolkeFKIC.
#  - Load texture set: builds a material from a texset.json (Principled BSDF, data maps Non-Color, OpenGL normal) on
#    the selected objects.
#  - Trim sheet: load a .trim.json from the Tile & Trim bench, pick a strip, and Snap to strip lays the selected faces'
#    UV islands onto it (Stretch, Fit or Tile along the strip), keeping the island's straight edges straight.
bl_info = {
    "name": "MolkeFKIC texture sets and trims",
    "author": "MolkeFKIC Studio",
    "version": (1, 1, 0),
    "blender": (3, 6, 0),
    "location": "3D View > Sidebar > MolkeFKIC",
    "description": "Build materials from MolkeFKIC texture sets and snap UVs to trim sheet strips",
    "category": "Material",
}

import json
import os
import bpy
import bmesh
from bpy_extras.io_utils import ImportHelper


def _input(node, *names):
    for n in names:
        if n in node.inputs:
            return node.inputs[n]
    return None


class MOLKE_OT_load_set(bpy.types.Operator, ImportHelper):
    bl_idname = "molke.load_texture_set"
    bl_label = "Load texture set"
    bl_description = "Build a material from a MolkeFKIC texset.json and put it on the selected objects"
    filename_ext = ".json"
    filter_glob: bpy.props.StringProperty(default="*.json", options={'HIDDEN'})

    def execute(self, context):
        folder = os.path.dirname(self.filepath)
        with open(self.filepath, "r", encoding="utf-8") as f:
            s = json.load(f)
        mat = bpy.data.materials.new("M_" + s.get("name", "Texture"))
        mat.use_nodes = True
        nodes, links = mat.node_tree.nodes, mat.node_tree.links
        bsdf = nodes.get("Principled BSDF")
        x = -700

        def img(kind, data):
            nonlocal x
            for f in s.get("files", []):
                if f.get("kind") == kind:
                    n = nodes.new("ShaderNodeTexImage")
                    n.image = bpy.data.images.load(os.path.join(folder, f["file"]), check_existing=True)
                    n.image.colorspace_settings.name = "Non-Color" if data else "sRGB"
                    n.interpolation = "Closest" if s.get("filter") == "point" else "Linear"
                    n.location = (x, 300 - 280 * len([k for k in nodes if k.type == 'TEX_IMAGE']))
                    return n
            return None

        col = img("color", False)
        if col:
            links.new(col.outputs["Color"], _input(bsdf, "Base Color"))
            if s.get("alpha"):
                links.new(col.outputs["Alpha"], _input(bsdf, "Alpha"))
                try:
                    mat.surface_render_method = 'DITHERED'
                except AttributeError:
                    mat.blend_method = 'HASHED'
        nrm = img("normal", True)
        if nrm:
            nm = nodes.new("ShaderNodeNormalMap")
            nm.location = (-300, -300)
            links.new(nrm.outputs["Color"], nm.inputs["Color"])
            links.new(nm.outputs["Normal"], _input(bsdf, "Normal"))
            if s.get("normal") == "DirectX":
                self.report({'WARNING'}, "This set's normal map is DirectX style: export it again as OpenGL for Blender.")
        orm = img("orm", True)
        if orm:
            sep = nodes.new("ShaderNodeSeparateColor") if hasattr(bpy.types, "ShaderNodeSeparateColor") else nodes.new("ShaderNodeSeparateRGB")
            sep.location = (-300, 0)
            links.new(orm.outputs["Color"], sep.inputs[0])
            links.new(sep.outputs[1], _input(bsdf, "Roughness"))
            links.new(sep.outputs[2], _input(bsdf, "Metallic"))
        ms = img("metalsmooth", True) or img("mask", True)
        if ms:
            sep = nodes.new("ShaderNodeSeparateColor") if hasattr(bpy.types, "ShaderNodeSeparateColor") else nodes.new("ShaderNodeSeparateRGB")
            links.new(ms.outputs["Color"], sep.inputs[0])
            links.new(sep.outputs[0], _input(bsdf, "Metallic"))
            inv = nodes.new("ShaderNodeMath")
            inv.operation = 'SUBTRACT'
            inv.inputs[0].default_value = 1.0
            links.new(ms.outputs["Alpha"], inv.inputs[1])
            links.new(inv.outputs[0], _input(bsdf, "Roughness"))
        for kind, sock in (("rough", "Roughness"), ("metal", "Metallic")):
            n = img(kind, True)
            if n:
                links.new(n.outputs["Color"], _input(bsdf, sock))
        emi = img("emit", False)
        if emi:
            links.new(emi.outputs["Color"], _input(bsdf, "Emission Color", "Emission"))
            st = _input(bsdf, "Emission Strength")
            if st:
                st.default_value = 1.0
        for ob in context.selected_objects:
            if ob.type == 'MESH':
                if ob.data.materials:
                    ob.data.materials[0] = mat
                else:
                    ob.data.materials.append(mat)
        self.report({'INFO'}, "Made " + mat.name)
        return {'FINISHED'}


# ---------- trim sheets ----------
class MOLKE_OT_load_trim(bpy.types.Operator, ImportHelper):
    bl_idname = "molke.load_trim"
    bl_label = "Load trim sheet"
    bl_description = "Read a .trim.json made by the Tile & Trim bench"
    filename_ext = ".json"
    filter_glob: bpy.props.StringProperty(default="*.json", options={'HIDDEN'})

    def execute(self, context):
        with open(self.filepath, "r", encoding="utf-8") as f:
            t = json.load(f)
        sc = context.scene
        sc.molke_trim_json = json.dumps(t)
        sc.molke_trim_strip = 0
        self.report({'INFO'}, "Trim sheet with %d strips" % len(t.get("strips", [])))
        return {'FINISHED'}


def _strips(context):
    try:
        return json.loads(context.scene.molke_trim_json).get("strips", [])
    except Exception:
        return []


class MOLKE_OT_snap_trim(bpy.types.Operator):
    bl_idname = "molke.snap_to_strip"
    bl_label = "Snap to strip"
    bl_description = "Lay the selected faces' UV islands onto the chosen strip"
    bl_options = {'REGISTER', 'UNDO'}
    mode: bpy.props.EnumProperty(name="Fit", items=[('TILE', "Tile along", "Keep the strip's texel size and repeat along it"),
                                                    ('FIT', "Fit", "Fit inside the strip, keep the island's shape"),
                                                    ('STRETCH', "Stretch", "Fill the strip exactly")], default='TILE')

    def execute(self, context):
        strips = _strips(context)
        if not strips:
            self.report({'ERROR'}, "Load a trim sheet first.")
            return {'CANCELLED'}
        st = strips[min(context.scene.molke_trim_strip, len(strips) - 1)]
        u0, v0, u1, v1 = st["u0"], st["v0"], st["u1"], st["v1"]
        ob = context.edit_object
        if ob is None:
            self.report({'ERROR'}, "Go into Edit Mode and select faces.")
            return {'CANCELLED'}
        bm = bmesh.from_edit_mesh(ob.data)
        uv = bm.loops.layers.uv.verify()
        faces = [f for f in bm.faces if f.select]
        if not faces:
            self.report({'ERROR'}, "Select some faces.")
            return {'CANCELLED'}
        pts = [l[uv].uv for f in faces for l in f.loops]
        minu, maxu = min(p.x for p in pts), max(p.x for p in pts)
        minv, maxv = min(p.y for p in pts), max(p.y for p in pts)
        w, h = max(1e-6, maxu - minu), max(1e-6, maxv - minv)
        # long side along the strip
        if h > w:
            for p in pts:
                p.x, p.y = minu + (p.y - minv), minv + (maxu - p.x)
            minu, maxu, minv, maxv = min(p.x for p in pts), max(p.x for p in pts), min(p.y for p in pts), max(p.y for p in pts)
            w, h = max(1e-6, maxu - minu), max(1e-6, maxv - minv)
        sw, sh = u1 - u0, v1 - v0
        for p in pts:
            fx, fy = (p.x - minu) / w, (p.y - minv) / h
            if self.mode == 'STRETCH':
                p.x, p.y = u0 + fx * sw, v0 + fy * sh
            elif self.mode == 'FIT':
                k = min(sw / w, sh / h)
                p.x, p.y = u0 + (p.x - minu) * k, v0 + (p.y - minv) * k
            else:
                k = sh / h
                p.x, p.y = u0 + (p.x - minu) * k, v0 + fy * sh
        bmesh.update_edit_mesh(ob.data)
        return {'FINISHED'}


class MOLKE_PT_panel(bpy.types.Panel):
    bl_label = "MolkeFKIC"
    bl_space_type = 'VIEW_3D'
    bl_region_type = 'UI'
    bl_category = "MolkeFKIC"

    def draw(self, context):
        col = self.layout.column()
        col.operator("molke.load_texture_set", icon='MATERIAL')
        col.separator()
        col.label(text="Trim sheet")
        col.operator("molke.load_trim", icon='FILE')
        strips = _strips(context)
        if strips:
            col.prop(context.scene, "molke_trim_strip", text="Strip")
            st = strips[min(context.scene.molke_trim_strip, len(strips) - 1)]
            col.label(text=st.get("name", "Strip"))
            row = col.row(align=True)
            for m, t in (('TILE', "Tile"), ('FIT', "Fit"), ('STRETCH', "Stretch")):
                op = row.operator("molke.snap_to_strip", text=t)
                op.mode = m


classes = (MOLKE_OT_load_set, MOLKE_OT_load_trim, MOLKE_OT_snap_trim, MOLKE_PT_panel)


def register():
    for c in classes:
        bpy.utils.register_class(c)
    bpy.types.Scene.molke_trim_json = bpy.props.StringProperty(default="")
    bpy.types.Scene.molke_trim_strip = bpy.props.IntProperty(name="Strip", min=0, default=0)


def unregister():
    for c in reversed(classes):
        bpy.utils.unregister_class(c)
    del bpy.types.Scene.molke_trim_json
    del bpy.types.Scene.molke_trim_strip


if __name__ == "__main__":
    register()
`;
