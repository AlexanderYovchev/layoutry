import { describe, expect, it } from "vitest";
import type { EditorElementNode } from "@/features/editor/types/document";
import { UNMEASURABLE_ROW, type MeasuredStyles } from "@/features/inspector/utils/effectiveCss";
import { ancestorIdsOf, annotateSizingContext, definiteInline, inlineSizeDefinite, minimumAuthored } from "@/features/inspector/utils/sizingContext";

/*
 * BC-17.7.D.1.1 (D1-QA-01 / D1-QA-04) — whether an element's inline size is
 * definite, from the document (authored sizes) and the shared measurement
 * (display, position, float, writing mode, DOM parent). Backed by the
 * three-engine geometry probe (evidence/probes): a percentage resolves like its
 * px twin only against a definite inline size.
 */

const row = (parent: string, extra: Record<string, string> = {}) => ({ display: "block", position: "static", float: "none", "writing-mode": "horizontal-tb", "@dom-parent": parent, ...extra });

function check(children: EditorElementNode[], rows: Record<string, Record<string, string>>, id: string): boolean {
  const documentModel: EditorElementNode = { id: "page-root", tag: "page", children };
  const measured: MeasuredStyles = new Map([["page-root", { display: "block", "writing-mode": "horizontal-tb" }], ...Object.entries(rows)]);
  return inlineSizeDefinite(id, measured, documentModel);
}

describe("inlineSizeDefinite", () => {
  it("an auto block in block containers up to the page is definite; a % width of a definite parent too", () => {
    const doc: EditorElementNode[] = [{ id: "p", tag: "div", children: [{ id: "c", tag: "div", size: { width: { value: 50, unit: "%" } } }] }];
    expect(check(doc, { p: row("page-root"), c: row("p") }, "c")).toBe(true);
  });

  it("a fixed length is definite anywhere; a Free child is definite", () => {
    expect(check([{ id: "f", tag: "div", children: [{ id: "c", tag: "div", size: { width: { value: 10, unit: "rem" } } }] }], { f: row("page-root", { display: "flex" }), c: row("f") }, "c")).toBe(true);
    expect(check([{ id: "free", tag: "div", layoutMode: "free", children: [{ id: "c", tag: "div" }] }], { free: row("page-root"), c: row("free", { position: "absolute" }) }, "c")).toBe(true);
  });

  it("shrink-to-fit and item-sized boxes are not definite: inline-block, float, absolute, flex and grid items, keyword sizes, intrinsic limits", () => {
    const parent = (child: EditorElementNode, display = "block"): [EditorElementNode[], Record<string, Record<string, string>>] => [[{ id: "p", tag: "div", children: [child] }], { p: row("page-root", { display }) }];
    const cases: [EditorElementNode, Record<string, string>, string?][] = [
      [{ id: "c", tag: "div" }, row("p", { display: "inline-block" })],
      [{ id: "c", tag: "div" }, row("p", { float: "left" })],
      [{ id: "c", tag: "div" }, row("p", { position: "absolute" })],
      [{ id: "c", tag: "div" }, row("p"), "flex"],
      [{ id: "c", tag: "div" }, row("p"), "grid"],
      [{ id: "c", tag: "div", size: { width: { keyword: "fit-content" } } }, row("p")],
      [{ id: "c", tag: "div", sizeConstraints: { maxWidth: { keyword: "max-content" } } }, row("p")],
    ];
    for (const [child, childRow, display] of cases) {
      const [doc, rows] = parent(child, display);
      expect(check(doc, { ...rows, c: childRow }, "c")).toBe(false);
    }
  });

  it("an indefinite ancestor makes the whole chain indefinite; an orthogonal child, a wrapper (DOM parent mismatch) and an unmeasurable row are not definite", () => {
    const doc: EditorElementNode[] = [{ id: "p", tag: "div", children: [{ id: "c", tag: "div" }] }];
    expect(check(doc, { p: row("page-root", { display: "inline-block" }), c: row("p") }, "c")).toBe(false);
    expect(check(doc, { p: row("page-root"), c: row("p", { "writing-mode": "vertical-rl" }) }, "c")).toBe(false);
    expect(check(doc, { p: row("page-root"), c: row("wrapper") }, "c")).toBe(false);
    expect(check(doc, { p: row("page-root"), c: UNMEASURABLE_ROW }, "c")).toBe(false);
  });
});

describe("annotateSizingContext / ancestorIdsOf", () => {
  it("annotates every readable row and keeps unmeasurable rows as they are", () => {
    const documentModel: EditorElementNode = { id: "page-root", tag: "page", children: [{ id: "a", tag: "div" }, { id: "b", tag: "div" }] };
    const measured: MeasuredStyles = new Map([["page-root", { display: "block", "writing-mode": "horizontal-tb" }], ["a", row("page-root")], ["b", UNMEASURABLE_ROW]]);
    const annotated = annotateSizingContext(measured, documentModel);
    expect(definiteInline(annotated?.get("a"))).toBe(true);
    expect(annotated?.get("b")).toBe(UNMEASURABLE_ROW);
    expect(annotateSizingContext(null, documentModel)).toBeNull();
  });

  it("D11-QA-01: records the axes whose minimum the document authors (physical, or logical mapped by the writing mode; auto doesn't count)", () => {
    const documentModel: EditorElementNode = {
      id: "page-root",
      tag: "page",
      children: [
        { id: "phys", tag: "div", sizeConstraints: { minWidth: 0 } },
        { id: "autoMin", tag: "div", sizeConstraints: { minHeight: { keyword: "auto" } } },
        { id: "logicalV", tag: "div", logicalSize: { minInlineSize: { value: 0, unit: "px" } } },
        { id: "none", tag: "div" },
      ],
    };
    const measured: MeasuredStyles = new Map<string, Record<string, string>>([
      ["page-root", { display: "block", "writing-mode": "horizontal-tb" }],
      ["phys", row("page-root")],
      ["autoMin", row("page-root")],
      ["logicalV", row("page-root", { "writing-mode": "vertical-rl" })],
      ["none", row("page-root")],
    ]);
    const annotated = annotateSizingContext(measured, documentModel);
    expect(minimumAuthored(annotated?.get("phys"), "width")).toBe(true);
    expect(minimumAuthored(annotated?.get("phys"), "height")).toBe(false);
    expect(minimumAuthored(annotated?.get("autoMin"), "height")).toBe(false);
    expect(minimumAuthored(annotated?.get("logicalV"), "height")).toBe(true);
    expect(minimumAuthored(annotated?.get("logicalV"), "width")).toBe(false);
    expect(minimumAuthored(annotated?.get("none"), "width")).toBe(false);
  });

  it("lists every ancestor once", () => {
    const documentModel: EditorElementNode = { id: "page-root", tag: "page", children: [{ id: "p", tag: "div", children: [{ id: "a", tag: "div" }, { id: "b", tag: "div" }] }] };
    expect(ancestorIdsOf(documentModel, ["a", "b"]).sort()).toEqual(["p", "page-root"]);
  });
});
