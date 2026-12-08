import { describe, expect, it } from "vitest";
import {
  axisNote,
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

  it("writes only the moved axes, in the authored unit; an undefined reference falls back to px", () => {
    const plan = planFlowResize(div({ size: { width: { value: 50, unit: "%" }, height: { value: 10, unit: "vh" } } }), LTR);
    const result = { preferredWidth: 480, preferredHeight: 300, offsetX: 0, offsetY: 0 };
    const scales = { width: { unit: { k: 8, c: 0 }, px: { k: 1, c: 0 } }, height: { unit: null, px: { k: 1, c: 0 } } };
    expect(flowResizeWrite(plan, "e", result, scales)).toEqual({ width: { field: "width", value: { value: 60, unit: "%" } }, offset: { x: 0, y: 0 } });
    expect(flowResizeWrite(plan, "s", result, scales)).toEqual({ height: { field: "height", value: { value: 300, unit: "px" } }, offset: { x: 0, y: 0 } });
    expect(axisNote("height", plan.height, null)).toMatch(/isn't definite.*px/);
    expect(axisNote("width", plan.width, { k: 8, c: 0 })).toBeUndefined();
  });

  it("a keyword becomes an explicit px size with a note", () => {
    const plan = planFlowResize(div({ size: { width: { keyword: "fit-content" } } }), LTR);
    expect(flowResizeWrite(plan, "e", { preferredWidth: 210.456, preferredHeight: 0, offsetX: 0, offsetY: 0 }, { width: pxScale, height: pxScale }).width).toEqual({ field: "width", value: { value: 210.46, unit: "px" } });
    expect(axisNote("width", plan.width, null)).toMatch(/Fit content.*explicit px/);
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

  it("writes the west shift only on a start-anchored axis (an end-anchored RTL box needs none)", () => {
    expect(computeResizeResult(session({ direction: "w" }), -20, 0, floor).offsetX).toBe(-20);
    expect(computeResizeResult(session({ direction: "w", anchors: { x: "end", y: "start" } }), -20, 0, floor).offsetX).toBe(0);
    expect(computeResizeResult(session({ direction: "w", anchors: { x: "end", y: "start" } }), -20, 0, floor).preferredWidth).toBe(120);
  });
});
