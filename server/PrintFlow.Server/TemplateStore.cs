using System.Text.Json;
using System.Text.Json.Nodes;

namespace PrintFlow.Server;

/// <summary>
/// Stores templates as files in the templates folder:
///   {Name}.pflabel.json   the PrintFlow template (source of truth for the editor)
///   {Name}.nlbl           ZebraDesigner label (when "Save .nlbl template" is on)
///   {Name}.zpl            ZPL export of the current design
///   Logs/{Name}.log       activity log (when "Save log files" is on)
/// Deleted templates are moved to .deleted/ rather than destroyed.
/// </summary>
public sealed class TemplateStore(SettingsStore settings, ILogger<TemplateStore> log)
{
    public const string Extension = ".pflabel.json";
    private readonly SemaphoreSlim _gate = new(1, 1);

    private string Folder
    {
        get
        {
            var dir = settings.Current.TemplatesFolder;
            Directory.CreateDirectory(dir);
            return dir;
        }
    }

    public async Task<List<TemplateSummary>> ListAsync()
    {
        var list = new List<TemplateSummary>();
        foreach (var (path, node) in await ReadAllAsync())
        {
            var t = node.Deserialize<TemplateDto>(Json.Options)!;
            list.Add(new TemplateSummary(t.Id, t.Name, t.WidthMm, t.HeightMm,
                node["updatedAt"]?.GetValue<string>() ?? "", File.Exists(SiblingPath(path, ".nlbl"))));
        }
        return list.OrderBy(t => t.Name, StringComparer.OrdinalIgnoreCase).ToList();
    }

    public async Task<JsonObject?> GetAsync(string id) => (await FindAsync(id))?.Node;

    public async Task<(JsonObject Template, string? Notice)> CreateAsync(JsonObject template)
    {
        var dto = Validate(template);
        await _gate.WaitAsync();
        try
        {
            if (await FindAsync(dto.Id) is not null) throw new InvalidOperationException("A template with this id already exists.");
            var path = UniquePath(dto.Name);
            await WriteAsync(path, template);
            Log(dto, path, "Created template");
            return (template, null);
        }
        finally { _gate.Release(); }
    }

    public async Task<(JsonObject Template, string? Notice)> SaveAsync(string id, JsonObject template)
    {
        var dto = Validate(template);
        if (dto.Id != id) throw new ArgumentException("Template id mismatch.");
        await _gate.WaitAsync();
        try
        {
            var existing = await FindAsync(id) ?? throw new KeyNotFoundException($"Template {id} not found.");
            var path = existing.Path;

            // Renamed: move the template and its companion files together.
            var wanted = PathFor(dto.Name);
            if (!string.Equals(Path.GetFileName(path), Path.GetFileName(wanted), StringComparison.OrdinalIgnoreCase))
            {
                var target = UniquePath(dto.Name);
                foreach (var ext in new[] { ".nlbl", ".zpl" })
                {
                    var from = SiblingPath(path, ext);
                    if (File.Exists(from)) File.Move(from, SiblingPath(target, ext));
                }
                File.Move(path, target);
                path = target;
            }

            await WriteAsync(path, template);
            Log(dto, path, $"Saved template ({dto.Elements.Count} objects)");
            return (template, null);
        }
        finally { _gate.Release(); }
    }

    public async Task DeleteAsync(string id)
    {
        await _gate.WaitAsync();
        try
        {
            var existing = await FindAsync(id) ?? throw new KeyNotFoundException($"Template {id} not found.");
            var trash = Path.Combine(Folder, ".deleted", DateTime.Now.ToString("yyyyMMdd-HHmmss"));
            Directory.CreateDirectory(trash);
            foreach (var ext in new[] { Extension, ".nlbl", ".zpl" })
            {
                var from = SiblingPath(existing.Path, ext);
                if (File.Exists(from)) File.Move(from, Path.Combine(trash, Path.GetFileName(from)));
            }
        }
        finally { _gate.Release(); }
    }

    public async Task WriteZplAsync(string id, string zpl)
    {
        var existing = await FindAsync(id) ?? throw new KeyNotFoundException($"Template {id} not found.");
        await File.WriteAllTextAsync(SiblingPath(existing.Path, ".zpl"), zpl);
    }

    public async Task<string?> PathOfAsync(string id) => (await FindAsync(id))?.Path;

    public string RootFolder => Folder;

    public async Task LogAsync(string id, string message)
    {
        var found = await FindAsync(id);
        if (found is null) return;
        Log(found.Node.Deserialize<TemplateDto>(Json.Options)!, found.Path, message);
    }

    // ---- helpers ----------------------------------------------------------------------

    private sealed record Found(string Path, JsonObject Node);

    private async Task<Found?> FindAsync(string id)
    {
        foreach (var (path, node) in await ReadAllAsync())
            if (node["id"]?.GetValue<string>() == id) return new Found(path, node);
        return null;
    }

    private async Task<List<(string Path, JsonObject Node)>> ReadAllAsync()
    {
        var result = new List<(string, JsonObject)>();
        foreach (var path in Directory.EnumerateFiles(Folder, "*" + Extension))
        {
            try
            {
                await using var s = File.OpenRead(path);
                if (await JsonNode.ParseAsync(s) is JsonObject node) result.Add((path, node));
            }
            catch (Exception ex) when (ex is JsonException or IOException)
            {
                log.LogWarning(ex, "Skipping unreadable template {Path}", path);
            }
        }
        return result;
    }

    private static TemplateDto Validate(JsonObject template)
    {
        var dto = template.Deserialize<TemplateDto>(Json.Options) ?? throw new ArgumentException("Invalid template.");
        if (string.IsNullOrWhiteSpace(dto.Id)) throw new ArgumentException("Template id is required.");
        if (string.IsNullOrWhiteSpace(dto.Name)) throw new ArgumentException("Template title is required.");
        if (dto.WidthMm <= 0 || dto.HeightMm <= 0) throw new ArgumentException("Template size must be positive.");
        return dto;
    }

    private static Task WriteAsync(string path, JsonObject template)
    {
        template.Remove("notice");
        // Write to a temp file first so a crash can't leave a half-written template.
        var tmp = path + ".tmp";
        File.WriteAllText(tmp, template.ToJsonString(Json.Options));
        File.Move(tmp, path, overwrite: true);
        return Task.CompletedTask;
    }

    /// <summary>
    /// Writes the ZebraDesigner label next to the template. Returns a note when the
    /// existing .nlbl was saved by ZebraDesigner and is therefore left untouched.
    /// </summary>
    public async Task<string?> WriteNlblAsync(string id, NlblRequest req, string? defaultPrinter)
    {
        var found = await FindAsync(id) ?? throw new KeyNotFoundException($"Template {id} not found.");
        var dto = found.Node.Deserialize<TemplateDto>(Json.Options)!;
        if (!dto.Options.SaveNlbl) return null;
        var path = SiblingPath(found.Path, ".nlbl");
        if (NlblWriter.SavedByZebraDesigner(path))
            return $"{Path.GetFileName(path)} was edited in ZebraDesigner, so PrintFlow left it unchanged. Delete or rename it to export again.";
        var dpi = found.Node["dpi"]?.GetValue<int>() ?? 203;
        NlblWriter.Write(path, dto, req, dpi, ResolvePrinter(found.Node, dpi, defaultPrinter));
        Log(dto, found.Path, "Exported .nlbl");
        return null;
    }

    private static string? ResolvePrinter(JsonObject template, int dpi, string? defaultPrinter) =>
        new[] { template["printer"]?.GetValue<string>(), defaultPrinter, PreferredPrinter(dpi) }
            .FirstOrDefault(p => !string.IsNullOrWhiteSpace(p) && !p.StartsWith("tcp://", StringComparison.OrdinalIgnoreCase));

    /// <summary>
    /// Saves one .nlbl per printed label to {printedFolder}/{yyyy}/{Month}/"{date} {label} - {note}.nlbl"
    /// (the date in the format chosen in Settings, with "." for "/"),
    /// so every print leaves an editable record with the data that was printed.
    /// </summary>
    public PrintedResult SavePrinted(PrintedRequest req, string printedFolder, string? defaultPrinter, string? dateFormat = null)
    {
        if (req.Template is null) throw new ArgumentException("Template is required.");
        if (req.Copies.Count == 0) throw new ArgumentException("Nothing to save.");
        var dto = Validate(req.Template);
        var dpi = req.Template["dpi"]?.GetValue<int>() ?? 203;
        var printer = ResolvePrinter(req.Template, dpi, defaultPrinter);

        var now = DateTime.Now;
        // {Printed Labels}/{yyyy}/{Month}/
        var folder = Path.Combine(printedFolder, now.ToString("yyyy", System.Globalization.CultureInfo.InvariantCulture),
            now.ToString("MMMM", System.Globalization.CultureInfo.InvariantCulture));
        Directory.CreateDirectory(folder);
        var files = new List<string>();
        foreach (var copy in req.Copies)
        {
            var name = now.ToString(DateStyles.FilePattern(dateFormat), System.Globalization.CultureInfo.InvariantCulture);
            if (!string.IsNullOrWhiteSpace(copy.Label)) name += " " + copy.Label.Trim();
            if (!string.IsNullOrWhiteSpace(req.Note)) name += " - " + req.Note.Trim();
            name = SafeName(name.Replace('\n', ' ').Replace('\r', ' '));
            var path = Path.Combine(folder, name + ".nlbl");
            for (var i = 2; File.Exists(path) || files.Contains(path); i++) path = Path.Combine(folder, $"{name} ({i}).nlbl");
            NlblWriter.Write(path, dto, new NlblRequest { Texts = copy.Texts, Graphics = copy.Graphics }, dpi, printer);
            files.Add(path);
        }
        if (dto.Options.SaveLogs && FindAsync(dto.Id).GetAwaiter().GetResult() is { } found)
            Log(dto, found.Path, $"Saved {files.Count} printed label(s) to {folder}");
        return new PrintedResult(folder, files);
    }

    /// <summary>
    /// Picks a Zebra printer for the .nlbl when the template has none. ZebraDesigner clamps
    /// the label to the printer's print width, so prefer one whose resolution matches the
    /// template (e.g. "203dpi"), then the default Zebra, then any Zebra.
    /// </summary>
    private static string? PreferredPrinter(int dpi)
    {
        try
        {
            var all = RawPrinter.List();
            bool Zebra(PrinterInfo p) => p.Name.Contains("ZDesigner", StringComparison.OrdinalIgnoreCase) || p.Name.Contains("Zebra", StringComparison.OrdinalIgnoreCase);
            bool Dpi(PrinterInfo p) => p.Name.Contains($"{dpi}dpi", StringComparison.OrdinalIgnoreCase) || p.Name.Contains($"{dpi} dpi", StringComparison.OrdinalIgnoreCase);
            return (all.FirstOrDefault(p => Zebra(p) && Dpi(p) && p.IsDefault)
                    ?? all.Where(p => Zebra(p) && Dpi(p)).OrderBy(p => p.Name.Length).FirstOrDefault()
                    ?? all.FirstOrDefault(p => p.IsDefault && Zebra(p))
                    ?? all.FirstOrDefault(Zebra))?.Name;
        }
        catch (System.ComponentModel.Win32Exception) { return null; }
    }

    /// <summary>Saves a PDF under {templates}/PDF and returns its path.</summary>
    public async Task<string> SavePdfAsync(string id, byte[] pdf, string? fileName)
    {
        var found = await FindAsync(id);
        var baseName = found is null ? "Labels" : Path.GetFileName(found.Path)[..^Extension.Length];
        var dir = Path.Combine(Folder, "PDF");
        Directory.CreateDirectory(dir);
        var name = SafeName(string.IsNullOrWhiteSpace(fileName) ? $"{baseName} {DateTime.Now:yyyy-MM-dd HHmmss}" : fileName);
        var path = Path.Combine(dir, name.EndsWith(".pdf", StringComparison.OrdinalIgnoreCase) ? name : name + ".pdf");
        await File.WriteAllBytesAsync(path, pdf);
        if (found is not null) Log(found.Node.Deserialize<TemplateDto>(Json.Options)!, found.Path, $"Saved PDF {Path.GetFileName(path)}");
        return path;
    }

    /// <summary>True when the path is inside the templates folder (used before opening files).</summary>
    public bool IsInside(string path)
    {
        var root = Path.GetFullPath(Folder).TrimEnd(Path.DirectorySeparatorChar) + Path.DirectorySeparatorChar;
        return Path.GetFullPath(path).StartsWith(root, StringComparison.OrdinalIgnoreCase);
    }

    private void Log(TemplateDto dto, string path, string message)
    {
        if (!dto.Options.SaveLogs) return;
        var dir = Path.Combine(Folder, "Logs");
        Directory.CreateDirectory(dir);
        var name = Path.GetFileName(path)[..^Extension.Length];
        File.AppendAllText(Path.Combine(dir, name + ".log"),
            $"{DateTime.Now:yyyy-MM-dd HH:mm:ss}\t{Environment.UserName}\t{message}{Environment.NewLine}");
    }

    private string PathFor(string name) => Path.Combine(Folder, SafeName(name) + Extension);

    private string UniquePath(string name)
    {
        var path = PathFor(name);
        for (var i = 2; File.Exists(path); i++) path = Path.Combine(Folder, $"{SafeName(name)} ({i}){Extension}");
        return path;
    }

    private static string SiblingPath(string templatePath, string ext) => templatePath[..^Extension.Length] + ext;

    public static string SafeName(string name)
    {
        var invalid = Path.GetInvalidFileNameChars();
        var clean = new string(name.Trim().Select(c => invalid.Contains(c) ? '_' : c).ToArray()).Trim('.', ' ');
        return clean.Length == 0 ? "Template" : clean.Length > 80 ? clean[..80] : clean;
    }
}
