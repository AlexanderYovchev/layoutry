"use client";

import { useState } from "react";
import { InspectorNumericValueControl, type NumericOrAuto } from "@/features/inspector/components/InspectorNumericValueControl";
import { InspectorResetButton } from "@/features/inspector/components/InspectorResetButton";
import { InspectorSegmentedRow } from "@/features/inspector/components/InspectorSegmentedRow";
import { sharedRowState } from "@/features/inspector/utils/stateSharedValues";
import type { SharedValue } from "@/features/inspector/types/sharedValue";
import { effectiveAspectRatioPreset } from "@/features/inspector/utils/aspectRatioEffectiveValues";
import { useEditorStore } from "@/features/editor/stores/useEditorStore";
import {
  ASPECT_RATIO_PRESETS,
  detectAspectRatioPreset,
  isValidAspectRatioValue,
  type AspectRatioPresetKey,
  type AspectRatioValue,
} from "@/features/editor/types/aspectRatio";
import type { EditorElementNode } from "@/features/editor/types/document";

interface InspectorBulkAspectRatioFieldsProps {
  nodes: readonly EditorElementNode[];
  /** The effective comparison (sharedAspectRatio), computed by the Size section so an Unknown reason joins its one note list. */
  effective: SharedValue<string>;
}

const PRESET_OPTIONS = ASPECT_RATIO_PRESETS.map((preset) => preset.label);
const PRESET_TOOLTIPS = Object.fromEntries(ASPECT_RATIO_PRESETS.map((preset) => [preset.label, preset.description]));
const NO_ACTIVE_OPTION = "";
const MIN_RATIO_COMPONENT = 0.01;
const DEFAULT_CUSTOM_RATIO: Extract<AspectRatioValue, { mode: "ratio" }> = { mode: "ratio", width: 1, height: 1 };
const ASPECT_RATIO_HELP =
  "Aspect ratio affects sizing when at least one dimension can adjust. If width and height are both fixed, aspect ratio may not visibly change the box. Applies to every selected element.";

function labelOf(key: AspectRatioPresetKey): string {
  return ASPECT_RATIO_PRESETS.find((preset) => preset.key === key)?.label ?? NO_ACTIVE_OPTION;
}

function authoredOf(node: EditorElementNode): AspectRatioValue | undefined {
  return node.aspectRatio !== undefined && isValidAspectRatioValue(node.aspectRatio) ? node.aspectRatio : undefined;
}

/**
 * BC-17.7.D.1.1 (D1-QA-02) — the multi-selection CSS `aspect-ratio` row
 * (BC-10 / O11: compatible selections, effective values, atomic). Compared by
 * EFFECTIVE value (aspectRatioEffectiveValues): equivalent ratios and Auto vs
 * unset are Shared; a known difference is Mixed; unreadable or identity-only is
 * Unknown with its reason. Every choice writes the chosen value to every
 * selected element through the store's validated, one-Undo-step
 * setElementsAspectRatio — choosing the option that is already active (the
 * primary's own value) still updates the others. Only `aspect-ratio` is
 * written: width, height, limits and the resize-lock preference
 * (aspectRatioLocked) are untouched. Hidden in states (as the single control).
 */
export function InspectorBulkAspectRatioFields({ nodes, effective }: InspectorBulkAspectRatioFieldsProps) {
  const setElementsAspectRatio = useEditorStore((state) => state.setElementsAspectRatio);
  const ids = nodes.map((node) => node.id);
  const authored = nodes.map(authoredOf);
  const authoredKey = JSON.stringify(authored);
  const identical = authored.every((value) => JSON.stringify(value) === JSON.stringify(authored[0]));
  const anySet = authored.some((value) => value !== undefined);
  const primary = authored[0];

  // Which option the effective value matches; authored-identical values keep their own detected preset.
  const effectiveKey: AspectRatioPresetKey | undefined =
    effective.kind !== "same" ? undefined : identical ? (primary ? detectAspectRatioPreset(primary) : undefined) : effectiveAspectRatioPreset(effective.value);

  // Custom stays open while the user edits; re-derived when the selection or any authored value changes
  // outside this control (Undo/Redo) — the same staleness guard the single control uses.
  const selectionKey = ids.join("\u0001");
  const [customMode, setCustomMode] = useState(() => effectiveKey === "custom");
  const [skipNextResync, setSkipNextResync] = useState(false);
  const [lastSelection, setLastSelection] = useState(selectionKey);
  const [lastAuthored, setLastAuthored] = useState(authoredKey);
  if (selectionKey !== lastSelection || authoredKey !== lastAuthored) {
    const selectionChanged = selectionKey !== lastSelection;
    setLastSelection(selectionKey);
    setLastAuthored(authoredKey);
    if (skipNextResync && !selectionChanged) setSkipNextResync(false);
    else {
      setSkipNextResync(false);
      setCustomMode(effectiveKey === "custom");
    }
  }

  const activeKey = customMode ? "custom" : effectiveKey;
  const sharedRatio = identical && primary?.mode === "ratio" ? primary : undefined;
  const customRatio = sharedRatio ?? (primary?.mode === "ratio" ? primary : DEFAULT_CUSTOM_RATIO);

  function commit(next: AspectRatioValue | undefined) {
    setSkipNextResync(true);
    setElementsAspectRatio(ids, next);
  }

  function handlePresetSelect(label: string) {
    const preset = ASPECT_RATIO_PRESETS.find((candidate) => candidate.label === label);
    if (!preset) return;
    if (preset.key === "custom") {
      setCustomMode(true);
      // Every element already holds the same ratio: just reveal the fields. Otherwise the primary's
      // ratio (or 1:1) is written to every element — an explicit choice always reaches the others.
      if (!sharedRatio) commit(customRatio);
      return;
    }
    setCustomMode(false);
    if (preset.value) commit(preset.value);
  }

  function commitCustom(part: "width" | "height", next: NumericOrAuto) {
    if (typeof next !== "number") return;
    commit({ ...customRatio, [part]: next });
  }

  const note =
    effective.kind === "same" && !identical
      ? "Every selected element renders this ratio, set in different ways. Choosing an option writes it to all of them."
      : effective.kind === "mixed"
        ? "The selected elements use different aspect ratios. Choosing an option writes it to all of them."
        : undefined;

  return (
    <>
      <InspectorSegmentedRow
        label="Aspect Ratio"
        help={ASPECT_RATIO_HELP}
        options={PRESET_OPTIONS}
        activeOption={activeKey ? labelOf(activeKey) : NO_ACTIVE_OPTION}
        onSelect={handlePresetSelect}
        optionTooltips={PRESET_TOOLTIPS}
        state={sharedRowState(effective, anySet)}
        reset={
          <InspectorResetButton
            onReset={() => {
              setCustomMode(false);
              commit(undefined);
            }}
            disabled={!anySet}
            label="Reset aspect ratio on all selected elements"
          />
        }
      />
      {note && (
        <p role="note" className="text-[11px] text-fg-secondary">
          {note}
        </p>
      )}
      {activeKey === "custom" && (
        <div className="flex items-center justify-center gap-2">
          <InspectorNumericValueControl
            ariaLabel="Aspect ratio width"
            value={customRatio.width}
            min={MIN_RATIO_COMPONENT}
            step={0.1}
            onCommit={(next) => commitCustom("width", next)}
          />
          <span aria-hidden="true" className="text-zinc-400 dark:text-zinc-500">
            :
          </span>
          <InspectorNumericValueControl
            ariaLabel="Aspect ratio height"
            value={customRatio.height}
            min={MIN_RATIO_COMPONENT}
            step={0.1}
            onCommit={(next) => commitCustom("height", next)}
          />
        </div>
      )}
    </>
  );
}
