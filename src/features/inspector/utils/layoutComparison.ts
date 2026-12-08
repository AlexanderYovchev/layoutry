import type { EditorElementNode } from "@/features/editor/types/document";
import { getFlowLayoutSettings, getGridContainerSettings } from "@/features/editor/types/flowLayout";
import { getLayoutMode } from "@/features/editor/types/layout";
import type { SharedValue } from "@/features/inspector/types/sharedValue";
import { resolveSharedEffective, type MeasuredStyles } from "@/features/inspector/utils/effectiveCss";
import {
  effectiveSubgrid,
  sharedLayoutValue,
  sharedStructural,
  trackStructure,
  type LayoutField,
} from "@/features/inspector/utils/layoutEffectiveValues";

/*
 * BC-17.7.C (QA-03), corrected in BC-17.7.C.1 (C-QA-01) — what a
 * multi-selection of Flex or Grid containers shares, aspect by aspect.
 * Every aspect is compared on EFFECTIVE values (layoutEffectiveValues: the
 * browser-computed values of the rendered elements, normalized), except
 * the two that are about authoring rather than rendering and say so in
 * their label: the authored track structure (sizing functions, entry ids
 * ignored) and whether a subgrid axis is active (the compiler's own rule).
 * The resolved track geometry and the authored structure are separate
 * lines. Unknown when an element can't be read, or (BC-17.7.D) when every
 * value was read but they can't be compared reliably — the line says which.
 */

export type LayoutAspectStatus = "Shared" | "Mixed" | "Unknown";

export interface LayoutAspectLine {
  label: string;
  status: LayoutAspectStatus;
  /** BC-17.7.D: for Unknown, why ("unreadable" wins when both apply). */
  unknownReason?: "unreadable" | "not-comparable";
}

export function statusOf(shared: SharedValue<unknown>): LayoutAspectStatus {
  if (shared.kind === "mixed") return "Mixed";
  if (shared.kind === "unresolved") return "Unknown";
  return "Shared";
}

/** Several fields as one aspect: any Mixed wins, then any Unknown, else Shared. */
function aspect(label: string, results: readonly SharedValue<unknown>[]): LayoutAspectLine {
  const statuses = results.map(statusOf);
  const status: LayoutAspectStatus = statuses.includes("Mixed") ? "Mixed" : statuses.includes("Unknown") ? "Unknown" : "Shared";
  if (status !== "Unknown") return { label, status };
  const unreadable = results.some((result) => result.kind === "unresolved" && result.reason !== "not-comparable");
  return { label, status, unknownReason: unreadable ? "unreadable" : "not-comparable" };
}

/**
 * Per-aspect status lines, or null when the containers aren't all Flow Flex
 * or all Flow Grid. `measured` must include the containers
 * (useRenderedStyles with LAYOUT_MEASURED_PROPERTIES).
 */
export function compareContainerLayouts(
  nodes: readonly EditorElementNode[],
  measured: MeasuredStyles | null,
): LayoutAspectLine[] | null {
  if (nodes.length < 2 || nodes.some((node) => getLayoutMode(node) === "free")) return null;
  const ids = nodes.map((node) => node.id);
  const shared = (field: LayoutField) => sharedLayoutValue(ids, field, measured);
  const displays = nodes.map((node) => getFlowLayoutSettings(node).display);
  if (displays.every((display) => display === "grid")) {
    const grids = nodes.map(getGridContainerSettings);
    return [
      aspect("Column tracks (rendered)", [shared("columnTracks")]),
      aspect("Column track structure (authored)", [sharedStructural(grids.map((grid) => trackStructure(grid, "columns")))]),
      aspect("Row tracks (rendered)", [shared("rowTracks")]),
      aspect("Row track structure (authored)", [sharedStructural(grids.map((grid) => trackStructure(grid, "rows")))]),
      aspect("Named areas", [shared("areas")]),
      aspect("Gaps", [shared("rowGap"), shared("columnGap")]),
      aspect("Auto flow and implicit tracks", [shared("autoFlow"), shared("autoRows"), shared("autoColumns")]),
      aspect("Alignment", [shared("justifyItems"), shared("alignItems"), shared("justifyContent"), shared("alignContent")]),
      aspect("Subgrid (active axes)", [resolveSharedEffective(nodes.map((node) => effectiveSubgrid(node, measured)), (value) => value)]),
    ];
  }
  if (displays.every((display) => display === "flex")) {
    return [
      aspect("Direction and wrap", [shared("flexDirection"), shared("flexWrap")]),
      aspect("Alignment", [shared("justifyContent"), shared("alignItems"), shared("alignContent")]),
      aspect("Gaps", [shared("rowGap"), shared("columnGap")]),
    ];
  }
  return null;
}
