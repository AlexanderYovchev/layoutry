import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { gridContainerSettingsSchema } from "@/features/editor/schemas/editorDocumentSchema";
import { selectHasUnsavedChanges, useEditorStore } from "@/features/editor/stores/useEditorStore";
import type { EditorElementNode } from "@/features/editor/types/document";
import { DEFAULT_GRID_SETTINGS, type GridContainerSettings } from "@/features/editor/types/flowLayout";
import type { TrackList, TrackSize } from "@/features/editor/types/gridTracks";
import { findNodeById } from "@/features/editor/utils/findNodeById";
import { InspectorBulkLayoutItemSection } from "@/features/inspector/components/InspectorBulkLayoutItemSection";
import { InspectorBulkLayoutSection } from "@/features/inspector/components/InspectorBulkLayoutSection";
import { InspectorLayoutSection } from "@/features/inspector/components/InspectorLayoutSection";
import type { MeasuredStyles } from "@/features/inspector/utils/effectiveCss";

/*
 * BC-17.7.C.1.1 — C1-QA-02 bulk coverage of the structured Grid/Flex
 * settings (track lists, implicit tracks, named areas, subgrid axes, grid
 * lines and spans, flex basis) and C1-QA-03 implicit-track reorder and the
 * asymmetric auto-repeat minmax grammar. Bulk rows write one per-field
 * patch on every element; Mixed structured values are replaced only after
 * the explicit action, never by silently copying the primary.
 */

const initialState = useEditorStore.getState();
const store = () => useEditorStore.getState();
const node = (id: string) => findNodeById(store().document, id);
const grid = (id: string) => node(id)?.flowLayout?.grid;
const settings = (extra: Partial<GridContainerSettings> = {}): GridContainerSettings => ({ ...DEFAULT_GRID_SETTINGS, ...extra });
const px = (value: number): TrackSize => ({ kind: "length", length: { value, unit: "px" } });
const fr = (id: string, value = 1): TrackList[number] => ({ id, kind: "track", size: { kind: "fr", fr: value } });
const group = (name: string) => screen.getByRole("group", { name });
const active = (name: string) => within(group(name)).queryAllByRole("button", { pressed: true }).map((button) => button.textContent);
const commitNumber = (name: string, value: string) => {
  const input = screen.getByRole("spinbutton", { name });
  fireEvent.change(input, { target: { value } });
  fireEvent.keyDown(input, { key: "Enter" });
};

/** The bulk Content Layout section bound to the live store (re-renders after each write, as in the app). */
function BulkGrids({ ids, parentId }: { ids: readonly string[]; parentId?: string }) {
  const document = useEditorStore((state) => state.document);
  const nodes = ids.map((id) => findNodeById(document, id)).filter((entry): entry is EditorElementNode => entry !== undefined);
  const parent = parentId ? findNodeById(document, parentId) : undefined;
  if (nodes.length === 0) return null;
  return <InspectorBulkLayoutSection nodes={nodes} parents={nodes.map(() => parent)} measured={null} actions={[]} />;
}

function load(children: EditorElementNode[]) {
  store().replaceDocument({ id: "page-root", tag: "page", children });
}

describe("bulk track lists, implicit tracks, areas and subgrid (C1-QA-02)", () => {
  afterEach(() => useEditorStore.setState(initialState, true));

  it("different column tracks: Mixed, nothing written until the explicit action; the first change replaces only the column tracks on every grid (one Undo step)", () => {
    load([
      { id: "a", tag: "div", flowLayout: { display: "grid", grid: settings({ template: { columns: [fr("a1"), fr("a2", 2)] }, rowGap: 8 }) }, children: [] },
      { id: "b", tag: "div", flowLayout: { display: "grid", grid: settings({ columns: 4, template: { rows: [fr("b-row")] }, areas: [["x", "y", "z", "w"]] }) }, children: [] },
    ]);
    const before = store().document;
    render(<BulkGrids ids={["a", "b"]} />);
    expect(screen.getByText("The grids have different column tracks.")).toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "Column tracks" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Set the same column tracks on every grid…" }));
    // Opening the editor is not an edit.
    expect(store().document).toBe(before);
    expect(screen.getByRole("note")).toHaveTextContent(/first change replaces the column tracks of every selected grid/);
    const past = store().past.length;
    fireEvent.click(screen.getByRole("button", { name: "Add column track" }));
    expect(store().past.length).toBe(past + 1);
    const columns = grid("a")?.template?.columns;
    expect(columns).toHaveLength(3);
    expect(grid("b")?.template?.columns).toEqual(columns);
    // Everything else on each grid stays.
    expect(grid("a")?.rowGap).toBe(8);
    expect(grid("b")?.template?.rows).toEqual([fr("b-row")]);
    expect(grid("b")?.areas).toEqual([["x", "y", "z", "w"]]);
    store().undo();
    expect(store().document).toEqual(before);
  });

  it("the same typed structure (different entry ids) is edited directly on every grid", () => {
    load([
      { id: "a", tag: "div", flowLayout: { display: "grid", grid: settings({ template: { columns: [fr("one"), fr("two")] } }) }, children: [] },
      { id: "b", tag: "div", flowLayout: { display: "grid", grid: settings({ template: { columns: [fr("three"), fr("four")] }, justifyItems: "end" }) }, children: [] },
    ]);
    render(<BulkGrids ids={["a", "b"]} />);
    expect(group("Column tracks")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Remove Column track 2" }));
    expect(grid("a")?.template?.columns).toHaveLength(1);
    expect(grid("b")?.template?.columns).toHaveLength(1);
    expect(grid("b")?.justifyItems).toBe("end");
  });

  it("the same preset count everywhere: converting to typed tracks is one explicit action and moves nothing", () => {
    load([
      { id: "a", tag: "div", flowLayout: { display: "grid", grid: settings({ columns: 3 }) }, children: [] },
      { id: "b", tag: "div", flowLayout: { display: "grid", grid: settings({ columns: 3, rowGap: 4 }) }, children: [] },
    ]);
    render(<BulkGrids ids={["a", "b"]} />);
    fireEvent.click(screen.getByRole("button", { name: "Customize column tracks on every grid" }));
    expect(grid("a")?.template?.columns).toHaveLength(1);
    expect(grid("a")?.template?.columns?.[0]).toMatchObject({ kind: "repeat", count: 3 });
    expect(grid("b")?.template?.columns?.[0]).toMatchObject({ kind: "repeat", count: 3 });
    expect(grid("b")?.rowGap).toBe(4);
  });

  it("a subgridded axis makes the track row unavailable (no write can be refused silently)", () => {
    load([
      {
        id: "p",
        tag: "div",
        flowLayout: { display: "grid", grid: settings({ columns: 2 }) },
        children: [
          { id: "a", tag: "div", flowLayout: { display: "grid", grid: settings({ subgrid: { columns: true } }) }, children: [] },
          { id: "b", tag: "div", flowLayout: { display: "grid", grid: settings({ template: { columns: [fr("x")] } }) }, children: [] },
        ],
      },
    ]);
    render(<BulkGrids ids={["a", "b"]} parentId="p" />);
    expect(screen.getByText(/Turn Subgrid columns off on every grid to edit their column tracks here/)).toBeInTheDocument();
  });

  it("subgrid axes: On sets that axis and drops each grid's own tracks for it; Off removes only that axis", () => {
    load([
      {
        id: "p",
        tag: "div",
        flowLayout: { display: "grid", grid: settings({ columns: 2 }) },
        children: [
          { id: "a", tag: "div", flowLayout: { display: "grid", grid: settings({ template: { columns: [fr("x")], rows: [fr("r")] } }) }, children: [] },
          { id: "b", tag: "div", flowLayout: { display: "grid", grid: settings({ subgrid: { rows: true }, columnGap: 6 }) }, children: [] },
        ],
      },
    ]);
    render(<BulkGrids ids={["a", "b"]} parentId="p" />);
    expect(active("Subgrid rows")).toEqual([]);
    fireEvent.click(within(group("Subgrid columns")).getByRole("button", { name: "On" }));
    expect(grid("a")).toMatchObject({ subgrid: { columns: true }, template: { rows: [fr("r")] } });
    expect(grid("a")?.template?.columns).toBeUndefined();
    expect(grid("b")).toMatchObject({ subgrid: { columns: true, rows: true }, columnGap: 6 });
    fireEvent.click(within(group("Subgrid columns")).getByRole("button", { name: "Off" }));
    expect(grid("a")).not.toHaveProperty("subgrid");
    expect(grid("b")?.subgrid).toEqual({ rows: true });
  });

  it("implicit tracks: Mixed → explicit replace; shared sizes are edited, reordered and removed on every grid", () => {
    load([
      { id: "a", tag: "div", flowLayout: { display: "grid", grid: settings({ autoRows: [px(10)] }) }, children: [] },
      { id: "b", tag: "div", flowLayout: { display: "grid", grid: settings({ autoRows: [px(20)], rowGap: 2 }) }, children: [] },
    ]);
    render(<BulkGrids ids={["a", "b"]} />);
    fireEvent.click(screen.getByRole("button", { name: "Set the same auto rows on every grid…" }));
    fireEvent.click(screen.getByRole("button", { name: "Add auto rows size" }));
    expect(grid("a")?.autoRows).toEqual([px(10), { kind: "keyword", keyword: "auto" }]);
    expect(grid("b")?.autoRows).toEqual([px(10), { kind: "keyword", keyword: "auto" }]);
    // Now shared: reorder applies to both, one Undo step.
    const past = store().past.length;
    fireEvent.click(screen.getByRole("button", { name: "Move auto rows 2 up" }));
    expect(store().past.length).toBe(past + 1);
    expect(grid("b")?.autoRows).toEqual([{ kind: "keyword", keyword: "auto" }, px(10)]);
    fireEvent.click(screen.getByRole("button", { name: "Remove auto rows 1" }));
    expect(grid("a")?.autoRows).toEqual([px(10)]);
    expect(grid("b")).toMatchObject({ autoRows: [px(10)], rowGap: 2 });
  });

  it("named areas: Mixed → explicit replace keeps every grid's tracks and gaps", () => {
    load([
      { id: "a", tag: "div", flowLayout: { display: "grid", grid: settings({ columns: 2, areas: [["head", "head"]] }) }, children: [] },
      { id: "b", tag: "div", flowLayout: { display: "grid", grid: settings({ columns: 3, columnGap: 9 }) }, children: [] },
    ]);
    render(<BulkGrids ids={["a", "b"]} />);
    expect(screen.getByText("The grids have different named areas.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Set the same named areas on every grid…" }));
    fireEvent.click(screen.getByRole("button", { name: "Remove area head" }));
    // The first change (head removed from the seeded 1 × 2 matrix) is written to both grids.
    expect(grid("a")?.areas).toEqual([[".", "."]]);
    expect(grid("b")?.areas).toEqual([[".", "."]]);
    expect(grid("a")?.columns).toBe(2);
    expect(grid("b")).toMatchObject({ columns: 3, columnGap: 9 });
  });

  it("a bulk structured write invalid on one grid is refused whole: document, history, redo and dirty status unchanged", () => {
    load([
      {
        id: "p",
        tag: "div",
        flowLayout: { display: "grid", grid: settings({ columns: 2 }) },
        children: [
          { id: "a", tag: "div", flowLayout: { display: "grid", grid: settings({ subgrid: { columns: true } }) }, children: [] },
          { id: "b", tag: "div", flowLayout: { display: "grid", grid: settings() }, children: [] },
        ],
      },
    ]);
    store().setElementsLayoutPatch(["b"], { kind: "gridContainer", patch: { set: { rowGap: 1 } } });
    store().undo();
    const state = store();
    const snapshot = { document: state.document, past: state.past, future: state.future, dirty: selectHasUnsavedChanges(state) };
    // A template on a subgridded axis: what a direct write of the column tracks would do to "a".
    store().setElementsLayoutPatch(["b", "a"], { kind: "gridContainer", patch: { set: { template: { columns: [fr("z")] } } } });
    expect(store().document).toBe(snapshot.document);
    expect(store().past).toBe(snapshot.past);
    expect(store().future).toBe(snapshot.future);
    expect(selectHasUnsavedChanges(store())).toBe(snapshot.dirty);
  });
});

describe("bulk grid lines and spans; bulk flex basis (C1-QA-02)", () => {
  afterEach(() => useEditorStore.setState(initialState, true));

  function loadItems() {
    load([
      {
        id: "g1",
        tag: "div",
        flowLayout: { display: "grid", grid: settings({ columns: 4, areas: [["m", "m", "n", "n"]] }) },
        children: [{ id: "i1", tag: "div", gridChild: { area: "m", columnStart: "auto", columnSpan: 1, rowStart: "auto", rowSpan: 1, order: 1 } }],
      },
      {
        id: "g2",
        tag: "div",
        flowLayout: { display: "grid", grid: settings({ columns: 4 }) },
        children: [{ id: "i2", tag: "div", gridChild: { columnStart: 2, columnSpan: 1, rowStart: "auto", rowSpan: 2, columnEnd: 4, justifySelf: "end" } }],
      },
    ]);
  }
  function Items({ measured }: { measured: MeasuredStyles | null }) {
    const document = useEditorStore((state) => state.document);
    const nodes = ["i1", "i2"].map((id) => findNodeById(document, id)).filter((entry): entry is EditorElementNode => entry !== undefined);
    if (nodes.length === 0) return null;
    return <InspectorBulkLayoutItemSection kind="grid" nodes={nodes} parents={[findNodeById(document, "g1"), findNodeById(document, "g2")]} measured={measured} actions={[]} />;
  }

  it("start line, end line and span: per-field writes with the single-selection semantics; a line takes an element out of its area", () => {
    loadItems();
    render(<Items measured={null} />);
    fireEvent.click(within(group("Column start")).getByRole("button", { name: "Fixed" }));
    commitNumber("Column start line", "3");
    expect(node("i1")?.gridChild).toEqual({ columnStart: 3, columnSpan: 1, rowStart: "auto", rowSpan: 1, order: 1 });
    expect(node("i2")?.gridChild).toEqual({ columnStart: 3, columnSpan: 1, rowStart: "auto", rowSpan: 2, columnEnd: 4, justifySelf: "end" });
    // An end line resets the span to 1 (as the single section does).
    fireEvent.click(within(group("Row end")).getByRole("button", { name: "Line" }));
    commitNumber("Row end line", "-1");
    expect(node("i1")?.gridChild).toMatchObject({ rowEnd: -1, rowSpan: 1 });
    expect(node("i2")?.gridChild).toMatchObject({ rowEnd: -1, rowSpan: 1, columnEnd: 4 });
    // Span: the span ends every element; the end line goes.
    commitNumber("Column span", "2");
    expect(node("i2")?.gridChild).not.toHaveProperty("columnEnd");
    expect(node("i2")?.gridChild).toMatchObject({ columnStart: 3, columnSpan: 2, justifySelf: "end" });
    expect(node("i1")?.gridChild).toMatchObject({ columnSpan: 2, order: 1 });
  });

  it("the effective placement: span 1 and auto compare equal opposite a line; a span against a line is Mixed", () => {
    loadItems();
    const rows: MeasuredStyles = new Map([
      ["i1", { "grid-column-start": "2", "grid-column-end": "span 1", "grid-row-start": "auto", "grid-row-end": "span 2" }],
      ["i2", { "grid-column-start": "2", "grid-column-end": "auto", "grid-row-start": "span 2", "grid-row-end": "auto" }],
    ]);
    render(<Items measured={rows} />);
    expect(active("Column start")).toEqual(["Fixed"]);
    expect(screen.getByRole("spinbutton", { name: "Column start line" })).toHaveValue(2);
    expect(active("Column end")).toEqual(["Span"]);
    expect(screen.getByRole("spinbutton", { name: "Column span" })).toHaveValue(1);
    // auto / span 2 and span 2 / auto: the same auto-placed span of 2.
    expect(active("Row start")).toEqual(["Auto"]);
    expect(screen.getByRole("spinbutton", { name: "Row span" })).toHaveValue(2);
  });

  it("flex basis: Auto / Content / a Fixed length in any unit, written as the basis only", () => {
    load([
      {
        id: "f",
        tag: "div",
        flowLayout: { display: "flex" },
        children: [
          { id: "x", tag: "div", flexChild: { grow: 2, shrink: 1, basis: "auto", alignSelf: "auto" } },
          { id: "y", tag: "div", flexChild: { grow: 0, shrink: 0, basis: 40, alignSelf: "end" } },
        ],
      },
    ]);
    function FlexItems() {
      const document = useEditorStore((state) => state.document);
      const nodes = ["x", "y"].map((id) => findNodeById(document, id)).filter((entry): entry is EditorElementNode => entry !== undefined);
      const parent = findNodeById(document, "f");
      if (nodes.length === 0) return null;
      return <InspectorBulkLayoutItemSection kind="flex" nodes={nodes} parents={[parent, parent]} measured={null} actions={[]} />;
    }
    render(<FlexItems />);
    fireEvent.click(within(group("Basis")).getByRole("button", { name: "Content" }));
    expect(node("x")?.flexChild).toEqual({ grow: 2, shrink: 1, basis: { keyword: "content" }, alignSelf: "auto" });
    expect(node("y")?.flexChild).toEqual({ grow: 0, shrink: 0, basis: { keyword: "content" }, alignSelf: "end" });
    fireEvent.click(within(group("Basis")).getByRole("button", { name: "Fixed" }));
    fireEvent.change(screen.getByLabelText("Basis length unit"), { target: { value: "%" } });
    commitNumber("Basis length", "25");
    expect(node("x")?.flexChild?.basis).toEqual({ value: 25, unit: "%" });
    expect(node("y")?.flexChild).toMatchObject({ basis: { value: 25, unit: "%" }, alignSelf: "end" });
    fireEvent.change(screen.getByLabelText("Basis length unit"), { target: { value: "px" } });
    commitNumber("Basis length", "120");
    // px stays the legacy number, as the single section stores it.
    expect(node("x")?.flexChild?.basis).toBe(120);
    fireEvent.click(within(group("Basis")).getByRole("button", { name: "Auto" }));
    expect(node("y")?.flexChild).toEqual({ grow: 0, shrink: 0, basis: "auto", alignSelf: "end" });
  });
});

describe("implicit tracks and the auto-repeat minmax grammar (C1-QA-03)", () => {
  afterEach(() => useEditorStore.setState(initialState, true));

  function Grid() {
    const current = useEditorStore((state) => findNodeById(state.document, "g"));
    return current ? <InspectorLayoutSection node={current} /> : null;
  }

  it("all four implicit sizes are authorable, editable, reorderable and removable (single selection)", () => {
    load([{ id: "g", tag: "div", flowLayout: { display: "grid", grid: settings() }, children: [] }]);
    render(<Grid />);
    const add = () => fireEvent.click(screen.getByRole("button", { name: "Add auto columns size" }));
    add();
    add();
    add();
    add();
    expect(grid("g")?.autoColumns).toHaveLength(4);
    expect(screen.getByRole("button", { name: "Add auto columns size" })).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Auto columns 4 size"), { target: { value: "length" } });
    expect(grid("g")?.autoColumns?.[3]).toEqual(px(100));
    fireEvent.click(screen.getByRole("button", { name: "Move auto columns 4 up" }));
    fireEvent.click(screen.getByRole("button", { name: "Move auto columns 3 up" }));
    fireEvent.click(screen.getByRole("button", { name: "Move auto columns 2 up" }));
    expect(grid("g")?.autoColumns?.[0]).toEqual(px(100));
    expect(screen.getByRole("button", { name: "Move auto columns 1 up" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Move auto columns 4 down" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Remove auto columns 1" }));
    expect(grid("g")?.autoColumns).toEqual([{ kind: "keyword", keyword: "auto" }, { kind: "keyword", keyword: "auto" }, { kind: "keyword", keyword: "auto" }]);
    // An implicit minmax never offers an fr minimum.
    fireEvent.change(screen.getByLabelText("Auto columns 1 size"), { target: { value: "minmax" } });
    const minimumKinds = within(screen.getByLabelText("Auto columns 1 minimum kind")).getAllByRole("option").map((option) => option.textContent);
    expect(minimumKinds).not.toContain("fr");
  });

  it("asymmetric <fixed-size> grammar next to an auto-repeat: the editor and the schema agree", () => {
    const length120 = { kind: "length" as const, length: { value: 120, unit: "px" as const } };
    const withTracks = (size: TrackSize) =>
      settings({ template: { columns: [{ id: "r", kind: "repeat", count: "auto-fill", tracks: [size] }] } });
    // Valid: minmax(120px, 1fr), minmax(120px, max-content), minmax(min-content, 120px).
    expect(gridContainerSettingsSchema.safeParse(withTracks({ kind: "minmax", min: length120, max: { kind: "fr", fr: 1 } })).success).toBe(true);
    expect(gridContainerSettingsSchema.safeParse(withTracks({ kind: "minmax", min: length120, max: { kind: "keyword", keyword: "max-content" } })).success).toBe(true);
    expect(gridContainerSettingsSchema.safeParse(withTracks({ kind: "minmax", min: { kind: "keyword", keyword: "min-content" }, max: length120 })).success).toBe(true);
    // Invalid: minmax(1fr, 120px) (fr is never a minimum), minmax(auto, 1fr) (no fixed side).
    expect(gridContainerSettingsSchema.safeParse({ ...settings(), template: { columns: [{ id: "r", kind: "repeat", count: "auto-fill", tracks: [{ kind: "minmax", min: { kind: "fr", fr: 1 }, max: length120 }] }] } }).success).toBe(false);
    expect(gridContainerSettingsSchema.safeParse(withTracks({ kind: "minmax", min: { kind: "keyword", keyword: "auto" }, max: { kind: "fr", fr: 1 } })).success).toBe(false);

    load([{ id: "g", tag: "div", flowLayout: { display: "grid", grid: withTracks({ kind: "minmax", min: { kind: "keyword", keyword: "min-content" }, max: length120 }) }, children: [] }]);
    render(<Grid />);
    const kinds = (label: string) => within(screen.getByLabelText(label)).getAllByRole("option").map((option) => option.textContent);
    // minmax(min-content, 120px): the maximum is the fixed side → fixed breadths only (Length, and min() since BC-17.7.D); the minimum never offers fr.
    expect(kinds("Column repeat 1, track 1 maximum kind")).toEqual(["Length", "Smaller of (min)"]);
    expect(kinds("Column repeat 1, track 1 minimum kind")).not.toContain("fr");
    // Switch the minimum to Length: the maximum may then be fr or max-content (minmax(120px, 1fr) / minmax(120px, max-content)).
    fireEvent.change(screen.getByLabelText("Column repeat 1, track 1 minimum kind"), { target: { value: "length" } });
    expect(kinds("Column repeat 1, track 1 maximum kind")).toEqual(expect.arrayContaining(["fr", "Max-content", "Length"]));
    // minmax(auto, …): with an Auto minimum the maximum must be a length, so minmax(auto, 1fr) can't be authored.
    fireEvent.change(screen.getByLabelText("Column repeat 1, track 1 maximum kind"), { target: { value: "length" } });
    fireEvent.change(screen.getByLabelText("Column repeat 1, track 1 minimum kind"), { target: { value: "auto" } });
    expect(kinds("Column repeat 1, track 1 maximum kind")).toEqual(["Length", "Smaller of (min)"]);
  });
});
