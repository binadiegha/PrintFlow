// The date format chosen in Settings (UK, US, ...), used wherever PrintFlow shows or
// names something by date. Label date fields keep their own format.

import { formatDate } from "./values";

export type DateStyle = "uk" | "us" | "iso" | "eu";

const PATTERNS: Record<DateStyle, string> = {
  uk: "dd/MM/yyyy",
  us: "MM/dd/yyyy",
  iso: "yyyy-MM-dd",
  eu: "dd.MM.yyyy",
};

export const DATE_STYLES: { value: DateStyle; label: string }[] = [
  { value: "uk", label: "UK (dd/mm/yyyy)" },
  { value: "us", label: "US (mm/dd/yyyy)" },
  { value: "eu", label: "European (dd.mm.yyyy)" },
  { value: "iso", label: "ISO (yyyy-mm-dd)" },
];

export const DEFAULT_DATE_STYLE: DateStyle = "uk";

let current: DateStyle = DEFAULT_DATE_STYLE;

export const asDateStyle = (v: unknown): DateStyle => (typeof v === "string" && v in PATTERNS ? (v as DateStyle) : DEFAULT_DATE_STYLE);
export const setDateStyle = (v: unknown) => { current = asDateStyle(v); };

/** The chosen date pattern in formatDate tokens, e.g. "dd/MM/yyyy". */
export const datePattern = (style = current) => PATTERNS[style];

/** The date pattern with file-name-safe separators, e.g. "dd.MM.yyyy". */
export const fileDatePattern = (style = current) => PATTERNS[style].replace(/\//g, ".");

/** Excel number format for a date (or date and time) column; separators are literal so Excel's locale can't swap them. */
export const excelDateFormat = (withTime = false, style = current) =>
  PATTERNS[style].toLowerCase().replace(/[/.-]/g, (c) => `\\${c}`) + (withTime ? " hh:mm:ss" : "");

/** Today (or `d`) in the chosen format. */
export const formatDay = (d = new Date(), style = current) => formatDate(d, PATTERNS[style]);

/** Today (or `d`) in the chosen format, safe for a file name. */
export const fileDay = (d = new Date(), style = current) => formatDate(d, fileDatePattern(style));

/** A stored "yyyy-MM-dd HH:mm:ss" stamp shown in the chosen format (date, time or both). */
export function formatStamp(stamp: string | null | undefined, part: "dateTime" | "date" | "time" = "dateTime"): string {
  if (!stamp) return "";
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}:\d{2}(?::\d{2})?)/.exec(stamp);
  if (!m) return stamp;
  const date = formatDate(new Date(+m[1], +m[2] - 1, +m[3]), PATTERNS[current]);
  return part === "date" ? date : part === "time" ? m[4] : `${date} ${m[4]}`;
}
