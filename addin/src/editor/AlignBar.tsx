import { useState, type Dispatch } from "react";
import type { LabelElement, LabelTemplate } from "../model";
import { alignPatches, boundsOf, distributePatches, unitsOf, type Align } from "./align";
import type { Action } from "./state";

const I = ({ children }: { children: React.ReactNode }) => (
  <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" aria-hidden>
    {children}
  </svg>
);

// Each icon: the reference line plus two bars of different lengths.
const ICONS: Record<Align | "dx" | "dy", JSX.Element> = {
  left: <I><path d="M3 2v14" /><rect x="5" y="4" width="9" height="3" rx="0.5" /><rect x="5" y="11" width="6" height="3" rx="0.5" /></I>,
  hcenter: <I><path d="M9 2v14" /><rect x="4" y="4" width="10" height="3" rx="0.5" /><rect x="6" y="11" width="6" height="3" rx="0.5" /></I>,
  right: <I><path d="M15 2v14" /><rect x="4" y="4" width="9" height="3" rx="0.5" /><rect x="7" y="11" width="6" height="3" rx="0.5" /></I>,
  top: <I><path d="M2 3h14" /><rect x="4" y="5" width="3" height="9" rx="0.5" /><rect x="11" y="5" width="3" height="6" rx="0.5" /></I>,
  vcenter: <I><path d="M2 9h14" /><rect x="4" y="4" width="3" height="10" rx="0.5" /><rect x="11" y="6" width="3" height="6" rx="0.5" /></I>,
  bottom: <I><path d="M2 15h14" /><rect x="4" y="4" width="3" height="9" rx="0.5" /><rect x="11" y="7" width="3" height="6" rx="0.5" /></I>,
  dx: <I><path d="M2 2v14M16 2v14" /><rect x="7" y="5" width="4" height="8" rx="0.5" /></I>,
  dy: <I><path d="M2 2h14M2 16h14" /><rect x="5" y="7" width="8" height="4" rx="0.5" /></I>,
};

const ALIGNS: { how: Align; title: string }[] = [
  { how: "left", title: "Align left" },
  { how: "hcenter", title: "Align centre" },
  { how: "right", title: "Align right" },
  { how: "top", title: "Align top" },
  { how: "vcenter", title: "Align middle" },
  { how: "bottom", title: "Align bottom" },
];

/**
 * Floating alignment bar shown with the Move tool. One object aligns to the
 * label; several align to their own bounds, or to the label when toggled.
 */
export function AlignBar({ selection, tpl, dispatch }: {
  selection: LabelElement[];
  tpl: LabelTemplate;
  dispatch: Dispatch<Action>;
}) {
  const [toLabel, setToLabel] = useState(false);
  if (selection.length === 0) return null;
  // A lone group counts as one object: it aligns to the label as a block.
  const unitCount = unitsOf(selection).length;
  const single = unitCount === 1;
  const useLabel = single || toLabel;
  const label = { left: 0, top: 0, right: tpl.widthMm, bottom: tpl.heightMm };

  const align = (how: Align) =>
    dispatch({ type: "updateMany", patches: alignPatches(selection, how, useLabel ? label : boundsOf(selection)) });

  return (
    <div className="align-bar" role="toolbar" aria-label="Align objects" onMouseDown={(e) => e.stopPropagation()}>
      {ALIGNS.map(({ how, title }, i) => (
        <span key={how} style={{ display: "contents" }}>
          {i === 3 && <span className="align-sep" />}
          <button className="icon-btn" title={`${title}${useLabel ? " (to label)" : ""}`} aria-label={title} onClick={() => align(how)}>
            {ICONS[how]}
          </button>
        </span>
      ))}
      {unitCount > 2 && (
        <>
          <span className="align-sep" />
          <button className="icon-btn" title="Distribute horizontally" aria-label="Distribute horizontally"
            onClick={() => dispatch({ type: "updateMany", patches: distributePatches(selection, "x") })}>{ICONS.dx}</button>
          <button className="icon-btn" title="Distribute vertically" aria-label="Distribute vertically"
            onClick={() => dispatch({ type: "updateMany", patches: distributePatches(selection, "y") })}>{ICONS.dy}</button>
        </>
      )}
      {(selection.length > 1 || selection.some((e) => e.groupId)) && (
        <>
          <span className="align-sep" />
          {selection.length > 1 && (
            <button className="text-btn small" title="Group (Ctrl+G)"
              onClick={() => dispatch({ type: "group", ids: selection.map((e) => e.id) })}>Group</button>
          )}
          {selection.some((e) => e.groupId) && (
            <button className="text-btn small" title="Ungroup (Ctrl+Shift+G)"
              onClick={() => dispatch({ type: "ungroup", ids: selection.map((e) => e.id) })}>Ungroup</button>
          )}
        </>
      )}
      <span className="align-sep" />
      {single ? (
        <span className="align-note">to label</span>
      ) : (
        <label className="align-toggle" title="Align to the label instead of the selection">
          <input type="checkbox" checked={toLabel} onChange={(e) => setToLabel(e.target.checked)} />
          to label
        </label>
      )}
    </div>
  );
}
