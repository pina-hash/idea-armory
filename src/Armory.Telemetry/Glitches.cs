using System.Globalization;

namespace Armory.Telemetry;

// The incident kinds, exactly as armory_submit_app_incident takes them
// (docs/agent/website-requests-v0.3.md, section 4b).
public static class GlitchKinds
{
    public const string Crash = "crash", SlowAction = "slowAction", SlowPass = "slowPass", RepeatedFailure = "repeatedFailure",
        RepairedCheckout = "repairedCheckout", ReadOnlyBroken = "readOnlyBroken", UserReport = "userReport",
        // 0.5.8: the cleanup of other Armory installs did not finish, and Armory opened anyway; and a
        // launch that found Armory already running but could not reach it, and said so. The site takes
        // any kind that is one word (idea-app 0233, armory_submit_app_incident).
        RetireFailed = "retireFailed", StartupBlocked = "startupBlocked", ServerOutage = "serverOutage",
        // 0.6.2: the server was never asked because this computer could not look up its name or had
        // no route to it (the lab's own network), a quieter note than an outage: at most one a day.
        ComputerNetwork = "computerNetwork";
    public static readonly IReadOnlyList<string> All = [Crash, SlowAction, SlowPass, RepeatedFailure, RepairedCheckout, ReadOnlyBroken, UserReport,
        RetireFailed, StartupBlocked, ServerOutage, ComputerNetwork];
}

// Something went wrong enough to keep: its kind, one plain sentence, and the event that showed it.
public sealed record Glitch(string Kind, string Summary, FlightEvent? Trigger);

// The glitch rules (docs/agent/TELEMETRY.md, "Triggers"). Each one is a pure function of the
// event in front of it (and, for repeated failures, of the failures before it).
public static class GlitchRules
{
    public const long SlowActionMs = 10_000;
    public const long SlowPassMs = 60_000;
    public const int RepeatedFailures = 3;
    public const int MaximumSummary = 500;

    // An exception nothing handled: the process, the window's thread or the engine's loop.
    public static Glitch? Crash(in FlightEvent e)
        => e.Kind == FlightKind.Exception && e.Fatal
            ? new(GlitchKinds.Crash, Clip($"Armory crashed in {e.Target ?? "an unknown place"}: {e.Name}: {e.Detail}"), e)
            : null;

    // A window action whose answer took more than 10 seconds.
    public static Glitch? SlowAction(in FlightEvent e)
        => e.Kind == FlightKind.WindowAction && e.Ms > SlowActionMs
            ? new(GlitchKinds.SlowAction, Clip($"The window waited {Seconds(e.Ms)} for {e.Name} ({Plural(e.Count, "target", "targets")}) to answer{(e.Ok ? "" : ", and it was refused")}."), e)
            : null;

    // A pass that took more than 60 seconds from start to end, unless the computer slept during
    // it (0.3.3: a 52 minute "pass" on IDEA-06 was the computer asleep, the clock counting on).
    // A pass that moved files is slow only past MovingPassMs: a long download's slices run about a
    // minute each by design (0.3.3 reported "61.8 s: 608 downloaded" as slow). Since 0.4.2 it is
    // judged by its work too: each file it moved gives it PerFileMs more, so a pass that moved
    // 3,000 files in five minutes (ten a second) is not slow, and one that moved 2 in five is.
    public const long MovingPassMs = 180_000;
    public const long PerFileMs = 250;
    public static long SlowPassLimitMs(int moved) => moved > 0 ? Math.Max(MovingPassMs, SlowPassMs + PerFileMs * moved) : SlowPassMs;
    public static Glitch? SlowPass(in FlightEvent e, bool slept = false)
        => e.Kind == FlightKind.PassEnd && e.Ms > SlowPassLimitMs(e.Count + e.Count2 + e.Count3) && !slept
            ? new(GlitchKinds.SlowPass, Clip($"A {e.Name} pass took {Seconds(e.Ms)}{(e.Ok ? "" : " and failed")}: {e.Count:N0} downloaded, {e.Count2:N0} uploaded, " +
                $"{e.Count3:N0} kept copies, {e.Count4:N0} refused."), e)
            : null;

    public static Glitch? RepairedCheckout(in FlightEvent e)
        => e.Kind == FlightKind.RepairedCheckout
            ? new(GlitchKinds.RepairedCheckout, Clip($"The check out of {e.Target} had no record on this computer, and Armory repaired it."), e)
            : null;

    public static Glitch? ReadOnlyBroken(in FlightEvent e)
        => e.Kind == FlightKind.ReadOnlyBroken
            ? new(GlitchKinds.ReadOnlyBroken, Clip($"{e.Target} was writable though it should have been read-only, and Armory made it read-only again."), e)
            : null;

    public static Glitch RepeatedFailure(in FlightEvent e, int times)
        => new(GlitchKinds.RepeatedFailure, Clip($"{e.Target} failed {times} times in a row, the last with {e.Name}: {e.Detail}"), e);

    // The run before this one ended without saying "stopped" (a stack overflow, a native crash,
    // the power): found at the next start from the log and the last flight.
    public static Glitch PreviousRunEnded(string lastLine, string? why = null)
        => new(GlitchKinds.Crash, Clip("The previous run ended unexpectedly. " + (why is null ? "" : why + " ") + "Its last log line was: " + lastLine), null);

    // 0.5.8: the cleanup of other Armory installs (InstallRetirement) failed or gave way; Armory
    // opened anyway. detail is the reason as the audit says it.
    public static Glitch RetireFailed(string detail)
        => new(GlitchKinds.RetireFailed, Clip("Armory opened, but the cleanup of other Armory installs did not finish: " + detail), null);

    // 0.5.8: a launch found Armory already running for this Windows account and could not reach it,
    // and told the person so instead of leaving without a word.
    public static Glitch StartupBlocked(string detail)
        => new(GlitchKinds.StartupBlocked, Clip("A launch found Armory already running but could not reach it: " + detail), null);

    public static Glitch UserReport(string kind, string body)
        => new(GlitchKinds.UserReport, Clip($"Reported from the window ({kind}): {body.ReplaceLineEndings(" ").Trim()}"), null);

    public static string Clip(string text)
    {
        text = text.ReplaceLineEndings(" ");
        return text.Length <= MaximumSummary ? text : text[..(MaximumSummary - 3)] + "...";
    }

    private static string Seconds(long ms) => (ms / 1000.0).ToString("0.0", CultureInfo.InvariantCulture) + " s";
    private static string Plural(int n, string one, string many) => n.ToString("N0", CultureInfo.InvariantCulture) + " " + (n == 1 ? one : many);
}

// The same file failing again and again: three failures with no success of that file between
// them is one glitch, and the count starts again after it.
public sealed class RepeatedFailureRule
{
    private readonly Dictionary<string, int> failures = new(StringComparer.OrdinalIgnoreCase);

    public int Tracked => failures.Count;

    // Returns how many times in a row the file has failed when that reaches the limit, else 0.
    public int Failed(string path)
    {
        var times = failures.GetValueOrDefault(path) + 1;
        if (times >= GlitchRules.RepeatedFailures)
        {
            failures.Remove(path);
            return times;
        }
        failures[path] = times;
        // A runaway list of paths never grows without bound: the oldest counts are forgotten.
        if (failures.Count > 10_000) failures.Clear();
        return 0;
    }

    public void Succeeded(string path) => failures.Remove(path);
}

// Runs every rule on the events the recorder hands its observer. Thread safe: events come from
// the engine's thread, the window's thread and the network's.
//
// serverOutage (0.6.1): ~250 of 0.6.0's outage incidents were lab computers waking from sleep.
// They sleep and wake about every 30 minutes, and for a few seconds after each wake Windows
// answers "No such host is known". An outage is now an incident only when the server stayed
// unreachable for OutageConfirmAfter, measured from the later of the first failure and the
// last time the computer woke or its network came back, with every failure in that span seen
// while the computer was awake and on a network. So the first failure is never one, a failure
// right after a wake is never one, and time the computer slept never counts: a gap of more
// than OutageLongestGap between two failures (a wake the host never heard) starts it again.
//
// 0.6.2: a pass that failed only because this computer could not look up the server's name or
// had no route to it (FlightRecorder.ThisComputer on its availability event: no call reached the
// server) says nothing about the server. Every 0.6.1 outage incident was that kind (f17b6d52: each
// call failed in 1 to 4 ms right after a start, with "No such host is known" for github.com too;
// the Nov 24 three were saved at 03:44 UTC on two computers at once and sent the next morning).
// Such a span counts like time without a network, and once it has lasted ComputerNetworkAfter it
// is a computerNetwork note, never a serverOutage.
public sealed class GlitchDetector
{
    public static readonly TimeSpan OutageConfirmAfter = TimeSpan.FromMinutes(3);
    public static readonly TimeSpan ComputerNetworkAfter = TimeSpan.FromMinutes(15);
    public static readonly TimeSpan OutageLongestGap = TimeSpan.FromMinutes(10);
    // The power events the host records for the network (FlightRecorder.Power).
    public const string NetworkUp = "networkUp", NetworkDown = "networkDown";
    private readonly object gate = new();
    private readonly RepeatedFailureRule repeated = new();
    private readonly TimeProvider clock;
    // The computer slept or woke since the pass that is running started (a power event).
    private bool sleptDuringPass;
    // This outage was reported (here or, initiallyOffline, by an earlier run) and has not ended.
    private bool outageReported;
    // The server did not answer the last time it was asked, and since when (a flight timestamp,
    // measured from the last wake: see above), and when it last failed.
    private long? failingSince;
    private long lastFailure;
    // Asleep (a suspend not yet followed by a wake), and whether Windows says there is a network.
    private bool asleep;
    private bool network = true;
    // This computer's own network has failed every look since (a flight timestamp), and when it
    // last did; and whether that span was already noted.
    private long? localSince;
    private long lastLocal;
    private bool localNoted;

    public GlitchDetector(bool initiallyOffline = false, TimeProvider? clock = null)
    {
        outageReported = initiallyOffline;
        this.clock = clock ?? TimeProvider.System;
    }

    // An outage was reported and has not ended (the incident files keep this across restarts).
    public bool OutageReported { get { lock (gate) return outageReported; } }

    public Glitch? Inspect(in FlightEvent e)
    {
        switch (e.Kind)
        {
            case FlightKind.ServerAvailability:
                lock (gate) return Availability(e);
            case FlightKind.Exception: return GlitchRules.Crash(e);
            case FlightKind.WindowAction:
                lock (gate) return Failing ? null : GlitchRules.SlowAction(e);
            case FlightKind.PassStart:
                // 0.6.5 (dea68d90, IDEA-06, Dec 2): a pass that starts between "going to sleep" and
                // the wake (the engine ran once more as Windows suspended it) slept from its start,
                // and Windows may deliver the wake only after that pass has ended.
                lock (gate) sleptDuringPass = asleep;
                return null;
            case FlightKind.Power:
                lock (gate) PowerChanged(e);
                return null;
            case FlightKind.PassEnd:
                bool slept;
                lock (gate) { if (Failing) return null; slept = sleptDuringPass || asleep; }
                return GlitchRules.SlowPass(e, slept);
            case FlightKind.RepairedCheckout: return GlitchRules.RepairedCheckout(e);
            case FlightKind.ReadOnlyBroken: return GlitchRules.ReadOnlyBroken(e);
            case FlightKind.FileFailed when e.Target is { } failed:
                int times;
                lock (gate) times = repeated.Failed(failed);
                return times > 0 ? GlitchRules.RepeatedFailure(e, times) : null;
            case FlightKind.FileRecovered when e.Target is { } recovered:
                lock (gate) repeated.Succeeded(recovered);
                return null;
            default: return null;
        }
    }

    // Slow passes and slow window actions while the server does not answer are the outage's,
    // never incidents of their own.
    private bool Failing => outageReported || failingSince is not null;

    private void PowerChanged(in FlightEvent e)
    {
        sleptDuringPass = true;
        switch (e.Name)
        {
            case "suspend": asleep = true; break;
            case NetworkDown: network = false; break;
            case NetworkUp: network = true; asleep = false; break;
            default: asleep = false; break; // resume, or the watch's "frozen": awake again
        }
        // Whatever failed before this does not count toward an outage after it.
        if (failingSince is not null) failingSince = e.Timestamp;
    }

    private Glitch? Availability(in FlightEvent e)
    {
        if (e.Ok)
        {
            outageReported = false;
            failingSince = null;
            localSince = null;
            localNoted = false;
            return null;
        }
        if (e.Detail == FlightRecorder.ThisComputer)
        {
            // The server was never asked: what failed before this is not the server's either.
            if (failingSince is not null) failingSince = e.Timestamp;
            return LocalFailure(e);
        }
        localSince = null;
        if (outageReported) return null;
        // Asleep or with no network, a failure says nothing about the server.
        if (asleep || !network)
        {
            failingSince = e.Timestamp;
            lastFailure = e.Timestamp;
            return null;
        }
        if (failingSince is not { } since || clock.GetElapsedTime(lastFailure, e.Timestamp) > OutageLongestGap)
        {
            failingSince = e.Timestamp;
            lastFailure = e.Timestamp;
            return null;
        }
        lastFailure = e.Timestamp;
        var lasted = clock.GetElapsedTime(since, e.Timestamp);
        if (lasted < OutageConfirmAfter) return null;
        outageReported = true;
        return new(GlitchKinds.ServerOutage,
            $"Armory could not reach the server for {Minutes(lasted)} while this computer was awake and on a network. Work stays safe here while it retries with longer waits.", e);
    }

    private Glitch? LocalFailure(in FlightEvent e)
    {
        if (asleep || !network || localSince is not { } since || clock.GetElapsedTime(lastLocal, e.Timestamp) > OutageLongestGap)
        {
            localSince = e.Timestamp;
            lastLocal = e.Timestamp;
            return null;
        }
        lastLocal = e.Timestamp;
        var lasted = clock.GetElapsedTime(since, e.Timestamp);
        if (localNoted || lasted < ComputerNetworkAfter) return null;
        localNoted = true;
        return new(GlitchKinds.ComputerNetwork,
            $"This computer could not look up the server or find a route to it for {Minutes(lasted)}, so the server was never asked. This is this computer's network, not a server outage. Work stays safe here.", e);
    }

    private static string Minutes(TimeSpan span)
    {
        var minutes = (int)Math.Floor(span.TotalMinutes);
        return minutes == 1 ? "1 minute" : minutes.ToString(CultureInfo.InvariantCulture) + " minutes";
    }
}

// At most one incident per kind per 10 minutes on this computer. A user's own report is never
// held back.
public sealed class IncidentThrottle
{
    public static readonly TimeSpan Window = TimeSpan.FromMinutes(10);
    // A note about this computer's own network is at most one a day.
    public static TimeSpan WindowOf(string kind) => kind == GlitchKinds.ComputerNetwork ? TimeSpan.FromDays(1) : Window;
    private readonly Dictionary<string, DateTimeOffset> last = new(StringComparer.Ordinal);
    private readonly object gate = new();

    // An incident of this kind saved at this time (by an earlier run, read from the files).
    public void Seed(string kind, DateTimeOffset at)
    {
        lock (gate) if (!last.TryGetValue(kind, out var known) || at > known) last[kind] = at;
    }

    public bool TryAdmit(string kind, DateTimeOffset now)
    {
        if (kind == GlitchKinds.UserReport) return true;
        lock (gate)
        {
            if (last.TryGetValue(kind, out var at) && now - at < WindowOf(kind) && now >= at) return false;
            last[kind] = now;
            return true;
        }
    }
}
