// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  compileNodeStyle,
  type CompileNodeStyleInput,
} from "@/features/canvas/styling/compileNodeStyle";
import { printStyleRule } from "@/features/canvas/styling/printStyleRules";
import { computeInactiveStyling } from "@/features/editor/rules/inactiveStyling";
import type { EditorElementNode } from "@/features/editor/types/document";
import type { StyleRule, StyleRuleGroups } from "@/features/editor/types/styleRules";

/*
 * BC-17.7.E — conditional sizing and layout in the shared compiler: a rule
 * holding size / aspectRatio / flowLayout / flexChild / gridChild prints
 * through the element's own recipe (the same declarations Default would
 * print for those values), with per-property ownership (D3), inactive
 * layout left unprinted, and legacy-only rules unchanged.
 */

const page: EditorElementNode = { id: "page-root", tag: "page" };
const HOVER = { self: ["hover" as const] };

function input(node: EditorElementNode, extra: Partial<CompileNodeStyleInput> = {}): CompileNodeStyleInput {
  return {
    includeDefaults: false,
    node,
    ancestors: [page],
    parentLayoutMode: "flow",
    parentFlowDisplay: "block",
    surface: "preview",
    nodeClass: `ly-n-${node.id}`,
    classFor: (id) => `ly-n-${id}`,
    counterIdentifiers: new Map(),
    ...extra,
  };
}
const hoverRule = (groups: StyleRuleGroups, extra: Partial<StyleRule> = {}): StyleRule => ({
  id: "h",
  target: "element",
  condition: HOVER,
  groups,
  ...extra,
});
/** The printed rules whose selector carries :hover (Preview surface). */
function hoverCss(node: EditorElementNode, extra: Partial<CompileNodeStyleInput> = {}): string {
  return compileNodeStyle(input(node, extra))
    .rules.map((rule) => printStyleRule(rule))
    .filter((text) => text.includes(":hover"))
    .join("\n");
}

const flexBox = (groups: StyleRuleGroups, children: EditorElementNode[] = []): EditorElementNode => ({
  id: "box",
  tag: "div",
  children,
  flowLayout: {
    display: "flex",
    flex: { direction: "row", wrap: "nowrap", justifyContent: "start", alignItems: "stretch", rowGap: 0, columnGap: 0 },
  },
  styleRules: [hoverRule(groups)],
});

describe("BC-17.7.E compiler: conditional width / height / aspect ratio", () => {
  it("a state width prints in its own unit, with the recipe's dependent declarations (flex-shrink:0 for a length)", () => {
    const css = hoverCss({ id: "d", tag: "div", children: [], styleRules: [hoverRule({ size: { width: { value: 50, unit: "%" } } })] });
    expect(css).toContain("width: 50%");
    expect(css).toContain("flex-shrink: 0");
    expect(css).not.toContain("height:");
  });

  it("D3: a field the state authors prints even when equal to Default (a later state keeps precedence)", () => {
    const css = hoverCss({
      id: "d",
      tag: "div",
      children: [],
      size: { width: { value: 200, unit: "px" } },
      styleRules: [hoverRule({ size: { width: { value: 200, unit: "px" } } })],
    });
    expect(css).toContain("width: 200px");
  });

  it("a px width / height prints with its unit and a flex grow stays unitless (React serialisation, as Default)", () => {
    // Regression (found in the Stage E browser run): the recipe gives a px length as a bare number; printing it
    // stringified produced "width: 320", which every engine drops.
    const css = hoverCss({
      id: "d",
      tag: "div",
      children: [],
      size: { width: { value: 200, unit: "px" }, height: { value: 80, unit: "px" } },
      styleRules: [hoverRule({ size: { width: { value: 320, unit: "px" }, height: { value: 140, unit: "px" } } })],
    });
    const declared = (name: string) => [...css.matchAll(new RegExp(`(?<![-\\w])${name}: ([^;]+);`, "g"))].map((match) => match[1]);
    expect(declared("width")).toEqual(["320px"]);
    expect(declared("height")).toEqual(["140px"]);
    const grow = hoverCss({ id: "d", tag: "div", children: [], styleRules: [hoverRule({ flexChild: { grow: 2 } })] }, { ancestors: [page, flexBox({})], parentFlowDisplay: "flex" });
    expect([...grow.matchAll(/flex-grow: ([^;]+);/g)].map((match) => match[1])).toEqual(["2"]);
  });

  it("stretch keeps its vendor fallback chain inside a rule (QA-07 order)", () => {
    const css = hoverCss({ id: "d", tag: "div", children: [], styleRules: [hoverRule({ size: { width: { keyword: "stretch" } } })] });
    const forms = [...css.matchAll(/(?<![-\w])width: ([^;]+);/g)].map((match) => match[1]);
    expect(forms.at(-1)).toBe("stretch");
    expect(forms.length).toBeGreaterThan(1);
  });

  it("aspect ratio prints as authored (never renormalised)", () => {
    const css = hoverCss({ id: "d", tag: "div", children: [], styleRules: [hoverRule({ aspectRatio: { mode: "ratio", width: 1920, height: 1080 } })] });
    expect(css).toContain("aspect-ratio: 1920 / 1080");
  });

  it("typed size limits print in rules (B2-OD-2 activation), and once only", () => {
    const css = hoverCss({
      id: "d",
      tag: "div",
      children: [],
      styleRules: [hoverRule({ size: { width: { value: 10, unit: "rem" } }, sizeConstraints: { maxWidth: { value: 80, unit: "%" } } })],
    });
    expect(css.match(/max-width: [^;]*;/g)).toEqual(["max-width: min(100%, 80%);"]);
  });

  it("a ::before box takes its own width / height / aspect ratio", () => {
    const node: EditorElementNode = {
      id: "d",
      tag: "div",
      children: [],
      styleRules: [{ id: "b", target: "before", condition: {}, groups: { size: { width: { value: 2, unit: "rem" } }, display: { display: "block" } }, content: { kind: "parts", parts: [{ kind: "text", text: "" }] } }],
    };
    const css = compileNodeStyle(input(node)).rules.map((rule) => printStyleRule(rule)).join("\n");
    expect(css).toMatch(/::before[^}]*width: 2rem/);
  });

  it("a Free child's state size is kept but inactive: nothing prints", () => {
    const free: EditorElementNode = { id: "free", tag: "div", layoutMode: "free", children: [] };
    const node: EditorElementNode = {
      id: "kid",
      tag: "div",
      children: [],
      freeLayout: { x: 0, y: 0, width: 50, height: 50 },
      styleRules: [hoverRule({ size: { width: { value: 80, unit: "px" } } })],
    };
    expect(hoverCss(node, { ancestors: [page, free], parentLayoutMode: "free" })).not.toContain("width: 80px");
    expect(computeInactiveStyling(node, [page, free]).fields).toContainEqual(
      expect.objectContaining({ group: "size", reason: "context-inapplicable" }),
    );
  });
});

describe("BC-17.7.E compiler: conditional Flex / Grid container and item", () => {
  it("a Flex container state prints only what it sets (no display, no Default copies)", () => {
    const css = hoverCss(flexBox({ flowLayout: { flex: { direction: "column" } } }));
    expect(css).toContain("flex-direction: column");
    expect(css).not.toContain("display:");
    expect(css).not.toContain("flex-wrap");
  });

  it("Grid settings on a Flex container are kept but inactive (not printed); they apply again once it is a Grid", () => {
    const node = flexBox({ flowLayout: { grid: { justifyItems: "center" } } });
    expect(hoverCss(node)).not.toContain("justify-items");
    expect(computeInactiveStyling(node, [page]).fields).toContainEqual(
      expect.objectContaining({ group: "flowLayout", field: "grid", reason: "context-inapplicable" }),
    );
    const grid: EditorElementNode = { ...node, flowLayout: { display: "grid", grid: { columns: 2, rows: "auto", rowGap: 0, columnGap: 0 } } };
    expect(hoverCss(grid)).toContain("justify-items: center");
  });

  it("a typed template in a state wins over its preset, per axis", () => {
    const grid: EditorElementNode = {
      id: "g",
      tag: "div",
      children: [],
      flowLayout: { display: "grid", grid: { columns: 2, rows: "auto", rowGap: 0, columnGap: 0 } },
      styleRules: [hoverRule({ flowLayout: { grid: { template: { columns: [{ id: "t1", kind: "track", size: { kind: "fr", fr: 1 } }, { id: "t2", kind: "track", size: { kind: "length", length: { value: 200, unit: "px" } } }] } } } })],
    };
    const css = hoverCss(grid);
    expect(css).toContain("grid-template-columns: 1fr 200px");
    expect(css).not.toContain("grid-template-rows");
  });

  it("a Flex item state prints its grow, and nothing when the parent isn't Flex (kept, explained)", () => {
    const item: EditorElementNode = { id: "kid", tag: "div", children: [], styleRules: [hoverRule({ flexChild: { grow: 2 } })] };
    const parent = flexBox({});
    expect(hoverCss(item, { ancestors: [page, parent], parentFlowDisplay: "flex" })).toContain("flex-grow: 2");
    const block: EditorElementNode = { id: "blk", tag: "div", children: [] };
    expect(hoverCss(item, { ancestors: [page, block] })).not.toContain("flex-grow");
    expect(computeInactiveStyling(item, [page, block]).fields).toContainEqual(
      expect.objectContaining({ group: "flexChild", reason: "context-inapplicable" }),
    );
  });

  it("a Grid item aligned in a state drops the stretch fill it has in Default (width:auto replaces width:100%)", () => {
    const grid: EditorElementNode = { id: "g", tag: "div", children: [], flowLayout: { display: "grid", grid: { columns: 2, rows: "auto", rowGap: 0, columnGap: 0 } } };
    const item: EditorElementNode = { id: "kid", tag: "div", children: [], styleRules: [hoverRule({ gridChild: { justifySelf: "center" } })] };
    const css = hoverCss(item, { ancestors: [page, grid], parentFlowDisplay: "grid" });
    expect(css).toContain("justify-self: center");
    expect(css).toContain("width: auto");
    expect(css).toContain("max-width: 100%");
  });

  it("a rule holding only legacy groups prints exactly as before (no geometry pass)", () => {
    const node: EditorElementNode = { id: "d", tag: "div", children: [], styleRules: [hoverRule({ background: { color: "#ff0000" } })] };
    expect(hoverCss(node)).toBe(".ly-n-d:where(:hover) {\n  background-color: #ff0000;\n}");
  });
});
