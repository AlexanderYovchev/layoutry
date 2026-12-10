"use client";

import { InspectorLogicalDisclosure } from "@/features/inspector/components/InspectorLogicalDisclosure";
import { InspectorLogicalSizeFields } from "@/features/inspector/components/InspectorLogicalFields";
import { useFanOutIds } from "@/features/inspector/components/InspectorSectionFanOut";
import { InspectorAspectRatioFields } from "@/features/inspector/components/InspectorAspectRatioFields";
import { InspectorNumericValueControl, type NumericOrAuto } from "@/features/inspector/components/InspectorNumericValueControl";
import { InspectorPropertyRow } from "@/features/inspector/components/InspectorPropertyRow";
import { InspectorResetButton } from "@/features/inspector/components/InspectorResetButton";
import { resetScopeProps } from "@/features/inspector/utils/inspectorResetScope";
import { InspectorResizeLockToggle } from "@/features/inspector/components/InspectorResizeLockToggle";
import { InspectorSection } from "@/features/inspector/components/InspectorSection";
import { InspectorStateLimitNote } from "@/features/inspector/components/InspectorStateLimitNote";
import { useStateGeometryLimits } from "@/features/inspector/hooks/useStateGeometryLimits";
import { selectStylingTarget, useEditorStore } from "@/features/editor/stores/useEditorStore";
import { getStylingCapabilities } from "@/features/editor/rules/stylingRegistry";
import { useRenderedNodeSize } from "@/features/editor/hooks/useRenderedNodeSize";
import { getEffectiveAspectRatioLocked } from "@/features/editor/rules/elementCapabilities";
import { constraintPx, getSizeConstraints, isValidSizeConstraintValue, withSizeConstraintField, type SizeConstraints } from "@/features/editor/types/sizeConstraints";
import { flowGeometryOf, hasAuthoredFlowSize } from "@/features/editor/utils/flowGeometry";
import { InspectorSizeValueControl } from "@/features/inspector/components/InspectorSizeValueControl";
import {
  isSizeLength,
  MAX_SIZE_KEYWORDS,
  MIN_SIZE_KEYWORDS,
  WIDTH_KEYWORDS,
  sizeValueLabel,
  type AnySizeValue,
  type MaxSizeValue,
  type MinSizeValue,
  type SizeValue,
} from "@/features/editor/types/sizing";
import type { EditorElementNode } from "@/features/editor/types/document";

interface InspectorSizeSectionProps {
  node: EditorElementNode;
  /** Whether this node's own parent is a Free container — decides which underlying geometry Width/Height read/write (freeLayout vs the Flow size group), and whether Resize Proportions is meaningful at all (see below). */
  isFreeChild: boolean;
  /** BC-17.5: editing a styling state — Width/Height, aspect ratio and resize proportions are element properties, not per-state CSS, so only the constraints and logical sizes show. */
  stateMode?: boolean;
}

/** A Free child's box and limits are px (freeLayout; BC-13.7). */
const FREE_UNITS = ["px"] as const;

const CONSTRAINT_ROWS = [
  { field: "minWidth", label: "Min Width", short: "Min W", axis: "width" },
  { field: "maxWidth", label: "Max Width", short: "Max W", axis: "width" },
  { field: "minHeight", label: "Min Height", short: "Min H", axis: "height" },
  { field: "maxHeight", label: "Max Height", short: "Max H", axis: "height" },
] as const;

function isMaxField(field: keyof SizeConstraints): field is "maxWidth" | "maxHeight" {
  return field === "maxWidth" || field === "maxHeight";
}

/** The control only offers this property's own keywords; these narrow the union for the store's typed write. */
function asMaxValue(value: AnySizeValue): MaxSizeValue | undefined {
  if (isSizeLength(value)) return value;
  const keyword = MAX_SIZE_KEYWORDS.find((option) => option === value.keyword);
  return keyword ? { keyword } : undefined;
}
function asMinValue(value: AnySizeValue): MinSizeValue | undefined {
  if (isSizeLength(value)) return value;
  const keyword = MIN_SIZE_KEYWORDS.find((option) => option === value.keyword);
  return keyword ? { keyword } : undefined;
}

// BC-17.7.D: Width and Height are independent (format 4.3 size group): each
// has its own reset, and "Reset size" still clears both (and the resize
// shift) in one step.
const RESET_SIZE_LABEL = "Reset size";
const RESET_SIZE_TITLE = "Reset width and height together.";

/** A constraint as a typed value for the control (a legacy px number reads as a px length). */
function constraintAsSize(value: number | MinSizeValue | MaxSizeValue | undefined): AnySizeValue | undefined {
  return typeof value === "number" ? { value, unit: "px" } : value;
}

// A rendered size within this many pixels of the preferred size counts as
// "not constrained" — guards against reporting a parent constraint from
// harmless subpixel rounding between the stored value and getBoundingClientRect.
const CONSTRAINT_TOLERANCE_PX = 1;

/**
 * The consolidated "Size" Inspector section (Checkpoint 5.7) — Width/
 * Height/Min/Max/Aspect Ratio/Resize Proportions all in one accordion,
 * expanding the section Checkpoint 5.5 introduced for Aspect Ratio alone
 * rather than adding a second "Dimensions" section next to it. Composes
 * InspectorAspectRatioFields (5.5's own row/custom-fields, now with no
 * section wrapper of its own — see that component's doc comment) and
 * InspectorResizeLockToggle (new) alongside the Width/Height/Min/Max
 * controls this checkpoint adds.
 *
 * Width/Height read/write through two genuinely different underlying
 * representations depending on `isFreeChild` — freeLayout.width/height
 * (via setFreeChildGeometry, the exact action Free's drag handles and
 * InspectorFreeGeometryFields' own X/Y fields already use) for a Free
 * child, or the Flow size group (size/flowOffset, via the new
 * one-shot setElementDimensions action, reusing resizeNode's own
 * tag-based floor clamp) for a Flow node — see this checkpoint's own
 * report for the full ownership audit behind that split. Free's fields
 * never show "Auto" or a Reset control (Free requires concrete geometry
 * by construction); Flow's do.
 *
 * BC-17.7.D: a Flow element's Width and Height are independent (the format
 * 4.3 size group): each takes any size unit or keyword (QA-07 — the
 * property's own keywords) and has its own reset; "Reset size" still clears
 * both and the resize shift in one step. Min/max take units and their own
 * keywords too (a px length is stored as the legacy number, so it prints
 * exactly as before). A Free child keeps its px box (X/Y/W/H) and px limits
 * (Free resizing reads px only, BC-13.7). Every write is validated by the
 * store before mutation.
 *
 * Resize Proportions: BC-17.7.D's Canvas resize honours the lock on Flow
 * corner handles as well as Free ones (useResizeSession), so the toggle
 * shows for every element outside a state.
 *
 * BC-17.7.E: in a state (or on ::before / ::after) Width, Height and the
 * aspect ratio show and write the state's own values (stateMode, the
 * projected node), except where Free layout owns the geometry
 * (stateGeometryLimits). Canvas resize and its lock stay Default-only
 * (OD-1 Option C), with the hint in their place.
 */
export function InspectorSizeSection({ node, isFreeChild, stateMode = false }: InspectorSizeSectionProps) {
  const fanOutIds = useFanOutIds();
  // BC-17.5.1: what the edited state can't hold, from the store's own refusal table.
  const stateLimits = useStateGeometryLimits(fanOutIds ?? [node.id]);
  const setElementDimensions = useEditorStore((state) => state.setElementDimensions);
  const setElementsSizeAxis = useEditorStore((state) => state.setElementsSizeAxis);
  const setElementsTypedSizeConstraint = useEditorStore((state) => state.setElementsTypedSizeConstraint);
  const setFreeChildGeometry = useEditorStore((state) => state.setFreeChildGeometry);
  const setSizeConstraints = useEditorStore((state) => state.setSizeConstraints);
  const setAspectRatioLocked = useEditorStore((state) => state.setAspectRatioLocked);
  const target = useEditorStore(selectStylingTarget);

  const freeGeometry = isFreeChild ? node.freeLayout : undefined;
  const renderedSize = useRenderedNodeSize(!isFreeChild ? node.id : null);

  const constraints = getSizeConstraints(node);

  function commitConstraint<K extends keyof SizeConstraints>(field: K, next: NumericOrAuto) {
    if (typeof next !== "number") return;
    setSizeConstraints(node.id, withSizeConstraintField(constraints, field, next));
  }

  function resetConstraint(field: keyof SizeConstraints) {
    setSizeConstraints(node.id, withSizeConstraintField(constraints, field, undefined));
  }

  function constraintValue(field: keyof SizeConstraints): number {
    const value = constraintPx(constraints[field]);
    return value !== undefined && isValidSizeConstraintValue(value) ? value : 0;
  }


  // BC-17.7.A: the Flow size as the px pair (undefined when unset or non-px).
  const flow = flowGeometryOf(node);
  const flowSizeAuthored = hasAuthoredFlowSize(node);
  const ids = fanOutIds ?? [node.id];

  // --- Flow width/height (BC-17.7.D: each axis on its own, any size unit or keyword) ---
  function commitFlowAxis(axis: "width" | "height", next: SizeValue | undefined) {
    setElementsSizeAxis(ids, axis, next);
  }

  function resetSize() {
    setElementDimensions(node.id, undefined);
  }

  /** BC-17.7.D: a typed min/max; a px length is written as the legacy number (it prints exactly as before). */
  function commitTypedConstraint(field: keyof SizeConstraints, next: AnySizeValue | undefined) {
    const value = next !== undefined && isSizeLength(next) && next.unit === "px" ? next.value : next;
    if (value === undefined || typeof value === "number") {
      setElementsTypedSizeConstraint(ids, field, value);
      return;
    }
    setElementsTypedSizeConstraint(ids, field, isMaxField(field) ? asMaxValue(value) : asMinValue(value));
  }

  /** An intrinsic max keyword loses to the Flow containment on an axis with an authored size (resolveSizeConstraintsStyle). */
  function maxKeywordOverridden(axis: "width" | "height"): boolean {
    const max = axis === "width" ? constraints.maxWidth : constraints.maxHeight;
    if (isFreeChild || typeof max !== "object" || isSizeLength(max) || max.keyword === "none") return false;
    return flow !== undefined || node.size?.[axis] !== undefined;
  }

  // --- Free width/height ---
  function commitFreeWidth(next: NumericOrAuto) {
    if (typeof next !== "number" || !freeGeometry) return;
    setFreeChildGeometry(node.id, { ...freeGeometry, width: next });
  }

  function commitFreeHeight(next: NumericOrAuto) {
    if (typeof next !== "number" || !freeGeometry) return;
    setFreeChildGeometry(node.id, { ...freeGeometry, height: next });
  }

  // --- Resize Proportions (Free only) ---
  const hasExplicitLock = node.aspectRatioLocked !== undefined;
  const effectiveLocked = getEffectiveAspectRatioLocked(node);

  function toggleLock() {
    setAspectRatioLocked(node.id, !effectiveLocked);
  }

  function resetLock() {
    setAspectRatioLocked(node.id, undefined);
  }

  const freeWidth: NumericOrAuto = freeGeometry?.width ?? 0;
  const freeHeight: NumericOrAuto = freeGeometry?.height ?? 0;

  // A px length the element renders smaller than (its parent's containment); other units have no px to compare.
  const pxWidth = !isFreeChild && isSizeLength(node.size?.width) && node.size.width.unit === "px" ? node.size.width.value : undefined;
  const pxHeight = !isFreeChild && isSizeLength(node.size?.height) && node.size.height.unit === "px" ? node.size.height.value : undefined;
  const widthConstrained = pxWidth !== undefined && renderedSize !== null && renderedSize.width < pxWidth - CONSTRAINT_TOLERANCE_PX;
  const heightConstrained = pxHeight !== undefined && renderedSize !== null && renderedSize.height < pxHeight - CONSTRAINT_TOLERANCE_PX;

  if (isFreeChild && !freeGeometry) return null;

  // BC-17.7.E: a state shows (and writes) its own width, height and aspect ratio, except where Free layout owns the geometry.
  const sizeLimit = stateMode ? (stateLimits.size ?? stateLimits.freeContainerSize) : undefined;
  // A structural target (first/last item…) takes size limits but not its own width/height (registry).
  const targetGroups = getStylingCapabilities(node)?.targets.get(target)?.groups;
  const showSize = !stateMode || (sizeLimit === undefined && targetGroups?.has("size") === true);
  const showAspect = !stateMode || (sizeLimit === undefined && targetGroups?.has("aspectRatio") === true);

  return (
    <InspectorSection cssGroup="size" label="Size" defaultOpen>
      {/* One reset scope for the pair: "Reset size" covers both fields (an open edit in either is discarded, and a keyboard reset lands on Width). */}
      {showSize && (<>
      <div {...resetScopeProps} className="flex flex-col gap-1.5">
      {!isFreeChild && (
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-medium uppercase tracking-wide text-fg-secondary">Width and height</span>
          <InspectorResetButton onReset={resetSize} disabled={!flowSizeAuthored} label={RESET_SIZE_LABEL} title={RESET_SIZE_TITLE} />
        </div>
      )}
      {isFreeChild ? (
      <div className="grid grid-cols-2 gap-2">
        <InspectorPropertyRow label="Width" variant="stack" state="set">
          <InspectorNumericValueControl ariaLabel="Width" value={freeWidth} min={0} unit="px" allowedUnits={FREE_UNITS} onCommit={commitFreeWidth} />
        </InspectorPropertyRow>
        <InspectorPropertyRow label="Height" variant="stack" state="set">
          <InspectorNumericValueControl ariaLabel="Height" value={freeHeight} min={0} unit="px" allowedUnits={FREE_UNITS} onCommit={commitFreeHeight} />
        </InspectorPropertyRow>
      </div>
      ) : (
      <div className="flex flex-col gap-1.5">
        {(["width", "height"] as const).map((axis) => {
          const label = axis === "width" ? "Width" : "Height";
          const authored = node.size?.[axis];
          return (
            <InspectorPropertyRow
              key={axis}
              label={label}
              state={authored === undefined ? "unset" : "set"}
              reset={<InspectorResetButton onReset={() => commitFlowAxis(axis, undefined)} disabled={authored === undefined} label={`Reset ${axis}`} />}
            >
              <InspectorSizeValueControl
                ariaLabel={label}
                value={authored}
                keywords={WIDTH_KEYWORDS}
                seedPx={renderedSize ? renderedSize[axis] : undefined}
                onCommit={(next) => commitFlowAxis(axis, next)}
              />
            </InspectorPropertyRow>
          );
        })}
      </div>
      )}
      </div>
      {widthConstrained && (
        <p className="text-[11px] text-fg-secondary">
          Width renders at {Math.round(renderedSize?.width ?? 0)}px — constrained by its parent.
        </p>
      )}
      {heightConstrained && (
        <p className="text-[11px] text-fg-secondary">
          Height renders at {Math.round(renderedSize?.height ?? 0)}px — constrained by its parent.
        </p>
      )}
      </>)}
      {sizeLimit && <InspectorStateLimitNote label="Width and height" reason={sizeLimit} />}
      {stateLimits.sizeLimits && <InspectorStateLimitNote label="Size limits" reason={stateLimits.sizeLimits} />}

      {!stateLimits.sizeLimits && (<>
      <div className="flex flex-col gap-1.5">
        <span className="text-[11px] font-medium uppercase tracking-wide text-fg-secondary">Constraints</span>
        {CONSTRAINT_ROWS.map(({ field, label, short, axis }) => {
          const isMax = isMaxField(field);
          return (
            <InspectorPropertyRow
              key={field}
              label={short}
              state={constraints[field] !== undefined ? "set" : "unset"}
              reset={<InspectorResetButton onReset={() => resetConstraint(field)} disabled={constraints[field] === undefined} label={`Reset ${label.toLowerCase()}`} />}
            >
              {isFreeChild ? (
                // A Free child's limits stay px (Free resizing reads px only, BC-13.7).
                <InspectorNumericValueControl ariaLabel={label} value={constraintValue(field)} min={0} unit="px" allowedUnits={FREE_UNITS} onCommit={(next) => commitConstraint(field, next)} />
              ) : (
                <InspectorSizeValueControl
                  ariaLabel={label}
                  value={constraintAsSize(constraints[field])}
                  keywords={isMax ? MAX_SIZE_KEYWORDS : MIN_SIZE_KEYWORDS}
                  unsetPlaceholder={isMax ? "None" : "Auto"}
                  seedPx={renderedSize ? renderedSize[axis] : undefined}
                  onCommit={(next) => commitTypedConstraint(field, next)}
                />
              )}
            </InspectorPropertyRow>
          );
        })}
        {(["width", "height"] as const).filter(maxKeywordOverridden).map((axis) => {
          const max = axis === "width" ? constraints.maxWidth : constraints.maxHeight;
          return (
            <p key={axis} className="text-[11px] text-fg-secondary">
              Max {axis} {typeof max === "object" ? sizeValueLabel(max) : ""} isn&apos;t applied: an element with its own {axis} is kept inside its parent (max 100%).
            </p>
          );
        })}
      </div>

      {showAspect && <InspectorAspectRatioFields node={node} />}

      {stateMode && stateLimits.canvasResize && <InspectorStateLimitNote label="Canvas resize" reason={stateLimits.canvasResize} />}
      {!stateMode && (
        <div className="flex items-center justify-between gap-2 text-xs">
          <span className="text-zinc-500 dark:text-zinc-400">Lock resize proportions</span>
          <div className="flex items-center gap-1">
            <InspectorResizeLockToggle locked={effectiveLocked} onToggle={toggleLock} />
            <InspectorResetButton onReset={resetLock} disabled={!hasExplicitLock} label="Reset resize proportions" />
          </div>
        </div>
      )}
      <InspectorLogicalDisclosure section="size" node={node} ids={fanOutIds ?? [node.id]} hasLogicalValues={node.logicalSize !== undefined} subsections={["size"]}>
        <InspectorLogicalSizeFields node={node} />
      </InspectorLogicalDisclosure>
      </>)}
    </InspectorSection>
  );
}
