import type { GridChildSettings, GridContainerSettings } from "@/features/editor/types/flowLayout";

/**
 * Normalizes a Grid child's committed column/row start+span against its
 * parent's actual track counts (Checkpoint 3.5 / 3.5.1) — the single
 * place this happens, shared by the store's setGridChildSettings action
 * (clamping a fresh commit against the parent's current tracks) and
 * setGridContainerSettings (re-clamping every existing child when the
 * container's own column/row count shrinks out from under them). Never
 * leaves a child referencing an unreachable track: "auto" start passes
 * through unclamped (grid auto-placement always finds a valid cell); a
 * numeric start is floored at 1 and, when the axis has a known (non-
 * "auto") track count, ceilinged at it too. Span is always floored at 1
 * and ceilinged at the track count when known — a span of 0 or a
 * negative span would render nothing, which is exactly the "invisible
 * child" this exists to prevent.
 *
 * BC-17.7.C: every other field (end lines, named area, self alignment,
 * order) is preserved unchanged — this used to rebuild the object from
 * the four legacy fields and silently drop them. An axis's track count is
 * only "known" while the preset alone defines it: a typed template, named
 * areas or a subgrid axis make the explicit grid something only the
 * browser resolves, so the axis is floored at 1 and never ceilinged. End
 * lines are bounded by the schema and may legitimately name implicit
 * lines, so they are never clamped.
 *
 * BC-17.7.C.1 (C-QA-05): an axis placed by an explicit end line is a pair
 * of authored lines, so its start isn't ceilinged either — ceilinging only
 * the start (start 4 / end 5 in a 2-column grid becoming 2 / 5) silently
 * widened the item to three tracks. Lines past the explicit grid are valid
 * CSS: the browser adds implicit tracks, exactly as for the end line.
 */
export function clampGridChildPlacement(
  settings: GridChildSettings,
  grid: GridContainerSettings,
): GridChildSettings {
  const columnCount = grid.template?.columns || grid.areas || grid.subgrid?.columns ? "auto" : grid.columns;
  const rowCount = grid.template?.rows || grid.areas || grid.subgrid?.rows ? "auto" : grid.rows;
  return {
    ...settings,
    columnStart: clampTrackStart(settings.columnStart, settings.columnEnd === undefined ? columnCount : "auto"),
    columnSpan: clampTrackSpan(settings.columnSpan, columnCount),
    rowStart: clampTrackStart(settings.rowStart, settings.rowEnd === undefined ? rowCount : "auto"),
    rowSpan: clampTrackSpan(settings.rowSpan, rowCount),
  };
}

function clampTrackStart(value: number | "auto", trackCount: "auto" | number): number | "auto" {
  if (value === "auto") return value;
  const flooredAtOne = Math.max(1, value);
  return trackCount === "auto" ? flooredAtOne : Math.min(flooredAtOne, trackCount);
}

function clampTrackSpan(span: number, trackCount: "auto" | number): number {
  const flooredAtOne = Math.max(1, span);
  return trackCount === "auto" ? flooredAtOne : Math.min(flooredAtOne, trackCount);
}
