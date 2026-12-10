"use client";

import { useMemo } from "react";
import { selectStylingCondition, useEditorStore } from "@/features/editor/stores/useEditorStore";
import { conditionalSizesOf } from "@/features/inspector/utils/conditionalSizingNodes";
import { useRenderedStyles } from "@/features/inspector/hooks/useRenderedStyles";
import type { MeasuredStyles } from "@/features/inspector/utils/effectiveCss";
import {
  ancestorIdsOf,
  annotateSizingContext,
  SIZING_CONTEXT_PROPERTIES,
} from "@/features/inspector/utils/sizingContext";

/**
 * BC-17.7.D.1.1 (D1-QA-01 / D1-QA-04): the ONE measurement pass for the
 * multi-selection Layout and Size comparisons — `ids` and every ancestor
 * (parents included), one getComputedStyle each, with the sizing-context
 * properties and the DOM parent, re-read on resize — annotated with each
 * element's inline-size definiteness (sizingContext.ts). Ancestors of a
 * selection are shared (siblings have one chain), so the pass grows by the
 * selection's depth, not its size. Nothing is measured when `ids` is empty.
 *
 * BC-17.7.E.1 (E-QA-04): the annotations read each element's authored sizes
 * as the measured surface shows them — its effective node under the states
 * Design simulates for this selection and condition (forcedStateTargets),
 * markup states (Disabled, Checked…) included — not its Default values.
 */
export function useSizingMeasurement(ids: readonly string[], cssProperties: readonly string[]): MeasuredStyles | null {
  const documentModel = useEditorStore((state) => state.document);
  const selectionIds = useEditorStore((state) => state.selection.ids);
  const condition = useEditorStore(selectStylingCondition);
  const measuredIds = ids.length === 0 ? [] : [...new Set([...ids, ...ancestorIdsOf(documentModel, ids)])];
  const properties = useMemo(() => [...new Set([...cssProperties, ...SIZING_CONTEXT_PROPERTIES])], [cssProperties]);
  const raw = useRenderedStyles(measuredIds, properties, { observeResize: true, domParent: true });
  return useMemo(
    () => (raw ? annotateSizingContext(raw, documentModel, conditionalSizesOf(documentModel, selectionIds, condition)) : null),
    [raw, documentModel, selectionIds, condition],
  );
}
