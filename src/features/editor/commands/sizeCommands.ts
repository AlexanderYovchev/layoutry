import {
  maxConstraintSchema,
  maxSizeValueSchema,
  minConstraintSchema,
  minSizeValueSchema,
  sizeValueSchema,
} from "@/features/editor/schemas/extendedStylingSchemas";
import { updateNodesByIds } from "@/features/editor/commands/bulkCommands";
import { canResizeElement } from "@/features/editor/rules/elementCapabilities";
import { getLayoutMode, getResizeConstraintsForTag } from "@/features/editor/types/layout";
import type { EditorElementNode } from "@/features/editor/types/document";
import {
  getSizeConstraints,
  withSizeConstraintField,
  type SizeConstraints,
} from "@/features/editor/types/sizeConstraints";
import type { ElementSize, SizeValue } from "@/features/editor/types/sizing";
import { findNodeById, findParentId } from "@/features/editor/utils/findNodeById";
import { isStructurallyEqual } from "@/features/editor/utils/isStructurallyEqual";

/**
 * BC-17.7.D — independent Width and Height (any size unit or keyword) and
 * typed min/max, single and multi-selection (BC-10/O11).
 *
 * - One axis is written at a time; the other axis, the west/north resize
 *   shift (flowOffset) and every other field are kept. Clearing the last
 *   axis also removes the shift (exactly what Reset size did before).
 * - Every value is validated against its property's own schema (QA-07)
 *   BEFORE any element is written; a refusal changes nothing.
 * - A px length keeps the tag's resize floor (the same clamp a drag or the
 *   px Inspector field applies — resizeNode).
 * - A Free-layout child's box is its Free geometry (X/Y/W/H), not a Flow
 *   size: a selection containing one refuses the whole write (all or
 *   nothing, BC-10), and typed (non-px) min/max are refused for it — Free
 *   resizing reads px limits only (BC-13.7).
 * - Tags that can't be resized are not size targets (unchanged).
 */

export type SizeAxis = "width" | "height";
export type ConstraintField = keyof SizeConstraints;

const AXIS_LABEL: Record<SizeAxis, string> = { width: "Width", height: "Height" };
const CONSTRAINT_LABEL: Record<ConstraintField, string> = {
  minWidth: "Min width",
  minHeight: "Min height",
  maxWidth: "Max width",
  maxHeight: "Max height",
};

function isFreeChild(root: EditorElementNode, id: string): boolean {
  const parentId = findParentId(root, id);
  const parent = parentId ? findNodeById(root, parentId) : undefined;
  return parent !== undefined && getLayoutMode(parent) === "free";
}

/** The targets that exist, each once. */
function targetsOf(root: EditorElementNode, ids: readonly string[]): EditorElementNode[] {
  const out: EditorElementNode[] = [];
  for (const id of new Set(ids)) {
    const node = findNodeById(root, id);
    if (node) out.push(node);
  }
  return out;
}

/** Why the size write can't be applied (nothing is changed), or undefined. */
export function sizeAxisRefusal(
  root: EditorElementNode,
  ids: readonly string[],
  axis: SizeAxis,
  value: SizeValue | undefined,
): string | undefined {
  if (value !== undefined && !sizeValueSchema.safeParse(value).success)
    return `${AXIS_LABEL[axis]} wasn't changed: that isn't a valid size (a length of 0 to 1,000,000 in a size unit, or a sizing keyword).`;
  if (value === undefined) return undefined;
  const free = targetsOf(root, ids).some((node) => canResizeElement(node.tag) && isFreeChild(root, node.id));
  if (free)
    return `${AXIS_LABEL[axis]} wasn't changed: a selected element is placed in a Free layout, where its box is set by X, Y, W and H. Nothing was changed.`;
  return undefined;
}

/** `value` with a px length raised to the tag's resize floor. */
function floored(value: SizeValue, axis: SizeAxis): SizeValue {
  if (!("unit" in value) || value.unit !== "px") return value;
  const floor = getResizeConstraintsForTag();
  const minimum = axis === "width" ? floor.minWidth : floor.minHeight;
  return value.value < minimum ? { value: minimum, unit: "px" } : value;
}

/** The node with one Flow axis written (or, undefined, removed). */
export function withSizeAxis(node: EditorElementNode, axis: SizeAxis, value: SizeValue | undefined): EditorElementNode {
  const size: ElementSize = { ...node.size };
  if (value === undefined) delete size[axis];
  else size[axis] = value;
  const next: EditorElementNode = { ...node };
  if (size.width === undefined && size.height === undefined) {
    // No size left: the resize shift goes with it (the previous Reset size behaviour).
    delete next.size;
    delete next.flowOffset;
  } else next.size = size;
  return next;
}

/** One Flow axis written to every resizable target (one document change). Same root when refused or unchanged. */
export function setElementsSizeAxis(
  root: EditorElementNode,
  ids: readonly string[],
  axis: SizeAxis,
  value: SizeValue | undefined,
): EditorElementNode {
  if (sizeAxisRefusal(root, ids, axis, value)) return root;
  const written = value === undefined ? undefined : floored(value, axis);
  return updateNodesByIds(root, new Set(ids), (node) => {
    if (!canResizeElement(node.tag)) return node;
    if (value === undefined && isFreeChild(root, node.id)) return node;
    if (isStructurallyEqual(node.size?.[axis], written)) return node;
    return withSizeAxis(node, axis, written);
  });
}

/** Why the constraint write can't be applied (nothing is changed), or undefined. */
export function sizeConstraintRefusal(
  root: EditorElementNode,
  ids: readonly string[],
  field: ConstraintField,
  value: SizeConstraints[ConstraintField],
): string | undefined {
  if (value === undefined) return undefined;
  const isMax = field === "maxWidth" || field === "maxHeight";
  // A legacy px number keeps its own range check; a typed value is checked against the property's schema.
  const valid =
    typeof value === "number"
      ? (isMax ? maxConstraintSchema : minConstraintSchema).safeParse(value).success && Number.isFinite(value) && value >= 0
      : (isMax ? maxSizeValueSchema : minSizeValueSchema).safeParse(value).success;
  if (!valid)
    return `${CONSTRAINT_LABEL[field]} wasn't changed: that isn't a valid ${isMax ? "maximum" : "minimum"} size.`;
  const typedNonPx = typeof value === "object" && !("unit" in value && value.unit === "px");
  if (typedNonPx && targetsOf(root, ids).some((node) => isFreeChild(root, node.id)))
    return `${CONSTRAINT_LABEL[field]} wasn't changed: a selected element is placed in a Free layout, whose resizing uses px limits only. Nothing was changed.`;
  return undefined;
}

/** One min/max field written to every target (one document change). Same root when refused or unchanged. */
export function setElementsTypedSizeConstraint(
  root: EditorElementNode,
  ids: readonly string[],
  field: ConstraintField,
  value: SizeConstraints[ConstraintField],
): EditorElementNode {
  if (sizeConstraintRefusal(root, ids, field, value)) return root;
  return updateNodesByIds(root, new Set(ids), (node) => {
    const current = getSizeConstraints(node);
    if (isStructurallyEqual(current[field], value)) return node;
    const next: EditorElementNode = { ...node };
    const constraints = withSizeConstraintField(current, field, value);
    if (constraints) next.sizeConstraints = constraints;
    else delete next.sizeConstraints;
    return next;
  });
}
