import type Konva from "konva";
import { Circle, Line, Rect, Shape } from "react-konva";
import type { PathNode, PenElement } from "../model";
import { tracePath } from "../render/draw";

export const SEL = "#3e85eb";
const r2 = (v: number) => Math.round(v * 100) / 100;

type Pt = { x: number; y: number };

/** Mirrors a handle through its anchor, keeping the opposite handle's own length. */
function mirror(h: Pt, oppositeLen: number): Pt {
  const len = Math.hypot(h.x, h.y);
  if (len === 0 || oppositeLen === 0) return { x: 0, y: 0 };
  return { x: (-h.x / len) * oppositeLen, y: (-h.y / len) * oppositeLen };
}

/** Smooth handles for a corner anchor, pointing along its neighbours. */
export function autoSmooth(nodes: PathNode[], i: number, closed: boolean): PathNode {
  const n = nodes[i];
  const prev = nodes[i - 1] ?? (closed ? nodes[nodes.length - 1] : undefined);
  const next = nodes[i + 1] ?? (closed ? nodes[0] : undefined);
  const a = prev ?? n;
  const b = next ?? n;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy) || 1;
  const inLen = prev ? Math.hypot(n.x - prev.x, n.y - prev.y) / 3 : 0;
  const outLen = next ? Math.hypot(next.x - n.x, next.y - n.y) / 3 : 0;
  return {
    ...n,
    inX: r2((-dx / len) * inLen), inY: r2((-dy / len) * inLen),
    outX: r2((dx / len) * outLen), outY: r2((dy / len) * outLen),
  };
}

/**
 * Anchor and handle editing for a selected path. Anchors are squares; the
 * selected anchor shows its Bézier handles. Alt-drag a handle to break symmetry,
 * double-click an anchor to toggle corner/smooth.
 */
export function PathEditor({ el, k, ox, oy, selectedNode, onSelectNode, onChange }: {
  el: PenElement;
  k: number;
  ox: number;
  oy: number;
  selectedNode: number | null;
  onSelectNode: (i: number | null) => void;
  onChange: (nodes: PenElement["nodes"], key: string) => void;
}) {
  const toPx = (x: number, y: number) => ({ x: ox + (el.x + x) * k, y: oy + (el.y + y) * k });
  const toMm = (p: Pt) => ({ x: (p.x - ox) / k - el.x, y: (p.y - oy) / k - el.y });

  const setNode = (i: number, node: PathNode, key: string) => {
    const nodes = el.nodes.map((n, j) => (j === i ? node : n));
    onChange(nodes, key);
  };

  const handles: JSX.Element[] = [];
  if (selectedNode !== null && el.nodes[selectedNode]) {
    const i = selectedNode;
    const n = el.nodes[i];
    for (const side of ["in", "out"] as const) {
      const hx = side === "in" ? n.inX : n.outX;
      const hy = side === "in" ? n.inY : n.outY;
      if (hx === 0 && hy === 0) continue;
      const a = toPx(n.x, n.y);
      const h = toPx(n.x + hx, n.y + hy);
      handles.push(
        <Line key={`l-${side}`} points={[a.x, a.y, h.x, h.y]} stroke={SEL} strokeWidth={1} listening={false} />,
        <Circle key={`h-${side}`} x={h.x} y={h.y} radius={4} fill="#fff" stroke={SEL} strokeWidth={1.5} draggable
          onMouseDown={(e) => (e.cancelBubble = true)}
          onDragMove={(e: Konva.KonvaEventObject<DragEvent>) => {
            const p = toMm(e.target.position());
            const v = { x: r2(p.x - n.x), y: r2(p.y - n.y) };
            const breakSym = e.evt.altKey;
            const oppLen = side === "in" ? Math.hypot(n.outX, n.outY) : Math.hypot(n.inX, n.inY);
            const opp = breakSym ? null : mirror(v, oppLen);
            const next: PathNode =
              side === "in"
                ? { ...n, inX: v.x, inY: v.y, ...(opp ? { outX: r2(opp.x), outY: r2(opp.y) } : {}) }
                : { ...n, outX: v.x, outY: v.y, ...(opp ? { inX: r2(opp.x), inY: r2(opp.y) } : {}) };
            setNode(i, next, `handle-${i}-${side}`);
          }} />,
      );
    }
  }

  return (
    <>
      {/* Outline so the path stays visible while editing thin or white strokes. */}
      <Shape listening={false} x={ox + el.x * k} y={oy + el.y * k} stroke={SEL} strokeWidth={1}
        sceneFunc={(ctx, shape) => {
          ctx.beginPath();
          tracePath(ctx._context, el.nodes, el.closed, k);
          ctx.strokeShape(shape);
        }} />
      {handles}
      {el.nodes.map((n, i) => {
        const p = toPx(n.x, n.y);
        const on = i === selectedNode;
        return (
          <Rect key={`a-${i}`} x={p.x - 4} y={p.y - 4} width={8} height={8}
            fill={on ? SEL : "#fff"} stroke={SEL} strokeWidth={1.5} draggable
            onMouseDown={(e) => { e.cancelBubble = true; onSelectNode(i); }}
            onDblClick={() => {
              const corner = n.inX === 0 && n.inY === 0 && n.outX === 0 && n.outY === 0;
              setNode(i, corner ? autoSmooth(el.nodes, i, el.closed) : { ...n, inX: 0, inY: 0, outX: 0, outY: 0 }, `toggle-${i}`);
            }}
            onDragMove={(e) => {
              const pos = e.target.position();
              const m = toMm({ x: pos.x + 4, y: pos.y + 4 });
              setNode(i, { ...n, x: r2(m.x), y: r2(m.y) }, `anchor-${i}`);
            }} />
        );
      })}
    </>
  );
}

/** The path being drawn with the pen tool, plus a rubber band to the cursor. */
export function PenDraft({ nodes, closed, cursor, k, ox, oy }: {
  nodes: PathNode[];
  closed: boolean;
  cursor: Pt | null;
  k: number;
  ox: number;
  oy: number;
}) {
  const last = nodes[nodes.length - 1];
  return (
    <>
      <Shape listening={false} x={ox} y={oy} stroke="#000" strokeWidth={1.5}
        sceneFunc={(ctx, shape) => {
          ctx.beginPath();
          tracePath(ctx._context, nodes, closed, k);
          if (last && cursor && !closed) {
            const c = ctx._context;
            c.moveTo(last.x * k, last.y * k);
            c.bezierCurveTo((last.x + last.outX) * k, (last.y + last.outY) * k, cursor.x * k, cursor.y * k, cursor.x * k, cursor.y * k);
          }
          ctx.strokeShape(shape);
        }} />
      {last && (last.outX !== 0 || last.outY !== 0) && (
        <>
          <Line listening={false} stroke={SEL} strokeWidth={1}
            points={[ox + (last.x + last.inX) * k, oy + (last.y + last.inY) * k, ox + (last.x + last.outX) * k, oy + (last.y + last.outY) * k]} />
          <Circle listening={false} x={ox + (last.x + last.outX) * k} y={oy + (last.y + last.outY) * k} radius={3.5} fill="#fff" stroke={SEL} />
          <Circle listening={false} x={ox + (last.x + last.inX) * k} y={oy + (last.y + last.inY) * k} radius={3.5} fill="#fff" stroke={SEL} />
        </>
      )}
      {nodes.map((n, i) => (
        <Rect key={i} listening={false} x={ox + n.x * k - 4} y={oy + n.y * k - 4} width={8} height={8}
          fill={i === 0 && nodes.length > 1 ? "#e6f0fd" : "#fff"} stroke={SEL} strokeWidth={1.5} />
      ))}
    </>
  );
}
