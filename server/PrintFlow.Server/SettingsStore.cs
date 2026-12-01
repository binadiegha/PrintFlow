using System.Text.Json;

namespace PrintFlow.Server;

/// <summary>Settings persisted to %APPDATA%\PrintFlow\settings.json.</summary>
public sealed class SettingsStore
{
    private readonly string _path;
    private readonly object _gate = new();
    private AppSettings _current;

    public SettingsStore(IConfiguration config)
    {
        var dir = config["PrintFlow:DataFolder"] ??
                  Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "PrintFlow");
        Directory.CreateDirectory(dir);
        _path = Path.Combine(dir, "settings.json");
        _current = Load();
    }

    public AppSettings Current
    {
        get { lock (_gate) return _current; }
    }

    public AppSettings Save(AppSettings settings)
    {
        if (string.IsNullOrWhiteSpace(settings.TemplatesFolder))
            throw new ArgumentException("Templates folder is required.");
        settings.TemplatesFolder = Environment.ExpandEnvironmentVariables(settings.TemplatesFolder.Trim());
        Directory.CreateDirectory(settings.TemplatesFolder);
        if (string.IsNullOrWhiteSpace(settings.PrintedLabelsFolder))
            settings.PrintedLabelsFolder = new AppSettings().PrintedLabelsFolder;
        settings.PrintedLabelsFolder = Environment.ExpandEnvironmentVariables(settings.PrintedLabelsFolder.Trim());
        Directory.CreateDirectory(settings.PrintedLabelsFolder);
        settings.DateFormat = DateStyles.Normalize(settings.DateFormat);

        lock (_gate)
        {
            File.WriteAllText(_path, JsonSerializer.Serialize(settings, Json.Options));
            _current = settings;
            return _current;
        }
    }

    private AppSettings Load()
    {
        try
        {
            if (File.Exists(_path))
                return JsonSerializer.Deserialize<AppSettings>(File.ReadAllText(_path), Json.Options) ?? new AppSettings();
        }
        catch (JsonException)
        {
            // A corrupt settings file falls back to defaults rather than blocking startup.
        }
        return new AppSettings();
    }
}
