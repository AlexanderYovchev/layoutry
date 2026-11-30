"use client";

import { InspectorSection } from "@/features/inspector/components/InspectorSection";
import { InspectorShapeGrid } from "@/features/inspector/components/InspectorShapeGrid";
import { sharedRowState, stateShared, type EffectiveStateView } from "@/features/inspector/utils/stateSharedValues";
import { useEditorStore } from "@/features/editor/stores/useEditorStore";
import { getShapePreset } from "@/features/editor/types/shape";
import type { EditorElementNode } from "@/features/editor/types/document";

interface InspectorBulkShapeSectionProps {
  nodes: readonly EditorElementNode[];
  /** BC-17.5.1: in a state, each element's effective styling (values compare effective, dots stay authored). */
  effective?: readonly EffectiveStateView[];
}

/** The multi-selection Shape surface (Checkpoint 1.15.4) — same "same"/"mixed" read as every other bulk section (resolveSharedValue), and the exact same InspectorShapeGrid single-selection uses, so both surfaces can never visually drift apart. Selecting any preset applies it to every selected node in one atomic, one-history-entry bulk command (setElementsShape). */
export function InspectorBulkShapeSection({ nodes, effective }: InspectorBulkShapeSectionProps) {
  const setElementsShape = useEditorStore((state) => state.setElementsShape);
  const ids = nodes.map((node) => node.id);

  const shape = stateShared(nodes, effective, "shape", (node) => getShapePreset(node));
  const shapeAuthored = nodes.some((node) => node.shape !== undefined);
  const activePreset = shape.kind === "same" ? shape.value : undefined;

  return (
    <InspectorSection cssGroup="shape" label="Shape">
      <InspectorShapeGrid
        activePreset={activePreset}
        state={sharedRowState(shape, shapeAuthored)}
        onSelect={(next) => setElementsShape(ids, next)}
      />
      <p className="px-0.5 text-[11px] text-fg-secondary">
        Shapes use CSS clip-path and may clip child content outside the visible area.
      </p>
    </InspectorSection>
  );
}
