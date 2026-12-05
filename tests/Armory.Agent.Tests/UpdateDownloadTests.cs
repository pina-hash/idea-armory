using System.Net;

namespace Armory.Agent.Tests;

// 0.6.5: an old copy's move onto the updating install runs whatever setup file it downloaded.
// Updates.DownloadWholeAsync lands that file whole or not at all: a cut-off body, an error page,
// or a refusal leaves no file at the target (and no .part beside it), and a whole one replaces
// an older leftover.
public sealed class UpdateDownloadTests : IDisposable
{
    private readonly string folder = Path.Combine(Path.GetTempPath(), "armory-update-" + Guid.NewGuid().ToString("N"));
    private string Target => Path.Combine(folder, Updates.SetupName);

    public UpdateDownloadTests() => Directory.CreateDirectory(folder);
    public void Dispose() { try { Directory.Delete(folder, true); } catch (IOException) { } }

    private static HttpClient Serving(Func<HttpResponseMessage> answer) => new(new Canned(answer));

    private sealed class Canned(Func<HttpResponseMessage> answer) : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken) => Task.FromResult(answer());
    }

    // A body that says it is longer than what it sends.
    private sealed class ShortContent(byte[] bytes, long claimed) : HttpContent
    {
        protected override Task SerializeToStreamAsync(Stream stream, TransportContext? context) => stream.WriteAsync(bytes).AsTask();
        protected override bool TryComputeLength(out long length) { length = claimed; return true; }
    }

    private static Uri From => new(Updates.Feed, Updates.SetupName);

    [Fact]
    public async Task A_whole_setup_lands_and_replaces_a_leftover()
    {
        File.WriteAllText(Target, "an older leftover");
        var setup = new byte[2 * 1024 * 1024];
        new Random(5).NextBytes(setup);
        using var http = Serving(() => new HttpResponseMessage(HttpStatusCode.OK) { Content = new ByteArrayContent(setup) });
        await Updates.DownloadWholeAsync(http, From, Target, CancellationToken.None);
        Assert.Equal(setup, File.ReadAllBytes(Target));
        Assert.False(File.Exists(Target + ".part"));
    }

    [Fact]
    public async Task A_cut_off_tiny_or_refused_download_leaves_nothing_to_run()
    {
        var setup = new byte[2 * 1024 * 1024];
        using (var cut = Serving(() => new HttpResponseMessage(HttpStatusCode.OK) { Content = new ShortContent(setup[..1000], setup.Length) }))
            await Assert.ThrowsAnyAsync<IOException>(() => Updates.DownloadWholeAsync(cut, From, Target, CancellationToken.None));
        Assert.False(File.Exists(Target));
        using (var page = Serving(() => new HttpResponseMessage(HttpStatusCode.OK) { Content = new StringContent("<html>sign in to the school wifi</html>") }))
            Assert.Contains("too small", (await Assert.ThrowsAsync<IOException>(() => Updates.DownloadWholeAsync(page, From, Target, CancellationToken.None))).Message);
        Assert.False(File.Exists(Target));
        using (var refused = Serving(() => new HttpResponseMessage(HttpStatusCode.NotFound)))
            await Assert.ThrowsAsync<HttpRequestException>(() => Updates.DownloadWholeAsync(refused, From, Target, CancellationToken.None));
        Assert.False(File.Exists(Target));
        Assert.Empty(Directory.GetFiles(folder)); // no .part left behind either
    }
}
