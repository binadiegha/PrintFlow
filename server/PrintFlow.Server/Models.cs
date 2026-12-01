using System.Text.Json;
using System.Text.Json.Nodes;

namespace PrintFlow.Server;

public static class Json
{
    public static readonly JsonSerializerOptions Options = new(JsonSerializerDefaults.Web) { WriteIndented = true };
}

/// <summary>
/// Flat view of a label element used for ZPL generation. The add-in's model is a
/// discriminated union; every type-specific field is optional here.
/// Templates are stored as raw JSON so fields the server doesn't know about survive.
/// </summary>
public sealed class ElementDto
{
    public string Id { get; set; } = "";
    public string Type { get; set; } = "";
    public string Name { get; set; } = "";
    public double X { get; set; }
    public double Y { get; set; }
    public double Width { get; set; }
    public double Height { get; set; }
    public double Rotation { get; set; }

    // text
    public string Prefix { get; set; } = "";
    public string FontFamily { get; set; } = "";
    public double FontSize { get; set; } = 12;
    public bool Wrap { get; set; }
    public bool Bold { get; set; }
    public string Align { get; set; } = "left";
    public double LineSpacing { get; set; }

    // shapes
    public double StrokeWidth { get; set; }
    public string StrokeStyle { get; set; } = "solid";
    public string? FillColor { get; set; }
    public double CornerRadius { get; set; }
    public double[] Points { get; set; } = [];

    // barcode
    public string Symbology { get; set; } = "code128";
    public bool ShowText { get; set; }
}

public sealed class TemplateDto
{
    public string Id { get; set; } = "";
    public string Name { get; set; } = "";
    public double WidthMm { get; set; }
    public double HeightMm { get; set; }
    public List<ElementDto> Elements { get; set; } = [];
    public TemplateOptions Options { get; set; } = new();
}

public sealed class TemplateOptions
{
    public bool SaveNlbl { get; set; }
    public bool SaveLogs { get; set; }
}

public sealed record TemplateSummary(string Id, string Name, double WidthMm, double HeightMm, string UpdatedAt, bool HasNlbl);

public sealed class RasterItem
{
    public string Id { get; set; } = "";
    public int X { get; set; }
    public int Y { get; set; }
    public int BytesPerRow { get; set; }
    public int Rows { get; set; }
    /// <summary>Base64 of 1-bit rows, MSB first, 1 = black.</summary>
    public string Data { get; set; } = "";
}

public sealed class LabelJob
{
    public Dictionary<string, string> Values { get; set; } = [];
    public Dictionary<string, int> Modules { get; set; } = [];
    public List<RasterItem> Rasters { get; set; } = [];
}

public sealed class PrintRequest
{
    public JsonObject? Template { get; set; }
    public string Printer { get; set; } = "";
    public int Dpi { get; set; } = 203;
    public int Copies { get; set; } = 1;
    public List<string> NativeIds { get; set; } = [];
    public List<RasterItem> StaticRasters { get; set; } = [];
    public List<LabelJob> Labels { get; set; } = [];
}

public sealed record PrintResult(int Labels, int Bytes, string Printer);

public sealed record PrinterInfo(string Name, bool IsDefault);

public sealed class AppSettings
{
    public string TemplatesFolder { get; set; } =
        Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments), "PrintFlow", "Templates");

    /// <summary>Base folder for copies of printed labels ({folder}/{yyyy}/{Month}/{date} {name} - {note}.nlbl, the date as chosen in <see cref="DateFormat"/>).</summary>
    public string PrintedLabelsFolder { get; set; } =
        Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments), "PrintFlow", "Printed Labels");

    public string DefaultPrinter { get; set; } = "";
    public int DefaultDpi { get; set; } = 203;

    /// <summary>How dates are shown and named: "uk", "us", "eu" or "iso" (see <see cref="DateStyles"/>).</summary>
    public string DateFormat { get; set; } = DateStyles.Default;
}

/// <summary>The date formats offered in Settings, matching the add-in's data/dates.ts.</summary>
public static class DateStyles
{
    public const string Default = "uk";

    private static readonly Dictionary<string, string> Patterns = new()
    {
        ["uk"] = "dd/MM/yyyy",
        ["us"] = "MM/dd/yyyy",
        ["iso"] = "yyyy-MM-dd",
        ["eu"] = "dd.MM.yyyy",
    };

    public static string Normalize(string? style) =>
        style is not null && Patterns.ContainsKey(style.Trim().ToLowerInvariant()) ? style.Trim().ToLowerInvariant() : Default;

    /// <summary>The .NET date pattern, e.g. "dd/MM/yyyy".</summary>
    public static string Pattern(string? style) => Patterns[Normalize(style)];

    /// <summary>The pattern with file-name-safe separators, e.g. "dd.MM.yyyy".</summary>
    public static string FilePattern(string? style) => Pattern(style).Replace('/', '.');

    /// <summary>Excel number format; separators are escaped so Excel's locale can't swap them.</summary>
    public static string ExcelFormat(string? style, bool withTime = false) =>
        System.Text.RegularExpressions.Regex.Replace(Pattern(style).ToLowerInvariant(), @"[/.\-]", m => "\\" + m.Value) +
        (withTime ? " hh:mm:ss" : "");
}
