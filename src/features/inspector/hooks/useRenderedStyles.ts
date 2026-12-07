"use client";

import { useLayoutEffect, useState } from "react";
import {
  selectStylingCondition,
  useEditorStore,
} from "@/features/editor/stores/useEditorStore";
import { canonicalConditionKey } from "@/features/editor/types/styleRules";
import { findNodeById } from "@/features/editor/utils/findNodeById";
import {
  UNMEASURABLE_ROW,
  type MeasuredStyles,
} from "@/features/inspector/utils/effectiveCss";
import { useMeasuredTarget } from "@/features/inspector/hooks/useMeasuredTarget";
import { useSimulationRevision } from "@/features/inspector/hooks/useSimulationRevision";

function sameMeasurements(a: MeasuredStyles, b: MeasuredStyles): boolean {
  if (a.size !== b.size) return false;
  for (const [id, row] of a) {
    const other = b.get(id);
    if (!other) return false;
    for (const key of Object.keys(row))
      if (row[key] !== other[key]) return false;
  }
  return true;
}

/**
 * The computed values of `cssProperties` (kebab-case) for each of
 * `nodeIds`, read from their rendered Canvas elements (BC-10.3) — the
 * generalisation of BC-05.4's useRenderedPaddings, for every multi-
 * selection section whose values can differ by tag default, inheritance
 * or relative units.
 *
 * - One layout effect per document or selection change reads every
 *   listed element once (one getComputedStyle each; the browser computes
 *   style for the whole batch at most once), before paint, so the
 *   Inspector never shows a stale value after an edit, Undo or Redo.
 * - An element that isn't rendered is missing from the result, so the
 *   caller sees "unknown", never a default.
 * - Off-screen elements and elements hidden by CSS (display: none) are
 *   still in the DOM and are read normally: computed values don't need a
 *   box.
 * - When nothing changed, the previous object is kept, so a section
 *   doesn't re-render for nothing.
 * Display only: nothing measured is ever written to the document.
 *
 * BC-17.7.C.1 (C-QA-01): `observeResize` also re-reads when a measured
 * element's box changes size without a document change (the canvas width,
 * a parent's resize): resolved grid tracks and percentage gaps depend on
 * it. One ResizeObserver for all the elements; its initial notification
 * (sent for every observed element) is skipped — that read just happened.
 */
export function useRenderedStyles(
  nodeIds: readonly string[],
  cssProperties: readonly string[],
  options?: { observeResize?: boolean },
): MeasuredStyles | null {
  const documentModel = useEditorStore((state) => state.document);
  // BC-17.5.1: measurements belong to the edited state (the Design simulation changes computed values).
  const condition = useEditorStore(selectStylingCondition);
  const conditionKey = condition ? canonicalConditionKey(condition) : "";
  // BC-17.6: and to the edited target (a pseudo-element is read itself).
  const measuredTarget = useMeasuredTarget();
  const key = `${nodeIds.join("\u0000")}\u0001${cssProperties.join(",")}\u0001${conditionKey}\u0001${measuredTarget.key}`;
  const [measured, setMeasured] = useState<{
    key: string;
    styles: MeasuredStyles;
  } | null>(null);
  // Re-read after the simulation has applied (or removed) data-ly-force, never before it.
  const simulationRevision = useSimulationRevision();
  const observeResize = options?.observeResize === true;
  const [resizeRevision, setResizeRevision] = useState(0);

  useLayoutEffect(() => {
    if (!observeResize || nodeIds.length === 0 || typeof ResizeObserver === "undefined") return;
    let initial = true;
    const observer = new ResizeObserver(() => {
      if (initial) {
        initial = false;
        return;
      }
      setResizeRevision((revision) => revision + 1);
    });
    for (const nodeId of nodeIds) {
      const target = window.document.querySelector<HTMLElement>(`[data-document-surface] [data-node-id="${CSS.escape(nodeId)}"]`);
      if (target) observer.observe(target);
    }
    return () => observer.disconnect();
    // The observed elements are the ones the measurement reads (same key); re-observe when the Canvas re-renders them.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [observeResize, key, documentModel]);

  useLayoutEffect(() => {
    if (nodeIds.length === 0) return;
    const styles = new Map<string, Record<string, string>>();
    for (const nodeId of nodeIds) {
      const target = window.document.querySelector<HTMLElement>(
        `[data-document-surface] [data-node-id="${CSS.escape(nodeId)}"]`,
      );
      if (!target || measuredTarget.unmeasurable) {
        // BC-17.5.1 (O11): in a state, or for an element with state rules, its authored value isn't
        // demonstrably what renders, so an unreadable element is Unknown (no authored fallback).
        if (
          measuredTarget.unmeasurable ||
          conditionKey !== "" ||
          (findNodeById(documentModel, nodeId)?.styleRules?.length ?? 0) > 0
        )
          styles.set(nodeId, UNMEASURABLE_ROW);
        continue;
      }
      const computed = window.getComputedStyle(target, measuredTarget.pseudo);
      const row: Record<string, string> = {};
      for (const property of cssProperties)
        row[property] = computed.getPropertyValue(property);
      styles.set(nodeId, row);
    }
    // eslint-disable-next-line react-hooks/set-state-in-effect -- a DOM measurement can only happen after the Canvas commits; same reason as useRenderedPaddings
    setMeasured((previous) =>
      previous &&
      previous.key === key &&
      sameMeasurements(previous.styles, styles)
        ? previous
        : { key, styles },
    );
    // nodeIds/cssProperties are captured by `key`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, documentModel, simulationRevision, resizeRevision]);

  return measured && measured.key === key ? measured.styles : null;
}
