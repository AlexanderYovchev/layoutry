"use client";

import type { ReactNode } from "react";
import { InspectorSegmentedRow } from "@/features/inspector/components/InspectorSegmentedRow";
import { InspectorSharedValueNote } from "@/features/inspector/components/InspectorSharedValueNote";
import type { SharedValue } from "@/features/inspector/types/sharedValue";
import { effectiveRowState } from "@/features/inspector/utils/effectiveCss";

interface InspectorEffectiveSegmentedRowProps {
  label: string;
  help?: string;
  options: readonly string[];
  /** The selection's EFFECTIVE value (normalized computed CSS), folded across the elements. */
  shared: SharedValue<string>;
  /** The option a shared effective value shows (undefined: none of the options — said in a note). */
  optionOf: (value: string) => string | undefined;
  /** Whether any element authors this setting (the row's state dot), as for every bulk row. */
  authored: boolean;
  onSelect: (option: string) => void;
  reset?: ReactNode;
  disabled?: boolean;
}

/**
 * BC-17.7.C.1 (C-QA-01/02) — one multi-selection segmented row on an
 * effective value: an option is active only when every element renders
 * the same value and it is one of the options; Mixed shows no active
 * option (and the mixed state dot); Unknown and a shared value outside the
 * options are explained under the row. Selecting an option writes only
 * this setting, on every element (the caller's per-field patch).
 */
export function InspectorEffectiveSegmentedRow({ label, help, options, shared, optionOf, authored, onSelect, reset, disabled }: InspectorEffectiveSegmentedRowProps) {
  const option = shared.kind === "same" ? optionOf(shared.value) : undefined;
  const note: SharedValue<string> = shared.kind === "same" && option === undefined ? { kind: "same-other", label: shared.value } : shared;
  return (
    <>
      <InspectorSegmentedRow
        label={label}
        help={help}
        options={[...options]}
        activeOption={option ?? ""}
        state={effectiveRowState(shared, authored)}
        reset={reset}
        onSelect={onSelect}
        disabled={disabled}
      />
      <InspectorSharedValueNote shared={note} />
    </>
  );
}
