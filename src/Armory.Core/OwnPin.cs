namespace Armory.Core;

// A student's own PIN on a shared computer (docs/agent/PROFILES.md, G11 to G14). A student wrote
// from the app: "i would like a pin for my account please". Until then a PIN was asked only when a
// mentor turned PINs on for the whole computer. Now any student may lock their own name with a
// 4-digit PIN, whatever the computer asks, and take the lock off again. The PIN itself is the same
// PIN as ever (PinHash: PBKDF2, the same waits after wrong tries, never a lockout for good, Forgot
// your PIN = the browser sign-in as that same account). These are the rules; none touches a disk.

// What turning "Lock my name with a PIN" on does.
public enum OwnLockStart
{
    // Already locked: nothing changes.
    AlreadyLocked,
    // The computer asks everyone for a PIN and this student has one: that PIN becomes their lock
    // at once, so it stays when a mentor turns computer PINs off. No new PIN is asked.
    KeepThePinYouHave,
    // Choose a new PIN (typed twice). An old PIN that was not in force (chosen under 0.3.3's old
    // default, then never asked) is replaced without being asked for: nobody may remember it.
    ChooseAPin,
}

// Where a locked student's sign-in is kept, and what to move (the "Going back" rule).
public enum OwnLockMove { None, PlainToLocked, LockedToPlain }

public static class OwnPin
{
    // The name a profile's sign-in is kept under, unlocked (every Armory since 0.3.3 reads it) and
    // locked (only an Armory that knows the lock reads it). Hiding a locked student's sign-in from
    // older Armory versions is what keeps the lock safe if the computer ever goes back to one: an
    // older Armory finds no sign-in for that name and asks for the Google sign-in as that same
    // account before anyone can use it (its "Sign in again" step checks the address).
    public const string PlainSession = "armory-session", LockedSession = "armory-session-locked";
    // The lock itself: a small protected secret beside the PIN, so an older Armory rewriting the PIN
    // record (it does not know the lock) can never drop it.
    public const string LockSecret = "armory-pin-lock";

    // Whether picking this name asks for a PIN: the computer asks everyone, or the student locked
    // their own name.
    public static bool AsksForPin(bool pinsRequired, bool ownLock) => pinsRequired || ownLock;

    // A PIN is in force when it is asked at the picker; only then does changing or removing it ask
    // for the PIN first (a classmate at an unlocked window must not be able to take the lock off).
    public static bool NeedsCurrentPin(bool pinsRequired, bool ownLock, bool hasPin) => hasPin && AsksForPin(pinsRequired, ownLock);

    public static OwnLockStart Start(bool pinsRequired, bool ownLock, bool hasPin)
        => ownLock ? OwnLockStart.AlreadyLocked : pinsRequired && hasPin ? OwnLockStart.KeepThePinYouHave : OwnLockStart.ChooseAPin;

    // Taking the lock off forgets the PIN too, unless the computer still asks everyone for one.
    public static bool UnlockKeepsPin(bool pinsRequired) => pinsRequired;

    // What a mentor turning computer PINs on or off does to a student's own lock: nothing. The lock
    // is the student's choice, not the computer's, so it stays either way (a mentor who must undo
    // it removes the student from the computer, which forgets their sign-in, PIN and lock). The
    // answer is whether the name still asks for a PIN after the change.
    public static bool AsksAfterComputerChange(bool ownLock, bool pinsNowRequired) => AsksForPin(pinsNowRequired, ownLock);

    // The picker's one-time offer, right after a student picks their name: only where others can
    // pick it (two or more people), the computer does not already ask for PINs, the name is not
    // locked, and the student has not been offered before.
    public static bool Offer(int people, bool pinsRequired, bool ownLock, bool offeredBefore)
        => people >= 2 && !pinsRequired && !ownLock && !offeredBefore;

    // Who may remove a student from this computer (SharedComputer.CanRemove, widened): with PINs
    // off anyone may remove anyone, except a student who locked their name, whom only they or a
    // mentor may remove. Removing forgets a sign-in, so it could undo someone's lock.
    public static bool CanRemove(bool self, bool mentorInUse, bool pinsRequired, bool targetLocked)
        => self || mentorInUse || (!pinsRequired && !targetLocked);

    // Where the sign-in is read from, and what to move first. Locked: the locked name, but a plain
    // one found beside it is newer (an older Armory signed this student in again with Google) and
    // replaces it. Unlocked: the plain name, and a locked one left by a lock being taken off (a
    // crash between the two steps) moves back.
    public static OwnLockMove Move(bool locked, bool plainExists, bool lockedExists)
        => locked ? (plainExists ? OwnLockMove.PlainToLocked : OwnLockMove.None)
            : (lockedExists && !plainExists ? OwnLockMove.LockedToPlain : OwnLockMove.None);

    public static string SessionName(bool locked) => locked ? LockedSession : PlainSession;
}
