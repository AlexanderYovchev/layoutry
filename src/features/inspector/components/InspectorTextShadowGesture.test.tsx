import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useEditorStore } from "@/features/editor/stores/useEditorStore";
import type { EditorElementNode } from "@/features/editor/types/document";
import { createSelection } from "@/features/editor/types/selection";
import { findNodeById } from "@/features/editor/utils/findNodeById";
import { InspectorContent } from "@/features/inspector/components/InspectorContent";
import { useInspectorPreferencesStore } from "@/features/inspector/stores/useInspectorPreferencesStore";

/*
 * BC-17.7.B.1 (B-QA-08) — the text-shadow reorder drag on the real
 * Inspector integration: one atomic Undo entry on a real release; an exact
 * restore (the snapshot's own document object: no history, no redo loss,
 * nothing unsaved) for Escape, a cancelled pointer, lost capture, a
 * collapse/unmount; nothing stale after the store abandons the gesture
 * (selection / state / target switch, project replacement).
 */

const initialState = useEditorStore.getState();
const store = () => useEditorStore.getState();
beforeEach(() => {
  window.localStorage.clear();
  useInspectorPreferencesStore.setState({
    expanded: {},
    logical: {},
    hydrated: false,
  });
});
afterEach(() => {
  vi.restoreAllMocks();
  useEditorStore.setState(initialState, true);
});

/** A stand-in Design surface: a multi-selection compares rendered shadows (B-QA-01), here equal. */
function mockRenderedShadows() {
  const real = window.getComputedStyle.bind(window);
  vi.spyOn(window, "getComputedStyle").mockImplementation((target, pseudo) => {
    const style = real(target, pseudo);
    if (target instanceof HTMLElement && target.dataset.nodeId) {
      const original = style.getPropertyValue.bind(style);
      style.getPropertyValue = (property: string) =>
        property === "text-shadow"
          ? "rgb(0, 0, 0) 1px 1px 0px"
          : original(property);
    }
    return style;
  });
}

const shadow = (id: string, x: number) => ({
  id,
  enabled: true,
  offsetX: { value: x, unit: "px" as const },
  offsetY: { value: x, unit: "px" as const },
  color: "#000000",
});
const element = (id: string): EditorElementNode => ({
  id,
  tag: "p",
  text: id,
  typography: {
    textShadow: [shadow(`${id}1`, 1), shadow(`${id}2`, 2), shadow(`${id}3`, 3)],
  },
});
const order = (id: string) =>
  (findNodeById(store().document, id)?.typography?.textShadow ?? []).map(
    (entry) => entry.id,
  );

function show(
  ids: string[],
  children: EditorElementNode[] = [element("a"), element("b")],
) {
  store().replaceDocument({ id: "page-root", tag: "page", children });
  useEditorStore.setState({
    selection: createSelection(ids, ids[ids.length - 1]),
    past: [],
    future: [],
  });
  if (ids.length > 1) mockRenderedShadows();
  const view = render(
    <>
      <div data-document-surface="">
        {ids.map((id) => (
          <p key={id} data-node-id={id} />
        ))}
      </div>
      <InspectorContent />
    </>,
  );
  const header = screen
    .getAllByRole("button", { name: "Text shadow" })
    .find((button) => button.hasAttribute("aria-expanded"));
  if (!header) throw new Error("no Text shadow subsection");
  fireEvent.click(header);
  return { view, header };
}
const grip = (n: number) =>
  screen.getByRole("button", { name: `Drag to reorder Text shadow ${n}` });
/** Starts a drag of the first shadow and moves it to the end (jsdom rows have no height: any y ≥ 0 is the last index). */
function dragFirstToEnd() {
  fireEvent.pointerDown(grip(1), { pointerId: 1, clientY: 0 });
  fireEvent.pointerMove(grip(1), { pointerId: 1, clientY: 50 });
}

describe("B-QA-08 text-shadow drag lifecycle (single element, live)", () => {
  it("a release commits one atomic Undo entry; Undo and Redo restore both orders exactly", () => {
    show(["a"]);
    dragFirstToEnd();
    expect(order("a")).toEqual(["a2", "a3", "a1"]);
    expect(store().past).toHaveLength(0);
    fireEvent.pointerUp(grip(3), { pointerId: 1 });
    expect(store().past).toHaveLength(1);
    expect(store().transactionSnapshot).toBeNull();
    act(() => store().undo());
    expect(order("a")).toEqual(["a1", "a2", "a3"]);
    act(() => store().redo());
    expect(order("a")).toEqual(["a2", "a3", "a1"]);
  });

  for (const [name, interrupt] of [
    ["Escape", () => fireEvent.keyDown(window, { key: "Escape" })],
    [
      "a cancelled pointer",
      () => fireEvent.pointerCancel(grip(3), { pointerId: 1 }),
    ],
    [
      "lost pointer capture",
      () => fireEvent.lostPointerCapture(grip(3), { pointerId: 1 }),
    ],
  ] as const)
    it(`${name} restores exactly: the original document object, no history, Redo kept`, () => {
      show(["a"]);
      // A Redo step exists (an edit, then Undo): the interrupted gesture must keep it.
      act(() =>
        store().setElementsTypographyField(["a"], "textTransform", "uppercase"),
      );
      act(() => store().undo());
      expect(store().future).toHaveLength(1);
      const before = store().document;
      const future = store().future;
      dragFirstToEnd();
      act(() => interrupt());
      expect(store().document).toBe(before);
      expect(store().past).toHaveLength(0);
      expect(store().future).toBe(future);
      expect(store().transactionSnapshot).toBeNull();
      // A later pointer up is a stale callback: nothing happens.
      fireEvent.pointerUp(grip(1), { pointerId: 1 });
      expect(store().document).toBe(before);
      expect(store().past).toHaveLength(0);
    });

  it("collapsing the subsection mid-drag (unmount) restores exactly", () => {
    const { header } = show(["a"]);
    const before = store().document;
    dragFirstToEnd();
    fireEvent.click(header);
    expect(store().document).toBe(before);
    expect(store().past).toHaveLength(0);
    expect(store().transactionSnapshot).toBeNull();
  });

  it("unmounting the Inspector mid-drag (Preview entry) restores exactly", () => {
    const { view } = show(["a"]);
    const before = store().document;
    dragFirstToEnd();
    view.unmount();
    expect(store().document).toBe(before);
    expect(store().past).toHaveLength(0);
  });

  it("a drag that ends where it started records nothing", () => {
    show(["a"]);
    const before = store().document;
    fireEvent.pointerDown(grip(1), { pointerId: 1, clientY: 0 });
    fireEvent.pointerMove(grip(1), { pointerId: 1, clientY: 50 });
    // The dragged row is now the third; move it back to the top.
    fireEvent.pointerMove(grip(3), { pointerId: 1, clientY: -10 });
    expect(order("a")).toEqual(["a1", "a2", "a3"]);
    fireEvent.pointerUp(grip(1), { pointerId: 1 });
    expect(store().document).toBe(before);
    expect(store().past).toHaveLength(0);
  });

  it("a selection change mid-drag: the store restores it; the stale release and moves write nothing", () => {
    show(["a"]);
    const before = store().document;
    dragFirstToEnd();
    act(() => store().selectOnly("b"));
    expect(order("a")).toEqual(["a1", "a2", "a3"]);
    fireEvent.pointerMove(document.body, { pointerId: 1, clientY: 50 });
    const afterSwitch = store().document;
    expect(afterSwitch).toStrictEqual(before);
    expect(store().past).toHaveLength(0);
  });

  it("a state switch mid-drag: restored by the store; no write lands in the new state's rule", () => {
    show(["a"]);
    dragFirstToEnd();
    act(() => store().setStylingCondition({ self: ["hover"] }));
    expect(order("a")).toEqual(["a1", "a2", "a3"]);
    expect(findNodeById(store().document, "a")?.styleRules).toBeUndefined();
    expect(store().past).toHaveLength(0);
  });

  it("a project replacement mid-drag: the new document is never touched by the old gesture", () => {
    show(["a"]);
    dragFirstToEnd();
    act(() =>
      store().replaceDocument({
        id: "page-root",
        tag: "page",
        children: [element("z")],
      }),
    );
    const replaced = store().document;
    fireEvent.pointerUp(document.body, { pointerId: 1 });
    expect(store().document).toBe(replaced);
    expect(store().transactionSnapshot).toBeNull();
  });
});

describe("B-QA-08 text-shadow drag lifecycle (multi-selection, committed on release)", () => {
  it("writes nothing live; a release writes every element in one Undo entry", () => {
    show(
      ["a", "b"],
      [element("a"), { ...element("b"), typography: element("a").typography }],
    );
    const before = store().document;
    dragFirstToEnd();
    expect(store().document).toBe(before);
    fireEvent.pointerUp(grip(3), { pointerId: 1 });
    expect(order("a")).toEqual(["a2", "a3", "a1"]);
    expect(order("b")).toEqual(["a2", "a3", "a1"]);
    expect(store().past).toHaveLength(1);
  });

  it("Escape discards; a release after the selection changed records nothing", () => {
    show(
      ["a", "b"],
      [element("a"), { ...element("b"), typography: element("a").typography }],
    );
    const before = store().document;
    dragFirstToEnd();
    fireEvent.keyDown(window, { key: "Escape" });
    fireEvent.pointerUp(grip(1), { pointerId: 1 });
    expect(store().document).toBe(before);
    dragFirstToEnd();
    act(() => store().selectOnly("a"));
    fireEvent.pointerUp(document.body, { pointerId: 1 });
    expect(store().past).toHaveLength(0);
  });
});
