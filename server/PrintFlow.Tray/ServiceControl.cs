using System.Diagnostics;
using System.Security.Cryptography.X509Certificates;
using System.Text.Json;
using Microsoft.Win32;

namespace PrintFlow.Tray;

public enum ServiceState { Running, Starting, NotResponding, Stopped, StoppedByUser, Missing }

public sealed record ServiceStatus(
    ServiceState State,
    string Url,
    string? Version,
    DateTime? Since,
    int? ProcessId,
    bool AddinRegistered,
    string Certificate,
    bool CertificateOk,
    string? TemplatesFolder,
    string? LastProblem);

/// <summary>
/// Finds, starts and stops PrintFlow.Server.exe in this folder, and checks how it's doing.
/// Settings come from the appsettings.Production.json that Setup writes next to it.
/// </summary>
public sealed class ServiceControl
{
    public string Folder { get; } = AppContext.BaseDirectory;
    public string ServerExe => Path.Combine(Folder, "PrintFlow.Server.exe");
    public string Url { get; }
    public static string DataFolder => Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "PrintFlow");
    public static string ServiceLog => Path.Combine(DataFolder, "service.log");
    private static string StoppedFlag => Path.Combine(DataFolder, "stopped-by-user");

    private readonly string? _addinId;
    private readonly string? _certPath;
    private readonly string? _certPassword;
    private readonly HttpClient _http;
    private DateTime? _startedAt;

    public ServiceControl()
    {
        Url = "https://localhost:5281";
        try
        {
            var path = Path.Combine(Folder, "appsettings.Production.json");
            if (File.Exists(path))
            {
                using var doc = JsonDocument.Parse(File.ReadAllText(path));
                var https = doc.RootElement.GetProperty("Kestrel").GetProperty("Endpoints").GetProperty("Https");
                Url = https.GetProperty("Url").GetString() ?? Url;
                var cert = https.GetProperty("Certificate");
                _certPath = cert.GetProperty("Path").GetString();
                _certPassword = cert.GetProperty("Password").GetString();
                if (doc.RootElement.TryGetProperty("PrintFlow", out var pf) && pf.TryGetProperty("AddinId", out var id))
                    _addinId = id.GetString();
            }
        }
        catch (Exception ex) when (ex is JsonException or KeyNotFoundException or IOException or InvalidOperationException)
        {
            // Defaults above; the status window shows what's missing.
        }
        _http = new HttpClient(new HttpClientHandler
        {
            // Only ever talks to its own localhost service.
            ServerCertificateCustomValidationCallback = (req, _, _, _) => req.RequestUri?.IsLoopback == true,
        }) { Timeout = TimeSpan.FromSeconds(3) };
    }

    public Process? FindProcess()
    {
        foreach (var p in Process.GetProcessesByName("PrintFlow.Server"))
        {
            try
            {
                if (string.Equals(p.MainModule?.FileName, ServerExe, StringComparison.OrdinalIgnoreCase)) return p;
            }
            catch (System.ComponentModel.Win32Exception)
            {
                // Another user's copy: not ours to manage.
            }
            p.Dispose();
        }
        return null;
    }

    public void Start()
    {
        if (!File.Exists(ServerExe)) throw new FileNotFoundException("PrintFlow.Server.exe is missing. Reinstall PrintFlow.", ServerExe);
        if (File.Exists(StoppedFlag)) File.Delete(StoppedFlag);
        if (FindProcess() is { } running) { running.Dispose(); return; }
        Process.Start(new ProcessStartInfo(ServerExe) { WorkingDirectory = Folder, UseShellExecute = false })?.Dispose();
        _startedAt = DateTime.Now;
    }

    public void Stop(bool byUser = true)
    {
        if (byUser)
        {
            Directory.CreateDirectory(DataFolder);
            File.WriteAllText(StoppedFlag, DateTime.Now.ToString("s"));
        }
        using var p = FindProcess();
        if (p is null) return;
        p.Kill(entireProcessTree: true);
        p.WaitForExit(5000);
    }

    public void Restart()
    {
        Stop(byUser: false);
        Start();
    }

    /// <summary>At sign-in the tray starts the service, whatever happened last session.</summary>
    public void ClearStoppedFlag()
    {
        if (File.Exists(StoppedFlag)) File.Delete(StoppedFlag);
    }

    public async Task<ServiceStatus> GetStatusAsync()
    {
        if (!File.Exists(ServerExe))
            return new ServiceStatus(ServiceState.Missing, Url, null, null, null, false, "-", false, null, "PrintFlow.Server.exe is missing. Reinstall PrintFlow.");

        using var proc = FindProcess();
        DateTime? since = null;
        int? pid = null;
        string? version = null, templates = null;
        ServiceState state;
        if (proc is null)
        {
            state = File.Exists(StoppedFlag) ? ServiceState.StoppedByUser : ServiceState.Stopped;
        }
        else
        {
            pid = proc.Id;
            try { since = proc.StartTime; } catch (InvalidOperationException) { }
            try
            {
                using var health = JsonDocument.Parse(await _http.GetStringAsync($"{Url}/api/health"));
                version = health.RootElement.TryGetProperty("version", out var v) ? v.GetString() : null;
                using var settings = JsonDocument.Parse(await _http.GetStringAsync($"{Url}/api/settings"));
                templates = settings.RootElement.TryGetProperty("templatesFolder", out var t) ? t.GetString() : null;
                state = ServiceState.Running;
            }
            catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException or JsonException)
            {
                // Give a fresh start a moment before calling it unresponsive.
                var started = since ?? _startedAt;
                state = started is { } s && DateTime.Now - s < TimeSpan.FromSeconds(20) ? ServiceState.Starting : ServiceState.NotResponding;
            }
        }

        var (certText, certOk) = CertificateStatus();
        return new ServiceStatus(state, Url, version, since, pid, AddinRegistered(), certText, certOk, templates, LastProblem(since));
    }

    private bool AddinRegistered()
    {
        if (string.IsNullOrEmpty(_addinId)) return false;
        using var key = Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Office\16.0\WEF\Developer");
        return key?.GetValue(_addinId) is string manifest && File.Exists(manifest);
    }

    private (string Text, bool Ok) CertificateStatus()
    {
        if (_certPath is null || !File.Exists(_certPath)) return ("Missing. Reinstall PrintFlow.", false);
        try
        {
            using var cert = new X509Certificate2(_certPath, _certPassword, X509KeyStorageFlags.EphemeralKeySet);
            using var root = new X509Store(StoreName.Root, StoreLocation.LocalMachine);
            root.Open(OpenFlags.ReadOnly);
            var trusted = root.Certificates.Find(X509FindType.FindByThumbprint, cert.Thumbprint, false).Count > 0;
            if (cert.NotAfter < DateTime.Now) return ($"Expired on {cert.NotAfter:d MMM yyyy}. Reinstall PrintFlow.", false);
            return trusted
                ? ($"Trusted, valid until {cert.NotAfter:d MMM yyyy}", true)
                : ("Not trusted on this PC, so Excel can't load PrintFlow. Reinstall PrintFlow.", false);
        }
        catch (Exception ex) when (ex is System.Security.Cryptography.CryptographicException or IOException)
        {
            return ($"Can't be read: {ex.Message}", false);
        }
    }

    /// <summary>The newest note in service.log, if it's from this run or the last few minutes.</summary>
    private static string? LastProblem(DateTime? since)
    {
        try
        {
            if (!File.Exists(ServiceLog)) return null;
            var line = File.ReadLines(ServiceLog).LastOrDefault(l => l.Length > 20 && char.IsDigit(l[0]));
            if (line is null || !DateTime.TryParse(line[..19], out var at)) return null;
            if (since is { } s ? at < s : DateTime.Now - at > TimeSpan.FromMinutes(10)) return null;
            var message = line[20..];
            var firstLine = message.Split(" ---> ")[0];
            return $"{at:HH:mm}  {(firstLine.Length > 220 ? firstLine[..220] + "…" : firstLine)}";
        }
        catch (IOException) { return null; }
    }

    public static void OpenFolder(string path) =>
        Process.Start(new ProcessStartInfo("explorer.exe", $"\"{path}\"") { UseShellExecute = true })?.Dispose();

    public static void OpenFile(string path) =>
        Process.Start(new ProcessStartInfo(path) { UseShellExecute = true })?.Dispose();
}
