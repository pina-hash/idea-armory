using System.Collections.Concurrent;
using System.Security.Cryptography;
using Armory.Core;

namespace Armory.SolidWorks;

// Where the 3D previews live on this computer (docs/agent/research/3d-previews-2026-12.md):
// <vault root>\.armory\previews\<SHA-256 of the file's bytes>.armesh. Never in a project folder:
// .armory is Armory's own and is never synced, scanned or shown. Keyed by content, so a file
// renamed, moved or copied keeps its shape, and a file saved again simply has none until its
// next capture. The SolidWorks link writes (Put); the window's host reads (ForFile).
//
// Caps: one blob at most PreviewMeshLimits.MaxEncodedBytes; the folder at most MaxFolderBytes,
// the least recently read blobs removed first. A blob that doesn't decode is deleted, never served.
public sealed class PreviewMeshStore
{
    public const string FolderName = "previews";
    public const long DefaultMaxFolderBytes = 256L * 1024 * 1024;
    private const int HashCacheCap = 2048;

    // A file's hash by (path, length, time written): the window asks again on every open, and a
    // large assembly takes a moment to read.
    private static readonly ConcurrentDictionary<(string Path, long Length, long Written), string> Hashes = new();

    private readonly long maxFolderBytes;
    private readonly Action<string>? log;

    public PreviewMeshStore(string vaultRoot, long maxFolderBytes = DefaultMaxFolderBytes, Action<string>? log = null)
    {
        ArgumentException.ThrowIfNullOrEmpty(vaultRoot);
        Folder = Path.Combine(vaultRoot, ".armory", FolderName);
        this.maxFolderBytes = maxFolderBytes;
        this.log = log;
    }

    public string Folder { get; }

    public static bool IsHash(string? hash) => hash is { Length: 64 } && hash.All(c => c is >= '0' and <= '9' or >= 'A' and <= 'F');

    // The SHA-256 of a file's bytes as 64 upper-case hex digits, or null when it can't be read
    // (gone, locked, or it changed while it was read).
    public static string? HashOf(string file)
    {
        try
        {
            var info = new FileInfo(file);
            if (!info.Exists) return null;
            var key = (info.FullName.ToUpperInvariant(), info.Length, info.LastWriteTimeUtc.Ticks);
            if (Hashes.TryGetValue(key, out var known)) return known;
            string hash;
            using (var input = new FileStream(file, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete, 64 * 1024, FileOptions.SequentialScan))
                hash = Convert.ToHexString(SHA256.HashData(input));
            info.Refresh();
            // Written to while it was read: no answer rather than a wrong one.
            if (!info.Exists || info.Length != key.Item2 || info.LastWriteTimeUtc.Ticks != key.Item3) return null;
            if (Hashes.Count >= HashCacheCap) Hashes.Clear();
            Hashes[key] = hash;
            return hash;
        }
        catch (Exception error) when (error is IOException or UnauthorizedAccessException or ArgumentException or NotSupportedException) { return null; }
    }

    public string PathOf(string hash) => Path.Combine(Folder, hash + PreviewMeshCodec.Extension);

    // Keeps a blob under a file's content hash; false (and nothing written) when the hash isn't
    // one, the blob is over the cap or isn't a 3D preview, or the disk refused.
    public bool Put(string hash, byte[] blob)
    {
        ArgumentNullException.ThrowIfNull(blob);
        if (!IsHash(hash) || blob.Length > PreviewMeshLimits.Default.MaxEncodedBytes) return false;
        if (PreviewMeshCodec.Decode(blob, null, out _) is null) return false;
        var target = PathOf(hash);
        var temp = target + "." + Guid.NewGuid().ToString("N") + ".tmp";
        try
        {
            Directory.CreateDirectory(Folder);
            File.WriteAllBytes(temp, blob);
            File.Move(temp, target, overwrite: true);
            Prune(target);
            return true;
        }
        catch (Exception error) when (error is IOException or UnauthorizedAccessException)
        {
            try { File.Delete(temp); } catch (Exception again) when (again is IOException or UnauthorizedAccessException) { }
            log?.Invoke("3d preview: couldn't keep one: " + error.GetType().Name);
            return false;
        }
    }

    // The blob kept under this hash, checked; null when there is none or it is damaged (then removed).
    public byte[]? Get(string hash)
    {
        if (!IsHash(hash)) return null;
        var file = PathOf(hash);
        try
        {
            var info = new FileInfo(file);
            if (!info.Exists) return null;
            if (info.Length > PreviewMeshLimits.Default.MaxEncodedBytes) { File.Delete(file); return null; }
            var blob = File.ReadAllBytes(file);
            if (PreviewMeshCodec.Decode(blob, null, out var problem) is null)
            {
                log?.Invoke("3d preview: removed a damaged one (" + problem + ")");
                File.Delete(file);
                return null;
            }
            // Read now: the last to go when the folder is over its cap.
            try { File.SetLastWriteTimeUtc(file, DateTime.UtcNow); } catch (Exception error) when (error is IOException or UnauthorizedAccessException) { }
            return blob;
        }
        catch (Exception error) when (error is IOException or UnauthorizedAccessException) { return null; }
    }

    // The 3D preview of a file as its bytes are now, or null.
    public byte[]? ForFile(string file) => HashOf(file) is { } hash ? Get(hash) : null;

    private void Prune(string keep)
    {
        var files = new DirectoryInfo(Folder).GetFiles("*" + PreviewMeshCodec.Extension);
        var total = files.Sum(f => f.Length);
        if (total <= maxFolderBytes) return;
        foreach (var old in files.OrderBy(f => f.LastWriteTimeUtc))
        {
            if (total <= maxFolderBytes) break;
            if (string.Equals(old.FullName, Path.GetFullPath(keep), StringComparison.OrdinalIgnoreCase)) continue;
            // Delete forgets what FileInfo read, Length included: read it first.
            var length = old.Length;
            try { old.Delete(); total -= length; }
            catch (Exception error) when (error is IOException or UnauthorizedAccessException) { }
        }
    }
}
