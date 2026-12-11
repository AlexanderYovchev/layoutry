// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  compileNodeStyle,
  type CompileNodeStyleInput,
} from "@/features/canvas/styling/compileNodeStyle";
import { printStyleRule } from "@/features/canvas/styling/printStyleRules";
import type { EditorElementNode } from "@/features/editor/types/document";
import type { StateAtom, StyleRule, StyleRuleGroups } from "@/features/editor/types/styleRules";

/*
 * BC-17.7.E.1 (E-QA-01 / E-QA-03) — overlapping conditions. Each rule's
 * sizing/layout is a cascade layer compiled through the Default recipe; when
 * two layers are active together, the CSS cascade (later rule wins per
 * property) must give what the merged element compiles to. Where it would
 * not, BC-17.7.E.1.1 prints a correction gated on the owners of that
 * property's dependencies (and excluding higher authors), in the resolution
 * bucket after every condition rule — exact for any number of simultaneous
 * conditions (geometryCascadeResolution.test.ts). A parent Grid's conditional item
 * alignment is a layer of its grid children (ancestor bucket).
 */

const page: EditorElementNode = { id: "page-root", tag: "page" };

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
const rule = (id: string, atom: StateAtom, groups: StyleRuleGroups): StyleRule => ({
  id,
  target: "element",
  condition: { self: [atom] },
  groups,
});
/** The printed rules, in cascade (print) order. */
const printed = (node: EditorElementNode, extra: Partial<CompileNodeStyleInput> = {}) =>
  compileNodeStyle(input(node, extra)).rules.map((r) => printStyleRule(r));
/** The one printed rule whose selector is exactly `selector`. */
function ruleText(rules: string[], selector: string): string {
  const found = rules.filter((text) => text.startsWith(`${selector} {`));
  expect(found, `one rule for ${selector}\n${rules.join("\n")}`).toHaveLength(1);
  return found[0] ?? "";
}
const px = (value: number) => ({ value, unit: "px" as const });

const gridParent = (groups: StyleRuleGroups): EditorElementNode => ({
  id: "g",
  tag: "div",
  children: [],
  flowLayout: { display: "grid", grid: { columns: 2, rows: 1, columnGap: 0, rowGap: 0 } },
  styleRules: [rule("gh", "hover", groups)],
});
const gridChildInput = (parent: EditorElementNode): Partial<CompileNodeStyleInput> => ({
  ancestors: [page, parent],
  parentFlowDisplay: "grid",
});

describe("BC-17.7.E.1 E-QA-01: overlapping conditions compose like the merged element", () => {
  it("a higher rule's width:auto drops the flex-shrink:0 a lower rule's explicit width added (both active)", () => {
    const rules = printed({
      id: "d",
      tag: "div",
      children: [],
      styleRules: [rule("h", "hover", { size: { width: px(320) } }), rule("a", "active", { size: { width: { keyword: "auto" } } })],
    });
    expect(ruleText(rules, ".ly-n-d:where(:hover)")).toContain("flex-shrink: 0");
    // Active's own explicit auto prints (D3); the correction only fixes the dependent declaration.
    expect(ruleText(rules, ".ly-n-d:where(:active)")).toContain("width: auto");
    // BC-17.7.E.1.1: gated on the width's owner (Active) alone — whatever lower rule set the width — and
    // printed in the resolution bucket, after every condition rule.
    const correction = ruleText(rules, ".ly-n-d:where(*:active)");
    expect(correction).toContain("flex-shrink: 1");
    expect(correction).not.toContain("width:");
    expect(rules.indexOf(correction)).toBe(rules.length - 1);
  });

  it("D3: a higher rule restoring a Default-equal width keeps precedence and needs no correction", () => {
    const rules = printed({
      id: "d",
      tag: "div",
      children: [],
      size: { width: px(200) },
      styleRules: [rule("h", "hover", { size: { width: px(320) } }), rule("a", "active", { size: { width: px(200) } })],
    });
    expect(ruleText(rules, ".ly-n-d:where(:active)")).toContain("width: 200px");
    expect(rules.some((text) => text.includes(":where(*:hover):where(*:active)"))).toBe(false);
  });

  it("a typed template from a lower rule still beats a higher rule's preset on that axis (Stage C precedence)", () => {
    const rules = printed({
      id: "g",
      tag: "div",
      children: [],
      flowLayout: { display: "grid", grid: { columns: 2, rows: 1, columnGap: 0, rowGap: 0 } },
      styleRules: [
        rule("h", "hover", {
          flowLayout: { grid: { template: { columns: [{ id: "t", kind: "track", size: { kind: "length", length: px(100) } }] } } },
        }),
        rule("a", "active", { flowLayout: { grid: { columns: 3 } } }),
      ],
    });
    expect(ruleText(rules, ".ly-n-g:where(:active)")).toContain("grid-template-columns: repeat(3, minmax(0, 1fr))");
    expect(ruleText(rules, ".ly-n-g:where(*:hover):where(*:active)")).toContain("grid-template-columns: 100px");
  });

  it("logical beats physical as in Default: a Default inline size is printed again after a state's width", () => {
    const rules = printed({
      id: "d",
      tag: "div",
      children: [],
      logicalSize: { inlineSize: px(300) },
      styleRules: [rule("h", "hover", { size: { width: px(200) } })],
    });
    const hover = ruleText(rules, ".ly-n-d:where(:hover)");
    expect(hover.indexOf("inline-size: 300px")).toBeGreaterThan(hover.indexOf("width: 200px"));
  });

  it("logical beats physical across rules: a lower rule's inline size is printed again after a higher rule's width", () => {
    const rules = printed({
      id: "d",
      tag: "div",
      children: [],
      styleRules: [rule("h", "hover", { logicalSize: { inlineSize: px(300) } }), rule("a", "active", { size: { width: px(200) } })],
    });
    expect(ruleText(rules, ".ly-n-d:where(*:hover):where(*:active)")).toContain("inline-size: 300px");
  });

  it("rules without sizing or layout print exactly as before (no layers, no pair rules)", () => {
    const rules = printed({
      id: "d",
      tag: "div",
      children: [],
      styleRules: [rule("h", "hover", { filters: { opacity: 50 } }), rule("a", "active", { filters: { opacity: 80 } })],
    });
    expect(rules).toHaveLength(2);
  });
});

describe("BC-17.7.E.1 E-QA-03: a parent Grid's conditional item alignment reaches its children", () => {
  it("parent Hover justify/align-items center replaces the child's Default stretch fill", () => {
    const parent = gridParent({ flowLayout: { grid: { justifyItems: "center", alignItems: "center" } } });
    const rules = printed({ id: "c", tag: "div", children: [] }, gridChildInput(parent));
    expect(rules[0]).toContain("width: 100%");
    const gated = ruleText(rules, ".ly-n-c:where(.ly-n-g:hover *)");
    expect(gated).toContain("width: auto");
    expect(gated).toContain("height: auto");
  });

  it("an explicitly sized child keeps its width; only the fill axis changes", () => {
    const parent = gridParent({ flowLayout: { grid: { justifyItems: "center", alignItems: "center" } } });
    const rules = printed({ id: "c", tag: "div", children: [], size: { width: px(150) } }, gridChildInput(parent));
    const gated = ruleText(rules, ".ly-n-c:where(.ly-n-g:hover *)");
    expect(gated).not.toContain("width:");
    expect(gated).toContain("height: auto");
  });

  it("the child's own conditional justify-self stretch beats the parent's conditional center (both active)", () => {
    const parent = gridParent({ flowLayout: { grid: { justifyItems: "center" } } });
    const rules = printed(
      { id: "c", tag: "div", children: [], styleRules: [rule("ch", "hover", { gridChild: { justifySelf: "stretch" } })] },
      gridChildInput(parent),
    );
    const pair = ruleText(rules, ".ly-n-c:where(.ly-n-g:hover *):where(*:hover)");
    expect(pair).toContain("width: 100%");
  });

  it("parent track-count states don't touch the child's placement (no parent-gated rule)", () => {
    const parent = gridParent({ flowLayout: { grid: { columns: 4 } } });
    const rules = printed(
      { id: "c", tag: "div", children: [], gridChild: { columnStart: 3, columnSpan: 1, rowStart: "auto", rowSpan: 1 } },
      gridChildInput(parent),
    );
    expect(rules).toHaveLength(1);
    expect(rules[0]).toContain("grid-column: 3 / span 1");
  });

  it("a Free parent's retained Grid settings never reach the child", () => {
    const parent = { ...gridParent({ flowLayout: { grid: { justifyItems: "center" } } }), layoutMode: "free" as const };
    const rules = printed({ id: "c", tag: "div", children: [] }, gridChildInput(parent));
    expect(rules.some((text) => text.includes(".ly-n-g:hover"))).toBe(false);
  });
});

describe("BC-17.7.E.1 E-QA-05: grid placement per axis; a named area is exclusive with lines", () => {
  const areaGrid: EditorElementNode = {
    id: "g",
    tag: "div",
    children: [],
    flowLayout: {
      display: "grid",
      grid: { columns: 3, rows: 2, columnGap: 0, rowGap: 0, areas: [["hero", "hero", "side"], ["foot", "foot", "foot"]] },
    },
  };
  const AREA = { area: "hero", columnStart: "auto" as const, columnSpan: 1, rowStart: "auto" as const, rowSpan: 1 };
  const child = (extra: Partial<EditorElementNode>) => printed({ id: "c", tag: "div", children: [], ...extra }, gridChildInput(areaGrid));

  it("a state's named area prints grid-area alone (no longhand reset after the shorthand)", () => {
    const hover = ruleText(child({ styleRules: [rule("h", "hover", { gridChild: AREA })] }), ".ly-n-c:where(:hover)");
    expect(hover).toContain("grid-area: hero");
    expect(hover).not.toContain("grid-column");
    expect(hover).not.toContain("grid-row");
  });

  it("column and row are independent: Hover's column and Active's row both apply, no correction needed", () => {
    const rules = child({
      styleRules: [rule("h", "hover", { gridChild: { columnStart: 2 } }), rule("a", "active", { gridChild: { rowStart: 2 } })],
    });
    expect(ruleText(rules, ".ly-n-c:where(:hover)")).not.toContain("grid-row");
    expect(ruleText(rules, ".ly-n-c:where(:active)")).not.toContain("grid-column");
    expect(rules.some((text) => text.includes(":where(*:hover):where(*:active)"))).toBe(false);
  });

  it("an axis is owned whole by the highest rule setting it, completed from Default (as its grid-column prints)", () => {
    const rules = child({
      gridChild: { columnStart: 2, columnSpan: 2, rowStart: "auto", rowSpan: 1 },
      styleRules: [rule("h", "hover", { gridChild: { columnSpan: 3 } })],
    });
    expect(ruleText(rules, ".ly-n-c:where(:hover)")).toContain("grid-column: 2 / span 3");
  });

  it("state lines over a Default area: both axes print (the lines replace the area)", () => {
    const hover = ruleText(child({ gridChild: AREA, styleRules: [rule("h", "hover", { gridChild: { columnStart: 3 } })] }), ".ly-n-c:where(:hover)");
    expect(hover).toContain("grid-column: 3 / span 1");
    expect(hover).toContain("grid-row: span 1");
    expect(hover).not.toContain("grid-area");
  });

  it("higher lines over a lower state's area: Active prints its column, the pair restores the row the area took", () => {
    const rules = child({ styleRules: [rule("h", "hover", { gridChild: AREA }), rule("a", "active", { gridChild: { columnStart: 3 } })] });
    expect(ruleText(rules, ".ly-n-c:where(:active)")).toContain("grid-column: 3 / span 1");
    const pair = ruleText(rules, ".ly-n-c:where(*:hover):where(*:active)");
    expect(pair).toContain("grid-row: span 1");
    expect(pair).not.toContain("grid-column");
  });

  it("Hover's start and Active's span compose on the column axis (E1-QA-03: no lower field discarded)", () => {
    const rules = child({ styleRules: [rule("h", "hover", { gridChild: { columnStart: 2 } }), rule("a", "active", { gridChild: { columnSpan: 2 } })] });
    expect(ruleText(rules, ".ly-n-c:where(*:hover):where(*:active)")).toContain("grid-column: 2 / span 2");
  });

  it("a higher area over lower lines wins all four edges natively (no correction)", () => {
    const rules = child({ styleRules: [rule("h", "hover", { gridChild: { columnStart: 3 } }), rule("a", "active", { gridChild: AREA })] });
    expect(ruleText(rules, ".ly-n-c:where(:active)")).toContain("grid-area: hero");
    expect(rules.some((text) => text.includes(":where(*:hover):where(*:active)"))).toBe(false);
  });
});

describe("BC-17.7.E.1 E-OD-1 Option A: compiler applicability", () => {
  it("a Free container's stored state width / aspect ratio are kept but not printed; its state visuals still print", () => {
    const rules = printed({
      id: "f",
      tag: "div",
      layoutMode: "free",
      children: [],
      styleRules: [rule("h", "hover", { size: { width: px(500) }, aspectRatio: { mode: "ratio", width: 1, height: 1 }, filters: { opacity: 50 } })],
    });
    const hover = ruleText(rules, ".ly-n-f:where(:hover)");
    expect(hover).not.toContain("width");
    expect(hover).not.toContain("aspect-ratio");
    expect(hover).toContain("opacity");
  });
});

describe("BC-17.7.E.1.2 E11-QA-01 (E11-OD-1 Option B): legacy limit-only / logical-only rules render the merged element", () => {
  const sized = (groups: StyleRuleGroups, extra: Partial<EditorElementNode> = {}): EditorElementNode => ({
    id: "c",
    tag: "div",
    children: [],
    size: { width: px(120), height: px(60) },
    ...extra,
    styleRules: [rule("h", "hover", groups)],
  });
  const INITIAL: Readonly<Record<string, string>> = { "max-width": "none", "max-height": "none", "min-width": "auto", "min-height": "auto" };
  /** The property values the state renders: the base rule, then the Hover rule (later wins). */
  function stateValues(node: EditorElementNode, extra: Partial<CompileNodeStyleInput> = {}): Record<string, string> {
    const out: Record<string, string> = {};
    for (const compiled of compileNodeStyle(input(node, extra)).rules)
      if (!compiled.selector.pseudoElement && !compiled.selector.requires && !compiled.selector.exclusions)
        for (const [property, value] of compiled.declarations) out[property] = value;
    // A property at its CSS initial value renders as if unset (a state None clearing a Default max).
    for (const [property, initial] of Object.entries(INITIAL)) if (out[property] === initial) Reflect.deleteProperty(out, property);
    return out;
  }
  /** What the element compiles to with the rule's groups authored as Default fields (the merged element). */
  function mergedValues(node: EditorElementNode, groups: StyleRuleGroups, extra: Partial<CompileNodeStyleInput> = {}): Record<string, string> {
    const merged: EditorElementNode = {
      ...node,
      styleRules: [],
      ...(groups.sizeConstraints ? { sizeConstraints: { ...node.sizeConstraints, ...groups.sizeConstraints } } : {}),
      ...(groups.logicalSize ? { logicalSize: { ...node.logicalSize, ...groups.logicalSize } } : {}),
    };
    return stateValues(merged, extra);
  }

  it("a state max-width composes with Default's explicit width as min(100%, …) (was the raw 40px)", () => {
    expect(ruleText(printed(sized({ sizeConstraints: { maxWidth: 40 } })), ".ly-n-c:where(:hover)")).toContain("max-width: min(100%, 40px);");
    expect(ruleText(printed(sized({ sizeConstraints: { maxHeight: { value: 3, unit: "em" } } })), ".ly-n-c:where(:hover)")).toContain("max-height: min(100%, 3em);");
  });

  it("an intrinsic max keyword loses to the containment in a state exactly as in Default", () => {
    const text = ruleText(printed(sized({ sizeConstraints: { maxWidth: { keyword: "fit-content" } } })), ".ly-n-c:where(:hover)");
    expect(text).toContain("max-width: 100%;");
    expect(text).not.toContain("fit-content");
  });

  it("a state None clears a Default max (it was silently dropped)", () => {
    const node: EditorElementNode = { id: "c", tag: "div", children: [], sizeConstraints: { maxWidth: 500 }, styleRules: [rule("h", "hover", { sizeConstraints: { maxWidth: { keyword: "none" } } })] };
    expect(ruleText(printed(node), ".ly-n-c:where(:hover)")).toContain("max-width: none;");
  });

  it("every legacy limit / logical value renders the merged element on Flow, Flex, Grid and Free parents", () => {
    const values = [40, 0, px(40), { value: 50, unit: "%" as const }, { value: 3, unit: "em" as const }];
    const groupsList: StyleRuleGroups[] = [];
    for (const field of ["minWidth", "maxWidth", "minHeight", "maxHeight"] as const) for (const value of values) groupsList.push({ sizeConstraints: { [field]: value } });
    for (const keyword of ["none", "fit-content", "min-content"] as const) groupsList.push({ sizeConstraints: { maxWidth: { keyword } } }, { sizeConstraints: { maxHeight: { keyword } } });
    for (const field of ["inlineSize", "maxInlineSize", "minBlockSize"] as const) groupsList.push({ logicalSize: { [field]: px(44) } });
    groupsList.push({ sizeConstraints: { maxWidth: 300, minHeight: px(10) }, logicalSize: { maxBlockSize: px(90) } });
    const defaults: Partial<EditorElementNode>[] = [{}, { size: { width: px(120), height: px(60) } }, { size: { width: { value: 50, unit: "%" } } }, { sizeConstraints: { maxWidth: 500, minHeight: 20 } }, { logicalSize: { inlineSize: px(70) } }];
    const parents: Partial<CompileNodeStyleInput>[] = [
      {},
      { parentFlowDisplay: "flex", ancestors: [page, { id: "p", tag: "div", children: [], flowLayout: { display: "flex" } }] },
      { parentFlowDisplay: "grid", ancestors: [page, { id: "p", tag: "div", children: [], flowLayout: { display: "grid" } }] },
      { parentLayoutMode: "free", ancestors: [page, { id: "p", tag: "div", children: [], layoutMode: "free" }] },
    ];
    let checked = 0;
    for (const parent of parents)
      for (const base of defaults)
        for (const groups of groupsList) {
          const node: EditorElementNode = { id: "c", tag: "div", children: [], ...base, styleRules: [rule("h", "hover", groups)] };
          expect(stateValues(node, parent), JSON.stringify({ base, groups, parent: parent.parentFlowDisplay ?? parent.parentLayoutMode })).toEqual(mergedValues(node, groups, parent));
          checked += 1;
        }
    expect(checked).toBe(4 * 5 * 30);
  });

  it("unrelated legacy output stays byte-identical: no containment, pseudo targets, min limits", () => {
    const plain: EditorElementNode = { id: "c", tag: "div", children: [], styleRules: [rule("h", "hover", { sizeConstraints: { maxWidth: 40 } })] };
    expect(printed(plain)).toEqual([".ly-n-c:where(:hover) {\n  max-width: 40px;\n}"]);
    expect(ruleText(printed(sized({ sizeConstraints: { minWidth: 40 } })), ".ly-n-c:where(:hover)")).toBe(".ly-n-c:where(:hover) {\n  min-width: 40px;\n}");
    expect(ruleText(printed(sized({ logicalSize: { inlineSize: px(48) } })), ".ly-n-c:where(:hover)")).toBe(".ly-n-c:where(:hover) {\n  inline-size: 48px;\n}");
    const before: EditorElementNode = { ...sized({}), styleRules: [{ id: "b", target: "before", condition: { self: ["hover"] }, groups: { sizeConstraints: { maxWidth: 40 } } }] };
    expect(printed(before).join("\n")).toContain("max-width: 40px;");
  });
});
