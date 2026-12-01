import { useEffect, useState, type ReactNode } from "react";
import { IconChevronDown, IconChevronUp } from "./icons";

export function Logo({ size = "sm" }: { size?: "sm" | "lg" }) {
  return (
    <span className={`logo logo-${size}`}>
      PrintFlow
      <span className="logo-bars">
        <i /><i /><i />
      </span>
    </span>
  );
}

export function SectionTitle({ children }: { children: ReactNode }) {
  return <div className="section-title">{children}</div>;
}

export function Field({ label, children, hint }: { label?: string; children: ReactNode; hint?: ReactNode }) {
  return (
    <label className="field">
      {label && <span className="field-label">{label}</span>}
      {children}
      {hint && <span className="field-hint">{hint}</span>}
    </label>
  );
}

export function Segmented<T extends string>({ value, options, onChange }: {
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
}) {
  return (
    <div className="segmented" role="tablist">
      {options.map((o) => (
        <button key={o.value} role="tab" aria-selected={o.value === value}
          className={o.value === value ? "active" : ""} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Select<T extends string | number>({ value, options, onChange, compact }: {
  value: T;
  options: { value: T; label: string }[] | T[];
  onChange: (v: T) => void;
  compact?: boolean;
}) {
  const opts = (options as unknown[]).map((o) =>
    typeof o === "object" ? (o as { value: T; label: string }) : { value: o as T, label: String(o) },
  );
  return (
    <div className={`select ${compact ? "compact" : ""}`}>
      <select value={String(value)} onChange={(e) => {
        const hit = opts.find((o) => String(o.value) === e.target.value);
        if (hit) onChange(hit.value);
      }}>
        {opts.map((o) => <option key={String(o.value)} value={String(o.value)}>{o.label}</option>)}
      </select>
      <IconChevronDown className="select-chevron" />
    </div>
  );
}

/** Number input with up/down steppers and a unit suffix, matching the design's spinners. */
export function NumberField({ value, onChange, step = 1, min, max, unit, decimals = 2 }: {
  value: number;
  onChange: (v: number) => void;
  step?: number;
  min?: number;
  max?: number;
  unit?: string;
  decimals?: number;
}) {
  const fmt = (v: number) => String(Number(v.toFixed(decimals)));
  const [text, setText] = useState(fmt(value));
  useEffect(() => setText(fmt(value)), [value]); // eslint-disable-line react-hooks/exhaustive-deps
  const clamp = (v: number) => Math.min(max ?? Infinity, Math.max(min ?? -Infinity, v));
  const commit = (raw: string) => {
    const v = parseFloat(raw);
    if (Number.isFinite(v)) onChange(clamp(v));
    else setText(fmt(value));
  };
  const bump = (d: number) => onChange(clamp(Number((value + d).toFixed(decimals))));
  return (
    <div className="number">
      <input value={text} inputMode="decimal"
        onChange={(e) => setText(e.target.value)}
        onBlur={(e) => commit(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") commit((e.target as HTMLInputElement).value);
          if (e.key === "ArrowUp") { e.preventDefault(); bump(step); }
          if (e.key === "ArrowDown") { e.preventDefault(); bump(-step); }
        }} />
      {unit && <span className="unit">{unit}</span>}
      <span className="steppers">
        <button type="button" tabIndex={-1} onClick={() => bump(step)} aria-label="Increase"><IconChevronUp /></button>
        <button type="button" tabIndex={-1} onClick={() => bump(-step)} aria-label="Decrease"><IconChevronDown /></button>
      </span>
    </div>
  );
}

export function Checkbox({ checked, onChange, children }: { checked: boolean; onChange: (v: boolean) => void; children: ReactNode }) {
  return (
    <label className="checkbox">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>{children}</span>
    </label>
  );
}

export function ColorField({ value, onChange, label, allowNone }: {
  value: string | null;
  onChange: (v: string | null) => void;
  label: string;
  allowNone?: boolean;
}) {
  return (
    <div className="color-field">
      <label className={`swatch ${value ? "" : "none"}`} style={{ background: value ?? undefined }}>
        <input type="color" value={value ?? "#000000"} onChange={(e) => onChange(e.target.value)} />
      </label>
      <span>{label}</span>
      {allowNone && (
        <button type="button" className="link small" onClick={() => onChange(value ? null : "#000000")}>
          {value ? "No fill" : "Add fill"}
        </button>
      )}
    </div>
  );
}

export function Slider({ value, min, max, onChange, unit }: {
  value: number; min: number; max: number; onChange: (v: number) => void; unit: string;
}) {
  const pct = ((value - min) / (max - min)) * 100;
  return (
    <div className="slider">
      <div className="slider-scale"><span>{min.toFixed(1)}</span><span>{max.toFixed(1)}</span></div>
      <input type="range" min={min} max={max} value={value} onChange={(e) => onChange(Number(e.target.value))}
        style={{ ["--pct" as string]: `${pct}%` }} />
      <div className="slider-value">{Math.round(value)} {unit}</div>
    </div>
  );
}
