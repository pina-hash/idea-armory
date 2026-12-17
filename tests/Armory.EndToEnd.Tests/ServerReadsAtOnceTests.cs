using System.Diagnostics;
using System.Net;
using System.Text;
using System.Text.Json.Nodes;
using Armory.Agent.Engine;
using Armory.Client;
using Xunit.Abstractions;

namespace Armory.EndToEnd.Tests;

// Incident f41bef27 (0.6.7, 2026-12-12): a loop pass that re-read all 35 of a mentor's projects
// took 62.5 s, because it asked the server for each project's changes, files and shared folders
// one call after another (105 calls at 0.2 to 2.4 s each). The refresh now starts those reads a
// few projects at a time (EngineOptions.ServerReadsAtOnce) while each project keeps its order.
// This runs the real engine against a fake server that answers every call after a fixed delay
// and records what was in flight. No database and no network: it runs on every host.
public sealed class ServerReadsAtOnceTests(ITestOutputHelper output)
{
    private const int Projects = 35;
    private static readonly TimeSpan Delay = TimeSpan.FromMilliseconds(40);

    [Fact]
    public async Task A_full_read_of_35_projects_runs_a_few_at_a_time_and_keeps_each_projects_order()
    {
        var (oneAtATime, serial) = await FirstLookAsync(new EngineOptions { VaultRoot = World.Root, ServerReadsAtOnce = 1 });
        var (fewAtATime, server) = await FirstLookAsync(new EngineOptions { VaultRoot = World.Root });
        output.WriteLine($"one at a time {oneAtATime.TotalMilliseconds:F0} ms, peak {serial.Peak}; six at a time {fewAtATime.TotalMilliseconds:F0} ms, peak {server.Peak}");

        // Positive control: the old way really is one call at a time, and reads every project.
        Assert.Equal(1, serial.Peak);
        Assert.Equal(Projects, serial.Count("armory_list_changes"));
        Assert.Equal(Projects, serial.Count("armory_project_files"));

        // The same reads, never more than six at once, and much sooner.
        Assert.Equal(Projects, server.Count("armory_list_changes"));
        Assert.Equal(Projects, server.Count("armory_project_files"));
        Assert.Equal(Projects, server.Count("armory_list_folder_paths"));
        Assert.InRange(server.Peak, 2, 6);
        Assert.True(fewAtATime < oneAtATime / 3, $"{fewAtATime.TotalMilliseconds:F0} ms is not a third of {oneAtATime.TotalMilliseconds:F0} ms");

        // Each project's files are read after its changes, and its folders after its files.
        foreach (var id in server.ProjectIds)
        {
            var order = server.OrderFor(id);
            Assert.Equal(["armory_list_changes", "armory_project_files", "armory_list_folder_paths"], order);
        }
    }

    private static async Task<(TimeSpan Took, DelayedServer Server)> FirstLookAsync(EngineOptions options)
    {
        var server = new DelayedServer(Projects, Delay);
        var clock = new PollLoadTests.SimulatedClock();
        using var http = new HttpClient(server);
        var sessions = new SessionManager(http, new InMemorySecretStore(), clock);
        sessions.SignIn(new ArmorySession(DelayedServer.Url, "anon", "access", "refresh", clock.GetUtcNow().AddYears(5), "mentor@school.test", Guid.NewGuid(), "IDEA-01"));
        var root = Path.Combine(Path.GetTempPath(), "armory-reads-" + Guid.NewGuid().ToString("N"));
        var engine = new SyncEngine(options, new EngineDependencies
        {
            Files = new PortableVaultFileSystem(root), Journal = new MemoryJournalStore(), Snapshots = new MemorySnapshotStore(), State = new MemoryStateStore(),
            Sessions = sessions, Api = new ArmoryApi(new PostgrestClient(http, sessions)),
            Blobs = new BlobClient(http, http, new Uri("http://site.test/"), sessions), Clock = clock,
        });
        try
        {
            engine.SetAttention(true);
            await engine.LoopTurnForTestAsync();
            // Measured on the second full read, once the folders exist: a full read again.
            server.Reset();
            clock.Advance(TimeSpan.FromHours(1));
            var watch = Stopwatch.StartNew();
            await engine.LoopTurnForTestAsync();
            return (watch.Elapsed, server);
        }
        finally
        {
            await engine.DisposeAsync();
            try { Directory.Delete(root, true); } catch (IOException) { } catch (UnauthorizedAccessException) { }
        }
    }

    // A student's N empty projects, every call answered after `delay`. Records the most calls in
    // flight at once and each project's calls in the order they started.
    private sealed class DelayedServer(int projects, TimeSpan delay) : HttpMessageHandler
    {
        public const string Url = "http://supabase.test";
        private readonly object gate = new();
        private readonly Dictionary<string, int> counts = new(StringComparer.Ordinal);
        private readonly Dictionary<Guid, List<string>> order = [];
        private int inFlight;
        public Guid[] ProjectIds { get; } = Enumerable.Range(0, projects).Select(_ => Guid.NewGuid()).ToArray();
        public int Peak { get; private set; }
        public int Count(string function) { lock (gate) return counts.GetValueOrDefault(function); }
        public string[] OrderFor(Guid project) { lock (gate) return order.TryGetValue(project, out var o) ? [.. o] : []; }
        public void Reset() { lock (gate) { counts.Clear(); order.Clear(); Peak = 0; } }

        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
        {
            var function = request.RequestUri!.AbsolutePath.Split('/').Last();
            var body = request.Content is null ? null : JsonNode.Parse(await request.Content.ReadAsStringAsync(cancellationToken)) as JsonObject;
            var project = body?["p_project"] is { } p && Guid.TryParse(p.GetValue<string>(), out var id) ? id : (Guid?)null;
            lock (gate)
            {
                counts[function] = counts.GetValueOrDefault(function) + 1;
                if (project is { } pid) (order.TryGetValue(pid, out var list) ? list : order[pid] = []).Add(function);
                Peak = Math.Max(Peak, ++inFlight);
            }
            try { await Task.Delay(delay, cancellationToken); }
            finally { lock (gate) inFlight--; }
            string answer = function switch
            {
                "armory_my_projects" => new JsonArray(ProjectIds.Select((pid, i) => (JsonNode)new JsonObject
                {
                    ["id"] = pid.ToString(), ["name"] = "Project " + (i + 1), ["role"] = "mentor", ["pinned_release"] = 2025,
                    ["release_gate"] = "warn", ["archived"] = false, ["can_take_back"] = true,
                }).ToArray()).ToJsonString(),
                "armory_list_changes" or "armory_project_files" or "armory_list_folder_paths" => "[]",
                _ => "null",
            };
            return new HttpResponseMessage(HttpStatusCode.OK) { Content = new StringContent(answer, Encoding.UTF8, "application/json") };
        }
    }
}
