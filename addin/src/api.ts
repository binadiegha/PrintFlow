// Client for PrintFlow.Server (C#). In development Vite proxies /api to it.

import type { HistoryRecord, HistoryTable, LabelTemplate, TemplateSummary } from "./model";
import type { NlblText } from "./render/nlbl";
import type { NlblGraphic, PdfRequest, PrintRequest } from "./render/printJob";

export interface PrinterInfo {
  name: string;
  isDefault: boolean;
}

export interface Settings {
  templatesFolder: string;
  printedLabelsFolder: string;
  defaultPrinter: string;
  defaultDpi: number;
  /** How dates are shown and named: "uk", "us", "eu" or "iso". */
  dateFormat: string;
}

export interface PrintResult {
  labels: number;
  bytes: number;
  printer: string;
}

/** One printed label kept as an .nlbl: its row's content and the value that names the file. */
export interface PrintedCopy {
  label: string;
  texts: NlblText[];
  graphics: NlblGraphic[];
}

/** One printed label for the history: data column values and what each object printed. */
export interface HistoryLabel {
  values: Record<string, string>;
  elements: Record<string, string>;
  reprintOf?: string;
}

export interface HistoryAdd {
  /** The template as printed; reprints pass the record's snapshot instead. */
  template?: LabelTemplate;
  snapshot?: string;
  printer: string;
  dpi: number;
  copies: number;
  labels: HistoryLabel[];
}

/** A saved template, plus a note when the .nlbl couldn't be written. */
export type Saved = LabelTemplate & { notice?: string };

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      // API answers are live data; never reuse a cached one.
      cache: "no-store",
      ...init,
      headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
    });
  } catch {
    throw new Error("Can't reach the PrintFlow service. Start it with `dotnet run` in server/PrintFlow.Server.");
  }
  if (!res.ok) {
    // Older services answer only GET for routes they don't know.
    if (res.status === 405) throw new Error("The PrintFlow service is out of date. Restart it to use this feature.");
    const body = await res.text();
    let msg = body;
    try {
      const j = JSON.parse(body);
      msg = j.detail ?? j.title ?? j.error ?? body;
    } catch {
      /* plain text */
    }
    throw new Error(msg || `${res.status} ${res.statusText}`);
  }
  const type = res.headers.get("content-type") ?? "";
  // An older service answers routes it doesn't know with the add-in page.
  if (type.includes("text/html")) throw new Error("The PrintFlow service is out of date. Restart it to use this feature.");
  return (type.includes("json") ? res.json() : res.text()) as Promise<T>;
}

const json = (body: unknown) => JSON.stringify(body);

export const api = {
  health: () => call<{ ok: boolean; version: string }>("/health"),
  listTemplates: () => call<TemplateSummary[]>("/templates"),
  getTemplate: (id: string) => call<LabelTemplate>(`/templates/${id}`),
  createTemplate: (t: LabelTemplate) => call<Saved>("/templates", { method: "POST", body: json(t) }),
  saveTemplate: (t: LabelTemplate) => call<Saved>(`/templates/${t.id}`, { method: "PUT", body: json(t) }),
  exportNlbl: (id: string, req: { texts: NlblText[]; graphics: NlblGraphic[] }) =>
    call<{ notice: string | null }>(`/templates/${id}/nlbl`, { method: "POST", body: json(req) }),
  savePrinted: (req: { template: LabelTemplate; note: string; copies: PrintedCopy[] }) =>
    call<{ folder: string; files: string[] }>("/printed", { method: "POST", body: json(req) }),
  savePdf: (req: PdfRequest) => call<{ path: string; pages: number }>("/pdf", { method: "POST", body: json(req) }),
  showFile: (file: string) => call<void>(`/folder/open?file=${encodeURIComponent(file)}`, { method: "POST" }),
  exportZpl: (id: string, req: PrintRequest) => call<void>(`/templates/${id}/zpl`, { method: "POST", body: json(req) }),
  deleteTemplate: (id: string) => call<void>(`/templates/${id}`, { method: "DELETE" }),
  openPrintedFolder: () => call<void>("/folder/open/printed", { method: "POST" }),
  openFolder: (id?: string) => call<void>(`/folder/open${id ? `?templateId=${id}` : ""}`, { method: "POST" }),
  printers: () => call<PrinterInfo[]>("/printers"),
  print: (req: PrintRequest) => call<PrintResult>("/print", { method: "POST", body: json(req) }),
  zpl: (req: PrintRequest) => call<string>("/zpl", { method: "POST", body: json(req) }),
  historyTables: () => call<HistoryTable[]>("/history/tables"),
  createHistoryTable: (t: HistoryTable) =>
    call<{ table: HistoryTable; notice: string | null }>("/history/tables", { method: "POST", body: json(t) }),
  saveHistoryTable: (t: HistoryTable) =>
    call<{ table: HistoryTable; notice: string | null }>(`/history/tables/${t.id}`, { method: "PUT", body: json(t) }),
  writeHistoryExcel: (id: string) => call<{ path: string; notice: string | null }>(`/history/tables/${id}/excel`, { method: "POST" }),
  openHistoryExcel: (id: string, reveal = false) =>
    call<void>(`/history/tables/${id}/excel/open${reveal ? "?reveal=true" : ""}`, { method: "POST" }),
  deleteHistoryTable: (id: string) => call<void>(`/history/tables/${id}`, { method: "DELETE" }),
  historyRecords: (id: string) => call<HistoryRecord[]>(`/history/tables/${id}/records`),
  addHistory: (id: string, req: HistoryAdd) =>
    call<{ records: HistoryRecord[]; excelFile: string | null; notice: string | null }>(`/history/tables/${id}/records`, { method: "POST", body: json(req) }),
  historySnapshot: (hash: string) => call<LabelTemplate>(`/history/snapshots/${hash}`),
  getSettings: () => call<Settings>("/settings"),
  saveSettings: (s: Settings) => call<Settings>("/settings", { method: "PUT", body: json(s) }),
};
