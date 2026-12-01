import { useReducer } from "react";
import { elementValue } from "../data/values";
import { migrateElement, uid, type LabelElement, type LabelTemplate, type Tool } from "../model";
import { measureText, pathBounds } from "../render/draw";

export interface EditorState {
  tpl: LabelTemplate;
  selectedIds: string[];
  tool: Tool;
  past: LabelElement[][];
  future: LabelElement[][];
  dirty: boolean;
  lastKey: string | null;
  lastAt: number;
}

export type Action =
  | { type: "add"; el: LabelElement }
  | { type: "update"; id: string; patch: Partial<LabelElement>; key?: string }
  | { type: "updateMany"; patches: { id: string; patch: Partial<LabelElement> }[]; key?: string }
  | { type: "delete"; ids: string[] }
  | { type: "duplicate"; ids: string[] }
  | { type: "reorder"; ids: string[]; dir: "front" | "back" }
  | { type: "select"; ids: string[] }
  | { type: "toggleSelect"; id: string }
  | { type: "group"; ids: string[] }
  | { type: "ungroup"; ids: string[] }
  | { type: "tool"; tool: Tool }
  | { type: "template"; patch: Partial<LabelTemplate>; key?: string }
  | { type: "undo" }
  | { type: "redo" }
  | { type: "saved"; tpl: LabelTemplate }
  | { type: "refresh" };

const round = (v: number) => Math.round(v * 100) / 100;

/** Moves the element origin by a local offset, honouring its rotation. */
function shiftOrigin(el: LabelElement, dx: number, dy: number) {
  const r = (el.rotation * Math.PI) / 180;
  return { x: round(el.x + dx * Math.cos(r) - dy * Math.sin(r)), y: round(el.y + dx * Math.sin(r) + dy * Math.cos(r)) };
}

/** Keeps derived geometry consistent: auto-sized text, tight bounds for lines and paths. */
export function normalize(el: LabelElement): LabelElement {
  el = migrateElement(el);
  if (el.type === "text") {
    // A user-sized text box keeps its size and wraps inside it.
    if (el.fixedSize) return { ...el, wrap: true, width: round(Math.max(1, el.width)), height: round(Math.max(1, el.height)) };
    const size = measureText(el, elementValue(el, 0));
    return { ...el, width: round(size.width), height: round(size.height) };
  }
  if (el.type === "line" && el.points.length >= 2) {
    const xs = el.points.filter((_, i) => i % 2 === 0);
    const ys = el.points.filter((_, i) => i % 2 === 1);
    const [minX, minY] = [Math.min(...xs), Math.min(...ys)];
    const size = { width: round(Math.max(...xs) - minX), height: round(Math.max(...ys) - minY) };
    if (minX === 0 && minY === 0) return { ...el, ...size };
    const points = el.points.map((p, i) => round(p - (i % 2 === 0 ? minX : minY)));
    return { ...el, ...size, points, ...shiftOrigin(el, minX, minY) };
  }
  if (el.type === "pen" && el.nodes.length > 0) {
    const b = pathBounds(el.nodes, el.closed);
    const size = { width: round(b.maxX - b.minX), height: round(b.maxY - b.minY) };
    if (Math.abs(b.minX) < 0.005 && Math.abs(b.minY) < 0.005) return { ...el, ...size };
    const nodes = el.nodes.map((n) => ({ ...n, x: round(n.x - b.minX), y: round(n.y - b.minY) }));
    return { ...el, ...size, nodes, ...shiftOrigin(el, b.minX, b.minY) };
  }
  return el;
}

/** Applies a width/height change to lines and paths by scaling their geometry. */
export function resizePatch(el: LabelElement, width: number, height: number): Partial<LabelElement> {
  const sx = el.width > 0 ? width / el.width : 1;
  const sy = el.height > 0 ? height / el.height : 1;
  if (el.type === "line") {
    return { width, height, points: el.points.map((p, i) => round(p * (i % 2 === 0 ? sx : sy))) } as Partial<LabelElement>;
  }
  if (el.type === "pen") {
    const nodes = el.nodes.map((n) => ({
      x: round(n.x * sx), y: round(n.y * sy),
      inX: round(n.inX * sx), inY: round(n.inY * sy), outX: round(n.outX * sx), outY: round(n.outY * sy),
    }));
    return { width, height, nodes } as Partial<LabelElement>;
  }
  return { width, height };
}

function withHistory(s: EditorState, elements: LabelElement[], key?: string): EditorState {
  const now = Date.now();
  const coalesce = key && key === s.lastKey && now - s.lastAt < 1200;
  return {
    ...s,
    tpl: { ...s.tpl, elements },
    past: coalesce ? s.past : [...s.past.slice(-99), s.tpl.elements],
    future: [],
    dirty: true,
    lastKey: key ?? null,
    lastAt: now,
  };
}

function reducer(s: EditorState, a: Action): EditorState {
  const els = s.tpl.elements;
  switch (a.type) {
    case "add":
      return { ...withHistory(s, [...els, normalize(a.el)]), selectedIds: [a.el.id] };
    case "update":
      return withHistory(
        s,
        els.map((e) => (e.id === a.id ? normalize({ ...e, ...a.patch } as LabelElement) : e)),
        a.key ? `${a.id}:${a.key}` : undefined,
      );
    case "updateMany": {
      // One undo step for a change applied to several objects (bulk edit, group move).
      const byId = new Map(a.patches.map((p) => [p.id, p.patch]));
      return withHistory(
        s,
        els.map((e) => (byId.has(e.id) ? normalize({ ...e, ...byId.get(e.id) } as LabelElement) : e)),
        a.key ? `many:${a.key}` : undefined,
      );
    }
    case "delete": {
      const gone = new Set(a.ids);
      return { ...withHistory(s, els.filter((e) => !gone.has(e.id))), selectedIds: s.selectedIds.filter((id) => !gone.has(id)) };
    }
    case "duplicate": {
      // Copies of grouped objects form their own new group(s).
      const newGroup = new Map<string, string>();
      const copies = els.filter((e) => a.ids.includes(e.id))
        .map((src) => {
          const groupId = src.groupId ? (newGroup.get(src.groupId) ?? newGroup.set(src.groupId, uid()).get(src.groupId)) : undefined;
          return { ...src, id: uid(), name: `${src.name} copy`, x: src.x + 2, y: src.y + 2, groupId } as LabelElement;
        });
      if (!copies.length) return s;
      return { ...withHistory(s, [...els, ...copies]), selectedIds: copies.map((c) => c.id) };
    }
    case "reorder": {
      const moving = els.filter((e) => a.ids.includes(e.id));
      const rest = els.filter((e) => !a.ids.includes(e.id));
      return withHistory(s, a.dir === "front" ? [...rest, ...moving] : [...moving, ...rest]);
    }
    case "select":
      // Selecting never changes the active tool: tools stay until the user picks another.
      return { ...s, selectedIds: a.ids.filter((id) => els.some((e) => e.id === id)) };
    case "group": {
      if (a.ids.length < 2) return s;
      const groupId = uid();
      return withHistory(s, els.map((e) => (a.ids.includes(e.id) ? { ...e, groupId } : e)));
    }
    case "ungroup": {
      // Ungrouping any member dissolves its whole group.
      const groups = new Set(els.filter((e) => a.ids.includes(e.id) && e.groupId).map((e) => e.groupId));
      if (!groups.size) return s;
      return withHistory(s, els.map((e) => (e.groupId && groups.has(e.groupId) ? { ...e, groupId: undefined } : e)));
    }
    case "toggleSelect":
      return {
        ...s,
        selectedIds: s.selectedIds.includes(a.id) ? s.selectedIds.filter((x) => x !== a.id) : [...s.selectedIds, a.id],
      };
    case "tool":
      return { ...s, tool: a.tool };
    case "template": {
      const key = a.key ? `tpl:${a.key}` : undefined;
      const coalesce = key && key === s.lastKey;
      return {
        ...s,
        tpl: { ...s.tpl, ...a.patch },
        past: coalesce ? s.past : [...s.past.slice(-99), s.tpl.elements],
        dirty: true,
        lastKey: key ?? null,
        lastAt: Date.now(),
      };
    }
    case "undo": {
      if (!s.past.length) return s;
      const prev = s.past[s.past.length - 1];
      return { ...s, tpl: { ...s.tpl, elements: prev }, past: s.past.slice(0, -1), future: [els, ...s.future], dirty: true, lastKey: null };
    }
    case "redo": {
      if (!s.future.length) return s;
      const [next, ...rest] = s.future;
      return { ...s, tpl: { ...s.tpl, elements: next }, past: [...s.past, els], future: rest, dirty: true, lastKey: null };
    }
    case "saved":
      return { ...s, tpl: { ...a.tpl, elements: a.tpl.elements.map(normalize) }, dirty: false };
    case "refresh":
      // Preview data changed (e.g. another Excel row selected): re-measure text, no undo step.
      return { ...s, tpl: { ...s.tpl, elements: s.tpl.elements.map(normalize) } };
  }
}

export function useEditorState(tpl: LabelTemplate) {
  return useReducer(reducer, null, () => ({
    tpl: { ...tpl, elements: tpl.elements.map(normalize) },
    selectedIds: [] as string[],
    tool: "move" as Tool,
    past: [],
    future: [],
    dirty: false,
    lastKey: null,
    lastAt: 0,
  }));
}

/** Expands ids to include every member of any group they belong to. */
export function withGroups(ids: string[], elements: LabelElement[]): string[] {
  const groups = new Set(elements.filter((e) => ids.includes(e.id) && e.groupId).map((e) => e.groupId));
  if (!groups.size) return ids;
  return [...new Set([...ids, ...elements.filter((e) => e.groupId && groups.has(e.groupId)).map((e) => e.id)])];
}

/** True when the selection is exactly one or more complete groups and nothing else is ungrouped in it. */
export function selectionIsGrouped(selection: LabelElement[]): boolean {
  return selection.length > 1 && selection.some((e) => e.groupId);
}
