import { useState } from "react";
import { Select } from "./fields";

export const PAGE_SIZES = [25, 50, 100];

/** Rows per page, remembered on this computer under `key`. */
export function usePageSize(key: string, fallback = 25): [number, (n: number) => void] {
  const [size, setSize] = useState(() => {
    try {
      const n = Number(localStorage.getItem(key));
      return PAGE_SIZES.includes(n) ? n : fallback;
    } catch {
      return fallback;
    }
  });
  const set = (n: number) => {
    setSize(n);
    try { localStorage.setItem(key, String(n)); } catch { /* not remembered */ }
  };
  return [size, set];
}

/** The slice of `items` on `page` (0-based), with the page clamped to what exists. */
export function pageOf<T>(items: T[], page: number, size: number): { rows: T[]; page: number; pages: number } {
  const pages = Math.max(1, Math.ceil(items.length / size));
  const p = Math.min(Math.max(0, page), pages - 1);
  return { rows: items.slice(p * size, (p + 1) * size), page: p, pages };
}

export function Pager({ page, pages, size, total, onPage, onSize }: {
  page: number;
  pages: number;
  size: number;
  total: number;
  onPage: (p: number) => void;
  onSize: (n: number) => void;
}) {
  if (total === 0) return null;
  const first = page * size + 1;
  const last = Math.min(total, (page + 1) * size);
  return (
    <div className="pager">
      <span className="pager-range">{first}–{last} of {total}</span>
      <button className="icon-btn tiny" aria-label="First page" disabled={page === 0} onClick={() => onPage(0)}>«</button>
      <button className="icon-btn tiny" aria-label="Previous page" disabled={page === 0} onClick={() => onPage(page - 1)}>‹</button>
      <span className="pager-page">{page + 1} / {pages}</span>
      <button className="icon-btn tiny" aria-label="Next page" disabled={page >= pages - 1} onClick={() => onPage(page + 1)}>›</button>
      <button className="icon-btn tiny" aria-label="Last page" disabled={page >= pages - 1} onClick={() => onPage(pages - 1)}>»</button>
      <Select compact value={size} options={PAGE_SIZES.map((n) => ({ value: n, label: `${n} / page` }))}
        onChange={(n) => { onSize(n); onPage(0); }} />
    </div>
  );
}
