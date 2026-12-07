# 3D previews: research and decisions (2026-12)

Goal: a part or assembly preview in the Armory window turns in 3D with the mouse (drag to
orbit, wheel to zoom, double-click to fit), works offline, and is fast on modest lab PCs.

How this was researched: web search and page reads on 2026-12-07. The SOLIDWORKS API help
pages (help.solidworks.com) could not be read from this host (a script-only shell, and the
proxy answered 403 for some), so the API calls below are taken from a CodeStack macro that
uses them, and everything about their cost out of process is marked as a lab step, not a fact.

## What the acclaimed tools do

| Tool | How the preview works | Controls | Score | Source |
|---|---|---|---|---|
| SOLIDWORKS PDM | The Preview tab shows a flat bitmap; clicking it switches to a live eDrawings preview that turns, zooms and pans | eDrawings' own | not rated separately | [goe-pdm] |
| eDrawings | Its own light format (EASM, EPRT) with tessellated bodies saved inside the file | drag to rotate, wheel zoom | G2 ease of use 8.6 (80 reviews) | [g2-edrw] |
| Onshape | Server tessellation streamed to a WebGL client | drag orbit, right drag pan, wheel zoom | G2 ease of use 9.0 (624), meets requirements 8.4 (620) | [g2-onshape] |
| Autodesk Fusion | Desktop app; shared views use the Autodesk viewer | orbit, pan, wheel | G2 ease of use 8.6 (480) | [g2-fusion] |
| Autodesk Viewer (APS) | SVF/SVF2 derivatives, progressive rendering with a frame-rate target, orbit around a pivot, zoom toward the cursor | orbit, pan, wheel to cursor | G2 ease of use 9.0 (54), meets requirements 8.9 | [aps-viewer], [g2-adsk] |
| GrabCAD Workbench | Browser viewer of uploaded CAD versions | orbit, pan, zoom | G2 ease of use 8.5 (24), meets requirements 7.7 (25) | [g2-grabcad] |
| Sketchfab | glTF-style meshes in WebGL; picture first, then the 3D view loads on click | drag orbit; right button or Shift pans; wheel zoom; double-click focuses a point, double-click the background re-centers | not rated | [sketchfab-nav] |

What carries over: a flat picture first and 3D on request (PDM, Sketchfab), the same three
mouse habits every tool shares, and drawing only when something changed (Autodesk's frame
budget, scaled down to a single model).

## Getting triangles out of SOLIDWORKS

| Way | What it gives | Cost out of process | Source |
|---|---|---|---|
| `IPartDoc.GetTessTriangles(true)` and `GetTessNorms()` | Every triangle of the part as one float array (9 per triangle) and the corner normals | One call each, whole part; size is the cost. Not measured on real SOLIDWORKS (lab M1) | [codestack-stl] |
| `IComponent2.GetTessTriangles(true)` | A lightweight component's triangles | One call per component; whether they come already placed in assembly space is unknown (lab M2) | [codestack-stl] |
| `IFace2.GetTessTriangles` per face, `IBody2` walks | The same, face by face | One cross-process round trip per face: thousands on a real part, so slow over COM | [codestack-stl] |
| Save as STL or glTF | A file SOLIDWORKS writes | Writes a file, shows options, can change the active document's state: not acceptable while a student works | not used |

## Light formats

| Format | Size | Decode | Needs | Source |
|---|---|---|---|---|
| Raw float32 triangles | largest (measured below) | none | nothing | measured |
| glTF/GLB | compact container, float or quantized | a parser | a loader library or own parser | [gltf] |
| Draco | smallest | slow; meshopt decodes 30 to 110 times faster | a WASM decoder (hundreds of KB) | [zeux-gist] |
| meshoptimizer | small, near Draco after deflate | very fast | a small JS decoder | [zeux-gist] |
| Armory `.armesh` (this change) | u16 quantized positions, i8 normals, u16 or u32 indices, raw deflate | `DecompressionStream('deflate-raw')` plus a few typed array views | nothing | measured |

## Measured (this host, Release build, synthetic torus meshes, never customer CAD)

| Triangles | Raw float32 | .armesh | Build | Encode | Decode |
|---|---|---|---|---|---|
| 9,800 | 689 KB | 66 KB | 23 ms | 7 ms | 6 ms |
| 49,928 | 3,510 KB | 374 KB | 34 ms | 12 ms | 3 ms |
| 149,058 | 10,480 KB | 1,068 KB | 186 ms | 104 ms | 23 ms |

The code-generated bracket golden (`tests/Armory.Agent.Tests/Previews/Golden/bracket.armesh`) is
1,277 bytes. In headless Chromium the bracket drew in both themes at 1280x800 and 420x720
(`docs/agent/screens/3d-preview-2026-12/`).

## Decisions

1. **Flat picture first, 3D on request** (the PDM and Sketchfab pattern). File detail keeps the
   Windows thumbnail; a "3D" mark appears only when a preview exists, and the enlarged picture
   gets a Picture / 3D switch, remembered on this computer.
2. **Own `.armesh`, not GLB with Draco or meshopt.** It needs no decoder library, the browser's
   own deflate makes it about a tenth of raw floats, and decode is a few milliseconds. Draco's
   smaller files do not pay for its decoder on a local disk.
3. **A small self-written WebGL 1 viewer, not three.js.** One file, no CDN, no license to
   carry, draws only when something changed (no loop), keyboard reachable (arrows turn, + and -
   zoom, 0 or Home fits), colors from the theme tokens so every theme works.
4. **Whole-part `GetTessTriangles`, never face by face**, so a capture is a handful of
   cross-process calls. Assemblies walk `GetComponents(false)`, skip suppressed, hidden and
   subassembly rows, and place each component with `Transform2.ArrayData`.
5. **Capture only when SOLIDWORKS is idle after a save**, on the link's thread, asked by name
   (late-bound, no interop), with caps: 150,000 triangles (evenly sampled past it, marked
   "simplified"), a 4 second budget, 500 ms per call, 8 MB encoded. Encoding, hashing and
   writing run off that thread. One capture at a time.
6. **The preview lives beside the vault, never in the project**: `<vault>\.armory\previews\
   <SHA256 of the file>.armesh`, 256 MB at most, least recently read pruned first. Keyed by the
   file's content, so a copied or reverted file finds its preview and a changed file never
   shows an old one.
7. **Any failure falls back to the flat picture, silently**, and is written to agent.log once
   per file.

## What idea-app would need to share previews (not built here)

Server sharing is out of scope; the `armory_*` RPCs in pina-hash/idea-app were not changed.
To share a preview between computers:

- A sidecar blob per file version: the agent uploads the `.armesh` through the existing
  blob-url flow (the same signed upload the file bytes use), under the version's content hash.
- One field on the version record saying a preview exists (its hash and size), returned by the
  version list RPC, so another computer asks for it only when it is there.
- A download through the same signed blob-url read, cached into that computer's
  `.armory\previews` folder by hash.
- The same caps on the server side (8 MB), and the same decoder checks on read.

### Built: the website half (2026-12-07, idea-app ledger 1003, migration 0545)

The sketch above, as built, differs in two ways: the preview is keyed by the SHA-256 of the
`.armesh` blob itself (content addressed, like file bytes), and it lives in its own table
(`armory_version_previews`), because `armory_versions` rows are immutable. The server cap is
4 MiB, not 8 MB. After a check in of a part or assembly, `PreviewSender` (Armory.Agent.Engine)
waits up to 10 minutes for the capture (it runs after the save, so the check in can come first),
uploads the blob through the same blob-url flow, then calls `armory_attach_preview(version,
hash, bytes)`. Best effort, memory only: a refusal or network problem is tried three times and
dropped, and never fails a pass. The website (ideabosco.com, /armory/<project>) draws the
current version's preview with its own WebGL viewer, read through the apps origin. Other
computers do not download previews from the server yet.

## Lab steps (real SOLIDWORKS, not yet run)

- **M1.** `GetTessTriangles(true)` out of process on a 5k, 50k and 200k triangle part: time,
  whether SOLIDWORKS stays responsive, whether the message filter's 500 ms limit is enough.
- **M2.** Do lightweight component triangles come already in assembly space? If yes, set
  `PlaceComponents` false.
- **M3.** A resolved component (no own tessellation) through `GetModelDoc2`: placed right?
- **M4.** Whole capture time on a lab PC for the team's largest assembly, and the viewer's frame
  rate on that PC's GPU.

## Sources

The CodeStack address is exact. The others name the page that was read, but their
addresses were written down after the reading, so check one before quoting it.

- [goe-pdm] GoEngineer, SOLIDWORKS PDM preview tab and eDrawings preview, https://www.goengineer.com/blog/solidworks-pdm-preview-tab
- [sketchfab-nav] Sketchfab Help Center, Navigating in 3D (orbit, first person, double-click), https://help.sketchfab.com/hc/en-us/articles/202509036-Navigating-in-3D
- [aps-viewer] Autodesk Platform Services, Viewer overview and SVF2, https://aps.autodesk.com/en/docs/viewer/v7/developers_guide/overview/
- [zeux-gist] Arseny Kapoulkine, meshoptimizer vs Draco comparison, https://gist.github.com/zeux/a4c8a7a0ad4d7f5f2ffd5d63a3b89a3a
- [gltf] Khronos, glTF 2.0 specification, https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html
- [codestack-stl] CodeStack (mirror), Export STL with GetTessTriangles, https://jiaqiwang969.github.io/solidworks-GPT/docs/codestack/solidworks-api/import-export/export-stl
- [g2-onshape] G2, Onshape reviews, https://www.g2.com/products/onshape/reviews
- [g2-fusion] G2, Autodesk Fusion reviews, https://www.g2.com/products/autodesk-fusion/reviews
- [g2-adsk] G2, Autodesk Viewer reviews, https://www.g2.com/products/autodesk-viewer/reviews
- [g2-edrw] G2, eDrawings reviews, https://www.g2.com/products/edrawings/reviews
- [g2-grabcad] G2, GrabCAD Workbench reviews, https://www.g2.com/products/grabcad-workbench/reviews
