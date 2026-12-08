import { afterEach, describe, expect, it } from "vitest";
import { STYLE_PASTE_FREE_LIMITS_NOTICE, useEditorStore } from "@/features/editor/stores/useEditorStore";
import { DEFAULT_GRID_SETTINGS } from "@/features/editor/types/flowLayout";
import type { EditorElementNode } from "@/features/editor/types/document";
import { findNodeById } from "@/features/editor/utils/findNodeById";

/*
 * BC-17.7.D — independent Width/Height (any size unit or keyword), typed
 * min/max, typed logical sizes and logical insets: validated per property
 * BEFORE mutation (QA-07), one history entry per write, the other axis /
 * fields / overridden twins kept, all-or-nothing across a selection, Free
 * children refused, and no typed sizing inside a state (BC-17.7.E).
 */

const initialState = useEditorStore.getState();
const store = () => useEditorStore.getState();
afterEach(() => useEditorStore.setState(initialState, true));

const node = (id: string) => findNodeById(store().document, id);
function load(children: EditorElementNode[]) {
  store().replaceDocument({ id: "page-root", tag: "page", children });
}
const pastLength = () => store().past.length;

describe("per-axis sizes", () => {
  it("writes one axis, keeps the other axis and the resize shift, one Undo step restores the exact record", () => {
    load([{ id: "a", tag: "div", size: { width: { value: 200, unit: "px" }, height: { value: 90, unit: "px" } }, flowOffset: { x: 6, y: 0 }, logicalSize: { inlineSize: { value: 10, unit: "rem" } } }]);
    const before = node("a");
    store().setElementsSizeAxis(["a"], "width", { value: 50, unit: "%" });
    expect(node("a")?.size).toEqual({ width: { value: 50, unit: "%" }, height: { value: 90, unit: "px" } });
    expect(node("a")?.flowOffset).toEqual({ x: 6, y: 0 });
    // The overridden logical twin is never touched.
    expect(node("a")?.logicalSize).toEqual({ inlineSize: { value: 10, unit: "rem" } });
    expect(pastLength()).toBe(1);
    store().undo();
    expect(node("a")).toEqual(before);
  });

  it("accepts every size unit and keyword, and resets one axis (the last axis also drops the shift)", () => {
    load([{ id: "a", tag: "div" }]);
    store().setElementsSizeAxis(["a"], "height", { value: 40, unit: "dvh" });
    store().setElementsSizeAxis(["a"], "width", { keyword: "stretch" });
    expect(node("a")?.size).toEqual({ width: { keyword: "stretch" }, height: { value: 40, unit: "dvh" } });
    store().setElementsSizeAxis(["a"], "width", undefined);
    expect(node("a")?.size).toEqual({ height: { value: 40, unit: "dvh" } });
    load([{ id: "b", tag: "div", size: { height: { value: 40, unit: "px" } }, flowOffset: { x: 0, y: -4 } }]);
    store().setElementsSizeAxis(["b"], "height", undefined);
    expect(node("b")?.size).toBeUndefined();
    expect(node("b")?.flowOffset).toBeUndefined();
  });

  it("refuses an invalid value before any element is written (no history, a notice)", () => {
    load([{ id: "a", tag: "div" }, { id: "b", tag: "div" }]);
    for (const bad of [{ value: -1, unit: "px" }, { value: 2_000_000, unit: "px" }, { value: 1, unit: "fr" }, { keyword: "none" }, { value: Number.NaN, unit: "%" }]) {
      // @ts-expect-error — deliberately malformed input reaching the store
      store().setElementsSizeAxis(["a", "b"], "width", bad);
      expect(node("a")?.size).toBeUndefined();
      expect(node("b")?.size).toBeUndefined();
    }
    expect(pastLength()).toBe(0);
    expect(store().editorNotice?.message).toMatch(/Width wasn't changed/);
  });

  it("raises a px length to the tag's resize floor, like a drag", () => {
    load([{ id: "a", tag: "div" }]);
    store().setElementsSizeAxis(["a"], "width", { value: 1, unit: "px" });
    const width = node("a")?.size?.width;
    expect(width && "value" in width ? width.value : undefined).toBeGreaterThan(1);
  });

  it("multi-selection writes every resizable target in one step; a Free child refuses the whole write", () => {
    load([{ id: "a", tag: "div" }, { id: "b", tag: "div", size: { height: { keyword: "auto" } } }]);
    store().setElementsSizeAxis(["a", "b"], "width", { value: 24, unit: "rem" });
    expect(node("a")?.size).toEqual({ width: { value: 24, unit: "rem" } });
    expect(node("b")?.size).toEqual({ width: { value: 24, unit: "rem" }, height: { keyword: "auto" } });
    expect(pastLength()).toBe(1);

    load([
      { id: "flow", tag: "div" },
      { id: "free", tag: "div", layoutMode: "free", children: [{ id: "f", tag: "div", freeLayout: { x: 0, y: 0, width: 50, height: 50 } }] },
    ]);
    store().setElementsSizeAxis(["flow", "f"], "width", { value: 10, unit: "rem" });
    expect(node("flow")?.size).toBeUndefined();
    expect(node("f")?.size).toBeUndefined();
    expect(store().editorNotice?.message).toMatch(/Free layout/);
    expect(pastLength()).toBe(0);
  });
});

describe("typed min/max", () => {
  it("writes property-specific forms and refuses a keyword the property doesn't accept", () => {
    load([{ id: "a", tag: "div", sizeConstraints: { minHeight: 12 } }]);
    store().setElementsTypedSizeConstraint(["a"], "maxWidth", { keyword: "none" });
    store().setElementsTypedSizeConstraint(["a"], "minWidth", { keyword: "min-content" });
    expect(node("a")?.sizeConstraints).toEqual({ minHeight: 12, maxWidth: { keyword: "none" }, minWidth: { keyword: "min-content" } });
    expect(pastLength()).toBe(2);
    // min-* has no `none`; max-* has no `auto`.
    store().setElementsTypedSizeConstraint(["a"], "minWidth", { keyword: "none" });
    store().setElementsTypedSizeConstraint(["a"], "maxHeight", { keyword: "auto" });
    store().setElementsTypedSizeConstraint(["a"], "maxHeight", -5);
    expect(node("a")?.sizeConstraints).toEqual({ minHeight: 12, maxWidth: { keyword: "none" }, minWidth: { keyword: "min-content" } });
    expect(pastLength()).toBe(2);
  });

  it("keeps a Free child's limits px (Free resizing reads px only)", () => {
    load([{ id: "free", tag: "div", layoutMode: "free", children: [{ id: "f", tag: "div", freeLayout: { x: 0, y: 0, width: 50, height: 50 } }] }]);
    store().setElementsTypedSizeConstraint(["f"], "maxWidth", { value: 50, unit: "%" });
    expect(node("f")?.sizeConstraints).toBeUndefined();
    store().setElementsTypedSizeConstraint(["f"], "maxWidth", { value: 80, unit: "px" });
    expect(node("f")?.sizeConstraints).toEqual({ maxWidth: { value: 80, unit: "px" } });
  });
});

describe("logical sizes and insets", () => {
  it("validates a logical size per field, keeps legacy values readable, and writes typed forms", () => {
    load([{ id: "a", tag: "div", logicalSize: { blockSize: { value: 3, unit: "em" } } }]);
    store().setElementsSettings(["a"], "logicalSizeField", { field: "inlineSize", value: { keyword: "fit-content" } });
    store().setElementsSettings(["a"], "logicalSizeField", { field: "maxBlockSize", value: { value: 50, unit: "svh" } });
    expect(node("a")?.logicalSize).toEqual({ blockSize: { value: 3, unit: "em" }, inlineSize: { keyword: "fit-content" }, maxBlockSize: { value: 50, unit: "svh" } });
    store().setElementsSettings(["a"], "logicalSizeField", { field: "minInlineSize", value: { keyword: "none" } });
    store().setElementsSettings(["a"], "logicalSizeField", { field: "inlineSize", value: { value: -3, unit: "px" } });
    expect(node("a")?.logicalSize?.minInlineSize).toBeUndefined();
    expect(node("a")?.logicalSize?.inlineSize).toEqual({ keyword: "fit-content" });
    expect(store().editorNotice?.message).toMatch(/isn't a valid value for this logical size/);
  });

  it("writes one logical inset, keeping the physical insets and the other sides; refuses a malformed one", () => {
    load([{ id: "a", tag: "div", position: { position: "relative", top: { value: 4, unit: "px" } } }]);
    store().setElementsSettings(["a"], "logicalInsetField", { side: "inlineStart", value: { value: 10, unit: "%" } });
    store().setElementsSettings(["a"], "logicalInsetField", { side: "blockEnd", value: "auto" });
    expect(node("a")?.position).toEqual({ position: "relative", top: { value: 4, unit: "px" }, insetLogical: { inlineStart: { value: 10, unit: "%" }, blockEnd: "auto" } });
    // @ts-expect-error — malformed
    store().setElementsSettings(["a"], "logicalInsetField", { side: "blockStart", value: { value: 1, unit: "parsec" } });
    expect(node("a")?.position?.insetLogical?.blockStart).toBeUndefined();
    store().setElementsSettings(["a"], "logicalInsetField", { side: "inlineStart", value: undefined });
    store().setElementsSettings(["a"], "logicalInsetField", { side: "blockEnd", value: undefined });
    expect(node("a")?.position).toEqual({ position: "relative", top: { value: 4, unit: "px" } });
  });
});

describe("CSS clipboard (BC-11/O11) carries the Stage D values", () => {
  const MIN_COLUMNS = [{ id: "r", kind: "repeat" as const, count: "auto-fill" as const, tracks: [{ kind: "minmax" as const, min: { kind: "min" as const, lengths: [{ value: 160, unit: "px" as const }, { value: 100, unit: "%" as const }] as [{ value: number; unit: "px" }, { value: number; unit: "%" }] }, max: { kind: "fr" as const, fr: 1 } }] }];

  it("a min() track list pastes onto another grid exactly, one Undo step", () => {
    load([
      { id: "src", tag: "div", flowLayout: { display: "grid", grid: { ...DEFAULT_GRID_SETTINGS, template: { columns: MIN_COLUMNS } } }, children: [] },
      { id: "dst", tag: "div", flowLayout: { display: "grid", grid: DEFAULT_GRID_SETTINGS }, children: [] },
    ]);
    store().setSelection(["src"]);
    store().copyStyle();
    store().setSelection(["dst"]);
    const past = pastLength();
    store().pasteStyle();
    expect(node("dst")?.flowLayout?.grid?.template?.columns).toEqual(MIN_COLUMNS);
    expect(pastLength()).toBe(past + 1);
    store().undo();
    expect(node("dst")?.flowLayout?.grid?.template).toBeUndefined();
  });

  it("typed sizes, limits, logical sizes and logical insets paste Flow to Flow; the destination keeps its other fields", () => {
    load([
      {
        id: "src",
        tag: "div",
        size: { width: { value: 50, unit: "%" }, height: { keyword: "fit-content" } },
        sizeConstraints: { minWidth: { value: 10, unit: "rem" }, maxWidth: { keyword: "max-content" } },
        logicalSize: { inlineSize: { value: 12, unit: "em" } },
        position: { position: "relative", insetLogical: { inlineStart: { value: 8, unit: "px" } } },
      },
      { id: "dst", tag: "div", sizeConstraints: { maxHeight: 300 }, typography: { color: "#ff0000" } },
    ]);
    store().setSelection(["src"]);
    store().copyStyle();
    store().setSelection(["dst"]);
    store().pasteStyle();
    const pasted = node("dst");
    expect(pasted?.size).toEqual({ width: { value: 50, unit: "%" }, height: { keyword: "fit-content" } });
    expect(pasted?.sizeConstraints).toEqual({ minWidth: { value: 10, unit: "rem" }, maxWidth: { keyword: "max-content" }, maxHeight: 300 });
    expect(pasted?.logicalSize).toEqual({ inlineSize: { value: 12, unit: "em" } });
    expect(pasted?.position?.insetLogical).toEqual({ inlineStart: { value: 8, unit: "px" } });
    expect(pasted?.typography?.color).toBe("#ff0000");
  });

  it("refuses non-px typed limits onto a Free child (nothing pasted, a notice); px limits still paste", () => {
    const freeChild: EditorElementNode = { id: "f", tag: "div", freeLayout: { x: 0, y: 0, width: 40, height: 40 } };
    load([
      { id: "typed", tag: "div", sizeConstraints: { maxWidth: { value: 50, unit: "%" } } },
      { id: "px", tag: "div", sizeConstraints: { maxWidth: 120 } },
      { id: "free", tag: "div", layoutMode: "free", size: { width: { value: 400, unit: "px" }, height: { value: 300, unit: "px" } }, children: [freeChild] },
    ]);
    store().setSelection(["typed"]);
    store().copyStyle();
    store().setSelection(["f"]);
    const before = store().document;
    store().pasteStyle();
    expect(store().document).toBe(before);
    expect(store().editorNotice?.message).toBe(STYLE_PASTE_FREE_LIMITS_NOTICE);
    store().setSelection(["px"]);
    store().copyStyle();
    store().setSelection(["f"]);
    store().pasteStyle();
    expect(node("f")?.sizeConstraints).toEqual({ maxWidth: 120 });
  });
});
