using Armory.Agent.Engine;
using Armory.Agent.Engine.View;
using Armory.TestSupport;
using static Armory.EndToEnd.Tests.ScenarioTests;

namespace Armory.EndToEnd.Tests;

// 0.6.4 (idea-app 0476): the site refuses an upload over a storage limit with 409
// { error, message }. The window says why in its own words, and a daily limit is not asked
// about again until a day has passed (a full project, an hour), so a refused file costs no
// call on every pass. Bytes storage already holds are never refused.
public sealed class UploadLimitTests
{
    private const string Roller = "Robot 2027/Intake/Roller.SLDPRT";

    [PostgresFact]
    public async Task A_daily_limit_says_so_and_waits_a_day()
    {
        await using var t = await TeamAsync();
        t.World.Site.UploadLimit = ("daily_limit", "You added a lot of files today. Try again tomorrow.");
        t.A.Write(Roller, "roller");
        var first = await t.A.SyncAsync();
        Assert.Equal((0, 1), (first.Uploaded, first.Refused));
        var item = Assert.Single(t.A.Card(NoticeKinds.CantSend)!.Items);
        Assert.Equal("You added a lot to Armory today, so this file waits on this computer. Armory tries it again tomorrow by itself.", item.Detail);

        // Within the day: no URL asked for, the same card, nothing counted again.
        var asked = t.World.Site.PutUrlRequests;
        t.A.Clock.Advance(TimeSpan.FromHours(23));
        for (var pass = 0; pass < 3; pass++)
        {
            var report = await t.A.SyncAsync();
            Assert.Equal((0, 0), (report.Uploaded, report.Refused));
        }
        Assert.Equal(asked, t.World.Site.PutUrlRequests);
        Assert.Single(t.A.Card(NoticeKinds.CantSend)!.Items);

        // A day later it is asked again, and goes in once the limit has room.
        t.World.Site.UploadLimit = null;
        t.A.Clock.Advance(TimeSpan.FromHours(1) + TimeSpan.FromMinutes(1));
        Assert.Equal(1, (await t.A.SyncAsync()).Uploaded);
        Assert.True(t.World.Site.PutUrlRequests > asked);
        Assert.Null(t.A.Card(NoticeKinds.CantSend));
    }

    [PostgresFact]
    public async Task A_full_project_waits_an_hour_and_an_unknown_limit_says_the_sites_words()
    {
        await using var t = await TeamAsync();
        t.World.Site.UploadLimit = ("project_full", "This project has no room left for new files from the website. Ask your teacher.");
        t.A.Write(Roller, "roller");
        Assert.Equal(1, (await t.A.SyncAsync()).Refused);
        Assert.Equal("Robot 2027 is full, so this file stays on this computer. Ask your teacher to make room.",
            Assert.Single(t.A.Card(NoticeKinds.CantSend)!.Items).Detail);
        var asked = t.World.Site.PutUrlRequests;
        t.A.Clock.Advance(TimeSpan.FromMinutes(59));
        await t.A.SyncAsync();
        Assert.Equal(asked, t.World.Site.PutUrlRequests);

        // An hour on, a limit this version does not know: the site's sentence is said as it is.
        t.World.Site.UploadLimit = ("storage_limit", "Armory storage is full for now.");
        t.A.Clock.Advance(TimeSpan.FromMinutes(2));
        Assert.Equal(1, (await t.A.SyncAsync()).Refused);
        Assert.True(t.World.Site.PutUrlRequests > asked);
        Assert.Equal("Armory storage is full for now. It stays on this computer.", Assert.Single(t.A.Card(NoticeKinds.CantSend)!.Items).Detail);
        // No wait for it: the next pass asks again.
        asked = t.World.Site.PutUrlRequests;
        await t.A.SyncAsync();
        Assert.True(t.World.Site.PutUrlRequests > asked);
    }
}
