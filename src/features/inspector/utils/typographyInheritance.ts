// Deep imports of pure canvas modules (the Inspector import boundary, BC-17.3.1 QA-5): the one
// tag → recipe dispatch and the default-presentation table the compiler prints.
import { resolveNodeStyleRecipe } from "@/features/canvas/styling/resolveNodeStyleRecipe";
import { getDocumentDefaultStyle } from "@/features/canvas/utils/documentDefaultStyles";
import {
  isTypographyBridgeContainer,
  TYPOGRAPHY_BRIDGE_FIELDS,
  type TypographyBridgeField,
} from "@/features/editor/rules/typographyRules";
import { resolveAncestorScope } from "@/features/editor/rules/inactiveStyling";
import type { EditorElementNode } from "@/features/editor/types/document";
import {
  canonicalConditionKey,
  isDefaultCondition,
  type StateAtom,
  type StyleCondition,
} from "@/features/editor/types/styleRules";
import { getElementDisplayName } from "@/features/editor/utils/elementDisplayName";
import {
  effectiveStateStyling,
  type EffectiveStateStyling,
} from "@/features/inspector/utils/stateEffectiveStyling";

/**
 * BC-17.7.B (OD-3) / BC-17.7.B.1 (B-QA-03) — where each bridge-field value
 * of one element comes from, decided from the model with the compiler's
 * own cascade (stateEffectiveStyling: Default and every rule that applies
 * under the Design simulation, in emission order) — never measured, never
 * persisted, and walking only the element's own ancestor chain (no
 * document scan). Kinds:
 * - local: the element's own source renders it. Not listed when that source
 *   is the edited rule itself (the row already shows it); listed when it is
 *   another source (editing Hover, the value comes from this element's
 *   Default — or from its Active state while that is simulated);
 * - bridge: the nearest ancestor whose effective value exists supplies it
 *   through a container's OD-3 inheritance bridge (a container, list or
 *   dialog at or above that ancestor whose effective typography sets the
 *   field); the source names the winning ancestor AND its condition
 *   ("Card, Hover" while Parent hover is simulated);
 * - native: no bridge reaches it, but neither the element nor anything
 *   between it and that ancestor has a built-in presentation for the
 *   property, so plain CSS inheritance carries it;
 * - built-in: nothing authored reaches it; the element's (or an
 *   intermediate's) built-in presentation renders;
 * - unknown: a source whose state depends on run-time content (invalid,
 *   placeholder shown…) may decide it — never guessed;
 * plus `ownConditional` (the element's own states that would replace it
 * while they apply) and `conditional` (ancestor states that would, i.e.
 * inherited-conditional sources).
 */
export type TypographySourceKind =
  "local" | "bridge" | "native" | "built-in" | "unknown";

export interface InheritedTypography {
  field: TypographyBridgeField;
  kind: TypographySourceKind;
  /** The element (local) or ancestor (bridge / native) whose value renders, with its winning condition. */
  source?: { id: string; name: string; condition: string };
  /** The container whose bridge carries an ancestor's value, when it isn't the source itself. */
  via?: { id: string; name: string };
  /** Ancestor states that replace the value while they match ("Hover on Card"). */
  conditional: string[];
  /** The element's own states that replace the value while they apply ("Active"). */
  ownConditional: string[];
}

const BRIDGE_PROPERTY: Readonly<Record<TypographyBridgeField, string>> = {
  color: "color",
  fontFamily: "font-family",
  fontStyle: "font-style",
  letterSpacing: "letter-spacing",
  wordSpacing: "word-spacing",
  textTransform: "text-transform",
  textAlign: "text-align",
  lineHeight: "line-height",
};

/** Form controls whose user-agent presentation sets these (the base stylesheet makes font, letter spacing and colour inherit). */
const CONTROL_TAGS: ReadonlySet<string> = new Set([
  "button",
  "input",
  "select",
  "textarea",
  "option",
]);
const CONTROL_UA_PROPERTIES: ReadonlySet<string> = new Set([
  "word-spacing",
  "text-transform",
  "text-align",
]);

/** Whether the element renders its own built-in presentation for `property` (so plain inheritance doesn't reach it). */
export function hasBuiltInPresentation(
  node: EditorElementNode,
  property: string,
): boolean {
  if (CONTROL_TAGS.has(node.tag) && CONTROL_UA_PROPERTIES.has(property))
    return true;
  const recipe = resolveNodeStyleRecipe(node, {
    parentLayoutMode: "flow",
    parentFlowDisplay: "block",
    isPreview: false,
  });
  return recipe.defaults.some((id) => {
    const style = getDocumentDefaultStyle(id);
    return [...style.declarations, ...(style.media?.declarations ?? [])].some(
      ([name]) => name === property,
    );
  });
}

/**
 * The condition simulated on an ancestor: an edited ancestor-scoped state
 * forces its atom on the ancestor it resolves to (as the Design simulation
 * does); every other ancestor is in its Default (Design ignores the real
 * pointer), with its real document states.
 */
function ancestorCondition(
  ancestor: EditorElementNode,
  chain: readonly EditorElementNode[],
  condition: StyleCondition | null,
): StyleCondition | null {
  if (!condition?.ancestor) return null;
  const resolved = resolveAncestorScope(condition.ancestor.scope, chain);
  return resolved?.id === ancestor.id
    ? { self: [condition.ancestor.atom] }
    : null;
}

export function inheritedTypography(
  node: EditorElementNode,
  /** Root first, the element's parent last. */
  ancestors: readonly EditorElementNode[],
  condition: StyleCondition | null,
  /**
   * BC-17.7.B.1.1 (B1-QA-02): the Design simulation's targets
   * (forcedStateTargets for the current selection and condition). With
   * them, every element and ancestor is evaluated in exactly the state
   * Design shows — several states matching at once included (a selected
   * ancestor forced by its own selection, an ancestor state forced for
   * another selected element). Without them, the edited condition alone.
   */
  forced?: ReadonlyMap<string, readonly StateAtom[]>,
): InheritedTypography[] {
  const editedKey =
    condition && !isDefaultCondition(condition)
      ? canonicalConditionKey(condition)
      : "";
  const own = effectiveStateStyling(
    node,
    ancestors,
    condition,
    "element",
    forced,
  );
  // One cascade per ancestor (all fields), computed only when a field needs it.
  const cache = new Map<string, EffectiveStateStyling>();
  const effectiveOf = (index: number) => {
    const ancestor = ancestors[index];
    let result = cache.get(ancestor.id);
    if (!result) {
      const chain = ancestors.slice(0, index);
      result = effectiveStateStyling(
        ancestor,
        chain,
        forced ? null : ancestorCondition(ancestor, ancestors, condition),
        "element",
        forced,
      );
      cache.set(ancestor.id, result);
    }
    return result;
  };
  const out: InheritedTypography[] = [];
  for (const field of TYPOGRAPHY_BRIDGE_FIELDS) {
    const unit = `typography.${field}`;
    const mine = own.units.get(unit);
    const ownConditional = (mine?.conditional ?? []).map(
      (source) => source.label,
    );
    if (mine?.undecided) {
      out.push({ field, kind: "unknown", conditional: [], ownConditional });
      continue;
    }
    if (mine?.winner) {
      if (mine.winner.key !== editedKey || ownConditional.length > 0)
        out.push({
          field,
          kind: "local",
          source: {
            id: node.id,
            name: "this element",
            condition: mine.winner.label,
          },
          conditional: [],
          ownConditional,
        });
      continue;
    }
    // Inherited: the nearest ancestor whose effective typography sets the field.
    const conditional: string[] = [];
    let sourceIndex = -1;
    let unknown = false;
    for (let index = ancestors.length - 1; index >= 0; index -= 1) {
      const entry = effectiveOf(index).units.get(unit);
      if (!entry) continue;
      const name = getElementDisplayName(ancestors[index]);
      for (const source of entry.conditional)
        conditional.push(`${source.label} on ${name}`);
      if (entry.undecided) {
        unknown = true;
        break;
      }
      if (entry.winner) {
        sourceIndex = index;
        break;
      }
    }
    if (unknown) {
      out.push({ field, kind: "unknown", conditional, ownConditional });
      continue;
    }
    if (sourceIndex < 0) {
      if (conditional.length > 0 || ownConditional.length > 0)
        out.push({ field, kind: "built-in", conditional, ownConditional });
      continue;
    }
    const sourceNode = ancestors[sourceIndex];
    const winner = effectiveOf(sourceIndex).units.get(unit)?.winner;
    const source = {
      id: sourceNode.id,
      name: getElementDisplayName(sourceNode),
      condition: winner?.label ?? "Default",
    };
    // A bridge reaches the element when a container at or above the source sets the field effectively.
    let bridgeIndex = -1;
    for (let index = sourceIndex; index >= 0; index -= 1)
      if (
        isTypographyBridgeContainer(ancestors[index]) &&
        effectiveOf(index).units.get(unit)?.winner
      ) {
        bridgeIndex = index;
        break;
      }
    if (bridgeIndex >= 0) {
      const via = ancestors[bridgeIndex];
      out.push({
        field,
        kind: "bridge",
        source,
        ...(bridgeIndex !== sourceIndex
          ? { via: { id: via.id, name: getElementDisplayName(via) } }
          : {}),
        conditional,
        ownConditional,
      });
      continue;
    }
    const property = BRIDGE_PROPERTY[field];
    const blocked = [node, ...ancestors.slice(sourceIndex + 1)].some(
      (element) => hasBuiltInPresentation(element, property),
    );
    if (!blocked)
      out.push({ field, kind: "native", source, conditional, ownConditional });
    else if (conditional.length > 0 || ownConditional.length > 0)
      out.push({ field, kind: "built-in", conditional, ownConditional });
  }
  return out;
}

/** Two attributions describe the same source (for a multi-selection's shared note). */
export function sameAttribution(
  a: InheritedTypography | undefined,
  b: InheritedTypography | undefined,
): boolean {
  if (a === undefined || b === undefined) return a === b;
  return (
    a.kind === b.kind &&
    a.source?.id === b.source?.id &&
    a.source?.condition === b.source?.condition &&
    a.via?.id === b.via?.id &&
    a.conditional.join("|") === b.conditional.join("|") &&
    a.ownConditional.join("|") === b.ownConditional.join("|")
  );
}
