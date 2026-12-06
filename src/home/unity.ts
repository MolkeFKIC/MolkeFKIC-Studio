// HOME COMPUTER tab: export a Game Kit (or one item) for Unity. One folder to drop anywhere under Assets/:
//   <Kit>/kit.json                  what everything is (read by the importer)
//   <Kit>/Editor/MolkeFKICKitImporter.cs   sets every picture up (Sprite, Point filter, no compression, the kit's
//                                   pixels per unit, each frame's pivot) and builds clips, Animators, prefabs, tiles, maps
//   <Kit>/Scripts/*.cs              two small runtime parts: switching an item's state, reading marked points
//   <Kit>/<Folder>/<Item>/...png    one PNG per frame (no slicing needed), named for Unity: Item_Loop_Dir_00.png
// Names are made Unity- and C#-safe (PascalCase, no spaces, never a leading digit, no repeats). Only reads the kit.
import { modeById, Mode } from './machines';
import { Project } from './picture';
import { frameImage, dirNames, perDir, Shape } from './export';
import { sequence } from './anim';
import { Kit, unityName, uniqueNames } from './kit';
import { SIDES, teamProject, teamOk } from './team';

type Png = (img: ImageData) => Promise<Uint8Array>;
export interface OutFile { name: string; data: Uint8Array }
interface KItem { folder: string; name: string; kind: string; path: string; tileW: number; tileH: number;
  pivots: { file: string; x: number; y: number }[]; clips: { name: string; loop: boolean; frames: { file: string; fields: number }[] }[];
  states: { name: string; file: string }[]; tiles: string[]; maps: { name: string; width: number; height: number; tiles: number[]; flags: number[] }[];
  points: { name: string; file: string; x: number; y: number }[] }

const pad = (n: number) => String(n).padStart(2, '0');

/** One item's files and its manifest entry. `kind`: anim | states | tiles | screen. */
async function item(p: Project, mo: Mode, kind: string, folder: string, name: string, path: string, sh: Shape, ppu: number, png: Png, files: OutFile[], root: string): Promise<KItem> {
  const it: KItem = { folder, name, kind, path, tileW: 0, tileH: 0, pivots: [], clips: [], states: [], tiles: [], maps: [], points: [] };
  const add = async (k: number, file: string) => {
    const img = frameImage(p, mo, k, 0, sh); files.push({ name: `${root}/${path}/${file}`, data: await png(img) });
    return img;
  };
  if (kind === 'screen') { await add(0, `${name}.png`); return it; }
  if (kind === 'tiles') {
    for (let k = 0; k < p.frames.length; k++) { const f = `${name}_T${pad(k)}.png`; const img = await add(k, f); it.tiles.push(f); it.tileW = img.width; it.tileH = img.height; }
    if (p.map) {
      it.maps.push({ name: 'Ground', width: p.map.w, height: p.map.h, tiles: p.map.tiles.slice(), flags: p.map.flags?.slice() ?? new Array(p.map.tiles.length).fill(0) });
      for (const l of p.map.layers ?? []) it.maps.push({ name: unityName(l.name, 'Layer'), width: p.map.w, height: p.map.h, tiles: l.tiles.slice(), flags: l.flags.slice() });
    }
    return it;
  }
  const per = perDir(p), dirs = Math.max(1, p.dirs), dn = dirNames(p.dirs);
  const tags = p.tags?.length ? p.tags : [{ name: 'Frames', from: 0, to: per - 1, mode: 'loop' as const }];
  const tagNames = uniqueNames(tags.map((t) => unityName(t.name, 'Loop')));
  const fileOf = new Map<number, string>();
  const pivot = p.points?.find((q) => q.name === 'Pivot');
  const [a, b] = sh.seen ? mo.seen : [1, 1];
  for (let d = 0; d < dirs; d++) for (let ti = 0; ti < tags.length; ti++) {
    const t = tags[ti];
    for (let c = Math.max(0, t.from); c <= Math.min(per - 1, t.to); c++) {
      const k = d * per + c; if (fileOf.has(k)) continue;
      const file = `${name}_${tagNames[ti]}${dirs > 1 ? '_' + dn[d] : ''}_${pad(c - t.from)}.png`;
      fileOf.set(k, file); const img = await add(k, file);
      // pivot: the marked Pivot pixel's bottom centre, else bottom centre (side view) or the middle (top-down)
      const pv = pivot?.at[k];
      const px = pv ? (pv.x + 0.5) / p.w : 0.5, py = pv ? (p.h - 1 - pv.y) / p.h : dirs > 1 ? 0.5 : 0;
      it.pivots.push({ file, x: +px.toFixed(5), y: +py.toFixed(5) });
      for (const q of p.points ?? []) {
        if (q.name === 'Pivot') continue;
        const v = q.at[k]; if (!v) continue;
        const cx = v.x + (v.w ?? 1) / 2, cy = v.y + (v.h ?? 1) / 2;
        it.points.push({ name: unityName(q.name, 'Point'), file, x: +((cx - px * p.w) * a / ppu).toFixed(5), y: +(((p.h - cy) - py * p.h) * b / ppu).toFixed(5) });
      }
      void img;
    }
  }
  if (kind === 'states') { tags.forEach((t, ti) => { const f = fileOf.get(t.from); if (f) it.states.push({ name: tagNames[ti], file: f }); }); return it; }
  for (let d = 0; d < dirs; d++) tags.forEach((t, ti) => {
    const seq = sequence(p, t);
    it.clips.push({ name: `${tagNames[ti]}${dirs > 1 ? '_' + dn[d] : ''}`, loop: t.mode !== 'once', frames: seq.map((e) => ({ file: fileOf.get(d * per + e.col)!, fields: e.fields })).filter((e) => !!e.file) });
  });
  return it;
}

/** Every file of the Unity export. `sides`: team colour versions to add for items that have team colours. */
export async function unityKit(kit: Kit, png: Png, sides: string[] = []): Promise<OutFile[]> {
  const root = unityName(kit.name, 'Kit'), mo = modeById(kit.modeId), sh: Shape = { seen: kit.seen, zoom: 1 };
  const ppu = kit.ppu * (kit.seen ? mo.seen[1] : 1);
  const files: OutFile[] = [], items: KItem[] = [];
  const folderNames = uniqueNames(kit.folders.map((f) => unityName(f.name, 'Folder')));
  for (let fi = 0; fi < kit.folders.length; fi++) {
    const fo = kit.folders[fi], kind = fo.preset.kind;
    const names = uniqueNames(fo.items.map((i) => unityName(i.name)));
    for (let ii = 0; ii < fo.items.length; ii++) {
      const p = { ...fo.items[ii].project, regs: kit.regs.slice() };
      const variants = p.team && teamOk(mo) && sides.length ? SIDES.filter((s) => s.hue !== null && sides.includes(s.name)) : [];
      items.push(await item(p, mo, kind, folderNames[fi], names[ii], `${folderNames[fi]}/${names[ii]}`, sh, ppu, png, files, root));
      for (const s of variants) {
        const n = `${names[ii]}${unityName(s.name)}`;
        items.push(await item(teamProject(p, mo, s), mo, kind, folderNames[fi], n, `${folderNames[fi]}/${names[ii]}/${unityName(s.name)}`, sh, ppu, png, files, root));
      }
    }
  }
  const enc = (s: string) => new TextEncoder().encode(s);
  files.push({ name: `${root}/kit.json`, data: enc(JSON.stringify({ kit: root, version: '1', ppu, machine: mo.machine, mode: mo.label, items }, null, 1)) });
  files.push({ name: `${root}/Editor/MolkeFKICKitImporter.cs`, data: enc(IMPORTER) });
  files.push({ name: `${root}/Scripts/MolkeFKICSpriteStates.cs`, data: enc(STATES) });
  files.push({ name: `${root}/Scripts/MolkeFKICPoints.cs`, data: enc(POINTS) });
  files.push({ name: `${root}/README.txt`, data: enc(readme(root, ppu)) });
  return files;
}

const readme = (root: string, ppu: number) => `MolkeFKIC Studio game kit: ${root}

1. Unzip this folder anywhere inside your Unity project's Assets folder (we suggest Assets/_Game/Art/2D/).
2. Click back into Unity. It imports the pictures and sets each one up for you: Sprite, Filter Mode Point (crisp
   pixels), no compression, ${ppu} pixels per Unity unit, and each frame's pivot.
3. A moment later it builds, inside each item's folder:
   - Animations/<Item>_<Loop>.anim  one clip for each named loop (and each direction: _N, _NE ...)
   - Animations/<Item>.controller   an Animator with one state per clip (play one with animator.Play("Walk_N"))
   - <Item>.prefab                  a ready object: drag it into a scene
   - items with states: the prefab has MolkeFKIC Sprite States (call SetState("Empty"))
   - tile sets: Tiles/*.asset (drag them into a Tile Palette) and <Item>_Map.prefab (the map, on a Grid)
   - marked points (a muzzle, a hand): MolkeFKIC Points on the prefab (TryGet("Muzzle", out var where))
4. Changed something in the studio? Export again and unzip over the top. Pictures and clips update; prefabs and
   controllers you may have changed are left alone (delete one to have it made again).
   Tools > MolkeFKIC > Rebuild Kit Assets runs step 3 again by hand.

Names follow Unity's rules: letters, digits and underscores, words joined in capitals.
`;

const IMPORTER = `// MolkeFKIC Studio: sets up a game kit's pictures and builds its clips, Animators, prefabs, tiles and maps.
// Made by the HOME COMPUTER tab's "Export kit for Unity". Safe to keep in the project; it only acts on folders that
// hold a kit.json.
#if UNITY_EDITOR
using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using UnityEditor;
using UnityEditor.Animations;
using UnityEngine;
using UnityEngine.Tilemaps;

namespace MolkeFKIC.Kit
{
    [Serializable] public class KFrame { public string file; public int fields; }
    [Serializable] public class KClip { public string name; public bool loop; public KFrame[] frames; }
    [Serializable] public class KPivot { public string file; public float x; public float y; }
    [Serializable] public class KState { public string name; public string file; }
    [Serializable] public class KPoint { public string name; public string file; public float x; public float y; }
    [Serializable] public class KMap { public string name; public int width; public int height; public int[] tiles; public int[] flags; }
    [Serializable] public class KItem { public string folder; public string name; public string kind; public string path; public float tileW; public float tileH; public KPivot[] pivots; public KClip[] clips; public KState[] states; public string[] tiles; public KMap[] maps; public KPoint[] points; }
    [Serializable] public class KKit { public string kit; public string version; public float ppu; public KItem[] items; }

    public class MolkeFKICKitImporter : AssetPostprocessor
    {
        static KKit Read(string kitPath) { return JsonUtility.FromJson<KKit>(File.ReadAllText(kitPath)); }

        static string FindKit(string assetPath)
        {
            var dir = Path.GetDirectoryName(assetPath);
            while (!string.IsNullOrEmpty(dir))
            {
                var k = (dir + "/kit.json").Replace('\\\\', '/');
                if (File.Exists(k)) return k;
                dir = Path.GetDirectoryName(dir);
            }
            return null;
        }

        void OnPreprocessTexture()
        {
            var kitPath = FindKit(assetPath);
            if (kitPath == null) return;
            var kit = Read(kitPath);
            var root = Path.GetDirectoryName(kitPath).Replace('\\\\', '/');
            var rel = assetPath.Substring(root.Length + 1);
            var ti = (TextureImporter)assetImporter;
            ti.textureType = TextureImporterType.Sprite;
            ti.spriteImportMode = SpriteImportMode.Single;
            ti.filterMode = FilterMode.Point;
            ti.textureCompression = TextureImporterCompression.Uncompressed;
            ti.mipmapEnabled = false;
            ti.alphaIsTransparency = true;
            ti.wrapMode = TextureWrapMode.Clamp;
            ti.npotScale = TextureImporterNPOTScale.None;
            ti.spritePixelsPerUnit = kit.ppu;
            var s = new TextureImporterSettings();
            ti.ReadTextureSettings(s);
            s.spriteMeshType = SpriteMeshType.FullRect;
            s.spriteAlignment = (int)SpriteAlignment.Center;
            foreach (var it in kit.items)
                if (it.pivots != null)
                    foreach (var pv in it.pivots)
                        if (it.path + "/" + pv.file == rel) { s.spriteAlignment = (int)SpriteAlignment.Custom; s.spritePivot = new Vector2(pv.x, pv.y); }
            ti.SetTextureSettings(s);
        }

        static void OnPostprocessAllAssets(string[] imported, string[] deleted, string[] moved, string[] movedFrom)
        {
            var kits = new HashSet<string>(imported.Where(a => a.EndsWith("/kit.json")));
            if (kits.Count == 0) return;
            EditorApplication.delayCall += () => { foreach (var k in kits) Build(k, false); };
        }

        [MenuItem("Tools/MolkeFKIC/Rebuild Kit Assets")]
        static void RebuildAll()
        {
            foreach (var g in AssetDatabase.FindAssets("kit t:TextAsset"))
            {
                var p = AssetDatabase.GUIDToAssetPath(g);
                if (p.EndsWith("/kit.json")) Build(p, true);
            }
        }

        static void Ensure(string path)
        {
            if (AssetDatabase.IsValidFolder(path)) return;
            var parent = Path.GetDirectoryName(path).Replace('\\\\', '/');
            Ensure(parent);
            AssetDatabase.CreateFolder(parent, Path.GetFileName(path));
        }

        public static void Build(string kitPath, bool reimport)
        {
            var kit = Read(kitPath);
            var root = Path.GetDirectoryName(kitPath).Replace('\\\\', '/');
            if (reimport)
                foreach (var it in kit.items)
                    foreach (var f in Directory.GetFiles(root + "/" + it.path, "*.png"))
                        AssetDatabase.ImportAsset(f.Replace('\\\\', '/'), ImportAssetOptions.ForceUpdate);
            foreach (var it in kit.items)
            {
                var dir = root + "/" + it.path;
                Func<string, Sprite> S = f => AssetDatabase.LoadAssetAtPath<Sprite>(dir + "/" + f);
                var hasClips = it.kind == "anim" && it.clips != null && it.clips.Length > 0;
                if (hasClips)
                {
                    var adir = dir + "/Animations";
                    Ensure(adir);
                    var clips = new List<AnimationClip>();
                    foreach (var c in it.clips)
                    {
                        var path = adir + "/" + it.name + "_" + c.name + ".anim";
                        var clip = AssetDatabase.LoadAssetAtPath<AnimationClip>(path);
                        if (clip == null) { clip = new AnimationClip(); AssetDatabase.CreateAsset(clip, path); }
                        clip.frameRate = 50f;
                        var keys = new List<ObjectReferenceKeyframe>();
                        int t = 0;
                        foreach (var fr in c.frames)
                        {
                            keys.Add(new ObjectReferenceKeyframe { time = t / 50f, value = S(fr.file) });
                            t += Mathf.Max(1, fr.fields);
                        }
                        if (keys.Count > 0) keys.Add(new ObjectReferenceKeyframe { time = t / 50f, value = keys[keys.Count - 1].value });
                        var binding = EditorCurveBinding.PPtrCurve("", typeof(SpriteRenderer), "m_Sprite");
                        AnimationUtility.SetObjectReferenceCurve(clip, binding, keys.ToArray());
                        var st = AnimationUtility.GetAnimationClipSettings(clip);
                        st.loopTime = c.loop;
                        AnimationUtility.SetAnimationClipSettings(clip, st);
                        EditorUtility.SetDirty(clip);
                        clips.Add(clip);
                    }
                    var cpath = adir + "/" + it.name + ".controller";
                    if (AssetDatabase.LoadAssetAtPath<AnimatorController>(cpath) == null)
                    {
                        var ac = AnimatorController.CreateAnimatorControllerAtPath(cpath);
                        var sm = ac.layers[0].stateMachine;
                        for (int i = 0; i < clips.Count; i++) { var state = sm.AddState(it.clips[i].name); state.motion = clips[i]; }
                        if (sm.states.Length > 0) sm.defaultState = sm.states[0].state;
                    }
                }
                if (it.kind == "anim" || it.kind == "states")
                {
                    var ppath = dir + "/" + it.name + ".prefab";
                    if (AssetDatabase.LoadAssetAtPath<GameObject>(ppath) == null)
                    {
                        var go = new GameObject(it.name);
                        var sr = go.AddComponent<SpriteRenderer>();
                        if (it.kind == "states" && it.states != null && it.states.Length > 0)
                        {
                            var ss = go.AddComponent<MolkeFKICSpriteStates>();
                            ss.names = it.states.Select(x => x.name).ToArray();
                            ss.sprites = it.states.Select(x => S(x.file)).ToArray();
                            sr.sprite = ss.sprites[0];
                        }
                        else if (hasClips)
                        {
                            if (it.clips[0].frames.Length > 0) sr.sprite = S(it.clips[0].frames[0].file);
                            var an = go.AddComponent<Animator>();
                            an.runtimeAnimatorController = AssetDatabase.LoadAssetAtPath<RuntimeAnimatorController>(dir + "/Animations/" + it.name + ".controller");
                        }
                        if (it.points != null && it.points.Length > 0)
                        {
                            var pts = go.AddComponent<MolkeFKICPoints>();
                            pts.pointNames = it.points.Select(x => x.name).ToArray();
                            pts.sprites = it.points.Select(x => S(x.file)).ToArray();
                            pts.positions = it.points.Select(x => new Vector2(x.x, x.y)).ToArray();
                        }
                        PrefabUtility.SaveAsPrefabAsset(go, ppath);
                        UnityEngine.Object.DestroyImmediate(go);
                    }
                }
                if (it.kind == "tiles" && it.tiles != null && it.tiles.Length > 0)
                {
                    var tdir = dir + "/Tiles";
                    Ensure(tdir);
                    var tileAssets = new List<Tile>();
                    foreach (var f in it.tiles)
                    {
                        var tp = tdir + "/" + Path.GetFileNameWithoutExtension(f) + ".asset";
                        var tile = AssetDatabase.LoadAssetAtPath<Tile>(tp);
                        if (tile == null) { tile = ScriptableObject.CreateInstance<Tile>(); AssetDatabase.CreateAsset(tile, tp); }
                        tile.sprite = S(f);
                        EditorUtility.SetDirty(tile);
                        tileAssets.Add(tile);
                    }
                    var mpath = dir + "/" + it.name + "_Map.prefab";
                    if (it.maps != null && it.maps.Length > 0 && AssetDatabase.LoadAssetAtPath<GameObject>(mpath) == null)
                    {
                        var go = new GameObject(it.name + "_Map");
                        var grid = go.AddComponent<Grid>();
                        grid.cellSize = new Vector3(it.tileW / kit.ppu, it.tileH / kit.ppu, 0f);
                        for (int li = 0; li < it.maps.Length; li++)
                        {
                            var m = it.maps[li];
                            var lg = new GameObject(m.name);
                            lg.transform.SetParent(go.transform, false);
                            var tm = lg.AddComponent<Tilemap>();
                            var tr = lg.AddComponent<TilemapRenderer>();
                            tr.sortingOrder = li;
                            for (int y = 0; y < m.height; y++)
                                for (int x = 0; x < m.width; x++)
                                {
                                    int i = y * m.width + x, v = m.tiles[i];
                                    if (v < 0 || v >= tileAssets.Count) continue;
                                    var pos = new Vector3Int(x, m.height - 1 - y, 0);
                                    tm.SetTile(pos, tileAssets[v]);
                                    int fl = m.flags != null && i < m.flags.Length ? m.flags[i] : 0;
                                    if (fl != 0)
                                    {
                                        tm.SetTileFlags(pos, TileFlags.None);
                                        tm.SetTransformMatrix(pos, Matrix4x4.TRS(Vector3.zero, Quaternion.Euler(0f, 0f, (fl & 4) != 0 ? -90f : 0f),
                                            new Vector3((fl & 1) != 0 ? -1f : 1f, (fl & 2) != 0 ? -1f : 1f, 1f)));
                                    }
                                }
                        }
                        PrefabUtility.SaveAsPrefabAsset(go, mpath);
                        UnityEngine.Object.DestroyImmediate(go);
                    }
                }
            }
            AssetDatabase.SaveAssets();
            Debug.Log("MolkeFKIC kit built: " + kit.kit + " (" + kit.items.Length + " items)");
        }
    }
}
#endif
`;

const STATES = `// MolkeFKIC Studio: an item with states (a full, half and empty bottle; a door open and shut). Every state is the
// same size and pivot, so swapping never jumps. Call SetState("Empty") or SetState(2).
using UnityEngine;

namespace MolkeFKIC.Kit
{
    [RequireComponent(typeof(SpriteRenderer))]
    public class MolkeFKICSpriteStates : MonoBehaviour
    {
        public string[] names;
        public Sprite[] sprites;

        public void SetState(string state)
        {
            for (int i = 0; i < names.Length; i++)
                if (names[i] == state) { SetState(i); return; }
            Debug.LogWarning(name + " has no state called " + state, this);
        }

        public void SetState(int index)
        {
            if (index < 0 || index >= sprites.Length) return;
            GetComponent<SpriteRenderer>().sprite = sprites[index];
        }
    }
}
`;

const POINTS = `// MolkeFKIC Studio: points marked on each frame (a gun's muzzle, a hand, a hit box's middle). TryGet gives where the
// point is in the world for the frame showing now (and follows Flip X).
using UnityEngine;

namespace MolkeFKIC.Kit
{
    public class MolkeFKICPoints : MonoBehaviour
    {
        public string[] pointNames;
        public Sprite[] sprites;
        public Vector2[] positions;

        public bool TryGet(string point, out Vector3 world)
        {
            var sr = GetComponent<SpriteRenderer>();
            var showing = sr != null ? sr.sprite : null;
            for (int i = 0; i < pointNames.Length; i++)
            {
                if (pointNames[i] != point || sprites[i] != showing) continue;
                var p = positions[i];
                if (sr != null && sr.flipX) p.x = -p.x;
                world = transform.TransformPoint(p);
                return true;
            }
            world = transform.position;
            return false;
        }
    }
}
`;
