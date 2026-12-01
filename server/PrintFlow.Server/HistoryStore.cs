using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using ClosedXML.Excel;

namespace PrintFlow.Server;

/// <summary>
/// One column of a history table. "data" columns get their value from the label (each
/// template maps them to a label field or Excel column); the other kinds are filled from
/// the print itself: printedAt, date, time, template, printer, copies, user, reprint.
/// </summary>
public sealed class HistoryColumn
{
    public string Id { get; set; } = "";
    public string Name { get; set; } = "";
    /// <summary>"text" and "number" columns get a value from each template's settings.</summary>
    public string Kind { get; set; } = "data";
}

public sealed class HistoryTable
{
    public string Id { get; set; } = "";
    public string Name { get; set; } = "";
    public List<HistoryColumn> Columns { get; set; } = [];
    /// <summary>Keep an .xlsx file with the whole history, rewritten after every print.</summary>
    public bool SaveExcelFile { get; set; } = true;
    /// <summary>Where that file goes (a file or a folder); blank means History\{Name}.xlsx in the templates folder.</summary>
    public string ExcelFile { get; set; } = "";
    /// <summary>Also add every printed label as a row of an Excel table in the open workbook.</summary>
    public bool AppendToExcel { get; set; } = true;
    /// <summary>Sheet and table names, used by the file and the workbook table. Blank means a default.</summary>
    public string ExcelSheet { get; set; } = "";
    public string ExcelTable { get; set; } = "";
    public string CreatedAt { get; set; } = "";

    // Filled in when listing; not stored.
    public int RecordCount { get; set; }
    public string? LastPrintedAt { get; set; }
    public string? ExcelFilePath { get; set; }
}

/// <summary>Records added by a print, plus the Excel file they were written to (or why not).</summary>
public sealed record HistoryAddResult(List<HistoryRecord> Records, string? ExcelFile, string? Notice);

public sealed record ExcelFileResult(string Path, string? Notice);

/// <summary>One printed label. Built-in columns are derived from these fields when shown.</summary>
public sealed class HistoryRecord
{
    public string Id { get; set; } = "";
    public string PrintedAt { get; set; } = "";
    public string User { get; set; } = "";
    public string TemplateId { get; set; } = "";
    public string TemplateName { get; set; } = "";
    /// <summary>Hash of the template exactly as printed (History/snapshots/{hash}.json), for reprints.</summary>
    public string Snapshot { get; set; } = "";
    public string Printer { get; set; } = "";
    public int Dpi { get; set; }
    public int Copies { get; set; } = 1;
    public string? ReprintOf { get; set; }
    /// <summary>Values of the table's data columns, by column id.</summary>
    public Dictionary<string, string> Values { get; set; } = [];
    /// <summary>What each text/barcode object printed, by element id, so the label can be reprinted as it was.</summary>
    public Dictionary<string, string> Elements { get; set; } = [];
}

public sealed class HistoryLabel
{
    public Dictionary<string, string> Values { get; set; } = [];
    public Dictionary<string, string> Elements { get; set; } = [];
    public string? ReprintOf { get; set; }
}

public sealed class HistoryAddRequest
{
    /// <summary>The template as printed. Reprints pass <see cref="Snapshot"/> instead.</summary>
    public JsonObject? Template { get; set; }
    public string? Snapshot { get; set; }
    public string Printer { get; set; } = "";
    public int Dpi { get; set; } = 203;
    public int Copies { get; set; } = 1;
    public List<HistoryLabel> Labels { get; set; } = [];
}

/// <summary>
/// Print history, kept in {templates}/History:
///   {id}.table.json        table definition (name, columns, Excel target)
///   {id}.records.jsonl     one printed label per line, append-only
///   snapshots/{hash}.json  templates as they were printed, shared by all records that used them
/// Deleted tables are moved to History/.deleted.
/// </summary>
public sealed class HistoryStore(SettingsStore settings)
{
    private static readonly string[] Kinds = ["data", "printedAt", "date", "time", "template", "printer", "copies", "user", "reprint", "text", "number"];
    private static readonly JsonSerializerOptions Line = new(JsonSerializerDefaults.Web);
    private readonly SemaphoreSlim _gate = new(1, 1);

    private string Folder
    {
        get
        {
            var dir = Path.Combine(settings.Current.TemplatesFolder, "History");
            Directory.CreateDirectory(dir);
            return dir;
        }
    }

    private string TablePath(string id) => Path.Combine(Folder, SafeId(id) + ".table.json");
    private string RecordsPath(string id) => Path.Combine(Folder, SafeId(id) + ".records.jsonl");
    private string SnapshotPath(string hash) => Path.Combine(Folder, "snapshots", SafeId(hash) + ".json");

    public async Task<List<HistoryTable>> ListAsync()
    {
        var list = new List<HistoryTable>();
        foreach (var path in Directory.EnumerateFiles(Folder, "*.table.json"))
        {
            HistoryTable? t;
            try { t = JsonSerializer.Deserialize<HistoryTable>(await File.ReadAllTextAsync(path), Json.Options); }
            catch (JsonException) { continue; }
            if (t is null) continue;
            var records = await ReadRecordsAsync(t.Id);
            t.RecordCount = records.Count;
            t.LastPrintedAt = records.LastOrDefault()?.PrintedAt;
            t.ExcelFilePath = ExcelPath(t);
            list.Add(t);
        }
        return list.OrderBy(t => t.Name, StringComparer.OrdinalIgnoreCase).ToList();
    }

    public async Task<HistoryTable> SaveTableAsync(HistoryTable table, bool create)
    {
        if (string.IsNullOrWhiteSpace(table.Id)) throw new ArgumentException("History table id is required.");
        table.Name = table.Name.Trim();
        if (table.Name.Length == 0) throw new ArgumentException("Give the history table a name.");
        if (table.Columns.Count == 0) throw new ArgumentException("Add at least one column.");
        foreach (var c in table.Columns)
        {
            c.Name = c.Name.Trim();
            if (c.Name.Length == 0) throw new ArgumentException("Every column needs a name.");
            if (string.IsNullOrWhiteSpace(c.Id)) throw new ArgumentException("Column id is required.");
            if (!Kinds.Contains(c.Kind)) throw new ArgumentException($"Unknown column type \"{c.Kind}\".");        }
        if (table.SaveExcelFile && table.ExcelFile.Trim().Length > 0 && !Path.IsPathFullyQualified(ExcelPath(table)))
            throw new ArgumentException(@"Use a full path for the Excel file, e.g. C:\Reports\Label history.xlsx.");
        var dupe = table.Columns.GroupBy(c => c.Name, StringComparer.OrdinalIgnoreCase).FirstOrDefault(g => g.Count() > 1);
        if (dupe is not null) throw new ArgumentException($"There are two columns called \"{dupe.Key}\".");

        await _gate.WaitAsync();
        try
        {
            var others = (await ListAsync()).Where(t => t.Id != table.Id).ToList();
            if (others.Any(t => string.Equals(t.Name, table.Name, StringComparison.OrdinalIgnoreCase)))
                throw new ArgumentException($"A history table called \"{table.Name}\" already exists.");
            var path = TablePath(table.Id);
            if (create && File.Exists(path)) throw new InvalidOperationException("A history table with this id already exists.");
            if (!create && !File.Exists(path)) throw new KeyNotFoundException("History table not found.");
            if (create) table.CreatedAt = DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss");
            else table.CreatedAt = JsonSerializer.Deserialize<HistoryTable>(await File.ReadAllTextAsync(path), Json.Options)?.CreatedAt ?? "";
            table.RecordCount = 0;
            table.LastPrintedAt = null;
            table.ExcelFilePath = null;
            var tmp = path + ".tmp";
            await File.WriteAllTextAsync(tmp, JsonSerializer.Serialize(table, Json.Options));
            File.Move(tmp, path, overwrite: true);
            return table;
        }
        finally { _gate.Release(); }
    }

    public async Task DeleteTableAsync(string id)
    {
        await _gate.WaitAsync();
        try
        {
            if (!File.Exists(TablePath(id))) throw new KeyNotFoundException("History table not found.");
            var trash = Path.Combine(Folder, ".deleted", DateTime.Now.ToString("yyyyMMdd-HHmmss"));
            Directory.CreateDirectory(trash);
            foreach (var from in new[] { TablePath(id), RecordsPath(id) })
                if (File.Exists(from)) File.Move(from, Path.Combine(trash, Path.GetFileName(from)));
        }
        finally { _gate.Release(); }
    }

    public Task<List<HistoryRecord>> RecordsAsync(string id)
    {
        if (!File.Exists(TablePath(id))) throw new KeyNotFoundException("History table not found.");
        return ReadRecordsAsync(id);
    }

    /// <summary>Appends one record per printed label, updates the Excel file, and returns the records.</summary>
    public async Task<HistoryAddResult> AddAsync(string id, HistoryAddRequest req)
    {
        var table = await GetTableAsync(id);
        if (req.Labels.Count == 0) return new HistoryAddResult([], null, null);

        string snapshot;
        JsonObject template;
        if (req.Template is not null)
        {
            template = (JsonObject)req.Template.DeepClone();
            template.Remove("notice");
            var json = template.ToJsonString(Json.Options);
            snapshot = Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(json)))[..20].ToLowerInvariant();
            var path = SnapshotPath(snapshot);
            if (!File.Exists(path))
            {
                Directory.CreateDirectory(Path.GetDirectoryName(path)!);
                await File.WriteAllTextAsync(path, json);
            }
        }
        else
        {
            snapshot = req.Snapshot ?? throw new ArgumentException("Template is required.");
            template = await GetSnapshotAsync(snapshot) ?? throw new KeyNotFoundException("The template this label was printed with is missing.");
        }

        var now = DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss");
        var records = req.Labels.Select(l => new HistoryRecord
        {
            Id = Guid.NewGuid().ToString("N")[..16],
            PrintedAt = now,
            User = Environment.UserName,
            TemplateId = template["id"]?.GetValue<string>() ?? "",
            TemplateName = template["name"]?.GetValue<string>() ?? "",
            Snapshot = snapshot,
            Printer = req.Printer,
            Dpi = req.Dpi,
            Copies = Math.Max(1, req.Copies),
            ReprintOf = l.ReprintOf,
            Values = l.Values,
            Elements = l.Elements,
        }).ToList();

        await _gate.WaitAsync();
        try
        {
            var sb = new StringBuilder();
            foreach (var r in records) sb.Append(JsonSerializer.Serialize(r, Line)).Append('\n');
            await File.AppendAllTextAsync(RecordsPath(id), sb.ToString());
        }
        finally { _gate.Release(); }
        if (!table.SaveExcelFile) return new HistoryAddResult(records, null, null);
        var excel = await WriteExcelAsync(table);
        return new HistoryAddResult(records, excel.Path, excel.Notice);
    }

    public async Task<HistoryTable> GetTableAsync(string id)
    {
        var path = TablePath(id);
        if (!File.Exists(path)) throw new KeyNotFoundException("History table not found.");
        var t = JsonSerializer.Deserialize<HistoryTable>(await File.ReadAllTextAsync(path), Json.Options)
                ?? throw new KeyNotFoundException("History table not found.");
        t.ExcelFilePath = ExcelPath(t);
        return t;
    }

    // ---- Excel file -------------------------------------------------------------------

    /// <summary>The table's .xlsx: its chosen path (a folder gets {Name}.xlsx), or History\{Name}.xlsx.</summary>
    public string ExcelPath(HistoryTable t)
    {
        var fileName = TemplateStore.SafeName(t.Name) + ".xlsx";
        var chosen = Environment.ExpandEnvironmentVariables(t.ExcelFile.Trim().Trim('"'));
        if (chosen.Length == 0) return Path.Combine(Folder, fileName);
        if (Directory.Exists(chosen) || chosen.EndsWith('\\') || chosen.EndsWith('/')) return Path.Combine(chosen, fileName);
        return chosen.EndsWith(".xlsx", StringComparison.OrdinalIgnoreCase) ? chosen : chosen + ".xlsx";
    }

    /// <summary>
    /// Rewrites the table's sheet in its .xlsx from the whole history, so a print that couldn't
    /// write (file open in Excel) is caught up by the next one. Other sheets in the file are kept.
    /// </summary>
    public async Task<ExcelFileResult> WriteExcelAsync(HistoryTable table)
    {
        var path = ExcelPath(table);
        var records = await ReadRecordsAsync(table.Id);
        await _excelGate.WaitAsync();
        try
        {
            Directory.CreateDirectory(Path.GetDirectoryName(path)!);
            using var wb = File.Exists(path) ? new XLWorkbook(path) : new XLWorkbook();
            var (sheetName, tableName) = ExcelNames(table);
            if (!wb.Worksheets.TryGetWorksheet(sheetName, out var ws)) ws = wb.AddWorksheet(sheetName);
            foreach (var t in ws.Tables.ToList()) ws.Tables.Remove(t.Name);
            ws.Clear();

            var cols = table.Columns;
            for (var c = 0; c < cols.Count; c++)
            {
                ws.Column(c + 1).Style.NumberFormat.Format = Format(cols[c].Kind);
                ws.Cell(1, c + 1).Value = cols[c].Name;
            }
            for (var r = 0; r < records.Count; r++)
                for (var c = 0; c < cols.Count; c++)
                    SetCell(ws.Cell(r + 2, c + 1), records[r], cols[c]);
            // A table needs at least one data row.
            ws.Range(1, 1, Math.Max(2, records.Count + 1), cols.Count).CreateTable(tableName);
            ws.Columns(1, cols.Count).AdjustToContents(1, Math.Min(records.Count + 1, 300));
            if (File.Exists(path)) wb.Save(); else wb.SaveAs(path);
            return new ExcelFileResult(path, null);
        }
        catch (IOException)
        {
            return new ExcelFileResult(path, $"Couldn't update {Path.GetFileName(path)} because it's open in another program. " +
                "The history is saved; close the file and it catches up on the next print (or press Open Excel file on the History page).");
        }
        finally { _excelGate.Release(); }
    }

    private readonly SemaphoreSlim _excelGate = new(1, 1);

    /// <summary>Excel number format for a column; dates follow the format chosen in Settings.</summary>
    private string Format(string kind) => kind switch
    {
        "printedAt" => DateStyles.ExcelFormat(settings.Current.DateFormat, withTime: true),
        "date" => DateStyles.ExcelFormat(settings.Current.DateFormat),
        "time" => "hh:mm:ss",
        "copies" => "0",
        "number" => "General",
        _ => "@",
    };

    /// <summary>Numbers as typed: "12", "-3.5" or "1,5" (comma as the decimal mark).</summary>
    private static bool TryNumber(string s, out double n) =>
        double.TryParse(s.Trim().Replace(',', '.'), System.Globalization.NumberStyles.Float,
            System.Globalization.CultureInfo.InvariantCulture, out n);

    private static void SetCell(IXLCell cell, HistoryRecord r, HistoryColumn c)
    {
        DateTime? at = DateTime.TryParseExact(r.PrintedAt, "yyyy-MM-dd HH:mm:ss", System.Globalization.CultureInfo.InvariantCulture,
            System.Globalization.DateTimeStyles.None, out var d) ? d : null;
        switch (c.Kind)
        {
            case "printedAt" when at is not null: cell.Value = at.Value; break;
            case "date" when at is not null: cell.Value = at.Value.Date; break;
            case "time" when at is not null: cell.Value = at.Value.TimeOfDay; break;
            case "copies": cell.Value = r.Copies; break;
            case "data" or "text": cell.Value = r.Values.GetValueOrDefault(c.Id, ""); break;
            case "number":
                var raw = r.Values.GetValueOrDefault(c.Id, "");
                if (TryNumber(raw, out var n)) cell.Value = n; else cell.Value = raw;
                break;
            case "template": cell.Value = r.TemplateName; break;
            case "printer": cell.Value = r.Printer; break;
            case "user": cell.Value = r.User; break;
            case "reprint": cell.Value = r.ReprintOf is null ? "" : "Reprint"; break;
            default: cell.Value = r.PrintedAt; break;
        }
    }

    /// <summary>Sheet and table names with Excel's rules applied (same defaults as the add-in's workbook table).</summary>
    public static (string Sheet, string Table) ExcelNames(HistoryTable t)
    {
        var sheet = Regex.Replace(t.ExcelSheet.Trim() is { Length: > 0 } s ? s : $"History - {t.Name}", @"[\\/?*\[\]:]", "_");
        sheet = (sheet.Length > 31 ? sheet[..31] : sheet).Trim().Trim('\'');
        var table = Regex.Replace(t.ExcelTable.Trim() is { Length: > 0 } x ? x : $"History_{t.Name}", @"[^A-Za-z0-9_.\\]", "_");
        // Names can't start with a digit or look like a cell reference (e.g. "AB12", "R1C1").
        if (!Regex.IsMatch(table, @"^[A-Za-z_\\]") || Regex.IsMatch(table, @"^[A-Za-z]{1,3}\d+$") || Regex.IsMatch(table, @"^[RrCc]\d*$"))
            table = "_" + table;
        return (sheet.Length == 0 ? "History" : sheet, table.Length > 255 ? table[..255] : table);
    }

    public async Task<JsonObject?> GetSnapshotAsync(string hash)
    {
        var path = SnapshotPath(hash);
        if (!File.Exists(path)) return null;
        await using var s = File.OpenRead(path);
        return await JsonNode.ParseAsync(s) as JsonObject;
    }

    private async Task<List<HistoryRecord>> ReadRecordsAsync(string id)
    {
        var path = RecordsPath(id);
        var list = new List<HistoryRecord>();
        if (!File.Exists(path)) return list;
        foreach (var line in await File.ReadAllLinesAsync(path))
        {
            if (string.IsNullOrWhiteSpace(line)) continue;
            try
            {
                if (JsonSerializer.Deserialize<HistoryRecord>(line, Line) is { } r) list.Add(r);
            }
            catch (JsonException)
            {
                // A line cut short by a crash shouldn't hide the rest of the history.
            }
        }
        return list;
    }

    /// <summary>Ids come from the add-in; keep them to plain file-name characters.</summary>
    private static string SafeId(string id)
    {
        if (id.Length == 0 || id.Length > 64 || !id.All(c => char.IsAsciiLetterOrDigit(c) || c is '-' or '_'))
            throw new ArgumentException("Invalid id.");
        return id;
    }
}
