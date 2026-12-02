namespace Armory.Telemetry.Tests;

// Each glitch rule on its own (docs/agent/TELEMETRY.md, "Triggers"), and the throttle.
public sealed class GlitchRuleTests
{
    [Fact]
    public void One_outage_has_one_incident_until_a_successful_pass_and_never_a_slow_call_incident()
    {
        var (detector, recorder, clock) = Outage();
        // The first failure is never an outage, nor any before it has lasted three minutes.
        Assert.Null(detector.Inspect(Record(recorder, r => r.ServerAvailability(false))));
        clock.Advance(TimeSpan.FromSeconds(179));
        Assert.Null(detector.Inspect(Record(recorder, r => r.ServerAvailability(false))));
        clock.Advance(TimeSpan.FromSeconds(1));
        var glitch = detector.Inspect(Record(recorder, r => r.ServerAvailability(false)));
        Assert.Equal(GlitchKinds.ServerOutage, glitch?.Kind);
        Assert.Equal("Armory could not reach the server for 3 minutes while this computer was awake and on a network. Work stays safe here while it retries with longer waits.",
            glitch!.Summary);
        for (var i = 0; i < 100; i++)
        {
            clock.Advance(TimeSpan.FromMinutes(5));
            Assert.Null(detector.Inspect(Record(recorder, r => r.ServerAvailability(false))));
            Assert.Null(detector.Inspect(Record(recorder, r => r.PassEnd("loop", false, 300_000, 0, 0, 0, 0))));
            Assert.Null(detector.Inspect(Record(recorder, r => r.WindowAction("checkOut", 1, 60_000, false))));
        }
        Assert.Null(detector.Inspect(Record(recorder, r => r.ServerAvailability(true))));
        Assert.False(detector.OutageReported);
        Assert.Null(detector.Inspect(Record(recorder, r => r.ServerAvailability(false))));
        clock.Advance(TimeSpan.FromMinutes(3));
        Assert.Equal(GlitchKinds.ServerOutage, detector.Inspect(Record(recorder, r => r.ServerAvailability(false)))?.Kind);
        Assert.False(FlightJson.Event(Last(r => r.ServerAvailability(false)), DateTimeOffset.UnixEpoch)["online"]!.GetValue<bool>());
    }

    // 0.6.1: about 250 of 0.6.0's outage incidents were lab computers waking from sleep, which they
    // do about every 30 minutes: "No such host is known" for a few seconds, then the server again.
    [Fact]
    public void A_wake_from_sleep_is_never_an_outage_whatever_order_its_events_come_in()
    {
        var (detector, recorder, clock) = Outage();
        for (var cycle = 0; cycle < 48; cycle++)
        {
            // Awake 25 minutes with the server answering, then asleep about 30.
            clock.Advance(TimeSpan.FromMinutes(25));
            Assert.Null(detector.Inspect(Record(recorder, r => r.ServerAvailability(true))));
            // Half the time the last look before the sleep already failed (the network going).
            if (cycle % 2 == 0) Assert.Null(detector.Inspect(Record(recorder, r => r.ServerAvailability(false))));
            Assert.Null(detector.Inspect(Record(recorder, r => r.Power("suspend"))));
            clock.Advance(TimeSpan.FromMinutes(30));
            // The first pass after the wake can fail before Windows says it woke, or after.
            if (cycle % 3 == 0) Assert.Null(detector.Inspect(Record(recorder, r => r.ServerAvailability(false))));
            Assert.Null(detector.Inspect(Record(recorder, r => r.Power(cycle % 4 == 0 ? "frozen" : "resume"))));
            for (var retry = 0; retry < 6; retry++)
            {
                Assert.Null(detector.Inspect(Record(recorder, r => r.ServerAvailability(false))));
                clock.Advance(TimeSpan.FromSeconds(5));
            }
        }
        Assert.False(detector.OutageReported);
    }

    // A short sleep the host heard only as the watch's "frozen" gap, with no suspend before it:
    // the failure before the sleep does not start the measure for the failures after it.
    [Fact]
    public void A_short_sleep_without_a_suspend_restarts_the_measure_at_the_wake()
    {
        var (detector, recorder, clock) = Outage();
        Assert.Null(detector.Inspect(Record(recorder, r => r.ServerAvailability(false))));
        clock.Advance(TimeSpan.FromMinutes(5));
        Assert.Null(detector.Inspect(Record(recorder, r => r.Power("frozen"))));
        Assert.Null(detector.Inspect(Record(recorder, r => r.ServerAvailability(false))));
        clock.Advance(TimeSpan.FromSeconds(30));
        Assert.Null(detector.Inspect(Record(recorder, r => r.ServerAvailability(false))));
        Assert.Null(detector.Inspect(Record(recorder, r => r.ServerAvailability(true))));
        Assert.False(detector.OutageReported);
    }

    // The host never heard the wake (no power event at all): a gap longer than any retry wait
    // between two failures is time that did not run here, and the measure starts again.
    [Fact]
    public void Time_between_two_failures_longer_than_any_retry_wait_does_not_count()
    {
        var (detector, recorder, clock) = Outage();
        Assert.Null(detector.Inspect(Record(recorder, r => r.ServerAvailability(false))));
        clock.Advance(GlitchDetector.OutageLongestGap + TimeSpan.FromSeconds(1));
        Assert.Null(detector.Inspect(Record(recorder, r => r.ServerAvailability(false))));
        clock.Advance(TimeSpan.FromMinutes(2));
        Assert.Null(detector.Inspect(Record(recorder, r => r.ServerAvailability(false))));
        clock.Advance(TimeSpan.FromMinutes(1));
        Assert.Equal(GlitchKinds.ServerOutage, detector.Inspect(Record(recorder, r => r.ServerAvailability(false)))?.Kind);
    }

    // With no network the computer is not trying to reach anyone; the measure starts when the
    // network comes back, and a wake restarts it too.
    [Fact]
    public void An_outage_is_measured_only_while_awake_and_on_a_network()
    {
        var (detector, recorder, clock) = Outage();
        Assert.Null(detector.Inspect(Record(recorder, r => r.Power(GlitchDetector.NetworkDown))));
        for (var i = 0; i < 20; i++)
        {
            Assert.Null(detector.Inspect(Record(recorder, r => r.ServerAvailability(false))));
            clock.Advance(TimeSpan.FromMinutes(1));
        }
        Assert.Null(detector.Inspect(Record(recorder, r => r.Power(GlitchDetector.NetworkUp))));
        Assert.Null(detector.Inspect(Record(recorder, r => r.ServerAvailability(false))));
        clock.Advance(TimeSpan.FromMinutes(2));
        Assert.Null(detector.Inspect(Record(recorder, r => r.ServerAvailability(false))));
        Assert.Null(detector.Inspect(Record(recorder, r => r.Power("resume"))));
        clock.Advance(TimeSpan.FromMinutes(2));
        Assert.Null(detector.Inspect(Record(recorder, r => r.ServerAvailability(false))));
        clock.Advance(TimeSpan.FromMinutes(1));
        // Three minutes since the wake, every failure awake and on a network: now it is one.
        Assert.Equal(GlitchKinds.ServerOutage, detector.Inspect(Record(recorder, r => r.ServerAvailability(false)))?.Kind);
    }

    // 0.6.2: a failure the server never saw (no name, no route) is this computer's network. It never
    // becomes a serverOutage however long it lasts, and becomes one computerNetwork note after
    // fifteen minutes awake, once until the server answers again.
    [Fact]
    public void This_computers_own_network_is_never_a_server_outage_and_is_noted_once()
    {
        var (detector, recorder, clock) = Outage();
        void Local() { recorder.Rpc("armory_heartbeat", 2, 0, FlightRecorder.NoNetwork); }
        Glitch? noted = null;
        for (var minute = 0; minute <= 60; minute++)
        {
            Local();
            var glitch = detector.Inspect(Record(recorder, r => r.ServerAvailability(false)));
            Assert.NotEqual(GlitchKinds.ServerOutage, glitch?.Kind);
            if (glitch is not null) { Assert.Null(noted); noted = glitch; Assert.Equal(15, minute); }
            clock.Advance(TimeSpan.FromMinutes(1));
        }
        Assert.Equal(GlitchKinds.ComputerNetwork, noted?.Kind);
        Assert.Contains("not a server outage", noted!.Summary);
        Assert.False(detector.OutageReported);
        // The positive control: the same span with failures the server saw is an outage at 3 minutes.
        Assert.Null(detector.Inspect(Record(recorder, r => r.ServerAvailability(true))));
        for (var minute = 0; minute <= 3; minute++)
        {
            recorder.Rpc("armory_heartbeat", 15_000, 0, "offline");
            var glitch = detector.Inspect(Record(recorder, r => r.ServerAvailability(false)));
            Assert.Equal(minute == 3 ? GlitchKinds.ServerOutage : null, glitch?.Kind);
            clock.Advance(TimeSpan.FromMinutes(1));
        }
    }

    // Failures of this computer's network in the middle of server failures do not count toward the
    // outage: the measure starts again after them.
    [Fact]
    public void A_server_outage_is_measured_from_the_last_failure_of_this_computers_network()
    {
        var (detector, recorder, clock) = Outage();
        recorder.Rpc("armory_heartbeat", 15_000, 0, "offline");
        Assert.Null(detector.Inspect(Record(recorder, r => r.ServerAvailability(false))));
        clock.Advance(TimeSpan.FromMinutes(2));
        recorder.Rpc("armory_heartbeat", 2, 0, FlightRecorder.NoNetwork);
        Assert.Null(detector.Inspect(Record(recorder, r => r.ServerAvailability(false))));
        clock.Advance(TimeSpan.FromMinutes(2));
        recorder.Rpc("armory_heartbeat", 15_000, 0, "offline");
        Assert.Null(detector.Inspect(Record(recorder, r => r.ServerAvailability(false))));
        clock.Advance(TimeSpan.FromMinutes(1));
        recorder.Rpc("armory_heartbeat", 15_000, 0, "offline");
        Assert.Equal(GlitchKinds.ServerOutage, detector.Inspect(Record(recorder, r => r.ServerAvailability(false)))?.Kind);
    }

    [Fact]
    public void A_note_about_this_computers_network_is_at_most_one_a_day()
    {
        var throttle = new IncidentThrottle();
        var now = DateTimeOffset.UnixEpoch;
        Assert.True(throttle.TryAdmit(GlitchKinds.ComputerNetwork, now));
        Assert.False(throttle.TryAdmit(GlitchKinds.ComputerNetwork, now.AddHours(23)));
        Assert.True(throttle.TryAdmit(GlitchKinds.ComputerNetwork, now.AddHours(24)));
        Assert.True(throttle.TryAdmit(GlitchKinds.SlowPass, now));
        Assert.True(throttle.TryAdmit(GlitchKinds.SlowPass, now.AddMinutes(10)));
    }

    private static (GlitchDetector Detector, FlightRecorder Recorder, ManualClock Clock) Outage()
    {
        var clock = new ManualClock();
        return (new GlitchDetector(clock: clock), new FlightRecorder(clock: clock), clock);
    }

    private static FlightEvent Record(FlightRecorder recorder, Action<FlightRecorder> record)
    {
        record(recorder);
        return recorder.Snapshot(1)[0];
    }

    private static FlightEvent Last(Action<FlightRecorder> record)
    {
        var recorder = new FlightRecorder(clock: new ManualClock());
        record(recorder);
        return recorder.Snapshot(1)[0];
    }

    [Fact]
    public void An_exception_nothing_handled_is_a_crash_and_a_handled_one_is_not()
    {
        var fatal = Last(r => r.Exception("engine loop", new InvalidOperationException("the state is gone"), fatal: true));
        var glitch = GlitchRules.Crash(fatal);
        Assert.NotNull(glitch);
        Assert.Equal(GlitchKinds.Crash, glitch.Kind);
        Assert.Contains("engine loop", glitch.Summary);
        Assert.Contains("System.InvalidOperationException: the state is gone", glitch.Summary);
        Assert.Null(GlitchRules.Crash(Last(r => r.Exception("file", new IOException("in use")))));
        Assert.Equal(GlitchKinds.Crash, new GlitchDetector().Inspect(fatal)?.Kind);
    }

    [Fact]
    public void The_previous_run_ending_without_a_word_is_a_crash()
    {
        var glitch = GlitchRules.PreviousRunEnded("2026-10-07T18:00:00.000Z pass: moving 12 of 40 files (loop)");
        Assert.Equal(GlitchKinds.Crash, glitch.Kind);
        Assert.Contains("ended unexpectedly", glitch.Summary);
        Assert.Contains("pass: moving 12 of 40 files", glitch.Summary);
        Assert.Null(glitch.Trigger);
    }

    [Fact]
    public void A_window_action_slower_than_ten_seconds_is_a_slow_action()
    {
        Assert.Null(GlitchRules.SlowAction(Last(r => r.WindowAction("checkOut", 2, 10_000, true))));
        var glitch = GlitchRules.SlowAction(Last(r => r.WindowAction("checkOut", 2, 10_001, true)));
        Assert.Equal(GlitchKinds.SlowAction, glitch?.Kind);
        Assert.Equal("The window waited 10.0 s for checkOut (2 targets) to answer.", glitch!.Summary);
        Assert.Null(GlitchRules.SlowAction(Last(r => r.PassEnd("loop", false, 90_000, 0, 0, 0, 0))));
    }

    [Fact]
    public void A_pass_slower_than_sixty_seconds_is_a_slow_pass()
    {
        Assert.Null(GlitchRules.SlowPass(Last(r => r.PassEnd("loop", false, 60_000, 0, 0, 0, 0))));
        var glitch = GlitchRules.SlowPass(Last(r => r.PassEnd("loop", false, 74_000, 0, 0, 0, 3)));
        Assert.Equal(GlitchKinds.SlowPass, glitch?.Kind);
        Assert.Equal("A loop pass took 74.0 s: 0 downloaded, 0 uploaded, 0 kept copies, 3 refused.", glitch!.Summary);
        // 0.4.0: a pass that moved files runs its slice of about a minute by design (0.3.3 sent
        // "61.8 s: 608 downloaded" as slow); past three minutes it is slow all the same.
        Assert.Null(GlitchRules.SlowPass(Last(r => r.PassEnd("loop", false, 61_800, 608, 0, 0, 0))));
        Assert.Null(GlitchRules.SlowPass(Last(r => r.PassEnd("loop", false, 74_000, 12, 3, 1, 0))));
        Assert.Equal("A loop pass took 181.0 s: 12 downloaded, 3 uploaded, 1 kept copies, 0 refused.",
            GlitchRules.SlowPass(Last(r => r.PassEnd("loop", false, 181_000, 12, 3, 1, 0)))?.Summary);
        Assert.Null(GlitchRules.SlowPass(Last(r => r.WindowAction("checkIn", 1, 70_000, true))));
    }

    // 0.4.2: judged by the work too (the field round asked for time per file, not wall time). Each
    // file moved gives a pass 250 ms more past the first minute, never less than three minutes.
    [Fact]
    public void A_pass_that_moved_many_files_is_judged_by_its_work()
    {
        Assert.Equal(60_000, GlitchRules.SlowPassLimitMs(0));
        Assert.Equal(180_000, GlitchRules.SlowPassLimitMs(12));
        Assert.Equal(810_000, GlitchRules.SlowPassLimitMs(3_000));
        // 3,000 files in five minutes is ten a second: not slow. 2 files in five minutes is.
        Assert.Null(GlitchRules.SlowPass(Last(r => r.PassEnd("loop", false, 300_000, 3_000, 0, 0, 0))));
        Assert.Equal(GlitchKinds.SlowPass, GlitchRules.SlowPass(Last(r => r.PassEnd("loop", false, 300_000, 2, 0, 0, 0)))?.Kind);
        // IDEA-06's 28c4c6c6: 486 downloaded in 61.8 s.
        Assert.Null(GlitchRules.SlowPass(Last(r => r.PassEnd("loop", false, 61_820, 486, 0, 0, 0))));
        // Idle passes of minutes that moved nothing are still slow (unless the computer slept).
        Assert.Equal(GlitchKinds.SlowPass, GlitchRules.SlowPass(Last(r => r.PassEnd("loop", false, 852_100, 0, 0, 0, 0)))?.Kind);
    }

    // The computer slept in the middle of a pass (0.3.3: a 52 minute "pass" on IDEA-06 was the
    // computer asleep): no slowPass. A slow pass that starts after it woke is still one.
    [Fact]
    public void A_pass_the_computer_slept_through_is_not_a_slow_pass()
    {
        var detector = new GlitchDetector();
        var recorder = new FlightRecorder(clock: new ManualClock());
        FlightEvent Next(Action<FlightRecorder> record) { record(recorder); return recorder.Snapshot(1)[0]; }
        Assert.Null(GlitchRules.SlowPass(Next(r => r.PassEnd("loop", true, 3_134_550, 0, 0, 0, 0)), slept: true));
        Assert.Null(detector.Inspect(Next(r => r.PassStart("loop"))));
        Assert.Null(detector.Inspect(Next(r => r.Power("suspend"))));
        Assert.Null(detector.Inspect(Next(r => r.Power("resume"))));
        Assert.Null(detector.Inspect(Next(r => r.PassEnd("loop", true, 3_134_550, 0, 0, 0, 0))));
        Assert.Null(detector.Inspect(Next(r => r.PassStart("loop"))));
        Assert.Equal(GlitchKinds.SlowPass, detector.Inspect(Next(r => r.PassEnd("loop", true, 74_000, 0, 0, 0, 0)))?.Kind);
        // dea68d90 (IDEA-06, Dec 2): "going to sleep", then a pass starts as Windows suspends
        // Armory, and the pass ends 1,490 s later before the wake is delivered. Not slow, and
        // neither is a pass that starts after the suspend and ends after the wake.
        Assert.Null(detector.Inspect(Next(r => r.Power("suspend"))));
        Assert.Null(detector.Inspect(Next(r => r.PassStart("loop"))));
        Assert.Null(detector.Inspect(Next(r => r.PassEnd("loop", true, 1_490_355, 0, 0, 0, 0))));
        Assert.Null(detector.Inspect(Next(r => r.PassStart("loop"))));
        Assert.Null(detector.Inspect(Next(r => r.Power("resume"))));
        Assert.Null(detector.Inspect(Next(r => r.PassEnd("loop", true, 1_490_355, 0, 0, 0, 0))));
        // Awake again: a slow pass is a slow pass.
        Assert.Null(detector.Inspect(Next(r => r.PassStart("loop"))));
        Assert.Equal(GlitchKinds.SlowPass, detector.Inspect(Next(r => r.PassEnd("loop", true, 74_000, 0, 0, 0, 0)))?.Kind);
        var power = FlightJson.Event(Next(r => r.Power("resume")), DateTimeOffset.UnixEpoch);
        Assert.Equal("power", (string?)power["kind"]);
        Assert.Equal("resume", (string?)power["mode"]);
    }

    // One open-files question (0.3.3, feedback N6) in the flight: its time, its files and whether
    // the platform gave up at its budget.
    [Fact]
    public void An_open_files_question_is_one_flight_event()
    {
        var recorder = new FlightRecorder(clock: new ManualClock());
        recorder.OpenFiles(2_004, 1_467, timedOut: true);
        var written = FlightJson.Event(recorder.Snapshot(1)[0], DateTimeOffset.UnixEpoch);
        Assert.Equal("openFiles", (string?)written["kind"]);
        Assert.Equal(2_004, (long?)written["ms"]);
        Assert.Equal(1_467, (int?)written["files"]);
        Assert.Equal(true, (bool?)written["timedOut"]);
        Assert.Null(new GlitchDetector().Inspect(recorder.Snapshot(1)[0]));
    }

    [Fact]
    public void The_same_file_failing_three_times_in_a_row_is_a_repeated_failure()
    {
        var detector = new GlitchDetector();
        var recorder = new FlightRecorder(clock: new ManualClock());
        Glitch? Fail(string path)
        {
            recorder.FileFailed(path, new IOException("The process cannot access the file"));
            return detector.Inspect(recorder.Snapshot(1)[0]);
        }
        Assert.Null(Fail("Robot/Plate.SLDPRT"));
        Assert.Null(Fail("Robot/Plate.SLDPRT"));
        Assert.Null(Fail("Robot/Gear.SLDPRT")); // another file never counts toward this one
        var third = Fail("robot/plate.sldprt"); // paths compare as Windows compares them
        Assert.Equal(GlitchKinds.RepeatedFailure, third?.Kind);
        Assert.Contains("failed 3 times in a row", third!.Summary);
        Assert.Contains("IOException", third.Summary);
        // The count starts again after a glitch, and a success in between breaks the row.
        Assert.Null(Fail("Robot/Plate.SLDPRT"));
        Assert.Null(Fail("Robot/Gear.SLDPRT"));
        recorder.FileRecovered("Robot/Gear.SLDPRT");
        Assert.Null(detector.Inspect(recorder.Snapshot(1)[0]));
        Assert.Null(Fail("Robot/Gear.SLDPRT"));
        Assert.Null(Fail("Robot/Gear.SLDPRT"));
        Assert.NotNull(Fail("Robot/Gear.SLDPRT"));

        var rule = new RepeatedFailureRule();
        Assert.Equal(0, rule.Failed("a"));
        rule.Succeeded("a");
        Assert.Equal(0, rule.Failed("a"));
        Assert.Equal(0, rule.Failed("a"));
        Assert.Equal(3, rule.Failed("a"));
        Assert.Equal(0, rule.Tracked);
    }

    [Fact]
    public void A_repaired_check_out_is_its_own_incident()
    {
        var glitch = GlitchRules.RepairedCheckout(Last(r => r.RepairedCheckout("Robot 2027/Drivetrain/Plate.SLDPRT")));
        Assert.Equal(GlitchKinds.RepairedCheckout, glitch?.Kind);
        Assert.Contains("Robot 2027/Drivetrain/Plate.SLDPRT", glitch!.Summary);
        Assert.Null(GlitchRules.RepairedCheckout(Last(r => r.ReadOnlyBroken("x"))));
    }

    [Fact]
    public void A_file_writable_that_should_be_read_only_is_its_own_incident()
    {
        var glitch = GlitchRules.ReadOnlyBroken(Last(r => r.ReadOnlyBroken("Robot 2027/Drivetrain/Plate.SLDPRT")));
        Assert.Equal(GlitchKinds.ReadOnlyBroken, glitch?.Kind);
        Assert.Contains("should have been read-only", glitch!.Summary);
        Assert.Null(GlitchRules.ReadOnlyBroken(Last(r => r.RepairedCheckout("x"))));
    }

    [Fact]
    public void At_most_one_incident_per_kind_per_ten_minutes_and_a_users_report_is_never_held()
    {
        var throttle = new IncidentThrottle();
        var t0 = new DateTimeOffset(2026, 10, 7, 18, 0, 0, TimeSpan.Zero);
        Assert.True(throttle.TryAdmit(GlitchKinds.SlowPass, t0));
        Assert.False(throttle.TryAdmit(GlitchKinds.SlowPass, t0.AddMinutes(9.9)));
        Assert.True(throttle.TryAdmit(GlitchKinds.SlowAction, t0.AddMinutes(1)));
        Assert.True(throttle.TryAdmit(GlitchKinds.SlowPass, t0.AddMinutes(10)));
        for (var i = 0; i < 5; i++) Assert.True(throttle.TryAdmit(GlitchKinds.UserReport, t0));
        // An earlier run's files count too.
        var next = new IncidentThrottle();
        next.Seed(GlitchKinds.Crash, t0);
        Assert.False(next.TryAdmit(GlitchKinds.Crash, t0.AddMinutes(5)));
        Assert.True(next.TryAdmit(GlitchKinds.Crash, t0.AddMinutes(11)));
    }

    [Fact]
    public void A_summary_is_one_line_of_at_most_five_hundred_characters()
    {
        var glitch = GlitchRules.UserReport("bug", "It froze\nwhen I pressed Check in. " + new string('x', 900));
        Assert.True(glitch.Summary.Length <= 500);
        Assert.DoesNotContain('\n', glitch.Summary);
        Assert.StartsWith("Reported from the window (bug): It froze when I pressed Check in.", glitch.Summary);
        Assert.Equal(11, GlitchKinds.All.Count);
    }

    [Fact]
    public void A_cleanup_that_gave_way_and_a_launch_that_could_not_reach_armory_are_their_own_incidents()
    {
        var retire = GlitchRules.RetireFailed("deferred: another retirement owns the inventory\n(exit 1)");
        Assert.Equal(GlitchKinds.RetireFailed, retire.Kind);
        Assert.Equal("retireFailed", retire.Kind);
        Assert.StartsWith("Armory opened, but the cleanup of other Armory installs did not finish: deferred", retire.Summary);
        Assert.DoesNotContain('\n', retire.Summary);
        var blocked = GlitchRules.StartupBlocked("no answer in 5 s from process 4120");
        Assert.Equal("startupBlocked", blocked.Kind);
        Assert.Contains("process 4120", blocked.Summary);
        Assert.Null(blocked.Trigger);
        // Both are one word, as the site's armory_submit_app_incident requires.
        Assert.All(GlitchKinds.All, kind => Assert.Matches("^[A-Za-z][A-Za-z0-9_-]{0,39}$", kind));
    }
}
