import { afterEach, describe, expect, it } from "vitest";
import { BULK_ASPECT_RATIO_REFUSAL, setElementsAspectRatio } from "@/features/editor/commands/bulkCommands";
import { selectHasUnsavedChanges, useEditorStore } from "@/features/editor/stores/useEditorStore";
import type { AspectRatioValue } from "@/features/editor/types/aspectRatio";
import type { EditorElementNode } from "@/features/editor/types/document";
import { findNodeById } from "@/features/editor/utils/findNodeById";

/*
 * BC-17.7.D.1.1 (D1-QA-02) — bulk CSS aspect-ratio is atomic (BC-10 / O11):
 * every destination is validated before mutation; an accepted write is one
 * Undo/Redo step and touches only `aspectRatio` (never size, limits or the
 * resize-lock preference aspectRatioLocked); a refused write leaves the
 * document, history, Redo stack and dirty status exactly as they were.
 */

const initialState = useEditorStore.getState();
const store = () => useEditorStore.getState();
afterEach(() => useEditorStore.setState(initialState, true));

const WIDE: AspectRatioValue = { mode: "ratio", width: 16, height: 9 };
const load = (children: EditorElementNode[]) => store().replaceDocument({ id: "page-root", tag: "page", children });
const node = (id: string) => findNodeById(store().document, id);

function withRedoEntry() {
  store().setElementsAspectRatio(["other"], { mode: "auto" });
  store().undo();
  expect(store().future.length).toBe(1);
}

function expectRefused(ids: string[], value: AspectRatioValue | undefined) {
  const before = { document: store().document, past: store().past, future: store().future, dirty: selectHasUnsavedChanges(store()) };
  store().setElementsAspectRatio(ids, value);
  expect(store().document).toBe(before.document);
  expect(store().past).toBe(before.past);
  expect(store().future).toBe(before.future);
  expect(selectHasUnsavedChanges(store())).toBe(before.dirty);
  expect(store().editorNotice?.message).toBe(BULK_ASPECT_RATIO_REFUSAL);
  expect(setElementsAspectRatio(before.document, new Set(ids), value)).toBe(before.document);
}

describe("D1-QA-02: bulk aspect-ratio is atomic", () => {
  it("writes every element in one Undo step and keeps size, limits and the resize lock", () => {
    load([
      { id: "a", tag: "div", size: { width: { value: 10, unit: "rem" } }, sizeConstraints: { maxWidth: 300 }, aspectRatioLocked: true },
      { id: "b", tag: "div", aspectRatio: { mode: "auto" } },
      { id: "other", tag: "div" },
    ]);
    const before = store().document;
    store().setElementsAspectRatio(["a", "b"], WIDE);
    expect(store().past.length).toBe(1);
    expect(node("a")?.aspectRatio).toEqual(WIDE);
    expect(node("b")?.aspectRatio).toEqual(WIDE);
    expect(node("a")?.size).toEqual({ width: { value: 10, unit: "rem" } });
    expect(node("a")?.sizeConstraints).toEqual({ maxWidth: 300 });
    expect(node("a")?.aspectRatioLocked).toBe(true);
    expect(node("other")?.aspectRatio).toBeUndefined();
    const after = store().document;
    store().undo();
    expect(store().document).toBe(before);
    store().redo();
    expect(store().document).toEqual(after);
  });

  it("choosing the primary's existing value still updates the others", () => {
    load([
      { id: "a", tag: "div", aspectRatio: WIDE },
      { id: "b", tag: "div", aspectRatio: { mode: "ratio", width: 4, height: 3 } },
    ]);
    store().setElementsAspectRatio(["b", "a"], WIDE);
    expect(node("b")?.aspectRatio).toEqual(WIDE);
    expect(store().past.length).toBe(1);
  });

  it("reset clears every element in one step", () => {
    load([
      { id: "a", tag: "div", aspectRatio: WIDE },
      { id: "b", tag: "div", aspectRatio: { mode: "auto" } },
    ]);
    store().setElementsAspectRatio(["a", "b"], undefined);
    expect(node("a")?.aspectRatio).toBeUndefined();
    expect(node("b")?.aspectRatio).toBeUndefined();
    expect(store().past.length).toBe(1);
  });

  it("the Size category reset clears aspect-ratio on every element in one step (existing contract, covered for the bulk row)", () => {
    load([
      { id: "a", tag: "div", aspectRatio: WIDE, aspectRatioLocked: true },
      { id: "b", tag: "div", aspectRatio: { mode: "auto" } },
    ]);
    store().resetStyling(["a", "b"], { kind: "groups", groups: ["size"] });
    expect(node("a")?.aspectRatio).toBeUndefined();
    expect(node("b")?.aspectRatio).toBeUndefined();
    expect(node("a")?.aspectRatioLocked).toBe(true);
    expect(store().past.length).toBe(1);
  });

  it("refuses an element that can't use aspect-ratio, a missing id and an invalid value — nothing changes", () => {
    load([
      { id: "a", tag: "div" },
      { id: "s", tag: "option" },
      { id: "other", tag: "div" },
    ]);
    withRedoEntry();
    expectRefused(["a", "s"], WIDE);
    expectRefused(["a", "missing"], WIDE);
    expectRefused(["a"], { mode: "ratio", width: 0, height: 9 });
    expectRefused(["a"], { mode: "ratio", width: Number.NaN, height: 9 });
    expectRefused([], WIDE);
  });
});
