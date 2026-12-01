import Konva from "konva";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type Dispatch } from "react";
import { Circle, Group, Layer, Rect, Shape, Stage, Transformer } from "react-konva";
import { elementValue } from "../data/values";
import { createElement, symbologyInfo, type ElementType, type LabelElement, type LineElement, type PathNode, type PenElement } from "../model";
import { drawElement, onAssetLoaded, tracePath } from "../render/draw";
import { snap, type Guides } from "./align";
import { AlignBar } from "./AlignBar";
import { PathEditor, PenDraft, SEL } from "./PathEditor";
import { resizePatch, withGroups, type Action, type EditorState } from "./state";

const hasLineHandles = (el: LabelElement): el is LineElement => el.type === "line" && el.rotation === 0;
const hasPathHandles = (el: LabelElement): el is PenElement => el.type === "pen" && el.rotation === 0;
const r2 = (v: number) => Math.round(v * 100) / 100;

/** Drag-to-create shapes (line, rectangle, ellipse). */
interface Draft {
  type: ElementType;
  x0: number;
  y0: number;
  points: number[];
}

/** A path being drawn with the pen tool; nodes are in label millimetres. */
interface PenState {
  nodes: PathNode[];
  dragging: boolean;
}

export function EditorCanvas({ state, dispatch, onPickImage, badge }: {
  state: EditorState;
  dispatch: Dispatch<Action>;
  onPickImage: (x: number, y: number) => void;
  badge?: string | null;
}) {
  const { tpl, selectedIds, tool } = state;
  const selectedId = selectedIds.length === 1 ? selectedIds[0] : null;
  const wrapRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<Konva.Stage>(null);
  const trRef = useRef<Konva.Transformer>(null);
  const nodes = useRef(new Map<string, Konva.Shape>());
  const [size, setSize] = useState({ w: 400, h: 400 });
  const [draft, setDraft] = useState<Draft | null>(null);
  const [pen, setPen] = useState<PenState | null>(null);
  const [cursor, setCursor] = useState<{ x: number; y: number } | null>(null);
  const [selectedNode, setSelectedNode] = useState<number | null>(null);
  const lastPenClick = useRef<{ x: number; y: number; t: number } | null>(null);
  // Rubber-band selection (move tool) in stage pixels.
  const [marquee, setMarquee] = useState<{ x0: number; y0: number; x1: number; y1: number; add: boolean } | null>(null);
  // Start positions of every selected node while one of them is dragged.
  // The drag in progress: start positions of every moving node, the pointer at the
  // start, and the applied offset (pointer movement + snap), all in stage px. Tracked
  // here rather than read back from nodes, which React may re-render mid-drag.
  const drag = useRef<{ start: Map<string, { x: number; y: number }>; pointer: { x: number; y: number }; delta: { x: number; y: number } } | null>(null);
  const guideGroup = useRef<Konva.Group>(null);
  /** Smart guide lines are drawn straight onto the layer so dragging never re-renders React. */
  const drawGuides = (g: Guides) => {
    const grp = guideGroup.current;
    if (!grp) return;
    grp.destroyChildren();
    for (const x of g.v) grp.add(new Konva.Line({ points: [x, 0, x, size.h], stroke: "#ff3b8a", strokeWidth: 1, dash: [4, 3], listening: false }));
    for (const y of g.h) grp.add(new Konva.Line({ points: [0, y, size.w, y], stroke: "#ff3b8a", strokeWidth: 1, dash: [4, 3], listening: false }));
    grp.getLayer()?.batchDraw();
  };
  const [, redraw] = useState(0);

  // Fit the label into the available area.
  useLayoutEffect(() => {
    const el = wrapRef.current!;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  useEffect(() => onAssetLoaded(() => redraw((n) => n + 1)), []);
  useEffect(() => setSelectedNode(null), [selectedId]);

  const margin = 32;
  const k = Math.max(0.5, Math.min((size.w - margin * 2) / tpl.widthMm, (size.h - margin * 2) / tpl.heightMm));
  const ox = Math.round((size.w - tpl.widthMm * k) / 2);
  const oy = Math.round((size.h - tpl.heightMm * k) / 2);

  const selected = tpl.elements.find((e) => e.id === selectedId) ?? null;
  const countOf = (t: ElementType) => tpl.elements.filter((e) => e.type === t).length;

  useEffect(() => {
    const tr = trRef.current;
    if (!tr) return;
    // A single line or path uses its own point handles; anything else gets the transformer.
    const ownHandles = selected && (hasLineHandles(selected) || hasPathHandles(selected));
    const list = ownHandles ? [] : selectedIds.map((id) => nodes.current.get(id)).filter((n): n is Konva.Shape => !!n);
    tr.nodes(list);
    tr.getLayer()?.batchDraw();
  }, [selected, selectedIds, tpl.elements]);

  const pointerMm = () => {
    const p = stageRef.current!.getPointerPosition()!;
    return { x: (p.x - ox) / k, y: (p.y - oy) / k };
  };

  // ---- pen tool -----------------------------------------------------------------

  const finishPen = useCallback((closed: boolean) => {
    setPen((cur) => {
      if (!cur) return null;
      // A double-click adds the same point twice; drop near-duplicates.
      const pts = cur.nodes.filter((n, i, a) => i === 0 || Math.hypot(n.x - a[i - 1].x, n.y - a[i - 1].y) > 0.3);
      if (pts.length >= 2) {
        const base = createElement("pen", 0, 0, countOf("pen")) as PenElement;
        dispatch({ type: "add", el: { ...base, nodes: pts.map((n) => ({ ...n, x: r2(n.x), y: r2(n.y) })), closed: closed && pts.length > 2 } });
      }
      return null;
    });
  }, [dispatch, tpl.elements]); // eslint-disable-line react-hooks/exhaustive-deps

  // Leaving the pen tool finishes the current path.
  useEffect(() => {
    if (tool !== "pen" && pen) finishPen(false);
  }, [tool]); // eslint-disable-line react-hooks/exhaustive-deps

  // Pen and anchor keyboard handling runs before the editor's global shortcuts.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest("input, textarea, select")) return;
      if (pen) {
        if (e.key === "Enter" || e.key === "Escape") finishPen(false);
        else if (e.key === "Backspace" || e.key === "Delete") setPen((cur) => (cur ? { ...cur, nodes: cur.nodes.slice(0, -1) } : cur));
        else return;
        e.preventDefault();
        e.stopImmediatePropagation();
        return;
      }
      if (selectedNode !== null && selected?.type === "pen" && (e.key === "Delete" || e.key === "Backspace")) {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (selected.nodes.length <= 2) dispatch({ type: "delete", ids: [selected.id] });
        else dispatch({ type: "update", id: selected.id, patch: { nodes: selected.nodes.filter((_, i) => i !== selectedNode) } });
        setSelectedNode(null);
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [pen, selectedNode, selected, finishPen, dispatch]);

  // ---- creation -----------------------------------------------------------------

  const onDown = (e: Konva.KonvaEventObject<MouseEvent | TouchEvent>) => {
    const onBackground = e.target === e.target.getStage() || e.target.name() === "paper";
    if (tool === "pen" && (onBackground || pen)) {
      const p = pointerMm();
      const now = Date.now();
      const prevClick = lastPenClick.current;
      lastPenClick.current = { ...p, t: now };
      if (pen && pen.nodes.length > 2) {
        const first = pen.nodes[0];
        if (Math.hypot(first.x - p.x, first.y - p.y) * k < 8) return finishPen(true);
      }
      // Double-click (same spot, quickly) ends an open path.
      if (pen && prevClick && now - prevClick.t < 350 && Math.hypot(prevClick.x - p.x, prevClick.y - p.y) * k < 5) {
        return finishPen(false);
      }
      if (!pen) dispatch({ type: "select", ids: [] });
      const node: PathNode = { x: p.x, y: p.y, inX: 0, inY: 0, outX: 0, outY: 0 };
      setPen((cur) => ({ nodes: [...(cur?.nodes ?? []), node], dragging: true }));
      return;
    }
    if (!onBackground) return;
    if (tool === "move") {
      // Drag on empty space to select several objects; Shift/Ctrl adds to the selection.
      const p = stageRef.current!.getPointerPosition()!;
      const evt = e.evt as MouseEvent;
      setMarquee({ x0: p.x, y0: p.y, x1: p.x, y1: p.y, add: !!(evt.shiftKey || evt.ctrlKey || evt.metaKey) });
      return;
    }
    const { x, y } = pointerMm();
    if (x < 0 || y < 0 || x > tpl.widthMm || y > tpl.heightMm) return;
    if (tool === "text" || tool === "barcode") {
      dispatch({ type: "add", el: createElement(tool, r2(x), r2(y), countOf(tool)) });
    } else if (tool === "image") {
      onPickImage(r2(x), r2(y));
    } else if (tool !== "pen") {
      setDraft({ type: tool, x0: x, y0: y, points: [0, 0] });
    }
  };

  const onMove = () => {
    if (marquee) {
      const p = stageRef.current!.getPointerPosition()!;
      setMarquee({ ...marquee, x1: p.x, y1: p.y });
      return;
    }
    if (tool === "pen") {
      const p = pointerMm();
      setCursor(p);
      // Dragging out from a new anchor pulls symmetric Bézier handles.
      setPen((cur) => {
        if (!cur?.dragging) return cur;
        const nodesNow = [...cur.nodes];
        const n = nodesNow[nodesNow.length - 1];
        const dx = p.x - n.x;
        const dy = p.y - n.y;
        nodesNow[nodesNow.length - 1] = Math.hypot(dx, dy) * k < 3
          ? { ...n, inX: 0, inY: 0, outX: 0, outY: 0 }
          : { ...n, outX: dx, outY: dy, inX: -dx, inY: -dy };
        return { ...cur, nodes: nodesNow };
      });
      return;
    }
    if (!draft) return;
    const { x, y } = pointerMm();
    setDraft({ ...draft, points: [0, 0, x - draft.x0, y - draft.y0] });
  };

  const onUp = () => {
    if (marquee) {
      const box = { x: Math.min(marquee.x0, marquee.x1), y: Math.min(marquee.y0, marquee.y1), w: Math.abs(marquee.x1 - marquee.x0), h: Math.abs(marquee.y1 - marquee.y0) };
      setMarquee(null);
      if (box.w < 3 && box.h < 3) {
        if (!marquee.add) dispatch({ type: "select", ids: [] });
        return;
      }
      const hit = tpl.elements.filter((el) => {
        const r = nodes.current.get(el.id)?.getClientRect();
        return r && r.x < box.x + box.w && r.x + r.width > box.x && r.y < box.y + box.h && r.y + r.height > box.y;
      }).map((el) => el.id);
      const grouped = withGroups(hit, tpl.elements);
      dispatch({ type: "select", ids: marquee.add ? [...new Set([...selectedIds, ...grouped])] : grouped });
      return;
    }
    if (tool === "pen") {
      setPen((cur) => (cur ? { ...cur, dragging: false } : cur));
      return;
    }
    if (!draft) return;
    setDraft(null);
    const [dx, dy] = [draft.points[2] ?? 0, draft.points[3] ?? 0];
    if (Math.hypot(dx, dy) < 1) return;
    const base = createElement(draft.type, r2(draft.x0), r2(draft.y0), countOf(draft.type));
    if (base.type === "line") {
      dispatch({ type: "add", el: { ...base, points: draft.points.map(r2) } });
    } else {
      dispatch({
        type: "add",
        el: { ...base, x: r2(Math.min(draft.x0, draft.x0 + dx)), y: r2(Math.min(draft.y0, draft.y0 + dy)), width: r2(Math.abs(dx)), height: r2(Math.abs(dy)) },
      });
    }
  };

  // ---- transforms ---------------------------------------------------------------

  /**
   * Resizing a multi-selection scales it like a group: every object keeps its proportions
   * and text font sizes (and spacing) scale with the selection. One undo step.
   */
  const onGroupTransformEnd = () => {
    if (selectedIds.length < 2) return;
    const patches = tpl.elements.filter((el) => selectedIds.includes(el.id)).map((el) => {
      const node = nodes.current.get(el.id)!;
      const s = Math.abs(node.scaleX()); // keepRatio: x and y scale match
      node.scale({ x: 1, y: 1 });
      const patch: Partial<LabelElement> = {
        x: r2((node.x() - ox) / k),
        y: r2((node.y() - oy) / k),
        rotation: Math.round(((node.rotation() % 360) + 360) % 360),
      };
      if (el.type === "text") {
        Object.assign(patch, {
          fontSize: Math.max(4, Math.round(el.fontSize * s * 2) / 2),
          lineSpacing: r2(el.lineSpacing * s),
          charSpacing: r2(el.charSpacing * s),
          // A user-sized box scales too; auto-sized text re-measures itself.
          ...(el.fixedSize ? { width: r2(el.width * s), height: r2(el.height * s) } : {}),
        });
      } else {
        Object.assign(patch, resizePatch(el, r2(Math.max(0.5, el.width * s)), r2(Math.max(el.type === "pen" ? 0 : 0.5, el.height * s))));
      }
      return { id: el.id, patch };
    });
    dispatch({ type: "updateMany", patches });
  };

  const onTransformEnd = (el: LabelElement, node: Konva.Shape) => {
    // Multi-selections are handled once for the whole group by onGroupTransformEnd.
    if (selectedIds.length > 1) return;
    const [sx, sy] = [node.scaleX(), node.scaleY()];
    node.scale({ x: 1, y: 1 });
    const width = r2(Math.max(1, el.width * sx));
    const height = r2(Math.max(el.type === "pen" ? 0 : 1, el.height * sy));
    const patch: Partial<LabelElement> = {
      x: r2((node.x() - ox) / k),
      y: r2((node.y() - oy) / k),
      rotation: Math.round(((node.rotation() % 360) + 360) % 360),
      ...resizePatch(el, width, height),
    };
    if (el.type === "text" && (Math.abs(sx - 1) > 0.001 || Math.abs(sy - 1) > 0.001)) {
      // Resizing a text box fixes its size; the text wraps inside it.
      Object.assign(patch, { fixedSize: true, wrap: true, width, height });
    }
    dispatch({ type: "update", id: el.id, patch });
  };

  // ---- selection & group dragging --------------------------------------------------

  const selectFromClick = (id: string, evt: MouseEvent | TouchEvent) => {
    const additive = "shiftKey" in evt && (evt.shiftKey || evt.ctrlKey || evt.metaKey);
    // A grouped object brings its whole group (double-click picks one member).
    const members = withGroups([id], tpl.elements);
    if (additive) {
      const allIn = members.every((m) => selectedIds.includes(m));
      dispatch({ type: "select", ids: allIn ? selectedIds.filter((x) => !members.includes(x)) : [...new Set([...selectedIds, ...members])] });
    } else if (!members.every((m) => selectedIds.includes(m)) || (members.length === 1 && selectedIds.length > 1 && !selectedIds.includes(id))) {
      dispatch({ type: "select", ids: members });
    }
  };

  /** Double-click selects a single object, even inside a group. */
  const selectOnly = (id: string) => dispatch({ type: "select", ids: [id] });

  const onDragStart = (id: string) => {
    // Press-and-drag on an unselected object starts before its selection lands in state,
    // so work out the moving set here: the current selection, or the object's group.
    const moving = selectedIds.includes(id) ? selectedIds : withGroups([id], tpl.elements);
    const pointer = stageRef.current?.getPointerPosition() ?? { x: 0, y: 0 };
    drag.current = {
      start: new Map(moving.map((sid) => {
        const n = nodes.current.get(sid);
        return [sid, { x: n?.x() ?? 0, y: n?.y() ?? 0 }];
      })),
      pointer,
      delta: { x: 0, y: 0 },
    };
  };

  const placeMoving = (d: NonNullable<typeof drag.current>, delta: { x: number; y: number }) =>
    d.start.forEach((pos, sid) => nodes.current.get(sid)?.position({ x: pos.x + delta.x, y: pos.y + delta.y }));

  const onDragMove = (_id: string, _node: Konva.Node, evt: MouseEvent | TouchEvent) => {
    const d = drag.current;
    const p = stageRef.current?.getPointerPosition();
    if (!d || !p) return;
    const delta = { x: p.x - d.pointer.x, y: p.y - d.pointer.y };
    placeMoving(d, delta);

    // Smart guides: snap to the label's edges/centre and other objects' edges/centres.
    // Hold Alt to move freely.
    const moving = [...d.start.keys()];
    if (!("altKey" in evt && evt.altKey)) {
      const rects = moving.map((mid) => nodes.current.get(mid)?.getClientRect()).filter((r): r is NonNullable<typeof r> => !!r);
      if (rects.length) {
        const box = {
          x: Math.min(...rects.map((r) => r.x)),
          y: Math.min(...rects.map((r) => r.y)),
          width: Math.max(...rects.map((r) => r.x + r.width)) - Math.min(...rects.map((r) => r.x)),
          height: Math.max(...rects.map((r) => r.y + r.height)) - Math.min(...rects.map((r) => r.y)),
        };
        const targets = [
          { x: ox, y: oy, width: tpl.widthMm * k, height: tpl.heightMm * k },
          ...tpl.elements.filter((e) => !moving.includes(e.id))
            .map((e) => nodes.current.get(e.id)?.getClientRect())
            .filter((r): r is NonNullable<typeof r> => !!r),
        ];
        const hit = snap(box, targets, 5);
        delta.x += hit.dx;
        delta.y += hit.dy;
        if (hit.dx || hit.dy) placeMoving(d, delta);
        drawGuides(hit.guides);
      }
    } else {
      drawGuides({ v: [], h: [] });
    }
    d.delta = delta;
  };

  const onDragEnd = (id: string) => {
    drawGuides({ v: [], h: [] });
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    const dx = d.delta.x / k;
    const dy = d.delta.y / k;
    if (!dx && !dy) return;
    const patches = tpl.elements.filter((e) => d.start.has(e.id)).map((e) => ({ id: e.id, patch: { x: r2(e.x + dx), y: r2(e.y + dy) } }));
    if (patches.length === 1) dispatch({ type: "update", id, patch: patches[0].patch });
    else dispatch({ type: "updateMany", patches });
  };

  const keepRatio = selected && (selected.keepAspect || (selected.type === "barcode" && symbologyInfo(selected.symbology).twoD));

  return (
    <div className={`canvas-wrap tool-${tool}`} ref={wrapRef}>
      <Stage ref={stageRef} width={size.w} height={size.h}
        onMouseDown={onDown} onTouchStart={onDown} onMouseMove={onMove} onTouchMove={onMove}
        onMouseUp={onUp} onTouchEnd={onUp}
        onMouseLeave={() => setCursor(null)}>
        <Layer>
          <Rect name="paper" x={ox} y={oy} width={tpl.widthMm * k} height={tpl.heightMm * k} fill="#fff"
            shadowColor="rgba(0,0,0,0.12)" shadowBlur={8} shadowOffsetY={2} />
          <Group clipX={ox} clipY={oy} clipWidth={tpl.widthMm * k} clipHeight={tpl.heightMm * k}>
            {tpl.elements.map((el) => (
              <ElementShape key={el.id} el={el} k={k} ox={ox} oy={oy}
                listening={!pen}
                draggable={selectedIds.includes(el.id) || tool === "move"}
                register={(n) => (n ? nodes.current.set(el.id, n) : nodes.current.delete(el.id))}
                onSelect={(evt) => selectFromClick(el.id, evt)}
                onSelectOnly={() => selectOnly(el.id)}
                onDragStart={() => onDragStart(el.id)}
                onDragMove={(n, evt) => onDragMove(el.id, n, evt)}
                onDragEnd={() => onDragEnd(el.id)}
                onTransformEnd={(n) => onTransformEnd(el, n)} />
            ))}
            {draft && <DraftShape draft={draft} k={k} ox={ox} oy={oy} />}
          </Group>
          <Transformer ref={trRef} borderStroke={SEL} borderDash={[3, 3]} borderStrokeWidth={1}
            anchorSize={7} anchorStroke={SEL} anchorCornerRadius={1} rotateAnchorOffset={18}
            keepRatio={!!keepRatio || selectedIds.length > 1}
            enabledAnchors={selectedIds.length > 1 ? ["top-left", "top-right", "bottom-left", "bottom-right"] : undefined}
            onTransformEnd={onGroupTransformEnd}
            ignoreStroke flipEnabled={false}
            boundBoxFunc={(oldBox, box) => (box.width < 4 || box.height < 2 ? oldBox : box)} />
          <Group ref={guideGroup} listening={false} />
          {marquee && (
            <Rect listening={false} x={Math.min(marquee.x0, marquee.x1)} y={Math.min(marquee.y0, marquee.y1)}
              width={Math.abs(marquee.x1 - marquee.x0)} height={Math.abs(marquee.y1 - marquee.y0)}
              fill="rgba(62,133,235,0.08)" stroke={SEL} strokeWidth={1} dash={[4, 3]} />
          )}
          {selected && hasLineHandles(selected) && (
            <LineHandles el={selected} k={k} ox={ox} oy={oy}
              onChange={(points, key) => dispatch({ type: "update", id: selected.id, patch: { points, x: selected.x, y: selected.y }, key })} />
          )}
          {selected && hasPathHandles(selected) && !pen && (
            <PathEditor el={selected} k={k} ox={ox} oy={oy} selectedNode={selectedNode} onSelectNode={setSelectedNode}
              onChange={(nodesNext, key) => dispatch({ type: "update", id: selected.id, patch: { nodes: nodesNext }, key })} />
          )}
          {pen && <PenDraft nodes={pen.nodes} closed={false} cursor={pen.dragging ? null : cursor} k={k} ox={ox} oy={oy} />}
        </Layer>
      </Stage>
      {tool === "move" && selectedIds.length > 0 && (
        <AlignBar selection={tpl.elements.filter((e) => selectedIds.includes(e.id))} tpl={tpl} dispatch={dispatch} />
      )}
      {badge && <div className="canvas-badge" title="Linked data previews the row the cursor is on in Excel">{badge}</div>}
      {tool === "pen" && (
        <div className="canvas-hint">
          {pen
            ? "Click to add a corner · drag for a curve · click the first point to close · Enter/Esc/double-click to finish"
            : "Pen: click to place anchors, drag to pull curve handles"}
        </div>
      )}
    </div>
  );
}

function ElementShape({ el, k, ox, oy, listening, draggable, register, onSelect, onSelectOnly, onDragStart, onDragMove, onDragEnd, onTransformEnd }: {
  el: LabelElement;
  k: number;
  ox: number;
  oy: number;
  listening: boolean;
  draggable: boolean;
  register: (n: Konva.Shape | null) => void;
  onSelect: (evt: MouseEvent | TouchEvent) => void;
  onSelectOnly: () => void;
  onDragStart: () => void;
  onDragMove: (n: Konva.Node, evt: MouseEvent | TouchEvent) => void;
  onDragEnd: (n: Konva.Node) => void;
  onTransformEnd: (n: Konva.Shape) => void;
}) {
  const value = elementValue(el, 0);
  const isPath = el.type === "line" || el.type === "pen";
  const filledPath = el.type === "pen" && el.closed;
  return (
    <Shape
      ref={register}
      x={ox + el.x * k}
      y={oy + el.y * k}
      width={Math.max(el.width * k, 1)}
      height={Math.max(el.height * k, 1)}
      rotation={el.rotation}
      listening={listening}
      draggable={draggable}
      {...(isPath ? { stroke: "#000", strokeWidth: 1, hitStrokeWidth: 12, ...(filledPath ? { fill: "#000" } : {}) } : { fill: "#000" })}
      sceneFunc={(ctx) => drawElement(ctx._context, el, value, k)}
      hitFunc={(ctx, shape) => {
        ctx.beginPath();
        if (el.type === "pen") {
          tracePath(ctx._context, el.nodes, el.closed, k);
        } else if (el.type === "line") {
          ctx.moveTo(el.points[0] * k, el.points[1] * k);
          ctx.lineTo(el.points[2] * k, el.points[3] * k);
        } else {
          ctx.rect(0, 0, Math.max(el.width * k, 6), Math.max(el.height * k, 6));
        }
        ctx.fillStrokeShape(shape);
      }}
      onMouseDown={(e) => { e.cancelBubble = true; onSelect(e.evt); }}
      onDblClick={(e) => { e.cancelBubble = true; onSelectOnly(); }}
      onTouchStart={(e) => { e.cancelBubble = true; onSelect(e.evt); }}
      onDragStart={onDragStart}
      onDragMove={(e) => onDragMove(e.target, e.evt)}
      onDragEnd={(e) => onDragEnd(e.target)}
      onTransformEnd={(e) => onTransformEnd(e.target as Konva.Shape)}
    />
  );
}

function DraftShape({ draft, k, ox, oy }: { draft: Draft; k: number; ox: number; oy: number }) {
  const el = createElement(draft.type, draft.x0, draft.y0, 0);
  const [dx, dy] = [draft.points[2] ?? 0, draft.points[3] ?? 0];
  const shown: LabelElement =
    el.type === "line"
      ? { ...el, points: draft.points }
      : { ...el, x: Math.min(draft.x0, draft.x0 + dx), y: Math.min(draft.y0, draft.y0 + dy), width: Math.abs(dx), height: Math.abs(dy) };
  return (
    <Shape listening={false} x={ox + shown.x * k} y={oy + shown.y * k} opacity={0.7}
      sceneFunc={(ctx) => drawElement(ctx._context, shown, "", k)} />
  );
}

/** Two draggable endpoints for straight lines (a transformer box is awkward for lines). */
function LineHandles({ el, k, ox, oy, onChange }: {
  el: LineElement; k: number; ox: number; oy: number; onChange: (points: number[], key: string) => void;
}) {
  const ends = [0, 2].map((i) => ({ i, x: ox + (el.x + el.points[i]) * k, y: oy + (el.y + el.points[i + 1]) * k }));
  return (
    <>
      {ends.map(({ i, x, y }) => (
        <Circle key={`${el.id}-${i}-${x}-${y}`} x={x} y={y} radius={5} fill="#fff" stroke={SEL} strokeWidth={1.5} draggable
          onMouseDown={(e) => (e.cancelBubble = true)}
          onDragEnd={(e) => {
            const pts = [...el.points];
            pts[i] = r2((e.target.x() - ox) / k - el.x);
            pts[i + 1] = r2((e.target.y() - oy) / k - el.y);
            onChange(pts, `line-end-${i}`);
          }} />
      ))}
    </>
  );
}
