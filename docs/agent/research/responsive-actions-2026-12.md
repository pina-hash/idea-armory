# A click goes first: research behind the 0.6.7 responsiveness work (2026-12)

Two field incidents drove this: a Check out that waited 12.9 seconds on a fresh student computer
with 1,600 files still downloading (0.6.6), and a pick on a shared lab computer that answered after
12.2 seconds (0.6.5). Research done with web search and page fetches on 2026-12-07; ratings are as
the pages showed them that day.

## How acclaimed tools and guidance handle it

| Source | What it says or does | Rating where found | Decision it drove |
|---|---|---|---|
| Nielsen, "Response Times: The 3 Important Limits" ([NN/g](https://www.nngroup.com/articles/website-response-times/)) | 0.1 s feels instant; 1 s keeps the flow of thought; past 10 s attention drifts. | n/a | A click answers within 1 s where it can; a wait past 1 s must say what it waits for. |
| RAIL model ([web.dev](https://web.dev/articles/rail)) | Respond to input within 100 ms (handle it within 50 ms); "for actions that take longer than 50 ms to complete, always provide feedback." | n/a | The running line names the file the click waits for, with bytes so far ("Getting Plate.SLDPRT: 12 KB of 56 KB"), raised the moment the download starts. |
| OneDrive Files On-Demand ([Microsoft support](https://support.microsoft.com/en-us/office/save-disk-space-with-onedrive-files-on-demand-for-windows-0e6860d3-d9f3-4971-b321-7092438fb38e)) | "When you open an online-only file, it downloads to your device": the file the person asked for is fetched on demand, not after the background sync. | n/a | The file a click needs is downloaded by the click itself, ahead of the background queue. |
| Windows Cloud Files API ([CF_CALLBACK_FETCH_DATA_FLAGS](https://learn.microsoft.com/en-us/windows/win32/api/cfapi/ne-cfapi-cf_callback_fetch_data_flags)) | The platform under OneDrive marks a fetch made because an app opened a placeholder apart from a background hydration (`EXPLICIT_HYDRATION`), so a provider can tell an asked-for file from sync work. | n/a | The engine tells a click's own download apart from background ones (`firstStates`), and only the background ones hold. |
| Google Drive for desktop, streaming ([Google support](https://support.google.com/drive/answer/13401938?hl=en)) | Streamed files "will be made available offline when accessed": the accessed file comes down when it is asked for. | n/a | Same as above: the asked-for file never waits its turn. |
| Dropbox desktop ([Dropbox community, staff answers](https://community.dropbox.com/en/discussion/365522/prioritize-folders-files-to-be-downloaded)) | Staff: "you can prioritize the files you want to sync first", per file, not per folder; users ask for more because a big sync otherwise decides the order. | n/a | Priority is per file, for the click's targets only; folders and the rest keep the background order. |
| Autodesk Vault, Quick Checkout ([Autodesk help](https://help.autodesk.com/cloudhelp/2025/ENU/Vault-Essentials/files/GUID-AB119C15-D9AB-4358-BCC2-672D39FB411A.htm)) | Quick Checkout "always checks out the latest version of the file" and the file "is not automatically downloaded": the lock is the fast, authoritative step. | G2 ease of use 7.1/10, 47 answers ([G2 compare](https://www.g2.com/compare/autodesk-vault-vs-grabcad-workbench-vs-solidworks-pdm)) | The lock call is the fast step; the project list and untouched projects read a moment ago are reused, and only the clicked file's project feed is checked. |
| SOLIDWORKS PDM | Check out works from the local cache and asks the server for the lock; "get latest" is a separate step. | G2 ease of use 8.0/10, 60 answers (same G2 page) | Same: no full re-read of the vault before a lock. |
| GrabCAD Workbench | A reviewer praised "quick upload and download times". | G2 ease of use 8.5/10, 24 answers (same G2 page) | Speed of the one file a person is waiting on is what people notice. |
| Onshape | No files to check out; edits are live for everyone. | G2 4.7/5 from 662 reviews ([Onshape blog citing G2](https://www.onshape.com/en/blog/why-do-g2-reviewers-love-onshape)) | The bar students compare against is "no wait at all", so every second of waiting is cut where an invariant allows. |

Not found: a public statement from SOLIDWORKS PDM or Vault on bandwidth priority between a
check out and background "get latest" work (their help pages fetched as navigation only), and any
Capterra figure that the fetch tools could read.

## Decisions

1. **An action goes on from the loop's read** (`EngineOptions.ActionReusesReadFor`, 5 s). Within
   that window, with no project list asked for again since, the action reads no project list and
   no project it does not touch (unless this computer wrote there). A project it touches still has
   its change feed read, one call, and its files only when that feed moved: Armory's lock call does
   not compare versions the way a PDM server's check out does, so the feed is what keeps a check
   out from taking the lock over a copy that is behind.
2. **The click's own downloads go first** (OneDrive, Drive, Dropbox per-file priority). While one
   runs, every background download holds its writes, so it stops reading from the network and the
   link is the click's. A hold lasts at most 20 seconds at a time and always under half the stall
   clock, so a held download is never taken for a stalled one.
3. **The window says what the click waits for** (Nielsen, RAIL): "Getting Plate.SLDPRT: 12 KB of
   56 KB", raised the moment it starts, plus one running line that it goes ahead of other downloads.
4. **A pick answers once the switch is decided** (Nielsen's 1 s limit): the last person's engine
   still runs its last pass (G6) and stops for good (F8) first, then the pick answers, and the next
   person's runtime is made and started after the answer under the same lifecycle gate, with
   "Getting Armory ready for Alex." until the engine's own lines (its first look over the folder)
   take over.
