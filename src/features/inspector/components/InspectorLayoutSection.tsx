"use client";

import type { ReactNode } from "react";

import { InspectorGapRow, gapAsLength, lengthAsGap, sameGap } from "@/features/inspector/components/InspectorGapRow";
import { InspectorGridContainerControls } from "@/features/inspector/components/InspectorGridContainerControls";
import { InspectorUnitSelect } from "@/features/inspector/components/InspectorUnitSelect";
import { SIZE_UNITS, type SizeUnit } from "@/features/editor/types/sizing";
import { useFanOutSetter, useIsFanOut } from "@/features/inspector/components/InspectorSectionFanOut";
import { FLEX_PLACE_CONTENT_OPTIONS, placeContentOption, placeContentValue } from "@/features/inspector/utils/placeAlignment";
import { useState } from "react";
import { InspectorLinkToggle } from "@/features/inspector/components/InspectorLinkToggle";
import { InspectorPropertyRow } from "@/features/inspector/components/InspectorPropertyRow";
import { InspectorResetButton } from "@/features/inspector/components/InspectorResetButton";
import { InspectorSliderField } from "@/features/inspector/components/InspectorSliderField";
import { InspectorSection } from "@/features/inspector/components/InspectorSection";
import { InspectorSegmentedRow } from "@/features/inspector/components/InspectorSegmentedRow";
import { useConvertContainerToFreeLayout } from "@/features/editor/hooks/useConvertContainerToFreeLayout";
import {
  selectStylingCondition,
  useEditorStore,
} from "@/features/editor/stores/useEditorStore";
import { InspectorStateLimitNote } from "@/features/inspector/components/InspectorStateLimitNote";
import { useStateLayoutOverrides } from "@/features/inspector/hooks/useStateLayoutOverrides";
import { getLayoutMode, resolveChildResizePolicy } from "@/features/editor/types/layout";
import {
  DEFAULT_FLEX_SETTINGS,
  getFlexContainerSettings,
  getFlowLayoutSettings,
} from "@/features/editor/types/flowLayout";
import type {
  AlignContent,
  AlignItems,
  FlexContainerSettings,
  FlexDirection,
  FlexWrap,
  FlowDisplayMode,
  JustifyContent,
} from "@/features/editor/types/flowLayout";
import type { EditorElementNode } from "@/features/editor/types/document";

interface InspectorLayoutSectionProps {
  /** The selected node — rendered only when it can contain children (see InspectorNodeSummary). */
  node: EditorElementNode;
  /** BC-17.7.C: the container's own parent (a Grid's subgrid toggles appear only inside a parent Grid). */
  parent?: EditorElementNode;
  /** BC-17.7.C.1 (C-QA-01): a multi-selection's note (resolved track geometry that differs between the containers). */
  note?: ReactNode;
}

const LAYOUT_MODE_OPTIONS = ["Flow", "Free"];
const RESIZE_POLICY_OPTIONS = ["Scale", "Clamp"];
const DISPLAY_OPTIONS = ["Block", "Flex", "Grid"];
const DIRECTION_OPTIONS = ["Row", "Column"];
const WRAP_OPTIONS = ["No wrap", "Wrap"];
const JUSTIFY_OPTIONS = ["Start", "Center", "End", "Space between", "Space around", "Space evenly"];
const ALIGN_OPTIONS = ["Start", "Center", "End", "Stretch"];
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

const DISPLAY_LABEL_TO_VALUE: Record<string, FlowDisplayMode> = { Block: "block", Flex: "flex", Grid: "grid" };
// BC-17.7.A: "normal" (format 4.3) is shown, never offered, until BC-17.7.F.
const DISPLAY_VALUE_TO_LABEL: Record<FlowDisplayMode, string> = { block: "Block", flex: "Flex", grid: "Grid", normal: "Normal" };

const DIRECTION_LABEL_TO_VALUE: Record<string, FlexDirection> = { Row: "row", Column: "column" };
const WRAP_LABEL_TO_VALUE: Record<string, FlexWrap> = { "No wrap": "nowrap", Wrap: "wrap" };
const JUSTIFY_LABEL_TO_VALUE: Record<string, JustifyContent> = {
  Start: "start",
  Center: "center",
  End: "end",
  "Space between": "space-between",
  "Space around": "space-around",
  "Space evenly": "space-evenly",
};
const JUSTIFY_VALUE_TO_LABEL: Record<JustifyContent, string> = {
  start: "Start",
  center: "Center",
  end: "End",
  "space-between": "Space between",
  "space-around": "Space around",
  "space-evenly": "Space evenly",
};
const ALIGN_LABEL_TO_VALUE: Record<string, AlignItems> = { Start: "start", Center: "center", End: "end", Stretch: "stretch" };
const ALIGN_VALUE_TO_LABEL: Record<AlignItems, string> = { start: "Start", center: "Center", end: "End", stretch: "Stretch" };

/**
 * Layout mode (Flow/Free) — and, depending on mode, either Free's
 * Resize-contents policy, or Flow's Display (Block/Flex/Grid) plus that
 * display's own controls (Checkpoint 3.5). Switching to Free goes
 * through useConvertContainerToFreeLayout (one atomic, one-history-entry
 * measurement + write); every other control here is an already-atomic
 * discrete store action. Free and Flow controls are mutually exclusive,
 * matching the spec's explicit "do not show active Flex/Grid controls in
 * Free mode" requirement.
 */
export function InspectorLayoutSection({ node, parent, note }: InspectorLayoutSectionProps) {
  const convertToFreeLayout = useConvertContainerToFreeLayout();
  const convertToFlowLayoutSingle = useEditorStore((state) => state.convertToFlowLayout);
  const convertToFlowLayoutFanOut = useFanOutSetter("convertToFlow", (id: string) => convertToFlowLayoutSingle(id));
  const convertToFlowLayout = (id: string) => convertToFlowLayoutFanOut(id, null);
  const setChildResizePolicy = useFanOutSetter("childResizePolicy", useEditorStore((state) => state.setChildResizePolicy));
  const setFlowDisplayMode = useFanOutSetter("flowDisplay", useEditorStore((state) => state.setFlowDisplayMode));
  const setFlexContainerSettings = useFanOutSetter("flexContainer", useEditorStore((state) => state.setFlexContainerSettings));
  const setGridContainerSettings = useFanOutSetter("gridContainer", useEditorStore((state) => state.setGridContainerSettings));

  const isFree = getLayoutMode(node) === "free";
  // BC-17.7.E: in a state the Flex / Grid settings are the state's own; the layout mode and Display stay Default-only.
  const inState = useEditorStore(selectStylingCondition) !== null;
  // BC-10.4: converting Flow → Free measures each container's own children,
  // one container at a time, so a multi-selection can't switch the mode
  // together (multi-resize/free geometry are deferred). Everything else in
  // this section edits every selected container.
  const isFanOut = useIsFanOut();

  function handleLayoutModeSelect(option: string) {
    if (isFanOut) return;
    if (option === "Free" && !isFree) convertToFreeLayout(node.id);
    if (option === "Flow" && isFree) convertToFlowLayout(node.id);
  }

  function handlePolicySelect(option: string) {
    setChildResizePolicy(node.id, option === "Clamp" ? "clamp" : "scale");
  }

  const display = getFlowLayoutSettings(node).display;

  function handleDisplaySelect(option: string) {
    setFlowDisplayMode(node.id, DISPLAY_LABEL_TO_VALUE[option]);
  }

  return (
    <InspectorSection cssGroup="layout" label="Content Layout" defaultOpen>
      {note}
      {inState && (
        <InspectorStateLimitNote
          label="Layout mode and Display"
          reason={
            isFree
              ? "A Free-layout container places its children by their own geometry; switch to Default to change its layout."
              : display === "flex" || display === "grid"
                ? `Switching Flow/Free or Block/Flex/Grid stays in Default. This state can change the ${DISPLAY_VALUE_TO_LABEL[display]} settings below.`
                : "Switching Flow/Free or Block/Flex/Grid stays in Default. A Block container has no Flex or Grid settings to change in a state."
          }
        />
      )}
      {!inState && (
      <InspectorSegmentedRow
        label="Layout mode"
        help="Flow keeps elements in reading order and respects this checkpoint's own child-containment rules. Free lets you position elements freely, like on a canvas — overlap becomes possible here, deliberately."
        options={LAYOUT_MODE_OPTIONS}
        activeOption={isFree ? "Free" : "Flow"}
        onSelect={handleLayoutModeSelect}
        disabled={isFanOut}
      />
      )}
      {!inState && isFanOut && (
        <p className="px-0.5 text-[11px] text-fg-secondary">Switch between Flow and Free one container at a time.</p>
      )}
      {isFree ? (
        !inState && (
        <>
          <InspectorSegmentedRow
            label="Resize contents"
            options={RESIZE_POLICY_OPTIONS}
            activeOption={resolveChildResizePolicy(node) === "clamp" ? "Clamp" : "Scale"}
            onSelect={handlePolicySelect}
          />
        </>
        )
      ) : (
        <>
          {!inState && (
          <InspectorSegmentedRow
            label="Display"
            options={DISPLAY_OPTIONS}
            activeOption={DISPLAY_VALUE_TO_LABEL[display]}
            onSelect={handleDisplaySelect}
          />
          )}
          {display === "block" && !inState && (
            <p className="px-0.5 text-[11px] text-fg-secondary">
              Block keeps children stacked in reading order. Switch Display to Flex for horizontal
              layout and alignment/distribution controls.
            </p>
          )}
          {display === "flex" && (
            <FlexContainerControls
              node={node}
              onChange={(settings, touched) => setFlexContainerSettings(node.id, settings, touched)}
            />
          )}
          {display === "grid" && (
            <InspectorGridContainerControls
              node={node}
              parent={parent}
              onChange={(settings, touched) => setGridContainerSettings(node.id, settings, touched)}
            />
          )}
        </>
      )}
    </InspectorSection>
  );
}

interface FlexContainerControlsProps {
  node: EditorElementNode;
  /** The next record and the fields written (see InspectorGridContainerControls: C.1.1, C1-QA-02). */
  onChange: (settings: ReturnType<typeof getFlexContainerSettings>, touched: readonly string[]) => void;
}

function FlexContainerControls({ node, onChange }: FlexContainerControlsProps) {
  const setFlexContainerSettingsLive = useFanOutSetter("flexContainer", useEditorStore((state) => state.setFlexContainerSettingsLive), { live: true });
  const flex = getFlexContainerSettings(node);
  const [gapLinked, setGapLinked] = useState(() => sameGap(flex.rowGap, flex.columnGap));

  // Re-derives the Gap linked/unlinked toggle only when the *selection*
  // itself changes — see InspectorGridChildSection/InspectorFlexChildSection/
  // InspectorSpacingSection's identical fix for why a plain useState
  // initializer alone leaves this stuck at whichever Flex container was
  // selected first (this component stays mounted at the same tree
  // position across selections of different Flex containers).
  const [lastNodeId, setLastNodeId] = useState(node.id);
  if (node.id !== lastNodeId) {
    setLastNodeId(node.id);
    setGapLinked(sameGap(flex.rowGap, flex.columnGap));
  }

  // BC-05.2 reset: these settings are a full record (every field always
  // stored, and always written to CSS), so "authored" means "differs from the
  // model default" and reset writes that default back — the same values a
  // container gets before its Flex settings are ever edited.
  // BC-17.7.E: in a state, "set" means the state sets it and a reset returns the field to Default (useStateLayoutOverrides).
  const overrides = useStateLayoutOverrides(node.id, "flex");
  type FlexField = keyof typeof DEFAULT_FLEX_SETTINGS;
  const flexState = (...fields: FlexField[]) =>
    (overrides ? overrides.has(...fields) : fields.some((field) => flex[field] !== DEFAULT_FLEX_SETTINGS[field])) ? "set" : "unset";
  const flexReset = (label: string, ...fields: FlexField[]) => {
    const patch = Object.fromEntries(fields.map((field) => [field, DEFAULT_FLEX_SETTINGS[field]]));
    return <InspectorResetButton onReset={() => (overrides ? overrides.reset(...fields) : onChange({ ...flex, ...patch }, Object.keys(patch)))} disabled={flexState(...fields) === "unset"} label={`Reset ${label}`} />;
  };
  const alignContentSet = overrides ? overrides.has("alignContent") : flex.alignContent !== undefined;

  return (
    <>
      <InspectorSegmentedRow
        label="Direction"
        state={flexState("direction")}
        reset={flexReset("direction", "direction")}
        options={DIRECTION_OPTIONS}
        activeOption={flex.direction === "column" ? "Column" : "Row"}
        onSelect={(option) => onChange({ ...flex, direction: DIRECTION_LABEL_TO_VALUE[option] }, ["direction"])}
      />
      <InspectorSegmentedRow
        label="Wrap"
        state={flexState("wrap")}
        reset={flexReset("wrap", "wrap")}
        options={WRAP_OPTIONS}
        activeOption={flex.wrap === "wrap" ? "Wrap" : "No wrap"}
        onSelect={(option) => onChange({ ...flex, wrap: WRAP_LABEL_TO_VALUE[option] }, ["wrap"])}
      />
      {/* BC-17.7.C.1 (C-QA-06): place-content needs several lines (align-content), so it is offered only while Wrap is on. */}
      {flex.wrap === "wrap" && (
        <InspectorSegmentedRow
          label="Place content"
          state={flexState("justifyContent") === "set" || alignContentSet ? "set" : "unset"}
          reset={
            <InspectorResetButton
              onReset={() =>
                overrides
                  ? overrides.reset("justifyContent", "alignContent")
                  : onChange(withoutAlignContent({ ...flex, justifyContent: DEFAULT_FLEX_SETTINGS.justifyContent }), ["justifyContent", "alignContent"])
              }
              disabled={flexState("justifyContent") === "unset" && !alignContentSet}
              label="Reset place content"
            />
          }
          help="Sets Justify content and Align content together (CSS place-content), with the values both accept. Shows a value only while both agree."
          options={[...FLEX_PLACE_CONTENT_OPTIONS]}
          activeOption={placeContentOption(flex.justifyContent, flex.alignContent)}
          onSelect={(option) => {
            const place = placeContentValue(option);
            if (place?.value) onChange({ ...flex, justifyContent: place.value, alignContent: place.value }, ["justifyContent", "alignContent"]);
          }}
        />
      )}
      <InspectorSegmentedRow
        label="Justify content"
        state={flexState("justifyContent")}
        reset={flexReset("justify content", "justifyContent")}
        help="Controls how children are spaced along the container's main direction."
        options={JUSTIFY_OPTIONS}
        activeOption={JUSTIFY_VALUE_TO_LABEL[flex.justifyContent]}
        onSelect={(option) => onChange({ ...flex, justifyContent: JUSTIFY_LABEL_TO_VALUE[option] }, ["justifyContent"])}
      />
      <InspectorSegmentedRow
        label="Align items"
        state={flexState("alignItems")}
        reset={flexReset("align items", "alignItems")}
        help="Controls how children line up across the container, perpendicular to its main direction."
        options={ALIGN_OPTIONS}
        activeOption={ALIGN_VALUE_TO_LABEL[flex.alignItems]}
        onSelect={(option) => onChange({ ...flex, alignItems: ALIGN_LABEL_TO_VALUE[option] }, ["alignItems"])}
      />
      <InspectorSegmentedRow
        label="Align content"
        state={alignContentSet ? "set" : "unset"}
        reset={
          <InspectorResetButton
            onReset={() => (overrides ? overrides.reset("alignContent") : onChange(withoutAlignContent(flex), ["alignContent"]))}
            disabled={!alignContentSet}
            label="Reset align content"
          />
        }
        help="Distributes wrapped lines across the container. It has an effect only when Wrap is on and the items form more than one line."
        options={ALIGN_CONTENT_OPTIONS}
        activeOption={Object.keys(ALIGN_CONTENT_BY_LABEL).find((label) => ALIGN_CONTENT_BY_LABEL[label] === flex.alignContent) ?? "Default"}
        onSelect={(option) => {
          const value = ALIGN_CONTENT_BY_LABEL[option];
          onChange(value ? { ...flex, alignContent: value } : withoutAlignContent(flex), ["alignContent"]);
        }}
      />
      <InspectorPropertyRow
        label="Gap"
        variant="stack"
        state={flexState("rowGap", "columnGap")}
        reset={flexReset("gap", "rowGap", "columnGap")}
        secondary={<InspectorLinkToggle linked={gapLinked} onToggle={() => setGapLinked((prev) => !prev)} />}
      >
        {gapLinked && typeof flex.rowGap === "number" ? (
          // The px slider, as before; BC-17.7.C adds the unit choice beside it.
          <div className="flex w-full min-w-0 items-center gap-1">
            <div className="min-w-0 flex-1">
              <InspectorSliderField
                label="Gap (all)"
                value={flex.rowGap}
                min={0}
                max={128}
                unit="px"
                onLiveChange={(value) => setFlexContainerSettingsLive(node.id, { ...flex, rowGap: value, columnGap: value })}
                onCommit={(value) => onChange({ ...flex, rowGap: Math.max(0, value), columnGap: Math.max(0, value) }, ["rowGap", "columnGap"])}
              />
            </div>
            <InspectorUnitSelect<SizeUnit>
              unit="px"
              allowedUnits={SIZE_UNITS}
              label="Gap (all) unit"
              onChange={(unit) => {
                const gap = lengthAsGap({ value: gapAsLength(flex.rowGap).value, unit });
                onChange({ ...flex, rowGap: gap, columnGap: gap }, ["rowGap", "columnGap"]);
              }}
            />
          </div>
        ) : gapLinked ? (
          <InspectorGapRow label="Gap (all)" value={flex.rowGap} onCommit={(gap) => onChange({ ...flex, rowGap: gap, columnGap: gap }, ["rowGap", "columnGap"])} />
        ) : (
          <div className="flex w-full flex-col gap-1.5">
            <InspectorGapRow
              label="Row gap"
              state={flexState("rowGap")}
              reset={flexReset("row gap", "rowGap")}
              value={flex.rowGap}
              onCommit={(rowGap) => onChange({ ...flex, rowGap }, ["rowGap"])}
            />
            <InspectorGapRow
              label="Column gap"
              state={flexState("columnGap")}
              reset={flexReset("column gap", "columnGap")}
              value={flex.columnGap}
              onCommit={(columnGap) => onChange({ ...flex, columnGap }, ["columnGap"])}
            />
          </div>
        )}
      </InspectorPropertyRow>
    </>
  );
}

/** Align content is optional (absent = the CSS default, normal): removing it never stores undefined. */
function withoutAlignContent(flex: FlexContainerSettings): FlexContainerSettings {
  const next: FlexContainerSettings = { ...flex };
  delete next.alignContent;
  return next;
}
