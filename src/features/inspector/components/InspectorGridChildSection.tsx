"use client";

import { useFanOutSetter } from "@/features/inspector/components/InspectorSectionFanOut";
import { useStateLayoutOverrides } from "@/features/inspector/hooks/useStateLayoutOverrides";
import { PLACE_ITEMS_OPTIONS, placeItemsOption, placeItemsValue } from "@/features/inspector/utils/placeAlignment";
import { useState } from "react";
import { cn } from "@/lib/utils";
import { inspectorFieldClassName } from "@/features/inspector/components/inspectorFieldClassName";
import { InspectorNumberFieldRow } from "@/features/inspector/components/InspectorNumberFieldRow";
import { InspectorResetButton } from "@/features/inspector/components/InspectorResetButton";
import { InspectorSection } from "@/features/inspector/components/InspectorSection";
import { InspectorSegmentedRow } from "@/features/inspector/components/InspectorSegmentedRow";
import { useEditorStore } from "@/features/editor/stores/useEditorStore";
import { DEFAULT_GRID_CHILD_SETTINGS, getFlowLayoutSettings, getGridChildSettings } from "@/features/editor/types/flowLayout";
import type { GridChildSettings } from "@/features/editor/types/flowLayout";
import type { EditorElementNode } from "@/features/editor/types/document";
import { gridAreaNames } from "@/features/editor/utils/gridTemplateEditing";
import { gridLine } from "@/features/inspector/utils/gridLine";

interface InspectorGridChildSectionProps {
  /** The selected node — rendered only when its own parent's resolved flowLayout.display is "grid" (see InspectorNodeSummary). */
  node: EditorElementNode;
  /** BC-17.7.C: the parent Grid (its named areas and auto-flow), when known. */
  parent?: EditorElementNode;
}

const START_MODE_OPTIONS = ["Auto", "Fixed"];
const END_MODE_OPTIONS = ["Span", "Line"];
const SELF_OPTIONS = ["Auto", "Start", "Center", "End", "Stretch"];
type SelfAlignment = NonNullable<GridChildSettings["justifySelf"]>;
const SELF_BY_LABEL: Record<string, SelfAlignment> = { Auto: "auto", Start: "start", Center: "center", End: "end", Stretch: "stretch" };
const SELF_LABEL: Record<SelfAlignment, string> = { auto: "Auto", start: "Start", center: "Center", end: "End", stretch: "Stretch" };
const ORDER_LIMIT = 1000;
const DEFAULTED_FIELDS = ["columnStart", "columnSpan", "rowStart", "rowSpan"] as const;
/** Every placement field (a named area and the lines of both axes): one placement, written together. */
const PLACEMENT_FIELDS = ["area", "columnStart", "columnSpan", "columnEnd", "rowStart", "rowSpan", "rowEnd"] as const;
const EXTENSION_FIELDS = ["columnEnd", "rowEnd", "area", "justifySelf", "alignSelf", "order"] as const;

/** Every placement at its default and no BC-17.7.C field: the record is removed (BC-05.2). */
function isAtDefault(settings: GridChildSettings): boolean {
  return DEFAULTED_FIELDS.every((key) => settings[key] === DEFAULT_GRID_CHILD_SETTINGS[key]) && EXTENSION_FIELDS.every((key) => settings[key] === undefined);
}

/**
 * A Grid child's own placement (Checkpoint 3.5) — mutually exclusive with
 * InspectorFreeGeometryFields and InspectorFlexChildSection (see
 * InspectorNodeSummary). Column/row start toggle between "Auto" (grid
 * auto-placement) and a fixed line; the store clamps a committed value
 * against the parent's preset track count (never against a typed
 * template), so this UI stays permissive rather than duplicating that.
 *
 * BC-17.7.C: each axis ends by a Span (as before) or an explicit end Line
 * (span 1 — one owner for the end edge, A1-2); a named Area from the
 * parent's areas places the item on all four edges instead (choosing one
 * resets the lines in the same write, so the record is never
 * contradictory); Justify/Align self override the parent's item
 * alignment; Order is visual only.
 */
export function InspectorGridChildSection({ node, parent }: InspectorGridChildSectionProps) {
  const setGridChildSettings = useFanOutSetter("gridChild", useEditorStore((state) => state.setGridChildSettings));
  const gridChild = getGridChildSettings(node);
  const [columnStartFixed, setColumnStartFixed] = useState(() => gridChild.columnStart !== "auto");
  const [rowStartFixed, setRowStartFixed] = useState(() => gridChild.rowStart !== "auto");

  // Re-derives both Fixed/Auto toggles from the newly-selected node's own
  // gridChild the moment the *selection itself* changes (not on every
  // re-render — e.g. a live commit to the same node must not stomp the
  // user's just-clicked toggle). Selecting a different sibling under the
  // same Grid parent keeps this component mounted at the same tree
  // position (same node type, same props shape), so plain useState
  // initializers only run once and would otherwise leave these toggles
  // permanently stuck at whichever child was selected first — this is
  // React's documented "adjusting state when a prop changes" pattern
  // (reset during render, not in a useEffect), the same one
  // InspectorNumberFieldRow already uses for its own external-sync case.
  const [lastNodeId, setLastNodeId] = useState(node.id);
  if (node.id !== lastNodeId) {
    setLastNodeId(node.id);
    setColumnStartFixed(gridChild.columnStart !== "auto");
    setRowStartFixed(gridChild.rowStart !== "auto");
  }

  const parentGrid = parent ? getFlowLayoutSettings(parent).grid : undefined;
  const parentAreas = gridAreaNames(parentGrid?.areas);
  const areaMissing = gridChild.area !== undefined && !parentAreas.includes(gridChild.area);

  // C.1.1 (C1-QA-02): every write names the fields it sets, so a fanned-out multi-selection writes them on every element.
  // BC-17.7.E: in a state, authored = the state sets it; a field reset returns it to Default (useStateLayoutOverrides),
  // and a record at the model defaults is still the state's own values (only "Reset grid item" removes them).
  const overrides = useStateLayoutOverrides(node.id, "gridChild");
  function write(next: GridChildSettings, touched: readonly (keyof GridChildSettings)[]) {
    setGridChildSettings(node.id, !overrides && isAtDefault(next) ? undefined : next, touched);
  }

  function commit(patch: Partial<GridChildSettings>) {
    setGridChildSettings(node.id, { ...gridChild, ...patch }, Object.keys(patch));
  }

  // BC-05.2 reset, as in InspectorFlexChildSection: a field is authored when
  // the record exists and differs from the model default (the BC-17.7.C
  // fields default to absent); resetting writes the default back, and the
  // record is removed once nothing differs.
  const defaultOf = (field: keyof GridChildSettings) => (field in DEFAULT_GRID_CHILD_SETTINGS ? DEFAULT_GRID_CHILD_SETTINGS[field] : undefined);
  const isAuthored = (field: keyof GridChildSettings) =>
    overrides ? overrides.has(field) : node.gridChild !== undefined && node.gridChild[field] !== defaultOf(field);
  const stateOf = (field: keyof GridChildSettings) => (isAuthored(field) ? "set" : "unset");

  function resetField(field: keyof GridChildSettings) {
    if (field === "columnStart") setColumnStartFixed(false);
    if (field === "rowStart") setRowStartFixed(false);
    if (overrides) return overrides.reset(field);
    const next: GridChildSettings = { ...gridChild };
    const fallback = defaultOf(field);
    if (fallback === undefined) delete next[field];
    else Object.assign(next, { [field]: fallback });
    write(next, [field]);
  }

  function resetAll() {
    setColumnStartFixed(false);
    setRowStartFixed(false);
    setGridChildSettings(node.id, undefined);
  }

  const fieldReset = (field: keyof GridChildSettings, label: string) => (
    <InspectorResetButton onReset={() => resetField(field)} disabled={!isAuthored(field)} label={`Reset ${label}`} />
  );

  /** One axis's start + end controls (hidden while a named area places the item). */
  function axis(kind: "column" | "row") {
    const isColumn = kind === "column";
    const Name = isColumn ? "Column" : "Row";
    const startField = isColumn ? "columnStart" : "rowStart";
    const spanField = isColumn ? "columnSpan" : "rowSpan";
    const endField = isColumn ? "columnEnd" : "rowEnd";
    const startFixed = isColumn ? columnStartFixed : rowStartFixed;
    const setStartFixed = isColumn ? setColumnStartFixed : setRowStartFixed;
    const start = gridChild[startField];
    const end = gridChild[endField];
    return (
      <>
        <InspectorSegmentedRow
          label={`${Name} start`}
          state={stateOf(startField)}
          reset={fieldReset(startField, `${kind} start`)}
          options={START_MODE_OPTIONS}
          activeOption={startFixed ? "Fixed" : "Auto"}
          onSelect={(option) => {
            const fixed = option === "Fixed";
            setStartFixed(fixed);
            commit({ [startField]: fixed ? (start === "auto" ? 1 : start) : "auto" });
          }}
        />
        {startFixed && (
          <InspectorNumberFieldRow
            live
            label={`${Name} start value`}
            value={typeof start === "number" ? start : 1}
            onCommit={(value) => commit({ [startField]: Math.max(1, Math.round(value)) })}
          />
        )}
        <InspectorSegmentedRow
          label={`${Name} end`}
          state={stateOf(endField)}
          reset={fieldReset(endField, `${kind} end`)}
          help={`End the ${kind} after a number of tracks (Span) or at an explicit grid line (Line). A line can be negative to count from the end.`}
          options={END_MODE_OPTIONS}
          activeOption={end === undefined ? "Span" : "Line"}
          onSelect={(option) => {
            if (option === "Line" && end === undefined) {
              const from = typeof start === "number" ? start : 1;
              commit({ [endField]: gridLine(from + gridChild[spanField]), [spanField]: 1 });
            }
            if (option === "Span" && end !== undefined) {
              const next: GridChildSettings = { ...gridChild };
              delete next[endField];
              write(next, [endField]);
            }
          }}
        />
        {end === undefined ? (
          <InspectorNumberFieldRow
            live
            label={`${Name} span`}
            state={stateOf(spanField)}
            reset={fieldReset(spanField, `${kind} span`)}
            value={gridChild[spanField]}
            onCommit={(value) => commit({ [spanField]: Math.max(1, Math.round(value)) })}
          />
        ) : (
          <InspectorNumberFieldRow live label={`${Name} end line`} value={end} onCommit={(value) => commit({ [endField]: gridLine(value), [spanField]: 1 })} />
        )}
      </>
    );
  }

  return (
    <InspectorSection cssGroup="gridChild"
      label="Grid item"
      defaultOpen
      actions={<InspectorResetButton onReset={resetAll} disabled={overrides ? !overrides.has("columnStart", "columnSpan", "columnEnd", "rowStart", "rowSpan", "rowEnd", "area", "justifySelf", "alignSelf", "order") : node.gridChild === undefined} label="Reset grid item" />}
    >
      {(parentAreas.length > 0 || gridChild.area !== undefined) && (
        <div className="flex min-w-0 items-center justify-between gap-2 text-xs">
          <label htmlFor={`${node.id}-grid-area`} className="text-zinc-500 dark:text-zinc-400">
            Area
          </label>
          <div className="flex items-center gap-1">
            <select
              id={`${node.id}-grid-area`}
              value={gridChild.area ?? ""}
              onChange={(event) => {
                const area = event.target.value;
                if (area === "") {
                  const next: GridChildSettings = { ...gridChild };
                  delete next.area;
                  if (!overrides) {
                    write(next, ["area"]);
                    return;
                  }
                  // BC-17.7.E.1.1 (E1-QA-02): in a state, "None (lines)" is the Lines operation — the state places the
                  // item by explicit automatic lines (both axes), which override an area from Default or a lower state.
                  // Removing only the state's own area would leave an inherited area in place.
                  Object.assign(next, { columnStart: "auto", columnSpan: 1, rowStart: "auto", rowSpan: 1 });
                  delete next.columnEnd;
                  delete next.rowEnd;
                  setColumnStartFixed(false);
                  setRowStartFixed(false);
                  setGridChildSettings(node.id, next, PLACEMENT_FIELDS);
                  return;
                }
                // A named area owns all four edges (A1-2): the lines are reset in the same write.
                const next: GridChildSettings = { ...gridChild, area, columnStart: "auto", columnSpan: 1, rowStart: "auto", rowSpan: 1 };
                delete next.columnEnd;
                delete next.rowEnd;
                setColumnStartFixed(false);
                setRowStartFixed(false);
                setGridChildSettings(node.id, next, PLACEMENT_FIELDS);
              }}
              className={cn(inspectorFieldClassName, "w-32 px-1 text-xs")}
            >
              <option value="">None (lines)</option>
              {parentAreas.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
              {areaMissing && gridChild.area !== undefined && <option value={gridChild.area}>{gridChild.area} (not in the parent)</option>}
            </select>
            {overrides ? (
              // BC-17.7.E.1.1 (E1-QA-02): Inherit — the state stops placing the item (area and lines), so the
              // placement below it (Default, or a lower state) applies again.
              <InspectorResetButton
                onReset={() => {
                  setColumnStartFixed(false);
                  setRowStartFixed(false);
                  overrides.reset(...PLACEMENT_FIELDS);
                }}
                disabled={!overrides.has(...PLACEMENT_FIELDS)}
                label="Reset placement"
              />
            ) : (
              fieldReset("area", "area")
            )}
          </div>
        </div>
      )}
      {gridChild.area !== undefined ? (
        <p className="px-0.5 text-[11px] text-fg-secondary">
          {areaMissing
            ? `The parent grid has no area named "${gridChild.area}", so the browser may place this item in implicit tracks it creates; its position then depends on the grid. The name is kept and applies once the grid defines that area. Choose one of the parent's areas, or None to place it by lines.`
            : "The area places this item. Choose None to place it by lines."}
        </p>
      ) : (
        <>
          {axis("column")}
          {axis("row")}
        </>
      )}
      {/* BC-17.7.C.1 (C-QA-06): both self-alignment longhands in one write; Default removes both. */}
      <InspectorSegmentedRow
        label="Place self"
        state={isAuthored("justifySelf") || isAuthored("alignSelf") ? "set" : "unset"}
        reset={
          <InspectorResetButton
            onReset={() => {
              if (overrides) return overrides.reset("justifySelf", "alignSelf");
              const next: GridChildSettings = { ...gridChild };
              delete next.justifySelf;
              delete next.alignSelf;
              write(next, ["justifySelf", "alignSelf"]);
            }}
            disabled={!isAuthored("justifySelf") && !isAuthored("alignSelf")}
            label="Reset place self"
          />
        }
        help="Sets Justify self and Align self together (CSS place-self). Shows a value only while both agree; edit them separately below."
        options={[...PLACE_ITEMS_OPTIONS]}
        activeOption={placeItemsOption(gridChild.justifySelf, gridChild.alignSelf)}
        onSelect={(option) => {
          const place = placeItemsValue(option);
          if (!place) return;
          const next: GridChildSettings = { ...gridChild };
          if (place.value) {
            next.justifySelf = place.value;
            next.alignSelf = place.value;
          } else {
            delete next.justifySelf;
            delete next.alignSelf;
          }
          write(next, ["justifySelf", "alignSelf"]);
        }}
      />
      <InspectorSegmentedRow
        label="Justify self"
        state={stateOf("justifySelf")}
        reset={fieldReset("justifySelf", "justify self")}
        help="Aligns this item horizontally inside its cell, overriding the grid's Justify items. Anything but Stretch sizes the item to its content (never wider than the cell)."
        options={SELF_OPTIONS}
        activeOption={SELF_LABEL[gridChild.justifySelf ?? "auto"]}
        onSelect={(option) => {
          const value = SELF_BY_LABEL[option];
          if (value === "auto") resetField("justifySelf");
          else commit({ justifySelf: value });
        }}
      />
      <InspectorSegmentedRow
        label="Align self"
        state={stateOf("alignSelf")}
        reset={fieldReset("alignSelf", "align self")}
        help="Aligns this item vertically inside its cell, overriding the grid's Align items."
        options={SELF_OPTIONS}
        activeOption={SELF_LABEL[gridChild.alignSelf ?? "auto"]}
        onSelect={(option) => {
          const value = SELF_BY_LABEL[option];
          if (value === "auto") resetField("alignSelf");
          else commit({ alignSelf: value });
        }}
      />
      <InspectorNumberFieldRow
        live
        label="Order"
        state={stateOf("order")}
        reset={fieldReset("order", "order")}
        value={gridChild.order ?? 0}
        onCommit={(value) => commit({ order: Math.max(-ORDER_LIMIT, Math.min(ORDER_LIMIT, Math.round(value))) })}
      />
      {(gridChild.order !== undefined || parentGrid?.autoFlow?.dense) && (
        <p className="px-0.5 text-[11px] text-fg-secondary">
          {parentGrid?.autoFlow?.dense ? "Dense packing and Order change" : "Order changes"} the visual position only. The Structure panel, reading order and keyboard order keep the document order.
        </p>
      )}
    </InspectorSection>
  );
}
