import { useEffect, useState } from "react";
import { Field, NumberField, Select } from "../components/fields";
import { toast } from "../components/Toast";
import { datePattern } from "../data/dates";
import { isExcel, listTables, refFromSelection } from "../data/excel";
import { counterPreview, formatDate } from "../data/values";
import type { DataKind, DataSource } from "../model";

const KINDS: { value: DataKind; label: string }[] = [
  { value: "fixed", label: "Fixed Data" },
  { value: "linked", label: "Linked Data" },
  { value: "counter", label: "Counter" },
  { value: "date", label: "Date" },
  { value: "input", label: "Typed when printing" },
];

export const DATE_FORMATS = ["dd/MM/yyyy", "MM/dd/yyyy", "yyyy-MM-dd", "dd.MM.yyyy", "dd MMM yyyy", "dd.MM.yy", "dd/MM/yyyy HH:mm", "yyMMdd"];

/** Date formats with the one chosen in Settings first, so new date fields default to it. */
const preferredDateFormats = () => [datePattern(), ...DATE_FORMATS.filter((f) => f !== datePattern())];

function defaultSource(kind: DataKind, prev: DataSource, dateFormat: string, prompt: string): DataSource {
  switch (kind) {
    case "fixed": return { kind, value: prev.kind === "fixed" ? prev.value : "" };
    case "linked": return { kind, ref: "" };
    case "counter": return { kind, mode: "increment", start: 1, step: 1, padding: 0 };
    case "date": return { kind, format: dateFormat, offsetDays: 0 };
    case "input": return { kind, prompt, value: "" };
  }
}

/** Editor for a DataSource: fixed value, Excel link, counter, date or a value typed when printing. */
export function DataSourceFields({ src, onChange, label = "Data", fixedLabel = "Label", placeholder, multiline = true, dateFormats = preferredDateFormats(), defaultPrompt = "" }: {
  src: DataSource;
  onChange: (s: DataSource, key?: string) => void;
  label?: string;
  fixedLabel?: string;
  placeholder?: string;
  multiline?: boolean;
  dateFormats?: string[];
  /** Question used when switching to "Typed when printing", e.g. the object's name. */
  defaultPrompt?: string;
}) {
  const [tables, setTables] = useState<string[]>([]);
  useEffect(() => { if (src.kind === "linked") listTables().then(setTables).catch(() => setTables([])); }, [src.kind]);

  const fromSelection = async () => {
    try {
      const ref = await refFromSelection();
      if (src.kind === "linked") onChange({ ...src, ref });
    } catch (e) {
      toast((e as Error).message, "error");
    }
  };

  return (
    <>
      <Field label={label}>
        <Select value={src.kind} options={KINDS} onChange={(k) => onChange(defaultSource(k, src, dateFormats[0], defaultPrompt))} />
      </Field>

      {src.kind === "fixed" && (
        <Field label={fixedLabel}>
          {multiline ? (
            <textarea className="input textarea" placeholder={placeholder}
              value={src.value} onChange={(e) => onChange({ ...src, value: e.target.value }, "fixed")} />
          ) : (
            <input className="input" placeholder={placeholder}
              value={src.value} onChange={(e) => onChange({ ...src, value: e.target.value }, "fixed")} />
          )}
        </Field>
      )}

      {src.kind === "linked" && (
        <>
          <Field label="Source" hint="Link to a cell, a table column or a worksheet column, e.g. Orders[Delivery Date], Sheet1!B or A1.">
            <input className="input" list="pf-tables" placeholder="Table[Column]" value={src.ref}
              onChange={(e) => onChange({ ...src, ref: e.target.value }, "ref")} />
            <datalist id="pf-tables">{tables.map((t) => <option key={t} value={`${t}[`} />)}</datalist>
          </Field>
          <button className="btn small outline" onClick={fromSelection} disabled={!isExcel()}
            title={isExcel() ? "Select a cell or table column in Excel first" : "Only available inside Excel"}>
            Use selected cell / column
          </button>
        </>
      )}

      {src.kind === "input" && (
        <>
          <Field label="Question" hint="The print dialog asks for this before printing. Fields with the same question share one answer.">
            <input className="input" placeholder="e.g. Batch No" value={src.prompt}
              onChange={(e) => onChange({ ...src, prompt: e.target.value }, "prompt")} />
          </Field>
          <Field label="Filled in to start with (optional)">
            <input className="input" placeholder={placeholder} value={src.value}
              onChange={(e) => onChange({ ...src, value: e.target.value }, "inputValue")} />
          </Field>
        </>
      )}

      {src.kind === "counter" && (
        <>
          <Field label="Counter type">
            <Select value={src.mode} options={[{ value: "increment", label: "Increment" }, { value: "decrement", label: "Decrement" }]}
              onChange={(mode) => onChange({ ...src, mode })} />
          </Field>
          <div className="row2">
            <Field label="Initial value">
              <NumberField value={src.start} decimals={0} onChange={(start) => onChange({ ...src, start }, "start")} />
            </Field>
            <Field label="Step">
              <NumberField value={src.step} decimals={0} min={1} onChange={(step) => onChange({ ...src, step }, "step")} />
            </Field>
          </div>
          <Field label="Leading zeros (digits)">
            <NumberField value={src.padding} decimals={0} min={0} max={20} onChange={(padding) => onChange({ ...src, padding }, "pad")} />
          </Field>
          <p className="field-hint">Preview: {counterPreview(src)}</p>
        </>
      )}

      {src.kind === "date" && (
        <>
          <Field label="Format">
            <Select value={src.format}
              options={(dateFormats.includes(src.format) ? dateFormats : [src.format, ...dateFormats]).map((f) => ({ value: f, label: `${f}  (${formatDate(new Date(), f)})` }))}
              onChange={(format) => onChange({ ...src, format })} />
          </Field>
          <Field label="Offset (days from print date)">
            <NumberField value={src.offsetDays} decimals={0} onChange={(offsetDays) => onChange({ ...src, offsetDays }, "offset")} />
          </Field>
        </>
      )}
    </>
  );
}
