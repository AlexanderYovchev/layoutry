"use client";

import { InspectorStateLimitNote } from "@/features/inspector/components/InspectorStateLimitNote";
import { useStateGeometryLimits } from "@/features/inspector/hooks/useStateGeometryLimits";

import { InspectorBulkAspectRatioFields } from "@/features/inspector/components/InspectorBulkAspectRatioFields";
import { sharedAspectRatio } from "@/features/inspector/utils/aspectRatioEffectiveValues";
import { InspectorLogicalDisclosure } from "@/features/inspector/components/InspectorLogicalDisclosure";
import { InspectorLogicalSizeFields } from "@/features/inspector/components/InspectorLogicalFields";
import { InspectorResetButton } from "@/features/inspector/components/InspectorResetButton";
import { InspectorPropertyRow } from "@/features/inspector/components/InspectorPropertyRow";
import { InspectorSection } from "@/features/inspector/components/InspectorSection";
import { InspectorSizeValueControl, type SizeKeywordOption } from "@/features/inspector/components/InspectorSizeValueControl";
import { sharedRowState, type EffectiveStateView } from "@/features/inspector/utils/stateSharedValues";
import { useSizingMeasurement } from "@/features/inspector/hooks/useSizingMeasurement";
import { documentWritingModeIsDefault } from "@/features/inspector/utils/sizingContext";
import { sharedExplanation, sharedPlaceholder, type SharedValue } from "@/features/inspector/types/sharedValue";
import type { MeasuredStyles } from "@/features/inspector/utils/effectiveCss";
import {
  bulkSizeDisplay,
  physicalSizeFieldOf,
  sharedSizeValue,
  SIZE_MEASURED_PROPERTIES,
  unrenderedLimitFallback,
  type LogicalSizeField,
  type PhysicalSizeField,
} from "@/features/inspector/utils/sizeEffectiveValues";
import { selectStylingTarget, useEditorStore } from "@/features/editor/stores/useEditorStore";
import { getStylingCapabilities } from "@/features/editor/rules/stylingRegistry";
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
import { canResizeElement, getElementCapabilities } from "@/features/editor/rules/elementCapabilities";
import type { EditorElementNode } from "@/features/editor/types/document";

interface InspectorBulkSizeSectionProps {
  nodes: readonly EditorElementNode[];
  /** BC-17.5.1: in a state, each element's effective styling (values compare effective, dots stay authored). */
  effective?: readonly EffectiveStateView[];
  /**
   * BC-17.7.D.1: the caller's measurement of the selected elements and their parents including
   * SIZE_MEASURED_PROPERTIES (InspectorMultiNodeSummary shares its Layout pass); measured here when absent.
   */
  measured?: MeasuredStyles | null;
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

/** The logical fields that can override each physical one (logical wins inside one element). */
const OVERRIDING: Readonly<Record<PhysicalSizeField, readonly LogicalSizeField[]>> = {
  width: ["inlineSize", "blockSize"],
  height: ["inlineSize", "blockSize"],
  minWidth: ["minInlineSize", "minBlockSize"],
  maxWidth: ["maxInlineSize", "maxBlockSize"],
  minHeight: ["minInlineSize", "minBlockSize"],
  maxHeight: ["maxInlineSize", "maxBlockSize"],
};

/** Whether a logical size wins over `field` on this element (by its computed writing mode; unreadable → any mapped logical value counts). */
function isOverridden(node: EditorElementNode, field: PhysicalSizeField, measured: MeasuredStyles | null): boolean {
  const mode = measured?.get(node.id)?.["writing-mode"];
  return OVERRIDING[field].some(
    (logical) => node.logicalSize?.[logical] !== undefined && (mode === undefined || mode.trim() === "" || physicalSizeFieldOf(logical, mode) === field),
  );
}

interface FieldDisplay {
  value: AnySizeValue | undefined;
  placeholder: string | undefined;
  title: string | undefined;
  shared: SharedValue<unknown>;
}

/**
 * BC-17.7.D.1 (D-QA-01): what one bulk Size field shows. Compared by EFFECTIVE value (sizeEffectiveValues);
 * the author's own value is shown only when it is effectively Shared, identical on every element and not
 * overridden — otherwise the effective result (Mixed, Unknown with its reason, or the shared effective value
 * as a hint). Nothing is converted: typing or choosing a unit writes that value to every element.
 */
function fieldDisplay(
  field: PhysicalSizeField,
  targets: readonly EditorElementNode[],
  parents: readonly (EditorElementNode | undefined)[],
  documentModel: EditorElementNode,
  authoredOf: (index: number) => number | AnySizeValue | undefined,
  measured: MeasuredStyles | null,
  parentIds: readonly (string | undefined)[],
  hint: (value: string) => string,
): FieldDisplay {
  // An unrendered element's limit falls back (BC-10.3) only to what its compiled CSS prints and nothing can override (D1-QA-01).
  const effective = sharedSizeValue(targets.map((node) => node.id), field, measured, parentIds, (index) =>
    targets[index] ? unrenderedLimitFallback(targets[index], parents[index], field, documentWritingModeIsDefault(documentModel, targets[index].id)) : undefined,
  );
  const texts = targets.map((_, index) => declared(authoredOf(index)));
  const display = bulkSizeDisplay(
    effective,
    { same: texts.every((text) => text === texts[0]), value: asControlValue(authoredOf(0)), overridden: targets.some((node) => isOverridden(node, field, measured)) },
    hint,
  );
  if (display.kind === "authored") return { value: display.value, placeholder: undefined, title: undefined, shared: { kind: "same", value: display.value } };
  return { value: undefined, placeholder: sharedPlaceholder(display.shared), title: sharedExplanation(display.shared), shared: display.shared };
}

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
 * mutation — the store's setElementsSizeAxis). BC-17.7.D.1 (D-QA-01,
 * supersedes Stage D decision D3): values compare by EFFECTIVE value
 * (BC-10 / O11; sizeEffectiveValues) — 50% in parents of different widths
 * is Mixed, 10rem beside 160px is Shared (shown as "160px rendered", no
 * unit converted), unreadable or not reliably comparable is Unknown with
 * its reason. Authored values stay what is edited, reset and copied. A selection
 * with a Free-layout child doesn't offer Width/Height (its box is X/Y/W/H;
 * the store refuses such a write) and keeps its limits px (Free resizing
 * reads px only). Elements that can't be resized aren't size targets.
 * BC-17.7.E: in a state the same rows edit each element's state rule
 * (values compare by the effective state styling and the measurement of
 * the simulated state; Free layout keeps its limits).
 */
export function InspectorBulkSizeSection({ nodes, effective, measured: givenMeasured }: InspectorBulkSizeSectionProps) {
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
  const parentIdOf = (node: EditorElementNode) => findParentId(documentModel, node.id) ?? undefined;
  const parentIds = nodes.map(parentIdOf);
  const parentOf = (node: EditorElementNode) => {
    const parentId = parentIdOf(node);
    return parentId ? findNodeById(documentModel, parentId) : undefined;
  };
  // BC-17.7.D.1 (D-QA-01): one measurement of the selected elements and their parents (one getComputedStyle each),
  // shared with the logical rows; re-read when a box changes size (percentages, used sizes). BC-17.7.D.1.1: with the
  // ancestors and the sizing context (useSizingMeasurement).
  const ownMeasured = useSizingMeasurement(givenMeasured === undefined ? ids : [], SIZE_MEASURED_PROPERTIES);
  const measured = givenMeasured === undefined ? ownMeasured : givenMeasured;
  const unknown: string[] = [];
  // BC-17.7.E: in a state, Width / Height / aspect ratio are the state's own (Free layout excepted, stateGeometryLimits).
  const target = useEditorStore(selectStylingTarget);
  // A structural target (first/last item…) takes size limits but not its own width/height (registry).
  const targetTakes = (group: "size" | "aspectRatio") =>
    target === "element" || nodes.every((node) => getStylingCapabilities(node)?.targets.get(target)?.groups.has(group) === true);
  const sizeLimit =
    stateLimits.size ??
    stateLimits.freeContainerSize ??
    (targetTakes("size") ? undefined : "This part of the element takes size limits only; its width and height follow the element.");
  // Each element's effective state styling (BC-17.5.1) by id; the measurement already reads the simulated state.
  const effectiveById = new Map(effective?.map((view) => [view.node.id, view.node]));
  // BC-17.7.D.1.1 (D1-QA-02): CSS aspect-ratio for a compatible selection (every element supports it).
  const aspectRatioEffective =
    sizeLimit === undefined && targetTakes("aspectRatio") && nodes.length > 0 && nodes.every((node) => getElementCapabilities(node.tag).supportsAspectRatio) ? sharedAspectRatio(nodes, measured) : undefined;
  const aspectRatioUnknown = aspectRatioEffective?.kind === "unresolved" ? sharedExplanation(aspectRatioEffective) : undefined;
  if (aspectRatioUnknown !== undefined) unknown.push(aspectRatioUnknown);

  function commitConstraint(field: keyof SizeConstraints, next: AnySizeValue | undefined) {
    // A px length is written as the legacy number (it prints exactly as before).
    if (next === undefined) return setElementsTypedSizeConstraint(ids, field, undefined);
    if (isSizeLength(next) && next.unit === "px") return setElementsTypedSizeConstraint(ids, field, next.value);
    const value = field.startsWith("max") ? narrowMax(next) : narrowMin(next);
    if (value) setElementsTypedSizeConstraint(ids, field, value);
  }

  return (
    <InspectorSection cssGroup="size" label="Size">
      {sizeLimit && <InspectorStateLimitNote label="Width and height" reason={sizeLimit} />}
      {!sizeLimit && resizable.length > 0 && (
        hasFreeChild ? (
          <p role="note" className="text-[11px] text-fg-secondary">
            Width and height aren&apos;t offered: a selected element is placed in a Free layout, where its box is set by X, Y, W and H.
          </p>
        ) : (
          (["width", "height"] as const).map((axis) => {
            const label = axis === "width" ? "Width" : "Height";
            const shown = fieldDisplay(axis, resizable, resizable.map(parentOf), documentModel, (index) => (effectiveById.get(resizable[index]?.id ?? "") ?? resizable[index])?.size?.[axis], measured, resizable.map(parentIdOf), (value) => `${value} rendered`);
            if (shown.shared.kind === "unresolved" && shown.title) unknown.push(shown.title);
            const authored = resizable.some((node) => node.size?.[axis] !== undefined);
            return (
              <InspectorPropertyRow
                key={axis}
                label={label}
                state={sharedRowState(shown.shared, authored)}
                reset={<InspectorResetButton onReset={() => setElementsSizeAxis(ids, axis, undefined)} disabled={!authored} label={`Reset ${axis} on all selected elements`} />}
              >
                <InspectorSizeValueControl
                  ariaLabel={label}
                  value={shown.value}
                  placeholder={shown.placeholder}
                  title={shown.title}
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
        const authored = nodes.some((node) => getSizeConstraints(node)[field] !== undefined);
        // In a state, the authored value is each element's effective state styling (BC-17.5.1); the comparison is measured either way.
        const source = effective ? effective.map((view) => view.node) : nodes;
        const shown = fieldDisplay(field, nodes, nodes.map(parentOf), documentModel, (index) => (source[index] ? getSizeConstraints(source[index])[field] : undefined), measured, parentIds, (value) => value);
        if (shown.shared.kind === "unresolved" && shown.title) unknown.push(shown.title);
        const isMax = field.startsWith("max");
        const keywords: readonly SizeKeywordOption[] = hasFreeChild ? [] : isMax ? MAX_SIZE_KEYWORDS : MIN_SIZE_KEYWORDS;
        return (
          <InspectorPropertyRow
            key={field}
            label={label}
            state={sharedRowState(shown.shared, authored)}
            reset={<InspectorResetButton onReset={() => commitConstraint(field, undefined)} disabled={!authored} label={`Reset ${label.toLowerCase()} on all selected elements`} />}
          >
            <InspectorSizeValueControl
              ariaLabel={label}
              value={shown.value}
              placeholder={shown.placeholder}
              title={shown.title}
              keywords={keywords}
              units={hasFreeChild ? PX_ONLY : undefined}
              unsetPlaceholder={isMax ? "None" : "Auto"}
              onCommit={(next) => commitConstraint(field, next)}
            />
          </InspectorPropertyRow>
        );
      })}
      {aspectRatioEffective && <InspectorBulkAspectRatioFields nodes={nodes} effective={aspectRatioEffective} />}
      {/* BC-17.4.1: logical fields for a non-uniform selection (BC-10/O11): effective Mixed, one field per write. */}
      <InspectorLogicalDisclosure section="size" node={nodes[0]} ids={nodes.map((node) => node.id)} hasLogicalValues={nodes.some((node) => node.logicalSize !== undefined)} subsections={["size"]}>
        <InspectorLogicalSizeFields node={nodes[0]} nodes={nodes} measured={measured} />
      </InspectorLogicalDisclosure>
      </>)}
      {/* Evaluated after every row above: one plain-language note per Unknown reason. */}
      {[...new Set(unknown)].map((text) => (
        <p key={text} role="note" className="text-[11px] text-fg-secondary">
          Unknown: {text}
        </p>
      ))}
    </InspectorSection>
  );
}
