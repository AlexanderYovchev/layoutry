import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { useEditorStore } from "@/features/editor/stores/useEditorStore";
import type { EditorElementNode } from "@/features/editor/types/document";
import { findNodeById } from "@/features/editor/utils/findNodeById";
import { InspectorMultiNodeSummary } from "@/features/inspector/components/InspectorMultiNodeSummary";
import { useInspectorPreferencesStore } from "@/features/inspector/stores/useInspectorPreferencesStore";

/*
 * BC-17.4.1 — logical fields for NON-UNIFORM multi-selections (BC-10, O11):
 * offered whenever every element supports them, Mixed by effective value,
 * authored state for dots/resets, one field per write, atomic, one Undo
 * step; Free-layout and style-lock restrictions hold.
 */

const initialState = useEditorStore.getState();
const store = () => useEditorStore.getState();
const px = (value: number) => ({ value, unit: "px" as const });

beforeEach(() => {
  window.localStorage.clear();
  useInspectorPreferencesStore.setState({
    expanded: {},
    logical: { spacing: true, size: true, borders: true },
    hydrated: false,
  });
});
afterEach(() => useEditorStore.setState(initialState, true));

function load(children: EditorElementNode[]) {
  store().replaceDocument({ id: "page-root", tag: "page", children });
}
const node = (id: string) => findNodeById(store().document, id);

/** The multi-selection Inspector, re-rendered with live nodes as InspectorContent does. */
function Live({ ids }: { ids: string[] }) {
  const documentModel = useEditorStore((state) => state.document);
  const nodes = ids
    .map((id) => findNodeById(documentModel, id))
    .filter((entry): entry is EditorElementNode => entry !== undefined);
  // The store reset in afterEach runs before unmount: render nothing once the selection no longer exists.
  return nodes.length > 1 ? <InspectorMultiNodeSummary nodes={nodes} /> : null;
}
function show(ids: string[]) {
  useEditorStore.setState({
    selection: { ids, primaryId: ids[ids.length - 1] },
  });
  return render(<Live ids={ids} />);
}
const commit = (label: string, value: string) => {
  const field = screen.getByLabelText(label);
  fireEvent.change(field, { target: { value } });
  fireEvent.keyDown(field, { key: "Enter" });
};

describe("non-uniform logical spacing", () => {
  it("different effective values read Mixed; a shared value writes only that field on every element, in one Undo step", () => {
    load([
      {
        id: "a",
        tag: "p",
        text: "A",
        spacing: { marginLogical: { inlineStart: 5, blockEnd: 2 } },
      },
      {
        id: "b",
        tag: "p",
        text: "B",
        spacing: { marginLogical: { inlineStart: 9 }, padding: { top: 4 } },
      },
    ]);
    show(["a", "b"]);
    const field = screen.getByLabelText("Margin inline start");
    expect(field).toHaveValue(null);
    expect(field).toHaveAttribute("placeholder", "Mixed");
    commit("Margin inline start", "12");
    expect(node("a")?.spacing).toEqual({
      marginLogical: { inlineStart: 12, blockEnd: 2 },
    });
    expect(node("b")?.spacing).toEqual({
      marginLogical: { inlineStart: 12 },
      padding: { top: 4 },
    });
    expect(store().past).toHaveLength(1);
    store().undo();
    expect(node("a")?.spacing?.marginLogical).toEqual({
      inlineStart: 5,
      blockEnd: 2,
    });
    expect(node("b")?.spacing?.marginLogical).toEqual({ inlineStart: 9 });
    store().redo();
    expect(node("b")?.spacing?.marginLogical).toEqual({ inlineStart: 12 });
  });

  it("equal effective values with different authored declarations are not Mixed (physical LTR, logical, physical RTL)", () => {
    load([
      { id: "a", tag: "p", text: "A", spacing: { margin: { left: 10 } } },
      {
        id: "b",
        tag: "p",
        text: "B",
        spacing: { marginLogical: { inlineStart: 10 } },
      },
      {
        id: "rtl",
        tag: "section",
        dir: "rtl",
        children: [
          { id: "c", tag: "p", text: "C", spacing: { margin: { right: 10 } } },
        ],
      },
    ]);
    show(["a", "b", "c"]);
    expect(screen.getByLabelText("Margin inline start")).toHaveValue(10);
    // Authored state: one element authors the logical field, so the row reads "set" and its reset is enabled.
    expect(
      screen.getByRole("button", {
        name: "Reset margin inline start on all selected elements",
      }),
    ).toBeEnabled();
  });

  it("an element under dir=auto with no logical value of its own makes the field unknown, never a guess", () => {
    load([
      { id: "a", tag: "p", text: "A", spacing: { margin: { left: 1 } } },
      {
        id: "b",
        tag: "p",
        text: "B",
        dir: "auto",
        spacing: { margin: { left: 1 } },
      },
    ]);
    show(["a", "b"]);
    expect(screen.getByLabelText("Margin inline start")).toHaveAttribute(
      "placeholder",
      "Unknown",
    );
    // Block sides don't depend on the direction: still a shared value.
    expect(screen.getByLabelText("Margin block start")).toHaveValue(0);
  });

  it("a Free-layout child in the selection: logical margins aren't offered (with the reason), and the store refuses a direct write", () => {
    load([
      { id: "flow", tag: "p", text: "A", spacing: { margin: { top: 1 } } },
      {
        id: "free",
        tag: "div",
        layoutMode: "free",
        children: [
          {
            id: "fc",
            tag: "p",
            text: "B",
            freeLayout: { x: 0, y: 0, width: 40, height: 20 },
          },
        ],
      },
    ]);
    show(["flow", "fc"]);
    expect(screen.queryByLabelText("Margin inline start")).toBeNull();
    // BC-17.7.D: the Size section's own Free-child note now renders first; find this note by its text.
    expect(
      screen
        .getAllByRole("note")
        .some((note) => /Not every selected element offers this/.test(note.textContent ?? "")),
    ).toBe(true);
    store().setElementsSettings(["flow", "fc"], "logicalEdge", {
      box: "margin",
      side: "inlineStart",
      value: 3,
    });
    expect(node("flow")?.spacing?.marginLogical).toBeUndefined();
    expect(store().past).toHaveLength(0);
  });

  it("a style-locked member blocks the whole edit (no partial change)", () => {
    load([
      { id: "a", tag: "p", text: "A", spacing: { margin: { top: 1 } } },
      {
        id: "lock",
        tag: "section",
        lockChildStyles: true,
        children: [{ id: "b", tag: "p", text: "B" }],
      },
    ]);
    store().setElementsSettings(["a", "b"], "logicalEdge", {
      box: "margin",
      side: "inlineStart",
      value: 3,
    });
    expect(node("a")?.spacing).toEqual({ margin: { top: 1 } });
    expect(store().past).toHaveLength(0);
  });

  it("field reset removes that logical field on every element only, one Undo step", () => {
    load([
      {
        id: "a",
        tag: "p",
        text: "A",
        spacing: { marginLogical: { inlineStart: 5, blockEnd: 2 } },
      },
      {
        id: "b",
        tag: "p",
        text: "B",
        spacing: { marginLogical: { inlineStart: 9 } },
      },
    ]);
    show(["a", "b"]);
    fireEvent.click(
      screen.getByRole("button", {
        name: "Reset margin inline start on all selected elements",
      }),
    );
    expect(node("a")?.spacing).toEqual({ marginLogical: { blockEnd: 2 } });
    expect(node("b")?.spacing).toEqual({});
    expect(store().past).toHaveLength(1);
  });
});

describe("non-uniform logical dimensions, borders and corners", () => {
  it("sizes: a logical and a physical min declaration of the same size are one value; a write merges per element", () => {
    load([
      {
        id: "a",
        tag: "div",
        logicalSize: { minInlineSize: px(10), maxBlockSize: px(90) },
      },
      { id: "b", tag: "div", sizeConstraints: { minWidth: 10 } },
    ]);
    show(["a", "b"]);
    expect(screen.getByLabelText("Min inline size")).toHaveValue(10);
    expect(screen.getByLabelText("Max block size")).toHaveAttribute(
      "placeholder",
      "Mixed",
    );
    commit("Inline size", "120");
    expect(node("a")?.logicalSize).toEqual({
      minInlineSize: px(10),
      maxBlockSize: px(90),
      inlineSize: px(120),
    });
    expect(node("b")?.logicalSize).toEqual({ inlineSize: px(120) });
    expect(node("b")?.sizeConstraints).toEqual({ minWidth: 10 });
    expect(store().past).toHaveLength(1);
  });

  it("border sides: equal effective widths read as one value; setting a style keeps every element's other border values", () => {
    load([
      {
        id: "a",
        tag: "div",
        border: {
          borderLogical: { inlineStart: { width: px(2), color: "#ff0000" } },
        },
      },
      {
        id: "b",
        tag: "div",
        border: { left: { width: px(2) }, top: { width: px(5) } },
      },
    ]);
    show(["a", "b"]);
    const group = screen.getByRole("group", { name: "Border inline start" });
    expect(
      within(group).getByLabelText("Border inline start width"),
    ).toHaveValue(2);
    fireEvent.change(
      within(group).getByLabelText("Border inline start style"),
      { target: { value: "dashed" } },
    );
    expect(node("a")?.border).toEqual({
      borderLogical: {
        inlineStart: { width: px(2), color: "#ff0000", style: "dashed" },
      },
    });
    expect(node("b")?.border).toEqual({
      left: { width: px(2) },
      top: { width: px(5) },
      borderLogical: { inlineStart: { style: "dashed" } },
    });
    expect(store().past).toHaveLength(1);
  });

  it("corners: a logical and a physical radius on the same rendered corner are one value; a write merges per element", () => {
    load([
      {
        id: "a",
        tag: "div",
        borderRadius: { radiusLogical: { startStart: px(4) } },
      },
      {
        id: "b",
        tag: "div",
        borderRadius: { topLeft: px(4), bottomRight: px(1) },
      },
    ]);
    show(["a", "b"]);
    expect(screen.getByLabelText("Start start radius")).toHaveValue(4);
    commit("End end radius", "6");
    expect(node("a")?.borderRadius).toEqual({
      radiusLogical: { startStart: px(4), endEnd: px(6) },
    });
    expect(node("b")?.borderRadius).toEqual({
      topLeft: px(4),
      bottomRight: px(1),
      radiusLogical: { endEnd: px(6) },
    });
  });
});

describe("search for a non-uniform selection", () => {
  it("finds the logical field (not 'unavailable' because values differ) and reveals it", () => {
    useInspectorPreferencesStore.setState({
      expanded: {},
      logical: {},
      hydrated: false,
    });
    load([
      { id: "a", tag: "p", text: "A", spacing: { margin: { top: 1 } } },
      { id: "b", tag: "p", text: "B", spacing: { margin: { top: 2 } } },
    ]);
    show(["a", "b"]);
    expect(screen.queryByLabelText("Margin inline start")).toBeNull();
    fireEvent.change(
      screen.getByRole("searchbox", { name: "Search properties" }),
      { target: { value: "margin-inline-start" } },
    );
    expect(screen.getByLabelText("Margin inline start")).toBeInTheDocument();
    expect(
      screen.queryByRole("list", {
        name: "Matching properties not available here",
      }),
    ).toBeNull();
  });
});
