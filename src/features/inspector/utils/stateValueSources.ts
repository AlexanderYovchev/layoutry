import {
  canonicalConditionKey,
  isDefaultCondition,
  type StyleCondition,
  type StyleRuleGroupKey,
  type StyleTargetId,
} from "@/features/editor/types/styleRules";
import type { EditorElementNode } from "@/features/editor/types/document";
import {
  effectiveStateStyling,
  type EffectiveSource,
} from "@/features/inspector/utils/stateEffectiveStyling";

/**
 * BC-17.5 / BC-17.5.1 (QA-03) — where the values of one Inspector category
 * come from while a state is edited (BC-17.1.3 Report 1 §7.3f), from the
 * same effective cascade the Mixed comparison uses (stateEffectiveStyling):
 * Default, every state that applies under the simulation (forced atoms and
 * the element's real document states), applicable ancestor rules, in the
 * compiler's emission order, one CSS property at a time.
 *
 * - inherited: a property this state doesn't set, with the source that
 *   renders it NOW (never a source that doesn't apply);
 * - overridden: a property this state sets that a higher-ranked rule which
 *   applies NOW replaces (e.g. the element really is disabled);
 * - conditional: one this state sets that a higher-ranked rule would
 *   replace when its state applies ("Disabled overrides this when it
 *   applies") — a warning, not a claim about the current cascade;
 * - undecided: one a higher-ranked rule MAY replace, depending on run-time
 *   content the model can't know (invalid, placeholder shown).
 * Values inherited from ancestors (typography) are not attributed: the
 * note says nothing rather than inventing a source. When a physical and a
 * logical form of the same side are both set, the entry is qualified.
 * Display only: nothing is copied into the state's rule.
 */

export interface InheritedValue {
  field: string;
  value: string;
  source: string;
  qualified?: string;
}

export interface OverriddenField {
  field: string;
  by: string;
}

export interface StateValueNote {
  inherited: InheritedValue[];
  overridden: OverriddenField[];
  conditional: OverriddenField[];
  undecided: OverriddenField[];
}

const PHYSICAL_LOGICAL_TWINS: readonly (readonly [string, string])[] = [
  ["spacing.margin.", "spacing.marginLogical."],
  ["spacing.padding.", "spacing.paddingLogical."],
  ["border.top", "border.borderLogical."],
  ["border.right", "border.borderLogical."],
  ["border.bottom", "border.borderLogical."],
  ["border.left", "border.borderLogical."],
  ["borderRadius.", "borderRadius.radiusLogical."],
  ["position.offsets", "position.insetLogical."],
  ["sizeConstraints.", "logicalSize."],
];

const TWIN_NOTE =
  "a physical and a logical value are both set for this side; the one later in the cascade wins there.";

function humanize(unit: string): string {
  return unit
    .split(/[.-]/)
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
    return value.length === 1 ? format(value[0]) : `${value.length} values`;
  if (typeof value === "object" && "value" in value && "unit" in value)
    return `${String(Reflect.get(value, "value"))}${String(Reflect.get(value, "unit"))}`;
  return "set";
}

function groupOfUnit(unit: string): string {
  const background = ["background-image", "background-size"];
  if (background.includes(unit)) return "background";
  if (unit === "opacity" || unit === "filter") return "filters";
  return unit.split(".")[0];
}

function labelOf(source: EffectiveSource): string {
  return source.label;
}

export function stateValueNote(
  node: EditorElementNode,
  ancestors: readonly EditorElementNode[],
  condition: StyleCondition,
  keys: readonly StyleRuleGroupKey[],
  /** BC-17.6: the pseudo-element target whose cascade is explained. */
  targetId: StyleTargetId = "element",
): StateValueNote {
  const note: StateValueNote = {
    inherited: [],
    overridden: [],
    conditional: [],
    undecided: [],
  };
  if (isDefaultCondition(condition)) return note;
  const own = canonicalConditionKey(condition);
  const { units } = effectiveStateStyling(node, ancestors, condition, targetId);
  const allUnits = [...units.keys()];
  const twinned = (unit: string) =>
    PHYSICAL_LOGICAL_TWINS.some(([physical, logical]) => {
      const isPhysical = unit.startsWith(physical) && !unit.startsWith(logical);
      const isLogical = unit.startsWith(logical);
      if (!isPhysical && !isLogical) return false;
      const other = isPhysical ? logical : physical;
      return allUnits.some(
        (candidate) =>
          candidate !== unit &&
          candidate.startsWith(other) &&
          (isPhysical || !candidate.startsWith(logical)) &&
          units.get(candidate)?.winner,
      );
    });
  for (const [unit, entry] of units) {
    const group = groupOfUnit(unit);
    if (!keys.some((key) => key === group)) continue;
    const field = humanize(unit);
    const authoredHere = entry.leaves.has(own);
    if (!authoredHere) {
      if (entry.winner && entry.winner.key !== own)
        note.inherited.push({
          field,
          value: format(entry.winnerValue),
          source: labelOf(entry.winner),
          ...(twinned(unit) ? { qualified: TWIN_NOTE } : {}),
        });
      continue;
    }
    if (entry.winner && entry.winner.key !== own)
      note.overridden.push({ field, by: labelOf(entry.winner) });
    if (entry.undecided && entry.undecided.key !== own)
      note.undecided.push({ field, by: labelOf(entry.undecided) });
    for (const source of entry.conditional)
      note.conditional.push({ field, by: labelOf(source) });
  }
  return note;
}
