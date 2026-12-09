import { describe, expect, it } from "vitest";
import { UNMEASURABLE_ROW, type MeasuredStyles } from "@/features/inspector/utils/effectiveCss";
import { bulkSizeDisplay, effectiveSizeValue, physicalSizeFieldOf, sharedSizeValue } from "@/features/inspector/utils/sizeEffectiveValues";

/*
 * BC-17.7.D.1 (D-QA-01) — effective multi-selection Size values: used
 * width/height, computed limits with percentages resolved like the C.1.2
 * flex basis, logical fields through the element's writing mode, Unknown
 * with its reason. Rows stand in for computed styles.
 */

const box = { "box-sizing": "content-box", "padding-left": "0px", "padding-right": "0px", "padding-top": "0px", "padding-bottom": "0px", "border-left-width": "0px", "border-right-width": "0px", "border-top-width": "0px", "border-bottom-width": "0px" };
const el = (extra: Record<string, string>) => ({ ...box, "writing-mode": "horizontal-tb", position: "static", display: "block", "min-width": "auto", "max-width": "none", "min-height": "auto", "max-height": "none", width: "100px", height: "20px", ...extra });
const measured = (rows: Record<string, Record<string, string>>): MeasuredStyles => new Map(Object.entries(rows));

describe("used width / height (BC-17.7.D.1)", () => {
  it("identical authored percentages in parents of different widths render different px: Mixed", () => {
    const rows = measured({ a: el({ width: "200px" }), b: el({ width: "300px" }), p1: el({ width: "400px" }), p2: el({ width: "600px" }) });
    expect(sharedSizeValue(["a", "b"], "width", rows, ["p1", "p2"])).toEqual({ kind: "mixed" });
  });

  it("different units rendering the same px (10rem / 160px): Shared", () => {
    const rows = measured({ a: el({ width: "160px" }), b: el({ width: "160.004px" }) });
    expect(sharedSizeValue(["a", "b"], "width", rows, [undefined, undefined])).toEqual({ kind: "same", value: "160px" });
  });

  it("intrinsic sizes compare by what renders: Fit content over different text is Mixed, over equal boxes Shared", () => {
    expect(sharedSizeValue(["a", "b"], "width", measured({ a: el({ width: "106px" }), b: el({ width: "80px" }) }), []).kind).toBe("mixed");
    expect(sharedSizeValue(["a", "b"], "width", measured({ a: el({ width: "80px" }), b: el({ width: "80px" }) }), []).kind).toBe("same");
  });

  it("a box without a used size (auto: display none / contents / inline) and a missing or unmeasurable element are Unknown (unreadable), never the authored value", () => {
    const rows = measured({ a: el({ width: "100px" }), none: el({ width: "auto" }), locked: UNMEASURABLE_ROW });
    expect(sharedSizeValue(["a", "none"], "width", rows, [])).toEqual({ kind: "unresolved", reason: "unreadable" });
    expect(sharedSizeValue(["a", "locked"], "width", rows, [])).toEqual({ kind: "unresolved", reason: "unreadable" });
    expect(sharedSizeValue(["a", "missing"], "width", rows, [], () => "100px")).toEqual({ kind: "unresolved", reason: "unreadable" });
  });
});

describe("limits (BC-17.7.D.1)", () => {
  const parent = (width: string, extra: Record<string, string> = {}) => el({ width, height: "50px", ...extra });

  it("an inline-axis percentage resolves against the parent's content box: same % in different parents is Mixed, in equal parents Shared", () => {
    const rows = measured({ a: el({ "max-width": "50%" }), b: el({ "max-width": "50%" }), p1: parent("400px"), p2: parent("600px"), p3: parent("400px") });
    expect(sharedSizeValue(["a", "b"], "maxWidth", rows, ["p1", "p2"])).toEqual({ kind: "mixed" });
    expect(sharedSizeValue(["a", "b"], "maxWidth", rows, ["p1", "p3"])).toEqual({ kind: "same", value: "200px" });
  });

  it("border-box parents resolve against the content box", () => {
    const rows = measured({ a: el({ "min-width": "50%" }), p: parent("420px", { "box-sizing": "border-box", "padding-left": "10px", "padding-right": "10px" }) });
    expect(effectiveSizeValue("a", "minWidth", rows, "p")).toBe("200px~%");
  });

  it("a percentage beside an equal px length is Unknown (not-comparable); beside a different one Mixed", () => {
    const rows = measured({ a: el({ "max-width": "50%" }), b: el({ "max-width": "200px" }), c: el({ "max-width": "150px" }), p: parent("400px") });
    expect(sharedSizeValue(["a", "b"], "maxWidth", rows, ["p", "p"])).toEqual({ kind: "unresolved", reason: "not-comparable" });
    expect(sharedSizeValue(["a", "c"], "maxWidth", rows, ["p", "p"])).toEqual({ kind: "mixed" });
  });

  it("a block-axis percentage (possibly indefinite) compares by identity: same parent Shared, different parents Unknown", () => {
    const rows = measured({ a: el({ "max-height": "50%" }), b: el({ "max-height": "50%" }), p1: parent("400px"), p2: parent("400px") });
    expect(sharedSizeValue(["a", "b"], "maxHeight", rows, ["p1", "p1"])).toEqual({ kind: "same", value: "50%" });
    expect(sharedSizeValue(["a", "b"], "maxHeight", rows, ["p1", "p2"])).toEqual({ kind: "unresolved", reason: "not-comparable" });
  });

  it("in a vertical parent the inline axis is the height", () => {
    const rows = measured({ a: el({ "max-height": "50%" }), p: parent("400px", { "writing-mode": "vertical-rl", height: "300px" }) });
    expect(effectiveSizeValue("a", "maxHeight", rows, "p")).toBe("150px~%");
    expect(effectiveSizeValue("a", "maxWidth", measured({ a: el({ "max-width": "50%" }), p: parent("400px", { "writing-mode": "vertical-rl" }) }), "p")).toBe("50%@p");
  });

  it("a grid item, an absolutely positioned element and a calc() with a percentage compare by identity only", () => {
    const rows = measured({
      g: el({ "max-width": "50%" }),
      abs: el({ "max-width": "50%", position: "absolute" }),
      calc: el({ "max-width": "calc(50% + 4px)" }),
      grid: parent("400px", { display: "grid" }),
      p: parent("400px"),
    });
    expect(effectiveSizeValue("g", "maxWidth", rows, "grid")).toBe("50%@g");
    expect(effectiveSizeValue("abs", "maxWidth", rows, "p")).toBe("50%@abs");
    expect(effectiveSizeValue("calc", "maxWidth", rows, "p")).toBe("calc(50% + 4px)@p");
  });

  it("an auto minimum is 0 in block flow and the content-based minimum (kept as auto) in Flexbox/Grid", () => {
    const rows = measured({ a: el({}), b: el({ "min-width": "0px" }), block: parent("400px"), flex: parent("400px", { display: "flex" }) });
    expect(sharedSizeValue(["a", "b"], "minWidth", rows, ["block", "block"])).toEqual({ kind: "same", value: "0px" });
    expect(sharedSizeValue(["a", "b"], "minWidth", rows, ["flex", "flex"])).toEqual({ kind: "mixed" });
  });

  it("an unrendered element's limit falls back to an absolute authored px (or none) only", () => {
    const rows = measured({ a: el({ "max-width": "300px" }) });
    expect(sharedSizeValue(["a", "gone"], "maxWidth", rows, [], (index) => (index === 1 ? "300px" : undefined))).toEqual({ kind: "same", value: "300px" });
    expect(sharedSizeValue(["a", "gone"], "maxWidth", rows, [], (index) => (index === 1 ? "20rem" : undefined))).toEqual({ kind: "unresolved", reason: "unreadable" });
  });
});

describe("logical fields and display (BC-17.7.D.1)", () => {
  it("a logical field reads the physical property its own writing mode maps it to", () => {
    expect(physicalSizeFieldOf("inlineSize", "vertical-rl")).toBe("height");
    expect(physicalSizeFieldOf("maxBlockSize", "horizontal-tb")).toBe("maxHeight");
    const rows = measured({ a: el({ "writing-mode": "vertical-rl", height: "120px" }), b: el({ width: "120px" }) });
    expect(sharedSizeValue(["a", "b"], "inlineSize", rows, [])).toEqual({ kind: "same", value: "120px" });
  });

  it("authored shown only when effectively Shared, identical and not overridden; otherwise the effective result as a hint", () => {
    const same = { kind: "same", value: "160px" } as const;
    expect(bulkSizeDisplay(same, { same: true, value: "10rem", overridden: false })).toEqual({ kind: "authored", value: "10rem" });
    expect(bulkSizeDisplay(same, { same: false, value: "10rem", overridden: false }, (value) => `${value} rendered`)).toEqual({ kind: "effective", shared: { kind: "same-other", label: "160px rendered" } });
    expect(bulkSizeDisplay(same, { same: true, value: "10rem", overridden: true }).kind).toBe("effective");
    expect(bulkSizeDisplay({ kind: "mixed" }, { same: true, value: "50%", overridden: false })).toEqual({ kind: "effective", shared: { kind: "mixed" } });
  });
});
