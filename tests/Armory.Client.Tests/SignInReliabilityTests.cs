using System.Net;
using System.Net.Sockets;
using System.Text;
using System.Text.Json.Nodes;
using Armory.Client;

namespace Armory.Client.Tests;

// The sign-in a lab computer keeps (0.6.5, Mr. Pina, 2026-12-02: students had to connect again
// in the browser on computers that were already connected, and a connect sometimes never came
// back to the window). Refresh tokens rotate, so a refresh the server finished whose answer was
// lost left a used token the server later refused for good; and a browser's spare connections
// to the callback port held up the real callback.
public sealed class SignInReliabilityTests
{
    // A Supabase token endpoint with rotation and its short reuse window: the same old token,
    // asked again, gets the same new one.
    private sealed class RotatingTokens : HttpMessageHandler
    {
        private readonly Dictionary<string, string> rotated = new(StringComparer.Ordinal);
        private readonly object gate = new();
        public int Calls;
        public TimeSpan Delay = TimeSpan.Zero;
        public int LoseAnswers;

        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
        {
            var old = JsonNode.Parse(await request.Content!.ReadAsStringAsync(CancellationToken.None))!["refresh_token"]!.GetValue<string>();
            string next;
            int n;
            lock (gate)
            {
                n = ++Calls;
                if (!rotated.TryGetValue(old, out next!)) rotated[old] = next = "refresh-after-" + old;
            }
            // The server has rotated the token by now; the answer may still be lost on the way back.
            if (Delay > TimeSpan.Zero) await Task.Delay(Delay, cancellationToken);
            if (Interlocked.Decrement(ref LoseAnswers) >= 0) throw new HttpRequestException("The connection was closed before the answer arrived.");
            var now = DateTimeOffset.UtcNow.ToUnixTimeSeconds();
            var body = new JsonObject { ["access_token"] = "access" + n, ["refresh_token"] = next, ["expires_in"] = 3600, ["expires_at"] = now + 3600 };
            return new HttpResponseMessage(HttpStatusCode.OK) { Content = new StringContent(body.ToJsonString(), Encoding.UTF8, "application/json") };
        }
    }

    private static ArmorySession Expired(string refresh) =>
        new("https://supabase.test", "anon", "old-access", refresh, DateTimeOffset.UtcNow.AddMinutes(-1), "student@boscotech.net", Guid.NewGuid(), "Lab PC");

    [Fact]
    public async Task A_caller_that_stops_waiting_never_cuts_a_refresh_off()
    {
        var tokens = new RotatingTokens { Delay = TimeSpan.FromMilliseconds(400) };
        var secrets = new InMemorySecretStore();
        var sessions = new SessionManager(new HttpClient(tokens), secrets);
        sessions.SignIn(Expired("r0"));
        using var impatient = new CancellationTokenSource(TimeSpan.FromMilliseconds(50));
        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => sessions.GetFreshAsync(cancellationToken: impatient.Token));
        // The refresh finished anyway, and its new token is the one kept, here and on disk.
        var deadline = DateTime.UtcNow.AddSeconds(5);
        while (sessions.Current?.RefreshToken != "refresh-after-r0" && DateTime.UtcNow < deadline) await Task.Delay(20);
        Assert.Equal("refresh-after-r0", sessions.Current?.RefreshToken);
        Assert.Equal("refresh-after-r0", new SessionManager(new HttpClient(tokens), secrets).Current?.RefreshToken);
        Assert.Equal(1, tokens.Calls);
        // The next caller uses it without asking again.
        Assert.Equal("refresh-after-r0", (await sessions.GetFreshAsync()).RefreshToken);
        Assert.Equal(1, tokens.Calls);
    }

    [Fact]
    public async Task A_refresh_whose_answer_was_lost_is_asked_again_at_once_and_keeps_the_sign_in()
    {
        var tokens = new RotatingTokens { LoseAnswers = 1 };
        var sessions = new SessionManager(new HttpClient(tokens), new InMemorySecretStore());
        var signedOut = 0;
        sessions.SignedOut += () => signedOut++;
        sessions.SignIn(Expired("r0"));
        var fresh = await sessions.GetFreshAsync();
        Assert.Equal("refresh-after-r0", fresh.RefreshToken);
        Assert.Equal(2, tokens.Calls);
        Assert.Equal(0, signedOut);
        Assert.True(sessions.IsSignedIn);
        // The other direction: an answer lost twice is offline (tried again later), still not a sign-out.
        var twice = new RotatingTokens { LoseAnswers = 2 };
        var other = new SessionManager(new HttpClient(twice), new InMemorySecretStore());
        other.SignIn(Expired("r9"));
        await Assert.ThrowsAsync<ArmoryOfflineException>(() => other.GetFreshAsync());
        Assert.True(other.IsSignedIn);
    }

    [Fact]
    public async Task Many_callers_at_once_share_one_refresh()
    {
        var tokens = new RotatingTokens { Delay = TimeSpan.FromMilliseconds(150) };
        var sessions = new SessionManager(new HttpClient(tokens), new InMemorySecretStore());
        sessions.SignIn(Expired("r0"));
        var all = await Task.WhenAll(Enumerable.Range(0, 8).Select(_ => sessions.GetFreshAsync()));
        Assert.All(all, s => Assert.Equal("refresh-after-r0", s.RefreshToken));
        Assert.Equal(1, tokens.Calls);
    }

    // The site's exchange, answered in memory.
    private sealed class Exchange : HttpMessageHandler
    {
        public int Calls;
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
        {
            Interlocked.Increment(ref Calls);
            var now = DateTimeOffset.UtcNow.ToUnixTimeSeconds();
            var body = new JsonObject
            {
                ["access_token"] = "access", ["refresh_token"] = "refresh", ["expires_at"] = now + 3600, ["expires_in"] = 3600,
                ["supabase_url"] = "https://supabase.test", ["anon_key"] = "anon", ["email"] = "Student@BoscoTech.net", ["device_id"] = Guid.NewGuid().ToString(),
            };
            return Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK) { Content = new StringContent(body.ToJsonString(), Encoding.UTF8, "application/json") });
        }
    }

    // A browser that opens spare connections first, sends nothing on them, then the callback.
    private sealed class SpareConnectionsBrowser(int spares) : IBrowserLauncher
    {
        public readonly List<TcpClient> Held = [];
        public Task? Done;
        public string? Page;

        public void Open(Uri uri)
        {
            var query = uri.Query.TrimStart('?').Split('&').Select(p => p.Split('=', 2)).ToDictionary(p => p[0], p => Uri.UnescapeDataString(p[1]));
            var port = int.Parse(query["port"], System.Globalization.CultureInfo.InvariantCulture);
            for (var i = 0; i < spares; i++)
            {
                var idle = new TcpClient();
                idle.Connect(IPAddress.Loopback, port);
                Held.Add(idle);
            }
            Done = Task.Run(async () =>
            {
                using var http = new HttpClient();
                Page = await http.GetStringAsync($"http://127.0.0.1:{port}/callback?state={Uri.EscapeDataString(query["state"])}&code=one-time");
            });
        }
    }

    [Fact]
    public async Task Spare_browser_connections_never_hold_up_the_callback()
    {
        var browser = new SpareConnectionsBrowser(spares: 3);
        var exchange = new Exchange();
        var sessions = new SessionManager(new HttpClient(new RotatingTokens()), new InMemorySecretStore());
        var flow = new ConnectFlow(new HttpClient(exchange), new Uri("https://ideabosco.test/"), browser, sessions) { Timeout = TimeSpan.FromSeconds(30) };
        var clock = System.Diagnostics.Stopwatch.StartNew();
        var session = await flow.ConnectAsync("Lab PC");
        clock.Stop();
        // One answered at a time, three silent connections cost ten seconds each before this.
        Assert.True(clock.Elapsed < TimeSpan.FromSeconds(5), $"connect took {clock.Elapsed.TotalSeconds:F1} s");
        Assert.Equal("student@boscotech.net", session.Email);
        Assert.Equal(1, exchange.Calls);
        Assert.Same(session, sessions.Current);
        await browser.Done!.WaitAsync(TimeSpan.FromSeconds(5));
        Assert.Contains("This computer is connected to Armory.", browser.Page);
        foreach (var idle in browser.Held) idle.Dispose();
    }

    [Fact]
    public async Task A_wrong_state_callback_is_refused_and_the_real_one_still_connects()
    {
        var exchange = new Exchange();
        string? refused = null;
        var browser = new Launcher(uri =>
        {
            var query = uri.Query.TrimStart('?').Split('&').Select(p => p.Split('=', 2)).ToDictionary(p => p[0], p => Uri.UnescapeDataString(p[1]));
            var port = query["port"];
            return Task.Run(async () =>
            {
                using var http = new HttpClient();
                using var forged = await http.GetAsync($"http://127.0.0.1:{port}/callback?state=forged&code=x");
                refused = await forged.Content.ReadAsStringAsync();
                Assert.Equal(HttpStatusCode.BadRequest, forged.StatusCode);
                await http.GetStringAsync($"http://127.0.0.1:{port}/callback?state={Uri.EscapeDataString(query["state"])}&code=real");
            });
        });
        var sessions = new SessionManager(new HttpClient(new RotatingTokens()), new InMemorySecretStore());
        var session = await new ConnectFlow(new HttpClient(exchange), new Uri("https://ideabosco.test/"), browser, sessions) { Timeout = TimeSpan.FromSeconds(30) }.ConnectAsync("Lab PC");
        Assert.NotNull(session);
        Assert.Contains("does not match", refused);
        Assert.Equal(1, exchange.Calls);
    }

    private sealed class Launcher(Func<Uri, Task> open) : IBrowserLauncher
    {
        public void Open(Uri uri) => _ = open(uri);
    }
}
