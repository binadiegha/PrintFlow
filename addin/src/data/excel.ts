// Office.js access: which rows to print and the values behind linked data refs.
//
// Supported linked refs:
//   Table1[Column]      Excel table column, read on the record's row
//   Sheet1!B  or  B:B   Worksheet column, read on the record's row
//   Sheet1!A1 or  A1    A single cell (same value on every label)
//   MyName              A named range (first cell)

import type { LinkedValues } from "./values";

export type RecordMode = "single" | "selection" | "table";

export interface RecordCtx {
  index: number;
  sheet: string;
  row: number; // 1-based worksheet row
}

export const isExcel = () => typeof Office !== "undefined" && Office.context?.host === Office.HostType.Excel;

type ParsedRef =
  | { kind: "table"; table: string; column: string }
  | { kind: "column"; sheet?: string; column: string }
  | { kind: "cell"; sheet?: string; address: string }
  | { kind: "name"; name: string };

const unquote = (s?: string) => s?.replace(/^'(.*)'$/, "$1").replace(/''/g, "'");

export function parseRef(ref: string): ParsedRef {
  const r = ref.trim();
  let m = r.match(/^([A-Za-z_\\][\w.]*)\[([^\]]+)\]$/);
  if (m) return { kind: "table", table: m[1], column: m[2] };
  m = r.match(/^(?:(.+)!)?\$?([A-Za-z]{1,3})(?::\$?([A-Za-z]{1,3}))?$/);
  if (m && (!m[3] || m[3].toUpperCase() === m[2].toUpperCase()) && (m[1] || /^[A-Z]{1,3}(:|$)/.test(r)))
    return { kind: "column", sheet: unquote(m[1]), column: m[2].toUpperCase() };
  m = r.match(/^(?:(.+)!)?(\$?[A-Za-z]{1,3}\$?\d+)$/);
  if (m) return { kind: "cell", sheet: unquote(m[1]), address: m[2].replace(/\$/g, "") };
  return { kind: "name", name: r };
}

export async function listTables(): Promise<string[]> {
  if (!isExcel()) return [];
  return Excel.run(async (ctx) => {
    const tables = ctx.workbook.tables.load("items/name");
    await ctx.sync();
    return tables.items.map((t) => t.name);
  });
}

/** Returns a ref describing the current selection, e.g. "Orders[Delivery Date]" or "Sheet1!C". */
export async function refFromSelection(): Promise<string> {
  if (!isExcel()) throw new Error("Open PrintFlow inside Excel to link cells.");
  return Excel.run(async (ctx) => {
    const sel = ctx.workbook.getSelectedRange().load(["address", "columnIndex", "rowCount", "columnCount"]);
    const tables = sel.getTables(false).load("items/name");
    await ctx.sync();
    if (tables.items.length > 0) {
      const table = tables.items[0];
      const header = table.getHeaderRowRange().load(["columnIndex", "values"]);
      await ctx.sync();
      const col = header.values[0][sel.columnIndex - header.columnIndex];
      if (col !== undefined) return `${table.name}[${col}]`;
    }
    const [sheetPart, addr] = sel.address.split("!");
    const sheet = /[^\w]/.test(sheetPart.replace(/^'|'$/g, "")) ? sheetPart : sheetPart.replace(/^'|'$/g, "");
    if (sel.rowCount === 1 && sel.columnCount === 1) return `${sheet}!${addr}`;
    return `${sheet}!${addr.split(":")[0].replace(/\d+/g, "")}`;
  });
}

export async function getRecords(mode: RecordMode, tableName?: string): Promise<RecordCtx[]> {
  if (!isExcel()) return [{ index: 0, sheet: "", row: 1 }];
  return Excel.run(async (ctx) => {
    if (mode === "table") {
      if (!tableName) throw new Error("Choose a table to print.");
      const table = ctx.workbook.tables.getItem(tableName);
      const body = table.getDataBodyRange().load(["rowIndex", "rowCount"]);
      const ws = table.worksheet.load("name");
      await ctx.sync();
      return Array.from({ length: body.rowCount }, (_, i) => ({ index: i, sheet: ws.name, row: body.rowIndex + i + 1 }));
    }
    const sel = ctx.workbook.getSelectedRange().load(["rowIndex", "rowCount"]);
    const ws = ctx.workbook.worksheets.getActiveWorksheet().load("name");
    await ctx.sync();
    const count = mode === "single" ? 1 : Math.min(sel.rowCount, 5000);
    return Array.from({ length: count }, (_, i) => ({ index: i, sheet: ws.name, row: sel.rowIndex + i + 1 }));
  });
}

/** Reads every linked ref for every record using the cells' displayed text. */
export async function resolveLinked(refs: string[], records: RecordCtx[], opts: { clampToTable?: boolean } = {}): Promise<LinkedValues> {
  const out: LinkedValues = new Map();
  if (!isExcel() || refs.length === 0 || records.length === 0) {
    refs.forEach((r) => out.set(r, records.map(() => `{${r}}`)));
    return out;
  }
  const minRow = Math.min(...records.map((r) => r.row));
  const maxRow = Math.max(...records.map((r) => r.row));

  await Excel.run(async (ctx) => {
    const jobs: (() => void)[] = [];
    for (const ref of refs) {
      const p = parseRef(ref);
      if (p.kind === "table") {
        const table = ctx.workbook.tables.getItem(p.table);
        const body = table.columns.getItem(p.column).getDataBodyRange().load(["text", "rowIndex"]);
        const ws = table.worksheet.load("name");
        jobs.push(() => {
          const sameSheet = records[0].sheet === ws.name;
          out.set(ref, records.map((r) => {
            let i = sameSheet ? r.row - 1 - body.rowIndex : r.index;
            // Previewing with the cursor on a header or outside the table: show the first row.
            if (opts.clampToTable && (i < 0 || i >= body.text.length)) i = 0;
            return body.text[i]?.[0] ?? "";
          }));
        });
      } else if (p.kind === "column") {
        const ws = p.sheet ? ctx.workbook.worksheets.getItem(p.sheet) : ctx.workbook.worksheets.getActiveWorksheet();
        const range = ws.getRange(`${p.column}${minRow}:${p.column}${maxRow}`).load("text");
        jobs.push(() => out.set(ref, records.map((r) => range.text[r.row - minRow]?.[0] ?? "")));
      } else {
        const range =
          p.kind === "cell"
            ? (p.sheet ? ctx.workbook.worksheets.getItem(p.sheet) : ctx.workbook.worksheets.getActiveWorksheet()).getRange(p.address)
            : ctx.workbook.names.getItem(p.name).getRange();
        range.load("text");
        jobs.push(() => {
          const v = range.text[0]?.[0] ?? "";
          out.set(ref, records.map(() => v));
        });
      }
    }
    await ctx.sync();
    jobs.forEach((j) => j());
  });
  return out;
}

/** Linked values for the row the cursor is on, for the editor preview and saved files. */
export async function activeRowValues(refs: string[]): Promise<{ values: LinkedValues; row: number; sheet: string } | null> {
  if (!isExcel() || refs.length === 0) return null;
  const [rec] = await getRecords("single");
  const values = await resolveLinked(refs, [rec], { clampToTable: true });
  return { values, row: rec.row, sheet: rec.sheet };
}

/** Calls `fn` whenever the Excel selection changes. Returns an unsubscribe function. */
export function onSelectionChanged(fn: () => void): () => void {
  if (!isExcel()) return () => undefined;
  const handler = () => fn();
  Office.context.document.addHandlerAsync(Office.EventType.DocumentSelectionChanged, handler);
  return () => Office.context.document.removeHandlerAsync(Office.EventType.DocumentSelectionChanged, { handler });
}

/** Every column of every Excel table as a linked ref, e.g. "main[Product]". */
export async function listTableColumns(): Promise<string[]> {
  if (!isExcel()) return [];
  return Excel.run(async (ctx) => {
    const tables = ctx.workbook.tables.load("items/name");
    await ctx.sync();
    const headers = tables.items.map((t) => ({ name: t.name, range: t.getHeaderRowRange().load("values") }));
    await ctx.sync();
    return headers.flatMap((h) => (h.range.values[0] ?? []).map((col) => `${h.name}[${String(col)}]`));
  });
}

/** A column written by writeTableRows: its header and Excel number format ("@" keeps text such as leading zeros). */
export interface SheetColumn {
  name: string;
  format: string;
}

/**
 * Adds rows to the Excel table `tableName`, creating it (and its sheet) when missing and
 * adding any header it lacks. Columns of the table that aren't in `columns` are left alone.
 * With `replace`, the table's existing rows are removed first.
 */
export async function writeTableRows(sheetName: string, tableName: string, columns: SheetColumn[], rows: string[][],
  opts: { replace?: boolean } = {}): Promise<void> {
  if (!isExcel()) return;
  await Excel.run(async (ctx) => {
    let table = ctx.workbook.tables.getItemOrNullObject(tableName);
    await ctx.sync();
    let at: { sheet: string; row: number; col: number } | null = null;

    if (!table.isNullObject && opts.replace) {
      const range = table.getRange().load(["rowIndex", "columnIndex"]);
      const ws = table.worksheet.load("name");
      await ctx.sync();
      at = { sheet: ws.name, row: range.rowIndex, col: range.columnIndex };
      table.getRange().clear();
      table.delete();
      await ctx.sync();
      table = ctx.workbook.tables.getItemOrNullObject(tableName);
      await ctx.sync();
    }

    if (table.isNullObject) {
      // New table: header and rows go in together, formatted before the values so text stays text.
      let ws = ctx.workbook.worksheets.getItemOrNullObject(at?.sheet ?? sheetName);
      await ctx.sync();
      if (ws.isNullObject) ws = ctx.workbook.worksheets.add(sheetName);
      if (!at) {
        const used = ws.getUsedRangeOrNullObject(true).load(["rowIndex", "rowCount"]);
        await ctx.sync();
        at = { sheet: sheetName, row: used.isNullObject ? 0 : used.rowIndex + used.rowCount + 1, col: 0 };
      }
      const range = ws.getRangeByIndexes(at.row, at.col, rows.length + 1, columns.length);
      range.numberFormat = [columns.map(() => "General"), ...rows.map(() => columns.map((c) => c.format))];
      range.values = [columns.map((c) => c.name), ...rows];
      const created = ws.tables.add(range, true);
      created.name = tableName;
      created.getRange().format.autofitColumns();
      await ctx.sync();
      return;
    }

    // Existing table: add missing columns, then append rows in the table's own column order.
    let header = table.getHeaderRowRange().load("values");
    await ctx.sync();
    const have = new Set(header.values[0].map((v) => String(v).trim().toLowerCase()));
    const missing = columns.filter((c) => !have.has(c.name.trim().toLowerCase()));
    for (const c of missing) table.columns.add(undefined, undefined, c.name);
    if (missing.length) {
      header = table.getHeaderRowRange().load("values");
      await ctx.sync();
    }
    const order = header.values[0].map((v) => columns.findIndex((c) => c.name.trim().toLowerCase() === String(v).trim().toLowerCase()));
    if (rows.length === 0) return;

    const body = table.getDataBodyRange().load(["rowIndex", "columnIndex", "rowCount", "values"]);
    const ws = table.worksheet;
    await ctx.sync();
    // A table with no data still has one blank body row; fill that one first.
    const blank = body.rowCount === 1 && body.values[0].every((v) => v === "" || v === null);
    const start = blank ? 0 : body.rowCount;
    const extra = start + rows.length - body.rowCount;
    // Blank rows, so calculated columns fill themselves in.
    for (let i = 0; i < extra; i++) table.rows.add();
    // Columns the history doesn't fill (e.g. the user's own formulas) are left unchanged (null).
    const target = ws.getRangeByIndexes(body.rowIndex + start, body.columnIndex, rows.length, order.length);
    target.numberFormat = rows.map(() => order.map((i) => (i < 0 ? null : columns[i].format))) as unknown as string[][];
    target.values = rows.map((r) => order.map((i) => (i < 0 ? null : r[i]))) as unknown as string[][];
    await ctx.sync();
  });
}
