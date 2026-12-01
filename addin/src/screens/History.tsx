import { useEffect, useMemo, useRef, useState } from "react";
import { api, type PrinterInfo } from "../api";
import type { Route } from "../App";
import { Header, type MenuItem } from "../components/Header";
import { Checkbox, Field, NumberField, Select } from "../components/fields";
import { IconChevronDown, IconChevronUp, IconPlusCircle, IconTrash } from "../components/icons";
import { toast } from "../components/Toast";
import { confirmDialog } from "../components/Confirm";
import { Pager, pageOf, usePageSize } from "../components/Pager";
import { formatStamp } from "../data/dates";
import { isExcel } from "../data/excel";
import {
  COLUMN_KINDS, defaultColumns, displayValue, excelTarget, frozenValues, kindLabel, recordHistory, writeHistoryToExcel,
} from "../data/history";
import { elementValue } from "../data/values";
import { uid, type HistoryColumn, type HistoryRecord, type HistoryTable, type LabelTemplate, type TemplateSummary } from "../model";
import { drawLabel, loadImage } from "../render/draw";
import { buildPrintRequest } from "../render/printJob";

const LAST_TABLE = "pf.history.table";

// ---- History page ------------------------------------------------------------------------

export function HistoryScreen({ go, menu, tableId }: { go: (r: Route) => void; menu: MenuItem[]; tableId?: string }) {
  const [tables, setTables] = useState<HistoryTable[] | null>(null);
  const [current, setCurrent] = useState(() => tableId ?? readLocal(LAST_TABLE) ?? "");
  const [records, setRecords] = useState<HistoryRecord[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [page, setPage] = useState(0);
  const [size, setSize] = usePageSize("pf.history.pageSize");
  const [reprinting, setReprinting] = useState(false);
  const [writing, setWriting] = useState(false);

  useEffect(() => {
    api.historyTables()
      .then((t) => {
        setTables(t);
        setCurrent((c) => (t.some((x) => x.id === c) ? c : t[0]?.id ?? ""));
      })
      .catch((e: Error) => { setTables([]); setError(e.message); });
  }, []);

  const table = tables?.find((t) => t.id === current) ?? null;

  const loadRecords = () => {
    if (!current) return;
    setRecords(null);
    api.historyRecords(current)
      .then((r) => { setRecords(r.reverse()); setError(null); })
      .catch((e: Error) => { setRecords([]); setError(e.message); });
    // Keep the counts in the table picker current.
    api.historyTables().then(setTables).catch(() => undefined);
  };
  useEffect(() => {
    writeLocal(LAST_TABLE, current);
    setSelected(new Set());
    setPage(0);
    loadRecords();
  }, [current]); // eslint-disable-line react-hooks/exhaustive-deps

  const filtered = useMemo(() => {
    if (!records || !table) return [];
    const q = query.trim().toLowerCase();
    if (!q) return records;
    return records.filter((r) => table.columns.some((c) => displayValue(r, c).toLowerCase().includes(q)) ||
      r.templateName.toLowerCase().includes(q));
  }, [records, table, query]);
  const paged = pageOf(filtered, page, size);
  const shown = paged.rows;
  const allShownSelected = shown.length > 0 && shown.every((r) => selected.has(r.id));

  const toggle = (id: string) => setSelected((s) => {
    const next = new Set(s);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });
  const toggleAll = () => setSelected(allShownSelected ? new Set() : new Set(shown.map((r) => r.id)));

  /** Brings the history's .xlsx up to date, then opens it in Excel. */
  const openFile = async () => {
    if (!table) return;
    try {
      const res = await api.writeHistoryExcel(table.id);
      if (res.notice) toast(res.notice, "error");
      await api.openHistoryExcel(table.id);
    } catch (e) {
      toast((e as Error).message, "error");
    }
  };

  const writeAll = async () => {
    if (!table || !records) return;
    const { sheet, table: name } = excelTarget(table);
    if (!(await confirmDialog(`Replace the rows of the Excel table "${name}" (sheet "${sheet}") with all ${records.length} records of this history?`,
      { confirmLabel: "Write to Excel" }))) return;
    setWriting(true);
    try {
      await writeHistoryToExcel(table, [...records].reverse(), true);
      toast(`Wrote ${records.length} rows to ${name}`, "success");
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setWriting(false);
    }
  };

  const picked = records?.filter((r) => selected.has(r.id)).reverse() ?? []; // oldest first, the order they printed

  return (
    <div className="screen">
      <Header title="History" menu={menu} />
      <div className="page history-page">
        {error && <div className="banner error">{error}</div>}
        {tables === null ? (
          <div className="muted center pad">Loading…</div>
        ) : tables.length === 0 ? (
          <div className="empty">
            <p>No history tables yet. Create one, choose its columns, then pick it in a template's label settings. Every label printed from that template is recorded here and can be reprinted.</p>
            <button className="link" onClick={() => go({ name: "historyTable" })}>Create history table</button>
          </div>
        ) : (
          <>
            <div className="history-bar">
              <div className="grow">
                <Select value={current} options={tables.map((t) => ({ value: t.id, label: `${t.name} (${t.recordCount})` }))} onChange={setCurrent} />
              </div>
              <button className="text-btn small" disabled={!table} onClick={() => table && go({ name: "historyTable", id: table.id })}>Edit</button>
              <button className="icon-btn" aria-label="New history table" onClick={() => go({ name: "historyTable" })}><IconPlusCircle /></button>
            </div>
            {table?.saveExcelFile && table.excelFilePath && (
              <p className="field-hint history-file">
                Excel file: {table.excelFilePath}{" "}
                <button className="link small" onClick={() => api.openHistoryExcel(table.id, true).catch((e: Error) => toast(e.message, "error"))}>Show in folder</button>
              </p>
            )}
            <input className="input" placeholder="Search…" value={query} onChange={(e) => { setQuery(e.target.value); setPage(0); }} />
            <div className="history-actions">
              <span className="muted">
                {records === null ? "Loading…" : `${filtered.length} label${filtered.length === 1 ? "" : "s"}`}
                {selected.size > 0 && ` · ${selected.size} selected`}
              </span>
              <button className="btn outline small" onClick={loadRecords}>Refresh</button>
              {table?.saveExcelFile && (
                <button className="btn outline small" onClick={openFile}>Open Excel file</button>
              )}
              {isExcel() && table && (
                <button className="btn outline small" disabled={writing || !records?.length} onClick={writeAll}>
                  {writing ? "Writing…" : "Write to this workbook"}
                </button>
              )}
              <button className="btn primary small" disabled={picked.length === 0} onClick={() => setReprinting(true)}>
                Reprint{picked.length ? ` (${picked.length})` : ""}
              </button>
            </div>
            {table && records && (records.length === 0 ? (
              <p className="field-hint">Nothing printed yet. Choose this table under <b>History</b> in a template's label settings, then print.</p>
            ) : (
              <div className="history-table-wrap">
                <table className="history-table">
                  <thead>
                    <tr>
                      <th className="check"><input type="checkbox" aria-label="Select all" checked={allShownSelected} onChange={toggleAll} /></th>
                      {table.columns.map((c) => <th key={c.id}>{c.name}</th>)}
                    </tr>
                  </thead>
                  <tbody>
                    {shown.map((r) => (
                      <tr key={r.id} className={selected.has(r.id) ? "selected" : ""} onClick={() => toggle(r.id)}>
                        <td className="check"><input type="checkbox" aria-label="Select" checked={selected.has(r.id)} onChange={() => toggle(r.id)} onClick={(e) => e.stopPropagation()} /></td>
                        {table.columns.map((c) => <td key={c.id} title={displayValue(r, c)}>{displayValue(r, c)}</td>)}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ))}
            <Pager page={paged.page} pages={paged.pages} size={size} total={filtered.length} onPage={setPage} onSize={setSize} />
          </>
        )}
      </div>
      {reprinting && table && (
        <ReprintDialog table={table} records={picked} onClose={() => setReprinting(false)}
          onDone={() => { setReprinting(false); setSelected(new Set()); loadRecords(); }} />
      )}
    </div>
  );
}

// ---- Reprint ---------------------------------------------------------------------------

function ReprintDialog({ table, records, onClose, onDone }: {
  table: HistoryTable;
  records: HistoryRecord[];
  onClose: () => void;
  onDone: () => void;
}) {
  const [printers, setPrinters] = useState<PrinterInfo[]>([]);
  const [printer, setPrinter] = useState("");
  const [dpi, setDpi] = useState(records[0]?.dpi || 203);
  const [copies, setCopies] = useState(1);
  const [templates, setTemplates] = useState<Map<string, LabelTemplate> | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const preview = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    // Reprint on the printer it was printed on, when that printer is still there.
    Promise.all([api.printers(), api.getSettings().catch(() => null)]).then(([p, s]) => {
      setPrinters(p);
      const original = records[0]?.printer;
      setPrinter(p.find((x) => x.name === original)?.name ?? s?.defaultPrinter ?? p.find((x) => x.isDefault)?.name ?? p[0]?.name ?? "");
    }).catch((e: Error) => setError(e.message));
    const hashes = [...new Set(records.map((r) => r.snapshot))];
    Promise.all(hashes.map((h) => api.historySnapshot(h).then((t) => [h, t] as const)))
      .then((pairs) => setTemplates(new Map(pairs)))
      .catch((e: Error) => setError(e.message));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Preview the first label as it was printed.
  useEffect(() => {
    const c = preview.current;
    const tpl = templates?.get(records[0]?.snapshot);
    if (!c || !tpl) return;
    (async () => {
      await Promise.all(tpl.elements.map((e) => (e.type === "image" && e.src ? loadImage(e.src).catch(() => null) : null)));
      const k = Math.min(300 / tpl.widthMm, 180 / tpl.heightMm);
      c.width = Math.round(tpl.widthMm * k);
      c.height = Math.round(tpl.heightMm * k);
      const ctx = c.getContext("2d")!;
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, c.width, c.height);
      const frozen = frozenValues([records[0]]);
      drawLabel(ctx, tpl.elements, (el) => elementValue(el, 0, frozen), k);
    })();
  }, [templates, records]);

  const print = async () => {
    if (!printer) return setError("Choose a printer.");
    if (!templates) return;
    setError(null);
    setBusy("Printing…");
    try {
      // Labels printed with different versions of a template go out as separate jobs.
      let sent = 0;
      for (const [hash, tpl] of templates) {
        const group = records.filter((r) => r.snapshot === hash);
        const req = await buildPrintRequest(tpl, group.length, frozenValues(group), { printer, dpi, copies });
        await api.print(req);
        sent += group.length;
        try {
          await recordHistory(table, {
            snapshot: hash, printer, dpi, copies,
            labels: group.map((r) => ({ values: r.values, elements: r.elements, reprintOf: r.id })),
          });
        } catch (e) {
          toast(`Reprinted, but adding it to the history failed: ${(e as Error).message}`, "error");
        }
      }
      toast(`Reprinted ${sent} label${sent === 1 ? "" : "s"} on ${printer}`, "success");
      onDone();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-modal aria-labelledby="reprint-title">
        <h3 id="reprint-title">Reprint {records.length} label{records.length === 1 ? "" : "s"}</h3>
        <canvas ref={preview} className="print-preview" />
        <p className="field-hint">Printed exactly as before: same data, same design (from {formatStamp(records[0]?.printedAt)}).</p>
        <Field label="Printer">
          <Select value={printer} options={printers.length ? printers.map((p) => ({ value: p.name, label: p.name + (p.isDefault ? " (default)" : "") })) : [{ value: "", label: "No printers found" }]}
            onChange={setPrinter} />
        </Field>
        <input className="input" placeholder="tcp://host:9100 (optional)" value={printer.startsWith("tcp://") ? printer : ""}
          onChange={(e) => setPrinter(e.target.value)} />
        <div className="row2">
          <Field label="Resolution">
            <Select value={dpi} options={[{ value: 203, label: "203 dpi" }, { value: 300, label: "300 dpi" }, { value: 600, label: "600 dpi" }]} onChange={setDpi} />
          </Field>
          <Field label="Copies per label">
            <NumberField value={copies} decimals={0} min={1} max={999} onChange={setCopies} />
          </Field>
        </div>
        {error && <div className="banner error">{error}</div>}
        <div className="form-footer">
          <button className="btn outline" onClick={onClose}>Cancel</button>
          <button className="btn primary" onClick={print} disabled={!!busy || !templates}>{busy ?? (templates ? "Reprint" : "Loading…")}</button>
        </div>
      </div>
    </div>
  );
}

// ---- Create / edit a history table --------------------------------------------------------

export function HistoryTableScreen({ go, menu, id }: { go: (r: Route) => void; menu: MenuItem[]; id?: string }) {
  const [t, setT] = useState<HistoryTable | null>(id ? null : {
    id: uid(), name: "", columns: defaultColumns(uid), saveExcelFile: true, excelFile: "", appendToExcel: false,
    excelSheet: "", excelTable: "", createdAt: "", recordCount: 0, lastPrintedAt: null,
  });
  // File path + name as saved, to know whether the service's resolved path is still current.
  const [savedFile, setSavedFile] = useState("");
  const [templates, setTemplates] = useState<TemplateSummary[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (id) {
      api.historyTables()
        .then((all) => {
          const found = all.find((x) => x.id === id);
          if (found) { setT(found); setSavedFile(`${found.excelFile}|${found.name}`); } else setError("History table not found.");
        })
        .catch((e: Error) => setError(e.message));
    }
    api.listTemplates().then(setTemplates).catch(() => setTemplates([]));
  }, [id]);

  if (!t) {
    return <div className="screen"><Header title="History table" menu={menu} /><div className="page">{error ? <div className="banner error">{error}</div> : <span className="muted">Loading…</span>}</div></div>;
  }

  const setCol = (i: number, patch: Partial<HistoryColumn>) =>
    setT({ ...t, columns: t.columns.map((c, j) => (j === i ? { ...c, ...patch } : c)) });
  const move = (i: number, d: number) => {
    const cols = [...t.columns];
    const [c] = cols.splice(i, 1);
    cols.splice(Math.max(0, Math.min(cols.length, i + d)), 0, c);
    setT({ ...t, columns: cols });
  };
  const addColumn = (name = "", kind: HistoryColumn["kind"] = "data") =>
    setT((cur) => cur && ({ ...cur, columns: [...cur.columns, { id: uid(), name, kind }] }));

  /** Adds a "label data" column for every text and barcode object of a template. */
  const addFromTemplate = async (templateId: string) => {
    try {
      const tpl = await api.getTemplate(templateId);
      const have = new Set(t.columns.map((c) => c.name.trim().toLowerCase()));
      const names = tpl.elements.filter((e) => e.type === "text" || e.type === "barcode").map((e) => e.name.trim())
        .filter((n, i, all) => n && !have.has(n.toLowerCase()) && all.indexOf(n) === i);
      if (names.length === 0) return toast(`${tpl.name} has no new fields to add.`, "info");
      setT((cur) => cur && ({ ...cur, columns: [...cur.columns, ...names.map((name) => ({ id: uid(), name, kind: "data" as const }))] }));
    } catch (e) {
      toast((e as Error).message, "error");
    }
  };

  const save = async () => {
    setError(null);
    if (!t.name.trim()) return setError("Give the history table a name.");
    setBusy(true);
    try {
      const { table: saved, notice } = id ? await api.saveHistoryTable(t) : await api.createHistoryTable(t);
      toast(saved.saveExcelFile && saved.excelFilePath ? `Saved ${saved.name}. Excel file: ${saved.excelFilePath}` : `Saved ${saved.name}`, "success");
      if (notice) toast(notice, "error");
      go({ name: "history", tableId: saved.id });
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!(await confirmDialog(`Delete the "${t.name}" history? Its ${t.recordCount} records are moved to History\\.deleted. Templates using it stop recording prints.`,
      { confirmLabel: "Delete", danger: true }))) return;
    try {
      await api.deleteHistoryTable(t.id);
      toast(`Deleted ${t.name}`, "success");
      go({ name: "history" });
    } catch (e) {
      toast((e as Error).message, "error");
    }
  };

  const target = excelTarget(t);
  // The service's resolved path only applies to the saved settings.
  const fileUnchanged = !!id && savedFile === `${t.excelFile}|${t.name}`;

  return (
    <div className="screen">
      <Header title={id ? "Edit history table" : "New history table"} menu={menu} />
      <div className="page form">
        <Field label="Name">
          <input className="input" autoFocus={!id} placeholder="e.g. Raw material labels" value={t.name} maxLength={60}
            onChange={(e) => setT({ ...t, name: e.target.value })} />
        </Field>

        <div className="field">
          <span className="field-label">Columns</span>
          <span className="field-hint">“Label data” columns take their value from the label: each template matches them to its objects by name, or you choose a field in its label settings. For “Text” and “Number” columns, each template sets the value in its label settings.</span>
          <ul className="history-columns">
            {t.columns.map((c, i) => (
              <li key={c.id}>
                <input className="input" value={c.name} placeholder="Column name" aria-label="Column name"
                  onChange={(e) => setCol(i, { name: e.target.value })} />
                <Select value={c.kind} options={COLUMN_KINDS} onChange={(kind) => {
                  // Keep the name in step with the type until the user renames it.
                  const auto = !c.name.trim() || COLUMN_KINDS.some((k) => kindLabel(k.value).replace(/ \(.*\)$/, "") === c.name);
                  setCol(i, { kind, ...(auto && kind !== "data" ? { name: kindLabel(kind).replace(/ \(.*\)$/, "") } : {}) });
                }} />
                <span className="history-col-actions">
                  <button className="icon-btn tiny" aria-label="Move up" disabled={i === 0} onClick={() => move(i, -1)}><IconChevronUp /></button>
                  <button className="icon-btn tiny" aria-label="Move down" disabled={i === t.columns.length - 1} onClick={() => move(i, 1)}><IconChevronDown /></button>
                  <button className="icon-btn tiny" aria-label={`Remove ${c.name}`} onClick={() => setT({ ...t, columns: t.columns.filter((_, j) => j !== i) })}><IconTrash /></button>
                </span>
              </li>
            ))}
          </ul>
          <div className="history-add">
            <button className="btn outline small" onClick={() => addColumn()}>Add column</button>
            {templates.length > 0 && (
              <div className="select grow">
                <select value="" onChange={(e) => e.target.value && void addFromTemplate(e.target.value)}>
                  <option value="">Add fields from a template…</option>
                  {templates.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                </select>
                <IconChevronDown className="select-chevron" />
              </div>
            )}
          </div>
        </div>

        <div className="stack">
          <span className="field-label">Excel</span>
          <Checkbox checked={t.saveExcelFile} onChange={(saveExcelFile) => setT({ ...t, saveExcelFile })}>
            Save the history to an Excel file
          </Checkbox>
          {t.saveExcelFile && (
            <Field label="Excel file" hint={<>
              A full path to a .xlsx file, or a folder (the file is then called “{t.name.trim() || "Name"}.xlsx”). Leave it blank for the History folder inside your templates folder.
              {fileUnchanged && t.excelFilePath && <> Now: <b>{t.excelFilePath}</b></>}
              {" "}The history sheet is rewritten after every print; other sheets in the file are kept.
            </>}>
              <input className="input" placeholder={String.raw`e.g. C:\Reports\Label history.xlsx`} value={t.excelFile}
                onChange={(e) => setT({ ...t, excelFile: e.target.value })} />
            </Field>
          )}
          {id && t.saveExcelFile && fileUnchanged && (
            <div className="history-add">
              <button className="btn outline small" onClick={() => api.openHistoryExcel(t.id).catch((e: Error) => toast(e.message, "error"))}>Open file</button>
              <button className="btn outline small" onClick={() => api.openHistoryExcel(t.id, true).catch((e: Error) => toast(e.message, "error"))}>Show in folder</button>
            </div>
          )}
          <Checkbox checked={t.appendToExcel} onChange={(appendToExcel) => setT({ ...t, appendToExcel })}>
            Also add each printed label to a table in the workbook that's open when printing
          </Checkbox>
          {(t.saveExcelFile || t.appendToExcel) && (
            <>
              <div className="row2">
                <Field label="Sheet">
                  <input className="input" placeholder={target.sheet} value={t.excelSheet} maxLength={31}
                    onChange={(e) => setT({ ...t, excelSheet: e.target.value })} />
                </Field>
                <Field label="Table name">
                  <input className="input" placeholder={target.table} value={t.excelTable}
                    onChange={(e) => setT({ ...t, excelTable: e.target.value })} />
                </Field>
              </div>
              <p className="field-hint">Rows go to the table {target.table} on sheet “{target.sheet}”. PrintFlow creates them if they don't exist{t.appendToExcel ? ", and in the open workbook adds any columns the table is missing" : ""}.</p>
            </>
          )}
        </div>

        {error && <div className="banner error">{error}</div>}
        <div className="form-footer">
          {id && <button className="btn danger" onClick={remove}>Delete</button>}
          <button className="btn outline" onClick={() => go({ name: "history", tableId: id })}>Cancel</button>
          <button className="btn primary" onClick={save} disabled={busy}>{busy ? "Saving…" : "Save"}</button>
        </div>
      </div>
    </div>
  );
}

function readLocal(key: string): string | null {
  try { return localStorage.getItem(key); } catch { return null; }
}

function writeLocal(key: string, value: string) {
  try { localStorage.setItem(key, value); } catch { /* not remembered */ }
}
