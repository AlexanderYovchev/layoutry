import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { diffLayoutRecords, fanOutLayoutPatch, gridPresetPatch } from "@/features/editor/commands/layoutPatchCommands";
import { selectHasUnsavedChanges, useEditorStore } from "@/features/editor/stores/useEditorStore";
import type { EditorElementNode } from "@/features/editor/types/document";
import { DEFAULT_GRID_SETTINGS, type GridContainerSettings } from "@/features/editor/types/flowLayout";
import type { TrackList } from "@/features/editor/types/gridTracks";
import { clampGridChildPlacement } from "@/features/editor/utils/clampGridChildPlacement";
import { findNodeById } from "@/features/editor/utils/findNodeById";

/*
 * BC-17.7.C.1 — C-QA-02 bulk-edit integrity (per-field patches, every
 * destination validated first, one Undo step, nothing changed on refusal)
 * and C-QA-05 placement (end lines not distorted by the clamp, valid but
 * unresolved placements kept and named in the paste notice).
 */

const initialState = useEditorStore.getState();
const store = () => useEditorStore.getState();
const node = (id: string) => findNodeById(store().document, id);
const grid = (id: string) => node(id)?.flowLayout?.grid;
const settings = (extra: Partial<GridContainerSettings> = {}): GridContainerSettings => ({ ...DEFAULT_GRID_SETTINGS, ...extra });
const fr = (id: string, value = 1): TrackList[number] => ({ id, kind: "track", size: { kind: "fr", fr: value } });

/** Three grids with different templates, areas, gaps and alignment; items with different placements. */
function load() {
  const children: EditorElementNode[] = [
    {
      id: "g1",
      tag: "div",
      flowLayout: { display: "grid", grid: settings({ template: { columns: [fr("a"), fr("b", 2)], rows: [fr("r")] }, rowGap: { value: 1, unit: "rem" }, justifyItems: "center", autoFlow: { direction: "column", dense: true } }) },
      children: [{ id: "i1", tag: "div", gridChild: { columnStart: 2, columnSpan: 1, rowStart: "auto", rowSpan: 1, justifySelf: "end", order: 3 } }],
    },
    {
      id: "g2",
      tag: "div",
      flowLayout: { display: "grid", grid: settings({ columns: 3, areas: [["head", "head", "head"], ["side", "main", "main"]], columnGap: 4 }) },
      children: [{ id: "i2", tag: "div", gridChild: { area: "main", columnStart: "auto", columnSpan: 1, rowStart: "auto", rowSpan: 1 } }],
    },
    {
      id: "g3",
      tag: "div",
      flowLayout: { display: "grid", grid: settings({ columns: 4, alignContent: "end" }) },
      children: [{ id: "i3", tag: "div" }],
    },
    { id: "f1", tag: "div", flowLayout: { display: "flex", flex: { direction: "column", wrap: "wrap", justifyContent: "center", alignItems: "end", rowGap: 8, columnGap: 2 } }, children: [] },
    { id: "f2", tag: "div", flowLayout: { display: "flex" }, children: [] },
  ];
  store().replaceDocument({ id: "page-root", tag: "page", children });
}

describe("bulk Flexbox/Grid edits change only the edited field (C-QA-02)", () => {
  beforeEach(() => {
    useEditorStore.setState(initialState, true);
    load();
  });
  afterEach(() => useEditorStore.setState(initialState, true));

  it("one field on grids that differ in templates, areas, gaps and alignment: everything else is kept, one Undo step", () => {
    const before = ["g1", "g2", "g3"].map((id) => grid(id));
    const past = store().past.length;
    store().setElementsLayoutPatch(["g1", "g2", "g3"], { kind: "gridContainer", patch: { set: { alignItems: "center" } } });
    expect(store().past.length).toBe(past + 1);
    ["g1", "g2", "g3"].forEach((id, index) => expect(grid(id)).toEqual({ ...before[index], alignItems: "center" }));
    store().undo();
    ["g1", "g2", "g3"].forEach((id, index) => expect(grid(id)).toEqual(before[index]));
  });

  it("removing a field, a per-axis template edit and auto-flow parts merge into each grid's own record", () => {
    store().setElementsLayoutPatch(["g1", "g3"], { kind: "gridContainer", patch: { remove: ["alignContent", "justifyItems"] } });
    expect(grid("g1")).not.toHaveProperty("justifyItems");
    expect(grid("g3")).not.toHaveProperty("alignContent");
    // Column tracks only: g1 keeps its typed rows.
    store().setElementsLayoutPatch(["g1", "g2"], { kind: "gridContainer", patch: { set: { columns: 2, template: { columns: undefined } } } });
    expect(grid("g1")?.template).toEqual({ rows: [fr("r")] });
    expect(grid("g2")?.areas?.[0]).toEqual(["head", "head", "head"]);
    // Dense only: each grid keeps its own direction.
    store().setElementsLayoutPatch(["g1", "g3"], { kind: "gridContainer", patch: { set: { autoFlow: { dense: undefined } } } });
    expect(grid("g1")?.autoFlow).toEqual({ direction: "column" });
    expect(grid("g3")?.autoFlow).toEqual({ direction: "row" });
  });

  it("an explicit preset replaces only the track structure on each grid", () => {
    store().setElementsLayoutPatch(["g1", "g2"], { kind: "gridContainer", patch: gridPresetPatch("sidebar") });
    expect(grid("g1")).toMatchObject({ rowGap: { value: 1, unit: "rem" }, justifyItems: "center", autoFlow: { direction: "column", dense: true } });
    expect(grid("g1")?.template?.rows).toBeUndefined();
    expect(grid("g2")?.areas).toBeUndefined();
    expect(grid("g2")?.columnGap).toBe(4);
  });

  it("every destination is validated first: one invalid result refuses the whole edit (document, history, redo, dirty unchanged)", () => {
    // Make a redo entry and a dirty document first.
    store().setElementsLayoutPatch(["g3"], { kind: "gridContainer", patch: { set: { justifyContent: "center" } } });
    store().undo();
    const state = store();
    const snapshot = { document: state.document, past: state.past, future: state.future, dirty: selectHasUnsavedChanges(state) };
    expect(snapshot.future.length).toBeGreaterThan(0);
    // g2 has areas; subgrid columns on g1 and a template on g2 would be fine — but a template entry with fr inside auto-fill is invalid for both.
    store().setElementsLayoutPatch(["g1", "g2"], {
      kind: "gridContainer",
      patch: { set: { template: { columns: [{ id: "x", kind: "repeat", count: "auto-fill", tracks: [{ kind: "fr", fr: 1 }] }] } } },
    });
    expect(store().document).toBe(snapshot.document);
    expect(store().past).toBe(snapshot.past);
    expect(store().future).toBe(snapshot.future);
    expect(selectHasUnsavedChanges(store())).toBe(snapshot.dirty);
    expect(store().editorNotice?.message).toMatch(/Grid layout setting isn't valid.*Nothing changed/);
  });

  it("a destination-specific conflict refuses the edit: subgrid columns beside g1's own column template", () => {
    const before = store().document;
    // g1 keeps its typed column tracks (the patch doesn't remove them): subgrid + template on one axis is invalid there only.
    store().setElementsLayoutPatch(["g2", "g1"], { kind: "gridContainer", patch: { set: { subgrid: { columns: true } } } });
    expect(store().document).toBe(before);
  });

  it("flex containers with different records: one field", () => {
    store().setElementsLayoutPatch(["f1", "f2"], { kind: "flexContainer", patch: { set: { alignContent: "center" } } });
    expect(node("f1")?.flowLayout?.flex).toEqual({ direction: "column", wrap: "wrap", justifyContent: "center", alignItems: "end", rowGap: 8, columnGap: 2, alignContent: "center" });
    expect(node("f2")?.flowLayout?.flex?.direction).toBe("row");
  });

  it("items with different placements: self alignment only; each is still clamped to its own grid", () => {
    store().setElementsLayoutPatch(["i1", "i2", "i3"], { kind: "gridChild", patch: { set: { alignSelf: "center" } } });
    expect(node("i1")?.gridChild).toEqual({ columnStart: 2, columnSpan: 1, rowStart: "auto", rowSpan: 1, justifySelf: "end", order: 3, alignSelf: "center" });
    expect(node("i2")?.gridChild).toMatchObject({ area: "main", alignSelf: "center" });
    expect(node("i3")?.gridChild).toEqual({ columnStart: "auto", columnSpan: 1, rowStart: "auto", rowSpan: 1, alignSelf: "center" });
    // Removing the only extension field returns i3's record to absent (as the single-element section does).
    store().setElementsLayoutPatch(["i3"], { kind: "gridChild", patch: { remove: ["alignSelf"] } });
    expect(node("i3")?.gridChild).toBeUndefined();
  });
});

describe("fanned-out sections write the changed fields only (C-QA-02 / D6)", () => {
  beforeEach(() => useEditorStore.setState(initialState, true));
  afterEach(() => useEditorStore.setState(initialState, true));

  it("a preset count and the equal typed list keep their own representation when another field is edited", () => {
    const typed: TrackList = [{ id: "keep-me", kind: "repeat", count: 3, tracks: [{ kind: "minmax", min: { kind: "length", length: { value: 0, unit: "px" } }, max: { kind: "fr", fr: 1 } }] }];
    store().replaceDocument({
      id: "page-root",
      tag: "page",
      children: [
        { id: "shown", tag: "div", flowLayout: { display: "grid", grid: settings({ columns: 3 }) }, children: [] },
        { id: "other", tag: "div", flowLayout: { display: "grid", grid: settings({ template: { columns: typed } }) }, children: [] },
      ],
    });
    const shown = grid("shown");
    if (!shown) throw new Error("no grid");
    // What InspectorLayoutSection computes from the shown element for a gap edit.
    store().setElementsSettings(["shown", "other"], "gridContainer", { ...shown, rowGap: 24 }, { fanOutFrom: "shown" });
    // The other grid's own typed list (its entry ids and repeat form) is kept, not replaced by the shown preset.
    expect(grid("other")?.template?.columns).toEqual(typed);
    expect(grid("other")?.columns).toBe(DEFAULT_GRID_SETTINGS.columns);
    expect(grid("other")?.rowGap).toBe(24);
    expect(grid("shown")).toEqual({ ...shown, rowGap: 24 });
  });

  it("the diff lists changed fields and changed axes only", () => {
    const current = settings({ template: { columns: [fr("a")], rows: [fr("b")] }, justifyItems: "center" });
    const next: GridContainerSettings = { ...current, template: { columns: [fr("a", 2)], rows: [fr("b")] } };
    delete next.justifyItems;
    expect(diffLayoutRecords(current, next)).toEqual({ set: { template: { columns: [fr("a", 2)] } }, remove: ["justifyItems"] });
  });

  it("a section reset (record removal) and non-layout keys keep the regular path", () => {
    const root: EditorElementNode = { id: "page-root", tag: "page", children: [{ id: "x", tag: "div", gridChild: { columnStart: 1, columnSpan: 1, rowStart: 1, rowSpan: 1 } }] };
    expect(fanOutLayoutPatch(root, "x", "gridChild", undefined)).toBeNull();
    expect(fanOutLayoutPatch(root, "x", "typography", {})).toBeNull();
  });
});

describe("placement: end lines and valid unresolved placements (C-QA-05)", () => {
  beforeEach(() => useEditorStore.setState(initialState, true));
  afterEach(() => useEditorStore.setState(initialState, true));

  it("an axis placed by an end line keeps its start line (no distorted span)", () => {
    const item = { columnStart: 4, columnSpan: 1, columnEnd: 5, rowStart: 3, rowSpan: 1 } as const;
    expect(clampGridChildPlacement(item, settings({ columns: 2, rows: 2 }))).toEqual({ ...item, rowStart: 2 });
    // Without an end line the legacy preset clamp is unchanged.
    expect(clampGridChildPlacement({ columnStart: 4, columnSpan: 3, rowStart: "auto", rowSpan: 1 }, settings({ columns: 2 }))).toMatchObject({ columnStart: 2, columnSpan: 2 });
  });

  it("pasting an end-line placement into a smaller legacy grid keeps the lines (the browser adds implicit tracks)", () => {
    store().replaceDocument({
      id: "page-root",
      tag: "page",
      children: [
        { id: "big", tag: "div", flowLayout: { display: "grid", grid: settings({ columns: 4 }) }, children: [{ id: "src", tag: "div", gridChild: { columnStart: 3, columnSpan: 1, columnEnd: 5, rowStart: "auto", rowSpan: 1 } }] },
        { id: "small", tag: "div", flowLayout: { display: "grid", grid: settings({ columns: 2 }) }, children: [{ id: "dst", tag: "div" }] },
      ],
    });
    store().setSelection(["src"]);
    store().copyStyle();
    store().setSelection(["dst"]);
    const past = store().past.length;
    store().pasteStyle();
    expect(node("dst")?.gridChild).toMatchObject({ columnStart: 3, columnEnd: 5 });
    expect(store().past.length).toBe(past + 1);
  });

  it("a named area the destination grid doesn't define is kept and named in the notice; subgrid outside a Grid is kept, inactive, and named", () => {
    store().replaceDocument({
      id: "page-root",
      tag: "page",
      children: [
        {
          id: "areas",
          tag: "div",
          flowLayout: { display: "grid", grid: settings({ areas: [["main", "side"]] }) },
          children: [
            { id: "src", tag: "div", gridChild: { area: "main", columnStart: "auto", columnSpan: 1, rowStart: "auto", rowSpan: 1 } },
            {
              id: "sub",
              tag: "div",
              typography: { color: "#ff0000" },
              flowLayout: { display: "grid", grid: settings({ subgrid: { columns: true } }) },
              children: [],
            },
          ],
        },
        { id: "plain", tag: "div", flowLayout: { display: "grid", grid: settings() }, children: [{ id: "dst", tag: "div", typography: { color: "#00ff00" } }] },
        { id: "block", tag: "div", children: [{ id: "dst2", tag: "div", children: [] }] },
      ],
    });
    store().setSelection(["src"]);
    store().copyStyle();
    store().setSelection(["dst"]);
    store().pasteStyle();
    expect(node("dst")?.gridChild?.area).toBe("main");
    // Unrelated authored styling the clipboard doesn't carry stays.
    expect(node("dst")?.typography?.color).toBe("#00ff00");
    expect(store().editorNotice?.message).toMatch(/names a grid area its grid doesn't define \("main"\)/);
    // C.1.1 (C1-QA-04): no exact location is promised (the browser may create implicit lines/tracks); the name is kept.
    expect(store().editorNotice?.message).toMatch(/names are kept; until the grid defines them, the browser may place these elements in implicit tracks it creates/);
    expect(store().editorNotice?.message).not.toMatch(/after the grid's explicit tracks/);

    store().setSelection(["sub"]);
    store().copyStyleSection("layout");
    store().setSelection(["dst2"]);
    store().pasteStyleSection("layout");
    expect(node("dst2")?.flowLayout?.grid?.subgrid).toEqual({ columns: true });
    expect(store().editorNotice?.message).toMatch(/Subgrid on 1 container stays inactive until its parent is a Grid/);
  });

  it("direct, bulk and clipboard writes refuse the same invalid record", () => {
    store().replaceDocument({ id: "page-root", tag: "page", children: [{ id: "g", tag: "div", flowLayout: { display: "grid", grid: settings() }, children: [{ id: "c", tag: "div" }] }] });
    const before = store().document;
    const invalid = { columnStart: 1, columnSpan: 2, columnEnd: 3, rowStart: "auto" as const, rowSpan: 1 };
    store().setGridChildSettings("c", invalid);
    store().setElementsSettings(["c"], "gridChild", invalid);
    store().setElementsLayoutPatch(["c"], { kind: "gridChild", patch: { set: { columnSpan: 2, columnEnd: 3 } } });
    expect(store().document).toBe(before);
  });
});

/*
 * BC-17.7.C.1.1 (C1-QA-02) — an explicitly chosen value reaches every
 * destination even when the primary (shown) element already has it. The
 * fan-out used to diff against the primary only, so choosing the primary's
 * current value while another element differed changed nothing.
 */
describe("explicitly choosing the primary's existing value reaches every element (C1-QA-02)", () => {
  const typed: TrackList = [{ id: "own", kind: "repeat", count: 3, tracks: [{ kind: "fr", fr: 1 }] }];
  beforeEach(() => {
    useEditorStore.setState(initialState, true);
    store().replaceDocument({
      id: "page-root",
      tag: "page",
      children: [
        { id: "a", tag: "div", flowLayout: { display: "grid", grid: settings({ columns: 3, justifyItems: "center" }) }, children: [] },
        { id: "b", tag: "div", flowLayout: { display: "grid", grid: settings({ template: { columns: typed }, justifyItems: "end", rowGap: 12 }) }, children: [] },
      ],
    });
  });
  afterEach(() => useEditorStore.setState(initialState, true));

  const shownGrid = () => {
    const shown = grid("a");
    if (!shown) throw new Error("no grid");
    return shown;
  };

  it("a preset count equal to the primary's replaces the other grid's typed axis (one Undo step, Redo restores)", () => {
    const before = { a: grid("a"), b: grid("b") };
    const past = store().past.length;
    // The Columns "3" option on the primary, which already uses 3: the primary record does not change.
    store().setElementsSettings(["a", "b"], "gridContainer", { ...shownGrid(), columns: 3 }, { fanOutFrom: "a", touched: ["columns", "template.columns"] });
    expect(grid("a")).toEqual(before.a);
    expect(grid("b")?.template).toBeUndefined();
    expect(grid("b")).toMatchObject({ columns: 3, justifyItems: "end", rowGap: 12 });
    expect(store().past.length).toBe(past + 1);
    expect(selectHasUnsavedChanges(store())).toBe(true);
    store().undo();
    expect(grid("b")).toEqual(before.b);
    store().redo();
    expect(grid("b")?.template).toBeUndefined();
    expect(grid("b")?.columns).toBe(3);
  });

  it("the primary's alignment, chosen again, is written to the element that differs; nothing else is copied", () => {
    store().setElementsSettings(["a", "b"], "gridContainer", { ...shownGrid() }, { fanOutFrom: "a", touched: ["justifyItems"] });
    expect(grid("b")).toEqual({ ...settings({ template: { columns: typed }, rowGap: 12 }), justifyItems: "center" });
  });

  it("Default chosen while the primary has no value removes the other element's value", () => {
    store().setElementsLayoutPatch(["a"], { kind: "gridContainer", patch: { remove: ["justifyItems"] } });
    expect(grid("a")).not.toHaveProperty("justifyItems");
    // Default on the primary, which already has no value: the record is unchanged, the removal still reaches b.
    store().setElementsSettings(["a", "b"], "gridContainer", shownGrid(), { fanOutFrom: "a", touched: ["justifyItems"] });
    expect(grid("a")).not.toHaveProperty("justifyItems");
    expect(grid("b")).not.toHaveProperty("justifyItems");
  });

  it("without the touched field the old diff-only behaviour stays (untouched fields are never copied)", () => {
    store().setElementsSettings(["a", "b"], "gridContainer", { ...shownGrid() }, { fanOutFrom: "a" });
    expect(grid("b")?.justifyItems).toBe("end");
    expect(grid("b")?.template?.columns).toEqual(typed);
  });

  it("an explicit write that is invalid on one destination refuses the whole edit (document, history, redo and dirty kept)", () => {
    store().replaceDocument({
      id: "page-root",
      tag: "page",
      children: [
        {
          id: "parent",
          tag: "div",
          flowLayout: { display: "grid", grid: settings({ columns: 2 }) },
          children: [
            { id: "a", tag: "div", flowLayout: { display: "grid", grid: settings({ template: { columns: [fr("x")] } }) }, children: [] },
            { id: "b", tag: "div", flowLayout: { display: "grid", grid: settings({ subgrid: { columns: true } }) }, children: [] },
          ],
        },
      ],
    });
    store().setElementsLayoutPatch(["parent"], { kind: "gridContainer", patch: { set: { rowGap: 3 } } });
    store().undo();
    const state = store();
    const snapshot = { document: state.document, past: state.past, future: state.future, dirty: selectHasUnsavedChanges(state) };
    expect(snapshot.future.length).toBeGreaterThan(0);
    // The primary's own column tracks, written explicitly: b subgrids its columns, so a template there is invalid.
    store().setElementsSettings(["a", "b"], "gridContainer", shownGrid(), { fanOutFrom: "a", touched: ["template.columns"] });
    expect(store().document).toBe(snapshot.document);
    expect(store().past).toBe(snapshot.past);
    expect(store().future).toBe(snapshot.future);
    expect(selectHasUnsavedChanges(store())).toBe(snapshot.dirty);
    expect(store().editorNotice?.message).toMatch(/Nothing changed/);
  });

  it("the bulk patch path: setting the value one element already has still reaches the others (one Undo step)", () => {
    const past = store().past.length;
    store().setElementsLayoutPatch(["a", "b"], { kind: "gridContainer", patch: { set: { justifyItems: "center" } } });
    expect(grid("b")?.justifyItems).toBe("center");
    expect(grid("a")?.justifyItems).toBe("center");
    expect(store().past.length).toBe(past + 1);
  });
});
