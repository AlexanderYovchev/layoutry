"use client";

import { useMemo } from "react";
import {
  ruleLayoutFields,
  type RuleLayoutKind,
} from "@/features/editor/commands/stateStylingCommands";
import {
  selectStylingCondition,
  selectStylingTarget,
  useEditorStore,
} from "@/features/editor/stores/useEditorStore";
import { findNodesWithParents } from "@/features/editor/utils/findNodeById";
import { useFanOutIds } from "@/features/inspector/components/InspectorSectionFanOut";

export interface StateLayoutOverrides {
  /** Whether any edited element's state rule sets one of the fields ("field" or "template.columns"). */
  has: (...fields: readonly string[]) => boolean;
  /** Removes the fields from every edited element's state rule (they follow Default again). */
  reset: (...fields: readonly string[]) => void;
}

/**
 * BC-17.7.E — the Flex / Grid container and item editors in a state: the
 * modified indicator is "the state sets it" (the editors show the completed
 * record, so comparing with the model default would mark every inherited
 * Default value), and a field reset removes the state's own value instead of
 * writing the model default. null in Default (the editors behave as before).
 * Subscribes to a primitive key, so it re-renders only when the state's own
 * fields change.
 */
export function useStateLayoutOverrides(
  nodeId: string,
  kind: RuleLayoutKind,
): StateLayoutOverrides | null {
  const fanOutIds = useFanOutIds();
  const ids = useMemo(() => fanOutIds ?? [nodeId], [fanOutIds, nodeId]);
  const joined = ids.join("|");
  const key = useEditorStore((state) => {
    const condition = selectStylingCondition(state);
    if (!condition || selectStylingTarget(state) !== "element") return null;
    const fields = new Set<string>();
    for (const { node } of findNodesWithParents(state.document, new Set(joined.split("|"))).values())
      for (const field of ruleLayoutFields(node, condition, kind)) fields.add(field);
    return [...fields].sort().join(",");
  });
  const resetStateLayoutFields = useEditorStore((state) => state.resetStateLayoutFields);
  return useMemo(() => {
    if (key === null) return null;
    const set = new Set(key.split(",").filter(Boolean));
    return {
      has: (...fields) =>
        fields.some((field) => set.has(field) || [...set].some((entry) => entry.startsWith(`${field}.`))),
      reset: (...fields) => resetStateLayoutFields(ids, kind, fields),
    };
  }, [key, ids, kind, resetStateLayoutFields]);
}
