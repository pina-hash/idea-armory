using System.Diagnostics;
using System.Runtime.Versioning;
using Microsoft.Win32;
using Velopack;
using Velopack.Sources;

namespace Armory.Agent;

// Armory updates itself (0.4.0, Velopack; docs/agent/INSTALL.md "Updates" and the README's
// "Publishing a release"). Every copy installed by IDEA-Armory-Setup (Velopack's setup, per user,
// %LOCALAPPDATA%\IDEAArmory\current\IdeaArmory.exe) looks for a newer release on GitHub when it
// starts and every few hours after, downloads it in the background, and the next start runs it:
// no reinstall, no administrator, no paid code signing (an update is never a downloaded .exe a
// person opens, so SmartScreen never asks). A copy from the 0.4.0 flash drive or the older
// IDEA-Armory-Setup (Inno Setup, %LOCALAPPDATA%\Programs\IDEA Armory) moves itself onto the
// updating install the first time it finds a newer release: it downloads IDEA-Armory-Setup and
// runs it silently, and that setup retires the old copy (LegacyInstall). Copies older than 0.4.0
// have none of this: each needs 0.4.0 installed once, by hand.
//
// The feed is GitHub's "latest release" download address, never the GitHub API, so every lab
// computer behind the school's one address can look as often as it likes (the API allows 60
// unsigned calls an hour per address).
internal static class Updates
{
    internal const string PackId = "IDEAArmory";
    internal const string Repository = "https://github.com/pina-hash/idea-armory";
    internal static readonly Uri Feed = new(Repository + "/releases/latest/download/");
    // Velopack names its setup <packId>-win-Setup.exe.
    internal const string SetupName = PackId + "-win-Setup.exe";
    internal static readonly TimeSpan FirstLook = TimeSpan.FromMinutes(1), LookEvery = TimeSpan.FromHours(4);

    // A school computer may have no network at sign-in. A failed first look must not cost
    // the rest of a class period. Success returns to the ordinary four-hour schedule.
    internal static TimeSpan NextLook(int failedLooks) => failedLooks switch
    {
        <= 0 => LookEvery,
        1 => TimeSpan.FromMinutes(1),
        2 => TimeSpan.FromMinutes(5),
        3 => TimeSpan.FromMinutes(15),
        4 => TimeSpan.FromHours(1),
        _ => LookEvery,
    };

    // 0.6.1: the lab computers sleep and wake about every 30 minutes, and for a few seconds after
    // each wake Windows answers "No such host is known". A look that fails within ResumeGrace of
    // a wake is tried again after ResumeRetry and is not counted as a failed look. A wake after a
    // failed look looks again ResumeLook later instead of waiting out the long wait.
    internal static readonly TimeSpan ResumeGrace = TimeSpan.FromMinutes(2), ResumeRetry = TimeSpan.FromSeconds(20), ResumeLook = TimeSpan.FromSeconds(30);

    // After a failed look: how many failed looks count now, and when the next look is.
    internal static (int FailedLooks, TimeSpan Next) AfterFailure(int failedLooks, TimeSpan? sinceWake)
    {
        if (sinceWake is { } since && since >= TimeSpan.Zero && since < ResumeGrace) return (failedLooks, ResumeRetry);
        var failed = Math.Min(failedLooks + 1, 5);
        return (failed, NextLook(failed));
    }

    // Before anything else in Main: Velopack's install, update and uninstall steps run here and
    // exit; a downloaded update is applied here, at start, and the new version starts instead.
    // Velopack's own hook launches (install, update, obsolete, uninstall): no person is looking,
    // so a startup problem in one is written down and never shown (0.5.8, StartupGuard).
    internal static bool IsInstallerStep(IReadOnlyList<string> args)
        => args.Count > 0 && args[0].Trim().ToLowerInvariant() is "--veloapp-install" or "--veloapp-updated" or "--veloapp-obsolete" or "--veloapp-uninstall";

    internal static void RunInstallerSteps(string[] args, bool applyDownloaded)
    {
        if (!OperatingSystem.IsWindows()) return;
        VelopackApp.Build()
            .SetArgs(args)
            .SetAppUserModelId(ShellIdentity.AppId)
            .SetAutoApplyOnStartup(applyDownloaded)
            .OnAfterInstallFastCallback(_ => AfterInstall())
            .OnAfterUpdateFastCallback(version => AfterUpdate(version.ToString()))
            .OnBeforeUninstallFastCallback(_ => BeforeUninstall())
            .Run();
    }

    // Keep the installer hook fast. The worker runs retirement and repairs registrations after
    // the installer exits; ordinary startup runs that same reconciliation once its window is up
    // (0.5.8, InstallRetirement.Run).
    [SupportedOSPlatform("windows")]
    private static void AfterInstall() => InstallRetirement.FinishAfterUpdaterExits();

    // Updated: the log says so first (AgentLog.UpdatedLine), so the next start knows the older copy
    // was stopped by the update and not by a crash; then the same steps as an install.
    [SupportedOSPlatform("windows")]
    private static void AfterUpdate(string version)
    {
        var paths = AgentPaths.Resolve();
        new AgentLog(paths.LogFile, paths.CrashFile).Info(UpdatedLineFor(version));
        // Velopack 1.2.161 rewrites shortcuts and extracts the root stub AFTER this hook.
        // Repair after its process exits, including when --norestart leaves Armory closed.
        InstallRetirement.FinishAfterUpdaterExits();
    }

    [SupportedOSPlatform("windows")]
    internal static int FinishUpdate() => InstallRetirement.Run(AgentPaths.Resolve()).Ok ? 0 : 1;

    // The line the new version writes once it is in place (AgentLog.EndOf reads it).
    internal static string UpdatedLineFor(string version) => AgentLog.UpdatedLine + version;

    // Uninstalled: what Armory registered for this account goes. The vault and its files never do.
    [SupportedOSPlatform("windows")]
    private static void BeforeUninstall()
    {
        var log = SetupLog();
        try
        {
            StartupRegistration.Apply(false, Environment.ProcessPath ?? "");
            ShellVerbs.Remove();
            using var classes = Registry.CurrentUser.CreateSubKey(ShellVerbs.ClassesKey, writable: true);
            classes.DeleteSubKeyTree(ShellIdentity.AppIdKey, throwOnMissingSubKey: false);
            classes.DeleteSubKeyTree(ShellIdentity.SchemeKey, throwOnMissingSubKey: false);
            log("uninstalled: the sign-in start entry, the right-click items and the notification registration were removed; the vault was left as it is");
        }
        catch (Exception error) when (error is IOException or UnauthorizedAccessException or System.Security.SecurityException or InvalidOperationException)
        { log("uninstall step: " + error.Message); }
    }

    private static Action<string> SetupLog()
    {
        var paths = AgentPaths.Resolve();
        var log = new AgentLog(paths.LogFile, paths.CrashFile);
        return line => log.Info("updates: " + line);
    }

    // A copy Velopack installed: <root>\current\IdeaArmory.exe with <root>\Update.exe beside
    // current. Windows paths, read the same on every host.
    internal static bool IsVelopackCopy(string? processPath, Func<string, bool> fileExists)
    {
        if (string.IsNullOrEmpty(processPath)) return false;
        var path = processPath.Replace('/', '\\');
        var cut = path.LastIndexOf('\\');
        if (cut <= 0 || !path[(cut + 1)..].Equals("IdeaArmory.exe", StringComparison.OrdinalIgnoreCase)) return false;
        var folder = path[..cut];
        var up = folder.LastIndexOf('\\');
        if (up <= 0 || !folder[(up + 1)..].Equals("current", StringComparison.OrdinalIgnoreCase)) return false;
        return fileExists(folder[..up] + @"\Update.exe");
    }

    // "0.4.1" (or "0.4.1-beta"): its released numbers, or null. Releases are only ever numbers.
    internal static Version? Release(string? version)
    {
        if (string.IsNullOrWhiteSpace(version)) return null;
        var plain = version.Split('-', '+')[0];
        return Version.TryParse(plain, out var v) ? new Version(v.Major, v.Minor, Math.Max(v.Build, 0)) : null;
    }

    // 0.6.2: a look that has not ended after LookLimit is given up (DESKTOP-L000861 ran 0.6.0 from
    // Nov 18 to Nov 30: its last look logged "0.6.0 is the newest" on Nov 18 and no look ever logged
    // again, which is a look that never ended holding the only turn; the timer is set again only
    // when a look ends).
    internal static readonly TimeSpan LookLimit = TimeSpan.FromMinutes(20);

    // 0.6.2: a lab computer sleeps and wakes but never quits Armory, so "the next time Armory opens"
    // never came (DESKTOP-L000861 and others stayed on 0.6.0 for 11 days with 0.6.1 released). A
    // downloaded update now restarts Armory by itself once nobody is using it: ready for at least
    // RestartAfterReady, the window not up, SolidWorks not running, nothing moving and nothing
    // waiting to be sent, not paused and not quitting. Armory is closed for a few seconds and opens
    // again in the background, as it does at sign-in.
    internal static readonly TimeSpan RestartAfterReady = TimeSpan.FromMinutes(10), RestartCheckEvery = TimeSpan.FromMinutes(5);

    internal sealed record RestartState(TimeSpan ReadyFor, bool WindowShowing, bool SolidWorksRunning, bool Moving, int Waiting, bool Paused, bool Quitting);

    internal static bool RestartNow(RestartState s)
        => s.ReadyFor >= RestartAfterReady && !s.WindowShowing && !s.SolidWorksRunning && !s.Moving && s.Waiting == 0 && !s.Paused && !s.Quitting;

    // Smaller than this is not a setup (a Velopack setup is tens of megabytes): an error page or a cut-off body.
    internal const long SmallestSetup = 1024 * 1024;

    // A download that lands whole or not at all: it is written beside the target as .part, its
    // length checked against what the server said (and against SmallestSetup), and only then moved
    // over the target. A cut-off download leaves no half setup behind for a silent run to start
    // (an old copy's move onto the updating install runs whatever file is at the target).
    internal static async Task DownloadWholeAsync(HttpClient http, Uri from, string target, CancellationToken ct, long smallest = SmallestSetup)
    {
        var part = target + ".part";
        try
        {
            using var response = await http.GetAsync(from, HttpCompletionOption.ResponseHeadersRead, ct).ConfigureAwait(false);
            response.EnsureSuccessStatusCode();
            var announced = response.Content.Headers.ContentLength;
            long written;
            await using (var source = await response.Content.ReadAsStreamAsync(ct).ConfigureAwait(false))
            await using (var file = new FileStream(part, FileMode.Create, FileAccess.Write, FileShare.None))
            {
                await source.CopyToAsync(file, ct).ConfigureAwait(false);
                await file.FlushAsync(ct).ConfigureAwait(false);
                written = file.Length;
            }
            if (announced is { } expected && written != expected)
                throw new IOException($"the download was cut off ({written:N0} of {expected:N0} bytes)");
            if (written < smallest)
                throw new IOException($"the download is too small to be a setup ({written:N0} bytes)");
            File.Move(part, target, overwrite: true);
        }
        finally
        {
            try { if (File.Exists(part)) File.Delete(part); }
            catch (Exception error) when (error is IOException or UnauthorizedAccessException) { }
        }
    }

    // What the updater says, in the log and the tray, for the version it found.
    internal static string ReadyWords(string version) => $"Armory {version} is ready. It starts by itself the next time nobody is using Armory.";
    internal static string MovingWords(string version) => $"Armory {version} is installing. Armory closes for a moment, then opens again by itself or at your next sign-in.";
}

// The looks for a newer release, while Armory runs. Never throws; every failure waits for the next look.
internal sealed class Updater : IDisposable
{
    private readonly AgentLog log;
    private readonly AgentPaths paths;
    private readonly Action<string>? ready;
    private System.Threading.Timer? timer;
    private int looking;
    private int failedLooks;
    private int disposed;
    // Environment.TickCount64 when the computer last woke (it counts sleep), or long.MinValue.
    private long wokeAt = long.MinValue;
    private UpdateManager? manager;

    // ready: the tray's words once an update waits for the next start.
    internal Updater(AgentLog log, AgentPaths paths, Action<string>? ready = null)
    {
        this.log = log;
        this.paths = paths;
        this.ready = ready;
    }

    // The downloaded release that the next start runs, if any, and since when (TickCount64).
    internal string? Waiting { get; private set; }
    internal long WaitingSince { get; private set; }

    internal void Start()
    {
        if (!OperatingSystem.IsWindows() || paths.IsOverridden) return;
        timer = new System.Threading.Timer(_ => _ = LookAsync(), null, Updates.FirstLook, Timeout.InfiniteTimeSpan);
    }

    internal async Task LookAsync()
    {
        if (Interlocked.Exchange(ref looking, 1) == 1) return;
        TimeSpan? next = null;
        try
        {
            var exe = Environment.ProcessPath;
            Task look = Updates.IsVelopackCopy(exe, File.Exists) ? UpdateInPlaceAsync()
                : ShellIdentity.IsInstalledCopy(paths) ? MoveOntoUpdatingInstallAsync() : Task.CompletedTask;
            if (await Task.WhenAny(look, Task.Delay(Updates.LookLimit)).ConfigureAwait(false) != look)
            {
                // Never awaited again: a fresh manager makes the next look, and its failure is observed.
                _ = look.ContinueWith(t => _ = t.Exception, TaskScheduler.Default);
                manager = null;
                throw new TimeoutException("the look did not end in " + Updates.LookLimit.TotalMinutes + " minutes and was given up");
            }
            await look.ConfigureAwait(false);
            // A developer's build or a test instance never updates.
            failedLooks = 0;
        }
        catch (Exception error) when (error is not OutOfMemoryException)
        {
            var woke = Volatile.Read(ref wokeAt);
            var (failed, wait) = Updates.AfterFailure(failedLooks, woke == long.MinValue ? null : TimeSpan.FromMilliseconds(Environment.TickCount64 - woke));
            failedLooks = failed;
            next = wait;
            log.Info("updates: the look for a new version failed (" + error.GetType().Name + ": " + error.Message + "); next look in " +
                (wait < TimeSpan.FromMinutes(1) ? wait.TotalSeconds + " seconds" : wait.TotalMinutes + " minutes"));
        }
        finally
        {
            Volatile.Write(ref looking, 0);
            if (Volatile.Read(ref disposed) == 0)
            {
                try { timer?.Change(next ?? Updates.NextLook(failedLooks), Timeout.InfiniteTimeSpan); }
                catch (ObjectDisposedException) { }
            }
        }
    }

    // The computer woke. After a failed look, look again soon instead of waiting out its long wait.
    internal void Resumed()
    {
        Volatile.Write(ref wokeAt, Environment.TickCount64);
        if (failedLooks == 0 || Volatile.Read(ref disposed) != 0) return;
        try { timer?.Change(Updates.ResumeLook, Timeout.InfiniteTimeSpan); }
        catch (ObjectDisposedException) { }
    }

    private async Task UpdateInPlaceAsync()
    {
        manager ??= new UpdateManager(new SimpleWebSource(Updates.Feed));
        if (!manager.IsInstalled) return;
        if (manager.UpdatePendingRestart is { } pending)
        {
            Ready(pending.Version.ToString());
            return;
        }
        var found = await manager.CheckForUpdatesAsync().ConfigureAwait(false);
        if (found is null)
        {
            log.Info("updates: Armory " + AgentPaths.Version + " is the newest");
            return;
        }
        var version = found.TargetFullRelease.Version.ToString();
        log.Info("updates: downloading Armory " + version);
        await manager.DownloadUpdatesAsync(found).ConfigureAwait(false);
        Ready(version);
    }

    private void Ready(string version)
    {
        if (Waiting == version) return;
        Waiting = version;
        WaitingSince = Environment.TickCount64;
        log.Info("updates: " + Updates.ReadyWords(version));
        ready?.Invoke(Updates.ReadyWords(version));
    }

    // Quitting with an update downloaded: it is applied as soon as this process ends, so the next
    // start is quick. (Windows ending the session skips this; the next start applies it then.)
    // restart (0.6.2): Armory closed itself to update while nobody used it, so the new version opens
    // again in the background (Velopack starts it with the same arguments).
    internal void ApplyOnQuit(bool restart = false)
    {
        if (manager is not { IsInstalled: true } m || m.UpdatePendingRestart is not { } pending) return;
        try
        {
            m.WaitExitThenApplyUpdates(pending, silent: true, restart: restart, restart ? ["--background"] : []);
            log.Info("updates: Armory " + pending.Version + " is applied as Armory closes" + (restart ? ", and it opens again in the background" : ""));
        }
        catch (Exception error) when (error is not OutOfMemoryException) { log.Info("updates: could not apply it at quit (" + error.Message + "); the next start does"); }
    }

    // A copy installed the old way (flash drive or the Inno Setup installer): when the latest
    // release is newer, its setup is downloaded and run silently; it closes this copy, installs
    // the updating one, retires this one and starts the new one.
    private async Task MoveOntoUpdatingInstallAsync()
    {
        using var http = AgentHost.Http(TimeSpan.FromMinutes(10));
        var feed = await http.GetStringAsync(new Uri(Updates.Feed, "releases.win.json")).ConfigureAwait(false);
        var latest = VelopackAssetFeed.FromJson(feed).Assets
            .Where(a => a.PackageId.Equals(Updates.PackId, StringComparison.OrdinalIgnoreCase))
            .Select(a => Updates.Release(a.Version?.ToString())).Where(v => v is not null).Max();
        if (latest is null || Updates.Release(AgentPaths.Version) is not { } mine || latest <= mine) return;
        var setup = Path.Combine(Path.GetTempPath(), "IDEA Armory update", Updates.SetupName);
        Directory.CreateDirectory(Path.GetDirectoryName(setup)!);
        log.Info("updates: downloading " + Updates.SetupName + " for Armory " + latest + ", to move onto the install that updates itself");
        await Updates.DownloadWholeAsync(http, new Uri(Updates.Feed, Updates.SetupName), setup, CancellationToken.None).ConfigureAwait(false);
        log.Info("updates: " + Updates.MovingWords(latest.ToString()));
        ready?.Invoke(Updates.MovingWords(latest.ToString()));
        Process.Start(new ProcessStartInfo(setup, "--silent") { UseShellExecute = false });
    }

    public void Dispose() { Volatile.Write(ref disposed, 1); timer?.Dispose(); }
}

// Historical identities retained as a regression contract. Retirement discovers their actual
// scopes and locations in Retire.ps1, rather than blindly deleting these keys in HKCU.
internal static class LegacyInstall
{
    // The Apps entries of the flash drive and of the Inno Setup installer.
    internal static readonly string[] UninstallKeys =
    [
        @"Software\Microsoft\Windows\CurrentVersion\Uninstall\IDEA Armory",
        @"Software\Microsoft\Windows\CurrentVersion\Uninstall\{28A1D010-82E3-4294-9676-83AC0AA1F5D3}_is1",
    ];
}
