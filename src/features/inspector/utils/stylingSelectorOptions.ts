import {
  getStylingCapabilities,
  isStylingFeatureAuthorable,
} from "@/features/editor/rules/stylingRegistry";
import type { EditorElementNode } from "@/features/editor/types/document";
import type { StyleTargetId } from "@/features/editor/types/styleRules";

/**
 * BC-17.4 — the styling target and state selector options (O3, O11;
 * BC-17.1.3 Report 1 §7.3a–b), from the capability registry. For a
 * multi-selection, a target is offered only when every element has it
 * (equal id), and a state only when every element's target takes it.
 *
 * Each option says whether it is authorable in this build. At BC-17.4 the
 * only authorable combination is Element / Default: part, pseudo-element,
 * structural and role-group targets and every state atom are registered
 * (so later checkpoints only flip availability) but never offered as
 * working choices — the selector renders authorable options only.
 */

export interface StylingOption {
  id: string;
  label: string;
  authorable: boolean;
}

const TARGET_LABELS: Partial<Record<StyleTargetId, string>> = {
  element: "Element",
};

/** Only the element target is authorable until state/part/pseudo styling lands (styleRules, pseudoContent). */
function targetAuthorable(target: StyleTargetId): boolean {
  if (target === "element") return true;
  return isStylingFeatureAuthorable("styleRules");
}

export function stylingTargetOptions(
  nodes: readonly EditorElementNode[],
): StylingOption[] {
  const sets = nodes.map((node) => getStylingCapabilities(node)?.targets);
  if (sets.length === 0 || sets.some((targets) => targets === undefined))
    return [];
  const [first, ...rest] = sets;
  const shared = [...(first?.keys() ?? [])].filter((target) =>
    rest.every((targets) => targets?.has(target)),
  );
  return shared.map((target) => ({
    id: target,
    label: TARGET_LABELS[target] ?? target,
    authorable: targetAuthorable(target),
  }));
}

export function stylingStateOptions(
  nodes: readonly EditorElementNode[],
  target: StyleTargetId,
): StylingOption[] {
  const atomSets = nodes.map(
    (node) => getStylingCapabilities(node)?.targets.get(target)?.atoms ?? [],
  );
  const [first = [], ...rest] = atomSets;
  const atoms = first.filter((atom) => rest.every((set) => set.includes(atom)));
  return [
    { id: "default", label: "Default", authorable: true },
    ...atoms.map((atom) => ({
      id: atom,
      label: atom,
      authorable: isStylingFeatureAuthorable("styleRules"),
    })),
  ];
}
