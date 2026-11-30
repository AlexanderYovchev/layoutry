import { afterEach, describe, expect, it } from "vitest";
import { createElementNode } from "@/features/editor/factories/elementFactories";
import { useEditorStore } from "@/features/editor/stores/useEditorStore";
import type { EditorElementNode } from "@/features/editor/types/document";
import { findNodeById } from "@/features/editor/utils/findNodeById";

/*
 * BC-17.5.2 (D2) — component identity through the document lifecycle in
 * the real store: insertion, duplicate, whole-component copy/paste (into
 * this and another document), descendant-only copy, the CSS clipboard
 * (never copies identity), styling and naming edits, Undo/Redo.
 */

const initialState = useEditorStore.getState();
const store = () => useEditorStore.getState();
afterEach(() => useEditorStore.setState(initialState, true));

const markers = (root: EditorElementNode = store().document): string[] => {
  const found: string[] = [];
  const walk = (node: EditorElementNode) => {
    if (node.component) found.push(node.component);
    node.children?.forEach(walk);
  };
  walk(root);
  return found;
};
const select = (ids: string[]) => useEditorStore.setState({ selection: { ids, primaryId: ids[ids.length - 1] } });

function load(...children: EditorElementNode[]) {
  store().replaceDocument({ id: "page-root", tag: "page", children: [{ id: "wrap", tag: "section", children }] });
}

describe("component identity lifecycle (D2)", () => {
  it("insertion: a Card from the Resource Panel factory arrives marked; Undo/Redo restore it", () => {
    load();
    const card = createElementNode("basicCard");
    store().insertElement("wrap", card);
    expect(findNodeById(store().document, card.id)?.component).toBe("card");
    store().undo();
    expect(markers()).toEqual([]);
    store().redo();
    expect(markers()).toEqual(["card"]);
  });

  it("duplicate keeps the type on the copy's root only (fresh ids); nested cards keep two independent roots", () => {
    const inner = createElementNode("featureCard");
    const outer = { ...createElementNode("basicCard"), children: [...(createElementNode("basicCard").children ?? []), inner] };
    load(outer);
    select([outer.id]);
    store().duplicateSelection();
    expect(markers()).toEqual(["card", "card", "card", "card"]);
    const wrap = findNodeById(store().document, "wrap");
    const [original, copy] = wrap?.children ?? [];
    expect(copy.id).not.toBe(original.id);
    expect(copy.component).toBe("card");
    expect(copy.children?.at(-1)?.component).toBe("card");
    expect(copy.children?.at(-1)?.id).not.toBe(inner.id);
  });

  it("whole-component copy/paste keeps identity, also into another document; a descendant-only copy is never a component root", () => {
    const card = createElementNode("profileCard");
    load(card);
    select([card.id]);
    store().copySelection();
    store().replaceDocument({ id: "page-root", tag: "page", children: [{ id: "other", tag: "section", children: [] }] });
    select(["other"]);
    store().pasteClipboard();
    expect(markers()).toEqual(["card"]);

    load(card);
    const child = card.children?.[0];
    if (!child) throw new Error("fixture");
    select([child.id]);
    store().copySelection();
    select(["wrap"]);
    store().pasteClipboard();
    expect(markers()).toEqual(["card"]);
  });

  it("the CSS clipboard never copies identity: Card styling pasted onto a Container keeps it an ordinary container", () => {
    const card = createElementNode("basicCard");
    const container: EditorElementNode = { id: "plain", tag: "div" };
    load(card, container);
    select([card.id]);
    store().copyStyle();
    select(["plain"]);
    store().pasteStyle();
    const pasted = findNodeById(store().document, "plain");
    expect(pasted?.background).toEqual(card.background);
    expect(pasted?.component).toBeUndefined();
    expect(markers()).toEqual(["card"]);
  });

  it("styling, id and class edits keep identity (Layoutry has no element rename action)", () => {
    const card = createElementNode("basicCard");
    load(card);
    store().setElementBackground(card.id, { color: "#000000" });
    store().setElementHtmlId(card.id, "hero");
    store().setElementClassName(card.id, "promo");
    expect(findNodeById(store().document, card.id)?.component).toBe("card");
  });
});
