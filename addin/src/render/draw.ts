// One canvas renderer used by the editor (inside Konva shapes), print rasterisation
// and thumbnails, so what you see is what gets printed.

import bwipjs from "bwip-js/browser";
import {
  PRINTER_FONT,
  PT_TO_MM,
  symbologyInfo,
  type BarcodeElement,
  type LabelElement,
  type PathNode,
  type Stroke,
  type TextElement,
} from "../model";

type Ctx = CanvasRenderingContext2D;

// ---- async assets (images) ------------------------------------------------

const images = new Map<string, HTMLImageElement>();
const assetListeners = new Set<() => void>();
export const onAssetLoaded = (fn: () => void) => {
  assetListeners.add(fn);
  return () => void assetListeners.delete(fn);
};

export function getImage(src: string): HTMLImageElement | null {
  if (!src) return null;
  let img = images.get(src);
  if (!img) {
    img = new Image();
    img.onload = () => assetListeners.forEach((fn) => fn());
    img.src = src;
    images.set(src, img);
  }
  return img.complete && img.naturalWidth > 0 ? img : null;
}

export function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

// ---- text -------------------------------------------------------------------

export function cssFont(el: TextElement, pxPerMm: number) {
  const size = el.fontSize * PT_TO_MM * pxPerMm;
  const printer = el.fontFamily === PRINTER_FONT;
  const family = printer ? `"Arial Narrow", "Roboto Condensed", Arial, sans-serif` : `"${el.fontFamily}", Arial, sans-serif`;
  const weight = el.bold || printer ? "bold " : "";
  return `${el.italic ? "italic " : ""}${weight}${size}px ${family}`;
}

const lineHeightMm = (el: TextElement) => el.fontSize * PT_TO_MM * 1.2 + el.lineSpacing * PT_TO_MM;

let measureCtx: Ctx | null = null;
function measurer(): Ctx {
  measureCtx ??= document.createElement("canvas").getContext("2d")!;
  return measureCtx;
}

function setSpacing(ctx: Ctx, el: TextElement, pxPerMm: number) {
  if ("letterSpacing" in ctx) (ctx as Ctx & { letterSpacing: string }).letterSpacing = `${el.charSpacing * PT_TO_MM * pxPerMm}px`;
}

/** Splits text into lines, wrapping words to `maxWidthPx` when wrap is on. */
function layoutLines(ctx: Ctx, el: TextElement, text: string, maxWidthPx: number): string[] {
  const out: string[] = [];
  for (const para of text.split(/\r?\n/)) {
    if (!el.wrap) {
      out.push(para);
      continue;
    }
    let line = "";
    for (const word of para.split(" ")) {
      const next = line ? `${line} ${word}` : word;
      if (line && ctx.measureText(next).width > maxWidthPx) {
        out.push(line);
        line = word;
      } else line = next;
    }
    out.push(line);
  }
  return out;
}

/** The lines a text element renders, after wrapping (used to export wrapped text). */
export function wrappedLines(el: TextElement, text: string): string[] {
  const pxPerMm = 10;
  const ctx = measurer();
  ctx.font = cssFont(el, pxPerMm);
  setSpacing(ctx, el, pxPerMm);
  return layoutLines(ctx, el, text, el.width * pxPerMm);
}

/** Size (mm) a text element needs: auto width unless wrapping, auto height always. */
export function measureText(el: TextElement, text: string): { width: number; height: number } {
  const pxPerMm = 10;
  const ctx = measurer();
  ctx.font = cssFont(el, pxPerMm);
  setSpacing(ctx, el, pxPerMm);
  const lines = layoutLines(ctx, el, text, el.width * pxPerMm);
  const width = el.wrap ? el.width : Math.max(2, ...lines.map((l) => ctx.measureText(l).width / pxPerMm));
  return { width, height: Math.max(lines.length, 1) * lineHeightMm(el) };
}

function drawText(ctx: Ctx, el: TextElement, text: string, k: number) {
  ctx.font = cssFont(el, k);
  setSpacing(ctx, el, k);
  ctx.fillStyle = el.color;
  ctx.strokeStyle = el.color;
  ctx.textBaseline = "alphabetic";
  const w = el.width * k;
  const lh = lineHeightMm(el) * k;
  const size = el.fontSize * PT_TO_MM * k;
  const lines = layoutLines(ctx, el, text, w);
  lines.forEach((line, i) => {
    const baseline = i * lh + size * 0.95;
    const lw = ctx.measureText(line).width;
    const justify = el.align === "justify" && el.wrap && i < lines.length - 1 && line.includes(" ");
    if (justify) {
      const words = line.split(" ");
      const gap = (w - words.reduce((s, wd) => s + ctx.measureText(wd).width, 0)) / (words.length - 1);
      let x = 0;
      for (const wd of words) {
        ctx.fillText(wd, x, baseline);
        x += ctx.measureText(wd).width + gap;
      }
    } else {
      const x = el.align === "center" ? (w - lw) / 2 : el.align === "right" ? w - lw : 0;
      ctx.fillText(line, x, baseline);
      const decorate = (y: number) => {
        ctx.lineWidth = Math.max(1, size / 14);
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + lw, y);
        ctx.stroke();
      };
      if (el.underline) decorate(baseline + size * 0.1);
      if (el.strikethrough) decorate(baseline - size * 0.3);
    }
  });
}

// ---- barcodes -----------------------------------------------------------------

export const BWIP_SCALE = 3;
const MM_PER_PT = 25.4 / 72; // bwip-js sizes bars in mm at 72 dpi per scale unit
const barcodeCache = new Map<string, HTMLCanvasElement | Error>();

function bwipOptions(el: BarcodeElement, value: string) {
  const info = symbologyInfo(el.symbology);
  const color = el.color.replace("#", "");
  return {
    bcid: el.symbology,
    text: value || " ",
    includetext: el.showText && !info.twoD,
    textxalign: "center",
    barcolor: color,
    textcolor: color,
  };
}

function bwipRender(opts: Record<string, unknown>): HTMLCanvasElement | Error {
  const key = JSON.stringify(opts);
  let hit = barcodeCache.get(key);
  if (!hit) {
    try {
      const canvas = document.createElement("canvas");
      bwipjs.toCanvas(canvas, opts as never);
      hit = canvas;
    } catch (e) {
      // BWIPP errors look like "bwipp.GS1badChecksum: Bad checksum"; keep the readable part.
      const msg = String((e as Error)?.message ?? e).replace(/^bwipp\.\w+#?\d*:\s*/, "");
      hit = new Error(msg);
    }
    if (barcodeCache.size > 400) barcodeCache.clear();
    barcodeCache.set(key, hit);
  }
  return hit;
}

/** Minimum box width (mm) for a barcode's data at a given printer DPI (1 dot per module). */
export function barcodeMinWidthMm(el: BarcodeElement, value: string, dpi: number): number | null {
  const unit = value.startsWith("!") ? null : bwipRender({ ...bwipOptions(el, value), scale: 1, height: 10 });
  return unit instanceof HTMLCanvasElement ? (unit.width / dpi) * 25.4 : null;
}

/** Renders at the default scale; used to validate data and count modules. */
export function renderBarcode(el: BarcodeElement, value: string): HTMLCanvasElement | Error {
  if (value.startsWith("!")) return new Error(value.slice(1));
  return bwipRender({ ...bwipOptions(el, value), scale: BWIP_SCALE, height: 10 });
}

/**
 * Renders a barcode whose modules land exactly on the pixel grid (integer module
 * width) and whose overall height matches `hPx`. Scanners need crisp, even bars,
 * so barcodes are never resampled horizontally.
 */
export function renderBarcodeFit(el: BarcodeElement, value: string, wPx: number, hPx: number): HTMLCanvasElement | Error {
  if (value.startsWith("!")) return new Error(value.slice(1));
  const info = symbologyInfo(el.symbology);
  const base = bwipOptions(el, value);
  const unit = bwipRender({ ...base, scale: 1, height: 10 });
  if (unit instanceof Error) return unit;
  if (info.twoD) {
    const s = Math.max(1, Math.floor(Math.min(wPx / unit.width, hPx / unit.height)));
    return bwipRender({ ...base, scale: s });
  }
  const s = Math.max(1, Math.floor(wPx / unit.width));
  const probe = bwipRender({ ...base, scaleX: s, scaleY: s, height: 10 });
  if (probe instanceof Error) return probe;
  // Height = bars + human-readable text; solve for the bar height that fills hPx.
  const pxPerMm = s / MM_PER_PT;
  const textPx = Math.max(0, probe.height - 10 * pxPerMm);
  const barMm = Math.max(2, (hPx - textPx) / pxPerMm);
  return bwipRender({ ...base, scaleX: s, scaleY: s, height: Math.round(barMm * 100) / 100 });
}

function drawBarcode(ctx: Ctx, el: BarcodeElement, value: string, k: number) {
  const w = el.width * k;
  const h = el.height * k;
  const bc = renderBarcodeFit(el, value, Math.round(w), Math.round(h));
  if (bc instanceof Error) {
    ctx.fillStyle = "#fde8e8";
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = "#b42318";
    const size = Math.max(8, Math.min(h / 4, 13));
    ctx.font = `${size}px Inter, sans-serif`;
    ctx.fillText("Invalid barcode data", 4, size + 3, w - 8);
    ctx.font = `${size * 0.85}px Inter, sans-serif`;
    ctx.fillText(bc.message.slice(0, 80), 4, size * 2 + 6, w - 8);
    return;
  }
  ctx.imageSmoothingEnabled = false;
  if (bc.width > w + 1 || bc.height > h + 1) {
    // More modules than pixels (zoomed-out preview): shrink to fit for display only.
    // Printing checks module size separately and refuses symbols that won't fit.
    const f = Math.min(w / bc.width, h / bc.height);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(bc, (w - bc.width * f) / 2, (h - bc.height * f) / 2, bc.width * f, bc.height * f);
    return;
  }
  // Centre the exact-size symbol in the element box.
  const x = Math.max(0, Math.floor((w - bc.width) / 2));
  const y = Math.max(0, Math.floor((h - bc.height) / 2));
  ctx.drawImage(bc, x, y);
}

// ---- paths --------------------------------------------------------------------

export function tracePath(ctx: Ctx | Path2D, nodes: PathNode[], closed: boolean, k: number) {
  if (nodes.length === 0) return;
  ctx.moveTo(nodes[0].x * k, nodes[0].y * k);
  const seg = (a: PathNode, b: PathNode) =>
    ctx.bezierCurveTo((a.x + a.outX) * k, (a.y + a.outY) * k, (b.x + b.inX) * k, (b.y + b.inY) * k, b.x * k, b.y * k);
  for (let i = 1; i < nodes.length; i++) seg(nodes[i - 1], nodes[i]);
  if (closed && nodes.length > 2) {
    seg(nodes[nodes.length - 1], nodes[0]);
    ctx.closePath();
  }
}

/** Tight bounds of a Bézier path, by sampling each segment. */
export function pathBounds(nodes: PathNode[], closed: boolean) {
  const xs: number[] = [];
  const ys: number[] = [];
  const pairs: [PathNode, PathNode][] = [];
  for (let i = 1; i < nodes.length; i++) pairs.push([nodes[i - 1], nodes[i]]);
  if (closed && nodes.length > 2) pairs.push([nodes[nodes.length - 1], nodes[0]]);
  nodes.forEach((n) => { xs.push(n.x); ys.push(n.y); });
  for (const [a, b] of pairs) {
    for (let t = 0.05; t < 1; t += 0.05) {
      const u = 1 - t;
      const bez = (p0: number, p1: number, p2: number, p3: number) =>
        u * u * u * p0 + 3 * u * u * t * p1 + 3 * u * t * t * p2 + t * t * t * p3;
      xs.push(bez(a.x, a.x + a.outX, b.x + b.inX, b.x));
      ys.push(bez(a.y, a.y + a.outY, b.y + b.inY, b.y));
    }
  }
  if (!xs.length) return { minX: 0, minY: 0, maxX: 0, maxY: 0 };
  return { minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs), maxY: Math.max(...ys) };
}

// ---- shapes -------------------------------------------------------------------

function applyStroke(ctx: Ctx, s: Stroke, k: number) {
  const lw = Math.max(1, s.strokeWidth * PT_TO_MM * k);
  ctx.lineWidth = lw;
  ctx.strokeStyle = s.strokeColor;
  ctx.setLineDash(s.strokeStyle === "dashed" ? [lw * 4, lw * 2] : s.strokeStyle === "dotted" ? [lw, lw * 1.5] : []);
  ctx.lineCap = s.strokeStyle === "dotted" ? "round" : "butt";
  ctx.lineJoin = "round";
  return lw;
}

/**
 * Draws `el` in its local coordinate space: origin at the element's top-left,
 * before rotation. `k` is pixels per millimetre.
 */
export function drawElement(ctx: Ctx, el: LabelElement, value: string, k: number) {
  ctx.save();
  switch (el.type) {
    case "text":
      drawText(ctx, el, value, k);
      break;
    case "barcode":
      drawBarcode(ctx, el, value, k);
      break;
    case "line": {
      applyStroke(ctx, el, k);
      ctx.beginPath();
      for (let i = 0; i < el.points.length; i += 2) {
        const [x, y] = [el.points[i] * k, el.points[i + 1] * k];
        i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
      }
      ctx.stroke();
      break;
    }
    case "pen": {
      ctx.beginPath();
      tracePath(ctx, el.nodes, el.closed, k);
      if (el.closed && el.fillColor) {
        ctx.fillStyle = el.fillColor;
        ctx.fill();
      }
      if (el.strokeWidth > 0) {
        applyStroke(ctx, el, k);
        ctx.stroke();
      }
      break;
    }
    case "rect": {
      const lw = el.strokeWidth > 0 ? applyStroke(ctx, el, k) : 0;
      const [w, h] = [el.width * k, el.height * k];
      ctx.beginPath();
      ctx.roundRect(lw / 2, lw / 2, Math.max(0, w - lw), Math.max(0, h - lw), el.cornerRadius * k);
      if (el.fillColor) {
        ctx.fillStyle = el.fillColor;
        ctx.fill();
      }
      if (lw) ctx.stroke();
      break;
    }
    case "ellipse": {
      const lw = el.strokeWidth > 0 ? applyStroke(ctx, el, k) : 0;
      const [w, h] = [el.width * k, el.height * k];
      ctx.beginPath();
      ctx.ellipse(w / 2, h / 2, Math.max(0, (w - lw) / 2), Math.max(0, (h - lw) / 2), 0, 0, Math.PI * 2);
      if (el.fillColor) {
        ctx.fillStyle = el.fillColor;
        ctx.fill();
      }
      if (lw) ctx.stroke();
      break;
    }
    case "image": {
      const img = getImage(el.src);
      if (img) ctx.drawImage(img, 0, 0, el.width * k, el.height * k);
      else {
        ctx.fillStyle = "#f1f3f5";
        ctx.fillRect(0, 0, el.width * k, el.height * k);
        ctx.fillStyle = "#94a3b8";
        ctx.font = "11px Inter, sans-serif";
        ctx.fillText("No image", 6, 16);
      }
      break;
    }
  }
  ctx.restore();
}

/** Renders a whole label (used for template thumbnails). */
export function drawLabel(ctx: Ctx, elements: LabelElement[], values: (el: LabelElement) => string, k: number) {
  for (const el of elements) {
    ctx.save();
    ctx.translate(el.x * k, el.y * k);
    ctx.rotate((el.rotation * Math.PI) / 180);
    drawElement(ctx, el, values(el), k);
    ctx.restore();
  }
}
