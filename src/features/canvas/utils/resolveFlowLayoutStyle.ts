import { autoTracksCss, gapCss, gridAreasCss, presetTrackCss, trackListCss } from "@/features/canvas/utils/gridTrackCss";
import { getFlexContainerSettings, getGridContainerSettings } from "@/features/editor/types/flowLayout";
import type { FlowDisplayMode } from "@/features/editor/types/flowLayout";
import type { EditorElementNode } from "@/features/editor/types/document";
import type { CSSProperties } from "react";

const JUSTIFY_CONTENT_CSS: Record<string, CSSProperties["justifyContent"]> = {
  start: "flex-start",
  center: "center",
  end: "flex-end",
  "space-between": "space-between",
  "space-around": "space-around",
  "space-evenly": "space-evenly",
};

const ALIGN_ITEMS_CSS: Record<string, CSSProperties["alignItems"]> = {
  start: "flex-start",
  center: "center",
  end: "flex-end",
  stretch: "stretch",
};

const ALIGN_CONTENT_CSS: Record<string, CSSProperties["alignContent"]> = {
  start: "flex-start",
  center: "center",
  end: "flex-end",
  "space-between": "space-between",
  "space-around": "space-around",
  stretch: "stretch",
};

/**
 * BC-17.7.C — a Grid container. The legacy part prints exactly as before
 * (display, the column/row presets as `repeat(n, minmax(0, 1fr))`, the
 * gaps); the format 4.3 fields print after it:
 * - a typed template wins over the preset of its axis (the preset stays
 *   stored as the fallback a removed template returns to);
 * - a subgrid axis prints `subgrid` only when the parent is itself a Grid
 *   (CSS treats subgrid on a non-grid-item as `none`, which would silently
 *   discard the preset, so the preset prints instead and the Inspector
 *   explains the inactive toggle);
 * - areas, auto-flow (+ dense), implicit track sizes and the four
 *   alignment properties print their values verbatim (Grid uses the
 *   logical start/end keywords directly, not flex-start/flex-end).
 */
function resolveGridContainerStyle(node: EditorElementNode, parentFlowDisplay: FlowDisplayMode): CSSProperties {
  const grid = getGridContainerSettings(node);
  const isSubgridHost = parentFlowDisplay === "grid";
  const style: CSSProperties = {
    display: "grid",
    gridTemplateColumns:
      grid.subgrid?.columns && isSubgridHost
        ? "subgrid"
        : grid.template?.columns
          ? trackListCss(grid.template.columns)
          : presetTrackCss(grid.columns),
    gridTemplateRows:
      grid.subgrid?.rows && isSubgridHost
        ? "subgrid"
        : grid.template?.rows
          ? trackListCss(grid.template.rows)
          : grid.rows === "auto"
            ? undefined
            : presetTrackCss(grid.rows),
    rowGap: gapCss(grid.rowGap),
    columnGap: gapCss(grid.columnGap),
  };
  if (grid.areas) style.gridTemplateAreas = gridAreasCss(grid.areas);
  if (grid.autoFlow) style.gridAutoFlow = grid.autoFlow.dense ? `${grid.autoFlow.direction} dense` : grid.autoFlow.direction;
  if (grid.autoRows) style.gridAutoRows = autoTracksCss(grid.autoRows);
  if (grid.autoColumns) style.gridAutoColumns = autoTracksCss(grid.autoColumns);
  if (grid.justifyItems) style.justifyItems = grid.justifyItems;
  if (grid.alignItems) style.alignItems = grid.alignItems;
  if (grid.justifyContent) style.justifyContent = grid.justifyContent;
  if (grid.alignContent) style.alignContent = grid.alignContent;
  return style;
}

/**
 * A container's own arrangement of its direct children (Checkpoint
 * 3.5) — the Flow-mode counterpart to freeChildStyle's per-child
 * positioning. Returns undefined when node.flowLayout is entirely
 * unset, so a "legacy" node (predating this checkpoint) keeps rendering
 * exactly as before via ContainerElement's original hardcoded Tailwind
 * classes — this resolver only takes over once a node has an explicit
 * flowLayout (every newly created container, see elementFactories.ts).
 *
 * "block" renders as a flex column (see the type's own doc comment for
 * why: this app's leaf elements are inline-level by default, so literal
 * CSS display:block would let them sit side-by-side instead of the
 * "vertical stacking" the checkpoint explicitly asks for) — deliberately
 * with no wrap/justify/align exposed, since Block is meant to be the
 * simple, predictable option; those become available once display is
 * actually "flex".
 *
 * BC-17.7.C: typed gaps (any size unit) print for Flex and Grid; a legacy
 * px number prints exactly as before.
 */
export function resolveFlowLayoutStyle(
  node: EditorElementNode,
  /** BC-17.7.C: the node's own parent display — subgrid applies only inside a parent Grid. */
  parentFlowDisplay: FlowDisplayMode = "block",
): CSSProperties | undefined {
  const flowLayout = node.flowLayout;
  if (!flowLayout) return undefined;

  if (flowLayout.display === "flex") {
    const flex = getFlexContainerSettings(node);
    const style: CSSProperties = {
      display: "flex",
      flexDirection: flex.direction === "column" ? "column" : "row",
      flexWrap: flex.wrap === "wrap" ? "wrap" : "nowrap",
      justifyContent: JUSTIFY_CONTENT_CSS[flex.justifyContent],
      alignItems: ALIGN_ITEMS_CSS[flex.alignItems],
      rowGap: gapCss(flex.rowGap),
      columnGap: gapCss(flex.columnGap),
    };
    if (flex.alignContent) style.alignContent = ALIGN_CONTENT_CSS[flex.alignContent];
    return style;
  }

  if (flowLayout.display === "grid") return resolveGridContainerStyle(node, parentFlowDisplay);

  // "block" — a flex column with no configurable wrap/justify/align, see
  // the function's own doc comment above.
  return {
    display: "flex",
    flexDirection: "column",
    alignItems: "flex-start",
  };
}
