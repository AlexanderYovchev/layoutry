// Deep imports of one pure module (the compiler's rank table and emission
// order, Report 1 §6.4), as stateValueSources does: the Inspector explains
// and compares effective values with exactly the order the sheet prints.
import {
  conditionBucket,
  isInteractionAtom,
  orderedRules,
} from "@/features/canvas/styling/stateSelectors";
import {
  conditionGroups,
  describeCondition,
} from "@/features/editor/commands/stateStylingCommands";
import { activeRuleGroups, computeInactiveStyling, resolveAncestorScope } from "@/features/editor/rules/inactiveStyling";
import {
  authorsGridPlacement,
  cascadeGridChild,
  completeRuleFlexChild,
  completeRuleFlowLayout,
  completeRuleGridChild,
} from "@/features/editor/commands/ruleLayoutRecords";
import { layeredOverflow, type DisplaySettings } from "@/features/editor/types/display";
import type { EditorElementNode } from "@/features/editor/types/document";
import type { GridChildSettings } from "@/features/editor/types/flowLayout";
import { isProgressIndeterminate } from "@/features/editor/types/progress";
import {
  canonicalConditionKey,
  isDefaultCondition,
  PROJECTED_STYLE_GROUP_KEYS,
  projectedGroupsOf,
  type StateAtom,
  type StyleCondition,
  type StyleRule,
  type StyleRuleGroupKey,
  type StyleRuleGroups,
  type StyleTargetId,
} from "@/features/editor/types/styleRules";

/**
 * BC-17.5.1 (QA-03) — the effective authored styling of one element while
 * a state is edited in Design, from the model (BC-17.1.3 Report 1 §6.4,
 * §7.3f; O11). The element's Default and every Element rule that applies
 * under the active simulation are cascaded in the compiler's own emission
 * order, one CSS property at a time:
 * - an interaction atom (hover, focus…) applies only when it is forced by
 *   the edited state (Design ignores the real pointer);
 * - a document atom applies when forced or when the model says it is
 *   really present (disabled, aria-current, checked, a progress without a
 *   value);
 * - an atom that depends on run-time content (invalid, placeholder-shown,
 *   required, read-only) can't be decided from the model: the properties
 *   such a rule sets are UNKNOWN (never guessed either way);
 * - an ancestor rule applies when its atom is forced on (or really present
 *   on) the ancestor it resolves to.
 * A CSS property is one unit: a group printed as one property (transform,
 * shape, box shadow, the filter list, the background image) is taken whole
 * from the winning source, exactly as the cascade does.
 */

type Match = "yes" | "no" | "unknown";

/** Groups printed as one CSS property: the winning source supplies all of it. */
const WHOLE_GROUPS: ReadonlySet<StyleRuleGroupKey> = new Set([
  "transform",
  "shape",
  "boxShadow",
  "transition",
  "counters",
  // BC-17.7.E: aspect-ratio is one property.
  "aspectRatio",
]);

/** Groups whose record fields (per side / per corner) are separate properties. */
const PER_SIDE_GROUPS: ReadonlySet<StyleRuleGroupKey> = new Set([
  "spacing",
  "border",
  "borderRadius",
  "position",
  "logicalSize",
  // BC-17.7.E: the container layout's flex / grid records (their fields are separate properties).
  "flowLayout",
]);

/** BC-17.7.E: a grid's template / subgrid hold one CSS property per axis. */
const AXIS_RECORD_FIELDS: ReadonlySet<string> = new Set(["template", "subgrid"]);
/**
 * BC-17.7.E.1.1 (E1-QA-03, supersedes the E.1 whole-axis units): a grid item's
 * placement composes per EDGE — a start line, the end edge (a span or an end
 * line: two forms of one edge) and the named area are separate units, each
 * axis on its own; their coordination (an area places all four edges, lines
 * over an area start from neutral) is resolved after the units by the shared
 * cascade (cascadeGridChild), exactly as the compiler and the store resolve it.
 */
const GRID_PLACEMENT_UNITS: Readonly<Record<string, string>> = {
  columnStart: "gridChild.columnStart",
  columnSpan: "gridChild.columnEnd",
  columnEnd: "gridChild.columnEnd",
  rowStart: "gridChild.rowStart",
  rowSpan: "gridChild.rowEnd",
  rowEnd: "gridChild.rowEnd",
  area: "gridChild.area",
};

function unitOf(group: StyleRuleGroupKey, field: string): string {
  if (WHOLE_GROUPS.has(group)) return group;
  if (group === "filters") return field === "opacity" ? "opacity" : "filter";
  if (
    group === "background" &&
    ["sourceType", "image", "gradient"].includes(field)
  )
    return "background-image";
  if (group === "background" && ["size", "customSize"].includes(field))
    return "background-size";
  if (group === "gridChild" && GRID_PLACEMENT_UNITS[field] !== undefined)
    return GRID_PLACEMENT_UNITS[field];
  return `${group}.${field}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    !("unit" in value)
  );
}

/** One leaf of a source's groups: where it lives, which CSS unit it belongs to, its value. */
interface Leaf {
  group: StyleRuleGroupKey;
  path: readonly string[];
  unit: string;
  value: unknown;
}

function leavesOf(groups: StyleRuleGroups): Leaf[] {
  const leaves: Leaf[] = [];
  for (const group of PROJECTED_STYLE_GROUP_KEYS) {
    const value: unknown = groups[group];
    if (value === undefined) continue;
    if (WHOLE_GROUPS.has(group) || !isRecord(value)) {
      leaves.push({ group, path: [], unit: group, value });
      continue;
    }
    for (const [field, fieldValue] of Object.entries(value)) {
      if (fieldValue === undefined) continue;
      if (PER_SIDE_GROUPS.has(group) && isRecord(fieldValue)) {
        for (const [side, sideValue] of Object.entries(fieldValue)) {
          if (sideValue === undefined) continue;
          // BC-17.7.E: flowLayout.grid.template.columns — one property per axis.
          if (group === "flowLayout" && AXIS_RECORD_FIELDS.has(side) && isRecord(sideValue)) {
            for (const [axis, axisValue] of Object.entries(sideValue))
              if (axisValue !== undefined)
                leaves.push({
                  group,
                  path: [field, side, axis],
                  unit: `${group}.${field}.${side}.${axis}`,
                  value: axisValue,
                });
            continue;
          }
          leaves.push({
            group,
            path: [field, side],
            unit: `${group}.${field}.${side}`,
            value: sideValue,
          });
        }
        continue;
      }
      leaves.push({
        group,
        path: [field],
        unit: unitOf(group, field),
        value: fieldValue,
      });
    }
  }
  return leaves;
}

/** Whether `atom` holds on `node` in Design, with `forced` simulated on it. */
function atomMatch(
  node: EditorElementNode,
  atom: StateAtom,
  forced: ReadonlySet<StateAtom>,
): Match {
  if (forced.has(atom)) return "yes";
  if (isInteractionAtom(atom)) return "no";
  switch (atom) {
    case "disabled":
      return node.disabled === true ? "yes" : "no";
    case "current":
      return node.ariaCurrent !== undefined ? "yes" : "no";
    case "checked":
      return node.checked === true ? "yes" : "no";
    case "indeterminate":
      return node.tag === "progress"
        ? isProgressIndeterminate(node)
          ? "yes"
          : "no"
        : "unknown";
    default:
      return "unknown";
  }
}

function combine(matches: readonly Match[]): Match {
  if (matches.includes("no")) return "no";
  return matches.includes("unknown") ? "unknown" : "yes";
}

export interface EffectiveSource {
  /** "Default", "Hover", "Parent hover"… */
  label: string;
  /** The canonical condition key ("" = Default). */
  key: string;
  rank: number;
  /** Position in the element's emission order (later wins). */
  order: number;
  match: Match;
}

export interface EffectiveUnit {
  /** The source whose declaration renders (undefined: nothing authored applies). */
  winner?: EffectiveSource;
  winnerValue?: unknown;
  /** A higher-ranked source that sets this unit but whose state can't be decided from the model. */
  undecided?: EffectiveSource;
  /** Higher-ranked sources that set this unit and would win when their state applies, but don't now. */
  conditional: EffectiveSource[];
  /** Every applicable or undecided source's leaves for this unit (for display). */
  leaves: Map<string, Leaf[]>;
}

export interface EffectiveStateStyling {
  /** CSS unit → how it resolves. */
  units: Map<string, EffectiveUnit>;
  /** The effective groups (winning leaves only). */
  groups: StyleRuleGroups;
  /** Groups with at least one unit an undecided source could change. */
  unknownGroups: Set<StyleRuleGroupKey>;
}

function recordAt(value: unknown): Record<string, unknown> {
  return isRecord(value) ? { ...value } : {};
}

function assign(target: Record<string, unknown>, leaf: Leaf) {
  if (leaf.path.length === 0) {
    target[leaf.group] = structuredClone(leaf.value);
    return;
  }
  target[leaf.group] = assignedAt(target[leaf.group], leaf.path, leaf.value);
}

/** `value` with `leaf` set at `path` (records copied, never mutated). */
function assignedAt(container: unknown, path: readonly string[], leaf: unknown): Record<string, unknown> {
  const record = recordAt(container);
  const [head, ...rest] = path;
  record[head] = rest.length === 0 ? structuredClone(leaf) : assignedAt(record[head], rest, leaf);
  return record;
}

/**
 * The element's effective styling with `condition` simulated (its atoms
 * forced on the element, or its ancestor atom on the resolved ancestor).
 * `ancestors` is the chain as resolveAncestorScope takes it.
 */
export function effectiveStateStyling(
  node: EditorElementNode,
  ancestors: readonly EditorElementNode[],
  condition: StyleCondition | null,
  /** BC-17.6: a pseudo-element target cascades its own rules; its Default is its Default rule. */
  targetId: StyleTargetId = "element",
  /**
   * BC-17.7.B.1.1 (B1-QA-02): the Design simulation's own targets
   * (forcedStateTargets: element id → forced atoms). When given, they decide
   * what is forced on the element and on each ancestor — including overlaps
   * the edited condition alone doesn't show (a selected ancestor forced by
   * its own selection). Without it, `condition` is forced as before.
   */
  forced?: ReadonlyMap<string, readonly StateAtom[]>,
): EffectiveStateStyling {
  const selfForced = new Set<StateAtom>(
    forced ? (forced.get(node.id) ?? []) : (condition?.self ?? []),
  );
  const forcedAncestor =
    condition?.ancestor &&
    resolveAncestorScope(condition.ancestor.scope, ancestors);
  const defaultGroups = conditionGroups(node, {}, targetId);
  const sources: { source: EffectiveSource; leaves: Leaf[]; gridChild?: Partial<GridChildSettings>; display?: DisplaySettings }[] = [
    {
      source: { label: "Default", key: "", rank: 1, order: 0, match: "yes" },
      leaves: leavesOf(defaultGroups),
      ...(defaultGroups.display ? { display: defaultGroups.display } : {}),
    },
  ];
  // BC-17.7.E.1.1 (E1-QA-05): an inactive rule or field (kept, explained) never compiles, so it is never effective.
  const inactive = node.styleRules?.length ? computeInactiveStyling(node, ancestors) : undefined;
  const inactiveRules = new Set(inactive?.rules.map((entry) => entry.ruleId));
  for (const authored of orderedRules(node.styleRules ?? [])) {
    if (authored.target !== targetId || isDefaultCondition(authored.condition))
      continue;
    if (inactiveRules.has(authored.id)) continue;
    const rule: StyleRule = { ...authored, groups: activeRuleGroups(authored, inactive) };
    const matches = (rule.condition.self ?? []).map((atom) =>
      atomMatch(node, atom, selfForced),
    );
    if (rule.condition.ancestor) {
      const resolved = resolveAncestorScope(
        rule.condition.ancestor.scope,
        ancestors,
      );
      if (!resolved) continue; // inactive: never compiled
      const forcedOnIt = new Set<StateAtom>(
        forced
          ? (forced.get(resolved.id) ?? [])
          : forcedAncestor &&
              forcedAncestor.id === resolved.id &&
              condition?.ancestor
            ? [condition.ancestor.atom]
            : [],
      );
      matches.push(
        atomMatch(resolved, rule.condition.ancestor.atom, forcedOnIt),
      );
    }
    sources.push({
      source: {
        label: describeCondition(rule.condition),
        key: canonicalConditionKey(rule.condition),
        rank: conditionBucket(rule.condition),
        order: sources.length,
        match: combine(matches),
      },
      leaves: leavesOf(rule.groups),
      ...(rule.groups.gridChild ? { gridChild: rule.groups.gridChild } : {}),
      ...(rule.groups.display ? { display: rule.groups.display } : {}),
    });
  }
  const units = new Map<string, EffectiveUnit>();
  const unitFor = (unit: string) => {
    let entry = units.get(unit);
    if (!entry) {
      entry = { conditional: [], leaves: new Map() };
      units.set(unit, entry);
    }
    return entry;
  };
  // Emission order: a later applicable source wins the whole unit.
  for (const { source, leaves } of sources) {
    const byUnit = new Map<string, Leaf[]>();
    for (const leaf of leaves)
      byUnit.set(leaf.unit, [...(byUnit.get(leaf.unit) ?? []), leaf]);
    for (const [unit, unitLeaves] of byUnit) {
      const entry = unitFor(unit);
      if (source.match === "no") {
        entry.conditional.push(source);
        continue;
      }
      entry.leaves.set(source.key, unitLeaves);
      if (source.match === "unknown") entry.undecided = source;
      else {
        entry.winner = source;
        entry.winnerValue = unitLeaves.map((leaf) => leaf.value);
        // A decided source after an undecided one wins regardless of it.
        entry.undecided = undefined;
      }
    }
  }
  const groups: Record<string, unknown> = {};
  const unknownGroups = new Set<StyleRuleGroupKey>();
  for (const entry of units.values()) {
    // Conditional overrides only matter when they rank above the winner.
    entry.conditional = entry.conditional.filter(
      (source) => !entry.winner || source.order > entry.winner.order,
    );
    if (entry.undecided) {
      const leaves = entry.leaves.get(entry.undecided.key) ?? [];
      for (const leaf of leaves) unknownGroups.add(leaf.group);
    }
    if (entry.winner)
      for (const leaf of entry.leaves.get(entry.winner.key) ?? [])
        assign(groups, leaf);
  }
  const effective: StyleRuleGroups = {};
  for (const key of PROJECTED_STYLE_GROUP_KEYS)
    if (groups[key] !== undefined)
      Object.assign(effective, { [key]: groups[key] });
  // E-QA-05: the placement as the applicable rules compose it (same cascade as the compiler).
  if (targetId === "element" && sources.some(({ source, gridChild }) => gridChild && source.match === "yes" && authorsGridPlacement(gridChild))) {
    let placed = node.gridChild;
    for (const { source, gridChild } of sources)
      if (gridChild && source.match === "yes") placed = cascadeGridChild(placed, gridChild);
    if (placed) {
      const gridChild: Partial<GridChildSettings> = { ...effective.gridChild };
      for (const field of Object.keys(GRID_PLACEMENT_UNITS)) Reflect.deleteProperty(gridChild, field);
      for (const field of Object.keys(GRID_PLACEMENT_UNITS)) {
        const value = Reflect.get(placed, field);
        if (value !== undefined) Object.assign(gridChild, { [field]: value });
      }
      effective.gridChild = gridChild;
    }
  }
  // BC-17.7.E.1.2 (E11-QA-02): overflow composes per axis across the applicable sources (same cascade as the
  // compiler, layeredOverflow): a higher axis over a lower shorthand replaces that axis only.
  const overflowSources = sources.filter(({ source, display }) => source.match === "yes" && display !== undefined && hasOverflowField(display));
  if (overflowSources.length > 1) {
    let composed: DisplaySettings | undefined;
    for (const { display } of overflowSources) if (display) composed = layeredOverflow(composed, display);
    const display: DisplaySettings = { ...effective.display };
    for (const key of OVERFLOW_FIELDS) {
      Reflect.deleteProperty(display, key);
      const value = composed?.[key];
      if (value !== undefined) display[key] = value;
    }
    effective.display = display;
  }
  return { units, groups: effective, unknownGroups };
}

const OVERFLOW_FIELDS = ["overflow", "overflowX", "overflowY"] as const;

function hasOverflowField(display: DisplaySettings): boolean {
  return OVERFLOW_FIELDS.some((key) => display[key] !== undefined);
}

/**
 * The element with its effective groups in place of its authored ones (for
 * value comparison only). BC-17.7.E: the effective layout records are
 * completed like a projected state (ruleLayoutRecords): the display mode
 * stays the element's own (Default-only).
 */
export function effectiveStateNode(
  node: EditorElementNode,
  effective: EffectiveStateStyling,
): EditorElementNode {
  const result: EditorElementNode = { ...node };
  for (const key of PROJECTED_STYLE_GROUP_KEYS) delete result[key];
  delete result.flowOffset;
  Object.assign(result, projectedGroupsOf(effective.groups));
  // Default already sits under every leaf of the effective groups, so they complete against an element without records.
  const bare: EditorElementNode = { ...node };
  delete bare.flexChild;
  delete bare.gridChild;
  const flowLayout = completeRuleFlowLayout(node, effective.groups.flowLayout);
  if (flowLayout) result.flowLayout = flowLayout;
  const flexChild = completeRuleFlexChild(bare, effective.groups.flexChild);
  if (flexChild) result.flexChild = flexChild;
  const gridChild = completeRuleGridChild(bare, effective.groups.gridChild);
  if (gridChild) result.gridChild = gridChild;
  return result;
}
