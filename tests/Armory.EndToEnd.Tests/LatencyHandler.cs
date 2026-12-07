using System.Diagnostics;
using Armory.TestSupport;

namespace Armory.EndToEnd.Tests;

// A network profile for throughput measurements: a fixed round trip for every request to file
// storage, ideabosco.com and Supabase, plus bandwidth for storage bodies (a per-connection rate
// and one shared link rate, so concurrency does not scale for free). None (the default) adds
// nothing, so every other test runs at loopback speed.
internal sealed record LatencyProfile(TimeSpan StorageRoundTrip, double StorageBytesPerSecond, double LinkBytesPerSecond,
    TimeSpan SiteRoundTrip, TimeSpan RpcRoundTrip)
{
    public static LatencyProfile None { get; } = new(TimeSpan.Zero, 0, 0, TimeSpan.Zero, TimeSpan.Zero);

    // A school network to Cloudflare R2 and Supabase: 60 ms to storage at 4 MB/s per connection
    // and 25 MB/s for the whole link, 250 ms for a blob URL (the site checks the token, the
    // membership and the object before signing), 60 ms per database call.
    public static LatencyProfile School { get; } = new(TimeSpan.FromMilliseconds(60), 4_000_000, 25_000_000,
        TimeSpan.FromMilliseconds(250), TimeSpan.FromMilliseconds(60));

    public bool IsNone => this == None;
}

// The link storage bodies share: each body reserves its share of the link's rate, in order. A
// computer has its own unless the world gives every computer one (a classroom behind one school
// connection).
internal sealed class NetworkLink
{
    private readonly object gate = new();
    private long free;

    // Seconds until a body of this many bytes, sent now, is through the link at this rate.
    public double Reserve(long bytes, double bytesPerSecond)
    {
        lock (gate)
        {
            var now = Stopwatch.GetTimestamp();
            var start = Math.Max(now, free);
            free = start + (long)(bytes / bytesPerSecond * Stopwatch.Frequency);
            return (double)(free - now) / Stopwatch.Frequency;
        }
    }
}

// Sits between the agent's HttpClient and FakeNetworkHandler. Requests are classified by where
// they go: the fake S3 host is storage, the fake site's port is ideabosco.com, the fake
// Supabase port is the database. A storage body pays its bytes over the per-connection rate
// and reserves its share of the link.
internal sealed class LatencyHandler(LatencyProfile profile, int sitePort, int rpcPort, HttpMessageHandler inner, NetworkLink? link = null) : DelegatingHandler(inner)
{
    private readonly NetworkLink link = link ?? new NetworkLink();
    // The profile in force now: a test builds a large vault at loopback speed, then measures its
    // clicks on the school network (LargeVaultResponsivenessTests).
    public LatencyProfile Profile { get; set; } = profile;
    private long storageRequests, storageGets, siteRequests, rpcRequests, storageBytes;

    public long StorageRequests => Interlocked.Read(ref storageRequests);
    // Downloads from file storage (GET), the measure of "nothing was downloaded again".
    public long StorageGets => Interlocked.Read(ref storageGets);
    public long SiteRequests => Interlocked.Read(ref siteRequests);
    public long RpcRequests => Interlocked.Read(ref rpcRequests);
    public long StorageBytes => Interlocked.Read(ref storageBytes);
    // A test's file storage trouble: an answer for a request to storage instead of storage's own
    // (a refusal), or null to let it through.
    public Func<HttpRequestMessage, HttpResponseMessage?>? StorageFault { get; set; }
    // A test's slow server call: extra time for a database call, by its path ("/rest/v1/rpc/...").
    public Func<string, TimeSpan>? RpcDelay { get; set; }
    // A test's slow file storage on this computer only: extra time for one storage request.
    public Func<HttpRequestMessage, TimeSpan>? StorageDelay { get; set; }
    // A test watching file storage: told when each storage request starts (true) and when it
    // ends, answered or not (false), so it can see when no transfer was running at all.
    public Action<HttpRequestMessage, bool>? StorageWatch { get; set; }
    // A link download bodies share as they stream (0.6.7): when set, a download's body is paced
    // chunk by chunk as it is read, instead of paid for before the answer, so a download that
    // stops reading leaves its share of the link to the others (as TCP does).
    public StreamedLink? Streamed { get; set; }

    protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
    {
        var uri = request.RequestUri!;
        if (string.Equals(uri.Host, FakeNetworkHandler.S3Host, StringComparison.OrdinalIgnoreCase))
        {
            if (StorageFault?.Invoke(request) is { } refused) return refused;
            Interlocked.Increment(ref storageRequests);
            if (request.Method == HttpMethod.Get) Interlocked.Increment(ref storageGets);
            var watch = StorageWatch;
            watch?.Invoke(request, true);
            try
            {
                var sent = request.Content?.Headers.ContentLength ?? 0;
                await Task.Delay(Profile.StorageRoundTrip + Body(sent) + (StorageDelay?.Invoke(request) ?? TimeSpan.Zero), cancellationToken);
                var response = await base.SendAsync(request, cancellationToken);
                if (Streamed is { } streamed && request.Method == HttpMethod.Get && response.IsSuccessStatusCode)
                {
                    response.Content = await streamed.PaceAsync(response.Content, uri.AbsolutePath, cancellationToken);
                    return response;
                }
                var received = request.Method == HttpMethod.Get && response.IsSuccessStatusCode ? response.Content.Headers.ContentLength ?? 0 : 0;
                if (received > 0) await Task.Delay(Body(received), cancellationToken);
                Interlocked.Add(ref storageBytes, sent + received);
                return response;
            }
            finally { watch?.Invoke(request, false); }
        }
        if (uri.Port == sitePort)
        {
            Interlocked.Increment(ref siteRequests);
            await Task.Delay(Profile.SiteRoundTrip, cancellationToken);
        }
        else if (uri.Port == rpcPort)
        {
            Interlocked.Increment(ref rpcRequests);
            await Task.Delay(Profile.RpcRoundTrip + (RpcDelay?.Invoke(uri.AbsolutePath) ?? TimeSpan.Zero), cancellationToken);
        }
        return await base.SendAsync(request, cancellationToken);
    }

    // Time for one body: the slower of its own connection and its place on the shared link.
    private TimeSpan Body(long bytes)
    {
        var profile = Profile;
        if (bytes <= 0 || profile.StorageBytesPerSecond <= 0) return TimeSpan.Zero;
        var own = bytes / profile.StorageBytesPerSecond;
        var shared = profile.LinkBytesPerSecond > 0 ? link.Reserve(bytes, profile.LinkBytesPerSecond) : 0;
        return TimeSpan.FromSeconds(Math.Max(own, shared));
    }
}

// A link download bodies share while they stream (0.6.7, the responsiveness tests). Each read of
// a body reserves its chunk's time on the link, in order, and waits until it is through: bodies
// reading at once share the rate between them, and a body that stops reading takes nothing.
// Counts each body's bytes and when they moved, by its storage path.
internal sealed class StreamedLink(double bytesPerSecond, int chunk = 16 * 1024)
{
    private readonly object gate = new();
    private readonly int chunkSize = chunk;
    private long free;
    private readonly List<(string Key, long At, int Bytes)> moved = [];

    // The bytes of the bodies whose path matches that moved between two Stopwatch timestamps.
    public long BytesBetween(Func<string, bool> which, long from, long to)
    {
        lock (gate) return moved.Where(m => m.At >= from && m.At <= to && which(m.Key)).Sum(m => (long)m.Bytes);
    }

    // The first and last moment a body's bytes moved (0 and 0: none yet).
    public (long First, long Last) Span(Func<string, bool> which)
    {
        lock (gate)
        {
            var mine = moved.Where(m => which(m.Key)).ToList();
            return mine.Count == 0 ? (0, 0) : (mine.Min(m => m.At), mine.Max(m => m.At));
        }
    }

    public async Task<HttpContent> PaceAsync(HttpContent content, string key, CancellationToken ct)
    {
        var body = await content.ReadAsStreamAsync(ct);
        var paced = new StreamContent(new Paced(this, body, key));
        foreach (var header in content.Headers) paced.Headers.TryAddWithoutValidation(header.Key, header.Value);
        return paced;
    }

    private async Task PassAsync(string key, int bytes, CancellationToken ct)
    {
        double wait;
        lock (gate)
        {
            var now = Stopwatch.GetTimestamp();
            var start = Math.Max(now, free);
            free = start + (long)(bytes / bytesPerSecond * Stopwatch.Frequency);
            wait = (double)(free - now) / Stopwatch.Frequency;
        }
        if (wait > 0) await Task.Delay(TimeSpan.FromSeconds(wait), ct);
        lock (gate) moved.Add((key, Stopwatch.GetTimestamp(), bytes));
    }

    private sealed class Paced(StreamedLink link, Stream inner, string key) : Stream
    {
        public override bool CanRead => true;
        public override bool CanSeek => false;
        public override bool CanWrite => false;
        public override long Length => throw new NotSupportedException();
        public override long Position { get => throw new NotSupportedException(); set => throw new NotSupportedException(); }
        public override void Flush() { }
        public override long Seek(long offset, SeekOrigin origin) => throw new NotSupportedException();
        public override void SetLength(long value) => throw new NotSupportedException();
        public override void Write(byte[] buffer, int offset, int count) => throw new NotSupportedException();
        public override int Read(byte[] buffer, int offset, int count) => ReadAsync(buffer.AsMemory(offset, count)).AsTask().GetAwaiter().GetResult();

        public override async ValueTask<int> ReadAsync(Memory<byte> buffer, CancellationToken cancellationToken = default)
        {
            var read = await inner.ReadAsync(buffer[..Math.Min(buffer.Length, link.chunkSize)], cancellationToken);
            if (read > 0) await link.PassAsync(key, read, cancellationToken);
            return read;
        }

        public override Task<int> ReadAsync(byte[] buffer, int offset, int count, CancellationToken cancellationToken)
            => ReadAsync(buffer.AsMemory(offset, count), cancellationToken).AsTask();

        protected override void Dispose(bool disposing)
        {
            if (disposing) inner.Dispose();
            base.Dispose(disposing);
        }
    }
}
