import { describe, expect, it } from "vitest";
import type { EditorElementNode } from "@/features/editor/types/document";
import { UNMEASURABLE_ROW, type MeasuredStyles } from "@/features/inspector/utils/effectiveCss";
import { effectiveAspectRatio, effectiveAspectRatioPreset, sharedAspectRatio } from "@/features/inspector/utils/aspectRatioEffectiveValues";

/* BC-17.7.D.1.1 (D1-QA-02): effective CSS aspect-ratio comparison. */

const div = (id: string, extra: Partial<EditorElementNode> = {}): EditorElementNode => ({ id, tag: "div", ...extra });
const rows = (entries: Record<string, string>): MeasuredStyles => new Map(Object.entries(entries).map(([id, value]) => [id, { "aspect-ratio": value }]));

describe("effective aspect-ratio", () => {
  it("equivalent ratios are Shared, whatever their authored form", () => {
    expect(sharedAspectRatio([div("a"), div("b")], rows({ a: "16 / 9", b: "32 / 18" }))).toEqual({ kind: "same", value: "ratio:1.777778" });
    expect(sharedAspectRatio([div("a"), div("b")], rows({ a: "2", b: "2 / 1" })).kind).toBe("same");
  });
  it("D11-QA-02: an approximation is not an equivalent ratio — 1.7778 / 1 normalizes to 1.7778, not 16 / 9's 1.777778 (Mixed)", () => {
    expect(effectiveAspectRatio(div("a"), rows({ a: "1.7778 / 1" }))).toBe("ratio:1.7778");
    expect(sharedAspectRatio([div("a"), div("b")], rows({ a: "16 / 9", b: "1.7778 / 1" }))).toEqual({ kind: "mixed" });
    // Exact equivalents still agree after rounding to 1e-6: 16 / 9 and 1.7777777 / 1 both normalize to 1.777778.
    expect(sharedAspectRatio([div("a"), div("b")], rows({ a: "16 / 9", b: "1.7777777 / 1" }))).toEqual({ kind: "same", value: "ratio:1.777778" });
  });
  it("different ratios are Mixed", () => {
    expect(sharedAspectRatio([div("a"), div("b")], rows({ a: "16 / 9", b: "4 / 3" }))).toEqual({ kind: "mixed" });
  });
  it("Auto and unset compute alike and are Shared", () => {
    expect(sharedAspectRatio([div("a", { aspectRatio: { mode: "auto" } }), div("b")], rows({ a: "auto", b: "auto" }))).toEqual({ kind: "same", value: "auto" });
  });
  it("a natural-ratio box's auto and the 'auto R' form compare only by identity (Unknown)", () => {
    expect(sharedAspectRatio([div("a", { tag: "svg" }), div("b", { tag: "svg" })], rows({ a: "auto", b: "auto" }))).toEqual({ kind: "unresolved", reason: "not-comparable" });
    expect(sharedAspectRatio([div("a"), div("b")], rows({ a: "auto 1 / 1", b: "auto 1 / 1" }))).toEqual({ kind: "unresolved", reason: "not-comparable" });
  });
  it("unreadable or unmeasurable elements are Unknown (unreadable)", () => {
    const measured: MeasuredStyles = new Map([["a", { "aspect-ratio": "1 / 1" }], ["b", UNMEASURABLE_ROW]]);
    expect(sharedAspectRatio([div("a"), div("b")], measured)).toEqual({ kind: "unresolved", reason: "unreadable" });
    expect(sharedAspectRatio([div("a"), div("b")], rows({ a: "1 / 1", b: "" }))).toEqual({ kind: "unresolved", reason: "unreadable" });
  });
  it("an unrendered element uses what its compiled CSS prints", () => {
    const measured = rows({ a: "16 / 9" });
    expect(effectiveAspectRatio(div("b", { aspectRatio: { mode: "ratio", width: 32, height: 18 } }), measured)).toBe("ratio:1.777778");
    expect(effectiveAspectRatio(div("c"), measured)).toBe("auto");
  });
  it("maps a Shared effective value onto its preset", () => {
    expect(effectiveAspectRatioPreset("auto")).toBe("auto");
    expect(effectiveAspectRatioPreset("ratio:1.777778")).toBe("widescreen");
    expect(effectiveAspectRatioPreset("ratio:1")).toBe("square");
    expect(effectiveAspectRatioPreset("ratio:2.5")).toBe("custom");
  });
});
