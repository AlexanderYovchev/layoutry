"use client";

import { useMemo } from "react";
import { useEditorStore } from "@/features/editor/stores/useEditorStore";
import type { EditorElementNode } from "@/features/editor/types/document";
import {
  OUTLINE_STYLE_VALUES,
  type OutlineSettings,
} from "@/features/editor/types/outline";
import { isValidCssColor } from "@/features/editor/utils/cssColor";
import { findNodeById } from "@/features/editor/utils/findNodeById";
import { InspectorBulkNumberField } from "@/features/inspector/components/InspectorBulkNumberField";
import { InspectorBulkTextField } from "@/features/inspector/components/InspectorBulkTextField";
import { InspectorColorFieldShell } from "@/features/inspector/components/InspectorColorFieldShell";
import { InspectorNumericValueControl } from "@/features/inspector/components/InspectorNumericValueControl";
import { InspectorPropertyRow } from "@/features/inspector/components/InspectorPropertyRow";
import { InspectorResetButton } from "@/features/inspector/components/InspectorResetButton";
import { InspectorSection } from "@/features/inspector/components/InspectorSection";
import { useFanOutIds } from "@/features/inspector/components/InspectorSectionFanOut";
import { useRenderedStyles } from "@/features/inspector/hooks/useRenderedStyles";
import {
  colorFieldValue,
  effectiveRowState,
  effectiveValueOf,
  pxFieldValue,
  resolveSharedEffective,
} from "@/features/inspector/utils/effectiveCss";

/**
 * BC-17.5 — the Outline group (Border & Corners), in Default and in any
 * applicable state. Outline draws outside the border box: it never takes
 * layout space, so it never moves neighbours, resizes the element or
 * affects Free-layout containment. Nothing is written until the user sets
 * a value, so the browser's own focus ring stays until replaced.
 *
 * One component serves one element, a uniform fan-out and a non-uniform
 * multi-selection: with several elements each field shows the shared
 * EFFECTIVE value (the browser's computed outline in the active state),
 * "Mixed" or "Unknown", and every write is ONE field merged into each
 * element's own outline (setElementsSettings "outlineField") — guarded,
 * all-or-nothing, one Undo step.
 */

const HELP = {
  section:
    "An outline is a line drawn outside the element's border. It doesn't take layout space, so it never moves anything. It's the usual way to show keyboard focus: set it in the Focus visible state so it appears for keyboard users without showing on mouse clicks. Removing focus indicators makes keyboard navigation hard.",
  width: "How thick the outline is.",
  style: "The line style. “Auto” uses the browser's own focus-ring look.",
  color: "The outline's colour.",
  offset:
    "The gap between the element's border and the outline. Negative values draw it inside the element.",
};

const OUTLINE_MEASURED = [
  "outline-width",
  "outline-style",
  "outline-color",
  "outline-offset",
];
const styleLabel = (value: string) => value[0].toUpperCase() + value.slice(1);

export function InspectorOutlineSection({
  node,
  nodes,
}: {
  node: EditorElementNode;
  nodes?: readonly EditorElementNode[];
}) {
  const fanOut = useFanOutIds();
  const documentModel = useEditorStore((state) => state.document);
  const setElementsSettings = useEditorStore(
    (state) => state.setElementsSettings,
  );
  const targets = useMemo(() => {
    if (nodes && nodes.length > 0) return nodes;
    if (fanOut && fanOut.length > 1)
      return fanOut
        .map((id) => findNodeById(documentModel, id))
        .filter((entry): entry is EditorElementNode => entry !== undefined);
    return [node];
  }, [documentModel, fanOut, node, nodes]);
  const multi = targets.length > 1;
  const ids = targets.map((target) => target.id);
  // In a multi-selection the sections receive the state's projected nodes; outline values come from those.
  const viewOf = (id: string) =>
    (nodes ?? []).find((entry) => entry.id === id) ??
    (id === node.id ? node : findNodeById(documentModel, id));
  const measured = useRenderedStyles(multi ? ids : [], OUTLINE_MEASURED);
  const write = <F extends keyof OutlineSettings>(
    field: F,
    value: OutlineSettings[F] | undefined,
  ) => setElementsSettings(ids, "outlineField", { field, value });
  const outline = node.outline ?? {};
  const authored = (field: keyof OutlineSettings) =>
    ids.some((id) => viewOf(id)?.outline?.[field] !== undefined);

  const effective = (
    field: keyof OutlineSettings,
    css: string,
    kind: "length" | "color" | "keyword",
  ) =>
    ids.map((id) =>
      effectiveValueOf(id, { cssProperties: [css], kind }, measured, () => {
        const value = viewOf(id)?.outline?.[field];
        if (value === undefined) return undefined;
        return [
          typeof value === "string" ? value : `${value.value}${value.unit}`,
        ];
      }),
    );

  return (
    <InspectorSection label="Outline" cssGroup="outline" defaultOpen>
      <p className="text-fg-secondary px-0.5 text-[11px]">
        Doesn&apos;t take layout space.{" "}
        {outline.style === undefined && !multi
          ? "Not set: the browser's own focus ring is kept."
          : ""}
      </p>
      {multi ? (
        <>
          <InspectorPropertyRow
            label="Width"
            variant="stack"
            help={HELP.width}
            state={effectiveRowState(
              resolveSharedEffective(
                effective("width", "outline-width", "length"),
                pxFieldValue,
              ),
              authored("width"),
            )}
            reset={
              <InspectorResetButton
                onReset={() => write("width", undefined)}
                disabled={!authored("width")}
                label="Reset outline width on all selected elements"
              />
            }
          >
            <InspectorBulkNumberField
              ariaLabel="Outline width"
              shared={resolveSharedEffective(
                effective("width", "outline-width", "length"),
                pxFieldValue,
              )}
              min={0}
              onCommit={(value) =>
                write("width", { value: Math.max(0, value), unit: "px" })
              }
            />
          </InspectorPropertyRow>
          <InspectorPropertyRow
            label="Style"
            help={HELP.style}
            state={effectiveRowState(
              resolveSharedEffective(
                effective("style", "outline-style", "keyword"),
                (value) => value,
              ),
              authored("style"),
            )}
            reset={
              <InspectorResetButton
                onReset={() => write("style", undefined)}
                disabled={!authored("style")}
                label="Reset outline style on all selected elements"
              />
            }
          >
            <OutlineStyleSelect
              value={(() => {
                const shared = resolveSharedEffective(
                  effective("style", "outline-style", "keyword"),
                  (value) => value,
                );
                return shared.kind === "same"
                  ? shared.value
                  : shared.kind === "mixed"
                    ? "__mixed"
                    : "";
              })()}
              onChange={(value) =>
                write(
                  "style",
                  OUTLINE_STYLE_VALUES.find((option) => option === value),
                )
              }
            />
          </InspectorPropertyRow>
          <InspectorPropertyRow
            label="Color"
            help={HELP.color}
            state={effectiveRowState(
              resolveSharedEffective(
                effective("color", "outline-color", "color"),
                colorFieldValue,
              ),
              authored("color"),
            )}
            reset={
              <InspectorResetButton
                onReset={() => write("color", undefined)}
                disabled={!authored("color")}
                label="Reset outline color on all selected elements"
              />
            }
          >
            <InspectorBulkTextField
              ariaLabel="Outline color"
              shared={resolveSharedEffective(
                effective("color", "outline-color", "color"),
                colorFieldValue,
              )}
              placeholder="#2563eb"
              onCommit={(value) => {
                if (isValidCssColor(value)) write("color", value);
              }}
            />
          </InspectorPropertyRow>
          <InspectorPropertyRow
            label="Offset"
            variant="stack"
            help={HELP.offset}
            state={effectiveRowState(
              resolveSharedEffective(
                effective("offset", "outline-offset", "length"),
                pxFieldValue,
              ),
              authored("offset"),
            )}
            reset={
              <InspectorResetButton
                onReset={() => write("offset", undefined)}
                disabled={!authored("offset")}
                label="Reset outline offset on all selected elements"
              />
            }
          >
            <InspectorBulkNumberField
              ariaLabel="Outline offset"
              shared={resolveSharedEffective(
                effective("offset", "outline-offset", "length"),
                pxFieldValue,
              )}
              min={-64}
              max={64}
              onCommit={(value) => write("offset", { value, unit: "px" })}
            />
          </InspectorPropertyRow>
        </>
      ) : (
        <>
          <InspectorPropertyRow
            label="Width"
            variant="stack"
            help={HELP.width}
            state={outline.width ? "set" : "unset"}
            reset={
              <InspectorResetButton
                onReset={() => write("width", undefined)}
                disabled={!outline.width}
                label="Reset outline width"
              />
            }
          >
            <InspectorNumericValueControl
              ariaLabel="Outline width"
              value={outline.width?.value ?? 0}
              min={0}
              unit="px"
              allowedUnits={["px"]}
              onCommit={(next) => {
                if (typeof next === "number")
                  write("width", { value: Math.max(0, next), unit: "px" });
              }}
            />
          </InspectorPropertyRow>
          <InspectorPropertyRow
            label="Style"
            help={HELP.style}
            state={outline.style ? "set" : "unset"}
            reset={
              <InspectorResetButton
                onReset={() => write("style", undefined)}
                disabled={!outline.style}
                label="Reset outline style"
              />
            }
          >
            <OutlineStyleSelect
              value={outline.style ?? ""}
              onChange={(value) =>
                write(
                  "style",
                  OUTLINE_STYLE_VALUES.find((option) => option === value),
                )
              }
            />
          </InspectorPropertyRow>
          <InspectorPropertyRow
            label="Color"
            help={HELP.color}
            state={outline.color ? "set" : "unset"}
            reset={
              <InspectorResetButton
                onReset={() => write("color", undefined)}
                disabled={!outline.color}
                label="Reset outline color"
              />
            }
          >
            <InspectorColorFieldShell
              label="Outline color"
              value={outline.color ?? null}
              onCommit={(color) => {
                if (isValidCssColor(color)) write("color", color);
              }}
            />
          </InspectorPropertyRow>
          <InspectorPropertyRow
            label="Offset"
            variant="stack"
            help={HELP.offset}
            state={outline.offset ? "set" : "unset"}
            reset={
              <InspectorResetButton
                onReset={() => write("offset", undefined)}
                disabled={!outline.offset}
                label="Reset outline offset"
              />
            }
          >
            <InspectorNumericValueControl
              ariaLabel="Outline offset"
              value={outline.offset?.value ?? 0}
              min={-64}
              max={64}
              unit="px"
              allowedUnits={["px"]}
              onCommit={(next) => {
                if (typeof next === "number")
                  write("offset", { value: next, unit: "px" });
              }}
            />
          </InspectorPropertyRow>
        </>
      )}
      <p className="text-fg-muted px-0.5 text-[11px]">{HELP.section}</p>
    </InspectorSection>
  );
}

function OutlineStyleSelect({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <select
      aria-label="Outline style"
      value={value}
      onChange={(event) => onChange(event.target.value)}
      className="rounded-control-sm border-line bg-surface-panel text-fg-primary focus-visible:outline-accent h-7 max-w-32 min-w-0 border px-1 text-xs focus-visible:outline focus-visible:outline-2"
    >
      <option value="" disabled>
        Not set
      </option>
      {value === "__mixed" && (
        <option value="__mixed" disabled>
          Mixed
        </option>
      )}
      {OUTLINE_STYLE_VALUES.map((option) => (
        <option key={option} value={option}>
          {styleLabel(option)}
        </option>
      ))}
    </select>
  );
}
