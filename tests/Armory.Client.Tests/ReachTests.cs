using System.Net;
using System.Net.Sockets;
using Armory.Client;
using Armory.Telemetry;

namespace Armory.Client.Tests;

// 0.6.2: a failed call says whether the server was asked at all. Every 0.6.1 serverOutage
// incident was this computer's own name lookup or network (f17b6d52: every call failed in 1 to
// 4 ms, and the update check said "No such host is known" for github.com at the same time).
public sealed class ReachTests
{
    [Fact]
    public async Task No_name_and_no_route_are_this_computer_and_any_answer_or_timeout_is_the_server()
    {
        // The server was never asked: these are this computer's network.
        Assert.Equal(FlightRecorder.NoNetwork, await FailureOf(_ => throw new HttpRequestException(HttpRequestError.NameResolutionError, "No such host is known.")));
        Assert.Equal(FlightRecorder.NoNetwork, await FailureOf(_ => throw new HttpRequestException("x", new SocketException((int)SocketError.HostNotFound))));
        Assert.Equal(FlightRecorder.NoNetwork, await FailureOf(_ => throw new HttpRequestException("x", new SocketException((int)SocketError.NetworkUnreachable))));
        // Something answered, or the connection was made and failed: the server's side.
        Assert.Equal("offline", await FailureOf(_ => throw new HttpRequestException("x", new SocketException((int)SocketError.ConnectionRefused))));
        Assert.Equal("offline", await FailureOf(_ => throw new HttpRequestException(HttpRequestError.SecureConnectionError, "tls")));
        Assert.Equal("offline", await FailureOf(_ => throw new TaskCanceledException("slow")));
        Assert.Equal("offline", await FailureOf(_ => new HttpResponseMessage(HttpStatusCode.ServiceUnavailable) { Content = new StringContent("") }));
        // The positive control: the same client and session call through when the server answers.
        Assert.Null(await FailureOf(_ => new HttpResponseMessage(HttpStatusCode.OK) { Content = new StringContent("[]") }));
    }

    [Fact]
    public void An_availability_failure_is_this_computer_only_when_every_failed_call_behind_it_was()
    {
        var recorder = new FlightRecorder();
        recorder.Rpc("armory_my_projects", 2, 0, FlightRecorder.NoNetwork);
        recorder.Rpc("armory_heartbeat", 1, 0, FlightRecorder.NoNetwork);
        recorder.ServerAvailability(false);
        Assert.Equal(FlightRecorder.ThisComputer, recorder.Snapshot(1)[0].Detail);
        Assert.Equal(FlightRecorder.ThisComputer, FlightJson.Event(recorder.Snapshot(1)[0], DateTimeOffset.UnixEpoch)["reason"]!.GetValue<string>());
        // One call that reached the server and failed there makes it the server's.
        recorder.Rpc("armory_my_projects", 2, 0, FlightRecorder.NoNetwork);
        recorder.Rpc("armory_heartbeat", 15_000, 0, "offline");
        recorder.ServerAvailability(false);
        Assert.Null(recorder.Snapshot(1)[0].Detail);
        // Counted afresh after each availability event; a success never carries a reason.
        recorder.Rpc("armory_heartbeat", 1, 0, FlightRecorder.NoNetwork);
        recorder.ServerAvailability(true);
        Assert.Null(recorder.Snapshot(1)[0].Detail);
        recorder.ServerAvailability(false);
        Assert.Null(recorder.Snapshot(1)[0].Detail);
    }

    private static async Task<string?> FailureOf(Func<HttpRequestMessage, HttpResponseMessage> answer)
    {
        using var http = new HttpClient(new Handler(answer));
        var sessions = new SessionManager(http, new InMemorySecretStore());
        sessions.SignIn(new ArmorySession("https://armory.test", "anon", "access", "refresh", DateTimeOffset.UtcNow.AddHours(1), "a@b.test", Guid.NewGuid(), "IDEA-06"));
        var recorder = new FlightRecorder();
        var client = new PostgrestClient(http, sessions, recorder);
        try { await client.CallAsync("armory_my_projects", new Dictionary<string, object?>()); }
        catch (ArmoryOfflineException) { }
        var e = recorder.Snapshot(1)[0];
        Assert.Equal(FlightKind.Rpc, e.Kind);
        return e.Detail;
    }

    private sealed class Handler(Func<HttpRequestMessage, HttpResponseMessage> answer) : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken) => Task.FromResult(answer(request));
    }
}
