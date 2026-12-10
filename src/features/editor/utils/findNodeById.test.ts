import { describe, expect, it } from "vitest";
import type { EditorElementNode } from "@/features/editor/types/document";
import { findAncestorChain, findNodeById, findNodesWithParents, findParentId } from "./findNodeById";

const tree: EditorElementNode = {
  id: "root",
  tag: "page",
  children: [
    {
      id: "container-1",
      tag: "div",
      children: [{ id: "heading-1", tag: "h1", text: "Title" }],
    },
  ],
};

describe("findNodeById", () => {
  it("resolves a nested node", () => {
    expect(findNodeById(tree, "heading-1")).toEqual({
      id: "heading-1",
      tag: "h1",
      text: "Title",
    });
  });

  it("resolves the root", () => {
    expect(findNodeById(tree, "root")).toBe(tree);
  });

  it("returns undefined for an unknown id", () => {
    expect(findNodeById(tree, "missing")).toBeUndefined();
  });
});

describe("findParentId", () => {
  it("resolves the immediate parent of a nested node", () => {
    expect(findParentId(tree, "heading-1")).toBe("container-1");
  });

  it("returns null for the root", () => {
    expect(findParentId(tree, "root")).toBeNull();
  });

  it("returns null for an unknown id", () => {
    expect(findParentId(tree, "missing")).toBeNull();
  });
});

describe("findAncestorChain", () => {
  it("returns every ancestor, closest parent first, root last", () => {
    expect(findAncestorChain(tree, "heading-1")).toEqual([
      { id: "container-1", tag: "div", children: [{ id: "heading-1", tag: "h1", text: "Title" }] },
      tree,
    ]);
  });

  it("returns a single-element chain for a direct child of the root", () => {
    expect(findAncestorChain(tree, "container-1")).toEqual([tree]);
  });

  it("returns an empty array for the root itself", () => {
    expect(findAncestorChain(tree, "root")).toEqual([]);
  });

  it("returns an empty array for an unknown id", () => {
    expect(findAncestorChain(tree, "missing")).toEqual([]);
  });
});

describe("findNodesWithParents (BC-17.7.E)", () => {
  const nested: EditorElementNode = {
    id: "root",
    tag: "page",
    children: [
      { id: "a", tag: "div", children: [{ id: "a1", tag: "p" }, { id: "a2", tag: "p" }] },
      { id: "b", tag: "div" },
    ],
  };
  it("returns each requested node with its parent from one walk; missing ids are absent", () => {
    const found = findNodesWithParents(nested, new Set(["a2", "b", "root", "missing"]));
    expect([...found.keys()].sort()).toEqual(["a2", "b", "root"]);
    expect(found.get("a2")?.parent?.id).toBe("a");
    expect(found.get("b")?.parent?.id).toBe("root");
    expect(found.get("root")?.parent).toBeUndefined();
    expect(found.get("a2")?.node).toBe(nested.children?.[0]?.children?.[1]);
  });
});
