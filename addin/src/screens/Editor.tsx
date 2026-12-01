import { useCallback, useEffect, useRef, useState } from "react";
import { api, type Settings } from "../api";
import type { Route } from "../App";
import { Header, type MenuItem } from "../components/Header";
import { toast } from "../components/Toast";
import { confirmDialog, promptDialog } from "../components/Confirm";
import { EditorCanvas } from "../editor/EditorCanvas";
import { PrintDialog } from "../editor/PrintDialog";
import { PropertiesPanel } from "../editor/PropertiesPanel";
import { useEditorState } from "../editor/state";
import { TOOL_KEYS, Toolbar } from "../editor/Toolbar";
import { activeRowValues, onSelectionChanged } from "../data/excel";
import { linkedRefs, resolveSource, setPreviewValues } from "../data/values";
import { createElement, uid, type LabelTemplate } from "../model";
import { buildNlblRequest } from "../render/nlbl";
import { buildPrintRequest } from "../render/printJob";

export function Editor({ id, go, menu }: { id: string; go: (r: Route) => void; menu: MenuItem[] }) {
  const [tpl, setTpl] = useState<LabelTemplate | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.getTemplate(id).then(setTpl).catch((e: Error) => setError(e.message));
  }, [id]);

  if (error) {
    return (
      <div className="screen">
        <Header menu={menu} actions={<button className="text-btn" onClick={() => go({ name: "templates" })}>Back to templates</button>} />
        <div className="page"><div className="banner error">{error}</div></div>
      </div>
    );
  }
  if (!tpl) return <div className="screen"><Header menu={menu} /><div className="page muted">Loading…</div></div>;
  return <EditorLoaded initial={tpl} go={go} menu={menu} />;
}

function EditorLoaded({ initial, go, menu }: { initial: LabelTemplate; go: (r: Route) => void; menu: MenuItem[] }) {
  const [state, dispatch] = useEditorState(initial);
  const [printing, setPrinting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [settings, setSettings] = useState<Settings | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const pendingImage = useRef<{ x: number; y: number; replaceId?: string } | null>(null);
  const selection = state.tpl.elements.filter((e) => state.selectedIds.includes(e.id));
  const ids = selection.map((e) => e.id);

  useEffect(() => { api.getSettings().then(setSettings).catch(() => undefined); }, []);

  // Show linked data from the row the cursor is on in Excel, and follow selection changes.
  const [rowInfo, setRowInfo] = useState<string | null>(null);
  const refsKey = linkedRefs(state.tpl.elements).join("|");
  const loadRow = useCallback(async () => {
    const refs = refsKey ? refsKey.split("|") : [];
    try {
      const r = await activeRowValues(refs);
      setPreviewValues(r?.values ?? null);
      setRowInfo(r ? `${r.sheet} row ${r.row}` : null);
      dispatch({ type: "refresh" });
    } catch {
      setPreviewValues(null);
      setRowInfo(null);
    }
  }, [refsKey, dispatch]);
  useEffect(() => {
    void loadRow();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const off = onSelectionChanged(() => {
      clearTimeout(timer);
      timer = setTimeout(() => void loadRow(), 250);
    });
    return () => { off(); clearTimeout(timer); };
  }, [loadRow]);
  useEffect(() => () => setPreviewValues(null), []);

  /** Writes the .zpl and .nlbl next to a saved template, using the active Excel row's data. */
  const exportFiles = useCallback(async (tpl: LabelTemplate) => {
    await loadRow();
    const rowValues = new Map(linkedRefs(tpl.elements).map((r) => [r, [elementPreview(r)]]));
    buildPrintRequest(tpl, 1, rowValues, { printer: "", dpi: tpl.dpi || 203, copies: 1 })
      .then((req) => api.exportZpl(tpl.id, req))
      .catch((e: Error) => toast(`ZPL export failed: ${e.message}`, "error"));
    // ZebraDesigner label: editable texts plus pictures for everything else.
    if (tpl.options.saveNlbl) {
      api.exportNlbl(tpl.id, buildNlblRequest(tpl))
        .then((r) => r.notice && toast(r.notice, "error"))
        .catch((e: Error) => toast(`.nlbl export failed: ${e.message}`, "error"));
    }
  }, [loadRow]);

  const save = useCallback(async () => {
    setSaving(true);
    try {
      const { notice, ...saved } = await api.saveTemplate({ ...state.tpl, updatedAt: new Date().toISOString() });
      dispatch({ type: "saved", tpl: saved });
      toast("Template saved", "success");
      if (notice) toast(notice, "error");
      await exportFiles({ ...state.tpl, ...saved, elements: state.tpl.elements });
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setSaving(false);
    }
  }, [state.tpl, dispatch, exportFiles]);

  /** Saves the current design (including unsaved edits) as a new template and opens it. */
  const saveAs = useCallback(async () => {
    const name = await promptDialog("Save as a new template. The current template stays as it was last saved.",
      `${state.tpl.name} copy`, { confirmLabel: "Save copy" });
    if (!name) return;
    setSaving(true);
    try {
      const now = new Date().toISOString();
      const copy: LabelTemplate = { ...state.tpl, id: uid(), name, createdAt: now, updatedAt: now };
      const { notice, ...created } = await api.createTemplate(copy);
      if (notice) toast(notice, "error");
      await exportFiles({ ...copy, ...created, elements: copy.elements });
      toast(`Saved as ${created.name}`, "success");
      // The original's unsaved edits now live in the copy; open it without a discard prompt.
      go({ name: "editor", id: created.id });
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setSaving(false);
    }
  }, [state.tpl, exportFiles, go]);

  const back = async () => {
    if (state.dirty && !(await confirmDialog("You have unsaved changes. Leave without saving?", { confirmLabel: "Discard changes", danger: true }))) return;
    go({ name: "templates" });
  };

  // Keyboard shortcuts (ignored while typing in a field).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement).closest("input, textarea, select");
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === "s") { e.preventDefault(); save(); return; }
      if (typing) return;
      if (mod && e.key.toLowerCase() === "z") { e.preventDefault(); dispatch({ type: e.shiftKey ? "redo" : "undo" }); return; }
      if (mod && e.key.toLowerCase() === "y") { e.preventDefault(); dispatch({ type: "redo" }); return; }
      if (mod && e.key.toLowerCase() === "g") {
        e.preventDefault();
        dispatch({ type: e.shiftKey ? "ungroup" : "group", ids });
        return;
      }
      if (mod && e.key.toLowerCase() === "a") { e.preventDefault(); dispatch({ type: "select", ids: state.tpl.elements.map((x) => x.id) }); return; }
      if (mod && e.key.toLowerCase() === "d" && ids.length) { e.preventDefault(); dispatch({ type: "duplicate", ids }); return; }
      if (mod && e.key.toLowerCase() === "p") { e.preventDefault(); setPrinting(true); return; }
      if ((e.key === "Delete" || e.key === "Backspace") && ids.length) { dispatch({ type: "delete", ids }); return; }
      // Escape clears the selection; the active tool stays until another is picked.
      if (e.key === "Escape") { dispatch({ type: "select", ids: [] }); return; }
      if (ids.length && e.key.startsWith("Arrow")) {
        e.preventDefault();
        const d = e.shiftKey ? 5 : 0.5;
        const dx = e.key === "ArrowLeft" ? -d : e.key === "ArrowRight" ? d : 0;
        const dy = e.key === "ArrowUp" ? -d : e.key === "ArrowDown" ? d : 0;
        dispatch({ type: "updateMany", patches: selection.map((x) => ({ id: x.id, patch: { x: x.x + dx, y: x.y + dy } })), key: "nudge" });
        return;
      }
      const t = !mod && TOOL_KEYS[e.key.toLowerCase()];
      if (t) dispatch({ type: "tool", tool: t });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [save, selection, ids, state.tpl.elements, dispatch]);

  // Warn when closing the pane with unsaved work.
  useEffect(() => {
    const onUnload = (e: BeforeUnloadEvent) => { if (state.dirty) e.preventDefault(); };
    window.addEventListener("beforeunload", onUnload);
    return () => window.removeEventListener("beforeunload", onUnload);
  }, [state.dirty]);

  const pickImage = (x: number, y: number, replaceId?: string) => {
    pendingImage.current = { x, y, replaceId };
    fileRef.current?.click();
  };

  const onFile = (file: File | undefined) => {
    const target = pendingImage.current;
    pendingImage.current = null;
    if (!file || !target) return;
    if (file.size > 4 * 1024 * 1024) return toast("Image is larger than 4 MB. Please use a smaller image.", "error");
    const reader = new FileReader();
    reader.onload = () => {
      const src = String(reader.result);
      const img = new Image();
      img.onload = () => {
        const ratio = img.naturalHeight / img.naturalWidth || 1;
        if (target.replaceId) {
          const el = state.tpl.elements.find((e) => e.id === target.replaceId);
          dispatch({ type: "update", id: target.replaceId, patch: { src, height: el ? Math.round(el.width * ratio * 100) / 100 : undefined } as never });
        } else {
          const width = Math.min(40, state.tpl.widthMm - target.x);
          const base = createElement("image", target.x, target.y, state.tpl.elements.filter((e) => e.type === "image").length);
          dispatch({ type: "add", el: { ...base, src, width, height: Math.round(width * ratio * 100) / 100, name: file.name } as never });
        }
      };
      img.src = src;
    };
    reader.readAsDataURL(file);
  };

  return (
    <div className="screen editor">
      <Header
        menu={[
          { label: saving ? "Saving…" : "Save (Ctrl+S)", onClick: () => void save() },
          { label: "Save as…", onClick: () => void saveAs() },
          { label: "Undo (Ctrl+Z)", onClick: () => dispatch({ type: "undo" }) },
          { label: "Redo (Ctrl+Y)", onClick: () => dispatch({ type: "redo" }) },
          { label: "Open template folder", onClick: () => api.openFolder(state.tpl.id).catch((e: Error) => toast(e.message, "error")) },
          ...menu.filter((m) => m.label !== "Templates"),
        ]}
        actions={
          <>
            {(state.dirty || saving) && <span className="unsaved-pill">{saving ? "Saving…" : "Unsaved"}</span>}
            <button className="text-btn" onClick={back}>Back to templates</button>
            <button className="text-btn" onClick={() => setPrinting(true)}>Print</button>
          </>
        }
      />
      <div className="editor-body">
        <EditorCanvas state={state} dispatch={dispatch} onPickImage={(x, y) => pickImage(x, y)}
          badge={rowInfo ? `Data from ${rowInfo}` : null} />
        <PropertiesPanel tpl={state.tpl} selection={selection} dispatch={dispatch}
          onReplaceImage={(id) => pickImage(0, 0, id)} />
      </div>
      <Toolbar tool={state.tool} onTool={(tool) => dispatch({ type: "tool", tool })} />
      <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/bmp,image/gif,image/svg+xml" hidden
        onChange={(e) => { onFile(e.target.files?.[0]); e.target.value = ""; }} />
      {printing && (
        <PrintDialog tpl={state.tpl} onClose={() => setPrinting(false)}
          defaultPrinter={settings?.defaultPrinter ?? ""} defaultDpi={settings?.defaultDpi ?? 203} />
      )}
    </div>
  );
}

/** Current preview value of a linked ref (active Excel row, or its {placeholder}). */
function elementPreview(ref: string): string {
  return resolveSource({ kind: "linked", ref }, 0);
}
