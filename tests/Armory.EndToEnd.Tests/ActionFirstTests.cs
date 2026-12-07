using System.Diagnostics;
using System.Globalization;
using Armory.Agent.Engine.View;
using Armory.TestSupport;
using Xunit.Abstractions;
using static Armory.EndToEnd.Tests.ScenarioTests;

namespace Armory.EndToEnd.Tests;

// 0.6.7 (field incident on 0.6.6: a fresh student computer right after its first sign-in, 1,600
// files still downloading, waited 12.9 seconds for Check out on one file). The loop had read the
// server 11 ms before the click; the action read it all again (about 5 seconds), then downloaded
// the 56 KB newest version in 7.4 seconds beside four large background downloads sharing the link.
// Now the action goes on from that read, and its own download goes first: the background
// downloads hold while it runs, and the window says how far it got (docs/agent/ENGINE.md, "A click
// goes first").
public sealed class ActionFirstTests(ITestOutputHelper output)
{
    private const int Big = 1_500_000;
    private const int PlateBytes = 256 * 1024;
    private static readonly string[] Bigs = [.. Enumerable.Range(0, 4).Select(i => $"Robot 2027/Big/Part-{i}.SLDPRT")];

    private static async Task WaitUntil(Func<bool> condition, TimeSpan within, string what)
    {
        var watch = Stopwatch.StartNew();
        while (!condition())
        {
            Assert.True(watch.Elapsed < within, "Timed out waiting: " + what);
            await Task.Delay(20);
        }
    }

    private static string Filler(char c, int bytes, string tag) => tag + new string(c, bytes - tag.Length);

    [PostgresFact]
    public async Task A_check_out_goes_on_from_the_loops_read_and_its_download_goes_ahead_of_the_background_ones()
    {
        await using var t = await TeamAsync();
        t.A.Write(Plate, Filler('a', PlateBytes, "plate v1"));
        await t.A.SyncAsync();
        await t.B.SyncAsync();
        // Alex shares a newer Plate and four large parts: B's copy of Plate is behind, and the four
        // come first in path order, so they hold every one of B's four lanes.
        Assert.True((await t.A.CheckOutAsync(Plate)).Ok);
        var newest = Filler('b', PlateBytes, "plate v2");
        t.A.Save(Plate, newest);
        foreach (var path in Bigs) t.A.Write(path, Filler('c', Big, path));
        await t.A.SyncAsync();
        Assert.True((await t.A.CheckInAsync(Plate)).Ok);
        await t.A.SyncTimesAsync(2);
        var newestHash = Hash(newest);

        // B: one shared 1 MB/s link that bodies take turns on as they stream.
        var link = new StreamedLink(1_000_000);
        t.B.Network.Streamed = link;
        t.B.TransferConcurrency = 4;
        t.B.Restart();
        List<ActivityView> activities = [];
        t.B.Activities += a => { lock (activities) activities.Add(a); };
        bool IsBig(string key) => !key.Contains(newestHash, StringComparison.Ordinal);
        t.B.Engine.Start();
        await WaitUntil(() => link.Span(IsBig).First != 0, TimeSpan.FromSeconds(30), "B's large downloads to start");
        await Task.Delay(300);

        var lists = t.World.Supabase.RpcCount("armory_my_projects");
        var files = t.World.Supabase.RpcCount("armory_project_files");
        var feeds = t.World.Supabase.RpcCount("armory_list_changes");
        var click = Stopwatch.StartNew();
        var answer = await t.B.CheckOutAsync(Plate);
        click.Stop();
        // Counted at the answer: the loop reads the server again right after the action ends.
        var (listed, filed, fed) = (t.World.Supabase.RpcCount("armory_my_projects") - lists, t.World.Supabase.RpcCount("armory_project_files") - files,
            t.World.Supabase.RpcCount("armory_list_changes") - feeds);
        Assert.True(answer.Ok, answer.Message);
        Assert.Equal("Checked out Plate.SLDPRT.", answer.Message);
        Assert.Equal(newest, t.B.Text(Plate));
        Assert.Equal(Maria, await t.Holder(await t.FileId("Plate.SLDPRT")));

        // The server read a moment ago by the loop was enough: no project list and no file list,
        // only the change feed of the one project the file is in (to see a version shared since).
        Assert.Equal((0, 0, 1), (listed, filed, fed));
        Assert.True(t.B.Engine.ReadsReused >= 1);

        // While Plate came down, the large downloads held: each read at most the chunk it was
        // reading when Plate started (16 KB), never their share of the link.
        var (first, last) = link.Span(key => !IsBig(key));
        Assert.NotEqual(0, first);
        var background = link.BytesBetween(IsBig, first, last);
        var plateSeconds = (double)(last - first) / Stopwatch.Frequency;
        output.WriteLine(string.Create(CultureInfo.InvariantCulture,
            $"CHECK OUT FIRST answer_s={click.Elapsed.TotalSeconds:F2} plate_download_s={plateSeconds:F2} background_bytes_meanwhile={background} holds={t.B.Engine.BackgroundHolds}"));
        Assert.True(background <= 4 * 2 * 16 * 1024, $"{background:N0} bytes of background downloads moved while Plate came down");
        Assert.True(t.B.Engine.BackgroundHolds > 0);
        Assert.True(click.Elapsed < TimeSpan.FromSeconds(3), $"the check out took {click.Elapsed.TotalSeconds:F1} s");

        // The window said what it was waiting for, in plain words.
        List<string?> lines;
        lock (activities) lines = [.. activities.Select(a => a.Line)];
        Assert.Contains(lines, l => l is not null && l.StartsWith("Getting Plate.SLDPRT: ", StringComparison.Ordinal) && l.EndsWith(" of 256 KB", StringComparison.Ordinal));
        Assert.Contains(t.B.Engine.ActivityNow.Log, l => l.Line == "Getting Plate.SLDPRT first (256 KB), ahead of other downloads");

        // The large downloads then finish, none of them stalled.
        await WaitUntil(() => Bigs.All(p => t.B.Text(p)?.Length == Big), TimeSpan.FromSeconds(60), "the large downloads to finish");
        Assert.Empty(t.B.Disk.OpenWriteViolations);
    }

    // The read is reused only for a moment: a check out after the window reads the project list
    // again. Within it, a version shared since the loop's read is still seen (the project's change
    // feed is always read), so the check out brings the copy up to date before it takes the lock.
    [PostgresFact]
    public async Task A_check_out_reuses_the_read_only_for_a_moment_and_still_sees_a_version_shared_since()
    {
        await using var t = await TeamAsync();
        t.A.Write(Plate, "v1");
        await t.A.SyncAsync();
        await t.B.SyncAsync();
        Assert.True((await t.A.CheckOutAsync(Plate)).Ok);
        t.A.Save(Plate, "v2");
        Assert.True((await t.A.CheckInAsync(Plate)).Ok);
        var lists = t.World.Supabase.RpcCount("armory_my_projects");
        var reused = t.B.Engine.ReadsReused;
        Assert.True((await t.B.CheckOutAsync(Plate)).Ok);
        Assert.Equal(lists, t.World.Supabase.RpcCount("armory_my_projects"));
        Assert.True(t.B.Engine.ReadsReused > reused);
        Assert.Equal("v2", t.B.Text(Plate));
        Assert.Equal(Hash("v2"), await t.CurrentHash(await t.FileId("Plate.SLDPRT")));
        Assert.True((await t.B.UndoCheckOutAsync(Plate)).Ok);

        t.B.ActionReusesReadFor = TimeSpan.FromMilliseconds(200);
        t.B.Restart();
        await t.B.SyncAsync();
        await Task.Delay(400);
        lists = t.World.Supabase.RpcCount("armory_my_projects");
        reused = t.B.Engine.ReadsReused;
        Assert.True((await t.B.CheckOutAsync(Plate)).Ok);
        Assert.True(t.World.Supabase.RpcCount("armory_my_projects") > lists);
        Assert.Equal(reused, t.B.Engine.ReadsReused);
    }
}
