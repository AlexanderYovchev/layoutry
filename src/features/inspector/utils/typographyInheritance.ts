import {
  isTypographyBridgeContainer,
  TYPOGRAPHY_BRIDGE_FIELDS,
  type TypographyBridgeField,
} from "@/features/editor/rules/typographyRules";
import type { EditorElementNode } from "@/features/editor/types/document";
import {
  canonicalConditionKey,
  isDefaultCondition,
  type StyleCondition,
} from "@/features/editor/types/styleRules";
import { getElementDisplayName } from "@/features/editor/utils/elementDisplayName";
import { describeCondition } from "@/features/editor/commands/stateStylingCommands";

/**
 * BC-17.7.B (OD-3, QA-02) — where an element's unauthored bridge typography
 * comes from, decided from the model by the same rule the compiler applies
 * (no measurement, no guessing):
 * - a field the element authors itself (Default, or the edited state) is
 *   AUTHORED, never "inherited";
 * - otherwise the value is INHERITED from the nearest ancestor that authors
 *   it in Default, provided the bridge reaches the element — i.e. some
 *   container, list or dialog at or above that ancestor authors the field
 *   (a container authoring it bridges every descendant; a non-container
 *   ancestor's value only arrives through such a bridge);
 * - otherwise the element shows its BUILT-IN default (or plain CSS
 *   inheritance from the page) — reported as no source;
 * - an ancestor container's STATE rules that author the field are listed as
 *   conditional sources ("changes while Card is hovered"): they apply only
 *   while that state matches, which the model can't decide statically.
 */
export interface InheritedTypography {
  field: TypographyBridgeField;
  /** The ancestor whose Default value reaches the element, if any. */
  source?: { id: string; name: string };
  /** Ancestor state rules that replace it while their state matches. */
  conditional: string[];
}

function authors(
  node: EditorElementNode,
  field: TypographyBridgeField,
  condition: StyleCondition | null,
): boolean {
  if (node.typography?.[field] !== undefined) return true;
  if (!condition || isDefaultCondition(condition)) return false;
  const key = canonicalConditionKey(condition);
  return (node.styleRules ?? []).some(
    (rule) =>
      rule.target === "element" &&
      canonicalConditionKey(rule.condition) === key &&
      rule.groups.typography?.[field] !== undefined,
  );
}

export function inheritedTypography(
  node: EditorElementNode,
  /** Root first, the element's parent last. */
  ancestors: readonly EditorElementNode[],
  condition: StyleCondition | null,
): InheritedTypography[] {
  const out: InheritedTypography[] = [];
  for (const field of TYPOGRAPHY_BRIDGE_FIELDS) {
    if (authors(node, field, condition)) continue;
    const nearest = [...ancestors]
      .reverse()
      .find((ancestor) => ancestor.typography?.[field] !== undefined);
    const bridged =
      nearest !== undefined &&
      ancestors
        .slice(0, ancestors.indexOf(nearest) + 1)
        .some(
          (ancestor) =>
            isTypographyBridgeContainer(ancestor) &&
            ancestor.typography?.[field] !== undefined,
        );
    const conditional = ancestors
      .filter((ancestor) => isTypographyBridgeContainer(ancestor))
      .flatMap((ancestor) =>
        (ancestor.styleRules ?? [])
          .filter(
            (rule) =>
              rule.target === "element" &&
              !isDefaultCondition(rule.condition) &&
              rule.groups.typography?.[field] !== undefined,
          )
          .map(
            (rule) =>
              `${describeCondition(rule.condition)} on ${getElementDisplayName(ancestor)}`,
          ),
      );
    if (!bridged && conditional.length === 0) continue;
    out.push({
      field,
      ...(bridged && nearest
        ? { source: { id: nearest.id, name: getElementDisplayName(nearest) } }
        : {}),
      conditional,
    });
  }
  return out;
}
