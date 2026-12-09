import { describe, expect, it } from "vitest";
import {
  axisNote,
  axisRefusal,
  commitRefusal,
  flowResizeWrite,
  pairFromRendered,
  planFlowResize,
  pxToUnit,
  type AxisScales,
} from "@/features/canvas/utils/flowResizePlan";
import { computeResizeResult } from "@/features/canvas/utils/computeResizeResult";
import { applyFlowResizeWrite } from "@/features/editor/commands/flowResizeCommands";
import type { EditorElementNode } from "@/features/editor/types/document";
import type { ResizeSession } from "@/features/editor/types/resize";

/*
 * BC-17.7.D — Canvas resize ownership (OD-4 Option A): the winning field per
 * physical axis in every writing mode, unit preservation through the
 * measured scale (rendered = k × value + c), the px fallback with a note,
 * the legacy px pair kept, and the measured limits / lock / anchors in the
 * pure resize computation.
 */

const LTR = { logicalSizeApplies: true, inlineAxisHorizontal: true };
const VERTICAL = { logicalSizeApplies: true, inlineAxisHorizontal: false };
const div = (extra: Partial<EditorElementNode> = {}): EditorElementNode => ({ id: "n", tag: "div", ...extra });
const pxScale: AxisScales = { unit: { k: 1, c: 0 }, px: { k: 1, c: 0 } };

describe("planFlowResize — the winning field per physical axis", () => {
  it("keeps the legacy px pair for an unset element and for the px pair", () => {
    expect(planFlowResize(div(), LTR).mode).toBe("pair");
    expect(planFlowResize(div({ size: { width: { value: 10, unit: "px" }, height: { value: 20, unit: "px" } } }), LTR).mode).toBe("pair");
  });

  it("a typed or single-axis size is written per axis, to width/height", () => {
    const plan = planFlowResize(div({ size: { width: { value: 50, unit: "%" } } }), LTR);
    expect(plan.mode).toBe("axes");
    expect(plan.width).toEqual({ field: "width", authored: { value: 50, unit: "%" } });
    expect(plan.height).toEqual({ field: "height", authored: undefined });
  });

  it("an authored logical size wins its axis (horizontal: inline → width; vertical: inline → height); the physical twin is never the target", () => {
    const node = div({ size: { width: { value: 100, unit: "px" }, height: { value: 40, unit: "px" } }, logicalSize: { inlineSize: { value: 20, unit: "rem" } } });
    const horizontal = planFlowResize(node, LTR);
    expect(horizontal.mode).toBe("axes");
    expect(horizontal.width.field).toBe("inlineSize");
    expect(horizontal.height.field).toBe("height");
    const vertical = planFlowResize(node, VERTICAL);
    expect(vertical.width.field).toBe("width");
    expect(vertical.height.field).toBe("inlineSize");
  });

  it("logical sizes don't own the axis where they don't apply (Free layout is physical)", () => {
    const node = div({ logicalSize: { blockSize: { value: 5, unit: "em" } } });
    expect(planFlowResize(node, { ...LTR, logicalSizeApplies: false }).height.field).toBe("height");
  });
});

describe("unit preservation", () => {
  it("50% → 480px in an 800px containing block → 60% (k = 8, c = 0)", () => {
    expect(pxToUnit(480, { k: 8, c: 0 })).toBe(60);
  });

  it("subtracts the padding and border a content-box size adds (c), and refuses an unknown or zero scale", () => {
    expect(pxToUnit(250, { k: 1, c: 50 })).toBe(200);
    expect(pxToUnit(250, null)).toBeUndefined();
    expect(pxToUnit(250, { k: 0, c: 0 })).toBeUndefined();
  });

  it("writes only the moved axes, in the authored unit; an undefined reference is refused, never written in px (D-QA-03)", () => {
    const plan = planFlowResize(div({ size: { width: { value: 50, unit: "%" }, height: { value: 10, unit: "vh" } } }), LTR);
    const result = { preferredWidth: 480, preferredHeight: 300, offsetX: 0, offsetY: 0 };
    const scales = { width: { unit: { k: 8, c: 0 }, px: { k: 1, c: 0 } }, height: { unit: null, px: { k: 1, c: 0 } } };
    expect(flowResizeWrite(plan, "e", result, scales)).toEqual({ width: { field: "width", value: { value: 60, unit: "%" } }, offset: { x: 0, y: 0 } });
    // BC-17.7.D.1: no px fallback — the session refuses at pointer-down; the pure write keeps the authored value.
    expect(flowResizeWrite(plan, "s", result, scales)).toEqual({ height: { field: "height", value: { value: 10, unit: "vh" } }, offset: { x: 0, y: 0 } });
    expect(axisRefusal("height", plan.height, null)).toMatch(/^Can't resize: Height is 10vh, but its reference size here isn't definite or is zero.*Give the parent a definite height, or change Height to another unit in the Inspector/);
    expect(axisRefusal("height", plan.height, null, "nonlinear")).toMatch(/doesn't follow the value predictably/);
    // D1-QA-03: a flex layout that decides the size has its own guidance.
    expect(axisRefusal("height", plan.height, null, "layout-controlled")).toMatch(/^Can't resize: Height is 10vh, but the flex layout decides this element's height here/);
    expect(axisRefusal("width", plan.width, { k: 8, c: 0 })).toBeUndefined();
    expect(axisNote(plan.width)).toBeUndefined();
    expect(axisNote(plan.height)).toBeUndefined();
  });

  it("a keyword becomes an explicit px size with a note", () => {
    const plan = planFlowResize(div({ size: { width: { keyword: "fit-content" } } }), LTR);
    expect(flowResizeWrite(plan, "e", { preferredWidth: 210.456, preferredHeight: 0, offsetX: 0, offsetY: 0 }, { width: pxScale, height: pxScale }).width).toEqual({ field: "width", value: { value: 210.46, unit: "px" } });
    expect(axisNote(plan.width)).toMatch(/Fit content.*explicit px/);
    expect(axisRefusal("width", plan.width, null)).toBeUndefined();
    // An unset axis is Auto: explicit px, with a note (OD-4).
    expect(axisNote(plan.height)).toMatch(/^Height was Auto; resizing set it to an explicit px size.$/);
  });

  it("the legacy pair is unchanged under border-box (c = 0) and subtracts c under content-box", () => {
    const result = { preferredWidth: 300, preferredHeight: 120, offsetX: -4, offsetY: 0 };
    expect(pairFromRendered(result, { width: pxScale, height: pxScale })).toEqual(result);
    expect(pairFromRendered(result, { width: { unit: null, px: { k: 1, c: 24 } }, height: pxScale })).toEqual({ ...result, preferredWidth: 276 });
  });
});

describe("applyFlowResizeWrite", () => {
  it("writes the winning field only, keeps the overridden twin, the other axis and the shift rules", () => {
    const root: EditorElementNode = { id: "page-root", tag: "page", children: [div({ size: { width: { value: 100, unit: "px" }, height: { keyword: "auto" } }, logicalSize: { inlineSize: { value: 20, unit: "rem" } }, flowOffset: { x: -3, y: 0 } })] };
    const next = applyFlowResizeWrite(root, "n", { width: { field: "inlineSize", value: { value: 25, unit: "rem" } }, offset: { x: -3, y: 0 } });
    const node = next.children?.[0];
    expect(node?.logicalSize).toEqual({ inlineSize: { value: 25, unit: "rem" } });
    expect(node?.size).toEqual({ width: { value: 100, unit: "px" }, height: { keyword: "auto" } });
    expect(node?.flowOffset).toEqual({ x: -3, y: 0 });
    const zero = applyFlowResizeWrite(root, "n", { offset: { x: 0, y: 0 } });
    expect(zero.children?.[0].flowOffset).toBeUndefined();
  });
});

describe("computeResizeResult — measured limits, lock and anchors (BC-17.7.D)", () => {
  const session = (extra: Partial<ResizeSession>): ResizeSession => ({
    nodeId: "n",
    direction: "e",
    startWidth: 100,
    startHeight: 50,
    startLeft: 0,
    startTop: 0,
    startOffsetX: 0,
    startOffsetY: 0,
    startPointerX: 0,
    startPointerY: 0,
    bounds: { left: -1000, top: -1000, right: 1000, bottom: 1000 },
    ...extra,
  });
  const floor = { minWidth: 1, minHeight: 1 };

  it("never asks for a size the effective CSS min/max would clamp", () => {
    const limits = { minWidth: 40, maxWidth: 160, minHeight: 0, maxHeight: Infinity };
    expect(computeResizeResult(session({ limits }), 500, 0, floor).preferredWidth).toBe(160);
    expect(computeResizeResult(session({ limits }), -90, 0, floor).preferredWidth).toBe(40);
  });

  it("a locked corner keeps the starting ratio; a side handle never locks", () => {
    const locked = computeResizeResult(session({ direction: "se", aspectRatioLocked: true }), 100, 0, floor);
    expect(locked.preferredWidth / locked.preferredHeight).toBeCloseTo(2);
    expect(locked.preferredWidth).toBe(200);
    const side = computeResizeResult(session({ direction: "e", aspectRatioLocked: true }), 100, 0, floor);
    expect(side.preferredHeight).toBe(50);
  });

  it("D-QA-05: a locked corner stops both axes together when EITHER reaches a limit (ratio and every limit kept when possible)", () => {
    // Height reaches its max first (2:1, max height 60 → width stops at 120).
    const byHeight = computeResizeResult(session({ direction: "se", aspectRatioLocked: true, limits: { minWidth: 0, maxWidth: Infinity, minHeight: 0, maxHeight: 60 } }), 300, 0, floor);
    expect([byHeight.preferredWidth, byHeight.preferredHeight]).toEqual([120, 60]);
    // Width reaches its max first.
    const byWidth = computeResizeResult(session({ direction: "se", aspectRatioLocked: true, limits: { minWidth: 0, maxWidth: 150, minHeight: 0, maxHeight: Infinity } }), 300, 0, floor);
    expect([byWidth.preferredWidth, byWidth.preferredHeight]).toEqual([150, 75]);
    // Shrinking into a min height: the width stops where the height does.
    const byMinHeight = computeResizeResult(session({ direction: "nw", aspectRatioLocked: true, limits: { minWidth: 0, maxWidth: Infinity, minHeight: 40, maxHeight: Infinity } }), 90, 0, floor);
    expect([byMinHeight.preferredWidth, byMinHeight.preferredHeight]).toEqual([80, 40]);
    expect(byMinHeight.offsetX).toBe(20);
    expect(byMinHeight.offsetY).toBe(10);
    // No size keeps 2:1 within every limit (min width 100 needs height 50 > max height 40): the ratio can't hold;
    // the width keeps its min and CSS clamps the height (rendered 100×40 — the limits win, as everywhere else).
    const infeasible = computeResizeResult(session({ direction: "se", aspectRatioLocked: true, limits: { minWidth: 100, maxWidth: Infinity, minHeight: 0, maxHeight: 40 } }), 50, 0, floor);
    expect(infeasible.preferredWidth).toBe(100);
  });

  it("D-QA-05: centred and end-anchored boxes never get a compensating shift", () => {
    for (const anchors of [{ x: "other", y: "other" }, { x: "end", y: "end" }] as const) {
      const result = computeResizeResult(session({ direction: "nw", anchors }), -20, -10, floor);
      expect([result.preferredWidth, result.preferredHeight, result.offsetX, result.offsetY]).toEqual([120, 60, 0, 0]);
    }
    const start = computeResizeResult(session({ direction: "nw" }), -20, -10, floor);
    expect([start.offsetX, start.offsetY]).toEqual([-20, -10]);
  });

  it("writes the west shift only on a start-anchored axis (an end-anchored RTL box needs none)", () => {
    expect(computeResizeResult(session({ direction: "w" }), -20, 0, floor).offsetX).toBe(-20);
    expect(computeResizeResult(session({ direction: "w", anchors: { x: "end", y: "start" } }), -20, 0, floor).offsetX).toBe(0);
    expect(computeResizeResult(session({ direction: "w", anchors: { x: "end", y: "start" } }), -20, 0, floor).preferredWidth).toBe(120);
  });
});

describe("D1-QA-03 wording", () => {
  it("a release refusal names every refused axis and its kept unit", () => {
    expect(commitRefusal([{ field: "width", unit: "%" }, { field: "blockSize", unit: "vh" }])).toMatch(/^Resize wasn't applied: at the size you dragged to, Width \(%\) and Block size \(vh\) don't render that size here, so the Canvas can't keep them in their units\. Nothing was changed/);
    expect(commitRefusal([{ field: "height", unit: "%" }])).toMatch(/Height \(%\) doesn't render that size here, so the Canvas can't keep it in its unit\./);
  });

  it("D11-OI-1: a px refusal says other layout settings decide the size, and that resizing never changes them", () => {
    const px = commitRefusal([{ field: "width", unit: "px" }]);
    expect(px.startsWith("Resize wasn't applied: at the size you dragged to, Width (px) doesn't render that size here, because other layout settings decide it (for example the flex item's grow or shrink")).toBe(true);
    expect(px.endsWith("Nothing was changed. Check the Flex item grow and shrink, the minimum sizes or the parent's layout in the Inspector (resizing never changes them), then resize.")).toBe(true);
    expect(px).not.toContain("definite size");
    const mixed = commitRefusal([{ field: "width", unit: "%" }, { field: "height", unit: "px" }]);
    expect(mixed).toContain("Width (%) and Height (px) don't render that size here, because other layout settings decide them");
    expect(mixed).toContain("Try a smaller change, give the parent a definite size, or change the unit in the Inspector. Check the Flex item grow and shrink");
  });
});
