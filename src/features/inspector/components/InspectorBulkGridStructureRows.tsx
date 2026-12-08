"use client";

import { InspectorBulkStructuredRow } from "@/features/inspector/components/InspectorBulkStructuredRow";
import { InspectorGridAreasEditor } from "@/features/inspector/components/InspectorGridAreasEditor";
import { InspectorGridImplicitTracksList } from "@/features/inspector/components/InspectorGridImplicitTracksRow";
import { InspectorGridTrackListEditor } from "@/features/inspector/components/InspectorGridTrackListEditor";
import { InspectorResetButton } from "@/features/inspector/components/InspectorResetButton";
import { InspectorSegmentedRow } from "@/features/inspector/components/InspectorSegmentedRow";
import type { LayoutRecordPatch } from "@/features/editor/commands/layoutPatchCommands";
import type { EditorElementNode } from "@/features/editor/types/document";
import { getFlowLayoutSettings, getGridContainerSettings, type GridContainerSettings } from "@/features/editor/types/flowLayout";
import type { GridAreas, TrackList, TrackSize } from "@/features/editor/types/gridTracks";
import { getLayoutMode } from "@/features/editor/types/layout";
import { newTrackEntry, presetAsTrackList } from "@/features/editor/utils/gridTemplateEditing";

const TEXT_BUTTON =
  "flex h-7 items-center gap-1 rounded-md border border-zinc-200 px-2 text-left text-xs text-fg-primary transition-colors duration-150 hover:bg-zinc-100 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-blue-500 disabled:cursor-not-allowed disabled:opacity-50 dark:border-zinc-800 dark:hover:bg-zinc-800";

type Axis = "columns" | "rows";

/** An authored value's structure as text: object keys sorted, entry ids ignored (ids are identity, not layout). */
export function structureKey(value: unknown): string {
  if (value === undefined) return "-";
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(structureKey).join(",")}]`;
  const entries = Object.entries(value)
    .filter(([key, child]) => key !== "id" && child !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([key, child]) => `${JSON.stringify(key)}:${structureKey(child)}`).join(",")}}`;
}

/** Every key equal (an empty selection never counts as shared). */
function allEqual(keys: readonly string[]): boolean {
  return keys.length > 0 && keys.every((key) => key === keys[0]);
}

/** The axis as an editable typed list: its own list, or the preset written as the equivalent tracks (nothing moves). */
function editableTracks(grid: GridContainerSettings, axis: Axis): TrackList {
  const own = grid.template?.[axis];
  if (own) return own;
  const preset = grid[axis];
  return preset === "auto" ? [newTrackEntry({ kind: "keyword", keyword: "auto" })] : presetAsTrackList(preset);
}

function templatePatch(axis: Axis, list: TrackList | undefined): LayoutRecordPatch<GridContainerSettings> {
  return { set: { template: axis === "columns" ? { columns: list } : { rows: list } } };
}

function parentIsGrid(parent: EditorElementNode | undefined): boolean {
  return parent !== undefined && getLayoutMode(parent) !== "free" && getFlowLayoutSettings(parent).display === "grid";
}

interface InspectorBulkGridStructureRowsProps {
  nodes: readonly EditorElementNode[];
  parents: readonly (EditorElementNode | undefined)[];
  write: (patch: LayoutRecordPatch<GridContainerSettings>) => void;
}

/**
 * BC-17.7.C.1.1 (C1-QA-02) — the structured Grid settings on a multi-
 * selection, with the single-selection editors: typed column/row track
 * lists, implicit track sizes (Auto rows / Auto columns), named areas and
 * subgrid per axis. Shared structure → edit it on every grid. Different
 * structure → Mixed, plus an explicit action that seeds the editor from the
 * first selected grid and says the first change replaces that one setting
 * on every grid (InspectorBulkStructuredRow). Every write is one per-field
 * patch (template per axis, autoRows/autoColumns, areas, subgrid per axis):
 * each grid keeps all its other settings; the store validates every grid
 * first and refuses the whole edit if one would be invalid.
 */
export function InspectorBulkGridStructureRows({ nodes, parents, write }: InspectorBulkGridStructureRowsProps) {
  const grids = nodes.map(getGridContainerSettings);
  const primary = grids[0];
  const selectionKey = nodes.map((node) => node.id).join(" ");
  if (!primary) return null;
  const everyParentIsGrid = parents.every(parentIsGrid);

  function trackRow(axis: Axis) {
    const singular = axis === "columns" ? "Column" : "Row";
    const lower = singular.toLowerCase();
    const keys = grids.map((grid) => (grid.template?.[axis] ? structureKey(grid.template[axis]) : `preset:${grid[axis]}`));
    const allTyped = grids.every((grid) => grid.template?.[axis] !== undefined);
    const subgridded = grids.some((grid) => grid.subgrid?.[axis]);
    const help = `The ${lower} tracks of every selected grid (typed lists: lengths, fr, keywords, minmax(), fit-content() and repeat() groups). A change replaces only the ${lower} tracks; each grid keeps its ${axis === "columns" ? "rows" : "columns"}, areas, gaps, flow and alignment. One Undo step.`;
    if (allEqual(keys) && !allTyped && !subgridded)
      // Every grid uses the same count: the Columns/Rows row edits it; converting is explicit and moves nothing.
      return (
        <button type="button" onClick={() => write(templatePatch(axis, editableTracks(primary, axis)))} className={TEXT_BUTTON}>
          Customize {lower} tracks on every grid
        </button>
      );
    return (
      <InspectorBulkStructuredRow
        label={`${singular} tracks`}
        help={help}
        shared={allEqual(keys) && allTyped}
        authored
        selectionKey={`${selectionKey} ${axis}`}
        mixedSummary={`The grids have different ${lower} tracks.`}
        replaceLabel={`Set the same ${lower} tracks on every grid…`}
        replaceNote={`Starts from the first selected grid's ${lower} tracks. Your first change replaces the ${lower} tracks of every selected grid; their other settings stay.`}
        unavailable={subgridded ? `A selected grid takes its ${axis} from its parent (subgrid). Turn Subgrid ${axis} off on every grid to edit their ${lower} tracks here.` : undefined}
        reset={<InspectorResetButton onReset={() => write(templatePatch(axis, undefined))} label={`Reset ${lower} tracks on every grid`} />}
      >
        <InspectorGridTrackListEditor key={`${selectionKey}-${axis}-${keys[0]}`} axis={singular} list={editableTracks(primary, axis)} onCommit={(list) => write(templatePatch(axis, list))} />
      </InspectorBulkStructuredRow>
    );
  }

  function implicitRow(field: "autoRows" | "autoColumns", label: string) {
    const keys = grids.map((grid) => structureKey(grid[field]));
    const writeSizes = (sizes: TrackSize[] | undefined) => write(sizes ? { set: { [field]: sizes } } : { remove: [field] });
    const authored = grids.some((grid) => grid[field] !== undefined);
    return (
      <InspectorBulkStructuredRow
        label={label}
        help={`The size of tracks the browser adds outside the explicit grid, on every selected grid. Several sizes repeat in order. A change replaces only ${label.toLowerCase()}. One Undo step.`}
        shared={allEqual(keys)}
        authored={authored}
        selectionKey={`${selectionKey} ${field}`}
        mixedSummary={`The grids have different ${label.toLowerCase()} sizes.`}
        replaceLabel={`Set the same ${label.toLowerCase()} on every grid…`}
        replaceNote={`Starts from the first selected grid's ${label.toLowerCase()}. Your first change replaces ${label.toLowerCase()} on every selected grid; their other settings stay.`}
        reset={<InspectorResetButton onReset={() => writeSizes(undefined)} disabled={!authored} label={`Reset ${label.toLowerCase()} on every grid`} />}
      >
        <InspectorGridImplicitTracksList label={label} sizes={primary[field]} onChange={writeSizes} />
      </InspectorBulkStructuredRow>
    );
  }

  const areaKeys = grids.map((grid) => structureKey(grid.areas));
  const writeAreas = (areas: GridAreas | undefined) => write(areas ? { set: { areas } } : { remove: ["areas"] });
  const anyAreas = grids.some((grid) => grid.areas !== undefined);
  const seedRows = typeof primary.rows === "number" && !primary.template?.rows ? primary.rows : 2;
  const seedColumns = typeof primary.columns === "number" && !primary.template?.columns ? primary.columns : 2;
  const anySubgrid = grids.some((grid) => grid.subgrid !== undefined);

  return (
    <>
      {trackRow("columns")}
      {trackRow("rows")}
      <InspectorBulkStructuredRow
        label="Named areas"
        help="Named rectangular regions on every selected grid; items are placed into them by name. A change replaces only the areas; each grid keeps its tracks, gaps and alignment. One Undo step."
        shared={allEqual(areaKeys)}
        authored={anyAreas}
        selectionKey={`${selectionKey} areas`}
        mixedSummary="The grids have different named areas."
        replaceLabel="Set the same named areas on every grid…"
        replaceNote="Starts from the first selected grid's areas. Your first change replaces the named areas of every selected grid; their other settings stay."
      >
        <InspectorGridAreasEditor key={`${selectionKey}-${areaKeys[0]}`} areas={primary.areas} initialRows={seedRows} initialColumns={seedColumns} onCommit={writeAreas} />
      </InspectorBulkStructuredRow>
      {implicitRow("autoRows", "Auto rows")}
      {implicitRow("autoColumns", "Auto columns")}
      {everyParentIsGrid
        ? (["columns", "rows"] as const).map((axis) => {
            const label = axis === "columns" ? "Subgrid columns" : "Subgrid rows";
            const on = grids.map((grid) => grid.subgrid?.[axis] === true);
            const same = on.every((value) => value === on[0]);
            return (
              <InspectorSegmentedRow
                key={axis}
                label={label}
                help={`Every selected grid uses its parent grid's ${axis} (subgrid). On replaces each grid's own ${axis === "columns" ? "column" : "row"} tracks; Off returns to them. Nothing else changes.`}
                options={["Off", "On"]}
                activeOption={same ? (on[0] ? "On" : "Off") : ""}
                state={same ? (on[0] ? "set" : "unset") : "mixed"}
                onSelect={(option) =>
                  write(
                    option === "On"
                      ? { set: { subgrid: axis === "columns" ? { columns: true } : { rows: true }, template: axis === "columns" ? { columns: undefined } : { rows: undefined } } }
                      : { set: { subgrid: axis === "columns" ? { columns: undefined } : { rows: undefined } } },
                  )
                }
              />
            );
          })
        : anySubgrid && (
            <p className="px-0.5 text-[11px] text-fg-secondary">
              Subgrid is saved on a selected grid but can be edited for the selection only while every selected grid sits inside a parent Grid.
            </p>
          )}
    </>
  );
}
