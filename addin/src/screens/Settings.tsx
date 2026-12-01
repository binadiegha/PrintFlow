import { useEffect, useState } from "react";
import { api, type PrinterInfo, type Settings } from "../api";
import type { Route } from "../App";
import { Header, type MenuItem } from "../components/Header";
import { Field, Select } from "../components/fields";
import { toast } from "../components/Toast";
import { DATE_STYLES, asDateStyle, fileDatePattern, formatDay, setDateStyle } from "../data/dates";

export function SettingsScreen({ go, menu }: { go: (r: Route) => void; menu: MenuItem[] }) {
  const [s, setS] = useState<Settings | null>(null);
  const [printers, setPrinters] = useState<PrinterInfo[]>([]);

  useEffect(() => {
    api.getSettings().then(setS).catch((e: Error) => toast(e.message, "error"));
    api.printers().then(setPrinters).catch(() => setPrinters([]));
  }, []);

  if (!s) return <div className="screen"><Header title="Settings" menu={menu} /><div className="page muted">Loading…</div></div>;

  const save = async () => {
    try {
      const saved = await api.saveSettings(s);
      setDateStyle(saved.dateFormat);
      setS(saved);
      toast("Settings saved", "success");
      go({ name: "templates" });
    } catch (e) {
      toast((e as Error).message, "error");
    }
  };

  const style = asDateStyle(s.dateFormat);

  return (
    <div className="screen">
      <Header title="Settings" menu={menu} />
      <div className="page form">
        <Field label="Templates folder" hint="Template files (.pflabel.json, .nlbl, .zpl) and saved PDFs (PDF subfolder) go here.">
          <input className="input" value={s.templatesFolder} onChange={(e) => setS({ ...s, templatesFolder: e.target.value })} />
        </Field>
        <Field label="Printed labels folder" hint={`Every print saves an editable .nlbl here, as Year\\Month\\${fileDatePattern(style).toLowerCase()} [column] - [your text].nlbl.`}>
          <input className="input" value={s.printedLabelsFolder ?? ""} onChange={(e) => setS({ ...s, printedLabelsFolder: e.target.value })} />
        </Field>
        <Field label="Date format" hint={`Used for dates in the history, its Excel files and the names of saved labels and PDFs. Today: ${formatDay(new Date(), style)}.`}>
          <Select value={style} options={DATE_STYLES} onChange={(v) => setS({ ...s, dateFormat: v })} />
        </Field>
        <Field label="Default printer">
          <Select value={s.defaultPrinter}
            options={[{ value: "", label: "Ask every time" }, ...printers.map((p) => ({ value: p.name, label: p.name }))]}
            onChange={(v) => setS({ ...s, defaultPrinter: v })} />
        </Field>
        <Field label="Default printer resolution">
          <Select value={s.defaultDpi} options={[{ value: 203, label: "203 dpi (8 dots/mm)" }, { value: 300, label: "300 dpi (12 dots/mm)" }, { value: 600, label: "600 dpi (24 dots/mm)" }]}
            onChange={(v) => setS({ ...s, defaultDpi: v })} />
        </Field>
        <div className="form-footer">
          <button className="btn outline" onClick={() => go({ name: "templates" })}>Cancel</button>
          <button className="btn primary" onClick={save}>Save</button>
        </div>
      </div>
    </div>
  );
}
