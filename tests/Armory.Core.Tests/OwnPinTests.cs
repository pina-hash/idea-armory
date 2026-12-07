using Armory.Core;

namespace Armory.Core.Tests;

// A student's own PIN (docs/agent/PROFILES.md, G11 to G14): one test per rule in OwnPin, plus the
// PIN rules it reuses (PinHash's waits and the never-a-lockout rule) seen through a lock.
public sealed class OwnPinTests
{
    [Fact]
    public void A_name_asks_for_a_pin_when_the_computer_asks_or_the_student_locked_it()
    {
        Assert.False(OwnPin.AsksForPin(pinsRequired: false, ownLock: false));
        Assert.True(OwnPin.AsksForPin(pinsRequired: false, ownLock: true));
        Assert.True(OwnPin.AsksForPin(pinsRequired: true, ownLock: false));
        Assert.True(OwnPin.AsksForPin(pinsRequired: true, ownLock: true));
    }

    [Fact]
    public void Changing_or_removing_asks_for_the_pin_only_while_it_is_in_force()
    {
        Assert.True(OwnPin.NeedsCurrentPin(pinsRequired: false, ownLock: true, hasPin: true));
        Assert.True(OwnPin.NeedsCurrentPin(pinsRequired: true, ownLock: false, hasPin: true));
        // An old PIN from 0.3.3's default that nobody is ever asked for is never asked for here either.
        Assert.False(OwnPin.NeedsCurrentPin(pinsRequired: false, ownLock: false, hasPin: true));
        // No PIN at all: nothing to ask (the lock without a PIN sends the student to the browser sign-in).
        Assert.False(OwnPin.NeedsCurrentPin(pinsRequired: false, ownLock: true, hasPin: false));
    }

    [Fact]
    public void Turning_the_lock_on_keeps_a_pin_in_force_and_otherwise_asks_for_a_new_one()
    {
        Assert.Equal(OwnLockStart.AlreadyLocked, OwnPin.Start(pinsRequired: false, ownLock: true, hasPin: true));
        Assert.Equal(OwnLockStart.AlreadyLocked, OwnPin.Start(pinsRequired: true, ownLock: true, hasPin: true));
        Assert.Equal(OwnLockStart.KeepThePinYouHave, OwnPin.Start(pinsRequired: true, ownLock: false, hasPin: true));
        Assert.Equal(OwnLockStart.ChooseAPin, OwnPin.Start(pinsRequired: true, ownLock: false, hasPin: false));
        Assert.Equal(OwnLockStart.ChooseAPin, OwnPin.Start(pinsRequired: false, ownLock: false, hasPin: false));
        // A leftover PIN that was never in force is replaced, not reused: the student may not remember it.
        Assert.Equal(OwnLockStart.ChooseAPin, OwnPin.Start(pinsRequired: false, ownLock: false, hasPin: true));
    }

    [Fact]
    public void Taking_the_lock_off_forgets_the_pin_unless_the_computer_still_asks_for_one()
    {
        Assert.False(OwnPin.UnlockKeepsPin(pinsRequired: false));
        Assert.True(OwnPin.UnlockKeepsPin(pinsRequired: true));
    }

    [Fact]
    public void A_mentor_turning_computer_pins_off_leaves_a_students_own_lock_in_force()
    {
        Assert.True(OwnPin.AsksAfterComputerChange(ownLock: true, pinsNowRequired: false));
        Assert.True(OwnPin.AsksAfterComputerChange(ownLock: true, pinsNowRequired: true));
        Assert.False(OwnPin.AsksAfterComputerChange(ownLock: false, pinsNowRequired: false));
        Assert.True(OwnPin.AsksAfterComputerChange(ownLock: false, pinsNowRequired: true));
    }

    [Fact]
    public void The_picker_offers_a_lock_once_and_only_where_someone_else_could_pick_the_name()
    {
        Assert.True(OwnPin.Offer(people: 2, pinsRequired: false, ownLock: false, offeredBefore: false));
        Assert.True(OwnPin.Offer(people: 30, pinsRequired: false, ownLock: false, offeredBefore: false));
        Assert.False(OwnPin.Offer(people: 1, pinsRequired: false, ownLock: false, offeredBefore: false));
        Assert.False(OwnPin.Offer(people: 2, pinsRequired: true, ownLock: false, offeredBefore: false));
        Assert.False(OwnPin.Offer(people: 2, pinsRequired: false, ownLock: true, offeredBefore: false));
        Assert.False(OwnPin.Offer(people: 2, pinsRequired: false, ownLock: false, offeredBefore: true));
    }

    [Fact]
    public void Only_the_student_or_a_mentor_removes_a_locked_name()
    {
        // Unlocked: as SharedComputer.CanRemove always said.
        foreach (var self in new[] { false, true })
            foreach (var mentor in new[] { false, true })
                foreach (var pins in new[] { false, true })
                    Assert.Equal(SharedComputer.CanRemove(self, mentor, pins), OwnPin.CanRemove(self, mentor, pins, targetLocked: false));
        // Locked: a classmate with PINs off may not; the student and a mentor may.
        Assert.False(OwnPin.CanRemove(self: false, mentorInUse: false, pinsRequired: false, targetLocked: true));
        Assert.True(OwnPin.CanRemove(self: true, mentorInUse: false, pinsRequired: false, targetLocked: true));
        Assert.True(OwnPin.CanRemove(self: false, mentorInUse: true, pinsRequired: false, targetLocked: true));
        Assert.False(OwnPin.CanRemove(self: false, mentorInUse: false, pinsRequired: true, targetLocked: true));
    }

    [Fact]
    public void A_locked_sign_in_is_kept_where_an_older_armory_never_reads_it()
    {
        Assert.Equal(OwnPin.PlainSession, OwnPin.SessionName(false));
        Assert.Equal(OwnPin.LockedSession, OwnPin.SessionName(true));
        Assert.NotEqual(OwnPin.PlainSession, OwnPin.LockedSession);
        // Locking: the plain sign-in moves to the locked name.
        Assert.Equal(OwnLockMove.PlainToLocked, OwnPin.Move(locked: true, plainExists: true, lockedExists: false));
        // An older Armory signed the student in again with Google: the plain one is newer and wins.
        Assert.Equal(OwnLockMove.PlainToLocked, OwnPin.Move(locked: true, plainExists: true, lockedExists: true));
        Assert.Equal(OwnLockMove.None, OwnPin.Move(locked: true, plainExists: false, lockedExists: true));
        Assert.Equal(OwnLockMove.None, OwnPin.Move(locked: true, plainExists: false, lockedExists: false));
        // Unlocking (or a crash halfway through it): the locked one moves back only when no plain one is there.
        Assert.Equal(OwnLockMove.LockedToPlain, OwnPin.Move(locked: false, plainExists: false, lockedExists: true));
        Assert.Equal(OwnLockMove.None, OwnPin.Move(locked: false, plainExists: true, lockedExists: true));
        Assert.Equal(OwnLockMove.None, OwnPin.Move(locked: false, plainExists: true, lockedExists: false));
    }

    [Fact]
    public void An_own_pin_uses_the_same_waits_and_never_locks_a_student_out_for_good()
    {
        var record = PinHash.Create("2580", iterations: 1000);
        var now = DateTimeOffset.Parse("2026-12-07T15:00:00Z");
        for (var i = 0; i < SharedComputer.FreePinTries; i++)
        {
            Assert.Equal(PinCheck.Wrong, PinHash.Check(record, "1357", now, out var next));
            record = next;
        }
        Assert.Equal(now + SharedComputer.FirstPinWait, record.WaitUntil);
        Assert.Equal(PinCheck.Waiting, PinHash.Check(record, "2580", now, out _));
        // Many more wrong tries never wait longer than 15 minutes, and the right PIN then works.
        for (var i = 0; i < 40; i++)
        {
            now = record.WaitUntil ?? now;
            PinHash.Check(record, "1357", now, out record);
        }
        Assert.True(record.WaitUntil - now <= SharedComputer.LongestPinWait);
        Assert.Equal(PinCheck.Right, PinHash.Check(record, "2580", record.WaitUntil!.Value, out var cleared));
        Assert.Equal(0, cleared.WrongTries);
    }
}
