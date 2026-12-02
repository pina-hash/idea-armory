using Armory.Agent;

namespace Armory.Agent.Tests;

// The sign-in opens in Chrome when it is installed (0.6.5): Windows' default on a lab computer
// is Edge, where students are not signed in to their school Google account.
public sealed class ChromeFirstTests
{
    private static readonly Dictionary<string, string> Lab = new()
    {
        ["ProgramFiles"] = @"C:\Program Files",
        ["ProgramFiles(x86)"] = @"C:\Program Files (x86)",
        ["LocalAppData"] = @"C:\Users\IDEA\AppData\Local",
    };

    private static string? Env(string name) => Lab.GetValueOrDefault(name);

    [Fact]
    public void Chrome_is_found_where_it_is_installed_and_the_default_browser_is_used_without_it()
    {
        if (!OperatingSystem.IsWindows()) return; // Windows paths: Path.IsPathFullyQualified reads them on Windows only
        var machine = @"C:\Program Files\Google\Chrome\Application\chrome.exe";
        var user = @"C:\Users\IDEA\AppData\Local\Google\Chrome\Application\chrome.exe";
        Assert.Equal(machine, DefaultBrowserLauncher.ChromePath(p => p == machine, () => null, Env));
        Assert.Equal(user, DefaultBrowserLauncher.ChromePath(p => p == user, () => null, Env));
        // The App Paths entry wins, quoted or not.
        var registered = @"D:\Apps\Chrome\chrome.exe";
        Assert.Equal(registered, DefaultBrowserLauncher.ChromePath(p => p == registered || p == machine, () => "\"" + registered + "\"", Env));
        // No Chrome anywhere, or a registered path that is gone or is not chrome.exe: the default browser.
        Assert.Null(DefaultBrowserLauncher.ChromePath(_ => false, () => registered, Env));
        Assert.Null(DefaultBrowserLauncher.ChromePath(p => p == @"C:\Windows\notepad.exe", () => @"C:\Windows\notepad.exe", Env));
        Assert.Null(DefaultBrowserLauncher.ChromePath(_ => true, () => "chrome.exe", _ => null));
    }

    [Fact]
    public void Only_a_full_path_to_chrome_exe_counts_on_any_system()
    {
        var anywhere = Path.Combine(Path.GetTempPath(), "Google", "Chrome", "Application", "chrome.exe");
        Assert.Equal(anywhere, DefaultBrowserLauncher.ChromePath(p => p == anywhere, () => anywhere, _ => null));
        Assert.Null(DefaultBrowserLauncher.ChromePath(p => true, () => Path.Combine(Path.GetTempPath(), "msedge.exe"), _ => null));
        Assert.Null(DefaultBrowserLauncher.ChromePath(_ => true, () => null, _ => null));
    }
}
