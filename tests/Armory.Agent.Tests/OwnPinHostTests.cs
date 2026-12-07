using Armory.Agent.Engine.View;
using Armory.Core;
using Armory.TestSupport;
using static Armory.Agent.Tests.Lab;

namespace Armory.Agent.Tests;

// A student's own PIN, through the real AgentHost (docs/agent/PROFILES.md, G11 to G14): on a
// computer that asks nobody for a PIN, a student protects their own name with one, from the
// one-time offer after a pick or from Settings; a classmate who picks that name types the PIN
// (with the same waits as ever); only the student or a mentor removes the name; the sign-in moves
// to a name older Armory versions never read while the PIN is on, and back when it is turned off;
// and a mentor turning computer PINs on and off leaves the student's own PIN in force.
public sealed class OwnPinHostTests
{
    private static string SecretsOf(Lab lab, string id) => Path.Combine(lab.Paths.ProfilesFolder, id, "secrets");
    private static bool Has(Lab lab, string id, string secret) => File.Exists(Path.Combine(SecretsOf(lab, id), secret + ProfileStore.SecretExtension));

    [PostgresFact]
    public async Task A_student_protects_their_own_name_and_a_classmate_must_type_the_pin_to_pick_it()
    {
        await using var lab = await StartAsync(shared: true);
        lab.KeepOffers = true;
        await lab.AddAsync(Alex, null);
        await lab.UntilRunningAsync(Alex, Shared);
        // One person on the computer: nobody else can pick the name, so nothing is offered.
        Assert.False(lab.Profiles.Showing);
        Assert.False(lab.Profiles.PinsRequired);

        // Jordan adds himself: two people now, so the offer shows once, for Jordan only.
        var jordan = await AddWithOfferAsync(lab, Jordan);
        Assert.Equal((PickerSteps.OfferPin, jordan, PickerOwn.Offer), (lab.Step.Kind, lab.Step.ProfileId, lab.Step.Own));
        Assert.Equal(Jordan, lab.InUse);
        // A classmate's name can't be reached from the offer: only the one in use's own.
        Assert.True((await lab.Host.OwnPinAsync(PickerOwn.Lock)).Ok);
        Assert.Equal((PickerSteps.NewPin, jordan, PickerOwn.Lock), (lab.Step.Kind, lab.Step.ProfileId, lab.Step.Own));
        // The usual PIN rules: too easy is refused.
        Assert.False((await lab.Host.SetPinAsync(jordan, "1234")).Ok);
        var set = await lab.Host.SetPinAsync(jordan, "2580");
        Assert.Equal((true, AgentHost.LockedWords), (set.Ok, set.Message));
        Assert.False(lab.Profiles.Showing);
        Assert.True(lab.Tile(Jordan).Locked);
        Assert.True(lab.Tile(Jordan).HasPin);
        Assert.False(lab.Tile(Alex).Locked);
        // The sign-in moved under the name older Armory versions never read; the lock's mark is there.
        Assert.True(Has(lab, jordan, OwnPin.LockedSession));
        Assert.False(Has(lab, jordan, OwnPin.PlainSession));
        Assert.True(Has(lab, jordan, OwnPin.LockSecret));
        // Jordan's engine still works under that sign-in.
        Assert.Equal(Jordan, lab.Host.Sessions.Current!.Email);

        // Alex picks himself: no PIN (his name is not protected), and no offer again for nobody.
        Assert.True((await lab.PickAsync(Alex)).Ok);
        Assert.Equal(PickerSteps.OfferPin, lab.Step.Kind);
        Assert.Equal(lab.IdOf(Alex), lab.Step.ProfileId);
        lab.Host.CancelPicker();
        await lab.UntilRunningAsync(Alex, Shared);

        // Alex picks Jordan: the PIN is asked although the computer asks nobody else.
        Assert.True((await lab.PickAsync(Jordan)).Ok);
        Assert.Equal((PickerSteps.Pin, jordan, (string?)null), (lab.Step.Kind, lab.Step.ProfileId, lab.Step.Own));
        foreach (var _ in Enumerable.Range(0, SharedComputer.FreePinTries))
            Assert.False((await lab.Host.EnterPinAsync(jordan, "0000")).Ok);
        Assert.Equal(30, lab.Step.WaitSeconds);
        Assert.False((await lab.Host.EnterPinAsync(jordan, "2580")).Ok);
        Assert.Equal(Alex, lab.InUse);
        lab.Clock.Advance(TimeSpan.FromSeconds(31));
        Assert.True((await lab.Host.EnterPinAsync(jordan, "2580")).Ok);
        await lab.UntilRunningAsync(Jordan, Shared);
        // Offered once: Jordan's second pick shows no offer.
        Assert.False(lab.Profiles.Showing);
        Assert.DoesNotContain("2580", lab.LogText);
        Assert.Empty(lab.Violations);
    }

    [PostgresFact]
    public async Task Only_the_student_or_a_mentor_removes_a_protected_name_and_turning_it_off_asks_for_the_pin()
    {
        await using var lab = await StartAsync(shared: true);
        await lab.AddAsync(Alex, null);
        await lab.UntilRunningAsync(Alex, Shared);
        await lab.AddAsync(Jordan, null);
        await lab.UntilRunningAsync(Jordan, Shared);
        var jordan = lab.IdOf(Jordan);

        // From Settings: Jordan protects his name.
        Assert.True((await lab.Host.OwnPinAsync(PickerOwn.Lock)).Ok);
        Assert.True((await lab.Host.SetPinAsync(jordan, "2580")).Ok);
        Assert.True(lab.Tile(Jordan).Locked);

        // Alex in use: with PINs off he may remove an unprotected name but not Jordan's.
        Assert.True((await lab.PickAsync(Alex)).Ok);
        await lab.UntilRunningAsync(Alex, Shared);
        Assert.False(lab.Tile(Jordan).CanRemove);
        var refused = await lab.Host.RemoveProfileAsync(jordan);
        Assert.Equal((false, "Jordan protected their name with a PIN. Only they or a mentor can remove it."), (refused.Ok, refused.Message));
        Assert.Contains(lab.Profiles.Profiles, p => p.Email == Jordan);
        // Nor can he turn Jordan's PIN off: only the person in use's own name is reachable.
        Assert.True((await lab.Host.OwnPinAsync(PickerOwn.Unlock)).Ok);
        Assert.True(lab.Tile(Jordan).Locked);
        Assert.False(lab.Tile(Alex).Locked);

        // Jordan back in use (with his PIN): turning it off asks for the PIN first.
        Assert.True((await lab.PickAsync(Jordan, "2580")).Ok);
        await lab.UntilRunningAsync(Jordan, Shared);
        Assert.True((await lab.Host.OwnPinAsync(PickerOwn.Unlock)).Ok);
        Assert.Equal((PickerSteps.Pin, jordan, PickerOwn.Unlock), (lab.Step.Kind, lab.Step.ProfileId, lab.Step.Own));
        // Back changes nothing and returns to his own window, not to the tiles.
        lab.Host.CancelPicker();
        Assert.False(lab.Profiles.Showing);
        Assert.True(lab.Tile(Jordan).Locked);
        Assert.True((await lab.Host.OwnPinAsync(PickerOwn.Unlock)).Ok);
        Assert.False((await lab.Host.EnterPinAsync(jordan, "1357")).Ok);
        Assert.True(lab.Tile(Jordan).Locked);
        var off = await lab.Host.EnterPinAsync(jordan, "2580");
        Assert.Equal((true, "Your PIN is off. Anyone can pick your name again."), (off.Ok, off.Message));
        Assert.False(lab.Tile(Jordan).Locked);
        // PINs off on the computer: the PIN itself is forgotten, and the sign-in is back where every Armory reads it.
        Assert.False(lab.Tile(Jordan).HasPin);
        Assert.True(Has(lab, jordan, OwnPin.PlainSession));
        Assert.False(Has(lab, jordan, OwnPin.LockedSession));
        Assert.False(Has(lab, jordan, OwnPin.LockSecret));
        Assert.Equal(Jordan, lab.Host.Sessions.Current!.Email);
        Assert.Empty(lab.Violations);
    }

    [PostgresFact]
    public async Task A_mentor_turning_computer_pins_on_and_off_leaves_a_students_own_pin_in_force()
    {
        await using var lab = await StartAsync(shared: true);
        await lab.AddAsync(Jordan, null);
        await lab.UntilRunningAsync(Jordan, Shared);
        await lab.AddAsync(Mentor, null);
        await lab.UntilRunningAsync(Mentor, Shared);
        Assert.True((await lab.PickAsync(Jordan)).Ok);
        await lab.UntilRunningAsync(Jordan, Shared);
        var jordan = lab.IdOf(Jordan);
        Assert.True((await lab.Host.OwnPinAsync(PickerOwn.Lock)).Ok);
        Assert.True((await lab.Host.SetPinAsync(jordan, "2580")).Ok);

        // The mentor turns computer PINs on, then off again.
        Assert.True((await lab.PickAsync(Mentor)).Ok);
        await lab.UntilRunningAsync(Mentor, Shared);
        await Until(() => lab.Host.View.Profiles!.CanChangePins, "the mentor's projects read");
        Assert.True((await lab.Host.SetPinsRequiredAsync(true)).Ok);
        Assert.True(lab.Tile(Jordan).Locked);
        var off = await lab.Host.SetPinsRequiredAsync(false);
        Assert.Equal("PINs are off on this computer. Picking a name switches at once, except names protected with their own PIN.", off.Message);
        Assert.True(lab.Tile(Jordan).Locked);
        // The mentor may remove a protected name.
        Assert.True(lab.Tile(Jordan).CanRemove);

        // Jordan's name still asks for his PIN.
        Assert.True((await lab.PickAsync(Jordan)).Ok);
        Assert.Equal((PickerSteps.Pin, jordan), (lab.Step.Kind, lab.Step.ProfileId));
        Assert.True((await lab.Host.EnterPinAsync(jordan, "2580")).Ok);
        await lab.UntilRunningAsync(Jordan, Shared);

        // A restart keeps it: the lock is on disk, and the sign-in under the locked name still works.
        await lab.RestartAsync();
        Assert.True(lab.Tile(Jordan).Locked);
        Assert.True(Has(lab, jordan, OwnPin.LockedSession));
        Assert.Empty(lab.Violations);
    }

    // Add a student with PINs off and wait for the switch, leaving the offer showing.
    private static async Task<string> AddWithOfferAsync(Lab lab, string email)
    {
        lab.Browser.Next = email;
        Assert.True((await lab.Host.AddProfileAsync()).Ok);
        await Until(() => lab.InUse == email && lab.Profiles.Showing && lab.Step.Kind == PickerSteps.OfferPin, email + " added and offered a PIN");
        return lab.IdOf(email);
    }
}
