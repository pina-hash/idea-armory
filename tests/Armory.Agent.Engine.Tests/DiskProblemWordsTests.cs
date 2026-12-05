using Armory.Agent.Engine;

namespace Armory.Agent.Engine.Tests;

// 0.6.5: a big download or a safe copy on a full disk used to say "close any program that might
// be using it", which sends a student looking for the wrong thing. A full disk and a path too
// long for Windows each get their own words; a file another program holds still waits quietly.
public sealed class DiskProblemWordsTests
{
    private static IOException Win32(int code) => new("Windows said " + code, unchecked((int)0x80070000) | code);

    [Fact]
    public void A_full_disk_is_known_by_its_Windows_codes_and_nothing_else_is()
    {
        Assert.True(SyncEngine.IsDiskFull(Win32(112)));
        Assert.True(SyncEngine.IsDiskFull(Win32(39)));
        Assert.True(SyncEngine.IsDiskFull(new IOException("raw", 112)));
        // Held by another program, missing, a hash mismatch, not an IOException at all: not a full disk.
        Assert.False(SyncEngine.IsDiskFull(Win32(32)));
        Assert.False(SyncEngine.IsDiskFull(Win32(33)));
        Assert.False(SyncEngine.IsDiskFull(new FileNotFoundException("gone")));
        Assert.False(SyncEngine.IsDiskFull(new Armory.Storage.HashMismatchException("mismatch")));
        Assert.False(SyncEngine.IsDiskFull(new UnauthorizedAccessException("no")));
        Assert.False(SyncEngine.IsDiskFull(new IOException("other HRESULT family", unchecked((int)0x80130070))));
        // A full disk is never mistaken for a file held open (which waits silently).
        Assert.False(SyncEngine.IsHeldByAnotherProgram(Win32(112)));
        Assert.True(SyncEngine.IsHeldByAnotherProgram(Win32(32)));
    }

    [Fact]
    public void The_words_say_what_to_do_in_plain_terms()
    {
        foreach (var words in new[] { SyncEngine.DiskFullWords, SyncEngine.PathTooLongWords })
        {
            Assert.Contains("Armory tries again by itself.", words);
            Assert.DoesNotContain("—", words);
            Assert.DoesNotContain("HRESULT", words);
            Assert.DoesNotContain("exception", words, StringComparison.OrdinalIgnoreCase);
        }
        Assert.Contains("disk is full", SyncEngine.DiskFullWords);
        Assert.Contains("Rename a folder", SyncEngine.PathTooLongWords);
    }
}
