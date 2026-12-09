import { fireEvent, render } from "@testing-library/react";
import { useRef } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { commitRefusal } from "@/features/canvas/utils/flowResizePlan";
import { selectHasUnsavedChanges, useEditorStore } from "@/features/editor/stores/useEditorStore";
import { findNodeById } from "@/features/editor/utils/findNodeById";
import { ResizeHandles } from "./ResizeHandles";

/*
 * BC-17.7.D.1.1 (D1-QA-03) — a relative-unit resize is verified at release on
 * the ONE value it commits: a response that is linear at every point sampled at
 * pointer-down but saturates beyond them (here: a % height whose rendered size
 * stops at 800px, past the verified range — the bottom bound is unbounded) is
 * refused as a whole, exactly like Escape: document, selection, history, Redo
 * and dirty status untouched, a notice, nothing converted to px. Within the
 * response the same gesture commits in % as before. jsdom has no layout, so the
 * element's border box is a stand-in model driven by its inline style (the
 * probe and the release check write the size inline).
 */

const initialState = useEditorStore.getState();
const store = () => useEditorStore.getState();
const SATURATES_AT = 800;

function heightOf(el: HTMLElement): number {
  const value = el.style.height;
  if (value.endsWith("%")) return Math.min(parseFloat(value) * 2, SATURATES_AT);
  if (value.endsWith("px")) return parseFloat(value);
  return 100;
}

function stubBox(el: Element, box: () => { left: number; top: number; width: number; height: number }) {
  vi.spyOn(el, "getBoundingClientRect").mockImplementation(() => {
    const { left, top, width, height } = box();
    return { left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => ({}) };
  });
}

function Harness() {
  const canvasRootRef = useRef<HTMLDivElement>(null);
  return (
    <div ref={canvasRootRef} data-testid="canvas-root">
      <div data-node-id="page-root">
        <div data-node-id="box" />
      </div>
      <ResizeHandles nodeId="box" rect={{ top: 150, left: 300, width: 200, height: 100 }} offsetX={0} offsetY={0} canvasRootRef={canvasRootRef} />
    </div>
  );
}

function setup() {
  store().replaceDocument({ id: "page-root", tag: "page", children: [{ id: "box", tag: "div", size: { height: { value: 50, unit: "%" } } }] });
  useEditorStore.setState({ selection: { ids: ["box"], primaryId: "box" } });
  const { container } = render(<Harness />);
  const canvasRoot = container.querySelector<HTMLElement>('[data-testid="canvas-root"]');
  const pageRoot = container.querySelector<HTMLElement>('[data-node-id="page-root"]');
  const target = container.querySelector<HTMLElement>('[data-node-id="box"]');
  const handle = container.querySelector('[data-resize-handle="s"]');
  if (!canvasRoot || !pageRoot || !target || !handle) throw new Error("harness");
  stubBox(canvasRoot, () => ({ left: 0, top: 0, width: 900, height: 600 }));
  stubBox(pageRoot, () => ({ left: 0, top: 0, width: 900, height: 600 }));
  stubBox(target, () => ({ left: 300, top: 150, width: 200, height: heightOf(target) }));
  Object.defineProperty(target, "offsetWidth", { configurable: true, value: 200 });
  Object.defineProperty(target, "offsetHeight", { configurable: true, value: 100 });
  return { handle, target };
}

function drag(handle: Element, dy: number) {
  fireEvent.pointerDown(handle, { clientX: 400, clientY: 250, pointerId: 1 });
  fireEvent.pointerMove(handle, { clientX: 400, clientY: 250 + dy, pointerId: 1 });
  fireEvent.pointerUp(handle, { clientX: 400, clientY: 250 + dy, pointerId: 1 });
}

describe("relative resize release verification (D1-QA-03)", () => {
  beforeEach(() => {
    vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
      callback(0);
      return 0;
    });
    vi.stubGlobal("cancelAnimationFrame", () => {});
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    useEditorStore.setState(initialState, true);
  });

  it("commits in % where the committed value renders the dragged size", () => {
    const { handle, target } = setup();
    drag(handle, 300);
    expect(findNodeById(store().document, "box")?.size?.height).toEqual({ value: 200, unit: "%" });
    expect(store().past.length).toBe(1);
    expect(target.hasAttribute("style")).toBe(false);
  });

  it("refuses the whole gesture when the committed value doesn't render the dragged size (beyond the sampled range)", () => {
    const { handle, target } = setup();
    store().setElementsAspectRatio(["box"], { mode: "auto" });
    store().undo();
    const before = { document: store().document, selection: store().selection, past: store().past, future: store().future, dirty: selectHasUnsavedChanges(store()) };
    drag(handle, 900);
    expect(store().document).toBe(before.document);
    expect(store().selection).toEqual(before.selection);
    expect(store().past).toBe(before.past);
    expect(store().future).toBe(before.future);
    expect(selectHasUnsavedChanges(store())).toBe(before.dirty);
    expect(store().editorNotice?.message).toBe(commitRefusal([{ field: "height", unit: "%" }]));
    expect(target.hasAttribute("style")).toBe(false);
  });
});
