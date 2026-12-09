import { describe, expect, it } from "vitest";
import type { EditorElementNode } from "@/features/editor/types/document";
import { DEFAULT_GRID_SETTINGS, type GridContainerSettings } from "@/features/editor/types/flowLayout";
import { UNMEASURABLE_ROW, type MeasuredStyles } from "@/features/inspector/utils/effectiveCss";
import { compareContainerLayouts } from "@/features/inspector/utils/layoutComparison";
import {
  canonicalPlacement,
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
// "@definite-inline": the sizing-context annotation (useSizingMeasurement) — a definite inline size unless a test says otherwise.
const grid = (extra: Record<string, string>) => ({ display: "grid", "writing-mode": "horizontal-tb", width: "402px", height: "202px", "@definite-inline": "true", ...BOX, ...extra });
const measured = (rows: Record<string, Record<string, string>>): MeasuredStyles => new Map(Object.entries(rows));

describe("effective layout values (C-QA-01)", () => {
  it("reads every layout property in one pass", () => {
    expect(LAYOUT_MEASURED_PROPERTIES).toEqual(expect.arrayContaining(["grid-template-columns", "row-gap", "justify-self", "flex-basis", "width", "box-sizing", "writing-mode"]));
  });

  it("16px and 1rem gaps are Shared; 1em under different font sizes is Mixed", () => {
    // Both authored forms compute to 16px; 1em at 20px computes to 20px.
    const rows = measured({ a: grid({ "row-gap": "16px" }), b: grid({ "row-gap": "16px" }), c: grid({ "row-gap": "20px" }) });
    expect(sharedLayoutValue(["a", "b"], "rowGap", rows)).toEqual({ kind: "same", value: "16px" });
    expect(sharedLayoutValue(["a", "c"], "rowGap", rows)).toEqual({ kind: "mixed" });
  });

  it("percentage column gaps resolve against each container's content box (inline size)", () => {
    // 10% of a 400px content box (402 − 2 × 1px border) = 40px.
    const rows = measured({
      a: grid({ "column-gap": "10%", "row-gap": "10%" }),
      b: grid({ "column-gap": "40px", "row-gap": "20px" }),
      c: grid({ "column-gap": "10%", width: "802px" }),
    });
    expect(effectiveLayoutValue("a", "columnGap", rows)).toBe("40px~%");
    // BC-17.7.D.1 (D-QA-06): a percentage beside an equal px gap isn't established equivalence (a shrink-to-fit
    // container lays them out differently; a measured px size doesn't prove definiteness) — Unknown, not Shared.
    expect(sharedLayoutValue(["a", "b"], "columnGap", rows)).toEqual({ kind: "unresolved", reason: "not-comparable" });
    // Two percentages resolving to the same px: Shared.
    expect(sharedLayoutValue(["a", "a2"], "columnGap", measured({ a: grid({ "column-gap": "10%" }), a2: grid({ "column-gap": "10%" }) }))).toEqual({ kind: "same", value: "40px" });
    // The same 10% in a wider box is a different gap.
    expect(sharedLayoutValue(["a", "c"], "columnGap", rows).kind).toBe("mixed");
    // A percentage whose box can't be read is Unknown, never a guess.
    expect(effectiveLayoutValue("x", "columnGap", measured({ x: { display: "grid", "writing-mode": "horizontal-tb", "column-gap": "10%", width: "auto", "@definite-inline": "true" } }))).toBeUndefined();
  });

  it("BC-17.7.D: in vertical modes a percentage column gap resolves against the height (the inline size), in Flex and Grid", () => {
    // Three-engine probe: a 400 × 200 vertical-rl container with gap: 10% → column gap 20px (10% of 200), not 40px.
    const rows = measured({
      v: grid({ "writing-mode": "vertical-rl", "column-gap": "10%" }),
      vf: { ...grid({ "writing-mode": "vertical-lr", "column-gap": "10%" }), display: "flex" },
      px20: grid({ "writing-mode": "vertical-rl", "column-gap": "20px" }),
      h: grid({ "column-gap": "10%" }),
    });
    expect(effectiveLayoutValue("v", "columnGap", rows)).toBe("20px~%");
    expect(effectiveLayoutValue("vf", "columnGap", rows)).toBe("20px~%");
    // D-QA-06: equal px beside a percentage is Unknown; resolved against the width (40px) it would read Mixed.
    expect(sharedLayoutValue(["v", "px20"], "columnGap", rows)).toEqual({ kind: "unresolved", reason: "not-comparable" });
    expect(sharedLayoutValue(["v", "vf"], "columnGap", rows)).toEqual({ kind: "same", value: "20px" });
    // The same 10% in a horizontal and a vertical container of the same box: 40px vs 20px.
    expect(sharedLayoutValue(["v", "h"], "columnGap", rows).kind).toBe("mixed");
  });

  it("D1-QA-04: two percentage gaps with equal px are Shared only when both containers' inline sizes are definite; an indefinite (shrink-to-fit, item-sized) container compares by identity", () => {
    const rows = measured({
      definite: grid({ "column-gap": "10%" }),
      definite2: grid({ "column-gap": "10%" }),
      intrinsic: grid({ "column-gap": "10%", "@definite-inline": "false" }),
      intrinsic2: grid({ "column-gap": "10%", "@definite-inline": "false" }),
      flexIntrinsic: { ...grid({ "writing-mode": "vertical-rl", "column-gap": "10%", "@definite-inline": "false" }), display: "flex" },
    });
    expect(sharedLayoutValue(["definite", "definite2"], "columnGap", rows)).toEqual({ kind: "same", value: "40px" });
    expect(effectiveLayoutValue("intrinsic", "columnGap", rows)).toBe("10%@intrinsic");
    expect(sharedLayoutValue(["definite", "intrinsic"], "columnGap", rows)).toEqual({ kind: "unresolved", reason: "not-comparable" });
    expect(sharedLayoutValue(["intrinsic", "intrinsic2"], "columnGap", rows)).toEqual({ kind: "unresolved", reason: "not-comparable" });
    expect(effectiveLayoutValue("flexIntrinsic", "columnGap", rows)).toBe("10%@flexIntrinsic");
    // Identity-only safeguard kept: one element's own value equals itself.
    expect(sharedLayoutValue(["intrinsic", "intrinsic"], "columnGap", rows)).toEqual({ kind: "same", value: "10%" });
  });

  it("BC-17.7.D: a percentage row gap (block axis, possibly indefinite) is compared by identity only — Unknown (not comparable) across containers", () => {
    const rows = measured({ a: grid({ "row-gap": "10%" }), b: grid({ "row-gap": "10%" }), px: grid({ "row-gap": "20px" }) });
    expect(sharedLayoutValue(["a", "b"], "rowGap", rows)).toEqual({ kind: "unresolved", reason: "not-comparable" });
    expect(sharedLayoutValue(["a", "px"], "rowGap", rows)).toEqual({ kind: "unresolved", reason: "not-comparable" });
    // Identical records whose value depends on the container don't fan out to one shared editor.
    expect(noKnownDifference(["a", "b"], ["rowGap"], rows)).toBe(false);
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

  it("placement is compared per axis: a start span 1 before an end span is not an auto start (C.1.1, probed)", () => {
    // Three engines: span 1 / span 2 occupies ONE column (the end span is ignored); auto / span 2 occupies two.
    expect(canonicalPlacement("span 1", "span 2")).toEqual(["auto", "auto"]);
    expect(canonicalPlacement("auto", "span 2")).toEqual(["span 2", "auto"]);
    const rows = measured({ a: { "grid-column-start": "span 1", "grid-column-end": "span 2" }, b: { "grid-column-start": "auto", "grid-column-end": "span 2" } });
    expect(sharedLayoutValue(["a", "b"], "columnStart", rows).kind).toBe("mixed");
    // Equivalences the probe confirmed stay Shared.
    const same = (x: [string, string], y: [string, string]) => expect(canonicalPlacement(...x)).toEqual(canonicalPlacement(...y));
    same(["span 1", "auto"], ["auto", "auto"]);
    same(["auto", "span 1"], ["auto", "auto"]);
    same(["span 1", "span 1"], ["auto", "auto"]);
    same(["2", "span 1"], ["2", "auto"]);
    same(["span 1", "3"], ["auto", "3"]);
    same(["span 2", "span 3"], ["span 2", "auto"]);
    same(["auto", "span 2"], ["span 2", "auto"]);
    same(["span 1", "-1"], ["auto", "-1"]);
    same(["a", "span 1"], ["a", "auto"]);
  });

  it("flex-start equals start only on an axis that isn't reversed (C.1.1, probed)", () => {
    const rows = measured({
      row: { display: "flex", "flex-direction": "row", "flex-wrap": "nowrap", "justify-content": "flex-start", "align-items": "flex-start" },
      rowStart: { display: "flex", "flex-direction": "row", "flex-wrap": "nowrap", "justify-content": "start", "align-items": "start" },
      rev: { display: "flex", "flex-direction": "row-reverse", "flex-wrap": "nowrap", "justify-content": "flex-start", "align-items": "flex-start" },
      revStart: { display: "flex", "flex-direction": "row-reverse", "flex-wrap": "nowrap", "justify-content": "start", "align-items": "start" },
      revNormal: { display: "flex", "flex-direction": "row-reverse", "flex-wrap": "nowrap", "justify-content": "normal" },
      wrapRev: { display: "flex", "flex-direction": "row", "flex-wrap": "wrap-reverse", "align-items": "flex-start", "align-content": "flex-start" },
      wrapRevStart: { display: "flex", "flex-direction": "row", "flex-wrap": "wrap-reverse", "align-items": "start", "align-content": "start" },
      item: { "align-self": "flex-start" },
      itemStart: { "align-self": "start" },
    });
    expect(sharedLayoutValue(["row", "rowStart"], "justifyContent", rows).kind).toBe("same");
    // row-reverse: flex-start (and normal) pack at the right, start at the left.
    expect(sharedLayoutValue(["rev", "revStart"], "justifyContent", rows).kind).toBe("mixed");
    expect(sharedLayoutValue(["rev", "revNormal"], "justifyContent", rows)).toEqual({ kind: "same", value: "flex-start" });
    expect(sharedLayoutValue(["rev", "revStart"], "alignItems", rows).kind).toBe("same");
    // wrap-reverse flips the cross axis.
    expect(sharedLayoutValue(["wrapRev", "wrapRevStart"], "alignItems", rows).kind).toBe("mixed");
    expect(sharedLayoutValue(["wrapRev", "wrapRevStart"], "alignContent", rows).kind).toBe("mixed");
    expect(sharedLayoutValue(["item", "itemStart"], "alignSelf", rows, ["row", "row"]).kind).toBe("same");
    expect(sharedLayoutValue(["item", "itemStart"], "alignSelf", rows, ["wrapRev", "wrapRev"]).kind).toBe("mixed");
  });

  it("a percentage basis in a column container is compared by identity only (C.1.1, probed)", () => {
    // Probed: in a column container with an auto height, 25% behaves as content (30px of a 400px container).
    const column = { display: "flex", "flex-direction": "column", "writing-mode": "horizontal-tb", width: "100px", height: "400px", ...BOX, "border-top-width": "0px", "border-bottom-width": "0px" };
    const rows = measured({ c1: column, c2: column, a: { "flex-basis": "25%" }, b: { "flex-basis": "25%" }, x: { "flex-basis": "100px" } });
    // Same percentage, same parent: equal whatever the definiteness.
    expect(sharedLayoutValue(["a", "b"], "flexBasis", rows, ["c1", "c1"])).toEqual({ kind: "same", value: "25%" });
    // Different parents, or a length: can't be compared reliably — Unknown, never Shared.
    expect(sharedLayoutValue(["a", "b"], "flexBasis", rows, ["c1", "c2"]).kind).toBe("unresolved");
    expect(sharedLayoutValue(["a", "x"], "flexBasis", rows, ["c1", "c1"]).kind).toBe("unresolved");
  });

  it("a row (inline-axis) percentage basis resolves against the parent's final main size, as a percentage (C.1.2)", () => {
    const flex = (direction: string, mode: string, width: number, height: number) => ({ display: "flex", "flex-direction": direction, "writing-mode": mode, width: `${width}px`, height: `${height}px`, ...BOX, "border-top-width": "0px", "border-right-width": "0px", "border-bottom-width": "0px", "border-left-width": "0px" });
    const rows = measured({
      row400: flex("row", "horizontal-tb", 400, 100),
      row800: flex("row", "horizontal-tb", 800, 100),
      reverse400: flex("row-reverse", "horizontal-tb", 400, 50),
      vertical: flex("row", "vertical-rl", 100, 400),
      verticalWide: flex("row", "vertical-lr", 400, 800),
      a: { "flex-basis": "25%" },
      b: { "flex-basis": "25%" },
      half: { "flex-basis": "50%" },
      px100: { "flex-basis": "100px" },
      px200: { "flex-basis": "200px" },
    });
    // Two percentages resolving to the same px (same or different parents, any writing mode): Shared, shown as px.
    expect(sharedLayoutValue(["a", "b"], "flexBasis", rows, ["row400", "reverse400"])).toEqual({ kind: "same", value: "100px" });
    expect(sharedLayoutValue(["a", "half"], "flexBasis", rows, ["row800", "vertical"])).toEqual({ kind: "same", value: "200px" });
    expect(sharedLayoutValue(["a", "b"], "flexBasis", rows, ["row800", "verticalWide"])).toEqual({ kind: "same", value: "200px" });
    // Probed: in a vertical writing mode the row main axis is the HEIGHT (25% of 400px high = 100px, not 25% of 100px wide).
    expect(sharedLayoutValue(["a", "b"], "flexBasis", rows, ["row400", "vertical"])).toEqual({ kind: "same", value: "100px" });
    // Different resolved sizes: Mixed.
    expect(sharedLayoutValue(["a", "b"], "flexBasis", rows, ["row400", "row800"]).kind).toBe("mixed");
    expect(sharedLayoutValue(["a", "px200"], "flexBasis", rows, ["row400", "row400"]).kind).toBe("mixed");
    // A percentage beside an equal px length: a measured size doesn't establish definiteness (shrink-to-fit
    // containers size differently for the two in Chromium) — Unknown, never Shared.
    expect(sharedLayoutValue(["a", "px100"], "flexBasis", rows, ["row400", "row400"])).toEqual({ kind: "unresolved", reason: "not-comparable" });
    // Plain lengths still compare directly.
    expect(sharedLayoutValue(["px100", "px100"], "flexBasis", rows, ["row400", "vertical"])).toEqual({ kind: "same", value: "100px" });
  });

  it("a column (block-axis) percentage basis is identity-only in every writing mode; calc() with % too (C.1.2)", () => {
    const flex = (direction: string, mode: string) => ({ display: "flex", "flex-direction": direction, "writing-mode": mode, width: "400px", height: "400px", ...BOX });
    const rows = measured({
      colV1: flex("column", "vertical-rl"),
      colV2: flex("column-reverse", "vertical-lr"),
      row1: flex("row", "horizontal-tb"),
      row2: flex("row", "horizontal-tb"),
      noMode: { display: "flex", "flex-direction": "row", width: "400px", height: "400px", ...BOX },
      a: { "flex-basis": "25%" },
      b: { "flex-basis": "25%" },
      calc: { "flex-basis": "calc(10% + 4px)" },
      calc2: { "flex-basis": "calc(10% + 4px)" },
    });
    // Probed: column in vertical-rl is the WIDTH (block axis), and an indefinite block size makes 25% behave as content.
    expect(sharedLayoutValue(["a", "b"], "flexBasis", rows, ["colV1", "colV1"])).toEqual({ kind: "same", value: "25%" });
    expect(sharedLayoutValue(["a", "b"], "flexBasis", rows, ["colV1", "colV2"]).kind).toBe("unresolved");
    expect(sharedLayoutValue(["calc", "calc2"], "flexBasis", rows, ["row1", "row1"])).toEqual({ kind: "same", value: "calc(10% + 4px)" });
    expect(sharedLayoutValue(["calc", "calc2"], "flexBasis", rows, ["row1", "row2"]).kind).toBe("unresolved");
    // The parent's writing mode unreadable: the main axis can't be established — Unknown.
    expect(effectiveLayoutValue("a", "flexBasis", rows, "noMode")).toBeUndefined();
  });

  it("Unknown only for an element that can't be read; a known difference still wins", () => {
    const rows = measured({ a: grid({ "row-gap": "16px" }), b: grid({ "row-gap": "20px" }), locked: UNMEASURABLE_ROW });
    expect(sharedLayoutValue(["a", "missing"], "rowGap", rows)).toEqual({ kind: "unresolved", reason: "unreadable" });
    expect(sharedLayoutValue(["a", "locked"], "rowGap", rows).kind).toBe("unresolved");
    expect(sharedLayoutValue(["a", "b", "missing"], "rowGap", rows).kind).toBe("mixed");
    // BC-17.7.D.1 (D-QA-02): an unreadable element blocks the shared editor too (Unknown, not Shared).
    expect(noKnownDifference(["a", "missing"], ["rowGap"], rows)).toBe(false);
    expect(noKnownDifference(["a", "locked"], ["rowGap"], rows)).toBe(false);
    expect(noKnownDifference(["a", "a"], ["rowGap"], rows)).toBe(true);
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

  it("a subgrid axis is active exactly when its computed track list is a subgrid line-name list (C.1.2, probed)", () => {
    const node: EditorElementNode = { id: "n", tag: "div", flowLayout: { display: "grid", grid: settings({ subgrid: { columns: true, rows: true } }) } };
    const at = (columns: string, rows: string) => effectiveSubgrid(node, measured({ n: { "grid-template-columns": columns, "grid-template-rows": rows } }));
    // Active (every engine): "subgrid [] [] []" per active axis, independently.
    expect(at("subgrid [] [] []", "subgrid [] [] []")).toBe("columns rows");
    expect(at("subgrid [] [] []", "70px")).toBe("columns");
    expect(at("160px", "subgrid [a] [] [b]")).toBe("rows");
    // Inactive while authored (non-grid parent, absolute/fixed, layout/paint/strict/content containment,
    // container-type size/inline-size, content-visibility auto/hidden): Chromium/Firefox report tracks
    // or "none", WebKit a bare "subgrid" — never active because the flag exists or the parent is a Grid.
    expect(at("160px", "35px 35px")).toBe("none");
    expect(at("0px", "35px 35px")).toBe("none");
    expect(at("subgrid", "35px 35px")).toBe("none");
    expect(at("subgrid", "none")).toBe("none");
    // Unreadable: Unknown, not a guess.
    expect(effectiveSubgrid(node, measured({}))).toBeUndefined();
    expect(effectiveSubgrid(node, measured({ n: UNMEASURABLE_ROW }))).toBeUndefined();
  });

  it("the comparison reports resolved geometry and authored structure separately", () => {
    const nodes: EditorElementNode[] = [
      { id: "a", tag: "div", flowLayout: { display: "grid", grid: settings({ columns: 2 }) } },
      { id: "b", tag: "div", flowLayout: { display: "grid", grid: settings({ template: { columns: [{ id: "t", kind: "repeat", count: 2, tracks: [{ kind: "fr", fr: 1 }] }] } }) } },
    ];
    const rows = measured({ a: grid({ "grid-template-columns": "200px 200px", "row-gap": "16px" }), b: grid({ "grid-template-columns": "200px 200px", "row-gap": "16px" }) });
    const lines = compareContainerLayouts(nodes, rows);
    const status = (label: string) => lines?.find((line) => line.label === label)?.status;
    expect(status("Column tracks (rendered)")).toBe("Shared");
    expect(status("Column track structure (authored)")).toBe("Mixed");
    expect(compareContainerLayouts(nodes, null)?.find((line) => line.label === "Gaps")?.status).toBe("Unknown");
  });
});
