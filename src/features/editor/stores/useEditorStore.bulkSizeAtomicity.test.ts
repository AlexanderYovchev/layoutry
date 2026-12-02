import { afterEach, describe, expect, it } from "vitest";
import {
  BULK_PX_SIZE_REFUSAL,
  setElementsDimensions,
} from "@/features/editor/commands/bulkCommands";
import {
  selectHasUnsavedChanges,
  useEditorStore,
} from "@/features/editor/stores/useEditorStore";
import type {
  EditorElementNode,
  ElementDimensions,
} from "@/features/editor/types/document";
import type { SizeValue } from "@/features/editor/types/sizing";
import { findNodeById } from "@/features/editor/utils/findNodeById";

/*
 * BC-17.7.A.1 (A-QA-04) — ordinary bulk Width/Height is all or nothing
 * (BC-10): when any selected element holds a size the px editing must not
 * overwrite (relative unit, keyword, single axis — OD-4 is BC-17.7.D), the
 * whole operation is refused: no element changes, no history entry, no
 * dirty flag, the Redo stack survives, and a notice explains why. Reset
 * (undefined) is not a px write and applies to every target. The CSS
 * clipboard keeps its own compatibility-skipping contract (BC-11) and is
 * not covered here. No Inspector control writes bulk Width/Height (since
 * 1.15.2), so the store action and the command are the reachable paths.
 */

const initialState = useEditorStore.getState();
const store = () => useEditorStore.getState();
afterEach(() => useEditorStore.setState(initialState, true));

const px = (value: number): SizeValue => ({ value, unit: "px" });
const sized = (
  id: string,
  width?: SizeValue,
  height?: SizeValue,
  extra: Partial<EditorElementNode> = {},
): EditorElementNode => ({
  id,
  tag: "div",
  children: [],
  ...(width || height
    ? { size: { ...(width ? { width } : {}), ...(height ? { height } : {}) } }
    : {}),
  ...extra,
});
const PAIR: ElementDimensions = {
  preferredWidth: 200,
  preferredHeight: 90,
  offsetX: 0,
  offsetY: 0,
};
const load = (children: EditorElementNode[]) =>
  store().replaceDocument({ id: "page-root", tag: "page", children });
const node = (id: string) => findNodeById(store().document, id);

/** Makes one unrelated committed edit and undoes it, so a Redo entry exists. */
function withRedoEntry() {
  store().setElementsDimensions(["other"], { ...PAIR, preferredWidth: 333 });
  store().undo();
  expect(store().future.length).toBe(1);
}

function expectRefused(ids: string[]) {
  const before = {
    document: store().document,
    past: store().past,
    future: store().future,
    dirty: selectHasUnsavedChanges(store()),
  };
  store().setElementsDimensions(ids, PAIR);
  expect(store().document).toBe(before.document);
  expect(store().past).toBe(before.past);
  expect(store().future).toBe(before.future);
  expect(selectHasUnsavedChanges(store())).toBe(before.dirty);
  expect(store().editorNotice?.message).toBe(BULK_PX_SIZE_REFUSAL);
  // The command itself is atomic too (a direct call bypassing the store and the Inspector).
  expect(setElementsDimensions(before.document, new Set(ids), PAIR)).toBe(
    before.document,
  );
}

describe("A-QA-04: ordinary bulk px sizing is atomic", () => {
  it("all selected elements px-sized (and one unsized): applied together, one history entry, exact Undo/Redo", () => {
    load([
      sized("a", px(10), px(20)),
      sized("b", px(30), px(40)),
      sized("c"),
      sized("other", px(1), px(1)),
    ]);
    const before = store().document;
    store().setElementsDimensions(["a", "b", "c"], PAIR);
    expect(store().past.length).toBe(1);
    for (const id of ["a", "b", "c"])
      expect(node(id)?.size).toEqual({ width: px(200), height: px(90) });
    const after = store().document;
    store().undo();
    expect(store().document).toBe(before);
    store().redo();
    expect(store().document).toEqual(after);
  });

  const mixes: [string, EditorElementNode][] = [
    ["a percentage size", sized("x", { value: 50, unit: "%" }, px(20))],
    ["an intrinsic keyword", sized("x", { keyword: "fit-content" }, px(20))],
    ["a single authored axis", sized("x", px(120))],
    ["a viewport-unit height", sized("x", px(120), { value: 30, unit: "dvh" })],
  ];
  for (const [label, incompatible] of mixes)
    it(`px + ${label}: refused whole, with a Redo stack kept`, () => {
      load([
        sized("a", px(10), px(20)),
        incompatible,
        sized("other", px(1), px(1)),
      ]);
      withRedoEntry();
      expectRefused(["a", "x"]);
      expect(node("a")?.size).toEqual({ width: px(10), height: px(20) });
      expect(node("x")).toEqual(incompatible);
    });

  it("parent and child selected together: refused when the child is incompatible, applied when both are px", () => {
    const child = sized("kid", { keyword: "max-content" }, px(10));
    load([
      sized("parent", px(400), px(300), { children: [child] }),
      sized("other", px(1), px(1)),
    ]);
    expectRefused(["parent", "kid"]);
    load([
      sized("parent", px(400), px(300), {
        children: [sized("kid", px(5), px(5))],
      }),
    ]);
    store().setElementsDimensions(["parent", "kid"], PAIR);
    expect(node("parent")?.size).toEqual({ width: px(200), height: px(90) });
    expect(node("kid")?.size).toEqual({ width: px(200), height: px(90) });
  });

  it("cross-container selection (Flow and Flex parents): one incompatible element refuses everything", () => {
    load([
      sized("flow-kid", px(10), px(10)),
      {
        id: "row",
        tag: "div",
        flowLayout: {
          display: "flex",
          flex: {
            direction: "row",
            wrap: "nowrap",
            justifyContent: "start",
            alignItems: "stretch",
            rowGap: 0,
            columnGap: 0,
          },
        },
        children: [sized("flex-kid", { value: 10, unit: "rem" }, px(10))],
      },
      sized("other", px(1), px(1)),
    ]);
    expectRefused(["flow-kid", "flex-kid"]);
  });

  it("a protected target refuses the whole edit with the protection notice (existing contract kept)", () => {
    load([
      sized("free", px(10), px(10)),
      {
        id: "locked",
        tag: "div",
        lockChildStyles: true,
        children: [sized("inner", px(10), px(10))],
      },
    ]);
    const before = store().document;
    store().setElementsDimensions(["free", "inner"], PAIR);
    expect(store().document).toBe(before);
    expect(store().past).toHaveLength(0);
    expect(store().editorNotice?.message).not.toBe(BULK_PX_SIZE_REFUSAL);
    expect(store().editorNotice?.message).toBeTruthy();
  });

  it("Reset (undefined) is not a px write: it clears every target, saved relative values included, as one Undo step", () => {
    load([
      sized("a", px(10), px(20)),
      sized("x", { value: 50, unit: "%" }),
      sized("k", { keyword: "auto" }, px(4)),
    ]);
    const before = store().document;
    store().setElementsDimensions(["a", "x", "k"], undefined);
    for (const id of ["a", "x", "k"]) expect(node(id)?.size).toBeUndefined();
    expect(store().past.length).toBe(1);
    store().undo();
    expect(store().document).toBe(before);
  });
});
