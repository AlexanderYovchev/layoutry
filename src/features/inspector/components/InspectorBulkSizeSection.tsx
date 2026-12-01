"use client";

import { constraintPx } from "@/features/editor/types/sizeConstraints";
import { InspectorStateLimitNote } from "@/features/inspector/components/InspectorStateLimitNote";
import { useStateGeometryLimits } from "@/features/inspector/hooks/useStateGeometryLimits";

import { InspectorLogicalDisclosure } from "@/features/inspector/components/InspectorLogicalDisclosure";
import { InspectorLogicalSizeFields } from "@/features/inspector/components/InspectorLogicalFields";
import { InspectorResetButton } from "@/features/inspector/components/InspectorResetButton";
import { InspectorBulkNumberField } from "@/features/inspector/components/InspectorBulkNumberField";
import { InspectorPropertyRow } from "@/features/inspector/components/InspectorPropertyRow";
import { InspectorSection } from "@/features/inspector/components/InspectorSection";
import { withSharedFallback } from "@/features/inspector/types/sharedValue";
import { sharedRowState, stateShared, type EffectiveStateView } from "@/features/inspector/utils/stateSharedValues";
import { useEditorStore } from "@/features/editor/stores/useEditorStore";
import { getSizeConstraints, isValidSizeConstraintValue } from "@/features/editor/types/sizeConstraints";
import type { EditorElementNode } from "@/features/editor/types/document";

interface InspectorBulkSizeSectionProps {
  nodes: readonly EditorElementNode[];
  /** BC-17.5.1: in a state, each element's effective styling (values compare effective, dots stay authored). */
  effective?: readonly EffectiveStateView[];
}

/**
 * The multi-selection Size surface (Checkpoint 1.15.2) — Min/Max only.
 * Bulk Width/Height is deliberately deferred: ElementDimensions is atomic
 * (a node either has an explicit width AND height together, or neither —
 * see ElementDimensions's own doc comment), so a node currently sizing
 * itself naturally has no existing "other axis" to preserve while bulk-
 * writing just one; inventing one (from a live DOM measurement, or a
 * synthesized default) would be exactly the kind of surprising side
 * effect this checkpoint's own brief warns against for Position/Layout.
 * setElementsDimensions/setElementsAspectRatio both already exist at the
 * store layer for a future checkpoint to build a resolved answer on top
 * of — see this checkpoint's report, section J.
 */
export function InspectorBulkSizeSection({ nodes, effective }: InspectorBulkSizeSectionProps) {
  const setElementsSizeConstraintField = useEditorStore((state) => state.setElementsSizeConstraintField);
  const ids = nodes.map((node) => node.id);
  // BC-17.5.1: a Free-layout child's size limits can't change per state (the store refuses them).
  const stateLimits = useStateGeometryLimits(ids);

  const minWidth = stateShared(nodes, effective, "sizeConstraints", (node) => constraintPx(getSizeConstraints(node).minWidth));
  const minWidthAuthored = nodes.some((node) => getSizeConstraints(node).minWidth !== undefined);
  const minHeight = stateShared(nodes, effective, "sizeConstraints", (node) => constraintPx(getSizeConstraints(node).minHeight));
  const minHeightAuthored = nodes.some((node) => getSizeConstraints(node).minHeight !== undefined);
  const maxWidth = stateShared(nodes, effective, "sizeConstraints", (node) => constraintPx(getSizeConstraints(node).maxWidth));
  const maxWidthAuthored = nodes.some((node) => getSizeConstraints(node).maxWidth !== undefined);
  const maxHeight = stateShared(nodes, effective, "sizeConstraints", (node) => constraintPx(getSizeConstraints(node).maxHeight));
  const maxHeightAuthored = nodes.some((node) => getSizeConstraints(node).maxHeight !== undefined);

  return (
    <InspectorSection cssGroup="size" label="Size">
      {stateLimits.size && <InspectorStateLimitNote label="Width and height" reason={stateLimits.size} />}
      {stateLimits.sizeLimits ? <InspectorStateLimitNote label="Size limits" reason={stateLimits.sizeLimits} /> : (<>
      <InspectorPropertyRow label="Min width" state={sharedRowState(minWidth, minWidthAuthored)} reset={<InspectorResetButton onReset={() => setElementsSizeConstraintField(ids, "minWidth", undefined)} disabled={!(nodes.some((node) => getSizeConstraints(node).minWidth !== undefined))} label="Reset min width on all selected elements" />}>
        <InspectorBulkNumberField
          ariaLabel="Min width"
          shared={withSharedFallback(minWidth, 0)}
          min={0}
          onCommit={(value) => isValidSizeConstraintValue(value) && setElementsSizeConstraintField(ids, "minWidth", value)}
        />
      </InspectorPropertyRow>
      <InspectorPropertyRow label="Min height" state={sharedRowState(minHeight, minHeightAuthored)} reset={<InspectorResetButton onReset={() => setElementsSizeConstraintField(ids, "minHeight", undefined)} disabled={!(nodes.some((node) => getSizeConstraints(node).minHeight !== undefined))} label="Reset min height on all selected elements" />}>
        <InspectorBulkNumberField
          ariaLabel="Min height"
          shared={withSharedFallback(minHeight, 0)}
          min={0}
          onCommit={(value) => isValidSizeConstraintValue(value) && setElementsSizeConstraintField(ids, "minHeight", value)}
        />
      </InspectorPropertyRow>
      <InspectorPropertyRow label="Max width" state={sharedRowState(maxWidth, maxWidthAuthored)} reset={<InspectorResetButton onReset={() => setElementsSizeConstraintField(ids, "maxWidth", undefined)} disabled={!(nodes.some((node) => getSizeConstraints(node).maxWidth !== undefined))} label="Reset max width on all selected elements" />}>
        <InspectorBulkNumberField
          ariaLabel="Max width"
          shared={withSharedFallback(maxWidth, 0)}
          min={0}
          onCommit={(value) => isValidSizeConstraintValue(value) && setElementsSizeConstraintField(ids, "maxWidth", value)}
        />
      </InspectorPropertyRow>
      <InspectorPropertyRow label="Max height" state={sharedRowState(maxHeight, maxHeightAuthored)} reset={<InspectorResetButton onReset={() => setElementsSizeConstraintField(ids, "maxHeight", undefined)} disabled={!(nodes.some((node) => getSizeConstraints(node).maxHeight !== undefined))} label="Reset max height on all selected elements" />}>
        <InspectorBulkNumberField
          ariaLabel="Max height"
          shared={withSharedFallback(maxHeight, 0)}
          min={0}
          onCommit={(value) => isValidSizeConstraintValue(value) && setElementsSizeConstraintField(ids, "maxHeight", value)}
        />
      </InspectorPropertyRow>
      {/* BC-17.4.1: logical fields for a non-uniform selection (BC-10/O11): effective Mixed, one field per write. */}
      <InspectorLogicalDisclosure section="size" node={nodes[0]} ids={nodes.map((node) => node.id)} hasLogicalValues={nodes.some((node) => node.logicalSize !== undefined)} subsections={["size"]}>
        <InspectorLogicalSizeFields node={nodes[0]} nodes={nodes} />
      </InspectorLogicalDisclosure>
      </>)}
    </InspectorSection>
  );
}
