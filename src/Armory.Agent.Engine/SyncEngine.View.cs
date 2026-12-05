using System.Globalization;
using Armory.Agent.Engine.View;
using Armory.Client;
using Armory.Core;

namespace Armory.Agent.Engine;

// Builds the window's AgentView (docs/agent/BRIDGE.md, v2-design.md 4.4 to 4.6) in plain
// student words. Notices are grouped by kind into at most one card each; waiting to upload is
// activity, never rows; "SolidWorks year not checked" is never a notice, only a tag on the
// file's detail. A year known to be newer than the project's pin is one (newerRelease, B5).
public sealed partial class SyncEngine
{
    // The items a card carries in the view; the whole list, grouped by reason, is asked for when
    // the student opens it (NoticeItemsAsync, 0.4.2: IDEA-06's card said "Show the 200 files" of
    // 1,498, and the rest were nowhere).
    private const int NoticeItemsShown = 200;
    // A file outside every project, as its item in the list says it.
    internal const string OutsideProjectWords = "Outside every project. Move it into one of your project folders so Armory can keep it.";
    // 0.5.3: saved in a project folder the person in use is not in.
    internal static string NotYourProjectWords(string project) => $"{project} isn't one of your projects, so Armory can't send it. Save it in your own folder.";
    private static readonly TimeSpan KeptCopiesShownFor = TimeSpan.FromDays(1);
    private static readonly string[] NoticeOrder =
    [
        NoticeKinds.CantSend, NoticeKinds.OutsideProject, NoticeKinds.NotYourProject, NoticeKinds.Recovered, NoticeKinds.CantRead, NoticeKinds.LockWait, NoticeKinds.SolidWorks, NoticeKinds.NewerRelease, NoticeKinds.NameShared, NoticeKinds.TakenBack, NoticeKinds.FolderPutBack, NoticeKinds.ProjectPutBack,
        NoticeKinds.ProjectRenaming, NoticeKinds.ProjectDeleted, NoticeKinds.CheckInPartial, NoticeKinds.KeptCopy, NoticeKinds.NewerWaiting, NoticeKinds.Import,
    ];
    private IReadOnlyCollection<string> openWithoutCheckOut = [];

    // The open files this computer has not checked out, for the tray's one quiet balloon per
    // opened file (decision D13): SolidWorks' ~$ markers, or, while a SolidWorks is linked, only
    // the documents the student opened (never an assembly's parts).
    public IReadOnlyCollection<string> OpenWithoutCheckOut => Volatile.Read(ref openWithoutCheckOut);

    private AgentView BuildView()
    {
        var session = deps.Sessions.Current;
        var connection = session is null
            ? (connectPhase is "waitingForBrowser" or "finishing" ? Connections.Connecting : Connections.SignedOut)
            // 0.5.0: a folder someone else used last is handed to whoever is signed in by the
            // first pass, with their waiting work held for them, so it is never "someone else's".
            : Connections.SignedIn;
        var account = session is null ? null : new AccountView(session.Email, session.DeviceName);
        // A record of something deleted forever (v0.3) is on its way out: never shown.
        var files = state.Files.Values.Where(f => !f.Purged).ToArray();
        var pending = files.Count(Unsent);
        var notices = Notices(files);
        var moving = Activity(files, pending);
        // A quick look at the server with nothing to move keeps the status as it was: until
        // 0.4.0 every such pass (one each time live updates rejoined) flipped "All saved" to
        // "Updating" and back, and the window twitched (feedback b32e6726). Past QuietPassGrace,
        // or once anything moves, it says so.
        var quietLook = syncing && !continuing && moving.Line is null && pending == 0 && lastSettled is not null &&
            deps.Clock.GetElapsedTime(passStarted) < QuietPassGrace;
        var sync = paused ? new SyncView(SyncStates.Paused, "Paused. Nothing uploads or downloads until you resume.", null, pending)
            : online == false ? new SyncView(SyncStates.Offline, "You're offline. Your work is safe on this computer.", pending > 0 ? null : LastChecked(), pending)
            : quietLook ? lastSettled!
            // While files move, the status line is the activity's line ("Downloading 412 of 1,280 files, ..."),
            // between the passes of a long download too (continuing: never "saved" between two slices).
            : syncing || continuing ? new SyncView(SyncStates.Syncing, moving.Line ?? "Checking for changes.", null, pending)
            : notices.Any(n => n.Tone != NoticeTones.Info) ? new SyncView(SyncStates.Attention, AttentionLine(notices, pending), LastChecked(), pending)
            : pending > 0 ? new SyncView(SyncStates.Syncing, "Uploading your saves.", null, pending)
            : new SyncView(SyncStates.Synced, "Everything is saved to Armory.", LastChecked(), 0);
        if (sync.State is SyncStates.Synced or SyncStates.Attention && !quietLook) lastSettled = sync with { Detail = null };
        if (quietLook) sync = sync with { Detail = LastChecked() };
        sync = sync with { Now = NowLine(session is not null, moving.Line, quietLook) };
        return new AgentView(connection, new ConnectView(connectPhase, connectMessage), account, sync, moving, options.VaultRoot,
            notices, Prompt(), MyFiles(files), Projects(), settings, effectiveTheme, FolderOwner(connection), SolidWorks: SolidWorksStatus(),
            HeldForOthers: session is null ? [] : HeldViews());
    }

    // Files waiting for SolidWorks (or another program) to let go of them, this pass.
    private int LockWaits() => notes.Count(n => n.Kind == NoticeKinds.LockWait);

    // How long a pass that moves nothing may look at the server before the status says so.
    internal static readonly TimeSpan QuietPassGrace = TimeSpan.FromSeconds(4);
    // The last settled status (all saved, or needs you), kept through a quick quiet look.
    private SyncView? lastSettled;

    // SyncView.Now: what Armory is doing this moment, in one steady sentence.
    private string NowLine(bool signedIn, string? moving, bool quietLook)
    {
        if (!signedIn) return "Waiting for you to connect this computer.";
        if (paused) return "Paused by you. Nothing moves until you resume.";
        if (online == false) return "Offline. Saves wait on this computer and go up when it's back online.";
        if (moving is not null) return moving;
        if (syncing && !quietLook && currentStep is { Over: false } step) return step.Line + ".";
        // A check in that waits for the student says so first: it is theirs to do.
        var closing = releasesWaiting.Count(r => r.Value == ReleaseOutcome.WaitingForClose);
        if (closing > 0) return closing == 1 ? "Waiting for you to close 1 file in SolidWorks to check it in." : $"Waiting for you to close {closing:N0} files in SolidWorks to check them in.";
        var lockWait = LockWaits();
        if (lockWait > 0) return lockWait == 1 ? "Waiting for SolidWorks to let go of 1 file, then uploading it." : $"Waiting for SolidWorks to let go of {lockWait:N0} files, then uploading them.";
        if (syncing && !quietLook) return "Checking for changes.";
        return "Watching your folder for saves.";
    }

    // The status line while files need the student: what is saved, and what waits for them. Files
    // that can't be added for their names are said by number (IDEA-06 read "A few files need you"
    // over 148 of them, and never why).
    private static string AttentionLine(IReadOnlyList<NoticeGroupView> notices, int pending)
    {
        var needYou = notices.Where(n => n.Tone != NoticeTones.Info).ToList();
        var names = needYou.FirstOrDefault(n => n.Kind == NoticeKinds.NameShared)?.Count ?? 0;
        var why = names == 0 ? "A few files need you."
            : (names == 1 ? "1 file can't be added until it has a name of its own." : $"{names:N0} files can't be added until they have names of their own.") +
              (needYou.Any(n => n.Kind != NoticeKinds.NameShared) ? " A few others need you too." : "");
        return pending > 0 ? why + " Your other saves are uploading." : "Everything else is saved. " + why;
    }

    private string? LastChecked() => lastOnline is { } at ? "Last checked " + Relative(at) + "." : null;
    private string Relative(DateTimeOffset at)
    {
        var age = deps.Clock.GetUtcNow() - at;
        return age < TimeSpan.FromMinutes(1) ? "just now" : age < TimeSpan.FromHours(1) ? $"{(int)age.TotalMinutes} min ago" : at.ToLocalTime().ToString("h:mm tt", CultureInfo.InvariantCulture);
    }

    // A file of an archived project that is not this computer's to finish there (decision D8).
    private bool ArchivedForMe(FileState st) => state.Projects.GetValueOrDefault(st.ProjectId) is { Archived: true } && !MineToFinish(st);

    // Saves of this file that have not reached the server yet (refused ones are notices).
    private bool Unsent(FileState st)
    {
        if (st.Refusal is not null) return false;
        // An archived project's files wait for nothing (decision D8), unless they are mine to finish.
        if (state.Projects.GetValueOrDefault(st.ProjectId) is { Archived: true } && !MineToFinish(st)) return false;
        if (st.Inflight is { Kind: "create" or "commit" or "side" or "archive" } || st.Entries.Count > 0) return true;
        return TryLocal(st.Path, out var file) && file.Hash != st.BaseHash && file.Hash != st.Preserved;
    }

    // ---- Activity ------------------------------------------------------------------------

    // What is moving right now (ActivityTracker), with what waits: files that upload once this
    // computer is back online or resumed, or checked-out files whose changes are shared only at
    // check in (v2-design.md 4.4).
    private ActivityView Activity(FileState[] files, int pending)
    {
        WaitingView? waiting = null;
        if (pending > 0 && (paused || online == false))
            waiting = new WaitingView(pending, $"{Count(pending, "file is", "files are")} waiting to upload. {(pending == 1 ? "It uploads" : "They upload")} " +
                (paused ? "when you resume." : "when this computer is back online."));
        else if (CheckedOutWithChanges(files) is var changed and > 0)
            waiting = new WaitingView(changed, $"{(changed == 1 ? "1 checked-out file has" : $"{changed:N0} checked-out files have")} changes. Check {(changed == 1 ? "it" : "them")} in to share {(changed == 1 ? "it" : "them")}.");
        activity.SetWaiting(waiting);
        return activity.Snapshot();
    }

    // Files this computer has checked out whose bytes here differ from the shared version (not in
    // an archived project, which says nothing, decision D8).
    private int CheckedOutWithChanges(FileState[] files)
    {
        var count = 0;
        foreach (var st in files)
        {
            if (st.FileId is not { } id || st.BaseHash is null || st.Request != CheckoutRequest.None || st.TransientLock) continue;
            if (state.Projects.GetValueOrDefault(st.ProjectId) is { Archived: true }) continue;
            var mine = remoteById.TryGetValue(id, out var remote)
                ? !remote.File.Deleted && OwnershipOf(remote.File.Lock) == LockOwnership.ThisDevice
                : KnownOwnership(st) == LockOwnership.ThisDevice;
            if (mine && TryLocal(st.Path, out var file) && file.Hash != st.BaseHash) count++;
        }
        return count;
    }

    // ---- Notices -------------------------------------------------------------------------

    // ItemDetail is the item's own sentence in a card of several (who has its files checked out,
    // why it went back); ReasonKind and Who let such a card name everyone in its title.
    // Release is a newerRelease item's project and years.
    // Action is a solidWorks item's own button (a card of one shows it).
    private sealed record RawItem(string Id, Guid? FileId, string Path, string? Detail, string? Title = null, string? Flavor = null, (int Added, int Total)? Tally = null,
        string? ItemDetail = null, string? ReasonKind = null, string? Who = null, (string Project, int Saved, int Pin)? Release = null, NoticeActionView? Action = null);
    private sealed record RawGroup(string Key, string Kind, List<RawItem> Items);

    // The items each card showed when the view was last built: a dismissal hides exactly those.
    private Dictionary<string, string[]> shownNoticeItems = new(StringComparer.Ordinal);

    private IReadOnlyList<NoticeGroupView> Notices(FileState[] files)
    {
        var groups = RawNotices(files);
        shownNoticeItems = groups.ToDictionary(g => g.Key, g => g.Items.Select(i => i.Id).ToArray(), StringComparer.Ordinal);
        return SaveBlockedCards().Concat(groups.OrderBy(g => Array.IndexOf(NoticeOrder, g.Kind)).Select(Group)).ToArray();
    }

    // Every notice item there is now, one group per kind, without the ones the student dismissed.
    // Building a view never forgets a dismissal: a view built while a pass is still gathering its
    // notices (or right after a start) would otherwise forget the ones it hasn't gathered yet.
    private List<RawGroup> RawNotices(FileState[] files, bool keepDismissed = false)
    {
        var now = deps.Clock.GetUtcNow();
        var groups = new Dictionary<string, RawGroup>(StringComparer.Ordinal);
        void Add(string kind, RawItem item)
        {
            // One card per kind, however many files: 14 files that share a name are one card
            // with 14 items, and a Pack and Go is one import summary.
            var key = kind; // MUTATION: notices are grouped by kind
            if (!groups.TryGetValue(key, out var group)) groups[key] = group = new RawGroup(key, kind, []);
            if (!group.Items.Any(i => i.Id == item.Id)) group.Items.Add(item);
        }
        // A pass's notes, its problems among them (in plain words; the raw text goes to the log).
        foreach (var n in notes)
            Add(n.Kind, new RawItem($"{n.Kind}:{n.Path}:{n.Title}" + (n.Path.Length == 0 ? ":" + n.Detail : ""), n.FileId, n.Path, n.Detail, n.Title,
                n.Title == StaleMarkerTitle ? "stale" : n.Title?.Contains("renamed", StringComparison.Ordinal) == true || n.Title?.EndsWith(" was moved", StringComparison.Ordinal) == true ? "rename" : null,
                ItemDetail: n.ItemDetail, ReasonKind: n.ReasonKind, Who: n.Who));
        foreach (var n in state.Remembered.Where(n => now - n.At < TimeSpan.FromMinutes(30)))
            Add(n.Kind, new RawItem($"{n.Kind}:{n.Path}:{n.At.UtcTicks}", n.FileId, n.Path, n.Detail, n.Title, ItemDetail: n.ItemDetail, ReasonKind: n.ReasonKind, Who: n.Who));
        // 0.5.3: the person in use's work that Armory kept aside, until they dismiss it.
        if (deps.Sessions.Current?.Email is { } me)
            foreach (var r in state.Recovered.Where(r => r.Of is not null && SameEmail(r.Of, me) && now - r.At < RecoveredShownFor))
                Add(NoticeKinds.Recovered, new RawItem($"recovered:{r.Path}:{r.At.UtcTicks}", null, r.Path, null, Flavor: r.Removed ? "removed" : null,
                    Action: new NoticeActionView("Show me", BridgeMessages.OpenRecovery, [r.Where])));
        // One summary per bulk add (an unzip, a paste, a Pack and Go, Add files).
        foreach (var import in state.Imports.Where(i => now - i.At < ImportShownFor))
        {
            var (added, shared, waiting, other, total) = ImportTally(import);
            if (total == 0) continue;
            var detail = new List<string>();
            if (shared > 0) detail.Add($"{Count(shared, "file needs", "files need")} you: {(shared == 1 ? "it shares a name with another file" : "they share a name with other files")} in this project.");
            if (waiting > 0) detail.Add($"{Count(waiting, "file is", "files are")} {(online == false ? "waiting to upload" : "still uploading")}.");
            if (other > 0) detail.Add($"{Count(other, "file", "files")} can't be uploaded. Each one says why.");
            if (detail.Count == 0) detail.Add("They're all in Armory now.");
            Add(NoticeKinds.Import, new RawItem($"import:{import.Id}", null, import.Folder, string.Join(' ', detail),
                $"Added {added:N0} of {total:N0} files to {Where(import.Folder)}", Tally: (added, total)));
        }
        foreach (var st in files.OrderBy(f => f.Path, StringComparer.OrdinalIgnoreCase))
        {
            var name = NameOf(st.Path);
            TryLocal(st.Path, out var file);
            var remote = st.FileId is { } id && remoteById.TryGetValue(id, out var r) ? r.File : null;
            // An archived project's refusals are not news (decision D8: nothing of it is sent),
            // unless the file is mine to finish there.
            if (st.Refusal is not null && !ArchivedForMe(st))
            {
                var kind = st.RefusalKind == NameTakenKind ? NoticeKinds.NameShared : NoticeKinds.CantSend;
                Add(kind, new RawItem($"{kind}:{st.Path}", st.FileId, st.Path, st.Refusal, Flavor: st.RefusalKind));
            }
            // Bytes saved without a check out, kept, waiting for the file to close so the
            // checked-in version can come back: a kept copy, not a newer version.
            var putBack = file is not null && st.Preserved == file.Hash && remote?.Current is { } current && current.Hash == st.BaseHash;
            if (st.NewerWaiting && !putBack)
                Add(NoticeKinds.NewerWaiting, new RawItem($"newer:{st.Path}:{remote?.Current?.Id}", st.FileId, st.Path,
                    $"Close {name} in SolidWorks to get it. Your copy stays as it is until then.",
                    st.NewerAuthor is { } author ? $"A newer {name} from {DisplayName(author)} is waiting" : null));
            // Removed by the team while it is open here: nothing newer, nothing uploading.
            if (st.RemovedWaiting)
                Add(NoticeKinds.NewerWaiting, new RawItem($"removed:{st.Path}", st.FileId, st.Path,
                    $"Close {name} in SolidWorks, and Armory moves your copy aside. Nothing is lost.",
                    $"{name} was removed from {ProjectName(st)}", Flavor: "removed"));
            // One item per file: the newest Force check in, and the newest kept copy. It names who
            // force checked it in, speaks of changes only when there were some, and says how to keep
            // working when the file is still open in SolidWorks.
            var recent = st.Sides.Where(s => now - s.At < KeptCopiesShownFor).ToList();
            if (recent.LastOrDefault(s => s.Reason == LockBrokenReason) is { } taken && !st.BreakNotice)
                Add(NoticeKinds.TakenBack, ForcedItem($"taken:{taken.VersionId}", st, changed: true));
            else if (st.BreakNotice)
                Add(NoticeKinds.TakenBack, ForcedItem($"taken:{st.Path}", st, changed: file is not null && file.Hash != st.BaseHash));
            if (recent.LastOrDefault(s => s.Reason is ChangedWithoutCheckOutReason or ConflictReason) is { } kept)
            {
                if (kept.Reason == ConflictReason)
                    Add(NoticeKinds.KeptCopy, new RawItem($"kept:{kept.VersionId}", st.FileId, st.Path,
                        "Someone else checked it in first. Your change is in its history.", Flavor: "conflict"));
                else if (putBack && kept.Hash == file!.Hash)
                    Add(NoticeKinds.KeptCopy, new RawItem($"kept:{kept.VersionId}", st.FileId, st.Path,
                        $"It changed while it wasn't checked out. The checked-in version comes back when you close {name}.", Flavor: "waiting"));
                else
                    Add(NoticeKinds.KeptCopy, new RawItem($"kept:{kept.VersionId}", st.FileId, st.Path,
                        "It changed while it wasn't checked out, so the checked-in version was put back. Your change is in its history.", Flavor: "forced"));
            }
        }
        // B5: the team's version of a file saved in a newer SolidWorks than its project uses. On a
        // computer that can fix it, the student is needed; elsewhere it is news.
        foreach (var (remote, project, path, current) in TeamSolidWorksVersions().Where(v => v.Project.PinnedRelease > 0).OrderBy(v => v.Path.Value, StringComparer.OrdinalIgnoreCase))
        {
            state.Files.TryGetValue(path.Value, out var st);
            if (TeamRelease(remote, path, st) is not { } saved || saved <= project.PinnedRelease) continue;
            var (detail, needsYou) = NewerThanPinNotice(saved, project.PinnedRelease, solidWorks?.Revision, solidWorksSupport ?? SupportOf(solidWorks?.SaveDownWorks ?? false));
            // One item per file, whatever its version (0.4.0): "This is on purpose" silences that
            // file until it is saved in the project's year again.
            Add(NoticeKinds.NewerRelease, new RawItem($"newerRelease:{remote.Id}", remote.Id, path.Value, detail, Flavor: needsYou ? "needsYou" : "news",
                ItemDetail: $"Saved in SolidWorks {saved}. {project.Name} uses SolidWorks {project.PinnedRelease}.", Release: (project.Name, saved, project.PinnedRelease)));
        }
        // The SolidWorks link (SyncEngine.Open.cs): what a save in the pinned year does to each
        // open document, or why it can't, before the student saves.
        foreach (var (id, path, title, detail, action, flavor) in LinkNotices())
            Add(NoticeKinds.SolidWorks, new RawItem(id, path.Length > 0 && state.Files.TryGetValue(path, out var linked) ? linked.FileId : null, path, detail, title, flavor,
                ItemDetail: $"{title}. {detail}", Action: action));
        foreach (var group in groups.Values)
            if (!keepDismissed && state.Dismissed.TryGetValue(group.Key, out var hidden)) group.Items.RemoveAll(i => hidden.Contains(i.Id));
        return groups.Values.Where(g => g.Items.Count > 0).ToList();
    }

    // At the end of a whole online pass every notice is known: a dismissed item that is gone is
    // forgotten (it may come back later as news), and so is a card with nothing left.
    private void PruneDismissed()
    {
        if (state.Dismissed.Count == 0) return;
        var now = RawNotices(state.Files.Values.ToArray(), keepDismissed: true).ToDictionary(g => g.Key, g => g.Items.Select(i => i.Id).ToHashSet(StringComparer.Ordinal), StringComparer.Ordinal);
        foreach (var (key, hidden) in state.Dismissed.ToArray())
        {
            if (now.TryGetValue(key, out var items)) hidden.IntersectWith(items);
            if (!now.ContainsKey(key) || hidden.Count == 0) state.Dismissed.Remove(key);
        }
        MarkDirty();
    }

    private static NoticeGroupView Group(RawGroup g)
    {
        var items = g.Items;
        var n = items.Count;
        var first = items[0];
        var name = NameOf(first.Path);
        var expand = new NoticeActionView("Show them", "expand", []);
        var (tone, title, detail, action) = g.Kind switch
        {
            // One item: its own words and button. A save SolidWorks canceled is not saved yet.
            NoticeKinds.SolidWorks => (items.Any(i => i.Flavor == "canceled") ? NoticeTones.Bad : NoticeTones.Look,
                n == 1 ? first.Title ?? name : "SolidWorks needs you",
                n == 1 ? first.Detail ?? "" : "Each one says what to do.",
                n == 1 ? first.Action : expand),
            NoticeKinds.NewerRelease => (items.Any(i => i.Flavor == "needsYou") ? NoticeTones.Look : NoticeTones.Info,
                NewerReleaseTitle(items),
                items.Select(i => i.Detail).Distinct(StringComparer.Ordinal).Count() == 1 ? first.Detail ?? ""
                    : "Each one says which SolidWorks it was saved in. Someone with that SolidWorks can fix it: check it out in Armory, open it, click Save so Armory saves it in the project's SolidWorks year, then check it in.",
                // A warning, never a block (0.4.0): the file is in Armory either way. Saying it is
                // on purpose silences it for these files.
                new NoticeActionView(n == 1 ? OnPurposeOne : OnPurposeMany, BridgeMessages.DismissNotice, [])),
            NoticeKinds.NameShared => (NoticeTones.Look,
                n == 1 ? "1 file shares a name with another file in this project" : $"{n:N0} files share a name with other files in this project",
                items.All(i => IsSolidWorksPath(i.Path)) ? NameSharedSolidWorksWords
                    : "A project keeps one file per name, because SolidWorks finds parts by name. Rename these to add them.", expand),
            NoticeKinds.CantSend => (NoticeTones.Bad,
                n == 1 ? first.Title ?? $"{name} can't be uploaded" : $"{n:N0} files can't be uploaded",
                n == 1 ? first.Detail ?? "" : items.All(i => i.Flavor == GateKind)
                    ? "They were saved in a SolidWorks year the project can't take. Each one says what to do, then it uploads by itself."
                    // One reason for all of them: that reason is the card's sentence (0.4.2).
                    : items.Select(ReasonOf).Distinct(StringComparer.Ordinal).Count() == 1 ? ReasonOf(first)
                    : "Each one says why. They stay on this computer, and everything else keeps uploading.", (NoticeActionView?)null),
            // However many there are, one card, one sentence and one action (0.4.2).
            NoticeKinds.OutsideProject => (NoticeTones.Bad,
                n == 1 ? $"{name} is outside every project" : $"{n:N0} files are outside every project",
                n == 1 ? "Armory keeps only files inside a project folder. Move it into one of your project folders, and it uploads by itself."
                    : "Armory keeps only files inside a project folder. Move them into your project folders, and they upload by themselves.",
                new NoticeActionView("Open the Armory folder", BridgeMessages.OpenVault, [])),
            // 0.5.3: amber, never red. Their own file, in a project they are not in.
            NoticeKinds.NotYourProject => (NoticeTones.Look,
                n == 1 ? $"{name} is in a project you're not in" : $"{n:N0} of your files are in projects you're not in",
                n == 1 ? first.Detail ?? "" : "Armory can't send them. Save them in your own folder.", n == 1 ? new NoticeActionView("Show it", BridgeMessages.ShowInFolder, [first.Path]) : expand),
            // 0.5.3: work of theirs Armory moved to its recovery folder. Nothing is lost.
            // 0.6.2: files this person moved to Trash here: out of Armory, kept on this computer.
            NoticeKinds.Recovered when items.All(i => i.Flavor == "removed") => (NoticeTones.Info,
                n == 1 ? $"{name} is out of Armory, and your copy is kept" : $"{n:N0} files are out of Armory, and your copies are kept",
                (n == 1 ? "It is no longer shared with your team. Your copy stays on this computer: " : "They are no longer shared with your team. Your copies stay on this computer: ")
                    + "Show me opens the folder. A teacher can restore " + (n == 1 ? "it" : "them") + " from Trash on the website for 30 days.",
                first.Action ?? new NoticeActionView("Show me", BridgeMessages.OpenRecovery, [""])),
            NoticeKinds.Recovered => (NoticeTones.Look,
                n == 1 ? $"Your {name} is safe" : $"{n:N0} of your files are safe",
                (n == 1 ? "You saved it in a project you're not in, so Armory kept it aside. " : "You saved them in projects you're not in, so Armory kept them aside. ")
                    + "Open the folder, then move " + (n == 1 ? "it" : "them") + " into your own folder.",
                first.Action ?? new NoticeActionView("Show me", BridgeMessages.OpenRecovery, [""])),
            NoticeKinds.CantRead when items.All(i => i.Flavor == "stale") => (NoticeTones.Look,
                n == 1 ? StaleMarkerTitle : $"{StaleMarkerTitle} with {n:N0} files open",
                n == 1 ? first.Detail ?? "" : "Armory is treating them as closed. If SolidWorks still has one open, save it there.", null),
            NoticeKinds.LockWait => (NoticeTones.Info,
                n == 1 ? first.Title ?? $"Waiting for SolidWorks to let go of {name}" : $"Waiting for SolidWorks to let go of {n:N0} files",
                n == 1 ? first.Detail ?? "" : "SolidWorks (or another program) still has them. Armory uploads each one as soon as it lets go. Nothing to do.", n == 1 ? null : expand),
            NoticeKinds.CantRead => (NoticeTones.Bad,
                n == 1 ? "Armory can't read a file on this computer" : $"Armory can't read {n:N0} files on this computer",
                n == 1 ? first.Detail ?? "" : "Close any program that might be using them. Armory tries again by itself.", null),
            NoticeKinds.NewerWaiting => (NoticeTones.Look,
                n == 1 ? first.Title ?? $"A newer {name} is waiting" : items.All(i => i.Flavor == "removed") ? $"{n:N0} files were removed from the project"
                    : items.Any(i => i.Flavor == "removed") ? $"{n:N0} files changed for the team" : $"Newer versions of {n:N0} files are waiting",
                n == 1 ? first.Detail ?? "" : items.All(i => i.Flavor == "removed") ? "Close them in SolidWorks, and Armory moves your copies aside. Nothing is lost."
                    : items.Any(i => i.Flavor == "removed") ? "Close them in SolidWorks to finish. Each one says what changed. Your copies stay as they are until then."
                    : "Close them in SolidWorks to get them. Your copies stay as they are until then.",
                n == 1 && first.FileId is not null && first.Flavor is not ("rename" or "removed") ? new NoticeActionView("Open it", BridgeMessages.LaunchFile, [first.Path]) : null),
            // Only a kept copy still waiting for its file to close, or one someone else's check in
            // overtook, needs the student; one whose checked-in version is back is news.
            NoticeKinds.KeptCopy => (items.Any(i => i.Flavor is "conflict" or "waiting") ? NoticeTones.Look : NoticeTones.Info,
                n == 1 ? $"Your change to {name} was kept as your own copy" : $"Your changes to {n:N0} files were kept as your own copies",
                n == 1 ? first.Detail ?? ""
                    : items.All(i => i.Flavor == "forced") ? "They changed while they weren't checked out, so the checked-in versions were put back. Nothing was lost: each change is in its file's history."
                    : items.All(i => i.Flavor is "forced" or "waiting") ? "They changed while they weren't checked out. The checked-in versions come back as you close them. Nothing was lost: each change is in its file's history."
                    : items.All(i => i.Flavor == "conflict") ? "Someone else checked these in first, so your changes were kept in each file's history. Nothing was lost. Ask your CAD lead which one to keep."
                    : "Nothing was lost: each change is in its file's history.", new NoticeActionView("OK", BridgeMessages.DismissNotice, [])),
            NoticeKinds.TakenBack => (NoticeTones.Look,
                n == 1 ? $"{name} was force checked in" : $"{n:N0} of your files were force checked in",
                n == 1 ? first.Detail ?? "" : ForcedCardWords(items),
                new NoticeActionView("OK", BridgeMessages.DismissNotice, [])),
            NoticeKinds.FolderPutBack => (NoticeTones.Look,
                n == 1 ? first.Title ?? $"{name} was put back where it was" : PutBackTitle(items),
                n == 1 ? first.Detail ?? "" : items.All(i => i.ReasonKind == CheckedOutReason)
                    ? "A folder is renamed or deleted only when nobody else has a file in it checked out. Ask them to check the files in, or ask a mentor or CAD lead to force check them in, then try again."
                    : "Each one says why.", n == 1 ? null : expand),
            NoticeKinds.Import => (NoticeTones.Info,
                n == 1 ? first.Title ?? $"Added files to {name}" : $"Added {items.Sum(i => i.Tally?.Added ?? 0):N0} of {items.Sum(i => i.Tally?.Total ?? 0):N0} files to {n:N0} folders",
                n == 1 ? first.Detail ?? "" : "Each folder says what came in.", new NoticeActionView("Done", BridgeMessages.DismissNotice, [])),
            NoticeKinds.ProjectPutBack => (NoticeTones.Info,
                n == 1 ? first.Title ?? $"The {name} folder was put back" : $"{n:N0} project folders were put back",
                n == 1 ? first.Detail ?? "" : ProjectNamesWords, new NoticeActionView("OK", BridgeMessages.DismissNotice, [])),
            // One line (v0.3): the project is gone from the website, so it is gone from here.
            NoticeKinds.ProjectDeleted => (NoticeTones.Info,
                n == 1 ? first.Title ?? $"{name} was deleted forever" : $"{n:N0} projects were deleted forever on ideabosco.com, so Armory took them off this computer.",
                "", new NoticeActionView("OK", BridgeMessages.DismissNotice, [])),
            NoticeKinds.ProjectRenaming => (NoticeTones.Info,
                n == 1 ? first.Title ?? $"{name} is being renamed" : $"{n:N0} projects are being renamed",
                n == 1 ? first.Detail ?? "" : "A mentor renamed them on ideabosco.com. Armory renames their folders on this computer as soon as nothing in them is open.", null),
            _ => (NoticeTones.Info, first.Title ?? name, first.Detail ?? "", null),
        };
        return new NoticeGroupView(g.Key, g.Kind, tone, title, detail, n, action,
            items.Take(NoticeItemsShown).Select(i => new NoticeItemView(i.FileId?.ToString(), i.Path, NameOf(i.Path), i.ItemDetail ?? i.Detail)).ToArray());
    }

    // What a list groups an item under: its own sentence, else the card's.
    private static string ReasonOf(RawItem item) => item.ItemDetail ?? item.Detail ?? "";

    // Every file of one card (its key), grouped by reason, the most common reason first, and in
    // each reason by path: what the list shows when the student opens it. The count is the card's
    // own, so the two always match. Null when the card is gone.
    public Task<NoticeItemsView?> NoticeItemsAsync(string key, CancellationToken cancellationToken = default) => engineThread.InvokeAsync(() =>
    {
        cancellationToken.ThrowIfCancellationRequested();
        var group = RawNotices(state.Files.Values.Where(f => !f.Purged).ToArray()).FirstOrDefault(g => g.Key == key);
        if (group is null) return Task.FromResult<NoticeItemsView?>(null);
        return Task.FromResult<NoticeItemsView?>(ItemsOf(group));
    });

    private static NoticeItemsView ItemsOf(RawGroup group)
        => new(group.Key, group.Items.Count, group.Items
            .GroupBy(ReasonOf, StringComparer.Ordinal)
            .OrderByDescending(g => g.Count()).ThenBy(g => g.Key, StringComparer.Ordinal)
            .Select(g => new NoticeReasonView(g.Key, g.Count(), g.OrderBy(i => i.Path, StringComparer.OrdinalIgnoreCase)
                .Select(i => new NoticeItemView(i.FileId?.ToString(), i.Path, NameOf(i.Path), i.ItemDetail ?? i.Detail)).ToArray()))
            .ToArray());

    // The nameShared card for SolidWorks copies (a copied subassembly, a vendor part saved twice):
    // which of the two ways out fits.
    internal const string NameSharedSolidWorksWords = "A project keeps one file per name, because SolidWorks finds parts by name. " +
        "If it's the same part as the team's, delete your copy and use the team's. If it's a different part, give it a new name in SolidWorks " +
        "(Save As, or Pack and Go with a prefix) so your assemblies follow it.";

    private static bool IsSolidWorksPath(string path) => VaultPath.TryCreate(path, out var vault, out _) && Reconciler.IsSolidWorks(vault);

    // A file of this computer's someone force checked in (N5): who did it (Who), whether there were
    // changes that weren't checked in, and whether it is still open in SolidWorks (Flavor).
    private RawItem ForcedItem(string id, FileState st, bool changed)
    {
        var open = markerDocuments.Contains(st.Path);
        return new RawItem(id, st.FileId, st.Path, ForcedNotice(st, changed, open), Flavor: (changed ? "changed" : "same") + (open ? "Open" : ""),
            Who: st.BrokenBy is { } by ? DisplayName(by) : null);
    }

    // "Pina force checked in Plate.SLDPRT. Your changes that weren't checked in are kept as your own
    // copy in its history. If it's still open in SolidWorks, use Save As to keep working on a copy."
    private static string ForcedNotice(FileState st, bool changed, bool open)
        => $"{BreakerName(st, capital: true)} force checked in {NameOf(st.Path)}." +
           (changed ? " Your changes that weren't checked in are kept as your own copy in its history." : "") +
           (open ? " If it's still open in SolidWorks, use Save As to keep working on a copy." : "");

    // Who force checked this file in from this computer: their name from lock_broken's "by", or
    // "a mentor or CAD lead" when the server didn't say.
    private static string BreakerName(FileState st, bool capital = false)
        => st.BrokenBy is { } by ? DisplayName(by) : capital ? "A mentor or CAD lead" : "a mentor or CAD lead";

    // The card for several of this computer's files that were force checked in.
    private static string ForcedCardWords(List<RawItem> items)
    {
        var who = items.Select(i => i.Who).Distinct(StringComparer.Ordinal).ToList();
        var text = (who is [{ } one] ? one : "A mentor or CAD lead") + " force checked them in.";
        if (items.Any(i => i.Flavor?.StartsWith("changed", StringComparison.Ordinal) == true))
            text += " Your changes that weren't checked in are kept as your own copies in their history.";
        if (items.Any(i => i.Flavor?.EndsWith("Open", StringComparison.Ordinal) == true))
            text += " If one is still open in SolidWorks, use Save As to keep working on a copy.";
        return text;
    }

    // "3 files in Robot 2027 were saved in SolidWorks 2026"; files of several projects or years
    // are counted together.
    internal const string OnPurposeOne = "This is on purpose", OnPurposeMany = "These are on purpose";

    private static string NewerReleaseTitle(List<RawItem> items)
    {
        var first = items[0];
        if (first.Release is not { } release || items.Any(i => i.Release != release))
            return $"{items.Count:N0} files were saved in a newer SolidWorks than their project uses";
        return items.Count == 1 ? $"{NameOf(first.Path)} in {release.Project} was saved in SolidWorks {release.Saved}"
            : $"{items.Count:N0} files in {release.Project} were saved in SolidWorks {release.Saved}";
    }

    // Several folders (or files) put back at once: what they are, and who has files in them
    // checked out when that is why. "2 folders were put back: Maria Lopez and Sam Lee have files
    // in them checked out".
    private static string PutBackTitle(List<RawItem> items)
    {
        var files = items.Count(i => i.FileId is not null);
        var folders = items.Count - files;
        var what = files == 0 ? $"{folders:N0} folders were put back" : folders == 0 ? $"{files:N0} renames were put back" : $"{folders:N0} folders and {files:N0} files were put back";
        if (files > 0 || items.Any(i => i.ReasonKind != CheckedOutReason)) return what;
        var who = items.SelectMany(i => (i.Who ?? "").Split('\n', StringSplitOptions.RemoveEmptyEntries)).Distinct(StringComparer.Ordinal).ToList();
        if (who.Count == 0 || items.Any(i => i.Who is null)) return what + ": someone else has files in them checked out";
        return $"{what}: {Names(who)} {(who.Count == 1 ? "has" : "have")} files in them checked out";
    }

    // ---- The check-out question ------------------------------------------------------------

    // SolidWorks opened a file the server has and this computer has not checked out: the most
    // recently opened one asks, once per open (decision D13). Someone else's file says who.
    // Prompt() is in SyncEngine.Open.cs: from the SolidWorks link's documents while a SolidWorks
    // is linked (only those the student opened), from SolidWorks' markers otherwise.

    // ---- My files and the team's files ------------------------------------------------------

    // The files this computer has checked out (addendum 7), in every project, archived ones too.
    // A lock taken only for an add of a closed file (the same pass checks it in) or only for a
    // move or a removal is no check out of the student's: never listed, so a 5,000-file import
    // lists nothing here while its files go in. A file added while it was open is, until it
    // closes.
    private IReadOnlyList<MyFileView> MyFiles(FileState[] files)
    {
        List<MyFileView> mine = [];
        foreach (var st in files.OrderBy(f => f.Path, StringComparer.OrdinalIgnoreCase))
        {
            if (st.FileId is not { } id) continue;
            if (st.Request == CheckoutRequest.None && (st.TransientLock || (st.AutoCheckIn && !OpenHere(st)))) continue;
            CheckoutView checkout;
            RemoteFile? remote = null;
            TryLocal(st.Path, out var file);
            string status;
            if (remoteById.TryGetValue(id, out var known))
            {
                remote = known.File;
                if (remote.Deleted || OwnershipOf(remote.Lock) != LockOwnership.ThisDevice) continue;
                checkout = CheckoutOf(remote.Lock);
                status = StatusOf(st, remote, file, LockOwnership.ThisDevice);
            }
            // Offline since the start: the check outs this computer last knew it had.
            else if (st.BaseHash is not null && (KnownOwnership(st) == LockOwnership.ThisDevice || st.AutoCheckIn))
                (checkout, status) = (KnownCheckout(st), KnownStatus(st, file, LockOwnership.ThisDevice));
            else continue;
            // A request waiting for the file to close, or for Armory to read it (feedback N4).
            var waits = releasesWaiting.GetValueOrDefault(id);
            var note = st.Request == CheckoutRequest.CheckIn ? (online != true ? "Checks in when this computer is back online."
                    : waits == ReleaseOutcome.WaitingForClose ? "Checks in as soon as you close it in SolidWorks."
                    : waits == ReleaseOutcome.CantRead ? "Checks in as soon as Armory can read it. Close any program that might be using it."
                    : "Checking in.")
                : st.Request == CheckoutRequest.Undo ? (online != true ? "The check out is undone when this computer is back online."
                    : waits == ReleaseOutcome.WaitingForClose ? "The check out is undone as soon as you close it in SolidWorks."
                    : waits == ReleaseOutcome.CantRead ? "The check out is undone as soon as Armory can read it. Close any program that might be using it."
                    : "Undoing the check out.")
                : st.AutoCheckIn ? "You added it while it was open. It is checked in by itself when you close it."
                : null;
            mine.Add(new MyFileView(id.ToString(), st.Path, NameOf(st.Path), ProjectName(st), status, note, checkout));
        }
        return mine;
    }

    // The file is open here (where it is on disk; a file not on disk is not open), as the last
    // question about it answered: a view never asks the platform about a file (0.3.3).
    private bool OpenHere(FileState st) => TryLocal(st.Path, out var file) && KnownOpen(file.Path);

    private IReadOnlyList<ProjectView> Projects()
    {
        List<ProjectView> projects = [];
        foreach (var project in state.Projects.Values.Where(p => p.Usable).OrderBy(p => p.Name, StringComparer.OrdinalIgnoreCase))
        {
            var folders = new Dictionary<string, List<FileRowView>>(StringComparer.OrdinalIgnoreCase) { [""] = [] };
            var shown = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            // Not read from the server since this start (offline): the team's files as this
            // computer last knew them, each with its label and status, never "waiting" by default.
            if (!remoteProjects.ContainsKey(project.Id))
                foreach (var st in state.Files.Values.Where(f => f.ProjectId == project.Id && f.FileId is not null && f.BaseId?.StartsWith("tombstone:", StringComparison.Ordinal) != true))
                {
                    if (!VaultPath.TryCreate(st.Path, out var known, out _, options.VaultRoot) || ProjectOf(known)?.Id != project.Id) continue;
                    TryLocal(st.Path, out var file);
                    if (file is null && st.BaseHash is null) continue; // never here, and nothing known of it
                    var ownership = KnownOwnership(st);
                    // Offline: the year this computer last knew for the version it has.
                    var year = Reconciler.IsSolidWorks(known) && st.BaseHash is { } baseHash ? KnownRelease(st, baseHash)?.Year : null;
                    Add(Split(known).Folder, new FileRowView(st.FileId.ToString(), known.Name, known.Value, KnownStatus(st, file, ownership), KnownCheckout(st),
                        file is not null && file.Hash != st.BaseHash, st.ReleaseNotChecked, null, null, year, year > project.PinnedRelease));
                    shown.Add(known.Value);
                }
            foreach (var listed in remoteProjects.GetValueOrDefault(project.Id) ?? [])
            {
                // The file as this computer knows it now (its own lock changes since the read included).
                if (listed.Deleted || !remoteById.TryGetValue(listed.Id, out var known)) continue;
                var remote = known.File;
                // A file held here for someone else (0.5.0) reads as their record says.
                if (!state.Files.TryGetValue(known.Path.Value, out var st)) st = HeldRecord(known.Path.Value)?.Record;
                TryLocal(known.Path.Value, out var file);
                var ownership = OwnershipOf(remote.Lock);
                var year = TeamRelease(remote, known.Path, st);
                Add(remote.Folder, new FileRowView(remote.Id.ToString(), remote.Name, known.Path.Value, StatusOf(st, remote, file, ownership), CheckoutOf(remote.Lock),
                    file is not null && st is not null && file.Hash != st.BaseHash, remote.Current?.ReleaseChecked == false,
                    remote.Current?.CreatedAt.ToString("O", CultureInfo.InvariantCulture), remote.Current is { } c ? DisplayName(c.Author) : null,
                    year, year > project.PinnedRelease));
                shown.Add(known.Path.Value);
            }
            // Files in the project's folder that Armory does not have (yet).
            foreach (var (key, file) in local)
            {
                if (shown.Contains(key) || ProjectOf(file.Path)?.Id != project.Id) continue;
                if (HomeOf(key) is { } home && shown.Contains(home)) continue; // shown where it goes back to
                if (!state.Files.TryGetValue(key, out var st)) st = HeldRecord(key)?.Record;
                RemoteFile? gone = null;
                if (st?.FileId is { } id && remoteById.TryGetValue(id, out var elsewhere))
                {
                    if (!elsewhere.File.Deleted) continue; // shown where the server has it
                    gone = elsewhere.File;
                }
                Add(Split(file.Path).Folder, new FileRowView(null, file.Path.Name, key, StatusOf(st, gone, file, LockOwnership.Free), Available, false, false, null, null, null, false));
            }
            // Folders on this computer, empty ones too.
            var prefix = project.Folder + "/";
            foreach (var folder in localFolders)
                if (folder.StartsWith(prefix, StringComparison.OrdinalIgnoreCase) && !folders.ContainsKey(folder[prefix.Length..])) folders[folder[prefix.Length..]] = [];
            projects.Add(new ProjectView(project.Id.ToString(), project.Name, project.Archived, project.Role, project.CanTakeBack,
                folders.OrderBy(f => f.Key, StringComparer.OrdinalIgnoreCase).Select(f => new FolderView(f.Key, f.Key.Length == 0 ? project.Name : f.Key[(f.Key.LastIndexOf('/') + 1)..],
                    f.Value.Count, f.Value.OrderBy(r => r.Name, StringComparer.OrdinalIgnoreCase).ToArray())).ToArray(),
                project.PinnedRelease, folders.Values.Sum(rows => rows.Count(r => r.NewerThanPin)), project.ClassName, project.ClassId?.ToString()));

            void Add(string folder, FileRowView row)
            {
                if (!folders.TryGetValue(folder, out var list)) folders[folder] = list = [];
                list.Add(row);
            }
        }
        return projects;
    }

    // FileStatus v2 for one file. Waiting to upload is activity; a row says what the file is.
    private string StatusOf(FileState? st, RemoteFile? remote, LocalFile? file, LockOwnership ownership)
    {
        // Removed by the team, its copy here waiting to go aside (open, or until the next pass).
        if (remote is { Deleted: true } && st?.Base is { IsTombstone: false } && file is not null && (st.RemovedWaiting || file.Hash == st.BaseHash))
            return FileStatuses.NotInArmory;
        if (remote is null || remote.Deleted)
        {
            if (st?.Refusal is not null || file is null) return FileStatuses.NotInArmory;
            // An archived project's new files stay as they are (decision D8): nothing uploads them,
            // and the window says the project is archived.
            if ((st is not null ? state.Projects.GetValueOrDefault(st.ProjectId) : ProjectOf(file.Path)) is { Archived: true } && !MineToFinish(st))
                return FileStatuses.NotInArmory;
            return online == true ? FileStatuses.Uploading : FileStatuses.Waiting;
        }
        if (st?.Inflight is { Kind: "create" or "commit" or "side" or "archive" }) return FileStatuses.Uploading;
        // Asked to be checked in, and open in SolidWorks (or unreadable) now: what is on disk is
        // shared once it is closed, so it is never shown as up to date meanwhile (feedback N4).
        if (st is { Request: CheckoutRequest.CheckIn, FileId: { } waiting } && ownership == LockOwnership.ThisDevice && releasesWaiting.ContainsKey(waiting))
            return FileStatuses.CheckingInWhenClosed;
        if (st?.NewerWaiting == true)
            return file is not null && st.Preserved == file.Hash && remote.Current?.Hash == st.BaseHash ? FileStatuses.KeptCopy : FileStatuses.NewerWaiting;
        // A record with no version and nothing of it on its way from here: added without its first
        // version (until 0.3.3, "uploading" forever on every computer).
        if (file is null) return remote.Current is null ? FileStatuses.NoVersion : FileStatuses.NotOnThisComputer;
        if (st is null) return FileStatuses.Synced;
        if (file.Hash != st.BaseHash)
            return ownership != LockOwnership.ThisDevice && st.Preserved == file.Hash ? FileStatuses.KeptCopy : FileStatuses.Changed;
        if (st.Entries.Count > 0) return online == true ? FileStatuses.Uploading : FileStatuses.Waiting;
        return FileStatuses.Synced;
    }

    // A file's status from what this computer last knew of the server (offline since the start):
    // the same words as StatusOf, and "waiting" only for saves that have not reached the server.
    private string KnownStatus(FileState st, LocalFile? file, LockOwnership ownership)
    {
        if (st.Inflight is { Kind: "create" or "commit" or "side" or "archive" }) return FileStatuses.Waiting;
        if (st.NewerWaiting) return file is not null && st.Preserved == file.Hash ? FileStatuses.KeptCopy : FileStatuses.NewerWaiting;
        if (file is null) return FileStatuses.NotOnThisComputer;
        if (file.Hash != st.BaseHash) return ownership != LockOwnership.ThisDevice && st.Preserved == file.Hash ? FileStatuses.KeptCopy : FileStatuses.Changed;
        if (st.Entries.Count > 0) return FileStatuses.Waiting;
        return FileStatuses.Synced;
    }

    // Who has it checked out as this computer last knew, in the words every row shows.
    private CheckoutView KnownCheckout(FileState st)
    {
        var ownership = KnownOwnership(st);
        if (st.Holder is not { } held)
            return ownership == LockOwnership.ThisDevice
                ? new(CheckoutStates.Mine, "Checked out by you", state.Email is { } email ? DisplayName(email) : null, state.Email, deps.Sessions.Current?.DeviceName, null)
                : Available;
        var name = DisplayName(held.Email);
        var device = DeviceLabel(held.DeviceName, held.Device);
        var since = held.Since.ToString("O", CultureInfo.InvariantCulture);
        return ownership switch
        {
            LockOwnership.ThisDevice => new(CheckoutStates.Mine, "Checked out by you", name, held.Email, held.DeviceName ?? deps.Sessions.Current?.DeviceName, since),
            LockOwnership.MyOtherDevice => new(CheckoutStates.MyOtherComputer, $"Checked out by you on {device}", name, held.Email, device, since),
            _ => new(CheckoutStates.Other, $"Checked out by {name} on {device}", name, held.Email, device, since),
        };
    }

    private static readonly CheckoutView Available = new(CheckoutStates.Available, "Available", null, null, null, null);

    // Device names two or more computers share in what this computer knows (itself and the check
    // outs it has read), such as two lab computers both imaged as IDEA-06. Built again after the
    // server is read or a lock changes here (null until then).
    private HashSet<string>? sharedDeviceNames;

    // A computer's name in check-out lines: "IDEA-06", or "IDEA-06 (a030)", with the first four
    // characters of its device id, when another computer has that name too.
    private string DeviceLabel(string? name, Guid device)
    {
        if (string.IsNullOrEmpty(name)) return "another computer";
        if (sharedDeviceNames is null)
        {
            var seen = new Dictionary<string, Guid>(StringComparer.OrdinalIgnoreCase);
            var shared = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            var session = deps.Sessions.Current;
            void See(string? seenName, Guid id)
            {
                if (string.IsNullOrEmpty(seenName)) return;
                // This computer's own ids (a reconnect registers a new one) are one computer.
                var who = state.IsMine(id) || id == session?.DeviceId ? Guid.Empty : id;
                if (!seen.TryAdd(seenName, who) && seen[seenName] != who) shared.Add(seenName);
            }
            if (session is not null) See(session.DeviceName, session.DeviceId);
            foreach (var known in remoteById.Values)
                if (known.File.Lock is { IsLive: true } held) See(held.HolderDeviceName, held.HolderDeviceId);
            foreach (var st in state.Files.Values)
                if (st.Holder is { } holder) See(holder.DeviceName, holder.Device);
            sharedDeviceNames = shared;
        }
        return sharedDeviceNames.Contains(name) ? $"{name} ({device.ToString("N")[..4]})" : name;
    }

    // Who has the file checked out, in the words every row shows.
    private CheckoutView CheckoutOf(RemoteLock? held)
    {
        if (held is not { IsLive: true }) return Available;
        var name = DisplayName(held.HolderEmail);
        var device = DeviceLabel(held.HolderDeviceName, held.HolderDeviceId);
        var since = held.AcquiredAt.ToString("O", CultureInfo.InvariantCulture);
        return OwnershipOf(held) switch
        {
            LockOwnership.ThisDevice => new(CheckoutStates.Mine, "Checked out by you", name, held.HolderEmail, held.HolderDeviceName ?? deps.Sessions.Current?.DeviceName, since),
            LockOwnership.MyOtherDevice => new(CheckoutStates.MyOtherComputer, $"Checked out by you on {device}", name, held.HolderEmail, device, since),
            _ => new(CheckoutStates.Other, $"Checked out by {name} on {device}", name, held.HolderEmail, device, since),
        };
    }

    // ---- File detail ---------------------------------------------------------------------

    // Never behind a pass (0.3.3: armory_file_history took 10.6 seconds behind a plan): the
    // server's files as last published (publishedRemote, immutable, read from any thread) and the
    // file's history are asked at once from the caller's thread; only this computer's part (its
    // record and disk as they are between two steps of a pass) is read on the engine thread
    // meanwhile, which a pass gives up every few hundred paths at most.
    public async Task<FileDetailView?> GetFileDetailAsync(Guid fileId, CancellationToken cancellationToken = default)
    {
        if (!Volatile.Read(ref publishedRemote).TryGetValue(fileId, out var remote)) return null;
        var history = HistoryAsync(fileId, cancellationToken);
        var here = await engineThread.InvokeAsync(() => Task.FromResult(DetailHereOf(fileId, remote))).ConfigureAwait(false);
        return Detail(fileId, remote, here, await history.ConfigureAwait(false));
    }

    private async Task<IReadOnlyList<RemoteHistoryEntry>> HistoryAsync(Guid fileId, CancellationToken cancellationToken)
    {
        try { return await deps.Api.FileHistoryAsync(fileId, cancellationToken).ConfigureAwait(false); }
        catch (ArmoryClientException) { return []; }
    }

    // This computer's part of File detail, read on the engine thread.
    private sealed record DetailHere(string Status, CheckoutView Checkout, int? Year, string ProjectName, int PinnedRelease, bool CanTakeBack, DateTimeOffset[] Revivals);

    private DetailHere DetailHereOf(Guid fileId, (RemoteFile File, ProjectState Project, VaultPath Path) remote)
    {
        state.Files.TryGetValue(remote.Path.Value, out var st);
        TryLocal(remote.Path.Value, out var file);
        return new(StatusOf(st, remote.File, file, OwnershipOf(remote.File.Lock)), CheckoutOf(remote.File.Lock), TeamRelease(remote.File, remote.Path, st),
            remote.Project.Name, remote.Project.PinnedRelease, remote.Project.CanTakeBack, [.. (state.Revivals.GetValueOrDefault(fileId) ?? []).Order()]);
    }

    // File detail from immutable parts only: any thread builds it.
    private static FileDetailView Detail(Guid fileId, (RemoteFile File, ProjectState Project, VaultPath Path) remote, DetailHere here, IReadOnlyList<RemoteHistoryEntry> history)
    {
        var currentId = remote.File.Current?.Id;
        var ordered = history.OrderBy(h => h.CreatedAt).ThenBy(h => h.Id).ToArray();
        // The server drops a revived file's removal from its history (0232 deletes the tombstone
        // row), so a revival is known from the change feed: the first version after it is the
        // file added again.
        var revivals = new Queue<DateTimeOffset>(here.Revivals);
        var versionNotes = new Dictionary<Guid, string>();
        var firstVersion = true;
        var afterRemoval = false;
        foreach (var h in ordered)
        {
            while (revivals.TryPeek(out var revived) && revived <= h.CreatedAt) { revivals.Dequeue(); afterRemoval = !firstVersion; }
            if (h.Kind == "tombstone") { afterRemoval = true; continue; }
            if (h.Kind != "version") continue;
            versionNotes[h.Id] = firstVersion ? "Added to Armory" : afterRemoval ? "Added again, with its history" : "Checked in";
            firstVersion = false;
            afterRemoval = false;
        }
        var entries = ordered.Reverse().Select(h => new HistoryEntryView(h.Id.ToString(),
            h.Kind == "side_version" ? HistoryKinds.KeptCopy : h.Kind == "tombstone" ? HistoryKinds.Removed : HistoryKinds.Version,
            DisplayName(h.Author), h.CreatedAt.ToString("O", CultureInfo.InvariantCulture), h.Bytes,
            h.Kind == "tombstone" ? $"Removed from {here.ProjectName}" : versionNotes.GetValueOrDefault(h.Id) ?? KeptCopyNote(h),
            h.ReleaseChecked == false, h.Id == currentId,
            // Saves kept while checked out (and earlier saves) are the ordinary record of work, not news.
            h.Kind == "side_version" && h.Reason is SavedWhileCheckedOutReason or EarlierSaveReason)).ToArray();
        return new FileDetailView(fileId.ToString(), remote.File.Name, remote.Path.Value, here.ProjectName, remote.File.Folder,
            here.Status, here.Checkout, remote.File.Current?.ReleaseChecked == false,
            here.CanTakeBack, entries, here.Year, here.Year > here.PinnedRelease);
    }

    // A kept copy's note, from the reason the server keeps with it.
    private static string KeptCopyNote(RemoteHistoryEntry h) => h.Reason switch
    {
        EarlierSaveReason => "An earlier save, kept",
        SavedWhileCheckedOutReason => "Saved while checked out",
        UndoReason => "Kept when the check out was undone",
        ChangedWithoutCheckOutReason => $"Changed without a check out, kept as {DisplayName(h.Author)}'s own copy",
        LockBrokenReason => $"Kept as {DisplayName(h.Author)}'s own copy: the file was force checked in",
        _ => $"Kept as {DisplayName(h.Author)}'s own copy: someone else checked in first",
    };

    private string ProjectName(FileState st) => state.Projects.GetValueOrDefault(st.ProjectId)?.Name ?? st.Path.Split('/')[0];
    private static string NameOf(string path) => path[(path.LastIndexOf('/') + 1)..];

    // "maria.lopez@school.org" -> "Maria Lopez". Emails are the only names the server keeps.
    internal static string DisplayName(string email)
    {
        var at = email.IndexOf('@', StringComparison.Ordinal);
        var local = at > 0 ? email[..at] : email;
        var words = local.Split(['.', '_', '-'], StringSplitOptions.RemoveEmptyEntries)
            .Select(w => w.Length == 0 ? w : char.ToUpperInvariant(w[0]) + w[1..]);
        var name = string.Join(' ', words);
        return name.Length == 0 ? email : name;
    }
}
