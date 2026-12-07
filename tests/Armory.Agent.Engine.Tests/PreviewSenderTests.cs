using System.Security.Cryptography;
using Armory.Agent.Engine;

namespace Armory.Agent.Engine.Tests;

// Each checked in part's 3D preview goes to the website beside its version (idea-app ledger 1003,
// migration 0548), best effort: PreviewSender.cs.
public sealed class PreviewSenderTests
{
    private sealed class Clock : TimeProvider
    {
        public DateTimeOffset Now { get; set; } = new(2026, 12, 7, 9, 0, 0, TimeSpan.Zero);
        public override DateTimeOffset GetUtcNow() => Now;
    }

    private sealed class Source : IPreviewMeshSource
    {
        public Dictionary<string, byte[]> Blobs { get; } = new(StringComparer.Ordinal);
        public List<string> Asked { get; } = [];
        public byte[]? ForHash(string contentHash) { lock (Asked) Asked.Add(contentHash); return Blobs.GetValueOrDefault(contentHash); }
    }

    private sealed class Server
    {
        public List<(Guid Project, string Hash, byte[] Blob)> Uploads { get; } = [];
        public List<(Guid Version, string Hash, long Bytes)> Attached { get; } = [];
        public Queue<Exception> UploadFaults { get; } = new();
        public Queue<Exception> AttachFaults { get; } = new();

        public Task Upload(Guid project, string hash, byte[] blob, CancellationToken ct)
        {
            if (UploadFaults.TryDequeue(out var fault)) throw fault;
            Uploads.Add((project, hash, blob));
            return Task.CompletedTask;
        }

        public Task<bool> Attach(Guid version, string hash, long bytes, CancellationToken ct)
        {
            if (AttachFaults.TryDequeue(out var fault)) throw fault;
            Attached.Add((version, hash, bytes));
            return Task.FromResult(true);
        }
    }

    private static (PreviewSender Sender, Source Source, Server Server, Clock Clock) Make()
    {
        var source = new Source();
        var server = new Server();
        var clock = new Clock();
        return (new PreviewSender(source, server.Upload, server.Attach, clock), source, server, clock);
    }

    private static string Hash(char c) => new(c, 64);

    [Fact]
    public async Task A_checked_in_part_sends_its_preview_under_the_previews_own_hash_and_attaches_it_to_the_version()
    {
        var (sender, source, server, _) = Make();
        var project = Guid.NewGuid();
        var version = Guid.NewGuid();
        var blob = new byte[] { 1, 2, 3, 4, 5 };
        source.Blobs[Hash('a')] = blob;
        sender.Queue(project, version, Hash('A'), "Robot/Plate.SLDPRT");
        Assert.Equal(1, await sender.SendAsync(CancellationToken.None));
        var meshHash = Convert.ToHexStringLower(SHA256.HashData(blob));
        Assert.Equal([(project, meshHash, blob)], server.Uploads);
        Assert.Equal([(version, meshHash, 5L)], server.Attached);
        Assert.Equal([Hash('a')], source.Asked);
        Assert.Equal(0, sender.Waiting);
        // Sent once: the next pass sends nothing.
        Assert.Equal(0, await sender.SendAsync(CancellationToken.None));
        Assert.Single(server.Uploads);
    }

    [Fact]
    public async Task Only_parts_and_assemblies_wait_for_a_preview()
    {
        var (sender, _, _, _) = Make();
        sender.Queue(Guid.NewGuid(), Guid.NewGuid(), Hash('a'), "Robot/Frame.SLDDRW");
        sender.Queue(Guid.NewGuid(), Guid.NewGuid(), Hash('b'), "Robot/notes.pdf");
        Assert.Equal(0, sender.Waiting);
        sender.Queue(Guid.NewGuid(), Guid.NewGuid(), Hash('c'), "Robot/Gearbox.sldasm");
        sender.Queue(Guid.NewGuid(), Guid.NewGuid(), Hash('d'), "Robot/Plate.sldprt");
        Assert.Equal(2, sender.Waiting);
        await Task.CompletedTask;
    }

    [Fact]
    public async Task A_preview_not_captured_yet_waits_and_is_sent_once_it_is_and_dropped_after_ten_minutes_if_never()
    {
        var (sender, source, server, clock) = Make();
        var late = Guid.NewGuid();
        var never = Guid.NewGuid();
        sender.Queue(Guid.NewGuid(), late, Hash('a'), "P/Late.SLDPRT");
        sender.Queue(Guid.NewGuid(), never, Hash('b'), "P/Never.SLDPRT");
        Assert.Equal(0, await sender.SendAsync(CancellationToken.None));
        Assert.Equal(2, sender.Waiting);
        clock.Now += TimeSpan.FromMinutes(2);
        source.Blobs[Hash('a')] = [9, 9, 9];
        Assert.Equal(1, await sender.SendAsync(CancellationToken.None));
        Assert.Equal([late], server.Attached.Select(a => a.Version));
        Assert.Equal(1, sender.Waiting);
        clock.Now += PreviewSender.WaitFor;
        Assert.Equal(0, await sender.SendAsync(CancellationToken.None));
        Assert.Equal(0, sender.Waiting);
        Assert.Single(server.Uploads);
    }

    [Fact]
    public async Task A_preview_over_the_servers_cap_is_never_sent()
    {
        var (sender, source, server, _) = Make();
        source.Blobs[Hash('a')] = new byte[PreviewSender.MaxPreviewBytes + 1];
        source.Blobs[Hash('b')] = new byte[PreviewSender.MaxPreviewBytes];
        sender.Queue(Guid.NewGuid(), Guid.NewGuid(), Hash('a'), "P/Big.SLDPRT");
        sender.Queue(Guid.NewGuid(), Guid.NewGuid(), Hash('b'), "P/AtCap.SLDPRT");
        Assert.Equal(1, await sender.SendAsync(CancellationToken.None));
        Assert.Equal([PreviewSender.MaxPreviewBytes], server.Attached.Select(a => a.Bytes));
        Assert.Equal(0, sender.Waiting);
    }

    [Fact]
    public async Task A_refusal_or_network_problem_never_escapes_and_is_tried_again_a_few_times_then_dropped()
    {
        var (sender, source, server, _) = Make();
        source.Blobs[Hash('a')] = [1];
        source.Blobs[Hash('b')] = [2];
        sender.Queue(Guid.NewGuid(), Guid.NewGuid(), Hash('a'), "P/Flaky.SLDPRT");
        server.UploadFaults.Enqueue(new HttpRequestException("offline"));
        Assert.Equal(0, await sender.SendAsync(CancellationToken.None));
        Assert.Equal(1, sender.Waiting);
        Assert.Equal(1, await sender.SendAsync(CancellationToken.None));
        Assert.Equal(0, sender.Waiting);

        sender.Queue(Guid.NewGuid(), Guid.NewGuid(), Hash('b'), "P/Refused.SLDPRT");
        for (var i = 0; i < PreviewSender.MaxTries; i++) server.AttachFaults.Enqueue(new InvalidOperationException("not_author"));
        for (var i = 0; i < PreviewSender.MaxTries; i++) Assert.Equal(0, await sender.SendAsync(CancellationToken.None));
        Assert.Equal(0, sender.Waiting);
        Assert.Single(server.Attached);
    }

    [Fact]
    public async Task A_stop_still_stops_the_round()
    {
        var (sender, source, _, _) = Make();
        source.Blobs[Hash('a')] = [1];
        sender.Queue(Guid.NewGuid(), Guid.NewGuid(), Hash('a'), "P/Plate.SLDPRT");
        using var stop = new CancellationTokenSource();
        stop.Cancel();
        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => sender.SendAsync(stop.Token));
        Assert.Equal(1, sender.Waiting);
    }

    [Fact]
    public void A_version_waits_once_and_the_queue_is_capped_oldest_first()
    {
        var (sender, _, _, _) = Make();
        var version = Guid.NewGuid();
        sender.Queue(Guid.NewGuid(), version, Hash('a'), "P/A.SLDPRT");
        sender.Queue(Guid.NewGuid(), version, Hash('a'), "P/A.SLDPRT");
        Assert.Equal(1, sender.Waiting);
        for (var i = 0; i < PreviewSender.MaxPending + 5; i++) sender.Queue(Guid.NewGuid(), Guid.NewGuid(), Hash('b'), "P/B.SLDPRT");
        Assert.Equal(PreviewSender.MaxPending, sender.Waiting);
    }
}
