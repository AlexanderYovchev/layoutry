// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  compileDocumentSheet,
  DocumentStyleCompiler,
} from "@/features/canvas/styling/documentStyleCompiler";
import type { EditorElementNode } from "@/features/editor/types/document";
import { withFlowGeometry } from "@/features/editor/utils/flowGeometry";

/*
 * BC-17.7.A.1 (A-QA-07) — incremental compilation of the format 4.3 Flow
 * size (node.size + flowOffset through the flowGeometryOf adapter) on a
 * 1,000-element Flow document: a size edit recompiles exactly the edited
 * node (siblings, ancestors and unrelated subtrees are skipped), a live
 * Flow resize gesture never touches the sheet while the pointer moves
 * (BC-17.3 contract), commit / cancel / Undo-snapshot replacement change
 * exactly one node, and the incremental sheet always equals a full rebuild.
 */

const SECTIONS = 10;
const PER_SECTION = 99;
function flowDocument(): EditorElementNode {
  return {
    id: "page-root",
    tag: "page",
    children: Array.from({ length: SECTIONS }, (_, s) => ({
      id: `s${s}`,
      tag: "section",
      children: Array.from({ length: PER_SECTION }, (_, i) => ({
        id: `n${s}-${i}`,
        tag: "div",
        children: [],
        size: {
          width: { value: 100 + i, unit: "px" as const },
          height: { value: 40, unit: "px" as const },
        },
        ...(i % 3 === 0 ? { flowOffset: { x: i % 7, y: -(i % 5) - 1 } } : {}),
        background: { color: i % 2 ? "#e0f2fe" : "#fef3c7" },
      })),
    })),
  };
}
function replace(
  root: EditorElementNode,
  id: string,
  update: (node: EditorElementNode) => EditorElementNode,
): EditorElementNode {
  if (root.id === id) return update(root);
  if (!root.children) return root;
  let changed = false;
  const children = root.children.map((child) => {
    const next = replace(child, id, update);
    if (next !== child) changed = true;
    return next;
  });
  return changed ? { ...root, children } : root;
}
const target = "n4-50";
const find = (root: EditorElementNode, id: string): EditorElementNode => {
  const pending = [root];
  while (pending.length) {
    const node = pending.pop()!;
    if (node.id === id) return node;
    pending.push(...(node.children ?? []));
  }
  throw new Error(id);
};
const resized =
  (width: number, height: number, offsetX = 0, offsetY = 0) =>
  (node: EditorElementNode) =>
    withFlowGeometry(node, {
      preferredWidth: width,
      preferredHeight: height,
      offsetX,
      offsetY,
    });

describe("A-QA-07: Flow size edits recompile only the edited node (1,000 elements)", () => {
  it("has 1,011 nodes; one committed px size edit compiles and changes exactly 1", () => {
    const document = flowDocument();
    const compiler = new DocumentStyleCompiler("design");
    compiler.update(document);
    expect(compiler.lastStats.compiled).toBe(
      1 + SECTIONS + SECTIONS * PER_SECTION,
    );
    const edited = replace(document, target, resized(321, 45));
    compiler.update(edited);
    expect(compiler.lastStats.compiled).toBe(1);
    expect(compiler.lastStats.changed).toBe(1);
    expect(compiler.printSheet()).toBe(compileDocumentSheet(edited, "design"));
  });

  it("a relative-unit (persisted-only) size edit, an offset edit and a size removal: 1 node each", () => {
    let document = flowDocument();
    const compiler = new DocumentStyleCompiler("preview");
    compiler.update(document);
    for (const update of [
      (node: EditorElementNode) => ({
        ...node,
        size: { width: { value: 50, unit: "%" as const } },
      }),
      (node: EditorElementNode) => ({ ...node, flowOffset: { x: 9, y: 9 } }),
      (node: EditorElementNode) => withFlowGeometry(node, undefined),
    ]) {
      document = replace(document, target, update);
      compiler.update(document);
      expect(compiler.lastStats.compiled).toBeLessThanOrEqual(1);
      expect(compiler.printSheet()).toBe(
        compileDocumentSheet(document, "preview"),
      );
    }
  });

  it("a live Flow resize gesture: 60 frames, 0 compiles and 0 sheet changes; commit 1; cancel restores exactly; Undo/Redo snapshots 1 each", () => {
    const committed = flowDocument();
    const committedNode = find(committed, target);
    const view = {
      nodeIds: new Set([target]),
      committedNode: (id: string) =>
        id === target ? committedNode : undefined,
    };
    const compiler = new DocumentStyleCompiler("design");
    compiler.update(committed);
    const before = compiler.printSheet();
    let live = committed;
    for (let frame = 1; frame <= 60; frame += 1) {
      live = replace(
        committed,
        target,
        resized(150 + frame, 40 + frame / 2, -frame, 0),
      );
      const change = compiler.update(live, view);
      expect(change.changed.size).toBe(0);
      expect(compiler.lastStats.compiled).toBe(0);
    }
    expect(compiler.printSheet()).toBe(before);
    // Commit: the store keeps the final live document and ends the gesture.
    expect(compiler.update(live).changed.size).toBe(1);
    expect(compiler.lastStats.compiled).toBe(1);
    expect(compiler.printSheet()).toBe(compileDocumentSheet(live, "design"));
    // Undo (snapshot replacement) and Redo: one node each.
    expect(compiler.update(committed).changed.size).toBe(1);
    expect(compiler.printSheet()).toBe(before);
    expect(compiler.update(live).changed.size).toBe(1);
    // Cancel instead: a fresh gesture restored to the committed values changes nothing.
    const fresh = new DocumentStyleCompiler("design");
    fresh.update(committed);
    fresh.update(replace(committed, target, resized(999, 99)), view);
    const restored = replace(committed, target, () => committedNode);
    expect(fresh.update(restored, view).changed.size).toBe(0);
    expect(fresh.update(restored).changed.size).toBe(0);
    expect(fresh.printSheet()).toBe(before);
  });
});
