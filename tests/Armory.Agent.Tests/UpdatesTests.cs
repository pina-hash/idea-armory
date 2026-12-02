namespace Armory.Agent.Tests;

// 0.4.0: Armory updates itself (Updates.cs). What decides where a copy came from, which versions
// are newer, and what the feed is, without Windows or the network.
public sealed class UpdatesTests
{
    [Fact]
    public void A_failed_look_retries_within_the_class_period_and_success_resets_the_wait()
    {
        Assert.Equal(new double[] { 240, 1, 5, 15, 60, 240, 240 }, Enumerable.Range(0, 7).Select(n => Updates.NextLook(n).TotalMinutes));
        Assert.Equal(Updates.LookEvery, Updates.NextLook(0));
    }

    // 0.6.1: a look that fails within two minutes of a wake (the network still coming back) is
    // tried again in 20 seconds and does not count; one later, or with no wake, counts as before.
    [Fact]
    public void A_look_that_fails_just_after_a_wake_is_retried_quietly()
    {
        Assert.Equal((0, Updates.ResumeRetry), Updates.AfterFailure(0, TimeSpan.FromSeconds(3)));
        Assert.Equal((2, Updates.ResumeRetry), Updates.AfterFailure(2, Updates.ResumeGrace - TimeSpan.FromSeconds(1)));
        Assert.Equal((1, Updates.NextLook(1)), Updates.AfterFailure(0, Updates.ResumeGrace));
        Assert.Equal((1, Updates.NextLook(1)), Updates.AfterFailure(0, null));
        Assert.Equal((5, Updates.NextLook(5)), Updates.AfterFailure(5, TimeSpan.FromHours(1)));
        Assert.Equal((1, Updates.NextLook(1)), Updates.AfterFailure(0, TimeSpan.FromSeconds(-1)));
        Assert.True(Updates.ResumeRetry < TimeSpan.FromMinutes(1));
    }

    [Fact]
    public void A_copy_Velopack_installed_is_known_by_its_current_folder_and_Update_exe()
    {
        var root = @"C:\Users\IDEA\AppData\Local\IDEAArmory";
        bool Exists(string path) => path.Equals(root + @"\Update.exe", StringComparison.OrdinalIgnoreCase);
        Assert.True(Updates.IsVelopackCopy(root + @"\current\IdeaArmory.exe", Exists));
        Assert.True(Updates.IsVelopackCopy(root.ToLowerInvariant() + @"\CURRENT\ideaarmory.exe", Exists));
        // The older install, a developer's build, another program, no Update.exe: not one.
        Assert.False(Updates.IsVelopackCopy(@"C:\Users\IDEA\AppData\Local\Programs\IDEA Armory\IdeaArmory.exe", Exists));
        Assert.False(Updates.IsVelopackCopy(@"C:\src\idea-armory\src\Armory.Agent\bin\Debug\IdeaArmory.exe", Exists));
        Assert.False(Updates.IsVelopackCopy(root + @"\current\ArmoryShell.exe", Exists));
        Assert.False(Updates.IsVelopackCopy(@"D:\Other\current\IdeaArmory.exe", Exists));
        Assert.False(Updates.IsVelopackCopy(null, Exists));
    }

    [Fact]
    public void Versions_compare_by_their_numbers()
    {
        Assert.Equal(new Version(0, 4, 1), Updates.Release("0.4.1"));
        Assert.Equal(new Version(0, 4, 1), Updates.Release("0.4.1-beta.2"));
        Assert.Equal(new Version(1, 0, 0), Updates.Release("1.0"));
        Assert.True(Updates.Release("0.4.10") > Updates.Release("0.4.9"));
        Assert.True(Updates.Release("0.4.0") > Updates.Release("0.3.3"));
        Assert.Null(Updates.Release("unknown"));
        Assert.Null(Updates.Release(""));
    }

    // The feed is GitHub's latest-release download address, never the rate-limited API.
    [Fact]
    public void The_feed_is_the_latest_release_and_never_the_GitHub_API()
    {
        Assert.Equal("https://github.com/pina-hash/idea-armory/releases/latest/download/", Updates.Feed.AbsoluteUri);
        Assert.Equal("https://github.com/pina-hash/idea-armory/releases/latest/download/releases.win.json", new Uri(Updates.Feed, "releases.win.json").AbsoluteUri);
        Assert.Equal("https://github.com/pina-hash/idea-armory/releases/latest/download/IDEAArmory-win-Setup.exe", new Uri(Updates.Feed, Updates.SetupName).AbsoluteUri);
        Assert.DoesNotContain("api.github.com", Updates.Feed.Host, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public void The_words_say_when_the_new_version_starts()
    {
        Assert.Equal("Armory 0.4.1 is ready. It starts by itself the next time nobody is using Armory.", Updates.ReadyWords("0.4.1"));
        Assert.Equal("Armory 0.4.1 is installing. Armory closes for a moment, then opens again by itself or at your next sign-in.", Updates.MovingWords("0.4.1"));
        foreach (var words in new[] { Updates.ReadyWords("0.4.1"), Updates.MovingWords("0.4.1") })
            Assert.DoesNotContain("\u2014", words);
    }

    // 0.6.2: lab computers sleep and wake but never quit Armory, so a downloaded update waited for a
    // start that never came (DESKTOP-L000861 on 0.6.0 for 11 days). It restarts Armory by itself,
    // only when nobody is using it: each condition alone holds it back, all of them let it go.
    [Fact]
    public void A_waiting_update_restarts_armory_only_when_nobody_is_using_it()
    {
        var idle = new Updates.RestartState(Updates.RestartAfterReady, false, false, false, 0, false, false);
        Assert.True(Updates.RestartNow(idle));
        Assert.True(Updates.RestartNow(idle with { ReadyFor = TimeSpan.FromHours(30) }));
        Assert.False(Updates.RestartNow(idle with { ReadyFor = Updates.RestartAfterReady - TimeSpan.FromSeconds(1) }));
        Assert.False(Updates.RestartNow(idle with { WindowShowing = true }));
        Assert.False(Updates.RestartNow(idle with { SolidWorksRunning = true }));
        Assert.False(Updates.RestartNow(idle with { Moving = true }));
        Assert.False(Updates.RestartNow(idle with { Waiting = 1 }));
        Assert.False(Updates.RestartNow(idle with { Paused = true }));
        Assert.False(Updates.RestartNow(idle with { Quitting = true }));
        Assert.True(Updates.RestartCheckEvery < Updates.RestartAfterReady && Updates.LookLimit < Updates.LookEvery);
    }

    // Retiring the older install removes both of its Apps entries, and nothing of the vault's.
    [Fact]
    public void Retiring_the_older_install_names_both_of_its_Apps_entries()
    {
        Assert.Equal(2, LegacyInstall.UninstallKeys.Length);
        Assert.Contains(@"Software\Microsoft\Windows\CurrentVersion\Uninstall\IDEA Armory", LegacyInstall.UninstallKeys);
        Assert.Contains(@"Software\Microsoft\Windows\CurrentVersion\Uninstall\{28A1D010-82E3-4294-9676-83AC0AA1F5D3}_is1", LegacyInstall.UninstallKeys);
        Assert.EndsWith(@"Programs" + Path.DirectorySeparatorChar + "IDEA Armory", ShellIdentity.InstallFolder("X"));
    }
}
