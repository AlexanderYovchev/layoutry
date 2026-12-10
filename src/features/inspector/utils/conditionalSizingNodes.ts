// A pure canvas module (the Inspector import boundary): the simulation's own targets.
import { createNodeIndex, forcedStateTargets } from "@/features/canvas/styling/forcedStateTargets";
import type { EditorElementNode } from "@/features/editor/types/document";
import type { StateAtom, StyleCondition } from "@/features/editor/types/styleRules";
import type { EffectiveNodeOf } from "@/features/inspector/utils/sizingContext";
import { effectiveStateNode, effectiveStateStyling } from "@/features/inspector/utils/stateEffectiveStyling";

/*
 * BC-17.7.E.1 (E-QA-04) — the authored sizes the measured surface shows: in
 * Design, the states the simulation forces for the selection and condition
 * (forcedStateTargets), and markup states (Disabled, Checked…) always. The
 * sizing annotations (inline definiteness, the D.1.2 authored-minimum flag)
 * read these, so a measurement taken in a state is explained by that state's
 * values, not Default's.
 */

/** Whether a node has a state rule that can change its own authored sizes (the annotations' inputs). */
function hasConditionalSizes(node: EditorElementNode): boolean {
  return (node.styleRules ?? []).some(
    (rule) =>
      rule.target === "element" &&
      (rule.groups.size !== undefined || rule.groups.sizeConstraints !== undefined || rule.groups.logicalSize !== undefined),
  );
}

/** The effective node of each measured element (computed once per element; identity without conditional sizes). */
export function conditionalSizesOf(
  documentModel: EditorElementNode,
  selectionIds: readonly string[],
  condition: StyleCondition | null,
): EffectiveNodeOf {
  let forced: Map<string, StateAtom[]> | undefined;
  let index: ReturnType<typeof createNodeIndex> | undefined;
  const cache = new Map<string, EditorElementNode>();
  return (node) => {
    if (!hasConditionalSizes(node)) return node;
    const known = cache.get(node.id);
    if (known) return known;
    index ??= createNodeIndex(documentModel);
    forced ??= forcedStateTargets(documentModel, selectionIds, condition, index);
    const effective = effectiveStateNode(node, effectiveStateStyling(node, index.ancestors(node.id), condition, "element", forced));
    cache.set(node.id, effective);
    return effective;
  };
}
