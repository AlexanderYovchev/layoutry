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

/*
 * BC-17.7.D.1.2 (D11-OI-1 Option B, D11-QA-03) — px is verified at release too,
 * on the combined geometry (every written axis applied before any is measured).
 * Stand-in boxes model real CSS behaviours (jsdom has no layout):
 * - "grow": a flex item with flex-grow 1 renders 500px wide whatever its width,
 *   except while the probe turns grow off (as the real probe does);
 * - "capped": max-width 300px;
 * - "text": the height can't go below the min-content height of 6000 px² of
 *   text, which rises as the width narrows.
 */
type Model = (el: HTMLElement) => { width: number; height: number };
const pxOf = (value: string, fallback: number) => (value.endsWith("px") ? Number.parseFloat(value) : fallback);
const MODELS: Record<string, Model> = {
  grow: (el) => ({ width: el.style.flexGrow === "0" ? pxOf(el.style.width, 200) : 500, height: pxOf(el.style.height, 100) }),
  capped: (el) => ({ width: Math.min(pxOf(el.style.width, 200), 300), height: pxOf(el.style.height, 100) }),
  text: (el) => {
    const width = pxOf(el.style.width, 400);
    return { width, height: Math.max(pxOf(el.style.height, 100), 6000 / width) };
  },
};

function PxHarness({ start }: { start: { width: number; height: number } }) {
  const canvasRootRef = useRef<HTMLDivElement>(null);
  return (
    <div ref={canvasRootRef} data-testid="canvas-root">
      <div data-node-id="page-root">
        <div data-node-id="box" />
      </div>
      <ResizeHandles nodeId="box" rect={{ top: 100, left: 100, ...start }} offsetX={0} offsetY={0} canvasRootRef={canvasRootRef} />
    </div>
  );
}

function setupPx(model: Model, start: { width: number; height: number }, extra: { aspectRatioLocked?: boolean } = {}) {
  store().replaceDocument({ id: "page-root", tag: "page", children: [{ id: "box", tag: "div", size: { width: { value: start.width, unit: "px" }, height: { value: start.height, unit: "px" } }, ...extra }] });
  useEditorStore.setState({ selection: { ids: ["box"], primaryId: "box" } });
  const { container } = render(<PxHarness start={start} />);
  const canvasRoot = container.querySelector<HTMLElement>('[data-testid="canvas-root"]');
  const pageRoot = container.querySelector<HTMLElement>('[data-node-id="page-root"]');
  const target = container.querySelector<HTMLElement>('[data-node-id="box"]');
  if (!canvasRoot || !pageRoot || !target) throw new Error("harness");
  stubBox(canvasRoot, () => ({ left: 0, top: 0, width: 2000, height: 2000 }));
  stubBox(pageRoot, () => ({ left: 0, top: 0, width: 2000, height: 2000 }));
  stubBox(target, () => ({ left: 100, top: 100, ...model(target) }));
  Object.defineProperty(target, "offsetWidth", { configurable: true, value: start.width });
  Object.defineProperty(target, "offsetHeight", { configurable: true, value: start.height });
  const handle = (direction: string) => {
    const element = container.querySelector(`[data-resize-handle="${direction}"]`);
    if (!element) throw new Error(direction);
    return element;
  };
  return { handle, target };
}

function dragBy(handle: Element, from: { x: number; y: number }, dx: number, dy: number) {
  fireEvent.pointerDown(handle, { clientX: from.x, clientY: from.y, pointerId: 1 });
  fireEvent.pointerMove(handle, { clientX: from.x + dx, clientY: from.y + dy, pointerId: 1 });
  fireEvent.pointerUp(handle, { clientX: from.x + dx, clientY: from.y + dy, pointerId: 1 });
}

const sizeOf = () => findNodeById(store().document, "box")?.size;

describe("px and combined-axis release verification (D11-OI-1 Option B, D11-QA-03)", () => {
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

  function expectUntouched(before: { document: unknown; selection: unknown; past: unknown; future: unknown; dirty: boolean }) {
    expect(store().document).toBe(before.document);
    expect(store().selection).toEqual(before.selection);
    expect(store().past).toBe(before.past);
    expect(store().future).toBe(before.future);
    expect(selectHasUnsavedChanges(store())).toBe(before.dirty);
    expect(store().transactionSnapshot).toBeNull();
  }
  const snapshotState = () => ({ document: store().document, selection: store().selection, past: store().past, future: store().future, dirty: selectHasUnsavedChanges(store()) });

  it("a px width the flex layout overrides (grow) is refused at release as a whole — never committed with a note; grow is never changed", () => {
    const { handle, target } = setupPx(MODELS.grow, { width: 200, height: 100 });
    const before = snapshotState();
    dragBy(handle("e"), { x: 300, y: 150 }, -100, 0);
    expectUntouched(before);
    expect(store().editorNotice?.message).toBe(commitRefusal([{ field: "width", unit: "px" }]));
    expect(target.hasAttribute("style")).toBe(false);
    // The same refusal on a corner: the px height alone would render, but nothing is committed.
    dragBy(handle("se"), { x: 300, y: 200 }, -100, 40);
    expectUntouched(before);
  });

  it("a correctly constrained resize commits: an aspect-locked corner stopped by max-width keeps its ratio, though the pointer went far past the bound", () => {
    setupPx(MODELS.capped, { width: 200, height: 100 }, { aspectRatioLocked: true });
    dragBy(setupHandle(), { x: 300, y: 200 }, 600, 300);
    expect(sizeOf()).toEqual({ width: { value: 300, unit: "px" }, height: { value: 150, unit: "px" } });
    expect(store().past.length).toBe(1);
    expect(store().transactionSnapshot).toBeNull();
  });

  it("a corner whose axes pass on their own but not together (narrower → taller text) is refused as a whole", () => {
    const { handle, target } = setupPx(MODELS.text, { width: 400, height: 100 });
    const before = snapshotState();
    dragBy(handle("se"), { x: 500, y: 200 }, -300, -70);
    expectUntouched(before);
    expect(store().editorNotice?.message).toBe(commitRefusal([{ field: "height", unit: "px" }]));
    expect(target.hasAttribute("style")).toBe(false);
    // Each axis alone commits.
    dragBy(handle("e"), { x: 500, y: 200 }, -300, 0);
    expect(sizeOf()?.width).toEqual({ value: 100, unit: "px" });
  });
});

function setupHandle(): Element {
  const element = document.querySelector('[data-resize-handle="se"]');
  if (!element) throw new Error("se");
  return element;
}
