"use client";

import { cn } from "@/lib/utils";
import { inspectorFieldClassName } from "@/features/inspector/components/inspectorFieldClassName";
import { InspectorBulkFlexBasisRows } from "@/features/inspector/components/InspectorBulkFlexBasisRows";
import { InspectorBulkGridLineRows } from "@/features/inspector/components/InspectorBulkGridLineRows";
import { InspectorBulkNumberField } from "@/features/inspector/components/InspectorBulkNumberField";
import { InspectorEffectiveSegmentedRow } from "@/features/inspector/components/InspectorEffectiveSegmentedRow";
import type { MixedSectionAction } from "@/features/inspector/components/InspectorMixedSectionPanel";
import { InspectorPropertyRow } from "@/features/inspector/components/InspectorPropertyRow";
import { InspectorSection } from "@/features/inspector/components/InspectorSection";
import { InspectorSegmentedRow } from "@/features/inspector/components/InspectorSegmentedRow";
import { InspectorSharedValueNote } from "@/features/inspector/components/InspectorSharedValueNote";
import { useEditorStore } from "@/features/editor/stores/useEditorStore";
import type { EditorElementNode } from "@/features/editor/types/document";
import { getGridContainerSettings, type FlexChildSettings, type GridChildSettings } from "@/features/editor/types/flowLayout";
import { gridAreaNames } from "@/features/editor/utils/gridTemplateEditing";
import type { SharedValue } from "@/features/inspector/types/sharedValue";
import type { MeasuredStyles } from "@/features/inspector/utils/effectiveCss";
import { sharedLayoutValue, type LayoutField } from "@/features/inspector/utils/layoutEffectiveValues";
import { PLACE_ITEMS_OPTIONS, placeItemsValue, placeOptionOfEffective } from "@/features/inspector/utils/placeAlignment";

const ACTION_CLASS_NAME =
  "h-7 rounded-md border border-zinc-200 px-2 text-left text-xs text-fg-primary transition-colors duration-150 hover:bg-zinc-100 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-blue-500 disabled:cursor-not-allowed disabled:opacity-50 dark:border-zinc-800 dark:hover:bg-zinc-800";
const ALIGN_LABEL: Readonly<Record<string, string>> = { start: "Start", center: "Center", end: "End", stretch: "Stretch" };
const SELF_OPTIONS = ["Default", "Start", "Center", "End", "Stretch"] as const;
const FLEX_SELF_OPTIONS = ["Auto", "Start", "Center", "End", "Stretch"] as const;
const ORDER_LIMIT = 1000;
const FACTOR_LIMIT = 1000;

/** A shared numeric effective value for a number field. */
function asNumber(shared: SharedValue<string>): SharedValue<number> {
  if (shared.kind !== "same") return shared;
  const value = Number(shared.value);
  return Number.isFinite(value) ? { kind: "same", value } : { kind: "same-other", label: shared.value };
}

interface InspectorBulkLayoutItemSectionProps {
  kind: "grid" | "flex";
  nodes: readonly EditorElementNode[];
  parents: readonly (EditorElementNode | undefined)[];
  measured: MeasuredStyles | null;
  actions: readonly MixedSectionAction[];
}

const ITEM_FIELDS: Readonly<Record<"grid" | "flex", readonly LayoutField[]>> = {
  flex: ["flexGrow", "flexShrink", "flexBasis", "alignSelf", "order"],
  grid: ["columnStart", "columnEnd", "rowStart", "rowEnd", "justifySelf", "alignSelf", "order"],
};

/**
 * BC-17.7.C.1 (C-QA-01/02) — Grid item / Flex item settings for a
 * multi-selection whose placements differ. Each row shows the EFFECTIVE
 * value (self alignment "auto" resolved to the parent's items alignment,
 * the parent measured in the same pass) and writes only its own field on
 * every element, merged into each element's own record (a grid item is
 * still clamped to its own grid). The explicit "Use … on all" / "Reset …"
 * operations stay whole-record. C.1.1 (C1-QA-02): start/end lines and spans
 * per axis (InspectorBulkGridLineRows) and the flex Basis
 * (InspectorBulkFlexBasisRows) have bulk rows too.
 */
export function InspectorBulkLayoutItemSection({ kind, nodes, parents, measured, actions }: InspectorBulkLayoutItemSectionProps) {
  const ids = nodes.map((node) => node.id);
  const parentIds = parents.map((parent) => parent?.id);
  const shared = (field: LayoutField) => sharedLayoutValue(ids, field, measured, parentIds);
  const setPatch = useEditorStore((state) => state.setElementsLayoutPatch);
  // BC-17.7.D.1 (D-QA-02): identical records with an unreadable or not-comparable value land here too — the headline
  // says Mixed only when a difference is known, otherwise Unknown (never a claim the elements differ).
  const results = ITEM_FIELDS[kind].map(shared);
  const unknownOnly = !results.some((result) => result.kind === "mixed") && results.some((result) => result.kind === "unresolved");
  const label = kind === "grid" ? "Grid" : "Flex";
  return (
    <InspectorSection label={kind === "grid" ? "Grid item" : "Flex item"} cssGroup={kind === "grid" ? "gridChild" : "flexChild"}>
      <p className="px-0.5 text-[11px] text-fg-secondary">
        {unknownOnly ? (
          <>
            <span className="font-medium text-fg-primary">Unknown.</span> It can&apos;t be established that the selected elements&apos; {label} item settings render
            the same: some couldn&apos;t be read, or their values can&apos;t be compared reliably. Each setting below changes only itself, on every element.
          </>
        ) : (
          <>
            <span className="font-medium text-fg-primary">Mixed.</span> The selected elements have different {label} item settings. Each setting below changes
            only itself, on every element.
          </>
        )}
      </p>
      {kind === "grid" ? (
        <GridItemRows nodes={nodes} parents={parents} measured={measured} shared={shared} write={(patch) => setPatch(ids, { kind: "gridChild", patch })} />
      ) : (
        <FlexItemRows nodes={nodes} shared={shared} write={(patch) => setPatch(ids, { kind: "flexChild", patch })} />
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

interface ItemRowsProps<T> {
  nodes: readonly EditorElementNode[];
  shared: (field: LayoutField) => SharedValue<string>;
  write: (patch: { set?: Partial<T>; remove?: readonly (keyof T)[] }) => void;
}

function GridItemRows({ nodes, parents, measured, shared, write }: ItemRowsProps<GridChildSettings> & { parents: readonly (EditorElementNode | undefined)[]; measured: MeasuredStyles | null }) {
  const authored = (field: keyof GridChildSettings) => nodes.some((node) => node.gridChild?.[field] !== undefined);
  // Areas every element's grid defines (an area offered must exist in each element's own grid).
  const nameLists = parents.map((parent) => (parent ? gridAreaNames(getGridContainerSettings(parent).areas) : []));
  const commonAreas = nameLists[0]?.filter((name) => nameLists.every((names) => names.includes(name))) ?? [];
  const columnStart = shared("columnStart");
  const rowStart = shared("rowStart");
  const columnEnd = shared("columnEnd");
  const rowEnd = shared("rowEnd");
  // The effective placement: a named area computes as that name on all four lines; "auto" on all four is None.
  const areaValue =
    columnStart.kind === "same" && rowStart.kind === "same" && columnEnd.kind === "same" && rowEnd.kind === "same"
      ? [columnStart.value, rowStart.value, columnEnd.value, rowEnd.value].every((value) => value === "auto")
        ? ""
        : columnStart.value === rowStart.value && columnStart.value === columnEnd.value && commonAreas.includes(columnStart.value)
          ? columnStart.value
          : undefined
      : undefined;
  const placement: SharedValue<string> = [columnStart, rowStart, columnEnd, rowEnd].some((value) => value.kind === "mixed")
    ? { kind: "mixed" }
    : [columnStart, rowStart, columnEnd, rowEnd].some((value) => value.kind === "unresolved")
      ? { kind: "unresolved" }
      : areaValue === undefined
        ? { kind: "same-other", label: "the same line placement" }
        : { kind: "same", value: areaValue };
  const justifySelf = shared("justifySelf");
  const alignSelf = shared("alignSelf");
  const placeSelf = placeOptionOfEffective(justifySelf.kind === "same" ? justifySelf.value : undefined, alignSelf.kind === "same" ? alignSelf.value : undefined, "items");
  const selfPatch = (field: "justifySelf" | "alignSelf", option: string) => {
    const place = placeItemsValue(option);
    if (place) write(place.value ? { set: { [field]: place.value } } : { remove: [field] });
  };
  return (
    <>
      <InspectorPropertyRow
        label="Area"
        labelHtmlFor="bulk-grid-area"
        state={placement.kind === "mixed" ? "mixed" : authored("area") ? "set" : "unset"}
        help="Places every element into a named area (its lines are reset). Only areas every element's grid defines are offered."
      >
        <select
          id="bulk-grid-area"
          value={placement.kind === "same" ? placement.value : "__mixed"}
          onChange={(event) => {
            const name = event.target.value;
            if (name === "") write({ remove: ["area"] });
            else if (commonAreas.includes(name)) write({ set: { area: name, columnStart: "auto", columnSpan: 1, rowStart: "auto", rowSpan: 1 }, remove: ["columnEnd", "rowEnd"] });
          }}
          className={cn(inspectorFieldClassName, "min-w-0 flex-1 px-1 text-xs")}
        >
          {placement.kind !== "same" && (
            <option value="__mixed" disabled>
              {placement.kind === "mixed" ? "Mixed" : placement.kind === "unresolved" ? "Unknown" : "Lines"}
            </option>
          )}
          <option value="">None</option>
          {commonAreas.map((name) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
        </select>
      </InspectorPropertyRow>
      <InspectorSharedValueNote shared={placement.kind === "unresolved" ? placement : { kind: "mixed" }} />
      <InspectorBulkGridLineRows nodes={nodes} measured={measured} write={write} />
      <InspectorSegmentedRow
        label="Place self"
        help="Sets Justify self and Align self together (CSS place-self) on every element."
        options={[...PLACE_ITEMS_OPTIONS]}
        activeOption={placeSelf}
        state={placeSelf === "" && (justifySelf.kind === "mixed" || alignSelf.kind === "mixed") ? "mixed" : authored("justifySelf") || authored("alignSelf") ? "set" : "unset"}
        onSelect={(option) => {
          const place = placeItemsValue(option);
          if (place) write(place.value ? { set: { justifySelf: place.value, alignSelf: place.value } } : { remove: ["justifySelf", "alignSelf"] });
        }}
      />
      <InspectorEffectiveSegmentedRow label="Justify self" options={SELF_OPTIONS} shared={justifySelf} optionOf={(value) => ALIGN_LABEL[value]} authored={authored("justifySelf")} onSelect={(option) => selfPatch("justifySelf", option)} />
      <InspectorEffectiveSegmentedRow label="Align self" options={SELF_OPTIONS} shared={alignSelf} optionOf={(value) => ALIGN_LABEL[value]} authored={authored("alignSelf")} onSelect={(option) => selfPatch("alignSelf", option)} />
      <InspectorPropertyRow label="Order" state={shared("order").kind === "mixed" ? "mixed" : authored("order") ? "set" : "unset"}>
        <InspectorBulkNumberField ariaLabel="Order" shared={asNumber(shared("order"))} min={-ORDER_LIMIT} max={ORDER_LIMIT} onCommit={(value) => write(Math.round(value) === 0 ? { remove: ["order"] } : { set: { order: Math.round(value) } })} />
      </InspectorPropertyRow>
    </>
  );
}

function FlexItemRows({ nodes, shared, write }: ItemRowsProps<FlexChildSettings>) {
  const authored = (field: keyof FlexChildSettings) => nodes.some((node) => node.flexChild?.[field] !== undefined);
  const number = (field: "flexGrow" | "flexShrink" | "order", label: string, key: "grow" | "shrink" | "order", min: number, max: number) => (
    <InspectorPropertyRow key={field} label={label} state={shared(field).kind === "mixed" ? "mixed" : authored(key) ? "set" : "unset"}>
      <InspectorBulkNumberField
        ariaLabel={label}
        shared={asNumber(shared(field))}
        min={min}
        max={max}
        onCommit={(value) => {
          if (key === "order") write(Math.round(value) === 0 ? { remove: ["order"] } : { set: { order: Math.round(value) } });
          else write({ set: { [key]: value } });
        }}
      />
    </InspectorPropertyRow>
  );
  return (
    <>
      {number("flexGrow", "Grow", "grow", 0, FACTOR_LIMIT)}
      {number("flexShrink", "Shrink", "shrink", 0, FACTOR_LIMIT)}
      <InspectorBulkFlexBasisRows nodes={nodes} basis={shared("flexBasis")} write={write} />
      <InspectorEffectiveSegmentedRow
        label="Align self"
        options={FLEX_SELF_OPTIONS}
        shared={shared("alignSelf")}
        optionOf={(value) => ALIGN_LABEL[value]}
        authored={authored("alignSelf")}
        onSelect={(option) => {
          const value = option === "Auto" ? "auto" : placeItemsValue(option)?.value;
          if (value) write({ set: { alignSelf: value } });
        }}
      />
      {number("order", "Order", "order", -ORDER_LIMIT, ORDER_LIMIT)}
    </>
  );
}
