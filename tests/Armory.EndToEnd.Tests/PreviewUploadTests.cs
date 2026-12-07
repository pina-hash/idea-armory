using System.Security.Cryptography;
using Armory.Agent.Engine;
using Armory.Agent.Engine.View;
using Armory.TestSupport;
using static Armory.EndToEnd.Tests.ScenarioTests;

namespace Armory.EndToEnd.Tests;

// A checked in part's 3D preview goes to the website beside its version (idea-app ledger 1003,
// migration 0548, armory_attach_preview), best effort. The test database here carries no
// armory_attach_preview, so the call is refused as missing: the check in must not notice.
public sealed class PreviewUploadTests
{
    private sealed class Previews(Dictionary<string, byte[]> blobs) : IPreviewMeshSource
    {
        public byte[]? ForHash(string contentHash) => blobs.GetValueOrDefault(contentHash);
    }

    private const string Drawing = "Robot 2027/Drivetrain/Plate.SLDDRW";

    [PostgresFact]
    public async Task A_checked_in_part_sends_its_preview_for_its_version_and_a_drawing_sends_none_and_the_sync_never_notices()
    {
        await using var t = await TeamAsync();
        var blob = Enumerable.Range(0, 300).Select(i => (byte)i).ToArray();
        t.A.Previews = new Previews(new() { [Hash("plate v1 by Alex")] = blob, [Hash("drawing v1")] = blob });
        t.A.Restart();
        t.World.Supabase.RecordRpcArguments = true;
        t.A.Write(Plate, "plate v1 by Alex");
        t.A.Write(Drawing, "drawing v1");
        await t.A.SyncAsync();
        var file = await t.FileId("Plate.SLDPRT");
        var version = (await t.World.QueryAsync("select current_version_id from armory_files where id=@f", r => r.GetGuid(0), ("f", file))).Single();
        var attach = t.World.Supabase.RpcArguments.Where(a => a.Function == "armory_attach_preview").ToList();
        // Present: one call, for the part's version, with the preview's own hash and size.
        var sent = Assert.Single(attach);
        Assert.Equal(Alex, sent.Email);
        Assert.Equal(version.ToString(), sent.Arguments.GetProperty("p_version").GetString());
        Assert.Equal(Convert.ToHexStringLower(SHA256.HashData(blob)), sent.Arguments.GetProperty("p_hash").GetString());
        Assert.Equal(blob.Length, sent.Arguments.GetProperty("p_bytes").GetInt64());
        // The check in is whole: the refused preview changed nothing the student sees.
        Assert.Equal(SyncStates.Synced, t.A.Engine.View.Sync.State);
        Assert.Equal(1, await t.Versions(file));
        // Sent once: a pass after sends it again never (it was dropped as refused only after its tries).
        await t.A.SyncAsync();
        await t.A.SyncAsync();
        await t.A.SyncAsync();
        Assert.Equal(PreviewSender.MaxTries, t.World.Supabase.RpcArguments.Count(a => a.Function == "armory_attach_preview"));
        Assert.All(t.World.Supabase.RpcArguments.Where(a => a.Function == "armory_attach_preview"), a => Assert.Equal(version.ToString(), a.Arguments.GetProperty("p_version").GetString()));
    }

    [PostgresFact]
    public async Task Without_a_preview_source_nothing_is_sent()
    {
        await using var t = await TeamAsync();
        t.World.Supabase.RecordRpcArguments = true;
        t.A.Write(Plate, "plate v1 by Alex");
        await t.A.SyncAsync();
        Assert.Equal(1, await t.Versions(await t.FileId("Plate.SLDPRT")));
        Assert.DoesNotContain(t.World.Supabase.RpcArguments, a => a.Function == "armory_attach_preview");
    }
}
