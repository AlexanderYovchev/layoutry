import { constraintPx } from "@/features/editor/types/sizeConstraints";
import { legacyLength } from "@/features/editor/types/legacyLength";
import {
  evaluateContextCapability,
  type ContextCapability,
} from "@/features/editor/rules/stylingContextPredicates";
import type {
  BorderSettings,
  BorderSideSettings,
} from "@/features/editor/types/border";
import type { BorderRadiusSettings } from "@/features/editor/types/borderRadius";
import type { EditorElementNode } from "@/features/editor/types/document";
import {
  LOGICAL_CORNERS,
  LOGICAL_SIDES,
  type LogicalEdgeValues,
  type LogicalSizeSettings,
} from "@/features/editor/types/logicalProperties";
import type { SizeConstraints } from "@/features/editor/types/sizeConstraints";
import { EDGE_SIDES, type EdgeValues } from "@/features/editor/types/spacing";
import type { CssLengthValue } from "@/features/editor/types/typography";
import {
  findAncestorChain,
  findNodeById,
} from "@/features/editor/utils/findNodeById";
import {
  flowContextOf,
  inlineAxisIsHorizontal,
  LOGICAL_CORNER_LABELS,
  LOGICAL_SIDE_LABELS,
  PHYSICAL_CORNER_LABELS,
  PHYSICAL_SIDE_LABELS,
  physicalCornerOf,
  physicalSideOf,
  type FlowContext,
} from "@/features/editor/utils/flowContext";
import { isStructurallyEqual } from "@/features/editor/utils/isStructurallyEqual";

/**
 * BC-17.4 — the explicit "Convert to logical" / "Convert to physical"
 * commands (P-2; BC-17.1.3 Report 1 §4.10.5). Never run implicitly: the
 * Inspector's Logical sides disclosure only changes what is shown.
 *
 * Contract:
 * - The mapping is the node's current flow context (writing mode and
 *   direction, flowContext.ts). A content-dependent direction (dir=auto)
 *   refuses the command: the mapping isn't knowable.
 * - Values are moved, never recomputed: the same number and unit lands on
 *   the side that renders identically, so nothing changes visually.
 * - A destination side that already holds a DIFFERENT value refuses the
 *   whole command (nothing is overwritten silently); an identical value is
 *   simply merged.
 * - Only the section's own fields are touched; everything else on the
 *   element is kept. Each conversion is validated in full before anything
 *   is written, and the store applies it as one history entry.
 * - Width and height (ElementDimensions) are not converted: they are the
 *   record Canvas resizing writes, and resize intent for logical sizes is
 *   BC-17.7's. Min/max sizes are converted.
 * - Free layout is physical (BC-13): fields the context predicates don't
 *   offer there (a Free child's logical size and margin, a Free
 *   container's logical padding and border) refuse the command.
 */

export type LogicalSection = "spacing" | "size" | "borders";
export type ConversionDirection = "toLogical" | "toPhysical";

export type ConversionResult =
  | { status: "converted"; node: EditorElementNode }
  | { status: "nothing"; message: string }
  | { status: "blocked"; message: string };

const blocked = (message: string): ConversionResult => ({
  status: "blocked",
  message,
});

function sameValue(a: unknown, b: unknown): boolean {
  return isStructurallyEqual(a, b);
}

function withoutEmpty<T extends object>(value: T): T | undefined {
  return Object.values(value).some((entry) => entry !== undefined)
    ? value
    : undefined;
}

/** Moves one edge box (margin or padding) between its physical and logical form. */
function convertEdges(
  physical: EdgeValues | undefined,
  logical: LogicalEdgeValues | undefined,
  context: FlowContext,
  direction: ConversionDirection,
  boxLabel: string,
):
  | {
      physical: EdgeValues | undefined;
      logical: LogicalEdgeValues | undefined;
      moved: number;
    }
  | string {
  const nextPhysical: EdgeValues = { ...physical };
  const nextLogical: LogicalEdgeValues = { ...logical };
  let moved = 0;
  for (const side of LOGICAL_SIDES) {
    const target = physicalSideOf(side, context);
    if (!target)
      return "The text direction decides which sides these are (dir=auto), so they can't be converted.";
    const fromValue =
      direction === "toLogical" ? physical?.[target] : logical?.[side];
    if (fromValue === undefined) continue;
    const existing =
      direction === "toLogical" ? logical?.[side] : physical?.[target];
    if (existing !== undefined && existing !== fromValue)
      return `${boxLabel} ${direction === "toLogical" ? LOGICAL_SIDE_LABELS[side] : PHYSICAL_SIDE_LABELS[target]} already has a different value (${existing}px), so nothing was converted.`;
    if (direction === "toLogical") {
      nextLogical[side] = fromValue;
      delete nextPhysical[target];
    } else {
      nextPhysical[target] = fromValue;
      delete nextLogical[side];
    }
    moved += 1;
  }
  return {
    physical: withoutEmpty(nextPhysical),
    logical: withoutEmpty(nextLogical),
    moved,
  };
}

function convertSpacing(
  node: EditorElementNode,
  context: FlowContext,
  direction: ConversionDirection,
  parent: EditorElementNode | undefined,
): ConversionResult {
  const spacing = node.spacing;
  const next = { ...spacing };
  let moved = 0;
  for (const box of ["margin", "padding"] as const) {
    const logicalKey = box === "margin" ? "marginLogical" : "paddingLogical";
    const label = box === "margin" ? "Margin" : "Padding";
    const physical = spacing?.[box];
    const logical = spacing?.[logicalKey];
    const hasSource =
      direction === "toLogical"
        ? physical !== undefined
        : logical !== undefined;
    if (!hasSource) continue;
    if (direction === "toLogical") {
      const capability: ContextCapability =
        box === "margin" ? "logicalMargin" : "logicalPadding";
      const applicability = evaluateContextCapability(capability, node, parent);
      if (applicability.status !== "applicable")
        return blocked(applicability.reason);
    }
    const result = convertEdges(physical, logical, context, direction, label);
    if (typeof result === "string") return blocked(result);
    moved += result.moved;
    if (result.physical) next[box] = result.physical;
    else delete next[box];
    if (result.logical) next[logicalKey] = result.logical;
    else delete next[logicalKey];
  }
  if (moved === 0)
    return {
      status: "nothing",
      message:
        direction === "toLogical"
          ? "There are no physical margins or padding to convert."
          : "There are no logical margins or padding to convert.",
    };
  return { status: "converted", node: { ...node, spacing: next } };
}

/** min/max width/height ↔ min/max inline/block size, by the writing mode (never content-dependent). */
const SIZE_PAIRS = [
  ["minWidth", "minInlineSize", "minBlockSize"],
  ["maxWidth", "maxInlineSize", "maxBlockSize"],
  ["minHeight", "minBlockSize", "minInlineSize"],
  ["maxHeight", "maxBlockSize", "maxInlineSize"],
] as const;

function convertSize(
  node: EditorElementNode,
  context: FlowContext,
  direction: ConversionDirection,
  parent: EditorElementNode | undefined,
): ConversionResult {
  const applicability = evaluateContextCapability("logicalSize", node, parent);
  if (applicability.status !== "applicable")
    return blocked(applicability.reason);
  const horizontal = inlineAxisIsHorizontal(context);
  const constraints: SizeConstraints = { ...node.sizeConstraints };
  const logical: LogicalSizeSettings = { ...node.logicalSize };
  let moved = 0;
  for (const [physicalField, inHorizontal, inVertical] of SIZE_PAIRS) {
    const logicalField = horizontal ? inHorizontal : inVertical;
    const physicalRaw = node.sizeConstraints?.[physicalField];
    const logicalRaw = node.logicalSize?.[logicalField];
    // BC-17.7.A: the conversion handles px constraints and legacy-unit lengths; a
    // keyword or new-unit value (format 4.3) is refused here, never mangled.
    const physicalValue = constraintPx(physicalRaw);
    const logicalValue = legacyLength(logicalRaw);
    if (
      (physicalRaw !== undefined && physicalValue === undefined) ||
      (logicalRaw !== undefined && logicalValue === undefined)
    )
      return blocked(
        `The ${physicalField} or ${logicalField} uses a sizing value this version can't convert yet, so nothing was converted.`,
      );
    if (direction === "toLogical") {
      if (physicalValue === undefined) continue;
      const value: CssLengthValue = { value: physicalValue, unit: "px" };
      if (logicalValue !== undefined && !sameValue(logicalValue, value))
        return blocked(
          `The logical ${logicalField} already has a different value, so nothing was converted.`,
        );
      logical[logicalField] = value;
      delete constraints[physicalField];
    } else {
      if (logicalValue === undefined) continue;
      if (logicalValue.unit !== "px")
        return blocked(
          `The physical min/max sizes hold px only; this ${logicalField} uses ${logicalValue.unit}, so nothing was converted.`,
        );
      if (physicalValue !== undefined && physicalValue !== logicalValue.value)
        return blocked(
          `The physical ${physicalField} already has a different value, so nothing was converted.`,
        );
      constraints[physicalField] = logicalValue.value;
      delete logical[logicalField];
    }
    moved += 1;
  }
  if (moved === 0)
    return {
      status: "nothing",
      message:
        direction === "toLogical"
          ? "There are no physical min/max sizes to convert. Width and height stay physical: Canvas resizing writes them."
          : "There are no logical min/max sizes to convert. Inline and block size stay as they are.",
    };
  const next = { ...node };
  const nextConstraints = withoutEmpty(constraints);
  const nextLogical = withoutEmpty(logical);
  if (nextConstraints) next.sizeConstraints = nextConstraints;
  else delete next.sizeConstraints;
  if (nextLogical) next.logicalSize = nextLogical;
  else delete next.logicalSize;
  return { status: "converted", node: next };
}

function convertBorders(
  node: EditorElementNode,
  context: FlowContext,
  direction: ConversionDirection,
  parent: EditorElementNode | undefined,
): ConversionResult {
  const border: BorderSettings = { ...node.border };
  const logicalSides = { ...node.border?.borderLogical };
  const radius: BorderRadiusSettings = { ...node.borderRadius };
  const logicalCorners = { ...node.borderRadius?.radiusLogical };
  let moved = 0;

  const hasBorderSource =
    direction === "toLogical"
      ? EDGE_SIDES.some((side) => node.border?.[side] !== undefined)
      : node.border?.borderLogical !== undefined;
  if (hasBorderSource && direction === "toLogical") {
    const applicability = evaluateContextCapability(
      "logicalBorder",
      node,
      parent,
    );
    if (applicability.status !== "applicable")
      return blocked(applicability.reason);
  }
  for (const side of LOGICAL_SIDES) {
    const target = physicalSideOf(side, context);
    if (!target)
      return blocked(
        "The text direction decides which sides these are (dir=auto), so they can't be converted.",
      );
    const from: BorderSideSettings | undefined =
      direction === "toLogical"
        ? node.border?.[target]
        : node.border?.borderLogical?.[side];
    if (from === undefined) continue;
    const existing =
      direction === "toLogical"
        ? node.border?.borderLogical?.[side]
        : node.border?.[target];
    if (existing !== undefined && !sameValue(existing, from))
      return blocked(
        `The ${direction === "toLogical" ? `${LOGICAL_SIDE_LABELS[side]} (logical)` : `${PHYSICAL_SIDE_LABELS[target]}`} border already has different settings, so nothing was converted.`,
      );
    if (direction === "toLogical") {
      logicalSides[side] = from;
      delete border[target];
    } else {
      border[target] = from;
      delete logicalSides[side];
    }
    moved += 1;
  }
  for (const corner of LOGICAL_CORNERS) {
    const target = physicalCornerOf(corner, context);
    if (!target)
      return blocked(
        "The text direction decides which corners these are (dir=auto), so they can't be converted.",
      );
    const from =
      direction === "toLogical"
        ? node.borderRadius?.[target]
        : node.borderRadius?.radiusLogical?.[corner];
    if (from === undefined) continue;
    const existing =
      direction === "toLogical"
        ? node.borderRadius?.radiusLogical?.[corner]
        : node.borderRadius?.[target];
    if (existing !== undefined && !sameValue(existing, from))
      return blocked(
        `The ${direction === "toLogical" ? `${LOGICAL_CORNER_LABELS[corner]} (logical)` : PHYSICAL_CORNER_LABELS[target]} corner already has a different radius, so nothing was converted.`,
      );
    if (direction === "toLogical") {
      logicalCorners[corner] = from;
      delete radius[target];
    } else {
      radius[target] = from;
      delete logicalCorners[corner];
    }
    moved += 1;
  }
  if (moved === 0)
    return {
      status: "nothing",
      message:
        direction === "toLogical"
          ? "There are no physical borders or corners to convert."
          : "There are no logical borders or corners to convert.",
    };

  const nextSides = withoutEmpty(logicalSides);
  if (nextSides) border.borderLogical = nextSides;
  else delete border.borderLogical;
  const nextCorners = withoutEmpty(logicalCorners);
  if (nextCorners) radius.radiusLogical = nextCorners;
  else delete radius.radiusLogical;
  const next = { ...node };
  if (Object.keys(border).length > 0) next.border = border;
  else delete next.border;
  if (Object.keys(radius).length > 0) next.borderRadius = radius;
  else delete next.borderRadius;
  return { status: "converted", node: next };
}

/** One element's conversion, against its own flow context and parent. */
export function convertNodeSection(
  node: EditorElementNode,
  ancestorsNearestFirst: readonly EditorElementNode[],
  section: LogicalSection,
  direction: ConversionDirection,
): ConversionResult {
  const context = flowContextOf(node, ancestorsNearestFirst);
  if (context.direction === "content-dependent")
    return blocked(
      "This element's direction comes from its text (dir=auto), so which side is \"start\" isn't known: set Left to right or Right to left to convert.",
    );
  const parent = ancestorsNearestFirst[0];
  if (section === "spacing")
    return convertSpacing(node, context, direction, parent);
  if (section === "size") return convertSize(node, context, direction, parent);
  return convertBorders(node, context, direction, parent);
}

function replaceNode(
  root: EditorElementNode,
  replacement: EditorElementNode,
): EditorElementNode {
  if (root.id === replacement.id) return replacement;
  if (!root.children) return root;
  let changed = false;
  const children = root.children.map((child) => {
    const next = replaceNode(child, replacement);
    if (next !== child) changed = true;
    return next;
  });
  return changed ? { ...root, children } : root;
}

/**
 * The conversion applied to every element in `ids`, all or nothing: the
 * first refusal (or an id that doesn't exist) refuses the whole command.
 * Elements with nothing to convert are left as they are.
 */
export function convertSectionForNodes(
  document: EditorElementNode,
  ids: readonly string[],
  section: LogicalSection,
  direction: ConversionDirection,
):
  | { status: "converted"; document: EditorElementNode }
  | { status: "nothing"; message: string }
  | { status: "blocked"; message: string } {
  let next = document;
  let lastNothing = "";
  let any = false;
  for (const id of new Set(ids)) {
    const node = findNodeById(document, id);
    if (!node)
      return { status: "blocked", message: "The element no longer exists." };
    const result = convertNodeSection(
      node,
      findAncestorChain(document, id),
      section,
      direction,
    );
    if (result.status === "blocked") return result;
    if (result.status === "nothing") {
      lastNothing = result.message;
      continue;
    }
    any = true;
    next = replaceNode(next, result.node);
  }
  return any
    ? { status: "converted", document: next }
    : { status: "nothing", message: lastNothing };
}
