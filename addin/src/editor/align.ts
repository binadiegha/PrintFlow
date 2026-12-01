import type { LabelElement } from "../model";

export type Align = "left" | "hcenter" | "right" | "top" | "vcenter" | "bottom";
export type Patch = { id: string; patch: Partial<LabelElement> };

interface Box { left: number; top: number; right: number; bottom: number }

const r2 = (v: number) => Math.round(v * 100) / 100;

export function boundsOf(els: LabelElement[]): Box {
  return {
    left: Math.min(...els.map((e) => e.x)),
    top: Math.min(...els.map((e) => e.y)),
    right: Math.max(...els.map((e) => e.x + e.width)),
    bottom: Math.max(...els.map((e) => e.y + e.height)),
  };
}

/**
 * The things that move independently: each group is one unit (moved as a block,
 * members keep their relative positions) and each ungrouped object is its own unit.
 */
export function unitsOf(els: LabelElement[]): LabelElement[][] {
  const byGroup = new Map<string, LabelElement[]>();
  const units: LabelElement[][] = [];
  for (const e of els) {
    if (!e.groupId) { units.push([e]); continue; }
    const g = byGroup.get(e.groupId);
    if (g) g.push(e);
    else { const members = [e]; byGroup.set(e.groupId, members); units.push(members); }
  }
  return units;
}

/** Shifts every member of a unit by the same offset (mm). */
function shiftUnit(unit: LabelElement[], dx: number, dy: number): Patch[] {
  return unit.map((e) => ({
    id: e.id,
    patch: { ...(dx ? { x: r2(e.x + dx) } : {}), ...(dy ? { y: r2(e.y + dy) } : {}) },
  }));
}

/**
 * Aligns units to a box: the selection's bounds, or the whole label (used for a
 * single object or group, or when "to label" is chosen). Groups move as a block.
 */
export function alignPatches(els: LabelElement[], how: Align, box: Box): Patch[] {
  return unitsOf(els).flatMap((unit) => {
    const u = boundsOf(unit);
    const w = u.right - u.left;
    const h = u.bottom - u.top;
    switch (how) {
      case "left": return shiftUnit(unit, box.left - u.left, 0);
      case "right": return shiftUnit(unit, box.right - w - u.left, 0);
      case "hcenter": return shiftUnit(unit, (box.left + box.right) / 2 - w / 2 - u.left, 0);
      case "top": return shiftUnit(unit, 0, box.top - u.top);
      case "bottom": return shiftUnit(unit, 0, box.bottom - h - u.top);
      case "vcenter": return shiftUnit(unit, 0, (box.top + box.bottom) / 2 - h / 2 - u.top);
    }
  });
}

/** Spreads 3+ units so the gaps between them are equal (groups count as one). */
export function distributePatches(els: LabelElement[], axis: "x" | "y"): Patch[] {
  const units = unitsOf(els).map((unit) => ({ unit, b: boundsOf(unit) }));
  if (units.length < 3) return [];
  const lo = (b: Box) => (axis === "x" ? b.left : b.top);
  const size = (b: Box) => (axis === "x" ? b.right - b.left : b.bottom - b.top);
  units.sort((a, b) => lo(a.b) - lo(b.b));
  const start = lo(units[0].b);
  const last = units[units.length - 1].b;
  const end = lo(last) + size(last);
  const gap = (end - start - units.reduce((s, u) => s + size(u.b), 0)) / (units.length - 1);
  let pos = start;
  return units.flatMap(({ unit, b }) => {
    const d = pos - lo(b);
    pos += size(b) + gap;
    return axis === "x" ? shiftUnit(unit, d, 0) : shiftUnit(unit, 0, d);
  });
}

// ---- smart guides ---------------------------------------------------------------------

export interface Rect { x: number; y: number; width: number; height: number }
export interface Guides { v: number[]; h: number[] }

/**
 * Finds the snap offset that lines up the moving box's left/centre/right (and
 * top/middle/bottom) with any target line within `threshold` pixels.
 */
export function snap(moving: Rect, targets: Rect[], threshold: number): { dx: number; dy: number; guides: Guides } {
  const xsOf = (r: Rect) => [r.x, r.x + r.width / 2, r.x + r.width];
  const ysOf = (r: Rect) => [r.y, r.y + r.height / 2, r.y + r.height];
  const best = (mine: number[], theirs: number[]) => {
    let hit: { delta: number; line: number } | null = null;
    for (const m of mine) {
      for (const t of theirs) {
        const d = t - m;
        if (Math.abs(d) <= threshold && (!hit || Math.abs(d) < Math.abs(hit.delta))) hit = { delta: d, line: t };
      }
    }
    return hit;
  };
  const tx = targets.flatMap(xsOf);
  const ty = targets.flatMap(ysOf);
  const sx = best(xsOf(moving), tx);
  const sy = best(ysOf(moving), ty);
  const dx = sx?.delta ?? 0;
  const dy = sy?.delta ?? 0;
  // Show every line the snapped box now touches, not just the one that won.
  const near = (a: number, b: number) => Math.abs(a - b) < 0.5;
  const movedX = xsOf({ ...moving, x: moving.x + dx });
  const movedY = ysOf({ ...moving, y: moving.y + dy });
  return {
    dx,
    dy,
    guides: {
      v: sx ? [...new Set(tx.filter((t) => movedX.some((m) => near(m, t))))] : [],
      h: sy ? [...new Set(ty.filter((t) => movedY.some((m) => near(m, t))))] : [],
    },
  };
}
