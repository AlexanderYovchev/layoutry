import { describe, expect, it } from "vitest";
import {
  applySectionSettings,
  logicalWriteCapability,
} from "@/features/editor/commands/sectionSettingsCommands";
import type { EditorElementNode } from "@/features/editor/types/document";

/* BC-17.4.1 — per-field logical writes for non-uniform multi-selections: one field, merged into each element's own record. */

const px = (value: number) => ({ value, unit: "px" as const });
const doc: EditorElementNode = {
  id: "page-root",
  tag: "page",
  children: [
    {
      id: "a",
      tag: "div",
      spacing: { margin: { left: 1 }, marginLogical: { blockEnd: 7 } },
      logicalSize: { maxInlineSize: px(300) },
      border: {
        top: { width: px(1) },
        borderLogical: { inlineStart: { color: "#ff0000" } },
      },
      borderRadius: { topLeft: px(2), radiusLogical: { endEnd: px(9) } },
    },
    { id: "b", tag: "div", spacing: { padding: { top: 3 } } },
  ],
};
const node = (root: EditorElementNode, id: string) =>
  root.children?.find((child) => child.id === id);

describe("per-field logical writes", () => {
  it("logicalEdge sets one side on every element and keeps each element's other values", () => {
    const next = applySectionSettings(doc, ["a", "b"], "logicalEdge", {
      box: "margin",
      side: "inlineStart",
      value: 12,
    });
    expect(node(next, "a")?.spacing).toEqual({
      margin: { left: 1 },
      marginLogical: { blockEnd: 7, inlineStart: 12 },
    });
    expect(node(next, "b")?.spacing).toEqual({
      padding: { top: 3 },
      marginLogical: { inlineStart: 12 },
    });
  });

  it("removing a field removes only that field (and an emptied twin)", () => {
    const next = applySectionSettings(doc, ["a"], "logicalEdge", {
      box: "margin",
      side: "blockEnd",
      value: undefined,
    });
    expect(node(next, "a")?.spacing).toEqual({ margin: { left: 1 } });
  });

  it("logicalSizeField, logicalBorderSideField and logicalCornerField merge the same way", () => {
    let next = applySectionSettings(doc, ["a", "b"], "logicalSizeField", {
      field: "minBlockSize",
      value: px(20),
    });
    next = applySectionSettings(next, ["a", "b"], "logicalBorderSideField", {
      side: "inlineStart",
      field: "width",
      value: px(3),
    });
    next = applySectionSettings(next, ["a", "b"], "logicalCornerField", {
      corner: "startStart",
      value: px(5),
    });
    expect(node(next, "a")?.logicalSize).toEqual({
      maxInlineSize: px(300),
      minBlockSize: px(20),
    });
    expect(node(next, "a")?.border).toEqual({
      top: { width: px(1) },
      borderLogical: { inlineStart: { color: "#ff0000", width: px(3) } },
    });
    expect(node(next, "a")?.borderRadius).toEqual({
      topLeft: px(2),
      radiusLogical: { endEnd: px(9), startStart: px(5) },
    });
    expect(node(next, "b")?.border).toEqual({
      borderLogical: { inlineStart: { width: px(3) } },
    });
  });

  it("an unchanged write returns the same document (no empty Undo step)", () => {
    expect(
      applySectionSettings(doc, ["a"], "logicalEdge", {
        box: "margin",
        side: "blockEnd",
        value: 7,
      }),
    ).toBe(doc);
  });

  it("names the context predicate a logical write needs; removals are never restricted", () => {
    expect(
      logicalWriteCapability("logicalEdge", {
        box: "padding",
        side: "inlineStart",
        value: 1,
      }),
    ).toBe("logicalPadding");
    expect(
      logicalWriteCapability("logicalEdge", {
        box: "margin",
        side: "inlineStart",
        value: undefined,
      }),
    ).toBeUndefined();
    expect(
      logicalWriteCapability("logicalSizeField", {
        field: "inlineSize",
        value: px(1),
      }),
    ).toBe("logicalSize");
    expect(
      logicalWriteCapability("logicalBorderSideField", {
        side: "blockEnd",
        field: "style",
        value: "solid",
      }),
    ).toBe("logicalBorder");
    expect(
      logicalWriteCapability("logicalCornerField", {
        corner: "endEnd",
        value: px(1),
      }),
    ).toBeUndefined();
    expect(logicalWriteCapability("margin", { top: 1 })).toBeUndefined();
  });
});
