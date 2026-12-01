// Print history: which value each history column gets, recording prints, and the
// Excel table each history table is mirrored to.

import { api, type HistoryLabel } from "../api";
import { toast } from "../components/Toast";
import type { HistoryColumn, HistoryColumnKind, HistoryRecord, HistoryTable, LabelTemplate } from "../model";
import { excelDateFormat, formatStamp } from "./dates";
import { writeTableRows, type SheetColumn } from "./excel";
import { FROZEN, elementValue, resolveSource, type LinkedValues } from "./values";

export const COLUMN_KINDS: { value: HistoryColumnKind; label: string }[] = [
  { value: "data", label: "Label data" },
  { value: "printedAt", label: "Printed at (date & time)" },
  { value: "date", label: "Print date" },
  { value: "time", label: "Print time" },
  { value: "template", label: "Template" },
  { value: "printer", label: "Printer" },
  { value: "copies", label: "Copies" },
  { value: "user", label: "Windows user" },
  { value: "reprint", label: "Reprint" },
  { value: "text", label: "Text" },
  { value: "number", label: "Number" },
];

export const kindLabel = (k: HistoryColumnKind) => COLUMN_KINDS.find((x) => x.value === k)?.label ?? k;

/** Prefix of a "label field" source (vs an Excel column ref). */
export const FIELD = "field:";
/** Source meaning "leave this column empty for this template". */
export const NONE = "-";

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** Columns for a new table: when it was printed, by whom and how, plus room for label data. */
export function defaultColumns(newId: () => string): HistoryColumn[] {
  return (["printedAt", "template", "printer", "copies", "user"] as HistoryColumnKind[])
    .map((kind) => ({ id: newId(), kind, name: kindLabel(kind).replace(/ \(.*\)$/, "") }));
}

/**
 * Where a data column's value comes from for this template: the explicit choice, else a
 * label object with the same name, else an Excel table column with the same name.
 */
export function columnSource(tpl: LabelTemplate, col: HistoryColumn, excelColumns: string[]): string {
  const chosen = tpl.history?.columns[col.id];
  if (chosen) return chosen;
  return autoSource(tpl, col, excelColumns);
}

export function autoSource(tpl: LabelTemplate, col: HistoryColumn, excelColumns: string[]): string {
  const el = tpl.elements.find((e) => (e.type === "text" || e.type === "barcode") && same(e.name, col.name));
  if (el) return FIELD + el.id;
  return excelColumns.find((ref) => same(ref.match(/\[([^\]]+)\]$/)?.[1] ?? "", col.name)) ?? NONE;
}

/** Readable name of a source, e.g. "Label field: Batch No" or "Orders[Batch]". */
export function sourceLabel(tpl: LabelTemplate, source: string): string {
  if (source === NONE) return "(empty)";
  if (source.startsWith(FIELD)) {
    const el = tpl.elements.find((e) => e.id === source.slice(FIELD.length));
    return el ? `Label field: ${el.name}` : "(missing field)";
  }
  return source;
}

/** Excel refs the template's history columns read, so the print dialog can load them. */
export function historyRefs(tpl: LabelTemplate, table: HistoryTable | null, excelColumns: string[]): string[] {
  if (!table) return [];
  return table.columns
    .filter((c) => c.kind === "data")
    .map((c) => columnSource(tpl, c, excelColumns))
    .filter((s) => s !== NONE && !s.startsWith(FIELD));
}

const oneLine = (v: string) => v.replace(/\s*\n\s*/g, " ").trim();

/** One history entry per printed record: data column values and every object's printed value. */
export function historyLabels(tpl: LabelTemplate, table: HistoryTable, count: number, linked: LinkedValues,
  excelColumns: string[]): HistoryLabel[] {
  const dataCols = table.columns.filter((c) => c.kind === "data");
  return Array.from({ length: count }, (_, i) => {
    const values: Record<string, string> = {};
    for (const col of dataCols) {
      const src = columnSource(tpl, col, excelColumns);
      if (src === NONE) continue;
      if (src.startsWith(FIELD)) {
        const el = tpl.elements.find((e) => e.id === src.slice(FIELD.length));
        if (el) values[col.id] = oneLine(elementValue(el, i, linked));
      } else {
        values[col.id] = oneLine(resolveSource({ kind: "linked", ref: src }, i, linked));
      }
    }
    // Text and number columns record the template's value as it is now, so changing it later keeps old records.
    for (const col of table.columns) if (isValueColumn(col)) values[col.id] = (tpl.history?.values?.[col.id] ?? "").trim();
    const elements: Record<string, string> = {};
    for (const el of tpl.elements) if (el.type === "text" || el.type === "barcode") elements[el.id] = elementValue(el, i, linked);
    return { values, elements };
  });
}

/** What a record shows in a column on screen, with dates in the format chosen in Settings. */
export function displayValue(r: HistoryRecord, col: HistoryColumn): string {
  switch (col.kind) {
    case "printedAt": return formatStamp(r.printedAt);
    case "date": return formatStamp(r.printedAt, "date");
    default: return cellValue(r, col);
  }
}

/** What a record holds in a column (dates as stored, yyyy-MM-dd, which Excel reads as a date). */
export function cellValue(r: HistoryRecord, col: HistoryColumn): string {
  switch (col.kind) {
    case "data":
    case "text":
    case "number":
      return r.values[col.id] ?? "";
    case "printedAt": return r.printedAt;
    case "date": return r.printedAt.slice(0, 10);
    case "time": return r.printedAt.slice(11);
    case "template": return r.templateName;
    case "printer": return r.printer;
    case "copies": return String(r.copies);
    case "user": return r.user;
    case "reprint": return r.reprintOf ? "Reprint" : "";
  }
}

const FORMATS: Partial<Record<HistoryColumnKind, string | (() => string)>> = {
  printedAt: () => excelDateFormat(true),
  date: () => excelDateFormat(),
  time: "hh:mm:ss",
  copies: "0",
  number: "General",
};

const excelFormat = (k: HistoryColumnKind) => {
  const f = FORMATS[k] ?? "@";
  return typeof f === "function" ? f() : f;
};

/** Columns whose value each template sets in its label settings. */
export const isValueColumn = (c: HistoryColumn) => c.kind === "text" || c.kind === "number";

/** The first number column whose template value isn't a number, if any. */
export function badNumber(tpl: LabelTemplate, table: HistoryTable): HistoryColumn | undefined {
  return table.columns.find((c) => c.kind === "number" && !!tpl.history?.values?.[c.id]?.trim() && !isNumber(tpl.history.values[c.id]));
}

/** True for "12", "-3.5" or "1,5" (comma as the decimal mark); blank counts as no number. */
export const isNumber = (v: string) => /^[+-]?(\d+([.,]\d*)?|[.,]\d+)([eE][+-]?\d+)?$/.test(v.trim());

/** Excel sheet and table names for a history table (Excel's naming rules applied). */
export function excelTarget(t: Pick<HistoryTable, "name" | "excelSheet" | "excelTable">) {
  const sheet = (t.excelSheet.trim() || `History - ${t.name}`).replace(/[\\/?*[\]:]/g, "_").slice(0, 31).trim().replace(/^'|'$/g, "");
  let table = (t.excelTable.trim() || `History_${t.name}`).replace(/[^A-Za-z0-9_.\\]/g, "_");
  // Names can't start with a digit or look like a cell reference (e.g. "AB12", "R1C1").
  if (!/^[A-Za-z_\\]/.test(table) || /^[A-Za-z]{1,3}\d+$/.test(table) || /^[RrCc]\d*$/.test(table)) table = `_${table}`;
  return { sheet: sheet || "History", table: table.slice(0, 255) };
}

/** Writes records to the history's Excel table (appending, or rewriting it with `replace`). */
export async function writeHistoryToExcel(table: HistoryTable, records: HistoryRecord[], replace = false) {
  const { sheet, table: name } = excelTarget(table);
  const columns: SheetColumn[] = table.columns.map((c) => ({ name: c.name, format: excelFormat(c.kind) }));
  const rows = records.map((r) => table.columns.map((c) => cellValue(r, c)));
  await writeTableRows(sheet, name, columns, rows, { replace });
}

/**
 * Records printed labels in the template's history table. The service updates the
 * table's .xlsx file; rows also go to the open workbook when that's switched on.
 */
export async function recordHistory(table: HistoryTable, req: Parameters<typeof api.addHistory>[1]) {
  const { records, notice } = await api.addHistory(table.id, req);
  if (notice) toast(notice, "error");
  if (table.appendToExcel && records.length) await writeHistoryToExcel(table, records);
  return records;
}

/** Linked values that make elementValue return exactly what each record printed. */
export function frozenValues(records: HistoryRecord[]): LinkedValues {
  const ids = new Set(records.flatMap((r) => Object.keys(r.elements)));
  return new Map([...ids].map((id) => [FROZEN + id, records.map((r) => r.elements[id] ?? "")]));
}
