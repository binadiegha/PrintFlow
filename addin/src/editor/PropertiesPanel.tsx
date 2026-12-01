import { useEffect, useState, type Dispatch } from "react";
import { api } from "../api";
import { Checkbox, ColorField, Field, NumberField, SectionTitle, Segmented, Select, Slider } from "../components/fields";
import { IconAlign } from "../components/icons";
import {
  FONT_FAMILIES, PRINTER_FONT,
  type BarcodeElement, type DataKind, type DataSource, type LabelElement, type LabelTemplate,
  type RectElement, type EllipseElement, type Stroke, type TextAlign, type TextElement,
} from "../model";
import { canPrintNatively } from "../render/printJob";
import { BarcodeSourcePanel, BarcodeStylePanel } from "./BarcodePanels";
import { DataSourceFields } from "./DataSourceFields";
import { HistorySettings } from "./HistorySettings";
import { alignPatches, boundsOf, distributePatches, unitsOf, type Align } from "./align";
import { resizePatch, type Action } from "./state";

type Tab = "source" | "style" | "position" | "image";
type Update = (patch: Partial<LabelElement>, key?: string) => void;

const cm = (mm: number) => mm / 10;
const mm = (cm: number) => Math.round(cm * 1000) / 100;

export function PropertiesPanel({ tpl, selection, dispatch, onReplaceImage }: {
  tpl: LabelTemplate;
  selection: LabelElement[];
  dispatch: Dispatch<Action>;
  onReplaceImage: (id: string) => void;
}) {
  const selected = selection.length === 1 ? selection[0] : null;
  const tabs = tabsFor(selected);
  const [tab, setTab] = useState<Tab>(tabs[0]?.value ?? "position");
  // Open on the first tab (Source for text/barcodes) whenever a different kind of object is selected.
  useEffect(() => {
    if (tabs[0]) setTab(tabs[0].value);
  }, [selected?.type]); // eslint-disable-line react-hooks/exhaustive-deps

  if (selection.length > 1) return <MultiPanel selection={selection} tpl={tpl} dispatch={dispatch} />;
  if (!selected) return <LabelPanel tpl={tpl} dispatch={dispatch} />;

  const update: Update = (patch, key) => dispatch({ type: "update", id: selected.id, patch, key });
  const active = tabs.some((t) => t.value === tab) ? tab : tabs[0].value;

  return (
    <aside className="props">
      <Segmented value={active} options={tabs} onChange={setTab} />
      <div className="props-body">
        <input className="input name-input" value={selected.name} aria-label="Element name"
          onChange={(e) => update({ name: e.target.value }, "name")} />
        {active === "source" && (selected.type === "text" || selected.type === "barcode") && (
          <SourcePanel el={selected} update={update} />
        )}
        {active === "style" && <StylePanel el={selected} update={update} />}
        {active === "image" && selected.type === "image" && (
          <>
            <SectionTitle>Image</SectionTitle>
            <button className="btn outline full" onClick={() => onReplaceImage(selected.id)}>
              {selected.src ? "Replace image…" : "Choose image…"}
            </button>
            <Field label="Black & white threshold" hint="Label printers print 1-bit; lighter pixels than this print white.">
              <input type="range" min={1} max={254} value={selected.threshold}
                onChange={(e) => update({ threshold: Number(e.target.value) }, "threshold")} />
            </Field>
          </>
        )}
        {active === "position" && <PositionPanel el={selected} update={update} />}
        <PrintModeNote el={selected} />
        <div className="props-actions">
          <ObjectActions ids={[selected.id]} dispatch={dispatch} canUngroup={!!selected.groupId} />
        </div>
      </div>
    </aside>
  );
}

function tabsFor(el: LabelElement | null): { value: Tab; label: string }[] {
  if (!el) return [];
  if (el.type === "text" || el.type === "barcode")
    return [{ value: "source", label: "Source" }, { value: "style", label: "Style" }, { value: "position", label: "Position" }];
  if (el.type === "image") return [{ value: "image", label: "Image" }, { value: "position", label: "Position" }];
  return [{ value: "style", label: "Style" }, { value: "position", label: "Position" }];
}

function PrintModeNote({ el }: { el: LabelElement }) {
  const native = canPrintNatively(el, el.type === "barcode" && el.source.kind === "fixed" ? el.source.value : "");
  return (
    <p className="field-hint note">
      {native
        ? "Prints as a native Zebra (ZPL) object."
        : el.type === "text"
          ? "Prints as a graphic. Use the Zebra 0 printer font, no italic/underline and a 0/90/180/270° rotation for native text."
          : "Prints as a graphic."}
    </p>
  );
}

// ---- Source ---------------------------------------------------------------------

function SourcePanel({ el, update }: { el: TextElement | BarcodeElement; update: Update }) {
  if (el.type === "barcode") return <BarcodeSourcePanel el={el} update={update} />;
  return (
    <>
      <DataSourceFields src={el.source} placeholder="RM Description" defaultPrompt={el.name}
        onChange={(source, key) => update({ source } as Partial<LabelElement>, key)} />
      {el.source.kind !== "fixed" && (
        <Field label="Prefix text" hint="Printed before the value, e.g. “Delivery Date: ”.">
          <input className="input" value={el.prefix} onChange={(e) => update({ prefix: e.target.value }, "prefix")} />
        </Field>
      )}
    </>
  );
}

// ---- Style ------------------------------------------------------------------------

const FONT_SIZES = [6, 7, 8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 32, 36, 48, 60, 72, 96];
const ALIGNS: TextAlign[] = ["left", "center", "right", "justify"];

function StylePanel({ el, update }: { el: LabelElement; update: Update }) {
  if (el.type === "text") {
    return (
      <>
        <SectionTitle>Font</SectionTitle>
        <ColorField label="Font colour" value={el.color} onChange={(c) => update({ color: c ?? "#000000" }, "color")} />
        <Field label="Font">
          <Select value={el.fontFamily} options={FONT_FAMILIES} onChange={(fontFamily) => update({ fontFamily })} />
        </Field>
        <Field label="Font size">
          <Select compact value={el.fontSize} options={FONT_SIZES.includes(el.fontSize) ? FONT_SIZES : [...FONT_SIZES, el.fontSize].sort((a, b) => a - b)}
            onChange={(fontSize) => update({ fontSize })} />
        </Field>
        <div className="grid2">
          <Checkbox checked={el.bold} onChange={(bold) => update({ bold })}>Bold</Checkbox>
          <Checkbox checked={el.strikethrough} onChange={(strikethrough) => update({ strikethrough })}>Strikethrough</Checkbox>
          <Checkbox checked={el.italic} onChange={(italic) => update({ italic })}>Italic</Checkbox>
          <Checkbox checked={el.underline} onChange={(underline) => update({ underline })}>Underline</Checkbox>
        </div>
        {el.fontFamily === PRINTER_FONT && (
          <p className="field-hint">Zebra 0 is the printer's built-in scalable font; the preview approximates it.</p>
        )}
        <SectionTitle>Alignment</SectionTitle>
        <div className="align-row">
          {ALIGNS.map((a) => (
            <button key={a} className={`icon-btn ${el.align === a ? "on" : ""}`} aria-label={`Align ${a}`}
              aria-pressed={el.align === a} onClick={() => update({ align: a, ...(a === "justify" ? { wrap: true } : {}) })}>
              <IconAlign kind={a} />
            </button>
          ))}
        </div>
        <SectionTitle>Spacing</SectionTitle>
        <div className="row2">
          <Field label="Line Spacing">
            <NumberField value={el.lineSpacing} unit="pt" step={0.5} decimals={2} onChange={(lineSpacing) => update({ lineSpacing }, "ls")} />
          </Field>
          <Field label="Character Spacing">
            <NumberField value={el.charSpacing} unit="pt" step={0.5} decimals={1} onChange={(charSpacing) => update({ charSpacing }, "cs")} />
          </Field>
        </div>
        <Checkbox checked={el.wrap} onChange={(wrap) => update({ wrap })}>Wrap text</Checkbox>
      </>
    );
  }

  if (el.type === "barcode") return <BarcodeStylePanel el={el} update={update} />;

  if (el.type === "image") return null;

  const shape = el as (RectElement | EllipseElement) & Stroke;
  const hasFill = el.type === "rect" || el.type === "ellipse" || (el.type === "pen" && el.closed);
  return (
    <>
      {el.type === "pen" && (
        <>
          <SectionTitle>Path</SectionTitle>
          <Checkbox checked={el.closed} onChange={(closed) => update({ closed } as Partial<LabelElement>)}>Closed path</Checkbox>
          <p className="field-hint">
            {el.nodes.length} anchors. Drag anchors and handles on the canvas; Alt-drag a handle to make a corner,
            double-click an anchor to switch corner/smooth, Delete removes the selected anchor.
          </p>
        </>
      )}
      {hasFill && (
        <>
          <SectionTitle>Fill</SectionTitle>
          <ColorField label="Fill colour" allowNone value={shape.fillColor}
            onChange={(fillColor) => update({ fillColor } as Partial<LabelElement>, "fill")} />
        </>
      )}
      <SectionTitle>Stroke</SectionTitle>
      <Field label="Thickness">
        <div className="half">
          <NumberField value={shape.strokeWidth} unit="pt" step={0.5} min={0} max={72} decimals={1}
            onChange={(strokeWidth) => update({ strokeWidth } as Partial<LabelElement>, "sw")} />
        </div>
      </Field>
      <Field label="Outline style">
        <Select value={shape.strokeStyle} options={[{ value: "solid", label: "Solid" }, { value: "dashed", label: "Dashed" }, { value: "dotted", label: "Dotted" }]}
          onChange={(strokeStyle) => update({ strokeStyle } as Partial<LabelElement>)} />
      </Field>
      <ColorField label="Outline colour" value={shape.strokeColor}
        onChange={(c) => update({ strokeColor: c ?? "#000000" } as Partial<LabelElement>, "sc")} />
      {el.type === "rect" && (
        <Field label="Corner radius">
          <div className="half">
            <NumberField value={cm(el.cornerRadius)} unit="cm" step={0.05} min={0} decimals={2}
              onChange={(v) => update({ cornerRadius: mm(v) } as Partial<LabelElement>, "radius")} />
          </div>
        </Field>
      )}
    </>
  );
}

// ---- Position -----------------------------------------------------------------------

function PositionPanel({ el, update }: { el: LabelElement; update: Update }) {
  // Text grows to fit until the user sizes the box; then width and height are theirs.
  const autoText = el.type === "text" && !el.fixedSize;
  const setSize = (w: number, h: number, key: string) => {
    if (el.keepAspect && el.width > 0 && el.height > 0) {
      if (key === "w") h = (w / el.width) * el.height;
      else w = (h / el.height) * el.width;
    }
    update(resizePatch(el, w, h), key);
  };
  return (
    <>
      <SectionTitle>Position</SectionTitle>
      <div className="row2">
        <Field label="X"><NumberField value={cm(el.x)} unit="cm" step={0.1} onChange={(v) => update({ x: mm(v) }, "x")} /></Field>
        <Field label="Y"><NumberField value={cm(el.y)} unit="cm" step={0.1} onChange={(v) => update({ y: mm(v) }, "y")} /></Field>
      </div>
      <SectionTitle>Size</SectionTitle>
      <div className="row2">
        <Field label="Width">
          <NumberField value={cm(el.width)} unit="cm" step={0.1} min={0}
            onChange={(v) => el.type === "text"
              ? update({ width: mm(v), height: el.height, fixedSize: true, wrap: true } as Partial<LabelElement>, "w")
              : setSize(mm(v), el.height, "w")} />
        </Field>
        <Field label="Height">
          <NumberField value={cm(el.height)} unit="cm" step={0.1} min={0}
            onChange={(v) => el.type === "text"
              ? update({ height: mm(v), width: el.width, fixedSize: true, wrap: true } as Partial<LabelElement>, "h")
              : setSize(el.width, mm(v), "h")} />
        </Field>
      </div>
      {el.type !== "text" && <Checkbox checked={el.keepAspect} onChange={(keepAspect) => update({ keepAspect })}>Keep aspect ratio</Checkbox>}
      {el.type === "text" && (
        <Checkbox checked={!el.fixedSize} onChange={(auto) => update({ fixedSize: !auto, ...(auto ? { wrap: false } : {}) } as Partial<LabelElement>)}>
          Auto-size to fit text
        </Checkbox>
      )}
      {el.type === "text" && (
        <p className="field-hint">
          {autoText ? "The box grows with the text. Set a width or height (or drag a handle) to fix its size." : "Text wraps inside the box."}
        </p>
      )}
      <SectionTitle>Rotation</SectionTitle>
      <Slider value={el.rotation} min={0} max={360} unit="deg" onChange={(rotation) => update({ rotation: rotation % 360 }, "rot")} />
      <div className="chips">
        {[0, 90, 180, 270].map((r) => (
          <button key={r} className={`chip ${el.rotation === r ? "on" : ""}`} onClick={() => update({ rotation: r })}>{r}°</button>
        ))}
      </div>
    </>
  );
}

// ---- Label (nothing selected) -------------------------------------------------------------

function LabelPanel({ tpl, dispatch }: { tpl: LabelTemplate; dispatch: Dispatch<Action> }) {
  const set = (patch: Partial<LabelTemplate>, key?: string) => dispatch({ type: "template", patch, key });
  const [printers, setPrinters] = useState<string[]>([]);
  useEffect(() => { api.printers().then((p) => setPrinters(p.map((x) => x.name))).catch(() => setPrinters([])); }, []);
  return (
    <aside className="props">
      <div className="props-body">
        <SectionTitle>Label</SectionTitle>
        <Field label="Template title">
          <input className="input" value={tpl.name} onChange={(e) => set({ name: e.target.value }, "name")} />
        </Field>
        <div className="row2">
          <Field label="Width (cm)">
            <NumberField value={cm(tpl.widthMm)} step={0.1} min={0.5} onChange={(v) => set({ widthMm: mm(v) }, "w")} />
          </Field>
          <Field label="Height (cm)">
            <NumberField value={cm(tpl.heightMm)} step={0.1} min={0.5} onChange={(v) => set({ heightMm: mm(v) }, "h")} />
          </Field>
        </div>
        <Field label="Printer" hint="Used for printing and saved into the .nlbl. ZebraDesigner limits the label to this printer's print width.">
          <Select value={tpl.printer ?? ""}
            options={[{ value: "", label: "Automatic (Zebra matching the resolution)" }, ...printers.map((p) => ({ value: p, label: p }))]}
            onChange={(printer) => {
              // Pick up the resolution from names like "ZT421-203dpi".
              const dpi = Number(printer.match(/(203|300|600)\s?dpi/i)?.[1]);
              set({ printer: printer || undefined, ...(dpi ? { dpi } : {}) });
            }} />
        </Field>
        <Field label="Resolution">
          <Select value={tpl.dpi || 203} options={[{ value: 203, label: "203 dpi" }, { value: 300, label: "300 dpi" }, { value: 600, label: "600 dpi" }]}
            onChange={(dpi) => set({ dpi })} />
        </Field>
        <Checkbox checked={tpl.options.saveNlbl} onChange={(saveNlbl) => set({ options: { ...tpl.options, saveNlbl } })}>
          Save .nlbl template
        </Checkbox>
        <Checkbox checked={tpl.options.saveLogs} onChange={(saveLogs) => set({ options: { ...tpl.options, saveLogs } })}>
          Save log files
        </Checkbox>

        <HistorySettings tpl={tpl} onChange={(history) => set({ history })} />

        <SectionTitle>Objects</SectionTitle>
        {tpl.elements.length === 0 ? (
          <p className="field-hint">Pick a tool below and click (or drag) on the label to add objects.</p>
        ) : (
          <ul className="layers">
            {[...tpl.elements].reverse().map((e) => (
              <li key={e.id}>
                <button onClick={() => dispatch({ type: "select", ids: [e.id] })}>
                  <span className="layer-type">{e.type}</span>
                  {e.name}
                  {e.groupId && <span className="layer-group" title="Grouped">group</span>}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </aside>
  );
}

// ---- Shared actions & multi-selection -------------------------------------------------

function ObjectActions({ ids, dispatch, canGroup, canUngroup }: {
  ids: string[];
  dispatch: Dispatch<Action>;
  canGroup?: boolean;
  canUngroup?: boolean;
}) {
  return (
    <div className="props-actions">
      {canGroup && <button className="btn small outline" title="Ctrl+G" onClick={() => dispatch({ type: "group", ids })}>Group</button>}
      {canUngroup && <button className="btn small outline" title="Ctrl+Shift+G" onClick={() => dispatch({ type: "ungroup", ids })}>Ungroup</button>}
      <button className="btn small outline" onClick={() => dispatch({ type: "duplicate", ids })}>Duplicate</button>
      <button className="btn small outline" onClick={() => dispatch({ type: "reorder", ids, dir: "front" })}>To front</button>
      <button className="btn small outline" onClick={() => dispatch({ type: "reorder", ids, dir: "back" })}>To back</button>
      <button className="btn small danger" onClick={() => dispatch({ type: "delete", ids })}>Delete</button>
    </div>
  );
}


/** Several objects selected: bulk style edits (same type), alignment and distribution. */
function MultiPanel({ selection, tpl, dispatch }: { selection: LabelElement[]; tpl: LabelTemplate; dispatch: Dispatch<Action> }) {
  const ids = selection.map((e) => e.id);
  const first = selection[0];
  const sameType = selection.every((e) => e.type === first.type);
  // Style changes apply to every selected object; the first one shows the current values.
  const updateAll: Update = (patch, key) =>
    dispatch({ type: "updateMany", patches: ids.map((id) => ({ id, patch })), key: key ? `style:${key}` : undefined });

  // One group alone aligns to the label; otherwise units align to each other.
  const unitCount = unitsOf(selection).length;
  const alignBox = unitCount === 1 ? { left: 0, top: 0, right: tpl.widthMm, bottom: tpl.heightMm } : boundsOf(selection);
  const align = (how: Align) => dispatch({ type: "updateMany", patches: alignPatches(selection, how, alignBox) });
  const distribute = (axis: "x" | "y") => dispatch({ type: "updateMany", patches: distributePatches(selection, axis) });

  return (
    <aside className="props">
      <div className="props-body">
        <SectionTitle>{selection.length} objects selected{groupedNote(selection)}</SectionTitle>
        <p className="field-hint">Shift- or Ctrl-click to add or remove objects. Drag on empty space with the Move tool to select an area.</p>
        {sameType && first.type !== "image" ? (
          <StylePanel el={first} update={updateAll} />
        ) : (
          <p className="field-hint">Select objects of the same kind (e.g. only text) to edit their style together.</p>
        )}
        <SectionTitle>Align</SectionTitle>
        <div className="chips wrap">
          {([["left", "Left"], ["hcenter", "Centre"], ["right", "Right"], ["top", "Top"], ["vcenter", "Middle"], ["bottom", "Bottom"]] as [Align, string][]).map(([v, l]) => (
            <button key={v} className="chip" onClick={() => align(v)}>{l}</button>
          ))}
        </div>
        {unitCount > 2 && (
          <>
            <SectionTitle>Distribute</SectionTitle>
            <div className="chips">
              <button className="chip" onClick={() => distribute("x")}>Horizontally</button>
              <button className="chip" onClick={() => distribute("y")}>Vertically</button>
            </div>
          </>
        )}
        <p className="field-hint">Label: {(tpl.widthMm / 10).toFixed(1)} × {(tpl.heightMm / 10).toFixed(1)} cm</p>
        <ObjectActions ids={ids} dispatch={dispatch} canGroup canUngroup={selection.some((e) => e.groupId)} />
      </div>
    </aside>
  );
}

function groupedNote(selection: LabelElement[]): string {
  const groups = new Set(selection.map((e) => e.groupId).filter(Boolean));
  if (groups.size === 1 && selection.every((e) => e.groupId)) return " (group)";
  return groups.size ? ` (${groups.size} group${groups.size > 1 ? "s" : ""})` : "";
}
