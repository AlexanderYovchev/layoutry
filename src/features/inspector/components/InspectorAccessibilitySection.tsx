"use client";

import { useId, useState } from "react";
import { canHaveAccessibilityField } from "@/features/editor/rules/accessibilityAttributes";
import {
  isManagedByPagination,
  useEditorStore,
} from "@/features/editor/stores/useEditorStore";
import {
  ARIA_CURRENT_VALUES,
  isValidAriaLabel,
  MAX_ARIA_LABEL_LENGTH,
  type AriaCurrentValue,
} from "@/features/editor/types/accessibility";
import type { EditorElementNode } from "@/features/editor/types/document";
import { InspectorBooleanToggle } from "@/features/inspector/components/InspectorBooleanToggle";
import { InspectorPropertyRow } from "@/features/inspector/components/InspectorPropertyRow";
import { InspectorResetButton } from "@/features/inspector/components/InspectorResetButton";
import { InspectorSection } from "@/features/inspector/components/InspectorSection";

/** Whether the element has any of the format-3 accessibility fields (Report 1 §7.2). */
export function hasAccessibilityFields(node: EditorElementNode): boolean {
  return (["ariaLabel", "disabled", "ariaCurrent"] as const).some((field) =>
    canHaveAccessibilityField(node.tag, field),
  );
}

const CURRENT_LABELS: Record<AriaCurrentValue, string> = {
  page: "Current page",
  step: "Current step",
  location: "Current location",
  date: "Current date",
  time: "Current time",
  true: "Current item",
};

/**
 * BC-17.4 — Component properties → Accessibility (BC-17.1.3 Report 1
 * §7.2): the generic format-3 fields — accessible label (landmarks, links,
 * buttons), Disabled (links, buttons) and Current (links). Semantics, not
 * styling: never on the CSS clipboard, never reset by a styling reset,
 * not style-locked. Inside a marked Pagination, current/disabled belong to
 * the Pagination (BC-09 invariants) and are shown read-only.
 */
export function InspectorAccessibilitySection({
  node,
}: {
  node: EditorElementNode;
}) {
  const labelId = useId();
  const currentId = useId();
  const documentModel = useEditorStore((state) => state.document);
  const setElementAriaLabel = useEditorStore(
    (state) => state.setElementAriaLabel,
  );
  const setElementDisabled = useEditorStore(
    (state) => state.setElementDisabled,
  );
  const setElementAriaCurrent = useEditorStore(
    (state) => state.setElementAriaCurrent,
  );
  const managed = isManagedByPagination(documentModel, node.id);
  const [draft, setDraft] = useState(node.ariaLabel ?? "");
  const [lastSeen, setLastSeen] = useState({
    id: node.id,
    label: node.ariaLabel,
  });
  const [error, setError] = useState<string | undefined>(undefined);
  // Another element, Undo, or another view: resync the draft (the BC-01 stale-local-state lesson).
  if (lastSeen.id !== node.id || lastSeen.label !== node.ariaLabel) {
    setLastSeen({ id: node.id, label: node.ariaLabel });
    setDraft(node.ariaLabel ?? "");
    setError(undefined);
  }

  function commitLabel() {
    if (draft === (node.ariaLabel ?? "")) return;
    if (draft.trim() !== "" && !isValidAriaLabel(draft)) {
      setError(
        `Use up to ${MAX_ARIA_LABEL_LENGTH} characters, without line breaks.`,
      );
      return;
    }
    setError(undefined);
    setElementAriaLabel(node.id, draft.trim() === "" ? undefined : draft);
  }

  return (
    <InspectorSection label="Accessibility" defaultOpen>
      {canHaveAccessibilityField(node.tag, "ariaLabel") && (
        <InspectorPropertyRow
          label="Accessible label"
          labelHtmlFor={labelId}
          variant="stack"
          help="A name screen readers announce for this element (aria-label), e.g. “Main navigation”. Leave empty to use its visible text."
          state={node.ariaLabel ? "set" : "unset"}
          error={error}
          reset={
            <InspectorResetButton
              onReset={() => setElementAriaLabel(node.id, undefined)}
              disabled={node.ariaLabel === undefined}
              label="Reset accessible label"
            />
          }
        >
          <input
            id={labelId}
            value={draft}
            maxLength={MAX_ARIA_LABEL_LENGTH}
            onChange={(event) => setDraft(event.target.value)}
            onBlur={commitLabel}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                commitLabel();
              } else if (event.key === "Escape") {
                event.preventDefault();
                setDraft(node.ariaLabel ?? "");
                setError(undefined);
              }
            }}
            className="rounded-control-sm border-line bg-surface-panel text-fg-primary focus-visible:outline-accent h-7 w-full min-w-0 border px-1.5 text-xs focus-visible:outline focus-visible:outline-2"
          />
        </InspectorPropertyRow>
      )}
      {canHaveAccessibilityField(node.tag, "disabled") && (
        <InspectorPropertyRow
          label="Disabled"
          help="Makes the control unavailable: a disabled button can't be pressed and a disabled link doesn't navigate (in Preview and the exported page)."
          state={node.disabled ? "set" : "unset"}
        >
          <InspectorBooleanToggle
            checked={node.disabled === true}
            onChange={(checked) => setElementDisabled(node.id, checked)}
            label="Disabled"
            disabled={managed}
          />
        </InspectorPropertyRow>
      )}
      {canHaveAccessibilityField(node.tag, "ariaCurrent") && (
        <InspectorPropertyRow
          label="Current"
          labelHtmlFor={currentId}
          help="Marks this link as the current item of its set (aria-current). “Current page” links don't navigate to themselves."
          state={node.ariaCurrent ? "set" : "unset"}
        >
          <select
            id={currentId}
            disabled={managed}
            value={node.ariaCurrent ?? ""}
            onChange={(event) =>
              setElementAriaCurrent(
                node.id,
                ARIA_CURRENT_VALUES.find(
                  (value) => value === event.target.value,
                ),
              )
            }
            className="rounded-control-sm border-line bg-surface-panel text-fg-primary focus-visible:outline-accent h-7 max-w-36 min-w-0 border px-1.5 text-xs focus-visible:outline focus-visible:outline-2 disabled:opacity-60"
          >
            <option value="">Not current</option>
            {ARIA_CURRENT_VALUES.map((value) => (
              <option key={value} value={value}>
                {CURRENT_LABELS[value]}
              </option>
            ))}
          </select>
        </InspectorPropertyRow>
      )}
      {managed && (
        <p className="text-fg-secondary px-0.5 text-[11px]">
          This link&apos;s current and disabled state are managed by its
          Pagination.
        </p>
      )}
    </InspectorSection>
  );
}
