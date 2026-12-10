// @vitest-environment node
import { describe, expect, it } from "vitest";
import { compileNodeStyle, type CompileNodeStyleInput } from "@/features/canvas/styling/compileNodeStyle";
import { geometrySlots, layerFields } from "@/features/canvas/styling/geometryCascadeResolution";
import { printStyleRule, ruleOrderKey } from "@/features/canvas/styling/printStyleRules";
import { atomSelector } from "@/features/canvas/styling/stateSelectors";
import { STYLE_BUCKET, type StyleExclusion, type StyleIrRule } from "@/features/canvas/styling/styleIr";
import { cascadeGridChild, completeRuleFlowLayout } from "@/features/editor/commands/ruleLayoutRecords";
import { computeInactiveStyling } from "@/features/editor/rules/inactiveStyling";
import type { EditorElementNode } from "@/features/editor/types/document";
import { DEFAULT_FLEX_CHILD_SETTINGS } from "@/features/editor/types/flowLayout";
import type { StateAtom, StyleCondition, StyleRule, StyleRuleGroups } from "@/features/editor/types/styleRules";
// E1-QA-05 cross-check (test only): the Inspector's effective values under the same simultaneous atoms.
import { effectiveStateNode, effectiveStateStyling } from "@/features/inspector/utils/stateEffectiveStyling";

/*
 * BC-17.7.E.1.1 (E1-QA-01 / E1-QA-04) — the compiled sheet, cascaded the way a
 * browser cascades it, renders the merged element under EVERY combination of
 * simultaneously active conditions (the element's own, compound and ancestor
 * ones, and its parent Grid's). The model is computed independently of the
 * resolution: the element with every active rule's fields merged in cascade
 * order, compiled as Default (its base rule) — except a property whose
 * dependencies only ONE active rule sets, which renders as that rule renders
 * on its own (for a Stage E rule that is the same value by construction; a
 * pre-Stage-E rule holding only size limits or logical sizes keeps its own
 * legacy print — the E contract "legacy rules byte-identical").
 * The property → dependency fields relation is the resolver's (geometrySlots);
 * everything else here is computed independently of it.
 */

const page: EditorElementNode = { id: "page-root", tag: "page" };
const px = (value: number) => ({ value, unit: "px" as const });
const pct = (value: number) => ({ value, unit: "%" as const });
const rule = (id: string, condition: StyleCondition, groups: StyleRuleGroups): StyleRule => ({ id, target: "element", condition, groups });
const self = (...atoms: StateAtom[]): StyleCondition => ({ self: atoms });
const parentState = (atom: StateAtom): StyleCondition => ({ ancestor: { scope: { kind: "parent" }, atom } });

interface Case {
  node: EditorElementNode;
  parent?: EditorElementNode;
  parentFlowDisplay?: CompileNodeStyleInput["parentFlowDisplay"];
}

function inputOf(node: EditorElementNode, parent: EditorElementNode | undefined, display: CompileNodeStyleInput["parentFlowDisplay"]): CompileNodeStyleInput {
  return {
    includeDefaults: false,
    node,
    ancestors: parent ? [page, parent] : [page],
    parentLayoutMode: "flow",
    parentFlowDisplay: display,
    surface: "preview",
    nodeClass: `ly-n-${node.id}`,
    classFor: (id) => `ly-n-${id}`,
    counterIdentifiers: new Map(),
  };
}

/** A world: the atoms that hold on the element and on its parent. */
interface World {
  self: ReadonlySet<StateAtom>;
  parent: ReadonlySet<StateAtom>;
}

const element = (node: EditorElementNode) => ({ tag: node.tag, customProgress: false });

/** Whether a gate state holds in the world (fragments mapped back through the same selector table). */
function holds(state: StyleExclusion, world: World, testCase: Case): boolean {
  const selfFragments = new Set([...world.self].map((atom) => atomSelector(atom, "preview", element(testCase.node))));
  const parentFragments = testCase.parent ? [...world.parent].map((atom) => atomSelector(atom, "preview", element(testCase.parent ?? page))) : [];
  if (!state.conditions.every((fragment) => selfFragments.has(fragment))) return false;
  if (!state.ancestor) return true;
  if (state.ancestor.className !== `ly-n-${testCase.parent?.id}`) return false;
  // An ancestor condition may join several of the parent's atoms (":hover:focus").
  let rest = state.ancestor.condition;
  for (const fragment of parentFragments.sort((a, b) => b.length - a.length)) rest = rest.split(fragment).join("");
  return rest === "";
}

function matches(rule: StyleIrRule, world: World, testCase: Case): boolean {
  const selector = rule.selector;
  if (selector.chain || selector.pseudoElement || selector.descendants) return false;
  const own: StyleExclusion = { conditions: selector.conditions ?? [], ...(selector.ancestor ? { ancestor: selector.ancestor } : {}) };
  if ((own.conditions.length > 0 || own.ancestor) && !holds(own, world, testCase)) return false;
  if (!(selector.requires ?? []).every((state) => holds(state, world, testCase))) return false;
  if ((selector.exclusions ?? []).some((state) => holds(state, world, testCase))) return false;
  if ((selector.exclusionGroups ?? []).some((group) => group.every((state) => holds(state, world, testCase)))) return false;
  return true;
}

/** The final value of every geometry slot, from a cascaded declaration list (logical twins in horizontal-tb). */
const SLOTS: Readonly<Record<string, readonly string[]>> = {
  width: ["width", "inline-size"],
  height: ["height", "block-size"],
  "min-width": ["min-width", "min-inline-size"],
  "max-width": ["max-width", "max-inline-size"],
  "min-height": ["min-height", "min-block-size"],
  "max-height": ["max-height", "max-block-size"],
  "flex-shrink": ["flex-shrink"],
  "flex-grow": ["flex-grow"],
  "flex-basis": ["flex-basis"],
  "align-self": ["align-self"],
  "justify-self": ["justify-self"],
  "aspect-ratio": ["aspect-ratio"],
  column: ["grid-area", "grid-column"],
  row: ["grid-area", "grid-row"],
  "grid-template-columns": ["grid-template-columns"],
  "grid-template-rows": ["grid-template-rows"],
  "justify-items": ["justify-items"],
  "align-items": ["align-items"],
};
const INITIAL: Readonly<Record<string, string>> = {
  width: "auto",
  height: "auto",
  "min-width": "auto",
  "max-width": "none",
  "min-height": "auto",
  "max-height": "none",
  "flex-shrink": "1",
  "flex-grow": "0",
  "flex-basis": "auto",
  "align-self": "auto",
  "justify-self": "auto",
  "aspect-ratio": "auto",
  column: "auto",
  row: "auto",
  "grid-template-columns": "none",
  "grid-template-rows": "none",
  "justify-items": "normal",
  "align-items": "normal",
};
function slotValues(declarations: readonly (readonly [string, string, ...unknown[]])[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [slot, names] of Object.entries(SLOTS)) {
    let value = INITIAL[slot];
    for (const [property, text] of declarations) if (names.includes(property)) value = text;
    out[slot] = value;
  }
  // overflow: x / y
  let x = "visible";
  let y = "visible";
  for (const [property, text] of declarations) {
    if (property === "overflow") [x, y] = [text.split(" ")[0], text.split(" ")[1] ?? text.split(" ")[0]];
    if (property === "overflow-x") x = text;
    if (property === "overflow-y") y = text;
  }
  out.overflow = `${x}/${y}`;
  return out;
}

/** What the compiled sheet renders in `world`: every matching rule, in sheet order. */
function rendered(testCase: Case, world: World): Record<string, string> {
  const ir = compileNodeStyle(inputOf(testCase.node, testCase.parent, testCase.parentFlowDisplay ?? "block"));
  const ordered = ir.rules.map((rule, index) => ({ rule, index })).sort((a, b) => ruleOrderKey(a.rule) - ruleOrderKey(b.rule) || a.index - b.index);
  return slotValues(ordered.filter(({ rule }) => matches(rule, world, testCase)).flatMap(({ rule }) => rule.declarations));
}

function active(condition: StyleCondition, world: World): boolean {
  if (!(condition.self ?? []).every((atom) => world.self.has(atom))) return false;
  return !condition.ancestor || world.parent.has(condition.ancestor.atom);
}

/** The model: Default with every active rule's fields merged (cascade order), compiled as Default. */
function merged(node: EditorElementNode, groups: StyleRuleGroups): EditorElementNode {
  const next: EditorElementNode = { ...node };
  if (groups.size) next.size = { ...node.size, ...groups.size };
  if (groups.aspectRatio) next.aspectRatio = groups.aspectRatio;
  if (groups.sizeConstraints) next.sizeConstraints = { ...node.sizeConstraints, ...groups.sizeConstraints };
  if (groups.logicalSize) next.logicalSize = { ...node.logicalSize, ...groups.logicalSize };
  if (groups.flexChild) next.flexChild = { ...(node.flexChild ?? DEFAULT_FLEX_CHILD_SETTINGS), ...groups.flexChild };
  if (groups.gridChild) next.gridChild = cascadeGridChild(node.gridChild, groups.gridChild);
  const flowLayout = completeRuleFlowLayout(node, groups.flowLayout);
  if (flowLayout) next.flowLayout = flowLayout;
  if (groups.display) next.display = { ...node.display, ...groups.display };
  return next;
}
function mergedModel(testCase: Case, world: World): Record<string, string> {
  // A rule whose state doesn't apply to its element is kept but never compiled (BC-17.7.E inactive data).
  const ordering = (owner: EditorElementNode, ancestors: readonly EditorElementNode[]) => {
    const inactive = new Set(computeInactiveStyling(owner, ancestors).rules.map((entry) => entry.ruleId));
    return compileOrder((owner.styleRules ?? []).filter((own) => !inactive.has(own.id)));
  };
  let node: EditorElementNode = { ...testCase.node, styleRules: [] };
  for (const own of ordering(testCase.node, testCase.parent ? [page, testCase.parent] : [page])) if (active(own.condition, world)) node = merged(node, own.groups);
  let parent: EditorElementNode | undefined;
  if (testCase.parent) {
    let mergedParent: EditorElementNode = { ...testCase.parent, styleRules: [] };
    for (const parentRule of ordering(testCase.parent, [page]))
      if (active(parentRule.condition, { self: world.parent, parent: new Set() })) mergedParent = merged(mergedParent, parentRule.groups);
    parent = mergedParent;
  }
  const ir = compileNodeStyle(inputOf(node, parent, testCase.parentFlowDisplay ?? "block"));
  const base = ir.rules.filter((rule) => rule.bucket === STYLE_BUCKET.base && !rule.selector.requires && !rule.selector.exclusions);
  return slotValues(base.flatMap((rule) => rule.declarations));
}
/** The test's slot key of a resolver slot. */
const keyOf = (slot: ReturnType<typeof geometrySlots>[number]) => (slot.kind === "single" ? (slot.names[0] ?? "") : slot.kind);

/** The model (see the header): per property, the merged element, or the one rule setting its dependencies, alone. */
function model(testCase: Case, world: World): Record<string, string> {
  const out = mergedModel(testCase, world);
  const parentActive = testCase.parentFlowDisplay === "grid" ? compileOrder(testCase.parent?.styleRules ?? []).filter((parentRule) => active(parentRule.condition, { self: world.parent, parent: new Set() })) : [];
  const ownActive = compileOrder(testCase.node.styleRules ?? []).filter((own) => active(own.condition, world));
  const authors = [
    ...parentActive.map((parentRule) => ({ fields: layerFields({ parentGroups: parentRule.groups }), alone: { ...testCase, node: { ...testCase.node, styleRules: [] }, ...(testCase.parent ? { parent: { ...testCase.parent, styleRules: [parentRule] } } : {}) } })),
    ...ownActive.map((own) => ({ fields: layerFields({ groups: own.groups }), alone: { ...testCase, node: { ...testCase.node, styleRules: [own] }, ...(testCase.parent ? { parent: { ...testCase.parent, styleRules: [] } } : {}) } })),
  ];
  for (const slot of geometrySlots(true)) {
    const key = keyOf(slot);
    if (!(key in out)) continue;
    const owners = new Set(slot.fields.map((field) => authors.findLastIndex((author) => author.fields.has(field))).filter((index) => index >= 0));
    if (owners.size !== 1) continue;
    const [owner] = [...owners];
    const alone = authors[owner]?.alone;
    if (alone) out[key] = rendered(alone, world)[key] ?? out[key];
  }
  return out;
}

/** What the Inspector shows with the world's atoms forced (Design simulation targets), compiled as Default. */
function inspected(testCase: Case, world: World): Record<string, string> {
  const forced = new Map<string, StateAtom[]>([[testCase.node.id, [...world.self]]]);
  if (testCase.parent) forced.set(testCase.parent.id, [...world.parent]);
  const ancestors = testCase.parent ? [page, testCase.parent] : [page];
  const effective = (owner: EditorElementNode, chain: readonly EditorElementNode[]) => ({
    ...effectiveStateNode(owner, effectiveStateStyling(owner, chain, null, "element", forced)),
    styleRules: [],
  });
  const node = effective(testCase.node, ancestors);
  const parent = testCase.parent ? effective(testCase.parent, [page]) : undefined;
  const ir = compileNodeStyle(inputOf(node, parent, testCase.parentFlowDisplay ?? "block"));
  const base = ir.rules.filter((rule) => rule.bucket === STYLE_BUCKET.base && !rule.selector.requires && !rule.selector.exclusions);
  return slotValues(base.flatMap((rule) => rule.declarations));
}

/** The compiler's own emission order of an element's rules (orderedRules), read from a compile. */
function compileOrder(rules: readonly StyleRule[]): StyleRule[] {
  // Rank: the condition bucket (STYLE_BUCKET), then document order — what orderedRules does for single atoms
  // and ancestor rules (the cases below use no two compounds).
  const rank = (condition: StyleCondition) =>
    (condition.self ?? []).length > 1 ? STYLE_BUCKET.compound : condition.self?.length === 1 ? STYLE_BUCKET[condition.self[0]] : STYLE_BUCKET.ancestor;
  return [...rules].map((value, index) => ({ value, index })).sort((a, b) => rank(a.value.condition) - rank(b.value.condition) || a.index - b.index).map(({ value }) => value);
}

function subsets<T>(items: readonly T[]): T[][] {
  return Array.from({ length: 1 << items.length }, (_, mask) => items.filter((_, bit) => mask & (1 << bit)));
}

/** Every world over the given atoms; asserts rendered = model, returns how many worlds had 3+ active rules. */
function assertExact(testCase: Case, selfAtoms: readonly StateAtom[], parentAtoms: readonly StateAtom[] = []): number {
  // The model merges whole rules; a case must not rely on field-level inactivity (rules may be inactive — they're skipped).
  expect(computeInactiveStyling(testCase.node, testCase.parent ? [page, testCase.parent] : [page]).fields.filter((field) => field.source.kind === "rule")).toEqual([]);
  let overlapping = 0;
  for (const selfSet of subsets(selfAtoms))
    for (const parentSet of subsets(parentAtoms)) {
      const world: World = { self: new Set(selfSet), parent: new Set(parentSet) };
      const activeCount =
        (testCase.node.styleRules ?? []).filter((own) => active(own.condition, world)).length +
        (testCase.parent?.styleRules ?? []).filter((parentRule) => active(parentRule.condition, { self: world.parent, parent: new Set() })).length;
      if (activeCount >= 3) overlapping += 1;
      const label = `self [${selfSet.join(",")}] parent [${parentSet.join(",")}]`;
      const shown = rendered(testCase, world);
      expect(shown, label).toEqual(model(testCase, world));
      // The Inspector shows the fields of the merged element (a legacy limit-only rule alone differs only in how it prints).
      expect(inspected(testCase, world), `Inspector, ${label}`).toEqual(mergedModel(testCase, world));
    }
  return overlapping;
}

const resolutionRules = (testCase: Case) =>
  compileNodeStyle(inputOf(testCase.node, testCase.parent, testCase.parentFlowDisplay ?? "block")).rules.filter((rule) => rule.bucket === STYLE_BUCKET.resolution);

describe("BC-17.7.E.1.1 E1-QA-01: every simultaneous combination renders the merged element", () => {
  it("flex item (button): explicit width, shrink factor and a Default-equal explicit auto in four states (16 combinations)", () => {
    const testCase: Case = {
      parentFlowDisplay: "flex",
      parent: { id: "fp", tag: "div", children: [], flowLayout: { display: "flex" } },
      node: {
        id: "f",
        tag: "button",
        text: "Go",
        children: [],
        styleRules: [
          rule("h", self("hover"), { size: { width: px(320) } }),
          rule("fo", self("focus"), { flexChild: { shrink: 2 } }),
          rule("a", self("active"), { size: { width: { keyword: "auto" } } }),
          rule("d", self("disabled"), { size: { height: px(40) }, flexChild: { grow: 1 } }),
        ],
      },
    };
    expect(assertExact(testCase, ["hover", "focus", "active", "disabled"])).toBeGreaterThan(0);
  });

  it("physical vs logical sizes and limits across four states on a checkbox (logical wins as in Default — E1-D1)", () => {
    const testCase: Case = {
      node: {
        id: "c",
        tag: "input",
        inputType: "checkbox",
        size: { width: px(24), height: px(24) },
        styleRules: [
          rule("h", self("hover"), { logicalSize: { inlineSize: px(48) } }),
          rule("fo", self("focus"), { sizeConstraints: { maxWidth: px(40) } }),
          rule("a", self("active"), { logicalSize: { maxInlineSize: px(44) }, size: { height: px(30) } }),
          rule("c", self("checked"), { size: { width: px(36) } }),
        ],
      },
    };
    assertExact(testCase, ["hover", "focus", "active", "checked"]);
  });

  it("grid container: typed template, preset, gaps and alignment from three own states and a parent-Hover rule (template beats preset at any overlap)", () => {
    const testCase: Case = {
      parent: { id: "gq", tag: "div", children: [] },
      node: {
        id: "g",
        tag: "div",
        children: [],
        flowLayout: { display: "grid", grid: { columns: 2, rows: 1, columnGap: 0, rowGap: 0 } },
        styleRules: [
          rule("h", self("hover"), { flowLayout: { grid: { template: { columns: [{ id: "t1", kind: "track", size: { kind: "fr", fr: 1 } }, { id: "t2", kind: "track", size: { kind: "length", length: px(100) } }] } } } }),
          rule("fo", self("focus-within"), { flowLayout: { grid: { columns: 4, columnGap: 8 } } }),
          rule("a", self("active"), { flowLayout: { grid: { rows: 3, justifyItems: "center" } } }),
          rule("d", parentState("hover"), { flowLayout: { grid: { template: { rows: [{ id: "r1", kind: "track", size: { kind: "length", length: px(20) } }] } } } }),
        ],
      },
    };
    expect(assertExact(testCase, ["hover", "focus-within", "active"], ["hover"])).toBeGreaterThan(0);
  });

  it("compound and single states: Hover + Checked compound with Hover and Checked rules (reachable combinations only)", () => {
    const testCase: Case = {
      node: {
        id: "k",
        tag: "input",
        inputType: "checkbox",
        styleRules: [
          rule("h", self("hover"), { size: { width: px(30) } }),
          rule("c", self("checked"), { logicalSize: { inlineSize: px(20) } }),
          rule("hc", self("hover", "checked"), { size: { height: px(28) } }),
          rule("fo", self("focus"), { size: { width: { keyword: "auto" } } }),
        ],
      },
    };
    assertExact(testCase, ["hover", "checked", "focus"]);
  });

  it("text clip: a state's length height, another's authored overflow and a third's keyword height compose", () => {
    const testCase: Case = {
      node: {
        id: "p",
        tag: "button",
        text: "Hello",
        styleRules: [
          rule("h", self("hover"), { size: { height: px(20) } }),
          rule("fo", self("focus"), { display: { overflow: "auto" } }),
          rule("a", self("active"), { size: { height: { keyword: "fit-content" } } }),
        ],
      },
    };
    expect(assertExact(testCase, ["hover", "focus", "active"])).toBeGreaterThan(0);
  });

  it("an element with one geometry rule gets no resolution rule (zero overhead)", () => {
    expect(resolutionRules({ node: { id: "o", tag: "div", children: [], styleRules: [rule("h", self("hover"), { size: { width: px(10) } })] } })).toHaveLength(0);
  });

  it("generated rules stay bounded: four states on one dependency set print far fewer rules than the 16 combinations", () => {
    const testCase: Case = {
      parentFlowDisplay: "flex",
      parent: { id: "bp", tag: "div", children: [], flowLayout: { display: "flex" } },
      node: {
        id: "b",
        tag: "button",
        text: "Go",
        children: [],
        styleRules: [
          rule("h", self("hover"), { size: { width: px(320) } }),
          rule("fo", self("focus"), { flexChild: { shrink: 2 } }),
          rule("a", self("active"), { size: { width: { keyword: "auto" } } }),
          rule("d", self("disabled"), { flexChild: { shrink: 3 } }),
        ],
      },
    };
    const count = resolutionRules(testCase).length;
    expect(count).toBeGreaterThan(0);
    expect(count).toBeLessThan(16);
  });
});

describe("BC-17.7.E.1.1 E1-QA-04: parent Grid conditions combined with several child conditions", () => {
  it("a parent rule inactive on the parent (Focus on a div) doesn't align its items — only what the parent compiles reaches them", () => {
    const testCase: Case = {
      parentFlowDisplay: "grid",
      parent: {
        id: "gp",
        tag: "div",
        children: [],
        flowLayout: { display: "grid", grid: { columns: 2, rows: 1, columnGap: 0, rowGap: 0 } },
        styleRules: [rule("pf", self("focus"), { flowLayout: { grid: { justifyItems: "center" } } })],
      },
      node: { id: "gc", tag: "div", children: [], styleRules: [rule("h", self("hover"), { size: { height: px(10) } })] },
    };
    const ir = compileNodeStyle(inputOf(testCase.node, testCase.parent, "grid"));
    expect(ir.rules.filter((rule) => rule.selector.requires?.some((state) => state.ancestor?.className === "ly-n-gp"))).toHaveLength(0);
    assertExact(testCase, ["hover"], ["focus"]);
  });

  const parent = (rules: StyleRule[]): EditorElementNode => ({
    id: "gp",
    tag: "div",
    children: [],
    flowLayout: { display: "grid", grid: { columns: 2, rows: 1, columnGap: 0, rowGap: 0 } },
    styleRules: rules,
  });

  it("parent Hover / Focus alignment × child self alignment, explicit size and a parent-hover child rule (64 combinations)", () => {
    const testCase: Case = {
      parentFlowDisplay: "grid",
      parent: parent([
        rule("ph", self("hover"), { flowLayout: { grid: { justifyItems: "center" } } }),
        rule("pf", self("focus-within"), { flowLayout: { grid: { alignItems: "end", justifyItems: "stretch" } } }),
      ]),
      node: {
        id: "gc",
        tag: "div",
        children: [],
        styleRules: [
          rule("h", self("hover"), { gridChild: { justifySelf: "stretch" } }),
          rule("a", self("active"), { size: { width: pct(50) } }),
          rule("fo", self("focus-within"), { gridChild: { alignSelf: "start" } }),
          rule("pa", parentState("active"), { size: { height: px(30) } }),
        ],
      },
    };
    expect(assertExact(testCase, ["hover", "active", "focus-within"], ["hover", "focus-within", "active"])).toBeGreaterThan(0);
  });

  it("a rule-less child under a conditionally aligned parent (both parent states)", () => {
    const testCase: Case = {
      parentFlowDisplay: "grid",
      parent: parent([
        rule("ph", self("hover"), { flowLayout: { grid: { justifyItems: "center" } } }),
        rule("pf", self("focus-within"), { flowLayout: { grid: { justifyItems: "stretch", alignItems: "center" } } }),
      ]),
      node: { id: "gc", tag: "p", text: "Hi" },
    };
    assertExact(testCase, [], ["hover", "focus-within"]);
  });

  it("a multi-state gate is excluded as a whole: :not(:is(a):is(b)) — never one state at a time", () => {
    // Not reachable from curated data today (self + ancestor parent rules aren't offered), printed for safety.
    const text = printStyleRule({
      bucket: STYLE_BUCKET.resolution,
      tier: 1,
      selector: {
        subject: "ly-n-gc",
        exclusionGroups: [
          [
            { conditions: [], ancestor: { className: "ly-n-gp", condition: ":focus-within" } },
            { conditions: [], ancestor: { className: "ly-n-gg", condition: ":hover" } },
          ],
        ],
      },
      declarations: [["width", "auto"]],
    });
    expect(text).toContain(":where(:not(:is(.ly-n-gp:focus-within *):is(.ly-n-gg:hover *)))");
  });
});

describe("BC-17.7.E.1.1 E1-QA-03: grid placement composes field by field (area and lines coordinated over the whole placement)", () => {
  const areaGrid: EditorElementNode = {
    id: "ga",
    tag: "div",
    children: [],
    flowLayout: {
      display: "grid",
      grid: { columns: 3, rows: 2, columnGap: 0, rowGap: 0, areas: [["hero", "hero", "side"], ["foot", "foot", "foot"]] },
    },
  };
  const AREA = { area: "hero", columnStart: "auto" as const, columnSpan: 1, rowStart: "auto" as const, rowSpan: 1 };

  it("a named area, a line start, a span and an end line from four conditions over Default lines (all 16 combinations)", () => {
    const testCase: Case = {
      parentFlowDisplay: "grid",
      parent: areaGrid,
      node: {
        id: "pl",
        tag: "button",
        text: "Go",
        gridChild: { columnStart: 1, columnSpan: 1, rowStart: 2, rowSpan: 1 },
        styleRules: [
          rule("h", self("hover"), { gridChild: AREA }),
          rule("fo", self("focus"), { gridChild: { columnStart: 3 } }),
          rule("a", self("active"), { gridChild: { columnSpan: 2 } }),
          rule("d", self("disabled"), { gridChild: { rowEnd: 3 } }),
        ],
      },
    };
    expect(assertExact(testCase, ["hover", "focus", "active", "disabled"])).toBeGreaterThan(0);
  });

  it("a Default area under state lines and an explicit Auto (the Lines operation) on one axis (all 8 combinations)", () => {
    const testCase: Case = {
      parentFlowDisplay: "grid",
      parent: areaGrid,
      node: {
        id: "pm",
        tag: "button",
        text: "Go",
        gridChild: AREA,
        styleRules: [
          rule("h", self("hover"), { gridChild: { columnStart: 2, columnSpan: 2 } }),
          rule("fo", self("focus"), { gridChild: { columnStart: "auto", columnSpan: 1, rowStart: "auto", rowSpan: 1 } }),
          rule("a", self("active"), { gridChild: { rowStart: 1 } }),
        ],
      },
    };
    expect(assertExact(testCase, ["hover", "focus", "active"])).toBeGreaterThan(0);
  });
});
