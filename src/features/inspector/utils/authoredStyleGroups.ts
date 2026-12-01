import type { EditorElementNode } from "@/features/editor/types/document";
import type { StyleGroupKey } from "@/features/editor/types/styleClipboard";

/**
 * BC-17.4 — whether an element has AUTHORED styling in a CSS group, for
 * the category modified indicators and the reset buttons' enabled state.
 * Authored, never computed or default: a category is modified when the
 * user (or a factory) wrote something there, so opening a category, an
 * inherited value or a tag's default presentation never counts.
 *
 * O(1) per group: reads the node's own fields only (the Inspector calls
 * it on every render; the CSS clipboard's capture walks the tree to
 * resolve the parent, which is far too slow for that at 1,000 elements).
 *
 * Structural, non-resettable layout choices (BC-05: the layout mode, the
 * Flow display mode on its own, Resize contents) and a Free child's
 * geometry are not "modified styling".
 */

function hasFields(value: object | undefined): boolean {
  return (
    value !== undefined &&
    Object.values(value).some((entry) => entry !== undefined)
  );
}

export function hasAuthoredStyleGroup(
  node: EditorElementNode,
  group: StyleGroupKey,
  isFreeChild: boolean,
): boolean {
  switch (group) {
    case "typography":
      return hasFields(node.typography);
    case "background":
      return hasFields(node.background);
    case "border":
      return hasFields(node.border);
    case "borderRadius":
      return hasFields(node.borderRadius);
    case "shape":
      return node.shape !== undefined && node.shape !== "none";
    case "boxShadow":
      return (node.boxShadow?.length ?? 0) > 0;
    case "filters":
      return hasFields(node.filters);
    case "transition":
      return node.transition !== undefined;
    case "transform":
      return hasFields(node.transform);
    case "display":
      return hasFields(node.display);
    case "position":
      return !isFreeChild && hasFields(node.position);
    case "spacing":
      return (
        hasFields(node.spacing?.margin) ||
        hasFields(node.spacing?.padding) ||
        hasFields(node.spacing?.marginLogical) ||
        hasFields(node.spacing?.paddingLogical)
      );
    case "size":
      return (
        (!isFreeChild &&
          (node.size !== undefined || node.flowOffset !== undefined)) ||
        hasFields(node.sizeConstraints) ||
        node.aspectRatio !== undefined ||
        hasFields(node.logicalSize)
      );
    case "mediaFit":
      return hasFields(node.mediaFit);
    case "svgPaint":
      return (
        node.svgFill !== undefined ||
        node.svgStroke !== undefined ||
        node.svgStrokeWidth !== undefined
      );
    case "layout":
      // Dormant Flow settings on a Free container are not active styling (and no reset touches them).
      return (
        node.layoutMode !== "free" &&
        (node.flowLayout?.flex !== undefined ||
          node.flowLayout?.grid !== undefined)
      );
    case "flexChild":
      return node.flexChild !== undefined;
    case "gridChild":
      return node.gridChild !== undefined;
    case "counters":
      return hasFields(node.counters);
    case "outline":
      return hasFields(node.outline);
  }
}

export function hasAuthoredStyleGroups(
  node: EditorElementNode,
  groups: readonly StyleGroupKey[],
  isFreeChild: boolean,
): boolean {
  return groups.some((group) =>
    hasAuthoredStyleGroup(node, group, isFreeChild),
  );
}
