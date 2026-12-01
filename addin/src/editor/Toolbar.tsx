import type { ComponentType } from "react";
import {
  IconBarcode, IconCursor, IconEllipse, IconImage, IconLine, IconPen, IconRect, IconText,
} from "../components/icons";
import type { Tool } from "../model";

const TOOLS: { tool: Tool; label: string; Icon: ComponentType<{ size?: number }>; hint: string }[] = [
  { tool: "text", label: "Text", Icon: IconText, hint: "Click on the label to add text (T)" },
  { tool: "line", label: "Line", Icon: IconLine, hint: "Drag to draw a line (L)" },
  { tool: "rect", label: "Rectangle", Icon: IconRect, hint: "Drag to draw a rectangle (R)" },
  { tool: "ellipse", label: "Ellipse", Icon: IconEllipse, hint: "Drag to draw an ellipse (E)" },
  { tool: "pen", label: "Pen", Icon: IconPen, hint: "Drag to draw freehand (P)" },
  { tool: "move", label: "Move Tool", Icon: IconCursor, hint: "Select and move objects (V)" },
  { tool: "image", label: "Image", Icon: IconImage, hint: "Click on the label to place an image (I)" },
  { tool: "barcode", label: "Barcode", Icon: IconBarcode, hint: "Click on the label to add a barcode (B)" },
];

export const TOOL_KEYS: Record<string, Tool> = { t: "text", l: "line", r: "rect", e: "ellipse", p: "pen", v: "move", i: "image", b: "barcode" };

export function Toolbar({ tool, onTool }: { tool: Tool; onTool: (t: Tool) => void }) {
  return (
    <nav className="toolbar" aria-label="Tools">
      {TOOLS.map(({ tool: t, label, Icon, hint }) => (
        <button key={t} className={`tool ${tool === t ? "active" : ""}`} title={hint} aria-pressed={tool === t} onClick={() => onTool(t)}>
          <Icon />
          <span>{label}</span>
        </button>
      ))}
    </nav>
  );
}
