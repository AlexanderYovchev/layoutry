"use client";

import { useFanOutSetter } from "@/features/inspector/components/InspectorSectionFanOut";
import { useStateLayoutOverrides } from "@/features/inspector/hooks/useStateLayoutOverrides";
import { cn } from "@/lib/utils";
import { inspectorFieldClassName } from "@/features/inspector/components/inspectorFieldClassName";
import { InspectorLengthFieldRow } from "@/features/inspector/components/InspectorLengthFieldRow";
import { InspectorNumberFieldRow } from "@/features/inspector/components/InspectorNumberFieldRow";
import { InspectorResetButton } from "@/features/inspector/components/InspectorResetButton";
import { InspectorSection } from "@/features/inspector/components/InspectorSection";
import { InspectorSegmentedRow } from "@/features/inspector/components/InspectorSegmentedRow";
import { useEditorStore } from "@/features/editor/stores/useEditorStore";
import { DEFAULT_FLEX_CHILD_SETTINGS, getFlexChildSettings } from "@/features/editor/types/flowLayout";
import type { AlignSelf, FlexBasis, FlexChildSettings } from "@/features/editor/types/flowLayout";
import { FLEX_BASIS_KEYWORDS, MAX_SIZE_MAGNITUDE, SIZE_UNITS, type FlexBasisKeyword, type SizeLength } from "@/features/editor/types/sizing";
import type { EditorElementNode } from "@/features/editor/types/document";

interface InspectorFlexChildSectionProps {
  /** The selected node — rendered only when its own parent's resolved flowLayout.display is "flex" (see InspectorNodeSummary). */
  node: EditorElementNode;
}

const BASIS_MODE_OPTIONS = ["Auto", "Fixed", "Content"];
const ALIGN_SELF_OPTIONS = ["Auto", "Start", "Center", "End", "Stretch"];
const ALIGN_SELF_LABEL_TO_VALUE: Record<string, AlignSelf> = {
  Auto: "auto",
  Start: "start",
  Center: "center",
  End: "end",
  Stretch: "stretch",
};
const ALIGN_SELF_VALUE_TO_LABEL: Record<AlignSelf, string> = {
  auto: "Auto",
  start: "Start",
  center: "Center",
  end: "End",
  stretch: "Stretch",
};
const BASIS_KEYWORD_LABELS: Record<FlexBasisKeyword, string> = {
  content: "Content",
  "min-content": "Min-content",
  "max-content": "Max-content",
  "fit-content": "Fit-content",
};
/** CSS order is bounded in the model (QA-04). */
const ORDER_LIMIT = 1000;

/** Which basis form is stored: derived from the data, so it can never go stale across selections. */
function basisMode(basis: FlexBasis): "Auto" | "Fixed" | "Content" {
  if (basis === "auto") return "Auto";
  return typeof basis === "object" && "keyword" in basis ? "Content" : "Fixed";
}

function basisLength(basis: FlexBasis): SizeLength {
  if (typeof basis === "number") return { value: basis, unit: "px" };
  if (basis !== "auto" && !("keyword" in basis)) return basis;
  return { value: 0, unit: "px" };
}

/** The stored basis for an edited length: px stays the legacy number (byte-identical output). */
function lengthBasis(length: SizeLength): FlexBasis {
  return length.unit === "px" ? length.value : length;
}

const DEFAULTED_FIELDS = ["grow", "shrink", "basis", "alignSelf"] as const;
const ALL_FLEX_CHILD_FIELDS = [...DEFAULTED_FIELDS, "order"] as const;

/** Every field at its default and no order: the record is removed (BC-05.2). */
function isAtDefault(settings: FlexChildSettings): boolean {
  return DEFAULTED_FIELDS.every((key) => settings[key] === DEFAULT_FLEX_CHILD_SETTINGS[key]) && settings.order === undefined;
}

/**
 * A Flex child's own grow/shrink/basis/align-self (Checkpoint 3.5) —
 * mutually exclusive with InspectorFreeGeometryFields and
 * InspectorGridChildSection (see InspectorNodeSummary, gated on the
 * parent's resolved flowLayout.display).
 *
 * BC-17.7.C: Basis is Auto, a Fixed length in any size unit (px stays
 * the legacy number), or an intrinsic Content keyword (content,
 * min-content, max-content, fit-content); Order moves the item visually
 * only — the Structure panel, the document and the reading/keyboard order
 * keep the source order. The mode is derived from the stored value, so
 * there is no local toggle to go stale between sibling selections.
 */
export function InspectorFlexChildSection({ node }: InspectorFlexChildSectionProps) {
  const setFlexChildSettings = useFanOutSetter("flexChild", useEditorStore((state) => state.setFlexChildSettings));
  const flexChild = getFlexChildSettings(node);
  const mode = basisMode(flexChild.basis);

  function commit(patch: Partial<FlexChildSettings>) {
    // C.1.1 (C1-QA-02): the patch names the fields written, so a fanned-out multi-selection writes them on every element.
    setFlexChildSettings(node.id, { ...flexChild, ...patch }, Object.keys(patch));
  }

  // BC-05.2 reset: a field is authored when the record exists and the field
  // differs from the model default. Resetting writes the default back; once
  // every field is at its default the record is removed, because an absent
  // record is what the element had before any edit (a resized element only
  // stops shrinking without one — see resolveFlexOrGridChildStyle).
  // BC-17.7.E: in a state, authored = the state sets it; a field reset returns it to Default (useStateLayoutOverrides).
  const overrides = useStateLayoutOverrides(node.id, "flexChild");
  const isAuthored = (field: keyof FlexChildSettings) =>
    overrides ? overrides.has(field) : node.flexChild !== undefined && node.flexChild[field] !== (field === "order" ? undefined : DEFAULT_FLEX_CHILD_SETTINGS[field]);
  const stateOf = (field: keyof FlexChildSettings) => (isAuthored(field) ? "set" : "unset");

  function resetField(field: keyof FlexChildSettings) {
    if (overrides) return overrides.reset(field);
    const next: FlexChildSettings = { ...flexChild };
    if (field === "order") delete next.order;
    else Object.assign(next, { [field]: DEFAULT_FLEX_CHILD_SETTINGS[field] });
    setFlexChildSettings(node.id, isAtDefault(next) ? undefined : next, [field]);
  }

  function resetAll() {
    setFlexChildSettings(node.id, undefined);
  }

  const fieldReset = (field: keyof FlexChildSettings, label: string) => (
    <InspectorResetButton onReset={() => resetField(field)} disabled={!isAuthored(field)} label={`Reset ${label}`} />
  );
  const length = basisLength(flexChild.basis);

  return (
    <InspectorSection cssGroup="flexChild"
      label="Flex item"
      defaultOpen
      actions={<InspectorResetButton onReset={resetAll} disabled={overrides ? !overrides.has(...ALL_FLEX_CHILD_FIELDS) : node.flexChild === undefined} label="Reset flex item" />}
    >
      <InspectorNumberFieldRow
        live
        label="Grow"
        state={stateOf("grow")}
        reset={fieldReset("grow", "grow")}
        value={flexChild.grow}
        onCommit={(value) => commit({ grow: Math.max(0, value) })}
      />
      <InspectorNumberFieldRow
        live
        label="Shrink"
        state={stateOf("shrink")}
        reset={fieldReset("shrink", "shrink")}
        value={flexChild.shrink}
        onCommit={(value) => commit({ shrink: Math.max(0, value) })}
      />
      <InspectorSegmentedRow
        label="Basis"
        state={stateOf("basis")}
        reset={fieldReset("basis", "basis")}
        help="The item's starting size along the main direction, before grow and shrink. Content sizes it from its content."
        options={BASIS_MODE_OPTIONS}
        activeOption={mode}
        onSelect={(option) => {
          if (option === mode) return;
          if (option === "Auto") commit({ basis: "auto" });
          if (option === "Fixed") commit({ basis: 0 });
          if (option === "Content") commit({ basis: { keyword: "content" } });
        }}
      />
      {mode === "Fixed" && (
        <InspectorLengthFieldRow
          label={`Basis (${length.unit})`}
          unitLabel="Basis unit"
          value={length}
          units={SIZE_UNITS}
          min={0}
          max={MAX_SIZE_MAGNITUDE}
          onCommit={(next) => commit({ basis: lengthBasis(next) })}
        />
      )}
      {mode === "Content" && typeof flexChild.basis === "object" && "keyword" in flexChild.basis && (
        <label className="flex min-w-0 items-center justify-between gap-2 text-xs text-zinc-500 dark:text-zinc-400">
          Basis keyword
          <select
            aria-label="Basis keyword"
            value={flexChild.basis.keyword}
            onChange={(event) => {
              const keyword = FLEX_BASIS_KEYWORDS.find((entry) => entry === event.target.value);
              if (keyword) commit({ basis: { keyword } });
            }}
            className={cn(inspectorFieldClassName, "w-28 px-1 text-xs")}
          >
            {FLEX_BASIS_KEYWORDS.map((keyword) => (
              <option key={keyword} value={keyword}>
                {BASIS_KEYWORD_LABELS[keyword]}
              </option>
            ))}
          </select>
        </label>
      )}
      <InspectorSegmentedRow
        label="Align self"
        state={stateOf("alignSelf")}
        reset={fieldReset("alignSelf", "align self")}
        options={ALIGN_SELF_OPTIONS}
        activeOption={ALIGN_SELF_VALUE_TO_LABEL[flexChild.alignSelf]}
        onSelect={(option) => commit({ alignSelf: ALIGN_SELF_LABEL_TO_VALUE[option] })}
      />
      <InspectorNumberFieldRow
        live
        label="Order"
        state={stateOf("order")}
        reset={fieldReset("order", "order")}
        value={flexChild.order ?? 0}
        onCommit={(value) => commit({ order: Math.max(-ORDER_LIMIT, Math.min(ORDER_LIMIT, Math.round(value))) })}
      />
      {flexChild.order !== undefined && (
        <p className="px-0.5 text-[11px] text-fg-secondary">
          Order changes the visual position only. The Structure panel, reading order and keyboard order keep the document order.
        </p>
      )}
    </InspectorSection>
  );
}
