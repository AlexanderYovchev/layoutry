"use client";

import type { ReactNode } from "react";
import { InspectorLengthFieldRow } from "@/features/inspector/components/InspectorLengthFieldRow";
import type { GapValue } from "@/features/editor/types/flowLayout";
import { MAX_SIZE_MAGNITUDE, SIZE_UNITS, type SizeLength } from "@/features/editor/types/sizing";
import type { PropertyState } from "@/features/inspector/types/propertyState";

/** A gap as a typed length (a legacy px number reads as px). */
export function gapAsLength(gap: GapValue): SizeLength {
  return typeof gap === "number" ? { value: gap, unit: "px" } : gap;
}

/** The stored form of an edited gap: px stays the legacy plain number (byte-identical output), any other unit is typed. */
export function lengthAsGap(length: SizeLength): GapValue {
  return length.unit === "px" ? length.value : length;
}

/** Two gaps are the same value (a px number and a typed px length are the same CSS). */
export function sameGap(a: GapValue, b: GapValue): boolean {
  const left = gapAsLength(a);
  const right = gapAsLength(b);
  return left.value === right.value && left.unit === right.unit;
}

interface InspectorGapRowProps {
  label: string;
  value: GapValue;
  onCommit: (value: GapValue) => void;
  state?: PropertyState;
  reset?: ReactNode;
}

/** BC-17.7.C — a Flex/Grid gap with a unit (px, %, rem, em and the viewport units). */
export function InspectorGapRow({ label, value, onCommit, state, reset }: InspectorGapRowProps) {
  return (
    <InspectorLengthFieldRow
      label={label}
      value={gapAsLength(value)}
      units={SIZE_UNITS}
      min={0}
      max={MAX_SIZE_MAGNITUDE}
      state={state}
      reset={reset}
      onCommit={(length) => onCommit(lengthAsGap(length))}
    />
  );
}
