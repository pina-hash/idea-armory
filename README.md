# IDEA Armory
Armory is the IDEA pathway's team file vault for FRC Team 5669 and class projects.
It keeps saved work versioned, locks edits, and reconciles offline changes.
This repository contains the pure .NET sync core, deterministic simulation, and Windows disk adapters.
The [product scope](https://github.com/pina-hash/idea-app/blob/main/docs/ARMORY.md) defines the website, Windows agent, and SolidWorks add-in.

Install the .NET 10 LTS SDK (10.0.401 or a later patch in its feature band), then run:

```powershell
dotnet restore --locked-mode
dotnet build -warnaserror
dotnet test
```

The normal run includes 10,000 deterministic multi-client scenarios and must finish the
simulation within two minutes. For one failing seed or the million-scenario stress run:

```powershell
$env:ARMORY_SEED = '42'
dotnet test --filter Seeded_scenarios
Remove-Item Env:ARMORY_SEED
$env:ARMORY_STRESS = '1'
dotnet test --filter Seeded_scenarios
Remove-Item Env:ARMORY_STRESS
```

On bash, use `ARMORY_SEED=42 dotnet test --filter Seeded_scenarios` or
`ARMORY_STRESS=1 dotnet test --filter Seeded_scenarios`.

Read [the integration contract](docs/core/integration.md) before implementing an adapter.
`Armory.Core` performs no network or real disk operations. `Armory.Platform.Windows`
provides durable journals and snapshots, staged replacement, open-file checks, NTFS
inventory, lock attributes, and Windows paths. Platform tests run against real disk and
child processes on Windows; Linux discovers and skips them cleanly. All projects build
on both CI runners. See the [Windows adapter contracts](docs/platform/audit.md), especially
the [replacement race limitation](docs/platform/safe-replace.md).

Run the local phase 0 probes on Windows with `dotnet run --project tools/Armory.Probe -- probes .`.
Reports go to `docs/spike/`. This inspects registry installation data, attempts a bounded
CAD inspection and a generated/copied-document open/close measurement, and measures
100 replacements of 5 MiB files under Defender's unchanged current settings. It may
connect to SolidWorks, but only closes documents it creates/opens for the probe.

Saved-release detection remains unvalidated; no production reader guesses a year.
Server transactions, real CAD coordination, and school-network measurements remain later
work. Simulation and disk tests provide bounded evidence, not proof against every OS,
hardware, or concurrent-writer failure.

Design and evidence: [audit](docs/core/audit.md), [simulation](docs/core/simulation.md).

## Server and storage lane

`server/sql/` contains the reviewed draft PostgreSQL contract for later numbering in idea-app, with its identity integration notes in `server/IDEA_APP_CONVENTIONS.md`. `Armory.Storage` implements credential-free, content-addressed S3 transfers. Server integration tests require `ARMORY_TEST_POSTGRES` to identify a throwaway cluster; CI supplies a PostgreSQL service and the fixture creates and drops only its own database.

## Publishing a release (Mr. Pina)

A running Armory 0.4.1 or later updates itself from the newest release here. A copy that cannot open cannot reach its updater; use the one-time rescue below. To ship one:

1. Open https://github.com/pina-hash/idea-armory/releases/new
2. Click **Choose a tag**, type the version with a `v` in front, exactly as the newest file in `docs/agent/release-notes/` names it (for this one, `v0.6.3`), and click **Create new tag: v0.6.3 on publish**. Leave **Target** on `main`.
3. In **Release title**, type `IDEA Armory v0.6.3`. Leave the description empty: the workflow writes it.
4. Leave **Set as a pre-release** unchecked and **Set as the latest release** checked.
5. Click **Publish release**.

What happens next: the **Agent release** workflow builds, tests and attaches the files (about 40 minutes). When it is done, the release lists `IDEAArmory-win-Setup.exe`, `IDEAArmory-0.6.3-full.nupkg` and `releases.win.json` beside the older installers. Within four hours a running Armory with working GitHub access downloads it, and each one starts the new version by itself the first time nobody is using Armory for ten minutes (0.6.2 and later), or the next time it opens. If a computer stays on an older version, follow the exact rescue steps in [the 0.6.0 field report](docs/agent/v0.6.0-field-report.md). To see which version a computer runs, open Armory, then Settings: "About this Armory" says the version and the day it was updated (0.4.3 and later), and so does the tray icon's hover text.

**0.5.0 on lab computers.** The first time 0.5.0 opens on a lab computer it folds any folder of one's own (`C:\IDEA\Armory-<name>`) into `C:\IDEA\Armory` before anything syncs, and Home says what it did in one sentence for a week. Nothing to do. A computer that used shared mode keeps everyone's sign-in; PINs stay on only where a mentor turned them on. Do not go back to 0.4.x on a computer that 0.5.0 has run on with two or more people: the older version refuses to run anyone there (it says the computer was set up by a newer Armory), which keeps everyone's waiting work safe, but nobody can use Armory until 0.5.0 is back.

If the tag does not match the version in `src/Armory.Agent/Armory.Agent.csproj`, the workflow stops and says which tag to use; delete that release and publish again with the right tag.

**Once only, for a computer where Armory 0.5.5, 0.5.6 or 0.5.7 never opens** (no window, no message): it never reaches its updater, so run `IDEAArmory-win-Setup.exe` from v0.6.0 on it once, the same way as below. From then on it updates itself, and if Armory still can't open it says why in a message box. To see what stopped it, open `%LOCALAPPDATA%\IDEA Armory\logs\install-retirement.jsonl` in Notepad before installing (0.5.8 moves its lines into `agent.log` the first time it opens).

**Once only, for computers still on 0.3.1, 0.3.2 or 0.3.3** (they have no updater): run `IDEAArmory-win-Setup.exe` from the newest release (v0.6.0) on each one (0.4.0's release has no installers: its build stopped on a failed check, fixed in 0.4.1), signed in as the Windows account that uses Armory (on lab computers, the IDEA account). Copy it to a flash drive for the lab. Windows may say "Windows protected your PC" the first time: click **More info**, then **Run anyway** (the installer is not code-signed; updates never ask). It installs in a few seconds with no administrator password, keeps the Armory folder, the files and the sign-in, removes the old copy, and Armory opens. From then on that computer updates itself.
