import { useEffect, useState } from "react";
import { api } from "../api";
import { Field, SectionTitle, Select } from "../components/fields";
import { FIELD, NONE, autoSource, isNumber, isValueColumn, sourceLabel } from "../data/history";
import { listTableColumns } from "../data/excel";
import type { HistoryTable, LabelTemplate, TemplateHistory } from "../model";

/**
 * Label settings: which history table this template's prints go to, and where each of
 * its "label data" columns gets its value (matched by name unless chosen here), and its
 * value for each "text" and "number" column.
 */
export function HistorySettings({ tpl, onChange }: { tpl: LabelTemplate; onChange: (h: TemplateHistory | undefined) => void }) {
  const [tables, setTables] = useState<HistoryTable[] | null>(null);
  const [excelColumns, setExcelColumns] = useState<string[]>([]);
  useEffect(() => {
    api.historyTables().then(setTables).catch(() => setTables([]));
    listTableColumns().then(setExcelColumns).catch(() => setExcelColumns([]));
  }, []);

  const tableId = tpl.history?.tableId ?? "";
  const table = tables?.find((t) => t.id === tableId) ?? null;
  const fields = tpl.elements.filter((e) => e.type === "text" || e.type === "barcode");

  const options = [
    { value: "", label: tables === null ? "Loading…" : "Don't keep a history" },
    ...(tables ?? []).map((t) => ({ value: t.id, label: t.name })),
    ...(tableId && tables && !table ? [{ value: tableId, label: "(deleted table)" }] : []),
  ];

  return (
    <>
      <SectionTitle>History</SectionTitle>
      <Field label="History table" hint={tables?.length === 0 ? "Create history tables from the ☰ menu → History." : "Every label printed from this template is added to this table."}>
        <Select value={tableId} options={options}
          onChange={(id) => onChange(id ? (id === tableId && tpl.history ? tpl.history : { tableId: id, columns: {}, values: {} }) : undefined)} />
      </Field>
      {table?.columns.filter((c) => c.kind === "data" || isValueColumn(c)).map((col) => {
        if (isValueColumn(col)) {
          const value = tpl.history?.values?.[col.id] ?? "";
          const bad = col.kind === "number" && !!value.trim() && !isNumber(value);
          return (
            <Field key={col.id} label={`${col.name} (${col.kind === "number" ? "number" : "text"})`}
              hint={bad ? <span className="error-text">Enter a number, e.g. 0 or 12.5</span> : undefined}>
              <input className={`input ${bad ? "invalid" : ""}`} value={value} inputMode={col.kind === "number" ? "decimal" : undefined}
                placeholder={col.kind === "number" ? "e.g. 0" : "Value recorded for every label"}
                onChange={(e) => onChange({ ...tpl.history!, values: { ...tpl.history!.values, [col.id]: e.target.value } })} />
            </Field>
          );
        }
        const chosen = tpl.history?.columns[col.id] ?? "";
        const auto = sourceLabel(tpl, autoSource(tpl, col, excelColumns));
        return (
          <Field key={col.id} label={col.name}>
            <div className="select">
              <select value={chosen} onChange={(e) => {
                const columns = { ...tpl.history!.columns };
                if (e.target.value) columns[col.id] = e.target.value;
                else delete columns[col.id];
                onChange({ ...tpl.history!, columns });
              }}>
                <option value="">Match by name: {auto}</option>
                <option value={NONE}>(leave empty)</option>
                {fields.length > 0 && (
                  <optgroup label="Label fields">
                    {fields.map((f) => <option key={f.id} value={FIELD + f.id}>{f.name}</option>)}
                  </optgroup>
                )}
                {excelColumns.length > 0 && (
                  <optgroup label="Excel columns">
                    {excelColumns.map((c) => <option key={c} value={c}>{c}</option>)}
                  </optgroup>
                )}
                {chosen && chosen !== NONE && !chosen.startsWith(FIELD) && !excelColumns.includes(chosen) && (
                  <option value={chosen}>{chosen}</option>
                )}
              </select>
            </div>
          </Field>
        );
      })}
    </>
  );
}
