using System.Text.Json;
using System.Text.Json.Serialization;

namespace Armory.Agent.Engine.View;

// The window's whole picture (docs/agent/BRIDGE.md, v2-design.md 4.6). The page renders from
// this alone. AgentViewContractTests holds every record here to the fields wwwroot/bridge.js
// documents; data objects use kind and direction, never a type field. FolderOwner is set only
// while the folder belongs to another account (connection vaultOwnedByOther); Profiles only on
// a computer shared by several students (docs/agent/PROFILES.md), else null.
public sealed record AgentView(
    string Connection,
    ConnectView Connect,
    AccountView? Account,
    SyncView Sync,
    ActivityView Activity,
    string VaultRoot,
    IReadOnlyList<NoticeGroupView> Notices,
    PromptView? Prompt,
    IReadOnlyList<MyFileView> MyFiles,
    IReadOnlyList<ProjectView> Projects,
    SettingsView Settings,
    string EffectiveTheme,
    FolderOwnerView? FolderOwner = null,
    ProfilesView? Profiles = null,
    SolidWorksView? SolidWorks = null,
    IReadOnlyList<HeldView>? HeldForOthers = null,
    string? UpdateNote = null);

// Work someone else left waiting in this folder (0.5.0, docs/agent/PROFILES.md): their address and
// name, how many of their files wait (read-only for the person in use), the words for all of it
// ("2 files and 1 folder change"), and since when. It goes to Armory under their own sign-in when
// they pick their name here.
public sealed record HeldView(string Email, string Name, int Files, string Words, string Since);

public sealed record ConnectView(string Phase, string? Message);
public sealed record AccountView(string Email, string DeviceName);
// Now: one steady sentence of what Armory is doing at this moment ("Watching your folder for
// saves.", "Asking Armory what changed.", "Downloading 412 of 1,280 files"), always present, so
// the window's status never goes blank or jumps between two states (feedback b32e6726).
public sealed record SyncView(string State, string Line, string? Detail, int PendingCount, string Now = "");
// The files THIS computer has checked out, in any project (archived ones too, so they can
// always be checked in).
public sealed record MyFileView(string? FileId, string Path, string Name, string Project, string Status, string? Note, CheckoutView Checkout);
// PinnedRelease: the SolidWorks year the project uses. NewerThanPinCount: its files whose
// version in Armory was saved in a newer SolidWorks (the newerRelease notice lists them).
// ClassName (0.6.5): the class the project follows, as the website names it, or null; ClassId
// is that class section's id, which the window groups by.
public sealed record ProjectView(string Id, string Name, bool Archived, string Role, bool CanTakeBack, IReadOnlyList<FolderView> Folders,
    int PinnedRelease, int NewerThanPinCount, string? ClassName = null, string? ClassId = null);
// Path is in the project ("" for its top folder); FileCount counts the files directly in it.
public sealed record FolderView(string Path, string Name, int FileCount, IReadOnlyList<FileRowView> Files);
// SavedRelease: the SolidWorks year its version in Armory was saved in, when known (the server
// checked it, or this computer read its identical copy); null for other files and unknown years.
// NewerThanPin: that year is newer than the project's pinned release.
public sealed record FileRowView(string? FileId, string Name, string Path, string Status, CheckoutView Checkout, bool Changed, bool ReleaseNotChecked,
    string? UpdatedAt, string? UpdatedBy, int? SavedRelease, bool NewerThanPin);
// Badges: whether File Explorer shows Armory's status on file icons on this computer (the host's
// BadgeHealth check), or null before the host has checked (the engine never knows).
// SharedComputer: "This computer is shared by several students" (docs/agent/PROFILES.md).
// About: which Armory this is and which computer (0.4.3), or null before the host has said
// (the engine never knows).
public sealed record SettingsView(string VaultRoot, bool StartAtSignIn, string Theme, BadgesView? Badges = null, bool SharedComputer = false, AboutView? About = null);
// Settings' "About this Armory" (0.4.3): Version "0.4.3"; Words "Version 0.4.3, updated Oct 23,
// 2026"; Since the ISO-8601 time this version first ran here; ComputerName the Windows name;
// DeviceTag the first four characters of this sign-in's device id, the same tag the website and
// the check-out rows add when two computers share a name (null while signed out).
public sealed record AboutView(string Version, string Words, string? Since, string ComputerName, string? DeviceTag);
// State is off, on, afterSignIn, crowded, partial or broken (BadgesStates); Line is Settings'
// sentence about it. Settings offers Turn on (turnOnBadges) for off and broken.
public sealed record BadgesView(string State, string Line);
// Whose the Armory folder is while it belongs to another account (X-owner-name): their address,
// their name, and what they still have waiting in it ("2 files checked out"; null until the
// engine has looked, empty when nothing waits).
public sealed record FolderOwnerView(string Email, string Name, IReadOnlyList<string>? Waiting);

// A computer shared by several students (docs/agent/PROFILES.md). Showing: the window is on the
// picker ("Who's using Armory?"), and the view carries no student's files. SharedFolder is the
// computer's one Armory folder. PinsNote says who turned PINs off or on, and when. Note is one
// line for Home about the folder the student in use is in (their own, or back in the shared one).
public sealed record ProfilesView(bool Showing, string? CurrentId, string SharedFolder, bool PinsRequired, bool CanChangePins, string? PinsNote,
    bool CanTurnOff, string? Note, IReadOnlyList<ProfileView> Profiles, PickerStepView Step);
// One student on this computer. Waiting: what they had waiting when Armory last stopped for them
// ("2 files checked out"), in Folder (the shared folder, or their own when OwnFolder). Hue: one of
// eight circle colors for the initials. NeedsSignIn: their sign-in here ended (or is missing).
// Locked: they locked their own name with a PIN (OwnPin), so picking it asks for the PIN even with
// computer PINs off.
public sealed record ProfileView(string Id, string Name, string Email, string Initials, int Hue, bool Current, string? LastUsedAt,
    string Folder, bool OwnFolder, string? Waiting, bool NeedsSignIn, bool HasPin, bool CanRemove, bool Locked);
// Where the picker is (PickerSteps). ProfileId: whose step it is. Message: one sentence for it
// (a wrong PIN, a sign-in that didn't finish). WaitSeconds: until another PIN may be tried.
// OwnFolder, OwnerName and OwnerWaiting: unused since 0.5.0 (one folder for everyone, no folderBusy step); always null.
// FromName: the student Armory is finishing for while switching. ConnectPhase: the browser
// sign-in of the adding and signInAgain steps (ConnectView's phases). Own: what a pin, newPin or
// offerPin step is for when it is about the student in use's own PIN (PickerOwn), else null.
public sealed record PickerStepView(string Kind, string? ProfileId, string? Message, int? TriesLeft, int? WaitSeconds,
    string? OwnFolder, string? OwnerName, string? OwnerWaiting, string? FromName, string? ConnectPhase, string? Own);
// The SolidWorks link, for Settings (docs/agent/SOLIDWORKS.md): none ("SolidWorks isn't
// running."), attached ("Linked to SolidWorks 2026 SP4.1. It saves team files in 2025."),
// cantSaveDown (Line says which year, Detail why and what to do) or administrator (SolidWorks
// was started as administrator, so Armory can't link to it). Null on a computer with no link.
public sealed record SolidWorksView(string State, string Line, string? Detail);
public sealed record FileDetailView(string FileId, string Name, string Path, string Project, string Folder, string Status, CheckoutView Checkout,
    bool ReleaseNotChecked, bool CanTakeBack, IReadOnlyList<HistoryEntryView> History, int? SavedRelease, bool NewerThanPin);
// Routine: a kept copy that is the ordinary record of work (saved while checked out, an earlier
// save), shown in the neutral tone, never as news.
public sealed record HistoryEntryView(string Id, string Kind, string Author, string At, long Bytes, string Note, bool ReleaseNotChecked, bool IsCurrent, bool Routine);
// Who has a file checked out. Label is always set: "Checked out by you", "Checked out by Maria
// Lopez on LAB-PC-07", "Checked out by you on LAB-PC-07" (my other computer) or "Available".
public sealed record CheckoutView(string State, string Label, string? Name, string? Email, string? Device, string? Since);
// SolidWorks opened a file this computer has not checked out. Key is one per open
// ("prompt:<path>:<when the open was first seen>"); dismissNotice with it hides that one only.
public sealed record PromptView(string Key, string? FileId, string Path, string Name, CheckoutView Checkout, bool CanCheckOut);
// Log: what Armory did in the last few minutes, oldest first, at most 40 lines ("Downloaded
// Plate.SLDPRT", "Checked out 500 of 1,400 files"), so a long operation shows it is working.
public sealed record ActivityView(string? Line, DirectionView? Upload, DirectionView? Download, DirectionView? Move, WaitingView? Waiting,
    IReadOnlyList<ActiveTransferView> Active, IReadOnlyList<ActivityLineView> Log);
// At: ISO-8601 UTC. Line: one plain sentence.
public sealed record ActivityLineView(string At, string Line);
public sealed record DirectionView(int FilesDone, int FilesTotal, long BytesDone, long BytesTotal, long BytesPerSecond, int? SecondsLeft, string Line);
public sealed record WaitingView(int Count, string Line);
public sealed record ActiveTransferView(string Path, string Name, string Direction, long BytesDone, long BytesTotal);
public sealed record NoticeGroupView(string Key, string Kind, string Tone, string Title, string Detail, int Count, NoticeActionView? Action,
    IReadOnlyList<NoticeItemView> Items);
public sealed record NoticeActionView(string Label, string Command, IReadOnlyList<string> Paths);
public sealed record NoticeItemView(string? FileId, string Path, string Name, string? Detail);
// Every file of one card (the answer to readNoticeItems, 0.4.2): Count is the card's own, and the
// reasons' counts add up to it. Reason is the plain sentence its files share.
public sealed record NoticeItemsView(string Key, int Count, IReadOnlyList<NoticeReasonView> Groups);
public sealed record NoticeReasonView(string Reason, int Count, IReadOnlyList<NoticeItemView> Items);

// What an action from the window came to, in one plain sentence (v2-design.md 4.2):
// "Checked in Plate.SLDPRT.", "Close Plate.SLDPRT in SolidWorks first." Offer is what the window
// may offer next, or null: WithoutPicture after Send feedback with a picture that couldn't go
// (the same note again without it).
public sealed record ActionResult(bool Ok, string Message, string? Offer = null)
{
    public const string WithoutPicture = "withoutPicture";
}

// Send feedback's picture of the Armory window (the answer to captureWindow), held by the host in
// memory only and shown to the person exactly as it would be sent: Url serves those very bytes
// (https://armory-pictures.local/shot/<id>.png, never cached). Width and Height are the PNG's pixels,
// Bytes its size, Scaled true when it was taken again smaller to fit 2 MB. Not Ok: Message says
// why in one sentence, and the note can go without a picture.
public sealed record WindowShotView(bool Ok, string? Id, string? Url, int Width, int Height, long Bytes, bool Scaled, string? Message);

// One note of "Your feedback" (armory_my_app_feedback), newest first. CreatedAt and ReviewedAt:
// ISO-8601 UTC. Status: new, seen, resolved or closed (spam reads closed); StatusWords in plain
// words: "Not read yet", "Read by the IDEA team", "Done", "Closed". There are no replies.
public sealed record FeedbackNoteView(string Id, string CreatedAt, string Kind, string Body, string? Tried, string? Area, bool HasScreenshot,
    string AppVersion, string? DeviceName, string Status, string StatusWords, string? ReviewedAt);

// "Your feedback" (the answer to readMyFeedback). State: shown (Notes), missing (the website
// doesn't have it yet: the window hides it), offline, signedOut or failed (Message says so).
// Pictures: Send feedback may offer a picture of the window (the website takes them).
public sealed record FeedbackListView(string State, bool Pictures, string? Message, IReadOnlyList<FeedbackNoteView> Notes)
{
    public const string Shown = "shown", Missing = "missing", Offline = "offline", SignedOut = "signedOut", Failed = "failed";
}

public static class Connections
{
    public const string SignedOut = "signedOut", Connecting = "connecting", SignedIn = "signedIn", VaultOwnedByOther = "vaultOwnedByOther";
}
public static class PickerSteps
{
    public const string Choose = "choose", Pin = "pin", NewPin = "newPin", Adding = "adding", Switching = "switching",
        SignInAgain = "signInAgain", TooNew = "tooNew",
        // The one-time offer to lock one's own name with a PIN, right after a pick (OwnPin.Offer).
        OfferPin = "offerPin";
}
// A student's own PIN (OwnPin): the ownPin message's step, and PickerStepView.Own.
public static class PickerOwn
{
    public const string Offer = "offer", Lock = "lock", Unlock = "unlock", Change = "change";
}
public static class SyncStates
{
    public const string Synced = "synced", Syncing = "syncing", Offline = "offline", Paused = "paused", Attention = "attention";
}
public static class FileStatuses
{
    // CheckingInWhenClosed: checked out by you and asked to be checked in, but open in SolidWorks
    // (or unreadable) now, so it is checked in as soon as it is closed (feedback N4).
    // NoVersion: a server record whose first version never arrived (its add stopped between the
    // create and the first check in), with nothing of it on its way from this computer.
    public const string Synced = "synced", Changed = "changed", Uploading = "uploading", Downloading = "downloading", Waiting = "waiting",
        NewerWaiting = "newerWaiting", KeptCopy = "keptCopy", NotInArmory = "notInArmory", NotOnThisComputer = "notOnThisComputer",
        CheckingInWhenClosed = "checkingInWhenClosed", NoVersion = "noVersion";
    public static readonly IReadOnlySet<string> All = new HashSet<string>(StringComparer.Ordinal)
        { Synced, Changed, Uploading, Downloading, Waiting, NewerWaiting, KeptCopy, NotInArmory, NotOnThisComputer, CheckingInWhenClosed, NoVersion };
}
public static class CheckoutStates
{
    public const string Available = "available", Mine = "mine", Other = "other", MyOtherComputer = "myOtherComputer";
}
public static class SolidWorksStates
{
    public const string None = "none", Attached = "attached", CantSaveDown = "cantSaveDown", Administrator = "administrator";
}
public static class Directions
{
    public const string Upload = "upload", Download = "download", Move = "move";
}
public static class NoticeTones
{
    public const string Info = "info", Look = "look", Bad = "bad";
}
public static class NoticeKinds
{
    public const string Import = "import", NameShared = "nameShared", NewerWaiting = "newerWaiting", KeptCopy = "keptCopy", TakenBack = "takenBack",
        FolderPutBack = "folderPutBack", ProjectPutBack = "projectPutBack", ProjectRenaming = "projectRenaming", CantSend = "cantSend",
        CantRead = "cantRead", CheckInPartial = "checkInPartial", ProjectDeleted = "projectDeleted", NewerRelease = "newerRelease", SolidWorks = "solidWorks",
        // 0.4.0: SolidWorks (or another program) still has the file, so Armory waits and uploads
        // it the moment it lets go. Information, never an error.
        LockWait = "lockWait",
        // 0.4.2: files outside every project, one card however many (the field round's 1,498), and
        // the Armory folder that is a project folder or inside one (the host's card, with Fix it).
        OutsideProject = "outsideProject", VaultRoot = "vaultRoot",
        // 0.5.3: a file the person in use saved in a project folder they are not in (on a shared
        // computer, another student's or a team's), and work of theirs Armory kept safe in its
        // recovery folder. Both are theirs to move into their own folder; neither is red.
        NotYourProject = "notYourProject", Recovered = "recovered", SaveBlocked = "saveBlocked";
}
public static class BadgesStates
{
    public const string Off = "off", On = "on", AfterSignIn = "afterSignIn", Crowded = "crowded", Partial = "partial", Broken = "broken";
}
public static class HistoryKinds
{
    public const string Version = "version", KeptCopy = "keptCopy", Removed = "removed";
}

// Message names on the bridge, both directions. AgentViewContractTests keeps
// wwwroot/bridge.js in step with these lists.
public static class BridgeMessages
{
    // Send feedback's picture of the window and "Your feedback" (0.3.3): answers to captureWindow
    // and readMyFeedback, each with the requestId it answers.
    // Reveal: Show in Armory from File Explorer's right-click (the window on a file's detail, or
    // Team files at a folder; "" is Home).
    public const string View = "view", FileDetail = "fileDetail", Activity = "activity", ActionResult = "actionResult", Reveal = "reveal", RevealProject = "revealProject";
    public const string WindowShot = "windowShot", MyFeedback = "myFeedback";
    public static readonly IReadOnlyList<string> HostToPage = [View, FileDetail, Activity, ActionResult, WindowShot, MyFeedback, Reveal, RevealProject, NoticeItems];
    public const string Ready = "ready", Connect = "connect", CancelConnect = "cancelConnect", SignOut = "signOut", Pause = "pause", Resume = "resume",
        OpenVault = "openVault", OpenFile = "openFile", LaunchFile = "launchFile", ShowInFolder = "showInFolder", CheckOut = "checkOut", CheckIn = "checkIn",
        UndoCheckOut = "undoCheckOut", TakeBack = "takeBack", CreateFolder = "createFolder", RenameFolder = "renameFolder", DeleteFolder = "deleteFolder",
        MoveFile = "moveFile", RenameFile = "renameFile", TrashFile = "trashFile", AddFiles = "addFiles", DropFiles = "dropFiles", DismissNotice = "dismissNotice", SaveSettings = "saveSettings",
        ChooseVaultRoot = "chooseVaultRoot", ReportProblem = "reportProblem", OpenIncidents = "openIncidents", SendFeedback = "sendFeedback", TakeBackAll = "takeBackAll",
        TakeOverFolder = "takeOverFolder", SwitchAccount = "switchAccount", PutBackKeptCopy = "putBackKeptCopy", TurnOnBadges = "turnOnBadges",
        // 0.4.2: Fix it on the card about an Armory folder inside a project folder.
        RepairVaultRoot = "repairVaultRoot";
    // Asks (0.3.3): each carries a requestId and is answered by its own message, not actionResult.
    public const string CaptureWindow = "captureWindow", ReadMyFeedback = "readMyFeedback";
    // 0.4.2: every file of one notice card, grouped by reason (answered with noticeItems).
    public const string ReadNoticeItems = "readNoticeItems", NoticeItems = "noticeItems";
    // A computer shared by several students (docs/agent/PROFILES.md).
    public const string ShowPicker = "showPicker", PickProfile = "pickProfile", EnterPin = "enterPin", SetPin = "setPin", AddProfile = "addProfile",
        ForgotPin = "forgotPin", CancelPicker = "cancelPicker", RemoveProfile = "removeProfile",
        SetPinsRequired = "setPinsRequired",
        // A student's own PIN: { step: "lock" | "unlock" | "change" } for the student in use.
        OwnPin = "ownPin";
    // The SolidWorks link's save down (docs/agent/SOLIDWORKS.md).
    public const string KeepLocal = "keepLocal", SaveDown = "saveDown";
    // 0.5.3: "Show me" on the card about work Armory kept aside (its recovery folder in File Explorer).
    public const string OpenRecovery = "openRecovery", SaveBlockedAction = "saveBlockedAction";
    public static readonly IReadOnlyList<string> PageToHost = [Ready, Connect, CancelConnect, SignOut, Pause, Resume, OpenVault, OpenFile, LaunchFile, ShowInFolder,
        CheckOut, CheckIn, UndoCheckOut, TakeBack, CreateFolder, RenameFolder, DeleteFolder, MoveFile, RenameFile, TrashFile, AddFiles, DropFiles, DismissNotice, SaveSettings, ChooseVaultRoot,
        ReportProblem, OpenIncidents, SendFeedback, TakeBackAll, TakeOverFolder, SwitchAccount, PutBackKeptCopy, TurnOnBadges, RepairVaultRoot,
        CaptureWindow, ReadMyFeedback, ReadNoticeItems,
        ShowPicker, PickProfile, EnterPin, SetPin, AddProfile, ForgotPin, CancelPicker, RemoveProfile, SetPinsRequired, OwnPin,
        KeepLocal, SaveDown, OpenRecovery, SaveBlockedAction];

    public static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web)
    {
        DefaultIgnoreCondition = JsonIgnoreCondition.Never,
    };
    public static string ViewMessage(AgentView view) => JsonSerializer.Serialize(new { type = View, view }, Json);
    public static string DetailMessage(FileDetailView detail) => JsonSerializer.Serialize(new { type = FileDetail, detail }, Json);
    public static string ActivityMessage(ActivityView activity) => JsonSerializer.Serialize(new { type = Activity, activity }, Json);
    // The one answer to an action: the action's requestId comes back with it. offer is null but
    // after Send feedback with a picture that couldn't go (ActionResult.WithoutPicture).
    public static string ActionResultMessage(string? requestId, bool ok, string message, string? offer = null)
        => JsonSerializer.Serialize(new { type = ActionResult, requestId, ok, message, offer }, Json);

    // The answer to captureWindow: the picture's fields beside the type and requestId.
    public static string WindowShotMessage(string? requestId, WindowShotView shot)
        => JsonSerializer.Serialize(new
        {
            type = WindowShot, requestId, ok = shot.Ok, id = shot.Id, url = shot.Url, width = shot.Width, height = shot.Height, bytes = shot.Bytes,
            scaled = shot.Scaled, message = shot.Message,
        }, Json);

    // The answer to readMyFeedback: the list's fields beside the type and requestId.
    public static string MyFeedbackMessage(string? requestId, FeedbackListView list)
        => JsonSerializer.Serialize(new { type = MyFeedback, requestId, state = list.State, pictures = list.Pictures, message = list.Message, notes = list.Notes }, Json);
    // The requestId of an answer to something File Explorer or a notification asked for.
    public const string ShellRequest = "shell";
    public static string RevealMessage(string path) => JsonSerializer.Serialize(new { type = Reveal, path }, Json);
    // The website's project link (0.6.7): the window on that project's top folder.
    public static string RevealProjectMessage(string projectId) => JsonSerializer.Serialize(new { type = RevealProject, projectId }, Json);
    // The answer to readNoticeItems: the list's fields beside the type and requestId (items null
    // when the card is gone).
    public static string NoticeItemsMessage(string? requestId, string key, NoticeItemsView? items)
        => JsonSerializer.Serialize(new { type = NoticeItems, requestId, key, count = items?.Count ?? 0, groups = items?.Groups ?? [] }, Json);
}
