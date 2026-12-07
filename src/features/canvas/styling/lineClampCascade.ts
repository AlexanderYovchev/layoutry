import { orderedRules } from "@/features/canvas/styling/stateSelectors";
import type { EditorElementNode } from "@/features/editor/types/document";
import {
  isDefaultCondition,
  type StyleRule,
  type StyleTargetId,
} from "@/features/editor/types/styleRules";

/**
 * BC-17.7.B.1.1 (B1-QA-01) — line clamping by the EFFECTIVE winning
 * cascade. The clamp renders exactly when, among the element's matching
 * sources (Default and its Element rules, in the compiler's emission order
 * — D3 ranks included):
 * - the WINNING display (the highest-ranked matching source that authors a
 *   display; Default's, or the tag's own block when none does) is block, and
 * - some matching source authors a clamp (the highest-ranked one gives N).
 *
 * The plan lists one combination per (block-display carrier, clamp source):
 * - carrier: a source whose display is block — Default when its display is
 *   block or unset, or an Element rule authoring display: block;
 * - guards: every display-authoring rule ranked ABOVE the carrier (block or
 *   not): while one of them matches, it (or its own combination) decides;
 * - the combination prints, right after the higher-ranked of carrier and
 *   clamp source, `display: -webkit-box`, the vertical orientation, the
 *   clamp and `overflow: hidden` (unless the clamp's source authors an
 *   overflow), gated by both sources' states and excluding the guards. So
 *   the -webkit-box always follows the display it replaces, a higher-ranked
 *   display (incompatible OR block) is never overridden, and nothing of the
 *   clamp remains while no combination matches. Among matching
 *   combinations the later-printed one (higher-ranked clamp source) sets N.
 * A combination whose clamp source authors a display and ranks above the
 * carrier can never match (that source would be one of its guards) and is
 * dropped. Size: at most carriers × clamp sources rules, each with at most
 * one :not() per display-authoring rule — bounded by the element's own
 * rules, never by combinations of states.
 * `null` stands for Default throughout. The plan is computed from the
 * authored model; the compiler drops guards it doesn't compile and skips
 * combinations whose carrier or source it doesn't compile.
 */
export interface LineClampCombination {
  /** BC-17.7.B.2: the clamped box — the element, or its ::before / ::after generated box. */
  target: StyleTargetId;
  carrier: StyleRule | null;
  source: StyleRule | null;
  /** Display-authoring rules ranked above the carrier. */
  guards: StyleRule[];
  /** The source the combination is printed after (the higher-ranked of carrier and clamp source). */
  after: StyleRule | null;
  /**
   * The combination's selector is exactly `after`'s own (no guards, and the
   * other source is Default or `after` itself): the declarations go at the
   * end of that rule instead of a rule of their own.
   */
  inline: boolean;
  lineClamp: number;
}

/**
 * BC-17.7.B.2 (B2-OD-1): the same plan for a ::before / ::after generated
 * box. Its Default is its own Default rule (a rule that always matches, the
 * lowest rank), and an unset display is INLINE (the generated box's own
 * default), so only a rule authoring display: block carries a clamp — an
 * inline generated box is never turned into a box. The originating
 * element's own display is never involved.
 */
export function lineClampPlan(
  node: EditorElementNode,
  target: StyleTargetId = "element",
): LineClampCombination[] {
  const element = target === "element";
  const ordered = orderedRules(node.styleRules ?? []).filter(
    (rule) =>
      rule.target === target &&
      (!element || !isDefaultCondition(rule.condition)),
  );
  const rank = (rule: StyleRule | null) =>
    rule === null ? -1 : ordered.indexOf(rule);
  const displayOf = (rule: StyleRule | null) =>
    rule === null ? node.display?.display : rule.groups.display?.display;
  const clampOf = (rule: StyleRule | null) =>
    rule === null
      ? node.typography?.lineClamp
      : rule.groups.typography?.lineClamp;
  /** Always matches: the element's Default (null) or a pseudo-element's Default rule. */
  const always = (rule: StyleRule | null) =>
    rule === null || isDefaultCondition(rule.condition);
  const displayRules = ordered.filter((rule) => displayOf(rule) !== undefined);
  const carriers: (StyleRule | null)[] = [
    ...(element &&
    (displayOf(null) === undefined || displayOf(null) === "block")
      ? [null]
      : []),
    ...ordered.filter((rule) => displayOf(rule) === "block"),
  ];
  const sources: (StyleRule | null)[] = [
    ...(element ? [null] : []),
    ...ordered,
  ].filter((rule) => clampOf(rule) !== undefined);
  const plan: LineClampCombination[] = [];
  for (const carrier of carriers) {
    const guards = displayRules.filter((rule) => rank(rule) > rank(carrier));
    for (const source of sources) {
      // A clamp source that authors a display above the carrier would itself win the display.
      if (source !== null && source !== carrier && guards.includes(source))
        continue;
      const lineClamp = clampOf(source);
      if (lineClamp === undefined) continue;
      plan.push({
        target,
        carrier,
        source,
        guards,
        after: rank(source) > rank(carrier) ? source : carrier,
        inline:
          guards.length === 0 &&
          (always(carrier) || always(source) || carrier === source),
        lineClamp,
      });
    }
  }
  return plan;
}

/** The plan's combinations for one clamp source (null: Default) — for the Inspector's explanation. */
export function lineClampCombinationsOf(
  node: EditorElementNode,
  source: StyleRule | null,
  target: StyleTargetId = "element",
): LineClampCombination[] {
  return lineClampPlan(node, target).filter(
    (combination) => combination.source === source,
  );
}
