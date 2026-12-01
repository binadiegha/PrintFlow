import { useEffect, useMemo, useState } from "react";
import { api } from "../api";
import type { Route } from "../App";
import { Header, type MenuItem } from "../components/Header";
import { IconFolder, IconPlusCircle, IconTemplate, IconTrash } from "../components/icons";
import { toast } from "../components/Toast";
import { confirmDialog } from "../components/Confirm";
import { Pager, pageOf, usePageSize } from "../components/Pager";
import type { TemplateSummary } from "../model";

export function TemplatesList({ go, menu }: { go: (r: Route) => void; menu: MenuItem[] }) {
  const [items, setItems] = useState<TemplateSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const [size, setSize] = usePageSize("pf.templates.pageSize");
  const filtered = useMemo(() => {
    const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return (items ?? []).filter((t) => words.every((w) => t.name.toLowerCase().includes(w)));
  }, [items, query]);
  const shown = pageOf(filtered, page, size);

  const load = () =>
    api.listTemplates()
      .then((t) => { setItems(t); setError(null); })
      .catch((e: Error) => { setItems([]); setError(e.message); });

  useEffect(() => void load(), []);

  const remove = async (t: TemplateSummary) => {
    const ok = await confirmDialog(`Delete "${t.name}"? Its files (.pflabel.json, .nlbl, .zpl) will be moved to the .deleted folder.`, { confirmLabel: "Delete", danger: true });
    if (!ok) return;
    try {
      await api.deleteTemplate(t.id);
      toast(`Deleted ${t.name}`, "success");
      load();
    } catch (e) {
      toast((e as Error).message, "error");
    }
  };

  return (
    <div className="screen">
      <Header menu={menu} />
      <div className="page">
        <div className="page-head">
          <h2>Templates</h2>
          <button className="icon-btn" aria-label="Create template" onClick={() => go({ name: "create" })}>
            <IconPlusCircle />
          </button>
        </div>

        {error && <div className="banner error">{error}</div>}

        {items === null ? (
          <div className="muted center pad">Loading…</div>
        ) : items.length === 0 ? (
          <div className="empty">
            <IconTemplate />
            <p>You currently do not have any templates. Your templates will be displayed on this page</p>
            <button className="link" onClick={() => go({ name: "create" })}>Create Template</button>
          </div>
        ) : (
          <>
          <input className="input template-search" placeholder="Search templates…" value={query} aria-label="Search templates"
            onChange={(e) => { setQuery(e.target.value); setPage(0); }} />
          {filtered.length === 0 && <p className="muted center pad">No templates match “{query.trim()}”.</p>}
          <ul className="template-list">
            {shown.rows.map((t) => (
              <li key={t.id}>
                <button className="template-row" onClick={() => go({ name: "editor", id: t.id })}>
                  <IconFolder />
                  <span className="name">{t.name}</span>
                  <span className="meta">
                    {(t.widthMm / 10).toFixed(1)} × {(t.heightMm / 10).toFixed(1)} cm{t.hasNlbl ? " · .nlbl" : ""}
                  </span>
                </button>
                <button className="icon-btn ghost" aria-label={`Delete ${t.name}`} onClick={() => remove(t)}>
                  <IconTrash />
                </button>
              </li>
            ))}
          </ul>
          <Pager page={shown.page} pages={shown.pages} size={size} total={filtered.length} onPage={setPage} onSize={setSize} />
          </>
        )}
      </div>
    </div>
  );
}
