"use client";

import { cn } from "@/lib/utils";
import { inspectorFieldClassName } from "@/features/inspector/components/inspectorFieldClassName";
import { InspectorBulkGridStructureRows } from "@/features/inspector/components/InspectorBulkGridStructureRows";
import { InspectorBulkNumberField } from "@/features/inspector/components/InspectorBulkNumberField";
import { InspectorEffectiveSegmentedRow } from "@/features/inspector/components/InspectorEffectiveSegmentedRow";
import type { MixedSectionAction } from "@/features/inspector/components/InspectorMixedSectionPanel";
import { InspectorPropertyRow } from "@/features/inspector/components/InspectorPropertyRow";
import { InspectorSection } from "@/features/inspector/components/InspectorSection";
import { InspectorSegmentedRow } from "@/features/inspector/components/InspectorSegmentedRow";
import { gridPresetPatch, type LayoutRecordPatch } from "@/features/editor/commands/layoutPatchCommands";
import { useEditorStore } from "@/features/editor/stores/useEditorStore";
import type { EditorElementNode } from "@/features/editor/types/document";
import {
  getFlexContainerSettings,
  getFlowLayoutSettings,
  getGridContainerSettings,
  type FlexContainerSettings,
  type GridContainerSettings,
} from "@/features/editor/types/flowLayout";
import { GRID_LAYOUT_PRESETS } from "@/features/editor/utils/gridTemplateEditing";
import type { SharedValue } from "@/features/inspector/types/sharedValue";
import type { MeasuredStyles } from "@/features/inspector/utils/effectiveCss";
import { pxFieldValue } from "@/features/inspector/utils/effectiveCss";
import { compareContainerLayouts } from "@/features/inspector/utils/layoutComparison";
import { sharedLayoutValue, type LayoutField } from "@/features/inspector/utils/layoutEffectiveValues";
import {
  FLEX_PLACE_CONTENT_OPTIONS,
  GRID_PLACE_CONTENT_OPTIONS,
  PLACE_ITEMS_OPTIONS,
  placeContentValue,
  placeItemsValue,
  placeOptionOfEffective,
} from "@/features/inspector/utils/placeAlignment";

const ACTION_CLASS_NAME =
  "h-7 rounded-md border border-zinc-200 px-2 text-left text-xs text-fg-primary transition-colors duration-150 hover:bg-zinc-100 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-blue-500 disabled:cursor-not-allowed disabled:opacity-50 dark:border-zinc-800 dark:hover:bg-zinc-800";

const ITEM_LABEL: Readonly<Record<string, string>> = { start: "Start", center: "Center", end: "End", stretch: "Stretch" };
const CONTENT_LABEL: Readonly<Record<string, string>> = {
  start: "Start",
  center: "Center",
  end: "End",
  "space-between": "Space between",
  "space-around": "Space around",
  "space-evenly": "Space evenly",
  stretch: "Stretch",
};
const ITEM_OPTIONS = ["Default", "Start", "Center", "End", "Stretch"] as const;
const GRID_JUSTIFY_CONTENT_OPTIONS = ["Default", "Start", "Center", "End", "Space between", "Space around", "Space evenly"] as const;
const ALIGN_CONTENT_OPTIONS = ["Default", "Start", "Center", "End", "Space between", "Space around", "Stretch"] as const;
const FLEX_JUSTIFY_OPTIONS = ["Start", "Center", "End", "Space between", "Space around", "Space evenly"] as const;
const FLEX_ALIGN_OPTIONS = ["Start", "Center", "End", "Stretch"] as const;
const CONTENT_VALUE: Readonly<Record<string, "start" | "center" | "end" | "space-between" | "space-around" | "space-evenly" | "stretch" | undefined>> = {
  Default: undefined,
  Start: "start",
  Center: "center",
  End: "end",
  "Space between": "space-between",
  "Space around": "space-around",
  "Space evenly": "space-evenly",
  Stretch: "stretch",
};

/** A shared px value for a px field, or the shared state as is. */
function asPx(shared: SharedValue<string>): SharedValue<number> {
  if (shared.kind !== "same") return shared;
  const value = pxFieldValue(shared.value);
  return value === undefined ? { kind: "same-other", label: shared.value } : { kind: "same", value };
}

interface InspectorBulkLayoutSectionProps {
  /** Flow containers that are all Grid or all Flex. */
  nodes: readonly EditorElementNode[];
  parents: readonly (EditorElementNode | undefined)[];
  measured: MeasuredStyles | null;
  actions: readonly MixedSectionAction[];
}

/**
 * BC-17.7.C.1 (C-QA-01/02) — Content Layout for a multi-selection of Grid
 * (or Flex) containers whose layouts differ. Every row shows the
 * selection's EFFECTIVE value (Shared, Mixed or Unknown) and edits only its
 * own setting on every container (per-field patch, validated for every
 * container first, one Undo step); every other setting — and the
 * containers' own track lists, areas and gaps — is kept. The comparison
 * list at the top reports resolved track geometry and the authored
 * structure side by side. C.1.1 (C1-QA-02): the structured settings — typed
 * track lists, implicit track sizes, named areas and subgrid axes — have
 * bulk rows too (InspectorBulkGridStructureRows); "Use … on all" remains
 * the explicit whole-layout operation.
 */
export function InspectorBulkLayoutSection({ nodes, parents, measured, actions }: InspectorBulkLayoutSectionProps) {
  const ids = nodes.map((node) => node.id);
  const setPatch = useEditorStore((state) => state.setElementsLayoutPatch);
  const lines = compareContainerLayouts(nodes, measured);
  const shared = (field: LayoutField) => sharedLayoutValue(ids, field, measured);
  const isGrid = getFlowLayoutSettings(nodes[0]).display === "grid";

  return (
    <InspectorSection label="Content Layout" cssGroup="layout">
      <div className="flex flex-col gap-1.5">
        <p className="px-0.5 text-[11px] text-fg-secondary">
          {/* BC-17.7.D.1 (D-QA-02): identical records with an Unknown aspect land here too — Mixed only for a known difference. */}
          {lines && !lines.some((line) => line.status === "Mixed") && lines.some((line) => line.status === "Unknown") ? (
            <>
              <span className="font-medium text-fg-primary">Unknown.</span> It can&apos;t be established that the selected containers lay out their content the
              same way. Each setting below changes only itself, on every container; the rest of each layout stays as it is.
            </>
          ) : (
            <>
              <span className="font-medium text-fg-primary">Mixed.</span> The selected containers lay out their content differently. Each setting below changes
              only itself, on every container; the rest of each layout stays as it is.
            </>
          )}
        </p>
        {lines && (
          <ul aria-label="Layout comparison" className="px-0.5 text-[11px] text-fg-secondary">
            {lines.map((line) => (
              <li key={line.label}>
                {line.label}: <span className="font-medium text-fg-primary">{line.status}</span>
              </li>
            ))}
          </ul>
        )}
        {lines?.some((line) => line.unknownReason === "unreadable") && (
          <p className="px-0.5 text-[11px] text-fg-secondary">Unknown: some selected containers aren&apos;t rendered (or can&apos;t be measured in this state), so their values can&apos;t be compared.</p>
        )}
        {/* BC-17.7.D: every container was read, but a value depends on each container in a way that can't be compared (e.g. a percentage row gap). */}
        {lines?.some((line) => line.unknownReason === "not-comparable") && (
          <p className="px-0.5 text-[11px] text-fg-secondary">
            Unknown: every container was read, but some values depend on each container&apos;s own size in ways that can&apos;t be compared reliably (for example a
            percentage row gap), so it&apos;s unknown whether they render the same.
          </p>
        )}
      </div>
      {isGrid ? (
        <GridRows nodes={nodes} parents={parents} shared={shared} write={(patch) => setPatch(ids, { kind: "gridContainer", patch })} />
      ) : (
        <FlexRows nodes={nodes} shared={shared} write={(patch) => setPatch(ids, { kind: "flexContainer", patch })} />
      )}
      <div className="flex flex-col gap-1.5">
        {actions.map((action) => (
          <button key={action.label} type="button" onClick={action.onSelect} disabled={action.disabled} className={ACTION_CLASS_NAME}>
            {action.label}
          </button>
        ))}
      </div>
    </InspectorSection>
  );
}

interface RowsProps<T> {
  nodes: readonly EditorElementNode[];
  shared: (field: LayoutField) => SharedValue<string>;
  write: (patch: LayoutRecordPatch<T>) => void;
}

/** The preset count every container's axis uses, as an option label ("" when any axis is typed, a subgrid, or the counts differ). */
function presetOption(grids: readonly GridContainerSettings[], axis: "columns" | "rows"): string {
  const labels = grids.map((grid) => (grid.template?.[axis] || grid.subgrid?.[axis] ? "" : grid[axis] === "auto" ? "Auto" : String(grid[axis])));
  return labels.every((label) => label === labels[0]) ? labels[0] : "";
}

function GridRows({ nodes, parents, shared, write }: RowsProps<GridContainerSettings> & { parents: readonly (EditorElementNode | undefined)[] }) {
  const grids = nodes.map(getGridContainerSettings);
  const authored = (...fields: (keyof GridContainerSettings)[]) => grids.some((grid) => fields.some((field) => grid[field] !== undefined));
  const justifyItems = shared("justifyItems");
  const alignItems = shared("alignItems");
  const justifyContent = shared("justifyContent");
  const alignContent = shared("alignContent");
  const autoFlow = shared("autoFlow");
  const sameOf = (value: SharedValue<string>) => (value.kind === "same" ? value.value : undefined);
  const placeItems = placeOptionOfEffective(sameOf(justifyItems), sameOf(alignItems), "items");
  const placeContent = placeOptionOfEffective(sameOf(justifyContent), sameOf(alignContent), "content");
  const itemPatch = (field: "justifyItems" | "alignItems", option: string) => {
    const place = placeItemsValue(option);
    if (place) write(place.value ? { set: { [field]: place.value } } : { remove: [field] });
  };
  const contentPatch = (field: "justifyContent" | "alignContent", option: string) => {
    if (!Object.hasOwn(CONTENT_VALUE, option)) return;
    const value = CONTENT_VALUE[option];
    if (value === undefined) write({ remove: [field] });
    else if (field === "justifyContent" && value !== "stretch") write({ set: { justifyContent: value } });
    else if (field === "alignContent" && value !== "space-evenly") write({ set: { alignContent: value } });
  };

  return (
    <>
      <InspectorPropertyRow label="Preset" help="Replaces each grid's track structure (tracks, named areas, subgrid) with the preset; each grid keeps its own gaps, flow and alignment. One Undo step.">
        <select
          aria-label="Apply a grid preset to all"
          value=""
          onChange={(event) => {
            const preset = GRID_LAYOUT_PRESETS.find((entry) => entry.id === event.target.value);
            if (preset) write(gridPresetPatch(preset.id));
          }}
          className={cn(inspectorFieldClassName, "min-w-0 flex-1 px-1 text-xs")}
        >
          <option value="">Choose a preset…</option>
          {GRID_LAYOUT_PRESETS.map((preset) => (
            <option key={preset.id} value={preset.id} title={preset.description}>
              {preset.label}
            </option>
          ))}
        </select>
      </InspectorPropertyRow>
      <InspectorSegmentedRow
        label="Columns"
        help="Sets every grid's columns to equal columns (its own typed column tracks are replaced). Active only while every grid already uses the same count."
        options={["1", "2", "3", "4"]}
        activeOption={presetOption(grids, "columns")}
        state={presetOption(grids, "columns") === "" ? "mixed" : "unset"}
        onSelect={(option) => {
          const count = Number(option);
          if (count === 1 || count === 2 || count === 3 || count === 4) write({ set: { columns: count, template: { columns: undefined } } });
        }}
      />
      <InspectorSegmentedRow
        label="Rows"
        help="Sets every grid's rows to Auto or equal rows (its own typed row tracks are replaced)."
        options={["Auto", "1", "2", "3", "4"]}
        activeOption={presetOption(grids, "rows")}
        state={presetOption(grids, "rows") === "" ? "mixed" : "unset"}
        onSelect={(option) => {
          const count = option === "Auto" ? "auto" : Number(option);
          if (count === "auto" || count === 1 || count === 2 || count === 3 || count === 4) write({ set: { rows: count, template: { rows: undefined } } });
        }}
      />
      <InspectorBulkGridStructureRows nodes={nodes} parents={parents} write={write} />
      <InspectorSegmentedRow
        label="Place items"
        help="Sets Justify items and Align items together (CSS place-items) on every grid."
        options={[...PLACE_ITEMS_OPTIONS]}
        activeOption={placeItems}
        state={placeItems === "" && (justifyItems.kind === "mixed" || alignItems.kind === "mixed") ? "mixed" : authored("justifyItems", "alignItems") ? "set" : "unset"}
        onSelect={(option) => {
          const place = placeItemsValue(option);
          if (place) write(place.value ? { set: { justifyItems: place.value, alignItems: place.value } } : { remove: ["justifyItems", "alignItems"] });
        }}
      />
      <InspectorEffectiveSegmentedRow label="Justify items" options={ITEM_OPTIONS} shared={justifyItems} optionOf={(value) => ITEM_LABEL[value]} authored={authored("justifyItems")} onSelect={(option) => itemPatch("justifyItems", option)} />
      <InspectorEffectiveSegmentedRow label="Align items" options={ITEM_OPTIONS} shared={alignItems} optionOf={(value) => ITEM_LABEL[value]} authored={authored("alignItems")} onSelect={(option) => itemPatch("alignItems", option)} />
      <InspectorSegmentedRow
        label="Place content"
        help="Sets Justify content and Align content together (CSS place-content) on every grid."
        options={[...GRID_PLACE_CONTENT_OPTIONS]}
        activeOption={placeContent}
        state={placeContent === "" && (justifyContent.kind === "mixed" || alignContent.kind === "mixed") ? "mixed" : authored("justifyContent", "alignContent") ? "set" : "unset"}
        onSelect={(option) => {
          const place = placeContentValue(option);
          if (place) write(place.value ? { set: { justifyContent: place.value, alignContent: place.value } } : { remove: ["justifyContent", "alignContent"] });
        }}
      />
      <InspectorEffectiveSegmentedRow
        label="Justify content"
        options={GRID_JUSTIFY_CONTENT_OPTIONS}
        shared={justifyContent}
        // Grid's default (normal) behaves as stretch; justify-content has no Stretch option, so that is Default.
        optionOf={(value) => (value === "stretch" ? "Default" : CONTENT_LABEL[value])}
        authored={authored("justifyContent")}
        onSelect={(option) => contentPatch("justifyContent", option)}
      />
      <InspectorEffectiveSegmentedRow
        label="Align content"
        options={ALIGN_CONTENT_OPTIONS}
        shared={alignContent}
        optionOf={(value) => CONTENT_LABEL[value]}
        authored={authored("alignContent")}
        onSelect={(option) => contentPatch("alignContent", option)}
      />
      <InspectorEffectiveSegmentedRow
        label="Auto flow"
        options={["Row", "Column"]}
        shared={autoFlow}
        optionOf={(value) => (value.startsWith("column") ? "Column" : "Row")}
        authored={authored("autoFlow")}
        // Only the direction: each grid keeps its own Dense packing (auto-flow merges per part).
        onSelect={(option) => write({ set: { autoFlow: { direction: option === "Column" ? "column" : "row" } } })}
      />
      <InspectorEffectiveSegmentedRow
        label="Dense packing"
        options={["Off", "On"]}
        shared={autoFlow}
        optionOf={(value) => (value.endsWith("dense") ? "On" : "Off")}
        authored={authored("autoFlow")}
        // Only Dense packing: each grid keeps its own direction.
        onSelect={(option) => write({ set: { autoFlow: { dense: option === "On" ? true : undefined } } })}
      />
      <GapRows shared={shared} onCommit={(field, value) => write({ set: { [field]: value } })} />
    </>
  );
}

function FlexRows({ nodes, shared, write }: RowsProps<FlexContainerSettings>) {
  const flexes = nodes.map(getFlexContainerSettings);
  const authored = (field: keyof FlexContainerSettings) => nodes.some((node) => node.flowLayout?.flex?.[field] !== undefined);
  const wrap = shared("flexWrap");
  const justifyContent = shared("justifyContent");
  const alignContent = shared("alignContent");
  const placeContent = placeOptionOfEffective(justifyContent.kind === "same" ? justifyContent.value : undefined, alignContent.kind === "same" ? alignContent.value : undefined, "content");
  return (
    <>
      <InspectorEffectiveSegmentedRow
        label="Direction"
        options={["Row", "Column"]}
        shared={shared("flexDirection")}
        optionOf={(value) => (value === "column" ? "Column" : value === "row" ? "Row" : undefined)}
        authored={authored("direction")}
        onSelect={(option) => write({ set: { direction: option === "Column" ? "column" : "row" } })}
      />
      <InspectorEffectiveSegmentedRow
        label="Wrap"
        options={["No wrap", "Wrap"]}
        shared={wrap}
        optionOf={(value) => (value === "wrap" ? "Wrap" : value === "nowrap" ? "No wrap" : undefined)}
        authored={authored("wrap")}
        onSelect={(option) => write({ set: { wrap: option === "Wrap" ? "wrap" : "nowrap" } })}
      />
      {/* Place content needs several lines (align-content): offered while every container wraps. */}
      {wrap.kind === "same" && wrap.value === "wrap" && flexes.every((flex) => flex.wrap === "wrap") && (
        <InspectorSegmentedRow
          label="Place content"
          help="Sets Justify content and Align content together (CSS place-content) on every container."
          options={[...FLEX_PLACE_CONTENT_OPTIONS]}
          activeOption={placeContent}
          state={placeContent === "" && (justifyContent.kind === "mixed" || alignContent.kind === "mixed") ? "mixed" : "set"}
          onSelect={(option) => {
            const place = placeContentValue(option);
            if (place?.value) write({ set: { justifyContent: place.value, alignContent: place.value } });
          }}
        />
      )}
      <InspectorEffectiveSegmentedRow
        label="Justify content"
        options={FLEX_JUSTIFY_OPTIONS}
        shared={justifyContent}
        optionOf={(value) => CONTENT_LABEL[value]}
        authored={authored("justifyContent")}
        onSelect={(option) => {
          const value = CONTENT_VALUE[option];
          if (value !== undefined && value !== "stretch") write({ set: { justifyContent: value } });
        }}
      />
      <InspectorEffectiveSegmentedRow
        label="Align items"
        options={FLEX_ALIGN_OPTIONS}
        shared={shared("alignItems")}
        optionOf={(value) => ITEM_LABEL[value]}
        authored={authored("alignItems")}
        onSelect={(option) => {
          const place = placeItemsValue(option);
          if (place?.value) write({ set: { alignItems: place.value } });
        }}
      />
      <InspectorEffectiveSegmentedRow
        label="Align content"
        options={ALIGN_CONTENT_OPTIONS}
        shared={alignContent}
        optionOf={(value) => CONTENT_LABEL[value]}
        authored={authored("alignContent")}
        onSelect={(option) => {
          if (!Object.hasOwn(CONTENT_VALUE, option)) return;
          const value = CONTENT_VALUE[option];
          if (value === undefined) write({ remove: ["alignContent"] });
          else if (value !== "space-evenly") write({ set: { alignContent: value } });
        }}
      />
      <GapRows shared={shared} onCommit={(field, value) => write({ set: { [field]: value } })} />
    </>
  );
}

/** Row and column gap in px: the shared effective gap (units and percentages resolved by the browser); typing sets that px gap on every container. */
function GapRows({ shared, onCommit }: { shared: (field: LayoutField) => SharedValue<string>; onCommit: (field: "rowGap" | "columnGap", value: number) => void }) {
  return (
    <>
      {(
        [
          ["rowGap", "Row gap (px)"],
          ["columnGap", "Column gap (px)"],
        ] as const
      ).map(([field, label]) => (
        <InspectorPropertyRow key={field} label={label} state={shared(field).kind === "mixed" ? "mixed" : "unset"}>
          <InspectorBulkNumberField ariaLabel={label} shared={asPx(shared(field))} min={0} max={10000} onCommit={(value) => onCommit(field, value)} />
        </InspectorPropertyRow>
      ))}
    </>
  );
}
