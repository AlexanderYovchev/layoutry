"use client";

import { InspectorStateLimitNote } from "@/features/inspector/components/InspectorStateLimitNote";
import { useStateGeometryLimits } from "@/features/inspector/hooks/useStateGeometryLimits";

import { InspectorLogicalDisclosure } from "@/features/inspector/components/InspectorLogicalDisclosure";
import { InspectorLogicalSpacingFields } from "@/features/inspector/components/InspectorLogicalFields";
import { InspectorResetButton } from "@/features/inspector/components/InspectorResetButton";
import { InspectorBulkNumberField } from "@/features/inspector/components/InspectorBulkNumberField";
import { InspectorPropertyRow } from "@/features/inspector/components/InspectorPropertyRow";
import { InspectorSection } from "@/features/inspector/components/InspectorSection";
import { useRenderedPaddings, type RenderedPadding } from "@/features/inspector/hooks/useRenderedPadding";
import type { SharedValue } from "@/features/inspector/types/sharedValue";
import type { PropertyState } from "@/features/inspector/types/propertyState";
import { useEditorStore } from "@/features/editor/stores/useEditorStore";
import { EDGE_SIDES, getElementSpacing, hasAuthoredEdge, type EdgeValues } from "@/features/editor/types/spacing";
import type { EditorElementNode } from "@/features/editor/types/document";
import type { EffectiveStateView } from "@/features/inspector/utils/stateSharedValues";
import { effectivePhysicalEdges, resolveFlowContext } from "@/features/editor/utils/flowContext";

interface InspectorBulkSpacingSectionProps {
  nodes: readonly EditorElementNode[];
  /** BC-17.5.1: in a state, each element's effective styling (values compare effective, dots stay authored). */
  effective?: readonly EffectiveStateView[];
}

/**
 * The one number every side of every node in the selection shows for this
 * box, or "mixed". Each side's effective value is its authored value, else
 * what it renders as (`unset`: the measured padding, or 0 for margin).
 */
function sharedEffectiveValue(boxes: readonly EdgeValues[], unset: (index: number) => RenderedPadding): SharedValue<number> {
  let shared: number | null = null;
  for (const [index, box] of boxes.entries()) {
    const fallback = unset(index);
    for (const side of EDGE_SIDES) {
      const value = box[side] ?? fallback[side];
      if (shared === null) shared = value;
      else if (value !== shared) return { kind: "mixed" };
    }
  }
  return shared === null ? { kind: "mixed" } : { kind: "same", value: shared };
}

/** Mixed when the shown values differ; otherwise set when any node authors this box (0 included), else unset. */
function rowState(shown: SharedValue<number>, boxes: readonly EdgeValues[]): PropertyState {
  if (shown.kind === "mixed") return "mixed";
  return boxes.some((box) => hasAuthoredEdge(box)) ? "set" : "unset";
}

const BASELINE: RenderedPadding = { top: 0, right: 0, bottom: 0, left: 0 };

/**
 * The multi-selection Spacing surface (Checkpoint 1.15.2) — one uniform
 * value per box (Margin, Padding), applied to all four sides of every
 * targeted node in a single commit via setElementsSpacingAllSides. Per-
 * individual-side bulk editing (top/right/bottom/left independently) is
 * deferred, the same scoping choice this checkpoint made for Border.
 *
 * Shown values (BC-05.4): each node's EFFECTIVE spacing, the same values
 * a single selection shows — an authored side as authored (0 included),
 * an unset padding side as the Canvas renders it (useRenderedPaddings: a
 * button's own 8 / 16), an unset margin side as the base stylesheet's 0.
 * The field shows one number only when every side of every selected node
 * has it, else "Mixed". So a button (8 / 16) and a heading (0) read Mixed,
 * and two nodes that both render 16 read 16 even if only one authors it.
 * Nothing measured is ever written: typing still writes exactly the typed
 * value to all four sides of every node, one history entry.
 *
 * The row's state follows authored data, never the shown number: "set"
 * when any selected node authors a side of the box (an authored 0
 * counts), "unset" when none does, "mixed" when the shown values differ.
 */
export function InspectorBulkSpacingSection({ nodes, effective }: InspectorBulkSpacingSectionProps) {
  const setElementsSpacingAllSides = useEditorStore((state) => state.setElementsSpacingAllSides);
  const setElementsSettings = useEditorStore((state) => state.setElementsSettings);
  const ids = nodes.map((node) => node.id);
  // BC-17.5.1: Free-layout margins / padding the edited state can't hold for any selected element.
  const stateLimits = useStateGeometryLimits(ids);

  const documentModel = useEditorStore((state) => state.document);
  const margins = nodes.map((node) => getElementSpacing(node).margin);
  const paddings = nodes.map((node) => getElementSpacing(node).padding);
  // BC-17.5.1 (O11): in a state the shown values come from each element's EFFECTIVE styling
  // (Default and every rule that applies under the simulation); dots and resets stay authored.
  const valueNodes = effective ? effective.map((view) => view.node) : nodes;
  const valueMargins = valueNodes.map((node) => getElementSpacing(node).margin);
  const valuePaddings = valueNodes.map((node) => getElementSpacing(node).padding);
  const spacingUnknown = effective?.some((view) => view.unknown.has("spacing")) ?? false;
  // BC-17.4 (O11, P-2): Mixed compares EFFECTIVE values. A logical margin
  // wins over the physical side it maps to, so each element's effective
  // margin comes from the model through its own flow context (measuring
  // margin would also pick up the resize-anchor offset). With dir=auto the
  // mapping is unknowable: "unresolved", never a guessed value.
  const effectiveMargins = valueNodes.map((node, index) => effectivePhysicalEdges(valueMargins[index], node.spacing?.marginLogical, resolveFlowContext(documentModel, node)));
  // An element with logical padding is measured on every side: its computed padding already applies the mapping.
  const effectivePaddings = valueNodes.map((node, index) => (node.spacing?.paddingLogical ? {} : valuePaddings[index]));
  // Measure only nodes with an unset (or logically mapped) padding side.
  const rendered = useRenderedPaddings(
    nodes.filter((_node, index) => EDGE_SIDES.some((side) => effectivePaddings[index][side] === undefined)).map((node) => node.id),
  );

  const margin: SharedValue<number> = spacingUnknown || effectiveMargins.some((edges) => edges === "content-dependent")
    ? { kind: "unresolved" }
    : sharedEffectiveValue(effectiveMargins.map((edges) => (edges === "content-dependent" ? {} : edges)), () => BASELINE);
  const padding: SharedValue<number> = spacingUnknown ? { kind: "unresolved" } : sharedEffectiveValue(effectivePaddings, (index) => rendered?.get(nodes[index].id) ?? BASELINE);

  return (
    <InspectorSection cssGroup="spacing" label="Spacing">
      {stateLimits.margin ? <InspectorStateLimitNote label="Margin" reason={stateLimits.margin} /> : <InspectorPropertyRow label="Margin" state={rowState(margin, margins)} reset={<InspectorResetButton onReset={() => setElementsSettings(ids, "margin", undefined)} disabled={!(margins.some((box) => Object.keys(box ?? {}).length > 0))} label="Reset margin on all selected elements" />}>
        <InspectorBulkNumberField ariaLabel="Margin" shared={margin} onCommit={(value) => setElementsSpacingAllSides(ids, "margin", value)} />
      </InspectorPropertyRow>}
      {stateLimits.padding ? <InspectorStateLimitNote label="Padding" reason={stateLimits.padding} /> : <InspectorPropertyRow label="Padding" state={rowState(padding, paddings)} reset={<InspectorResetButton onReset={() => setElementsSettings(ids, "padding", undefined)} disabled={!(paddings.some((box) => Object.keys(box ?? {}).length > 0))} label="Reset padding on all selected elements" />}>
        <InspectorBulkNumberField ariaLabel="Padding" shared={padding} onCommit={(value) => setElementsSpacingAllSides(ids, "padding", value)} />
      </InspectorPropertyRow>}
      {/* BC-17.4.1: logical fields for a non-uniform selection (BC-10/O11): effective Mixed, one field per write. */}
      <InspectorLogicalDisclosure section="spacing" node={nodes[0]} ids={nodes.map((node) => node.id)} hasLogicalValues={nodes.some((node) => node.spacing?.marginLogical !== undefined || node.spacing?.paddingLogical !== undefined)} subsections={["spacing"]}>
        <InspectorLogicalSpacingFields node={nodes[0]} nodes={nodes} />
      </InspectorLogicalDisclosure>
    </InspectorSection>
  );
}
