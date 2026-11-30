"use client";

import {
  selectStylingTarget,
  useEditorStore,
} from "@/features/editor/stores/useEditorStore";
import type { StyleTargetId } from "@/features/editor/types/styleRules";

/**
 * BC-17.6 — what a computed-style reader reads while a pseudo-element is
 * edited: the PSEUDO-ELEMENT's own computed style
 * (getComputedStyle(element, "::before")), never the originating element's.
 * ::selection and ::backdrop have no reliable computed-style read in every
 * engine (selection exists only while text is selected; backdrop only on an
 * open modal), so they are unmeasurable: Unknown, never a guess.
 */
const MEASURED_PSEUDO: Readonly<Partial<Record<StyleTargetId, string>>> = {
  before: "::before",
  after: "::after",
  marker: "::marker",
  placeholder: "::placeholder",
  "first-line": "::first-line",
  "first-letter": "::first-letter",
};

export interface MeasuredTarget {
  /** The pseudo-element argument for getComputedStyle (undefined: the element). */
  pseudo: string | undefined;
  /** No reliable computed style for this target: readers report Unknown. */
  unmeasurable: boolean;
  /** Part of a reader's cache key (measurements belong to one target). */
  key: string;
}

export function measuredTargetOf(target: StyleTargetId): MeasuredTarget {
  if (target === "element")
    return { pseudo: undefined, unmeasurable: false, key: "" };
  const pseudo = MEASURED_PSEUDO[target];
  return { pseudo, unmeasurable: pseudo === undefined, key: target };
}

export function useMeasuredTarget(): MeasuredTarget {
  return measuredTargetOf(useEditorStore(selectStylingTarget));
}
