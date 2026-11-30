"use client";

import { describeCondition } from "@/features/editor/commands/stateStylingCommands";
import { RULE_GROUPS_OF } from "@/features/editor/commands/styleResetCommands";
import type { EditorElementNode } from "@/features/editor/types/document";
import type { StyleGroupKey } from "@/features/editor/types/styleClipboard";
import type {
  StyleCondition,
  StyleRuleGroupKey,
} from "@/features/editor/types/styleRules";
import {
  inheritedValues,
  overriddenFields,
} from "@/features/inspector/utils/stateValueSources";

/**
 * BC-17.5 — inside a category while a state is edited: what the state
 * doesn't set itself (and where those values come from), and what it sets
 * that a higher-precedence state overrides when both apply. Visually
 * apart from the controls, which show only what this state authors; it
 * never copies a value into the state.
 */
export function InspectorStateValueSources({
  node,
  condition,
  groups,
}: {
  node: EditorElementNode;
  condition: StyleCondition;
  groups: readonly StyleGroupKey[];
}) {
  const keys: StyleRuleGroupKey[] = [
    ...new Set(groups.flatMap((group) => RULE_GROUPS_OF[group] ?? [])),
  ];
  const inherited = inheritedValues(node, condition, keys);
  const overridden = overriddenFields(node, condition, keys);
  if (inherited.length === 0 && overridden.length === 0) return null;
  const state = describeCondition(condition);
  return (
    <div
      role="note"
      aria-label={`Values not set in ${state}`}
      className="rounded-control-sm border-line text-fg-secondary mx-3 mt-1 mb-2 flex flex-col gap-1 border border-dashed px-2 py-1.5 text-[11px]"
    >
      {inherited.length > 0 && (
        <div>
          <p className="text-fg-primary font-medium">
            Not set in {state} — applies from lower-precedence styling:
          </p>
          <ul className="mt-0.5 flex flex-col gap-0.5">
            {inherited.slice(0, 8).map((entry) => (
              <li key={entry.field} className="flex justify-between gap-2">
                <span className="truncate italic">
                  {entry.field}: {entry.value}
                </span>
                <span className="text-fg-muted shrink-0">
                  from {entry.source}
                </span>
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
            Set here but overridden when another state also applies:
          </p>
          <ul className="mt-0.5 flex flex-col gap-0.5">
            {overridden.slice(0, 8).map((entry) => (
              <li key={`${entry.field}|${entry.by}`}>
                {entry.field} — {entry.by} wins
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
