// Label model shared by the editor, the Excel data resolver and the C# server.
// All geometry is stored in millimetres; the UI displays centimetres.

export type ElementType = "text" | "line" | "rect" | "ellipse" | "pen" | "image" | "barcode";
export type Tool = ElementType | "move";

export type DataSource =
  | { kind: "fixed"; value: string }
  | { kind: "linked"; ref: string }
  | { kind: "counter"; mode: "increment" | "decrement"; start: number; step: number; padding: number }
  | { kind: "date"; format: string; offsetDays: number }
  /** Asked for in the print dialog; `value` is the answer filled in to start with. */
  | { kind: "input"; prompt: string; value: string };

export type DataKind = DataSource["kind"];

export type StrokeStyle = "solid" | "dashed" | "dotted";
export type TextAlign = "left" | "center" | "right" | "justify";

export interface Stroke {
  strokeWidth: number; // pt
  strokeStyle: StrokeStyle;
  strokeColor: string;
}

interface BaseElement {
  id: string;
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number; // degrees, clockwise
  keepAspect: boolean;
  /** Objects sharing a groupId are selected and moved together (editor-only). */
  groupId?: string;
}

export interface TextElement extends BaseElement {
  type: "text";
  source: DataSource;
  prefix: string;
  fontFamily: string;
  fontSize: number; // pt
  color: string;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  strikethrough: boolean;
  align: TextAlign;
  lineSpacing: number; // extra pt between lines
  charSpacing: number; // pt
  wrap: boolean;
  /** True once the user sizes the box; otherwise it grows to fit the text. */
  fixedSize?: boolean;
}

/** Lines store points relative to (x, y), in mm, as [x0, y0, x1, y1]. */
export interface LineElement extends BaseElement, Stroke {
  type: "line";
  points: number[];
}

/** A Bézier anchor. Handles are offsets from the anchor (mm); zero handles = sharp corner. */
export interface PathNode {
  x: number;
  y: number;
  inX: number;
  inY: number;
  outX: number;
  outY: number;
}

export interface PenElement extends BaseElement, Stroke {
  type: "pen";
  nodes: PathNode[]; // relative to (x, y)
  closed: boolean;
  fillColor: string | null;
}

export interface RectElement extends BaseElement, Stroke {
  type: "rect";
  fillColor: string | null;
  cornerRadius: number; // mm
}

export interface EllipseElement extends BaseElement, Stroke {
  type: "ellipse";
  fillColor: string | null;
}

export interface ImageElement extends BaseElement {
  type: "image";
  src: string; // data URL
  threshold: number; // 0-255, used when converting to 1-bit for the printer
}

export type Symbology =
  | "code128" | "code39" | "ean13" | "ean8" | "upca" | "upce" | "itf14"
  | "gs1-128" | "databaromni" | "databarstacked" | "databarstackedomni" | "databarlimited"
  | "databarexpanded" | "databarexpandedstacked" | "databartruncated"
  | "qrcode" | "datamatrix" | "pdf417"
  | "gs1datamatrix" | "gs1qrcode" | "gs1dlqrcode" | "gs1dldatamatrix" | "gs1dotcode";

/** One Application Identifier in a GS1 barcode, with its own data source. */
export interface Gs1Field {
  id: string;
  ai: string;
  source: DataSource;
  prefix: string; // fixed text before the value, e.g. a GS1 company prefix
  autoCheckDigit: boolean;
}

export interface BarcodeElement extends BaseElement {
  type: "barcode";
  source: DataSource; // used by non-GS1 symbologies
  symbology: Symbology;
  ais: Gs1Field[]; // used by GS1 symbologies
  dlDomain: string; // GS1 Digital Link resolver
  showText: boolean;
  color: string;
}

export type LabelElement =
  | TextElement
  | LineElement
  | PenElement
  | RectElement
  | EllipseElement
  | ImageElement
  | BarcodeElement;

export interface TemplateOptions {
  saveNlbl: boolean;
  saveLogs: boolean;
}

export interface LabelTemplate {
  id: string;
  name: string;
  widthMm: number;
  heightMm: number;
  elements: LabelElement[];
  options: TemplateOptions;
  printer?: string;
  dpi: number;
  /** History table every printed label is recorded in. */
  history?: TemplateHistory;
  createdAt: string;
  updatedAt: string;
}

/**
 * Where a template's prints are recorded. `columns` maps a history column id to its
 * source: "field:<elementId>", an Excel ref such as "Orders[Batch]", or "-" for empty.
 * Columns without an entry are matched by name.
 */
export interface TemplateHistory {
  tableId: string;
  columns: Record<string, string>;
  /** This template's value for each "text" and "number" column, by column id. */
  values?: Record<string, string>;
}

export type HistoryColumnKind = "data" | "printedAt" | "date" | "time" | "template" | "printer" | "copies" | "user" | "reprint" | "text" | "number";

export interface HistoryColumn {
  id: string;
  name: string;
  kind: HistoryColumnKind;
}

export interface HistoryTable {
  id: string;
  name: string;
  columns: HistoryColumn[];
  /** Keep an .xlsx with the whole history at `excelFile` (blank: History\{name}.xlsx). */
  saveExcelFile: boolean;
  excelFile: string;
  /** Also add rows to a table in the workbook that's open when printing. */
  appendToExcel: boolean;
  excelSheet: string;
  excelTable: string;
  createdAt: string;
  recordCount: number;
  lastPrintedAt: string | null;
  /** Where the .xlsx actually goes (filled in by the service). */
  excelFilePath?: string | null;
}

/** One printed label, as stored by the server. */
export interface HistoryRecord {
  id: string;
  printedAt: string; // "yyyy-MM-dd HH:mm:ss", local time
  user: string;
  templateId: string;
  templateName: string;
  snapshot: string;
  printer: string;
  dpi: number;
  copies: number;
  reprintOf?: string | null;
  values: Record<string, string>;
  elements: Record<string, string>;
}

export interface TemplateSummary {
  id: string;
  name: string;
  widthMm: number;
  heightMm: number;
  updatedAt: string;
  hasNlbl: boolean;
}

/**
 * Fonts installed with Windows, so the editor, ZebraDesigner and the printer
 * driver all render the same glyphs. Web fonts (e.g. Inter) would only exist
 * in the editor.
 */
export const FONT_FAMILIES = [
  "Zebra 0 (printer font)",
  "Arial",
  "Arial Narrow",
  "Calibri",
  "Segoe UI",
  "Verdana",
  "Tahoma",
  "Times New Roman",
  "Courier New",
];
/** Fonts used by earlier versions that aren't installed on Windows. */
const FONT_REPLACEMENTS: Record<string, string> = { Inter: "Arial", "Myriad Pro": "Arial" };
export const PRINTER_FONT = FONT_FAMILIES[0];

export interface SymbologyInfo {
  value: Symbology;
  label: string;
  group: "GS1 linear" | "GS1 2D" | "Retail (EAN/UPC)" | "Other";
  twoD: boolean;
  gs1: boolean; // data is built from Application Identifiers
  hint?: string;
}

export const SYMBOLOGIES: SymbologyInfo[] = [
  { value: "gs1-128", label: "GS1-128", group: "GS1 linear", twoD: false, gs1: true, hint: "Logistics labels: SSCC, GTIN, batch, dates, weights." },
  { value: "databaromni", label: "GS1 DataBar Omnidirectional", group: "GS1 linear", twoD: false, gs1: true, hint: "GTIN (01) only." },
  { value: "databartruncated", label: "GS1 DataBar Truncated", group: "GS1 linear", twoD: false, gs1: true, hint: "GTIN (01) only." },
  { value: "databarstacked", label: "GS1 DataBar Stacked", group: "GS1 linear", twoD: false, gs1: true, hint: "GTIN (01) only." },
  { value: "databarstackedomni", label: "GS1 DataBar Stacked Omnidirectional", group: "GS1 linear", twoD: false, gs1: true, hint: "GTIN (01) only." },
  { value: "databarlimited", label: "GS1 DataBar Limited", group: "GS1 linear", twoD: false, gs1: true, hint: "GTIN (01) starting with 0 or 1." },
  { value: "databarexpanded", label: "GS1 DataBar Expanded", group: "GS1 linear", twoD: false, gs1: true, hint: "Fresh foods: GTIN plus weight, price, dates." },
  { value: "databarexpandedstacked", label: "GS1 DataBar Expanded Stacked", group: "GS1 linear", twoD: false, gs1: true },
  { value: "gs1datamatrix", label: "GS1 DataMatrix", group: "GS1 2D", twoD: true, gs1: true, hint: "Healthcare / UDI and small items." },
  { value: "gs1qrcode", label: "GS1 QR Code", group: "GS1 2D", twoD: true, gs1: true },
  { value: "gs1dlqrcode", label: "GS1 Digital Link QR", group: "GS1 2D", twoD: true, gs1: true, hint: "Web URI that scanners and phones both understand." },
  { value: "gs1dldatamatrix", label: "GS1 Digital Link DataMatrix", group: "GS1 2D", twoD: true, gs1: true },
  { value: "gs1dotcode", label: "GS1 DotCode", group: "GS1 2D", twoD: true, gs1: true, hint: "High-speed printing on cases." },
  { value: "ean13", label: "EAN-13", group: "Retail (EAN/UPC)", twoD: false, gs1: false, hint: "12 digits (check digit added) or 13." },
  { value: "ean8", label: "EAN-8", group: "Retail (EAN/UPC)", twoD: false, gs1: false, hint: "7 digits (check digit added) or 8." },
  { value: "upca", label: "UPC-A", group: "Retail (EAN/UPC)", twoD: false, gs1: false, hint: "11 digits (check digit added) or 12." },
  { value: "upce", label: "UPC-E", group: "Retail (EAN/UPC)", twoD: false, gs1: false, hint: "7 digits (check digit added) or 8." },
  { value: "itf14", label: "ITF-14", group: "Retail (EAN/UPC)", twoD: false, gs1: false, hint: "Outer cases: 13 digits (check digit added) or 14." },
  { value: "code128", label: "Code 128", group: "Other", twoD: false, gs1: false },
  { value: "code39", label: "Code 39", group: "Other", twoD: false, gs1: false },
  { value: "qrcode", label: "QR Code", group: "Other", twoD: true, gs1: false },
  { value: "datamatrix", label: "Data Matrix", group: "Other", twoD: true, gs1: false },
  { value: "pdf417", label: "PDF417", group: "Other", twoD: true, gs1: false },
];

export const symbologyInfo = (s: Symbology) => SYMBOLOGIES.find((x) => x.value === s) ?? SYMBOLOGIES[0];

export function newGs1Field(ai: string): Gs1Field {
  const dateAi = ["11", "12", "13", "15", "16", "17", "7006"].includes(ai);
  return {
    id: uid(), ai, prefix: "", autoCheckDigit: true,
    source: dateAi ? { kind: "date", format: "yyMMdd", offsetDays: 0 } : { kind: "fixed", value: "" },
  };
}

export const uid = () =>
  (crypto.randomUUID?.() ?? Math.random().toString(36).slice(2) + Date.now().toString(36)).slice(0, 12);

const defaultStroke: Stroke = { strokeWidth: 1, strokeStyle: "solid", strokeColor: "#000000" };

/** Builds a new element of the given type with sensible defaults at (x, y). */
export function createElement(type: ElementType, x: number, y: number, count: number): LabelElement {
  const base = { id: uid(), x, y, rotation: 0, keepAspect: false };
  const name = (n: string) => `${n} ${count + 1}`;
  switch (type) {
    case "text":
      return {
        ...base, type, name: name("Text"), width: 50, height: 7,
        source: { kind: "fixed", value: "Text" }, prefix: "",
        fontFamily: "Arial", fontSize: 14, color: "#000000",
        bold: false, italic: false, underline: false, strikethrough: false,
        align: "left", lineSpacing: 0, charSpacing: 0, wrap: false,
      };
    case "line":
      return { ...base, ...defaultStroke, type, name: name("Line"), width: 30, height: 0, points: [0, 0, 30, 0] };
    case "pen":
      return { ...base, ...defaultStroke, type, name: name("Path"), width: 0, height: 0, nodes: [], closed: false, fillColor: null };
    case "rect":
      return { ...base, ...defaultStroke, type, name: name("Rectangle"), width: 30, height: 15, fillColor: null, cornerRadius: 0 };
    case "ellipse":
      return { ...base, ...defaultStroke, type, name: name("Ellipse"), width: 20, height: 20, fillColor: null };
    case "image":
      return { ...base, type, name: name("Image"), width: 30, height: 20, src: "", threshold: 128, keepAspect: true };
    case "barcode":
      return {
        ...base, type, name: name("Barcode"), width: 50, height: 15,
        source: { kind: "fixed", value: "123456789012" }, symbology: "code128", showText: true, color: "#000000",
        ais: [], dlDomain: "https://id.gs1.org",
      };
  }
}

export function newTemplate(name: string, widthMm: number, heightMm: number, options: TemplateOptions): LabelTemplate {
  const now = new Date().toISOString();
  return { id: uid(), name, widthMm, heightMm, elements: [], options, dpi: 203, createdAt: now, updatedAt: now };
}

export const PT_TO_MM = 25.4 / 72;
export const hasSource = (el: LabelElement): el is TextElement | BarcodeElement =>
  el.type === "text" || el.type === "barcode";

/** Upgrades elements saved by older versions (freehand pen points, barcodes without GS1 fields). */
export function migrateElement(el: LabelElement): LabelElement {
  const raw = el as LabelElement & { points?: number[] };
  if (raw.type === "pen" && !raw.nodes) {
    const pts = raw.points ?? [];
    const nodes: PathNode[] = [];
    for (let i = 0; i + 1 < pts.length; i += 2) nodes.push({ x: pts[i], y: pts[i + 1], inX: 0, inY: 0, outX: 0, outY: 0 });
    return { ...raw, nodes, closed: false, fillColor: null } as PenElement;
  }
  if (raw.type === "text" && FONT_REPLACEMENTS[raw.fontFamily]) {
    return { ...raw, fontFamily: FONT_REPLACEMENTS[raw.fontFamily] };
  }
  if (raw.type === "barcode" && !raw.ais) {
    return { ...raw, ais: [], dlDomain: "https://id.gs1.org" } as BarcodeElement;
  }
  return el;
}
