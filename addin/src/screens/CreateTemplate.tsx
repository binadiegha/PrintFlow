import { useEffect, useState } from "react";
import { api } from "../api";
import type { Route } from "../App";
import { Header, type MenuItem } from "../components/Header";
import { Checkbox, Field, NumberField, Select } from "../components/fields";
import { toast } from "../components/Toast";
import { newTemplate, type HistoryTable } from "../model";

const PRESETS = [
  { value: "custom", label: "Custom size", w: 0, h: 0 },
  { value: "a5", label: "A5 (21.0 × 14.8 cm)", w: 21, h: 14.8 },
  { value: "4x6", label: '4 × 6" (10.2 × 15.2 cm)', w: 10.16, h: 15.24 },
  { value: "4x3", label: '4 × 3" (10.2 × 7.6 cm)', w: 10.16, h: 7.62 },
  { value: "4x2", label: '4 × 2" (10.2 × 5.1 cm)', w: 10.16, h: 5.08 },
  { value: "2x1", label: '2 × 1" (5.1 × 2.5 cm)', w: 5.08, h: 2.54 },
];

export function CreateTemplate({ go, menu }: { go: (r: Route) => void; menu: MenuItem[] }) {
  const [name, setName] = useState("");
  const [width, setWidth] = useState(21.0);
  const [height, setHeight] = useState(14.8);
  const [preset, setPreset] = useState("a5");
  const [saveNlbl, setSaveNlbl] = useState(true);
  const [saveLogs, setSaveLogs] = useState(false);
  const [historyId, setHistoryId] = useState("");
  const [historyTables, setHistoryTables] = useState<HistoryTable[]>([]);
  useEffect(() => { api.historyTables().then(setHistoryTables).catch(() => setHistoryTables([])); }, []);
  const [busy, setBusy] = useState(false);
  const [touched, setTouched] = useState(false);

  const nameError = touched && !name.trim() ? "Give the template a title" : null;

  const create = async () => {
    setTouched(true);
    if (!name.trim() || width <= 0 || height <= 0) return;
    setBusy(true);
    try {
      const tpl = newTemplate(name.trim(), width * 10, height * 10, { saveNlbl, saveLogs });
      if (historyId) tpl.history = { tableId: historyId, columns: {} };
      const t = await api.createTemplate(tpl);
      toast(`Created ${t.name}`, "success");
      if (t.notice) toast(t.notice, "error");
      if (saveNlbl) await api.exportNlbl(t.id, { texts: [], graphics: [] }).catch((e: Error) => toast(e.message, "error"));
      go({ name: "editor", id: t.id });
    } catch (e) {
      toast((e as Error).message, "error");
      setBusy(false);
    }
  };

  return (
    <div className="screen">
      <Header title="Create Template" menu={menu} />
      <form className="page form" onSubmit={(e) => { e.preventDefault(); create(); }}>
        <Field label="Template Title" hint={nameError && <span className="error-text">{nameError}</span>}>
          <input className={`input ${nameError ? "invalid" : ""}`} autoFocus placeholder="Enter template title here"
            value={name} onChange={(e) => setName(e.target.value)} onBlur={() => setTouched(true)} maxLength={80} />
        </Field>

        <Field label="Size">
          <Select value={preset} options={PRESETS.map(({ value, label }) => ({ value, label }))} onChange={(v) => {
            setPreset(v);
            const p = PRESETS.find((x) => x.value === v)!;
            if (p.w) { setWidth(p.w); setHeight(p.h); }
          }} />
        </Field>

        <div className="row2">
          <Field label="Width (cm)">
            <NumberField value={width} step={0.1} min={0.5} max={100} decimals={2}
              onChange={(v) => { setWidth(v); setPreset("custom"); }} />
          </Field>
          <Field label="Height (cm)">
            <NumberField value={height} step={0.1} min={0.5} max={100} decimals={2}
              onChange={(v) => { setHeight(v); setPreset("custom"); }} />
          </Field>
        </div>

        {historyTables.length > 0 && (
          <Field label="History table" hint="Every label printed from this template is added to this table. You can change it later in the label settings.">
            <Select value={historyId} options={[{ value: "", label: "Don't keep a history" }, ...historyTables.map((t) => ({ value: t.id, label: t.name }))]}
              onChange={setHistoryId} />
          </Field>
        )}

        <div className="stack">
          <Checkbox checked={saveNlbl} onChange={setSaveNlbl}>Save .nlbl template</Checkbox>
          <Checkbox checked={saveLogs} onChange={setSaveLogs}>Save log files</Checkbox>
        </div>

        <div className="form-footer">
          <button type="button" className="btn outline" onClick={() => go({ name: "templates" })}>Cancel</button>
          <button type="submit" className="btn primary" disabled={busy}>{busy ? "Creating…" : "Create"}</button>
        </div>
      </form>
    </div>
  );
}
