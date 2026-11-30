import { describe, expect, it } from "vitest";
import { resetStyling } from "@/features/editor/commands/styleResetCommands";
import type { EditorElementNode } from "@/features/editor/types/document";

/* BC-17.4 — the shared reset levels (Report 1 §4.7): exactly the CSS groups; never content, semantics, assets or structural layout. */

const px = (value: number) => ({ value, unit: "px" as const });

function fixture(): EditorElementNode {
  return {
    id: "page-root",
    tag: "page",
    styleAssets: { counters: [{ id: "c1", name: "Steps" }] },
    children: [
      {
        id: "a",
        tag: "a",
        text: "Link",
        href: "https://example.com",
        dir: "rtl",
        ariaLabel: "Home",
        interactions: [],
        typography: { color: "#ff0000" },
        border: {
          top: { width: px(1) },
          borderLogical: { inlineStart: { width: px(2) } },
        },
        borderRadius: { topLeft: px(3), radiusLogical: { endEnd: px(4) } },
        spacing: { margin: { top: 1 }, marginLogical: { inlineStart: 2 } },
        counters: { reset: [{ counter: { kind: "document", id: "c1" } }] },
        styleRules: [
          {
            id: "r1",
            target: "element",
            condition: { self: ["hover"] },
            groups: { typography: { color: "#00ff00" } },
          },
        ],
      },
      {
        id: "free",
        tag: "div",
        layoutMode: "free",
        flowLayout: {
          display: "flex",
          flex: {
            direction: "column",
            wrap: "nowrap",
            justifyContent: "start",
            alignItems: "start",
            rowGap: 4,
            columnGap: 4,
          },
        },
        children: [
          {
            id: "fc",
            tag: "div",
            freeLayout: { x: 5, y: 6, width: 40, height: 30 },
            sizeConstraints: { minWidth: 10 },
          },
        ],
      },
      {
        id: "grid",
        tag: "div",
        flowLayout: {
          display: "grid",
          grid: { columns: 3, rows: 1, rowGap: 0, columnGap: 0 },
        },
      },
    ],
  };
}

const child = (doc: EditorElementNode, index: number) => doc.children?.[index];

describe("resetStyling", () => {
  it("a category reset removes only its groups — both physical and logical forms", () => {
    const doc = resetStyling(fixture(), ["a"], {
      kind: "groups",
      groups: ["border", "borderRadius"],
    });
    const node = child(doc, 0);
    expect(node?.border).toBeUndefined();
    expect(node?.borderRadius).toBeUndefined();
    expect(node?.typography).toEqual({ color: "#ff0000" });
    expect(node?.spacing).toEqual({
      margin: { top: 1 },
      marginLogical: { inlineStart: 2 },
    });
  });

  it("Reset all styling removes every CSS group, rules included, and keeps content, semantics, dir and assets", () => {
    const doc = resetStyling(fixture(), ["a"], { kind: "all" });
    const node = child(doc, 0);
    expect(node).toMatchObject({
      id: "a",
      tag: "a",
      text: "Link",
      href: "https://example.com",
      dir: "rtl",
      ariaLabel: "Home",
    });
    expect(node?.interactions).toEqual([]);
    for (const key of [
      "typography",
      "border",
      "borderRadius",
      "counters",
      "styleRules",
    ] as const)
      expect(node?.[key], key).toBeUndefined();
    expect(node?.spacing?.margin).toBeUndefined();
    expect(node?.spacing?.marginLogical).toBeUndefined();
    expect(doc.styleAssets).toEqual({
      counters: [{ id: "c1", name: "Steps" }],
    });
  });

  it("keeps the BC-05 structural choices: layout mode, Flow display mode and a Free child's geometry", () => {
    const doc = resetStyling(fixture(), ["free", "fc", "grid"], {
      kind: "all",
    });
    expect(child(doc, 1)?.layoutMode).toBe("free");
    // A Free container's Flow settings are dormant (kept for a switch back to Flow), not active styling: untouched.
    expect(child(doc, 1)?.flowLayout?.flex?.rowGap).toBe(4);
    expect(child(doc, 1)?.children?.[0].freeLayout).toEqual({
      x: 5,
      y: 6,
      width: 40,
      height: 30,
    });
    expect(child(doc, 1)?.children?.[0].sizeConstraints).toBeUndefined();
    expect(child(doc, 2)?.flowLayout).toEqual({ display: "grid" });
  });

  it("returns the same document when nothing changes (no empty Undo step)", () => {
    const doc = fixture();
    expect(
      resetStyling(doc, ["grid"], { kind: "groups", groups: ["typography"] }),
    ).toBe(doc);
  });
});
