"use client";

import { InspectorStateLimitNote } from "@/features/inspector/components/InspectorStateLimitNote";
import { useStateGeometryLimits } from "@/features/inspector/hooks/useStateGeometryLimits";

import { InspectorLogicalDisclosure } from "@/features/inspector/components/InspectorLogicalDisclosure";
import { InspectorLogicalSizeFields } from "@/features/inspector/components/InspectorLogicalFields";
import { InspectorResetButton } from "@/features/inspector/components/InspectorResetButton";
import { InspectorPropertyRow } from "@/features/inspector/components/InspectorPropertyRow";
import { InspectorSection } from "@/features/inspector/components/InspectorSection";
import { InspectorSizeValueControl, type SizeKeywordOption } from "@/features/inspector/components/InspectorSizeValueControl";
import { sharedRowState, stateShared, type EffectiveStateView } from "@/features/inspector/utils/stateSharedValues";
import { useEditorStore } from "@/features/editor/stores/useEditorStore";
import { getSizeConstraints, type SizeConstraints } from "@/features/editor/types/sizeConstraints";
import {
  isSizeLength,
  MAX_SIZE_KEYWORDS,
  MIN_SIZE_KEYWORDS,
  sizeValueCss,
  WIDTH_KEYWORDS,
  type AnySizeValue,
  type MaxSizeValue,
  type MinSizeValue,
  type SizeUnit,
} from "@/features/editor/types/sizing";
import { getLayoutMode } from "@/features/editor/types/layout";
import { findNodeById, findParentId } from "@/features/editor/utils/findNodeById";
import { canResizeElement } from "@/features/editor/rules/elementCapabilities";
import type { EditorElementNode } from "@/features/editor/types/document";

interface InspectorBulkSizeSectionProps {
  nodes: readonly EditorElementNode[];
  /** BC-17.5.1: in a state, each element's effective styling (values compare effective, dots stay authored). */
  effective?: readonly EffectiveStateView[];
}

type SizeText = string | undefined;

/** A declared size as comparable CSS text (a legacy px number reads as px). */
function declared(value: number | AnySizeValue | undefined): SizeText {
  if (value === undefined) return undefined;
  return typeof value === "number" ? `${value}px` : sizeValueCss(value);
}

function asControlValue(value: number | AnySizeValue | undefined): AnySizeValue | undefined {
  return typeof value === "number" ? { value, unit: "px" } : value;
}

const CONSTRAINTS = [
  { field: "minWidth", label: "Min width", axis: "width" },
  { field: "maxWidth", label: "Max width", axis: "width" },
  { field: "minHeight", label: "Min height", axis: "height" },
  { field: "maxHeight", label: "Max height", axis: "height" },
] as const;

const PX_ONLY: readonly SizeUnit[] = ["px"];

function narrowMax(value: AnySizeValue): MaxSizeValue | undefined {
  if (isSizeLength(value)) return value;
  const keyword = MAX_SIZE_KEYWORDS.find((option) => option === value.keyword);
  return keyword ? { keyword } : undefined;
}
function narrowMin(value: AnySizeValue): MinSizeValue | undefined {
  if (isSizeLength(value)) return value;
  const keyword = MIN_SIZE_KEYWORDS.find((option) => option === value.keyword);
  return keyword ? { keyword } : undefined;
}

/**
 * The multi-selection Size surface. BC-17.7.D: Width and Height are
 * independent typed fields (any size unit or keyword), so a bulk write
 * sets ONE axis on every element and keeps each element's other axis,
 * resize shift and every other field (one Undo step, validated before
 * mutation — the store's setElementsSizeAxis). Values compare by the
 * DECLARED size (sizes are declarations; a 50% width is Shared even when
 * the parents differ, and the Canvas shows each used size). A selection
 * with a Free-layout child doesn't offer Width/Height (its box is X/Y/W/H;
 * the store refuses such a write) and keeps its limits px (Free resizing
 * reads px only). Elements that can't be resized aren't size targets.
 */
export function InspectorBulkSizeSection({ nodes, effective }: InspectorBulkSizeSectionProps) {
  const setElementsSizeAxis = useEditorStore((state) => state.setElementsSizeAxis);
  const setElementsTypedSizeConstraint = useEditorStore((state) => state.setElementsTypedSizeConstraint);
  const documentModel = useEditorStore((state) => state.document);
  const ids = nodes.map((node) => node.id);
  // BC-17.5.1: a Free-layout child's size limits can't change per state (the store refuses them).
  const stateLimits = useStateGeometryLimits(ids);
  const hasFreeChild = nodes.some((node) => {
    const parentId = findParentId(documentModel, node.id);
    const parent = parentId ? findNodeById(documentModel, parentId) : undefined;
    return parent !== undefined && getLayoutMode(parent) === "free";
  });
  const resizable = nodes.filter((node) => canResizeElement(node.tag));

  function commitConstraint(field: keyof SizeConstraints, next: AnySizeValue | undefined) {
    // A px length is written as the legacy number (it prints exactly as before).
    if (next === undefined) return setElementsTypedSizeConstraint(ids, field, undefined);
    if (isSizeLength(next) && next.unit === "px") return setElementsTypedSizeConstraint(ids, field, next.value);
    const value = field.startsWith("max") ? narrowMax(next) : narrowMin(next);
    if (value) setElementsTypedSizeConstraint(ids, field, value);
  }

  return (
    <InspectorSection cssGroup="size" label="Size">
      {stateLimits.size && <InspectorStateLimitNote label="Width and height" reason={stateLimits.size} />}
      {!stateLimits.size && !effective && resizable.length > 0 && (
        hasFreeChild ? (
          <p role="note" className="text-[11px] text-fg-secondary">
            Width and height aren&apos;t offered: a selected element is placed in a Free layout, where its box is set by X, Y, W and H.
          </p>
        ) : (
          (["width", "height"] as const).map((axis) => {
            const label = axis === "width" ? "Width" : "Height";
            const shared = stateShared(resizable, undefined, "size", (node) => declared(node.size?.[axis]));
            const authored = resizable.some((node) => node.size?.[axis] !== undefined);
            const first = resizable[0]?.size?.[axis];
            return (
              <InspectorPropertyRow
                key={axis}
                label={label}
                state={sharedRowState(shared, authored)}
                reset={<InspectorResetButton onReset={() => setElementsSizeAxis(ids, axis, undefined)} disabled={!authored} label={`Reset ${axis} on all selected elements`} />}
              >
                <InspectorSizeValueControl
                  ariaLabel={label}
                  value={shared.kind === "same" ? first : undefined}
                  mixed={shared.kind !== "same"}
                  keywords={WIDTH_KEYWORDS}
                  onCommit={(next) => setElementsSizeAxis(ids, axis, next)}
                />
              </InspectorPropertyRow>
            );
          })
        )
      )}
      {stateLimits.sizeLimits ? <InspectorStateLimitNote label="Size limits" reason={stateLimits.sizeLimits} /> : (<>
      {CONSTRAINTS.map(({ field, label }) => {
        const shared = stateShared(nodes, effective, "sizeConstraints", (node) => declared(getSizeConstraints(node)[field]));
        const authored = nodes.some((node) => getSizeConstraints(node)[field] !== undefined);
        const source = effective ? effective.map((view) => view.node) : nodes;
        const first = source[0] ? getSizeConstraints(source[0])[field] : undefined;
        const isMax = field.startsWith("max");
        const keywords: readonly SizeKeywordOption[] = hasFreeChild ? [] : isMax ? MAX_SIZE_KEYWORDS : MIN_SIZE_KEYWORDS;
        return (
          <InspectorPropertyRow
            key={field}
            label={label}
            state={sharedRowState(shared, authored)}
            reset={<InspectorResetButton onReset={() => commitConstraint(field, undefined)} disabled={!authored} label={`Reset ${label.toLowerCase()} on all selected elements`} />}
          >
            <InspectorSizeValueControl
              ariaLabel={label}
              value={shared.kind === "same" ? asControlValue(first) : undefined}
              mixed={shared.kind !== "same"}
              keywords={keywords}
              units={hasFreeChild ? PX_ONLY : undefined}
              unsetPlaceholder={isMax ? "None" : "Auto"}
              onCommit={(next) => commitConstraint(field, next)}
            />
          </InspectorPropertyRow>
        );
      })}
      {/* BC-17.4.1: logical fields for a non-uniform selection (BC-10/O11): effective Mixed, one field per write. */}
      <InspectorLogicalDisclosure section="size" node={nodes[0]} ids={nodes.map((node) => node.id)} hasLogicalValues={nodes.some((node) => node.logicalSize !== undefined)} subsections={["size"]}>
        <InspectorLogicalSizeFields node={nodes[0]} nodes={nodes} />
      </InspectorLogicalDisclosure>
      </>)}
    </InspectorSection>
  );
}
