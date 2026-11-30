// A deep import of one pure module: the compiler's rank table (Report 1 §6.4).
// Importing it (not the canvas index) keeps the Inspector import boundary
// (inspectorImportBoundary.test.ts) and guarantees the Inspector explains
// precedence with exactly the order the stylesheet is printed in.
import { conditionBucket } from "@/features/canvas/styling/stateSelectors";
import {
  conditionGroups,
  describeCondition,
} from "@/features/editor/commands/stateStylingCommands";
import type { EditorElementNode } from "@/features/editor/types/document";
import {
  canonicalConditionKey,
  isDefaultCondition,
  type StyleCondition,
  type StyleRuleGroupKey,
  type StyleRuleGroups,
} from "@/features/editor/types/styleRules";

/**
 * BC-17.5 — authored versus effective values in a state (BC-17.1.3 Report 1
 * §7.3f). For the groups of one Inspector category:
 * - inherited: every field the selected state does NOT author but a
 *   lower-precedence source that always applies with it does (Default,
 *   and the node's states whose atoms are a strict subset of this state's
 *   — e.g. Checked and Hover for Checked + Hover), with the value and the
 *   source that wins among them;
 * - overridden: every field the selected state authors that a
 *   higher-ranked state of the same element also authors, so the authored
 *   value is not what renders when both apply (e.g. Hover vs Disabled).
 * Display only: nothing is copied into the state's rule.
 */

export interface InheritedValue {
  field: string;
  value: string;
  source: string;
}

export interface OverriddenField {
  field: string;
  by: string;
}

function humanize(path: readonly string[]): string {
  return path
    .map((part) => part.replace(/([A-Z])/g, " $1").toLowerCase())
    .join(" ")
    .replace(/^./, (letter) => letter.toUpperCase());
}

function format(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (
    typeof value === "string" ||
    typeof value === "number" ||
    typeof value === "boolean"
  )
    return String(value);
  if (Array.isArray(value))
    return value.length === 1 ? "1 layer" : `${value.length} layers`;
  if (typeof value === "object" && "value" in value && "unit" in value)
    return `${String(Reflect.get(value, "value"))}${String(Reflect.get(value, "unit"))}`;
  return "set";
}

/** The authored fields of some groups, flattened one level (border top width…) with display text. */
function flatten(
  groups: StyleRuleGroups,
  keys: readonly StyleRuleGroupKey[],
): Map<string, string> {
  const out = new Map<string, string>();
  for (const key of keys) {
    const group: unknown = groups[key];
    if (group === undefined) continue;
    if (typeof group !== "object" || group === null || Array.isArray(group)) {
      out.set(humanize([key]), format(group));
      continue;
    }
    for (const [field, value] of Object.entries(group)) {
      if (value === undefined) continue;
      const isLength =
        typeof value === "object" && value !== null && "unit" in value;
      if (
        typeof value === "object" &&
        value !== null &&
        !Array.isArray(value) &&
        !isLength
      ) {
        for (const [inner, innerValue] of Object.entries(value))
          if (innerValue !== undefined)
            out.set(humanize([key, field, inner]), format(innerValue));
      } else out.set(humanize([key, field]), format(value));
    }
  }
  return out;
}

function isSubset(small: readonly string[], large: readonly string[]): boolean {
  return (
    small.length < large.length && small.every((atom) => large.includes(atom))
  );
}

export function inheritedValues(
  node: EditorElementNode,
  condition: StyleCondition,
  keys: readonly StyleRuleGroupKey[],
): InheritedValue[] {
  if (isDefaultCondition(condition)) return [];
  const own = flatten(conditionGroups(node, condition), keys);
  const self = condition.self ?? [];
  const sources: {
    label: string;
    rank: number;
    fields: Map<string, string>;
  }[] = [
    {
      label: "Default",
      rank: 1,
      fields: flatten(conditionGroups(node, {}), keys),
    },
  ];
  if (!condition.ancestor)
    for (const rule of node.styleRules ?? []) {
      if (
        rule.target !== "element" ||
        rule.condition.ancestor ||
        !isSubset(rule.condition.self ?? [], self)
      )
        continue;
      sources.push({
        label: describeCondition(rule.condition),
        rank: conditionBucket(rule.condition),
        fields: flatten(rule.groups, keys),
      });
    }
  sources.sort((a, b) => a.rank - b.rank);
  const result = new Map<string, InheritedValue>();
  for (const source of sources)
    for (const [field, value] of source.fields)
      if (!own.has(field))
        result.set(field, { field, value, source: source.label });
  return [...result.values()];
}

export function overriddenFields(
  node: EditorElementNode,
  condition: StyleCondition,
  keys: readonly StyleRuleGroupKey[],
): OverriddenField[] {
  if (isDefaultCondition(condition)) return [];
  const own = flatten(conditionGroups(node, condition), keys);
  const rank = conditionBucket(condition);
  const key = canonicalConditionKey(condition);
  const result: OverriddenField[] = [];
  for (const rule of node.styleRules ?? []) {
    if (
      rule.target !== "element" ||
      canonicalConditionKey(rule.condition) === key ||
      conditionBucket(rule.condition) <= rank
    )
      continue;
    const fields = flatten(rule.groups, keys);
    for (const field of own.keys())
      if (fields.has(field))
        result.push({ field, by: describeCondition(rule.condition) });
  }
  return result;
}
