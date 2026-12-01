import { useEffect, useMemo, useRef, useState } from "react";
import { api, type PrinterInfo } from "../api";
import { Checkbox, Field, NumberField, Segmented, Select } from "../components/fields";
import { toast } from "../components/Toast";
import { fileDay } from "../data/dates";
import { getRecords, isExcel, listTableColumns, listTables, resolveLinked, type RecordMode } from "../data/excel";
import { badNumber, historyLabels, historyRefs, recordHistory } from "../data/history";
import { elementValue, inputPrompts, linkedRefs, perCopy, resolveSource, usesCounter, type LinkedValues } from "../data/values";
import type { HistoryTable, LabelTemplate } from "../model";
import { drawLabel, loadImage } from "../render/draw";
import { buildNlblRequest } from "../render/nlbl";
import { buildPdfPages, buildPrintRequest } from "../render/printJob";

export function PrintDialog({ tpl, onClose, defaultPrinter, defaultDpi }: {
  tpl: LabelTemplate;
  onClose: () => void;
  defaultPrinter: string;
  defaultDpi: number;
}) {
  const [printers, setPrinters] = useState<PrinterInfo[]>([]);
  const [printer, setPrinter] = useState(tpl.printer || defaultPrinter);
  const [dpi, setDpi] = useState(tpl.dpi || defaultDpi);
  const [copies, setCopies] = useState(1);
  const [dest, setDest] = useState<"printer" | "pdf">("printer");
  const [pdfDpi, setPdfDpi] = useState(300);
  const [pdfName, setPdfName] = useState(() => `${tpl.name} ${fileDay()}`);
  const [openPdf, setOpenPdf] = useState(true);
  // "Printed Labels" copies: remembered per template on this computer.
  const prefsKey = `pf.printed.${tpl.id}`;
  const [savedPrefs] = useState(() => readPrefs(prefsKey));
  const [keepCopy, setKeepCopy] = useState(savedPrefs?.keepCopy ?? true);
  const [nameRef, setNameRef] = useState(savedPrefs?.nameRef ?? "");
  const [note, setNote] = useState(savedPrefs?.note ?? "");
  // True once the user picks a naming option themselves; until then we may choose a default.
  const [nameChosen, setNameChosen] = useState(savedPrefs?.nameChosen ?? false);
  useEffect(() => writePrefs(prefsKey, { keepCopy, nameRef, note, nameChosen }), [prefsKey, keepCopy, nameRef, note, nameChosen]);
  const [mode, setMode] = useState<RecordMode>("selection");
  const [tables, setTables] = useState<string[]>([]);
  const [table, setTable] = useState("");
  const [records, setRecords] = useState(0);
  const [rowValues, setRowValues] = useState<LinkedValues>(new Map());
  // Values typed in this dialog for "Typed when printing" fields, by question.
  const prompts = useMemo(() => inputPrompts(tpl.elements), [tpl.elements]);
  const [answers, setAnswers] = useState<Record<string, string>>(() => Object.fromEntries(prompts.map((p) => [p.key, p.value])));
  // With a counter on the label every copy is printed as its own label, so the count goes up
  // on each copy (starting from the initial value); otherwise the printer repeats each label.
  const eachCopy = useMemo(() => usesCounter(tpl.elements), [tpl.elements]) && copies > 1;
  const labels = eachCopy ? records * copies : records;
  const jobCopies = eachCopy ? 1 : copies;
  /** Values for each printed label (index 0…labels-1). */
  const linked = useMemo(() => {
    const all = new Map(rowValues);
    for (const p of prompts) all.set(p.key, [answers[p.key] ?? ""]);
    return eachCopy ? perCopy(all, records, copies) : all;
  }, [rowValues, prompts, answers, eachCopy, records, copies]);
  /** Stops with a message when a question is unanswered. */
  const answered = () => {
    const missing = prompts.find((p) => !(answers[p.key] ?? "").trim());
    if (missing) {
      setError(`Fill in “${missing.prompt}”.`);
      return false;
    }
    const bad = history && badNumber(tpl, history);
    if (bad) {
      setError(`The history column “${bad.name}” needs a number. Fix it under History in the label settings.`);
      return false;
    }
    return true;
  };
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const preview = useRef<HTMLCanvasElement>(null);
  const refs = useMemo(() => linkedRefs(tpl.elements), [tpl.elements]);
  // Excel table columns available for naming printed copies (any column, used on the label or not).
  const [columns, setColumns] = useState<string[] | null>(null);
  useEffect(() => { listTableColumns().then(setColumns).catch(() => setColumns([])); }, []);
  const isField = (v: string) => v.startsWith(FIELD);
  // The history table this template records its prints in, if any.
  const [history, setHistory] = useState<HistoryTable | null>(null);
  useEffect(() => {
    const id = tpl.history?.tableId;
    if (!id) return;
    api.historyTables()
      .then((all) => {
        const t = all.find((x) => x.id === id) ?? null;
        setHistory(t);
        if (!t) setError("This template's history table no longer exists. Pick another one in the label settings.");
      })
      .catch((e: Error) => setError(`Can't load the history table: ${e.message}`));
  }, [tpl.history?.tableId]);
  const historyKey = historyRefs(tpl, history, columns ?? []).join("|");
  const dataRefs = useMemo(() => {
    const extra = [nameRef && !isField(nameRef) ? nameRef : "", ...(historyKey ? historyKey.split("|") : [])];
    return [...new Set([...refs, ...extra.filter(Boolean)])];
  }, [refs, nameRef, historyKey]);

  useEffect(() => {
    api.printers().then((p) => {
      setPrinters(p);
      if (!printer) setPrinter(p.find((x) => x.isDefault)?.name ?? p[0]?.name ?? "");
    }).catch((e: Error) => setError(e.message));
    listTables().then((t) => {
      setTables(t);
      const fromRefs = refs.map((r) => r.match(/^([^[]+)\[/)?.[1]).find((n) => n && t.includes(n));
      if (fromRefs) { setTable(fromRefs); setMode("table"); } else if (t[0]) setTable(t[0]);
    }).catch(() => undefined);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Resolve which rows will print and their linked values.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        setError(null);
        const recs = await getRecords(mode, table);
        const values = await resolveLinked(dataRefs, recs);
        if (!cancelled) { setRecords(recs.length); setRowValues(values); }
      } catch (e) {
        if (!cancelled) { setRecords(0); setError((e as Error).message); }
      }
    })();
    return () => { cancelled = true; };
  }, [mode, table, dataRefs]);

  // Preview the first label with real data.
  useEffect(() => {
    const c = preview.current;
    if (!c) return;
    (async () => {
      await Promise.all(tpl.elements.map((e) => (e.type === "image" && e.src ? loadImage(e.src).catch(() => null) : null)));
      const k = Math.min(300 / tpl.widthMm, 180 / tpl.heightMm);
      c.width = Math.round(tpl.widthMm * k);
      c.height = Math.round(tpl.heightMm * k);
      const ctx = c.getContext("2d")!;
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, c.width, c.height);
      drawLabel(ctx, tpl.elements, (el) => elementValue(el, 0, linked), k);
    })();
  }, [linked, tpl]);

  const request = () => buildPrintRequest(tpl, labels, linked, { printer, dpi, copies: jobCopies });

  // Naming choices: the label's own text/barcode fields, then every Excel table column.
  const fieldOptions = tpl.elements
    .filter((e) => e.type === "text" || e.type === "barcode")
    .map((e) => ({ value: `${FIELD}${e.id}`, label: `Label field: ${e.name}` }));
  const columnOptions = [...new Set([...refs, ...(columns ?? [])])].map((r) => ({ value: r, label: r }));

  // First time for this template (or if the saved choice no longer exists): prefer a
  // product-like column, then a product-like field, else the date only.
  useEffect(() => {
    if (columns === null) return; // wait for Excel's columns before judging the choice
    const all = [...fieldOptions, ...columnOptions].map((o) => o.value);
    if (nameRef && all.includes(nameRef)) return;
    if (!nameRef && nameChosen) return; // the user picked "(date only)"
    const product = /product|description|item|material/i;
    const preferred =
      columnOptions.find((o) => product.test(o.value))?.value ??
      fieldOptions.find((o) => product.test(o.label))?.value ??
      columnOptions[0]?.value ?? "";
    setNameRef(preferred);
  }, [columns, refs]); // eslint-disable-line react-hooks/exhaustive-deps

  const labelFor = (i: number) => {
    if (!nameRef) return "";
    if (isField(nameRef)) {
      const el = tpl.elements.find((e) => e.id === nameRef.slice(FIELD.length));
      return el ? elementValue(el, i, linked).split("\n")[0].trim() : "";
    }
    return resolveSource({ kind: "linked", ref: nameRef }, i, linked);
  };
  const month = [new Date().getFullYear(), new Date().toLocaleString("en-GB", { month: "long" })].join("\\");
  const today = fileDay();
  const exampleName = [today, labelFor(0)].filter(Boolean).join(" ") + (note.trim() ? ` - ${note.trim()}` : "");

  /** Saves one editable .nlbl per printed label to Printed Labels\{yyyy}\{Month}. */
  const keepPrintedCopies = async () => {
    if (!keepCopy || records === 0) return;
    try {
      const copiesToSave = Array.from({ length: labels }, (_, i) => ({ label: labelFor(i), ...buildNlblRequest(tpl, i, linked) }));
      const res = await api.savePrinted({ template: tpl, note: note.trim(), copies: copiesToSave });
      toast(`Saved ${res.files.length} printed label${res.files.length === 1 ? "" : "s"} to ${res.folder}`, "success");
    } catch (e) {
      toast(`Printed, but saving the copy failed: ${(e as Error).message}`, "error");
    }
  };

  /** Adds each printed label to the template's history table (and its Excel table). */
  const recordPrinted = async (printerName: string, printDpi: number) => {
    if (!tpl.history?.tableId) return;
    if (!history) {
      toast("Printed, but not added to the history: its history table is missing.", "error");
      return;
    }
    try {
      await recordHistory(history, {
        template: tpl, printer: printerName, dpi: printDpi, copies: jobCopies,
        labels: historyLabels(tpl, history, labels, linked, columns ?? []),
      });
    } catch (e) {
      toast(`Printed, but adding it to the history failed: ${(e as Error).message}`, "error");
    }
  };

  const doPrint = async () => {
    if (!printer) return setError("Choose a printer.");
    if (records === 0) return setError("Nothing to print. Select rows in Excel or choose a table.");
    if (!answered()) return;
    setBusy("Printing…");
    try {
      const res = await api.print(await request());
      toast(`Sent ${res.labels} label${res.labels === 1 ? "" : "s"} to ${res.printer}`, "success");
      await recordPrinted(res.printer, dpi);
      await keepPrintedCopies();
      onClose();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const copyZpl = async () => {
    if (!answered()) return;
    setBusy("Building ZPL…");
    try {
      const zpl = await api.zpl(await request());
      await navigator.clipboard.writeText(zpl).catch(() => {
        const w = window.open("", "_blank");
        w?.document.write(`<pre>${zpl.replace(/</g, "&lt;")}</pre>`);
      });
      toast("ZPL copied to clipboard", "success");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const savePdf = async () => {
    if (records === 0) return setError("Nothing to save. Select rows in Excel or choose a table.");
    setError(null);
    if (!answered()) return;
    setBusy("Rendering…");
    try {
      const pages = await buildPdfPages(tpl, labels, linked, pdfDpi, (n) => setBusy(`Rendering ${n}/${labels}…`));
      setBusy("Saving PDF…");
      const res = await api.savePdf({
        templateId: tpl.id, fileName: pdfName.trim(), widthMm: tpl.widthMm, heightMm: tpl.heightMm,
        dpi: pdfDpi, copies: jobCopies, open: openPdf, pages,
      });
      toast(`Saved ${res.pages} page${res.pages === 1 ? "" : "s"} to ${res.path}`, "success");
      if (!openPdf) api.showFile(res.path).catch(() => undefined);
      await recordPrinted("PDF", pdfDpi);
      await keepPrintedCopies();
      onClose();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const modeOptions: { value: RecordMode; label: string }[] = [
    { value: "single", label: "Active row only" },
    { value: "selection", label: "Selected rows" },
    ...(tables.length ? [{ value: "table" as RecordMode, label: "All rows of a table" }] : []),
  ];

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-modal aria-labelledby="print-title">
        <h3 id="print-title">Print or save labels</h3>
        <canvas ref={preview} className="print-preview" />
        {prompts.length > 0 && (
          <div className="print-inputs">
            {prompts.map((p, i) => (
              <Field key={p.key} label={p.prompt}>
                <input className="input" autoFocus={i === 0} value={answers[p.key] ?? ""}
                  onChange={(e) => { setAnswers((a) => ({ ...a, [p.key]: e.target.value })); setError(null); }} />
              </Field>
            ))}
            {labels > 1 && <p className="field-hint">These values go on all {labels} labels.</p>}
          </div>
        )}
        <Segmented value={dest} onChange={setDest}
          options={[{ value: "printer", label: "Label printer" }, { value: "pdf", label: "PDF file" }]} />
        {dest === "printer" ? (
          <>
            <Field label="Printer">
              <Select value={printer} options={printers.length ? printers.map((p) => ({ value: p.name, label: p.name + (p.isDefault ? " (default)" : "") })) : [{ value: "", label: "No printers found" }]}
                onChange={setPrinter} />
            </Field>
            <p className="field-hint">You can also type a network printer below as tcp://192.168.1.50:9100</p>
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
          </>
        ) : (
          <>
            <Field label="File name" hint="Saved to the PDF folder inside your templates folder. One page per label.">
              <input className="input" value={pdfName} onChange={(e) => setPdfName(e.target.value)} />
            </Field>
            <div className="row2">
              <Field label="Resolution">
                <Select value={pdfDpi} options={[{ value: 203, label: "203 dpi" }, { value: 300, label: "300 dpi" }, { value: 600, label: "600 dpi" }]} onChange={setPdfDpi} />
              </Field>
              <Field label="Copies per label">
                <NumberField value={copies} decimals={0} min={1} max={999} onChange={setCopies} />
              </Field>
            </div>
            <Checkbox checked={openPdf} onChange={setOpenPdf}>Open the PDF when saved (print it from there to any printer)</Checkbox>
          </>
        )}
        <Field label="Rows to print" hint={isExcel() ? undefined : "Excel not detected — printing one label with placeholder data."}>
          <Select value={mode} options={modeOptions} onChange={setMode} />
        </Field>
        {mode === "table" && (
          <Field label="Table">
            <Select value={table} options={tables} onChange={setTable} />
          </Field>
        )}
        <div className="printed-copy">
          <Checkbox checked={keepCopy} onChange={setKeepCopy}>Save a copy of each label to Printed Labels</Checkbox>
          {keepCopy && (
            <>
              <div className="row2">
                <Field label="Name files by">
                  <div className="select">
                    <select value={nameRef} onChange={(e) => { setNameRef(e.target.value); setNameChosen(true); }}>
                      <option value="">(date only)</option>
                      {fieldOptions.length > 0 && (
                        <optgroup label="Label fields">
                          {fieldOptions.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                        </optgroup>
                      )}
                      {columnOptions.length > 0 && (
                        <optgroup label="Excel columns">
                          {columnOptions.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                        </optgroup>
                      )}
                    </select>
                  </div>
                </Field>
                <Field label="Add to name">
                  <input className="input" value={note} maxLength={60} placeholder="e.g. Guill" onChange={(e) => setNote(e.target.value)} />
                </Field>
              </div>
              <p className="field-hint">Printed Labels\{month}\{exampleName}.nlbl{labels > 1 ? ` (+${labels - 1} more)` : ""}</p>
            </>
          )}
        </div>
        {tpl.history?.tableId && (
          <p className="field-hint">{history ? `Each label is added to the “${history.name}” history.` : "Loading history table…"}</p>
        )}
        <p className="summary">
          {records} label{records === 1 ? "" : "s"} × {copies} cop{copies === 1 ? "y" : "ies"}
          {eachCopy && <span className="field-hint"> · the counter goes up on every copy ({labels} different labels)</span>}
        </p>
        {error && <div className="banner error">{error}</div>}
        <div className="form-footer">
          <button className="btn outline" onClick={onClose}>Cancel</button>
          {dest === "printer" ? (
            <>
              <button className="btn outline" onClick={copyZpl} disabled={!!busy}>Copy ZPL</button>
              <button className="btn primary" onClick={doPrint} disabled={!!busy}>{busy ?? "Print"}</button>
            </>
          ) : (
            <button className="btn primary" onClick={savePdf} disabled={!!busy}>{busy ?? "Save PDF"}</button>
          )}
        </div>
      </div>
    </div>
  );
}

/** Prefix marking a "name by label field" choice (vs an Excel column ref). */
const FIELD = "field:";

interface PrintedPrefs { keepCopy: boolean; nameRef: string; note: string; nameChosen: boolean }

function readPrefs(key: string): Partial<PrintedPrefs> | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as Partial<PrintedPrefs>) : null;
  } catch {
    return null;
  }
}

function writePrefs(key: string, prefs: PrintedPrefs) {
  try {
    localStorage.setItem(key, JSON.stringify(prefs));
  } catch {
    /* storage unavailable: preferences just aren't remembered */
  }
}
