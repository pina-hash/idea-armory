using System.Net;
using System.Security.Cryptography;

namespace Armory.Client.Tests;

// 0.6.5: an upload body checks itself (VerifiedUploadStream). Storage files bytes under the
// content address the client names and checks only their length, so bytes that are not the
// promised ones must never complete a PUT: the read that would hand over the last bytes throws
// first. Both directions: the right bytes are sent whole, every wrong shape sends nothing whole.
public sealed class UploadIntegrityTests
{
    private static string Hash(byte[] bytes) => Convert.ToHexStringLower(SHA256.HashData(bytes));

    private static async Task<byte[]> ReadAll(Stream stream, int chunk = 4096)
    {
        var copy = new MemoryStream();
        var buffer = new byte[chunk];
        int read;
        while ((read = await stream.ReadAsync(buffer)) > 0) copy.Write(buffer, 0, read);
        return copy.ToArray();
    }

    [Theory]
    [InlineData(1)]
    [InlineData(4096)]
    [InlineData(100_000)]
    public async Task The_promised_bytes_pass_through_whole_in_any_chunk_size(int chunk)
    {
        var bytes = RandomNumberGenerator.GetBytes(50_001);
        await using var verified = new VerifiedUploadStream(new MemoryStream(bytes), bytes.Length, Hash(bytes).ToUpperInvariant());
        Assert.Equal(bytes, await ReadAll(verified, chunk));
        Assert.Equal(bytes.Length, verified.Length);
        // An empty file is checked too: its hash is the empty hash.
        await using var empty = new VerifiedUploadStream(new MemoryStream(), 0, Hash([]));
        Assert.Empty(await ReadAll(empty));
        await using var notEmpty = new VerifiedUploadStream(new MemoryStream(), 0, Hash([1]));
        await Assert.ThrowsAsync<UploadSourceChangedException>(() => ReadAll(notEmpty));
    }

    [Fact]
    public async Task Changed_short_or_long_bytes_never_hand_over_their_last_chunk()
    {
        var bytes = RandomNumberGenerator.GetBytes(10_000);
        var hash = Hash(bytes);
        var changed = (byte[])bytes.Clone();
        changed[^1] ^= 0xff;
        // Changed in its last byte: everything before the last chunk was read, the last chunk never was.
        var handed = new MemoryStream();
        await using (var verified = new VerifiedUploadStream(new MemoryStream(changed), bytes.Length, hash))
        {
            var buffer = new byte[1000];
            var error = await Assert.ThrowsAsync<UploadSourceChangedException>(async () =>
            {
                int read;
                while ((read = await verified.ReadAsync(buffer)) > 0) handed.Write(buffer, 0, read);
            });
            Assert.Contains("not the ones it was saved with", error.Message);
        }
        Assert.Equal(9_000, handed.Length);
        // Shorter than promised, and longer.
        await using var shorter = new VerifiedUploadStream(new MemoryStream(bytes[..9_999]), bytes.Length, hash);
        Assert.Contains("ended after 9,999 of 10,000", (await Assert.ThrowsAsync<UploadSourceChangedException>(() => ReadAll(shorter))).Message);
        await using var longer = new VerifiedUploadStream(new MemoryStream([.. bytes, 7]), bytes.Length, hash);
        Assert.Contains("longer than", (await Assert.ThrowsAsync<UploadSourceChangedException>(() => ReadAll(longer))).Message);
        // Storage trouble for one file, never offline.
        Assert.IsAssignableFrom<StorageTransferException>(new UploadSourceChangedException("x"));
        Assert.False(typeof(ArmoryOfflineException).IsAssignableFrom(typeof(UploadSourceChangedException)));
    }

    [Fact]
    public async Task A_body_sent_again_from_the_start_is_checked_again_from_the_start()
    {
        var bytes = RandomNumberGenerator.GetBytes(20_000);
        await using var verified = new VerifiedUploadStream(new MemoryStream(bytes), bytes.Length, Hash(bytes));
        var first = new byte[5_000];
        await verified.ReadExactlyAsync(first);
        verified.Position = 0;
        Assert.Equal(bytes, await ReadAll(verified));
        verified.Seek(0, SeekOrigin.Begin);
        Assert.Equal(bytes, await ReadAll(verified));
        // Never a jump that would skip bytes the hash must see.
        Assert.Throws<NotSupportedException>(() => verified.Seek(10, SeekOrigin.Begin));
    }

    // Through a real HttpClient over a socket-free handler that reads the body like the network
    // stack does: a changed body surfaces as UploadSourceChangedException however it was wrapped.
    [Fact]
    public async Task The_storage_call_reports_a_changed_body_as_that_files_trouble()
    {
        var wrapped = new HttpRequestException("Error while copying content to a stream.", new IOException("copy", new UploadSourceChangedException("changed")));
        Assert.IsType<UploadSourceChangedException>(BlobClient.Inner<UploadSourceChangedException>(wrapped));
        Assert.Null(BlobClient.Inner<UploadSourceChangedException>(new HttpRequestException("no route")));
        Assert.Null(BlobClient.Inner<UploadSourceChangedException>(null));

        var bytes = RandomNumberGenerator.GetBytes(3_000);
        var reader = new BodyReader();
        using var http = new HttpClient(reader);
        using var request = new HttpRequestMessage(HttpMethod.Put, "https://storage.test/x")
        {
            Content = new StreamContent(new VerifiedUploadStream(new MemoryStream(bytes), bytes.Length, Hash([.. bytes[..^1], 0]))),
        };
        var error = await Assert.ThrowsAnyAsync<Exception>(() => http.SendAsync(request));
        Assert.NotNull(BlobClient.Inner<UploadSourceChangedException>(error));
        Assert.Equal(0, reader.Completed);
    }

    private sealed class BodyReader : HttpMessageHandler
    {
        public int Completed;
        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
        {
            await request.Content!.CopyToAsync(Stream.Null, cancellationToken);
            Completed++;
            return new HttpResponseMessage(HttpStatusCode.OK);
        }
    }
}
