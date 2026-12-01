import type {
  ElementDimensions,
  EditorElementNode,
} from "@/features/editor/types/document";
import {
  pxOf,
  type ElementSize,
  type FlowOffset,
} from "@/features/editor/types/sizing";

/**
 * BC-17.7.A — the one adapter between the persisted, independent Flow size
 * (node.size {width?, height?} + node.flowOffset, format 4.3) and the px
 * pair the BC-13 resize gesture, resize bounds and today's px-only Size
 * controls compute in (ElementDimensions). Stage A keeps every gesture and
 * control px-based exactly as before; OD-4 (preserve the authored unit) is
 * BC-17.7.D.
 */

/**
 * The px geometry of an element whose authored Flow size is a px pair
 * (every format ≤ 4.2 document migrates to exactly that), else undefined —
 * for no authored size, a single authored axis, or any non-px value
 * (persisted-only until BC-17.7.D, never edited as px here).
 */
export function flowGeometryOf(
  node: Pick<EditorElementNode, "size" | "flowOffset"> | undefined,
): ElementDimensions | undefined {
  const width = pxOf(node?.size?.width);
  const height = pxOf(node?.size?.height);
  if (width === undefined || height === undefined) return undefined;
  return {
    preferredWidth: width,
    preferredHeight: height,
    offsetX: node?.flowOffset?.x ?? 0,
    offsetY: node?.flowOffset?.y ?? 0,
  };
}

/** Whether the element has any authored Flow size (either axis, any unit or keyword). */
export function hasAuthoredFlowSize(
  node: Pick<EditorElementNode, "size"> | undefined,
): boolean {
  return node?.size?.width !== undefined || node?.size?.height !== undefined;
}

/**
 * Whether the authored Flow size holds something the px gesture/controls
 * must not overwrite (a relative unit, a keyword, or a single axis) — they
 * refuse instead of silently converting it to px (OD-4 is BC-17.7.D).
 */
export function hasNonPxFlowSize(
  node: Pick<EditorElementNode, "size"> | undefined,
): boolean {
  return (
    hasAuthoredFlowSize(node) &&
    flowGeometryOf({ size: node?.size }) === undefined
  );
}

/** The size/offset fields that write a px geometry (or, undefined, remove both). */
export function flowGeometryFields(geometry: ElementDimensions | undefined): {
  size?: ElementSize;
  flowOffset?: FlowOffset;
} {
  if (!geometry) return {};
  const size: ElementSize = {
    width: { value: geometry.preferredWidth, unit: "px" },
    height: { value: geometry.preferredHeight, unit: "px" },
  };
  return geometry.offsetX !== 0 || geometry.offsetY !== 0
    ? { size, flowOffset: { x: geometry.offsetX, y: geometry.offsetY } }
    : { size };
}

/** The node with its Flow size/offset replaced by `geometry` (undefined removes both, like the old `dimensions: undefined`). */
export function withFlowGeometry(
  node: EditorElementNode,
  geometry: ElementDimensions | undefined,
): EditorElementNode {
  const next: EditorElementNode = { ...node };
  delete next.size;
  delete next.flowOffset;
  return { ...next, ...flowGeometryFields(geometry) };
}

/** Structural equality of two px geometries (both undefined = equal). */
export function flowGeometryEqual(
  a: ElementDimensions | undefined,
  b: ElementDimensions | undefined,
): boolean {
  if (!a || !b) return a === b;
  return (
    a.preferredWidth === b.preferredWidth &&
    a.preferredHeight === b.preferredHeight &&
    a.offsetX === b.offsetX &&
    a.offsetY === b.offsetY
  );
}
