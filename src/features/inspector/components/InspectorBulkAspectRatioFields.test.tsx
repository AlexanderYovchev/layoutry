import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { useEditorStore } from "@/features/editor/stores/useEditorStore";
import type { AspectRatioValue } from "@/features/editor/types/aspectRatio";
import type { EditorElementNode } from "@/features/editor/types/document";
import { findNodeById } from "@/features/editor/utils/findNodeById";
import { InspectorMultiNodeSummary } from "@/features/inspector/components/InspectorMultiNodeSummary";
import { useInspectorPreferencesStore } from "@/features/inspector/stores/useInspectorPreferencesStore";

/*
 * BC-17.7.D.1.1 (D1-QA-02) — the multi-selection CSS aspect-ratio row.
 * No stand-in Canvas: the elements are unrendered, so the effective value is
 * what each element's compiled CSS prints (aspectRatioEffectiveValues).
 */

const initialState = useEditorStore.getState();
const store = () => useEditorStore.getState();
beforeEach(() => {
  window.localStorage.clear();
  useInspectorPreferencesStore.setState({ expanded: {}, logical: { spacing: false, size: false, borders: false, insets: false }, hydrated: false });
});
afterEach(() => useEditorStore.setState(initialState, true));

const WIDE: AspectRatioValue = { mode: "ratio", width: 16, height: 9 };
const FOUR_THREE: AspectRatioValue = { mode: "ratio", width: 4, height: 3 };
const node = (id: string) => findNodeById(store().document, id);

function Live({ ids }: { ids: string[] }) {
  const documentModel = useEditorStore((state) => state.document);
  const nodes = ids.map((id) => findNodeById(documentModel, id)).filter((entry): entry is EditorElementNode => entry !== undefined);
  return nodes.length > 1 ? <InspectorMultiNodeSummary nodes={nodes} /> : null;
}
function show(children: EditorElementNode[], ids: string[]) {
  store().replaceDocument({ id: "page-root", tag: "page", children });
  useEditorStore.setState({ selection: { ids, primaryId: ids[0] } });
  render(<Live ids={ids} />);
  const toggle = screen.queryAllByRole("button", { name: /^Size/ })[0];
  if (toggle?.getAttribute("aria-expanded") === "false") fireEvent.click(toggle);
}
const option = (label: string) => within(screen.getByRole("group", { name: "Aspect Ratio" })).getByRole("button", { name: label });
const pressed = () =>
  within(screen.getByRole("group", { name: "Aspect Ratio" }))
    .getAllByRole("button")
    .filter((button) => button.getAttribute("aria-pressed") === "true")
    .map((button) => button.textContent);

describe("bulk aspect ratio (D1-QA-02)", () => {
  it("Mixed ratios show no active option; a preset writes every element in one Undo step", () => {
    show([{ id: "a", tag: "div", aspectRatio: WIDE }, { id: "b", tag: "div", aspectRatio: FOUR_THREE }], ["a", "b"]);
    expect(pressed()).toEqual([]);
    expect(screen.getByText(/use different aspect ratios/)).toBeInTheDocument();
    const before = store().document;
    fireEvent.click(option("Square"));
    expect(node("a")?.aspectRatio).toEqual({ mode: "ratio", width: 1, height: 1 });
    expect(node("b")?.aspectRatio).toEqual({ mode: "ratio", width: 1, height: 1 });
    expect(store().past.length).toBe(1);
    store().undo();
    expect(store().document).toBe(before);
  });

  it("equivalent ratios authored differently read Shared; choosing that (the primary's) option updates the others", () => {
    show([{ id: "a", tag: "div", aspectRatio: WIDE }, { id: "b", tag: "div", aspectRatio: { mode: "ratio", width: 32, height: 18 } }], ["a", "b"]);
    expect(pressed()).toEqual(["Widescreen"]);
    expect(screen.getByText(/renders this ratio, set in different ways/)).toBeInTheDocument();
    fireEvent.click(option("Widescreen"));
    expect(node("b")?.aspectRatio).toEqual(WIDE);
  });

  it("Auto and unset are Shared Auto; Reset clears every element", () => {
    show([{ id: "a", tag: "div", aspectRatio: { mode: "auto" } }, { id: "b", tag: "div" }], ["a", "b"]);
    expect(pressed()).toEqual(["Auto"]);
    fireEvent.click(screen.getByRole("button", { name: "Reset aspect ratio on all selected elements" }));
    expect(node("a")?.aspectRatio).toBeUndefined();
    expect(node("b")?.aspectRatio).toBeUndefined();
  });

  it("Custom on a Mixed selection writes the primary's ratio to all; a custom field edit reaches every element; Undo resyncs", () => {
    show([{ id: "a", tag: "div", aspectRatio: { mode: "ratio", width: 5, height: 2 } }, { id: "b", tag: "div", aspectRatio: FOUR_THREE }], ["a", "b"]);
    fireEvent.click(option("Custom"));
    expect(node("b")?.aspectRatio).toEqual({ mode: "ratio", width: 5, height: 2 });
    expect(pressed()).toEqual(["Custom"]);
    const width = screen.getByLabelText("Aspect ratio width");
    fireEvent.change(width, { target: { value: "7" } });
    fireEvent.keyDown(width, { key: "Enter" });
    expect(node("a")?.aspectRatio).toEqual({ mode: "ratio", width: 7, height: 2 });
    expect(node("b")?.aspectRatio).toEqual({ mode: "ratio", width: 7, height: 2 });
    act(() => store().undo());
    expect(pressed()).toEqual(["Custom"]);
    act(() => store().undo());
    expect(node("b")?.aspectRatio).toEqual(FOUR_THREE);
    expect(pressed()).toEqual([]);
  });

  it("isn't offered when a selected element can't use aspect-ratio", () => {
    show([{ id: "a", tag: "div" }, { id: "o", tag: "option" }], ["a", "o"]);
    expect(screen.queryByRole("group", { name: "Aspect Ratio" })).toBeNull();
  });
});
