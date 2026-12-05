namespace Armory.Core;

public sealed record Revision(string Id, string? Hash, string Author)
{
    public bool IsTombstone => Hash is null;
}
public enum LockOwnership { Free, ThisDevice, MyOtherDevice, OtherPerson }
public enum SyncActionKind { None, Download, Upload, AcquireLockThenUpload, SaveSideVersion, MoveLocalToRecovery, NotifyNewerVersionWaiting, Refuse, ProposeTombstone }
public enum IntentKind { AcquireLock, Upload, Tombstone }
public sealed record PendingIntent(IntentKind Kind, VaultPath Path, string? Hash);
public sealed record SyncInput(VaultPath Path, Revision? Base, string? LocalHash, Revision? Remote,
    LockOwnership Lock, bool IsOpen, bool IsOnline, bool LockWasBroken = false,
    SolidWorksRelease? SavedRelease = null, SolidWorksRelease? PinnedRelease = null, string? PreservedLocalHash = null,
    ReleaseGateMode ReleaseGate = ReleaseGateMode.Enforce,
    CheckoutMode Checkout = CheckoutMode.Automatic, CheckoutRequest Request = CheckoutRequest.None, bool SavedPastReadOnly = false);
// SavedPastReadOnly (0.6.5): the local bytes were saved after someone cleared the read-only bit
// Armory had set, so they were saved without a check out whatever lock this device holds now
// (a crash between taking a lock and making the file writable leaves the bit stale). In Explicit
// mode such bytes are always kept as a kept copy and never become the shared version: both saves
// survive, and the student's is never lost and never shared.
// ReleaseNotChecked marks a SolidWorks upload accepted by a Warn gate without a readable release.
// Why names the reason for every SaveSideVersion in Explicit mode; it is always null in Automatic.
public sealed record SyncAction(SyncActionKind Kind, string? Reason = null, bool ReleaseNotChecked = false, SideVersionReason? Why = null);
public sealed record SyncPlan(SyncInput Expected, IReadOnlyList<SyncAction> Actions, IReadOnlyList<PendingIntent> Intents);

public static class Reconciler
{
    // Plans are conditional: execute in order, await durability, and replan on any changed input.
    // In particular, SaveSideVersion must commit before a following Download is allowed.
    public static SyncPlan Plan(SyncInput input)
    {
        SyncPlan Actions(params SyncAction[] actions) => new(input, actions, []);
        SyncAction Action(SyncActionKind kind, string? reason = null) => new(kind, reason);
        if (!input.Path.IsValid) return Actions(Action(SyncActionKind.Refuse, "Invalid server path; a lead must fix it."));
        var explicitCheckout = input.Checkout == CheckoutMode.Explicit;
        var localChanged = input.LocalHash != input.Base?.Hash;
        var remoteChanged = !SameRevision(input.Base, input.Remote);
        var remoteLive = input.Remote is { IsTombstone: false };
        if (!input.IsOnline)
        {
            List<PendingIntent> intents = [];
            if (localChanged)
            {
                if (input.LocalHash is null) intents.Add(new(IntentKind.Tombstone, input.Path, null));
                else
                {
                    // Explicit: only a check out takes the lock on a shared file, never an offline edit.
                    if (input.Lock != LockOwnership.ThisDevice && !(explicitCheckout && remoteLive))
                        intents.Add(new(IntentKind.AcquireLock, input.Path, input.LocalHash));
                    intents.Add(new(IntentKind.Upload, input.Path, input.LocalHash));
                }
            }
            return new(input, [], intents);
        }

        SyncAction Refresh() => Action(input.IsOpen ? SyncActionKind.NotifyNewerVersionWaiting : SyncActionKind.Download,
            input.IsOpen ? "Close or reload the open file to receive the newer version." : null);
        SyncAction Recover() => Action(input.IsOpen ? SyncActionKind.NotifyNewerVersionWaiting : SyncActionKind.MoveLocalToRecovery);
        if (input.LocalHash is not null && (localChanged || input.LockWasBroken))
        {
            if (input.Remote?.IsTombstone == true && input.PreservedLocalHash == input.LocalHash)
                return Actions(Recover());
            var releaseNotChecked = false;
            if (IsSolidWorks(input.Path))
            {
                var gate = SolidWorksVersionGate.Decide(input.SavedRelease, input.PinnedRelease, input.ReleaseGate);
                if (!gate.Allowed) return Actions(Action(SyncActionKind.Refuse, gate.Problem));
                releaseNotChecked = gate.ReleaseNotChecked;
            }
            SyncAction Commit() => new(input.Lock == LockOwnership.ThisDevice ? SyncActionKind.Upload : SyncActionKind.AcquireLockThenUpload, null, releaseNotChecked);
            SyncAction Keep(SideVersionReason why) => new(SyncActionKind.SaveSideVersion, "Keep local bytes as this student's named side version.",
                releaseNotChecked, explicitCheckout ? why : null);
            // Explicit: bytes saved past the read-only bit are kept, never shared (seed 47605: a
            // crash inside a re-add left the bit stale and a forced save became the shared version).
            if (explicitCheckout && input.SavedPastReadOnly)
            {
                var kept = Keep(input.Remote is { IsTombstone: false } && remoteChanged ? SideVersionReason.Conflict : SideVersionReason.ChangedWithoutCheckOut);
                return input.Remote is { IsTombstone: false } ? Actions(kept, Refresh()) : Actions(kept); // MUTATION: a save past read-only shared
            }
            // Explicit: adding a file (no server record, and no live base: a tracked file whose
            // record is missing is not an add), or re-adding a removed name (which revives its
            // history), takes the lock and shares the first version at once.
            if (explicitCheckout && ((input.Remote is null && input.Base is not { IsTombstone: false }) ||
                (input.Remote is { IsTombstone: true } && (input.Base is null || SameRevision(input.Base, input.Remote)))))
                return Actions(Commit());
            var mustPreserve = input.LockWasBroken || remoteChanged || input.Remote?.IsTombstone == true ||
                input.Lock is LockOwnership.MyOtherDevice or LockOwnership.OtherPerson;
            if (mustPreserve)
            {
                var preserve = Keep(input.LockWasBroken ? SideVersionReason.LockBroken
                    : remoteChanged || input.Remote?.IsTombstone == true ? SideVersionReason.Conflict : SideVersionReason.ChangedWithoutCheckOut);
                // A tombstone never authorizes removing changed local bytes. After side-version
                // acknowledgment, a fresh plan may move the now-preserved local copy to recovery.
                if (input.Remote is null || input.Remote.IsTombstone) return Actions(preserve);
                return Actions(preserve, Refresh()); // MUTATION: conflict preservation
            }
            if (explicitCheckout)
            {
                // A shared file nobody has checked out: keep the bytes, then put the shared version back.
                if (input.Lock == LockOwnership.Free) return Actions(Keep(SideVersionReason.ChangedWithoutCheckOut), Refresh()); // MUTATION: change without a check out
                // Checked out to this device: the shared version advances only at check in.
                return input.Request switch
                {
                    CheckoutRequest.CheckIn => Actions(Commit()),
                    CheckoutRequest.Undo => Actions(Keep(SideVersionReason.UndoCheckOut), Refresh()),
                    _ => Actions(Keep(SideVersionReason.SavedWhileCheckedOut)), // MUTATION: shared only at check in
                };
            }
            return Actions(Commit());
        }
        if (input.LocalHash is null)
        {
            if (input.Remote is null || input.Remote.IsTombstone) return Actions(Action(SyncActionKind.None));
            if (remoteChanged || input.Base is null) return Actions(Refresh());
            if (input.IsOpen) return Actions(Action(SyncActionKind.Refuse, "An open file cannot propose deletion."));
            // Explicit: a file someone else has checked out is put back rather than left missing.
            if (input.Lock is LockOwnership.MyOtherDevice or LockOwnership.OtherPerson)
                return Actions(explicitCheckout ? Refresh() : Action(SyncActionKind.Refuse, "Another device holds the lock; retain the deletion intent."));
            return Actions(Action(SyncActionKind.ProposeTombstone, "Acquire or verify this device's lock, then append a tombstone conditionally."));
        }
        if (input.Remote?.IsTombstone == true) return Actions(Recover());
        if (remoteChanged && input.Remote is not null) return Actions(Refresh());
        return Actions(Action(SyncActionKind.None));
    }

    // Whether this input's plan can depend on whether the file is open (0.3.3, feedback N6). False
    // means Plan(input with IsOpen = true) and Plan(input with IsOpen = false) are the same plan,
    // so the engine asks the platform nothing about this file before planning it (on Windows the
    // question over every file took the 10 second Restart Manager budget each pass). Offline
    // plans never read IsOpen. Online it decides only where Plan would write over or move the
    // file (a newer version or a removal to bring here), keep bytes and then bring the shared
    // version back, or remove a missing file. It may say true for a plan that does not differ,
    // never false for one that does (ReconcilerTests holds every input of the state space to it).
    public static bool OpenMatters(SyncInput input)
    {
        if (!input.IsOnline || !input.Path.IsValid) return false;
        var localChanged = input.LocalHash != input.Base?.Hash;
        var remoteChanged = !SameRevision(input.Base, input.Remote);
        if (input.LocalHash is not null && (localChanged || input.LockWasBroken))
        {
            // Bytes already kept, and the team removed the file: it goes aside only once closed.
            if (input.Remote?.IsTombstone == true && input.PreservedLocalHash == input.LocalHash) return true;
            // The release gate refuses before anything is written.
            if (IsSolidWorks(input.Path) && !SolidWorksVersionGate.Decide(input.SavedRelease, input.PinnedRelease, input.ReleaseGate).Allowed) return false;
            var explicitCheckout = input.Checkout == CheckoutMode.Explicit;
            // Saved past the read-only bit: kept, then the shared version brought back when there is one.
            if (explicitCheckout && input.SavedPastReadOnly) return input.Remote is { IsTombstone: false };
            // An add (or a re-add) is shared at once, open or not.
            if (explicitCheckout && ((input.Remote is null && input.Base is not { IsTombstone: false }) ||
                (input.Remote is { IsTombstone: true } && (input.Base is null || SameRevision(input.Base, input.Remote)))))
                return false;
            var mustPreserve = input.LockWasBroken || remoteChanged || input.Remote?.IsTombstone == true ||
                input.Lock is LockOwnership.MyOtherDevice or LockOwnership.OtherPerson;
            // Kept, then the shared version brought back (never over an open file).
            if (mustPreserve) return input.Remote is { IsTombstone: false };
            if (!explicitCheckout) return false;
            // Kept, then the shared version put back: changed without a check out, or an undo.
            return input.Lock == LockOwnership.Free || input.Request == CheckoutRequest.Undo;
        }
        // Missing here: the team's version comes back, or an open file is never removed.
        if (input.LocalHash is null) return input.Remote is { IsTombstone: false };
        // Unchanged here: only a newer version or a removal to bring here waits for it to close.
        return input.Remote?.IsTombstone == true || (remoteChanged && input.Remote is not null);
    }

    public static IReadOnlyList<SyncPlan> PlanAll(IEnumerable<SyncInput> inputs)
    {
        var ordered = inputs.OrderBy(i => i.Path).ToArray();
        if (ordered.Select(i => i.Path).Distinct().Count() != ordered.Length)
            throw new ArgumentException("A batch must contain each canonical vault path once.", nameof(inputs));
        return ordered.Select(Plan).ToArray();
    }

    public static bool SameRevision(Revision? left, Revision? right)
        => left?.Id == right?.Id && left?.Hash == right?.Hash;
    public static bool IsSolidWorks(VaultPath path)
        => new[] { ".sldprt", ".sldasm", ".slddrw" }.Any(e => path.Name.EndsWith(e, StringComparison.OrdinalIgnoreCase));
}
