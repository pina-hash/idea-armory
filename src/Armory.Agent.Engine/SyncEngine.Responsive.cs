namespace Armory.Agent.Engine;

// A click answers fast while files move (docs/agent/ENGINE.md, "A click goes first"; field
// incident on 0.6.6: a fresh student computer, 1,600 files still downloading, waited 12.9 seconds
// for Check out on one file). Two parts:
//
// - A window action's pass reuses the server read a moment ago (ActionReusesReadFor) instead of
//   reading every project again: the loop had read the server 11 ms before the click, and the
//   action read the project list and five change feeds and a whole file list again (about 5
//   seconds). It reads only what its own files need: the project list is the one read last, a
//   project it does not touch is left as last read (unless this computer wrote there since or
//   its files are not known), and a project it touches has its change feed read (one call) and
//   its files only when that feed moved, as every read does. A version shared a moment before
//   the click is therefore always seen, so a check out never takes the lock over a copy behind.
// - Its downloads go first. While a window action downloads a file it needs (the newest version
//   before a check out, a file opened before it was here, a kept copy put back), every background
//   download holds its writes (HeldStream), so it reads no more from the network and the link is
//   the action's (the field computer took 7.4 seconds for 56 KB beside four large background
//   downloads). A hold lasts at most HoldLongest at a time, always under BlobClient.StallAfter, so
//   a held download never counts as stalled. No background unit starts while an action waits for
//   the gate or holds it (as before).
public sealed partial class SyncEngine
{
    // The last read of the server that read every project (Clock timestamp), and for whom.
    private long serverReadAt = long.MinValue;
    private string? serverReadFor;
    // The action passes that went on from that read (tests and the incident snapshot).
    internal int ReadsReused { get; private set; }

    // How a window action's pass reads the server: Targets are the projects its files are in
    // (null: every project, when one of its paths could not be placed).
    private sealed record ReadReuse(HashSet<Guid>? Targets);

    // Whether this read of the server may go on from the last one: only a window action's pass,
    // within ActionReusesReadFor of a read of every project, for the same person, with nothing
    // since asking for the project list again.
    private ReadReuse? ReusableRead()
    {
        if (loopPass || passScope is not { } scope) return null;
        if (serverReadAt == long.MinValue || deps.Clock.GetElapsedTime(serverReadAt) > options.ActionReusesReadFor) return null;
        if (deps.Sessions.Current?.Email is not { } who || serverReadFor is null || !SameEmail(serverReadFor, who)) return null;
        if (listWanted || listedProjects is null || notMember.Count > 0) return null;
        return new ReadReuse(ScopeProjects(scope));
    }

    // A read of every project just finished.
    private void ReadEverything()
    {
        serverReadAt = deps.Clock.GetTimestamp();
        serverReadFor = deps.Sessions.Current?.Email;
    }

    // Whether a pass going on from the last read must still read this project: the action's files
    // are in it (its change feed is always read, one call, and its files only when the feed moved:
    // every write emits a change, so a quiet feed means the files as last read are still the
    // files, and a copy behind is never taken for the shared version), or something since says it
    // changed (this computer wrote there, a write needs it read again, or its files are not known).
    private bool MustRead(ReadReuse reuse, ProjectState ps)
    {
        if (projectsWritten.Contains(ps.Id) || staleProjects.Contains(ps.Id) || !remoteProjects.ContainsKey(ps.Id)) return true;
        return reuse.Targets is not { } targets || targets.Contains(ps.Id);
    }

    // The projects an action's files are in, or null when one of them can't be placed.
    private HashSet<Guid>? ScopeProjects(PassScope scope)
    {
        HashSet<Guid> ids = [];
        foreach (var st in scope.States)
        {
            if (st.ProjectId == Guid.Empty) return null;
            ids.Add(st.ProjectId);
        }
        foreach (var id in scope.Files)
        {
            if (remoteById.TryGetValue(id, out var remote)) ids.Add(remote.Project.Id);
            else if (state.FirstWithFileId(id) is { ProjectId: var project } && project != Guid.Empty) ids.Add(project);
            else return null;
        }
        foreach (var path in scope.Paths)
        {
            var top = path.Split('/')[0];
            var ps = state.Projects.Values.FirstOrDefault(p => p.Usable && Same(p.Folder, top));
            if (ps is null) return null;
            ids.Add(ps.Id);
        }
        return ids;
    }

    // ---- The action's downloads go first ------------------------------------------------------

    private readonly PriorityLane priority = new();
    // The records a window action's pass is moving now: their downloads go first.
    private readonly HashSet<FileState> firstStates = new(ReferenceEqualityComparer.Instance);

    // How long a background download holds its writes at a time: under the stall clock, so a
    // held download is never taken for a stalled one.
    private TimeSpan HoldLongest
    {
        get
        {
            var half = deps.Blobs.StallAfter / 2;
            return half < MaxHold ? half : MaxHold;
        }
    }

    private static readonly TimeSpan MaxHold = TimeSpan.FromSeconds(20);

    // Background downloads holding their writes for an action's, since this start (tests).
    internal int BackgroundHolds => priority.Holds;

    // A unit of a window action's pass: its downloads go first.
    private async Task RunFirstAsync(List<Planned> unit, CancellationToken ct)
    {
        foreach (var planned in unit) firstStates.Add(planned.State);
        try { await RunUnitAsync(unit, ct); }
        finally { foreach (var planned in unit) firstStates.Remove(planned.State); }
    }

    // Where a download writes: straight into its staging copy when it goes first, or through a
    // stream that holds its writes while a first one runs.
    private Stream DownloadTarget(Stream staging, bool first) => first ? staging : new HeldStream(staging, priority, HoldLongest);
}

// Window actions' downloads in flight now. A background download asks WaitAsync before each write
// and waits while one runs (at most `longest` at a time).
internal sealed class PriorityLane
{
    private readonly object gate = new();
    private int active;
    private int holds;
    private TaskCompletionSource clear = Done();

    internal int Holds => Volatile.Read(ref holds);
    internal bool Busy { get { lock (gate) return active > 0; } }

    private static TaskCompletionSource Done()
    {
        var done = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        done.SetResult();
        return done;
    }

    internal IDisposable Enter()
    {
        lock (gate)
        {
            if (active++ == 0) clear = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        }
        return new Exit(this);
    }

    private void Leave()
    {
        TaskCompletionSource? done = null;
        lock (gate)
        {
            if (--active == 0) done = clear;
        }
        done?.TrySetResult();
    }

    internal async ValueTask WaitAsync(TimeSpan longest, CancellationToken ct)
    {
        Task wait;
        lock (gate)
        {
            if (active == 0) return;
            wait = clear.Task;
        }
        Interlocked.Increment(ref holds);
        try { await wait.WaitAsync(longest, ct); }
        catch (TimeoutException) { }
    }

    private sealed class Exit(PriorityLane lane) : IDisposable
    {
        private int done;
        public void Dispose()
        {
            if (Interlocked.Exchange(ref done, 1) == 0) lane.Leave();
        }
    }
}

// A background download's staging copy: each write waits while a window action's download runs,
// so the background one stops reading from the network and the link is the action's. Everything
// else goes straight to the copy, which this stream never closes.
internal sealed class HeldStream(Stream inner, PriorityLane lane, TimeSpan longest) : Stream
{
    public override bool CanRead => inner.CanRead;
    public override bool CanSeek => inner.CanSeek;
    public override bool CanWrite => inner.CanWrite;
    public override long Length => inner.Length;
    public override long Position { get => inner.Position; set => inner.Position = value; }
    public override void Flush() => inner.Flush();
    public override Task FlushAsync(CancellationToken cancellationToken) => inner.FlushAsync(cancellationToken);
    public override int Read(byte[] buffer, int offset, int count) => inner.Read(buffer, offset, count);
    public override long Seek(long offset, SeekOrigin origin) => inner.Seek(offset, origin);
    public override void SetLength(long value) => inner.SetLength(value);
    public override void Write(byte[] buffer, int offset, int count) => inner.Write(buffer, offset, count);

    public override async ValueTask WriteAsync(ReadOnlyMemory<byte> buffer, CancellationToken cancellationToken = default)
    {
        await lane.WaitAsync(longest, cancellationToken);
        await inner.WriteAsync(buffer, cancellationToken);
    }

    public override Task WriteAsync(byte[] buffer, int offset, int count, CancellationToken cancellationToken)
        => WriteAsync(buffer.AsMemory(offset, count), cancellationToken).AsTask();
}
