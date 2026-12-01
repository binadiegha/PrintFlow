using System.IO.Compression;
using System.Security;
using System.Text;

namespace PrintFlow.Server;

public sealed class NlblText
{
    public string Id { get; set; } = "";
    public string Value { get; set; } = "";
    /// <summary>Box size in mm, measured by the add-in for this value.</summary>
    public double Width { get; set; }
    public double Height { get; set; }
}

public sealed class NlblGraphic
{
    public string Id { get; set; } = "";
    public string Name { get; set; } = "";
    public double X { get; set; }
    public double Y { get; set; }
    public double Width { get; set; }
    public double Height { get; set; }
    /// <summary>Base64 PNG.</summary>
    public string Png { get; set; } = "";
}

/// <summary>One printed label to keep: its row's texts/pictures and the value used in its file name.</summary>
public sealed class PrintedCopy
{
    /// <summary>Value of the chosen naming column for this row, e.g. the product.</summary>
    public string Label { get; set; } = "";
    public List<NlblText> Texts { get; set; } = [];
    public List<NlblGraphic> Graphics { get; set; } = [];
}

public sealed class PrintedRequest
{
    /// <summary>The template exactly as printed (may include unsaved edits).</summary>
    public System.Text.Json.Nodes.JsonObject? Template { get; set; }
    /// <summary>Free text appended to every file name after " - ".</summary>
    public string Note { get; set; } = "";
    public List<PrintedCopy> Copies { get; set; } = [];
}

public sealed record PrintedResult(string Folder, List<string> Files);

/// <summary>What the add-in sends after a save: editable texts and pre-rendered pictures.</summary>
public sealed class NlblRequest
{
    public List<NlblText> Texts { get; set; } = [];
    public List<NlblGraphic> Graphics { get; set; } = [];
}

/// <remarks>
/// Text objects use PositionGeometry (a point; the text sizes itself). ZebraDesigner
/// Essentials has no text-box object, and a text item with RectGeometry fails when
/// selected ("Unable to cast … to IPositionGeometry"). Wrapped text therefore arrives
/// with explicit line breaks from the add-in. IPositionGeometry's coordinates are X/Y
/// (IRectGeometry uses Left/Top/Width/Height); unknown elements are ignored, so
/// Left/Top here would silently place every text at 0,0.
/// </remarks>
/// <summary>
/// Writes ZebraDesigner 3 labels (.nlbl): a ZIP package holding a NiceLabel
/// "Format" XML document and a solution (.slnx) manifest.
///
/// The XML layout mirrors an unencrypted .nlbl that is known to open in
/// ZebraDesigner. Only the object types seen in that file are produced:
///  - TextDocumentItem   editable text (printer font or TrueType font)
///  - GraphicDocumentItem pictures, used for shapes, paths, barcodes and
///                        styled/rotated text, positioned and sized to match
/// All geometry is in micrometres.
/// </summary>
public static class NlblWriter
{
    private const string PrinterFont = "Zebra 0 (printer font)";

    /// <summary>
    /// True when the file is an encrypted package, i.e. it was last saved by
    /// ZebraDesigner. Such files are never overwritten so designer edits survive.
    /// </summary>
    public static bool SavedByZebraDesigner(string path)
    {
        if (!File.Exists(path)) return false;
        using var fs = File.OpenRead(path);
        var header = new byte[8];
        if (fs.Read(header, 0, 8) < 8 || header[0] != 'P' || header[1] != 'K') return false;
        return (BitConverter.ToUInt16(header, 6) & 1) == 1; // general-purpose flag bit 0 = encrypted
    }

    public static void Write(string path, TemplateDto tpl, NlblRequest req, int dpi, string? printer)
    {
        var name = Clean(tpl.Name);
        var texts = req.Texts.ToDictionary(t => t.Id);
        var graphics = req.Graphics.ToDictionary(g => g.Id);
        var items = new StringBuilder();
        var z = 10001;
        var used = new HashSet<string>(StringComparer.OrdinalIgnoreCase);

        foreach (var el in tpl.Elements)
        {
            var itemName = UniqueName(el.Name, el.Type, used);
            if (texts.TryGetValue(el.Id, out var text))
                items.Append(TextItem(el, itemName, text, z++, dpi));
            else if (graphics.TryGetValue(el.Id, out var g))
                items.Append(GraphicItem(g, itemName, z++));
        }

        var formatId = Guid.NewGuid();
        var w = Um(tpl.WidthMm);
        var h = Um(tpl.HeightMm);
        var format = $"""
<?xml version="1.0" encoding="utf-8"?>
<EuroPlus.NiceLabel Type="Format">
  <Id>{formatId}</Id>
  <Name>{X(name)}</Name>
  <SampleValue Type="StringContents" />
  <BackgroundDocumentItem Type="BackgroundDocumentItem">
    <Id>{Guid.NewGuid()}</Id>
    <Name>Picture</Name>
    <Color>FFFFFFFF</Color>
    <SampleValue Type="StringContents" />
    <PrintAsGraphics>False</PrintAsGraphics>
    <Geometry Type="RectGeometry">
      <Width>0</Width>
      <Height>0</Height>
      <Left>0</Left>
      <Top>0</Top>
      <AnchoringPoint>4</AnchoringPoint>
    </Geometry>
    <CropVariableGraphics>False</CropVariableGraphics>
    <ZOrder>0</ZOrder>
    <MergeName>Picture</MergeName>
  </BackgroundDocumentItem>
  <Media Type="FormatMedia">
    <PaperFormat>256</PaperFormat>
    <PaperDetails Type="PaperDetails">
      <Id>256</Id>
      <Name>Custom</Name>
      <IsCustomEpsonPaper>True</IsCustomEpsonPaper>
    </PaperDetails>
    <Width>{w}</Width>
    <Height>{h}</Height>
    <MediaUnit>2</MediaUnit>
    <RfidTag Type="RfidTagDefinition">
      <RfidSecurity Type="RfidTagSecurity">
        <Version>0</Version>
      </RfidSecurity>
      <FormatReference Type="FormatReference">
        <Id>{formatId}</Id>
      </FormatReference>
    </RfidTag>
    <EpsonMediaTypeId>0</EpsonMediaTypeId>
    <IsEpsonBorderlessPrintingEnabled>False</IsEpsonBorderlessPrintingEnabled>
  </Media>
  <PageLayout Type="SingleFormatLayout">
    <ElementWidth>{w}</ElementWidth>
    <ElementHeight>{h}</ElementHeight>
    <HorizontalRadius>1000</HorizontalRadius>
    <VerticalRadius>1000</VerticalRadius>
  </PageLayout>
  <DocumentDesigns>
    <DocumentDesign Type="FormatDocumentDesign">
      <Id>{Guid.NewGuid()}</Id>
      <Name>Document Design</Name>
      <SampleValue Type="StringContents" />
      <Type>0</Type>
      <Items>
{items}      </Items>
      <Height>{h}</Height>
      <Width>{w}</Width>
      <MergeName>Document Design</MergeName>
    </DocumentDesign>
  </DocumentDesigns>
{PrintScenario(printer)}  <DocumentProperties Type="DocumentProperties" />
  <MergeName>{X(name)}</MergeName>
</EuroPlus.NiceLabel>
""";

        var solution = $"""
<?xml version="1.0" encoding="utf-8"?>
<EuroPlus.NiceLabel>
  <FileVersion>50</FileVersion>
  <SolutionFileVersion Type="SolutionFileVersion">
    <FileVersion>1</FileVersion>
  </SolutionFileVersion>
  <Id>{Guid.NewGuid()}</Id>
  <Name>{X(name)}</Name>
  <SampleValue Type="StringContents" />
  <SolutionType>1</SolutionType>
  <LicenseInfos>
    <Item Type="SolutionLicenseInfo">
      <SerialNumber>DEMO TRIAL</SerialNumber>
    </Item>
  </LicenseInfos>
  <SolutionSummary Type="SolutionSummary">
    <SolutionName>{X(name)}</SolutionName>
    <FormatCount>1</FormatCount>
    <HasErrors>False</HasErrors>
  </SolutionSummary>
  <MergeName>{X(name)}</MergeName>
</EuroPlus.NiceLabel>
""";

        var tmp = path + ".tmp";
        using (var fs = File.Create(tmp))
        using (var zip = new ZipArchive(fs, ZipArchiveMode.Create, leaveOpen: false, Encoding.UTF8))
        {
            AddEntry(zip, $"Formats/{name}", format);
            AddEntry(zip, $"{name}.slnx", solution);
        }
        File.Move(tmp, path, overwrite: true);
    }

    private static string TextItem(ElementDto el, string name, NlblText text, int z, int dpi)
    {
        var value = text.Value;
        var printerFont = el.FontFamily == PrinterFont;
        // Web fonts from older templates aren't installed in Windows; ZebraDesigner would substitute.
        var face = printerFont ? "ZEBRA 0" : el.FontFamily is "Inter" or "Myriad Pro" ? "Arial" : el.FontFamily;
        var weight = el.Bold || printerFont ? 700 : 400;
        // LOGFONT height is in printer dots (negative = character height).
        var logHeight = -(int)Math.Round(el.FontSize * dpi / 72.0);
        // Character widths: TrueType fonts use 0 (natural proportions); a non-zero width
        // stretches every glyph. The Zebra device font keeps the reference label's ratio.
        var logWidth = printerFont ? (int)Math.Round(-logHeight * 23.0 / 113.0) : 0;
        var descriptorWidth = printerFont ? Num(el.FontSize * 10.9950738916256 / 40.0) : "0";
        return $"""
        <Item Type="TextDocumentItem">
          <Id>{Guid.NewGuid()}</Id>
          <Name>{X(name)}</Name>
          <FontDescriptor Type="FontDescriptor">
            <Name>{X(face)}</Name>
            <Height>{Num(el.FontSize)}</Height>
            <Width>{descriptorWidth}</Width>
            <Color>FF000000</Color>
            <LogFontWrapper Type="LogFontWrapper">
              <Height>{logHeight}</Height>
              <Width>{logWidth}</Width>
              <Weight>{weight}</Weight>
              <Quality>1</Quality>
              <PitchAndFamily>0</PitchAndFamily>
              <FaceName>{X(face)}</FaceName>
            </LogFontWrapper>
          </FontDescriptor>
          <Color>FF000000</Color>
          <SampleValue Type="StringContents" />
          <PrintAsGraphics>False</PrintAsGraphics>
          <Geometry Type="PositionGeometry">
            <X>{Um(el.X)}</X>
            <Y>{Um(el.Y)}</Y>
          </Geometry>
          <FixedContents>{X(value)}</FixedContents>
          <Contents Type="ExtendedDataValue">
            <FixedValue Type="StringContents">
              <StringValue>{X(value)}</StringValue>
            </FixedValue>
          </Contents>
          <ScaleFactor>100</ScaleFactor>
          <ZOrder>{z}</ZOrder>
          <MergeName>{X(name)}</MergeName>
        </Item>

""";
    }

    private static string GraphicItem(NlblGraphic g, string name, int z)
    {
        // Validate the payload is base64 so a bad request can't corrupt the XML.
        _ = Convert.FromBase64String(g.Png);
        return $"""
        <Item Type="GraphicDocumentItem">
          <Id>{Guid.NewGuid()}</Id>
          <Name>{X(name)}</Name>
          <Color>FF000000</Color>
          <SampleValue Type="StringContents" />
          <PrintAsGraphics>False</PrintAsGraphics>
          <Geometry Type="RectGeometry">
            <Width>{Um(g.Width)}</Width>
            <Height>{Um(g.Height)}</Height>
            <Left>{Um(g.X)}</Left>
            <Top>{Um(g.Y)}</Top>
          </Geometry>
          <EmbeddedGraphicContents Type="BinaryContents">
            <Base64StringValue>{g.Png}</Base64StringValue>
          </EmbeddedGraphicContents>
          <ResizeMode>1</ResizeMode>
          <CropVariableGraphics>False</CropVariableGraphics>
          <ZOrder>{z}</ZOrder>
          <KeepAspectRatio>True</KeepAspectRatio>
          <MergeName>{X(name)}</MergeName>
        </Item>

""";
    }

    /// <summary>
    /// ZebraDesigner requires at least one print scenario: a label without one fails to
    /// open with "Index was out of range". The printer element is only written when known.
    /// </summary>
    private static string PrintScenario(string? printer)
    {
        var hasPrinter = !string.IsNullOrWhiteSpace(printer) && !printer.StartsWith("tcp://", StringComparison.OrdinalIgnoreCase);
        var printerXml = hasPrinter ? $"""
      <Printer Type="Printer">
        <Name>{X(printer!)}</Name>
        <DriverName>{X(printer!)}</DriverName>
      </Printer>

""" : "";
        return $"""
  <PrintScenarioCollection>
    <PrintScenarioCollection Type="PrintScenario">
      <Id>{Guid.NewGuid()}</Id>
      <Name>Print Scenario</Name>
      <SampleValue Type="StringContents" />
{printerXml}      <CutterDefinition Type="CutterDefinition">
        <CutterProcessingType>0</CutterProcessingType>
      </CutterDefinition>
      <PrintRotation>1</PrintRotation>
      <MergeName>Print Scenario</MergeName>
    </PrintScenarioCollection>
  </PrintScenarioCollection>

""";
    }

    private static void AddEntry(ZipArchive zip, string entryName, string content)
    {
        var entry = zip.CreateEntry(entryName, CompressionLevel.Optimal);
        using var s = entry.Open();
        var bytes = new UTF8Encoding(false).GetBytes(content.Replace("\r\n", "\n").Replace("\n", "\r\n"));
        s.Write(bytes);
    }

    private static string UniqueName(string name, string type, HashSet<string> used)
    {
        var baseName = new string((string.IsNullOrWhiteSpace(name) ? type : name)
            .Select(c => char.IsLetterOrDigit(c) ? c : '_').ToArray()).Trim('_');
        if (baseName.Length == 0) baseName = type;
        var candidate = baseName;
        for (var i = 2; !used.Add(candidate); i++) candidate = $"{baseName}_{i}";
        return candidate;
    }

    private static string Clean(string name)
    {
        var clean = new string(name.Select(c => c is '/' or '\\' || Path.GetInvalidFileNameChars().Contains(c) ? '_' : c).ToArray()).Trim();
        return clean.Length == 0 ? "Label" : clean;
    }

    private static long Um(double mm) => (long)Math.Round(mm * 1000);
    private static string Num(double v) => v.ToString("0.###", System.Globalization.CultureInfo.InvariantCulture);
    private static string X(string s) => SecurityElement.Escape(s) ?? "";
}
