// @vitest-environment node
import { describe, expect, it } from "vitest";
import { compileNodeStyle, type CompileNodeStyleInput } from "@/features/canvas/styling/compileNodeStyle";
import { printStyleRule } from "@/features/canvas/styling/printStyleRules";
import type { EditorElementNode } from "@/features/editor/types/document";
import type { FlowDisplayMode } from "@/features/editor/types/flowLayout";

/*
 * BC-17.7.D — typed sizes in the shared compiler (Design, Preview and Export
 * print the same rules): per-axis width/height, typed min/max composed with
 * the Flow containment, typed logical sizes, the QA-07 `stretch` fallback
 * order, and no premature activation inside conditional rules (Stage E).
 */

const page: EditorElementNode = { id: "page-root", tag: "page" };

function sheet(node: EditorElementNode, parentFlowDisplay: FlowDisplayMode = "block", parent: EditorElementNode = page): string {
  const input: CompileNodeStyleInput = {
    node,
    ancestors: [parent],
    parentLayoutMode: "flow",
    parentFlowDisplay,
    surface: "preview",
    nodeClass: `ly-n-${node.id}`,
    classFor: (id) => `ly-n-${id}`,
    counterIdentifiers: new Map(),
    includeDefaults: false,
  };
  return compileNodeStyle(input)
    .rules.map((rule) => printStyleRule(rule))
    .join("\n")
    .replace(/\s+/g, " ");
}

const box = (extra: Partial<EditorElementNode>): EditorElementNode => ({ id: "n", tag: "div", ...extra });

describe("typed Flow sizes (BC-17.7.D)", () => {
  it("keeps the legacy px pair byte-identical", () => {
    const css = sheet(box({ size: { width: { value: 320, unit: "px" }, height: { value: 180, unit: "px" } } }));
    expect(css).toContain("width: 320px; height: 180px; flex-shrink: 0; max-width: 100%; max-height: 100%;");
  });

  it("prints each authored axis on its own, any unit or keyword", () => {
    expect(sheet(box({ size: { width: { value: 50, unit: "%" } } }))).toContain("width: 50%; flex-shrink: 0; max-width: 100%;");
    const height = sheet(box({ size: { height: { value: 40, unit: "dvh" } } }));
    expect(height).toContain("height: 40dvh; flex-shrink: 0; max-height: 100%;");
    expect(height).not.toContain("width:");
    // A keyword axis asks the browser to size the box: no flex-shrink guard.
    const keyword = sheet(box({ size: { width: { keyword: "fit-content" } } }));
    expect(keyword).toContain("width: fit-content; max-width: 100%;");
    expect(keyword).not.toContain("flex-shrink");
  });

  it("prints `stretch` as its fallback chain: vendor forms first, the standard form last (QA-07)", () => {
    const css = sheet(box({ size: { width: { keyword: "stretch" } }, sizeConstraints: { maxHeight: { keyword: "stretch" } }, logicalSize: { blockSize: { keyword: "stretch" } } }));
    expect(css).toContain("width: -webkit-fill-available; width: -moz-available; width: stretch;");
    expect(css).toContain("max-height: -webkit-fill-available; max-height: -moz-available; max-height: stretch;");
    expect(css).toContain("block-size: -webkit-fill-available; block-size: -moz-available; block-size: stretch;");
  });

  it("composes a typed max length with the containment; an intrinsic max keyword loses to it on a sized axis", () => {
    expect(sheet(box({ size: { width: { value: 50, unit: "%" } }, sizeConstraints: { maxWidth: { value: 30, unit: "rem" } } }))).toContain("max-width: min(100%, 30rem)");
    expect(sheet(box({ size: { width: { value: 50, unit: "%" } }, sizeConstraints: { maxWidth: { keyword: "max-content" } } }))).toContain("max-width: 100%;");
    // No authored size on that axis: the keyword prints as written; "none" prints nothing.
    expect(sheet(box({ sizeConstraints: { maxWidth: { keyword: "max-content" }, maxHeight: { keyword: "none" }, minHeight: { value: 2, unit: "em" } } }))).toMatch(/max-width: max-content;.*min-height: 2em;/);
    expect(sheet(box({ sizeConstraints: { maxHeight: { keyword: "none" } } }))).not.toContain("max-height");
  });

  it("legacy px constraints print exactly as before", () => {
    expect(sheet(box({ sizeConstraints: { minWidth: 10, maxWidth: 300 } }))).toContain("max-width: 300px; min-width: 10px;");
  });

  it("prints typed logical sizes; legacy-unit logical sizes unchanged", () => {
    const css = sheet(box({ logicalSize: { inlineSize: { value: 30, unit: "svw" }, minBlockSize: { keyword: "min-content" }, maxInlineSize: { value: 20, unit: "rem" } } }));
    expect(css).toContain("inline-size: 30svw;");
    expect(css).toContain("max-inline-size: 20rem;");
    expect(css).toContain("min-block-size: min-content;");
  });

  it("a grid item keeps its track fill only on axes without an authored size", () => {
    const css = sheet(box({ size: { width: { value: 50, unit: "%" } } }), "grid", { id: "g", tag: "div", flowLayout: { display: "grid" } });
    expect(css).toContain("height: 100%");
    expect(css).not.toMatch(/[ ;{]width: 100%/);
  });

  it("a paragraph keeps its prose width only while no Flow width is authored", () => {
    const withDefaults = (node: EditorElementNode) =>
      compileNodeStyle({ node, ancestors: [page], parentLayoutMode: "flow", parentFlowDisplay: "block", surface: "preview", nodeClass: "ly-n-p", classFor: () => "ly-n-x", counterIdentifiers: new Map(), includeDefaults: true })
        .rules.map((rule) => printStyleRule(rule))
        .join(" ");
    expect(withDefaults({ id: "p", tag: "p", text: "t", size: { height: { value: 3, unit: "rem" } } })).toContain("65ch");
    expect(withDefaults({ id: "p", tag: "p", text: "t", size: { width: { value: 20, unit: "rem" } } })).not.toContain("65ch");
  });

  // BC-17.7.E (B2-OD-2): Stage E activates typed sizes in conditional rules; the stored values that were inactive now print.
  it("activates typed sizes inside a conditional rule (BC-17.7.E)", () => {
    const css = sheet(
      box({
        styleRules: [
          {
            id: "r",
            target: "element",
            condition: { self: ["hover"] },
            groups: { sizeConstraints: { maxWidth: { value: 50, unit: "vw" }, minWidth: 12 }, logicalSize: { inlineSize: { value: 10, unit: "dvw" }, blockSize: { value: 4, unit: "rem" } } },
          },
        ],
      }),
    );
    expect(css).toContain("min-width: 12px");
    expect(css).toContain("block-size: 4rem");
    expect(css).toContain("max-width: 50vw");
    expect(css).toContain("inline-size: 10dvw");
  });
});
