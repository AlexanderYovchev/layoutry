import { describe, expect, it } from "vitest";
import type { EditorElementNode } from "@/features/editor/types/document";
import {
  effectivePhysicalEdges,
  flowContextOf,
  overriddenPhysicalSides,
  physicalCornerOf,
  physicalSideOf,
  resolveFlowContext,
  type FlowContext,
} from "@/features/editor/utils/flowContext";

/* BC-17.4 — the effective writing mode/direction and the logical ↔ physical mapping (Report 1 §4.10.3–4). */

const ctx = (
  writingMode: FlowContext["writingMode"],
  direction: FlowContext["direction"],
): FlowContext => ({ writingMode, direction });

describe("physicalSideOf", () => {
  it("maps the four logical sides in every supported flow context", () => {
    const table: [FlowContext, Record<string, string>][] = [
      [
        ctx("horizontal-tb", "ltr"),
        {
          blockStart: "top",
          blockEnd: "bottom",
          inlineStart: "left",
          inlineEnd: "right",
        },
      ],
      [
        ctx("horizontal-tb", "rtl"),
        {
          blockStart: "top",
          blockEnd: "bottom",
          inlineStart: "right",
          inlineEnd: "left",
        },
      ],
      [
        ctx("vertical-rl", "ltr"),
        {
          blockStart: "right",
          blockEnd: "left",
          inlineStart: "top",
          inlineEnd: "bottom",
        },
      ],
      [
        ctx("vertical-lr", "rtl"),
        {
          blockStart: "left",
          blockEnd: "right",
          inlineStart: "bottom",
          inlineEnd: "top",
        },
      ],
    ];
    for (const [context, expected] of table)
      for (const [side, physical] of Object.entries(expected))
        expect(
          physicalSideOf(side as "blockStart", context),
          `${context.writingMode} ${context.direction} ${side}`,
        ).toBe(physical);
  });

  it("dir=auto makes inline sides unknowable, block sides stay determinate", () => {
    const auto = ctx("horizontal-tb", "content-dependent");
    expect(physicalSideOf("inlineStart", auto)).toBeUndefined();
    expect(physicalSideOf("blockStart", auto)).toBe("top");
  });

  it("maps logical corners (start-start is top-right in RTL)", () => {
    expect(physicalCornerOf("startStart", ctx("horizontal-tb", "ltr"))).toBe(
      "topLeft",
    );
    expect(physicalCornerOf("startStart", ctx("horizontal-tb", "rtl"))).toBe(
      "topRight",
    );
    expect(physicalCornerOf("endEnd", ctx("horizontal-tb", "rtl"))).toBe(
      "bottomLeft",
    );
    expect(physicalCornerOf("startEnd", ctx("vertical-rl", "ltr"))).toBe(
      "bottomRight",
    );
  });
});

describe("flowContextOf / resolveFlowContext", () => {
  const doc: EditorElementNode = {
    id: "page-root",
    tag: "page",
    children: [
      {
        id: "rtl-section",
        tag: "section",
        dir: "rtl",
        children: [
          { id: "inner", tag: "p", text: "x" },
          {
            id: "css-ltr",
            tag: "p",
            text: "x",
            dir: "rtl",
            typography: { direction: "ltr" },
          },
          { id: "auto", tag: "p", text: "x", dir: "auto" },
        ],
      },
      { id: "plain", tag: "p", text: "x" },
    ],
  };
  const of = (id: string) => {
    const node = (function find(
      node: EditorElementNode,
    ): EditorElementNode | undefined {
      if (node.id === id) return node;
      for (const child of node.children ?? []) {
        const hit = find(child);
        if (hit) return hit;
      }
      return undefined;
    })(doc);
    if (!node) throw new Error(id);
    return resolveFlowContext(doc, node);
  };

  it("inherits the nearest ancestor's dir; the default is ltr", () => {
    expect(of("inner")).toMatchObject({
      direction: "rtl",
      directionSourceId: "rtl-section",
      directionSource: "dir",
    });
    expect(of("plain")).toEqual({
      writingMode: "horizontal-tb",
      direction: "ltr",
    });
  });

  it("an element's CSS direction overrides its own dir", () => {
    expect(of("css-ltr")).toMatchObject({
      direction: "ltr",
      directionSource: "css",
    });
  });

  it("dir=auto is content-dependent, never a fixed ltr", () => {
    expect(of("auto").direction).toBe("content-dependent");
  });

  it("the writing mode is the nearest authored one", () => {
    const context = flowContextOf({ id: "a", tag: "p" }, [
      { id: "b", tag: "div", typography: { writingMode: "vertical-rl" } },
    ]);
    expect(context.writingMode).toBe("vertical-rl");
  });
});

describe("effective edges (Mixed comparison and collision hints)", () => {
  it("inside one rule, a logical value wins over the physical side it maps to", () => {
    expect(
      effectivePhysicalEdges(
        { left: 4, right: 4 },
        { inlineStart: 10 },
        ctx("horizontal-tb", "rtl"),
      ),
    ).toEqual({ left: 4, right: 10 });
    expect(
      overriddenPhysicalSides(
        { right: 4 },
        { inlineStart: 10 },
        ctx("horizontal-tb", "rtl"),
      ),
    ).toEqual([{ side: "right", by: "inlineStart" }]);
  });

  it("a logical inline value under dir=auto has no knowable effective side", () => {
    expect(
      effectivePhysicalEdges(
        {},
        { inlineStart: 1 },
        ctx("horizontal-tb", "content-dependent"),
      ),
    ).toBe("content-dependent");
  });
});
