using System.Globalization;
using System.Text;
using System.Text.Json;

namespace PrintFlow.Server;

/// <summary>
/// Builds ZPL II for a print request. Elements listed in NativeIds become native ZPL
/// commands (text, boxes, lines, ellipses, barcodes); everything else arrives
/// pre-rasterised from the add-in and is sent as ^GF graphics.
/// </summary>
public static class ZplBuilder
{
    private static readonly CultureInfo Inv = CultureInfo.InvariantCulture;

    public static string Build(PrintRequest req)
    {
        if (req.Template is null) throw new ArgumentException("Template is required.");
        if (req.Dpi is not (203 or 300 or 600)) throw new ArgumentException("DPI must be 203, 300 or 600.");
        if (req.Labels.Count == 0) throw new ArgumentException("Nothing to print.");

        var tpl = req.Template.Deserialize<TemplateDto>(Json.Options)!;
        var dots = req.Dpi / 25.4;
        int D(double mm) => (int)Math.Round(mm * dots);
        var native = req.NativeIds.ToHashSet();
        var copies = Math.Clamp(req.Copies, 1, 9999);

        var sb = new StringBuilder();

        // Graphics that are the same on every label are stored once in printer RAM.
        var staticNames = new Dictionary<string, string>();
        for (var i = 0; i < req.StaticRasters.Count; i++)
        {
            var r = req.StaticRasters[i];
            var name = $"R:PF{i}.GRF";
            staticNames[r.Id] = name;
            var hex = ToHex(r);
            sb.Append(Inv, $"~DG{name},{r.BytesPerRow * r.Rows},{r.BytesPerRow},{hex}\n");
        }

        foreach (var job in req.Labels)
        {
            sb.Append("^XA\n^CI28\n");
            sb.Append(Inv, $"^PW{D(tpl.WidthMm)}\n^LL{D(tpl.HeightMm)}\n^LH0,0\n");
            var rasters = job.Rasters.ToDictionary(r => r.Id);

            foreach (var el in tpl.Elements)
            {
                if (staticNames.TryGetValue(el.Id, out var gname))
                {
                    var r = req.StaticRasters.First(x => x.Id == el.Id);
                    sb.Append(Inv, $"^FO{r.X},{r.Y}^XG{gname},1,1^FS\n");
                }
                else if (rasters.TryGetValue(el.Id, out var raster))
                {
                    sb.Append(Inv, $"^FO{raster.X},{raster.Y}^GFA,{raster.BytesPerRow * raster.Rows},{raster.BytesPerRow * raster.Rows},{raster.BytesPerRow},{ToHex(raster)}^FS\n");
                }
                else if (native.Contains(el.Id))
                {
                    job.Values.TryGetValue(el.Id, out var value);
                    job.Modules.TryGetValue(el.Id, out var modules);
                    AppendNative(sb, el, value ?? "", modules, D, req.Dpi);
                }
            }

            sb.Append(Inv, $"^PQ{copies},0,1,N\n^XZ\n");
        }

        // Free the stored graphics again.
        foreach (var name in staticNames.Values) sb.Append(Inv, $"^XA^ID{name}^FS^XZ\n");
        return sb.ToString();
    }

    private static void AppendNative(StringBuilder sb, ElementDto el, string value, int modules, Func<double, int> D, int dpi)
    {
        var w = Math.Max(1, D(el.Width));
        var h = Math.Max(1, D(el.Height));
        var thick = Math.Max(1, (int)Math.Round(el.StrokeWidth * dpi / 72.0));
        var rot = (((int)Math.Round(el.Rotation) % 360) + 360) % 360;
        var orient = rot switch { 90 => 'R', 180 => 'I', 270 => 'B', _ => 'N' };

        // Konva/the editor rotate around the element's top-left; ZPL's ^FO is the
        // top-left of the rotated field's bounding box.
        var (fx, fy) = rot switch
        {
            90 => (D(el.X) - h, D(el.Y)),
            180 => (D(el.X) - w, D(el.Y) - h),
            270 => (D(el.X), D(el.Y) - w),
            _ => (D(el.X), D(el.Y)),
        };
        fx = Math.Max(0, fx);
        fy = Math.Max(0, fy);

        switch (el.Type)
        {
            case "text":
            {
                var size = Math.Max(10, (int)Math.Round(el.FontSize * dpi / 72.0));
                var lineGap = (int)Math.Round(el.LineSpacing * dpi / 72.0 + size * 0.2);
                var lines = value.Split('\n');
                var align = el.Align switch { "center" => 'C', "right" => 'R', "justify" => 'J', _ => 'L' };
                sb.Append(Inv, $"^FO{fx},{fy}^A0{orient},{size},{size}");
                if (el.Wrap || lines.Length > 1 || align != 'L')
                    sb.Append(Inv, $"^FB{w},{(el.Wrap ? 99 : lines.Length)},{lineGap},{align},0");
                sb.Append("^FH_^FD").Append(Escape(value).Replace("\n", "\\&")).Append("^FS\n");
                break;
            }
            case "line":
            {
                if (el.Points.Length < 4) return;
                var (x0, y0, x1, y1) = (el.Points[0], el.Points[1], el.Points[2], el.Points[3]);
                var lx = D(el.X + Math.Min(x0, x1));
                var ly = D(el.Y + Math.Min(y0, y1));
                var lw = D(Math.Abs(x1 - x0));
                var lh = D(Math.Abs(y1 - y0));
                if (lh < thick) sb.Append(Inv, $"^FO{lx},{ly}^GB{Math.Max(lw, thick)},{thick},{thick},B,0^FS\n");
                else if (lw < thick) sb.Append(Inv, $"^FO{lx},{ly}^GB{thick},{Math.Max(lh, thick)},{thick},B,0^FS\n");
                else
                {
                    // R = leans right ("/"), L = leans left ("\").
                    var lean = (x1 - x0) * (y1 - y0) < 0 ? 'R' : 'L';
                    sb.Append(Inv, $"^FO{lx},{ly}^GD{lw},{lh},{thick},B,{lean}^FS\n");
                }
                break;
            }
            case "rect":
            {
                var filled = IsInk(el.FillColor);
                var t = filled ? Math.Min(w, h) : el.StrokeWidth > 0 ? thick : 0;
                if (t == 0) return;
                var round = Math.Clamp((int)Math.Round(D(el.CornerRadius) / (Math.Min(w, h) / 2.0) * 8), 0, 8);
                sb.Append(Inv, $"^FO{fx},{fy}^GB{w},{h},{t},B,{round}^FS\n");
                break;
            }
            case "ellipse":
            {
                var filled = IsInk(el.FillColor);
                var t = filled ? (int)Math.Ceiling(Math.Min(w, h) / 2.0) : el.StrokeWidth > 0 ? thick : 0;
                if (t == 0) return;
                sb.Append(Inv, $"^FO{fx},{fy}^GE{w},{h},{t},B^FS\n");
                break;
            }
            case "barcode":
                AppendBarcode(sb, el, value, modules, fx, fy, w, h, orient, dpi);
                break;
        }
    }

    private static void AppendBarcode(StringBuilder sb, ElementDto el, string value, int modules, int x, int y, int w, int h, char orient, int dpi)
    {
        var data = "^FH_^FD" + Escape(value) + "^FS\n";
        // Width/height are in the element's own (unrotated) frame; ZPL rotates the symbol.
        var (span, height) = (w, h);
        var module = Math.Clamp(modules > 0 ? span / modules : 2, 1, 10);
        var text = el.ShowText ? 'Y' : 'N';
        var barHeight = Math.Max(10, el.ShowText ? (int)(height * 0.78) : height);

        switch (el.Symbology)
        {
            case "code128":
                sb.Append(Inv, $"^FO{x},{y}^BY{module},3,{barHeight}^BC{orient},{barHeight},{text},N,N").Append(data);
                break;
            case "gs1-128":
                // Mode D (UCC/EAN): the printer reads "(01)…(17)…", inserts FNC1 and prints the brackets in the text line.
                sb.Append(Inv, $"^FO{x},{y}^BY{module},3,{barHeight}^BC{orient},{barHeight},{text},N,N,D").Append(data);
                break;
            case "code39":
                sb.Append(Inv, $"^FO{x},{y}^BY{module},3,{barHeight}^B3{orient},N,{barHeight},{text},N").Append(data);
                break;
            case "ean13":
                sb.Append(Inv, $"^FO{x},{y}^BY{module},3,{barHeight}^BE{orient},{barHeight},{text},N").Append(data);
                break;
            case "upca":
                sb.Append(Inv, $"^FO{x},{y}^BY{module},3,{barHeight}^BU{orient},{barHeight},{text},N,Y").Append(data);
                break;
            case "qrcode":
                // QR magnification 1-10; "MA," = medium error correction, automatic input mode.
                sb.Append(Inv, $"^FO{x},{y}^BQN,2,{Math.Clamp(module, 1, 10)}^FH_^FDMA,{Escape(value)}^FS\n");
                break;
            case "datamatrix":
                sb.Append(Inv, $"^FO{x},{y}^BX{orient},{module},200").Append(data);
                break;
        }
    }

    /// <summary>Label printers are 1-bit: anything that isn't white or transparent prints.</summary>
    private static bool IsInk(string? color) =>
        !string.IsNullOrEmpty(color) && !color.Equals("#ffffff", StringComparison.OrdinalIgnoreCase) && color != "transparent";

    /// <summary>
    /// Escapes for ^FH_ (underscore is the hex indicator so "\&amp;" stays free for ^FB line
    /// breaks): underscore, caret, tilde and backslash become hex escapes.
    /// </summary>
    private static string Escape(string s) =>
        s.Replace("_", "_5F").Replace("\\", "_5C").Replace("^", "_5E").Replace("~", "_7E").Replace("\r", "");

    private static string ToHex(RasterItem r)
    {
        var bytes = Convert.FromBase64String(r.Data);
        if (bytes.Length != r.BytesPerRow * r.Rows) throw new ArgumentException($"Raster {r.Id} has the wrong size.");
        return Convert.ToHexString(bytes);
    }
}
