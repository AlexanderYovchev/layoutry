import { afterEach, describe, expect, it } from "vitest";
import { stateResizeHint } from "@/features/editor/commands/stateStylingCommands";
import { selectActiveLiveGesture, useEditorStore } from "@/features/editor/stores/useEditorStore";
import type { EditorElementNode } from "@/features/editor/types/document";
import type { StyleCondition } from "@/features/editor/types/styleRules";
import { findNodeById } from "@/features/editor/utils/findNodeById";

/*
 * BC-17.7.E — the store boundary for conditional sizing and layout:
 * typed sizes per state (the D conditional-size notice is lifted), Flex /
 * Grid container and item writes as partial rule records (single, fanned
 * out with "touched", live), condition-aware field resets, OD-1 Option C
 * (every resize entry point refuses in a state, moves stay allowed), E-R1
 * (element properties never land on Default from a state), clipboard
 * capture/paste of the new groups, and one Undo step per operation.
 */

const initialState = useEditorStore.getState();
const store = () => useEditorStore.getState();
afterEach(() => useEditorStore.setState(initialState, true));

const HOVER: StyleCondition = { self: ["hover"] };
const flex = { direction: "row" as const, wrap: "nowrap" as const, justifyContent: "start" as const, alignItems: "stretch" as const, rowGap: 0, columnGap: 0 };

function fixture(): EditorElementNode {
  return {
    id: "page-root",
    tag: "page",
    children: [
      {
        id: "row",
        tag: "div",
        flowLayout: { display: "flex", flex },
        children: [
          { id: "a", tag: "div", children: [], flexChild: { grow: 1, shrink: 1, basis: "auto", alignSelf: "auto" } },
          { id: "b", tag: "div", children: [] },
        ],
      },
      {
        id: "free",
        tag: "div",
        layoutMode: "free",
        children: [{ id: "kid", tag: "div", children: [], freeLayout: { x: 10, y: 10, width: 50, height: 40 } }],
      },
    ],
  };
}
function select(ids: string[], condition: StyleCondition | null = HOVER) {
  useEditorStore.setState({ selection: { ids, primaryId: ids.at(-1) } });
  if (condition) store().setStylingCondition(condition);
}
const node = (id: string) => findNodeById(store().document, id);
const hoverGroups = (id: string) => node(id)?.styleRules?.find((rule) => rule.condition.self?.[0] === "hover")?.groups;

describe("conditional Width / Height / aspect ratio", () => {
  it("a typed size is stored per state (the Stage D notice is lifted), Default untouched, one Undo step", () => {
    store().replaceDocument(fixture());
    select(["a", "b"]);
    const past = store().past.length;
    store().setElementsSizeAxis(["a", "b"], "width", { value: 50, unit: "%" });
    expect(hoverGroups("a")?.size).toEqual({ width: { value: 50, unit: "%" } });
    expect(hoverGroups("b")?.size).toEqual({ width: { value: 50, unit: "%" } });
    expect(node("a")?.size).toBeUndefined();
    expect(store().past).toHaveLength(past + 1);
    store().undo();
    expect(node("a")?.styleRules).toBeUndefined();
  });

  it("a keyword aspect ratio and typed limits are stored per state; a Free child is refused atomically", () => {
    store().replaceDocument(fixture());
    select(["a"]);
    store().setElementsAspectRatio(["a"], { mode: "ratio", width: 4, height: 3 });
    store().setElementsTypedSizeConstraint(["a"], "maxWidth", { keyword: "fit-content" });
    expect(hoverGroups("a")).toMatchObject({ aspectRatio: { mode: "ratio", width: 4, height: 3 }, sizeConstraints: { maxWidth: { keyword: "fit-content" } } });
    select(["a", "kid"]);
    const before = store().document;
    store().setElementsSizeAxis(["a", "kid"], "width", { value: 20, unit: "px" });
    expect(store().document).toBe(before);
    expect(store().editorNotice?.message).toMatch(/Free/);
  });
});

describe("conditional Flex / Grid container and item", () => {
  it("a single Flex container write keeps only the changed field; display switching is refused", () => {
    store().replaceDocument(fixture());
    select(["row"]);
    store().setFlexContainerSettings("row", { ...flex, direction: "column" }, ["direction"]);
    expect(hoverGroups("row")).toEqual({ flowLayout: { flex: { direction: "column" } } });
    expect(node("row")?.flowLayout?.flex?.direction).toBe("row");
    const before = store().document;
    store().setFlowDisplayMode("row", "grid");
    expect(store().document).toBe(before);
    expect(store().editorNotice?.message).toMatch(/Default/);
  });

  it("C.1.1 touched: choosing the value the shown element already has still records it in the state of every element", () => {
    store().replaceDocument(fixture());
    select(["a", "b"]);
    // grow 1 is a's Default value; the fan-out from "a" writes it on both.
    store().setElementsSettings(["a", "b"], "flexChild", { grow: 1, shrink: 1, basis: "auto", alignSelf: "auto" }, { fanOutFrom: "a", touched: ["grow"] });
    expect(hoverGroups("a")?.flexChild).toEqual({ grow: 1 });
    expect(hoverGroups("b")?.flexChild).toEqual({ grow: 1 });
    expect(node("b")?.flexChild).toBeUndefined();
  });

  it("a field reset removes the state's own value (it follows Default again); Reset flex item removes the record", () => {
    store().replaceDocument(fixture());
    select(["a"]);
    store().setFlexChildSettings("a", { grow: 3, shrink: 0, basis: "auto", alignSelf: "auto" }, ["grow", "shrink"]);
    expect(hoverGroups("a")?.flexChild).toEqual({ grow: 3, shrink: 0 });
    const past = store().past.length;
    store().resetStateLayoutFields(["a"], "flexChild", ["grow"]);
    expect(hoverGroups("a")?.flexChild).toEqual({ shrink: 0 });
    expect(store().past).toHaveLength(past + 1);
    store().setFlexChildSettings("a", undefined);
    expect(node("a")?.styleRules).toBeUndefined();
    expect(node("a")?.flexChild).toEqual({ grow: 1, shrink: 1, basis: "auto", alignSelf: "auto" });
  });

  it("a live gap drag in a state writes the rule as a style-rule slice; cancelling restores exactly", () => {
    store().replaceDocument(fixture());
    select(["row"]);
    const before = store().document;
    store().beginTransaction();
    store().setFlexContainerSettingsLive("row", { ...flex, rowGap: 12, columnGap: 12 });
    expect(selectActiveLiveGesture(store())?.slices).toEqual({ row: "style-rule" });
    expect(hoverGroups("row")?.flowLayout?.flex).toEqual({ rowGap: 12, columnGap: 12 });
    expect(node("row")?.flowLayout?.flex?.rowGap).toBe(0);
    store().restoreLiveBackgrounds();
    store().cancelTransaction();
    expect(store().document).toBe(before);
  });
});

describe("OD-1 Option C: canvas resize is Default-only", () => {
  it("every resize entry point refuses in a state with the hint; nothing changes", () => {
    store().replaceDocument(fixture());
    select(["a"]);
    const before = store().document;
    store().beginResizeTransaction();
    store().resizeElementAxes("a", { width: { field: "width", value: { value: 80, unit: "px" } }, offset: { x: 0, y: 0 } });
    store().resizeElement("a", { preferredWidth: 80, preferredHeight: 40, offsetX: 0, offsetY: 0 });
    store().cancelResizeTransaction();
    expect(store().document).toBe(before);
    expect(store().editorNotice?.message).toBe(stateResizeHint(HOVER));
    expect(store().editorNotice?.message).toBe("Resize in Default, or set Hover size in the Inspector.");
  });

  it("a Free child can still MOVE in a state; resizing it (or its container) is refused", () => {
    store().replaceDocument(fixture());
    select(["kid"]);
    store().setFreeChildGeometry("kid", { x: 20, y: 15, width: 50, height: 40 });
    expect(node("kid")?.freeLayout).toEqual({ x: 20, y: 15, width: 50, height: 40 });
    const moved = store().document;
    store().setFreeChildGeometry("kid", { x: 20, y: 15, width: 60, height: 40 });
    store().setFreeChildGeometryLive("kid", { x: 20, y: 15, width: 70, height: 40 });
    expect(store().document).toBe(moved);
    select(["free"]);
    store().applyFreeContainerChildGeometriesLive("free", { dimensions: { preferredWidth: 300, preferredHeight: 200, offsetX: 0, offsetY: 0 } }, {});
    expect(store().document).toBe(moved);
  });

  it("back in Default, resizing works again", () => {
    store().replaceDocument(fixture());
    select(["a"], null);
    store().beginResizeTransaction();
    store().resizeElement("a", { preferredWidth: 80, preferredHeight: 40, offsetX: 0, offsetY: 0 });
    store().commitResizeTransaction();
    expect(node("a")?.size).toBeDefined();
  });
});

describe("E-R1: element properties never land on Default from a state", () => {
  it("the resize lock and the Free child resize policy are refused in a state", () => {
    store().replaceDocument(fixture());
    select(["a"]);
    const before = store().document;
    store().setAspectRatioLocked("a", true);
    expect(store().document).toBe(before);
    select(["free"]);
    store().setChildResizePolicy("free", "clamp");
    expect(store().document).toBe(before);
    expect(store().editorNotice?.message).toMatch(/per state/);
  });
});

describe("E-R2: clipboard and resets of the new groups in a state", () => {
  it("Copy Size / Layout in Hover carries the state's width and Flex settings; Paste in another element's Hover stores them as its own", () => {
    store().replaceDocument(fixture());
    select(["row"]);
    store().setFlexContainerSettings("row", { ...flex, justifyContent: "center" }, ["justifyContent"]);
    store().setElementsSizeAxis(["row"], "width", { value: 20, unit: "rem" });
    store().copyStyleSection("layout");
    expect(store().styleClipboard?.groups.layout).toMatchObject({ mode: "flow", flowLayout: { display: "flex", flex: { justifyContent: "center" } } });
    store().copyStyleSection("size");
    expect(store().styleClipboard?.groups.size?.flowSize).toEqual({ width: { value: 20, unit: "rem" } });
    select(["a"]);
    store().pasteStyleSection("size");
    expect(hoverGroups("a")?.size).toEqual({ width: { value: 20, unit: "rem" } });
    expect(node("a")?.size).toBeUndefined();
  });

  it("a section reset of Size in Hover removes the state's width and aspect ratio, nothing else", () => {
    store().replaceDocument(fixture());
    select(["a"]);
    store().setElementsSizeAxis(["a"], "width", { value: 50, unit: "%" });
    store().setElementsAspectRatio(["a"], { mode: "ratio", width: 1, height: 1 });
    store().setElementBackground("a", { color: "#ff0000" });
    store().resetStyling(["a"], { kind: "groups", groups: ["size"], condition: HOVER });
    expect(hoverGroups("a")).toEqual({ background: { color: "#ff0000" } });
  });
});
