"use client";

import {
  evaluateContextCapability,
  type ContextCapability,
} from "@/features/editor/rules/stylingContextPredicates";
import type {
  SectionSettingsKey,
  SectionSettingsValues,
} from "@/features/editor/commands/sectionSettingsCommands";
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
import type { CssLengthValue } from "@/features/editor/types/typography";
import {
  findNodeById,
  findParentId,
} from "@/features/editor/utils/findNodeById";
import {
  inlineAxisIsHorizontal,
  LOGICAL_CORNER_LABELS,
  LOGICAL_SIDE_LABELS,
  overriddenPhysicalSides,
  PHYSICAL_CORNER_LABELS,
  PHYSICAL_SIDE_LABELS,
  physicalCornerOf,
  resolveFlowContext,
} from "@/features/editor/utils/flowContext";
import { InspectorColorFieldShell } from "@/features/inspector/components/InspectorColorFieldShell";
import { InspectorNumericValueControl } from "@/features/inspector/components/InspectorNumericValueControl";
import { isValidCssColor } from "@/features/editor/utils/cssColor";
import { InspectorPropertyStateDot } from "@/features/inspector/components/InspectorPropertyStateDot";
import { InspectorResetButton } from "@/features/inspector/components/InspectorResetButton";
import { useFanOutIds } from "@/features/inspector/components/InspectorSectionFanOut";
import { resetScopeProps } from "@/features/inspector/utils/inspectorResetScope";

/**
 * BC-17.4 — the logical twin controls (P-2; BC-17.1.3 Report 1 §4.10.5)
 * shown inside each section's "Logical sides" disclosure: margins and
 * padding, inline/block sizes with their min/max, logical border sides and
 * logical corner radii. Every write goes through the store's guarded,
 * all-or-nothing setElementsSettings (one Undo step; a fan-out writes the
 * same value to the whole uniform selection). Values use px, the unit
 * their physical twins use here (more units arrive with BC-17.7).
 *
 * Collision hints say which declaration wins where both forms set the
 * same rendered side: inside one element's styling the logical value wins
 * (it is printed after the physical one). Nothing is ever deleted to
 * resolve a collision.
 */

function useWriter<K extends SectionSettingsKey>(
  key: K,
  nodeId: string,
): (value: SectionSettingsValues[K]) => void {
  const fanOut = useFanOutIds();
  const setElementsSettings = useEditorStore(
    (state) => state.setElementsSettings,
  );
  return (value) => setElementsSettings(fanOut ?? [nodeId], key, value);
}

function useApplicability(
  node: EditorElementNode,
  capability: ContextCapability,
) {
  const documentModel = useEditorStore((state) => state.document);
  const parentId = findParentId(documentModel, node.id);
  const parent = parentId ? findNodeById(documentModel, parentId) : undefined;
  return evaluateContextCapability(capability, node, parent);
}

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

/** One logical length field: label + state dot | px field | reset. An unset field shows 0 and states "Not set". */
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

// --- Spacing ----------------------------------------------------------------

export function InspectorLogicalSpacingFields({
  node,
}: {
  node: EditorElementNode;
}) {
  const documentModel = useEditorStore((state) => state.document);
  const context = resolveFlowContext(documentModel, node);
  const marginApplicability = useApplicability(node, "logicalMargin");
  const paddingApplicability = useApplicability(node, "logicalPadding");
  const writeMargin = useWriter("marginLogical", node.id);
  const writePadding = useWriter("paddingLogical", node.id);

  const boxes = [
    {
      box: "Margin",
      key: "margin" as const,
      logical: node.spacing?.marginLogical,
      physical: node.spacing?.margin,
      write: writeMargin,
      applicability: marginApplicability,
      min: SPACING_MIN_PX,
    },
    {
      box: "Padding",
      key: "padding" as const,
      logical: node.spacing?.paddingLogical,
      physical: node.spacing?.padding,
      write: writePadding,
      applicability: paddingApplicability,
      min: 0,
    },
  ];

  return (
    <div className="flex flex-col gap-2">
      {boxes.map(({ box, logical, physical, write, applicability, min }) => {
        const hints = overriddenPhysicalSides(physical, logical, context).map(
          ({ side, by }) =>
            `${box} ${PHYSICAL_SIDE_LABELS[side].toLowerCase()} is overridden by ${box.toLowerCase()} ${LOGICAL_SIDE_LABELS[by].toLowerCase()} (logical wins inside one element).`,
        );
        if (
          context.direction === "content-dependent" &&
          logical &&
          (logical.inlineStart !== undefined || logical.inlineEnd !== undefined)
        )
          hints.push(
            `${box} inline sides depend on the text direction (dir=auto).`,
          );
        return (
          <div key={box} className="flex flex-col gap-1.5">
            <p className="text-fg-secondary px-1 text-[11px] font-semibold">
              {box} (logical)
            </p>
            {applicability.status !== "applicable" ? (
              <LimitationNote reason={applicability.reason} />
            ) : (
              LOGICAL_SIDES.map((side) => (
                <ValueRow
                  key={side}
                  label={LOGICAL_SIDE_LABELS[side]}
                  ariaLabel={`${box} ${LOGICAL_SIDE_LABELS[side].toLowerCase()}`}
                  value={logical?.[side]}
                  min={min}
                  max={SPACING_MAX_PX}
                  onCommit={(next) => {
                    const clamped = clampSpacingValue(next);
                    if (clamped !== null)
                      write({ ...logical, [side]: clamped });
                  }}
                  onReset={() => {
                    const rest = { ...logical };
                    delete rest[side];
                    write(rest);
                  }}
                />
              ))
            )}
            <CollisionHints hints={hints} />
          </div>
        );
      })}
    </div>
  );
}

// --- Size ---------------------------------------------------------------------

const SIZE_FIELDS: readonly {
  field: keyof LogicalSizeSettings;
  label: string;
}[] = [
  { field: "inlineSize", label: "Inline size" },
  { field: "blockSize", label: "Block size" },
  { field: "minInlineSize", label: "Min inline" },
  { field: "maxInlineSize", label: "Max inline" },
  { field: "minBlockSize", label: "Min block" },
  { field: "maxBlockSize", label: "Max block" },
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
): string {
  const inline = field.toLowerCase().includes("inline");
  const axis = inline === horizontal ? "width" : "height";
  if (field.startsWith("min")) return `min ${axis}`;
  if (field.startsWith("max")) return `max ${axis}`;
  return axis;
}

function physicalSizeAuthored(node: EditorElementNode, name: string): boolean {
  switch (name) {
    case "width":
    case "height":
      return node.dimensions !== undefined;
    case "min width":
      return node.sizeConstraints?.minWidth !== undefined;
    case "max width":
      return node.sizeConstraints?.maxWidth !== undefined;
    case "min height":
      return node.sizeConstraints?.minHeight !== undefined;
    default:
      return node.sizeConstraints?.maxHeight !== undefined;
  }
}

export function InspectorLogicalSizeFields({
  node,
}: {
  node: EditorElementNode;
}) {
  const documentModel = useEditorStore((state) => state.document);
  const horizontal = inlineAxisIsHorizontal(
    resolveFlowContext(documentModel, node),
  );
  const applicability = useApplicability(node, "logicalSize");
  const write = useWriter("logicalSize", node.id);
  const size = node.logicalSize;

  if (applicability.status !== "applicable")
    return <LimitationNote reason={applicability.reason} />;

  const hints: string[] = [];
  for (const { field } of SIZE_FIELDS) {
    if (size?.[field] === undefined) continue;
    const physical = physicalSizeName(field, horizontal);
    if (physicalSizeAuthored(node, physical)) {
      const resize =
        field === "inlineSize" || field === "blockSize"
          ? " Resizing on the Canvas changes the physical size, which this overrides."
          : "";
      hints.push(
        `${physical[0].toUpperCase()}${physical.slice(1)} is overridden by ${ARIA_SIZE_LABELS[field].toLowerCase()} (logical wins inside one element).${resize}`,
      );
    }
  }

  return (
    <div className="flex flex-col gap-1.5">
      {SIZE_FIELDS.map(({ field, label }) => {
        const value: CssLengthValue | undefined = size?.[field];
        const shown = value && value.unit === "px" ? value.value : undefined;
        return (
          <div key={field} className="flex flex-col gap-0.5">
            <ValueRow
              label={label}
              ariaLabel={ARIA_SIZE_LABELS[field]}
              value={value ? (shown ?? value.value) : undefined}
              onCommit={(next) =>
                write({
                  ...size,
                  [field]: { value: Math.max(0, next), unit: "px" },
                })
              }
              onReset={() => {
                const rest = { ...size };
                delete rest[field];
                write(rest);
              }}
            />
            {value && value.unit !== "px" && (
              <p className="text-fg-muted px-1 text-[11px]">
                Stored as {value.value}
                {value.unit}; typing a value sets px.
              </p>
            )}
          </div>
        );
      })}
      <p className="text-fg-muted px-1 text-[11px]">
        Inline size is the {horizontal ? "width" : "height"} in this writing
        mode; block size the {horizontal ? "height" : "width"}.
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
  onChange,
}: {
  side: LogicalSide;
  value: BorderSideSettings | undefined;
  onChange: (next: BorderSideSettings | undefined) => void;
}) {
  const label = LOGICAL_SIDE_LABELS[side];
  const set = value !== undefined;
  const update = (patch: Partial<BorderSideSettings>) => {
    const next: BorderSideSettings = { ...value, ...patch };
    for (const key of ["width", "style", "color"] as const)
      if (next[key] === undefined) delete next[key];
    onChange(Object.keys(next).length > 0 ? next : undefined);
  };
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
          onReset={() => onChange(undefined)}
          disabled={!set}
          label={`Reset border ${label.toLowerCase()}`}
        />
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] items-center gap-1">
        <InspectorNumericValueControl
          ariaLabel={`Border ${label.toLowerCase()} width`}
          value={
            value?.width?.unit === "px"
              ? value.width.value
              : (value?.width?.value ?? 0)
          }
          min={0}
          unit="px"
          allowedUnits={["px"]}
          onCommit={(next) => {
            if (typeof next === "number")
              update({ width: { value: Math.max(0, next), unit: "px" } });
          }}
        />
        <select
          aria-label={`Border ${label.toLowerCase()} style`}
          value={value?.style ?? ""}
          onChange={(event) =>
            update({
              style: BORDER_STYLE_VALUES.find(
                (style) => style === event.target.value,
              ),
            })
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
          if (isValidCssColor(color)) update({ color });
        }}
      />
    </div>
  );
}

export function InspectorLogicalBorderFields({
  node,
}: {
  node: EditorElementNode;
}) {
  const documentModel = useEditorStore((state) => state.document);
  const context = resolveFlowContext(documentModel, node);
  const applicability = useApplicability(node, "logicalBorder");
  const writeSides = useWriter("borderLogical", node.id);
  const writeCorners = useWriter("radiusLogical", node.id);
  const sides = node.border?.borderLogical;
  const corners = node.borderRadius?.radiusLogical;

  const sideHints = overriddenPhysicalSides(node.border, sides, context).map(
    ({ side, by }) =>
      `The ${PHYSICAL_SIDE_LABELS[side].toLowerCase()} border is overridden by border ${LOGICAL_SIDE_LABELS[by].toLowerCase()} (logical wins inside one element).`,
  );
  const cornerHints: string[] = [];
  for (const corner of LOGICAL_CORNERS) {
    if (corners?.[corner] === undefined) continue;
    const target = physicalCornerOf(corner, context);
    if (target && node.borderRadius?.[target] !== undefined)
      cornerHints.push(
        `The ${PHYSICAL_CORNER_LABELS[target].toLowerCase()} radius is overridden by the ${LOGICAL_CORNER_LABELS[corner].toLowerCase()} radius (logical wins inside one element).`,
      );
  }

  return (
    <div className="flex flex-col gap-2">
      <p className="text-fg-secondary px-1 text-[11px] font-semibold">
        Border sides (logical)
      </p>
      {applicability.status !== "applicable" ? (
        <LimitationNote reason={applicability.reason} />
      ) : (
        LOGICAL_SIDES.map((side) => (
          <LogicalBorderSideRow
            key={side}
            side={side}
            value={sides?.[side]}
            onChange={(next) => {
              const rest = { ...sides };
              if (next) rest[side] = next;
              else delete rest[side];
              writeSides(rest);
            }}
          />
        ))
      )}
      <CollisionHints hints={sideHints} />
      <p className="text-fg-secondary px-1 text-[11px] font-semibold">
        Corners (logical)
      </p>
      {LOGICAL_CORNERS.map((corner: LogicalCorner) => {
        const value = corners?.[corner];
        return (
          <ValueRow
            key={corner}
            label={LOGICAL_CORNER_LABELS[corner]}
            ariaLabel={`${LOGICAL_CORNER_LABELS[corner]} radius`}
            value={value?.value}
            onCommit={(next) =>
              writeCorners({
                ...corners,
                [corner]: {
                  value: Math.max(0, next),
                  unit: value?.unit ?? "px",
                },
              })
            }
            onReset={() => {
              const rest = { ...corners };
              delete rest[corner];
              writeCorners(rest);
            }}
          />
        );
      })}
      <CollisionHints hints={cornerHints} />
    </div>
  );
}
