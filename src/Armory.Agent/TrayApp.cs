using Armory.Agent.Engine.View;
using Microsoft.Win32;

namespace Armory.Agent;

// The notification-area icon and its menu. The window is created the first time it opens;
// "--background" starts with the icon only. Quit stops the engine and exits cleanly. The icon
// follows the sync state (view.Sync.State) with a badge whose shape, not only its color, says
// syncing, paused, offline or attention (tools/agent-icon/make_icon.py draws them). File
// Explorer's requests and Windows notifications are in TrayApp.Shell.cs.
internal sealed partial class TrayApp : ApplicationContext
{
    // NotifyIcon.Text refuses longer text on some Windows Forms versions.
    private const int TooltipLimit = 63;
    private readonly AgentHost host;
    private readonly AgentPaths paths;
    private readonly AgentLog log;
    private readonly Icon appIcon;
    private readonly Dictionary<string, Icon> trayIcons = new(StringComparer.Ordinal);
    private readonly NotifyIcon notify;
    private readonly ContextMenuStrip menu;
    private readonly ToolStripMenuItem pauseItem;
    private readonly ToolStripMenuItem accountItem;
    private readonly ToolStripMenuItem vaultItem;
    // A shared computer (docs/agent/PROFILES.md): "Using Armory: Jordan Reyes", never a button.
    private readonly ToolStripMenuItem usingItem;
    // 0.4.0: "Armory 0.4.1 is ready. It starts by itself the next time nobody is using Armory." (Updates.cs), never a button.
    private readonly ToolStripMenuItem updateItem;
    private readonly Updater updater;
    private readonly Control marshal;
    private readonly RegisteredWaitHandle showWait;
    private readonly RegisteredWaitHandle quitWait;
    private MainWindow? window;
    private bool quitting;
    private bool signedIn;

    internal TrayApp(AgentHost host, AgentPaths paths, AgentLog log, SingleInstance instance, bool background)
    {
        this.host = host;
        this.paths = paths;
        this.log = log;
        marshal = new Control();
        marshal.CreateControl();
        _ = marshal.Handle;
        appIcon = LoadIcon("armory.ico", new Size(32, 32));
        foreach (var state in new[] { SyncStates.Synced, SyncStates.Syncing, SyncStates.Paused, SyncStates.Offline, SyncStates.Attention })
            trayIcons[state] = LoadIcon("tray-" + state + ".ico", SystemInformation.SmallIconSize);

        // Every item says what it does on hover (N1); the words are in HostTips.
        menu = new ContextMenuStrip { ShowItemToolTips = true };
        usingItem = new ToolStripMenuItem("") { Enabled = false, Visible = false };
        updateItem = new ToolStripMenuItem("") { Enabled = false, Visible = false };
        var openItem = new ToolStripMenuItem(HostTips.OpenArmory, null, (_, _) => OpenWindow()) { Font = new Font(menu.Font, FontStyle.Bold) };
        vaultItem = new ToolStripMenuItem(HostTips.OpenFolder, null, (_, _) => OpenVault());
        pauseItem = new ToolStripMenuItem(HostTips.Pause, null, (_, _) => TogglePause());
        accountItem = new ToolStripMenuItem(HostTips.Connect, null, (_, _) => ConnectOrSignOut());
        var quitItem = new ToolStripMenuItem(HostTips.Quit, null, (_, _) => Quit());
        foreach (var item in new[] { openItem, vaultItem, pauseItem, accountItem, quitItem }) item.ToolTipText = HostTips.Tray(item.Text ?? "", host.VaultFolder);
        menu.Items.AddRange([updateItem, usingItem, openItem, vaultItem, pauseItem, accountItem, quitItem]);
        menu.Opening += (_, _) => UpdateMenu(host.View);

        notify = new NotifyIcon
        {
            Icon = trayIcons[SyncStates.Synced],
            Text = "IDEA Armory",
            ContextMenuStrip = menu,
            Visible = true,
        };
        notify.DoubleClick += (_, _) => OpenWindow();
        notify.BalloonTipClicked += (_, _) => OpenWindow();

        host.ViewChanged += OnViewChanged;
        SystemEvents.UserPreferenceChanged += OnUserPreferenceChanged;
        SystemEvents.SessionEnding += OnSessionEnding;
        SystemEvents.SessionSwitch += OnSessionSwitch;
        SystemEvents.SessionEnded += OnSessionEnded;
        SystemEvents.PowerModeChanged += OnPowerModeChanged;
        System.Net.NetworkInformation.NetworkChange.NetworkAvailabilityChanged += OnNetworkAvailabilityChanged;
        // 0.5.3: the engine looks for changes less often while nobody can see the window.
        attentionTimer = new System.Windows.Forms.Timer { Interval = 2000 };
        attentionTimer.Tick += (_, _) => TellAttention();
        attentionTimer.Start();
        // 0.5.8: a second launch's Show is answered once the window is up (Acknowledge), and the
        // second launch is told the tray listens (MarkReady); one that gets no answer says so.
        showWait = ThreadPool.RegisterWaitForSingleObject(instance.ShowSignal, (_, _) => Post(() =>
        {
            OpenWindow();
            if (WindowShowing) instance.Acknowledge();
        }), null, Timeout.Infinite, executeOnlyOnce: false);
        quitWait = ThreadPool.RegisterWaitForSingleObject(instance.QuitSignal, (_, _) => Post(Quit), null, Timeout.Infinite, executeOnlyOnce: false);
        instance.MarkReady();

        _ = StartAsync(background);
        updater = new Updater(log, paths, words => Post(() =>
        {
            updateItem.Text = words;
            updateItem.ToolTipText = words;
            updateItem.Visible = true;
        }));
        updater.Start();
        restartTimer = new System.Windows.Forms.Timer { Interval = (int)Updates.RestartCheckEvery.TotalMilliseconds };
        restartTimer.Tick += (_, _) => RestartIfIdle();
        restartTimer.Start();
    }

    // 0.6.2: a downloaded update restarts Armory by itself once nobody is using it (Updates.RestartNow).
    private readonly System.Windows.Forms.Timer restartTimer;

    private void RestartIfIdle()
    {
        if (quitting || updater.Waiting is not { } version) return;
        bool solidWorks;
        try { solidWorks = System.Diagnostics.Process.GetProcessesByName("SLDWORKS").Length > 0; }
        catch (InvalidOperationException) { solidWorks = true; }
        var view = host.View;
        var state = new Updates.RestartState(TimeSpan.FromMilliseconds(Environment.TickCount64 - updater.WaitingSince), WindowShowing && !locked, solidWorks,
            host.Blobs.ActiveTransfers > 0 || view.Sync.State == SyncStates.Syncing, view.Sync.PendingCount, host.IsPaused, quitting);
        if (!Updates.RestartNow(state)) return;
        log.Info("updates: nobody is using Armory, so it closes for a moment to start Armory " + version);
        Quit(restartForUpdate: true);
    }

    private async Task StartAsync(bool background)
    {
        if (!background) OpenWindow();
        try { await host.StartAsync(); }
        catch (Exception error) when (error is not OutOfMemoryException) { log.Error("start failed", error); }
        UpdateMenu(host.View);
    }

    private static Icon LoadIcon(string name, Size size)
    {
        using var stream = typeof(TrayApp).Assembly.GetManifestResourceStream(name)
            ?? throw new InvalidOperationException("The Armory icon " + name + " is missing from the app.");
        return new Icon(stream, size);
    }

    private void Post(Action action)
    {
        if (marshal.IsDisposed) return;
        try { marshal.BeginInvoke(action); }
        catch (InvalidOperationException) { }
    }

    // The quiet check-out question outside the window (decisions D13 and C5) is a Windows
    // notification now, asked from TrayApp.Shell.cs.
    private void OnViewChanged(AgentView view) => Post(() => UpdateMenu(view));

    private void OnUserPreferenceChanged(object? sender, UserPreferenceChangedEventArgs e)
    {
        if (e.Category is UserPreferenceCategory.General or UserPreferenceCategory.Color or UserPreferenceCategory.VisualStyle)
            host.RefreshSystemTheme();
    }

    // Sign-out or shutdown: stop the engine the same way Quit does, while Windows waits. The line
    // that says so is written here, at once, from Windows' own thread (0.4.2): Quit runs on the
    // window's thread, and a sign out that ended Armory before that thread got to it left a run
    // with no word of why, reported as a crash.
    private void OnSessionEnding(object? sender, SessionEndingEventArgs e)
    {
        host.SessionEnding(e.Reason.ToString());
        Post(Quit);
    }

    // Windows locked: on a shared computer the window is on the picker when it is unlocked.
    private void OnSessionSwitch(object? sender, SessionSwitchEventArgs e)
    {
        if (e.Reason is SessionSwitchReason.SessionLock or SessionSwitchReason.ConsoleDisconnect or SessionSwitchReason.RemoteDisconnect) locked = true;
        if (e.Reason is SessionSwitchReason.SessionUnlock or SessionSwitchReason.ConsoleConnect or SessionSwitchReason.RemoteConnect) locked = false;
        if (e.Reason == SessionSwitchReason.SessionLock) host.ShowPicker(Armory.Core.PickerTrigger.WindowsLocked);
        Post(TellAttention);
    }

    // Windows is locked (or this session is not on the screen).
    private volatile bool locked;
    private readonly System.Windows.Forms.Timer attentionTimer;

    // The window is up, not minimized, and Windows is unlocked: the engine looks every 30 seconds;
    // otherwise every 120 (AgentHost.SetAttention). Looked at every 2 seconds on the UI thread.
    private void TellAttention()
    {
        if (quitting) return;
        host.SetAttention(WindowShowing && !locked);
    }

    // Windows ends this process as soon as this returns (0.3.3: a quit still under way was cut off
    // and reported as a crash), so the stop is waited for here, for a few seconds at most.
    private static readonly TimeSpan SessionEndWait = TimeSpan.FromSeconds(4);
    private void OnSessionEnded(object? sender, SessionEndedEventArgs e) => host.EndSession(e.Reason.ToString(), SessionEndWait);

    // Sleep and wake: a pass the computer slept through is not a slow pass.
    private void OnPowerModeChanged(object? sender, PowerModeChangedEventArgs e)
    {
        if (e.Mode is PowerModes.Suspend or PowerModes.Resume) host.PowerChanged(e.Mode == PowerModes.Resume);
        if (e.Mode == PowerModes.Resume) updater?.Resumed();
    }

    // 0.6.1: the network went away or came back (a pool thread). An outage is only an outage
    // while this computer is on a network (docs/agent/TELEMETRY.md, serverOutage).
    private void OnNetworkAvailabilityChanged(object? sender, System.Net.NetworkInformation.NetworkAvailabilityEventArgs e)
    {
        host.NetworkChanged(e.IsAvailable);
        if (e.IsAvailable) updater?.Resumed();
    }

    private void UpdateMenu(AgentView view)
    {
        if (quitting) return;
        signedIn = view.Connection is Connections.SignedIn or Connections.VaultOwnedByOther;
        var paused = host.IsPaused;
        pauseItem.Text = paused ? HostTips.Resume : HostTips.Pause;
        // A shared computer: Switch student instead of Sign out (decision F7).
        var inUse = view.Profiles?.Profiles.FirstOrDefault(p => p.Current);
        usingItem.Visible = view.Profiles is not null;
        usingItem.Text = inUse is null ? "Nobody is using Armory yet" : "Using Armory: " + inUse.Name;
        accountItem.Text = view.Profiles is not null ? HostTips.SwitchStudent : signedIn ? HostTips.SignOut : HostTips.Connect;
        foreach (var item in new[] { vaultItem, pauseItem, accountItem }) item.ToolTipText = HostTips.Tray(item.Text ?? "", host.VaultFolder);
        var line = string.IsNullOrWhiteSpace(view.Sync.Line) ? "IDEA Armory" : view.Sync.Line.Trim();
        if (inUse is not null) line = inUse.Name.Split(' ')[0] + ": " + line;
        notify.Text = HostTips.TrayTooltip(line, host.Installed?.ShortWords, TooltipLimit);
        var state = paused ? SyncStates.Paused : view.Sync.State;
        var icon = trayIcons.TryGetValue(state ?? string.Empty, out var found) ? found : trayIcons[SyncStates.Synced];
        if (!ReferenceEquals(notify.Icon, icon)) notify.Icon = icon;
    }

    // The window is up and not minimized (its own cards and foot line speak; no notification does).
    internal bool WindowShowing => window is { IsDisposed: false, Visible: true } && window.WindowState != FormWindowState.Minimized;

    internal void OpenWindow()
    {
        if (quitting) return;
        if (window is null || window.IsDisposed) window = new MainWindow(host, paths, log, appIcon);
        window.Open();
        // Settings tells the truth about the badges whenever it can be seen.
        _ = Task.Run(host.CheckBadgeHealth);
    }

    private void OpenVault()
    {
        try
        {
            var root = host.VaultFolder;
            Directory.CreateDirectory(root);
            Shell.OpenFolder(root);
        }
        catch (Exception error) when (error is IOException or UnauthorizedAccessException or System.ComponentModel.Win32Exception)
        {
            log.Error("could not open the vault folder", error);
        }
    }

    private void TogglePause()
    {
        if (host.IsPaused) host.Resume();
        else host.Pause();
        UpdateMenu(host.View);
    }

    private void ConnectOrSignOut()
    {
        if (host.SharedComputer)
        {
            host.ShowPicker(Armory.Core.PickerTrigger.SwitchStudent);
            OpenWindow();
            return;
        }
        if (!signedIn)
        {
            OpenWindow();
            _ = host.ConnectAsync();
            return;
        }
        var answer = MessageBox.Show("Sign out of Armory on this computer? Your files stay in the Armory folder.", "IDEA Armory",
            MessageBoxButtons.YesNo, MessageBoxIcon.Question, MessageBoxDefaultButton.Button2);
        if (answer == DialogResult.Yes) host.SignOut();
    }

    internal void Quit() => Quit(restartForUpdate: false);

    internal async void Quit(bool restartForUpdate)
    {
        if (quitting) return;
        quitting = true;
        log.Info("quitting");
        host.ViewChanged -= OnViewChanged;
        CloseShell();
        notify.Visible = false;
        window?.CloseForQuit();
        try { await host.DisposeAsync(); }
        catch (Exception error) when (error is not OutOfMemoryException) { log.Error("stop failed", error); }
        // A downloaded update goes on as this process ends (0.4.0).
        updater.ApplyOnQuit(restartForUpdate);
        ExitThread();
    }

    protected override void Dispose(bool disposing)
    {
        if (disposing)
        {
            SystemEvents.UserPreferenceChanged -= OnUserPreferenceChanged;
            SystemEvents.SessionEnding -= OnSessionEnding;
            SystemEvents.SessionSwitch -= OnSessionSwitch;
            SystemEvents.SessionEnded -= OnSessionEnded;
            SystemEvents.PowerModeChanged -= OnPowerModeChanged;
            System.Net.NetworkInformation.NetworkChange.NetworkAvailabilityChanged -= OnNetworkAvailabilityChanged;
            attentionTimer.Dispose();
            restartTimer.Dispose();
            showWait.Unregister(null);
            quitWait.Unregister(null);
            host.ViewChanged -= OnViewChanged;
            CloseShell();
            notify.Dispose();
            updater.Dispose();
            menu.Dispose();
            window?.Dispose();
            marshal.Dispose();
            appIcon.Dispose();
            foreach (var icon in trayIcons.Values) icon.Dispose();
        }
        base.Dispose(disposing);
    }
}
