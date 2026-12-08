"use client";

import { useState } from "react";
import { InspectorBulkNumberField } from "@/features/inspector/components/InspectorBulkNumberField";
import { InspectorEffectiveSegmentedRow } from "@/features/inspector/components/InspectorEffectiveSegmentedRow";
import { InspectorPropertyRow } from "@/features/inspector/components/InspectorPropertyRow";
import type { LayoutRecordPatch } from "@/features/editor/commands/layoutPatchCommands";
import type { EditorElementNode } from "@/features/editor/types/document";
import { DEFAULT_GRID_CHILD_SETTINGS, type GridChildSettings } from "@/features/editor/types/flowLayout";
import { MAX_GRID_LINE } from "@/features/editor/types/gridTracks";
import type { SharedValue } from "@/features/inspector/types/sharedValue";
import { resolveSharedEffective, type MeasuredStyles } from "@/features/inspector/utils/effectiveCss";
import { gridLine } from "@/features/inspector/utils/gridLine";
import { effectiveLayoutValue } from "@/features/inspector/utils/layoutEffectiveValues";

const INTEGER = /^-?\d+$/;

/** One axis's EFFECTIVE placement, read from the canonical computed start/end (layoutEffectiveValues). */
interface AxisPlacement {
  /** "auto" (auto-placed, maybe spanning), "line:N", or "other:…" (a named line); undefined when unreadable. */
  start: string | undefined;
  /** "span:N" or "line:N" (or "other:…"); undefined when unreadable. */
  end: string | undefined;
}

function axisPlacement(id: string, axis: "column" | "row", measured: MeasuredStyles | null): AxisPlacement {
  const start = effectiveLayoutValue(id, axis === "column" ? "columnStart" : "rowStart", measured);
  const end = effectiveLayoutValue(id, axis === "column" ? "columnEnd" : "rowEnd", measured);
  if (start === undefined || end === undefined) return { start: undefined, end: undefined };
  const spanOf = (value: string) => Number(value.slice("span ".length));
  const startValue = start === "auto" || start.startsWith("span ") ? "auto" : INTEGER.test(start) ? `line:${start}` : `other:${start}`;
  // Canonical form: a span is on the start only when the item is auto-placed (start "span N", end "auto").
  const endValue = INTEGER.test(end)
    ? `line:${end}`
    : end.startsWith("span ")
      ? `span:${spanOf(end)}`
      : end === "auto"
        ? `span:${start.startsWith("span ") ? spanOf(start) : 1}`
        : `other:${end}`;
  return { start: startValue, end: endValue };
}

function numberOf(shared: SharedValue<string>, prefix: string): SharedValue<number> {
  if (shared.kind !== "same") return shared;
  return shared.value.startsWith(prefix) ? { kind: "same", value: Number(shared.value.slice(prefix.length)) } : { kind: "same-other", label: shared.value.replace(/^\w+:/, "") };
}

interface InspectorBulkGridLineRowsProps {
  nodes: readonly EditorElementNode[];
  measured: MeasuredStyles | null;
  write: (patch: LayoutRecordPatch<GridChildSettings>) => void;
}

/**
 * BC-17.7.C.1.1 (C1-QA-02) — start line, span and end line per axis for a
 * multi-selection of grid items, with the single-selection semantics:
 * - Start: Auto (auto-placed) or a Fixed line (≥ 1);
 * - End: a Span (number of tracks) or an explicit end Line (± line; it
 *   resets the span to 1, as the single section does);
 * - Span: typing a span ends every element by that span (an end line is
 *   removed).
 * Values are EFFECTIVE (the canonical computed placement), so "span 1"
 * and "auto" compare equal only where CSS treats them alike. Each write is
 * a per-field patch; a placement line takes the element out of its named
 * area (one owner per placement, A1-2) and every other setting is kept.
 */
export function InspectorBulkGridLineRows({ nodes, measured, write }: InspectorBulkGridLineRowsProps) {
  const selectionKey = nodes.map((node) => node.id).join(" ");
  const [fixedOpen, setFixedOpen] = useState<{ column: boolean; row: boolean }>({ column: false, row: false });
  const [lineOpen, setLineOpen] = useState<{ column: boolean; row: boolean }>({ column: false, row: false });
  // Inspector staleness rule: the opened fields belong to one selection.
  const [seenKey, setSeenKey] = useState(selectionKey);
  if (seenKey !== selectionKey) {
    setSeenKey(selectionKey);
    setFixedOpen({ column: false, row: false });
    setLineOpen({ column: false, row: false });
  }

  const authored = (field: keyof GridChildSettings) => nodes.some((node) => node.gridChild !== undefined && node.gridChild[field] !== DEFAULT_GRID_CHILD_SETTINGS[field]);

  function axis(kind: "column" | "row") {
    const Name = kind === "column" ? "Column" : "Row";
    const startField = kind === "column" ? "columnStart" : "rowStart";
    const spanField = kind === "column" ? "columnSpan" : "rowSpan";
    const endField = kind === "column" ? "columnEnd" : "rowEnd";
    const placements = nodes.map((node) => axisPlacement(node.id, kind, measured));
    const start = resolveSharedEffective(placements.map((placement) => placement.start), (value) => value);
    const end = resolveSharedEffective(placements.map((placement) => placement.end), (value) => value);
    const startNumber = numberOf(start, "line:");
    const showFixed = fixedOpen[kind] || (start.kind === "same" && start.value.startsWith("line:"));
    const showLine = lineOpen[kind] || (end.kind === "same" && end.value.startsWith("line:"));
    return (
      <div key={kind} className="contents">
        <InspectorEffectiveSegmentedRow
          label={`${Name} start`}
          help={`Auto lets the browser place every element; Fixed starts every element at one line. Setting a line takes an element out of its named area.`}
          options={["Auto", "Fixed"]}
          shared={start}
          optionOf={(value) => (value === "auto" ? "Auto" : value.startsWith("line:") ? "Fixed" : undefined)}
          authored={authored(startField)}
          onSelect={(option) => {
            if (option === "Auto") {
              setFixedOpen((open) => ({ ...open, [kind]: false }));
              write({ set: { [startField]: "auto" }, remove: ["area"] });
            } else setFixedOpen((open) => ({ ...open, [kind]: true }));
          }}
        />
        {showFixed && (
          <InspectorPropertyRow label={`${Name} start line`} state={start.kind === "mixed" ? "mixed" : "set"}>
            <InspectorBulkNumberField
              ariaLabel={`${Name} start line`}
              shared={startNumber}
              min={1}
              max={MAX_GRID_LINE}
              onCommit={(value) => write({ set: { [startField]: Math.max(1, Math.round(value)) }, remove: ["area"] })}
            />
          </InspectorPropertyRow>
        )}
        <InspectorEffectiveSegmentedRow
          label={`${Name} end`}
          help={`End every element after a number of tracks (Span) or at one explicit grid line (Line; negative counts from the end).`}
          options={["Span", "Line"]}
          shared={end}
          optionOf={(value) => (value.startsWith("span:") ? "Span" : value.startsWith("line:") ? "Line" : undefined)}
          authored={authored(endField)}
          onSelect={(option) => {
            if (option === "Span") {
              setLineOpen((open) => ({ ...open, [kind]: false }));
              // Each element keeps its own span; only the end lines go.
              write({ remove: [endField] });
            } else setLineOpen((open) => ({ ...open, [kind]: true }));
          }}
        />
        {showLine ? (
          <InspectorPropertyRow label={`${Name} end line`} state={end.kind === "mixed" ? "mixed" : "set"}>
            <InspectorBulkNumberField
              ariaLabel={`${Name} end line`}
              shared={numberOf(end, "line:")}
              min={-MAX_GRID_LINE}
              max={MAX_GRID_LINE}
              onCommit={(value) => write({ set: { [endField]: gridLine(value), [spanField]: 1 }, remove: ["area"] })}
            />
          </InspectorPropertyRow>
        ) : (
          <InspectorPropertyRow label={`${Name} span`} state={end.kind === "mixed" ? "mixed" : authored(spanField) ? "set" : "unset"}>
            <InspectorBulkNumberField
              ariaLabel={`${Name} span`}
              shared={numberOf(end, "span:")}
              min={1}
              onCommit={(value) => write({ set: { [spanField]: Math.max(1, Math.round(value)) }, remove: [endField, "area"] })}
            />
          </InspectorPropertyRow>
        )}
      </div>
    );
  }

  return (
    <>
      {axis("column")}
      {axis("row")}
    </>
  );
}
