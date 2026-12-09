"use client";

import {
  MAX_SIZE_KEYWORDS,
  MIN_SIZE_KEYWORDS,
  SIZE_UNITS,
  sizeValueCss,
  WIDTH_KEYWORDS,
  type AnySizeValue,
} from "@/features/editor/types/sizing";
import { InspectorSizeValueControl, type SizeKeywordOption } from "@/features/inspector/components/InspectorSizeValueControl";
import { circularRadius } from "@/features/editor/types/borderRadius";
import { InspectorSavedValueNote } from "@/features/inspector/components/InspectorSavedValueNote";
import { useMemo } from "react";
import type { SectionSettingsValues } from "@/features/editor/commands/sectionSettingsCommands";
import {
  evaluateContextCapability,
  type ContextCapability,
  type StylingApplicability,
} from "@/features/editor/rules/stylingContextPredicates";
import { useEditorStore } from "@/features/editor/stores/useEditorStore";
import {
  BORDER_STYLE_VALUES,
  type BorderSideSettings,
  type BorderStyleValue,
} from "@/features/editor/types/border";
import type { EditorElementNode } from "@/features/editor/types/document";
import {
  LOGICAL_CORNERS,
  LOGICAL_SIDES,
  type LogicalCorner,
  type LogicalSide,
  type LogicalSizeSettings,
} from "@/features/editor/types/logicalProperties";
import {
  SPACING_MAX_PX,
  SPACING_MIN_PX,
  clampSpacingValue,
} from "@/features/editor/types/spacing";
import type { CssLengthValue, CssUnit } from "@/features/editor/types/typography";
import { OFFSET_UNITS, type OffsetValue } from "@/features/editor/types/position";
import { isValidCssColor } from "@/features/editor/utils/cssColor";
import {
  findAncestorChain,
  findNodeById,
  findParentId,
} from "@/features/editor/utils/findNodeById";
import {
  flowContextOf,
  inlineAxisIsHorizontal,
  LOGICAL_CORNER_LABELS,
  LOGICAL_SIDE_LABELS,
  overriddenPhysicalSides,
  PHYSICAL_CORNER_LABELS,
  PHYSICAL_SIDE_LABELS,
  physicalCornerOf,
  physicalSideOf,
  type FlowContext,
} from "@/features/editor/utils/flowContext";
import { InspectorBulkNumberField } from "@/features/inspector/components/InspectorBulkNumberField";
import { InspectorBulkTextField } from "@/features/inspector/components/InspectorBulkTextField";
import { InspectorColorFieldShell } from "@/features/inspector/components/InspectorColorFieldShell";
import { InspectorNumericValueControl } from "@/features/inspector/components/InspectorNumericValueControl";
import { InspectorPropertyStateDot } from "@/features/inspector/components/InspectorPropertyStateDot";
import { InspectorResetButton } from "@/features/inspector/components/InspectorResetButton";
import { useFanOutIds } from "@/features/inspector/components/InspectorSectionFanOut";
import { useRenderedStyles } from "@/features/inspector/hooks/useRenderedStyles";
import { sharedPxField, sharedSizeValue, SIZE_MEASURED_PROPERTIES } from "@/features/inspector/utils/sizeEffectiveValues";
import type { SharedValue } from "@/features/inspector/types/sharedValue";
import {
  effectiveRowState,
  effectiveValueOf,
  pxFieldValue,
  resolveSharedEffective,
  colorFieldValue,
  type MeasuredStyles,
} from "@/features/inspector/utils/effectiveCss";
import { resetScopeProps } from "@/features/inspector/utils/inspectorResetScope";

/**
 * BC-17.4 / BC-17.4.1 — the logical twin controls (P-2; BC-17.1.3 Report 1
 * §4.10.5) inside each section's "Logical sides" disclosure: margins and
 * padding, inline/block sizes with their min/max, logical border sides and
 * logical corner radii.
 *
 * One component per family serves every selection (BC-10, O11):
 * - one element: its own values, with collision hints;
 * - several elements (a uniform fan-out OR a non-uniform bulk selection):
 *   each field shows the EFFECTIVE value shared by every element, "Mixed"
 *   when they differ, or nothing ("unresolved") when an element's value
 *   can't be known reliably (a logical inline side under dir=auto with no
 *   logical value of its own). Effective = what applies after the
 *   physical/logical precedence (logical wins inside a rule), the element's
 *   own inherited direction and writing mode, and defaults: read from the
 *   browser's computed logical longhands where those are declared values
 *   (padding, min/max sizes, borders, radii), and from the model where the
 *   computed value isn't the declared one (margin includes the resize-
 *   anchor offset; inline/block size computes to the used size).
 *   Authored values decide the field's set/unset dot and reset.
 *
 * Every write is ONE field, merged into each element's own record
 * (setElementsSettings "logicalEdge" | "logicalSizeField" |
 * "logicalBorderSideField" | "logicalCornerField"): all-or-nothing across
 * the selection, style-lock guarded, one Undo step, and nothing else on any
 * element changes. A field is offered only when every selected element's
 * context offers it (Free layout stays physical); otherwise its reason is
 * shown.
 */

// --- Selection plumbing ------------------------------------------------------

interface Target {
  node: EditorElementNode;
  parent: EditorElementNode | undefined;
  context: FlowContext;
}

/** The elements a family edits: an explicit selection (bulk), a fan-out's ids, or the shown element. */
function useTargets(
  node: EditorElementNode,
  nodes: readonly EditorElementNode[] | undefined,
): Target[] {
  const fanOut = useFanOutIds();
  const documentModel = useEditorStore((state) => state.document);
  return useMemo(() => {
    const list: EditorElementNode[] =
      nodes && nodes.length > 0
        ? [...nodes]
        : fanOut && fanOut.length > 1
          ? fanOut
              .map((id) => findNodeById(documentModel, id))
              .filter(
                (entry): entry is EditorElementNode => entry !== undefined,
              )
          : [node];
    return list.map((entry) => {
      const current = findNodeById(documentModel, entry.id) ?? entry;
      const parentId = findParentId(documentModel, current.id);
      return {
        node: current,
        parent: parentId ? findNodeById(documentModel, parentId) : undefined,
        context: flowContextOf(
          current,
          findAncestorChain(documentModel, current.id),
        ),
      };
    });
  }, [documentModel, fanOut, node, nodes]);
}

function useWriter() {
  const setElementsSettings = useEditorStore(
    (state) => state.setElementsSettings,
  );
  return <
    K extends
      | "logicalEdge"
      | "logicalSizeField"
      | "logicalBorderSideField"
      | "logicalCornerField"
      | "logicalInsetField",
  >(
    targets: readonly Target[],
    key: K,
    value: SectionSettingsValues[K],
  ) =>
    setElementsSettings(
      targets.map((target) => target.node.id),
      key,
      value,
    );
}

/** The capability for the whole selection: offered only when every element offers it. */
function selectionApplicability(
  targets: readonly Target[],
  capability: ContextCapability,
): StylingApplicability {
  const results = targets.map((target) =>
    evaluateContextCapability(capability, target.node, target.parent),
  );
  const failing = results.find((result) => result.status !== "applicable");
  if (!failing) return { status: "applicable" };
  if (
    targets.length > 1 &&
    results.some((result) => result.status === "applicable")
  )
    return {
      status: failing.status,
      reason: `Not every selected element offers this: ${failing.reason}`,
    };
  return failing;
}

const px = (value: number) => `${value}px`;
const length = (value: CssLengthValue) => `${value.value}${value.unit}`;
const LOGICAL_EDGE_CSS: Record<LogicalSide, string> = {
  blockStart: "block-start",
  blockEnd: "block-end",
  inlineStart: "inline-start",
  inlineEnd: "inline-end",
};

function LimitationNote({ reason }: { reason: string }) {
  return (
    <p role="note" className="text-fg-muted px-1 text-[11px]">
      <span className="text-fg-secondary font-medium">Not offered here: </span>
      {reason}
    </p>
  );
}

function CollisionHints({ hints }: { hints: readonly string[] }) {
  if (hints.length === 0) return null;
  return (
    <ul
      aria-label="Physical and logical collisions"
      className="rounded-control-sm bg-surface-panel text-fg-secondary flex flex-col gap-0.5 px-2 py-1 text-[11px]"
    >
      {hints.map((hint) => (
        <li key={hint}>{hint}</li>
      ))}
    </ul>
  );
}

interface ValueRowProps {
  label: string;
  ariaLabel: string;
  value: number | undefined;
  min?: number;
  max?: number;
  onCommit: (value: number) => void;
  onReset: () => void;
}

/** One element: label + state dot | px field | reset. An unset field shows 0. */
function ValueRow({
  label,
  ariaLabel,
  value,
  min = 0,
  max,
  onCommit,
  onReset,
}: ValueRowProps) {
  const set = value !== undefined;
  return (
    <div
      {...resetScopeProps}
      className="grid grid-cols-[5.5rem_minmax(0,1fr)_auto] items-center gap-2 text-xs"
    >
      <div className="flex min-w-0 items-center gap-1">
        <span
          className={
            set
              ? "text-fg-primary truncate font-medium"
              : "text-fg-secondary truncate"
          }
        >
          {label}
        </span>
        <InspectorPropertyStateDot state={set ? "set" : "unset"} />
      </div>
      <InspectorNumericValueControl
        ariaLabel={ariaLabel}
        value={value ?? 0}
        min={min}
        max={max}
        unit="px"
        allowedUnits={["px"]}
        onCommit={(next) => {
          if (typeof next === "number") onCommit(next);
        }}
      />
      <InspectorResetButton
        onReset={onReset}
        disabled={!set}
        label={`Reset ${ariaLabel.toLowerCase()}`}
      />
    </div>
  );
}

interface BulkRowProps {
  label: string;
  ariaLabel: string;
  shared: SharedValue<number>;
  anyAuthored: boolean;
  min?: number;
  max?: number;
  onCommit: (value: number) => void;
  onReset: () => void;
}

/** Several elements: label + Mixed/set dot | shared-value field | reset on all. */
function BulkRow({
  label,
  ariaLabel,
  shared,
  anyAuthored,
  min = 0,
  max,
  onCommit,
  onReset,
}: BulkRowProps) {
  const state = effectiveRowState(shared, anyAuthored);
  return (
    <div
      {...resetScopeProps}
      className="grid grid-cols-[5.5rem_minmax(0,1fr)_auto] items-center gap-2 text-xs"
    >
      <div className="flex min-w-0 items-center gap-1">
        <span
          className={
            state === "set"
              ? "text-fg-primary truncate font-medium"
              : "text-fg-secondary truncate"
          }
        >
          {label}
        </span>
        <InspectorPropertyStateDot state={state} />
      </div>
      <InspectorBulkNumberField
        ariaLabel={ariaLabel}
        shared={shared}
        min={min}
        max={max}
        onCommit={onCommit}
      />
      <InspectorResetButton
        onReset={onReset}
        disabled={!anyAuthored}
        label={`Reset ${ariaLabel.toLowerCase()} on all selected elements`}
      />
    </div>
  );
}

// --- Spacing ----------------------------------------------------------------

/** One element's effective margin on a logical side, from the model (computed margin includes the resize-anchor offset). */
function effectiveMargin(
  target: Target,
  side: LogicalSide,
): string | undefined {
  const logical = target.node.spacing?.marginLogical?.[side];
  if (logical !== undefined) return px(logical);
  const physical = physicalSideOf(side, target.context);
  if (!physical) return undefined;
  return px(target.node.spacing?.margin?.[physical] ?? 0);
}

/** One element's effective padding: the computed logical longhand, else the authored value that wins. */
function effectivePadding(
  target: Target,
  side: LogicalSide,
  measured: MeasuredStyles | null,
): string | undefined {
  return effectiveValueOf(
    target.node.id,
    { cssProperties: [`padding-${LOGICAL_EDGE_CSS[side]}`], kind: "length" },
    measured,
    () => {
      const logical = target.node.spacing?.paddingLogical?.[side];
      if (logical !== undefined) return [px(logical)];
      const physical = physicalSideOf(side, target.context);
      const value = physical
        ? target.node.spacing?.padding?.[physical]
        : undefined;
      return value !== undefined ? [px(value)] : undefined;
    },
  );
}

const PADDING_CSS = LOGICAL_SIDES.map(
  (side) => `padding-${LOGICAL_EDGE_CSS[side]}`,
);

export function InspectorLogicalSpacingFields({
  node,
  nodes,
}: {
  node: EditorElementNode;
  nodes?: readonly EditorElementNode[];
}) {
  const targets = useTargets(node, nodes);
  const write = useWriter();
  const multi = targets.length > 1;
  const measured = useRenderedStyles(
    multi ? targets.map((target) => target.node.id) : [],
    PADDING_CSS,
  );

  const boxes = [
    {
      box: "Margin",
      key: "margin" as const,
      capability: "logicalMargin" as const,
      min: SPACING_MIN_PX,
    },
    {
      box: "Padding",
      key: "padding" as const,
      capability: "logicalPadding" as const,
      min: 0,
    },
  ];

  return (
    <div className="flex flex-col gap-2">
      {boxes.map(({ box, key, capability, min }) => {
        const applicability = selectionApplicability(targets, capability);
        const logicalOf = (target: Target) =>
          target.node.spacing?.[
            key === "margin" ? "marginLogical" : "paddingLogical"
          ];
        const hints: string[] = [];
        if (!multi) {
          const [{ node: only, context }] = targets;
          const logical = logicalOf(targets[0]);
          hints.push(
            ...overriddenPhysicalSides(
              only.spacing?.[key],
              logical,
              context,
            ).map(
              ({ side, by }) =>
                `${box} ${PHYSICAL_SIDE_LABELS[side].toLowerCase()} is overridden by ${box.toLowerCase()} ${LOGICAL_SIDE_LABELS[by].toLowerCase()} (logical wins inside one element).`,
            ),
          );
          if (
            context.direction === "content-dependent" &&
            logical &&
            (logical.inlineStart !== undefined ||
              logical.inlineEnd !== undefined)
          )
            hints.push(
              `${box} inline sides depend on the text direction (dir=auto).`,
            );
        }
        return (
          <div key={box} className="flex flex-col gap-1.5">
            <p className="text-fg-secondary px-1 text-[11px] font-semibold">
              {box} (logical)
            </p>
            {applicability.status !== "applicable" ? (
              <LimitationNote reason={applicability.reason} />
            ) : (
              LOGICAL_SIDES.map((side) => {
                const ariaLabel = `${box} ${LOGICAL_SIDE_LABELS[side].toLowerCase()}`;
                const commit = (next: number) => {
                  const clamped = clampSpacingValue(next);
                  if (clamped !== null)
                    write(targets, "logicalEdge", {
                      box: key,
                      side,
                      value: clamped,
                    });
                };
                const reset = () =>
                  write(targets, "logicalEdge", {
                    box: key,
                    side,
                    value: undefined,
                  });
                if (!multi)
                  return (
                    <ValueRow
                      key={side}
                      label={LOGICAL_SIDE_LABELS[side]}
                      ariaLabel={ariaLabel}
                      value={logicalOf(targets[0])?.[side]}
                      min={min}
                      max={SPACING_MAX_PX}
                      onCommit={commit}
                      onReset={reset}
                    />
                  );
                const values = targets.map((target) =>
                  key === "margin"
                    ? effectiveMargin(target, side)
                    : effectivePadding(target, side, measured),
                );
                return (
                  <BulkRow
                    key={side}
                    label={LOGICAL_SIDE_LABELS[side]}
                    ariaLabel={ariaLabel}
                    shared={resolveSharedEffective(values, pxFieldValue)}
                    anyAuthored={targets.some(
                      (target) => logicalOf(target)?.[side] !== undefined,
                    )}
                    min={min}
                    max={SPACING_MAX_PX}
                    onCommit={commit}
                    onReset={reset}
                  />
                );
              })
            )}
            <CollisionHints hints={hints} />
          </div>
        );
      })}
      {multi && (
        <p className="text-fg-muted px-1 text-[11px]">
          Each value is what the element renders with on that side (its own
          direction, and a logical value winning over its physical twin). Typing
          changes only that logical side on every selected element.
        </p>
      )}
    </div>
  );
}

// --- Size ---------------------------------------------------------------------

const SIZE_FIELDS: readonly {
  field: keyof LogicalSizeSettings;
  label: string;
  css: string;
}[] = [
  { field: "inlineSize", label: "Inline size", css: "inline-size" },
  { field: "blockSize", label: "Block size", css: "block-size" },
  { field: "minInlineSize", label: "Min inline", css: "min-inline-size" },
  { field: "maxInlineSize", label: "Max inline", css: "max-inline-size" },
  { field: "minBlockSize", label: "Min block", css: "min-block-size" },
  { field: "maxBlockSize", label: "Max block", css: "max-block-size" },
];

const ARIA_SIZE_LABELS: Record<keyof LogicalSizeSettings, string> = {
  inlineSize: "Inline size",
  blockSize: "Block size",
  minInlineSize: "Min inline size",
  maxInlineSize: "Max inline size",
  minBlockSize: "Min block size",
  maxBlockSize: "Max block size",
};

/** The physical field each logical size maps to, in this writing mode (never content-dependent). */
function physicalSizeName(
  field: keyof LogicalSizeSettings,
  horizontal: boolean,
):
  "width" | "height" | "min width" | "max width" | "min height" | "max height" {
  const inline = field.toLowerCase().includes("inline");
  const axis = inline === horizontal ? "width" : "height";
  if (field.startsWith("min")) return `min ${axis}`;
  if (field.startsWith("max")) return `max ${axis}`;
  return axis;
}

/** The authored physical value for a mapped size, as CSS text, or undefined when unset. */
function physicalSizeValue(
  node: EditorElementNode,
  name: ReturnType<typeof physicalSizeName>,
  isFreeChild: boolean,
): string | undefined {
  // BC-17.7.D: every authored form (any size unit or keyword), as CSS text.
  const constraint = (value: number | AnySizeValue | undefined) =>
    value === undefined ? undefined : typeof value === "number" ? px(value) : sizeValueCss(value);
  switch (name) {
    case "width":
    case "height": {
      if (isFreeChild) return undefined;
      const value = node.size?.[name];
      return value === undefined ? undefined : sizeValueCss(value);
    }
    case "min width":
      return constraint(node.sizeConstraints?.minWidth);
    case "max width":
      return constraint(node.sizeConstraints?.maxWidth);
    case "min height":
      return constraint(node.sizeConstraints?.minHeight);
    case "max height":
      return constraint(node.sizeConstraints?.maxHeight);
  }
}

/** BC-10.3 rule 2 for an unrendered element: its authored limit as CSS text (the logical value, else the physical twin it maps to); only an absolute px value is used. */
function authoredLimit(target: Target | undefined, field: keyof LogicalSizeSettings): string | undefined {
  if (!target) return undefined;
  const logical = target.node.logicalSize?.[field];
  if (logical !== undefined) return "keyword" in logical ? undefined : `${logical.value}${logical.unit}`;
  const physical = physicalSizeValue(target.node, physicalSizeName(field, inlineAxisIsHorizontal(target.context)), target.parent?.layoutMode === "free");
  return physical ?? (field.startsWith("max") ? "none" : undefined);
}

/** A logical size as a typed value for the control: legacy lengths in a size unit read as lengths; undefined for a form it can't show. */
function typedLogicalSize(value: LogicalSizeSettings[keyof LogicalSizeSettings]): AnySizeValue | undefined {
  if (value === undefined) return undefined;
  if ("keyword" in value) return value;
  const unit = SIZE_UNITS.find((option) => option === value.unit);
  return unit ? { value: value.value, unit } : undefined;
}

function TypedSizeRow({
  label,
  ariaLabel,
  value,
  keywords,
  unsetPlaceholder,
  onCommit,
  onReset,
}: {
  label: string;
  ariaLabel: string;
  value: AnySizeValue | undefined;
  keywords: readonly SizeKeywordOption[];
  unsetPlaceholder: string;
  onCommit: (value: AnySizeValue | undefined) => void;
  onReset: () => void;
}) {
  const set = value !== undefined;
  return (
    <div {...resetScopeProps} className="grid grid-cols-[5.5rem_minmax(0,1fr)_auto] items-center gap-2 text-xs">
      <div className="flex min-w-0 items-center gap-1">
        <span className={set ? "text-fg-primary truncate font-medium" : "text-fg-secondary truncate"}>{label}</span>
        <InspectorPropertyStateDot state={set ? "set" : "unset"} />
      </div>
      <InspectorSizeValueControl ariaLabel={ariaLabel} value={value} keywords={keywords} unsetPlaceholder={unsetPlaceholder} onCommit={onCommit} />
      <InspectorResetButton onReset={onReset} disabled={!set} label={`Reset ${ariaLabel.toLowerCase()}`} />
    </div>
  );
}

export function InspectorLogicalSizeFields({
  node,
  nodes,
  measured: givenMeasured,
}: {
  node: EditorElementNode;
  nodes?: readonly EditorElementNode[];
  /** BC-17.7.D.1: the Size section's own measurement (the selected elements and their parents, SIZE_MEASURED_PROPERTIES), so nothing is read twice. */
  measured?: MeasuredStyles | null;
}) {
  const targets = useTargets(node, nodes);
  const write = useWriter();
  const multi = targets.length > 1;
  const parentIds = targets.map((target) => target.parent?.id);
  // BC-17.7.D.1 (D-QA-01): effective values — the selected elements and their parents, one read each.
  const ownMeasured = useRenderedStyles(
    multi && givenMeasured === undefined
      ? [...new Set([...targets.map((target) => target.node.id), ...parentIds.filter((id): id is string => id !== undefined)])]
      : [],
    SIZE_MEASURED_PROPERTIES,
    { observeResize: true },
  );
  const measured = givenMeasured === undefined ? ownMeasured : givenMeasured;
  const applicability = selectionApplicability(targets, "logicalSize");
  if (applicability.status !== "applicable")
    return <LimitationNote reason={applicability.reason} />;

  const [first] = targets;
  const horizontal = inlineAxisIsHorizontal(first.context);
  const hints: string[] = [];
  if (!multi) {
    const isFreeChild = first.parent?.layoutMode === "free";
    for (const { field } of SIZE_FIELDS) {
      if (first.node.logicalSize?.[field] === undefined) continue;
      const physical = physicalSizeName(field, horizontal);
      if (physicalSizeValue(first.node, physical, isFreeChild) !== undefined) {
        // BC-17.7.D (OD-4): Canvas resizing writes the field that wins (this logical one).
        const resize =
          field === "inlineSize" || field === "blockSize"
            ? ` Resizing on the Canvas changes ${ARIA_SIZE_LABELS[field].toLowerCase()} (the value that renders).`
            : "";
        hints.push(
          `${physical[0].toUpperCase()}${physical.slice(1)} is overridden by ${ARIA_SIZE_LABELS[field].toLowerCase()} (logical wins inside one element).${resize}`,
        );
      }
    }
  }

  return (
    <div className="flex flex-col gap-1.5">
      {SIZE_FIELDS.map(({ field, label }) => {
        const commit = (next: number) =>
          write(targets, "logicalSizeField", {
            field,
            value: { value: Math.max(0, next), unit: "px" },
          });
        const reset = () =>
          write(targets, "logicalSizeField", { field, value: undefined });
        if (multi)
          return (
            <BulkRow
              key={field}
              label={label}
              ariaLabel={ARIA_SIZE_LABELS[field]}
              shared={sharedPxField(
                sharedSizeValue(
                  targets.map((target) => target.node.id),
                  field,
                  measured,
                  parentIds,
                  (index) => authoredLimit(targets[index], field),
                ),
              )}
              anyAuthored={targets.some(
                (target) => target.node.logicalSize?.[field] !== undefined,
              )}
              onCommit={commit}
              onReset={reset}
            />
          );
        // BC-17.7.D: every form is edited in place (any size unit or the field's own keywords, QA-07).
        const raw = first.node.logicalSize?.[field];
        const shown = typedLogicalSize(raw);
        if (raw !== undefined && shown === undefined)
          return <InspectorSavedValueNote key={field} label={label} />;
        return (
          <TypedSizeRow
            key={field}
            label={label}
            ariaLabel={ARIA_SIZE_LABELS[field]}
            value={shown}
            keywords={field.startsWith("max") ? MAX_SIZE_KEYWORDS : field.startsWith("min") ? MIN_SIZE_KEYWORDS : WIDTH_KEYWORDS}
            unsetPlaceholder={field.startsWith("max") ? "None" : "Auto"}
            onCommit={(next) => write(targets, "logicalSizeField", { field, value: next })}
            onReset={reset}
          />
        );
      })}
      <p className="text-fg-muted px-1 text-[11px]">
        {multi
          ? "Each value is the size the element declares on that axis (its logical value, else the physical twin it maps to in its own writing mode)."
          : `Inline size is the ${horizontal ? "width" : "height"} in this writing mode; block size the ${horizontal ? "height" : "width"}.`}
      </p>
      <CollisionHints hints={hints} />
    </div>
  );
}

// --- Border & Corners --------------------------------------------------------

const styleLabel = (value: BorderStyleValue) =>
  value[0].toUpperCase() + value.slice(1);

function LogicalBorderSideRow({
  side,
  value,
  onField,
  onResetSide,
}: {
  side: LogicalSide;
  value: BorderSideSettings | undefined;
  onField: (
    field: keyof BorderSideSettings,
    next: BorderSideSettings[keyof BorderSideSettings] | undefined,
  ) => void;
  /** The whole side in one write (one Undo step). */
  onResetSide: () => void;
}) {
  const label = LOGICAL_SIDE_LABELS[side];
  const set = value !== undefined;
  return (
    <div
      {...resetScopeProps}
      className="rounded-control-sm bg-surface-panel flex flex-col gap-1 px-1.5 py-1"
    >
      <div className="flex items-center justify-between gap-1 text-xs">
        <div className="flex items-center gap-1">
          <span
            className={
              set ? "text-fg-primary font-medium" : "text-fg-secondary"
            }
          >
            Border {label.toLowerCase()}
          </span>
          <InspectorPropertyStateDot state={set ? "set" : "unset"} />
        </div>
        <InspectorResetButton
          onReset={onResetSide}
          disabled={!set}
          label={`Reset border ${label.toLowerCase()}`}
        />
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] items-center gap-1">
        <InspectorNumericValueControl
          ariaLabel={`Border ${label.toLowerCase()} width`}
          value={value?.width?.value ?? 0}
          min={0}
          unit="px"
          allowedUnits={["px"]}
          onCommit={(next) => {
            if (typeof next === "number")
              onField("width", { value: Math.max(0, next), unit: "px" });
          }}
        />
        <select
          aria-label={`Border ${label.toLowerCase()} style`}
          value={value?.style ?? ""}
          onChange={(event) =>
            onField(
              "style",
              BORDER_STYLE_VALUES.find((style) => style === event.target.value),
            )
          }
          className="rounded-control-sm border-line bg-surface-panel text-fg-primary focus-visible:outline-accent h-7 min-w-0 border px-1 text-xs focus-visible:outline focus-visible:outline-2"
        >
          <option value="">Style…</option>
          {BORDER_STYLE_VALUES.map((style) => (
            <option key={style} value={style}>
              {styleLabel(style)}
            </option>
          ))}
        </select>
      </div>
      {/* The shared colour field: text entry plus the picker, committed on the native change (never per input tick). */}
      <InspectorColorFieldShell
        label={`Border ${label.toLowerCase()} color`}
        value={value?.color ?? null}
        onCommit={(color) => {
          if (isValidCssColor(color)) onField("color", color);
        }}
      />
    </div>
  );
}

/** One element's effective value for one field of a logical border side: computed longhand, else the authored value that wins. */
function effectiveBorderField(
  target: Target,
  side: LogicalSide,
  field: keyof BorderSideSettings,
  measured: MeasuredStyles | null,
): string | undefined {
  const kind =
    field === "color" ? "color" : field === "width" ? "length" : "keyword";
  return effectiveValueOf(
    target.node.id,
    { cssProperties: [`border-${LOGICAL_EDGE_CSS[side]}-${field}`], kind },
    measured,
    () => {
      const logical = target.node.border?.borderLogical?.[side]?.[field];
      const physicalSide = physicalSideOf(side, target.context);
      const physical = physicalSide
        ? target.node.border?.[physicalSide]?.[field]
        : undefined;
      const value = logical ?? physical;
      if (value !== undefined)
        return [typeof value === "string" ? value : length(value)];
      // Unset on the side it renders on: the initial values (style none, width 0); colour defaults to currentColor (context-dependent, so unknown).
      if (!physicalSide) return undefined;
      return field === "style"
        ? ["none"]
        : field === "width"
          ? ["0px"]
          : undefined;
    },
  );
}

/** One element's effective logical corner radius: computed longhand, else the authored value that wins, else 0. */
function effectiveCorner(
  target: Target,
  corner: LogicalCorner,
  measured: MeasuredStyles | null,
): string | undefined {
  const css = `border-${corner === "startStart" ? "start-start" : corner === "startEnd" ? "start-end" : corner === "endStart" ? "end-start" : "end-end"}-radius`;
  return effectiveValueOf(
    target.node.id,
    { cssProperties: [css], kind: "length" },
    measured,
    () => {
      // BC-17.7.A: elliptical corners (format 4.3) are persisted-only until BC-17.7.G.
      const logical = circularRadius(
        target.node.borderRadius?.radiusLogical?.[corner],
      );
      if (logical) return [length(logical)];
      const physical = physicalCornerOf(corner, target.context);
      if (!physical) return undefined;
      const value = circularRadius(target.node.borderRadius?.[physical]);
      return [value ? length(value) : "0px"];
    },
  );
}

const BORDER_MEASURED = LOGICAL_SIDES.flatMap((side) =>
  ["width", "style", "color"].map(
    (field) => `border-${LOGICAL_EDGE_CSS[side]}-${field}`,
  ),
);
const CORNER_MEASURED = [
  "border-start-start-radius",
  "border-start-end-radius",
  "border-end-start-radius",
  "border-end-end-radius",
];
const STYLE_FIELD_OPTIONS: readonly string[] = BORDER_STYLE_VALUES;

function BulkBorderSide({
  targets,
  side,
  measured,
}: {
  targets: readonly Target[];
  side: LogicalSide;
  measured: MeasuredStyles | null;
}) {
  const write = useWriter();
  const label = LOGICAL_SIDE_LABELS[side].toLowerCase();
  const authored = (field: keyof BorderSideSettings) =>
    targets.some(
      (target) =>
        target.node.border?.borderLogical?.[side]?.[field] !== undefined,
    );
  const width = resolveSharedEffective(
    targets.map((target) =>
      effectiveBorderField(target, side, "width", measured),
    ),
    pxFieldValue,
  );
  const style = resolveSharedEffective(
    targets.map((target) =>
      effectiveBorderField(target, side, "style", measured),
    ),
    (value) => STYLE_FIELD_OPTIONS.find((option) => option === value),
  );
  const color = resolveSharedEffective(
    targets.map((target) =>
      effectiveBorderField(target, side, "color", measured),
    ),
    colorFieldValue,
  );
  const field = <F extends keyof BorderSideSettings>(
    name: F,
    value: BorderSideSettings[F] | undefined,
  ) => write(targets, "logicalBorderSideField", { side, field: name, value });
  const styleState = effectiveRowState(style, authored("style"));
  return (
    <div
      {...resetScopeProps}
      role="group"
      aria-label={`Border ${label}`}
      className="rounded-control-sm bg-surface-panel flex flex-col gap-1 px-1.5 py-1"
    >
      <p className="text-fg-secondary text-xs font-medium">Border {label}</p>
      <BulkRow
        label="Width"
        ariaLabel={`Border ${label} width`}
        shared={width}
        anyAuthored={authored("width")}
        onCommit={(value) =>
          field("width", { value: Math.max(0, value), unit: "px" })
        }
        onReset={() => field("width", undefined)}
      />
      <div
        {...resetScopeProps}
        className="grid grid-cols-[5.5rem_minmax(0,1fr)_auto] items-center gap-2 text-xs"
      >
        <div className="flex min-w-0 items-center gap-1">
          <span className="text-fg-secondary truncate">Style</span>
          <InspectorPropertyStateDot state={styleState} />
        </div>
        <select
          aria-label={`Border ${label} style`}
          value={style.kind === "same" ? style.value : ""}
          onChange={(event) =>
            field(
              "style",
              BORDER_STYLE_VALUES.find(
                (option) => option === event.target.value,
              ),
            )
          }
          className="rounded-control-sm border-line bg-surface-panel text-fg-primary focus-visible:outline-accent h-7 min-w-0 border px-1 text-xs focus-visible:outline focus-visible:outline-2"
        >
          <option value="" disabled>
            {style.kind === "mixed"
              ? "Mixed"
              : style.kind === "unresolved"
                ? "Unknown"
                : "Style…"}
          </option>
          {BORDER_STYLE_VALUES.map((option) => (
            <option key={option} value={option}>
              {styleLabel(option)}
            </option>
          ))}
        </select>
        <InspectorResetButton
          onReset={() => field("style", undefined)}
          disabled={!authored("style")}
          label={`Reset border ${label} style on all selected elements`}
        />
      </div>
      <div
        {...resetScopeProps}
        className="grid grid-cols-[5.5rem_minmax(0,1fr)_auto] items-center gap-2 text-xs"
      >
        <div className="flex min-w-0 items-center gap-1">
          <span className="text-fg-secondary truncate">Color</span>
          <InspectorPropertyStateDot
            state={effectiveRowState(color, authored("color"))}
          />
        </div>
        <InspectorBulkTextField
          ariaLabel={`Border ${label} color`}
          shared={color}
          placeholder="#000000"
          onCommit={(value) => {
            if (isValidCssColor(value)) field("color", value);
          }}
        />
        <InspectorResetButton
          onReset={() => field("color", undefined)}
          disabled={!authored("color")}
          label={`Reset border ${label} color on all selected elements`}
        />
      </div>
    </div>
  );
}

export function InspectorLogicalBorderFields({
  node,
  nodes,
  parts = "both",
}: {
  node: EditorElementNode;
  nodes?: readonly EditorElementNode[];
  /** "sides" in a multi-selection's Border section and "corners" in its Border Radius section; one element shows both. */
  parts?: "both" | "sides" | "corners";
}) {
  const targets = useTargets(node, nodes);
  const write = useWriter();
  const multi = targets.length > 1;
  const measured = useRenderedStyles(
    multi ? targets.map((target) => target.node.id) : [],
    parts === "corners"
      ? CORNER_MEASURED
      : parts === "sides"
        ? BORDER_MEASURED
        : [...BORDER_MEASURED, ...CORNER_MEASURED],
  );
  const applicability = selectionApplicability(targets, "logicalBorder");
  const setElementsSettings = useEditorStore(
    (state) => state.setElementsSettings,
  );
  const [first] = targets;

  const sideHints: string[] = [];
  const cornerHints: string[] = [];
  if (!multi) {
    const sides = first.node.border?.borderLogical;
    sideHints.push(
      ...overriddenPhysicalSides(first.node.border, sides, first.context).map(
        ({ side, by }) =>
          `The ${PHYSICAL_SIDE_LABELS[side].toLowerCase()} border is overridden by border ${LOGICAL_SIDE_LABELS[by].toLowerCase()} (logical wins inside one element).`,
      ),
    );
    for (const corner of LOGICAL_CORNERS) {
      if (first.node.borderRadius?.radiusLogical?.[corner] === undefined)
        continue;
      const target = physicalCornerOf(corner, first.context);
      if (target && first.node.borderRadius?.[target] !== undefined)
        cornerHints.push(
          `The ${PHYSICAL_CORNER_LABELS[target].toLowerCase()} radius is overridden by the ${LOGICAL_CORNER_LABELS[corner].toLowerCase()} radius (logical wins inside one element).`,
        );
    }
  }

  return (
    <div className="flex flex-col gap-2">
      {parts !== "corners" && (
        <>
          <p className="text-fg-secondary px-1 text-[11px] font-semibold">
            Border sides (logical)
          </p>
          {applicability.status !== "applicable" ? (
            <LimitationNote reason={applicability.reason} />
          ) : multi ? (
            LOGICAL_SIDES.map((side) => (
              <BulkBorderSide
                key={side}
                targets={targets}
                side={side}
                measured={measured}
              />
            ))
          ) : (
            LOGICAL_SIDES.map((side) => (
              <LogicalBorderSideRow
                key={side}
                side={side}
                value={first.node.border?.borderLogical?.[side]}
                onField={(field, value) =>
                  write(targets, "logicalBorderSideField", {
                    side,
                    field,
                    value,
                  })
                }
                onResetSide={() => {
                  const rest = { ...first.node.border?.borderLogical };
                  delete rest[side];
                  setElementsSettings([first.node.id], "borderLogical", rest);
                }}
              />
            ))
          )}
          <CollisionHints hints={sideHints} />
        </>
      )}
      {parts !== "sides" && (
        <>
          <p className="text-fg-secondary px-1 text-[11px] font-semibold">
            Corners (logical)
          </p>
          {LOGICAL_CORNERS.map((corner) => {
            const commit = (next: number) =>
              write(targets, "logicalCornerField", {
                corner,
                value: {
                  value: Math.max(0, next),
                  unit: multi
                    ? "px"
                    : (circularRadius(
                        first.node.borderRadius?.radiusLogical?.[corner],
                      )?.unit ?? "px"),
                },
              });
            const reset = () =>
              write(targets, "logicalCornerField", {
                corner,
                value: undefined,
              });
            if (multi)
              return (
                <BulkRow
                  key={corner}
                  label={LOGICAL_CORNER_LABELS[corner]}
                  ariaLabel={`${LOGICAL_CORNER_LABELS[corner]} radius`}
                  shared={resolveSharedEffective(
                    targets.map((target) =>
                      effectiveCorner(target, corner, measured),
                    ),
                    pxFieldValue,
                  )}
                  anyAuthored={targets.some(
                    (target) =>
                      target.node.borderRadius?.radiusLogical?.[corner] !==
                      undefined,
                  )}
                  onCommit={commit}
                  onReset={reset}
                />
              );
            const rawCorner = first.node.borderRadius?.radiusLogical?.[corner];
            // BC-17.7.A: an elliptical corner (format 4.3) is kept, not edited, until BC-17.7.G.
            if (
              rawCorner !== undefined &&
              circularRadius(rawCorner) === undefined
            )
              return (
                <InspectorSavedValueNote
                  key={corner}
                  label={LOGICAL_CORNER_LABELS[corner]}
                />
              );
            return (
              <ValueRow
                key={corner}
                label={LOGICAL_CORNER_LABELS[corner]}
                ariaLabel={`${LOGICAL_CORNER_LABELS[corner]} radius`}
                value={circularRadius(rawCorner)?.value}
                onCommit={commit}
                onReset={reset}
              />
            );
          })}
          <CollisionHints hints={cornerHints} />
        </>
      )}
    </div>
  );
}

// --- Insets (BC-17.7.D) -------------------------------------------------------

const INSET_UNITS: readonly CssUnit[] = OFFSET_UNITS;

/** The CSS text of an inset (for comparison and hints). */
function insetText(value: OffsetValue | undefined): string | undefined {
  if (value === undefined) return undefined;
  return value === "auto" ? "auto" : length(value);
}

/**
 * BC-17.7.D — the logical insets (inset-block-start …) inside the Position
 * section's Logical sides disclosure. Each side writes one field
 * (logicalInsetField, validated before mutation); a multi-selection shows a
 * side's value when every element declares the same one, else Mixed, and a
 * write sets that side on every element (one Undo step). Physical-then-
 * logical precedence: a logical inset wins over the physical side it maps
 * to inside one element (collision hint). Free layout owns position on its
 * children, so the Position section (and this) isn't shown there.
 */
export function InspectorLogicalInsetFields({
  node,
  nodes,
}: {
  node: EditorElementNode;
  nodes?: readonly EditorElementNode[];
}) {
  const targets = useTargets(node, nodes);
  const write = useWriter();
  const applicability = selectionApplicability(targets, "logicalInsets");
  if (applicability.status !== "applicable")
    return <LimitationNote reason={applicability.reason} />;
  const [first] = targets;
  const multi = targets.length > 1;
  const hints: string[] = [];
  if (!multi) {
    for (const side of LOGICAL_SIDES) {
      if (first.node.position?.insetLogical?.[side] === undefined) continue;
      const physical = physicalSideOf(side, first.context);
      if (physical && first.node.position?.[physical] !== undefined)
        hints.push(`${PHYSICAL_SIDE_LABELS[physical]} is overridden by inset ${LOGICAL_SIDE_LABELS[side].toLowerCase()} (logical wins inside one element).`);
    }
  }
  return (
    <div className="flex flex-col gap-1.5">
      {LOGICAL_SIDES.map((side) => {
        const values = targets.map((target) => target.node.position?.insetLogical?.[side]);
        const shared = values.every((value) => insetText(value) === insetText(values[0]));
        const value = shared ? values[0] : undefined;
        const anySet = values.some((value) => value !== undefined);
        const label = `Inset ${LOGICAL_SIDE_LABELS[side].toLowerCase()}`;
        const commit = (next: OffsetValue | undefined) => write(targets, "logicalInsetField", { side, value: next });
        return (
          <div key={side} {...resetScopeProps} className="grid grid-cols-[5.5rem_minmax(0,1fr)_auto] items-center gap-2 text-xs">
            <div className="flex min-w-0 items-center gap-1">
              <span className={anySet ? "text-fg-primary truncate font-medium" : "text-fg-secondary truncate"}>{LOGICAL_SIDE_LABELS[side]}</span>
              <InspectorPropertyStateDot state={!shared ? "mixed" : anySet ? "set" : "unset"} />
            </div>
            <InspectorNumericValueControl
              ariaLabel={label}
              value={value === undefined || value === "auto" ? "auto" : value.value}
              allowAuto
              keywordPlaceholder={!shared ? "Mixed" : value === "auto" ? "Auto" : "Not set"}
              unit={value !== undefined && value !== "auto" ? value.unit : "px"}
              allowedUnits={INSET_UNITS}
              onUnitChange={(unit) => {
                if (value !== undefined && value !== "auto") commit({ value: value.value, unit });
              }}
              onCommit={(next) =>
                commit(next === "auto" ? "auto" : { value: next, unit: value !== undefined && value !== "auto" ? value.unit : "px" })
              }
            />
            <InspectorResetButton onReset={() => commit(undefined)} disabled={!anySet} label={`Reset ${label.toLowerCase()}`} />
          </div>
        );
      })}
      <p className="text-fg-muted px-1 text-[11px]">
        {multi
          ? "Each value is the inset the elements declare on that logical side."
          : `Inline start is the ${physicalSideOf("inlineStart", first.context) ?? "start"} side here; block start the ${physicalSideOf("blockStart", first.context) ?? "start"} side.`}
      </p>
      <CollisionHints hints={hints} />
    </div>
  );
}
