import type { EditorElementNode } from "@/features/editor/types/document";
import type { StyleRuleGroupKey } from "@/features/editor/types/styleRules";
import { resolveSharedValue, type SharedValue } from "@/features/inspector/types/sharedValue";

/**
 * BC-17.5.1 (QA-03, O11) — one selected element's effective styling while
 * a state is edited (stateEffectiveStyling): `node` carries the effective
 * groups, `unknown` the groups a rule whose state can't be decided from
 * the model may change.
 */
export interface EffectiveStateView {
  node: EditorElementNode;
  unknown: ReadonlySet<StyleRuleGroupKey>;
}

/**
 * The shared value of a field for a multi-selection. Without a state
 * (`effective` undefined) it compares the authored values, as BC-10 did
 * for groups with no inheritance or tag default. In a state it compares
 * EFFECTIVE values (Default and every rule that applies under the
 * simulation), never only the state's own authored values: equal effective
 * values share, different ones are Mixed, and an undecidable one is
 * Unknown.
 */
export function stateShared<T>(
  nodes: readonly EditorElementNode[],
  effective: readonly EffectiveStateView[] | undefined,
  group: StyleRuleGroupKey,
  select: (node: EditorElementNode) => T,
): SharedValue<T> {
  if (!effective) return resolveSharedValue(nodes, select);
  const known = effective.filter((view) => !view.unknown.has(group));
  const shared = resolveSharedValue(
    effective.map((view) => view.node),
    select,
  );
  if (shared.kind === "mixed" && known.length >= 2) {
    // Two decided elements that differ are Mixed even if others are unknown.
    const decided = resolveSharedValue(
      known.map((view) => view.node),
      select,
    );
    if (decided.kind === "mixed") return decided;
  }
  return known.length < effective.length ? { kind: "unresolved" } : shared;
}

/** A row's dot: Mixed when the shown (effective) values differ, else whether anything is AUTHORED. */
export function sharedRowState<T>(
  shared: SharedValue<T>,
  authored: boolean,
): "mixed" | "set" | "unset" {
  if (shared.kind === "mixed") return "mixed";
  return authored ? "set" : "unset";
}
