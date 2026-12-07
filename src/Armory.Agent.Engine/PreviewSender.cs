using System.Security.Cryptography;

namespace Armory.Agent.Engine;

// Where the engine finds a file's 3D preview (the .armesh the SolidWorks link keeps after a save,
// docs/agent/research/3d-previews-2026-12.md), by the lower-case SHA-256 of the file's bytes, the
// engine's own content hash. Null: none (yet). Read off the engine thread.
public interface IPreviewMeshSource
{
    byte[]? ForHash(string contentHash);
}

// One checked in version waiting for its 3D preview to go to the website (idea-app ledger 1003,
// migration 0545): the version, its project, the file's content hash, and when it was queued.
internal sealed record PendingPreview(Guid Project, Guid Version, string ContentHash, DateTimeOffset Since, int Tries = 0);

// Sends each checked in part's 3D preview beside its version, best effort: the preview's bytes go
// to storage like any file (content addressed, so a preview already there is not sent again),
// then armory_attach_preview ties them to the version. Nothing here ever fails a pass or a check
// in: a preview that is not captured yet waits (the capture runs after SolidWorks saves, so the
// check in can come first), one that never comes is dropped after WaitFor, and a refusal or a
// network problem is tried again a few times and then dropped. Memory only: a preview missed
// across a restart is the next check in's. The website shows the flat picture when there is none.
internal sealed class PreviewSender
{
    // The server's cap (idea-app _armory_preview_max_bytes, 4 MiB); a bigger blob is never sent.
    public const long MaxPreviewBytes = 4L * 1024 * 1024;
    public static readonly TimeSpan WaitFor = TimeSpan.FromMinutes(10);
    public const int MaxTries = 3;
    // At most this many waiting at once (the oldest go first) and sent in one pass.
    public const int MaxPending = 200;
    public const int PerPass = 8;

    private readonly List<PendingPreview> pending = [];
    private readonly IPreviewMeshSource source;
    private readonly Func<Guid, string, byte[], CancellationToken, Task> upload;
    private readonly Func<Guid, string, long, CancellationToken, Task<bool>> attach;
    private readonly TimeProvider clock;
    private readonly Action<string>? log;

    public PreviewSender(IPreviewMeshSource source, Func<Guid, string, byte[], CancellationToken, Task> upload,
        Func<Guid, string, long, CancellationToken, Task<bool>> attach, TimeProvider clock, Action<string>? log = null)
    {
        this.source = source;
        this.upload = upload;
        this.attach = attach;
        this.clock = clock;
        this.log = log;
    }

    public int Waiting => pending.Count;

    // Only parts and assemblies have a 3D preview.
    public static bool HasPreview(string path)
        => path.EndsWith(".sldprt", StringComparison.OrdinalIgnoreCase) || path.EndsWith(".sldasm", StringComparison.OrdinalIgnoreCase);

    public void Queue(Guid project, Guid version, string contentHash, string path)
    {
        if (!HasPreview(path) || string.IsNullOrEmpty(contentHash)) return;
        if (pending.Any(p => p.Version == version)) return;
        if (pending.Count >= MaxPending) pending.RemoveAt(0);
        pending.Add(new(project, version, contentHash.ToLowerInvariant(), clock.GetUtcNow()));
    }

    // One round, after a pass that reached the server. Returns how many were attached.
    public async Task<int> SendAsync(CancellationToken ct)
    {
        var attached = 0;
        var now = clock.GetUtcNow();
        pending.RemoveAll(p => now - p.Since > WaitFor);
        foreach (var item in pending.Take(PerPass).ToList())
        {
            ct.ThrowIfCancellationRequested();
            byte[]? blob;
            try { blob = await Task.Run(() => source.ForHash(item.ContentHash), ct); }
            catch (Exception error) when (error is not OperationCanceledException) { blob = null; log?.Invoke("3d preview: not read: " + error.Message); }
            // Not captured yet: it waits for a later pass.
            if (blob is null || blob.Length == 0) continue;
            if (blob.Length > MaxPreviewBytes) { pending.Remove(item); continue; }
            var meshHash = Convert.ToHexStringLower(SHA256.HashData(blob));
            try
            {
                await upload(item.Project, meshHash, blob, ct);
                if (await attach(item.Version, meshHash, blob.Length, ct)) attached++;
                pending.Remove(item);
            }
            catch (OperationCanceledException) when (ct.IsCancellationRequested) { throw; }
            catch (Exception error)
            {
                log?.Invoke("3d preview: not sent: " + error.Message);
                var index = pending.IndexOf(item);
                if (index < 0) continue;
                if (item.Tries + 1 >= MaxTries) pending.RemoveAt(index);
                else pending[index] = item with { Tries = item.Tries + 1 };
            }
        }
        return attached;
    }
}
