// Turns a template + Excel records into a print request for the C# server.
// Elements the printer can draw natively (printer-font text, boxes, lines,
// ellipses, barcodes) are sent as data so ZPL stays sharp and editable;
// everything else is rasterised here to 1-bit graphics at the printer's DPI.

import { PRINTER_FONT, PT_TO_MM, type LabelElement, type LabelTemplate, type Symbology } from "../model";
import { elementValue, type LinkedValues } from "../data/values";
import { BWIP_SCALE, barcodeMinWidthMm, drawElement, loadImage, renderBarcode } from "./draw";

export interface RasterItem {
  id: string;
  x: number; // dots
  y: number; // dots
  bytesPerRow: number;
  rows: number;
  data: string; // base64, 1 bit per pixel, MSB first, 1 = black
}

export interface LabelJob {
  values: Record<string, string>;
  /** Barcode width in modules (narrow bars / 2D cells) so the server can size native ZPL barcodes. */
  modules: Record<string, number>;
  rasters: RasterItem[];
}

export interface PrintRequest {
  template: LabelTemplate;
  printer: string;
  dpi: number;
  copies: number;
  nativeIds: string[];
  staticRasters: RasterItem[];
  labels: LabelJob[];
}

const right = (deg: number) => ((deg % 90) + 90) % 90 === 0;

export function canPrintNatively(el: LabelElement, value: string): boolean {
  switch (el.type) {
    case "text":
      return el.fontFamily === PRINTER_FONT && right(el.rotation) && !el.italic && !el.underline &&
        !el.strikethrough && el.charSpacing === 0 && el.align !== "justify";
    case "line":
      return el.rotation === 0 && el.strokeStyle === "solid" && el.points.length === 4;
    case "rect":
    case "ellipse":
      return el.rotation === 0 && el.strokeStyle === "solid";
    case "barcode": {
      if (!NATIVE_BARCODES.includes(el.symbology)) return false;
      // ^BQ (QR) only prints upright.
      const rotationOk = el.symbology === "qrcode" ? el.rotation === 0 : right(el.rotation);
      return rotationOk && !(renderBarcode(el, value) instanceof Error);
    }
    default:
      return false;
  }
}

/**
 * Symbologies sent to the printer as native ZPL. The rest (DataBar, GS1 2D, EAN-8,
 * UPC-E, ITF-14, PDF417, DotCode, Digital Link) are rendered here with exact
 * module widths and sent as graphics, which scans identically.
 */
const NATIVE_BARCODES: Symbology[] = ["code128", "code39", "ean13", "upca", "qrcode", "datamatrix", "gs1-128"];

const isDynamic = (el: LabelElement) => el.type === "text" || el.type === "barcode";

export function rasterize(el: LabelElement, value: string, dpi: number, threshold = 128): RasterItem {
  const k = dpi / 25.4;
  const pad = ("strokeWidth" in el ? el.strokeWidth * PT_TO_MM : 0) + 0.5;
  const rad = (el.rotation * Math.PI) / 180;
  const corners = [
    [-pad, -pad], [el.width + pad, -pad], [-pad, el.height + pad], [el.width + pad, el.height + pad],
  ].map(([x, y]) => [x * Math.cos(rad) - y * Math.sin(rad), x * Math.sin(rad) + y * Math.cos(rad)]);
  const minX = Math.min(...corners.map((c) => c[0]));
  const minY = Math.min(...corners.map((c) => c[1]));
  const maxX = Math.max(...corners.map((c) => c[0]));
  const maxY = Math.max(...corners.map((c) => c[1]));

  const wDots = Math.max(1, Math.ceil((maxX - minX) * k));
  const hDots = Math.max(1, Math.ceil((maxY - minY) * k));
  const canvas = document.createElement("canvas");
  canvas.width = wDots;
  canvas.height = hDots;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, wDots, hDots);
  // Whole-dot offsets keep barcode modules aligned to the printer's dot grid.
  ctx.translate(Math.round(-minX * k), Math.round(-minY * k));
  ctx.rotate(rad);
  drawElement(ctx, el, value, k);

  const { bits, bytesPerRow } = toBits(ctx, wDots, hDots, threshold);
  return {
    id: el.id,
    x: Math.round((el.x + minX) * k),
    y: Math.round((el.y + minY) * k),
    bytesPerRow,
    rows: hDots,
    data: toBase64(bits),
  };
}

/** Fails early, with a fix, when a barcode box is narrower than its data at this DPI. */
function assertBarcodesFit(template: LabelTemplate, recordCount: number, linked: LinkedValues, dpi: number) {
  for (const el of template.elements) {
    if (el.type !== "barcode") continue;
    for (let i = 0; i < Math.max(1, recordCount); i++) {
      const value = elementValue(el, i, linked);
      if (value.startsWith("!")) throw new Error(`${el.name}: ${value.slice(1)}`);
      const bc = renderBarcode(el, value);
      if (bc instanceof Error) throw new Error(`${el.name} (row ${i + 1}): ${bc.message}`);
      const min = barcodeMinWidthMm(el, value, dpi);
      const boxWidth = el.width; // in the element's own frame, before rotation
      if (min && min > boxWidth + 0.01) {
        throw new Error(`${el.name} is too narrow for its data at ${dpi} dpi. Make it at least ${(Math.ceil(min * 10) / 100).toFixed(2)} cm wide.`);
      }
    }
  }
}

/** Packs a canvas into 1-bit rows, MSB first, 1 = black. */
function toBits(ctx: CanvasRenderingContext2D, w: number, h: number, threshold: number) {
  const px = ctx.getImageData(0, 0, w, h).data;
  const bytesPerRow = Math.ceil(w / 8);
  const bits = new Uint8Array(bytesPerRow * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const lum = (px[i] * 299 + px[i + 1] * 587 + px[i + 2] * 114) / 1000;
      if (px[i + 3] > 0 && lum < threshold) bits[y * bytesPerRow + (x >> 3)] |= 0x80 >> (x & 7);
    }
  }
  return { bits, bytesPerRow };
}

function toBase64(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

async function zlib(bytes: Uint8Array): Promise<Uint8Array> {
  // "deflate" in CompressionStream is the zlib format, which PDF's FlateDecode expects.
  const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream("deflate"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

// ---- PDF -------------------------------------------------------------------------

export interface PdfPage {
  widthPx: number;
  heightPx: number;
  data: string; // base64, zlib-compressed 1-bit rows (1 = black)
}

export interface PdfRequest {
  templateId: string;
  fileName: string;
  widthMm: number;
  heightMm: number;
  dpi: number;
  copies: number;
  open: boolean;
  pages: PdfPage[];
}

/** Renders each record as a full label page exactly as the printer would print it. */
export async function buildPdfPages(template: LabelTemplate, recordCount: number, linked: LinkedValues, dpi: number,
  onProgress?: (done: number) => void): Promise<PdfPage[]> {
  await Promise.all(
    template.elements.filter((e) => e.type === "image" && e.src).map((e) => loadImage((e as { src: string }).src).catch(() => null)),
  );
  assertBarcodesFit(template, recordCount, linked, dpi);
  const k = dpi / 25.4;
  const w = Math.round(template.widthMm * k);
  const h = Math.round(template.heightMm * k);
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  const pages: PdfPage[] = [];
  for (let i = 0; i < recordCount; i++) {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, w, h);
    for (const el of template.elements) {
      ctx.save();
      ctx.translate(Math.round(el.x * k), Math.round(el.y * k));
      ctx.rotate((el.rotation * Math.PI) / 180);
      drawElement(ctx, el, elementValue(el, i, linked), k);
      ctx.restore();
    }
    const { bits } = toBits(ctx, w, h, 128);
    pages.push({ widthPx: w, heightPx: h, data: toBase64(await zlib(bits)) });
    onProgress?.(i + 1);
    if (i % 10 === 9) await new Promise((r) => setTimeout(r)); // keep the pane responsive
  }
  return pages;
}

// ---- ZebraDesigner (.nlbl) graphics ----------------------------------------------------

export interface NlblGraphic {
  id: string;
  name: string;
  x: number; // mm, top-left of the rotated bounding box
  y: number;
  width: number;
  height: number;
  png: string; // base64
}

/**
 * Objects that have no verified ZebraDesigner equivalent (shapes, paths, barcodes,
 * rotated or styled text) are exported to the .nlbl as positioned pictures.
 */
export function nlblGraphic(el: LabelElement, value: string, dpi = 300): NlblGraphic {
  const k = dpi / 25.4;
  const pad = ("strokeWidth" in el ? el.strokeWidth * PT_TO_MM : 0) / 2 + 0.2;
  const rad = (el.rotation * Math.PI) / 180;
  const corners = [
    [-pad, -pad], [el.width + pad, -pad], [-pad, el.height + pad], [el.width + pad, el.height + pad],
  ].map(([x, y]) => [x * Math.cos(rad) - y * Math.sin(rad), x * Math.sin(rad) + y * Math.cos(rad)]);
  const minX = Math.min(...corners.map((c) => c[0]));
  const minY = Math.min(...corners.map((c) => c[1]));
  const wMm = Math.max(...corners.map((c) => c[0])) - minX;
  const hMm = Math.max(...corners.map((c) => c[1])) - minY;
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.ceil(wMm * k));
  canvas.height = Math.max(1, Math.ceil(hMm * k));
  const ctx = canvas.getContext("2d")!;
  ctx.translate(Math.round(-minX * k), Math.round(-minY * k));
  ctx.rotate(rad);
  drawElement(ctx, el, value, k);
  return {
    id: el.id,
    name: el.name,
    x: Math.round((el.x + minX) * 100) / 100,
    y: Math.round((el.y + minY) * 100) / 100,
    width: Math.round(wMm * 100) / 100,
    height: Math.round(hMm * 100) / 100,
    png: canvas.toDataURL("image/png").split(",")[1],
  };
}

export async function buildPrintRequest(
  template: LabelTemplate,
  recordCount: number,
  linked: LinkedValues,
  opts: { printer: string; dpi: number; copies: number },
): Promise<PrintRequest> {
  // Make sure images are decoded before drawing them.
  await Promise.all(
    template.elements.filter((e) => e.type === "image" && e.src).map((e) => loadImage((e as { src: string }).src).catch(() => null)),
  );

  assertBarcodesFit(template, recordCount, linked, opts.dpi);
  const nativeIds = new Set<string>();
  const staticRasters: RasterItem[] = [];
  const firstValues = (el: LabelElement) => elementValue(el, 0, linked);

  for (const el of template.elements) {
    if (!isDynamic(el)) {
      if (canPrintNatively(el, "")) nativeIds.add(el.id);
      else staticRasters.push(rasterize(el, "", opts.dpi, el.type === "image" ? el.threshold : 128));
    } else if (canPrintNatively(el, firstValues(el))) {
      nativeIds.add(el.id);
    }
  }

  const labels: LabelJob[] = [];
  for (let i = 0; i < recordCount; i++) {
    const job: LabelJob = { values: {}, modules: {}, rasters: [] };
    for (const el of template.elements) {
      if (!isDynamic(el)) continue;
      const v = elementValue(el, i, linked);
      job.values[el.id] = v;
      if (!nativeIds.has(el.id)) job.rasters.push(rasterize(el, v, opts.dpi));
      else if (el.type === "barcode") {
        const bc = renderBarcode(el, v);
        if (bc instanceof Error) job.rasters.push(rasterize(el, v, opts.dpi));
        else job.modules[el.id] = Math.round(bc.width / BWIP_SCALE);
      }
    }
    labels.push(job);
  }

  return { template, ...opts, nativeIds: [...nativeIds], staticRasters, labels };
}
