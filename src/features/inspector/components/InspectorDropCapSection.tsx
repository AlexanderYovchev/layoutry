"use client";

import {
  dropCapModeOf,
  type DropCapMode,
} from "@/features/editor/commands/dropCapCommands";
import { useEditorStore } from "@/features/editor/stores/useEditorStore";
import type { EditorElementNode } from "@/features/editor/types/document";
import { FLOAT_VALUES, type FloatValue } from "@/features/editor/types/display";
import {
  INITIAL_LETTER_MAX,
  INITIAL_LETTER_MIN,
} from "@/features/editor/types/initialLetter";
import { InspectorPropertyRow } from "@/features/inspector/components/InspectorPropertyRow";
import { InspectorResetButton } from "@/features/inspector/components/InspectorResetButton";
import { InspectorSection } from "@/features/inspector/components/InspectorSection";
import { InspectorSegmentedRow } from "@/features/inspector/components/InspectorSegmentedRow";

/**
 * BC-17.6 — the ::first-letter drop-cap layout control (Report 1 §10.3):
 * Inline (the letter styled in place), Initial letter (lines and sink;
 * initial-letter with the -webkit- form) or Floated (left/right/inline
 * start/inline end; the paragraph contains it automatically, §5.6). One
 * write per change (setDropCap), routed into the ::first-letter rule.
 */

const MODES = ["Inline", "Initial letter", "Floated"] as const;
const SIDE_LABELS: Readonly<Record<FloatValue, string>> = {
  left: "Left",
  right: "Right",
  "inline-start": "Inline start",
  "inline-end": "Inline end",
};
const selectClass =
  "rounded-control-sm border-line bg-surface-panel text-fg-primary focus-visible:outline-accent h-7 min-w-0 border px-1 text-xs focus-visible:outline focus-visible:outline-2";

export function InspectorDropCapSection({
  node,
  nodes,
}: {
  node: EditorElementNode;
  nodes?: readonly EditorElementNode[];
}) {
  const setDropCap = useEditorStore((state) => state.setDropCap);
  const targets = nodes && nodes.length > 0 ? nodes : [node];
  const ids = targets.map((target) => target.id);
  const modes = targets.map((target) => dropCapModeOf(target));
  const first = modes[0];
  const mixed = modes.some(
    (mode) => JSON.stringify(mode) !== JSON.stringify(first),
  );
  const current: DropCapMode = mixed ? { mode: "inline" } : first;
  const active = mixed
    ? undefined
    : current.mode === "inline"
      ? "Inline"
      : current.mode === "initial-letter"
        ? "Initial letter"
        : "Floated";
  const write = (next: DropCapMode) => setDropCap(ids, next);
  const lines = current.mode === "initial-letter" ? current.value.lines : 3;
  const sink =
    current.mode === "initial-letter"
      ? (current.value.sink ?? current.value.lines)
      : lines;

  return (
    <InspectorSection label="Drop Cap" defaultOpen>
      <InspectorSegmentedRow
        label="Mode"
        state={mixed ? "mixed" : current.mode === "inline" ? "unset" : "set"}
        options={[...MODES]}
        activeOption={active ?? "__none"}
        onSelect={(option) => {
          if (option === "Inline") write({ mode: "inline" });
          else if (option === "Initial letter")
            write({ mode: "initial-letter", value: { lines: 3, sink: 3 } });
          else write({ mode: "float", side: "inline-start" });
        }}
        reset={
          <InspectorResetButton
            onReset={() => write({ mode: "inline" })}
            disabled={!mixed && current.mode === "inline"}
            label="Reset drop cap"
          />
        }
      />
      {current.mode === "initial-letter" && (
        <div className="grid grid-cols-2 gap-2">
          <InspectorPropertyRow label="Lines" variant="stack" state="set">
            <select
              aria-label="Drop cap lines"
              className={selectClass}
              value={lines}
              onChange={(event) => {
                const next = Number(event.target.value);
                write({
                  mode: "initial-letter",
                  value: { lines: next, sink: Math.min(sink, next) },
                });
              }}
            >
              {Array.from(
                { length: INITIAL_LETTER_MAX - INITIAL_LETTER_MIN + 1 },
                (_, index) => INITIAL_LETTER_MIN + index,
              ).map((value) => (
                <option key={value} value={value}>
                  {value}
                </option>
              ))}
            </select>
          </InspectorPropertyRow>
          <InspectorPropertyRow label="Sink" variant="stack" state="set">
            <select
              aria-label="Drop cap sink"
              className={selectClass}
              value={sink}
              onChange={(event) =>
                write({
                  mode: "initial-letter",
                  value: { lines, sink: Number(event.target.value) },
                })
              }
            >
              {Array.from({ length: lines }, (_, index) => index + 1).map(
                (value) => (
                  <option key={value} value={value}>
                    {value}
                  </option>
                ),
              )}
            </select>
          </InspectorPropertyRow>
        </div>
      )}
      {current.mode === "float" && (
        <InspectorPropertyRow label="Side" variant="stack" state="set">
          <select
            aria-label="Drop cap side"
            className={selectClass}
            value={current.side}
            onChange={(event) => {
              const side = FLOAT_VALUES.find(
                (value) => value === event.target.value,
              );
              if (side) write({ mode: "float", side });
            }}
          >
            {FLOAT_VALUES.map((side) => (
              <option key={side} value={side}>
                {SIDE_LABELS[side]}
              </option>
            ))}
          </select>
        </InspectorPropertyRow>
      )}
      <p className="text-fg-secondary px-0.5 text-[11px]">
        {current.mode === "float"
          ? "The paragraph contains the floated letter automatically (it becomes a flow-root), so a tall drop cap never extends below it. Set the letter's size in Typography."
          : current.mode === "initial-letter"
            ? "The letter spans and sinks into the given number of lines. Supported by Chromium and WebKit; other browsers show an inline first letter."
            : "The first letter is styled in place. Choose Floated for a classic drop cap that works in every browser."}
      </p>
    </InspectorSection>
  );
}
