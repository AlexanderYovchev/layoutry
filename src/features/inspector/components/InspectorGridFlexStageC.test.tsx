import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { useEditorStore } from "@/features/editor/stores/useEditorStore";
import type { EditorElementNode } from "@/features/editor/types/document";
import { DEFAULT_GRID_SETTINGS, type GridContainerSettings } from "@/features/editor/types/flowLayout";
import { findNodeById } from "@/features/editor/utils/findNodeById";
import { InspectorFlexChildSection } from "@/features/inspector/components/InspectorFlexChildSection";
import { InspectorGridChildSection } from "@/features/inspector/components/InspectorGridChildSection";
import { InspectorLayoutSection } from "@/features/inspector/components/InspectorLayoutSection";

/*
 * BC-17.7.C — the Inspector's advanced Flexbox/Grid controls, connected to
 * the real store: every control writes through the validated store
 * actions, an invalid edit is never written, and a preset is one Undo step.
 */

const initialState = useEditorStore.getState();
const store = () => useEditorStore.getState();
const node = (id: string) => findNodeById(store().document, id);

function load(grid: Partial<GridContainerSettings>, extra: { outerGrid?: boolean } = {}) {
  const inner: EditorElementNode = {
    id: "grid",
    tag: "div",
    flowLayout: { display: "grid", grid: { ...DEFAULT_GRID_SETTINGS, ...grid } },
    children: [{ id: "item", tag: "div", children: [] }],
  };
  const children: EditorElementNode[] = extra.outerGrid
    ? [{ id: "outer", tag: "div", flowLayout: { display: "grid", grid: DEFAULT_GRID_SETTINGS }, children: [inner] }]
    : [inner, { id: "flex", tag: "div", flowLayout: { display: "flex" }, children: [{ id: "flex-item", tag: "p", text: "x" }] }];
  store().replaceDocument({ id: "page-root", tag: "page", children });
}

function Layout({ id, parentId }: { id: string; parentId?: string }) {
  const current = useEditorStore((state) => findNodeById(state.document, id));
  const parent = useEditorStore((state) => (parentId ? findNodeById(state.document, parentId) : undefined));
  return current ? <InspectorLayoutSection node={current} parent={parent} /> : null;
}
function GridItem() {
  const current = useEditorStore((state) => findNodeById(state.document, "item"));
  const parent = useEditorStore((state) => findNodeById(state.document, "grid"));
  return current ? <InspectorGridChildSection node={current} parent={parent} /> : null;
}
function FlexItem() {
  const current = useEditorStore((state) => findNodeById(state.document, "flex-item"));
  return current ? <InspectorFlexChildSection node={current} /> : null;
}

describe("Grid container controls (BC-17.7.C)", () => {
  afterEach(() => useEditorStore.setState(initialState, true));

  it("a preset is applied in one write and undone in one step", () => {
    load({ columns: 2 });
    render(<Layout id="grid" />);
    const past = store().past.length;
    fireEvent.change(screen.getByLabelText("Apply a grid preset"), { target: { value: "holy-grail" } });
    expect(store().past.length).toBe(past + 1);
    expect(node("grid")?.flowLayout?.grid?.areas?.[0]).toEqual(["header", "header", "header"]);
    expect(screen.getByRole("group", { name: "Column tracks" })).toBeInTheDocument();
    store().undo();
    expect(node("grid")?.flowLayout?.grid?.areas).toBeUndefined();
  });

  it("customizing tracks keeps the layout, edits are validated, and Reset returns to the preset", () => {
    load({ columns: 3 });
    render(<Layout id="grid" />);
    fireEvent.click(screen.getByRole("button", { name: "Customize column tracks" }));
    const list = node("grid")?.flowLayout?.grid?.template?.columns;
    expect(list).toEqual([expect.objectContaining({ kind: "repeat", count: 3 })]);
    // minmax(0, 1fr) has a fixed minimum; a plain 1fr track doesn't. Then auto-fill is invalid: shown, never written.
    fireEvent.change(screen.getByLabelText("Column repeat 1, track 1 size"), { target: { value: "fr" } });
    expect(node("grid")?.flowLayout?.grid?.template?.columns?.[0]).toMatchObject({ tracks: [{ kind: "fr", fr: 1 }] });
    const before = store().document;
    fireEvent.change(screen.getByLabelText("Column repeat 1 count"), { target: { value: "auto-fill" } });
    expect(store().document).toBe(before);
    expect(screen.getByRole("alert")).toHaveTextContent(/fixed size/);
    fireEvent.click(screen.getByRole("button", { name: "Add column track" }));
    expect(node("grid")?.flowLayout?.grid?.template?.columns).toHaveLength(2);
    fireEvent.click(screen.getByRole("button", { name: "Reset column tracks" }));
    expect(node("grid")?.flowLayout?.grid?.template).toBeUndefined();
    expect(node("grid")?.flowLayout?.grid?.columns).toBe(3);
  });

  it("areas: a non-rectangular draft is not written; a valid matrix is", () => {
    load({ columns: 2, rows: 2 });
    render(<Layout id="grid" />);
    fireEvent.click(screen.getByRole("button", { name: "Create named areas" }));
    expect(node("grid")?.flowLayout?.grid?.areas).toEqual([[".", "."], [".", "."]]);
    const cell = (row: number, column: number) => screen.getByLabelText(`Area cell row ${row}, column ${column}`);
    fireEvent.blur(cell(1, 1), { target: { value: "a" } });
    fireEvent.blur(screen.getByLabelText("Area cell row 2, column 2"), { target: { value: "a" } });
    // "a" at (1,1) and (2,2) is not one rectangle: the saved areas keep only the first, valid edit.
    expect(node("grid")?.flowLayout?.grid?.areas).toEqual([["a", "."], [".", "."]]);
    expect(screen.getByRole("alert")).toHaveTextContent(/one rectangle/);
    fireEvent.click(screen.getByRole("button", { name: "Discard changes" }));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("subgrid toggles appear only inside a parent Grid and take over that axis's template", () => {
    load({ template: { columns: [{ id: "t", kind: "track", size: { kind: "fr", fr: 1 } }] } }, { outerGrid: true });
    const { unmount } = render(<Layout id="grid" />);
    expect(screen.queryByRole("switch", { name: "Subgrid columns" })).toBeNull();
    unmount();
    render(<Layout id="grid" parentId="outer" />);
    fireEvent.click(screen.getByRole("switch", { name: "Subgrid columns" }));
    expect(node("grid")?.flowLayout?.grid).toMatchObject({ subgrid: { columns: true } });
    expect(node("grid")?.flowLayout?.grid?.template).toBeUndefined();
    expect(screen.getByText(/use the parent grid's tracks/)).toBeInTheDocument();
  });

  it("item alignment and typed gaps write their values; Default removes the field", () => {
    load({});
    render(<Layout id="grid" />);
    fireEvent.click(within(screen.getByRole("group", { name: "Justify items" })).getByRole("button", { name: "Center" }));
    expect(node("grid")?.flowLayout?.grid?.justifyItems).toBe("center");
    fireEvent.click(within(screen.getByRole("group", { name: "Justify items" })).getByRole("button", { name: "Default" }));
    expect(node("grid")?.flowLayout?.grid).not.toHaveProperty("justifyItems");
    fireEvent.change(screen.getByLabelText("Row gap unit"), { target: { value: "rem" } });
    expect(node("grid")?.flowLayout?.grid?.rowGap).toEqual({ value: 16, unit: "rem" });
  });
});

describe("Grid and Flex item controls (BC-17.7.C)", () => {
  afterEach(() => useEditorStore.setState(initialState, true));

  it("choosing an area resets the lines in the same write; None returns to lines", () => {
    load({ areas: [["head", "head"], ["side", "main"]] });
    render(<GridItem />);
    fireEvent.change(screen.getByLabelText("Area"), { target: { value: "main" } });
    expect(node("item")?.gridChild).toEqual({ area: "main", columnStart: "auto", columnSpan: 1, rowStart: "auto", rowSpan: 1 });
    expect(screen.queryByLabelText("Column span")).toBeNull();
    fireEvent.change(screen.getByLabelText("Area"), { target: { value: "" } });
    expect(node("item")?.gridChild).toBeUndefined();
  });

  it("an end line takes over the span; self alignment and order are written", () => {
    load({});
    render(<GridItem />);
    fireEvent.click(within(screen.getByRole("group", { name: "Column end" })).getByRole("button", { name: "Line" }));
    expect(node("item")?.gridChild).toMatchObject({ columnEnd: 2, columnSpan: 1 });
    expect(screen.getByLabelText("Column end line")).toHaveValue(2);
    fireEvent.click(within(screen.getByRole("group", { name: "Justify self" })).getByRole("button", { name: "End" }));
    expect(node("item")?.gridChild?.justifySelf).toBe("end");
    fireEvent.change(screen.getByLabelText("Order"), { target: { value: "-3" } });
    fireEvent.blur(screen.getByLabelText("Order"));
    expect(node("item")?.gridChild?.order).toBe(-3);
    expect(screen.getByText(/Structure panel, reading order and keyboard order keep the document order/)).toBeInTheDocument();
  });

  it("flex basis offers lengths in any unit and intrinsic keywords", () => {
    load({});
    render(<FlexItem />);
    fireEvent.click(screen.getByRole("button", { name: "Content" }));
    expect(node("flex-item")?.flexChild?.basis).toEqual({ keyword: "content" });
    fireEvent.change(screen.getByLabelText("Basis keyword"), { target: { value: "max-content" } });
    expect(node("flex-item")?.flexChild?.basis).toEqual({ keyword: "max-content" });
    fireEvent.click(screen.getByRole("button", { name: "Fixed" }));
    fireEvent.change(screen.getByLabelText("Basis unit"), { target: { value: "%" } });
    expect(node("flex-item")?.flexChild?.basis).toEqual({ value: 0, unit: "%" });
    expect(screen.getByLabelText("Basis (%)")).toHaveValue(0);
  });
});
