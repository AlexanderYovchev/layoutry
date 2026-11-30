"use client";

import { InspectorResetButton } from "@/features/inspector/components/InspectorResetButton";
import { InspectorBulkNumberField } from "@/features/inspector/components/InspectorBulkNumberField";
import { InspectorPropertyRow } from "@/features/inspector/components/InspectorPropertyRow";
import { InspectorSection } from "@/features/inspector/components/InspectorSection";
import { withSharedFallback } from "@/features/inspector/types/sharedValue";
import { sharedRowState, stateShared, type EffectiveStateView } from "@/features/inspector/utils/stateSharedValues";
import { useEditorStore } from "@/features/editor/stores/useEditorStore";
import { getFilterSettings, isValidOpacityValue } from "@/features/editor/types/filters";
import type { EditorElementNode } from "@/features/editor/types/document";

interface InspectorBulkFiltersSectionProps {
  nodes: readonly EditorElementNode[];
  /** BC-17.5.1: in a state, each element's effective styling (values compare effective, dots stay authored). */
  effective?: readonly EffectiveStateView[];
}

/** The multi-selection Filters surface (Checkpoint 1.15.2) — Opacity and Blur, a representative subset (see this checkpoint's report). */
export function InspectorBulkFiltersSection({ nodes, effective }: InspectorBulkFiltersSectionProps) {
  const setElementsFilterField = useEditorStore((state) => state.setElementsFilterField);
  const ids = nodes.map((node) => node.id);

  const opacity = stateShared(nodes, effective, "filters", (node) => getFilterSettings(node).opacity);
  const opacityAuthored = nodes.some((node) => getFilterSettings(node).opacity !== undefined);
  const blur = stateShared(nodes, effective, "filters", (node) => getFilterSettings(node).blur?.value);
  const blurAuthored = nodes.some((node) => getFilterSettings(node).blur?.value !== undefined);

  return (
    <InspectorSection cssGroup="filters" label="Filters">
      <InspectorPropertyRow label="Opacity" state={sharedRowState(opacity, opacityAuthored)} reset={<InspectorResetButton onReset={() => setElementsFilterField(ids, "opacity", undefined)} disabled={!(nodes.some((node) => getFilterSettings(node).opacity !== undefined))} label="Reset opacity on all selected elements" />}>
        <InspectorBulkNumberField
          ariaLabel="Opacity"
          shared={withSharedFallback(opacity, 100)}
          min={0}
          max={100}
          onCommit={(value) => isValidOpacityValue(value) && setElementsFilterField(ids, "opacity", value)}
        />
      </InspectorPropertyRow>
      <InspectorPropertyRow label="Blur" state={sharedRowState(blur, blurAuthored)} reset={<InspectorResetButton onReset={() => setElementsFilterField(ids, "blur", undefined)} disabled={!(nodes.some((node) => getFilterSettings(node).blur !== undefined))} label="Reset blur on all selected elements" />}>
        <InspectorBulkNumberField
          ariaLabel="Blur"
          shared={withSharedFallback(blur, 0)}
          min={0}
          onCommit={(value) => setElementsFilterField(ids, "blur", { value, unit: "px" })}
        />
      </InspectorPropertyRow>
    </InspectorSection>
  );
}
