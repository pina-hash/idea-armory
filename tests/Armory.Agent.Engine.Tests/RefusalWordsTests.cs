using Armory.Client;

namespace Armory.Agent.Engine.Tests;

// 0.6.1: a website refusal shown in the window is a sentence written for the student, never a
// function name, a status code or the database's own words (student note: badly formatted text).
public sealed class RefusalWordsTests
{
    private const string Fallback = "Armory couldn't move this file to Trash. Try again in a moment.";

    private static string Words(string? sqlState, string message, int status = 400)
        => SyncEngine.RefusalWords(new ArmoryRpcException(status, sqlState, message, null, null), Fallback);

    [Fact]
    public void A_sentence_written_for_the_student_is_said_as_it_is()
    {
        Assert.Equal("This file is already in Trash.", Words("P0001", "This file is already in Trash."));
        Assert.Equal("Ana has this file checked out. Ask her to check it in first!", Words("P0001", "  Ana has this file checked out. Ask her to check it in first!  "));
        Assert.Equal("This is Ana's folder. Save your work in your own folder.", Words("PT403", "This is Ana's folder. Save your work in your own folder."));
        Assert.Equal("This folder is someone else's. Save your work in your own folder.", Words("PT403", ""));
    }

    [Theory]
    [InlineData(null, "armory_web_trash failed with 500.")]
    [InlineData("P0001", "file_locked")]
    [InlineData("XX000", "Armory_web_trash failed with 502.")]
    [InlineData("42883", "function public.armory_web_trash(uuid, boolean, uuid) does not exist")]
    [InlineData("23514", "new row for relation \"armory_files\" violates check constraint")]
    [InlineData("P0001", "")]
    [InlineData("P0001", "Permission denied for schema armory.")]
    public void Anything_else_gets_the_actions_own_words(string? sqlState, string message)
        => Assert.Equal(Fallback, Words(sqlState, message));

    [Fact]
    public void Membership_and_permission_refusals_say_what_they_mean()
    {
        Assert.Equal("You're no longer in this project.", Words("P0001", ArmoryRpcException.NotMemberMessage));
        Assert.Equal("You don't have permission to do that in this project.", Words("42501", "permission denied for function armory_web_trash", 403));
    }

    // 0.6.4 (idea-app 0476): a storage limit's refusal in this window's words, and how long it waits.
    [Fact]
    public void Storage_limits_say_why_and_wait_until_they_can_have_room()
    {
        string Plain(int status, string? reason = null, string? words = null) => SyncEngine.PlainRefusal(new BlobRefusedException(status, "log", reason, words), null);
        Assert.Equal("You added a lot to Armory today, so this file waits on this computer. Armory tries it again tomorrow by itself.",
            Plain(409, "daily_limit", "You added a lot of files today. Try again tomorrow."));
        Assert.Equal("This project is full, so this file stays on this computer. Ask your teacher to make room.",
            Plain(409, "project_full", "This project has no room left for new files from the website. Ask your teacher."));
        Assert.Equal("This file is too big for Armory. It stays on this computer.", Plain(409, "too_large", "That file is too big for the website. Add it from the Windows app."));
        Assert.Equal("Armory storage is full for now. It stays on this computer.", Plain(409, "storage_limit", "Armory storage is full for now."));
        Assert.Equal("Armory wouldn't take this file. It stays on this computer.", Plain(409, "storage_limit", "reserve_upload failed with 500"));
        Assert.Equal("Armory wouldn't take this file. It stays on this computer.", Plain(409));
        Assert.StartsWith("Armory wouldn't take this file: you may no longer be in this project.", Plain(403, "forbidden", "Not a member."));

        Assert.Equal(TimeSpan.FromDays(1), SyncEngine.LimitWait(new BlobRefusedException(409, "log", "daily_limit")));
        Assert.Equal(TimeSpan.FromHours(1), SyncEngine.LimitWait(new BlobRefusedException(409, "log", "project_full")));
        Assert.Null(SyncEngine.LimitWait(new BlobRefusedException(409, "log", "too_large")));
        Assert.Null(SyncEngine.LimitWait(new BlobRefusedException(403, "log")));
    }
}
