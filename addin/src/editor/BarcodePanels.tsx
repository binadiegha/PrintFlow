import { useMemo } from "react";
import { Checkbox, ColorField, Field, SectionTitle, Select } from "../components/fields";
import { AIS, aiDef, lengthRange, validateAi } from "../data/gs1";
import { barcodeData, gs1Fields } from "../data/values";
import {
  newGs1Field, SYMBOLOGIES, symbologyInfo,
  type BarcodeElement, type Gs1Field, type LabelElement, type Symbology,
} from "../model";
import { barcodeMinWidthMm, renderBarcode } from "../render/draw";
import { DataSourceFields } from "./DataSourceFields";

type Update = (patch: Partial<LabelElement>, key?: string) => void;

const GTIN_ONLY: Symbology[] = ["databaromni", "databartruncated", "databarstacked", "databarstackedomni", "databarlimited"];

const PRESETS: { label: string; ais: string[]; symbology?: Symbology }[] = [
  { label: "SSCC pallet label", ais: ["00"], symbology: "gs1-128" },
  { label: "GTIN + batch + expiry", ais: ["01", "10", "17"] },
  { label: "GTIN + serial (UDI)", ais: ["01", "17", "10", "21"], symbology: "gs1datamatrix" },
  { label: "GTIN + net weight", ais: ["01", "3103"] },
  { label: "Case: GTIN + count + batch", ais: ["02", "37", "10"], symbology: "gs1-128" },
];

const aiOptions = AIS.map((a) => ({ value: a.ai, label: `(${a.ai}${a.decimals ? "n" : ""}) ${a.title}` }));
const GROUPS = ["GS1 linear", "GS1 2D", "Retail (EAN/UPC)", "Other"] as const;

// ---- Style tab ----------------------------------------------------------------------

export function BarcodeStylePanel({ el, update }: { el: BarcodeElement; update: Update }) {
  const info = symbologyInfo(el.symbology);
  return (
    <>
      <SectionTitle>Barcode</SectionTitle>
      <Field label="Type" hint={info.hint}>
        <div className="select">
          <select value={el.symbology} onChange={(e) => {
            const symbology = e.target.value as Symbology;
            const next = symbologyInfo(symbology);
            const patch: Partial<BarcodeElement> = { symbology };
            if (next.twoD && !info.twoD) patch.height = el.width;
            // Switching into GS1 with no AIs yet: start from GTIN.
            if (next.gs1 && el.ais.length === 0) patch.ais = [newGs1Field("01")];
            if (GTIN_ONLY.includes(symbology)) patch.ais = (patch.ais ?? el.ais).filter((f) => f.ai === "01").slice(0, 1);
            if (GTIN_ONLY.includes(symbology) && patch.ais!.length === 0) patch.ais = [newGs1Field("01")];
            update(patch as Partial<LabelElement>);
          }}>
            {GROUPS.map((g) => (
              <optgroup key={g} label={g}>
                {SYMBOLOGIES.filter((s) => s.group === g).map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
              </optgroup>
            ))}
          </select>
        </div>
      </Field>
      {!info.twoD && <Checkbox checked={el.showText} onChange={(showText) => update({ showText })}>Show human-readable text</Checkbox>}
      <ColorField label="Bar colour" value={el.color} onChange={(c) => update({ color: c ?? "#000000" }, "color")} />
      <XDimension el={el} />
      <p className="field-hint">
        Bars are printed at a whole number of printer dots per module, so the symbol may be slightly narrower than its box.
        Label printers are monochrome; any colour prints black.
      </p>
    </>
  );
}

/** Shows the narrow-bar width (X-dimension) the printer will produce, against GS1 guidance. */
function XDimension({ el }: { el: BarcodeElement }) {
  let data = "";
  try { data = barcodeData(el, 0); } catch { return null; }
  const rows = [203, 300].map((dpi) => {
    const minMm = barcodeMinWidthMm(el, data, dpi);
    if (!minMm) return null;
    const modules = Math.round((minMm * dpi) / 25.4);
    const dots = Math.floor((el.width * dpi) / 25.4 / modules);
    return { dpi, x: dots > 0 ? (dots * 25.4) / dpi : 0 };
  }).filter((r): r is { dpi: number; x: number } => r !== null);
  if (rows.length === 0) return null;
  const logistics = el.symbology === "gs1-128" || el.symbology === "itf14";
  const min = logistics ? 0.495 : 0.25;
  return (
    <p className="field-hint">
      Bar width (X-dimension): {rows.map((r) => `${r.x ? r.x.toFixed(3) : "too narrow"} mm at ${r.dpi} dpi`).join(" · ")}.{" "}
      {rows.some((r) => r.x > 0 && r.x < min) && (
        <span className="error-text">
          GS1 recommends at least {min} mm{logistics ? " for logistics labels" : ""}; widen the barcode.
        </span>
      )}
    </p>
  );
}

// ---- Source tab -----------------------------------------------------------------------

/** Data entry for barcodes: plain data, or a GS1 Application Identifier builder. */
export function BarcodeSourcePanel({ el, update }: { el: BarcodeElement; update: Update }) {
  const info = symbologyInfo(el.symbology);
  const preview = useMemo(() => {
    try {
      return { data: barcodeData(el, 0), error: null as string | null };
    } catch (e) {
      return { data: "", error: (e as Error).message };
    }
  }, [el]);
  const render = preview.data ? renderBarcode(el, preview.data) : null;
  const symbolError = preview.error ?? (render instanceof Error ? render.message : null);

  if (!info.gs1) {
    return (
      <>
        <DataSourceFields src={el.source} onChange={(source, key) => update({ source }, key)} placeholder="Barcode data" defaultPrompt={el.name} />
        {info.hint && <p className="field-hint">{info.hint}</p>}
        {symbolError && <div className="banner error">{symbolError}</div>}
      </>
    );
  }

  const setAis = (ais: Gs1Field[], key?: string) => update({ ais } as Partial<LabelElement>, key);
  const setField = (id: string, patch: Partial<Gs1Field>, key?: string) =>
    setAis(el.ais.map((f) => (f.id === id ? { ...f, ...patch } : f)), key ? `${id}:${key}` : undefined);
  const move = (i: number, d: number) => {
    const next = [...el.ais];
    const [f] = next.splice(i, 1);
    next.splice(Math.max(0, Math.min(next.length, i + d)), 0, f);
    setAis(next);
  };
  const gtinOnly = GTIN_ONLY.includes(el.symbology);
  const isDl = el.symbology === "gs1dlqrcode" || el.symbology === "gs1dldatamatrix";
  const resolved = gs1Fields(el, 0);

  return (
    <>
      <SectionTitle>GS1 data</SectionTitle>
      {!gtinOnly && (
        <div className="chips wrap">
          {PRESETS.map((p) => (
            <button key={p.label} className="chip" onClick={() => update({
              ais: p.ais.map(newGs1Field),
              ...(p.symbology && !isDl ? { symbology: p.symbology } : {}),
            } as Partial<LabelElement>)}>
              {p.label}
            </button>
          ))}
        </div>
      )}

      {isDl && (
        <Field label="Resolver domain" hint="Scanners read the GS1 keys; phones open this web address.">
          <input className="input" value={el.dlDomain} placeholder="https://id.gs1.org"
            onChange={(e) => update({ dlDomain: e.target.value } as Partial<LabelElement>, "dl")} />
        </Field>
      )}

      {el.ais.map((f, i) => (
        <AiCard key={f.id} field={f} index={i} count={el.ais.length} locked={gtinOnly}
          resolvedValue={resolved[i]?.value ?? ""}
          onChange={(patch, key) => setField(f.id, patch, key)}
          onRemove={() => setAis(el.ais.filter((x) => x.id !== f.id))}
          onMove={(d) => move(i, d)} />
      ))}

      {!gtinOnly && (
        <Field label="Add Application Identifier">
          <div className="select">
            <select value="" onChange={(e) => e.target.value && setAis([...el.ais, newGs1Field(e.target.value)])}>
              <option value="">Choose an AI…</option>
              {aiOptions.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          </div>
        </Field>
      )}

      <Field label="Encoded data">
        <code className="encoded">{preview.data || "—"}</code>
      </Field>
      {symbolError
        ? <div className="banner error">{symbolError}</div>
        : el.ais.length > 0 && <p className="field-hint ok">Passes GS1 validation.</p>}
      <p className="field-hint">
        Order doesn't matter for scanning, but GS1 recommends fixed-length AIs (GTIN, dates) first. Separators (FNC1) are added automatically.
        Linked AIs preview with sample values.
      </p>
    </>
  );
}

function AiCard({ field, index, count, locked, resolvedValue, onChange, onRemove, onMove }: {
  field: Gs1Field;
  index: number;
  count: number;
  locked: boolean;
  resolvedValue: string;
  onChange: (patch: Partial<Gs1Field>, key?: string) => void;
  onRemove: () => void;
  onMove: (d: number) => void;
}) {
  const def = aiDef(field.ai);
  const family = def?.decimals ? def.ai : field.ai;
  const decimals = def?.decimals ? field.ai.slice(3) || "0" : null;
  const range = def ? lengthRange(def.format) : null;
  const error = field.source.kind === "linked" || (field.source.kind === "input" && !field.source.value) ? null : validateAi(field.ai, resolvedValue);
  const isDate = !!def?.date;

  return (
    <div className="ai-card">
      <div className="ai-head">
        <span className="ai-code">({field.ai})</span>
        <span className="ai-title">{def?.title ?? "Custom AI"}</span>
        {!locked && (
          <span className="ai-actions">
            <button className="icon-btn tiny" disabled={index === 0} onClick={() => onMove(-1)} aria-label="Move up">↑</button>
            <button className="icon-btn tiny" disabled={index === count - 1} onClick={() => onMove(1)} aria-label="Move down">↓</button>
            <button className="icon-btn tiny" onClick={onRemove} aria-label="Remove AI">✕</button>
          </span>
        )}
      </div>
      {!locked && (
        <div className="row2">
          <Field label="AI">
            <Select value={family} options={aiOptions} onChange={(ai) => {
              const d = aiDef(ai);
              onChange({ ai: d?.decimals ? `${ai}${decimals ?? "0"}` : ai });
            }} />
          </Field>
          {decimals !== null && (
            <Field label="Decimal places">
              <Select value={decimals} options={["0", "1", "2", "3", "4", "5"]} onChange={(n) => onChange({ ai: `${family}${n}` })} />
            </Field>
          )}
        </div>
      )}
      <DataSourceFields src={field.source} label="Value from" fixedLabel="Value" multiline={false}
        placeholder={def ? `${def.format}${isDate ? " (YYMMDD)" : ""}` : ""}
        dateFormats={isDate ? ["yyMMdd"] : undefined} defaultPrompt={def?.title ?? `AI (${field.ai})`}
        onChange={(source, key) => onChange({ source }, key)} />
      {field.source.kind !== "fixed" && (
        <Field label="Fixed prefix" hint="Added before the value, e.g. extension digit + GS1 company prefix for an SSCC serial.">
          <input className="input" value={field.prefix} onChange={(e) => onChange({ prefix: e.target.value }, "prefix")} />
        </Field>
      )}
      {def?.check && (
        <Checkbox checked={field.autoCheckDigit} onChange={(autoCheckDigit) => onChange({ autoCheckDigit })}>
          Add check digit automatically (enter {range ? range.max - 1 : ""} digits)
        </Checkbox>
      )}
      {decimals !== null && (
        <p className="field-hint">Enter {range?.max} digits with {decimals} implied decimal place{decimals === "1" ? "" : "s"}, e.g. 001250 = {(1250 / 10 ** Number(decimals)).toFixed(Number(decimals))}.</p>
      )}
      {error && <p className="field-hint error-text">{error}</p>}
    </div>
  );
}
