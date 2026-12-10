"use client";

import { cn } from "@/lib/utils";
import { useStateLayoutOverrides } from "@/features/inspector/hooks/useStateLayoutOverrides";
import { inspectorFieldClassName } from "@/features/inspector/components/inspectorFieldClassName";
import { InspectorBooleanToggle } from "@/features/inspector/components/InspectorBooleanToggle";
import { InspectorGridAreasEditor } from "@/features/inspector/components/InspectorGridAreasEditor";
import { InspectorGridTrackListEditor } from "@/features/inspector/components/InspectorGridTrackListEditor";
import { InspectorGridImplicitTracksRow } from "@/features/inspector/components/InspectorGridImplicitTracksRow";
import { InspectorGapRow } from "@/features/inspector/components/InspectorGapRow";
import { InspectorPropertyRow } from "@/features/inspector/components/InspectorPropertyRow";
import { InspectorResetButton } from "@/features/inspector/components/InspectorResetButton";
import { InspectorSegmentedRow } from "@/features/inspector/components/InspectorSegmentedRow";
import { expandedTrackCount } from "@/features/editor/schemas/extendedStylingSchemas";
import {
  DEFAULT_GRID_SETTINGS,
  getFlowLayoutSettings,
  getGridContainerSettings,
  type GridContainerSettings,
  type GridItemAlignment,
  type GridTrackPreset,
  type JustifyContent,
  type AlignContent,
} from "@/features/editor/types/flowLayout";
import type { TrackList } from "@/features/editor/types/gridTracks";
import { getLayoutMode } from "@/features/editor/types/layout";
import type { EditorElementNode } from "@/features/editor/types/document";
import {
  applyGridPreset,
  GRID_LAYOUT_PRESETS,
  newTrackEntry,
  presetAsTrackList,
} from "@/features/editor/utils/gridTemplateEditing";
import {
  GRID_PLACE_CONTENT_OPTIONS,
  PLACE_ITEMS_OPTIONS,
  placeContentOption,
  placeContentValue,
  placeItemsOption,
  placeItemsValue,
} from "@/features/inspector/utils/placeAlignment";

const GRID_COLUMN_OPTIONS = ["1", "2", "3", "4"];
const GRID_ROW_OPTIONS = ["Auto", "1", "2", "3", "4"];
const PRESET_BY_LABEL: Record<string, GridTrackPreset> = { "1": 1, "2": 2, "3": 3, "4": 4 };
const ITEM_ALIGN_OPTIONS = ["Default", "Start", "Center", "End", "Stretch"];
const ITEM_ALIGN_BY_LABEL: Record<string, GridItemAlignment | undefined> = { Default: undefined, Start: "start", Center: "center", End: "end", Stretch: "stretch" };
const ITEM_ALIGN_LABEL: Record<GridItemAlignment, string> = { start: "Start", center: "Center", end: "End", stretch: "Stretch" };
const JUSTIFY_CONTENT_OPTIONS = ["Default", "Start", "Center", "End", "Space between", "Space around", "Space evenly"];
const JUSTIFY_CONTENT_BY_LABEL: Record<string, JustifyContent | undefined> = {
  Default: undefined,
  Start: "start",
  Center: "center",
  End: "end",
  "Space between": "space-between",
  "Space around": "space-around",
  "Space evenly": "space-evenly",
};
const ALIGN_CONTENT_OPTIONS = ["Default", "Start", "Center", "End", "Space between", "Space around", "Stretch"];
const ALIGN_CONTENT_BY_LABEL: Record<string, AlignContent | undefined> = {
  Default: undefined,
  Start: "start",
  Center: "center",
  End: "end",
  "Space between": "space-between",
  "Space around": "space-around",
  Stretch: "stretch",
};
const labelOf = <T extends string>(map: Record<string, T | undefined>, value: T | undefined) =>
  Object.keys(map).find((label) => map[label] === value) ?? "Default";

const TEXT_BUTTON =
  "flex h-7 items-center gap-1 rounded-md border border-zinc-200 px-2 text-left text-xs text-fg-primary transition-colors duration-150 hover:bg-zinc-100 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-blue-500 disabled:cursor-not-allowed disabled:opacity-50 dark:border-zinc-800 dark:hover:bg-zinc-800";

/** A copy without the given optional fields (an emptied template / subgrid record is removed, never stored as {}). */
function without(grid: GridContainerSettings, ...fields: (keyof GridContainerSettings)[]): GridContainerSettings {
  const next: GridContainerSettings = { ...grid };
  for (const field of fields) delete next[field];
  return next;
}

function withTemplateAxis(grid: GridContainerSettings, axis: "columns" | "rows", list: TrackList | undefined): GridContainerSettings {
  const template = { ...grid.template, [axis]: list };
  if (list === undefined) delete template[axis];
  const next = without(grid, "template");
  return template.columns || template.rows ? { ...next, template } : next;
}

/** The explicit track count of an axis when it is knowable without layout (no auto-repeat), else undefined. */
function knownTrackCount(list: TrackList | undefined, preset: GridTrackPreset | "auto"): number | undefined {
  if (list) return list.some((entry) => entry.kind === "repeat" && typeof entry.count !== "number") ? undefined : expandedTrackCount(list);
  return preset === "auto" ? undefined : preset;
}

interface InspectorGridContainerControlsProps {
  node: EditorElementNode;
  /** The container's own parent (subgrid is offered only inside a parent Grid). */
  parent: EditorElementNode | undefined;
  /**
   * The whole next record, plus the fields this control wrote ("field" or
   * "field.part" for template / subgrid axes and auto-flow parts). A fanned-
   * out multi-selection writes exactly those fields on every element, even
   * when the shown element already had the value (C.1.1, C1-QA-02).
   */
  onChange: (settings: GridContainerSettings, touched: readonly string[]) => void;
}

/**
 * BC-17.7.C — a Grid container's complete settings: presets, typed column
 * and row tracks (QA-04), named areas, auto-flow, implicit tracks, item
 * and content alignment, gaps with units, and subgrid. Every control
 * writes the WHOLE next record with one store call (one Undo step); the
 * store validates it again before mutation. The preset columns/rows stay
 * the simple path: "Customize" converts the preset into the equivalent
 * typed list (nothing moves), and resetting a template returns to the
 * preset that was kept underneath.
 */
export function InspectorGridContainerControls({ node, parent, onChange }: InspectorGridContainerControlsProps) {
  const grid = getGridContainerSettings(node);
  const parentIsGrid = parent !== undefined && getLayoutMode(parent) !== "free" && getFlowLayoutSettings(parent).display === "grid";

  // BC-17.7.E: in a state, "set" means the state sets it and a reset returns the field to Default (useStateLayoutOverrides).
  const overrides = useStateLayoutOverrides(node.id, "grid");
  const setIf = (authored: boolean, ...fields: (keyof GridContainerSettings)[]) =>
    (overrides ? overrides.has(...fields) : authored) ? "set" : "unset";
  type PresetField = "columns" | "rows" | "rowGap" | "columnGap";
  const fieldState = (field: PresetField) => setIf(grid[field] !== DEFAULT_GRID_SETTINGS[field], field);
  const fieldReset = (label: string, field: PresetField) => (
    <InspectorResetButton onReset={() => (overrides ? overrides.reset(field) : onChange({ ...grid, [field]: DEFAULT_GRID_SETTINGS[field] }, [field]))} disabled={fieldState(field) === "unset"} label={`Reset ${label}`} />
  );
  const optionalReset = (label: string, ...fields: (keyof GridContainerSettings)[]) => (
    <InspectorResetButton
      onReset={() => (overrides ? overrides.reset(...fields) : onChange(without(grid, ...fields), fields))}
      disabled={setIf(fields.some((field) => grid[field] !== undefined), ...fields) === "unset"}
      label={`Reset ${label}`}
    />
  );

  const columnCount = knownTrackCount(grid.template?.columns, grid.columns);
  const rowCount = knownTrackCount(grid.template?.rows, grid.rows);
  const areaColumns = grid.areas?.[0]?.length;
  const areaRows = grid.areas?.length;

  function axisControls(axis: "columns" | "rows") {
    const isColumns = axis === "columns";
    const label = isColumns ? "Columns" : "Rows";
    const singular = isColumns ? "Column" : "Row";
    if (grid.subgrid?.[axis] && parentIsGrid)
      return (
        <p className="px-0.5 text-[11px] text-fg-secondary">
          {label} use the parent grid&apos;s tracks (subgrid).
        </p>
      );
    const list = grid.template?.[axis];
    if (list)
      return (
        <InspectorPropertyRow
          label={`${singular} tracks`}
          variant="stack"
          state={!overrides || overrides.has(`template.${axis}`) ? "set" : "unset"}
          reset={<InspectorResetButton onReset={() => (overrides ? overrides.reset(`template.${axis}`) : onChange(withTemplateAxis(grid, axis, undefined), [`template.${axis}`]))} label={`Reset ${singular.toLowerCase()} tracks`} />}
          help={`Typed ${singular.toLowerCase()} tracks: lengths, fr, auto / min-content / max-content, minmax(), fit-content() and repeat() groups (including auto-fill and auto-fit). Reset returns to the simple ${label.toLowerCase()} choice.`}
        >
          <InspectorGridTrackListEditor key={`${node.id}-${axis}`} axis={singular} list={list} onCommit={(next) => onChange(withTemplateAxis(grid, axis, next), [`template.${axis}`])} />
        </InspectorPropertyRow>
      );
    const preset = grid[axis];
    return (
      <>
        <InspectorSegmentedRow
          label={label}
          state={fieldState(axis)}
          reset={fieldReset(label.toLowerCase(), axis)}
          options={isColumns ? GRID_COLUMN_OPTIONS : GRID_ROW_OPTIONS}
          activeOption={preset === "auto" ? "Auto" : String(preset)}
          onSelect={(option) => {
            const count = PRESET_BY_LABEL[option];
            // The count defines the axis: a grid holding a typed list for it (multi-selection) returns to the count too.
            if (isColumns && count) onChange({ ...grid, columns: count }, ["columns", "template.columns"]);
            if (!isColumns) onChange({ ...grid, rows: count ?? "auto" }, ["rows", "template.rows"]);
          }}
        />
        <button
          type="button"
          onClick={() => onChange(withTemplateAxis(grid, axis, preset === "auto" ? [newTrackEntry({ kind: "keyword", keyword: "auto" })] : presetAsTrackList(preset)), [`template.${axis}`])}
          className={TEXT_BUTTON}
        >
          Customize {singular.toLowerCase()} tracks
        </button>
      </>
    );
  }

  return (
    <>
      <label className="flex min-w-0 items-center justify-between gap-2 text-xs text-zinc-500 dark:text-zinc-400">
        Preset
        <select
          aria-label="Apply a grid preset"
          value=""
          onChange={(event) => {
            const preset = GRID_LAYOUT_PRESETS.find((entry) => entry.id === event.target.value);
            if (preset) onChange(applyGridPreset(grid, preset.id), ["columns", "rows", "template", "areas", "subgrid"]);
          }}
          className={cn(inspectorFieldClassName, "min-w-0 flex-1 px-1 text-xs")}
        >
          <option value="">Apply a preset…</option>
          {GRID_LAYOUT_PRESETS.map((preset) => (
            <option key={preset.id} value={preset.id} title={preset.description}>
              {preset.label}
            </option>
          ))}
        </select>
      </label>
      {axisControls("columns")}
      {axisControls("rows")}

      <InspectorPropertyRow
        label="Named areas"
        variant="stack"
        state={setIf(grid.areas !== undefined, "areas")}
        help="Name rectangular regions of the grid, then place items into them by name (Grid item → Area). Blank cells stay empty."
      >
        <InspectorGridAreasEditor
          key={node.id}
          areas={grid.areas}
          initialRows={rowCount ?? 2}
          initialColumns={columnCount ?? 2}
          onCommit={(areas) => onChange(areas ? { ...grid, areas } : without(grid, "areas"), ["areas"])}
        />
      </InspectorPropertyRow>
      {grid.areas && ((columnCount !== undefined && areaColumns !== columnCount) || (rowCount !== undefined && areaRows !== rowCount)) && (
        <p className="px-0.5 text-[11px] text-fg-secondary">
          The areas are {areaColumns} × {areaRows} cells; the tracks define {columnCount ?? "auto"} × {rowCount ?? "auto"}. The browser adds implicit tracks for any difference.
        </p>
      )}

      <InspectorSegmentedRow
        label="Auto flow"
        help="Where items without a position go: filling rows (default) or columns. Dense backfills earlier gaps, which can change the visual order."
        state={setIf(grid.autoFlow !== undefined, "autoFlow")}
        reset={optionalReset("auto flow", "autoFlow")}
        options={["Row", "Column"]}
        activeOption={grid.autoFlow?.direction === "column" ? "Column" : "Row"}
        onSelect={(option) => onChange({ ...grid, autoFlow: { ...grid.autoFlow, direction: option === "Column" ? "column" : "row" } }, ["autoFlow.direction"])}
      />
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="text-zinc-500 dark:text-zinc-400">Dense packing</span>
        <InspectorBooleanToggle
          label="Dense packing"
          checked={grid.autoFlow?.dense === true}
          onChange={(dense) => onChange({ ...grid, autoFlow: dense ? { direction: grid.autoFlow?.direction ?? "row", dense: true } : { direction: grid.autoFlow?.direction ?? "row" } }, ["autoFlow.dense"])}
        />
      </div>
      <InspectorGridImplicitTracksRow label="Auto rows" sizes={grid.autoRows} onChange={(autoRows) => onChange(autoRows ? { ...grid, autoRows } : without(grid, "autoRows"), ["autoRows"])} />
      <InspectorGridImplicitTracksRow label="Auto columns" sizes={grid.autoColumns} onChange={(autoColumns) => onChange(autoColumns ? { ...grid, autoColumns } : without(grid, "autoColumns"), ["autoColumns"])} />

      {/* BC-17.7.C.1 (C-QA-06): both longhands in one write; Default removes both. */}
      <InspectorSegmentedRow
        label="Place items"
        help="Sets Justify items and Align items together (CSS place-items). Shows a value only while both agree; edit them separately below."
        state={setIf(grid.justifyItems !== undefined || grid.alignItems !== undefined, "justifyItems", "alignItems")}
        reset={optionalReset("place items", "justifyItems", "alignItems")}
        options={[...PLACE_ITEMS_OPTIONS]}
        activeOption={placeItemsOption(grid.justifyItems, grid.alignItems)}
        onSelect={(option) => {
          const place = placeItemsValue(option);
          if (!place) return;
          onChange(place.value ? { ...grid, justifyItems: place.value, alignItems: place.value } : without(grid, "justifyItems", "alignItems"), ["justifyItems", "alignItems"]);
        }}
      />
      <InspectorSegmentedRow
        label="Justify items"
        help="Aligns every item inside its cell horizontally. Default stretches items to fill the cell."
        state={setIf(grid.justifyItems !== undefined, "justifyItems")}
        reset={optionalReset("justify items", "justifyItems")}
        options={ITEM_ALIGN_OPTIONS}
        activeOption={grid.justifyItems ? ITEM_ALIGN_LABEL[grid.justifyItems] : "Default"}
        onSelect={(option) => {
          const value = ITEM_ALIGN_BY_LABEL[option];
          onChange(value ? { ...grid, justifyItems: value } : without(grid, "justifyItems"), ["justifyItems"]);
        }}
      />
      <InspectorSegmentedRow
        label="Align items"
        help="Aligns every item inside its cell vertically. Default stretches items to fill the cell."
        state={setIf(grid.alignItems !== undefined, "alignItems")}
        reset={optionalReset("align items", "alignItems")}
        options={ITEM_ALIGN_OPTIONS}
        activeOption={grid.alignItems ? ITEM_ALIGN_LABEL[grid.alignItems] : "Default"}
        onSelect={(option) => {
          const value = ITEM_ALIGN_BY_LABEL[option];
          onChange(value ? { ...grid, alignItems: value } : without(grid, "alignItems"), ["alignItems"]);
        }}
      />
      <InspectorSegmentedRow
        label="Place content"
        help="Sets Justify content and Align content together (CSS place-content), with the values both accept. Shows a value only while both agree."
        state={setIf(grid.justifyContent !== undefined || grid.alignContent !== undefined, "justifyContent", "alignContent")}
        reset={optionalReset("place content", "justifyContent", "alignContent")}
        options={[...GRID_PLACE_CONTENT_OPTIONS]}
        activeOption={placeContentOption(grid.justifyContent, grid.alignContent)}
        onSelect={(option) => {
          const place = placeContentValue(option);
          if (!place) return;
          onChange(place.value ? { ...grid, justifyContent: place.value, alignContent: place.value } : without(grid, "justifyContent", "alignContent"), ["justifyContent", "alignContent"]);
        }}
      />
      <InspectorSegmentedRow
        label="Justify content"
        help="Distributes the columns when they are narrower than the grid."
        state={setIf(grid.justifyContent !== undefined, "justifyContent")}
        reset={optionalReset("justify content", "justifyContent")}
        options={JUSTIFY_CONTENT_OPTIONS}
        activeOption={labelOf(JUSTIFY_CONTENT_BY_LABEL, grid.justifyContent)}
        onSelect={(option) => {
          const value = JUSTIFY_CONTENT_BY_LABEL[option];
          onChange(value ? { ...grid, justifyContent: value } : without(grid, "justifyContent"), ["justifyContent"]);
        }}
      />
      <InspectorSegmentedRow
        label="Align content"
        help="Distributes the rows when they are shorter than the grid."
        state={setIf(grid.alignContent !== undefined, "alignContent")}
        reset={optionalReset("align content", "alignContent")}
        options={ALIGN_CONTENT_OPTIONS}
        activeOption={labelOf(ALIGN_CONTENT_BY_LABEL, grid.alignContent)}
        onSelect={(option) => {
          const value = ALIGN_CONTENT_BY_LABEL[option];
          onChange(value ? { ...grid, alignContent: value } : without(grid, "alignContent"), ["alignContent"]);
        }}
      />

      <InspectorGapRow label="Row gap" value={grid.rowGap} state={fieldState("rowGap")} reset={fieldReset("row gap", "rowGap")} onCommit={(rowGap) => onChange({ ...grid, rowGap }, ["rowGap"])} />
      <InspectorGapRow label="Column gap" value={grid.columnGap} state={fieldState("columnGap")} reset={fieldReset("column gap", "columnGap")} onCommit={(columnGap) => onChange({ ...grid, columnGap }, ["columnGap"])} />

      {parentIsGrid ? (
        <InspectorPropertyRow
          label="Subgrid"
          variant="stack"
          state={setIf(grid.subgrid !== undefined, "subgrid")}
          reset={optionalReset("subgrid", "subgrid")}
          help="Use the parent grid's own column or row tracks, so nested items line up with the outer grid. A subgrid axis replaces this grid's own tracks for that axis."
        >
          <div className="flex w-full flex-col gap-1">
            {(["columns", "rows"] as const).map((axis) => (
              <div key={axis} className="flex items-center justify-between gap-2 text-xs">
                <span className="text-zinc-500 dark:text-zinc-400">{axis === "columns" ? "Subgrid columns" : "Subgrid rows"}</span>
                <InspectorBooleanToggle
                  label={axis === "columns" ? "Subgrid columns" : "Subgrid rows"}
                  checked={grid.subgrid?.[axis] === true}
                  onChange={(on) => {
                    // One owner per longhand (A1-2): a subgrid axis takes over that axis's template.
                    const base = on ? withTemplateAxis(grid, axis, undefined) : grid;
                    const subgrid: NonNullable<GridContainerSettings["subgrid"]> = { ...base.subgrid };
                    if (on) subgrid[axis] = true;
                    else delete subgrid[axis];
                    const rest = without(base, "subgrid");
                    onChange(subgrid.columns || subgrid.rows ? { ...rest, subgrid } : rest, on ? [`subgrid.${axis}`, `template.${axis}`] : [`subgrid.${axis}`]);
                  }}
                />
              </div>
            ))}
          </div>
        </InspectorPropertyRow>
      ) : (
        grid.subgrid && (
          <p className="px-0.5 text-[11px] text-fg-secondary">
            Subgrid is saved but inactive: this container&apos;s parent isn&apos;t a Grid, so its own tracks are used. It applies again when the parent becomes a Grid.
          </p>
        )
      )}
    </>
  );
}
