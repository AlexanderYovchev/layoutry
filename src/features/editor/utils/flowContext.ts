import type { EditorElementNode } from "@/features/editor/types/document";
import type {
  LogicalCorner,
  LogicalSide,
  WritingModeValue,
} from "@/features/editor/types/logicalProperties";
import type { EdgeSide } from "@/features/editor/types/spacing";
import { findAncestorChain } from "@/features/editor/utils/findNodeById";

/**
 * BC-17.4 — the effective writing mode and direction of a node (BC-17.1.3
 * Report 1 §4.10.3), and the logical ↔ physical mapping they imply.
 *
 * Computed from the document model only, never stored and never used for
 * rendering (the browser maps logical properties itself). It drives the
 * Inspector's collision hints, the explicit Convert to logical/physical
 * commands and the multi-selection comparison.
 *
 * - Writing mode: the nearest self-or-ancestor authored
 *   typography.writingMode, default horizontal-tb.
 * - Direction: walking up from the node, the first authored CSS
 *   `direction` or HTML `dir` (on one element, CSS direction overrides
 *   that element's dir — dir is only a presentational hint). Default ltr.
 *   dir="auto" makes the direction depend on the text: "content-dependent".
 */

export type FlowDirection = "ltr" | "rtl" | "content-dependent";

export interface FlowContext {
  writingMode: WritingModeValue;
  direction: FlowDirection;
  /** The element the direction comes from (undefined: the default). */
  directionSourceId?: string;
  /** How the direction is set: the CSS `direction` property or the HTML `dir` attribute. */
  directionSource?: "css" | "dir";
}

function directionOf(
  node: EditorElementNode,
): { direction: FlowDirection; source: "css" | "dir" } | undefined {
  const css = node.typography?.direction;
  if (css) return { direction: css, source: "css" };
  if (node.dir === "auto")
    return { direction: "content-dependent", source: "dir" };
  if (node.dir) return { direction: node.dir, source: "dir" };
  return undefined;
}

/** The flow context of `node`, given its ancestors nearest-first (findAncestorChain's order). */
export function flowContextOf(
  node: EditorElementNode,
  ancestorsNearestFirst: readonly EditorElementNode[],
): FlowContext {
  const chain = [node, ...ancestorsNearestFirst];
  const writingMode =
    chain.find((entry) => entry.typography?.writingMode !== undefined)
      ?.typography?.writingMode ?? "horizontal-tb";
  for (const entry of chain) {
    const own = directionOf(entry);
    if (own)
      return {
        writingMode,
        direction: own.direction,
        directionSourceId: entry.id,
        directionSource: own.source,
      };
  }
  return { writingMode, direction: "ltr" };
}

/** The flow context of `node` inside `document`. */
export function resolveFlowContext(
  document: EditorElementNode,
  node: EditorElementNode,
): FlowContext {
  return flowContextOf(node, findAncestorChain(document, node.id));
}

const OPPOSITE: Record<EdgeSide, EdgeSide> = {
  top: "bottom",
  bottom: "top",
  left: "right",
  right: "left",
};

/** The physical side a logical side maps to, or undefined when it depends on the text direction. */
export function physicalSideOf(
  side: LogicalSide,
  context: FlowContext,
): EdgeSide | undefined {
  const horizontal = context.writingMode === "horizontal-tb";
  if (side === "blockStart" || side === "blockEnd") {
    const start: EdgeSide = horizontal
      ? "top"
      : context.writingMode === "vertical-rl"
        ? "right"
        : "left";
    return side === "blockStart" ? start : OPPOSITE[start];
  }
  if (context.direction === "content-dependent") return undefined;
  const ltrStart: EdgeSide = horizontal ? "left" : "top";
  const start = context.direction === "ltr" ? ltrStart : OPPOSITE[ltrStart];
  return side === "inlineStart" ? start : OPPOSITE[start];
}

export const LOGICAL_SIDE_LABELS: Record<LogicalSide, string> = {
  blockStart: "Block start",
  blockEnd: "Block end",
  inlineStart: "Inline start",
  inlineEnd: "Inline end",
};

export const PHYSICAL_SIDE_LABELS: Record<EdgeSide, string> = {
  top: "Top",
  right: "Right",
  bottom: "Bottom",
  left: "Left",
};

/** The logical side that maps to `side`, or undefined when it depends on the text direction. */
export function logicalSideOf(
  side: EdgeSide,
  context: FlowContext,
): LogicalSide | undefined {
  return (["blockStart", "blockEnd", "inlineStart", "inlineEnd"] as const).find(
    (logical) => physicalSideOf(logical, context) === side,
  );
}

export type PhysicalCorner =
  "topLeft" | "topRight" | "bottomRight" | "bottomLeft";

const CORNER_OF: Record<string, PhysicalCorner> = {
  "top|left": "topLeft",
  "top|right": "topRight",
  "bottom|left": "bottomLeft",
  "bottom|right": "bottomRight",
};

/** The physical corner a logical corner (block-side, inline-side) maps to, or undefined when content-dependent. */
export function physicalCornerOf(
  corner: LogicalCorner,
  context: FlowContext,
): PhysicalCorner | undefined {
  const block = physicalSideOf(
    corner.startsWith("start") ? "blockStart" : "blockEnd",
    context,
  );
  const inline = physicalSideOf(
    corner.endsWith("Start") ? "inlineStart" : "inlineEnd",
    context,
  );
  if (!block || !inline) return undefined;
  const vertical = block === "top" || block === "bottom" ? block : inline;
  const horizontal = block === "left" || block === "right" ? block : inline;
  return CORNER_OF[`${vertical}|${horizontal}`];
}

export const LOGICAL_CORNER_LABELS: Record<LogicalCorner, string> = {
  startStart: "Start start",
  startEnd: "Start end",
  endStart: "End start",
  endEnd: "End end",
};

export const PHYSICAL_CORNER_LABELS: Record<PhysicalCorner, string> = {
  topLeft: "Top left",
  topRight: "Top right",
  bottomRight: "Bottom right",
  bottomLeft: "Bottom left",
};

/** Whether inline size maps to width (horizontal writing) or to height (vertical writing). Never content-dependent. */
export function inlineAxisIsHorizontal(context: FlowContext): boolean {
  return context.writingMode === "horizontal-tb";
}

/** A short readable description of the context, for the Inspector. */
export function describeFlowContext(context: FlowContext): string {
  const direction =
    context.direction === "content-dependent"
      ? "direction from the text (dir=auto)"
      : context.direction === "rtl"
        ? "right-to-left"
        : "left-to-right";
  const mode =
    context.writingMode === "horizontal-tb"
      ? "horizontal"
      : context.writingMode;
  return `${mode}, ${direction}`;
}

/**
 * The physical side each authored edge value EFFECTIVELY applies to, for
 * one box (margin or padding) of one rule: inside a rule the logical twin
 * is printed after the physical one and wins (Report 1 §4.10.4). A side
 * neither form authors is undefined (the caller supplies its default or
 * measured value). "content-dependent" when a logical inline value exists
 * and the direction comes from the text (dir=auto): the side it lands on
 * can't be known from the model, so no effective value is claimed.
 */
export function effectivePhysicalEdges(
  physical: Partial<Record<EdgeSide, number>> | undefined,
  logical: Partial<Record<LogicalSide, number>> | undefined,
  context: FlowContext,
): Partial<Record<EdgeSide, number>> | "content-dependent" {
  const result: Partial<Record<EdgeSide, number>> = { ...physical };
  for (const side of [
    "blockStart",
    "blockEnd",
    "inlineStart",
    "inlineEnd",
  ] as const) {
    const value = logical?.[side];
    if (value === undefined) continue;
    const target = physicalSideOf(side, context);
    if (!target) return "content-dependent";
    result[target] = value;
  }
  return result;
}

/** Which authored physical sides a logical twin overrides inside the same rule (for the collision hints). */
export function overriddenPhysicalSides(
  physical: Partial<Record<EdgeSide, unknown>> | undefined,
  logical: Partial<Record<LogicalSide, unknown>> | undefined,
  context: FlowContext,
): { side: EdgeSide; by: LogicalSide }[] {
  const hits: { side: EdgeSide; by: LogicalSide }[] = [];
  for (const side of [
    "blockStart",
    "blockEnd",
    "inlineStart",
    "inlineEnd",
  ] as const) {
    if (logical?.[side] === undefined) continue;
    const target = physicalSideOf(side, context);
    if (target && physical?.[target] !== undefined)
      hits.push({ side: target, by: side });
  }
  return hits;
}
