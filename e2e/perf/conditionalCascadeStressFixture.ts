import type { EditorElementNode } from "../../src/features/editor/types/document";
import type { StyleCondition, StyleRule, StyleRuleGroups } from "../../src/features/editor/types/styleRules";

/*
 * BC-17.7.E.1.2 (E11-QA-03) — the conditional cascade stress fixture. Every condition is one the
 * registry offers the element (reachable, valid format 4.5 data; the unit harness checks the project
 * round-trips through serializeProject and that no rule or field is inactive).
 *
 * Per copy: a Card component root > a Grid (3 × 2, named area "a") > a checkbox. The checkbox has the
 * largest reachable condition set: its 9 own states, the 2 curated compounds, and Parent / Component /
 * nearest-Container ancestor rules (3 atoms each) — 20 own layers. The Grid has 9 rules changing its item
 * alignment (its own 3 states and the Card's, as Parent and Component), which reach the checkbox: 9 parent
 * layers. 29 layers per checkbox.
 * - "realistic": each own rule authors two of the geometry fields with the largest dependency sets (width,
 *   height, justify/align-self, inline size, max-width, min-height, column/row start, span, order, aspect
 *   ratio), spread round-robin so every slot has many authors in several classes.
 * - "pathological": each own rule authors ONE grid placement field, round-robin over the 7 placement
 *   fields — the slot with the largest dependency set (|D| = 7) split into 7 author classes of ~3 rules: the
 *   worst case of the owner-assignment enumeration.
 */

export type StressMode = "realistic" | "pathological";

const px = (value: number) => ({ value, unit: "px" as const });
const self = (...atoms: NonNullable<StyleCondition["self"]>): StyleCondition => ({ self: atoms });
const ancestor = (kind: "parent" | "component", atom: "hover" | "active" | "focus-within"): StyleCondition => ({ ancestor: { scope: { kind }, atom } });
const container = (atom: "hover" | "active" | "focus-within"): StyleCondition => ({ ancestor: { scope: { kind: "profile", profile: "container" }, atom } });

/** The checkbox's 20 reachable conditions (emission order is decided by the compiler). */
export const OWN_CONDITIONS: readonly StyleCondition[] = [
  self("hover"),
  self("focus"),
  self("focus-visible"),
  self("active"),
  self("checked"),
  self("indeterminate"),
  self("invalid"),
  self("required"),
  self("disabled"),
  self("hover", "checked"),
  self("focus-visible", "checked"),
  ancestor("parent", "hover"),
  ancestor("parent", "active"),
  ancestor("parent", "focus-within"),
  ancestor("component", "hover"),
  ancestor("component", "active"),
  ancestor("component", "focus-within"),
  container("hover"),
  container("active"),
  container("focus-within"),
];

const PARENT_CONDITIONS: readonly StyleCondition[] = [
  self("hover"),
  self("active"),
  self("focus-within"),
  ancestor("parent", "hover"),
  ancestor("parent", "active"),
  ancestor("parent", "focus-within"),
  ancestor("component", "hover"),
  ancestor("component", "active"),
  ancestor("component", "focus-within"),
];

/** One geometry field per entry (realistic mode). */
const REALISTIC_FIELDS: readonly ((index: number) => StyleRuleGroups)[] = [
  (index) => ({ size: { width: px(30 + index) } }),
  (index) => ({ size: { height: px(20 + index) } }),
  (index) => ({ gridChild: { justifySelf: index % 2 === 0 ? "center" : "start" } }),
  (index) => ({ logicalSize: { inlineSize: px(40 + index) } }),
  (index) => ({ sizeConstraints: { maxWidth: px(60 + index) } }),
  (index) => ({ gridChild: { columnStart: 1 + (index % 3) } }),
  () => ({ gridChild: { columnSpan: 2 } }),
  (index) => ({ gridChild: { rowStart: 1 + (index % 2) } }),
  (index) => ({ gridChild: { alignSelf: index % 2 === 0 ? "end" : "center" } }),
  (index) => ({ aspectRatio: { mode: "ratio", width: 1 + (index % 3), height: 1 } }),
  (index) => ({ sizeConstraints: { minHeight: px(10 + index) } }),
  (index) => ({ gridChild: { order: index } }),
];

/** One placement field per entry (pathological mode). */
const PLACEMENT_FIELDS: readonly ((index: number) => StyleRuleGroups)[] = [
  (index) => ({ gridChild: { columnStart: 1 + (index % 3) } }),
  () => ({ gridChild: { columnSpan: 2 } }),
  () => ({ gridChild: { columnEnd: 3 } }),
  (index) => ({ gridChild: { rowStart: 1 + (index % 2) } }),
  () => ({ gridChild: { rowSpan: 2 } }),
  () => ({ gridChild: { rowEnd: 3 } }),
  () => ({ gridChild: { area: "a" } }),
];

/** Field-wise merge of two group records (each field set once; the gridChild records are disjoint). */
function mergeGroups(a: StyleRuleGroups, b: StyleRuleGroups): StyleRuleGroups {
  const out: StyleRuleGroups = { ...a };
  for (const key of Object.keys(b) as (keyof StyleRuleGroups)[]) {
    const left = a[key];
    const right = b[key];
    Object.assign(out, { [key]: typeof left === "object" && typeof right === "object" ? { ...left, ...right } : right });
  }
  return out;
}

function ownGroups(mode: StressMode, index: number, variant: number): StyleRuleGroups {
  if (mode === "pathological") return PLACEMENT_FIELDS[index % PLACEMENT_FIELDS.length](index + variant);
  const first = REALISTIC_FIELDS[index % REALISTIC_FIELDS.length](index + variant);
  const second = REALISTIC_FIELDS[(index + 5) % REALISTIC_FIELDS.length](index + variant);
  return mergeGroups(first, second);
}

export function stressCopy(key: string, mode: StressMode, variant = 0): EditorElementNode {
  const checkbox: EditorElementNode = {
    id: `x${key}`,
    htmlId: `x${key}`,
    tag: "input",
    inputType: "checkbox",
    size: { width: px(24), height: px(24) },
    styleRules: OWN_CONDITIONS.map((condition, index): StyleRule => ({ id: `x${key}-r${index}`, target: "element", condition, groups: ownGroups(mode, index, variant) })),
  };
  const grid: EditorElementNode = {
    id: `g${key}`,
    tag: "div",
    size: { width: px(240), height: px(120) },
    flowLayout: { display: "grid", grid: { columns: 3, rows: 2, columnGap: 0, rowGap: 0, areas: [["a", "a", "."], [".", ".", "."]] } },
    styleRules: PARENT_CONDITIONS.map((condition, index): StyleRule => ({
      id: `g${key}-r${index}`,
      target: "element",
      condition,
      groups: { flowLayout: { grid: index % 3 === 0 ? { justifyItems: "center" } : index % 3 === 1 ? { alignItems: "end" } : { justifyItems: "start", alignItems: "center" } } },
    })),
    children: [checkbox],
  };
  return { id: `c${key}`, tag: "div", component: "card", size: { width: px(260), height: { keyword: "auto" } }, children: [grid] };
}

export function stressDocument(copies: number, mode: StressMode, variant = 0): EditorElementNode {
  return {
    id: "page-root",
    tag: "page",
    children: [
      {
        id: "holder",
        tag: "div",
        size: { width: px(1600), height: { keyword: "auto" } },
        flowLayout: { display: "flex", flex: { direction: "row", wrap: "wrap", justifyContent: "start", alignItems: "start", rowGap: 0, columnGap: 0 } },
        children: Array.from({ length: copies }, (_, index) => stressCopy(String(index), mode, index === copies - 1 ? variant : 0)),
      },
    ],
  };
}
