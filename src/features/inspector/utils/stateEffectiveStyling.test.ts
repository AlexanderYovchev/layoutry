import { describe, expect, it } from "vitest";
import type { EditorElementNode } from "@/features/editor/types/document";
import type { StyleCondition, StyleRule } from "@/features/editor/types/styleRules";
import { effectiveStateNode, effectiveStateStyling } from "@/features/inspector/utils/stateEffectiveStyling";
import { stateShared } from "@/features/inspector/utils/stateSharedValues";
import { stateValueNote } from "@/features/inspector/utils/stateValueSources";

/*
 * BC-17.5.1 QA-03 — effective values in a state from the model (O11):
 * cases A–I of the brief for the groups compared from the model, and the
 * declaration-source note (current winner vs conditional vs undecided).
 */

const HOVER: StyleCondition = { self: ["hover"] };
const rule = (id: string, condition: StyleCondition, groups: StyleRule["groups"]): StyleRule => ({ id, target: "element", condition, groups });
const el = (id: string, extra: Partial<EditorElementNode> = {}): EditorElementNode => ({ id, tag: "button", text: id, ...extra });
const view = (node: EditorElementNode, condition: StyleCondition, ancestors: EditorElementNode[] = []) => {
  const result = effectiveStateStyling(node, ancestors, condition);
  return { node: effectiveStateNode(node, result), unknown: result.unknownGroups };
};
const sharedScale = (nodes: EditorElementNode[], condition: StyleCondition, ancestors: EditorElementNode[] = []) =>
  stateShared(nodes, nodes.map((node) => view(node, condition, ancestors)), "transform", (node) => node.transform?.scale);

describe("effective Mixed in a state (QA-03)", () => {
  it("A: identical authored Hover values share", () => {
    const nodes = [el("a", { styleRules: [rule("r", HOVER, { transform: { scale: 1.2 } })] }), el("b", { styleRules: [rule("r", HOVER, { transform: { scale: 1.2 } })] })];
    expect(sharedScale(nodes, HOVER)).toEqual({ kind: "same", value: 1.2 });
  });

  it("C: no Hover value, different Default values → Mixed (the projected rules alone would wrongly share)", () => {
    const nodes = [el("a", { transform: { scale: 1.1 } }), el("b", { transform: { scale: 1.3 } })];
    expect(sharedScale(nodes, HOVER).kind).toBe("mixed");
  });

  it("D: different Default values, identical effective Hover values → shared", () => {
    const nodes = [
      el("a", { transform: { scale: 1.1 }, styleRules: [rule("r", HOVER, { transform: { scale: 1.5 } })] }),
      el("b", { transform: { scale: 0.9 }, styleRules: [rule("r", HOVER, { transform: { scale: 1.5 } })] }),
    ];
    expect(sharedScale(nodes, HOVER)).toEqual({ kind: "same", value: 1.5 });
  });

  it("E: one authors it in Hover, the other gets the same value from Default → shared", () => {
    const nodes = [el("a", { styleRules: [rule("r", HOVER, { transform: { scale: 1.2 } })] }), el("b", { transform: { scale: 1.2 } })];
    expect(sharedScale(nodes, HOVER)).toEqual({ kind: "same", value: 1.2 });
  });

  it("a group printed as one property is taken whole: Hover scale replaces Default's rotate (CSS transform)", () => {
    const node = el("a", { transform: { rotateDeg: 10 }, styleRules: [rule("r", HOVER, { transform: { scale: 1.2 } })] });
    expect(view(node, HOVER).node.transform).toEqual({ scale: 1.2 });
  });

  it("G: an ancestor-condition rule applies when its atom is forced on the resolved ancestor", () => {
    const card: EditorElementNode = { id: "card", tag: "div" };
    const parentHover: StyleCondition = { ancestor: { scope: { kind: "parent" }, atom: "hover" } };
    const nodes = [
      el("a", { styleRules: [rule("p", parentHover, { transform: { scale: 1.4 } })] }),
      el("b", { transform: { scale: 1.4 } }),
    ];
    expect(sharedScale(nodes, parentHover, [{ id: "page-root", tag: "page" }, card])).toEqual({ kind: "same", value: 1.4 });
    // Not simulated (Default): the parent isn't hovered, so the rule doesn't apply.
    expect(view(nodes[0], { self: ["focus"] }, [{ id: "page-root", tag: "page" }, card]).node.transform).toBeUndefined();
  });

  it("H: a higher-precedence real document state wins over the edited Hover (the element really is disabled)", () => {
    const rules = [rule("h", HOVER, { transform: { scale: 1.2 } }), rule("d", { self: ["disabled"] }, { transform: { scale: 1 } })];
    const disabled = el("a", { disabled: true, styleRules: rules });
    const enabled = el("b", { styleRules: rules });
    expect(view(disabled, HOVER).node.transform).toEqual({ scale: 1 });
    expect(view(enabled, HOVER).node.transform).toEqual({ scale: 1.2 });
    expect(sharedScale([disabled, enabled], HOVER).kind).toBe("mixed");
  });

  it("I: a rule whose state depends on run-time content (invalid) makes the value Unknown, never guessed", () => {
    const field = (id: string): EditorElementNode => ({
      id,
      tag: "input",
      inputType: "email",
      styleRules: [rule("i", { self: ["invalid"] }, { transform: { scale: 1.1 } })],
    });
    expect(sharedScale([field("a"), field("b")], HOVER)).toEqual({ kind: "unresolved" });
  });
});

describe("declaration sources (QA-03)", () => {
  const rules = [
    rule("h", HOVER, { background: { color: "#1d4ed8" } }),
    rule("d", { self: ["disabled"] }, { background: { color: "#94a3b8" } }),
  ];

  it("a higher state that doesn't apply now is a conditional warning, not a current override", () => {
    const note = stateValueNote(el("b", { styleRules: rules }), [], HOVER, ["background"]);
    expect(note.overridden).toEqual([]);
    expect(note.conditional).toEqual([{ field: "Background color", by: "Disabled" }]);
  });

  it("when the element really is disabled, Disabled is the current winner", () => {
    const note = stateValueNote(el("b", { disabled: true, styleRules: rules }), [], HOVER, ["background"]);
    expect(note.overridden).toEqual([{ field: "Background color", by: "Disabled" }]);
  });

  it("inherited values name the source that renders now — never a state that doesn't apply", () => {
    const node = el("b", {
      typography: { fontSize: { value: 16, unit: "px" } },
      styleRules: [rule("f", { self: ["focus"] }, { typography: { fontSize: { value: 20, unit: "px" } } })],
    });
    const note = stateValueNote(node, [], HOVER, ["typography"]);
    expect(note.inherited).toEqual([{ field: "Typography font size", value: "16px", source: "Default" }]);
  });

  it("a run-time-dependent higher rule is reported as undecided", () => {
    const node: EditorElementNode = {
      id: "f",
      tag: "input",
      inputType: "email",
      styleRules: [rule("h", HOVER, { background: { color: "#eeeeee" } }), rule("i", { self: ["invalid"] }, { background: { color: "#fee2e2" } })],
    };
    const note = stateValueNote(node, [], HOVER, ["background"]);
    expect(note.undecided).toEqual([{ field: "Background color", by: "Invalid" }]);
    expect(note.overridden).toEqual([]);
  });

  it("a physical side inherited while a logical twin is also set is qualified", () => {
    const node = el("b", {
      spacing: { margin: { left: 8 } },
      styleRules: [rule("h", HOVER, { spacing: { marginLogical: { inlineStart: 12 } } })],
    });
    const note = stateValueNote(node, [], HOVER, ["spacing"]);
    expect(note.inherited).toHaveLength(1);
    expect(note.inherited[0].qualified).toMatch(/physical and a logical value/);
  });
});

describe("component ancestor scope (QA-05)", () => {
  const COMPONENT_FOCUS_WITHIN: StyleCondition = { ancestor: { scope: { kind: "component" }, atom: "focus-within" } };
  it("resolves the nearest component root, not the direct parent; a Card div is never a component root", () => {
    const form: EditorElementNode = { id: "form", tag: "form" };
    const card: EditorElementNode = { id: "card", tag: "div" };
    const row: EditorElementNode = { id: "row", tag: "div" };
    const input: EditorElementNode = {
      id: "i",
      tag: "input",
      inputType: "text",
      styleRules: [rule("c", COMPONENT_FOCUS_WITHIN, { transform: { scale: 1.05 } })],
    };
    const page: EditorElementNode = { id: "page-root", tag: "page" };
    // form > card(div) > row(div) > input: the component is the form (row is the parent, card is not a root).
    expect(view(input, COMPONENT_FOCUS_WITHIN, [page, form, card, row]).node.transform).toEqual({ scale: 1.05 });
    // Without a component root (a Card alone) the rule is inactive: it never applies.
    expect(view(input, COMPONENT_FOCUS_WITHIN, [page, card, row]).node.transform).toBeUndefined();
  });
});

describe("BC-17.7.E: conditional sizing and layout in the effective cascade", () => {
  it("BC-17.7.E.1.1 (E1-QA-05): an inactive rule is never effective — Focus-visible kept on a div doesn't change its width", () => {
    const node: EditorElementNode = {
      id: "d",
      tag: "div",
      children: [],
      size: { width: { value: 100, unit: "px" } },
      styleRules: [rule("f", { self: ["focus-visible"] }, { size: { width: { value: 300, unit: "px" } } })],
    };
    const result = effectiveStateStyling(node, [{ id: "page-root", tag: "page" }], null, "element", new Map([["d", ["focus-visible"]]]));
    expect(effectiveStateNode(node, result).size?.width).toEqual({ value: 100, unit: "px" });
  });

  const FOCUS: StyleCondition = { self: ["focus-visible"] };
  const grid = {
    display: "grid" as const,
    grid: { columns: 2 as const, rows: "auto" as const, rowGap: 0, columnGap: 0 },
  };
  const box = (extra: Partial<EditorElementNode> = {}): EditorElementNode => ({ id: "g", tag: "div", children: [], flowLayout: grid, ...extra });

  it("D3 per property: Hover's width and Focus's height both apply when both are forced; Default fills the rest", () => {
    // BC-17.7.E.1.1: a focusable element (Focus-visible doesn't apply to a div — such a rule is inactive, never effective).
    const node = box({
      tag: "button",
      text: "Go",
      size: { width: { value: 100, unit: "px" }, height: { value: 50, unit: "px" } },
      styleRules: [rule("h", HOVER, { size: { width: { value: 200, unit: "px" } } }), rule("f", FOCUS, { size: { height: { value: 80, unit: "px" } } })],
    });
    const result = effectiveStateStyling(node, [], null, "element", new Map([["g", ["hover", "focus-visible"]]]));
    expect(effectiveStateNode(node, result).size).toEqual({ width: { value: 200, unit: "px" }, height: { value: 80, unit: "px" } });
  });

  it("a grid field and one template axis cascade per property; the display stays Default's", () => {
    const node = box({
      flowLayout: { display: "grid", grid: { ...grid.grid, template: { rows: [{ id: "r", kind: "track", size: { kind: "fr", fr: 1 } }] } } },
      styleRules: [rule("h", HOVER, { flowLayout: { grid: { justifyItems: "center", template: { columns: [{ id: "c", kind: "track", size: { kind: "fr", fr: 2 } }] } } } })],
    });
    const effective = effectiveStateNode(node, effectiveStateStyling(node, [], HOVER));
    expect(effective.flowLayout?.display).toBe("grid");
    expect(effective.flowLayout?.grid?.justifyItems).toBe("center");
    expect(effective.flowLayout?.grid?.template?.rows).toHaveLength(1);
    expect(effective.flowLayout?.grid?.template?.columns).toHaveLength(1);
  });

  it("a grid item's lines and area are one placement unit (a later state's area replaces an earlier state's lines)", () => {
    const node = el("i", {
      styleRules: [rule("h", HOVER, { gridChild: { columnStart: 2 } }), rule("f", FOCUS, { gridChild: { area: "main" } })],
    });
    // BC-17.7.E.1.1: grid item fields are effective only under a Grid parent (as they compile).
    const result = effectiveStateStyling(node, [{ id: "page-root", tag: "page" }, box()], null, "element", new Map([["i", ["hover", "focus-visible"]]]));
    expect(effectiveStateNode(node, result).gridChild).toEqual({ columnStart: "auto", columnSpan: 1, rowStart: "auto", rowSpan: 1, area: "main" });
  });

  it("aspect ratio is one property: the winning source supplies it whole", () => {
    const node = el("a", {
      aspectRatio: { mode: "ratio", width: 16, height: 9 },
      styleRules: [rule("h", HOVER, { aspectRatio: { mode: "auto" } })],
    });
    expect(effectiveStateNode(node, effectiveStateStyling(node, [], HOVER)).aspectRatio).toEqual({ mode: "auto" });
  });
});

describe("BC-17.7.E.1 E-QA-05: effective grid placement per axis", () => {
  const ACTIVE: StyleCondition = { self: ["active"] };
  const grid: EditorElementNode = { id: "g", tag: "div", children: [], flowLayout: { display: "grid", grid: { columns: 3, rows: 2, columnGap: 0, rowGap: 0 } } };
  const both = new Map([["c", ["hover", "active"] as const]]);
  const effectiveGridChild = (node: EditorElementNode) =>
    effectiveStateNode(node, effectiveStateStyling(node, [grid], ACTIVE, "element", new Map([...both].map(([id, atoms]) => [id, [...atoms]])))).gridChild;

  it("Hover's column and Active's row are both effective (an edit to one axis never takes the other)", () => {
    const node = el("c", { tag: "div", styleRules: [rule("h", HOVER, { gridChild: { columnStart: 2 } }), rule("a", ACTIVE, { gridChild: { rowStart: 2 } })] });
    expect(effectiveGridChild(node)).toMatchObject({ columnStart: 2, rowStart: 2 });
  });

  // BC-17.7.E.1.1 (E1-QA-03) supersedes E.1 policy P ("an axis is owned whole by the highest rule"): fields compose.
  it("Hover's start and Active's span compose on one axis (a compatible lower field is kept, never discarded)", () => {
    const node = el("c", { tag: "div", styleRules: [rule("h", HOVER, { gridChild: { columnStart: 2 } }), rule("a", ACTIVE, { gridChild: { columnSpan: 3 } })] });
    expect(effectiveGridChild(node)).toMatchObject({ columnStart: 2, columnSpan: 3 });
  });

  it("the end edge: a higher span replaces a lower end line, a higher end line replaces a lower span; no clamping", () => {
    const spanOverEnd = el("c", { tag: "div", styleRules: [rule("h", HOVER, { gridChild: { columnStart: 1, columnEnd: 3 } }), rule("a", ACTIVE, { gridChild: { columnSpan: 9 } })] });
    expect(effectiveGridChild(spanOverEnd)).toMatchObject({ columnStart: 1, columnSpan: 9 });
    expect(effectiveGridChild(spanOverEnd)?.columnEnd).toBeUndefined();
    const endOverSpan = el("c", { tag: "div", styleRules: [rule("h", HOVER, { gridChild: { columnSpan: 2 } }), rule("a", ACTIVE, { gridChild: { columnEnd: 7 } })] });
    expect(effectiveGridChild(endOverSpan)).toMatchObject({ columnEnd: 7 });
  });

  it("an explicit Auto start in a higher rule overrides a lower line start (explicit Auto ≠ inherited)", () => {
    const node = el("c", { tag: "div", styleRules: [rule("h", HOVER, { gridChild: { columnStart: 2 } }), rule("a", ACTIVE, { gridChild: { columnStart: "auto" } })] });
    expect(effectiveGridChild(node)).toMatchObject({ columnStart: "auto" });
  });

  it("lines above an area replace it; an area above lines owns all four edges", () => {
    const AREA = { area: "hero", columnStart: "auto" as const, columnSpan: 1, rowStart: "auto" as const, rowSpan: 1 };
    const linesOver = el("c", { tag: "div", styleRules: [rule("h", HOVER, { gridChild: AREA }), rule("a", ACTIVE, { gridChild: { columnStart: 3 } })] });
    expect(effectiveGridChild(linesOver)?.area).toBeUndefined();
    expect(effectiveGridChild(linesOver)).toMatchObject({ columnStart: 3, rowStart: "auto" });
    const areaOver = el("c", { tag: "div", styleRules: [rule("h", HOVER, { gridChild: { columnStart: 3 } }), rule("a", ACTIVE, { gridChild: AREA })] });
    expect(effectiveGridChild(areaOver)).toMatchObject({ area: "hero", columnStart: "auto" });
  });
});

describe("BC-17.7.E.1 E-QA-04: Shared / Mixed / Unknown for conditional sizing and structured tracks", () => {
  const track = (px: number) => [{ id: `t${px}`, kind: "track" as const, size: { kind: "length" as const, length: { value: px, unit: "px" as const } } }];
  const gridEl = (id: string, extra: Partial<EditorElementNode> = {}): EditorElementNode =>
    el(id, { tag: "div", text: undefined, children: [], flowLayout: { display: "grid", grid: { columns: 2, rows: 1, columnGap: 0, rowGap: 0 } }, ...extra });
  const columns = (nodes: EditorElementNode[]) =>
    stateShared(nodes, nodes.map((node) => view(node, HOVER)), "flowLayout", (node) => JSON.stringify(node.flowLayout?.grid?.template?.columns ?? null));

  it("identical Hover track lists share even over different Default presets; a Default-only element is Mixed", () => {
    const a = gridEl("a", { styleRules: [rule("r", HOVER, { flowLayout: { grid: { template: { columns: track(120) } } } })] });
    const b = gridEl("b", {
      flowLayout: { display: "grid", grid: { columns: 4, rows: 1, columnGap: 0, rowGap: 0 } },
      styleRules: [rule("r", HOVER, { flowLayout: { grid: { template: { columns: track(120) } } } })],
    });
    expect(columns([a, b]).kind).toBe("same");
    expect(columns([a, gridEl("c")]).kind).toBe("mixed");
  });

  it("a state the model can't decide (Invalid) makes a conditional width Unknown, not a wrong Shared value", () => {
    const input = (id: string, width: number): EditorElementNode =>
      el(id, { tag: "input", text: undefined, styleRules: [rule("r", { self: ["invalid"] }, { size: { width: { value: width, unit: "px" } } })] });
    const nodes = [input("a", 100), input("b", 100)];
    const shared = stateShared(nodes, nodes.map((node) => view(node, HOVER)), "size", (node) => JSON.stringify(node.size?.width ?? null));
    expect(shared.kind).toBe("unresolved");
  });
});

describe("BC-17.7.E.1.2 E11-QA-02: effective overflow composes per axis (as the compiled cascade renders it)", () => {
  it("Default hidden, Hover overflow-y scroll: the state shows x hidden, y scroll (not the Default shorthand over both)", () => {
    const node = el("o", { tag: "p", display: { overflow: "hidden" }, styleRules: [rule("h", { self: ["hover"] }, { display: { overflowY: "scroll" } })] });
    expect(effectiveStateStyling(node, [], { self: ["hover"] }).groups.display).toEqual({ overflowX: "hidden", overflowY: "scroll" });
  });
  it("a higher shorthand over a lower axis replaces both; Default alone is untouched", () => {
    const node = el("o", { tag: "p", display: { overflowX: "auto" }, styleRules: [rule("h", { self: ["hover"] }, { display: { overflow: "clip" } })] });
    expect(effectiveStateStyling(node, [], { self: ["hover"] }).groups.display).toEqual({ overflow: "clip" });
    expect(effectiveStateStyling(node, [], null).groups.display).toEqual({ overflowX: "auto" });
  });
});
