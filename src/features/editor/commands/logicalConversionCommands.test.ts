import { flowGeometryOf } from "@/features/editor/utils/flowGeometry";
import { describe, expect, it } from "vitest";
import { convertSectionForNodes } from "@/features/editor/commands/logicalConversionCommands";
import type { EditorElementNode } from "@/features/editor/types/document";

/* BC-17.4 — explicit Convert to logical / physical (P-2, Report 1 §4.10.5): context-aware, all or nothing, no silent overwrite. */

const page = (
  children: EditorElementNode[],
  extra: Partial<EditorElementNode> = {},
): EditorElementNode => ({ id: "page-root", tag: "page", children, ...extra });
const nodeOf = (
  doc: EditorElementNode,
  id: string,
): EditorElementNode | undefined => {
  if (doc.id === id) return doc;
  for (const child of doc.children ?? []) {
    const hit = nodeOf(child, id);
    if (hit) return hit;
  }
  return undefined;
};

describe("spacing", () => {
  it("moves physical sides to the logical sides they render on (RTL: left → inline end), keeping unrelated fields", () => {
    const doc = page([
      {
        id: "s",
        tag: "section",
        dir: "rtl",
        children: [
          {
            id: "a",
            tag: "p",
            text: "x",
            spacing: { margin: { left: 8, top: 2 }, padding: { right: 3 } },
            typography: { color: "#ff0000" },
          },
        ],
      },
    ]);
    const result = convertSectionForNodes(doc, ["a"], "spacing", "toLogical");
    expect(result.status).toBe("converted");
    if (result.status !== "converted") return;
    const node = nodeOf(result.document, "a");
    expect(node?.spacing).toEqual({
      marginLogical: { inlineEnd: 8, blockStart: 2 },
      paddingLogical: { inlineStart: 3 },
    });
    expect(node?.typography).toEqual({ color: "#ff0000" });
  });

  it("round-trips back to the same physical values", () => {
    const doc = page([
      {
        id: "a",
        tag: "p",
        text: "x",
        spacing: { margin: { left: 8, bottom: 1 } },
      },
    ]);
    const there = convertSectionForNodes(doc, ["a"], "spacing", "toLogical");
    if (there.status !== "converted") throw new Error("expected a conversion");
    const back = convertSectionForNodes(
      there.document,
      ["a"],
      "spacing",
      "toPhysical",
    );
    if (back.status !== "converted") throw new Error("expected a conversion");
    expect(nodeOf(back.document, "a")?.spacing).toEqual({
      margin: { left: 8, bottom: 1 },
    });
  });

  it("refuses to overwrite a different value on the destination side, and changes nothing", () => {
    const doc = page([
      {
        id: "a",
        tag: "p",
        text: "x",
        spacing: { margin: { left: 8 }, marginLogical: { inlineStart: 5 } },
      },
    ]);
    const result = convertSectionForNodes(doc, ["a"], "spacing", "toLogical");
    expect(result.status).toBe("blocked");
  });

  it("refuses under dir=auto (the mapping depends on the text)", () => {
    const doc = page([
      {
        id: "a",
        tag: "p",
        text: "x",
        dir: "auto",
        spacing: { margin: { top: 1 } },
      },
    ]);
    expect(
      convertSectionForNodes(doc, ["a"], "spacing", "toLogical").status,
    ).toBe("blocked");
  });

  it("Free layout stays physical: a Free child's margins and a Free container's padding are not converted", () => {
    const doc = page([
      {
        id: "free",
        tag: "div",
        layoutMode: "free",
        spacing: { padding: { left: 4 } },
        children: [
          {
            id: "child",
            tag: "p",
            text: "x",
            freeLayout: { x: 0, y: 0, width: 10, height: 10 },
            spacing: { margin: { left: 2 } },
          },
        ],
      },
    ]);
    expect(
      convertSectionForNodes(doc, ["child"], "spacing", "toLogical").status,
    ).toBe("blocked");
    expect(
      convertSectionForNodes(doc, ["free"], "spacing", "toLogical").status,
    ).toBe("blocked");
  });

  it("is all or nothing across a multi-selection", () => {
    const doc = page([
      { id: "a", tag: "p", text: "x", spacing: { margin: { left: 1 } } },
      {
        id: "b",
        tag: "p",
        text: "x",
        dir: "auto",
        spacing: { margin: { left: 1 } },
      },
    ]);
    expect(
      convertSectionForNodes(doc, ["a", "b"], "spacing", "toLogical").status,
    ).toBe("blocked");
  });
});

describe("size", () => {
  it("converts min/max to logical by writing mode; width and height stay physical", () => {
    const doc = page([
      {
        id: "a",
        tag: "div",
        size: {
          width: { value: 100, unit: "px" },
          height: { value: 50, unit: "px" },
        },
        sizeConstraints: { minWidth: 20, maxHeight: 80 },
      },
    ]);
    const result = convertSectionForNodes(doc, ["a"], "size", "toLogical");
    if (result.status !== "converted") throw new Error("expected a conversion");
    const node = nodeOf(result.document, "a");
    expect(node?.logicalSize).toEqual({
      minInlineSize: { value: 20, unit: "px" },
      maxBlockSize: { value: 80, unit: "px" },
    });
    expect(node?.sizeConstraints).toBeUndefined();
    expect(flowGeometryOf(node)?.preferredWidth).toBe(100);
  });

  it("never invents a unit conversion: a non-px logical size refuses toPhysical", () => {
    const doc = page([
      {
        id: "a",
        tag: "div",
        logicalSize: { minInlineSize: { value: 10, unit: "rem" } },
      },
    ]);
    expect(
      convertSectionForNodes(doc, ["a"], "size", "toPhysical").status,
    ).toBe("blocked");
  });
});

describe("borders and corners", () => {
  it("moves whole sides and corners (RTL corners swap left/right)", () => {
    const side = {
      width: { value: 2, unit: "px" as const },
      style: "solid" as const,
      color: "#000000",
    };
    const doc = page([
      {
        id: "a",
        tag: "div",
        dir: "rtl",
        border: { left: side },
        borderRadius: { topRight: { value: 6, unit: "px" } },
      },
    ]);
    const result = convertSectionForNodes(doc, ["a"], "borders", "toLogical");
    if (result.status !== "converted") throw new Error("expected a conversion");
    const node = nodeOf(result.document, "a");
    expect(node?.border).toEqual({ borderLogical: { inlineEnd: side } });
    expect(node?.borderRadius).toEqual({
      radiusLogical: { startStart: { value: 6, unit: "px" } },
    });
  });

  it("reports nothing to convert without touching the document", () => {
    const doc = page([{ id: "a", tag: "div" }]);
    expect(
      convertSectionForNodes(doc, ["a"], "borders", "toPhysical").status,
    ).toBe("nothing");
  });
});
