import type { EditorElementNode } from "@/features/editor/types/document";
import {
  getFlexContainerSettings,
  getFlowLayoutSettings,
  getGridContainerSettings,
  type GapValue,
  type GridContainerSettings,
} from "@/features/editor/types/flowLayout";
import type { TrackList } from "@/features/editor/types/gridTracks";
import { getLayoutMode } from "@/features/editor/types/layout";
import { FLEXIBLE_TRACK } from "@/features/editor/utils/gridTemplateEditing";
import {
  compareGridAreas,
  compareLengths,
  compareTrackLists,
  type Comparison,
} from "@/features/editor/utils/structuredValueComparison";
import { stableJson } from "@/features/inspector/utils/sectionUniformity";

/*
 * BC-17.7.C (QA-03) — what a multi-selection of Flex or Grid containers
 * shares, aspect by aspect, for the Mixed layout panel. Values are
 * compared structurally (track entry ids ignored, a fixed repeat() equal
 * to its expansion, a preset equal to the typed list it prints). Some
 * comparisons can't be decided without layout — an auto-fill/auto-fit
 * group against a different track list, or lengths in different units
 * (16px vs 1rem) — and those are reported as Unknown: nothing is measured
 * here, and an authored value is never shown in place of a measurement.
 */

export type LayoutAspectStatus = "Shared" | "Mixed" | "Unknown";

export interface LayoutAspectLine {
  label: string;
  status: LayoutAspectStatus;
}

const STATUS: Record<Comparison, LayoutAspectStatus> = { equal: "Shared", different: "Mixed", unknown: "Unknown" };

/** Any difference wins over an undecidable pair; all equal is Shared. */
function combine(results: readonly Comparison[]): Comparison {
  if (results.includes("different")) return "different";
  return results.includes("unknown") ? "unknown" : "equal";
}

function against<T>(values: readonly T[], compare: (a: T, b: T) => Comparison): LayoutAspectStatus {
  return STATUS[combine(values.slice(1).map((value) => compare(values[0], value)))];
}

const exact = (a: unknown, b: unknown): Comparison => (stableJson(a) === stableJson(b) ? "equal" : "different");

const gapLength = (gap: GapValue) => (typeof gap === "number" ? { value: gap, unit: "px" } : gap);
const compareGaps = (a: GapValue, b: GapValue) => compareLengths(gapLength(a), gapLength(b));

/** The tracks an axis prints: the typed list, else the preset as repeat(n, minmax(0, 1fr)), else none (auto rows). */
function effectiveTracks(grid: GridContainerSettings, axis: "columns" | "rows"): TrackList | undefined {
  const list = grid.template?.[axis];
  if (list) return list;
  const preset = grid[axis];
  return preset === "auto" ? undefined : [{ id: "preset", kind: "repeat", count: preset, tracks: [FLEXIBLE_TRACK] }];
}

/** Per-aspect status lines, or null when the containers aren't all Flow Flex or all Flow Grid. */
export function compareContainerLayouts(nodes: readonly EditorElementNode[]): LayoutAspectLine[] | null {
  if (nodes.length < 2 || nodes.some((node) => getLayoutMode(node) === "free")) return null;
  const displays = nodes.map((node) => getFlowLayoutSettings(node).display);
  if (displays.every((display) => display === "grid")) {
    const grids = nodes.map(getGridContainerSettings);
    return [
      { label: "Column tracks", status: against(grids, (a, b) => compareTrackLists(effectiveTracks(a, "columns"), effectiveTracks(b, "columns"))) },
      { label: "Row tracks", status: against(grids, (a, b) => compareTrackLists(effectiveTracks(a, "rows"), effectiveTracks(b, "rows"))) },
      { label: "Named areas", status: against(grids, (a, b) => compareGridAreas(a.areas, b.areas)) },
      { label: "Gaps", status: against(grids, (a, b) => combine([compareGaps(a.rowGap, b.rowGap), compareGaps(a.columnGap, b.columnGap)])) },
      { label: "Auto flow and implicit tracks", status: against(grids, (a, b) => exact([a.autoFlow, a.autoRows, a.autoColumns], [b.autoFlow, b.autoRows, b.autoColumns])) },
      { label: "Alignment", status: against(grids, (a, b) => exact([a.justifyItems, a.alignItems, a.justifyContent, a.alignContent], [b.justifyItems, b.alignItems, b.justifyContent, b.alignContent])) },
      { label: "Subgrid", status: against(grids, (a, b) => exact(a.subgrid, b.subgrid)) },
    ];
  }
  if (displays.every((display) => display === "flex")) {
    const flexes = nodes.map(getFlexContainerSettings);
    return [
      { label: "Direction and wrap", status: against(flexes, (a, b) => exact([a.direction, a.wrap], [b.direction, b.wrap])) },
      { label: "Alignment", status: against(flexes, (a, b) => exact([a.justifyContent, a.alignItems, a.alignContent], [b.justifyContent, b.alignItems, b.alignContent])) },
      { label: "Gaps", status: against(flexes, (a, b) => combine([compareGaps(a.rowGap, b.rowGap), compareGaps(a.columnGap, b.columnGap)])) },
    ];
  }
  return null;
}
