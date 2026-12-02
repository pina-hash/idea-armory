using System.Diagnostics;
using System.Security.Principal;
using Armory.Client;
using Armory.Platform.Windows;
using Microsoft.Win32;

namespace Armory.Agent;

// HKCU\Software\Microsoft\Windows\CurrentVersion\Run "IDEA Armory" = "<exe>" --background.
internal static class StartupRegistration
{
    internal const string RunKey = @"Software\Microsoft\Windows\CurrentVersion\Run";
    internal const string ValueName = "IDEA Armory";

    internal static string Command(string exe) => "\"" + exe + "\" --background";

    internal static void Apply(bool enabled, string exe)
    {
        using var key = Registry.CurrentUser.CreateSubKey(RunKey, writable: true);
        if (enabled)
        {
            var wanted = Command(exe);
            if (!string.Equals(key.GetValue(ValueName) as string, wanted, StringComparison.OrdinalIgnoreCase))
                key.SetValue(ValueName, wanted, RegistryValueKind.String);
        }
        else if (key.GetValue(ValueName) is not null) key.DeleteValue(ValueName, throwOnMissingValue: false);
    }
}

// Windows' "Choose your app mode": AppsUseLightTheme 1 is light, 0 is dark.
internal static class WindowsTheme
{
    internal static bool AppsUseLightTheme()
    {
        try
        {
            using var key = Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Themes\Personalize");
            return key?.GetValue("AppsUseLightTheme") is not int value || value != 0;
        }
        catch (Exception error) when (error is System.Security.SecurityException or UnauthorizedAccessException or IOException or PlatformNotSupportedException) { return true; }
    }
}

// One agent per Windows user. A second launch asks the first to open its window and exits;
// --quit asks the first to exit cleanly. The events exist before the mutex is taken, so a
// signal from a second launch is never lost. 0.5.8: the first copy also says when its tray
// listens (-Ready) and when its window came up for a Show (-Shown), so a second launch knows
// whether it was answered and says so when it was not (SecondLaunch, never a silent exit).
internal sealed class SingleInstance : IInstance
{
    private readonly Mutex? mutex;
    private readonly EventWaitHandle show;
    private readonly EventWaitHandle quit;
    private readonly EventWaitHandle shown;
    private readonly EventWaitHandle ready;
    private bool owned;

    // A copy started elevated (for example by a setup run as administrator) owns names that
    // a normal launch may not open. That launch is not first, and has nothing to signal.
    private SingleInstance()
    {
        show = new EventWaitHandle(false, EventResetMode.AutoReset);
        quit = new EventWaitHandle(false, EventResetMode.AutoReset);
        shown = new EventWaitHandle(false, EventResetMode.AutoReset);
        ready = new EventWaitHandle(false, EventResetMode.ManualReset);
        owned = false;
        Reachable = false;
    }

    private SingleInstance(string name, TimeSpan wait)
    {
        show = new EventWaitHandle(false, EventResetMode.AutoReset, name + "-Show");
        quit = new EventWaitHandle(false, EventResetMode.AutoReset, name + "-Quit");
        // Already there when the copy that owns the guard is 0.5.8 or later (it makes its events
        // before the mutex); made here when it is older and will never answer on it.
        shown = new EventWaitHandle(false, EventResetMode.AutoReset, name + "-Shown", out var shownIsNew);
        ready = new EventWaitHandle(false, EventResetMode.ManualReset, name + "-Ready");
        mutex = new Mutex(true, name, out var created);
        if (!created)
        {
            try { owned = mutex.WaitOne(wait); }
            catch (AbandonedMutexException) { owned = true; }
        }
        else owned = true;
        Reachable = true;
        Acknowledges = !owned && !shownIsNew;
    }

    public bool IsFirst => owned;
    public bool Reachable { get; }
    public bool Acknowledges { get; }
    internal WaitHandle ShowSignal => show;
    internal WaitHandle QuitSignal => quit;

    internal static string Name(AgentPaths paths)
    {
        var user = WindowsIdentity.GetCurrent().User?.Value ?? Environment.UserName;
        return @"Local\IDEA-Armory-Agent-" + user + paths.InstanceSuffix;
    }

    // wait: how long to wait for a copy that is letting go of the guard (after the install
    // cleanup closed it); zero for an ordinary launch.
    internal static SingleInstance Acquire(AgentPaths paths, TimeSpan wait = default)
    {
        try { return new(Name(paths), wait); }
        catch (Exception error) when (error is UnauthorizedAccessException or WaitHandleCannotBeOpenedException) { return new(); }
    }

    public void SignalShow() => show.Set();

    public void AllowForeground() => ForegroundRights.AllowAnyone();

    // The first copy: its tray listens for Show and Quit now.
    internal void MarkReady()
    {
        try { ready.Set(); }
        catch (ObjectDisposedException) { }
    }

    // The first copy: a second launch's Show brought the window up.
    internal void Acknowledge()
    {
        try { shown.Set(); }
        catch (ObjectDisposedException) { }
    }

    public bool WaitReady(TimeSpan wait) => ready.WaitOne(wait);

    public bool WaitShown(TimeSpan wait) => shown.WaitOne(wait);

    // An auto-reset event stays set until a waiter takes it: still set means nobody took the
    // Show. Looking takes it, so it is set again at once for the running copy to find.
    public bool ShowTaken(TimeSpan wait)
    {
        var clock = Stopwatch.StartNew();
        while (true)
        {
            if (!show.WaitOne(0)) return true;
            show.Set();
            if (clock.Elapsed >= wait) return false;
            Thread.Sleep(100);
        }
    }


    // Asks a running agent to quit and waits for it to let go of the mutex. True when no
    // agent is running any more.
    internal static bool RequestQuit(AgentPaths paths, TimeSpan wait)
    {
        var name = Name(paths);
        Mutex? running;
        try { if (!Mutex.TryOpenExisting(name, out running)) return true; }
        catch (UnauthorizedAccessException) { return false; }
        using (running)
        {
            try
            {
                if (EventWaitHandle.TryOpenExisting(name + "-Quit", out var quit))
                    using (quit) quit.Set();
            }
            catch (UnauthorizedAccessException) { return false; }
            try
            {
                if (!running.WaitOne(wait)) return false;
            }
            catch (AbandonedMutexException) { }
            running.ReleaseMutex();
            return true;
        }
    }

    public void Dispose()
    {
        if (owned && mutex is not null)
        {
            try { mutex.ReleaseMutex(); }
            catch (ApplicationException) { }
            owned = false;
        }
        mutex?.Dispose();
        show.Dispose();
        quit.Dispose();
        shown.Dispose();
        ready.Dispose();
    }
}

// Opens URLs and Explorer. Only http/https URLs and validated vault paths ever reach a process.
internal static class Shell
{
    internal static bool IsWebUrl(Uri uri) => uri.IsAbsoluteUri && (uri.Scheme == Uri.UriSchemeHttps || uri.Scheme == Uri.UriSchemeHttp);

    internal static void OpenUrl(Uri uri)
    {
        if (!IsWebUrl(uri)) return;
        using var _ = Process.Start(new ProcessStartInfo(uri.AbsoluteUri) { UseShellExecute = true });
    }

    internal static void OpenFolder(string folder)
    {
        var start = new ProcessStartInfo(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Windows), "explorer.exe")) { UseShellExecute = false };
        start.ArgumentList.Add(Plain(folder));
        using var _ = Process.Start(start);
    }

    // explorer.exe /select,"<full path>". The path comes only from WindowsPaths.TryResolve of
    // a valid VaultPath, which cannot contain a quote.
    internal static void SelectInExplorer(string file)
    {
        var plain = Plain(file);
        if (plain.Contains('"', StringComparison.Ordinal)) throw new ArgumentException("Unexpected quote in a vault path.", nameof(file));
        var start = new ProcessStartInfo(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Windows), "explorer.exe"))
        {
            UseShellExecute = false,
            Arguments = "/select,\"" + plain + "\"",
        };
        using var _ = Process.Start(start);
    }

    // Explorer does not understand the \\?\ prefix WindowsPaths uses for disk access.
    internal static string Plain(string path)
    {
        if (path.StartsWith(@"\\?\UNC\", StringComparison.Ordinal)) return @"\\" + path[8..];
        return path.StartsWith(@"\\?\", StringComparison.Ordinal) ? path[4..] : path;
    }
}

// The sign-in opens in Google Chrome whenever it is installed (0.6.5): students are signed in to
// their school Google account there, while Windows' default browser on a lab computer is Edge,
// which made them sign in to Google a second time. No Chrome: the default browser, as before.
internal sealed class DefaultBrowserLauncher : IBrowserLauncher
{
    public void Open(Uri uri)
    {
        if (!Shell.IsWebUrl(uri)) throw new ArgumentException("Only web addresses open in the browser.", nameof(uri));
        if (ChromePath(File.Exists, RegisteredChrome, Environment.GetEnvironmentVariable) is { } chrome)
        {
            try
            {
                var start = new ProcessStartInfo(chrome) { UseShellExecute = false };
                start.ArgumentList.Add(uri.AbsoluteUri);
                using var _ = Process.Start(start);
                return;
            }
            catch (Exception error) when (error is System.ComponentModel.Win32Exception or InvalidOperationException or IOException) { }
        }
        Shell.OpenUrl(uri);
    }

    // Chrome's own App Paths entry first (where its installer says it is, per machine or per
    // user), then its usual folders. Only a chrome.exe that exists counts.
    internal static string? ChromePath(Func<string, bool> exists, Func<string?> registered, Func<string, string?> environment)
    {
        var candidates = new List<string?> { registered() };
        foreach (var root in new[] { "ProgramFiles", "ProgramFiles(x86)", "ProgramW6432", "LocalAppData" })
            if (environment(root) is { Length: > 0 } folder)
                candidates.Add(Path.Combine(folder, "Google", "Chrome", "Application", "chrome.exe"));
        foreach (var candidate in candidates)
        {
            if (string.IsNullOrWhiteSpace(candidate)) continue;
            var path = candidate.Trim().Trim('"');
            if (Path.IsPathFullyQualified(path) && Path.GetFileName(path).Equals("chrome.exe", StringComparison.OrdinalIgnoreCase) && exists(path)) return path;
        }
        return null;
    }

    private static string? RegisteredChrome()
    {
        if (!OperatingSystem.IsWindows()) return null;
        const string key = @"SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\chrome.exe";
        try
        {
            using var machine = Microsoft.Win32.Registry.LocalMachine.OpenSubKey(key);
            if (machine?.GetValue(null) is string found && found.Length > 0) return found;
            using var user = Microsoft.Win32.Registry.CurrentUser.OpenSubKey(key);
            return user?.GetValue(null) as string;
        }
        catch (Exception error) when (error is System.Security.SecurityException or IOException or UnauthorizedAccessException) { return null; }
    }
}

// Resolves a path sent by the page (vault-relative, or absolute under the vault root) to a
// file inside the vault, using Armory.Core.VaultPath and WindowsPaths.TryResolve only.
internal static class VaultLocator
{
    internal static bool TryResolve(string vaultRoot, string? requested, out string? file)
    {
        file = null;
        if (string.IsNullOrWhiteSpace(requested)) return false;
        var text = requested.Trim().Replace('/', '\\');
        var root = Path.TrimEndingDirectorySeparator(vaultRoot);
        if (text.StartsWith(root + "\\", StringComparison.OrdinalIgnoreCase)) text = text[(root.Length + 1)..];
        else if (Path.IsPathRooted(text)) return false;
        if (!Armory.Core.VaultPath.TryCreate(text, out var path, out _, root)) return false;
        if (Armory.Platform.Windows.VaultIgnore.IsIgnored(path.Value)) return false;
        try
        {
            var paths = new WindowsPaths(root);
            if (!paths.TryResolve(path, out var resolved, out _)) return false;
            file = resolved;
            return true;
        }
        catch (IOException) { return false; }
    }
}
