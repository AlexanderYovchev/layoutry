import { describe, expect, it } from "vitest";
import { UNMEASURABLE_ROW, type MeasuredStyles } from "@/features/inspector/utils/effectiveCss";
import type { EditorElementNode } from "@/features/editor/types/document";
import { documentWritingModeIsDefault } from "@/features/inspector/utils/sizingContext";
import { bulkSizeDisplay, effectiveSizeValue, physicalSizeFieldOf, sharedSizeValue, unrenderedLimitFallback } from "@/features/inspector/utils/sizeEffectiveValues";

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

describe("limits (BC-17.7.D.1, D1-QA-01 corrections)", () => {
  // A parent row: definite inline size unless said otherwise (the annotation useSizingMeasurement adds).
  const parent = (width: string, extra: Record<string, string> = {}) => el({ width, height: "50px", "@definite-inline": "true", ...extra });
  // A child row whose DOM parent is `parentId` (rendered directly inside it).
  const child = (parentId: string, extra: Record<string, string> = {}) => el({ "@dom-parent": parentId, ...extra });

  it("an inline-axis percentage of a definite parent resolves against its content box: same % in different parents is Mixed, in equal parents Shared", () => {
    const rows = measured({ a: child("p1", { "max-width": "50%" }), b: child("p2", { "max-width": "50%" }), c: child("p3", { "max-width": "50%" }), p1: parent("400px"), p2: parent("600px"), p3: parent("400px") });
    expect(sharedSizeValue(["a", "b"], "maxWidth", rows, ["p1", "p2"])).toEqual({ kind: "mixed" });
    expect(sharedSizeValue(["a", "c"], "maxWidth", rows, ["p1", "p3"])).toEqual({ kind: "same", value: "200px" });
  });

  it("border-box parents resolve against the content box", () => {
    const rows = measured({ a: child("p", { "min-width": "50%" }), p: parent("420px", { "box-sizing": "border-box", "padding-left": "10px", "padding-right": "10px" }) });
    expect(effectiveSizeValue("a", "minWidth", rows, "p")).toBe("200px~%");
  });

  it("D1-QA-01: a percentage of an indefinite (shrink-to-fit, item-sized, orthogonal) inline size compares by identity — equal parent widths are not Shared", () => {
    const rows = measured({ a: child("p1", { "max-width": "50%" }), b: child("p2", { "max-width": "50%" }), p1: parent("400px", { "@definite-inline": "false" }), p2: parent("400px", { "@definite-inline": "false" }) });
    expect(effectiveSizeValue("a", "maxWidth", rows, "p1")).toBe("50%@p1");
    expect(sharedSizeValue(["a", "b"], "maxWidth", rows, ["p1", "p2"])).toEqual({ kind: "unresolved", reason: "not-comparable" });
  });

  it("D1-QA-01: when the document parent isn't the rendered containing block (a wrapper, display: contents, an inline parent) the percentage compares by identity with the element", () => {
    const rows = measured({
      wrapped: child("wrapper", { "max-width": "50%" }),
      inContents: child("contents", { "max-width": "50%" }),
      inInline: child("inline", { "max-width": "50%" }),
      p: parent("400px"),
      contents: parent("400px", { display: "contents" }),
      inline: parent("400px", { display: "inline" }),
    });
    expect(effectiveSizeValue("wrapped", "maxWidth", rows, "p")).toBe("50%@wrapped");
    expect(effectiveSizeValue("inContents", "maxWidth", rows, "contents")).toBe("50%@inContents");
    expect(effectiveSizeValue("inInline", "maxWidth", rows, "inline")).toBe("50%@inInline");
  });

  it("a percentage beside an equal px length is Unknown (not-comparable); beside a different one Mixed", () => {
    const rows = measured({ a: child("p", { "max-width": "50%" }), b: child("p", { "max-width": "200px" }), c: child("p", { "max-width": "150px" }), p: parent("400px") });
    expect(sharedSizeValue(["a", "b"], "maxWidth", rows, ["p", "p"])).toEqual({ kind: "unresolved", reason: "not-comparable" });
    expect(sharedSizeValue(["a", "c"], "maxWidth", rows, ["p", "p"])).toEqual({ kind: "mixed" });
  });

  it("min() / max() of a percentage and px resolve against a definite reference", () => {
    const rows = measured({ a: child("p", { "max-width": "min(100%, 300px)" }), b: child("p", { "max-width": "max(50%, 100px)" }), p: parent("400px") });
    expect(effectiveSizeValue("a", "maxWidth", rows, "p")).toBe("300px~%");
    expect(effectiveSizeValue("b", "maxWidth", rows, "p")).toBe("200px~%");
  });

  it("a block-axis percentage (possibly indefinite) compares by identity: same parent Shared, different parents Unknown", () => {
    const rows = measured({ a: child("p1", { "max-height": "50%" }), b: child("p1", { "max-height": "50%" }), c: child("p2", { "max-height": "50%" }), p1: parent("400px"), p2: parent("400px") });
    expect(sharedSizeValue(["a", "b"], "maxHeight", rows, ["p1", "p1"])).toEqual({ kind: "same", value: "50%" });
    expect(sharedSizeValue(["a", "c"], "maxHeight", rows, ["p1", "p2"])).toEqual({ kind: "unresolved", reason: "not-comparable" });
  });

  it("in a vertical parent the inline axis is the height", () => {
    const rows = measured({ a: child("p", { "max-height": "50%" }), b: child("p", { "max-width": "50%" }), p: parent("400px", { "writing-mode": "vertical-rl", height: "300px" }) });
    expect(effectiveSizeValue("a", "maxHeight", rows, "p")).toBe("150px~%");
    expect(effectiveSizeValue("b", "maxWidth", rows, "p")).toBe("50%@p");
  });

  it("a grid item, an absolutely positioned element and a calc() with a percentage compare by identity only", () => {
    const rows = measured({
      g: child("grid", { "max-width": "50%" }),
      abs: child("p", { "max-width": "50%", position: "absolute" }),
      calc: child("p", { "max-width": "calc(50% + 4px)" }),
      grid: parent("400px", { display: "grid" }),
      p: parent("400px"),
    });
    expect(effectiveSizeValue("g", "maxWidth", rows, "grid")).toBe("50%@g");
    expect(effectiveSizeValue("abs", "maxWidth", rows, "p")).toBe("50%@abs");
    expect(effectiveSizeValue("calc", "maxWidth", rows, "p")).toBe("calc(50% + 4px)@p");
  });

  it("intrinsic keyword limits compare by identity per element", () => {
    const rows = measured({ a: child("p", { "max-width": "max-content" }), b: child("p", { "max-width": "max-content" }), p: parent("400px") });
    expect(sharedSizeValue(["a", "b"], "maxWidth", rows, ["p", "p"])).toEqual({ kind: "unresolved", reason: "not-comparable" });
  });

  it("D1-QA-01: an automatic minimum is 0 in block flow, a flex cross axis, a scroll container and out of flow; content-based (identity) on a flex main axis, a grid item and a ratio box", () => {
    const rows = measured({
      blockA: child("block", {}), blockB: child("block", { "min-width": "0px" }),
      mainA: child("flex", {}), mainB: child("flex", { "min-width": "0px" }),
      crossA: child("flex", {}), scroll: child("flex", { "overflow-x": "auto", "overflow-y": "auto" }),
      gridA: child("grid", {}), ratio: child("block", { "aspect-ratio": "16 / 9" }), abs: child("flex", { position: "absolute" }),
      block: parent("400px"), flex: parent("400px", { display: "flex", "flex-direction": "row" }), grid: parent("400px", { display: "grid" }),
    });
    expect(sharedSizeValue(["blockA", "blockB"], "minWidth", rows, ["block", "block"])).toEqual({ kind: "same", value: "0px" });
    expect(sharedSizeValue(["mainA", "mainB"], "minWidth", rows, ["flex", "flex"])).toEqual({ kind: "unresolved", reason: "not-comparable" });
    expect(effectiveSizeValue("crossA", "minHeight", rows, "flex")).toBe("0px");
    expect(effectiveSizeValue("scroll", "minWidth", rows, "flex")).toBe("0px");
    expect(effectiveSizeValue("abs", "minWidth", rows, "flex")).toBe("0px");
    expect(effectiveSizeValue("gridA", "minWidth", rows, "grid")).toBe("auto@gridA");
    expect(effectiveSizeValue("ratio", "minHeight", rows, "block")).toBe("auto@ratio");
  });

  it("D11-QA-01: a preferred aspect ratio makes the automatic minimum content-based out of flow and on a flex cross axis; an in-flow scroll container stays 0", () => {
    const rows = measured({
      absRatio: child("block", { position: "absolute", "aspect-ratio": "1 / 1" }),
      absRatioHidden: child("block", { position: "absolute", "aspect-ratio": "1 / 1", "overflow-x": "hidden", "overflow-y": "hidden" }),
      absPlain: child("block", { position: "absolute" }),
      crossRatio: child("flex", { "aspect-ratio": "1 / 1" }),
      crossAutoRatio: child("flex", { "aspect-ratio": "auto 1 / 1" }),
      blockRatioScroll: child("block", { "aspect-ratio": "1 / 1", "overflow-x": "auto", "overflow-y": "auto" }),
      blockRatioClip: child("block", { "aspect-ratio": "1 / 1", "overflow-x": "clip", "overflow-y": "visible" }),
      block: parent("400px"), flex: parent("400px", { display: "flex", "flex-direction": "row" }),
    });
    expect(effectiveSizeValue("absRatio", "minHeight", rows, "block")).toBe("auto@absRatio");
    // WebKit keeps the content-based minimum for an out-of-flow ratio box even as a scroll container.
    expect(effectiveSizeValue("absRatioHidden", "minHeight", rows, "block")).toBe("auto@absRatioHidden");
    expect(effectiveSizeValue("absPlain", "minHeight", rows, "block")).toBe("0px");
    expect(effectiveSizeValue("crossRatio", "minHeight", rows, "flex")).toBe("auto@crossRatio");
    expect(effectiveSizeValue("crossAutoRatio", "minHeight", rows, "flex")).toBe("auto@crossAutoRatio");
    expect(effectiveSizeValue("blockRatioScroll", "minHeight", rows, "block")).toBe("0px");
    // overflow: clip doesn't make a scroll container.
    expect(effectiveSizeValue("blockRatioClip", "minHeight", rows, "block")).toBe("auto@blockRatioClip");
  });

  it("D11-QA-01: Chromium / WebKit report an automatic minimum as 0px outside flex and grid — a computed 0 on a ratio box is real only when authored", () => {
    const rows = measured({
      disguised: child("block", { "aspect-ratio": "1 / 1", "min-height": "0px" }),
      authored: child("block", { "aspect-ratio": "1 / 1", "min-height": "0px", "@min-authored": "height" }),
      authoredOther: child("block", { "aspect-ratio": "1 / 1", "min-height": "0px", "@min-authored": "width" }),
      absDisguised: child("block", { position: "absolute", "aspect-ratio": "1 / 1", "min-height": "0px" }),
      flexItem: child("flex", { "aspect-ratio": "1 / 1", "min-height": "0px" }),
      noRatio: child("block", { "min-height": "0px" }),
      block: parent("400px"), flex: parent("400px", { display: "flex", "flex-direction": "row" }),
    });
    expect(effectiveSizeValue("disguised", "minHeight", rows, "block")).toBe("auto@disguised");
    expect(effectiveSizeValue("authored", "minHeight", rows, "block")).toBe("0px");
    expect(effectiveSizeValue("authoredOther", "minHeight", rows, "block")).toBe("auto@authoredOther");
    expect(effectiveSizeValue("absDisguised", "minHeight", rows, "block")).toBe("auto@absDisguised");
    // An in-flow flex item reports a real automatic minimum as "auto" in every engine: its 0 is real (the Canvas prints it).
    expect(effectiveSizeValue("flexItem", "minHeight", rows, "flex")).toBe("0px");
    // Without a ratio the automatic minimum is 0 anyway.
    expect(effectiveSizeValue("noRatio", "minHeight", rows, "block")).toBe("0px");
    expect(sharedSizeValue(["disguised", "authored"], "minHeight", rows, ["block", "block"])).toEqual({ kind: "unresolved", reason: "not-comparable" });
  });

  it("an unrendered element's limit falls back to an absolute authored px (or none) only", () => {
    const rows = measured({ a: el({ "max-width": "300px" }) });
    expect(sharedSizeValue(["a", "gone"], "maxWidth", rows, [], (index) => (index === 1 ? "300px" : undefined))).toEqual({ kind: "same", value: "300px" });
    expect(sharedSizeValue(["a", "gone"], "maxWidth", rows, [], (index) => (index === 1 ? "20rem" : undefined))).toEqual({ kind: "unresolved", reason: "unreadable" });
  });
});

describe("unrendered limit fallback (D1-QA-01)", () => {
  const flowParent: EditorElementNode = { id: "p", tag: "div" };
  it("prints only what the compiled CSS would and nothing overrides: a contained Flow max, a logical override and a relative unit don't fall back", () => {
    expect(unrenderedLimitFallback({ id: "a", tag: "div", sizeConstraints: { maxWidth: 300 } }, flowParent, "maxWidth")).toBe("300px");
    // An authored width makes the Flow containment print min(100%, 300px): not an absolute px.
    expect(unrenderedLimitFallback({ id: "a", tag: "div", size: { width: { value: 500, unit: "px" } }, sizeConstraints: { maxWidth: 300 } }, flowParent, "maxWidth")).toBeUndefined();
    expect(unrenderedLimitFallback({ id: "a", tag: "div", sizeConstraints: { maxWidth: 300 }, logicalSize: { maxInlineSize: { value: 200, unit: "px" } } }, flowParent, "maxWidth")).toBeUndefined();
    expect(unrenderedLimitFallback({ id: "a", tag: "div", sizeConstraints: { maxWidth: { value: 20, unit: "rem" } } }, flowParent, "maxWidth")).toBeUndefined();
    expect(unrenderedLimitFallback({ id: "a", tag: "div" }, flowParent, "width")).toBeUndefined();
  });

  it("with a known horizontal-tb writing mode the logical ↔ physical mapping is exact; unknown, a logical limit of the same kind blocks both axes", () => {
    const node: EditorElementNode = { id: "a", tag: "div", sizeConstraints: { minWidth: 10, minHeight: 30 }, logicalSize: { minBlockSize: { value: 20, unit: "px" } } };
    // horizontal: min-block-size maps to min-height only — min-width is not overridden.
    expect(unrenderedLimitFallback(node, flowParent, "minWidth", true)).toBe("10px");
    expect(unrenderedLimitFallback(node, flowParent, "minHeight", true)).toBeUndefined();
    expect(unrenderedLimitFallback(node, flowParent, "minWidth", false)).toBeUndefined();
    // A logical field: its own printed value, or the physical limit it maps onto.
    expect(unrenderedLimitFallback(node, flowParent, "minBlockSize", false)).toBe("20px");
    expect(unrenderedLimitFallback(node, flowParent, "minInlineSize", true)).toBe("10px");
    expect(unrenderedLimitFallback(node, flowParent, "minInlineSize", false)).toBeUndefined();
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

describe("documentWritingModeIsDefault (D1-QA-01)", () => {
  it("is known horizontal only when nothing in the ancestry authors a writing mode", () => {
    const documentModel: EditorElementNode = { id: "page-root", tag: "page", children: [
      { id: "v", tag: "div", typography: { writingMode: "vertical-rl" }, children: [{ id: "inV", tag: "div" }] },
      { id: "h", tag: "div", children: [{ id: "inH", tag: "div" }] },
    ] };
    expect(documentWritingModeIsDefault(documentModel, "inH")).toBe(true);
    expect(documentWritingModeIsDefault(documentModel, "inV")).toBe(false);
    expect(documentWritingModeIsDefault(documentModel, "missing")).toBe(false);
  });
});
