namespace PrintFlow.Tray;

/// <summary>Status of the PrintFlow service, with Start / Stop / Restart.</summary>
public sealed class StatusForm : Form
{
    public static readonly Color Green = Color.FromArgb(0, 163, 106);
    public static readonly Color Amber = Color.FromArgb(217, 119, 6);
    public static readonly Color Red = Color.FromArgb(198, 40, 40);
    public static readonly Color Grey = Color.FromArgb(107, 114, 128);

    private readonly Label _dot = new() { AutoSize = true, Font = new Font("Segoe UI", 16f), Margin = new Padding(0, 0, 4, 0) };
    private readonly Label _state = new() { AutoSize = true, Font = new Font("Segoe UI Semibold", 13f), Margin = new Padding(0, 4, 0, 0) };
    private readonly Label _summary = new() { AutoSize = true, ForeColor = Grey, MaximumSize = new Size(440, 0), Margin = new Padding(2, 0, 0, 10) };
    private readonly Label _version = new() { AutoSize = true, ForeColor = Grey, Anchor = AnchorStyles.Right };
    private readonly Label _address = Value();
    private readonly Label _since = Value();
    private readonly Label _addin = Value();
    private readonly Label _cert = Value();
    private readonly LinkLabel _templates = new() { AutoSize = true, MaximumSize = new Size(330, 0), Margin = new Padding(0, 3, 0, 3) };
    private readonly Label _problem = Value();
    private readonly Label _problemLabel = Key("Last problem");
    private readonly Button _start = new() { Text = "Start", AutoSize = true, MinimumSize = new Size(84, 30) };
    private readonly Button _stop = new() { Text = "Stop", AutoSize = true, MinimumSize = new Size(84, 30) };
    private readonly Button _restart = new() { Text = "Restart", AutoSize = true, MinimumSize = new Size(84, 30) };
    private readonly Button _log = new() { Text = "Open log", AutoSize = true, MinimumSize = new Size(84, 30) };

    public event Action? StartClicked;
    public event Action? StopClicked;
    public event Action? RestartClicked;

    public StatusForm(Icon icon)
    {
        Text = "PrintFlow";
        Icon = icon;
        Font = new Font("Segoe UI", 9.5f);
        BackColor = Color.White;
        FormBorderStyle = FormBorderStyle.FixedSingle;
        MaximizeBox = false;
        StartPosition = FormStartPosition.CenterScreen;
        AutoScaleMode = AutoScaleMode.Dpi;
        AutoSize = true;
        AutoSizeMode = AutoSizeMode.GrowAndShrink;
        Padding = new Padding(20, 16, 20, 16);

        var root = new TableLayoutPanel { ColumnCount = 1, AutoSize = true, Dock = DockStyle.Fill };

        // Header: logo, name, version.
        var header = new TableLayoutPanel { ColumnCount = 3, AutoSize = true, Dock = DockStyle.Fill, Margin = new Padding(0, 0, 0, 12) };
        header.ColumnStyles.Add(new ColumnStyle(SizeType.AutoSize));
        header.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100));
        header.ColumnStyles.Add(new ColumnStyle(SizeType.AutoSize));
        header.Controls.Add(new PictureBox { Image = new Icon(icon, 32, 32).ToBitmap(), Size = new Size(32, 32), SizeMode = PictureBoxSizeMode.Zoom, Margin = new Padding(0, 0, 10, 0) });
        header.Controls.Add(new Label { Text = "PrintFlow", AutoSize = true, Font = new Font("Segoe UI Semibold", 14f), Anchor = AnchorStyles.Left });
        header.Controls.Add(_version);
        root.Controls.Add(header);

        var state = new FlowLayoutPanel { AutoSize = true, WrapContents = false, Margin = new Padding(0) };
        state.Controls.Add(_dot);
        state.Controls.Add(_state);
        root.Controls.Add(state);
        root.Controls.Add(_summary);

        var details = new TableLayoutPanel { ColumnCount = 2, AutoSize = true, Margin = new Padding(0, 0, 0, 14) };
        details.ColumnStyles.Add(new ColumnStyle(SizeType.Absolute, 130));
        details.ColumnStyles.Add(new ColumnStyle(SizeType.AutoSize));
        void Row(Control key, Control value) { details.Controls.Add(key); details.Controls.Add(value); }
        Row(Key("Address"), _address);
        Row(Key("Running since"), _since);
        Row(Key("Excel add-in"), _addin);
        Row(Key("Certificate"), _cert);
        Row(Key("Templates"), _templates);
        Row(_problemLabel, _problem);
        root.Controls.Add(details);

        var buttons = new FlowLayoutPanel { AutoSize = true, WrapContents = false, Margin = new Padding(0) };
        buttons.Controls.AddRange([_start, _stop, _restart, new Label { Width = 40 }, _log]);
        root.Controls.Add(buttons);
        Controls.Add(root);

        _start.Click += (_, _) => StartClicked?.Invoke();
        _stop.Click += (_, _) => StopClicked?.Invoke();
        _restart.Click += (_, _) => RestartClicked?.Invoke();
        _log.Click += (_, _) =>
        {
            if (File.Exists(ServiceControl.ServiceLog)) ServiceControl.OpenFile(ServiceControl.ServiceLog);
            else MessageBox.Show(this, "Nothing has been logged: PrintFlow hasn't reported any problems.", "PrintFlow");
        };
        _templates.LinkClicked += (_, _) => { if (_templates.Tag is string path) ServiceControl.OpenFolder(path); };
    }

    private static Label Key(string text) => new() { Text = text, AutoSize = true, ForeColor = Grey, Margin = new Padding(0, 3, 8, 3) };
    private static Label Value() => new() { AutoSize = true, MaximumSize = new Size(330, 0), Margin = new Padding(0, 3, 0, 3) };

    /// <summary>Colour and words for a state, shared with the tray icon.</summary>
    public static (Color Color, string Title, string Summary) Describe(ServiceState s) => s switch
    {
        ServiceState.Running => (Green, "Running", "Excel can use PrintFlow."),
        ServiceState.Starting => (Amber, "Starting…", "PrintFlow is starting up."),
        ServiceState.NotResponding => (Red, "Not responding", "PrintFlow is running but not answering. Try Restart."),
        ServiceState.StoppedByUser => (Grey, "Stopped", "You stopped PrintFlow. Excel can't print labels until you start it."),
        ServiceState.Stopped => (Red, "Stopped", "PrintFlow isn't running. Excel can't print labels until you start it."),
        _ => (Red, "Not installed correctly", "Reinstall PrintFlow."),
    };

    public void ShowStatus(ServiceStatus s, bool busy)
    {
        var (color, title, summary) = Describe(s.State);
        _dot.Text = "●";
        _dot.ForeColor = color;
        _state.Text = busy ? "Working…" : title;
        _summary.Text = summary;
        _version.Text = s.Version is null ? "" : $"v{s.Version}";
        _address.Text = s.Url;
        _since.Text = s.Since is { } since ? $"{since:d MMM HH:mm} ({Ago(since)})" : "-";
        _addin.Text = s.AddinRegistered ? "Registered. Restart Excel if you can't see it." : "Not registered yet: it registers when PrintFlow starts.";
        _cert.Text = s.Certificate;
        _cert.ForeColor = s.CertificateOk ? ForeColor : Red;
        _templates.Text = s.TemplatesFolder ?? "-";
        _templates.Tag = s.TemplatesFolder;
        _templates.Enabled = s.TemplatesFolder is not null;
        _problem.Text = s.LastProblem ?? "";
        _problem.ForeColor = Red;
        _problem.Visible = _problemLabel.Visible = s.LastProblem is not null;

        var running = s.State is ServiceState.Running or ServiceState.Starting or ServiceState.NotResponding;
        _start.Enabled = !busy && !running && s.State != ServiceState.Missing;
        _stop.Enabled = !busy && running;
        _restart.Enabled = !busy && s.State != ServiceState.Missing;
    }

    private static string Ago(DateTime since)
    {
        var d = DateTime.Now - since;
        return d.TotalMinutes < 1 ? "just now"
            : d.TotalHours < 1 ? $"{(int)d.TotalMinutes} min"
            : d.TotalDays < 1 ? $"{(int)d.TotalHours} h {d.Minutes} min"
            : $"{(int)d.TotalDays} d {d.Hours} h";
    }

    // Closing the window just hides it; the tray keeps running.
    protected override void OnFormClosing(FormClosingEventArgs e)
    {
        if (e.CloseReason == CloseReason.UserClosing)
        {
            e.Cancel = true;
            Hide();
        }
        base.OnFormClosing(e);
    }
}
