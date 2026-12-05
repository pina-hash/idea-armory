# Hardening pass, December 2, 2026

Solo, on top of 0.6.4 (`f0f3fa9`). No release was cut: everything here ships with the next
version. Commits authored as pina-hash.

## Built

| Area | What was wrong | Now |
| --- | --- | --- |
| Uploads | Storage files bytes under the address the client names and checks only their length. A safe copy that changed, came up short or grew could be stored under a hash it does not match, and every download of it would fail for good, because storage already "has" the object. | `VerifiedUploadStream` hashes the body as it is sent; the read that would hand over the last bytes throws first, so the PUT never completes. `UploadSourceChangedException` is one file's storage trouble, never "offline". |
| Downloads | A body of the wrong length was written to disk before the hash refused it. | A `Content-Length` that is not the file's length, or more bytes than the file has, is refused before writing. |
| Blob URL answers | An unreadable `url` or `expiresAt` threw a raw `UriFormatException` / `FormatException`. | An unusable URL is "an unreadable answer" (offline, tried again); an unreadable expiry is read as now. |
| Old copies moving onto the updating install | The setup was streamed straight to its final name and run, so a cut-off download or a captive-portal page could be started with `--silent`. | `Updates.DownloadWholeAsync`: written as `.part`, length checked against the server's and a 1 MB floor, then moved. |
| Problem words | A full disk and a path too long for Windows said "close any program that might be using it". | `SyncEngine.DiskFullWords` and `PathTooLongWords`. |
| Waiting for SolidWorks (dea68d90, d3d770e7: IDEA-06 and a second lab computer, Dec 1 and 2) | A file the scan found held, or that an action waited on, was then marked "let go" by the same pass because its plan ended without an error. 290 log lines in twelve minutes for `BLADE_TEMPLATE.SLDPRT`, and the wait's age started over every pass, so the next pass was always 3 seconds away (the 0.4.2 back-off never ran). | A plan that waited, or a file this pass's scan found held, is not let go; a whole pass that never waited for a file ends its wait once. `LockWaitTests.A_held_file_a_pass_acts_on_waits_once_and_is_not_let_go_until_it_is` failed with 12 lines before the fix. |
| Slow pass after sleep (dea68d90) | "Going to sleep" arrived, then a pass started as Windows suspended Armory, and it ended 1,490 s later before the wake was delivered: reported as a slow pass. | A pass that starts while asleep, or ends before the wake arrives, slept (`GlitchDetector`). |

## Longer randomized runs

CI runs 10,000 Core check-out simulations and 200 end-to-end seeds. This pass ran the Core
check-out simulation in its stress mode (it stops at the first failure: seeds 0 to 47,605) and
1,500 end-to-end seeds from 200 (`ARMORY_E2E_FIRST`, added here): all 1,500 passed (980 s, on the
upload and download changes, before the waiting fix).

**Seed 47605 failed** (`ARMORY_SEED=47605 dotnet test tests/Armory.Core.Tests --filter
Seeded_explicit_checkout_scenarios`): "a save made without a check out became the shared
version at step 27". The schedule: computer A removes `robot/gear.txt` (step 21); computer B
saves `gear.txt` again, reviving it, with a torn journal write (24); B crashes inside a sync
after taking the lock for the revival but before setting the read-only bit from it (26); the
student clears the read-only bit and saves (27); the next pass shared that save as the revived
file. About 1 in 47,000 simulated runs.

**Fixed with the safe default (keep both saves).** `SyncInput.SavedPastReadOnly`: in Explicit
mode, bytes saved past a read-only bit Armory set are always a kept copy (`ChangedWithoutCheckOut`,
or `Conflict` when the shared version moved), then the shared version comes back when there is
one; they are never uploaded, whatever lock this computer holds or was asked for. The engine sets
`FileState.SavedPastReadOnlyHash` when the scan finds a file writable with changed bytes that was
read-only when the last pass ended (`FileState.SeenReadOnly`, kept by the read-only rule) while the
rule was last applied read-only. A file that was gone in between is a new file and is never marked
(the first version of this check marked one, and `A_removed_name_is_revived_with_its_history`
caught it). The mark is forgotten once the bytes change. The simulation passes the same
mark, so its invariant is unchanged and seed 47605 passes.
`CheckoutTests.Explicit_a_save_past_read_only_is_kept_and_never_shared` covers every changed
route both ways (with the mark: never shared; without: still shared where it was); with the
rule removed it fails, and `Test-DeliberateBreaks.ps1` has it as `save-past-read-only`.
A second rare schedule, seed 372421 (`ARMORY_SEED=372421`, found by the stress run that
stopped there, about 1 in 372,000), fails the same way before and after this change: "a shared
version under a lock taken by Delete, not a check out or an add, at step 47". Not changed here:
it needs its schedule read first, and whether a lock taken to remove a file may carry the next
version is the same kind of product rule.

Not driven end to end: the engine has no crash point between taking a lock and setting the bit,
so the engine half was checked by the full end-to-end suite (every forced-save test) only.

## Seen, not built

- d3d770e7 (0.6.4): one check out waited 10.0 s on the open-files probe (`OpenFileDetector.ProbeLimit`)
  for a file SolidWorks had open. The probe answers "open" (the safe answer) at that deadline.
  A shorter deadline for a one-file window action would answer sooner; it runs only on Windows,
  so it was not changed blind.
- DESKTOP-QH30N35 still runs 0.3.2, which has no updater. The setup must be run there once.

## Not verified

Windows itself: the platform tests, the installers and the real lab timing run on the Windows
runner and the lab computers, not here. Everything else was run on Linux against PostgreSQL 16,
including the database-backed tests that CI skips.

## Sign-in on lab computers (afternoon, December 2)

Students on computers that were already connected had to connect again in the browser (in Edge),
and connecting sometimes never came back to the window. Causes found in the code, during a day the
website's database was slow (the task board loop, fixed 20:40 UTC):

- A sign-in renewal was cut off whenever its caller stopped waiting (a 10 s server call, for
  example). Refresh tokens rotate, so a renewal the server finished whose answer was dropped left
  a used token, which Supabase later refused for good: "signs in again (Expired)" in the log.
  `SessionManager` now never cuts a renewal off (callers only stop waiting), shares one renewal
  among all callers, and asks once more at once when an answer is lost (Supabase's reuse window
  hands back the same new token).
- `ConnectFlow` answered one connection at a time, and a browser's spare connections that send
  nothing cost 10 s each. Each connection is answered on its own now.
- "Open the browser again" called `ConnectAsync`, which returned at once while a connect was
  waiting: it did nothing. It now stops that connect and starts a new one.
- The sign-in opens in Google Chrome when it is installed (`DefaultBrowserLauncher.ChromePath`).

`SignInReliabilityTests` (three of five fail on the code before), `ChromeFirstTests`.
