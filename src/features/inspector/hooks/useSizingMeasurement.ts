"use client";

import { useMemo } from "react";
import { useEditorStore } from "@/features/editor/stores/useEditorStore";
import { useRenderedStyles } from "@/features/inspector/hooks/useRenderedStyles";
import type { MeasuredStyles } from "@/features/inspector/utils/effectiveCss";
import { ancestorIdsOf, annotateSizingContext, SIZING_CONTEXT_PROPERTIES } from "@/features/inspector/utils/sizingContext";

/**
 * BC-17.7.D.1.1 (D1-QA-01 / D1-QA-04): the ONE measurement pass for the
 * multi-selection Layout and Size comparisons — `ids` and every ancestor
 * (parents included), one getComputedStyle each, with the sizing-context
 * properties and the DOM parent, re-read on resize — annotated with each
 * element's inline-size definiteness (sizingContext.ts). Ancestors of a
 * selection are shared (siblings have one chain), so the pass grows by the
 * selection's depth, not its size. Nothing is measured when `ids` is empty.
 */
export function useSizingMeasurement(ids: readonly string[], cssProperties: readonly string[]): MeasuredStyles | null {
  const documentModel = useEditorStore((state) => state.document);
  const measuredIds = ids.length === 0 ? [] : [...new Set([...ids, ...ancestorIdsOf(documentModel, ids)])];
  const properties = useMemo(() => [...new Set([...cssProperties, ...SIZING_CONTEXT_PROPERTIES])], [cssProperties]);
  const raw = useRenderedStyles(measuredIds, properties, { observeResize: true, domParent: true });
  return useMemo(() => annotateSizingContext(raw, documentModel), [raw, documentModel]);
}
