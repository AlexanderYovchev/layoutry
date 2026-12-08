import {
  maxConstraintSchema,
  minConstraintSchema,
  sizeValueSchema,
} from "@/features/editor/schemas/extendedStylingSchemas";
import { getFlowLayoutSettings } from "@/features/editor/types/flowLayout";
import type { PositionSettings } from "@/features/editor/types/position";
import { isSizeLength, type ElementSize, type SizeLength } from "@/features/editor/types/sizing";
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
  type LogicalOffsets,
  type LogicalSizeSettings,
} from "@/features/editor/types/logicalProperties";
import type { SizeConstraints } from "@/features/editor/types/sizeConstraints";
import { EDGE_SIDES, type EdgeValues } from "@/features/editor/types/spacing";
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
 * - BC-17.7.D: width and height convert too (with min/max), any unit or
 *   keyword; Canvas resizing then writes whichever field is authored
 *   (OD-4). See convertSize for the Flow rules that keep rendering
 *   identical. Insets (top … ↔ inset-block-start …) convert as well.
 * - Free layout is physical (BC-13): fields the context predicates don't
 *   offer there (a Free child's logical size and margin, a Free
 *   container's logical padding and border) refuse the command.
 */

export type LogicalSection = "spacing" | "size" | "borders" | "insets";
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

/**
 * BC-17.7.D — size conversion, width/height included. Each physical size
 * field maps to the logical field on the same axis in the element's writing
 * mode (never content-dependent): width ↔ inline-size when the inline axis
 * is horizontal, ↔ block-size when it is vertical; likewise for min/max.
 *
 * Values move unchanged (any size unit or keyword). Rendering must not
 * change, so the Flow rules that depend on an AUTHORED width/height are
 * accounted for explicitly, and a conversion they would change is refused
 * with the reason:
 * - Containment: a Flow width/height is kept inside its parent (max 100%,
 *   resolveSizeConstraintsStyle); a logical size is not (unchanged since
 *   BC-17.4, the frozen exports depend on it). To logical: the containment
 *   is written explicitly as max-inline/block-size 100% when that logical
 *   max is unset; a physical max on the same axis (composed as
 *   min(100%, max)) can't be expressed without it, so it refuses. To
 *   physical: a logical max of exactly 100% is that containment and is
 *   dropped; a size with no logical max on its axis would gain the
 *   containment, so it refuses.
 * - flex-shrink: 0 follows an authored width/height LENGTH in a Flex
 *   parent (unless Flex shrink is set): a conversion that would add or drop
 *   it refuses.
 * - The text clip (overflow hidden while a text element's height is a
 *   length) and a paragraph's prose width (only while no width is
 *   authored) refuse the conversions that would change them.
 * - The west/north resize shift (flowOffset) stays; it prints without a
 *   size.
 */
const MIN_MAX_PAIRS = [
  ["minWidth", "minInlineSize", "minBlockSize"],
  ["maxWidth", "maxInlineSize", "maxBlockSize"],
  ["minHeight", "minBlockSize", "minInlineSize"],
  ["maxHeight", "maxBlockSize", "maxInlineSize"],
] as const;

type AxisName = "width" | "height";
type LogicalAxisField = "inlineSize" | "blockSize";
type LogicalMaxField = "maxInlineSize" | "maxBlockSize";

/** Tags whose recipe clips overflow while the height is a length (resolveTextElementStyle). */
const TEXT_CLIP_TAGS: ReadonlySet<string> = new Set(["h1", "h2", "h3", "h4", "h5", "h6", "p", "li", "legend", "figcaption", "a", "button"]);

const FIELD_LABEL: Record<string, string> = {
  width: "Width",
  height: "Height",
  minWidth: "Min width",
  maxWidth: "Max width",
  minHeight: "Min height",
  maxHeight: "Max height",
  inlineSize: "Inline size",
  blockSize: "Block size",
  minInlineSize: "Min inline size",
  maxInlineSize: "Max inline size",
  minBlockSize: "Min block size",
  maxBlockSize: "Max block size",
};

/** A size field's CSS text (legacy px number, legacy length or typed form) for comparison, or undefined. */
function sizeText(value: unknown): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value === "number") return `${value}px`;
  const legacy = legacyLength(value);
  if (legacy) return `${legacy.value}${legacy.unit}`;
  if (typeof value === "object" && value !== null && "keyword" in value && typeof value.keyword === "string") return value.keyword;
  return undefined;
}

const HUNDRED_PERCENT: SizeLength = { value: 100, unit: "%" };

function hasLengthAxis(size: ElementSize | undefined): boolean {
  return isSizeLength(size?.width) || isSizeLength(size?.height);
}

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
  const fieldFor = (axis: AxisName): LogicalAxisField =>
    (axis === "width") === horizontal ? "inlineSize" : "blockSize";
  const maxFieldFor = (axis: AxisName): LogicalMaxField =>
    fieldFor(axis) === "inlineSize" ? "maxInlineSize" : "maxBlockSize";
  const physicalMaxFor = (axis: AxisName) => (axis === "width" ? "maxWidth" : "maxHeight");

  const size: ElementSize = { ...node.size };
  const constraints: SizeConstraints = { ...node.sizeConstraints };
  const logical: LogicalSizeSettings = { ...node.logicalSize };
  let moved = 0;

  // 1. Width and height ↔ inline/block size.
  for (const axis of ["width", "height"] as const) {
    const logicalField = fieldFor(axis);
    const maxField = maxFieldFor(axis);
    if (direction === "toLogical") {
      const value = node.size?.[axis];
      if (value === undefined) continue;
      const existing = node.logicalSize?.[logicalField];
      if (existing !== undefined && sizeText(existing) !== sizeText(value))
        return blocked(`The logical ${FIELD_LABEL[logicalField]} already has a different value, so nothing was converted.`);
      if (node.sizeConstraints?.[physicalMaxFor(axis)] !== undefined)
        return blocked(
          `${FIELD_LABEL[axis]} is kept inside its parent together with ${FIELD_LABEL[physicalMaxFor(axis)]}, which a logical size can't express, so nothing was converted. Convert or clear ${FIELD_LABEL[physicalMaxFor(axis)]} first.`,
        );
      logical[logicalField] = value;
      // The Flow containment, made explicit (a logical size isn't contained implicitly).
      if (node.logicalSize?.[maxField] === undefined) logical[maxField] = HUNDRED_PERCENT;
      delete size[axis];
    } else {
      const value = node.logicalSize?.[logicalField];
      if (value === undefined) continue;
      const typed = legacyLength(value) ?? value;
      if (!sizeValueSchema.safeParse(typed).success)
        return blocked(`The ${FIELD_LABEL[logicalField]} uses a value Width and Height don't accept, so nothing was converted.`);
      const physicalValue = sizeValueSchema.parse(typed);
      const existing = node.size?.[axis];
      if (existing !== undefined && sizeText(existing) !== sizeText(physicalValue))
        return blocked(`The physical ${FIELD_LABEL[axis]} already has a different value, so nothing was converted.`);
      const logicalMax = node.logicalSize?.[maxField];
      if (logicalMax === undefined)
        return blocked(
          `${FIELD_LABEL[axis]} is always kept inside its parent (max 100%) and this ${FIELD_LABEL[logicalField]} isn't, so converting would change the layout. Set ${FIELD_LABEL[maxField]} first.`,
        );
      // A logical max of exactly 100% is the containment itself: the physical size reproduces it.
      if (sizeText(logicalMax) === "100%") delete logical[maxField];
      size[axis] = physicalValue;
      delete logical[logicalField];
    }
    moved += 1;
  }

  // 2. Min/max sizes.
  for (const [physicalField, inHorizontal, inVertical] of MIN_MAX_PAIRS) {
    const logicalField = horizontal ? inHorizontal : inVertical;
    const physicalValue = constraints[physicalField];
    const logicalValue = logical[logicalField];
    const isMax = physicalField.startsWith("max");
    if (direction === "toLogical") {
      if (physicalValue === undefined) continue;
      const value = typeof physicalValue === "number" ? { value: physicalValue, unit: "px" as const } : physicalValue;
      if (logicalValue !== undefined && sizeText(logicalValue) !== sizeText(value))
        return blocked(`The logical ${FIELD_LABEL[logicalField]} already has a different value, so nothing was converted.`);
      // A physical max on a contained axis was refused in step 1; here the axis isn't sized.
      if (isMax && containedAxis(node, physicalField === "maxWidth" ? "width" : "height"))
        return blocked(
          `${FIELD_LABEL[physicalField]} is composed with the parent containment of the authored ${physicalField === "maxWidth" ? "width" : "height"}, which a logical max can't express, so nothing was converted.`,
        );
      Object.assign(logical, { [logicalField]: value });
      delete constraints[physicalField];
    } else {
      if (logicalValue === undefined) continue;
      const legacy = legacyLength(logicalValue);
      // px keeps the legacy number form (prints exactly as the logical px length did).
      const value = legacy?.unit === "px" ? legacy.value : (legacy ?? logicalValue);
      const schema = isMax ? maxConstraintSchema : minConstraintSchema;
      if (!schema.safeParse(value).success)
        return blocked(`The ${FIELD_LABEL[logicalField]} uses a value ${FIELD_LABEL[physicalField]} doesn't accept, so nothing was converted.`);
      if (physicalValue !== undefined && sizeText(physicalValue) !== sizeText(value))
        return blocked(`The physical ${FIELD_LABEL[physicalField]} already has a different value, so nothing was converted.`);
      if (isMax && (size.width !== undefined || size.height !== undefined) && containedAfter(size, physicalField === "maxWidth" ? "width" : "height"))
        return blocked(
          `${FIELD_LABEL[physicalField]} would be composed with the parent containment of the ${physicalField === "maxWidth" ? "width" : "height"}, which changes the layout, so nothing was converted.`,
        );
      Object.assign(constraints, { [physicalField]: schema.parse(value) });
      delete logical[logicalField];
    }
    moved += 1;
  }

  if (moved === 0)
    return {
      status: "nothing",
      message:
        direction === "toLogical"
          ? "There are no physical sizes to convert."
          : "There are no logical sizes to convert.",
    };

  // 3. Flow rules keyed on an authored width/height must not change.
  const nextSize = withoutEmpty(size);
  const flexParent = parent !== undefined && getFlowLayoutSettings(parent).display === "flex";
  if (flexParent && node.flexChild?.shrink === undefined && hasLengthAxis(node.size) !== hasLengthAxis(nextSize))
    return blocked("Converting would change whether this flex item may shrink (an explicit width or height keeps flex-shrink at 0). Set Flex shrink first.");
  const clips = TEXT_CLIP_TAGS.has(node.tag) && !node.display?.overflow && !node.display?.overflowX && !node.display?.overflowY;
  if (clips && isSizeLength(node.size?.height) !== isSizeLength(nextSize?.height))
    return blocked("Converting would change whether this text element clips its overflow (it clips while Height is a length), so nothing was converted.");
  if (node.tag === "p" && (node.size?.width === undefined) !== (nextSize?.width === undefined))
    return blocked("Converting would change this paragraph's readable line length (it applies only while Width is unset), so nothing was converted.");

  const next = { ...node };
  const nextConstraints = withoutEmpty(constraints);
  const nextLogical = withoutEmpty(logical);
  if (nextSize) next.size = nextSize;
  else delete next.size;
  if (nextConstraints) next.sizeConstraints = nextConstraints;
  else delete next.sizeConstraints;
  if (nextLogical) next.logicalSize = nextLogical;
  else delete next.logicalSize;
  return { status: "converted", node: next };
}

/** Whether `axis` has the Flow containment (an authored width/height) on the node as it is. */
function containedAxis(node: EditorElementNode, axis: AxisName): boolean {
  return node.size?.[axis] !== undefined;
}

/** Whether `axis` will have the Flow containment once `size` is written. */
function containedAfter(size: ElementSize, axis: AxisName): boolean {
  return size[axis] !== undefined;
}

/** BC-17.7.D: top/right/bottom/left ↔ inset-block-start …, by the writing mode AND direction. */
function convertInsets(
  node: EditorElementNode,
  context: FlowContext,
  direction: ConversionDirection,
  parent: EditorElementNode | undefined,
): ConversionResult {
  const position: PositionSettings = { ...node.position };
  const logical: LogicalOffsets = { ...node.position?.insetLogical };
  const hasSource =
    direction === "toLogical"
      ? EDGE_SIDES.some((side) => node.position?.[side] !== undefined)
      : node.position?.insetLogical !== undefined;
  if (hasSource && direction === "toLogical") {
    const applicability = evaluateContextCapability("logicalInsets", node, parent);
    if (applicability.status !== "applicable") return blocked(applicability.reason);
  }
  let moved = 0;
  for (const side of LOGICAL_SIDES) {
    const target = physicalSideOf(side, context);
    if (!target)
      return blocked("The text direction decides which sides these are (dir=auto), so they can't be converted.");
    const from = direction === "toLogical" ? node.position?.[target] : node.position?.insetLogical?.[side];
    if (from === undefined) continue;
    const existing = direction === "toLogical" ? node.position?.insetLogical?.[side] : node.position?.[target];
    if (existing !== undefined && !sameValue(existing, from))
      return blocked(
        `The ${direction === "toLogical" ? `${LOGICAL_SIDE_LABELS[side]} (logical)` : PHYSICAL_SIDE_LABELS[target]} inset already has a different value, so nothing was converted.`,
      );
    if (direction === "toLogical") {
      logical[side] = from;
      delete position[target];
    } else {
      position[target] = from;
      delete logical[side];
    }
    moved += 1;
  }
  if (moved === 0)
    return {
      status: "nothing",
      message: direction === "toLogical" ? "There are no physical insets to convert." : "There are no logical insets to convert.",
    };
  const nextLogical = withoutEmpty(logical);
  if (nextLogical) position.insetLogical = nextLogical;
  else delete position.insetLogical;
  const next = { ...node };
  if (Object.keys(position).length > 0) next.position = position;
  else delete next.position;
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
  if (section === "insets") return convertInsets(node, context, direction, parent);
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
