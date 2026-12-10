import { afterEach, describe, expect, it } from "vitest";
import { cascadeGridChild } from "@/features/editor/commands/ruleLayoutRecords";
import { canCopyStyleSection, useEditorStore } from "@/features/editor/stores/useEditorStore";
import type { EditorElementNode } from "@/features/editor/types/document";
import type { StyleCondition } from "@/features/editor/types/styleRules";
import { findNodeById } from "@/features/editor/utils/findNodeById";

/*
 * BC-17.7.E.1 — store corrections for conditional sizing and layout.
 * E-QA-02 (supersedes E-D6): the CSS clipboard keeps a state's AUTHORED
 * fields — explicit values equal to Default stay authored, fields the state
 * never set stay absent — on every path (state section copy, whole-element
 * copy with its rules), single and multi-selection, one Undo step.
 */

const initialState = useEditorStore.getState();
const store = () => useEditorStore.getState();
afterEach(() => useEditorStore.setState(initialState, true));

const HOVER: StyleCondition = { self: ["hover"] };
const ACTIVE: StyleCondition = { self: ["active"] };
const flex = { direction: "row" as const, wrap: "nowrap" as const, justifyContent: "start" as const, alignItems: "stretch" as const, rowGap: 0, columnGap: 0 };
const px = (value: number) => ({ value, unit: "px" as const });

/** A Flex container, Default width 200px, with a Hover rule widening it to 320px. */
const box = (id: string, extra: Partial<EditorElementNode> = {}): EditorElementNode => ({
  id,
  tag: "div",
  children: [],
  size: { width: px(200) },
  flowLayout: { display: "flex", flex },
  styleRules: [{ id: `${id}-hover`, target: "element", condition: HOVER, groups: { size: { width: px(320) } } }],
  ...extra,
});
function fixture(): EditorElementNode {
  return {
    id: "page-root",
    tag: "page",
    children: [
      box("source"),
      box("d1"),
      box("d2"),
      { id: "grid", tag: "div", children: [], flowLayout: { display: "grid", grid: { columns: 2, rows: 1, columnGap: 0, rowGap: 0 } } },
    ],
  };
}
function select(ids: string[], condition: StyleCondition | null) {
  useEditorStore.setState({ selection: { ids, primaryId: ids.at(-1) } });
  store().setStylingCondition(condition);
}
const activeGroups = (id: string) =>
  findNodeById(store().document, id)?.styleRules?.find((rule) => rule.condition.self?.[0] === "active")?.groups;

/** Source: Active authors width 200px and justify-content start — both equal to Default. */
function authorActiveOnSource() {
  select(["source"], ACTIVE);
  store().setElementsSizeAxis(["source"], "width", px(200));
  store().setFlexContainerSettings("source", { ...flex }, ["justifyContent"]);
  expect(activeGroups("source")).toEqual({ size: { width: px(200) }, flowLayout: { flex: { justifyContent: "start" } } });
}

describe("BC-17.7.E.1 E-QA-02: the CSS clipboard keeps authored conditional fields", () => {
  it("state → state Layout: a Default-equal Flex field stays authored on every destination, one Undo step", () => {
    store().replaceDocument(fixture());
    authorActiveOnSource();
    store().copyStyleSection("layout");
    expect(store().styleClipboard?.ruleLayout).toEqual({ flowLayout: { flex: { justifyContent: "start" } } });
    select(["d1", "d2"], ACTIVE);
    const past = store().past.length;
    store().pasteStyleSection("layout");
    for (const id of ["d1", "d2"]) expect(activeGroups(id)).toEqual({ flowLayout: { flex: { justifyContent: "start" } } });
    expect(store().past).toHaveLength(past + 1);
    store().undo();
    expect(activeGroups("d1")).toBeUndefined();
    expect(activeGroups("d2")).toBeUndefined();
  });

  it("state → state Size: Active width 200px equal to Default is stored, so Active still overrides Hover's 320px", () => {
    store().replaceDocument(fixture());
    authorActiveOnSource();
    store().copyStyleSection("size");
    select(["d1", "d2"], ACTIVE);
    store().pasteStyleSection("size");
    for (const id of ["d1", "d2"]) expect(activeGroups(id)?.size).toEqual({ width: px(200) });
  });

  it("fields the state never authored are absent: a Layout copy in a state without layout fields copies nothing", () => {
    store().replaceDocument(fixture());
    select(["source"], ACTIVE);
    store().setElementsSizeAxis(["source"], "width", px(240));
    const state = store();
    expect(canCopyStyleSection(state, "layout")).toBe(false);
    store().copyStyleSection("layout");
    expect(store().styleClipboard).toBeNull();
  });

  it("only the copied fields are written: the destination's other Active fields and Default are untouched", () => {
    store().replaceDocument(fixture());
    authorActiveOnSource();
    store().copyStyleSection("layout");
    select(["d1"], ACTIVE);
    store().setFlexContainerSettings("d1", { ...flex, columnGap: 12 }, ["columnGap"]);
    store().pasteStyleSection("layout");
    expect(activeGroups("d1")?.flowLayout).toEqual({ flex: { columnGap: 12, justifyContent: "start" } });
    expect(findNodeById(store().document, "d1")?.flowLayout).toEqual({ display: "flex", flex });
  });

  it("a Layout copy from another display is still refused in a state (display is Default-only); nothing changes", () => {
    store().replaceDocument(fixture());
    authorActiveOnSource();
    store().copyStyleSection("layout");
    select(["grid"], ACTIVE);
    const before = store().document;
    store().pasteStyleSection("layout");
    expect(store().document).toBe(before);
    expect(store().editorNotice?.message).toMatch(/Default state/);
  });

  it("whole-element copy (Default → its states): the Active rule's Default-equal fields stay authored", () => {
    store().replaceDocument(fixture());
    authorActiveOnSource();
    select(["source"], null);
    store().copyStyle();
    select(["d1", "d2"], null);
    store().pasteStyle();
    for (const id of ["d1", "d2"])
      expect(activeGroups(id)).toEqual({ size: { width: px(200) }, flowLayout: { flex: { justifyContent: "start" } } });
  });
});

describe("BC-17.7.E.1 E-QA-05: grid placement ownership per axis at the store boundary", () => {
  const gridFixture = (): EditorElementNode => ({
    id: "page-root",
    tag: "page",
    children: [
      {
        id: "g",
        tag: "div",
        flowLayout: { display: "grid", grid: { columns: 3, rows: 2, columnGap: 0, rowGap: 0 } },
        children: [
          { id: "c1", tag: "div", children: [] },
          { id: "c2", tag: "div", children: [] },
          { id: "c3", tag: "span", text: "x" },
        ],
      },
    ],
  });
  const groupsIn = (id: string, atom: "hover" | "active") =>
    findNodeById(store().document, id)?.styleRules?.find((r) => r.condition.self?.[0] === atom)?.groups;
  const placed = { columnStart: "auto" as const, columnSpan: 1, rowStart: "auto" as const, rowSpan: 1 };

  it("a column edit in Hover and a row edit in Active each store their own axis; resetting the row leaves the column", () => {
    store().replaceDocument(gridFixture());
    select(["c1"], HOVER);
    store().setGridChildSettings("c1", { ...placed, columnStart: 2 }, ["columnStart"]);
    select(["c1"], ACTIVE);
    store().setGridChildSettings("c1", { ...placed, rowStart: 2 }, ["rowStart"]);
    expect(groupsIn("c1", "hover")).toEqual({ gridChild: { columnStart: 2 } });
    expect(groupsIn("c1", "active")).toEqual({ gridChild: { rowStart: 2 } });
    store().resetStateLayoutFields(["c1"], "gridChild", ["rowStart"]);
    expect(groupsIn("c1", "active")).toBeUndefined();
    expect(groupsIn("c1", "hover")).toEqual({ gridChild: { columnStart: 2 } });
  });

  it("a bulk column edit writes the column field on every element and nothing on the row axis", () => {
    store().replaceDocument(gridFixture());
    select(["c1", "c2"], HOVER);
    store().setElementsSettings(["c1", "c2"], "gridChild", { ...placed, columnSpan: 2 }, { fanOutFrom: "c2", touched: ["columnSpan"] });
    for (const id of ["c1", "c2"]) expect(groupsIn(id, "hover")).toEqual({ gridChild: { columnSpan: 2 } });
  });

  it("a Grid item copy in a state carries its own axis only; a paste keeps the destination's other axis", () => {
    store().replaceDocument(gridFixture());
    select(["c1"], HOVER);
    store().setGridChildSettings("c1", { ...placed, columnStart: 2 }, ["columnStart"]);
    store().copyStyleSection("gridChild");
    expect(store().styleClipboard?.ruleLayout).toEqual({ gridChild: { columnStart: 2 } });
    select(["c2"], HOVER);
    store().setGridChildSettings("c2", { ...placed, rowStart: 2 }, ["rowStart"]);
    store().pasteStyleSection("gridChild");
    expect(groupsIn("c2", "hover")).toEqual({ gridChild: { rowStart: 2, columnStart: 2 } });
  });
});

describe("BC-17.7.E.1 E-OD-1 Option A: a Free container's own width, height and aspect ratio stay Default-only", () => {
  const freeFixture = (): EditorElementNode => ({
    id: "page-root",
    tag: "page",
    children: [
      box("source"),
      { id: "free", tag: "div", layoutMode: "free", size: { width: px(400), height: px(300) }, children: [] },
    ],
  });

  it("a state's Width and aspect ratio writes are refused atomically with the shared reason; Default works", () => {
    store().replaceDocument(freeFixture());
    select(["source", "free"], HOVER);
    const before = store().document;
    store().setElementsSizeAxis(["source", "free"], "width", px(500));
    expect(store().document).toBe(before);
    expect(store().editorNotice?.message).toMatch(/Free-layout container keeps its children inside it with its Default size/);
    store().setElementsAspectRatio(["free"], { mode: "ratio", width: 1, height: 1 });
    expect(store().document).toBe(before);
    select(["free"], null);
    store().setElementsSizeAxis(["free"], "width", px(500));
    expect(findNodeById(store().document, "free")?.size?.width).toEqual(px(500));
  });

  it("a state Size paste onto a Free container is refused; nothing changes", () => {
    store().replaceDocument(freeFixture());
    authorActiveOnSource();
    store().copyStyleSection("size");
    select(["free"], ACTIVE);
    const before = store().document;
    store().pasteStyleSection("size");
    expect(store().document).toBe(before);
    expect(store().editorNotice?.message).toMatch(/Default size/);
  });

  it("logical sizes stay authorable in a state on a Free container (the restriction isn't widened)", () => {
    store().replaceDocument(freeFixture());
    select(["free"], HOVER);
    store().setElementsSettings(["free"], "logicalSizeField", { field: "inlineSize", value: px(320) });
    expect(findNodeById(store().document, "free")?.styleRules?.[0]?.groups.logicalSize).toEqual({ inlineSize: px(320) });
  });
});

describe("BC-17.7.E.1.1 E1-QA-02 / E1-QA-03: placement operations in a state (Inherit, Named area, Lines) at the store boundary", () => {
  const PLACEMENT = ["area", "columnStart", "columnSpan", "columnEnd", "rowStart", "rowSpan", "rowEnd"];
  const AUTO_LINES = { columnStart: "auto" as const, columnSpan: 1, rowStart: "auto" as const, rowSpan: 1 };
  const fixture = (): EditorElementNode => ({
    id: "page-root",
    tag: "page",
    children: [
      {
        id: "g",
        tag: "div",
        flowLayout: { display: "grid", grid: { columns: 3, rows: 2, columnGap: 0, rowGap: 0, areas: [["hero", "hero", "side"], ["foot", "foot", "foot"]] } },
        children: [
          { id: "c1", tag: "div", children: [], gridChild: { area: "hero", ...AUTO_LINES } },
          { id: "c2", tag: "div", children: [], gridChild: { area: "foot", ...AUTO_LINES } },
          { id: "c3", tag: "div", children: [], gridChild: { columnStart: 2, columnSpan: 1, rowStart: 1, rowSpan: 1 } },
          { id: "c4", tag: "div", children: [], gridChild: { columnStart: 3, columnSpan: 1, rowStart: 1, rowSpan: 1 } },
        ],
      },
    ],
  });
  const nodeOf = (id: string) => findNodeById(store().document, id);
  const ruleOf = (id: string, atom: "hover" | "active") => nodeOf(id)?.styleRules?.find((r) => r.condition.self?.[0] === atom)?.groups;
  /** The placement shown and compiled while Hover is active (Default with the Hover rule over it). */
  const hoverPlacement = (id: string) => cascadeGridChild(nodeOf(id)?.gridChild, ruleOf(id, "hover")?.gridChild);
  /** The Inspector's "None (lines)" write in a state: explicit automatic lines, the area removed, every placement field touched. */
  const linesOperation = (id: string) => {
    const shown = hoverPlacement(id);
    if (!shown) throw new Error("no placement");
    const next = { ...shown, ...AUTO_LINES };
    delete next.area;
    delete next.columnEnd;
    delete next.rowEnd;
    store().setGridChildSettings(id, next, PLACEMENT);
  };

  it("Lines over a Default area: the state stores explicit automatic lines and the area no longer applies; one Undo step", () => {
    store().replaceDocument(fixture());
    select(["c1"], HOVER);
    linesOperation("c1");
    expect(ruleOf("c1", "hover")).toEqual({ gridChild: AUTO_LINES });
    expect(hoverPlacement("c1")).toEqual(AUTO_LINES);
    expect(nodeOf("c1")?.gridChild?.area).toBe("hero"); // Default kept
    store().undo();
    expect(ruleOf("c1", "hover")).toBeUndefined();
  });

  it("Named area over Default lines, then Inherit (placement reset) returns to Default in one step", () => {
    store().replaceDocument(fixture());
    select(["c3"], HOVER);
    store().setGridChildSettings("c3", { area: "side", ...AUTO_LINES }, PLACEMENT);
    expect(hoverPlacement("c3")).toEqual({ area: "side", ...AUTO_LINES });
    store().resetStateLayoutFields(["c3"], "gridChild", PLACEMENT);
    expect(ruleOf("c3", "hover")).toBeUndefined();
    expect(hoverPlacement("c3")).toEqual({ columnStart: 2, columnSpan: 1, rowStart: 1, rowSpan: 1 });
    store().undo();
    expect(hoverPlacement("c3")?.area).toBe("side");
  });

  it("a start in Hover and a span in Active are stored as their own fields (nothing discarded) and compose", () => {
    store().replaceDocument(fixture());
    select(["c3"], HOVER);
    store().setGridChildSettings("c3", { columnStart: 3, columnSpan: 1, rowStart: 1, rowSpan: 1 }, ["columnStart"]);
    select(["c3"], ACTIVE);
    store().setGridChildSettings("c3", { columnStart: 2, columnSpan: 2, rowStart: 1, rowSpan: 1 }, ["columnSpan"]);
    expect(ruleOf("c3", "hover")).toEqual({ gridChild: { columnStart: 3 } });
    expect(ruleOf("c3", "active")).toEqual({ gridChild: { columnSpan: 2 } });
    const both = cascadeGridChild(cascadeGridChild(nodeOf("c3")?.gridChild, ruleOf("c3", "hover")?.gridChild), ruleOf("c3", "active")?.gridChild);
    expect(both).toMatchObject({ columnStart: 3, columnSpan: 2 });
  });

  it("pasting a state's lines onto a destination whose state places it by an area replaces that area (one Undo step)", () => {
    store().replaceDocument(fixture());
    select(["c3"], HOVER);
    store().setGridChildSettings("c3", { columnStart: 3, columnSpan: 1, rowStart: 1, rowSpan: 1 }, ["columnStart"]);
    store().copyStyleSection("gridChild");
    select(["c2"], HOVER);
    store().setGridChildSettings("c2", { area: "side", ...AUTO_LINES }, PLACEMENT);
    store().pasteStyleSection("gridChild");
    expect(ruleOf("c2", "hover")?.gridChild?.area).toBeUndefined();
    expect(hoverPlacement("c2")).toEqual({ columnStart: 3, columnSpan: 1, rowStart: "auto", rowSpan: 1 });
    store().undo();
    expect(hoverPlacement("c2")?.area).toBe("side");
  });

  it("a bulk edit in a state carries only the touched field — never a value the shown element authors in the state (E1-QA-05)", () => {
    store().replaceDocument(fixture());
    select(["c3"], HOVER);
    store().setGridChildSettings("c3", { columnStart: 3, columnSpan: 1, rowStart: 1, rowSpan: 1 }, ["columnStart"]);
    select(["c4", "c3"], HOVER);
    // Both show column 3 in Hover — c4 inherits it from Default, c3 authors it; the shared editor (c3 shown) changes Row span only.
    store().setElementsSettings(["c4", "c3"], "gridChild", { columnStart: 3, columnSpan: 1, rowStart: 1, rowSpan: 2 }, { fanOutFrom: "c3", touched: ["rowSpan"] });
    expect(ruleOf("c4", "hover")).toEqual({ gridChild: { rowSpan: 2 } });
    expect(ruleOf("c3", "hover")).toEqual({ gridChild: { columnStart: 3, rowSpan: 2 } });
  });

  it("a bulk Lines operation writes the same placement on every element atomically (one Undo step)", () => {
    store().replaceDocument(fixture());
    select(["c1", "c2"], HOVER);
    const next = { ...AUTO_LINES };
    store().setElementsSettings(["c1", "c2"], "gridChild", next, { fanOutFrom: "c2", touched: PLACEMENT });
    for (const id of ["c1", "c2"]) {
      expect(ruleOf(id, "hover")).toEqual({ gridChild: AUTO_LINES });
      expect(hoverPlacement(id)?.area).toBeUndefined();
    }
    store().undo();
    for (const id of ["c1", "c2"]) expect(ruleOf(id, "hover")).toBeUndefined();
  });
});
