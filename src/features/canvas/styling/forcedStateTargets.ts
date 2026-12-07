import { conditionAuthorability } from "@/features/editor/commands/stateStylingCommands";
import { resolveAncestorScope } from "@/features/editor/rules/inactiveStyling";
import type { EditorElementNode } from "@/features/editor/types/document";
import type {
  StateAtom,
  StyleCondition,
} from "@/features/editor/types/styleRules";

/**
 * BC-17.7.B.1.1 (B1-QA-06): one walk of the document → each node and its
 * parent, so a selection's nodes and ancestor chains cost O(document +
 * selection × depth) instead of a full tree search per selected element.
 */
export interface NodeIndex {
  node: (id: string) => EditorElementNode | undefined;
  /** The node's ancestors, root first, its parent last (empty for the root or an unknown id). */
  ancestors: (id: string) => EditorElementNode[];
}

export function createNodeIndex(document: EditorElementNode): NodeIndex {
  const nodes = new Map<string, EditorElementNode>();
  const parents = new Map<string, EditorElementNode>();
  const stack: EditorElementNode[] = [document];
  while (stack.length > 0) {
    const current = stack.pop();
    if (!current) break;
    nodes.set(current.id, current);
    for (const child of current.children ?? []) {
      parents.set(child.id, current);
      stack.push(child);
    }
  }
  return {
    node: (id) => nodes.get(id),
    ancestors: (id) => {
      const chain: EditorElementNode[] = [];
      for (
        let parent = parents.get(id);
        parent;
        parent = parents.get(parent.id)
      )
        chain.push(parent);
      return chain.reverse();
    },
  };
}

/**
 * BC-17.5 — the Design state simulation's targets: element id → the atoms
 * forced on it for the current selection and edited condition (each
 * selected element its own atoms; an ancestor state, each element's own
 * resolved ancestor). A pure module (BC-17.7.B.1.1, B1-QA-02): the
 * simulation hook applies it to the DOM, and the Inspector's inheritance
 * attribution reads the SAME targets, so what it explains is what Design
 * shows — including overlaps (a selected ancestor forced by its own
 * selection and by a descendant's ancestor state).
 */
export function forcedStateTargets(
  document: EditorElementNode,
  ids: readonly string[],
  condition: StyleCondition | null,
  index: NodeIndex = createNodeIndex(document),
): Map<string, StateAtom[]> {
  const targets = new Map<string, StateAtom[]>();
  if (!condition) return targets;
  const add = (id: string, atoms: readonly StateAtom[]) =>
    targets.set(id, [...new Set([...(targets.get(id) ?? []), ...atoms])]);
  for (const id of ids) {
    const node = index.node(id);
    if (!node) continue;
    const ancestors = index.ancestors(id);
    if (!conditionAuthorability(node, ancestors, condition).ok) continue;
    if (condition.self && condition.self.length > 0) add(id, condition.self);
    if (condition.ancestor) {
      const resolved = resolveAncestorScope(
        condition.ancestor.scope,
        ancestors,
      );
      if (resolved) add(resolved.id, [condition.ancestor.atom]);
    }
  }
  return targets;
}
