import { describe, expect, it } from "vitest";
import {
  resizeNode,
  setElementDimensions,
  setElementSize,
} from "@/features/editor/commands/documentCommands";
import { applyInCondition } from "@/features/editor/commands/stateStylingCommands";
import type { EditorElementNode } from "@/features/editor/types/document";
import {
  flowGeometryEqual,
  flowGeometryFields,
  flowGeometryOf,
  hasAuthoredFlowSize,
  hasNonPxFlowSize,
  withFlowGeometry,
} from "@/features/editor/utils/flowGeometry";

/*
 * BC-17.7.A — independent Width/Height (size + flowOffset) behind the one px
 * adapter: today's px gesture/controls behave exactly as with format 4.2's
 * dimensions record; a relative, keyword or single-axis size is never
 * overwritten by them (OD-4 is BC-17.7.D); the format 4.3 rule groups are
 * carried through a state edit untouched.
 */

const px = (value: number) => ({ value, unit: "px" as const });
const box = (fields: Partial<EditorElementNode> = {}): EditorElementNode => ({
  id: "box",
  tag: "div",
  children: [],
  ...fields,
});
const page = (...children: EditorElementNode[]): EditorElementNode => ({
  id: "page-root",
  tag: "page",
  children,
});

describe("flow geometry adapter", () => {
  it("reads a px pair (with its offset) and nothing else", () => {
    expect(
      flowGeometryOf(
        box({
          size: { width: px(320), height: px(200) },
          flowOffset: { x: 4, y: -2 },
        }),
      ),
    ).toEqual({
      preferredWidth: 320,
      preferredHeight: 200,
      offsetX: 4,
      offsetY: -2,
    });
    expect(
      flowGeometryOf(box({ size: { width: px(320), height: px(200) } })),
    ).toEqual({
      preferredWidth: 320,
      preferredHeight: 200,
      offsetX: 0,
      offsetY: 0,
    });
    expect(
      flowGeometryOf(
        box({ size: { width: { value: 50, unit: "%" }, height: px(200) } }),
      ),
    ).toBeUndefined();
    expect(
      flowGeometryOf(
        box({ size: { width: { keyword: "fit-content" }, height: px(200) } }),
      ),
    ).toBeUndefined();
    expect(flowGeometryOf(box({ size: { width: px(320) } }))).toBeUndefined();
    expect(flowGeometryOf(box())).toBeUndefined();
  });

  it("classifies authored and non-px sizes", () => {
    expect(hasAuthoredFlowSize(box())).toBe(false);
    expect(
      hasNonPxFlowSize(box({ size: { width: px(1), height: px(1) } })),
    ).toBe(false);
    expect(hasNonPxFlowSize(box({ size: { width: px(1) } }))).toBe(true);
    expect(
      hasNonPxFlowSize(box({ size: { height: { value: 40, unit: "dvh" } } })),
    ).toBe(true);
  });

  it("writes a px pair, stores the offset only when non-zero, and removes both on undefined", () => {
    expect(
      flowGeometryFields({
        preferredWidth: 10,
        preferredHeight: 20,
        offsetX: 0,
        offsetY: 0,
      }),
    ).toEqual({ size: { width: px(10), height: px(20) } });
    expect(
      flowGeometryFields({
        preferredWidth: 10,
        preferredHeight: 20,
        offsetX: 0,
        offsetY: 3,
      }),
    ).toEqual({
      size: { width: px(10), height: px(20) },
      flowOffset: { x: 0, y: 3 },
    });
    const sized = box({
      size: { width: px(1), height: px(1) },
      flowOffset: { x: 1, y: 1 },
    });
    const cleared = withFlowGeometry(sized, undefined);
    expect("size" in cleared || "flowOffset" in cleared).toBe(false);
    expect(flowGeometryEqual(undefined, undefined)).toBe(true);
    expect(
      flowGeometryEqual(
        { preferredWidth: 1, preferredHeight: 2, offsetX: 0, offsetY: 0 },
        undefined,
      ),
    ).toBe(false);
  });
});

describe("size commands", () => {
  it("resizeNode writes the px pair exactly as before (min clamp, offsets) and refuses a non-px size", () => {
    const resized = resizeNode(page(box()), "box", {
      preferredWidth: 240,
      preferredHeight: 120,
      offsetX: -10,
      offsetY: 0,
    });
    const node = resized.children?.[0];
    expect(node?.size).toEqual({ width: px(240), height: px(120) });
    expect(node?.flowOffset).toEqual({ x: -10, y: 0 });
    expect(
      flowGeometryOf(
        resizeNode(page(box()), "box", {
          preferredWidth: 1,
          preferredHeight: 1,
          offsetX: 0,
          offsetY: 0,
        }).children?.[0],
      )?.preferredWidth,
    ).toBeGreaterThan(1);
    for (const size of [
      { width: { value: 50, unit: "%" as const }, height: px(10) },
      { width: { keyword: "auto" as const } },
      { height: px(10) },
    ]) {
      const document = page(box({ size }));
      expect(
        resizeNode(document, "box", {
          preferredWidth: 300,
          preferredHeight: 300,
          offsetX: 0,
          offsetY: 0,
        }),
      ).toBe(document);
    }
  });

  it("setElementDimensions(undefined) is the one Reset size: it removes the size and the offset", () => {
    const document = page(
      box({
        size: { width: { value: 50, unit: "%" } },
        flowOffset: { x: 2, y: 0 },
      }),
    );
    const node = setElementDimensions(document, "box", undefined).children?.[0];
    expect(node?.size).toBeUndefined();
    expect(node?.flowOffset).toBeUndefined();
    const plain = page(box());
    expect(setElementDimensions(plain, "box", undefined)).toBe(plain);
  });

  it("setElementSize writes the typed size, keeps the offset, is a no-op when equal and removes an empty size", () => {
    const document = page(box({ flowOffset: { x: 3, y: 0 } }));
    const next = setElementSize(document, "box", {
      width: { value: 50, unit: "%" },
    });
    expect(next.children?.[0].size).toEqual({
      width: { value: 50, unit: "%" },
    });
    expect(next.children?.[0].flowOffset).toEqual({ x: 3, y: 0 });
    expect(
      setElementSize(next, "box", { width: { value: 50, unit: "%" } }),
    ).toBe(next);
    expect(setElementSize(next, "box", {}).children?.[0].size).toBeUndefined();
  });
});

describe("format 4.3 rule groups survive state edits", () => {
  it("a Hover edit of a projected group keeps the rule's size/scroll/columns groups exactly", () => {
    const document = page(
      box({
        styleRules: [
          {
            id: "h",
            target: "element",
            condition: { self: ["hover"] },
            groups: {
              size: { width: { value: 60, unit: "%" } },
              scroll: { behavior: "smooth" },
              columns: { count: 3 },
              background: { color: "#000000" },
            },
          },
        ],
      }),
    );
    const setColor = (root: EditorElementNode): EditorElementNode => ({
      ...root,
      children: root.children?.map((child) =>
        child.id === "box"
          ? { ...child, background: { color: "#ff0000" } }
          : child,
      ),
    });
    const result = applyInCondition(
      document,
      ["box"],
      { self: ["hover"] },
      setColor,
    );
    if (result.status !== "applied") throw new Error(result.status);
    const rule = result.document.children?.[0].styleRules?.[0];
    expect(rule?.id).toBe("h");
    expect(rule?.groups).toEqual({
      size: { width: { value: 60, unit: "%" } },
      scroll: { behavior: "smooth" },
      columns: { count: 3 },
      background: { color: "#ff0000" },
    });
    // Default (the node's own fields) is untouched.
    expect(result.document.children?.[0].background).toBeUndefined();
  });
});
