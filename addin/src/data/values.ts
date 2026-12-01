import { symbologyInfo, type BarcodeElement, type DataSource, type LabelElement } from "../model";
import { aiDef, composeBracketed, composeDigitalLink, sampleValue, withCheckDigit } from "./gs1";

/** Values of linked refs for each record, keyed by the ref string. */
export type LinkedValues = Map<string, string[]>;

/**
 * Values from the active Excel row, used whenever no explicit record data is
 * passed (editor preview, saved .nlbl/.zpl). Null outside Excel.
 */
let previewValues: LinkedValues | null = null;
export const setPreviewValues = (v: LinkedValues | null) => { previewValues = v; };
export const hasPreviewValue = (ref: string) => !!previewValues?.has(ref);

export function formatDate(d: Date, format: string): string {
  const pad = (n: number, w = 2) => String(n).padStart(w, "0");
  const tokens: Record<string, string> = {
    yyyy: String(d.getFullYear()),
    yy: pad(d.getFullYear() % 100),
    MMM: d.toLocaleString("en", { month: "short" }),
    MM: pad(d.getMonth() + 1),
    M: String(d.getMonth() + 1),
    dd: pad(d.getDate()),
    d: String(d.getDate()),
    HH: pad(d.getHours()),
    mm: pad(d.getMinutes()),
  };
  return format.replace(/yyyy|yy|MMM|MM|M|dd|d|HH|mm/g, (t) => tokens[t]);
}

/**
 * Key in LinkedValues for an answer typed in the print dialog. Fields that ask the
 * same question share one answer.
 */
export const inputKey = (prompt: string) => `?input:${prompt.trim().toLowerCase()}`;

export function counterValue(src: Extract<DataSource, { kind: "counter" }>, index: number): string {
  const n = src.start + (src.mode === "increment" ? 1 : -1) * src.step * index;
  return src.padding > 0 ? String(n).padStart(src.padding, "0") : String(n);
}

/**
 * Resolves a source for record `index`. When `linked` is omitted (editor preview),
 * linked data shows its reference in braces.
 */
export function resolveSource(src: DataSource, index: number, linked?: LinkedValues): string {
  switch (src.kind) {
    case "fixed":
      return src.value;
    case "linked":
      if (!linked) {
        const live = previewValues?.get(src.ref.trim())?.[0];
        if (live !== undefined) return live;
        return src.ref ? `{${src.ref}}` : "{linked data}";
      }
      return linked.get(src.ref)?.[index] ?? "";
    case "counter":
      return counterValue(src, index);
    case "input": {
      const typed = linked?.get(inputKey(src.prompt));
      if (typed) return typed[0] ?? "";
      // Editor preview: the starting answer, or the question as a placeholder.
      return linked || src.value ? src.value : `{${src.prompt.trim() || "typed when printing"}}`;
    }
    case "date": {
      const d = new Date();
      d.setDate(d.getDate() + src.offsetDays);
      return formatDate(d, src.format);
    }
  }
}

/** Resolved Application Identifier values for a GS1 barcode (check digits completed). */
export function gs1Fields(el: BarcodeElement, index: number, linked?: LinkedValues) {
  return el.ais.map((f) => {
    // In the editor preview, linked AIs show a valid sample so the symbol still renders.
    const live = f.source.kind === "linked" && hasPreviewValue(f.source.ref.trim());
    const unknown = (f.source.kind === "linked" && !live) || (f.source.kind === "input" && !f.source.value);
    const raw = !linked && unknown ? sampleValue(f.ai) : f.prefix + resolveSource(f.source, index, linked);
    const value = f.autoCheckDigit ? withCheckDigit(aiDef(f.ai), raw.trim()) : raw.trim();
    return { ai: f.ai, value };
  });
}

/** The data encoded in a barcode for record `index`. */
export function barcodeData(el: BarcodeElement, index: number, linked?: LinkedValues): string {
  if (!symbologyInfo(el.symbology).gs1) return resolveSource(el.source, index, linked);
  const fields = gs1Fields(el, index, linked);
  if (fields.length === 0) return "";
  if (el.symbology === "gs1dlqrcode" || el.symbology === "gs1dldatamatrix") return composeDigitalLink(el.dlDomain, fields);
  return composeBracketed(fields);
}

/**
 * Key prefix in LinkedValues for an element's already-resolved value, used to reprint
 * a label from history exactly as it was printed.
 */
export const FROZEN = "#element:";

/** The final text/data an element prints for record `index` (empty for non-data elements). */
export function elementValue(el: LabelElement, index: number, linked?: LinkedValues): string {
  const frozen = linked?.get(FROZEN + el.id);
  if (frozen) return frozen[index] ?? "";
  if (el.type === "text") return el.prefix + resolveSource(el.source, index, linked);
  if (el.type === "barcode") {
    try {
      return barcodeData(el, index, linked);
    } catch (e) {
      return `!${(e as Error).message}`;
    }
  }
  return "";
}

function sourcesOf(el: LabelElement): DataSource[] {
  if (el.type === "text") return [el.source];
  if (el.type === "barcode") return symbologyInfo(el.symbology).gs1 ? el.ais.map((f) => f.source) : [el.source];
  return [];
}

export function linkedRefs(elements: LabelElement[]): string[] {
  const refs = new Set<string>();
  for (const src of elements.flatMap(sourcesOf)) {
    if (src.kind === "linked" && src.ref.trim()) refs.add(src.ref.trim());
  }
  return [...refs];
}

/** True when any text, barcode or GS1 field on the label is a counter. */
export const usesCounter = (elements: LabelElement[]) => elements.flatMap(sourcesOf).some((s) => s.kind === "counter");

/**
 * Repeats each record's values `copies` times (r1, r1, r2, r2…) so every copy is its own
 * label and counters go up on each one. Values shared by all labels are left as they are.
 */
export function perCopy(linked: LinkedValues, records: number, copies: number): LinkedValues {
  if (copies <= 1) return linked;
  return new Map([...linked].map(([key, values]) =>
    [key, values.length === records ? values.flatMap((v) => Array<string>(copies).fill(v)) : values]));
}

/** The questions the print dialog asks for this label, each once, with its starting answer. */
export function inputPrompts(elements: LabelElement[]): { key: string; prompt: string; value: string }[] {
  const out = new Map<string, { key: string; prompt: string; value: string }>();
  for (const src of elements.flatMap(sourcesOf)) {
    if (src.kind !== "input") continue;
    const key = inputKey(src.prompt);
    const seen = out.get(key);
    if (!seen) out.set(key, { key, prompt: src.prompt.trim() || "Value", value: src.value });
    else if (!seen.value) seen.value = src.value;
  }
  return [...out.values()];
}

export function counterPreview(src: Extract<DataSource, { kind: "counter" }>): string {
  return Array.from({ length: 11 }, (_, i) => counterValue(src, i)).join(",") + "...";
}
