import type { EditorElementNode } from "@/features/editor/types/document";
import { getFlowLayoutSettings, getGridContainerSettings } from "@/features/editor/types/flowLayout";
import { getLayoutMode } from "@/features/editor/types/layout";
import { findNodeById, findParentId } from "@/features/editor/utils/findNodeById";
import { gridAreaNames } from "@/features/editor/utils/gridTemplateEditing";

/*
 * BC-17.7.C.1 (C-QA-05) — what a CSS paste wrote that is valid but not
 * (yet) resolved by its destination, said in the paste notice instead of
 * being clamped or discarded (BC-11 compatibility, B2-OD-2 inactivity):
 * - a grid item naming an area its grid doesn't define: valid CSS — the
 *   browser may create implicit lines and tracks for it, so where it lands
 *   depends on the grid (C.1.1, C1-QA-04: no exact location is promised).
 *   The name is kept exactly as written (never clamped, stripped or
 *   rewritten) and takes effect as soon as the grid defines that area;
 * - a subgrid axis on a container whose parent isn't a Flow Grid: stored,
 *   inactive (the container uses its own tracks) until it is.
 * Only destinations whose own layout records the paste changed are named.
 */

function parentOf(document: EditorElementNode, id: string): EditorElementNode | undefined {
  const parentId = findParentId(document, id);
  return parentId ? findNodeById(document, parentId) : undefined;
}

const isFlowGrid = (node: EditorElementNode | undefined) => node !== undefined && getLayoutMode(node) !== "free" && getFlowLayoutSettings(node).display === "grid";

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

/** The notice sentences (empty when nothing needs saying), leading space included. */
export function gridPlacementNotes(before: EditorElementNode, after: EditorElementNode, ids: readonly string[]): string {
  const missingAreas = new Set<string>();
  let missingCount = 0;
  let inactiveSubgrids = 0;
  for (const id of ids) {
    const node = findNodeById(after, id);
    if (!node) continue;
    const previous = findNodeById(before, id);
    const parent = parentOf(after, id);
    const area = node.gridChild?.area;
    if (area !== undefined && previous?.gridChild !== node.gridChild && isFlowGrid(parent) && parent && !gridAreaNames(getGridContainerSettings(parent).areas).includes(area)) {
      missingAreas.add(area);
      missingCount += 1;
    }
    const subgrid = node.flowLayout?.grid?.subgrid;
    if (subgrid && (subgrid.columns || subgrid.rows) && previous?.flowLayout !== node.flowLayout && getFlowLayoutSettings(node).display === "grid" && !isFlowGrid(parent)) inactiveSubgrids += 1;
  }
  const notes: string[] = [];
  if (missingCount > 0)
    notes.push(
      `${plural(missingCount, "element names a grid area", "elements name grid areas")} its grid doesn't define (${[...missingAreas].map((name) => `"${name}"`).join(", ")}). The names are kept; until the grid defines them, the browser may place these elements in implicit tracks it creates, so their position depends on the grid.`,
    );
  if (inactiveSubgrids > 0) notes.push(`Subgrid on ${plural(inactiveSubgrids, "container", "containers")} stays inactive until its parent is a Grid.`);
  return notes.length > 0 ? ` ${notes.join(" ")}` : "";
}
