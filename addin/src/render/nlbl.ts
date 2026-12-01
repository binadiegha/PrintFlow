import { elementValue, type LinkedValues } from "../data/values";
import type { LabelElement, LabelTemplate, TextElement } from "../model";
import { measureText, wrappedLines } from "./draw";
import { nlblGraphic, type NlblGraphic } from "./printJob";

export interface NlblText {
  id: string;
  value: string;
  width: number; // mm
  height: number; // mm
}

/**
 * Text that ZebraDesigner can hold as an editable text object. Other text
 * (rotated, italic, underlined, centred…) is exported as a picture so it keeps
 * its look.
 */
function editableText(el: LabelElement): el is TextElement {
  return el.type === "text" && el.rotation === 0 && !el.italic && !el.underline && !el.strikethrough &&
    el.charSpacing === 0 && el.align === "left";
}

/**
 * Builds an .nlbl export. Without `linked` it uses the values shown in the editor
 * (the active Excel row, or {placeholders} outside Excel); with `linked` it uses
 * record `index` of a print job. Text boxes are sized
 * to the actual value so ZebraDesigner lays them out like the editor.
 */
export function buildNlblRequest(tpl: LabelTemplate, index = 0, linked?: LinkedValues) {
  const texts: NlblText[] = [];
  const graphics: NlblGraphic[] = [];
  for (const el of tpl.elements) {
    let value = elementValue(el, index, linked);
    if (editableText(el)) {
      // ZebraDesigner text sizes itself, so bake wrapping in as line breaks.
      if (el.wrap) value = wrappedLines(el, value).join("\n");
      const size = measureText(el, value);
      // A little slack so differences in font hinting never force an extra line.
      const width = el.wrap ? el.width : Math.min(size.width * 1.04 + 1, Math.max(1, tpl.widthMm - el.x));
      texts.push({ id: el.id, value, width: round(width), height: round(size.height) });
    } else if (el.type !== "image" || el.src) {
      graphics.push(nlblGraphic(el, value));
    }
  }
  return { texts, graphics };
}

const round = (v: number) => Math.round(v * 100) / 100;
