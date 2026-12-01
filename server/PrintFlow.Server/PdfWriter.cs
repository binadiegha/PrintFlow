using System.Globalization;
using System.Text;

namespace PrintFlow.Server;

public sealed class PdfPage
{
    public int WidthPx { get; set; }
    public int HeightPx { get; set; }
    /// <summary>Base64 of zlib-compressed 1-bit rows, MSB first, 1 = black.</summary>
    public string Data { get; set; } = "";
}

public sealed class PdfRequest
{
    public string TemplateId { get; set; } = "";
    public string FileName { get; set; } = "";
    public double WidthMm { get; set; }
    public double HeightMm { get; set; }
    public int Dpi { get; set; } = 300;
    public int Copies { get; set; } = 1;
    public bool Open { get; set; }
    public List<PdfPage> Pages { get; set; } = [];
}

public sealed record PdfResult(string Path, int Pages);

/// <summary>
/// Minimal PDF 1.4 writer: one page per label, each page a 1-bit image at the
/// requested DPI. The add-in renders pages exactly as the label printer would,
/// so the PDF is a faithful proof and can be printed on any printer.
/// </summary>
public static class PdfWriter
{
    private static readonly CultureInfo Inv = CultureInfo.InvariantCulture;

    public static byte[] Build(PdfRequest req, string title)
    {
        if (req.Pages.Count == 0) throw new ArgumentException("Nothing to save.");
        if (req.WidthMm <= 0 || req.HeightMm <= 0) throw new ArgumentException("Invalid label size.");
        var copies = Math.Clamp(req.Copies, 1, 999);
        var wPt = req.WidthMm * 72 / 25.4;
        var hPt = req.HeightMm * 72 / 25.4;

        using var ms = new MemoryStream();
        var offsets = new List<long>();
        void Write(string s) { var b = Encoding.Latin1.GetBytes(s); ms.Write(b); }
        int NewObj() { offsets.Add(ms.Position); return offsets.Count; }

        Write("%PDF-1.4\n%âãÏÓ\n");

        // Objects 1 (catalog), 2 (pages) and 3 (info) are written first; page objects follow.
        var pageCount = req.Pages.Count * copies;
        var firstPageObj = 4 + req.Pages.Count * 2; // after one image + one content stream per label
        var kids = string.Join(" ", Enumerable.Range(0, pageCount).Select(i => $"{firstPageObj + i} 0 R"));

        NewObj(); Write("1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n");
        NewObj(); Write(string.Format(Inv, "2 0 obj\n<< /Type /Pages /Count {0} /Kids [{1}] >>\nendobj\n", pageCount, kids));
        NewObj(); Write($"3 0 obj\n<< /Title ({Escape(title)}) /Producer (PrintFlow) /CreationDate (D:{DateTime.Now:yyyyMMddHHmmss}) >>\nendobj\n");

        // Image + content stream per label.
        var imageObjs = new List<int>();
        var contentObjs = new List<int>();
        foreach (var page in req.Pages)
        {
            var data = Convert.FromBase64String(page.Data);
            if (page.WidthPx <= 0 || page.HeightPx <= 0) throw new ArgumentException("Invalid page image.");
            var img = NewObj();
            Write(string.Format(Inv,
                "{0} 0 obj\n<< /Type /XObject /Subtype /Image /Width {1} /Height {2} /ColorSpace /DeviceGray /BitsPerComponent 1 /Decode [1 0] /Filter /FlateDecode /Length {3} >>\nstream\n",
                img, page.WidthPx, page.HeightPx, data.Length));
            ms.Write(data);
            Write("\nendstream\nendobj\n");
            imageObjs.Add(img);

            var content = Encoding.ASCII.GetBytes(string.Format(Inv, "q {0:0.###} 0 0 {1:0.###} 0 0 cm /Im0 Do Q\n", wPt, hPt));
            var c = NewObj();
            Write($"{c} 0 obj\n<< /Length {content.Length} >>\nstream\n");
            ms.Write(content);
            Write("endstream\nendobj\n");
            contentObjs.Add(c);
        }

        // Pages: each label repeated `copies` times, sharing its image.
        for (var i = 0; i < req.Pages.Count; i++)
        {
            for (var n = 0; n < copies; n++)
            {
                var p = NewObj();
                Write(string.Format(Inv,
                    "{0} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 {1:0.###} {2:0.###}] /Resources << /XObject << /Im0 {3} 0 R >> >> /Contents {4} 0 R >>\nendobj\n",
                    p, wPt, hPt, imageObjs[i], contentObjs[i]));
            }
        }

        var xref = ms.Position;
        Write($"xref\n0 {offsets.Count + 1}\n0000000000 65535 f \n");
        foreach (var o in offsets) Write($"{o:D10} 00000 n \n");
        Write($"trailer\n<< /Size {offsets.Count + 1} /Root 1 0 R /Info 3 0 R >>\nstartxref\n{xref}\n%%EOF\n");
        return ms.ToArray();
    }

    private static string Escape(string s)
    {
        var ascii = new string(s.Select(c => c < 128 ? c : '?').ToArray());
        return ascii.Replace("\\", "\\\\").Replace("(", "\\(").Replace(")", "\\)");
    }
}
