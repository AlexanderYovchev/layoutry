import { describe, expect, it } from "vitest";
import { COMPONENT_OF_TYPE, createElementNode, INSERTABLE_ELEMENT_TYPES } from "@/features/editor/factories/elementFactories";
import { componentRootsAround, isComponentRoot, resolveAncestorScope } from "@/features/editor/rules/inactiveStyling";
import { setElementTag } from "@/features/editor/commands/documentCommands";
import { findMisplacedAccessibilityField } from "@/features/editor/rules/accessibilityAttributes";
import { COMPONENT_MARKER_LABELS, COMPONENT_MARKER_ROOT_TAGS, COMPONENT_MARKERS } from "@/features/editor/types/accessibility";
import type { EditorElementNode } from "@/features/editor/types/document";

/*
 * BC-17.5.2 (owner decision D2) — persistent component-root identity:
 * every composed Resource Panel component's root carries its family
 * marker, its descendants carry none, single elements and native
 * structures carry none; the Component scope resolves to the NEAREST
 * component root; Parent and Profile are unaffected.
 */

/** Native elements whose factory builds their own HTML structure (no composition identity). */
const NATIVE_STRUCTURES = new Set(["unorderedList", "orderedList", "select", "table", "figure", "fieldset"]);

const descendants = (node: EditorElementNode): EditorElementNode[] => (node.children ?? []).flatMap((child) => [child, ...descendants(child)]);

describe("component identity at insertion", () => {
  it.each(INSERTABLE_ELEMENT_TYPES.map((type) => [type]))("%s", (type) => {
    const node = createElementNode(type);
    const marker = COMPONENT_OF_TYPE[type];
    if (marker) {
      expect(node.component).toBe(marker);
      expect(node.tag).toBe(COMPONENT_MARKER_ROOT_TAGS[marker]);
      expect(findMisplacedAccessibilityField(node)).toBeNull();
    } else {
      expect(node.component).toBeUndefined();
      // Anything with children is either a marked composition or a known native structure.
      if ((node.children?.length ?? 0) > 0) expect(NATIVE_STRUCTURES.has(type)).toBe(true);
    }
    // Only the inserted root is marked, never a descendant.
    expect(descendants(node).filter((child) => child.component !== undefined)).toEqual([]);
  });

  it("every marker has a root tag and a user-facing label, and no raw key is shown as a label", () => {
    for (const marker of COMPONENT_MARKERS) {
      expect(COMPONENT_MARKER_ROOT_TAGS[marker]).toMatch(/^[a-z]+$/);
      expect(COMPONENT_MARKER_LABELS[marker]).toMatch(/^[A-Z]/);
    }
    expect(new Set(Object.values(COMPONENT_OF_TYPE))).toEqual(new Set(COMPONENT_MARKERS));
  });

  it("a generic Container is not a component; an ordinary Card is", () => {
    expect(isComponentRoot(createElementNode("container"))).toBe(false);
    expect(isComponentRoot(createElementNode("basicCard"))).toBe(true);
  });

  it("a marker on the wrong tag is refused by the integrity check; a tag change it can't follow drops it", () => {
    expect(findMisplacedAccessibilityField({ id: "x", tag: "section", component: "card" })?.field).toBe("component");
    const card = createElementNode("basicCard");
    const root: EditorElementNode = { id: "page-root", tag: "page", children: [card] };
    const changed = setElementTag(root, card.id, "section");
    expect(changed.children?.[0].tag).toBe("section");
    expect(changed.children?.[0].component).toBeUndefined();
    expect(changed.children?.[0].children).toEqual(card.children);
  });
});

describe("Component ancestor scope: the nearest component root", () => {
  // Outer Card > Body > Inner Card > Content > Button
  const outer: EditorElementNode = { id: "outer", tag: "div", component: "card" };
  const body: EditorElementNode = { id: "body", tag: "div" };
  const inner: EditorElementNode = { id: "inner", tag: "div", component: "card" };
  const content: EditorElementNode = { id: "content", tag: "div" };
  const page: EditorElementNode = { id: "page-root", tag: "page" };
  const chain = [page, outer, body, inner, content];

  it("Parent = Content, Component = Inner Card (never the outer one), Profile = the nearest container", () => {
    expect(resolveAncestorScope({ kind: "parent" }, chain)?.id).toBe("content");
    expect(resolveAncestorScope({ kind: "component" }, chain)?.id).toBe("inner");
    expect(resolveAncestorScope({ kind: "profile", profile: "container" }, chain)?.id).toBe("content");
    expect(componentRootsAround(chain).map((node) => node.id)).toEqual(["inner", "outer"]);
  });

  it("direct child, deep descendant, generic containers inside, components inside generic containers", () => {
    expect(resolveAncestorScope({ kind: "component" }, [page, inner])?.id).toBe("inner");
    expect(resolveAncestorScope({ kind: "component" }, [page, inner, { id: "a", tag: "div" }, { id: "b", tag: "div" }, { id: "c", tag: "div" }])?.id).toBe("inner");
    expect(resolveAncestorScope({ kind: "component" }, [page, { id: "wrap", tag: "section" }, outer, body])?.id).toBe("outer");
  });

  it("existing semantic roots still count (form, Pagination); a nearer marked Card wins over an outer form", () => {
    const form: EditorElementNode = { id: "form", tag: "form" };
    const pagination: EditorElementNode = { id: "pg", tag: "nav", component: "pagination" };
    expect(resolveAncestorScope({ kind: "component" }, [page, form, body])?.id).toBe("form");
    expect(resolveAncestorScope({ kind: "component" }, [page, pagination])?.id).toBe("pg");
    expect(resolveAncestorScope({ kind: "component" }, [page, form, inner, content])?.id).toBe("inner");
  });

  it("no component around: unresolved (never Parent or Profile instead)", () => {
    expect(resolveAncestorScope({ kind: "component" }, [page, { id: "s", tag: "section" }, body])).toBeUndefined();
  });

  it("sibling components resolve independently", () => {
    const left: EditorElementNode = { id: "left", tag: "div", component: "card" };
    const right: EditorElementNode = { id: "right", tag: "div", component: "card" };
    expect(resolveAncestorScope({ kind: "component" }, [page, left])?.id).toBe("left");
    expect(resolveAncestorScope({ kind: "component" }, [page, right])?.id).toBe("right");
  });
});
