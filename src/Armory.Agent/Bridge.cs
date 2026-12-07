using System.Text.Json;
using Armory.Agent.Engine.View;
using Armory.Core;

namespace Armory.Agent;

// Page-to-host messages (docs/agent/BRIDGE.md). Only these fields are ever read, and each
// record names exactly the fields wwwroot/bridge.js sends for its type (REQUIRED, plus the
// requestId of an action); AgentViewContractTests holds the two to each other.
internal sealed record SaveBlockedActionMessage(string? Key, string? RequestId);
internal sealed record OpenFileMessage(string? FileId);
internal sealed record LaunchFileMessage(string? Path, string? RequestId);
internal sealed record ShowInFolderMessage(string? Path);
// 0.5.3: a place inside Armory's recovery folder ("" is the folder itself).
internal sealed record OpenRecoveryMessage(string? Path);
internal sealed record CheckOutMessage(IReadOnlyList<string>? Paths, bool? Open, string? RequestId);
internal sealed record CheckInMessage(IReadOnlyList<string>? Paths, string? RequestId);
internal sealed record UndoCheckOutMessage(IReadOnlyList<string>? Paths, string? RequestId);
internal sealed record TakeBackMessage(string? FileId, string? RequestId);
// Force check in of many files in one action (0.3.1): Force check in all, the selection bar.
internal sealed record TakeBackAllMessage(IReadOnlyList<string>? FileIds, string? RequestId);
// File detail's Put back on this computer: a kept copy (its history entry id) of a file.
internal sealed record PutBackKeptCopyMessage(string? FileId, string? VersionId, string? RequestId);
// The folder taken in turns: the account signed in now takes over this computer's Armory folder
// when the account it belongs to has nothing waiting in it (SyncEngine.TakeOverFolderAsync).
internal sealed record TakeOverFolderMessage(string? RequestId);
internal sealed record CreateFolderMessage(string? ProjectId, string? Parent, string? Name, string? RequestId);
// Force (N5): a mentor or CAD lead force checks in the check outs in the way first, in the same
// action; the engine refuses it from anyone else.
internal sealed record RenameFolderMessage(string? ProjectId, string? Folder, string? NewName, bool? Force, string? RequestId);
internal sealed record DeleteFolderMessage(string? ProjectId, string? Folder, bool? Force, string? RequestId);
internal sealed record RenameFileMessage(string? Path, string? NewName, bool? Force, string? RequestId);
internal sealed record MoveFileMessage(string? Path, string? FileId, string? ProjectId, string? Folder, string? RequestId);
internal sealed record TrashFileMessage(string? Path, string? FileId, string? RequestId);
internal sealed record AddFilesMessage(string? ProjectId, string? Folder, string? RequestId);
internal sealed record DropFilesMessage(string? ProjectId, string? Folder, string? RequestId);
internal sealed record DismissNoticeMessage(string? Key);
internal sealed record SaveSettingsMessage(string? VaultRoot, bool? StartAtSignIn, string? Theme);
// Report a problem: kind is bug, idea or other; body is what the person wrote.
internal sealed record ReportProblemMessage(string? Kind, string? Body, string? RequestId);
// Send feedback (0.3.3, the same as the website's): kind is bug, idea, praise or other; body is
// what the person wrote, tried what they tried (or null), area the window or view it is about,
// shot the id of the picture of the window captureWindow answered with (or null). A note on its own.
internal sealed record SendFeedbackMessage(string? Kind, string? Body, string? Tried, string? Area, string? Shot, string? RequestId);
// Send feedback's "Add a picture of this window": the page's size in CSS pixels. Answered with
// windowShot, never actionResult.
internal sealed record CaptureWindowMessage(int? Width, int? Height, string? RequestId);
// "Your feedback": answered with myFeedback, never actionResult.
internal sealed record ReadMyFeedbackMessage(string? RequestId);
// Settings' Turn on for the badges on file icons: the bundled badges setup, as an administrator.
internal sealed record TurnOnBadgesMessage(string? RequestId);
// The SolidWorks link's two buttons on a solidWorks notice (docs/agent/SOLIDWORKS.md): "Keep this
// file on this computer only", and "Save it in 2025 now" (the project's pinned year).
internal sealed record KeepLocalMessage(IReadOnlyList<string>? Paths, string? RequestId);
internal sealed record SaveDownMessage(IReadOnlyList<string>? Paths, string? RequestId);
// 0.4.2: Fix it on the card about an Armory folder inside a project folder.
internal sealed record RepairVaultRootMessage(string? RequestId);
// 0.4.2: every file of one notice card (its key), answered with noticeItems, never actionResult.
internal sealed record ReadNoticeItemsMessage(string? Key, string? RequestId);

// What the bridge needs from the window it lives in. Every member runs on the UI thread.
internal interface IBridgeWindow
{
    void Post(string json);
    string? ChooseFolder(string current);
    // Add files: the Windows file picker, several files at once. Null when the student cancels.
    IReadOnlyList<string>? ChooseFiles(string title);
    void ShowProblem(string message);
    // Send feedback's picture: what the window's own page draws (never the screen, never another
    // window), as PNG, taken again smaller while it is over FeedbackScreenshots.MaximumBytes (at
    // most three times). cssWidth and cssHeight are the page's size. Null when it can't be taken.
    Task<WindowCapture?> CaptureWindowAsync(int cssWidth, int cssHeight);
}

// One picture of the window as taken: the PNG bytes, and whether it was taken again smaller.
internal sealed record WindowCapture(byte[] Png, bool Scaled);

// Dispatches exactly BridgeMessages.PageToHost, one case each (AgentViewContractTests checks
// that no type is left to the default). Unknown or malformed messages are ignored; an
// action (it carries a requestId) is always answered with one actionResult, a refusal
// included. Nothing from the page reaches a process without validation: showInFolder
// resolves only a valid VaultPath inside the vault root, openVault opens only the
// configured root, and every path, folder, name and id of an action is checked here
// before the host sees it (Send feedback's picture id is 32 lowercase hex digits, and the
// size a picture of the window is asked at is 1 to 16,384 pixels each way).
internal sealed partial class Bridge(AgentHost host, IBridgeWindow window, AgentLog log)
{
    // Every page-to-host type and the record its fields are read into (null: no fields).
    internal static readonly IReadOnlyDictionary<string, Type?> MessageRecords = new Dictionary<string, Type?>(StringComparer.Ordinal)
    {
        [BridgeMessages.Ready] = null,
        [BridgeMessages.Connect] = null,
        [BridgeMessages.CancelConnect] = null,
        [BridgeMessages.SignOut] = null,
        [BridgeMessages.Pause] = null,
        [BridgeMessages.Resume] = null,
        [BridgeMessages.OpenVault] = null,
        [BridgeMessages.OpenFile] = typeof(OpenFileMessage),
        [BridgeMessages.LaunchFile] = typeof(LaunchFileMessage),
        [BridgeMessages.ShowInFolder] = typeof(ShowInFolderMessage),
        [BridgeMessages.OpenRecovery] = typeof(OpenRecoveryMessage),
        [BridgeMessages.SaveBlockedAction] = typeof(SaveBlockedActionMessage),
        [BridgeMessages.CheckOut] = typeof(CheckOutMessage),
        [BridgeMessages.CheckIn] = typeof(CheckInMessage),
        [BridgeMessages.UndoCheckOut] = typeof(UndoCheckOutMessage),
        [BridgeMessages.TakeBack] = typeof(TakeBackMessage),
        [BridgeMessages.CreateFolder] = typeof(CreateFolderMessage),
        [BridgeMessages.RenameFolder] = typeof(RenameFolderMessage),
        [BridgeMessages.DeleteFolder] = typeof(DeleteFolderMessage),
        [BridgeMessages.RenameFile] = typeof(RenameFileMessage),
        [BridgeMessages.MoveFile] = typeof(MoveFileMessage),
        [BridgeMessages.TrashFile] = typeof(TrashFileMessage),
        [BridgeMessages.AddFiles] = typeof(AddFilesMessage),
        [BridgeMessages.DropFiles] = typeof(DropFilesMessage),
        [BridgeMessages.DismissNotice] = typeof(DismissNoticeMessage),
        [BridgeMessages.SaveSettings] = typeof(SaveSettingsMessage),
        [BridgeMessages.ChooseVaultRoot] = null,
        [BridgeMessages.ReportProblem] = typeof(ReportProblemMessage),
        [BridgeMessages.OpenIncidents] = null,
        [BridgeMessages.SendFeedback] = typeof(SendFeedbackMessage),
        [BridgeMessages.TakeBackAll] = typeof(TakeBackAllMessage),
        [BridgeMessages.TakeOverFolder] = typeof(TakeOverFolderMessage),
        [BridgeMessages.SwitchAccount] = null,
        [BridgeMessages.PutBackKeptCopy] = typeof(PutBackKeptCopyMessage),
        [BridgeMessages.CaptureWindow] = typeof(CaptureWindowMessage),
        [BridgeMessages.ReadMyFeedback] = typeof(ReadMyFeedbackMessage),
        [BridgeMessages.TurnOnBadges] = typeof(TurnOnBadgesMessage),
        [BridgeMessages.RepairVaultRoot] = typeof(RepairVaultRootMessage),
        [BridgeMessages.ReadNoticeItems] = typeof(ReadNoticeItemsMessage),
        // Several students on one computer (Bridge.Profiles.cs).
        [BridgeMessages.ShowPicker] = null,
        [BridgeMessages.PickProfile] = typeof(PickProfileMessage),
        [BridgeMessages.EnterPin] = typeof(EnterPinMessage),
        [BridgeMessages.SetPin] = typeof(SetPinMessage),
        [BridgeMessages.AddProfile] = typeof(AddProfileMessage),
        [BridgeMessages.ForgotPin] = typeof(ForgotPinMessage),
        [BridgeMessages.CancelPicker] = null,
        [BridgeMessages.RemoveProfile] = typeof(RemoveProfileMessage),
        [BridgeMessages.SetPinsRequired] = typeof(SetPinsRequiredMessage),
        [BridgeMessages.OwnPin] = typeof(OwnPinMessage),
        [BridgeMessages.KeepLocal] = typeof(KeepLocalMessage),
        [BridgeMessages.SaveDown] = typeof(SaveDownMessage),
    };

    // The answer to an action the window sent with something unusable in it.
    private static readonly ActionResult NotAFile = new(false, "That isn't a file or folder in your Armory folder.");
    // The most files one Force check in all names (a whole project's worth).
    private const int MaximumTakeBack = 20_000;
    private static readonly ActionResult NotAProject = new(false, "That project isn't on this computer.");
    private static readonly ActionResult NotAName = new(false, "That name can't be used for a folder.");
    private static readonly ActionResult NotAFileName = new(false, "That name can't be used for a file.");
    // The picker was closed without choosing: no sentence (the page shows none for an empty one).
    private static readonly ActionResult Nothing = new(false, "");

    private static string AddTitle(string folder) => folder.Length == 0 ? "Add files to Armory" : "Add files to " + folder[(folder.LastIndexOf('/') + 1)..];

    internal static bool TryRead(string webMessageJson, out string type, out JsonElement message)
    {
        type = string.Empty;
        message = default;
        try
        {
            using var document = JsonDocument.Parse(webMessageJson);
            var root = document.RootElement;
            // window.chrome.webview.postMessage(object) arrives as JSON; a page that posts
            // JSON.stringify(object) arrives as a JSON string holding that JSON.
            if (root.ValueKind == JsonValueKind.String)
            {
                using var inner = JsonDocument.Parse(root.GetString() ?? string.Empty);
                return TryRead(inner.RootElement, out type, out message);
            }
            return TryRead(root, out type, out message);
        }
        catch (JsonException) { return false; }
    }

    private static bool TryRead(JsonElement root, out string type, out JsonElement message)
    {
        type = string.Empty;
        message = default;
        if (root.ValueKind != JsonValueKind.Object || !root.TryGetProperty("type", out var t) || t.ValueKind != JsonValueKind.String) return false;
        type = t.GetString() ?? string.Empty;
        message = root.Clone();
        return true;
    }

    // files: the full paths of File objects the page sent with the message
    // (chrome.webview.postMessageWithAdditionalObjects, read by MainWindow from
    // CoreWebView2WebMessageReceivedEventArgs.AdditionalObjects): the files and folders dropped
    // on the window. Empty for every other message. Only dropFiles uses them, and only through
    // the engine's AddFilesAsync and the file system's CopyIn checks (a folder is copied whole).
    internal async Task HandleAsync(string webMessageJson, IReadOnlyList<string>? files = null)
    {
        if (!TryRead(webMessageJson, out var type, out var message)) return;
        // When the window asked: an action's answer is timed from here (the flight recorder's
        // window actions, and the slowAction rule over 10 seconds).
        var asked = host.Telemetry.Recorder.Now();
        try
        {
            switch (type)
            {
                case BridgeMessages.Ready:
                    PostView();
                    break;
                case BridgeMessages.Connect:
                    await host.ConnectAsync();
                    break;
                case BridgeMessages.CancelConnect:
                    host.CancelConnect();
                    break;
                case BridgeMessages.SignOut:
                    host.SignOut();
                    break;
                case BridgeMessages.SwitchAccount:
                    await host.SwitchAccountAsync();
                    break;
                case BridgeMessages.TakeOverFolder:
                    var takeOver = Read<TakeOverFolderMessage>(message);
                    await AnswerAsync(type, 0, asked, takeOver?.RequestId, host.TakeOverFolderAsync());
                    break;
                case BridgeMessages.Pause:
                    host.Pause();
                    break;
                case BridgeMessages.Resume:
                    host.Resume();
                    break;
                case BridgeMessages.OpenVault:
                    OpenVault();
                    break;
                case BridgeMessages.OpenFile:
                    await OpenFileAsync(Read<OpenFileMessage>(message));
                    break;
                case BridgeMessages.LaunchFile:
                    var launch = Read<LaunchFileMessage>(message);
                    await AnswerAsync(type, 1, asked, launch?.RequestId, TryPath(launch?.Path, out var file) ? host.LaunchFileAsync(file) : Refuse(NotAFile));
                    break;
                case BridgeMessages.ShowInFolder:
                    ShowInFolder(Read<ShowInFolderMessage>(message));
                    break;
                case BridgeMessages.SaveBlockedAction:
                    var blocked = Read<SaveBlockedActionMessage>(message);
                    await AnswerAsync(type, 1, asked, blocked?.RequestId, host.SaveBlockedActionAsync(blocked?.Key ?? ""));
                    break;
                case BridgeMessages.OpenRecovery:
                    OpenRecovery(Read<OpenRecoveryMessage>(message));
                    break;
                case BridgeMessages.CheckOut:
                    var checkOut = Read<CheckOutMessage>(message);
                    await AnswerAsync(type, checkOut?.Paths?.Count ?? 0, asked, checkOut?.RequestId, TryPaths(checkOut?.Paths, out var outPaths) ? host.CheckOutAsync(outPaths, checkOut!.Open == true) : Refuse(NotAFile));
                    break;
                case BridgeMessages.CheckIn:
                    var checkIn = Read<CheckInMessage>(message);
                    await AnswerAsync(type, checkIn?.Paths?.Count ?? 0, asked, checkIn?.RequestId, TryPaths(checkIn?.Paths, out var inPaths) ? host.CheckInAsync(inPaths) : Refuse(NotAFile));
                    break;
                case BridgeMessages.UndoCheckOut:
                    var undo = Read<UndoCheckOutMessage>(message);
                    await AnswerAsync(type, undo?.Paths?.Count ?? 0, asked, undo?.RequestId, TryPaths(undo?.Paths, out var undoPaths) ? host.UndoCheckOutAsync(undoPaths) : Refuse(NotAFile));
                    break;
                case BridgeMessages.TakeBack:
                    var takeBack = Read<TakeBackMessage>(message);
                    await AnswerAsync(type, 1, asked, takeBack?.RequestId, Guid.TryParse(takeBack?.FileId, out var taken) ? host.TakeBackAsync(taken) : Refuse(NotAFile));
                    break;
                case BridgeMessages.TakeBackAll:
                    var takeAll = Read<TakeBackAllMessage>(message);
                    var takeIds = new List<Guid>();
                    var allIds = takeAll?.FileIds is { Count: > 0 and <= MaximumTakeBack };
                    foreach (var s in allIds ? takeAll!.FileIds! : [])
                    {
                        if (!Guid.TryParse(s, out var g)) { allIds = false; break; }
                        takeIds.Add(g);
                    }
                    await AnswerAsync(type, takeIds.Count, asked, takeAll?.RequestId, allIds ? host.TakeBackAsync(takeIds) : Refuse(NotAFile));
                    break;
                case BridgeMessages.PutBackKeptCopy:
                    var putBack = Read<PutBackKeptCopyMessage>(message);
                    await AnswerAsync(type, 1, asked, putBack?.RequestId, Guid.TryParse(putBack?.FileId, out var putFile) && Guid.TryParse(putBack?.VersionId, out var putVersion)
                        ? host.PutBackKeptCopyAsync(putFile, putVersion) : Refuse(NotAFile));
                    break;
                case BridgeMessages.CreateFolder:
                    var create = Read<CreateFolderMessage>(message);
                    await AnswerAsync(type, 1, asked, create?.RequestId,
                        !Guid.TryParse(create?.ProjectId, out var createIn) ? Refuse(NotAProject)
                        : !TryFolder(create!.Parent, allowTop: true, out var parent) ? Refuse(NotAFile)
                        : !TryName(create.Name, out var newFolder) ? Refuse(NotAName)
                        : host.CreateFolderAsync(createIn, parent, newFolder));
                    break;
                case BridgeMessages.RenameFolder:
                    var rename = Read<RenameFolderMessage>(message);
                    await AnswerAsync(type, 1, asked, rename?.RequestId,
                        !Guid.TryParse(rename?.ProjectId, out var renameIn) ? Refuse(NotAProject)
                        : !TryFolder(rename!.Folder, allowTop: false, out var renamed) ? Refuse(NotAFile)
                        : !TryName(rename.NewName, out var newName) ? Refuse(NotAName)
                        : host.RenameFolderAsync(renameIn, renamed, newName, rename.Force == true));
                    break;
                case BridgeMessages.DeleteFolder:
                    var delete = Read<DeleteFolderMessage>(message);
                    await AnswerAsync(type, 1, asked, delete?.RequestId,
                        !Guid.TryParse(delete?.ProjectId, out var deleteIn) ? Refuse(NotAProject)
                        : !TryFolder(delete!.Folder, allowTop: false, out var deleted) ? Refuse(NotAFile)
                        : host.DeleteFolderAsync(deleteIn, deleted, delete.Force == true));
                    break;
                case BridgeMessages.RenameFile:
                    var renameFile = Read<RenameFileMessage>(message);
                    await AnswerAsync(type, 1, asked, renameFile?.RequestId,
                        !TryPath(renameFile?.Path, out var renamedFile) ? Refuse(NotAFile)
                        : !TryName(renameFile!.NewName, out var newFileName) ? Refuse(NotAFileName)
                        : host.RenameFileAsync(renamedFile, newFileName, renameFile.Force == true));
                    break;
                case BridgeMessages.MoveFile:
                    var move = Read<MoveFileMessage>(message);
                    await AnswerAsync(type, 1, asked, move?.RequestId,
                        !TryPath(move?.Path, out var movedFile) || !Guid.TryParse(move?.FileId, out var movedId) ? Refuse(NotAFile)
                        : !Guid.TryParse(move?.ProjectId, out var moveProject) ? Refuse(NotAProject)
                        : !TryFolder(move!.Folder, allowTop: true, out var moveFolder) ? Refuse(NotAFile)
                        : host.MoveFileAsync(movedFile, movedId, moveProject, moveFolder));
                    break;
                case BridgeMessages.TrashFile:
                    var trash = Read<TrashFileMessage>(message);
                    await AnswerAsync(type, 1, asked, trash?.RequestId,
                        !TryPath(trash?.Path, out var trashed) || !Guid.TryParse(trash?.FileId, out var trashId)
                            ? Refuse(NotAFile) : host.TrashFileAsync(trashed, trashId));
                    break;
                case BridgeMessages.AddFiles:
                    // The Windows file picker chooses the files (on this, the window's thread);
                    // closing it adds nothing and says nothing.
                    // The time the student spends in the picker is not the app's: the answer is
                    // timed from when the picker closes.
                    var add = Read<AddFilesMessage>(message);
                    if (!Guid.TryParse(add?.ProjectId, out var addIn)) await AnswerAsync(type, 0, asked, add?.RequestId, Refuse(NotAProject));
                    else if (!TryFolder(add!.Folder, allowTop: true, out var addTo)) await AnswerAsync(type, 0, asked, add.RequestId, Refuse(NotAFile));
                    else
                    {
                        var chosen = window.ChooseFiles(AddTitle(addTo));
                        await AnswerAsync(type, chosen?.Count ?? 0, host.Telemetry.Recorder.Now(), add.RequestId,
                            chosen is { Count: > 0 } ? host.AddFilesAsync(addIn, addTo, chosen) : Refuse(Nothing));
                    }
                    break;
                case BridgeMessages.DropFiles:
                    var drop = Read<DropFilesMessage>(message);
                    await AnswerAsync(type, files?.Count ?? 0, asked, drop?.RequestId,
                        !Guid.TryParse(drop?.ProjectId, out var dropIn) ? Refuse(NotAProject)
                        : !TryFolder(drop!.Folder, allowTop: true, out var dropTo) ? Refuse(NotAFile)
                        : host.AddFilesAsync(dropIn, dropTo, files ?? []));
                    break;
                case BridgeMessages.DismissNotice:
                    var dismiss = Read<DismissNoticeMessage>(message);
                    if (!string.IsNullOrWhiteSpace(dismiss?.Key)) host.DismissNotice(dismiss.Key);
                    break;
                case BridgeMessages.KeepLocal:
                    var keep = Read<KeepLocalMessage>(message);
                    await AnswerAsync(type, keep?.Paths?.Count ?? 0, asked, keep?.RequestId, TryPaths(keep?.Paths, out var keepPaths) ? host.KeepLocalAsync(keepPaths) : Refuse(NotAFile));
                    break;
                case BridgeMessages.SaveDown:
                    var saveDown = Read<SaveDownMessage>(message);
                    await AnswerAsync(type, saveDown?.Paths?.Count ?? 0, asked, saveDown?.RequestId, TryPaths(saveDown?.Paths, out var downPaths) ? host.SaveDownNowAsync(downPaths) : Refuse(NotAFile));
                    break;
                case BridgeMessages.SaveSettings:
                    await SaveSettingsAsync(Read<SaveSettingsMessage>(message));
                    break;
                case BridgeMessages.ChooseVaultRoot:
                    await ChooseVaultRootAsync();
                    break;
                case BridgeMessages.ReportProblem:
                    var report = Read<ReportProblemMessage>(message);
                    await AnswerAsync(type, 0, asked, report?.RequestId, host.ReportProblemAsync(report?.Kind, report?.Body));
                    break;
                case BridgeMessages.SendFeedback:
                    var note = Read<SendFeedbackMessage>(message);
                    await AnswerAsync(type, 0, asked, note?.RequestId, note?.Shot is { } shot && !WindowShots.IsId(shot)
                        ? Refuse(new ActionResult(false, WindowShots.Gone, ActionResult.WithoutPicture))
                        : host.SendFeedbackAsync(note?.Kind, note?.Body, note?.Tried, note?.Area, note?.Shot));
                    break;
                case BridgeMessages.CaptureWindow:
                    await CaptureWindowAsync(Read<CaptureWindowMessage>(message));
                    break;
                case BridgeMessages.ReadMyFeedback:
                    var mine = Read<ReadMyFeedbackMessage>(message);
                    window.Post(BridgeMessages.MyFeedbackMessage(mine?.RequestId, await host.ReadMyFeedbackAsync()));
                    break;
                case BridgeMessages.RepairVaultRoot:
                    // Folding a folder of thousands of files takes as long as their bytes do: its
                    // answer is never a slowAction, so it is not timed as a window action.
                    var repair = Read<RepairVaultRootMessage>(message);
                    ActionResult repaired;
                    try { repaired = await host.RepairVaultRootAsync(); }
                    catch (Exception error) when (error is not OutOfMemoryException)
                    {
                        log.Error("fix the Armory folder failed", error);
                        repaired = new ActionResult(false, "Armory couldn't fix its folder. Try again in a moment.");
                    }
                    window.Post(BridgeMessages.ActionResultMessage(repair?.RequestId, repaired.Ok, repaired.Message, repaired.Offer));
                    break;
                case BridgeMessages.ReadNoticeItems:
                    var list = Read<ReadNoticeItemsMessage>(message);
                    if (list?.Key is { Length: > 0 and <= 512 } key) window.Post(BridgeMessages.NoticeItemsMessage(list.RequestId, key, await host.NoticeItemsAsync(key)));
                    break;
                case BridgeMessages.TurnOnBadges:
                    var badges = Read<TurnOnBadgesMessage>(message);
                    await AnswerAsync(type, 0, asked, badges?.RequestId, host.TurnOnBadgesAsync());
                    break;
                case BridgeMessages.OpenIncidents:
                    // The incidents folder, so a person can hand the files over by hand today.
                    Directory.CreateDirectory(host.Telemetry.IncidentsFolder);
                    Shell.OpenFolder(host.Telemetry.IncidentsFolder);
                    break;
                // Several students on one computer: the picker, PINs, adding and removing students.
                case BridgeMessages.ShowPicker:
                case BridgeMessages.PickProfile:
                case BridgeMessages.EnterPin:
                case BridgeMessages.SetPin:
                case BridgeMessages.AddProfile:
                case BridgeMessages.ForgotPin:
                case BridgeMessages.CancelPicker:
                case BridgeMessages.RemoveProfile:
                case BridgeMessages.SetPinsRequired:
                case BridgeMessages.OwnPin:
                    await HandleProfilesAsync(type, message, asked);
                    break;
                default:
                    log.Info("ignored a window message of unknown type " + type);
                    return;
            }
        }
        catch (Exception error) when (error is not OutOfMemoryException)
        {
            log.Error("window message " + type + " failed", error);
            host.Telemetry.Recorder.Exception("window message " + type, error);
        }
    }

    private static T? Read<T>(JsonElement message) where T : class
    {
        try { return message.Deserialize<T>(BridgeMessages.Json); }
        catch (JsonException) { return null; }
    }

    private void PostView() => window.Post(BridgeMessages.ViewMessage(host.View));

    // Every action gets exactly one actionResult, with its requestId, even when it fails. How
    // long the window waited for it goes into the flight recorder.
    private async Task AnswerAsync(string type, int targets, long asked, string? requestId, Task<ActionResult> work)
    {
        ActionResult result;
        try { result = await work; }
        catch (Exception error) when (error is not OutOfMemoryException)
        {
            log.Error("a window action failed", error);
            host.Telemetry.Recorder.Exception("window action " + type, error);
            result = new ActionResult(false, "Armory couldn't do that. Try again in a moment.");
        }
        window.Post(BridgeMessages.ActionResultMessage(requestId, result.Ok, result.Message, result.Offer));
        var recorder = host.Telemetry.Recorder;
        recorder.WindowAction(type, targets, recorder.MillisecondsSince(asked), result.Ok);
    }

    // Send feedback's picture of the window: taken by the window (its page only), kept by the host
    // in memory, and answered with windowShot, refusals included. The page hid the dialog and the
    // things a picture must not show before it asked.
    private async Task CaptureWindowAsync(CaptureWindowMessage? request)
    {
        WindowShotView answer;
        if (request is not { Width: >= 1 and <= WindowShots.MaximumSide, Height: >= 1 and <= WindowShots.MaximumSide })
            answer = WindowShots.Refused(WindowShots.NotTaken);
        else
        {
            WindowCapture? capture;
            try { capture = await window.CaptureWindowAsync(request.Width!.Value, request.Height!.Value); }
            catch (Exception error) when (error is not OutOfMemoryException)
            {
                log.Error("send feedback: the picture of the window could not be taken", error);
                capture = null;
            }
            answer = host.Shots.Answer(capture);
            log.Info(answer.Ok ? $"send feedback: a picture of the window, {answer.Width}x{answer.Height}, {answer.Bytes} bytes{(answer.Scaled ? ", made smaller" : "")}"
                : "send feedback: no picture of the window: " + answer.Message);
        }
        window.Post(BridgeMessages.WindowShotMessage(request?.RequestId, answer));
    }

    private static Task<ActionResult> Refuse(ActionResult why) => Task.FromResult(why);

    // A vault-relative path from the page ("Robot 2027/Drivetrain/Plate.SLDPRT"): a file, or
    // a folder meaning every file under it.
    private static bool TryPath(string? text, out string path)
    {
        path = string.Empty;
        if (!VaultPath.TryCreate(text, out var valid, out _)) return false;
        path = valid.Value;
        return true;
    }

    private static bool TryPaths(IReadOnlyList<string>? texts, out IReadOnlyList<string> paths)
    {
        paths = [];
        if (texts is null || texts.Count == 0) return false;
        List<string> clean = [];
        foreach (var text in texts)
        {
            if (!TryPath(text, out var path)) return false;
            clean.Add(path);
        }
        paths = clean;
        return true;
    }

    // A folder inside a project ("Drivetrain/Gearbox"); "" is the project's top folder.
    private static bool TryFolder(string? text, bool allowTop, out string folder)
    {
        folder = string.Empty;
        if (text is null) return false;
        if (text.Length == 0) return allowTop;
        return TryPath(text, out folder);
    }

    private static bool TryName(string? text, out string name)
    {
        name = text?.Trim() ?? string.Empty;
        return VaultPath.TryValidateName(name, out _);
    }

    private void OpenVault()
    {
        var root = host.VaultFolder;
        Directory.CreateDirectory(root);
        Shell.OpenFolder(root);
    }

    private async Task OpenFileAsync(OpenFileMessage? request)
    {
        if (request is null || !Guid.TryParse(request.FileId, out var fileId)) return;
        var detail = await host.GetFileDetailAsync(fileId);
        if (detail is not null) window.Post(BridgeMessages.DetailMessage(detail));
    }

    // The file Armory kept aside, selected in File Explorer (or the nearest folder of it that is
    // still there), never anywhere outside the recovery folder.
    private void OpenRecovery(OpenRecoveryMessage? request)
    {
        if (host.RecoveryFolder is not { } recovery) return;
        Directory.CreateDirectory(recovery);
        var target = Path.GetFullPath(Path.Combine(recovery, (request?.Path ?? "").Replace('/', Path.DirectorySeparatorChar)));
        if (!target.StartsWith(Path.GetFullPath(recovery), StringComparison.OrdinalIgnoreCase)) target = recovery;
        if (File.Exists(target)) { Shell.SelectInExplorer(target); return; }
        for (var folder = target; folder is not null && folder.StartsWith(recovery, StringComparison.OrdinalIgnoreCase); folder = Path.GetDirectoryName(folder))
            if (Directory.Exists(folder)) { Shell.OpenFolder(folder); return; }
        Shell.OpenFolder(recovery);
    }

    private void ShowInFolder(ShowInFolderMessage? request)
    {
        var root = host.VaultFolder;
        if (request is null || !VaultLocator.TryResolve(root, request.Path, out var file)) return;
        if (File.Exists(file)) { Shell.SelectInExplorer(file!); return; }
        // Not on this computer yet: open the nearest folder that exists inside the vault.
        for (var folder = Path.GetDirectoryName(file); folder is not null; folder = Path.GetDirectoryName(folder))
        {
            var plain = Shell.Plain(folder);
            if (!plain.StartsWith(root, StringComparison.OrdinalIgnoreCase)) break;
            if (Directory.Exists(folder)) { Shell.OpenFolder(folder); return; }
        }
    }

    // The host's save raises the view that answers it (every way it returns), so the bridge posts
    // no second one: a theme pick drew all of Home once for each view (N7).
    private async Task SaveSettingsAsync(SaveSettingsMessage? request)
    {
        if (request is null) return;
        var current = host.Settings;
        var problem = await host.SaveSettingsAsync(request.VaultRoot ?? current.VaultRoot, request.StartAtSignIn ?? current.StartAtSignIn, request.Theme ?? current.Theme);
        if (problem is not null) window.ShowProblem(problem);
    }

    private async Task ChooseVaultRootAsync()
    {
        var current = host.Settings;
        var chosen = window.ChooseFolder(current.VaultRoot);
        if (chosen is not null && !string.Equals(chosen, current.VaultRoot, StringComparison.OrdinalIgnoreCase))
        {
            var problem = await host.SaveSettingsAsync(chosen, current.StartAtSignIn, current.Theme);
            if (problem is not null) window.ShowProblem(problem);
            return;
        }
        // Nothing chosen, or the same folder: the answer is the view as it is (the window drops it
        // when the page has it already).
        PostView();
    }
}
