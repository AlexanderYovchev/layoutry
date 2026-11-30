"use client";

import { useMemo } from "react";
import { describeCondition } from "@/features/editor/commands/stateStylingCommands";
import { RULE_GROUPS_OF } from "@/features/editor/commands/styleResetCommands";
import { useEditorStore } from "@/features/editor/stores/useEditorStore";
import type { EditorElementNode } from "@/features/editor/types/document";
import type { StyleGroupKey } from "@/features/editor/types/styleClipboard";
import type {
  StyleCondition,
  StyleRuleGroupKey,
  StyleTargetId,
} from "@/features/editor/types/styleRules";
import { findAncestorChain } from "@/features/editor/utils/findNodeById";
import {
  stateValueNote,
  type OverriddenField,
} from "@/features/inspector/utils/stateValueSources";

/**
 * BC-17.5 / BC-17.5.1 — inside a category while a state is edited: what
 * the state doesn't set itself and where those values come from NOW, what
 * it sets that a rule which applies now overrides, and — separately, as
 * warnings — what a higher-ranked state would override when it applies,
 * or may override depending on run-time content. Visually apart from the
 * controls, which show only what this state authors; it never copies a
 * value into the state.
 */
export function InspectorStateValueSources({
  node,
  condition,
  groups,
  target = "element",
}: {
  node: EditorElementNode;
  condition: StyleCondition;
  groups: readonly StyleGroupKey[];
  /** BC-17.6: the edited target (its own cascade is explained). */
  target?: StyleTargetId;
}) {
  const document = useEditorStore((state) => state.document);
  const note = useMemo(() => {
    const keys: StyleRuleGroupKey[] = [
      ...new Set(groups.flatMap((group) => RULE_GROUPS_OF[group] ?? [])),
    ];
    // resolveAncestorScope takes the chain root-first (as forcedStateTargets does).
    const ancestors = findAncestorChain(document, node.id).reverse();
    return stateValueNote(node, ancestors, condition, keys, target);
  }, [document, node, condition, groups, target]);
  const { inherited, overridden, conditional, undecided } = note;
  if (
    inherited.length +
      overridden.length +
      conditional.length +
      undecided.length ===
    0
  )
    return null;
  const state = describeCondition(condition);
  const list = (
    entries: readonly OverriddenField[],
    text: (entry: OverriddenField) => string,
  ) => (
    <ul className="mt-0.5 flex flex-col gap-0.5">
      {entries.slice(0, 8).map((entry) => (
        <li key={`${entry.field}|${entry.by}`}>{text(entry)}</li>
      ))}
    </ul>
  );
  return (
    <div
      role="note"
      aria-label={`Values not set in ${state}`}
      className="rounded-control-sm border-line text-fg-secondary mx-3 mt-1 mb-2 flex flex-col gap-1 border border-dashed px-2 py-1.5 text-[11px]"
    >
      {inherited.length > 0 && (
        <div>
          <p className="text-fg-primary font-medium">
            Not set in {state} — rendered now from:
          </p>
          <ul className="mt-0.5 flex flex-col gap-0.5">
            {inherited.slice(0, 8).map((entry) => (
              <li key={entry.field} className="flex flex-col">
                <span className="flex justify-between gap-2">
                  <span className="truncate italic">
                    {entry.field}: {entry.value}
                  </span>
                  <span className="text-fg-muted shrink-0">
                    from {entry.source}
                  </span>
                </span>
                {entry.qualified && (
                  <span className="text-fg-muted">Note: {entry.qualified}</span>
                )}
              </li>
            ))}
            {inherited.length > 8 && (
              <li className="text-fg-muted">
                …and {inherited.length - 8} more
              </li>
            )}
          </ul>
        </div>
      )}
      {overridden.length > 0 && (
        <div>
          <p className="text-fg-primary font-medium">
            Set here, but overridden now:
          </p>
          {list(
            overridden,
            (entry) => `${entry.field} — ${entry.by} applies and wins`,
          )}
        </div>
      )}
      {conditional.length > 0 && (
        <div>
          <p className="text-fg-primary font-medium">
            Set here; overridden only when another state applies:
          </p>
          {list(
            conditional,
            (entry) =>
              `${entry.field} — ${entry.by} overrides this when it applies`,
          )}
        </div>
      )}
      {undecided.length > 0 && (
        <div>
          <p className="text-fg-primary font-medium">
            May be overridden, depending on the element&apos;s content:
          </p>
          {list(
            undecided,
            (entry) => `${entry.field} — ${entry.by}, if it applies`,
          )}
        </div>
      )}
    </div>
  );
}
