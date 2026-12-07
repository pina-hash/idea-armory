using Armory.Agent.Engine.View;
using Armory.Client;
using Armory.TestSupport;
using static Armory.EndToEnd.Tests.ScenarioTests;

namespace Armory.EndToEnd.Tests;

// The FRC build day (season-readiness drill, 2026-12-07): a whole lab on one team vault at
// once, on the school network profile. Kickoff puts every 10th and 11th grade IDEA class on
// the robot, so a lab of computers syncs, edits and checks in together, and several students
// reach for the same assembly in the same second. The two-computer scenarios prove each rule;
// this proves the rules hold when the whole room moves at the same time. Every count below is
// read from the real database, both directions.
// Sixteen computers hold sixteen sets of database connections at once, so the drill runs on its
// own (the same non-parallel collection as the large vault), never beside other classes.
[Collection(LargeVault.Collection)]
public sealed class LabDayTests
{
    private const int Lab = 16;
    private const string Assembly = "Robot 2027/Drivetrain/Drivetrain.SLDASM";
    private static string Part(int i) => $"Robot 2027/Drivetrain/Part-{i:00}.SLDPRT";
    private static string Student(int i) => $"lab.student{i:00}@students.test";

    [PostgresFact]
    public async Task A_whole_lab_syncs_edits_and_races_for_one_assembly_and_every_rule_holds()
    {
        await using var world = await World.StartAsync();
        world.Latency = LatencyProfile.School;
        var mentor = await world.PersonAsync(Mentor, admin: true);
        var project = await mentor.Api.CreateProjectAsync("Robot 2027", 2027, Guid.NewGuid());
        for (var i = 0; i < Lab; i++) await mentor.Api.AddMemberAsync(project, Student(i), MemberRole.Student, Guid.NewGuid());
        var lab = new List<Computer>();
        for (var i = 0; i < Lab; i++) lab.Add(await world.ComputerAsync($"lab PC {i:00}", Student(i)));
        async Task<Guid> Id(string path) => (await world.QueryAsync("select id from armory_files where project_id=@p and name=@n",
            r => r.GetGuid(0), ("p", project), ("n", Path.GetFileName(path)))).Single();

        // The lead's computer adds the assembly and every part; then the whole lab syncs at once.
        for (var i = 0; i < Lab; i++) lab[0].Write(Part(i), $"part {i} v1");
        lab[0].Write(Assembly, "assembly v1");
        await lab[0].SyncAsync();
        await Task.WhenAll(lab.Select(c => c.SyncAsync()));
        Assert.All(lab, c => Assert.Equal("assembly v1", c.Text(Assembly)));
        Assert.All(lab, c => Assert.All(Enumerable.Range(0, Lab), i => Assert.Equal($"part {i} v1", c.Text(Part(i)))));

        // Everyone checks out their own part, edits and checks in, all at the same time.
        var outs = await Task.WhenAll(lab.Select((c, i) => c.CheckOutAsync(Part(i))));
        Assert.All(outs, r => Assert.True(r.Ok, r.Message));
        for (var i = 0; i < Lab; i++) lab[i].Save(Part(i), $"part {i} v2 by student {i}");
        var ins = await Task.WhenAll(lab.Select((c, i) => c.CheckInAsync(Part(i))));
        Assert.All(ins, r => Assert.True(r.Ok, r.Message));
        for (var i = 0; i < Lab; i++)
        {
            var file = await Id(Part(i));
            Assert.Equal(2, await world.CountAsync("select count(*) from armory_versions where file_id=@f", ("f", file)));
            Assert.Equal(0, await world.CountAsync("select count(*) from armory_side_versions where file_id=@f", ("f", file)));
            Assert.Equal(0, await world.CountAsync("select count(*) from armory_locks where file_id=@f and broken_at is null", ("f", file)));
        }

        // The whole lab reaches for the assembly in the same second: exactly one gets it, every
        // other student is told who has it, and the database holds exactly one live lock.
        var assembly = await Id(Assembly);
        var race = await Task.WhenAll(lab.Select(c => c.CheckOutAsync(Assembly)));
        var winners = race.Select((r, i) => (r, i)).Where(x => x.r.Ok).ToList();
        var (_, winner) = Assert.Single(winners);
        Assert.Equal(Lab - 1, race.Count(r => !r.Ok));
        Assert.All(race.Where(r => !r.Ok), r => Assert.False(string.IsNullOrWhiteSpace(r.Message)));
        Assert.Equal(1, await world.CountAsync("select count(*) from armory_locks where file_id=@f and broken_at is null", ("f", assembly)));
        Assert.Equal(Student(winner), (await world.QueryAsync("select holder_email from armory_locks where file_id=@f and broken_at is null",
            r => r.GetString(0), ("f", assembly))).Single());
        Assert.False(lab[winner].Disk.IsReadOnly(Assembly));

        // The winner saves and checks in; the lab syncs together and converges on every latest
        // version, with nobody left read-write on a file they do not hold.
        lab[winner].Save(Assembly, "assembly v2");
        Assert.True((await lab[winner].CheckInAsync(Assembly)).Ok);
        await Task.WhenAll(lab.Select(c => c.SyncAsync()));
        await Task.WhenAll(lab.Select(c => c.SyncAsync()));
        Assert.All(lab, c => Assert.Equal("assembly v2", c.Text(Assembly)));
        Assert.All(lab, c => Assert.All(Enumerable.Range(0, Lab), i => Assert.Equal($"part {i} v2 by student {i}", c.Text(Part(i)))));
        Assert.All(lab, c => Assert.True(c.Disk.IsReadOnly(Assembly)));
        Assert.All(lab, c => Assert.Empty(c.Disk.OpenWriteViolations));
        Assert.Equal(0, await world.CountAsync("select count(*) from armory_locks where file_id=@f and broken_at is null", ("f", assembly)));
        Assert.Equal(0, await world.CountAsync("select count(*) from armory_side_versions where file_id=@f", ("f", assembly)));
        // Positive control: the race really happened on the server (one lock was taken and released).
        Assert.Equal(2, await world.CountAsync("select count(*) from armory_versions where file_id=@f", ("f", assembly)));
    }
}
