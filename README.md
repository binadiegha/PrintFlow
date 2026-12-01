# PrintFlow v1.0.1: label designer for Excel

PrintFlow is an Excel add-in for designing labels, linking them to workbook data and printing them on Zebra printers.

```
addin/    Office add-in: React + TypeScript (Vite), Konva canvas, bwip-js barcodes
server/   PrintFlow.Server: ASP.NET Core (.NET 8) — template files, ZPL, printing
```

## Running it (development)

You need Node 20+, the .NET 8 SDK and Excel for Windows (desktop or Microsoft 365).

1. Install the add-in's dependencies and trust the localhost HTTPS certificate. Office only loads HTTPS add-ins.
   ```bash
   cd addin && npm install && npm run certs
   ```
2. Start the C# service. It listens on http://localhost:5280.
   ```bash
   dotnet run --project server/PrintFlow.Server
   ```
3. Start the add-in dev server and sideload it into Excel.
   ```bash
   cd addin && npm run dev
   ```
   ```bash
   cd addin && npm start
   ```
   `npm start` opens Excel with the add-in sideloaded. You'll find **Label Designer** in the PrintFlow group on the Home tab. Vite proxies `/api` to the C# service.

Office caches add-in icons and labels. `start.cmd` clears that cache (`%LOCALAPPDATA%\Microsoft\Office\16.0\Wef`) whenever Excel is closed, so ribbon changes show up on the next launch.

The UI also runs in a normal browser at https://localhost:3000. Excel data linking shows placeholders there.

## How it works

### Screens
Splash → Templates (empty state or list) → Create Template (title, size, *Save .nlbl template*, *Save log files*) → Editor.
The ☰ menu gives you: Templates, New template, History, Open templates folder, Open printed labels folder, Settings. In the editor it also has **Save** (Ctrl+S) and **Save as…**. Save as stores the current design, including unsaved edits, as a new template and opens it; the original stays as it was last saved. The header shows **Back to templates**, **Print**, and an *Unsaved* marker when there are changes to save.

### Editor
- **Tools:** Text, Line, Rectangle, Ellipse, Pen, Move, Image, Barcode.
  - Text, Barcode and Image: click on the label.
  - Line, Rectangle and Ellipse: drag.
  - Pen (Bézier): click for a corner anchor, click-and-drag for a smooth anchor, click the first anchor to close the path, and press Enter, Esc or double-click to finish. Backspace removes the last anchor while drawing.
  - Editing a selected path: drag anchors and handles, Alt-drag a handle to break the symmetry, double-click an anchor to switch between corner and smooth, Delete removes the selected anchor. Closed paths can be filled.
  - Shortcuts: T, L, R, E, P, V, I, B.
- **Tabs:**
  - Text and barcodes: **Source / Style / Position**.
  - Shapes: **Style / Position**.
  - Images: **Image / Position**.
  - With nothing selected, the panel shows label settings and the object list.
- **Data sources:**
  - *Fixed Data*
  - *Linked Data*, which accepts `Table1[Column]`, `Sheet1!B` / `B:B`, `A1` or a named range. **Use selected cell / column** fills this in from your Excel selection.
  - *Counter*: increment or decrement, with a step and leading zeros.
  - *Date*: a format plus a day offset.
  - *Typed when printing*: the print dialog asks a question (e.g. "Batch No") and prints your answer on every label of that print. You can set a value that's filled in to start with. Fields with the same question share one answer, so a text and a barcode both showing the batch only need typing once. Printing waits until every question is answered.
  - Text sources can have a prefix, such as "Delivery Date: ".
- **Barcodes:**
  - *GS1:* GS1-128, every GS1 DataBar variant (Omni, Truncated, Stacked, Stacked Omni, Limited, Expanded, Expanded Stacked), GS1 DataMatrix, GS1 QR, GS1 Digital Link (QR and DataMatrix) and GS1 DotCode.
  - *Retail:* EAN-13, EAN-8, UPC-A, UPC-E and ITF-14.
  - *Other:* Code 128, Code 39, QR, Data Matrix and PDF417.
  - GS1 symbols are built from **Application Identifiers**. Each AI gets its own data source (fixed, linked, counter or date) and an optional fixed prefix, such as a company prefix for SSCC serials.
  - Check digits are added automatically. Each AI is checked for length, character set and dates, and the whole symbol is linted against the GS1 rules (BWIPP).
  - The Style tab shows the bar width (X-dimension) at 203 and 300 dpi, compared with the GS1 minimum.
- **Selecting:** tools stay active until you pick another one. With the Move tool, drag on empty space to select an area; Shift- or Ctrl-click adds or removes objects; Ctrl+A selects everything. With several objects selected, you can change their style together (for example the font size of several texts), align them, distribute them, or move them as a group. Resizing the selection from a corner scales everything proportionally, including font sizes, in one undo step.
- **Aligning:** with the Move tool, a bar at the top of the canvas aligns the selection left, centre, right, top, middle or bottom, and distributes 3+ objects. A single object aligns to the label; several align to each other, or to the label with *to label* ticked.
- **Grouping:** Ctrl+G (or *Group* in the alignment bar or panel) groups the selected objects, and Ctrl+Shift+G ungroups them. Clicking any member selects the whole group, which then moves, resizes, aligns and styles as one. Double-click a member to edit just that object. Duplicating a group makes a new group. Groups exist only in the editor and don't affect printing or exports.
- **Smart guides:** dragging snaps objects to the label's edges and centre and to other objects' edges and centres, with pink guide lines. Hold Alt to move without snapping.
- **Text boxes** grow with their text until you set a width or height (or drag a handle). After that the box keeps its size and the text wraps inside it. Tick *Auto-size* to go back.
- **Live data:** linked fields preview the Excel row the cursor is on, and update as you move between rows.
- **Editing:** undo/redo (Ctrl+Z / Ctrl+Y), Ctrl+S to save, Ctrl+D to duplicate, Delete to remove, arrow keys to nudge (Shift for a bigger step), plus z-order buttons.

### Printing
**Print** asks which printer, resolution and copies to use, and which rows to print: the active row, the selected rows or every row of a table. It shows a preview built from the first row's real data.

- Each row prints one label. Linked values are read from the cells' *displayed* text.
- *Copies per label*: when the label has a counter, every copy is printed as its own label, and the counter goes up on each copy starting from its initial value (2 rows × 3 copies = 6 labels: 1, 2, 3 for the first row, then 4, 5, 6). Each copy is saved to Printed Labels and the history separately. Labels without a counter let the printer repeat them.
- The service sends ZPL to the Windows queue as RAW data. You can also send to `tcp://printer-ip:9100`.
- **Copy ZPL** puts the generated ZPL on the clipboard so you can check it without printing.
- Objects the printer can draw itself are sent as native ZPL:
  - text in the *Zebra 0 (printer font)*
  - boxes, lines and ellipses
  - Code 128 / 39, GS1-128 (ZPL mode D), EAN-13, UPC-A, QR and Data Matrix barcodes
- Everything else is converted to a 1-bit graphic at the printer's DPI, so it prints the way it looks in the editor. That covers other fonts, italic or underlined text, odd rotations, paths, images and the remaining barcode types. Barcode graphics use a whole number of dots per module, so they scan just as well as native ones.
- Printing stops with a clear message if a barcode box is too narrow for its data at the chosen DPI.
- **PDF file:** the dialog's second tab saves one page per label, exactly as the label printer would print it (1-bit, 203/300/600 dpi), to `Templates\PDF\`. It can open the PDF straight away so you can print it on any printer.

### Printed Labels
Every print, and every Save PDF, also keeps an editable `.nlbl` of each printed label, holding that row's data:

```
Printed Labels\2026\October\18.10.2026 [column value] - [your text].nlbl
```

- In the print dialog, *Name files by* chooses what names each file:
  - **any Excel table column** in the workbook, used on the label or not, or
  - **one of the label's own fields**, using exactly what was printed (handy for fixed-text labels).

  It defaults to a Product/Description-style column. *Add to name* is free text. Both are remembered per template.
- Untick *Save a copy…* to skip it for a print.
- A name that already exists gets " (2)", " (3)" and so on. Characters Windows can't use in file names (like `/`) become `_`.
- The base folder defaults to `Documents\PrintFlow\Printed Labels`, and you can change it in Settings.

### History
**☰ → History** keeps a record of every label printed, in as many history tables as you like.

- **History tables:** create one with the **+** button and choose its columns. *Label data* columns take their value from the label; the other column types are filled in from the print: date & time, date, time, template, printer, copies, Windows user, and whether it was a reprint. *Add fields from a template…* adds a column for each text and barcode object of a template.
- **Templates:** pick the table under **History** in the label settings (or when creating the template). Each *Label data* column is matched to the label object with the same name, then to an Excel table column with the same name; you can choose a different field or Excel column per template. Every print and every Save PDF adds one record per label.
- **Reprint:** select records on the History page and press **Reprint**. Labels print exactly as they were printed, with the same data and the same version of the design, even if the template has changed or been deleted since. Reprints are recorded too.
- **Excel file:** each history table keeps an .xlsx with its whole history. Choose where in the table's settings: a full file path, or a folder (the file is named after the table). Leave it blank for `Templates\History\{Name}.xlsx`. The history sheet is rewritten after every print and other sheets in the file are kept. If the file is open in Excel, PrintFlow says so and catches up on the next print. **Open Excel file** and **Show in folder** are on the History page.
- **Open workbook (optional):** a history table can also add rows to a table in the workbook that's open when printing (default sheet *History - Name*, table *History_Name*). **Write to this workbook** on the History page rewrites that table with the whole history.
- **Lists:** Templates and History have search and pages of 25, 50 or 100 rows (remembered).

History is stored in the templates folder:

| File | What it is |
|---|---|
| `History/{id}.table.json` | A history table: its name, columns and Excel target |
| `History/{id}.records.jsonl` | Its records, one printed label per line |
| `History/snapshots/*.json` | Templates as they were printed, used for reprints |

### Files
Templates are saved in the templates folder. The default is `Documents\PrintFlow\Templates`, and you can change it in Settings.

| File | What it is |
|---|---|
| `Name.pflabel.json` | The PrintFlow template, which the editor loads |
| `Name.zpl` | ZPL export of the design, rewritten on every save (linked data appears as `{ref}`) |
| `Name.nlbl` | ZebraDesigner label, rewritten on every save (see below) |
| `PDF/*.pdf` | Labels saved from the print dialog |
| `Logs/Name.log` | Create, save and print history, when *Save log files* is on |

Deleted templates are moved to `.deleted/`. Settings are stored in `%APPDATA%\PrintFlow\settings.json`.

## About `.nlbl` files

When *Save .nlbl template* is on, every save writes `Name.nlbl`. The file opens and can be edited in ZebraDesigner 3, including the Essentials edition.

- **Text** becomes editable ZebraDesigner text objects at the same position, font and size.
  - Only fonts installed in Windows are offered, so the editor, ZebraDesigner and the printer all draw the same glyphs.
  - Wrapped text is exported with explicit line breaks, because ZebraDesigner text objects size themselves.
- **Linked data** is filled in from the Excel row the cursor is on when you save. Outside Excel it appears as `{Table[Column]}`.
- **Printer and page width** come from the template's *Printer* setting, or else a Zebra printer matching the template's DPI. ZebraDesigner clamps a label to its printer's print width, so pick a printer wide enough for the label.
- **Shapes, paths, images, barcodes, and rotated or styled text** are exported as positioned pictures. You can move and resize them, but barcode data can't be edited in ZebraDesigner yet.
- **Edits made in ZebraDesigner are kept.** ZebraDesigner saves labels encrypted, and PrintFlow never overwrites an encrypted `.nlbl`. Delete or rename the file to export from PrintFlow again.

Format notes (in `NlblWriter.cs`): text uses `PositionGeometry` with `X`/`Y`, pictures use `RectGeometry` with `Left`/`Top`/`Width`/`Height`, all in micrometres. Every label needs a print scenario, or ZebraDesigner fails to open it.

## Installer (Windows)

```bash
powershell -ExecutionPolicy Bypass -File installer/build.ps1 -Version 1.0.0
```

This builds `installer/output/PrintFlowSetup-1.0.0.exe` (about 35 MB). You need Node, the .NET 8 SDK and [Inno Setup 6](https://jrsoftware.org/isinfo.php) to build it. Target PCs need nothing extra: .NET is bundled.

Running the setup (it asks for administrator rights):
- installs PrintFlow to `Program Files\PrintFlow` and starts it on `https://localhost:5281`;
- starts it hidden at every Windows sign-in, as that user. It isn't a Windows Service, because it needs the user's printers and Documents folder and has to open Excel and Explorer windows;
- creates a certificate that is valid only for `localhost` and trusts it on that PC, because Excel only loads add-ins over HTTPS;
- registers the Excel add-in for each user when PrintFlow starts. Restart Excel after installing; PrintFlow is on the Home tab.

**Tray icon** (`PrintFlow.Tray.exe`). This is what starts at sign-in, and it starts the service. Its dot shows the status: green means running, amber starting, red stopped unexpectedly or not responding, and grey stopped by you. Right-click it to Start, Stop or Restart the service, or to open the templates folder. Double-click it, or open **PrintFlow** from the Start menu, for the status window, which shows the address, how long it has been running, the version, whether the Excel add-in and certificate are set up, the templates folder, the last problem from the log, and Start / Stop / Restart / Open log buttons. If the service stops by itself, the tray shows a notification. Closing the window keeps the tray running; **Exit** asks whether to stop the service too. For scripts: `PrintFlow.Tray.exe --start`, `--stop` or `--restart`.

The installed copy uses its own add-in ID and port, so it can run next to the development setup (ports 5280/3000).
Uninstalling removes the program, the startup entry, the certificate and the current user's add-in registration. Each user's templates, history and settings are kept.
If PrintFlow can't start (for example when it's already running), the reason is written to `%LOCALAPPDATA%\PrintFlow\service.log`.

## Production notes
- `npm run build` outputs the add-in into `server/PrintFlow.Server/wwwroot`, so one HTTPS-hosted service can serve both the UI and the API. Update the URLs in `manifest.xml` to match.
- The service is Windows-only for printer queues. `tcp://` printing works anywhere.
