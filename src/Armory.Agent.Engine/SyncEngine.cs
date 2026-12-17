using System.Collections.Concurrent;
using System.Collections.Immutable;
using System.Runtime.ExceptionServices;
using System.Text.Json;
using System.Text.Json.Nodes;
using Armory.Agent.Engine.View;
using Armory.Client;
using Armory.Core;

namespace Armory.Agent.Engine;

public sealed record EngineOptions
{
    public required string VaultRoot { get; init; }
    // How often the loop looks for the team's changes (0.5.3, SyncEngine.Schedule.cs): every 10
    // seconds while the window is up and this computer did something in the last IdleAfter, every
    // 30 seconds while the window is up, every 120 seconds while it is hidden or Windows is locked,
    // and backing off from 30 seconds to OfflinePollLongest while the site is unreachable or
    // failing. Any wake (a click, a disk change, a live event, the window shown) looks at once.
    // Until 0.5.2 it was 2 and 10 seconds whatever happened: about 324 requests a minute across
    // the lab, three quarters of the shared website database's load (2026-11-02).
    public TimeSpan ActivePollInterval { get; init; } = TimeSpan.FromSeconds(10);
    public TimeSpan IdlePollInterval { get; init; } = TimeSpan.FromSeconds(30);
    public TimeSpan HiddenPollInterval { get; init; } = TimeSpan.FromSeconds(120);
    public TimeSpan OfflinePollLongest { get; init; } = TimeSpan.FromMinutes(5);
    // With live updates joined for every project the poll is a safety net only.
    public TimeSpan LivePollInterval { get; init; } = TimeSpan.FromSeconds(120);
    // A loop pass reads the project list (armory_my_projects) at most this often, unless the
    // window was just shown or a project answered "not a member".
    public TimeSpan ProjectListEvery { get; init; } = TimeSpan.FromMinutes(5);
    // A project's whole file list is read again when its change feed moved, this computer wrote
    // there, or this long went by (0.5.2: one minute; one FRC list is about 640 KB).
    public TimeSpan FilesSafetyRefresh { get; init; } = TimeSpan.FromMinutes(15);
    // A project whose change feed has not moved for QuietAfter is a quiet one: a loop pass reads
    // its feed at most every QuietProjectEvery (the hidden window's pace) until it moves again.
    // Showing the window, a click, or a live event for it reads it at once.
    public TimeSpan QuietAfter { get; init; } = TimeSpan.FromMinutes(10);
    public TimeSpan QuietProjectEvery { get; init; } = TimeSpan.FromSeconds(120);
    // How many projects' server reads run at once in a refresh (incident f41bef27, 0.6.7: 35
    // projects read one after another took 62.5 s; each project still reads its changes, then
    // its files, then its shared folders, in that order). 1 is the old one-at-a-time reading.
    public int ServerReadsAtOnce { get; init; } = 6;
    // A loop pass starts no new transfer after this long moving files (phase C): the ones in
    // flight go on in the transfer queue (0.3.3), it runs its phase D, and the loop starts the next
    // pass at once, so the team's changes are read again at least this often during a long
    // download or upload. With live updates joined the slice lasts until a live event comes after
    // PassSlice, and at most LivePassSlice: the team's changes arrive as they happen.
    public TimeSpan PassSlice { get; init; } = TimeSpan.FromSeconds(8);
    // A window action's pass goes on from a read of every project made this recently (0.6.7,
    // SyncEngine.Responsive.cs): it reads only what its own files need, never the whole server
    // again a moment after the loop did.
    public TimeSpan ActionReusesReadFor { get; init; } = TimeSpan.FromSeconds(5);
    public TimeSpan LivePassSlice { get; init; } = TimeSpan.FromSeconds(60);
    public TimeSpan IdleAfter { get; init; } = TimeSpan.FromMinutes(2);
    public TimeSpan StaleMarkerAfter { get; init; } = TimeSpan.FromMinutes(10);
    // 0.4.0 (slowPass incidents of 0.3.3: loop passes of 60 seconds to 10 hours that moved
    // nothing): a loop pass that makes no progress for StallLimit is stopped and started again,
    // and the log and the flight say where it stood (SyncEngine.Watch.cs). A gap of more than
    // FrozenAfter between two looks of the watch is the computer asleep or the process paused by
    // Windows, never a stall.
    public TimeSpan StallLimit { get; init; } = TimeSpan.FromMinutes(2);
    public TimeSpan WatchEvery { get; init; } = TimeSpan.FromSeconds(5);
    public TimeSpan FrozenAfter { get; init; } = TimeSpan.FromSeconds(45);
    // 0.6.1: for ResumeGrace after the computer wakes, a pass that could not reach the site is
    // tried again after ResumeRetry and does not grow the offline wait. The lab computers sleep
    // and wake about every 30 minutes, and Windows answers "No such host is known" for a few
    // seconds after each wake while the network comes back.
    public TimeSpan ResumeGrace { get; init; } = TimeSpan.FromMinutes(2);
    public TimeSpan ResumeRetry { get; init; } = TimeSpan.FromSeconds(5);
    // The contract's PUT limit (2 GiB); tests lower it.
    public long MaximumFileBytes { get; init; } = Armory.Client.BlobClient.MaximumPutBytes;
    // How many files a pass moves at once (uploads, downloads and the server calls around them).
    // A judgment call on the measurements in docs/agent/PROOF.md (ThroughputTests, the school
    // network profile): one computer alone keeps getting faster up to 24 at once, and six
    // computers behind one 25 MB/s school link fill it at 6 each.
    public int TransferConcurrency { get; init; } = DefaultTransferConcurrency;
    public const int DefaultTransferConcurrency = 6;
    // The engine thread's stack (0: the platform's default). Tests make it small so that any
    // depth that grows with the number of files shows up as a failure, never on a student's PC.
    internal int EngineStackBytes { get; init; }
}

public sealed class EngineDependencies
{
    public required IVaultFileSystem Files { get; init; }
    public required IJournalStore Journal { get; init; }
    public required ISnapshotStore Snapshots { get; init; }
    public required IEngineStateStore State { get; init; }
    public required SessionManager Sessions { get; init; }
    public required ArmoryApi Api { get; init; }
    public required BlobClient Blobs { get; init; }
    public ISavedReleaseReader? ReleaseReader { get; init; }
    public TimeProvider Clock { get; init; } = TimeProvider.System;
    // Where the raw text of a problem goes (the agent's log). The window only ever shows a
    // plain sentence for it.
    public Action<string>? Log { get; init; }
    // The flight recorder (docs/agent/TELEMETRY.md): passes and their phases, notices, file
    // failures, exceptions, read-only breaks and repaired check outs. Recording is a few dozen
    // nanoseconds and never touches the disk; null records nothing.
    public Armory.Telemetry.FlightRecorder? Recorder { get; init; }
    // Live updates (v0.3): Supabase Realtime on armory_change_feed, one channel per synced
    // project, each filtered by project_id. An event only wakes the loop to read the server
    // again; the poll stays the floor. Null: the poll alone.
    public RealtimeFeed? Live { get; init; }
    // The SolidWorks link (docs/agent/SOLIDWORKS.md, SyncEngine.Open.cs): which documents
    // SolidWorks has open, its saves and their stamps, and the commands back (make writable after
    // a check out, save down). Null: SolidWorks is seen only through its "~$" markers.
    public ISolidWorksLink? SolidWorks { get; init; }
    // Each checked in part's 3D preview, sent beside its version for the website (PreviewSender.cs,
    // idea-app ledger 1003). Null: none are sent.
    public IPreviewMeshSource? Previews { get; init; }
}

public sealed record SyncReport(bool SignedIn, bool Online, int Uploaded, int Downloaded, int SideVersions, int Refused, IReadOnlyList<string> Problems);

// The sync loop (docs/agent/ENGINE.md). Core decides; the engine gathers inputs, executes
// Core's plans in order against the server and the disk, and records durable state. v2 check
// out: Core runs in Explicit mode, a file the server has is read-only unless this computer has
// it checked out, and the student's check out, check in and undo are durable requests the
// pass carries out (SyncEngine.Checkout.cs). All of it runs on one engine thread (EngineThread):
// every public method marshals onto it, and a pass moves files as interleaved async units on it.
public sealed partial class SyncEngine : IAsyncDisposable
{
    private readonly EngineOptions options;
    private readonly EngineDependencies deps;
    private readonly IVaultFileSystem fs;
    private readonly OfflineJournal journal;
    private readonly SaveRecorder recorder;
    private readonly EngineThread engineThread;
    private readonly ActivityTracker activity;
    private readonly PreviewSender? previewSender;
    private readonly SemaphoreSlim passGate = new(1, 1);
    private readonly SemaphoreSlim wake = new(0, int.MaxValue);
    private readonly CancellationTokenSource stopping = new();
    private EngineState state = null!;
    private Task? loop;
    private volatile bool paused;
    private DateTimeOffset lastActivity = DateTimeOffset.MinValue;
    private DateTimeOffset? lastOnline;
    private bool? online;
    private bool syncing;
    private string connectPhase = "idle";
    private string? connectMessage;
    private SettingsView settings;
    private string effectiveTheme = "idea";
    private AgentView view = null!;

    // Pass-scoped data.
    private readonly Dictionary<string, LocalFile> local = new(StringComparer.OrdinalIgnoreCase);
    private readonly HashSet<string> markerDocuments = new(StringComparer.OrdinalIgnoreCase);
    private readonly HashSet<string> localFolders = new(StringComparer.OrdinalIgnoreCase);
    private readonly Dictionary<Guid, IReadOnlyList<RemoteFile>> remoteProjects = [];
    private readonly Dictionary<string, (RemoteFile File, ProjectState Project)> remoteByPath = new(StringComparer.OrdinalIgnoreCase);
    private readonly Dictionary<Guid, (RemoteFile File, ProjectState Project, VaultPath Path)> remoteById = [];
    private readonly List<string> problems = [];
    private readonly List<Note> notes = [];
    private int uploaded, downloaded, sideVersions, refused;
    private bool wrote;

    // Test seams. CrashPoint throws to simulate a process crash between named steps.
    internal Action<string>? CrashPoint { get; set; }
    // What the activity panel would show now (tests read it from a crash point).
    internal ActivityView ActivityNow => activity.Snapshot();

    // A named step inside a file's unit. After a crash in another unit (the pass is failing, or
    // its token is canceled), no unit passes another step: none of them saves, sends or writes
    // anything more. A crash here stops all saving at once, before any other unit runs again.
    private void Checkpoint(string point, CancellationToken ct)
    {
        Proceed(ct);
        try { CrashPoint?.Invoke(point); }
        catch (Exception error) when (StopSaving(error)) { throw; }
    }

    // A named step outside the units (phases A and D, a window action): the same, without the token.
    private void CrashAt(string point)
    {
        try { CrashPoint?.Invoke(point); }
        catch (Exception error) when (StopSaving(error)) { throw; }
    }

    public SyncEngine(EngineOptions options, EngineDependencies dependencies)
    {
        this.options = options;
        deps = dependencies;
        fs = dependencies.Files;
        journal = new OfflineJournal(dependencies.Journal);
        recorder = new SaveRecorder(dependencies.Snapshots, journal);
        settings = new SettingsView(options.VaultRoot, true, "system");
        activity = new ActivityTracker(dependencies.Clock);
        flight = dependencies.Recorder;
        if (dependencies.Previews is { } previews)
            previewSender = new PreviewSender(previews,
                (project, hash, blob, ct) => dependencies.Blobs.UploadAsync(project, hash, blob.LongLength, () => new MemoryStream(blob, writable: false), ct),
                (version, hash, bytes, ct) => dependencies.Api.AttachPreviewAsync(version, hash, bytes, ct),
                dependencies.Clock, dependencies.Log);
        engineThread = new EngineThread(error =>
        {
            flight?.Exception("engine thread", error, fatal: true);
            dependencies.Log?.Invoke("engine: " + error);
        }, stackBytes: options.EngineStackBytes);
        // Even the state document is read on the engine thread.
        engineThread.Send(_ =>
        {
            state = EngineState.Load(dependencies.State);
            view = BuildView();
            lastViewBuilt = dependencies.Clock.GetTimestamp();
        }, null);
        // The SolidWorks link's records are handled from the start, loop or no loop.
        StartLinkPump();
    }

    public AgentView View => Volatile.Read(ref view);
    // Raised on the engine thread with each new view.
    public event Action<AgentView>? ViewChanged;
    // Raised at most four times a second while files move (and once when they stop), from a
    // timer thread, with what is moving right now. The window patches its activity panel and
    // status line from it without a whole view.
    public event Action<ActivityView>? ActivityChanged;
    public bool IsPaused => paused;
    // The window shows a pause or a resume at once, mid-pass too (0.3.3), and a pass moving files
    // starts no more of them.
    public void Pause() => engineThread.Enqueue(() => { paused = true; QueueChanged(); RequestPublish(now: true); });
    public void Resume() => engineThread.Enqueue(() => { paused = false; RequestPublish(now: true); wake.Release(); });
    public void Wake() => engineThread.Enqueue(() => wake.Release());

    // The computer woke from sleep (the host's power event, or the watch finding a gap where no
    // time ran): look at once, and retry quietly while the network comes back (ResumeGrace).
    public void Resumed(bool look = true) => engineThread.Enqueue(() =>
    {
        resumedAt = deps.Clock.GetTimestamp();
        if (look) wake.Release();
    });

    public void Start() => engineThread.Enqueue(() =>
    {
        if (loop is not null) return;
        loop = LoopAsync(stopping.Token);
        StartWatch();
        // Live updates (v0.3) run beside the loop, off the engine thread: an event only wakes it.
        if (deps.Live is { } live)
        {
            live.Changed += OnLiveChange;
            liveRun = Task.Run(() => live.RunAsync(stopping.Token));
        }
    });

    // Stops the loop (and live updates) and waits for it. A window action or a test's pass may
    // still run afterwards; StopForGoodAsync (SyncEngine.Stopping.cs) is the stop after which
    // nothing of this engine runs or writes again. The token is canceled at once, from any thread
    // (CancellationTokenSource is thread safe): a pass stops at its next step (a scan between
    // files, the open-files question between batches, planning between paths) even while the
    // engine thread is busy (0.3.3: Windows ended the session and killed Armory while its quit
    // waited behind a plan).
    public Task StopAsync()
    {
        try { stopping.Cancel(); }
        catch (ObjectDisposedException) { return Task.CompletedTask; }
        catch (AggregateException error) { deps.Log?.Invoke("engine: stopping: " + error.InnerException?.Message); }
        return engineThread.InvokeAsync(StopLoopAsync);
    }

    private async Task<bool> StopLoopAsync()
    {
        StopWatch();
        await stopping.CancelAsync();
        if (loop is not null) { try { await loop; } catch (OperationCanceledException) { } }
        // The units the loop carried stop at their next step (their token is the engine's).
        await StopQueueAsync();
        if (TakeQueueFatal() is { } fatal) flight?.Exception("engine loop", fatal.SourceException, fatal: true);
        if (deps.Live is { } live) live.Changed -= OnLiveChange;
        if (liveRun is not null) { try { await liveRun; } catch (OperationCanceledException) { } }
        if (linkPump is not null) { try { await linkPump; } catch (OperationCanceledException) { } }
        return true;
    }

    private Task? liveRun;
    // A project's change feed has a new row (Realtime): a reason to read the server again now,
    // never a change of local state by itself. A pass moving files ends its slice for it.
    private void OnLiveChange(Guid project) => engineThread.Enqueue(() =>
    {
        liveEvents++;
        FeedDue(project);
        QueueChanged();
        wake.Release();
    });
    private long liveEvents;

    // Stops for good (every save so far on disk, nothing more after it), then lets go.
    public async ValueTask DisposeAsync()
    {
        await StopForGoodAsync();
        stopping.Dispose();
        halting.Dispose();
    }

    public void SetConnectState(string phase, string? message) => engineThread.Enqueue(() =>
    {
        connectPhase = phase;
        connectMessage = message;
        RequestPublish();
        if (phase == "idle" && deps.Sessions.IsSignedIn) wake.Release();
    });

    public void ApplySettings(SettingsView newSettings, string newEffectiveTheme) => engineThread.Enqueue(() =>
    {
        settings = newSettings;
        effectiveTheme = newEffectiveTheme;
        RequestPublish();
    });

    // The loop (docs/agent/ENGINE.md, "The loop"): a pass, then a short wait (ActivePollInterval
    // or IdlePollInterval) that any wake ends early. A pass cut short (PassSlice, or an action
    // waiting) leaves files for the next one, which starts at once; the last unit it carried
    // ending wakes it too (SyncEngine.Queue.cs).
    private async Task<bool> LoopAsync(CancellationToken ct)
    {
        while (!ct.IsCancellationRequested)
        {
            TimeSpan? delay;
            try { delay = await LoopTurnAsync(ct); }
            catch (OperationCanceledException) when (ct.IsCancellationRequested) { return true; }
            if (delay is { } wait)
            {
                try { await wake.WaitAsync(wait, ct); }
                catch (OperationCanceledException) { return true; }
            }
            while (wake.CurrentCount > 0) await wake.WaitAsync(0, ct);
        }
        return true;
    }

    // One turn of the loop: its pass (unless paused), then how long it waits before the next one
    // (SyncEngine.Schedule.cs), or null to start the next at once (a pass cut short).
    private async Task<TimeSpan?> LoopTurnAsync(CancellationToken ct)
    {
        if (!paused)
        {
            try { await LoopPassAsync(ct); }
            catch (OperationCanceledException) when (ct.IsCancellationRequested) { throw; }
            catch (Exception error)
            {
                // Nothing in the pass handled it: a crash incident, though the loop goes on.
                flight?.Exception("engine loop", error, fatal: true);
                lastLoopError = "Sync stopped for a moment: " + error.GetType().Name;
                RequestPublish();
            }
            LoopPassEnded();
        }
        if (cutShort && !paused)
        {
            cutShort = false;
            return null;
        }
        if (paused)
        {
            // Paused with files left: nothing more moves until the student resumes. Once the
            // files in flight have ended (the last one wakes the loop), the running lines say
            // how far it got.
            cutShort = false;
            if (CarriedCount == 0)
            {
                if (continuing) EndRun(paused: true);
                activity.Reset();
            }
        }
        return NextPollNow();
    }

    // Tests and the load harness: one turn of the loop as the loop takes it, on the engine thread,
    // without its wait. Returns the wait the loop would take (null: none).
    internal Task<TimeSpan?> LoopTurnForTestAsync(CancellationToken ct = default) => engineThread.InvokeAsync(() => LoopTurnAsync(ct));
    // Tests: this computer did something of its own just now (a save, a send).
    internal void OwnWorkForTest() => engineThread.Enqueue(() => lastActivity = deps.Clock.GetUtcNow());

    // The loop's own pass: it gives way to a window action (phase C starts no new file while one
    // waits) and stops starting files after PassSlice.
    private async Task LoopPassAsync(CancellationToken ct)
    {
        await passGate.WaitAsync(ct);
        using var questions = CancellationTokenSource.CreateLinkedTokenSource(ct);
        // The watch ends a pass that stopped making progress (SyncEngine.Watch.cs).
        using var stall = CancellationTokenSource.CreateLinkedTokenSource(ct);
        try
        {
            loopPass = true;
            loopQuestions = questions;
            stalledPass = stall;
            await PassLockedAsync(stall.Token);
        }
        catch (OperationCanceledException) when (stall.IsCancellationRequested && !ct.IsCancellationRequested)
        {
            // Stopped by the watch: the next pass starts from the beginning, at once.
            cutShort = true;
        }
        finally
        {
            stalledPass = null;
            loopPass = false;
            loopQuestions = null;
            passGate.Release();
        }
    }

    // The loop pass's open-files questions, which a window action waiting for the gate ends at
    // once (0.3.3): the pass gives way instead of waiting out the platform's budget.
    private CancellationTokenSource? loopQuestions;

    // A whole pass, every file in it, as a test or a caller that wants everything done asks for it.
    public Task<SyncReport> SyncOnceAsync(CancellationToken cancellationToken = default) => engineThread.InvokeAsync(async () =>
    {
        await WaitGateAsync(cancellationToken);
        try { return await PassLockedAsync(cancellationToken); }
        finally { passGate.Release(); }
    });

    // Window actions waiting for the pass gate. While one waits, the loop's pass starts no new
    // file (the files in flight finish, phase D runs) and hands the gate over.
    private int actionsWaiting;
    // The loop's pass holds the gate now.
    private bool loopPass;
    // The loop's last pass left files for the next one (PassSlice, or an action waiting).
    private bool cutShort;
    // The files an action's pass moves in phase C (null: every file). Phases A, B and D are whole.
    private PassScope? passScope;

    // A window action takes the pass gate: counted while it waits, so a loop pass gives way (its
    // phase C stops starting files at once, and carries those in flight).
    private async Task EnterActionAsync(CancellationToken ct)
    {
        actionsWaiting++;
        QueueChanged();
        if (loopPass && loopQuestions is { IsCancellationRequested: false } questions)
        {
            try { questions.Cancel(); }
            catch (AggregateException error) { deps.Log?.Invoke("engine: giving way: " + error.InnerException?.Message); }
        }
        try { await WaitGateAsync(ct); }
        finally { actionsWaiting--; }
    }

    // The action is done: the gate goes back, and the loop is woken so the files left for it
    // move again at once.
    private void LeaveAction()
    {
        passGate.Release();
        wake.Release();
    }

    // What an action's pass moves in phase C: units holding one of these files (by record, by
    // server id, or at or under one of these paths). Everything else waits for the loop.
    private sealed class PassScope
    {
        internal readonly HashSet<FileState> States = new(ReferenceEqualityComparer.Instance);
        internal readonly HashSet<Guid> Files = [];
        internal readonly List<string> Paths = [];

        internal static PassScope Of(IEnumerable<FileState> states)
        {
            var scope = new PassScope();
            foreach (var st in states)
            {
                scope.States.Add(st);
                if (st.FileId is { } id) scope.Files.Add(id);
            }
            return scope;
        }

        // Another action's files too: one action pass for every click waiting (JoinActionPassAsync).
        internal void Add(PassScope other)
        {
            States.UnionWith(other.States);
            Files.UnionWith(other.Files);
            Paths.AddRange(other.Paths);
        }

        internal static PassScope Under(params string[] paths)
        {
            var scope = new PassScope();
            scope.Paths.AddRange(paths);
            return scope;
        }

        internal static PassScope FilesOf(IEnumerable<Guid> ids)
        {
            var scope = new PassScope();
            scope.Files.UnionWith(ids);
            return scope;
        }

        internal static PassScope File(Guid id)
        {
            var scope = new PassScope();
            scope.Files.Add(id);
            return scope;
        }

        internal bool Covers(List<Planned> unit)
        {
            foreach (var planned in unit)
            {
                if (States.Contains(planned.State)) return true;
                if (planned.State.FileId is { } id && Files.Contains(id)) return true;
                if (planned.Remote is { } remote && Files.Contains(remote.Id)) return true;
                foreach (var path in Paths) if (Inside(planned.Key, path)) return true;
            }
            return false;
        }
    }

    // One pass, by whoever holds the pass gate (the loop, a test, or an action from the window).
    // Every write it started is on disk before it returns; after a failure (a crash, in tests)
    // nothing more is saved: what was not on disk yet is lost, as it would be in a real crash.
    // An action passes its scope: only its files move in phase C.
    private async Task<SyncReport> PassLockedAsync(CancellationToken ct, PassScope? scope = null)
    {
        // A stop for good stops every pass at its next step, an action's too (SyncEngine.Stopping.cs).
        using var halt = CancellationTokenSource.CreateLinkedTokenSource(ct, halting.Token);
        ct = halt.Token;
        // A unit the loop carried failed with what is not one file's: thrown here, once every unit
        // has stopped. A whole pass first lets every carried unit end, an action's pass the ones
        // holding its files; the loop's own pass leaves them alone (the fence).
        await SettleQueueFailureAsync();
        if (!loopPass)
        {
            StopFeeding();
            await AwaitCarriedAsync(scope is null ? null : entry => scope.Covers(entry.Unit));
        }
        RebuildFence();
        var failed = true;
        failing = false;
        passScope = scope;
        passNumber++;
        // Open answers older than the pass before are forgotten (the window shows the last ones).
        if (openAnswers.Count > 0) foreach (var key in openAnswers.Where(a => a.Value.Pass < passNumber - 1).Select(a => a.Key).ToArray()) openAnswers.Remove(key);
        passStarted = deps.Clock.GetTimestamp();
        lastHeartbeat = passStarted;
        Progress("looking at this computer");
        passMoving = 0;
        noticesRecorded = 0;
        var kind = scope is not null ? "action" : PassKind();
        flight?.PassStart(kind);
        phaseStarted = flight?.Now() ?? 0;
        try
        {
            syncing = true;
            inPass = true;
            refreshesThisPass = 0;
            StartActivity();
            PublishLocked();
            var report = await PassAsync(ct);
            failed = false;
            return report;
        }
        catch (Exception error) when (StopSaving(error)) { throw; }
        finally
        {
            ScanTakenIn();
            // The run goes on: the loop's pass left files for the next one or carried some, or
            // this action came in the middle of the loop's run. A whole pass, a pass offline and
            // one that failed end it.
            var continues = !failed && online != false &&
                (loopPass ? cutShort || CarriedCount > 0 : scope is not null ? continuing || CarriedCount > 0 : CarriedCount > 0);
            LogPass(failed, scope is not null, continues);
            RecordPass(kind, failed);
            passScope = null;
            inPass = false;
            syncing = false;
            if (scope is null || failed) continuing = continues;
            // A failure anywhere stops every unit, carried ones too, before anything more is saved.
            if (failed || failing) await StopQueueAsync();
            // A long download keeps its counts across its passes ("Downloading 412 of 1,280
            // files"); they go when the run ends.
            if (!continuing && CarriedCount == 0) activity.Reset();
            if (failed || failing) await DrainAsync();
            else await SettleAsync();
            // Every unit has stopped and every save serialized before the failure is on disk:
            // the engine saves again from its next pass (a test builds a new engine instead).
            failing = false;
            PublishLocked();
            StopActivity();
            // A carried unit's failure is thrown here, where its pass would have thrown it.
            TakeQueueFatal()?.Throw();
        }
    }

    // A pass (docs/agent/ENGINE.md, "One pass"). Phase A, in order and one step at a time:
    // identity, scan, folder changes, capture, refresh, writes a crash left in flight, folder
    // operations, the team's moves, imports, Explorer moves, earlier saves, folder removals.
    // Phase B plans every path with Core. Phase C runs each file's plan as one unit, units
    // concurrently (EngineOptions.TransferConcurrency). Phase D reads the server again if
    // anything was written, finishes check ins, undos and check outs, and applies the read-only rule.
    private async Task<SyncReport> PassAsync(CancellationToken ct)
    {
        problems.Clear(); notes.Clear();
        // What carried units noticed since the last pass ended is this pass's.
        problems.AddRange(heldProblems); notes.AddRange(heldNotes);
        heldProblems.Clear(); heldNotes.Clear();
        uploaded = downloaded = sideVersions = refused = 0;
        wrote = false;
        state.Remembered.RemoveAll(n => deps.Clock.GetUtcNow() - n.At > TimeSpan.FromMinutes(30));
        state.Imports.RemoveAll(i => deps.Clock.GetUtcNow() - i.At > ImportShownFor);
        state.Recovered.RemoveAll(r => deps.Clock.GetUtcNow() - r.At > RecoveredShownFor);
        PruneStamps();
        var session = deps.Sessions.Current;
        if (session is null) { deps.Live?.SetProjects([]); return Report(false); }
        // Identity (0.5.0, SyncEngine.People.cs). Someone else used this folder last: it is handed
        // to the person signed in now once this pass has looked at the disk, with what the last
        // person left waiting held for them. The same person: a reconnect registers a new device,
        // and its work and the locks it holds (its check outs) stay this computer's.
        var handing = state.Email is not null && !SameEmail(state.Email, session.Email);
        var (priorMoves, priorFolderOps, priorForce) = (state.Moves.Count, state.FolderOps.Count, state.ForceCheckIns.Count);
        if (!handing)
        {
            if (state.Email is null || state.DeviceId != session.DeviceId)
            {
                if (state.DeviceId is { } former && !state.FormerDevices.Contains(former)) state.FormerDevices.Add(former);
                // A folder bound to nobody (new, or handed over by 0.3.2 to 0.4.x): this person's
                // earlier devices here are theirs again.
                if (state.Email is null && state.People.TryGetValue(session.Email, out var known))
                    foreach (var device in known.Devices) if (device != session.DeviceId && !state.FormerDevices.Contains(device)) state.FormerDevices.Add(device);
                state.Email = session.Email;
                state.DeviceId = session.DeviceId;
                state.RememberPerson(session.Email);
                SaveNow();
            }
        }

        if (!recovered)
        {
            // Re-journal any capture a crash left unjournaled, once per start.
            try { recorder.Recover(); recovered = true; }
            catch (Exception error) when (error is IOException or InvalidDataException)
            {
                Problem(NoticeKinds.CantRead, null, "Armory couldn't read its safe copies of your saves on this computer. Your files are untouched, and Armory tries again when it starts.",
                    "The save journal needs attention: " + error.Message);
            }
        }

        VaultScan scan;
        // A window action right after a loop pass that gave way to it the moment its scan was
        // taken in (0.4.1, slow check ins of 10.8 to 17.8 s on IDEA-06: the click waited for the
        // loop's scan and then read the whole disk again for itself). That scan is a moment old and
        // was taken in completely (saves captured, folder changes followed), so the action goes on
        // from it as the loop pass would have, and reads the disk no second time. What it then
        // changes on disk is still checked by the disk itself: every write, move and recovery
        // refuses a file that changed or is open, and a check in reads the file before it lets go.
        if (TakeFreshScan() is { } fresh)
        {
            scan = fresh;
            flight?.Note("scanReused", $"{scan.Files.Count} files, taken {deps.Clock.GetElapsedTime(freshScanAt).TotalMilliseconds:F0} ms before");
            // The renames the loop pass kept for the next scan are this scan's own.
            carriedRenames.Clear();
            renamesRead = false;
            // This pass's notices of what the scan could not read.
            foreach (var problem in scan.Problems) ScanProblem(problem);
        }
        else
        {
            // Off the engine thread (0.3.3): a click, File detail or Pause never waits for the disk
            // to be read, and a stop ends it between files. What the last scan found stays in place
            // (the window keeps showing it) until this one is done. A unit carried from the pass
            // before writes into the vault only once this scan is taken in (SyncEngine.Queue.cs).
            ScanStarting();
            try
            {
                using (Step(local.Count > 0 ? $"Looking over {Count(local.Count, "file", "files")} on this computer" : "Looking over the files on this computer"))
                    scan = await Task.Run(() => fs.Scan(ct), ct);
                scanFinishedAt = deps.Clock.GetTimestamp();
            }
            catch (IOException error)
            {
                ScanTakenIn();
                Problem(NoticeKinds.CantRead, null, "Armory can't look through your Armory folder right now. It tries again by itself.", error.Message);
                return Report(true);
            }
            // Renames a pass that gave way found but never acted on come with this scan's.
            if (carriedRenames.Count > 0)
            {
                scan = scan with { Renames = [.. carriedRenames.Concat(scan.Renames ?? []).GroupBy(r => r.From.Value, StringComparer.OrdinalIgnoreCase).Select(g => g.Last())] };
                carriedRenames.Clear();
            }
            renamesRead = false;
            local.Clear(); localFolders.Clear(); createdThisPass.Clear();
            scanned = true;
            foreach (var file in scan.Files) local[file.Path.Value] = file;
            folderScan = scan.Folders is not null;
            if (scan.Folders is { } folders) localFolders.UnionWith(folders);
            ScanTakenIn();
            await ReadMarkersAsync(scan, ct);
            scanHeld = scan.Held is { Count: > 0 } held ? held.ToHashSet(StringComparer.OrdinalIgnoreCase) : [];
            foreach (var problem in scan.Problems) ScanProblem(problem);
            // Folder changes on this disk come before anything is captured: a renamed folder's
            // files keep their records (never captured again as new files at the new path), and a
            // project folder renamed or removed in Explorer is put back before anything could take
            // its files for removed ones (SyncEngine.Folders.cs).
            DetectFolderChanges(scan);
        }
        // After the scan, so held work goes back only as the bytes it was held as (SyncEngine.People.cs).
        if (handing) HandOver(session, scan, priorMoves, priorFolderOps, priorForce);
        else if (state.Held.ContainsKey(session.Email)) ReturnHeld(session.Email);
        // Bytes nobody may send go to the recovery folder, and each file's own version comes back.
        SetAsideNow();

        // Saves are captured before any network step, so nothing on the server side can stop
        // this computer from keeping every save.
        AttachEntries();
        Capture(session, notify: false);
        CrashAt("after-capture");
        Phase("scan");
        // A loop pass gives way to a window action before it reads the server (0.3.3), and the
        // action goes on from this scan (TakeFreshScan, 0.4.1).
        if (GiveWay())
        {
            freshScan = scan;
            freshScanAt = scanFinishedAt;
            return GaveWay(0, scan);
        }

        using (Step("Asking Armory what changed")) online = await RefreshAsync(ct, mayGiveWay: true);
        // The server is read: the downloads the last slice left are this pass's to plan again
        // (the queue started them itself until now: SyncEngine.Queue.cs, Feed).
        StopFeeding();
        if (refreshCut) return GaveWay(0, scan);
        // What was deleted forever leaves this computer (v0.3), before anything is planned.
        DropPurged();
        // The SolidWorks link learns which folders save down, and to what year.
        if (online == true) SendPins();
        if (online == true)
        {
            lastOnline = deps.Clock.GetUtcNow();
            KeepCheckedOut();
            AdoptMyLocks();
            // A write a crash left in flight is sent again; the projects it wrote to are read again.
            var resumed = await ResumeInflightAsync(ct);
            // A force check in a stop interrupted: finished only while nothing changed since.
            if (online == true && state.ForceCheckIns.Count > 0 && await ResumeForceCheckInsAsync(ct)) resumed = true;
            if (resumed && online == true) online = await RefreshStaleAsync(ct);
            // A folder renamed or removed here: one server call each, after any file write a
            // crash left in flight (which lands in the folder as it was). Only the projects a
            // folder call changed are read again.
            if (online == true) await SendFolderOpsAsync(ct);
            if (online == true) online = await RefreshStaleAsync(ct);
        }
        if (online == true)
        {
            // The team's folder renames move here in one step each; anything else moves file by
            // file. Moves on this disk change nothing on the server: nothing is read again.
            ApplyRemoteFolderMoves();
            EnsureSharedFolders();
            ApplyRemoteMoves();
            AdoptIdenticalBases();
            Capture(session, notify: true); // projects learned this pass
        }
        DetectImports();
        var entries = AttachEntries();
        if (online == true)
        {
            DetectLocalMoves(scan);
            renamesRead = true;
            await ExecutePendingMovesAsync(ct);
            await ArchiveSupersededAsync(entries, ct);
            // An add whose first version never got there, its file gone from here: its empty
            // record is removed for the team.
            if (online == true) await RemoveEmptyAddsAsync(ct);
            // A known folder gone for a second scan: one removal for the team.
            if (online == true) await RemoveMissingFoldersAsync(ct);
            if (online == true) online = await RefreshStaleAsync(ct);
        }

        lastLoopError = null;
        Phase("server");
        if (GiveWay()) return GaveWay(0, scan);
        // Phase B: every path planned with Core, grouped into units; phase C: the units.
        var units = await PlanAllAsync(online == true, ct);
        Phase("plan");
        if (planCut) return GaveWay(planLeft, scan);
        await RunUnitsAsync(units, ct);
        Phase("move");

        if (online == true)
        {
            // Check outs, check ins and undos are decided on the server's state after this
            // pass's own writes (the second and last read of the server in a pass). Read-only
            // then follows the locks as they are after this pass's own lock changes, which this
            // computer knows without reading again (KnowLock).
            if (wrote) online = await RefreshAsync(ct);
            if (online == true)
            {
                wrote = false;
                await FinishRequestsAsync(ct);
            }
        }
        // The team's versions the server never checked, read from the identical copies here (B5);
        // never in a window action's pass, which moves only its own files.
        if (online == true && passScope is null) await AuditReleasesAsync(ct);
        // Known folders with nothing left in them go, on every computer (decision D17).
        if (online == true) TidyFolders();
        // The read-only rule holds offline too, from the last ownership this computer knew.
        await ApplyReadOnlyAsync(ct);
        // Files opened before they were here open now that they are.
        OpenArrived();
        // Files checked out while open, closed since: open again, ready to save (C5).
        ReopenClosed();
        // Every notice of this pass is known now, so dismissed items that are gone are forgotten.
        if (online == true) PruneDismissed();
        // Checked in parts' 3D previews go to the website, best effort (PreviewSender.cs).
        if (online == true && previewSender is { Waiting: > 0 }) await SendPreviewsAsync(ct);
        Phase("finish");
        return Report(true);
    }

    // A loop pass gives way to a window action waiting for the gate (0.3.3, feedback N6): checked
    // after the scan, between projects while the server is read, every PlanYieldEvery paths while
    // planning and after the open-files question. It stops there, moves nothing and finishes
    // nothing (the action's own pass does both), and the loop starts the next pass at once.
    // A click whose open-files question was ended for it (loopQuestions) is given way to even if
    // it stopped waiting meanwhile: the question's answer is gone.
    private bool GiveWay() => loopPass && (actionsWaiting > 0 || loopQuestions is { IsCancellationRequested: true });
    private const int PlanYieldEvery = 100;
    private bool refreshCut, planCut;
    private int planLeft;

    // Renames the platform proved this scan that no step acted on yet (a pass that gave way before
    // it read them): the next scan does not report them again, so they are kept for it.
    private readonly List<LocalMove> carriedRenames = [];
    private bool renamesRead;

    // The scan of a loop pass that gave way right after it was taken in, for the action it gave
    // way to (0.4.1). Any pass takes it away; only a window action's pass, within FreshScanFor of
    // the scan's end, uses it.
    private VaultScan? freshScan;
    private long freshScanAt, scanFinishedAt;
    internal static readonly TimeSpan FreshScanFor = TimeSpan.FromSeconds(3);

    private VaultScan? TakeFreshScan()
    {
        var fresh = freshScan;
        freshScan = null;
        if (fresh is null || loopPass || passScope is null || !scanned) return null;
        return deps.Clock.GetElapsedTime(freshScanAt) <= FreshScanFor ? fresh : null;
    }

    private SyncReport GaveWay(int pathsLeft, VaultScan scan)
    {
        if (!renamesRead && scan.Renames is { Count: > 0 } renames) carriedRenames.AddRange(renames);
        cutShort = true;
        flight?.PassYield("action", pathsLeft, (long)deps.Clock.GetElapsedTime(passStarted).TotalMilliseconds);
        return Report(true);
    }

    // The agent's log says when a pass moved files, how long it took and what it did, and
    // during a long one at most once a minute that it is still going, so a log that ends
    // abruptly says where (the field report of v0.2.0: a first sign-in died with no line at all).
    private long passStarted, lastHeartbeat;
    private int passMoving;
    private static readonly TimeSpan HeartbeatEvery = TimeSpan.FromMinutes(1);

    private void LogPassStart(int moving, int planned)
    {
        passMoving = moving;
        if (moving > 0) deps.Log?.Invoke($"pass: moving {moving:N0} of {planned:N0} files ({PassKind()})");
    }

    private void Heartbeat()
    {
        Progress(null);
        if (deps.Log is null || deps.Clock.GetElapsedTime(lastHeartbeat) < HeartbeatEvery) return;
        lastHeartbeat = deps.Clock.GetTimestamp();
        deps.Log($"pass: still going after {deps.Clock.GetElapsedTime(passStarted).TotalSeconds:F0} s, {downloaded:N0} downloaded, {uploaded:N0} uploaded so far ({PassKind()})");
    }

    // continues: the run of passes goes on after this one (SyncEngine.Lines.cs).
    private void LogPass(bool failed, bool action, bool continues)
    {
        var took = deps.Clock.GetElapsedTime(passStarted);
        // The window's running lines: how far a run got while it goes on, one line when it is
        // over (never one per slice: feedback N2), and going offline (or signed out) with what it
        // did so far.
        LogNameBlocked();
        if (failed) ResetRun();
        else if (online == false)
        {
            if (wasOnline)
                activity.Log((deps.Sessions.Current is null ? "This computer was signed out of Armory. Your work is safe here until you connect it again."
                    : "This computer is offline. Armory keeps trying by itself.") + (RunMoved ? $" {RunWords()} so far." : ""));
            ResetRun();
        }
        else if (continues) ProgressLines();
        else EndRun(paused: false);
        if (online == true && !wasOnline && lastOnline != default) activity.Log("Back online.");
        wasOnline = online != false;
        if (deps.Log is null || (!failed && passMoving == 0 && uploaded + downloaded + sideVersions + refused == 0 && took < TimeSpan.FromSeconds(10))) return;
        var carried = CarriedCount;
        deps.Log($"pass: {(failed ? "failed" : "ended")} after {took.TotalMilliseconds:F0} ms ({(action ? "action" : PassKind())}), {downloaded:N0} downloaded, {uploaded:N0} uploaded, " +
            $"{sideVersions:N0} kept copies, {refused:N0} refused{(cutShort && loopPass ? ", the rest continues at once" : "")}" +
            (carried > 0 ? $", {carried:N0} still moving" : ""));
    }

    private bool wasOnline = true;

    // Files that can't be added until they have names of their own: one running line whenever
    // their number changes, never one per pass (they wait for a person, not for Armory).
    private int nameBlockedLogged;
    private void LogNameBlocked()
    {
        var blocked = state.Files.Values.Where(f => f.RefusalKind == NameTakenKind && !f.Purged && state.Projects.GetValueOrDefault(f.ProjectId) is { Archived: false })
            .GroupBy(f => f.ProjectId).Select(g => (Project: state.Projects[g.Key].Name, Count: g.Count())).ToList();
        var count = blocked.Sum(b => b.Count);
        if (count == nameBlockedLogged) return;
        nameBlockedLogged = count;
        if (count == 0) return;
        var where = blocked.Count == 1 ? blocked[0].Project : "their projects";
        activity.Log(count == 1 ? $"1 file is waiting for you: its name is taken in {where}."
            : $"{count:N0} files are waiting for you: their names are taken in {where}.");
    }

    // Going offline, or being signed out, during a pass: either one stops the pass's server work
    // and keeps what is in flight for the next time; neither is ever a refusal or a file's problem.
    private static bool Stopped(Exception error) => error is ArmoryOfflineException or ArmorySignedOutException;

    private string PassKind() => passScope is not null ? "action" : loopPass ? "loop" : "whole";

    private SyncReport Report(bool signedIn)
    {
        LogNewProblems();
        NoticesSeen();
        return new(signedIn, online == true, uploaded, downloaded, sideVersions, refused, problems.ToArray());
    }

    // The raw text of each problem goes to the log once, when it first appears, and again only
    // after a loop pass went by without it (0.4.2: a window action's pass, which looks at a few
    // files, no longer makes the next loop pass log every problem again). A file another program
    // holds is logged by its own waiting line, never as a sync line too.
    private readonly HashSet<string> loggedProblems = new(StringComparer.Ordinal);
    private readonly HashSet<string> waitProblems = new(StringComparer.Ordinal);
    private void LogNewProblems()
    {
        if (deps.Log is { } log)
            foreach (var problem in problems.Where(p => !loggedProblems.Contains(p) && !waitProblems.Contains(p))) log("sync: " + problem);
        loggedProblems.UnionWith(problems);
        if (passScope is null)
        {
            loggedProblems.IntersectWith(problems);
            // A whole pass that never waited for a file is past its wait, even when no plan ran
            // for it (the program let go and nothing changed): its wait ends here, once.
            foreach (var path in lockWaits.Keys.Where(p => !waitedThisPass.Contains(p)).ToArray()) LockReleased(path);
            waitedThisPass.Clear();
        }
        waitProblems.Clear();
    }

    // ---- Refresh -------------------------------------------------------------------

    // A project's files as last read: when, and under which folder (paths are made from it).
    private sealed record ProjectRead(string Folder, long At);
    private readonly Dictionary<Guid, ProjectRead> projectReads = [];
    // Projects this computer wrote to since their files were last read.
    private readonly HashSet<Guid> projectsWritten = [];
    private int refreshesThisPass;
    private bool refreshing;

    // armory_my_projects (or, for a loop pass, the list read in the last ProjectListEvery), then
    // per project its change feed and, when the feed moved (or this computer wrote there, or
    // FilesSafetyRefresh went by), its files. Every write emits a change, so a
    // quiet feed means the files as last read are still the files; this computer's own lock
    // changes are known without reading (KnowLock).
    // mayGiveWay: the loop pass's first read, which stops between projects when a window action
    // waits (0.3.3); the projects not read keep what was last read, and the action reads them.
    private async Task<bool> RefreshAsync(CancellationToken ct, bool mayGiveWay = false)
    {
        refreshCut = false;
        // A window action's pass a moment after a read of every project goes on from it, and
        // reads only what its own files need (0.6.7, SyncEngine.Responsive.cs).
        var reuse = ReusableRead();
        var reused = 0;
        IReadOnlyList<RemoteProject> projects;
        try { projects = reuse is not null ? listedProjects! : await ProjectListAsync(ct); }
        catch (ArmoryOfflineException) { return false; }
        catch (ArmorySignedOutException) { return false; }
        if (inPass) refreshesThisPass++;
        refreshing = true;
        try
        {
            var names = projects.GroupBy(p => p.Name, StringComparer.OrdinalIgnoreCase).ToDictionary(g => g.Key, g => g.Count(), StringComparer.OrdinalIgnoreCase);
            // Gone from the list (v0.3): deleted forever, or this person removed? Asked below.
            var listed = projects.Select(p => p.Id).ToHashSet();
            // Which projects the person in use is in, kept with them (0.5.0): what they change in
            // any other project here is never theirs to send, nor anyone else's (SyncEngine.People.cs).
            if (state.Email is { } me)
            {
                state.RememberPerson(me);
                var mine = state.People[me];
                if (mine.Projects is null || !mine.Projects.ToHashSet().SetEquals(listed)) { mine.Projects = [.. listed.Order()]; MarkDirty(); }
            }
            var unlisted = state.Projects.Values.Where(p => !listed.Contains(p.Id)).ToList();
            foreach (var ps in unlisted) ps.Usable = false;
            // A "not a project member" answer is asked about through this read: a project still
            // listed is still this person's.
            notMember.Clear();
            foreach (var project in projects)
            {
                if (!state.Projects.TryGetValue(project.Id, out var ps)) state.Projects[project.Id] = ps = new ProjectState { Id = project.Id };
                ps.Name = project.Name;
                ps.PinnedRelease = project.PinnedRelease;
                ps.Enforce = project.ReleaseGate == ProjectReleaseGate.Enforce;
                ps.Role = RoleName(project.Role);
                ps.Archived = project.Archived;
                // Force check in shows exactly when the server says so (v0.3, can_take_back).
                ps.TakeBack = project.CanTakeBack;
                ps.ClassName = project.ClassName;
                ps.ClassId = project.ClassId;
                if (ps.Departed) { ps.Departed = false; purgeAsked.Remove(ps.Id); }
                ps.Usable = VaultPath.TryValidateName(project.Name, out _) && names[project.Name] == 1;
                if (!ps.Usable)
                {
                    Notice(NoticeKinds.CantSend, null, project.Name, $"{project.Name} can't be a folder name on Windows, so its files stay off this computer. A lead must rename the project on ideabosco.com.");
                    continue;
                }
                if (ps.Folder.Length == 0)
                {
                    // New to this computer: its folder is its name, unless another project's folder
                    // still has that name (its rename waits for a file to close).
                    if (state.Projects.Values.Any(p => !ReferenceEquals(p, ps) && (p.Usable || p.PurgedAt is not null) && string.Equals(p.Folder, project.Name, StringComparison.OrdinalIgnoreCase)))
                    {
                        ps.Usable = false;
                        continue;
                    }
                    ps.Folder = project.Name;
                }
                // Archived (decision D8): skipped silently, its folder and files left as they are.
                if (ps.Archived) continue;
                // Renamed on the site (contract C2): the folder moves in place, once nothing in it is open.
                if (!string.Equals(ps.Folder, ps.Name, StringComparison.Ordinal) && ps.PutBackFrom is null && !heldProjects.Contains(ps.Id)) MoveProjectFolder(ps);
                // Removed on this disk: made again, its files downloaded (decision D16).
                if (restoreProjects.Contains(ps.Id)) { RestoreProjectFolder(ps); continue; }
                // Made only when it is not there and not waiting to be put back: never a second
                // folder beside one a student renamed.
                if (ps.PutBackFrom is not null || heldProjects.Contains(ps.Id) || FolderOnDisk(ps.Folder)) continue;
                try { fs.EnsureFolder(ps.Folder); localFolders.Add(ps.Folder); }
                catch (IOException error) { Problem(NoticeKinds.CantRead, ps.Folder, $"Armory couldn't make the folder for {project.Name} on this computer. It tries again by itself.", error.Message); }
            }
            HashSet<Guid> read = [];
            using var ahead = CancellationTokenSource.CreateLinkedTokenSource(ct);
            Dictionary<Guid, Task<ServerRead>> fetched = [];
            try
            {
                foreach (var ps in unlisted) await CheckGoneAsync(ps, ct);
                // Every project this loop will read from the server starts reading now, a few at a
                // time; the loop below still handles them one by one, in order, as before.
                fetched = ReadAhead(reuse, ahead.Token);
                foreach (var ps in state.Projects.Values.Where(p => p.Usable).ToArray())
                {
                    if (mayGiveWay && GiveWay()) { refreshCut = true; break; }
                    // An archived project is not read, unless this computer still has check outs
                    // there to check in (addendum 7); its change cursor stays for when it is restored.
                    if (ps.Archived && !state.Files.Values.Any(f => f.ProjectId == ps.Id && MineToFinish(f))) continue;
                    // As last read a moment ago, and nothing since says it changed.
                    if (reuse is not null && !MustRead(reuse, ps)) { read.Add(ps.Id); reused++; continue; }
                    // A quiet project (0.5.3): a loop pass reads its feed at most every
                    // QuietProjectEvery until it moves again (SyncEngine.Schedule.cs).
                    if (!ps.Archived && QuietForNow(ps)) { read.Add(ps.Id); continue; }
                    var moved = ps.Archived;
                    if (!ps.Archived)
                    {
                        IReadOnlyList<RemoteChange> changes;
                        try { changes = fetched.TryGetValue(ps.Id, out var early) ? (await early).Changes : await deps.Api.ListChangesAsync(ps.Id, ps.Cursor, ct); }
                        catch (ArmoryRpcException error) when (error.IsNotMember)
                        {
                            // P0001 "not a project member" (v0.3): no longer this person's.
                            ListAgain();
                            await CheckGoneAsync(ps, ct);
                            continue;
                        }
                        foreach (var change in changes)
                        {
                            if (change.Kind.StartsWith("folder_", StringComparison.Ordinal)) sharedFolderReads.Remove(ps.Id);
                            // Deleted forever (v0.3): those files and their history are gone.
                            if (FolderPurge.From(change) is { } purge) FolderPurged(ps, purge);
                            if (change.Kind == "lock_broken" && change.Payload["former_device_id"]?.GetValue<string>() is { } former &&
                                Guid.TryParse(former, out var device) && state.IsMine(device))
                                foreach (var st in state.WithFileId(change.EntityId))
                                {
                                    st.BreakNotice = true;
                                    st.BrokenBy = Text(change.Payload, "by");
                                }
                            if (change.Kind == "file_revived") RecordRevival(change.EntityId, change.CreatedAt);
                            // Another computer renamed a folder: moved here in one step (ApplyRemoteFolderMoves).
                            if (change.Kind == "folder_renamed" && Text(change.Payload, "from") is { } from && Text(change.Payload, "to") is { } to &&
                                !(Guid.TryParse(Text(change.Payload, "device_id"), out var by) && state.IsMine(by)))
                                state.RemoteFolderRenames.Add(new RemoteFolderRename(ps.Id, from, to));
                            // A mentor, CAD lead or instructor moved files checked out here (0.4.1, idea-app 0236):
                            // they stay checked out here, and move here once nothing has them open.
                            if (!(Guid.TryParse(Text(change.Payload, "device_id"), out var mover) && state.IsMine(mover)))
                                MovedOverMyCheckOuts(ps, change);
                            ps.Cursor = Math.Max(ps.Cursor, change.Cursor);
                        }
                        // A teammate's change is read now, but it is not this computer's work: it
                        // never puts the loop on the fast look (0.5.3).
                        moved = changes.Count > 0;
                        FeedRead(ps.Id, moved);
                    }
                    if (!moved && FilesStillKnown(ps)) { read.Add(ps.Id); continue; }
                    IReadOnlyList<RemoteFile> files;
                    try
                    {
                        files = fetched.TryGetValue(ps.Id, out var early) && (await early).Files is { } got
                            ? got
                            : await deps.Api.ProjectFilesAsync(ps.Id, ct);
                    }
                    catch (ArmoryRpcException error) when (error.IsNotMember)
                    {
                        // 42501 "not a project member" (v0.3): treated as the P0001 above.
                        ListAgain();
                        await CheckGoneAsync(ps, ct);
                        continue;
                    }
                    read.Add(ps.Id);
                    KnowProject(ps, files);
                    await ReadSharedFoldersAsync(ps, ct, fetched.TryGetValue(ps.Id, out var ready) ? (await ready).Folders : null);
                }
                if (!refreshCut)
                {
                    // Live updates follow the projects read now (never an archived one): each channel
                    // is filtered to its project, and an event only wakes the loop to read again.
                    deps.Live?.SetProjects(read.Where(id => state.Projects.TryGetValue(id, out var p) && p.Usable && !p.Archived));
                    // A project not read now (no longer a member, archived, unusable): nothing of its is known.
                    foreach (var gone in remoteProjects.Keys.Where(id => !read.Contains(id)).ToArray()) ForgetProject(gone);
                    staleProjects.IntersectWith(read);
                }
                RememberHolders();
                MarkDirty();
                if (!refreshCut)
                {
                    if (reuse is null) ReadEverything();
                    else
                    {
                        ReadsReused++;
                        flight?.Note("serverReused", $"{reused} projects as read {deps.Clock.GetElapsedTime(serverReadAt).TotalMilliseconds:F0} ms before");
                    }
                }
                return true;
            }
            catch (Exception error) when (Stopped(error)) { MarkDirty(); return false; }
            finally
            {
                // A read the loop never reached (it gave way, or stopped) is called off and
                // its answer dropped, its failure included.
                ahead.Cancel();
                foreach (var task in fetched.Values)
                    try { await task; } catch (Exception) { }
            }
        }
        finally
        {
            refreshing = false;
            PublishRemote();
            // What was just read shows within half a second, not only after the next file moves.
            viewWanted = true;
            if (inPass) PublishSoon();
        }
    }

    // The project's files as last read are still the files: nothing moved in its change feed,
    // this computer wrote nothing there, its folder is the same, and they were read within FilesSafetyRefresh.
    // One project's server reads, taken before the loop reaches it (incident f41bef27).
    private sealed record ServerRead(IReadOnlyList<RemoteChange> Changes, IReadOnlyList<RemoteFile>? Files, IReadOnlyList<string>? Folders);

    // Starts the reads of every project the refresh loop is about to read, at most
    // ServerReadsAtOnce at a time. A project's reads keep their order (changes, then files,
    // then shared folders), so its files are never older than the changes read with them.
    // The same skips as the loop: archived, as read a moment ago, or quiet for now.
    private Dictionary<Guid, Task<ServerRead>> ReadAhead(ReadReuse? reuse, CancellationToken ct)
    {
        Dictionary<Guid, Task<ServerRead>> reads = [];
        if (options.ServerReadsAtOnce <= 1) return reads;
        var gate = new SemaphoreSlim(options.ServerReadsAtOnce);
        foreach (var ps in state.Projects.Values.Where(p => p.Usable && !p.Archived))
        {
            if (reuse is not null && !MustRead(reuse, ps)) continue;
            if (QuietForNow(ps)) continue;
            var (id, cursor, filesKnown) = (ps.Id, ps.Cursor, FilesStillKnown(ps));
            var foldersDue = !(sharedFolderReads.TryGetValue(id, out var last) && Same(last.Folder, ps.Folder) &&
                               deps.Clock.GetElapsedTime(last.At) < options.FilesSafetyRefresh);
            reads[id] = ReadOneAsync(id, cursor, filesKnown, foldersDue, gate, ct);
        }
        return reads;
    }

    private async Task<ServerRead> ReadOneAsync(Guid id, long cursor, bool filesKnown, bool foldersDue, SemaphoreSlim gate, CancellationToken ct)
    {
        await gate.WaitAsync(ct);
        try
        {
            var changes = await deps.Api.ListChangesAsync(id, cursor, ct);
            if (changes.Count == 0 && filesKnown) return new(changes, null, null);
            var files = await deps.Api.ProjectFilesAsync(id, ct);
            var folders = foldersDue || changes.Any(c => c.Kind.StartsWith("folder_", StringComparison.Ordinal))
                ? await deps.Api.FolderPathsAsync(id, ct)
                : null;
            return new(changes, files, folders);
        }
        finally { gate.Release(); }
    }

    private bool FilesStillKnown(ProjectState ps)
        => remoteProjects.ContainsKey(ps.Id) && !projectsWritten.Contains(ps.Id) && !staleProjects.Contains(ps.Id) &&
           projectReads.TryGetValue(ps.Id, out var last) && string.Equals(last.Folder, ps.Folder, StringComparison.Ordinal) &&
           deps.Clock.GetElapsedTime(last.At) < options.FilesSafetyRefresh;

    // A project's files as just read replace what was known of it.
    private void KnowProject(ProjectState ps, IReadOnlyList<RemoteFile> files)
    {
        ForgetProject(ps.Id, keepFolders: true);
        sharedDeviceNames = null;
        remoteProjects[ps.Id] = files;
        foreach (var file in files) Know(ps, file, publish: false);
        projectReads[ps.Id] = new ProjectRead(ps.Folder, deps.Clock.GetTimestamp());
        projectsWritten.Remove(ps.Id);
        staleProjects.Remove(ps.Id);
    }

    private void ForgetProject(Guid project, bool keepFolders = false)
    {
        if (!keepFolders) { sharedFolders.Remove(project); sharedFolderReads.Remove(project); }
        sharedDeviceNames = null;
        remoteProjects.Remove(project);
        foreach (var (id, known) in remoteById.Where(r => r.Value.Project.Id == project).ToArray())
        {
            remoteById.Remove(id);
            if (remoteByPath.TryGetValue(known.Path.Value, out var byPath) && byPath.File.Id == id) remoteByPath.Remove(known.Path.Value);
        }
        liveNames.Remove(project);
        projectReads.Remove(project);
    }

    // What File detail reads (GetFileDetailAsync): the server's files as last known, published
    // whenever that changes, so a detail never waits for a pass or sees a read half done.
    private ImmutableDictionary<Guid, (RemoteFile File, ProjectState Project, VaultPath Path)> publishedRemote = ImmutableDictionary<Guid, (RemoteFile, ProjectState, VaultPath)>.Empty;
    private void PublishRemote() => publishedRemote = remoteById.ToImmutableDictionary();

    private static string? Text(JsonObject payload, string name) => payload[name] is JsonValue value && value.TryGetValue<string>(out var text) ? text : null;

    // Records one server file under its local path (and, unless a whole project is being read,
    // in what File detail reads).
    private void Know(ProjectState ps, RemoteFile file, bool publish = true)
    {
        var relative = ps.Folder + "/" + (file.Folder.Length == 0 ? "" : file.Folder + "/") + file.Name;
        if (!VaultPath.TryCreate(relative, out var path, out var problem, options.VaultRoot))
        {
            if (!file.Deleted)
                Notice(NoticeKinds.CantSend, file.Id, relative, "Its name can't be used on Windows, so it stays off this computer. A lead must rename it on ideabosco.com." +
                    (problem is null ? "" : " " + problem));
            return;
        }
        if (remoteById.TryGetValue(file.Id, out var old)) remoteByPath.Remove(old.Path.Value);
        if (file.Lock is { IsLive: true } || old.File?.Lock is { IsLive: true }) sharedDeviceNames = null;
        remoteByPath[path.Value] = (file, ps);
        remoteById[file.Id] = (file, ps, path);
        if (publish && !refreshing) publishedRemote = publishedRemote.SetItem(file.Id, (file, ps, path));
    }

    // Every tracked file's check out as the server has it now, kept so the window still says who
    // has it while this computer is offline (even after a restart).
    private void RememberHolders()
    {
        foreach (var st in state.Files.Values)
            if (st.FileId is { } id && remoteById.TryGetValue(id, out var remote)) st.Holder = Known(remote.File.Lock);
    }

    private static KnownLock? Known(RemoteLock? held) => held is { IsLive: true } ? new(held.HolderEmail, held.HolderDeviceId, held.HolderDeviceName, held.AcquiredAt) : null;

    // This computer took or let go of a file's lock: what it knows of the server says so at once,
    // so the read-only rule and the window never act on the lock as it was before, even when the
    // connection drops before the server is read again.
    private void KnowLock(Guid fileId, RemoteLock? held)
    {
        sharedDeviceNames = null;
        foreach (var st in state.WithFileId(fileId)) st.Holder = Known(held);
        if (!remoteById.TryGetValue(fileId, out var known)) return;
        var file = known.File with { Lock = held };
        remoteById[fileId] = (file, known.Project, known.Path);
        if (remoteByPath.TryGetValue(known.Path.Value, out var byPath) && byPath.File.Id == fileId) remoteByPath[known.Path.Value] = (file, known.Project);
        // The project's list keeps the lock as read; the window and every decision read remoteById.
        if (!refreshing) publishedRemote = publishedRemote.SetItem(fileId, (file, known.Project, known.Path));
    }

    private void RecordRevival(Guid fileId, DateTimeOffset at)
    {
        if (!state.Revivals.TryGetValue(fileId, out var times)) state.Revivals[fileId] = times = [];
        if (!times.Contains(at)) times.Add(at);
    }

    private static string RoleName(MemberRole role) => role switch
    {
        MemberRole.CadLead => "cad_lead", MemberRole.Mentor => "mentor", MemberRole.Instructor => "instructor", _ => "student",
    };

    // A local file byte-identical to the server's current version is that version: this is
    // how a computer that already has copies starts, and how a download whose bookkeeping a
    // crash interrupted is recognized, without inventing a conflict. Identical bytes are
    // already preserved, so this decides nothing Core decides.
    private void AdoptIdenticalBases()
    {
        foreach (var (key, remote) in remoteByPath)
        {
            if (remote.File.Deleted || remote.File.Current is not { } current || !local.TryGetValue(key, out var file) || current.Hash != file.Hash) continue;
            if (HeldForOther(key) || HeldIdForOther(remote.File.Id)) continue;
            // A carried unit's file is taken in by a pass that saw it land.
            if (Fenced(key)) continue;
            state.Files.TryGetValue(key, out var st);
            if (st is not null && (st.Inflight is not null || (st.FileId is not null && st.FileId != remote.File.Id) || Fenced(st))) continue;
            if (state.FirstWithFileId(remote.File.Id, except: st) is not null) continue;
            st ??= FileFor(remote.Project, key);
            st.FileId ??= remote.File.Id;
            if (st.BaseId == current.Id.ToString()) continue;
            st.SetBase(new(current.Id.ToString(), current.Hash, current.Author));
            st.LastCaptured ??= current.Hash;
            Complete(st, current.Hash);
            MarkDirty();
        }
    }

    // ---- Capture -------------------------------------------------------------------

    private void Capture(ArmorySession session, bool notify)
    {
        notify |= online == false && state.Projects.Count > 0;
        foreach (var file in local.Values.OrderBy(f => f.Path))
        {
            var key = file.Path.Value;
            // Someone else's work that waits here (0.5.0): never captured as the person in use's.
            if (HeldForOther(key)) continue;
            // SolidWorks is writing it: kept once it says it saved (with the stamp of its bytes).
            if (SavingHeld(key)) continue;
            // A carried unit is writing it (or wrote it after this scan): never a save.
            if (Fenced(key) || state.Files.TryGetValue(key, out var carried) && Fenced(carried)) continue;
            if (HeldForCapture(key))
            {
                // A folder on its way back where it was (a project folder renamed in Explorer, a
                // refused rename waiting for a file to close): a file Armory knows there keeps
                // every save, recorded under the path it goes back to, while it waits; a new file
                // there waits until the folder is back.
                var home = HomeOf(key) ?? key;
                if (state.Files.TryGetValue(home, out var held) && VaultPath.TryCreate(home, out var homePath, out _, options.VaultRoot))
                    CaptureSave(session, held, file, homePath);
                continue;
            }
            var project = ProjectOf(file.Path);
            if (project is null)
            {
                // 0.5.3: a file in a project folder this person can't work in now (another
                // student's project on a shared computer, one they left, one being renamed) is
                // not theirs to move and not "outside": nothing is said about it. On 2026-11-02 a
                // red card told freshmen to move 600 FRC team files into their own folders.
                // Work they saved there is handled by SetAsideNow (SyncEngine.People.cs).
                if (KnownProjectOf(file.Path) is { } theirs)
                {
                    // Only what the person in use changed or added there is news, and it is theirs
                    // to act on: one quiet card, never the team's files.
                    var record = state.Files.GetValueOrDefault(key);
                    if (notify && (record is null || ChangedOnDisk(record, file)))
                        Notice(NoticeKinds.NotYourProject, null, key, NotYourProjectWords(theirs.Name));
                    continue;
                }
                // A project deleted forever: its files are on their way to the recovery folder.
                // 0.4.2: its own card, one for all of them (the field round's 1,498 on IDEA-06).
                if (notify && !InPurgedProject(key)) Notice(NoticeKinds.OutsideProject, null, key, OutsideProjectWords);
                continue;
            }
            var known = state.Files.TryGetValue(key, out var existing);
            // Deleted forever (v0.3): never kept as work to send again.
            if (known && existing!.Purged) continue;
            // Archived (decision D8): only this computer's own check outs there are kept up.
            if (project.Archived && !MineToFinish(existing)) continue;
            // A held file someone renamed in File Explorer is still the held file, never a new one.
            if (!known && FollowHeldRename(file)) continue;
            if (!known) createdThisPass.Add(key);
            CaptureSave(session, known ? existing! : FileFor(project, key), file, file.Path);
        }
    }

    // One save of a file kept here (journal and snapshot) before anything else happens to it,
    // recorded under the record's path; the bytes are read where the file is on disk now.
    private void CaptureSave(ArmorySession session, FileState st, LocalFile file, VaultPath recordPath)
    {
        if (state.Projects.GetValueOrDefault(st.ProjectId) is { Archived: true } && !MineToFinish(st)) return;
        if (file.Hash == st.BaseHash || file.Hash == st.LastCaptured) return;
        var id = NextId("save"); // saved (by its block) before it is used, so it is never reused
        try
        {
            SavedSnapshot snapshot;
            using (var source = fs.OpenRead(file.Path)) snapshot = Record(id, recordPath, session.Email, source);
            // The journal holds the save now; a crash before the next save of this document is
            // found again by AttachEntries.
            st.Entries.Add(id);
            st.LastCaptured = snapshot.Hash;
            lastActivity = deps.Clock.GetUtcNow();
            MarkDirty();
        }
        catch (Exception error) when (error is IOException or UnauthorizedAccessException)
        {
            Problem(NoticeKinds.CantRead, file.Path.Value, "Armory couldn't read it to keep your save. Close any program that might be using it. Armory tries again by itself.", error.Message);
        }
    }

    // Every journaled save belongs to a file state. A capture that a crash left out of the
    // state document is attached here, so its bytes are preserved like any other save.
    private Dictionary<string, JournalEntry> AttachEntries()
    {
        var all = journal.Read().Entries.ToDictionary(e => e.Id, StringComparer.Ordinal);
        var attached = state.Files.Values.SelectMany(f => f.Entries).ToHashSet(StringComparer.Ordinal);
        var changed = false;
        foreach (var entry in all.Values.Where(e => e.Kind == IntentKind.Upload && !state.Completed.Contains(e.Id) && !attached.Contains(e.Id)))
        {
            // A save is only ever attached to its own author's records (0.5.0): someone else's
            // stays theirs, held, and is sent under their sign-in.
            if (!SavedBy(entry, state.Email) || HeldForOther(entry.Path) || HeldEntry(entry.Id)) continue;
            if (!VaultPath.TryCreate(entry.Path, out var path, out _, options.VaultRoot)) continue;
            var project = ProjectOf(path);
            if (project is null) continue;
            var st = FileFor(project, path.Value);
            st.Entries.Add(entry.Id);
            st.LastCaptured = entry.Hash;
            changed = true;
        }
        if (changed) MarkDirty();
        return all;
    }

    // ---- Planning ------------------------------------------------------------------

    // Never a path held for someone else (0.5.0): nothing is planned there, not even a download.
    private string[] AllPaths()
        => local.Keys.Concat(state.Files.Keys).Concat(remoteByPath.Keys).Distinct(StringComparer.OrdinalIgnoreCase)
            .Where(key => !HeldForOther(key)).Order(StringComparer.OrdinalIgnoreCase).ToArray();

    // The paths phase B plans: every path, or for a window action's pass the paths its scope holds
    // and the files sharing a name with them in their project (they are one unit), so a click on
    // one file never plans the whole vault (0.3.3, feedback N6: about 10 seconds a click on a
    // 1,467-file vault). Phases A and D stay whole.
    private string[] PathsToPlan()
    {
        var all = AllPaths();
        if (passScope is not { } scope) return all;
        var units = new HashSet<(string Top, string Name)>();
        foreach (var key in all) if (InScope(scope, key)) units.Add(UnitOf(key));
        return all.Where(key => units.Contains(UnitOf(key))).ToArray();
    }

    // A path the action's scope holds: its record, its server file, or under one of its paths.
    private bool InScope(PassScope scope, string key)
    {
        if (state.Files.TryGetValue(key, out var st) && (scope.States.Contains(st) || (st.FileId is { } id && scope.Files.Contains(id)))) return true;
        if (remoteByPath.TryGetValue(key, out var remote) && scope.Files.Contains(remote.File.Id)) return true;
        foreach (var path in scope.Paths) if (Inside(key, path)) return true;
        return false;
    }

    // The unit a path plans into: its project's folder (the first segment) and its NameKey.
    private static (string Top, string Name) UnitOf(string key)
    {
        var slash = key.IndexOf('/', StringComparison.Ordinal);
        return (slash < 0 ? "" : key[..slash].ToUpperInvariant(), NameKey(key[(key.LastIndexOf('/') + 1)..]));
    }

    // One path's Core plan with everything it was made from (phase B), carried out in phase C.
    private sealed record Planned(string Key, VaultPath Path, SyncInput Input, SyncPlan Plan, FileState State, ProjectState Project, RemoteFile? Remote);

    // One path's Core input before the open-files question (IsOpen false), and whether its plan
    // depends on the answer (Reconciler.OpenMatters, or a closed add's automatic check in).
    private sealed record Prepared(string Key, VaultPath Path, SyncInput Input, FileState State, ProjectState Project, RemoteFile? Remote, bool OpenMatters);

    // Phase B: every path is planned with Core, in path order, and grouped into units: one file
    // each, except that files sharing a name as the server compares names (NameKey) in a project
    // are one unit, in path order, so which of them gets the name never depends on timing.
    // Offline, the plans only journal Core's intents and nothing is left to run. The platform is
    // asked once whether files are open, and only about the files on this disk whose plan depends
    // on it (0.3.3: asking about every file took the 10 second Restart Manager budget every pass).
    // Every PlanYieldEvery paths the engine thread does whatever waits for it, and a loop pass
    // gives way to a window action (planCut).
    private async Task<List<List<Planned>>> PlanAllAsync(bool isOnline, CancellationToken ct)
    {
        movingTo.Clear();
        foreach (var st in state.Files.Values) if (st.LocalMoveTo is { } target) movingTo.Add(target);
        planCut = false;
        List<Prepared> prepared = [];
        var paths = PathsToPlan();
        for (var i = 0; i < paths.Length; i++)
        {
            ct.ThrowIfCancellationRequested();
            if (i > 0 && i % PlanYieldEvery == 0)
            {
                await Task.Yield();
                if (GiveWay())
                {
                    planCut = true;
                    planLeft = paths.Length - i;
                    return [];
                }
            }
            var key = paths[i];
            Prepared? one;
            try { one = await PreparePathAsync(key, isOnline, ct); }
            catch (Exception error) when (error is IOException or UnauthorizedAccessException or InvalidDataException)
            {
                FileProblem(key, error);
                continue;
            }
            if (one is not null) prepared.Add(one);
        }
        // A file not on this disk is not open (a write asks again just before it writes), and
        // one with a live ~$ marker is open without asking.
        IReadOnlySet<string>? open;
        try { open = await AskOpenAsync(prepared.Where(p => p.OpenMatters && local.ContainsKey(p.Key) && !markerDocuments.Contains(p.Key)).Select(p => p.Path), ct, mayGiveWay: true); }
        catch (OperationCanceledException) when (!ct.IsCancellationRequested && GiveWay()) { open = null; }
        if (GiveWay())
        {
            planCut = true;
            planLeft = prepared.Count;
            return [];
        }
        List<List<Planned>> units = [];
        var byName = new Dictionary<(Guid Project, string Name), List<Planned>>();
        foreach (var one in prepared)
        {
            var isOpen = one.OpenMatters ? OpenIn(open, one.Path) : markerDocuments.Contains(one.Key) || LinkHasOpen(one.Key);
            var input = one.Input with { IsOpen = isOpen, Request = RequestOf(one.State, isOpen) };
            var plan = Reconciler.Plan(input);
            if (!isOnline)
            {
                JournalOffline(plan, one.State);
                continue;
            }
            // An add (or the re-add of a removed name) whose name another live file of the project
            // holds is refused here, at the plan, until that file is renamed or removed or this one
            // is: never a unit, never expected as an upload, never counted as moving, and counted as
            // refused only when the refusal is new. IDEA-06's 142 copies were planned, expected as
            // uploads ("Uploading 0 of 142 files") and refused again on every pass.
            if (plan.Actions is [{ Kind: SyncActionKind.Upload or SyncActionKind.AcquireLockThenUpload }, ..] &&
                (one.State.FileId is null || one.Remote is { Deleted: true }) && NameHolderElsewhere(one.Project, one.Path) is { } holder)
            {
                RefuseName(one.State, holder.Folder, holder.Name);
                continue;
            }
            // A file a storage limit refused (WaitUntil) is not asked about again until the limit can
            // have room: its refusal stands, it is not a unit, and no upload is expected for it.
            if (one.State.WaitUntil is { } wait && one.State.Refusal is not null && deps.Clock.GetUtcNow() < wait &&
                plan.Actions.Any(a => a.Kind is SyncActionKind.Upload or SyncActionKind.AcquireLockThenUpload or SyncActionKind.SaveSideVersion))
                continue;
            var planned = new Planned(one.Key, one.Path, input, plan, one.State, one.Project, one.Remote);
            var name = (planned.Project.Id, NameKey(planned.Path.Name));
            if (!byName.TryGetValue(name, out var unit))
            {
                byName[name] = unit = [];
                units.Add(unit);
            }
            unit.Add(planned);
        }
        return units;
    }

    // The key files sharing a name are chained by (one unit). It is at least as coarse as the
    // server's own rule, lower(normalize(name, NFC)) in PostgreSQL, so two names the server holds
    // for one are never sent at once: compatibility forms and accents are folded away (NFKD, marks
    // dropped, which also turns the dotted capital I into I), the capital sharp s becomes the
    // small one, and case is folded both ways. Folding more than the server only puts a few more
    // files in one unit.
    internal static string NameKey(string name)
    {
        var decomposed = name.Normalize(System.Text.NormalizationForm.FormKD);
        var key = new System.Text.StringBuilder(decomposed.Length);
        foreach (var c in decomposed)
        {
            if (System.Globalization.CharUnicodeInfo.GetUnicodeCategory(c) is System.Globalization.UnicodeCategory.NonSpacingMark
                or System.Globalization.UnicodeCategory.SpacingCombiningMark or System.Globalization.UnicodeCategory.EnclosingMark) continue;
            key.Append(c == '\u1E9E' ? '\u00DF' : c);
        }
        return key.ToString().ToLowerInvariant().ToUpperInvariant();
    }

    // Paths a file is being renamed to here (an Explorer rename being sent): not planned on their own.
    private readonly HashSet<string> movingTo = new(StringComparer.OrdinalIgnoreCase);

    private async Task<Prepared?> PreparePathAsync(string key, bool isOnline, CancellationToken ct)
    {
        if (!VaultPath.TryCreate(key, out var path, out _, options.VaultRoot)) return null;
        var project = ProjectOf(path);
        if (project is null || !project.Usable) return null;
        // A folder being renamed or removed here, a project folder gone or waiting to be put
        // back, a known folder gone from the scan: nothing under it is planned file by file.
        if (Held(key)) return null;
        // SolidWorks is saving it: decided once it says it saved, with the stamp of its bytes.
        if (SavingHeld(key)) return null;
        // A carried unit holds it, or a file sharing its name (one unit, never two at once): it
        // is planned again by a pass that saw that unit end.
        if (FencedUnit(key)) return null;
        local.TryGetValue(key, out var localFile);
        state.Files.TryGetValue(key, out var st);
        if (st is not null && Fenced(st)) return null;
        // Deleted forever (v0.3): nothing of it is planned; DropPurged moves its copy aside.
        if (st?.Purged == true) return null;
        // Archived (decision D8): only this computer's own check outs there are finished.
        if (project.Archived && !MineToFinish(st)) return null;
        // A file this computer already tracks is planned against its own server record
        // (found by id, wherever it now lives); a server path whose file another state owns
        // is that file's pending move, not a new file.
        (RemoteFile? File, ProjectState? Project) remote = default;
        if (st?.FileId is { } id) { if (remoteById.TryGetValue(id, out var byId)) remote = (byId.File, byId.Project); }
        else if (remoteByPath.TryGetValue(key, out var byPath))
        {
            if (state.FirstWithFileId(byPath.File.Id, except: st) is not null) return null;
            // A team file held for someone else at another path here (the team renamed it): theirs.
            if (HeldIdForOther(byPath.File.Id)) return null;
            remote = byPath;
        }
        if (st is null && localFile is null && remote.File is null) return null;
        if (st?.LocalMoveTo is not null || movingTo.Contains(key)) return null;
        // A new file at a removed file's path is planned against that removed file: Core's
        // re-add, which the server answers by reviving the name with its history (contract
        // C4, EnsureServerFileAsync). A removed name is never refused; a name a live file holds
        // elsewhere in the project is, once Core has planned the add (below).
        st ??= FileFor(project, key);
        if (remote.File is not null) st.FileId ??= remote.File.Id;
        if (st.Inflight is not null) return null; // finished on the next online pass
        // A file never added because another file holds its name, gone from this disk: the
        // student removed it. Nothing of it can be sent (the name is taken), its saves stay in
        // this computer's safe copies, and nothing is left waiting for it.
        if (localFile is null && st.FileId is null && st.RefusalKind == NameTakenKind)
        {
            foreach (var entry in st.Entries.Concat(st.Drafts)) state.Completed.Add(entry);
            state.Files.Remove(key);
            MarkDirty();
            return null;
        }
        // An add whose first version never reached the server, gone from this disk: Core has
        // nothing to plan for it, and its absence is counted by the step that removes its empty
        // record (RemoveEmptyAddsAsync).
        if (localFile is null && EmptyAdd(st)) return null;

        // One scan's absence is not a deletion: wait for a second scan before planning one.
        if (localFile is null && st.BaseHash is not null)
        {
            if (++st.AbsentScans < 2) return null;
        }
        else st.AbsentScans = 0;

        var remoteRevision = RevisionOf(remote.File);
        var ownership = OwnershipOf(remote.File?.Lock);
        // A lock taken only for a move or a removal is not a check out: Core plans the file as
        // nobody's, so bytes saved without a check out are kept as a kept copy and the shared
        // version is put back, never shared at a check in nobody asked for.
        if (ownership == LockOwnership.ThisDevice && st.TransientLock) ownership = LockOwnership.Free;
        var localHash = localFile?.Hash;
        SolidWorksRelease? saved = null;
        if (Reconciler.IsSolidWorks(path) && localHash is not null && (localHash != st.BaseHash || st.BreakNotice))
            saved = await ReadReleaseAsync(st, path, localHash, ct);
        // The student chose to keep these bytes on this computer only (0.4.0): the one thing that
        // still keeps a newer year here, now that Armory warns rather than refuses.
        if (localHash is not null && Reconciler.IsSolidWorks(path))
        {
            if (KeptHereByChoice(path.Value) && st.KeptHereHash != localHash) st.KeptHereHash = localHash;
            if (st.KeptHereHash == localHash && saved is { } kept && kept.Year > project.PinnedRelease)
            {
                SetRefusal(st, GateKind, KeptWords(project.PinnedRelease));
                return null;
            }
        }
        // Saved past the read-only bit (0.6.5): the file was read-only when the last pass ended and
        // the rule was last applied read-only, yet the scan finds it writable with bytes that are
        // not the shared ones. Only someone clearing the bit makes that (a file made again was gone
        // in between, and Armory's own writes set the rule with the bit), so those bytes are kept,
        // never shared, even under a lock this computer took since.
        if (st.SeenReadOnly && localFile is { ReadOnly: false, Unread: false } && localHash != st.BaseHash && st.AppliedOwnership is { } applied &&
            CheckoutRules.IsReadOnlyOnDisk(applied))
            st.SavedPastReadOnlyHash = localHash;
        else if (st.SavedPastReadOnlyHash is not null && st.SavedPastReadOnlyHash != localHash)
            st.SavedPastReadOnlyHash = null;
        var input = new SyncInput(path, st.Base, localHash, remoteRevision, ownership, false, isOnline, st.BreakNotice,
            saved, new SolidWorksRelease(project.PinnedRelease), st.Preserved, GateModeFor(project, localHash),
            CheckoutMode.Explicit, RequestOf(st, open: false), SavedPastReadOnly: localHash is not null && st.SavedPastReadOnlyHash == localHash);
        var matters = isOnline && (Reconciler.OpenMatters(input) || RequestOf(st, open: true) != input.Request);
        return new Prepared(key, path, input, st, project, remote.File, matters);
    }

    // Offline, a plan only records Core's intents (never an upload: the capture is the upload's).
    private void JournalOffline(SyncPlan plan, FileState st)
    {
        var input = plan.Expected;
        foreach (var intent in plan.Intents.Where(i => i.Kind != IntentKind.Upload))
            journal.Append(new JournalEntry($"{state.DeviceId}:intent:{intent.Kind}:{input.Path}:{input.LocalHash}:{st.BaseId}", intent.Kind, input.Path.Value, intent.Hash, null, state.Email!));
    }

    // What the panel will show moving: an upload for bytes sent, a download for bytes received.
    // A kept copy already kept moves nothing (X-kept-save-every-pass: a checked-out file saved
    // once read "Uploading 0 of 1 file" on every pass after).
    private void ExpectTransfers(Planned planned)
    {
        foreach (var action in planned.Plan.Actions)
        {
            switch (action.Kind)
            {
                case SyncActionKind.SaveSideVersion when AlreadyKept(planned):
                    break;
                case SyncActionKind.Upload or SyncActionKind.AcquireLockThenUpload or SyncActionKind.SaveSideVersion:
                    activity.Expect(Directions.Upload, planned.Key, local.TryGetValue(planned.Key, out var file) ? file.Size : 0);
                    break;
                case SyncActionKind.Download:
                    activity.Expect(Directions.Download, planned.Key, planned.Remote?.Current?.Bytes ?? 0);
                    break;
            }
        }
    }

    // A file whose plan moves anything: a kept copy already kept, a plan that only refuses (the
    // release gate) and a plan of nothing do not.
    private bool Moves(Planned planned)
        => planned.Plan.Actions.Any(a => a.Kind is not (SyncActionKind.None or SyncActionKind.Refuse) && !(a.Kind == SyncActionKind.SaveSideVersion && AlreadyKept(planned)));

    // The bytes of a SaveSideVersion are already durable on the server: PreserveAsync's own test
    // (this file's current version, a kept copy the server acknowledged, or the preserved hash).
    private static bool AlreadyKept(Planned planned)
        => planned.Input.LocalHash is { } hash && AlreadyKept(planned.State, hash, planned.Remote);

    private static bool AlreadyKept(FileState st, string hash, RemoteFile? remote)
        => st.Preserved == hash || remote?.Current?.Hash == hash || st.Sides.Any(s => s.Hash == hash);

    // Phase C: the units, at most TransferConcurrency at once, as interleaved async tasks on the
    // engine thread (state is only touched between awaits, on this thread). A unit runs its
    // files' plans in order, each action in order, so every crash point fires once per file in
    // the order it always did. Going offline in any unit stops new units from starting (the rest
    // are planned offline); any failure that is not one file's (a crash, in tests) stops every
    // unit at its next step and is thrown only after all of them stopped, so nothing of this
    // engine writes after it.
    // An action's pass runs only the units holding its files (passScope). The loop's pass runs its
    // units in the transfer queue (SyncEngine.Queue.cs): it starts none after its slice, while an
    // action waits for the gate or while paused, and carries the ones in flight instead of
    // waiting for them. Units left are planned again by the next pass, which the loop starts at
    // once (online, nothing of them is journaled), and stay counted in the activity panel. The
    // panel learns here what the pass will move; files the pass before left for this one and that
    // it no longer plans leave its totals.
    private async Task RunUnitsAsync(List<List<Planned>> units, CancellationToken ct)
    {
        var run = passScope is { } scope ? units.Where(scope.Covers).ToList() : units;
        foreach (var unit in run) foreach (var planned in unit) ExpectTransfers(planned);
        if (passScope is null)
        {
            var planned = run.SelectMany(u => u).Select(p => p.Key).ToHashSet(StringComparer.OrdinalIgnoreCase);
            activity.Prune(Directions.Download, planned);
            activity.Prune(Directions.Upload, planned);
        }
        var moving = run.Sum(u => u.Count(Moves));
        LogPassStart(moving, units.Sum(u => u.Count));
        if (moving > 0 && runStarted == 0) runStarted = deps.Clock.GetTimestamp();
        var started = deps.Clock.GetTimestamp();
        if (loopPass)
        {
            var (begun, carried) = await RunQueuedAsync(run, ct);
            if (begun >= run.Count || online != true)
            {
                if (carried > 0) flight?.PassYield(paused ? "pause" : actionsWaiting > 0 ? "action" : "slice", 0, (long)deps.Clock.GetElapsedTime(started).TotalMilliseconds, carried);
                return;
            }
            // Left for the next pass, which the loop starts at once.
            cutShort = true;
            flight?.PassYield(paused ? "pause" : actionsWaiting > 0 ? "action" : "slice", run.Count - begun, (long)deps.Clock.GetElapsedTime(started).TotalMilliseconds, carried);
            return;
        }
        // A window action's own units: their downloads go first (SyncEngine.Responsive.cs).
        await RunConcurrentlyAsync(run, passScope is not null ? RunFirstAsync : RunUnitAsync, notStarted: unit =>
        {
            // Offline: what was not started yet is planned offline, its intents journaled.
            foreach (var planned in unit) JournalOffline(Reconciler.Plan(planned.Input with { IsOnline = false }), planned.State);
        }, ct);
    }

    // Runs each item (a unit, a check out, a release) at most TransferConcurrency at once, as
    // interleaved async tasks on the engine thread. Going offline starts nothing more (notStarted
    // gets each item that never started); so does startNoMore (the items left are the caller's,
    // from the index returned); a failure that is not one item's cancels the others, each at its
    // next step, and is thrown once every one of them has stopped. Returns how many started.
    private async Task<int> RunConcurrentlyAsync<T>(IReadOnlyList<T> items, Func<T, CancellationToken, Task> run, Action<T>? notStarted, CancellationToken ct,
        Func<bool>? startNoMore = null)
    {
        if (items.Count == 0) return 0;
        using var stop = CancellationTokenSource.CreateLinkedTokenSource(ct);
        var concurrency = Math.Max(1, options.TransferConcurrency);
        List<Task> running = [];
        ExceptionDispatchInfo? fatal = null;
        var next = 0;
        while (true)
        {
            while (fatal is null && online == true && next < items.Count && running.Count < concurrency && startNoMore?.Invoke() != true)
            {
                var task = run(items[next++], stop.Token);
                if (task.IsCompleted) Ended(task); // nothing to wait for (most files, most passes)
                else running.Add(task);
            }
            if (running.Count == 0) break;
            var done = await Task.WhenAny(running);
            running.Remove(done);
            Ended(done);
        }
        fatal?.Throw();
        if (online != true && notStarted is not null) for (var i = next; i < items.Count; i++) notStarted(items[i]);
        return next;

        // The failure thrown is the one that started it: the others only stopped because of it
        // (canceled), and may be seen first, since every continuation is its own queued item.
        void Ended(Task task)
        {
            if (task.IsCompletedSuccessfully) return;
            var error = task.Exception?.InnerException ?? new OperationCanceledException(ct);
            if (fatal is not null && (error is OperationCanceledException || fatal.SourceException is not OperationCanceledException)) return;
            fatal = ExceptionDispatchInfo.Capture(error);
            stop.Cancel();
        }
    }

    private async Task RunUnitAsync(List<Planned> unit, CancellationToken ct)
    {
        foreach (var planned in unit)
        {
            Proceed(ct);
            if (online != true)
            {
                JournalOffline(Reconciler.Plan(planned.Input with { IsOnline = false }), planned.State);
                continue;
            }
            try
            {
                waitedNow.Remove(planned.Key);
                await ExecutePlannedAsync(planned, ct);
                // A plan that ended without an error may still have waited for the program holding
                // the file (LockWait inside an action), or this pass's scan found it held and the
                // plan could do nothing with it: either way it is still held, not let go.
                if (!waitedNow.Remove(planned.Key) && !scanHeld.Contains(planned.Key))
                {
                    if (failedFiles.Count > 0 && failedFiles.Remove(planned.Key)) flight?.FileRecovered(planned.Key);
                    if (lockWaits.Count > 0) LockReleased(planned.Key);
                }
            }
            // Signed out during the pass: a stop like going offline, never this file's problem.
            catch (Exception error) when (Stopped(error)) { online = false; }
            catch (Exception error) when (error is ArmoryClientException or Armory.Storage.HashMismatchException or IOException or UnauthorizedAccessException or InvalidDataException)
            { FileProblem(planned.Key, error); }
            // Anything else is not this file's: nothing is saved from the moment it is thrown.
            catch (Exception error) when (StopSaving(error)) { throw; }
            finally { activity.Drop(planned.Key); }
            Heartbeat();
            MarkDirty();
            viewWanted = true;
            PublishSoon();
        }
    }

    private async Task ExecutePlannedAsync(Planned planned, CancellationToken ct)
    {
        var st = planned.State;
        // Its record left this computer's state meanwhile (a removed file's past, forgotten when
        // the name was revived in this same unit): nothing is left to do for it.
        if (!state.Files.TryGetValue(planned.Key, out var current) || !ReferenceEquals(current, st)) return;
        // A refusal is decided again by this plan; the one it had stays known, so the same
        // refusal made again is not news (SetRefusal).
        var before = (st.Refusal, st.RefusalKind);
        refusalsBefore[st] = before;
        st.Refusal = null; st.RefusalKind = null; st.WaitUntil = null; st.NewerWaiting = false; st.RemovedWaiting = false;
        try
        {
            foreach (var action in planned.Plan.Actions)
            {
                Checkpoint("before-" + action.Kind, ct);
                if (!await ExecuteAsync(action, planned.Input, st, planned.Project, planned.Remote, ct)) break;
            }
        }
        finally { refusalsBefore.Remove(st); }
        // A refusal that is over (the namesake renamed, the file made smaller): the flight says so once.
        if (before.Refusal is not null && st.Refusal is null) flight?.Refusal(st.Path, null, null);
    }

    // The refusal each unit's record had when its plan started to run (ExecutePlannedAsync).
    private readonly Dictionary<FileState, (string? Refusal, string? Kind)> refusalsBefore = new(ReferenceEqualityComparer.Instance);

    // What the student asked for this file, as Core reads it. A file added while open is
    // checked in once it is closed (decision D2).
    private static CheckoutRequest RequestOf(FileState st, bool open)
        => st.Request != CheckoutRequest.None ? st.Request : st.AutoCheckIn && !open ? CheckoutRequest.CheckIn : CheckoutRequest.None;

    // The engine's "never overwrite an open file" check, asked of the platform now: the
    // platform's open-file answer, SolidWorks' ~$ lock file beside the document, or a linked
    // SolidWorks that has it open. Used immediately before any write to the file, and for one
    // file's question.
    private bool IsOpenNow(VaultPath path) => fs.IsOpen(path) || markerDocuments.Contains(path.Value) || LinkHasOpen(path.Value);

    // A linked SolidWorks has this document open (SyncEngine.Open.cs), whatever the platform says.
    private bool LinkHasOpen(string key) => linkOpen.Count > 0 && linkOpen.ContainsKey(key);

    // Whether a file is open by one question's answer (AskOpenAsync), or by a ~$ marker. A
    // question that failed (null) is asked file by file instead.
    private bool OpenIn(IReadOnlySet<string>? answer, VaultPath path)
        => answer is null ? IsOpenNow(path) : answer.Contains(path.Value) || markerDocuments.Contains(path.Value) || LinkHasOpen(path.Value);

    // Whether a file was open when it was last asked about (this pass or the one before), or has
    // a live ~$ marker: what the window shows and the read-only rule read, never a question per
    // file per view (0.3.3: 20 files added while open cost 20 Restart Manager sessions a view).
    private bool KnownOpen(VaultPath path)
        => markerDocuments.Contains(path.Value) || LinkHasOpen(path.Value) || (openAnswers.TryGetValue(path.Value, out var known) && known.Open);

    // The latest open answer for each file asked about, with the pass that asked.
    private readonly Dictionary<string, (bool Open, long Pass)> openAnswers = new(StringComparer.OrdinalIgnoreCase);
    private long passNumber;
    private static readonly IReadOnlySet<string> NoneOpen = new HashSet<string>();
    // How long the platform may take before it answers what it could not clear by a quicker
    // check (Windows: the exclusive-open probe instead of Restart Manager); a glance before a
    // pass that asks again (an undo's "close it first") takes less.
    public static readonly TimeSpan OpenBudget = TimeSpan.FromSeconds(2);
    internal static readonly TimeSpan GlanceBudget = TimeSpan.FromMilliseconds(250);

    // Which of many files are open, asked once (IVaultFileSystem.OpenAmongAsync) and off the
    // engine thread: asking file by file cost one Restart Manager session each (0.3.1), and one
    // question about every file held the engine thread for its 10 second budget (0.3.2). Fresh:
    // a lock is let go only on what the disk says now. Each question is one openFiles flight
    // event. Null when the question failed (each file is then asked on its own).
    // mayGiveWay: a loop pass's question, which a window action waiting for the gate ends at once
    // (OperationCanceledException with ct not canceled: the caller gives way).
    private async Task<IReadOnlySet<string>?> AskOpenAsync(IEnumerable<VaultPath> paths, CancellationToken ct, bool fresh = false, TimeSpan? budget = null,
        bool mayGiveWay = false)
    {
        var asked = new Dictionary<string, VaultPath>(StringComparer.OrdinalIgnoreCase);
        foreach (var path in paths) asked.TryAdd(path.Value, path);
        if (asked.Count == 0) return NoneOpen;
        var started = flight?.Now() ?? 0;
        OpenFilesAnswer answer;
        // The loop pass's question also ends when a window action waits (loopQuestions). 0.5.3: it
        // is linked to the pass's own token too, so the pass watch (a stall) and a stop end it;
        // until 0.5.2 the watch canceled a token this question never used, and a pass after a
        // sign-in hung here for about 307 seconds.
        using var either = mayGiveWay && loopPass && loopQuestions is { } questions ? CancellationTokenSource.CreateLinkedTokenSource(ct, questions.Token) : null;
        var token = either?.Token ?? ct;
        try { answer = await fs.OpenAmongAsync(asked.Values, budget ?? OpenBudget, token, fresh); }
        catch (Exception error) when (error is IOException or UnauthorizedAccessException)
        {
            deps.Log?.Invoke("open files: " + error.Message);
            return null;
        }
        flight?.OpenFiles(flight.MillisecondsSince(started), asked.Count, answer.TimedOut);
        foreach (var key in asked.Keys) openAnswers[key] = (answer.Open.Contains(key), passNumber);
        return answer.Open;
    }

    // SolidWorks' ~$ marker means "open" while the platform corroborates it (the document or
    // the marker itself is held open), and for a while after it first appears. A marker left
    // behind by a crash, never corroborated for StaleMarkerAfter, is stale and ignored. A
    // marker never takes the lock (decision D3): it raises the quiet check-out question. A stale
    // marker is remembered by its stamp (IVaultFileSystem.MarkerStamp: its identity and last
    // write) and not asked about again until that changes (0.3.3: IDEA-06 asked about 224 stale
    // markers and their documents every pass). A window action's pass asks only about the markers
    // of the files it works on (and files sharing their names); the others stay as the last pass
    // found them, and a marker seen for the first time counts as open until the loop asks. Nothing
    // deletes a marker.
    private async Task ReadMarkersAsync(VaultScan scan, CancellationToken ct)
    {
        var now = deps.Clock.GetUtcNow();
        var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        List<(string Document, VaultPath Doc, VaultPath? Marker, string? Stamp)> markers = [];
        foreach (var marker in scan.Markers)
        {
            if (!LockMarkers.TryGetDocument(marker, out var document) || !VaultPath.TryCreate(document, out var doc, out _, options.VaultRoot)) continue;
            markers.Add((document, doc, VaultPath.TryCreate(marker, out var markerPath, out _, options.VaultRoot) ? markerPath : null,
                staleMarkers.ContainsKey(document) ? fs.MarkerStamp(marker) : null));
        }
        // Every document and marker asked at once (a SolidWorks that closed unexpectedly can
        // leave hundreds of markers behind), except the stale ones nobody touched since.
        bool StillStale((string Document, VaultPath Doc, VaultPath? Marker, string? Stamp) m)
            => m.Stamp is not null && staleMarkers.TryGetValue(m.Document, out var stamp) && stamp == m.Stamp;
        var units = passScope is { } scope && markers.Count > 0 ? AllPaths().Where(k => InScope(scope, k)).Select(UnitOf).ToHashSet() : null;
        bool Asked((string Document, VaultPath Doc, VaultPath? Marker, string? Stamp) m)
            => !StillStale(m) && (units is null || units.Contains(UnitOf(m.Doc.Value)) || InScope(passScope!, m.Doc.Value));
        IReadOnlySet<string> open;
        try { open = await AskOpenAsync(markers.Where(Asked).SelectMany(m => m.Marker is { } x ? new[] { m.Doc, x } : [m.Doc]), ct, mayGiveWay: true) ?? NoneOpen; }
        // A window action waits: the markers stay as the last pass found them, and the pass gives way.
        catch (OperationCanceledException) when (!ct.IsCancellationRequested && GiveWay()) { return; }
        var documents = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach (var m in markers)
        {
            var (document, doc, markerPath, _) = m;
            seen.Add(document);
            var known = markerFirstSeen.ContainsKey(document);
            if (!known) markerFirstSeen[document] = now;
            // Not asked (outside an action's files): as the last pass found it, or open if new.
            if (!StillStale(m) && !Asked(m))
            {
                if (markerDocuments.Contains(document) || !known) documents.Add(document);
                continue;
            }
            var live = !StillStale(m) && (open.Contains(doc.Value) || (markerPath is { } x && open.Contains(x.Value)));
            if (live) { markerSince.Remove(document); staleMarkers.Remove(document); staleRecorded.Remove(document); documents.Add(document); continue; }
            if (!markerSince.TryGetValue(document, out var since)) markerSince[document] = since = now;
            if (now - since < options.StaleMarkerAfter) { documents.Add(document); continue; }
            // Remembered as it is now: a marker SolidWorks writes again is asked about again.
            staleMarkers[document] = m.Stamp ?? (markerPath is { } stale ? fs.MarkerStamp(stale.Value) : null);
            // In the flight once per stale marker, not on every pass: IDEA-06's 224 markers spent
            // every pass's notice budget and hid everything else.
            Notice(NoticeKinds.CantRead, null, document,
                $"Armory is treating {doc.Name} as closed. If SolidWorks still has it open, save it there.", StaleMarkerTitle, record: staleRecorded.Add(document));
        }
        foreach (var gone in markerSince.Keys.Where(k => !seen.Contains(k)).ToArray()) markerSince.Remove(gone);
        staleRecorded.RemoveWhere(k => !seen.Contains(k));
        foreach (var gone in markerFirstSeen.Keys.Where(k => !seen.Contains(k)).ToArray()) markerFirstSeen.Remove(gone);
        foreach (var gone in staleMarkers.Keys.Where(k => !seen.Contains(k)).ToArray()) staleMarkers.Remove(gone);
        staleRecorded.RemoveWhere(k => !seen.Contains(k));
        // 0.5.7: a marker that appeared or went is an open or a close for the website.
        DeskMarkers(new HashSet<string>(markerDocuments, StringComparer.OrdinalIgnoreCase), documents, now);
        // In one step, so a view built while the question was out still saw the last pass's.
        markerDocuments.Clear();
        markerDocuments.UnionWith(documents);
        // A question dismissed for one open is forgotten once that open is over.
        dismissedPrompts.RemoveWhere(key => !PromptStillOpen(key));
    }

    internal const string StaleMarkerTitle = "SolidWorks may have closed unexpectedly";
    // Stale markers by document, with the marker's stamp when they were found stale (null: the
    // platform can't stamp it, so it is asked about every pass, as before 0.3.3).
    private readonly Dictionary<string, string?> staleMarkers = new(StringComparer.OrdinalIgnoreCase);
    // The stale markers already in the flight recorder (until they go, or come alive again).
    private readonly HashSet<string> staleRecorded = new(StringComparer.OrdinalIgnoreCase);
    private readonly Dictionary<string, DateTimeOffset> markerSince = new(StringComparer.OrdinalIgnoreCase);
    // When this computer first saw each open document's ~$ marker: one check-out question per open.
    private readonly Dictionary<string, DateTimeOffset> markerFirstSeen = new(StringComparer.OrdinalIgnoreCase);
    private bool recovered;
    // A pass has read the disk since this start: the window's actions act on what it found.
    private bool scanned;

    private LockOwnership OwnershipOf(RemoteLock? held)
    {
        if (held is null || !held.IsLive) return LockOwnership.Free;
        if (!string.Equals(held.HolderEmail, state.Email, StringComparison.OrdinalIgnoreCase)) return LockOwnership.OtherPerson;
        return state.IsMine(held.HolderDeviceId) ? LockOwnership.ThisDevice : LockOwnership.MyOtherDevice;
    }

    private static Revision? RevisionOf(RemoteFile? file)
        => file is null ? null : file.Deleted ? new($"tombstone:{file.Id}", null, "")
            : file.Current is { } current ? new(current.Id.ToString(), current.Hash, current.Author) : null;

    // ---- Helpers -------------------------------------------------------------------

    private ProjectState? ProjectOf(VaultPath path)
    {
        var slash = path.Value.IndexOf('/', StringComparison.Ordinal);
        if (slash <= 0) return null;
        var name = path.Value[..slash];
        return state.Projects.Values.FirstOrDefault(p => p.Usable && string.Equals(p.Folder, name, StringComparison.OrdinalIgnoreCase));
    }

    // The project whose folder holds this path, whether or not the person in use can work in it now
    // (never one deleted forever): for deciding whose a file is (SyncEngine.People.cs).
    private ProjectState? KnownProjectOf(VaultPath path)
    {
        var slash = path.Value.IndexOf('/', StringComparison.Ordinal);
        if (slash <= 0) return null;
        var name = path.Value[..slash];
        return state.Projects.Values.FirstOrDefault(p => p.PurgedAt is null && p.Folder.Length > 0 && string.Equals(p.Folder, name, StringComparison.OrdinalIgnoreCase));
    }

    private FileState FileFor(ProjectState project, string key)
    {
        if (!state.Files.TryGetValue(key, out var st))
        {
            state.Files[key] = st = new FileState { Path = key, ProjectId = project.Id };
            MarkDirty();
        }
        return st;
    }

    private static (string Folder, string Name) Split(VaultPath path)
    {
        var parts = path.Value.Split('/');
        return (string.Join('/', parts[1..^1]), parts[^1]);
    }

    // The file's saves of these bytes are on the server now: their journal entries are done.
    private void Complete(FileState st, string hash)
    {
        for (var i = st.Entries.Count - 1; i >= 0; i--)
        {
            var id = st.Entries[i];
            if (!journal.TryGet(id, out var entry) || entry.Hash != hash) continue;
            state.Completed.Add(id);
            st.Entries.RemoveAt(i);
            MarkDirty();
        }
    }

    private void Remember(string kind, Guid? fileId, string path, string title, string detail, string? itemDetail = null, string? reasonKind = null, string? who = null)
    {
        state.Remembered.RemoveAll(n => n.Path == path && n.Kind == kind);
        state.Remembered.Add(new RememberedNotice(kind, fileId, path, title, detail, deps.Clock.GetUtcNow(), itemDetail, reasonKind, who));
    }

    // "Pina moved Plate.SLDPRT to Drivetrain › Plates. It's still checked out to you." (0.4.1): one
    // running line when someone who can (idea-app 0236's file_moved checked_out_by, folder_renamed
    // over_checkouts) moves files this computer has checked out. Only the files this device holds
    // are counted, as the last read of the server knew them.
    private void MovedOverMyCheckOuts(ProjectState ps, RemoteChange change)
    {
        var by = Text(change.Payload, "by") is { } email ? DisplayName(email) : "A mentor or CAD lead";
        if (change.Kind == "file_moved" && change.Payload["checked_out_by"] is not null &&
            remoteById.TryGetValue(change.EntityId, out var remote) && OwnershipOf(remote.File.Lock) == LockOwnership.ThisDevice &&
            Text(change.Payload, "name") is { } name && Text(change.Payload, "folder") is { } folder)
        {
            var renamed = !string.Equals(Text(change.Payload, "old_name"), name, StringComparison.Ordinal);
            var where = Where(folder.Length == 0 ? ps.Folder : ps.Folder + "/" + folder);
            Line(renamed ? $"{by} renamed {remote.Path.Name} to {name}. It's still checked out to you."
                : $"{by} moved {remote.Path.Name} to {where}. It's still checked out to you.");
        }
        else if (change.Kind == "folder_renamed" && change.Payload["over_checkouts"] is not null &&
            Text(change.Payload, "from") is { } from && Text(change.Payload, "to") is { } to)
        {
            var mine = remoteById.Values.Count(r => r.Project.Id == ps.Id && !r.File.Deleted && OwnershipOf(r.File.Lock) == LockOwnership.ThisDevice &&
                (string.Equals(r.File.Folder, from, StringComparison.Ordinal) || r.File.Folder.StartsWith(from + "/", StringComparison.Ordinal)));
            if (mine == 0) return;
            Line($"{by} renamed the folder {Leaf(from)} to {Leaf(to)}. {(mine == 1 ? "Your 1 file in it is" : $"Your {mine:N0} files in it are")} still checked out to you.");
        }
    }

    // A pass's own notice about one file or folder; the view groups them by kind into cards.
    // Record: whether the flight recorder gets it (a notice that only repeats what it said before doesn't).
    private void Notice(string kind, Guid? fileId, string path, string detail, string? title = null, string? itemDetail = null, string? reasonKind = null, string? who = null,
        bool record = true)
    {
        (Holding ? heldNotes : notes).Add(new Note(kind, fileId, path, detail, title, itemDetail, reasonKind, who));
        // A 5,000-file import is 5,000 notices: the first few hundred of a pass are plenty.
        if (record && flight is not null && RecordNotice(kind, path, detail)) flight.Notice(kind, path, detail);
    }

    // A problem with one file (path) or with this computer (no path): the window gets a plain
    // sentence as one notice item, and only the log gets the raw text.
    private void Problem(string kind, string? path, string plain, string raw, string? title = null)
    {
        (Holding ? heldProblems : problems).Add(string.IsNullOrEmpty(path) ? raw : $"{path}: {raw}");
        (Holding ? heldNotes : notes).Add(new Note(kind, null, path ?? "", plain, title));
        if (flight is not null && RecordNotice(kind, path, raw)) flight.Notice(kind, path, raw);
    }

    // Notices a carried unit makes between two passes: the next pass's own, which would otherwise
    // forget them as it starts.
    private bool Holding => !inPass && queue.Count > 0;
    private readonly List<Note> heldNotes = [];
    private readonly List<string> heldProblems = [];

    // A failure while planning or carrying out one file's plan, in the window's words: the
    // server's refusals are things Armory can't send, the disk's are things it can't read.
    private void FileProblem(string path, Exception error)
    {
        if (VaultPath.TryCreate(path, out var where, out _, options.VaultRoot)) NoteNotMember(ProjectOf(where)?.Id, error);
        // Another program still has it ("being used by another process"): SolidWorks finishing
        // a save, or holding a document it has open. Not a failure: it waits, and the next pass
        // after the program lets go moves it (0.4.0; the repeatedFailure incidents of 0.3.3).
        if (IsHeldByAnotherProgram(error))
        {
            LockWait(path, error.Message);
            return;
        }
        if (flight is not null)
        {
            flight.FileFailed(path, error);
            if (failedFiles.Count < 10_000) failedFiles.Add(path);
        }
        var name = NameOf(path);
        switch (error)
        {
            case StorageTransferException:
                // File storage refused it or took too long this time: only this file waits.
                Problem(NoticeKinds.CantSend, path, "File storage didn't answer in time or turned it away. Armory tries again by itself.", error.Message, $"{name} didn't go through this time");
                break;
            case Armory.Storage.HashMismatchException:
                Problem(NoticeKinds.CantSend, path, "What arrived didn't match the team's version. Armory tries again by itself.", error.Message, $"Armory couldn't download {name}");
                break;
            case ArmoryClientException:
                Problem(NoticeKinds.CantSend, path, "The server didn't accept it this time. Armory tries again by itself.", error.Message, $"Armory couldn't finish a change to {name}");
                break;
            case InvalidDataException:
                Problem(NoticeKinds.CantRead, path, "Armory couldn't read its safe copy of a save of it. It tries again by itself.", error.Message);
                break;
            case IOException when IsDiskFull(error):
                // A big download or a safe copy on a full disk: "close any program" would send a student looking for the wrong thing.
                Problem(NoticeKinds.CantRead, path, DiskFullWords, error.Message, $"No room on this computer for {name}");
                break;
            case PathTooLongException:
                Problem(NoticeKinds.CantRead, path, PathTooLongWords, error.Message, $"The folder path to {name} is too long");
                break;
            default:
                Problem(NoticeKinds.CantRead, path, "Armory couldn't read or change it. Close any program that might be using it. Armory tries again by itself.", error.Message);
                break;
        }
    }

    // Windows' "There is not enough space on the disk" (112) and "Reached the end of the file" on a
    // full disk (39), as an IOException's HResult (0x80070070, 0x80070027).
    internal static bool IsDiskFull(Exception error)
        => error is IOException && (error.HResult & 0xffff) is 112 or 39 && (error.HResult >>> 16) is 0x8007 or 0;

    internal const string DiskFullWords = "This computer's disk is full. Delete files you don't need (the Recycle Bin and Downloads are good places to start). Armory tries again by itself.";
    internal const string PathTooLongWords = "The folder path to this file is too long for Windows. Rename a folder to something shorter. Armory tries again by itself.";

    // Windows' sharing violation (32) and lock violation (33): another program has the file.
    internal static bool IsHeldByAnotherProgram(Exception error)
        => error is IOException && !(error is FileNotFoundException or DirectoryNotFoundException or PathTooLongException) && (error.HResult & 0xffff) is 32 or 33;

    // The paths this pass's scan found held by another program.
    private HashSet<string> scanHeld = [];

    // Files waiting for another program to let go, since when (the now sentence counts them).
    private readonly Dictionary<string, DateTimeOffset> lockWaits = new(StringComparer.OrdinalIgnoreCase);
    // The words each waiting file was last logged with: a file is logged once when it starts to
    // wait and again only when Windows says something else about it (0.4.2: IDEA-06 logged
    // "waiting: ... F26-ROB-0142 Full Assembly.SLDASM" every 3.3 seconds for as long as
    // SolidWorks had it, 60 lines in 4 minutes).
    private readonly Dictionary<string, string> lockWaitsLogged = new(StringComparer.OrdinalIgnoreCase);

    // One file waits for the program that has it: an information notice, a note in the flight
    // the first time (never FileFailed, so no repeatedFailure incident), and a pass soon after.
    private void LockWait(string path, string raw, string? detail = null)
    {
        waitedNow.Add(path);
        waitedThisPass.Add(path);
        var name = NameOf(path);
        if (!lockWaits.ContainsKey(path))
        {
            lockWaits[path] = deps.Clock.GetUtcNow();
            flight?.Note("lockWait", path);
        }
        (Holding ? heldNotes : notes).Add(new Note(NoticeKinds.LockWait, null, path,
            detail ?? $"SolidWorks (or another program) still has {name}. Armory uploads it as soon as it lets go. Nothing to do.", $"Waiting for SolidWorks to let go of {name}"));
        var problem = $"{path}: {raw}";
        (Holding ? heldProblems : problems).Add(problem);
        waitProblems.Add(problem);
        if (!lockWaitsLogged.TryGetValue(path, out var said) || !string.Equals(said, raw, StringComparison.Ordinal))
        {
            lockWaitsLogged[path] = raw;
            deps.Log?.Invoke($"waiting: {path}: {raw}");
        }
        SoonAgain();
    }

    // A file's read-only bit could not be set (0.5.3). While SolidWorks or another program has the
    // file open that is waiting, never an error: Armory sets it as soon as the file is let go.
    private void AttributeProblem(string path, string raw)
    {
        if (markerDocuments.Contains(path) || scanHeld.Contains(path) || LinkHasOpen(path) ||
            openAnswers.TryGetValue(path, out var answer) && answer.Open ||
            raw.Contains("being used by another process", StringComparison.OrdinalIgnoreCase))
        {
            LockWait(path, raw, $"SolidWorks (or another program) has {NameOf(path)} open. Armory sets whether it can be saved as soon as it lets go. Nothing to do.");
            return;
        }
        Problem(NoticeKinds.CantRead, path, "Armory couldn't make it read-only or writable yet. Close any program that might be using it. Armory tries again by itself.", raw);
    }

    // Files whose plan, running now, waited for the program holding them (RunUnitAsync).
    private readonly HashSet<string> waitedNow = new(StringComparer.OrdinalIgnoreCase);
    // Files that waited since the last whole pass ended (LogNewProblems).
    private readonly HashSet<string> waitedThisPass = new(StringComparer.OrdinalIgnoreCase);

    // A file that waited went through, or is gone: it waits no more.
    private void LockReleased(string path)
    {
        lockWaits.Remove(path);
        if (lockWaitsLogged.Remove(path)) deps.Log?.Invoke($"waiting: {path}: let go");
    }

    // Another pass soon, so a file a program let go of moves at once: 3 seconds while the longest
    // wait is young, then less and less often (0.4.2: a file SolidWorks kept open for an hour ran
    // a whole pass every 3 seconds for that hour). SolidWorks letting go of a file removes its
    // "~$" marker, and that change wakes the engine at once anyway.
    internal static TimeSpan LockWaitRetryAfter(TimeSpan waited)
        => waited < TimeSpan.FromSeconds(30) ? TimeSpan.FromSeconds(3)
            : waited < TimeSpan.FromMinutes(2) ? TimeSpan.FromSeconds(10)
            : waited < TimeSpan.FromMinutes(10) ? TimeSpan.FromSeconds(30)
            : TimeSpan.FromSeconds(60);
    private bool soonAgainSet;
    private void SoonAgain()
    {
        if (soonAgainSet) return;
        soonAgainSet = true;
        var oldest = lockWaits.Count == 0 ? deps.Clock.GetUtcNow() : lockWaits.Values.Min();
        _ = Task.Delay(LockWaitRetryAfter(deps.Clock.GetUtcNow() - oldest)).ContinueWith(_ =>
        {
            soonAgainSet = false;
            try { Wake(); }
            catch (Exception error) when (error is ObjectDisposedException or InvalidOperationException) { } // stopped meanwhile
        }, TaskScheduler.Default);
    }

    // A problem the scan met, "path: what went wrong" or a sentence about the folder, in plain words.
    private void ScanProblem(string raw)
    {
        var colon = raw.IndexOf(": ", StringComparison.Ordinal);
        var path = colon > 0 && VaultPath.TryCreate(raw[..colon], out var where, out _) ? where.Value : null;
        var what = path is null ? raw : raw[(colon + 2)..];
        // A file the scan could not read because a program has it (the scan keeps its last
        // entry, marked Unread): waiting, not an error.
        if (path is not null && (scanHeld.Contains(path) || local.TryGetValue(path, out var held) && held.Unread))
        {
            LockWait(path, what);
            return;
        }
        string plain;
        if (what.Contains("exceeds", StringComparison.OrdinalIgnoreCase) || what.Contains("too long", StringComparison.OrdinalIgnoreCase))
            plain = "Its path is too long for Windows. Give it, or a folder it is in, a shorter name.";
        else if (what.Contains("reserved", StringComparison.OrdinalIgnoreCase) || what.Contains("control character", StringComparison.OrdinalIgnoreCase) ||
                 what.Contains("end with a dot", StringComparison.OrdinalIgnoreCase) || what.Contains("surrogate", StringComparison.OrdinalIgnoreCase))
            plain = "Its name can't be used on Windows. Rename it so Armory can keep it.";
        else if (raw.StartsWith("Reparse point", StringComparison.OrdinalIgnoreCase))
            plain = "A shortcut to another place is in your Armory folder. Armory leaves it alone.";
        else if (what.Contains("read-only", StringComparison.OrdinalIgnoreCase))
            plain = "Armory couldn't make it read-only or writable yet. Close any program that might be using it. Armory tries again by itself.";
        else plain = path is null ? "Armory can't read part of your Armory folder. It tries again by itself."
            : "Armory can't read it. Close any program that might be using it. Armory tries again by itself.";
        Problem(NoticeKinds.CantRead, path, plain, raw);
    }

    // ---- Publishing --------------------------------------------------------------------

    private static readonly TimeSpan ViewEvery = TimeSpan.FromMilliseconds(500);
    private static readonly TimeSpan ActivityEvery = TimeSpan.FromMilliseconds(250);
    private bool inPass, viewWanted, viewTimerSet;
    private long lastViewBuilt;

    // Something the window shows changed. With nothing running the view is built now; during a
    // pass at most every 500 ms (and at its end); during an action, when the action ends. now: a
    // click the window answers (pause, resume) is built at once during a pass too, unless the
    // server is being read (then right after the read).
    private void RequestPublish(bool now = false)
    {
        viewWanted = true;
        if (passGate.CurrentCount > 0) PublishLocked();
        else if (inPass && now && !refreshing) PublishLocked();
        else if (inPass) PublishSoon();
    }

    // During a pass (or while units it carried still move): now if the last view is 500 ms old,
    // else once that much time has passed. Never while the server is being read (the next look
    // after the read builds it).
    private bool Moving => inPass || queue.Count > 0;

    private void PublishSoon()
    {
        if (!viewWanted || refreshing || !Moving) return;
        if (deps.Clock.GetElapsedTime(lastViewBuilt) >= ViewEvery)
        {
            PublishLocked();
            return;
        }
        if (viewTimerSet) return;
        viewTimerSet = true;
        _ = PublishLaterAsync();
    }

    // One timer at a time, as a loop. v0.2.0 called PublishSoon again from the timer: a timer
    // that fired a fraction of a millisecond early (Windows timers often do, measured against
    // the Stopwatch) asked Task.Delay for under a millisecond, which completes at once, and the
    // two called each other until the stack overflowed and the process died without a word.
    private async Task PublishLaterAsync()
    {
        try
        {
            while (true)
            {
                await Task.Delay(WaitBeforeNextView(deps.Clock.GetElapsedTime(lastViewBuilt)));
                if (!viewWanted || refreshing || !Moving) return;
                if (deps.Clock.GetElapsedTime(lastViewBuilt) < ViewEvery) continue;
                PublishLocked();
                return;
            }
        }
        finally { viewTimerSet = false; }
    }

    // How long to wait before the next view: the rest of ViewEvery, in whole milliseconds and
    // never less than one, so Task.Delay always really waits.
    internal static TimeSpan WaitBeforeNextView(TimeSpan sinceLast)
        => TimeSpan.FromMilliseconds(Math.Max(1, Math.Ceiling((ViewEvery - sinceLast).TotalMilliseconds)));

    // A view the same as the last one raised is not raised again: with thousands of files the
    // window's message is a megabyte or more, and the page draws it again every time it comes.
    private void PublishLocked()
    {
        viewWanted = false;
        lastViewBuilt = deps.Clock.GetTimestamp();
        ApplyDismissals();
        var next = BuildView();
        Volatile.Write(ref view, next);
        var json = BridgeMessages.ViewMessage(next);
        if (string.Equals(json, lastViewJson, StringComparison.Ordinal)) return;
        lastViewJson = json;
        ViewChanged?.Invoke(next);
    }

    private string? lastViewJson;

    // What is moving right now goes out on its own, at most four times a second, from a timer
    // that runs while a pass does (and once more after it, so the window sees it stop).
    private readonly object activityGate = new();
    private Timer? activityTimer;
    private bool activityStopping;
    private long activityRaisedAt, activityVersionRaised = -1;

    private void StartActivity()
    {
        lock (activityGate)
        {
            activityStopping = false;
            activityTimer ??= new Timer(_ => RaiseActivity(), null, ActivityEvery, ActivityEvery);
        }
    }

    private void StopActivity()
    {
        lock (activityGate) activityStopping = true;
    }

    // now: raised at once, whatever was raised a moment ago (a click's running line).
    private void RaiseActivity(bool now = false)
    {
        ActivityView snapshot;
        lock (activityGate)
        {
            var at = System.Diagnostics.Stopwatch.GetTimestamp();
            if (!now && activityRaisedAt != 0 && System.Diagnostics.Stopwatch.GetElapsedTime(activityRaisedAt, at) < ActivityEvery) return;
            var version = activity.Version;
            var busy = activity.Busy;
            if (version == activityVersionRaised && !busy)
            {
                if (activityStopping)
                {
                    activityTimer?.Dispose();
                    activityTimer = null;
                }
                return;
            }
            snapshot = activity.Snapshot();
            activityVersionRaised = version;
            activityRaisedAt = at;
            try { ActivityChanged?.Invoke(snapshot); }
            catch (Exception error) when (error is not OutOfMemoryException) { deps.Log?.Invoke("activity: " + error.Message); }
        }
    }

    private volatile string? lastLoopError;
    private readonly ConcurrentQueue<string> pendingDismissals = new();

    internal static string? ParseExistingFolder(string? details, out Guid? fileId, out string? name)
    {
        fileId = null; name = null;
        if (details is null) return null;
        try
        {
            using var doc = JsonDocument.Parse(details);
            var root = doc.RootElement;
            if (root.TryGetProperty("file_id", out var id) && Guid.TryParse(id.GetString(), out var parsed)) fileId = parsed;
            if (root.TryGetProperty("existing_name", out var n)) name = n.GetString();
            return root.TryGetProperty("existing_folder", out var folder) ? folder.GetString() : null;
        }
        catch (JsonException) { return null; }
    }
}

// A pass's notice about one file or folder, before the view groups it into a card by kind.
// ItemDetail is the item's own sentence in a card of several; ReasonKind and Who let such a card
// name everyone in its title.
internal sealed record Note(string Kind, Guid? FileId, string Path, string Detail, string? Title = null, string? ItemDetail = null,
    string? ReasonKind = null, string? Who = null);
