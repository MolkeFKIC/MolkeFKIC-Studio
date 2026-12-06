# Look file contract (Unity ⇄ StudioCG TV Chain)

**Version 1, 1 Dec 2026.** Shared between `the game repo` (exports and imports look files) and
`MolkeFKIC/StudioCG` (the TV Chain app will write fitted looks as look files, M5). **Change both sides together**:
the schema, this file and `measurement-checks.md` live in both repos and in the project files (`contracts/`).

| Where | Files |
|---|---|
| the game project | `Docs/Claude/look-file.schema.json`, `Docs/Claude/contracts/look-file-contract.md`, `Docs/Claude/contracts/measurement-checks.md`; code `Assets/_Game/Scripts/Editor/LookFileTools.cs` + `LookFileJson.cs` |
| StudioCG | `docs/tv-chain/look-file.schema.json`, `docs/contracts/look-file-contract.md`, `docs/contracts/measurement-checks.md`, examples in `docs/tv-chain/look-files/`; checker `tools/check-look-file.mjs` |
| Project files | `contracts/look-file.schema.json`, `contracts/look-file-contract.md`, `contracts/measurement-checks.md` |

## 1. What a look file is

One look (a Unity Volume Profile with the Broadcast (90s TV) override) saved as JSON, so the two sides never retype
numbers by hand. File name: `<name>.look.json`. UTF-8, no BOM. Unity saves them in `LookFiles/` at the project root.

```jsonc
{
  "$schema": "look-file.schema.json",
  "format": "unity-look-file",          // always this
  "lookFileVersion": 1,                    // readers refuse a version they don't know
  "specVersion": "0.1.0",                  // optional: tv-chain-spec.json version the spec ids refer to
  "name": "Profile_8b_Broadcast_Studio",   // file-safe: letters, digits, _ . space ( ) + -
  "displayName": "...", "notes": "...",    // optional
  "createdBy": { "app": "Unity" | "StudioCG TV Chain" | "hand-made", "version": "...", "dateUtc": "2026-12-01T18:30:00Z" },
  "origin": { "unityProfile": "Assets/...", "unityLook": "Assets/...", "signedOff": false, "fittedFrom": "...", "notes": "..." },
  "broadcast": {
    "active": true,                        // the Broadcast override's own tick
    "settings": {
      "kneePoint": { "value": 0.88, "override": true, "unit": "fraction of white", "specIds": ["D.knee_point"], "standIn": true },
      ...                                  // keyed by BroadcastSettings field names (all 60 today; 3b PAL VHS added 1 Dec)
    }
  },
  "unityPost": { "components": [ { "type": "UnityEngine.Rendering.Universal.Tonemapping", "active": true,
                   "parameters": { "mode": { "value": "None", "override": true } } }, ... ] },
  "lookLab":   { "displayName": "...", "pixelSize": 1, "antiAliasing": "SMAA", ... },   // the Look asset's settings
  "tolerance": { "basis": "...", "metrics": { "labMedianL": { "abs": 2 }, "sharpness576": { "rel": 0.05 }, ... } },
  "measurements": { "target": { "source": "...", "frames": 1, "labMedianL": 20.1, ... } }       // optional
}
```

## 2. The Broadcast settings

- **Keys are the C# field names** in `Assets/_Game/Scripts/Look/Broadcast/BroadcastSettings.cs` (the game project). The schema
  lists every one with its type, range (the slider's own clamp), Unity default, unit, the StudioCG spec ids
  (`docs/tv-chain-spec.json` `params[].id` or `conventions[].id`) and a stand-in flag. Unity reads the unit, spec ids
  and stand-in flag **from the schema** when exporting, so they are written in one place only.
- `value`: a number, `true`/`false`, or an **enum name** (e.g. `"StudioVideo"`, `"SceneLight"`, `"PeriodNotch"`), never an enum number.
- `override`: Unity's override tick. Missing means `true` (a value in the file is meant to apply). A setting with
  `override: false` keeps its value in the file but Unity ignores it, exactly as in the Inspector.
- `unit`, `specIds`, `standIn` are optional in a file, but if present they must equal the schema's (the checker
  enforces this). `standIn: true` means the Unity setting's model or default has no period source: either a linked spec
  row is a stand-in, or there is no spec row (stylised strength sliders, saturation-by-level measured from frames).
- A setting **left out** of the file stays at Unity's default with its override tick **off**. So a short file from
  StudioCG only needs the settings it fitted.
- Units are Unity's slider units, not the spec's: e.g. `ccdSmear` is a 0-1 strength while `C.ccd_smear` is −140 dB.
  Converting spec values into Unity units is the TV Chain side's job (M5) and must be written in the Run Log.

## 3. The other Unity overrides (`unityPost`)

Every other override in the profile (Tonemapping, Color Adjustments, White Balance, Split Toning, Color Curves, Color
Lookup, Bloom, Film Grain, Vignette, Chromatic Aberration...), written generically: the full C# type name, its
`active` tick, and each parameter by field name with `value` and `override`. Values: numbers, booleans, enum names,
colours `{r,g,b,a}` (the numbers Unity stores), vectors `{x,y,z,w}`, textures `{assetPath, guid}` (the LUT; found
by guid first, then path), and Color Curves as `{keys:[{time,value,inTangent,outTangent,inWeight,outWeight,weightedMode}], zeroValue, loop, range}`.
A parameter Unity can't write is listed in the component's `skipped`. StudioCG may leave `unityPost` out; it matters
when a look must come back into Unity 1 for 1. (StudioCG `.cube` LUT export is M5; until then a LUT is an asset path.)

## 4. Tolerance and measurements

`tolerance.metrics` and `measurements` use the metric ids in `measurement-checks.md`. Unity's export writes the
schema's default tolerance (stand-ins). `measurements` holds named sets (`target`, `unity`, `reference`...) of those
metrics plus `source` and `frames`.

## 5. Unity menus (the game project)

**Unity > Look Lab > Look Files > Export Profile To Look File...** Exports the selected profile (or the profile of
the selected Look; otherwise it asks). Only reads it, so it is safe on the signed-off Profiles 8, 9 and 10 (the file
says `"signedOff": true`). Writes every Broadcast setting, every other override and the Look's settings.

**Unity > Look Lab > Look Files > Import Look File As New Profile...** Always makes **new** files: a new profile
(you pick the name in `Assets/_Game/Looks/Profiles`, default `<name>_Imported`) and, if the file has `lookLab`, a
matching new Look. It refuses any name that already exists and the signed-off names 8, 9 and 10. Before making
anything it lists the files and warnings: unknown settings (file newer than code), missing settings (left at default,
override off), values outside a slider's range (clamped), unknown override types, LUTs not found. No scene is changed.

## 6. Changing the contract

- Add a Broadcast setting in Unity → add it to the schema (both repos and project files) in the same change, with unit,
  spec ids and stand-in flag. Unity's export warns when a field is missing from the schema.
- `lookFileVersion` changes only when a field changes meaning. Adding optional fields does not bump it.
- StudioCG runs `node tools/check-look-file.mjs` on every build: it checks the schema against `tv-chain-spec.json`
  and `measurement-checks.md`, and validates every example in `docs/tv-chain/look-files/`.
