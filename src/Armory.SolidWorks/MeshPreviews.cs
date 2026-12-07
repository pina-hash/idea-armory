using System.Diagnostics;
using Armory.Core;

namespace Armory.SolidWorks;

// The 3D preview half of the link (docs/agent/SOLIDWORKS.md, "3D previews"). After a vault part
// or assembly is saved and SolidWorks has been quiet for IdleDelay, the link's thread asks
// SolidWorks for the triangles it already drew (MeshCapture), each call under a short busy limit,
// all of them under a time budget. Encoding, hashing the saved bytes and writing the sidecar run
// off the link's thread, so SolidWorks' events are never held up by a disk. Any failure leaves
// the window on the flat picture; each file's first failure is logged, once.
internal sealed class MeshPreviews
{
    private readonly MeshCaptureOptions options;
    private readonly Action<string>? log;
    private readonly Func<string, PreviewMeshStore> storeFor;
    private readonly HashSet<string> logged = new(StringComparer.OrdinalIgnoreCase);
    private readonly object gate = new();
    private int running;

    internal MeshPreviews(MeshCaptureOptions options, Action<string>? log, Func<string, PreviewMeshStore>? storeFor = null)
    {
        this.options = options;
        this.log = log;
        this.storeFor = storeFor ?? (root => new PreviewMeshStore(root, log: log));
    }

    internal MeshCaptureOptions Options => options;
    // The last write finished (tests wait on it).
    internal Task LastWrite { get; private set; } = Task.CompletedTask;

    // On the link's thread: the shape now, then the sidecar written in the background. Returns
    // false when nothing was captured (the reason logged once for this file).
    internal bool Capture(object doc, int docType, string path, string vaultRoot, MessageFilter? filter)
    {
        // One capture at a time: a slow disk never piles up shapes in memory.
        if (Volatile.Read(ref running) > 0) { Once(path, "the last one is still being written"); return false; }
        var clock = Stopwatch.StartNew();
        PreviewMesh? mesh;
        string? why;
        try
        {
            using (filter?.Hurry(options.CallLimit))
                mesh = MeshCapture.Capture(doc, docType, options, () => clock.Elapsed, out why);
        }
        catch (Exception error) when (Com.IsComFailure(error) && !Com.IsGone(error))
        {
            mesh = null;
            why = "SolidWorks refused: " + error.GetType().Name;
        }
        if (mesh is null)
        {
            Once(path, why ?? "no shape");
            return false;
        }
        var took = clock.Elapsed;
        Interlocked.Increment(ref running);
        LastWrite = Task.Run(() =>
        {
            try { Write(mesh, path, vaultRoot, took); }
            catch (Exception error) when (error is not OutOfMemoryException) { Once(path, "couldn't keep it: " + error.GetType().Name); }
            finally { Interlocked.Decrement(ref running); }
        });
        return true;
    }

    private void Write(PreviewMesh mesh, string path, string vaultRoot, TimeSpan took)
    {
        var blob = PreviewMeshCodec.Encode(mesh);
        if (blob.Length > PreviewMeshLimits.Default.MaxEncodedBytes) { Once(path, "the shape is too big to keep"); return; }
        if (PreviewMeshStore.HashOf(path) is not { } hash) { Once(path, "the file changed before its shape was kept"); return; }
        if (!storeFor(vaultRoot).Put(hash, blob)) { Once(path, "couldn't keep it"); return; }
        Once(path, null, $"{mesh.TriangleCount} triangles{(mesh.Truncated ? " (simplified)" : "")}, {blob.Length / 1024} KB, {took.TotalMilliseconds:0} ms in SolidWorks");
    }

    // One line per file per run: the first failure, or the first success.
    private void Once(string path, string? why, string? kept = null)
    {
        lock (gate)
        {
            if (!logged.Add((why is null ? "ok:" : "no:") + path)) return;
        }
        log?.Invoke(why is null
            ? $"3d preview: kept for {LinkPolicy.LogName(path)}: {kept}"
            : $"3d preview: none for {LinkPolicy.LogName(path)}: {why}");
    }
}
