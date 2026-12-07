import { describe, expect, it } from "vitest";
import { autoTracksCss, gapCss, gridAreasCss, trackListCss, trackSizeCss } from "@/features/canvas/utils/gridTrackCss";
import { resolveFlexOrGridChildStyle } from "@/features/canvas/utils/resolveFlexOrGridChildStyle";
import { resolveFlowLayoutStyle } from "@/features/canvas/utils/resolveFlowLayoutStyle";
import type { EditorElementNode } from "@/features/editor/types/document";
import type { GridContainerSettings } from "@/features/editor/types/flowLayout";
import { DEFAULT_GRID_SETTINGS, parentGridItemAlignmentKey, parentGridItemAlignmentOf } from "@/features/editor/types/flowLayout";

/*
 * BC-17.7.C — the shared compiler layer for advanced Flexbox and Grid.
 * Every surface (Design, Preview, Export) prints through these resolvers,
 * so these are the parity contract: legacy values print byte-identically,
 * the format 4.3 fields print their CSS.
 */

const grid = (settings: Partial<GridContainerSettings>): EditorElementNode => ({
  id: "g",
  tag: "div",
  flowLayout: { display: "grid", grid: { ...DEFAULT_GRID_SETTINGS, ...settings } },
});

describe("grid/flex CSS serializers", () => {
  it("prints every track size form", () => {
    expect(trackSizeCss({ kind: "length", length: { value: 12, unit: "rem" } })).toBe("12rem");
    expect(trackSizeCss({ kind: "fr", fr: 1.5 })).toBe("1.5fr");
    expect(trackSizeCss({ kind: "keyword", keyword: "min-content" })).toBe("min-content");
    expect(
      trackSizeCss({ kind: "minmax", min: { kind: "keyword", keyword: "auto" }, max: { kind: "fr", fr: 2 } }),
    ).toBe("minmax(auto, 2fr)");
    expect(trackSizeCss({ kind: "fit-content", limit: { value: 50, unit: "%" } })).toBe("fit-content(50%)");
  });

  it("prints track lists with fixed and auto repeats, never the entry ids", () => {
    const css = trackListCss([
      { id: "a", kind: "track", size: { kind: "length", length: { value: 200, unit: "px" } } },
      { id: "b", kind: "repeat", count: 3, tracks: [{ kind: "fr", fr: 1 }] },
      { id: "c", kind: "repeat", count: "auto-fit", tracks: [{ kind: "length", length: { value: 8, unit: "dvw" } }] },
    ]);
    expect(css).toBe("200px repeat(3, 1fr) repeat(auto-fit, 8dvw)");
    expect(css).not.toMatch(/\b[abc]\b/);
  });

  it("prints areas as quoted rows, implicit tracks space-separated, gaps with units (px stays a number)", () => {
    expect(gridAreasCss([["a", "a"], ["b", "."]])).toBe('"a a" "b ."');
    expect(autoTracksCss([{ kind: "keyword", keyword: "auto" }, { kind: "length", length: { value: 40, unit: "px" } }])).toBe("auto 40px");
    expect(gapCss(16)).toBe(16);
    expect(gapCss({ value: 16, unit: "px" })).toBe(16);
    expect(gapCss({ value: 2, unit: "vw" })).toBe("2vw");
  });
});

describe("resolveFlowLayoutStyle (BC-17.7.C)", () => {
  it("leaves the legacy Grid output unchanged", () => {
    expect(resolveFlowLayoutStyle(grid({ columns: 3, rows: 2 }))).toEqual({
      display: "grid",
      gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
      gridTemplateRows: "repeat(2, minmax(0, 1fr))",
      rowGap: 16,
      columnGap: 16,
    });
  });

  it("a typed template wins over the preset of its axis only", () => {
    const style = resolveFlowLayoutStyle(
      grid({ columns: 4, rows: 2, template: { columns: [{ id: "x", kind: "track", size: { kind: "fr", fr: 1 } }] } }),
    );
    expect(style?.gridTemplateColumns).toBe("1fr");
    expect(style?.gridTemplateRows).toBe("repeat(2, minmax(0, 1fr))");
  });

  it("prints areas, auto-flow + dense, implicit tracks, alignment and typed gaps", () => {
    const style = resolveFlowLayoutStyle(
      grid({
        areas: [["head", "head"], ["side", "main"]],
        autoFlow: { direction: "column", dense: true },
        autoRows: [{ kind: "keyword", keyword: "min-content" }],
        autoColumns: [{ kind: "length", length: { value: 5, unit: "rem" } }],
        justifyItems: "center",
        alignItems: "end",
        justifyContent: "space-between",
        alignContent: "stretch",
        rowGap: { value: 1, unit: "rem" },
      }),
    );
    expect(style).toMatchObject({
      gridTemplateAreas: '"head head" "side main"',
      gridAutoFlow: "column dense",
      gridAutoRows: "min-content",
      gridAutoColumns: "5rem",
      justifyItems: "center",
      alignItems: "end",
      justifyContent: "space-between",
      alignContent: "stretch",
      rowGap: "1rem",
    });
  });

  it("subgrid prints only inside a parent Grid (otherwise the preset stays)", () => {
    const node = grid({ columns: 2, subgrid: { columns: true, rows: true } });
    expect(resolveFlowLayoutStyle(node, "grid")).toMatchObject({ gridTemplateColumns: "subgrid", gridTemplateRows: "subgrid" });
    expect(resolveFlowLayoutStyle(node, "flex")).toMatchObject({ gridTemplateColumns: "repeat(2, minmax(0, 1fr))" });
    expect(resolveFlowLayoutStyle(node, "block")?.gridTemplateRows).toBeUndefined();
  });

  it("Flex prints typed gaps and align content", () => {
    const style = resolveFlowLayoutStyle({
      id: "f",
      tag: "div",
      flowLayout: {
        display: "flex",
        flex: { direction: "row", wrap: "wrap", justifyContent: "start", alignItems: "stretch", alignContent: "space-between", rowGap: { value: 2, unit: "em" }, columnGap: 8 },
      },
    });
    expect(style).toMatchObject({ rowGap: "2em", columnGap: 8, alignContent: "space-between", flexWrap: "wrap" });
  });
});

describe("resolveFlexOrGridChildStyle (BC-17.7.C)", () => {
  const child = (extra: Partial<EditorElementNode>): EditorElementNode => ({ id: "c", tag: "div", ...extra });

  it("prints every flex-basis form and order (legacy forms unchanged)", () => {
    const basis = (value: NonNullable<EditorElementNode["flexChild"]>["basis"]) =>
      resolveFlexOrGridChildStyle(child({ flexChild: { grow: 0, shrink: 1, basis: value, alignSelf: "auto" } }), "flex")?.flexBasis;
    expect(basis("auto")).toBe("auto");
    expect(basis(120)).toBe(120);
    expect(basis({ value: 30, unit: "%" })).toBe("30%");
    expect(basis({ keyword: "max-content" })).toBe("max-content");
    const ordered = resolveFlexOrGridChildStyle(child({ flexChild: { grow: 0, shrink: 1, basis: "auto", alignSelf: "auto", order: -2 } }), "flex");
    expect(ordered?.order).toBe(-2);
    expect(resolveFlexOrGridChildStyle(child({}), "flex")).not.toHaveProperty("order");
  });

  it("keeps the legacy grid placement strings and fill", () => {
    const style = resolveFlexOrGridChildStyle(child({ gridChild: { columnStart: 2, columnSpan: 2, rowStart: "auto", rowSpan: 1 } }), "grid");
    expect(style).toEqual({ gridColumn: "2 / span 2", gridRow: "span 1", minWidth: 0, minHeight: 0, width: "100%", height: "100%" });
  });

  it("prints end lines and a named area (the area owns all four edges)", () => {
    const lines = resolveFlexOrGridChildStyle(child({ gridChild: { columnStart: "auto", columnSpan: 1, columnEnd: -1, rowStart: 1, rowSpan: 1, rowEnd: 3 } }), "grid");
    expect(lines).toMatchObject({ gridColumn: "auto / -1", gridRow: "1 / 3" });
    const area = resolveFlexOrGridChildStyle(child({ gridChild: { columnStart: "auto", columnSpan: 1, rowStart: "auto", rowSpan: 1, area: "main" } }), "grid");
    expect(area?.gridArea).toBe("main");
    expect(area).not.toHaveProperty("gridColumn");
  });

  it("an aligned axis drops the 100% fill for a contained max (own self alignment or the parent's items alignment)", () => {
    const own = resolveFlexOrGridChildStyle(child({ gridChild: { columnStart: "auto", columnSpan: 1, rowStart: "auto", rowSpan: 1, justifySelf: "center", order: 3 } }), "grid");
    expect(own).toMatchObject({ maxWidth: "100%", height: "100%", justifySelf: "center", order: 3 });
    expect(own).not.toHaveProperty("width");
    const inherited = resolveFlexOrGridChildStyle(child({}), "grid", { align: "end" });
    expect(inherited).toMatchObject({ width: "100%", maxHeight: "100%" });
    expect(inherited).not.toHaveProperty("height");
    // An explicit stretch on the item wins over the parent's alignment.
    const stretched = resolveFlexOrGridChildStyle(child({ gridChild: { columnStart: "auto", columnSpan: 1, rowStart: "auto", rowSpan: 1, alignSelf: "stretch" } }), "grid", { align: "end" });
    expect(stretched).toMatchObject({ height: "100%", alignSelf: "stretch" });
  });

  it("parentGridItemAlignmentOf reads only a Flow Grid's own item alignment", () => {
    expect(parentGridItemAlignmentOf(grid({ justifyItems: "start" }))).toEqual({ justify: "start" });
    expect(parentGridItemAlignmentOf(grid({}))).toBeUndefined();
    expect(parentGridItemAlignmentOf({ ...grid({ justifyItems: "start" }), layoutMode: "free" })).toBeUndefined();
    expect(parentGridItemAlignmentKey({ justify: "start", align: "end" })).toBe("start/end");
    expect(parentGridItemAlignmentKey(undefined)).toBe("");
  });
});
