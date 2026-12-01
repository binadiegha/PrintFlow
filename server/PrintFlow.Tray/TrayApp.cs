using System.Drawing.Drawing2D;

namespace PrintFlow.Tray;

/// <summary>The tray icon: a status dot on the PrintFlow logo, a menu, and the status window.</summary>
public sealed class TrayApp : ApplicationContext
{
    private readonly ServiceControl _svc = new();
    private readonly Icon _appIcon;
    private readonly NotifyIcon _tray;
    private readonly StatusForm _form;
    private readonly ToolStripMenuItem _statusItem = new() { Enabled = false };
    private readonly ToolStripMenuItem _start = new("Start");
    private readonly ToolStripMenuItem _stop = new("Stop");
    private readonly ToolStripMenuItem _restart = new("Restart");
    private readonly ToolStripMenuItem _templates = new("Open templates folder");
    private readonly System.Windows.Forms.Timer _timer = new() { Interval = 2000 };
    private readonly Dictionary<Color, Icon> _icons = [];
    private ServiceStatus? _last;
    private bool _busy, _refreshing;

    public TrayApp(bool showWindow)
    {
        using var stream = typeof(TrayApp).Assembly.GetManifestResourceStream("printflow.ico")!;
        _appIcon = new Icon(stream);
        _form = new StatusForm(_appIcon);
        _ = _form.Handle; // so other threads can BeginInvoke on it before it's first shown
        _form.StartClicked += () => Run(_svc.Start, "start");
        _form.StopClicked += () => Run(() => _svc.Stop(), "stop");
        _form.RestartClicked += () => Run(_svc.Restart, "restart");

        var menu = new ContextMenuStrip();
        menu.Items.Add(_statusItem);
        menu.Items.Add("Show status…", null, (_, _) => ShowWindow());
        menu.Items.Add(new ToolStripSeparator());
        menu.Items.AddRange([_start, _stop, _restart]);
        menu.Items.Add(new ToolStripSeparator());
        menu.Items.Add(_templates);
        menu.Items.Add(new ToolStripSeparator());
        menu.Items.Add("Exit", null, (_, _) => Exit());
        _start.Click += (_, _) => Run(_svc.Start, "start");
        _stop.Click += (_, _) => Run(() => _svc.Stop(), "stop");
        _restart.Click += (_, _) => Run(_svc.Restart, "restart");
        _templates.Click += (_, _) => { if (_last?.TemplatesFolder is { } f) ServiceControl.OpenFolder(f); };
        ((ToolStripMenuItem)menu.Items[1]).Font = new Font(menu.Font, FontStyle.Bold);

        _tray = new NotifyIcon { Icon = IconFor(StatusForm.Grey), Text = "PrintFlow", ContextMenuStrip = menu, Visible = true };
        _tray.DoubleClick += (_, _) => ShowWindow();
        _tray.BalloonTipClicked += (_, _) => ShowWindow();

        // A new sign-in always starts the service.
        _svc.ClearStoppedFlag();
        Run(_svc.Start, "start");
        _timer.Tick += async (_, _) => await RefreshAsync();
        _timer.Start();
        if (showWindow) ShowWindow();
    }

    public void ShowWindow()
    {
        _form.Show();
        if (_form.WindowState == FormWindowState.Minimized) _form.WindowState = FormWindowState.Normal;
        _form.Activate();
        _ = RefreshAsync();
    }

    /// <summary>Called from Program when another copy of the tray is launched.</summary>
    public void ShowFromOtherThread() => _form.BeginInvoke(ShowWindow);

    private void Run(Action action, string verb)
    {
        _busy = true;
        Render();
        Task.Run(action).ContinueWith(t =>
        {
            _form.BeginInvoke(async () =>
            {
                _busy = false;
                if (t.Exception?.InnerException is { } ex)
                    MessageBox.Show(_form.Visible ? _form : null, $"Couldn't {verb} PrintFlow: {ex.Message}", "PrintFlow", MessageBoxButtons.OK, MessageBoxIcon.Warning);
                await RefreshAsync();
            });
        });
    }

    private async Task RefreshAsync()
    {
        if (_refreshing) return;
        _refreshing = true;
        try
        {
            var status = await _svc.GetStatusAsync();
            // It was running and is now gone without anyone pressing Stop.
            if (_last?.State == ServiceState.Running && status.State == ServiceState.Stopped && !_busy)
                _tray.ShowBalloonTip(8000, "PrintFlow stopped", "PrintFlow stopped unexpectedly. Click here to see why and start it again.", ToolTipIcon.Warning);
            _last = status;
            Render();
        }
        finally { _refreshing = false; }
    }

    private void Render()
    {
        if (_last is not { } s) return;
        var (color, title, _) = StatusForm.Describe(s.State);
        _tray.Icon = IconFor(_busy ? StatusForm.Amber : color);
        var text = $"PrintFlow: {(_busy ? "working…" : title)}";
        _tray.Text = text.Length > 63 ? text[..63] : text;
        _statusItem.Text = $"● {(_busy ? "Working…" : title)}  {s.Url}";
        _statusItem.ForeColor = color;
        var running = s.State is ServiceState.Running or ServiceState.Starting or ServiceState.NotResponding;
        _start.Enabled = !_busy && !running && s.State != ServiceState.Missing;
        _stop.Enabled = !_busy && running;
        _restart.Enabled = !_busy && s.State != ServiceState.Missing;
        _templates.Enabled = s.TemplatesFolder is not null;
        if (_form.Visible) _form.ShowStatus(s, _busy);
    }

    /// <summary>The logo with a status dot in the corner (one icon per colour, made once).</summary>
    private Icon IconFor(Color color)
    {
        if (_icons.TryGetValue(color, out var cached)) return cached;
        var size = SystemInformation.SmallIconSize.Width * 2;
        using var bmp = new Bitmap(size, size);
        using (var g = Graphics.FromImage(bmp))
        {
            g.SmoothingMode = SmoothingMode.AntiAlias;
            g.InterpolationMode = InterpolationMode.HighQualityBicubic;
            using var logo = new Icon(_appIcon, size, size).ToBitmap();
            g.DrawImage(logo, 0, 0, size, size);
            var d = size * 0.5f;
            using var ring = new SolidBrush(Color.White);
            using var dot = new SolidBrush(color);
            g.FillEllipse(ring, size - d, size - d, d, d);
            g.FillEllipse(dot, size - d + size * 0.06f, size - d + size * 0.06f, d - size * 0.12f, d - size * 0.12f);
        }
        var icon = Icon.FromHandle(bmp.GetHicon());
        _icons[color] = icon;
        return icon;
    }

    private void Exit()
    {
        var answer = _last?.State is ServiceState.Running or ServiceState.Starting or ServiceState.NotResponding
            ? MessageBox.Show("Stop the PrintFlow service as well?\n\nYes: stop it (Excel can't print labels until it's started again).\nNo: leave it running and just close this icon.",
                "Exit PrintFlow", MessageBoxButtons.YesNoCancel, MessageBoxIcon.Question)
            : DialogResult.No;
        if (answer == DialogResult.Cancel) return;
        if (answer == DialogResult.Yes) _svc.Stop();
        _timer.Stop();
        _tray.Visible = false;
        ExitThread();
    }

    protected override void Dispose(bool disposing)
    {
        if (disposing)
        {
            _tray.Dispose();
            _timer.Dispose();
            _form.Dispose();
        }
        base.Dispose(disposing);
    }
}
