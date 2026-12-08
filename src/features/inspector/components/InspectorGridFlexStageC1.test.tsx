import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { useEditorStore } from "@/features/editor/stores/useEditorStore";
import type { EditorElementNode } from "@/features/editor/types/document";
import { DEFAULT_GRID_SETTINGS, type GridContainerSettings } from "@/features/editor/types/flowLayout";
import { findNodeById } from "@/features/editor/utils/findNodeById";
import { InspectorBulkLayoutItemSection } from "@/features/inspector/components/InspectorBulkLayoutItemSection";
import { InspectorBulkLayoutSection } from "@/features/inspector/components/InspectorBulkLayoutSection";
import { InspectorGridChildSection } from "@/features/inspector/components/InspectorGridChildSection";
import { InspectorLayoutSection } from "@/features/inspector/components/InspectorLayoutSection";
import type { MeasuredStyles } from "@/features/inspector/utils/effectiveCss";

/*
 * BC-17.7.C.1 — the Inspector side of C-QA-01/02/03/06: bulk rows show the
 * EFFECTIVE value (here a hand-built measurement; real computed values are
 * covered by the three-engine e2e spec) and write one field on every
 * element; the combined place-* rows write both longhands in one step; the
 * track editor offers only fixed sizes in a list with an auto-repeat.
 */

const initialState = useEditorStore.getState();
const store = () => useEditorStore.getState();
const node = (id: string) => findNodeById(store().document, id);
const settings = (extra: Partial<GridContainerSettings> = {}): GridContainerSettings => ({ ...DEFAULT_GRID_SETTINGS, ...extra });
const measured = (rows: Record<string, Record<string, string>>): MeasuredStyles => new Map(Object.entries(rows));
const group = (name: string) => screen.getByRole("group", { name });
const active = (name: string) => within(group(name)).queryAllByRole("button", { pressed: true }).map((button) => button.textContent);

function loadGrids() {
  const children: EditorElementNode[] = [
    { id: "a", tag: "div", flowLayout: { display: "grid", grid: settings({ columns: 3, justifyItems: "center", rowGap: { value: 1, unit: "rem" } }) }, children: [{ id: "ia", tag: "div" }] },
    { id: "b", tag: "div", flowLayout: { display: "grid", grid: settings({ areas: [["x", "y"]], justifyItems: "center", rowGap: 16 }) }, children: [{ id: "ib", tag: "div", gridChild: { columnStart: 2, columnSpan: 1, rowStart: "auto", rowSpan: 1, order: 2 } }] },
  ];
  store().replaceDocument({ id: "page-root", tag: "page", children });
}

describe("bulk Content Layout on effective values (C-QA-01/02)", () => {
  afterEach(() => useEditorStore.setState(initialState, true));

  it("a shared effective value is shown; a differing one is Mixed; selecting writes that field only, on every grid", () => {
    loadGrids();
    const nodes = ["a", "b"].map((id) => node(id)).filter((entry): entry is EditorElementNode => entry !== undefined);
    const rows = measured({
      a: { display: "grid", "justify-items": "center", "align-items": "normal", "row-gap": "16px", "column-gap": "16px", "grid-auto-flow": "row" },
      b: { display: "grid", "justify-items": "center", "align-items": "end", "row-gap": "16px", "column-gap": "16px", "grid-auto-flow": "row" },
    });
    render(<InspectorBulkLayoutSection nodes={nodes} parents={[undefined, undefined]} measured={rows} actions={[]} />);
    expect(active("Justify items")).toEqual(["Center"]);
    expect(active("Align items")).toEqual([]);
    // 1rem and 16px are the same rendered gap.
    expect(screen.getByRole("spinbutton", { name: "Row gap (px)" })).toHaveValue(16);
    const past = store().past.length;
    fireEvent.click(within(group("Align items")).getByRole("button", { name: "Start" }));
    expect(store().past.length).toBe(past + 1);
    expect(node("a")?.flowLayout?.grid).toEqual(settings({ columns: 3, justifyItems: "center", rowGap: { value: 1, unit: "rem" }, alignItems: "start" }));
    expect(node("b")?.flowLayout?.grid).toEqual(settings({ areas: [["x", "y"]], justifyItems: "center", rowGap: 16, alignItems: "start" }));
    expect(screen.getByRole("list", { name: "Layout comparison" })).toHaveTextContent(/Column track structure \(authored\): Mixed/);
  });

  it("Place items writes both longhands in one step; Default removes both", () => {
    loadGrids();
    const nodes = ["a", "b"].map((id) => node(id)).filter((entry): entry is EditorElementNode => entry !== undefined);
    render(<InspectorBulkLayoutSection nodes={nodes} parents={[undefined, undefined]} measured={null} actions={[]} />);
    const past = store().past.length;
    fireEvent.click(within(group("Place items")).getByRole("button", { name: "End" }));
    expect(store().past.length).toBe(past + 1);
    expect(node("a")?.flowLayout?.grid).toMatchObject({ justifyItems: "end", alignItems: "end", columns: 3 });
    fireEvent.click(within(group("Place items")).getByRole("button", { name: "Default" }));
    expect(node("b")?.flowLayout?.grid).not.toHaveProperty("justifyItems");
    expect(node("b")?.flowLayout?.grid).not.toHaveProperty("alignItems");
    // Nothing measured: Unknown is said, not guessed.
    expect(screen.getAllByText(/couldn't be read/).length).toBeGreaterThan(0);
  });

  it("grid items: one field on items with different placements; areas offered only when every grid defines them", () => {
    loadGrids();
    const items = ["ia", "ib"].map((id) => node(id)).filter((entry): entry is EditorElementNode => entry !== undefined);
    const parents = [node("a"), node("b")];
    render(<InspectorBulkLayoutItemSection kind="grid" nodes={items} parents={parents} measured={null} actions={[]} />);
    expect(within(screen.getByLabelText("Area")).queryByRole("option", { name: "x" })).toBeNull();
    fireEvent.click(within(group("Justify self")).getByRole("button", { name: "Center" }));
    expect(node("ia")?.gridChild).toEqual({ columnStart: "auto", columnSpan: 1, rowStart: "auto", rowSpan: 1, justifySelf: "center" });
    expect(node("ib")?.gridChild).toEqual({ columnStart: 2, columnSpan: 1, rowStart: "auto", rowSpan: 1, order: 2, justifySelf: "center" });
  });
});

describe("combined place-* controls on one element (C-QA-06)", () => {
  afterEach(() => useEditorStore.setState(initialState, true));

  function Layout({ id }: { id: string }) {
    const current = useEditorStore((state) => findNodeById(state.document, id));
    return current ? <InspectorLayoutSection node={current} /> : null;
  }
  function GridItem() {
    const current = useEditorStore((state) => findNodeById(state.document, "ia"));
    const parent = useEditorStore((state) => findNodeById(state.document, "a"));
    return current ? <InspectorGridChildSection node={current} parent={parent} /> : null;
  }

  it("Place items / Place content: one write for both longhands; shown only while they agree", () => {
    loadGrids();
    render(<Layout id="a" />);
    // justify-items center, align-items unset: they differ.
    expect(active("Place items")).toEqual([]);
    const past = store().past.length;
    fireEvent.click(within(group("Place items")).getByRole("button", { name: "Stretch" }));
    expect(store().past.length).toBe(past + 1);
    expect(node("a")?.flowLayout?.grid).toMatchObject({ justifyItems: "stretch", alignItems: "stretch" });
    expect(active("Place items")).toEqual(["Stretch"]);
    fireEvent.click(within(group("Place content")).getByRole("button", { name: "Space between" }));
    expect(node("a")?.flowLayout?.grid).toMatchObject({ justifyContent: "space-between", alignContent: "space-between" });
    // The longhand rows stay individually editable.
    fireEvent.click(within(group("Align content")).getByRole("button", { name: "End" }));
    expect(node("a")?.flowLayout?.grid).toMatchObject({ justifyContent: "space-between", alignContent: "end" });
    expect(active("Place content")).toEqual([]);
  });

  it("Place self on a grid item; Flex offers Place content only while wrapping, and never Place items", () => {
    loadGrids();
    const { unmount } = render(<GridItem />);
    fireEvent.click(within(group("Place self")).getByRole("button", { name: "End" }));
    expect(node("ia")?.gridChild).toMatchObject({ justifySelf: "end", alignSelf: "end" });
    fireEvent.click(within(group("Place self")).getByRole("button", { name: "Default" }));
    expect(node("ia")?.gridChild).toBeUndefined();
    unmount();

    store().replaceDocument({ id: "page-root", tag: "page", children: [{ id: "f", tag: "div", flowLayout: { display: "flex" }, children: [] }] });
    render(<Layout id="f" />);
    expect(screen.queryByRole("group", { name: "Place content" })).toBeNull();
    expect(screen.queryByRole("group", { name: "Place items" })).toBeNull();
    fireEvent.click(within(group("Wrap")).getByRole("button", { name: "Wrap" }));
    fireEvent.click(within(group("Place content")).getByRole("button", { name: "Center" }));
    expect(node("f")?.flowLayout?.flex).toMatchObject({ justifyContent: "center", alignContent: "center" });
  });
});

describe("track grammar in the editor (C-QA-03)", () => {
  afterEach(() => useEditorStore.setState(initialState, true));

  it("with an auto-fill repeat in the list, a plain track offers only fixed sizes, and a minmax keeps a length side", () => {
    store().replaceDocument({
      id: "page-root",
      tag: "page",
      children: [
        {
          id: "g",
          tag: "div",
          flowLayout: {
            display: "grid",
            grid: settings({
              template: {
                columns: [
                  { id: "t", kind: "track", size: { kind: "length", length: { value: 50, unit: "px" } } },
                  { id: "r", kind: "repeat", count: "auto-fill", tracks: [{ kind: "minmax", min: { kind: "length", length: { value: 100, unit: "px" } }, max: { kind: "fr", fr: 1 } }] },
                ],
              },
            }),
          },
          children: [],
        },
      ],
    });
    function Grid() {
      const current = useEditorStore((state) => findNodeById(state.document, "g"));
      return current ? <InspectorLayoutSection node={current} /> : null;
    }
    render(<Grid />);
    const plainKinds = within(screen.getByLabelText("Column track 1 size")).getAllByRole("option").map((option) => option.textContent);
    // BC-17.7.D (format 4.5): min(a, b) is a fixed size too.
    expect(plainKinds).toEqual(["Length", "Smaller of (min)", "Min–max"]);
    // minmax(100px, 1fr): the minimum is the fixed side, so it offers only fixed breadths (Length, and min() since BC-17.7.D); the maximum may be anything.
    const minimumKinds = within(screen.getByLabelText("Column repeat 2, track 1 minimum kind")).getAllByRole("option").map((option) => option.textContent);
    expect(minimumKinds).toEqual(["Length", "Smaller of (min)"]);
    expect(within(screen.getByLabelText("Column repeat 2, track 1 maximum kind")).getAllByRole("option").map((option) => option.textContent)).toContain("fr");
    expect(screen.getByText(/always keeps at least one repeat\(auto-fill, minmax\(100px, 1fr\)\) track/)).toBeInTheDocument();
  });
});
