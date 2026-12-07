import { describe, expect, it } from "vitest";
import type { EditorElementNode } from "@/features/editor/types/document";
import { DEFAULT_GRID_SETTINGS, type GridContainerSettings } from "@/features/editor/types/flowLayout";
import { UNMEASURABLE_ROW, type MeasuredStyles } from "@/features/inspector/utils/effectiveCss";
import { compareContainerLayouts } from "@/features/inspector/utils/layoutComparison";
import {
  effectiveLayoutValue,
  effectiveSubgrid,
  LAYOUT_MEASURED_PROPERTIES,
  noKnownDifference,
  sharedLayoutValue,
  trackStructure,
} from "@/features/inspector/utils/layoutEffectiveValues";

/*
 * BC-17.7.C.1 (C-QA-01) — effective Flexbox/Grid comparison. The rows below
 * are what browsers compute (verified in Chromium, Firefox and WebKit by
 * e2e/grid-flex-stage-c1.spec.ts); these tests pin the
 * normalization and the Shared / Mixed / Unknown folding.
 */

const BOX = { "box-sizing": "border-box", "padding-top": "0px", "padding-right": "0px", "padding-bottom": "0px", "padding-left": "0px", "border-top-width": "1px", "border-right-width": "1px", "border-bottom-width": "1px", "border-left-width": "1px" };
const grid = (extra: Record<string, string>) => ({ display: "grid", width: "402px", height: "202px", ...BOX, ...extra });
const measured = (rows: Record<string, Record<string, string>>): MeasuredStyles => new Map(Object.entries(rows));

describe("effective layout values (C-QA-01)", () => {
  it("reads every layout property in one pass", () => {
    expect(LAYOUT_MEASURED_PROPERTIES).toEqual(expect.arrayContaining(["grid-template-columns", "row-gap", "justify-self", "flex-basis", "width", "box-sizing"]));
  });

  it("16px and 1rem gaps are Shared; 1em under different font sizes is Mixed", () => {
    // Both authored forms compute to 16px; 1em at 20px computes to 20px.
    const rows = measured({ a: grid({ "row-gap": "16px" }), b: grid({ "row-gap": "16px" }), c: grid({ "row-gap": "20px" }) });
    expect(sharedLayoutValue(["a", "b"], "rowGap", rows)).toEqual({ kind: "same", value: "16px" });
    expect(sharedLayoutValue(["a", "c"], "rowGap", rows)).toEqual({ kind: "mixed" });
  });

  it("percentage gaps resolve against each container's content box", () => {
    // 10% of a 400px content box (402 − 2 × 1px border) = 40px; of 200px height = 20px.
    const rows = measured({
      a: grid({ "column-gap": "10%", "row-gap": "10%" }),
      b: grid({ "column-gap": "40px", "row-gap": "20px" }),
      c: grid({ "column-gap": "10%", width: "802px" }),
    });
    expect(effectiveLayoutValue("a", "columnGap", rows)).toBe("40px");
    expect(effectiveLayoutValue("a", "rowGap", rows)).toBe("20px");
    expect(sharedLayoutValue(["a", "b"], "columnGap", rows).kind).toBe("same");
    // The same 10% in a wider box is a different gap.
    expect(sharedLayoutValue(["a", "c"], "columnGap", rows).kind).toBe("mixed");
    // A percentage whose box can't be read is Unknown, never a guess.
    expect(effectiveLayoutValue("x", "columnGap", measured({ x: { display: "grid", "column-gap": "10%", width: "auto" } }))).toBeUndefined();
  });

  it("equivalent track representations resolve to the same tracks; different resolved tracks are Mixed", () => {
    const rows = measured({
      typed: grid({ "grid-template-columns": "200px 200px" }),
      preset: grid({ "grid-template-columns": "200.004px 199.996px" }),
      wider: grid({ "grid-template-columns": "300px 300px" }),
    });
    expect(sharedLayoutValue(["typed", "preset"], "columnTracks", rows)).toEqual({ kind: "same", value: "200px 200px" });
    expect(sharedLayoutValue(["typed", "wider"], "columnTracks", rows).kind).toBe("mixed");
  });

  it("defaults compare as the alignment they behave as", () => {
    const rows = measured({
      unset: grid({ "justify-items": "normal", "align-items": "normal", "justify-content": "normal" }),
      stretch: grid({ "justify-items": "stretch", "align-items": "stretch", "justify-content": "stretch" }),
      legacy: grid({ "justify-items": "legacy" }),
      flexUnset: { display: "flex", "justify-content": "normal", "align-items": "normal" },
      flexStart: { display: "flex", "justify-content": "flex-start", "align-items": "stretch" },
    });
    expect(sharedLayoutValue(["unset", "stretch", "legacy"], "justifyItems", rows).kind).toBe("same");
    expect(sharedLayoutValue(["unset", "stretch"], "justifyContent", rows).kind).toBe("same");
    expect(sharedLayoutValue(["flexUnset", "flexStart"], "justifyContent", rows)).toEqual({ kind: "same", value: "start" });
    expect(sharedLayoutValue(["flexUnset", "flexStart"], "alignItems", rows)).toEqual({ kind: "same", value: "stretch" });
  });

  it("an item's auto self alignment is its parent's items alignment", () => {
    const rows = measured({
      p1: grid({ "justify-items": "center" }),
      p2: grid({ "justify-items": "normal" }),
      a: { "justify-self": "auto" },
      b: { "justify-self": "center" },
      c: { "justify-self": "auto" },
    });
    expect(effectiveLayoutValue("a", "justifySelf", rows, "p1")).toBe("center");
    expect(sharedLayoutValue(["a", "b"], "justifySelf", rows, ["p1", "p1"]).kind).toBe("same");
    expect(sharedLayoutValue(["a", "c"], "justifySelf", rows, ["p1", "p2"]).kind).toBe("mixed");
  });

  it("span 1 and auto are one placement; named areas compare by name", () => {
    const rows = measured({ a: { "grid-column-end": "span 1", "grid-column-start": "main" }, b: { "grid-column-end": "auto", "grid-column-start": "main" } });
    expect(sharedLayoutValue(["a", "b"], "columnEnd", rows).kind).toBe("same");
    expect(sharedLayoutValue(["a", "b"], "columnStart", rows)).toEqual({ kind: "same", value: "main" });
  });

  it("a percentage flex basis resolves against the parent's main size", () => {
    const rows = measured({
      row: { display: "flex", "flex-direction": "row", width: "400px", height: "100px", ...BOX, "border-left-width": "0px", "border-right-width": "0px" },
      a: { "flex-basis": "25%" },
      b: { "flex-basis": "100px" },
    });
    expect(sharedLayoutValue(["a", "b"], "flexBasis", rows, ["row", "row"])).toEqual({ kind: "same", value: "100px" });
  });

  it("Unknown only for an element that can't be read; a known difference still wins", () => {
    const rows = measured({ a: grid({ "row-gap": "16px" }), b: grid({ "row-gap": "20px" }), locked: UNMEASURABLE_ROW });
    expect(sharedLayoutValue(["a", "missing"], "rowGap", rows).kind).toBe("unresolved");
    expect(sharedLayoutValue(["a", "locked"], "rowGap", rows).kind).toBe("unresolved");
    expect(sharedLayoutValue(["a", "b", "missing"], "rowGap", rows).kind).toBe("mixed");
    expect(noKnownDifference(["a", "missing"], ["rowGap"], rows)).toBe(true);
    expect(noKnownDifference(["a", "b"], ["rowGap"], rows)).toBe(false);
  });
});

describe("authored track structure and active subgrid (C-QA-01)", () => {
  const settings = (extra: Partial<GridContainerSettings>): GridContainerSettings => ({ ...DEFAULT_GRID_SETTINGS, ...extra });

  it("ignores entry ids and numbers, expands fixed repeats, keeps auto-repeats as groups", () => {
    const a = settings({ template: { columns: [{ id: "x", kind: "track", size: { kind: "length", length: { value: 16, unit: "px" } } }, { id: "y", kind: "track", size: { kind: "fr", fr: 1 } }] } });
    const b = settings({ template: { columns: [{ id: "q", kind: "track", size: { kind: "length", length: { value: 1, unit: "rem" } } }, { id: "r", kind: "track", size: { kind: "fr", fr: 2 } }] } });
    expect(trackStructure(a, "columns")).toBe(trackStructure(b, "columns"));
    const repeated = settings({ template: { columns: [{ id: "z", kind: "repeat", count: 2, tracks: [{ kind: "fr", fr: 1 }] }] } });
    const plain = settings({ template: { columns: [{ id: "1", kind: "track", size: { kind: "fr", fr: 1 } }, { id: "2", kind: "track", size: { kind: "fr", fr: 1 } }] } });
    expect(trackStructure(repeated, "columns")).toBe(trackStructure(plain, "columns"));
    expect(trackStructure(settings({ columns: 3 }), "columns")).toBe("minmax(length, fr) minmax(length, fr) minmax(length, fr)");
    expect(trackStructure(settings({ template: { columns: [{ id: "a", kind: "repeat", count: "auto-fill", tracks: [{ kind: "minmax", min: { kind: "length", length: { value: 100, unit: "px" } }, max: { kind: "fr", fr: 1 } }] }] } }), "columns")).toBe(
      "repeat(auto-fill, minmax(length, fr))",
    );
  });

  it("a subgrid axis is active only inside a Flow Grid parent", () => {
    const node: EditorElementNode = { id: "n", tag: "div", flowLayout: { display: "grid", grid: settings({ subgrid: { columns: true } }) } };
    const gridParent: EditorElementNode = { id: "p", tag: "div", flowLayout: { display: "grid", grid: settings({}) } };
    const blockParent: EditorElementNode = { id: "q", tag: "div" };
    expect(effectiveSubgrid(node, gridParent)).toBe("columns");
    expect(effectiveSubgrid(node, blockParent)).toBe("none");
  });

  it("the comparison reports resolved geometry and authored structure separately", () => {
    const nodes: EditorElementNode[] = [
      { id: "a", tag: "div", flowLayout: { display: "grid", grid: settings({ columns: 2 }) } },
      { id: "b", tag: "div", flowLayout: { display: "grid", grid: settings({ template: { columns: [{ id: "t", kind: "repeat", count: 2, tracks: [{ kind: "fr", fr: 1 }] }] } }) } },
    ];
    const rows = measured({ a: grid({ "grid-template-columns": "200px 200px", "row-gap": "16px" }), b: grid({ "grid-template-columns": "200px 200px", "row-gap": "16px" }) });
    const lines = compareContainerLayouts(nodes, [undefined, undefined], rows);
    const status = (label: string) => lines?.find((line) => line.label === label)?.status;
    expect(status("Column tracks (rendered)")).toBe("Shared");
    expect(status("Column track structure (authored)")).toBe("Mixed");
    expect(compareContainerLayouts(nodes, [undefined, undefined], null)?.find((line) => line.label === "Gaps")?.status).toBe("Unknown");
  });
});
