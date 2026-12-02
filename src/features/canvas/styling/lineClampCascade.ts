import { orderedRules } from "@/features/canvas/styling/stateSelectors";
import type { EditorElementNode } from "@/features/editor/types/document";
import {
  isDefaultCondition,
  type StyleRule,
} from "@/features/editor/types/styleRules";

/**
 * BC-17.7.B.1 (B-QA-02) — the Element rules whose authored display would
 * WIN over a line clamp while both match, so the clamp must not apply
 * while they match. `ruleId` is the clamp's own rule (null: the clamp is a
 * Default value). A rule is a guard when it is another Element rule that
 * authors a display other than block and either ranks above the clamp's
 * source in the compiler's emission order, or ranks below it while the
 * clamp's source authors no display of its own (then the lower-ranked
 * display is what renders). The compiler prints one :not() per guard
 * (bounded by the element's own rules, never a combination of them); the
 * Inspector names them ("isn't applied while Active applies"). A guard
 * whose rule isn't compiled (inactive, an unresolved ancestor scope) prints
 * no exclusion (the compiler's exclusionOf); it only moves the clamp into
 * its own rule, which renders the same.
 */
export function lineClampGuards(
  node: EditorElementNode,
  ruleId: string | null,
): StyleRule[] {
  const ordered = orderedRules(node.styleRules ?? []).filter(
    (rule) => rule.target === "element" && !isDefaultCondition(rule.condition),
  );
  const ownIndex =
    ruleId === null ? -1 : ordered.findIndex((rule) => rule.id === ruleId);
  const ownDisplay =
    ruleId === null
      ? node.display?.display
      : ordered[ownIndex]?.groups.display?.display;
  return ordered.filter((rule, index) => {
    if (rule.id === ruleId) return false;
    const display = rule.groups.display?.display;
    if (display === undefined || display === "block") return false;
    // The clamp's source authors its own (block) display and outranks this one: its display renders.
    if (ownDisplay !== undefined && index < ownIndex) return false;
    return true;
  });
}
