using System.Diagnostics;
using System.Text.Json.Nodes;
using PrintFlow.Server;

var builder = WebApplication.CreateBuilder(args);

builder.Services.ConfigureHttpJsonOptions(o =>
{
    o.SerializerOptions.PropertyNamingPolicy = System.Text.Json.JsonNamingPolicy.CamelCase;
});
builder.Services.AddSingleton<SettingsStore>();
builder.Services.AddSingleton<TemplateStore>();
builder.Services.AddSingleton<HistoryStore>();
builder.Services.AddProblemDetails();
builder.Services.AddCors(o => o.AddDefaultPolicy(p => p
    .WithOrigins("https://localhost:3000")
    .AllowAnyHeader()
    .AllowAnyMethod()));
// Images are embedded as data URLs and rasters ride along with print jobs.
builder.WebHost.ConfigureKestrel(o => o.Limits.MaxRequestBodySize = 200 * 1024 * 1024);

var app = builder.Build();

// Installed copies (see installer/) register the Excel add-in for the user they run as.
if (OperatingSystem.IsWindows() && app.Configuration["PrintFlow:AddinManifest"] is { Length: > 0 } manifest)
{
    try { AddinRegistration.Register(app.Configuration["PrintFlow:AddinId"] ?? "PrintFlow", manifest); }
    catch (Exception ex) when (ex is UnauthorizedAccessException or IOException or System.Security.SecurityException)
    {
        app.Logger.LogWarning(ex, "Couldn't register the Excel add-in");
    }
}

// Turn expected failures into readable messages for the add-in.
app.Use(async (ctx, next) =>
{
    // API answers are live data; browsers mustn't cache them.
    if (ctx.Request.Path.StartsWithSegments("/api")) ctx.Response.Headers.CacheControl = "no-store";
    try { await next(); }
    catch (Exception ex) when (ex is ArgumentException or InvalidOperationException or KeyNotFoundException
                                   or IOException or UnauthorizedAccessException or System.Net.Sockets.SocketException
                                   or System.ComponentModel.Win32Exception or OperationCanceledException)
    {
        ctx.Response.StatusCode = ex is KeyNotFoundException ? 404 : 400;
        await ctx.Response.WriteAsJsonAsync(new { error = ex.Message });
    }
});
app.UseCors();
app.UseDefaultFiles();
app.UseStaticFiles();

var api = app.MapGroup("/api");

api.MapGet("/health", () => new { ok = true, version = typeof(TemplateStore).Assembly.GetName().Version?.ToString(3) ?? "1.0.0" });

// ---- templates ---------------------------------------------------------------------

api.MapGet("/templates", (TemplateStore store) => store.ListAsync());

api.MapGet("/templates/{id}", async (string id, TemplateStore store) =>
    await store.GetAsync(id) is { } t ? Results.Json(t) : Results.NotFound(new { error = "Template not found." }));

api.MapPost("/templates", async (JsonObject template, TemplateStore store) =>
{
    var (saved, notice) = await store.CreateAsync(template);
    return Results.Json(WithNotice(saved, notice));
});

api.MapPut("/templates/{id}", async (string id, JsonObject template, TemplateStore store) =>
{
    var (saved, notice) = await store.SaveAsync(id, template);
    return Results.Json(WithNotice(saved, notice));
});

api.MapDelete("/templates/{id}", async (string id, TemplateStore store) =>
{
    await store.DeleteAsync(id);
    return Results.NoContent();
});

// Saves a ZPL export of the design next to the template.
api.MapPost("/templates/{id}/zpl", async (string id, PrintRequest req, TemplateStore store) =>
{
    await store.WriteZplAsync(id, ZplBuilder.Build(req));
    return Results.NoContent();
});

// Writes the ZebraDesigner .nlbl from the add-in's texts and pre-rendered pictures.
api.MapPost("/templates/{id}/nlbl", async (string id, NlblRequest req, TemplateStore store, SettingsStore settings) =>
{
    var notice = await store.WriteNlblAsync(id, req, settings.Current.DefaultPrinter);
    return Results.Json(new { notice });
});

// Keeps an editable .nlbl of every printed label in the Printed Labels folder.
api.MapPost("/printed", (PrintedRequest req, TemplateStore store, SettingsStore settings) =>
    store.SavePrinted(req, settings.Current.PrintedLabelsFolder, settings.Current.DefaultPrinter, settings.Current.DateFormat));

// ---- PDF ---------------------------------------------------------------------------

api.MapPost("/pdf", async (PdfRequest req, TemplateStore store) =>
{
    var title = req.FileName.Length > 0 ? req.FileName : "PrintFlow labels";
    var bytes = PdfWriter.Build(req, title);
    var path = await store.SavePdfAsync(req.TemplateId, bytes, req.FileName);
    if (req.Open && OperatingSystem.IsWindows())
        Process.Start(new ProcessStartInfo(path) { UseShellExecute = true });
    return new PdfResult(path, req.Pages.Count * Math.Clamp(req.Copies, 1, 999));
});

// ---- printing ----------------------------------------------------------------------

api.MapGet("/printers", () => RawPrinter.List());

api.MapPost("/zpl", (PrintRequest req) => Results.Text(ZplBuilder.Build(req), "text/plain"));

api.MapPost("/print", async (PrintRequest req, TemplateStore store, CancellationToken ct) =>
{
    if (string.IsNullOrWhiteSpace(req.Printer)) throw new ArgumentException("Choose a printer.");
    var zpl = ZplBuilder.Build(req);
    await RawPrinter.SendAsync(req.Printer, zpl, ct);
    if (req.Template?["id"]?.GetValue<string>() is { } id)
        await store.LogAsync(id, $"Printed {req.Labels.Count} label(s) x {req.Copies} on {req.Printer}");
    return new PrintResult(req.Labels.Count, zpl.Length, req.Printer);
});

// ---- print history -----------------------------------------------------------------

api.MapGet("/history/tables", (HistoryStore h) => h.ListAsync());
api.MapPost("/history/tables", (HistoryTable t, HistoryStore h) => SaveHistoryTable(t, h, create: true));
api.MapPut("/history/tables/{id}", (string id, HistoryTable t, HistoryStore h) =>
{
    if (t.Id != id) throw new ArgumentException("History table id mismatch.");
    return SaveHistoryTable(t, h, create: false);
});
// Rewrites the table's .xlsx from the whole history.
api.MapPost("/history/tables/{id}/excel", async (string id, HistoryStore h) => await h.WriteExcelAsync(await h.GetTableAsync(id)));
api.MapPost("/history/tables/{id}/excel/open", async (string id, bool? reveal, HistoryStore h) =>
{
    if (!OperatingSystem.IsWindows()) throw new PlatformNotSupportedException();
    var table = await h.GetTableAsync(id);
    var path = h.ExcelPath(table);
    if (!File.Exists(path)) await h.WriteExcelAsync(table);
    Process.Start(reveal == true
        ? new ProcessStartInfo("explorer.exe", $"/select,\"{path}\"") { UseShellExecute = true }
        : new ProcessStartInfo(path) { UseShellExecute = true });
    return Results.NoContent();
});
api.MapDelete("/history/tables/{id}", async (string id, HistoryStore h) =>
{
    await h.DeleteTableAsync(id);
    return Results.NoContent();
});
api.MapGet("/history/tables/{id}/records", (string id, HistoryStore h) => h.RecordsAsync(id));
api.MapPost("/history/tables/{id}/records", (string id, HistoryAddRequest req, HistoryStore h) => h.AddAsync(id, req));
api.MapGet("/history/snapshots/{hash}", async (string hash, HistoryStore h) =>
    await h.GetSnapshotAsync(hash) is { } t ? Results.Json(t) : Results.NotFound(new { error = "The template this label was printed with is missing." }));

// ---- settings & folders ------------------------------------------------------------------

api.MapGet("/settings", (SettingsStore s) => s.Current);
api.MapPut("/settings", (AppSettings settings, SettingsStore s) => s.Save(settings));

api.MapPost("/folder/open/printed", (SettingsStore settings) =>
{
    if (!OperatingSystem.IsWindows()) throw new PlatformNotSupportedException();
    var dir = settings.Current.PrintedLabelsFolder;
    Directory.CreateDirectory(dir);
    Process.Start(new ProcessStartInfo("explorer.exe", $"\"{dir}\"") { UseShellExecute = true });
    return Results.NoContent();
});

api.MapPost("/folder/open", async (string? templateId, string? file, TemplateStore store) =>
{
    if (!OperatingSystem.IsWindows()) throw new PlatformNotSupportedException();
    if (file is not null && !(store.IsInside(file) && File.Exists(file)))
        throw new ArgumentException("That file isn't in the templates folder.");
    file ??= templateId is null ? null : await store.PathOfAsync(templateId);
    Process.Start(new ProcessStartInfo("explorer.exe", file is null ? $"\"{store.RootFolder}\"" : $"/select,\"{file}\"")
    {
        UseShellExecute = true,
    });
    return Results.NoContent();
});

// Unknown API routes are errors, not the add-in's page.
app.MapFallback("/api/{**rest}", () => Results.NotFound(new { error = "This PrintFlow service doesn't support that request. Restart it to update." }));
app.MapFallbackToFile("index.html");
// Read before Run: after a failed start the host is disposed and app.Environment throws.
var isDevelopment = app.Environment.IsDevelopment();
try
{
    app.Run();
}
catch (Exception ex) when (!isDevelopment)
{
    // The installed service has no console; leave a note (e.g. "port already in use" when it's already running).
    var dir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "PrintFlow");
    Directory.CreateDirectory(dir);
    File.AppendAllText(Path.Combine(dir, "service.log"), $"{DateTime.Now:yyyy-MM-dd HH:mm:ss}\t{ex}{Environment.NewLine}");
    throw;
}

// Saves a history table and writes its Excel file straight away, so it exists before the first print.
static async Task<IResult> SaveHistoryTable(HistoryTable t, HistoryStore h, bool create)
{
    var saved = await h.SaveTableAsync(t, create);
    saved.ExcelFilePath = h.ExcelPath(saved);
    string? notice = null;
    if (saved.SaveExcelFile)
    {
        try { notice = (await h.WriteExcelAsync(saved)).Notice; }
        catch (Exception ex) when (ex is UnauthorizedAccessException or ArgumentException or NotSupportedException)
        {
            notice = $"Saved, but the Excel file couldn't be written: {ex.Message}";
        }
    }
    return Results.Json(new { table = saved, notice });
}

static JsonObject WithNotice(JsonObject template, string? notice)
{
    var copy = (JsonObject)template.DeepClone();
    if (notice is not null) copy["notice"] = notice;
    return copy;
}
