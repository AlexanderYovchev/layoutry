import { flowGeometryOf } from "@/features/editor/utils/flowGeometry";
import type { EditorElementNode } from "@/features/editor/types/document";
import type { FlowAxisWrite, FlowResizeWrite, FlowSizeField } from "@/features/editor/types/flowResize";
import type { ResizeDirection, ResizeResult } from "@/features/editor/types/resize";
import {
  isSizeLength,
  MAX_SIZE_KEYWORDS,
  SIZE_KEYWORD_LABELS,
  WIDTH_KEYWORDS,
  type AnySizeValue,
  type SizeLength,
  type SizeUnit,
} from "@/features/editor/types/sizing";

/**
 * BC-17.7.D — Canvas resize ownership (OD-4 Option A), the pure half.
 *
 * For each PHYSICAL axis a handle moves, the write goes to the field that
 * wins on that axis inside the element: the authored logical inline/block
 * size that maps to it in the effective writing mode (when logical sizing
 * applies), else the authored width/height, else width/height. The
 * overridden twin is never written, and an axis the handle doesn't move is
 * left exactly as it was.
 *
 * The new size keeps the authored UNIT: the DOM probe at pointer-down
 * (probeFlowResize) measured how the rendered border box responds to that
 * unit (rendered = k × value + c, which carries the percentage reference,
 * em/rem/viewport sizes, box-sizing, padding and borders), verified across
 * the gesture range. BC-17.7.D.1 (D-QA-03, OD-4 Option A; supersedes the
 * Stage D px fallback): when the unit gets no definite or no linear
 * response (a percentage of an auto height, a zero reference, a content-
 * sized grid track) the gesture is REFUSED at pointer-down with guidance
 * (axisRefusal) — nothing is written, no history entry, no partial corner.
 * A keyword or an unset (Auto) axis becomes an explicit px size, with a
 * note. An element with no authored size, or the px pair, keeps the legacy
 * px-pair write (byte-identical documents).
 */

export interface AxisPlan {
  /** The field this axis writes. */
  field: FlowSizeField;
  /** Its authored value at pointer-down (undefined = unset). */
  authored: AnySizeValue | undefined;
}

export interface FlowResizePlan {
  /** "pair": the legacy px pair (no authored size, or the px pair, and no logical size on either axis). */
  mode: "pair" | "axes";
  width: AxisPlan;
  height: AxisPlan;
}

/** Why a relative unit has no verified scale (probeFlowResize): no definite response, not linear over the reachable range, or the flex layout decides the size. */
export type FlowResizeUnitIssue = "no-response" | "nonlinear" | "layout-controlled";

/** Rendered border box = k × value + c, for the axis's authored unit (measured); null = no definite response. */
export interface UnitScale {
  k: number;
  c: number;
}

function logicalFieldFor(axis: "width" | "height", inlineAxisHorizontal: boolean): "inlineSize" | "blockSize" {
  return (axis === "width") === inlineAxisHorizontal ? "inlineSize" : "blockSize";
}

/** A logical size value as a typed size (legacy CssLength in a size unit reads as a length). */
function asSizeValue(value: unknown): AnySizeValue | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  if ("keyword" in value) {
    const keyword = [...WIDTH_KEYWORDS, ...MAX_SIZE_KEYWORDS].find((entry) => entry === value.keyword);
    return keyword === undefined ? undefined : { keyword };
  }
  return isSizeLength(value) ? value : undefined;
}

export function planFlowResize(
  node: EditorElementNode,
  options: { logicalSizeApplies: boolean; inlineAxisHorizontal: boolean },
): FlowResizePlan {
  const axisPlan = (axis: "width" | "height"): AxisPlan => {
    const logicalField = logicalFieldFor(axis, options.inlineAxisHorizontal);
    const logical = options.logicalSizeApplies ? node.logicalSize?.[logicalField] : undefined;
    if (logical !== undefined) return { field: logicalField, authored: asSizeValue(logical) };
    return { field: axis, authored: node.size?.[axis] };
  };
  const width = axisPlan("width");
  const height = axisPlan("height");
  const logicalOwned = width.field !== "width" || height.field !== "height";
  const legacy = node.size === undefined || flowGeometryOf(node) !== undefined;
  return { mode: !logicalOwned && legacy ? "pair" : "axes", width, height };
}

/** The unit an axis is written in: the authored length's unit, else px. */
export function writeUnitOf(plan: AxisPlan): SizeUnit {
  return plan.authored !== undefined && isSizeLength(plan.authored) ? plan.authored.unit : "px";
}

/** A rendered px size → the authored value in `unit`, or undefined when the scale is unknown. Rounded to 2 decimals. */
export function pxToUnit(px: number, scale: UnitScale | null): number | undefined {
  if (scale === null || !(Math.abs(scale.k) > 1e-6)) return undefined;
  const value = (px - scale.c) / scale.k;
  if (!Number.isFinite(value)) return undefined;
  return Math.max(0, Math.round(value * 100) / 100);
}

/** Why an axis can't keep its authored form — an intrinsic keyword or Auto becomes explicit px (approved, OD-4) — shown once the gesture is committed, or undefined. */
export function axisNote(plan: AxisPlan): string | undefined {
  const label = FIELD_LABELS[plan.field];
  if (plan.authored === undefined) return `${label} was Auto; resizing set it to an explicit px size.`;
  if (!isSizeLength(plan.authored)) return `${label} was ${SIZE_KEYWORD_LABELS[plan.authored.keyword]}; resizing set it to an explicit px size.`;
  return undefined;
}

/**
 * BC-17.7.D.1 (D-QA-03): why the gesture is refused — the axis keeps a relative unit whose reference here
 * isn't definite, is zero, or doesn't respond linearly (the probe's verification) — with what to do instead;
 * undefined when the axis can be resized in its own unit.
 */
export function axisRefusal(axis: "width" | "height", plan: AxisPlan, unitScale: UnitScale | null, issue?: FlowResizeUnitIssue): string | undefined {
  const unit = writeUnitOf(plan);
  if (unit === "px" || unitScale !== null) return undefined;
  const label = FIELD_LABELS[plan.field];
  const value = plan.authored !== undefined && isSizeLength(plan.authored) ? `${plan.authored.value}${unit}` : unit;
  if (issue === "layout-controlled")
    return `Can't resize: ${label} is ${value}, but the flex layout decides this element's ${axis} here (flex grow or shrink), so dragging can't set it in ${unit}. Change its Flex item grow/shrink or change ${label} to another unit in the Inspector, then resize.`;
  const why =
    issue === "nonlinear"
      ? "its size here doesn't follow the value predictably (for example a percentage inside a content-sized grid track)"
      : `its reference size here isn't definite or is zero (for example a percentage of an auto ${axis})`;
  return `Can't resize: ${label} is ${value}, but ${why}, so the Canvas can't keep it in ${unit}. Give the parent a definite ${axis}, or change ${label} to another unit in the Inspector, then resize.`;
}

/**
 * BC-17.7.D.1.1 (D1-QA-03): why a released gesture was not applied — the value it would commit doesn't
 * render the dragged (already constrained) size: a relative unit outside the range verified at pointer-down
 * or between its verified points, and — BC-17.7.D.1.2 (D11-OI-1 Option B) — a px size another layout setting
 * overrides (flex grow/shrink, a content-based minimum that depends on the other axis, the parent's layout).
 * The whole gesture is undone (no partial corner); nothing is converted, and grow / shrink / basis are never
 * changed for the user.
 */
export function commitRefusal(fields: readonly { field: FlowSizeField; unit: SizeUnit }[]): string {
  const names = fields.map(({ field, unit }) => `${FIELD_LABELS[field]} (${unit})`).join(" and ");
  const plural = fields.length > 1;
  const anyPx = fields.some(({ unit }) => unit === "px");
  const anyRelative = fields.some(({ unit }) => unit !== "px");
  const why = anyPx
    ? `, because other layout settings decide ${plural ? "them" : "it"} (for example the flex item's grow or shrink, a minimum size that depends on the content, or the parent's layout)`
    : `, so the Canvas can't keep ${plural ? "them in their units" : "it in its unit"}`;
  const advice = [
    ...(anyRelative ? ["Try a smaller change, give the parent a definite size, or change the unit in the Inspector."] : []),
    ...(anyPx ? ["Check the Flex item grow and shrink, the minimum sizes or the parent's layout in the Inspector (resizing never changes them), then resize."] : []),
  ].join(" ");
  return `Resize wasn't applied: at the size you dragged to, ${names} ${plural ? "don't" : "doesn't"} render that size here${why}. Nothing was changed. ${advice}`;
}

const FIELD_LABELS: Record<FlowSizeField, string> = {
  width: "Width",
  height: "Height",
  inlineSize: "Inline size",
  blockSize: "Block size",
};

export interface AxisScales {
  /** The scale of the axis's own unit (null: no definite response). */
  unit: UnitScale | null;
  /** The px scale (k ≈ 1; c = the padding and border a content-box size adds). */
  px: UnitScale | null;
}

/**
 * One axis's write for a rendered px size, in the authored unit. A relative unit without a verified scale
 * never reaches here (the session refuses it at pointer-down); should it, the authored value is kept as is
 * — never converted to px (D-QA-03).
 */
function axisWrite(plan: AxisPlan, renderedPx: number, scales: AxisScales): FlowAxisWrite {
  const unit = writeUnitOf(plan);
  if (unit !== "px") {
    const inUnit = pxToUnit(renderedPx, scales.unit);
    if (inUnit !== undefined) return { field: plan.field, value: { value: inUnit, unit } };
    if (plan.authored !== undefined && isSizeLength(plan.authored)) return { field: plan.field, value: plan.authored };
  }
  const inPx = pxToUnit(renderedPx, scales.px) ?? Math.round(renderedPx * 100) / 100;
  return { field: plan.field, value: { value: inPx, unit: "px" } satisfies SizeLength };
}

/** The per-axis write for one frame: only the axes the handle moves. */
export function flowResizeWrite(
  plan: FlowResizePlan,
  direction: ResizeDirection,
  result: ResizeResult,
  scales: { width: AxisScales; height: AxisScales },
): FlowResizeWrite {
  const write: FlowResizeWrite = { offset: { x: result.offsetX, y: result.offsetY } };
  if (direction.includes("e") || direction.includes("w")) write.width = axisWrite(plan.width, result.preferredWidth, scales.width);
  if (direction.includes("n") || direction.includes("s")) write.height = axisWrite(plan.height, result.preferredHeight, scales.height);
  return write;
}

/** The legacy px pair for a rendered size (box-sizing: content-box subtracts the measured padding and border). */
export function pairFromRendered(result: ResizeResult, scales: { width: AxisScales; height: AxisScales }): ResizeResult {
  const width = pxToUnit(result.preferredWidth, scales.width.px);
  const height = pxToUnit(result.preferredHeight, scales.height.px);
  // A border-box element measures c = 0: the rendered size is written unchanged (exactly as before).
  return {
    ...result,
    preferredWidth: scales.width.px && Math.abs(scales.width.px.c) > 0.01 && width !== undefined ? width : result.preferredWidth,
    preferredHeight: scales.height.px && Math.abs(scales.height.px.c) > 0.01 && height !== undefined ? height : result.preferredHeight,
  };
}
