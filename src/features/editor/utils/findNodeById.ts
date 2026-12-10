import type { EditorElementNode } from "@/features/editor/types/document";

/**
 * Depth-first lookup of a node by id. A plain recursive walk is
 * sufficient for the current in-memory document; swap for an indexed
 * Map<string, EditorElementNode> if documents grow large enough for
 * repeated linear lookups to matter.
 */
export function findNodeById(
  root: EditorElementNode,
  nodeId: string,
): EditorElementNode | undefined {
  if (root.id === nodeId) return root;
  for (const child of root.children ?? []) {
    const found = findNodeById(child, nodeId);
    if (found) return found;
  }
  return undefined;
}

/** Id of nodeId's immediate parent, or null if nodeId is the root (or isn't found). */
export function findParentId(
  root: EditorElementNode,
  nodeId: string,
): string | null {
  for (const child of root.children ?? []) {
    if (child.id === nodeId) return root.id;
    const found = findParentId(child, nodeId);
    if (found) return found;
  }
  return null;
}

/**
 * Every ancestor of nodeId, closest parent first and the document root
 * last — empty if nodeId is the root itself or isn't found. Built from
 * repeated findParentId/findNodeById lookups rather than a single
 * root-to-target path walk: O(depth^2) in the worst case, but this app's
 * in-memory documents are small enough that the simpler composition (no
 * new traversal algorithm, just reusing the two lookups already above)
 * is the right tradeoff — see findNodeById's own doc comment for the
 * identical reasoning on when to graduate to an indexed structure.
 */
export function findAncestorChain(
  root: EditorElementNode,
  nodeId: string,
): EditorElementNode[] {
  const chain: EditorElementNode[] = [];
  let currentId = findParentId(root, nodeId);
  while (currentId !== null) {
    const node = findNodeById(root, currentId);
    if (!node) break;
    chain.push(node);
    currentId = findParentId(root, currentId);
  }
  return chain;
}

/** A node found by findNodesWithParents, with its immediate parent (undefined for the root). */
export interface NodeWithParent {
  node: EditorElementNode;
  parent: EditorElementNode | undefined;
}

/**
 * BC-17.7.E — every node whose id is in `ids`, with its parent, from ONE
 * depth-first walk (stopping once all are found). Replaces a findNodeById +
 * findParentId pair per id, which is O(n²) for a large multi-selection and
 * ran in store selectors on every update. Ids not in the document are absent.
 */
export function findNodesWithParents(
  root: EditorElementNode,
  ids: ReadonlySet<string>,
): Map<string, NodeWithParent> {
  const found = new Map<string, NodeWithParent>();
  const stack: NodeWithParent[] = [{ node: root, parent: undefined }];
  while (stack.length > 0 && found.size < ids.size) {
    const entry = stack.pop();
    if (!entry) break;
    if (ids.has(entry.node.id)) found.set(entry.node.id, entry);
    const children = entry.node.children ?? [];
    for (let index = children.length - 1; index >= 0; index -= 1)
      stack.push({ node: children[index], parent: entry.node });
  }
  return found;
}
