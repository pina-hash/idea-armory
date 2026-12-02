using System.Security.Cryptography;
using System.Text;

namespace Armory.Client;

// The bytes an upload sends were promised to be exactly `bytes` long with the content address
// `hash`, and storage files them under that address without checking (the URL signs only the
// length). A safe copy that changed on disk, was cut short, or grew would be stored under a key
// it does not match, and every computer that downloads it would then refuse it for good, since
// storage already "has" the object and no upload replaces it.
//
// So the body checks itself as it is read: the read that would hand over the LAST bytes first
// finishes the hash, and a mismatch throws instead of returning them. The request never
// completes, storage never stores a partial object, and that file waits for its next try
// (UploadSourceChangedException is storage trouble for one file, never "offline"). A rewind to
// the start (StreamContent sends a body again from the start) begins the check again. It never
// disposes the inner stream; the caller that opened it does.
internal sealed class VerifiedUploadStream(Stream inner, long bytes, string hash) : Stream
{
    private IncrementalHash sha = IncrementalHash.CreateHash(HashAlgorithmName.SHA256);
    private long total;

    public override bool CanRead => true;
    public override bool CanSeek => inner.CanSeek;
    public override bool CanWrite => false;
    public override long Length => bytes;
    public override long Position
    {
        get => total;
        set => Seek(value, SeekOrigin.Begin);
    }

    public override long Seek(long offset, SeekOrigin origin)
    {
        // Only the rewind to the start that a resent body needs: anywhere else would skip bytes the hash must see.
        if (offset != 0 || origin != SeekOrigin.Begin) throw new NotSupportedException("An upload body is only ever read again from the start.");
        inner.Seek(0, SeekOrigin.Begin);
        sha.Dispose();
        sha = IncrementalHash.CreateHash(HashAlgorithmName.SHA256);
        total = 0;
        return 0;
    }

    public override int Read(byte[] buffer, int offset, int count) => Checked(buffer.AsSpan(offset, inner.Read(buffer, offset, count)));
    public override int Read(Span<byte> buffer) => Checked(buffer[..inner.Read(buffer)]);
    public override async Task<int> ReadAsync(byte[] buffer, int offset, int count, CancellationToken cancellationToken)
        => Checked(buffer.AsSpan(offset, await inner.ReadAsync(buffer.AsMemory(offset, count), cancellationToken)));
    public override async ValueTask<int> ReadAsync(Memory<byte> buffer, CancellationToken cancellationToken = default)
    {
        var read = await inner.ReadAsync(buffer, cancellationToken);
        return Checked(buffer.Span[..read]);
    }

    private int Checked(ReadOnlySpan<byte> read)
    {
        if (read.IsEmpty)
        {
            if (total < bytes) throw Changed($"it ended after {total:N0} of {bytes:N0} bytes");
            if (bytes == 0) Verify(); // an empty file never reaches the last-bytes check
            return 0;
        }
        if (total + read.Length > bytes) throw Changed($"it is longer than the {bytes:N0} bytes it was saved with");
        sha.AppendData(read);
        total += read.Length;
        if (total == bytes) Verify();
        return read.Length;
    }

    private void Verify()
    {
        var actual = Convert.ToHexStringLower(sha.GetHashAndReset());
        if (!CryptographicOperations.FixedTimeEquals(Encoding.ASCII.GetBytes(actual), Encoding.ASCII.GetBytes(hash.ToLowerInvariant())))
            throw Changed("its bytes are not the ones it was saved with");
    }

    private static UploadSourceChangedException Changed(string why) => new($"The file's safe copy changed before it was sent ({why}); nothing was stored.");

    public override void Flush() { }
    public override void SetLength(long value) => throw new NotSupportedException();
    public override void Write(byte[] buffer, int offset, int count) => throw new NotSupportedException();

    protected override void Dispose(bool disposing)
    {
        if (disposing) sha.Dispose();
        base.Dispose(disposing);
    }
}

// The bytes an upload read were not the bytes it promised (VerifiedUploadStream): one file's
// trouble, which waits for its next try, and never a reason to call the connection offline.
public sealed class UploadSourceChangedException(string message) : StorageTransferException(message);
