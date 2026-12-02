# Telemetry and Report a problem

When something glitches on a student's computer, the instance is kept as data a developer
(a Claude Code session in this repository) can read directly, with no strain on the app. The
website half is live since idea-app migration 0233 (applied 2026-10-08): notes land at
`/admin/feedback/armory` and incidents at `/admin/feedback/incidents`, read only by a site admin.
The binding spec is idea-app `docs/ARMORY.md`, "The v0.3 server contract", item 4.

| Piece | Where |
|---|---|
| Flight recorder, glitch rules, throttle, incident files, last flight | `src/Armory.Telemetry` (no network, no UI) |
| What the RPC and storage clients record; the uploader | `src/Armory.Client` (`PostgrestClient`, `BlobClient`, `IncidentUploader`) |
| What the engine records; its snapshot | `src/Armory.Agent.Engine/SyncEngine.Telemetry.cs` and the hooks it names |
| Composition, crash handlers, Report a problem | `src/Armory.Agent` (`AgentTelemetry`, `Program`, `AgentHost`, `Bridge`) |
| The reader | `tools/read-incident/read_incident.py` |

`Armory.Core` is untouched: it stays free of network, disk and UI.

## What is collected

A **flight recorder** keeps the last 4,000 events in memory: a ring allocated once at start,
written in place under one uncontended lock. Recording never touches the disk or the network
and allocates nothing (`FlightRecorderTests` measures it: about 85 ns per event in a Debug
build, 56 ns in Release, and 40 bytes in total for a million events). Nothing leaves the
ring unless an incident is saved.

| Event | Recorded by | Fields |
|---|---|---|
| `passStart` | the engine | pass kind (`loop`, `action`, `whole`) |
| `passPhase` | the engine | phase (`scan`, `server`, `plan`, `move`, `finish`), ms since the last phase |
| `passEnd` | the engine | pass kind, ok, ms, downloaded, uploaded, kept copies, refused |
| `serverAvailability` | the signed-in engine, before each pass end | `online`: whether this pass could reach the server |
| `passYield` | the engine | why a loop pass gave way (`slice`: its slice was up; `action`: a window action waited; `pause`, 0.3.3: Armory was paused), units or paths left, ms, and (0.3.3) `carried`: the units still in flight it carried on to the passes after it (docs/agent/ENGINE.md, "The transfer queue") |
| `openFiles` | the engine (`AskOpenAsync`, 0.3.3) | one open-files question: ms, how many files it asked about, `timedOut` (the platform's budget ran out and the probe alone answered the rest); a question a window action ended for a loop pass is not recorded |
| `power` | the agent (`SystemEvents.PowerModeChanged`, 0.3.3; `NetworkChange`, 0.6.1) and the engine's watch | `suspend` or `resume`: the computer went to sleep or woke; `frozen`: the watch found a gap where no time ran; `networkDown` or `networkUp` (0.6.1): Windows says the network went away or came back |
| `rpc` | `PostgrestClient`, `BlobClient` (`blob-url`) | function name, ms, HTTP status (0 when none), error code (`offline`, `signedOut`, `canceled`, a SQLSTATE or PostgREST code) |
| `transfer` | `BlobClient` | `upload` or `download`, bytes, ms, ok, status, error (`stalled`, 0.3.3: no bytes moved for 30 seconds, and it was tried once more with a fresh URL; a second stall ends as `StorageStalledException`) |
| `windowAction` | `Bridge` | action type, how many files or folders it named, ms from the window's request to its answer (Add files: from when the picker closed), ok |
| `notice` | the engine | a problem or notice once, when it first appears, and again only after a pass went by without it, at most 50 new ones a pass (0.5.3: every pass used to record up to 200, the same 600 files each time, and reports of 600 KB were cut at 200 KB): kind, path, the raw text the log gets. A stale `~$` marker is recorded once while it stays stale (0.3.3) |
| `refusal` | the engine (`SetRefusal`, 0.3.3) | a file's refusal started or changed: path, `refusal` (`nameTaken`, `tooLarge`, `gate`, `refused`) and, for a taken name, `namesake` (the path of the file that holds it); or ended (`refusal: "ended"`). Never again while it stands, so a pass that only re-finds the same refusals records none |
| `fileFailed` | the engine | path, exception type, message, stack |
| `fileRecovered` | the engine | path of a file that failed before and went through |
| `exception` | the engine (loop, engine thread), the bridge, the crash handlers | type, where, message, stack, fatal |
| `readOnlyBroken` | the engine (`ApplyReadOnly`) | a file the read-only rule had made read-only, found writable again (and made read-only) |
| `repairedCheckout` | the engine (`AdoptMyLocks`, cfb37e2) | a lock this computer holds that had no record here, now shown as checked out by you |
| `note` `checkInWaits` | the engine (`ReadBeforeReleaseAsync`, 0.3.3) | a check in, an undo or an add's automatic check in that starts to wait, once: detail "<path>: open" (open in SolidWorks; checked in once closed) or "<path>: unreadable" (the file could not be read; checked in once it can be) |
| `note` `thumbnailStuck` | the window's thumbnails (`ShellThumbnails`, 0.3.3) | a Windows thumbnail handler that gave no answer on one file for 20 seconds: detail is the file's name. Its thread is left behind and a new one makes the next pictures (after 3, none until Armory starts again); agent.log gets the same line (docs/agent/BRIDGE.md, "Thumbnails") |

**Never collected:** file contents, tokens (access, refresh, the anon key), signed storage
URLs, request or response bodies, passwords, and other people's email addresses (every
address but the signed-in person's own reads `[address]`, v0.3: a site admin reads these). File names and vault paths are kept: they are what makes an
incident readable. Every string an incident or the last flight keeps passes the agent's
`Redactor` (JWTs, Bearer values, token parameters, long random runs) and loses this computer's
own tokens and anon key by exact match. `AgentTelemetryTests` signs in with known tokens,
scatters them through events, log lines, the snapshot and a person's words, and finds none in
the files. (The Redactor also masks any unbroken run of 32 or more letters, digits, `-` and
`_`, so a very long file name without a dot or space can read `[redacted]`.)

## Triggers

`GlitchRules` and the stateful `GlitchDetector` have regression coverage in `GlitchRuleTests`.

| Kind | When |
|---|---|
| `crash` | an exception nothing handled: the process (`AppDomain.UnhandledException`, saved on the spot before the process ends), the window's thread, the engine's loop or thread; and, at the next start, a run that ended without writing "stopped" in agent.log (e02d811), built from the last flight it left, unless that run had begun to quit (below) |
| `slowAction` | a window action whose answer took more than 10 seconds |
| `slowPass` | a pass that took more than 60 seconds, unless the computer slept or woke during it (a `power` event since its `passStart`: IDEA-06's 52 minute "pass" was the computer asleep). A pass that moved files is judged by its work (0.4.2, `GlitchRules.SlowPassLimitMs`): 60 seconds plus 250 ms for each file it downloaded, uploaded or kept, and never less than 3 minutes, so 3,000 files in 5 minutes is not slow and 2 files in 5 minutes is |
| `repeatedFailure` | the same file failing 3 times with no success of it between (the count starts again after each incident) |
| `repairedCheckout` | any `repairedCheckout` event |
| `readOnlyBroken` | any `readOnlyBroken` event |
| `userReport` | Report a problem (below) |
| `retireFailed` | 0.5.8: the cleanup of other Armory installs (docs/agent/INSTALL-OWNERSHIP.md, "0.5.8") did not finish: the script exited 1 or 2, was still running after 90 seconds, or could not run (powershell.exe missing or blocked). Armory opened anyway. Summary: "Armory opened, but the cleanup of other Armory installs did not finish: <outcome>". Saved by the running copy, or by a launch that then handed off to another install's copy |
| `startupBlocked` | 0.5.8: a launch found Armory already running for this account and could not reach it (no answer to its Show, or an elevated copy holds the guard), and showed a message box instead of leaving without a word. Saved by that launch with no address and no flight; the next Armory that runs sends it |
| `serverOutage` | Since 0.6.1 (`GlitchDetector`): the server stayed unreachable (since 0.6.2, by failures the server itself caused or a timeout after a connection was attempted: a timeout, a refused or reset connection, a failed secure connection, a 5xx or a cut-off answer; never a name lookup or a missing route, see `computerNetwork`) for 3 minutes (`OutageConfirmAfter`) while the computer was awake and on a network, at most once until a pass reaches the server again. The 3 minutes are measured from the later of the first failure and the last `power` event (a wake, the watch's `frozen`, the network back); a failure while asleep (after `suspend`) or with no network (`networkDown`) never counts, and a gap of more than 10 minutes between two failures (a wake nobody heard) starts the measure again. So the first failure is never one, and the few seconds of "No such host is known" after each wake never are (0.6.0 sent about 250 of those from lab computers that sleep every 30 minutes). The atomic `server-outage.active` marker is written with the incident and cleared when the server answers again, so a short failure leaves nothing behind. Slow passes and slow window actions while the server does not answer do not create incidents. A distinct outage after recovery earns its own report, including within ten minutes. The engine retries every 5 seconds for 2 minutes after a wake without growing its offline wait (docs/agent/ENGINE.md, "Schedule") |
| `computerNetwork` | Since 0.6.2 (`GlitchDetector`): a pass failed only because this computer could not look up the server's name or had no route to it (`ArmoryOfflineException.ThisComputer`: `HttpRequestError.NameResolutionError`, or a socket `HostNotFound`, `TryAgain`, `NoData`, `NetworkUnreachable`, `HostUnreachable` or `NetworkDown`). The RPC records the error `noNetwork` instead of `offline`, and the pass's `serverAvailability` event carries `reason: thisComputer` when every failed call behind it was `noNetwork`. Such a span never counts toward `serverOutage` (it restarts that measure like a wake does). After 15 minutes of it awake and on a network (`ComputerNetworkAfter`) it is one `computerNetwork` note, once until the server answers again and at most one a day (`IncidentThrottle.WindowOf`). Summary: "This computer could not look up the server or find a route to it for N minutes, so the server was never asked. This is this computer's network, not a server outage." Every 0.6.1 `serverOutage` incident was this kind (docs/agent/v0.6.2-field-report.md) |

A `crash` also comes from an exception before the app runs (0.5.8, `StartupGuard`): "Armory
crashed in startup: ...", saved by the failing launch itself, with crash.log beside it. The site
takes any kind that is one word (idea-app 0233), so the two new kinds need nothing there.

**A sign out is not a crash** (0.4.2). A shared lab computer signs each student out, and an
Armory still running then ends with the session. Two things now tell that apart from a crash: the
line "windows is ending the session (Logoff, asked)" is written the moment Windows asks
(`SystemEvents.SessionEnding`, from Windows' own thread, `AgentHost.SessionEnding`), before the
window's thread runs Quit, so a run cut off right after still reads as quitting at the next start;
and `RunEndCause` reads Winlogon 7002 (a sign out) from the System log, counted only when it names
this Windows account (the event's user id against `WindowsIdentity.GetCurrent().User`), so another
student's sign out later on the same computer explains nothing. Not verified on a lab computer:
no Windows sign out can be made from a test.

**A quit cut short is not a crash** (0.3.3). The crash reports of 0.2.1 to 0.3.1 were
Windows ending the session while a quit waited behind a plan. A run whose log's last lines
show it had begun to quit (`quitting`, or `windows is ending the session`, written when
`SystemEvents.SessionEnded` arrives) is not a crash: the next start logs that the previous run
ended while quitting and files nothing (the site takes only the kinds above). The quit itself
is quick now: `SyncEngine.StopAsync` cancels the pass at once from any thread, the scan and the
open-files question stop on that token, the team's goodbye goes while the engine stops, and at
session end the tray waits up to 4 seconds for the stop, on its own thread, after writing the
last flight.

**An update is not a crash** (0.5.4). An update Velopack applies when Armory opens closes the
older copy still running in the tray before it puts the new one in place (incident 0269c86e,
2026-11-03: 0.5.1 had downloaded 0.5.3, a student opened Armory, and 0.5.3 filed a crash for
0.5.1's end). The new version's install step writes `updates: put in place as Armory <version>`
in agent.log (`Updates.AfterUpdate`, `AgentLog.UpdatedLine`); the next start reads it after the
run's last line, treats every line after it as the installer's, and, unless Windows recorded
Armory crashing, logs `previous run ended with an update, not a crash` and files nothing
(`RunEndCause.Explain`'s `updatedAt`). Not verified on a lab computer: it takes a real release.

**Throttles.** Except `serverOutage`, which is limited by availability transitions above,
at most one incident per kind per 10 minutes on a computer, counted across
restarts from the files on disk; a person's own report is never held back. At most 20
incident files are kept (files the site already has go first, then the oldest). Each file is
under 200 KB compressed: the oldest events go first, then the oldest log lines, then the
stacks of events other than the trigger.

The rules run on the thread that recorded the event (a switch and a comparison); an incident is
built and written on a pool thread, never on the engine's. Its engine snapshot is asked of the
engine thread and waited for half a second (`IncidentReporter.SnapshotPatience`, 0.3.3); past
that the incident takes the window's last view at once, marked `engineBusy` (5 of 15 notes and
9 of 23 slowAction incidents on 0.3.1 and 0.3.2 had no snapshot at all), never nothing.

## The incident file

`%LOCALAPPDATA%\IDEA Armory\incidents\<utc>-<kind>.json.gz`, for example
`20261007T180115000Z-slowPass.json.gz`. Renamed `.sent.json.gz` once the site has it and
`.held.json.gz` if the site refused it for good. Settings has an **Open incidents folder** link,
so a person can hand the files over by hand today.

```jsonc
{
  "schemaVersion": 1,
  "id": "a local uuid",
  "createdAt": "2026-10-07T18:01:15.000Z",
  "kind": "slowPass",
  "summary": "A loop pass took 74.0 s: 12 downloaded, 0 uploaded, 0 kept copies, 0 refused.",   // at most 500 characters
  "appVersion": "0.3.0", "osVersion": "Microsoft Windows 10.0.22631 (X64)", "deviceName": "LAB-PC-07", "email": "alex.kim@students.test",
  "machineId": "3f9c0a7e2b14d865", // 0.3.3: tells apart computers that share a deviceName (below); null off Windows
  "projectId": null,
  "feedback": null,              // { "kind": "bug", "body": "..." } for a userReport; a note adds "tried" and "area" when given
  "feedbackId": null,            // the site's id once the words were sent
  "trigger": { "seq": 4012, "at": "...", "kind": "passEnd", ... },
  "flight": { "capacity": 4000, "recorded": 4012, "trimmed": 0, "events": [ ...oldest first... ] },
  "snapshot": {                  // SyncEngine.DescribeAsync, plus what the host knows
    "connection": "signedIn", "sync": { "state": "syncing", "line": "...", "pendingCount": 3 },
    "files": 412, "filesByStatus": { "synced": 400, "downloading": 12 },
    "checkedOutHere": 2, "checkedOutHerePaths": [ "..." ], "settings": { "vaultRoot": "C:\\IDEA\\Armory", ... },
    "notices": [ { "kind": "nameShared", "title": "...", "count": 148,
                   "items": [ { "path": "...", "detail": "FRC 2026 Off-Season already has WCP-0563.SLDPRT in COTS." }, ...the first 20... ] } ],
    "engine": { "online": true, "paused": false, "inPass": true, "records": 412, "projects": [ ... ], ... },
    "pendingRequests": { "checkOut": 0, "checkIn": 1, "undo": 0, "checkInWhenClosed": 1, "savesWaiting": 0, ... },  // checkInWhenClosed: adds open when added, and (0.3.3) check ins and undos waiting for their file to close or to be read
    "refusals": { "nameTaken": 148, "tooLarge": 0 },   // 0.3.3: files not on the server, by why
    "lastPasses": [ ...the last three passes... ],
    "host": { "runtimeProblem": null, "connectPhase": "idle", "signedIn": true, "transfersRunning": 6 }
  },
  "log": [ "...the last 300 lines of agent.log..." ]   // 0.5.4: led by this start's first thumbnail lines, under "(kept from earlier in this run, for reports:)", when the last 300 no longer hold them (AgentLog.TailWithKept)
}
```

The snapshot is of the view as it is when the incident is built: the engine publishes a fresh
one first (0.3.3). Before, it read the view last published, which during a long pass could be
the one raised at its first file (IDEA-06's slowPass incidents froze "Uploading 0 of 142 files,
260.9 MB left" for files that were never going to upload).

**machineId.** Two lab computers imaged alike both report `deviceName` IDEA-06. On Windows the
incident carries the first 16 hex characters of the SHA-256 of Windows' own install id
(`HKLM\SOFTWARE\Microsoft\Cryptography`, `MachineGuid`, under Armory's own prefix), never the
id itself: the same for a computer across accounts and reinstalls of Armory, and different for
two computers with one name. Null where there is no such id (`MachineId`, `MachineIdTests`).
From 0.4.3 the hash also takes the computer's own wired network address (its wireless one when
it has no wired adapter; virtual, tunnel and Bluetooth adapters left out), because a lab image
copied without Sysprep copies `MachineGuid` too; with no such address the id is the one 0.3.3
gave (`MachineId.FromParts`, `VersionAndPinsTests`). Neither the address nor the install id is
ever sent, only the hash. Since 0.5.1 the same hash also goes with every team heartbeat
(`TeamHeartbeat`, idea-app 0310), and the website shows each project a different token made
from it, never the hash itself.

**The last flight.** A stack overflow ends the process with no chance to write anything. So
while passes run, the last 500 events are written to `incidents\last-flight.json.gz` at most
once a minute, on a pool thread; a clean stop deletes it. When agent.log shows the last run
ended without "stopped", the next start saves a `crash` incident from it (trigger
`previousRunEnded`, with the last log line).

## Upload

`IncidentUploader` runs in the background: one incident at a time, oldest first, at most one a
minute, and only while no upload or download is running. A report a person wrote goes first
through `armory_submit_app_feedback`, then its incident through `armory_submit_app_incident`
with `p_feedback` set to the feedback's id. The site measures as sent (`pg_column_size` of the
jsonb, larger than its JSON text for many small objects), so the uploader trims well under its
limits: a report to 640 KiB of JSON (oldest events first) under the 1 MiB limit, and a note's
context to 96 KiB (oldest log lines first, then the snapshot) under the 128 KiB limit.

The site's answers (ARMORY.md item 4), read by SQLSTATE and DETAIL.reason, never by the status:

| Answer | What the uploader does |
|---|---|
| `PT429` `{reason: rate_limited, limit, window_seconds, retry_after_seconds}` (20 notes, 30 incidents an hour per account) | keeps the file and sends nothing more for that RPC until `retry_after_seconds` have passed (remembered in `upload-wait.json` across restarts); Report a problem and Send feedback say "Saved. ... it will be sent in a little while." |
| `22023` `too_large` or `too_long` | shortens (a 24 KiB context, a 128 KiB report, a shorter summary and body) and sends once more; the file remembers it, so only the shortened payload is ever sent again; a second such answer holds the file |
| any other `22023` (`kind`, `empty`, `not_object`, `feedback_not_found`) | a bug in this app: logged here with its reason and field, the file kept as `.held`, never sent again |
| any other SQLSTATE | a refusal for good: logged, `.held` |
| 404 `PGRST202` | the RPC is not on the site: kept, asked again in 6 hours |
| offline, signed out, 502/503/504, a gateway's 429 | tried again on the next round |

The RPCs, exactly as the website request names them:

```
armory_submit_app_feedback(p_kind text, p_body text, p_app_version text, p_device_name text, p_context jsonb) returns uuid
armory_submit_app_incident(p_kind text, p_summary text, p_app_version text, p_device_name text, p_project uuid,
                           p_report jsonb, p_feedback uuid) returns uuid
```

**On a computer several students share** (0.3.3, docs/agent/PROFILES.md) a note or incident is
sent only while the student who wrote it is the one using Armory (`IncidentUploader.WriterInUse`,
the address of the student in use, checked against the address in the file's header); the others
wait in `incidents\` for their writer, and Send feedback says "Saved. It will be sent ..." for
them. A file with no address (written while nobody was signed in) goes with whoever is in use. On
a switch the uploader is rebuilt over the next student's own clients (`AgentTelemetry.UseAccount`),
so a student's words never go out under another student's sign-in.

**Until the site has them** PostgREST answers 404 `PGRST202` (function not found). The file
stays queued, the uploader does not ask for that RPC again for 6 hours (remembered in
`incidents\upload-wait.json`, so restarts do not ask more often), and nobody sees an error.
Offline, signed out or a busy site: tried again on the next round. A refusal for good (400,
413, invalid input): the file is kept as `.held` and never sent again.

## Send feedback (v0.3, the same as the website's since 0.3.3)

"Send feedback" (a key in the window's header, and in Settings) opens a small dialog: Bug, Idea,
Praise or Other (Idea first), the words, "What did you try?" (optional, up to 1,000
characters), the window or view it is about (filled in by the page, up to 120), an optional
picture of the Armory window, Send (or Ctrl+Enter). The window sends `sendFeedback { kind, body,
tried, area, shot }` (docs/agent/BRIDGE.md).

Without a picture the host saves a note (`<utc>-note.json.gz`, `noteOnly: true`: the words,
`feedback: {kind, body, tried, area}` with tried and area only when given, the snapshot and the
log's last lines, no flight events) and sends it at once through `armory_submit_app_feedback`,
with the app's version and the computer's name. Nothing follows a note: no incident. A note
that can't go now waits in the incidents folder like an incident and goes on a later round,
with what was tried and the area. Tried and area are scrubbed like the words: another person's
address is `[address]`, this computer's tokens and keys `[redacted]`.

**A picture is never written to the incidents folder, or anywhere on disk.** A note with a
picture is composed the same way (`IncidentReporter.ComposeNoteAsync`: the very document a saved
note would hold, scrubbed, never saved) and sent at once with its picture; when it can't go, the
window keeps the words and offers to send the note without the picture, which then takes the
saved path above. The picture itself lives only in the window's memory until it is sent or
replaced (docs/agent/CLIENT.md section 7, "The window's Send feedback"). The flight recorder
keeps each upload as a transfer named `screenshot`: its size and how it ended, never its bytes.

## Report a problem

Settings, "Something not working?": **Report a problem** opens a small dialog over Home: Bug,
Idea or Other, the words (up to 8,000 characters; empty words are refused in the page), Send.
The window sends `reportProblem { kind, body }`; the host saves a fresh `userReport` incident
with the words in it, then tries to send the words at once. The answer at the window's foot:

| What happened | The sentence |
|---|---|
| the site took the words | Sent. Thank you for telling us. (Send feedback: Sent. Thank you for the feedback.) |
| the site's RPC is not live | Saved. It will be sent when the website is ready. |
| offline or signed out | Saved. It will be sent when this computer is back online. |
| PT429, this account's limit for the hour | Saved. You've sent a lot today, so it will be sent in a little while. |

The incident follows on the uploader's next round, linked to the words.

## Reading one

```
python3 tools/read-incident/read_incident.py <file or folder or zip> [--events 80] [--log 40] [--slowest 10] [--kind crash] [--json]
```

It reads an incident file (`.json.gz`, `.sent.json.gz`, `.held.json.gz`), the same JSON
uncompressed, the website's per-incident `.json` export (the report plus the row's fields) or
its "Download all as zip", or a whole folder. It prints the header (kind, time, app and OS,
who), the summary, the feedback, the trigger, the last events with seconds relative to the
trigger (the trigger marked `>>`), the slowest calls, transfers, window actions and passes,
every error with its stack and every repair, the snapshot, and the end of agent.log. Python 3
standard library only. `ReadIncidentToolTests` runs it on what the app writes.

## The server half

Live since idea-app 0233 (2026-10-08): `armory_app_feedback` and `armory_app_incidents`, the two
RPCs above with their limits, admin-only reads, the console's "Armory app" and "Armory
incidents" tabs, the per-incident `.json` export (`{format: "idea-armory-incident/1", ...,
report}`, which `read_incident.py` reads) and 90 days of keeping (every submit deletes incidents
older than that). Files that waited on a computer before 0.3 go on the uploader's next round.

## Tests

`Armory.Telemetry.Tests` (the recorder, each rule, the throttle, the files, the last flight,
the reader), `ClientTests` (the uploader against the fake network, every call recorded without
a token), `TelemetryTests` in `Armory.EndToEnd.Tests` (a pass with its phases, a read-only bit
cleared by hand, a repaired check out, a file failing three passes in a row, the snapshot) and
`AgentTelemetryTests` (no token in any file; Report a problem), `MachineIdTests`, `RefusalEventTests` and
`HonestyTests` in `Armory.EndToEnd.Tests` (a refusal in the flight once, with its namesake; a stale
marker once; a snapshot that names the first 20 files of a card and counts refusals by kind). The ones a change must keep
are in `tests/GUARDS.txt`. `tools/agent-ui/check-ui.mjs` sends both new window messages from
their controls and walks the dialog.
