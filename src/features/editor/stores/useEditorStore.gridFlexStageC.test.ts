import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { useEditorStore } from "@/features/editor/stores/useEditorStore";
import { gridAreasSchema, trackListSchema } from "@/features/editor/schemas/extendedStylingSchemas";
import { gridContainerSettingsSchema } from "@/features/editor/schemas/editorDocumentSchema";
import { layoutSettingsRefusal } from "@/features/editor/rules/layoutSettingsValidation";
import type { EditorElementNode } from "@/features/editor/types/document";
import { DEFAULT_GRID_SETTINGS, type GridContainerSettings } from "@/features/editor/types/flowLayout";
import type { TrackList } from "@/features/editor/types/gridTracks";
import { clampGridChildPlacement } from "@/features/editor/utils/clampGridChildPlacement";
import { findNodeById } from "@/features/editor/utils/findNodeById";
import {
  addAreaColumn,
  applyGridPreset,
  duplicateTrackEntry,
  GRID_LAYOUT_PRESETS,
  gridAreaNames,
  moveTrackEntry,
  presetAsTrackList,
  removeGridArea,
  renameGridArea,
} from "@/features/editor/utils/gridTemplateEditing";

/*
 * BC-17.7.C — the editor side of advanced Flexbox/Grid: QA-04 validation
 * before mutation (refused whole, no history), atomic undoable presets,
 * pure track/area editing, and the placement clamp that now preserves
 * every BC-17.7.C field and only bounds an axis the preset alone defines.
 */

const initialState = useEditorStore.getState();
const store = () => useEditorStore.getState();
const node = (id: string) => findNodeById(store().document, id);
const notice = () => store().editorNotice?.message;

const gridSettings = (extra: Partial<GridContainerSettings> = {}): GridContainerSettings => ({ ...DEFAULT_GRID_SETTINGS, ...extra });

function load() {
  const children: EditorElementNode[] = [
    {
      id: "grid",
      tag: "div",
      flowLayout: { display: "grid", grid: gridSettings() },
      children: [{ id: "item", tag: "div", gridChild: { columnStart: 2, columnSpan: 1, rowStart: "auto", rowSpan: 1, order: 4, justifySelf: "end" } }],
    },
    { id: "flex", tag: "div", flowLayout: { display: "flex" }, children: [{ id: "flex-item", tag: "p", text: "x" }] },
  ];
  store().replaceDocument({ id: "page-root", tag: "page", children });
}

const fr = (value: number): TrackList[number] => ({ id: `t${value}`, kind: "track", size: { kind: "fr", fr: value } });

describe("BC-17.7.C store validation (QA-04)", () => {
  beforeEach(() => {
    useEditorStore.setState(initialState, true);
    load();
  });
  afterEach(() => useEditorStore.setState(initialState, true));

  it("refuses an invalid grid before mutation: no change, no history, a notice", () => {
    const before = store().document;
    const past = store().past.length;
    const invalid: GridContainerSettings = gridSettings({
      // fr is never a fixed size: not allowed beside an auto-fill repeat.
      template: { columns: [fr(1), { id: "r", kind: "repeat", count: "auto-fill", tracks: [{ kind: "length", length: { value: 100, unit: "px" } }] }] },
    });
    store().setGridContainerSettings("grid", invalid);
    expect(store().document).toBe(before);
    expect(store().past.length).toBe(past);
    expect(notice()).toMatch(/Grid layout setting isn't valid.*fixed size/);
  });

  it("refuses non-rectangular areas, subgrid + template on one axis, and an end line beside a span", () => {
    const before = store().document;
    store().setGridContainerSettings("grid", gridSettings({ areas: [["a", "b"], ["b", "a"]] }));
    store().setGridContainerSettings("grid", gridSettings({ subgrid: { columns: true }, template: { columns: [fr(1)] } }));
    store().setGridChildSettings("item", { columnStart: 1, columnSpan: 2, columnEnd: 3, rowStart: "auto", rowSpan: 1 });
    store().setFlexContainerSettingsLive("flex", { direction: "row", wrap: "nowrap", justifyContent: "start", alignItems: "stretch", rowGap: { value: -1, unit: "px" }, columnGap: 0 });
    expect(store().document).toBe(before);
  });

  it("bulk writes are refused whole (no element changes)", () => {
    const before = store().document;
    store().setElementsSettings(["grid"], "gridContainer", gridSettings({ areas: [["Bad Name"]] }));
    expect(store().document).toBe(before);
    expect(notice()).toMatch(/isn't valid/);
  });

  it("a preset is one write and one Undo step that restores the structure exactly", () => {
    const past = store().past.length;
    const original = node("grid")?.flowLayout?.grid;
    store().setGridContainerSettings("grid", applyGridPreset(gridSettings({ justifyItems: "center" }), "holy-grail"));
    expect(store().past.length).toBe(past + 1);
    expect(node("grid")?.flowLayout?.grid?.areas?.[1]).toEqual(["nav", "main", "aside"]);
    expect(node("grid")?.flowLayout?.grid?.justifyItems).toBe("center");
    store().undo();
    expect(node("grid")?.flowLayout?.grid).toEqual(original);
  });

  it("a valid typed template, flex basis keyword and order are written", () => {
    store().setGridContainerSettings("grid", gridSettings({ template: { columns: [fr(2), fr(1)] }, columnGap: { value: 1, unit: "rem" } }));
    expect(node("grid")?.flowLayout?.grid?.template?.columns).toHaveLength(2);
    store().setFlexChildSettings("flex-item", { grow: 1, shrink: 1, basis: { keyword: "content" }, alignSelf: "auto", order: -1 });
    expect(node("flex-item")?.flexChild).toMatchObject({ basis: { keyword: "content" }, order: -1 });
  });

  it("setGridChildSettings keeps the BC-17.7.C fields (the clamp used to drop them)", () => {
    store().setGridChildSettings("item", { columnStart: 9, columnSpan: 1, rowStart: "auto", rowSpan: 1, order: 4, justifySelf: "end", alignSelf: "center" });
    expect(node("item")?.gridChild).toEqual({ columnStart: 2, columnSpan: 1, rowStart: "auto", rowSpan: 1, order: 4, justifySelf: "end", alignSelf: "center" });
  });

  it("layoutSettingsRefusal accepts undefined (record removal) and valid records", () => {
    expect(layoutSettingsRefusal("gridChild", undefined)).toBeNull();
    expect(layoutSettingsRefusal("gridContainer", gridSettings())).toBeNull();
    expect(layoutSettingsRefusal("flexChild", { grow: 0, shrink: 1, basis: "auto", alignSelf: "auto", order: 5000 })).toMatch(/Flex item/);
  });
});

describe("clampGridChildPlacement (BC-17.7.C)", () => {
  const item = { columnStart: 5, columnSpan: 6, rowStart: 4, rowSpan: 3, columnEnd: 8, area: undefined, order: 2 } as const;

  it("bounds an axis only while the preset alone defines it, and preserves every other field", () => {
    // BC-17.7.C.1 (C-QA-05): the column axis has an end line, so its start line is kept (ceilinging only the start widened the item).
    expect(clampGridChildPlacement(item, gridSettings({ columns: 3, rows: 2 }))).toEqual({ ...item, columnSpan: 3, rowStart: 2, rowSpan: 2 });
    const templated = clampGridChildPlacement(item, gridSettings({ columns: 3, template: { columns: [fr(1)] }, areas: [["a"]] }));
    expect(templated).toMatchObject({ columnStart: 5, columnSpan: 6, rowStart: 4, rowSpan: 3, columnEnd: 8, order: 2 });
    expect(clampGridChildPlacement({ ...item, columnStart: -3, columnSpan: 0 }, gridSettings({ subgrid: { columns: true } }))).toMatchObject({ columnStart: 1, columnSpan: 1 });
  });
});

describe("grid template editing (BC-17.7.C)", () => {
  it("every preset produces a valid record", () => {
    for (const preset of GRID_LAYOUT_PRESETS) expect(gridContainerSettingsSchema.safeParse(applyGridPreset(gridSettings({ subgrid: { rows: true } }), preset.id)).success, preset.id).toBe(true);
  });

  it("a preset replaces only the track structure", () => {
    const next = applyGridPreset(gridSettings({ areas: [["a"]], template: { rows: [fr(1)] }, rowGap: 4, autoFlow: { direction: "column" } }), "sidebar");
    expect(next.areas).toBeUndefined();
    expect(next.template?.rows).toBeUndefined();
    expect(next).toMatchObject({ rowGap: 4, autoFlow: { direction: "column" } });
  });

  it("customizing a preset starts from the equivalent valid list", () => {
    const list = presetAsTrackList(3);
    expect(trackListSchema.safeParse(list).success).toBe(true);
  });

  it("duplicates with a fresh id and reorders without mutating", () => {
    const list: TrackList = [fr(1), fr(2)];
    const duplicated = duplicateTrackEntry(list, 0);
    expect(duplicated).toHaveLength(3);
    expect(new Set(duplicated.map((entry) => entry.id)).size).toBe(3);
    expect(moveTrackEntry(list, 0, 1).map((entry) => entry.id)).toEqual(["t2", "t1"]);
    expect(list.map((entry) => entry.id)).toEqual(["t1", "t2"]);
  });

  it("renames, removes and resizes areas; an invalid result is caught by the schema", () => {
    const areas = [["head", "head"], ["side", "main"]];
    expect(gridAreaNames(renameGridArea(areas, "side", "nav"))).toEqual(["head", "nav", "main"]);
    expect(removeGridArea(areas, "head")[0]).toEqual([".", "."]);
    expect(addAreaColumn(areas)[0]).toEqual(["head", "head", "."]);
    expect(gridAreasSchema.safeParse(renameGridArea(areas, "main", "head")).success).toBe(false);
  });
});

describe("CSS clipboard carries the BC-17.7.C fields", () => {
  beforeEach(() => useEditorStore.setState(initialState, true));
  afterEach(() => useEditorStore.setState(initialState, true));

  it("Copy CSS from a grid with typed tracks, areas and alignment pastes them onto another grid in one step", () => {
    const source = gridSettings({
      template: { columns: [fr(2), fr(1)] },
      areas: [["a", "b"]],
      autoFlow: { direction: "column", dense: true },
      justifyItems: "center",
      rowGap: { value: 1, unit: "rem" },
    });
    store().replaceDocument({
      id: "page-root",
      tag: "page",
      children: [
        { id: "src", tag: "div", flowLayout: { display: "grid", grid: source }, children: [] },
        { id: "dst", tag: "div", flowLayout: { display: "grid", grid: gridSettings() }, children: [] },
      ],
    });
    store().setSelection(["src"]);
    store().copyStyle();
    store().setSelection(["dst"]);
    const past = store().past.length;
    store().pasteStyle();
    expect(node("dst")?.flowLayout?.grid).toEqual(source);
    expect(store().past.length).toBe(past + 1);
  });
});
