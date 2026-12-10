import { resolveAncestorScope } from "@/features/editor/rules/inactiveStyling";
import { canHaveAccessibilityField } from "@/features/editor/rules/accessibilityAttributes";
import {
  DEFAULT_STATE_ONLY_TYPOGRAPHY_FIELDS,
  evaluateContextCapability,
  parentLayoutOf,
} from "@/features/editor/rules/stylingContextPredicates";
import {
  ANCESTOR_ATOMS,
  getStylingCapabilities,
  isCuratedCompound,
  profileAtoms,
  resolveStylingProfile,
} from "@/features/editor/rules/stylingRegistry";
import type { EditorElementNode } from "@/features/editor/types/document";
import { getLayoutMode } from "@/features/editor/types/layout";
import {
  canonicalConditionKey,
  generateStyleRuleId,
  isDefaultCondition,
  isLayoutRuleGroup,
  MAX_STYLE_RULES_PER_NODE,
  PROJECTED_STYLE_GROUP_KEYS,
  projectedGroupsOf,
  unprojectedGroupsOf,
  stateAtomRank,
  type StateAtom,
  type StyleCondition,
  type StyleRule,
  type StyleRuleGroupKey,
  type StyleRuleGroups,
  type StyleTargetId,
  type PseudoContent,
  CONTENT_TARGETS,
} from "@/features/editor/types/styleRules";
import {
  findAncestorChain,
  findNodeById,
} from "@/features/editor/utils/findNodeById";
import { isStructurallyEqual } from "@/features/editor/utils/isStructurallyEqual";
import { styleRuleGroupsSchema } from "@/features/editor/schemas/editorDocumentSchema";
import {
  completeRuleFlexChild,
  completeRuleFlowLayout,
  completeRuleGridChild,
  ruleFlexChildFrom,
  ruleFlowLayoutFrom,
  ruleGridChildFrom,
  type LayoutTouched,
} from "@/features/editor/commands/ruleLayoutRecords";
import type {
  StyleGroupKey,
  StyleSnapshot,
} from "@/features/editor/types/styleClipboard";

/**
 * BC-17.5 — state styling authoring (O1, O6, N6; BC-17.1.3 Report 1 §4.2,
 * §4.3, §4.7, §5, §6).
 *
 * Default styling stays in the node's top-level typed groups (the implicit
 * Element/Default rule). Every other condition lives in node.styleRules as
 * one StyleRule per (target, canonical condition), holding only the groups
 * and fields authored in that state.
 *
 * The Inspector's existing sections and store commands are reused
 * unchanged: a write made while a non-default condition is active is
 * replayed against a PROJECTION of the node whose top-level groups are
 * that rule's groups (applyInCondition). The groups it produces become the
 * rule; the node's Default groups and every other rule are untouched. A
 * write that touches no styling group (Canvas geometry, text) is not
 * redirected. So one set of commands, validators and normalizers serves
 * every state, and no parallel CSS store or raw selector exists.
 *
 * Every write is validated here, at the command boundary: the condition
 * must be authorable for the element (registry atoms, curated compounds,
 * resolvable ancestor with a supported atom, no deferred atoms), each
 * changed group must be allowed in it, and Free-layout geometry stays
 * owned by Free layout (containment).
 */

/** Runtime atoms whose authoring belongs to BC-17.14 (their model and compiler support stay). */
export const DEFERRED_STATE_ATOMS: ReadonlySet<StateAtom> = new Set([
  "open",
  "expanded",
  "selected",
]);

/**
 * Document-attribute states the element can actually be in, given what
 * Layoutry authors (no fake form semantics): an element is "required" or
 * "read-only" only with attributes Layoutry doesn't author yet; only links
 * and buttons carry the disabled field; a checkbox is indeterminate only
 * through script. Such states are never offered (the registry still lists
 * them, so a later checkpoint that authors the attribute just enables them).
 */
export function atomReality(
  node: EditorElementNode,
  atom: StateAtom,
): Applicability {
  if (atom === "required" || atom === "read-only")
    return no(
      `Layoutry doesn't set fields as ${atom === "required" ? "required" : "read-only"} yet, so this element is never in that state.`,
    );
  if (atom === "disabled" && !canHaveAccessibilityField(node.tag, "disabled"))
    return no(
      "Only links and buttons can be disabled in Layoutry, so this element is never disabled.",
    );
  if (atom === "indeterminate" && node.tag === "input")
    return no(
      "A checkbox is indeterminate only through script, which Layoutry doesn't author.",
    );
  return OK;
}

/** BC-17.6 — the user-facing name of a styling target ("Before (::before)"). */
export const TARGET_LABELS: Readonly<Partial<Record<StyleTargetId, string>>> = {
  element: "Element",
  before: "Before (::before)",
  after: "After (::after)",
  placeholder: "Placeholder (::placeholder)",
  marker: "Marker (::marker)",
  selection: "Selection (::selection)",
  backdrop: "Backdrop (::backdrop)",
  "first-line": "First Line (::first-line)",
  "first-letter": "First Letter (::first-letter)",
};

/** BC-17.6 — the pseudo-element targets authorable in this checkpoint (Report 1 §10). */
export const AUTHORABLE_PSEUDO_TARGETS: ReadonlySet<StyleTargetId> = new Set([
  "before",
  "after",
  "placeholder",
  "marker",
  "selection",
  "backdrop",
  "first-line",
  "first-letter",
]);

/**
 * BC-17.6 — whether `targetId` can be authored on this element now: the
 * registry offers it for the element's profile, it is authorable in this
 * checkpoint, and its context applies (first-line / first-letter need a
 * block container: inline, flex and grid containers don't get them).
 * The SAME predicate as inactive-rule detection (rules/inactiveStyling).
 */
export function targetAuthorability(
  node: EditorElementNode,
  parent: EditorElementNode | undefined,
  targetId: StyleTargetId,
): Applicability {
  if (targetId === "element") return OK;
  if (!AUTHORABLE_PSEUDO_TARGETS.has(targetId))
    return no(`"${targetId}" styling arrives in a later checkpoint.`);
  if (!getStylingCapabilities(node)?.targets.has(targetId))
    return no(
      `This element has no ${TARGET_LABELS[targetId] ?? targetId} target.`,
    );
  if (
    targetId === "first-line" ||
    targetId === "first-letter" ||
    targetId === "marker"
  ) {
    const context = evaluateContextCapability(
      targetId === "first-line"
        ? "firstLine"
        : targetId === "first-letter"
          ? "firstLetter"
          : "marker",
      node,
      parent,
    );
    if (context.status !== "applicable") return no(context.reason);
  }
  return OK;
}

/** BC-17.6 — the fields of `group` this target allows (undefined: every field). */
export function targetFieldAllowList(
  node: EditorElementNode,
  targetId: StyleTargetId,
  group: StyleRuleGroupKey,
): readonly string[] | undefined {
  if (targetId === "element") return undefined;
  return getStylingCapabilities(node)?.targets.get(targetId)?.fields?.[group];
}

/** Groups authored only in Default: transition authoring per state belongs to BC-17.11; counters are Default-only (P-4 LIMIT). */
const DEFAULT_ONLY_GROUPS: ReadonlySet<StyleRuleGroupKey> = new Set([
  "transition",
  "counters",
]);

/** The canonical form: self atoms in canonical order without duplicates; empty parts dropped. */
export function canonicalCondition(condition: StyleCondition): StyleCondition {
  const self = [...new Set(condition.self ?? [])].sort(
    (a, b) => stateAtomRank(a) - stateAtomRank(b),
  );
  return {
    ...(self.length > 0 ? { self } : {}),
    ...(condition.ancestor ? { ancestor: condition.ancestor } : {}),
  };
}

export type Applicability = { ok: true } | { ok: false; reason: string };
const OK: Applicability = { ok: true };
const no = (reason: string): Applicability => ({ ok: false, reason });

/** Readable state names for the Inspector and notices. */
export const STATE_LABELS: Readonly<Record<StateAtom, string>> = {
  hover: "Hover",
  focus: "Focus",
  "focus-visible": "Focus visible",
  "focus-within": "Focus within",
  active: "Active",
  checked: "Checked",
  indeterminate: "Indeterminate",
  invalid: "Invalid",
  required: "Required",
  "read-only": "Read-only",
  "placeholder-shown": "Placeholder shown",
  disabled: "Disabled",
  current: "Current",
  expanded: "Expanded",
  open: "Open",
  selected: "Selected",
};

export function describeCondition(condition: StyleCondition): string {
  if (isDefaultCondition(condition)) return "Default";
  const self = (condition.self ?? [])
    .map((atom) => STATE_LABELS[atom])
    .join(" + ");
  if (!condition.ancestor) return self;
  const scope = condition.ancestor.scope;
  const who =
    scope.kind === "parent"
      ? "Parent"
      : scope.kind === "component"
        ? "Component"
        : `Ancestor ${scope.profile}`;
  const ancestor = `${who} ${STATE_LABELS[condition.ancestor.atom].toLowerCase()}`;
  return self ? `${self} + ${ancestor}` : ancestor;
}

/**
 * Whether the condition can be AUTHORED for this element now (Element
 * target): its atoms are the profile's, not deferred; two or more atoms
 * form a curated compound; an ancestor condition resolves against the
 * current tree to an element that can be in that state. Ancestor + self
 * compounds are not offered in BC-17.
 */
export function conditionAuthorability(
  node: EditorElementNode,
  ancestorsRootFirst: readonly EditorElementNode[],
  condition: StyleCondition,
  targetId: StyleTargetId = "element",
): Applicability {
  const canonical = canonicalCondition(condition);
  // BC-17.6: a pseudo target must exist on the element and fit its context.
  if (targetId !== "element") {
    const available = targetAuthorability(
      node,
      ancestorsRootFirst.at(-1),
      targetId,
    );
    if (!available.ok) return available;
  }
  if (isDefaultCondition(canonical)) return OK;
  const target = getStylingCapabilities(node)?.targets.get(targetId);
  if (!target) return no(`"${node.tag}" elements have no styling states.`);
  const self = canonical.self ?? [];
  for (const atom of self) {
    if (DEFERRED_STATE_ATOMS.has(atom))
      return no(
        `${STATE_LABELS[atom]} styling arrives with interactive components (BC-17.14).`,
      );
    if (!target.atoms.includes(atom))
      return no(`This element can't be ${STATE_LABELS[atom].toLowerCase()}.`);
    const real = atomReality(node, atom);
    if (!real.ok) return real;
  }
  if (self.length >= 2 && !isCuratedCompound(target, self))
    return no("This combination of states isn't offered for this element.");
  const ancestor = canonical.ancestor;
  if (ancestor) {
    if (self.length > 0)
      return no("A state combined with an ancestor state isn't offered.");
    if (DEFERRED_STATE_ATOMS.has(ancestor.atom))
      return no(
        `${STATE_LABELS[ancestor.atom]} styling arrives with interactive components (BC-17.14).`,
      );
    if (!ANCESTOR_ATOMS.includes(ancestor.atom))
      return no(
        `"${STATE_LABELS[ancestor.atom]}" can't be used as an ancestor state.`,
      );
    const resolved = resolveAncestorScope(ancestor.scope, ancestorsRootFirst);
    if (!resolved)
      return no("No matching ancestor exists around this element.");
    const profile = resolveStylingProfile(resolved);
    if (!profile || !profileAtoms(profile).includes(ancestor.atom))
      return no(
        `That ancestor can't be ${STATE_LABELS[ancestor.atom].toLowerCase()}.`,
      );
    const real = atomReality(resolved, ancestor.atom);
    if (!real.ok) return real;
  }
  return OK;
}

/** Whether a styling group may be authored in this (non-default) condition on this element. */
export function groupAuthorability(
  node: EditorElementNode,
  condition: StyleCondition,
  group: StyleRuleGroupKey,
  targetId: StyleTargetId = "element",
): Applicability {
  if (isDefaultCondition(condition) && targetId === "element") return OK;
  if (!isDefaultCondition(condition) && DEFAULT_ONLY_GROUPS.has(group))
    return no(
      group === "counters"
        ? "Counters can only be changed in the Default state: changing them on hover or focus would renumber unrelated elements."
        : "Transitions per state arrive with motion authoring (BC-17.11); set the transition in Default.",
    );
  const target = getStylingCapabilities(node)?.targets.get(targetId);
  if (!target?.groups.has(group))
    return no(
      targetId === "element"
        ? `This element can't take ${group} styling.`
        : `${TARGET_LABELS[targetId] ?? targetId} can't take ${group} styling.`,
    );
  return OK;
}

/** The authored groups of the node's Element rule for this condition (Default = the top-level groups). */
export function conditionGroups(
  node: EditorElementNode,
  condition: StyleCondition,
  targetId: StyleTargetId = "element",
): StyleRuleGroups {
  if (isDefaultCondition(condition) && targetId === "element") {
    // BC-17.7.A: the projected groups only. BC-17.7.E: the container layout in a rule's shape (no display mode).
    const groups: StyleRuleGroups = {};
    for (const key of PROJECTED_STYLE_GROUP_KEYS) {
      if (key === "flowLayout") continue;
      if (node[key] !== undefined) Object.assign(groups, { [key]: node[key] });
    }
    if (node.flowLayout) {
      const { flex, grid } = node.flowLayout;
      if (flex || grid)
        groups.flowLayout = { ...(flex ? { flex } : {}), ...(grid ? { grid } : {}) };
    }
    return groups;
  }
  return findConditionRule(node, condition, targetId)?.groups ?? {};
}

export function findConditionRule(
  node: EditorElementNode,
  condition: StyleCondition,
  targetId: StyleTargetId = "element",
): StyleRule | undefined {
  const key = canonicalConditionKey(condition);
  return node.styleRules?.find(
    (rule) =>
      rule.target === targetId && canonicalConditionKey(rule.condition) === key,
  );
}

/**
 * The node as the condition's sections see it: its top-level groups are the
 * rule's groups; everything else is the node. BC-17.7.E: the partial layout
 * records (Flex / Grid container, Flex / Grid item) are completed with the
 * element's Default values (ruleLayoutRecords), so the existing editors show
 * what the state renders; the Default-only resize shift (flowOffset) is not
 * part of a state's view (E-R1: a state write can't reach it).
 */
export function projectNodeForCondition(
  node: EditorElementNode,
  condition: StyleCondition,
  targetId: StyleTargetId = "element",
): EditorElementNode {
  if (isDefaultCondition(condition) && targetId === "element") return node;
  const projected: EditorElementNode = { ...node };
  for (const key of PROJECTED_STYLE_GROUP_KEYS) delete projected[key];
  delete projected.flowOffset;
  const groups = findConditionRule(node, condition, targetId)?.groups ?? {};
  Object.assign(projected, projectedGroupsOf(groups));
  // A pseudo-element has no container or item layout of its own.
  if (targetId === "element") {
    const flowLayout = completeRuleFlowLayout(node, groups.flowLayout);
    if (flowLayout) projected.flowLayout = flowLayout;
    const flexChild = completeRuleFlexChild(node, groups.flexChild);
    if (flexChild) projected.flexChild = flexChild;
    const gridChild = completeRuleGridChild(node, groups.gridChild);
    if (gridChild) projected.gridChild = gridChild;
  }
  return projected;
}

/**
 * BC-17.7.E (E-R1) — element properties a state can never hold. A write that
 * changes one of them while a state or pseudo-element is edited is refused
 * at the boundary (before BC-17.7.E it was applied to Default). Free-layout
 * movement (freeLayout) and content stay element writes, as before.
 */
const STATE_REFUSED_ELEMENT_FIELDS = [
  "flowOffset",
  "aspectRatioLocked",
  "layoutMode",
  "childResizePolicy",
  "columns",
  "scroll",
  "borderImage",
] as const satisfies readonly (keyof EditorElementNode)[];

/**
 * BC-17.7.E — OD-1 Option C: canvas resize is Default-only. While a state
 * (or a pseudo-element) is edited the handles are hidden and every resize
 * entry point refuses with this hint; the state's size is set in the
 * Inspector.
 */
export function stateResizeHint(
  condition: StyleCondition | null,
  targetId: StyleTargetId = "element",
): string {
  const what =
    targetId !== "element"
      ? (TARGET_LABELS[targetId] ?? targetId)
      : describeCondition(condition ?? {});
  return `Resize in Default, or set ${what} size in the Inspector.`;
}

export const STATE_ELEMENT_PROPERTY_REFUSAL =
  "That setting can't be set per state; switch to Default to change it.";

/** Whether a write changed a state-refused element property of any of `ids`. */
function changesElementProperty(
  before: EditorElementNode,
  after: EditorElementNode,
  ids: readonly string[],
): boolean {
  return ids.some((id) => {
    const a = findNodeById(before, id);
    const b = findNodeById(after, id);
    return (
      a !== undefined &&
      b !== undefined &&
      STATE_REFUSED_ELEMENT_FIELDS.some(
        (field) => !isStructurallyEqual(a[field], b[field]),
      )
    );
  });
}

/** The node's projected groups with the node field's own shape (the partial layout records are written back separately). */
function definedGroups(node: EditorElementNode): StyleRuleGroups {
  const groups: StyleRuleGroups = {};
  for (const key of PROJECTED_STYLE_GROUP_KEYS) {
    if (isLayoutRuleGroup(key)) continue;
    const value = node[key];
    if (value === undefined) continue;
    // An emptied settings object is "nothing authored" (the rule must not keep {}).
    if (
      typeof value === "object" &&
      value !== null &&
      !Array.isArray(value) &&
      Object.values(value).every((entry) => entry === undefined)
    )
      continue;
    if (Array.isArray(value) && value.length === 0) continue;
    Object.assign(groups, { [key]: value });
  }
  return groups;
}

/**
 * The node with its Element rule for `condition` set to `groups`: created
 * (fresh id) when absent, updated in place (same id) when present, removed
 * when `groups` is empty (an emptied rule is deleted, Report 1 §4.7).
 */
export function withConditionGroups(
  node: EditorElementNode,
  condition: StyleCondition,
  groups: StyleRuleGroups,
  takenIds: ReadonlySet<string> = new Set(),
  targetId: StyleTargetId = "element",
): EditorElementNode {
  const canonical = canonicalCondition(condition);
  const key = canonicalConditionKey(canonical);
  const rules = node.styleRules ?? [];
  const index = rules.findIndex(
    (rule) =>
      rule.target === targetId && canonicalConditionKey(rule.condition) === key,
  );
  // BC-17.7.A: the rule's non-projected (format 4.3) groups are carried through a
  // state edit untouched — `groups` holds the projected groups only.
  const kept = index >= 0 ? unprojectedGroupsOf(rules[index].groups) : {};
  const merged: StyleRuleGroups = { ...kept, ...groups };
  const empty = Object.keys(merged).length === 0;
  let nextRules: StyleRule[];
  if (index >= 0) {
    // BC-17.6: a rule that still carries generated content is kept (an emptied rule with neither is deleted).
    if (empty && rules[index].content === undefined)
      nextRules = rules.filter((_rule, at) => at !== index);
    else {
      const current = rules[index];
      nextRules = rules.map((rule, at) =>
        at === index ? { ...current, groups: merged } : rule,
      );
    }
  } else {
    if (empty) return node;
    let id = generateStyleRuleId();
    while (takenIds.has(id) || rules.some((rule) => rule.id === id))
      id = generateStyleRuleId();
    nextRules = [
      ...rules,
      { id, target: targetId, condition: canonical, groups },
    ];
  }
  const next = { ...node };
  if (nextRules.length > 0) next.styleRules = nextRules;
  else delete next.styleRules;
  return next;
}

function replaceNode(
  root: EditorElementNode,
  replacement: EditorElementNode,
): EditorElementNode {
  if (root.id === replacement.id) return replacement;
  if (!root.children) return root;
  let changed = false;
  const children = root.children.map((child) => {
    const next = replaceNode(child, replacement);
    if (next !== child) changed = true;
    return next;
  });
  return changed ? { ...root, children } : root;
}

function groupsChanged(
  before: EditorElementNode | undefined,
  after: EditorElementNode | undefined,
): StyleRuleGroupKey[] {
  if (!before || !after) return [];
  return PROJECTED_STYLE_GROUP_KEYS.filter(
    (key) => !isStructurallyEqual(before[key], after[key]),
  );
}

function nonGroupFieldsEqual(
  a: EditorElementNode,
  b: EditorElementNode,
): boolean {
  const strip = (node: EditorElementNode) => {
    const copy: Record<string, unknown> = { ...node };
    for (const key of PROJECTED_STYLE_GROUP_KEYS) delete copy[key];
    return copy;
  };
  return isStructurallyEqual(strip(a), strip(b));
}

/**
 * BC-17.5.1 — the geometry a state rule can't hold, with the precise
 * reason. One table for the store boundary (freeLayoutGeometryChange
 * below), the Inspector sections and property search, so they agree.
 * - size: Width/Height and aspect ratio. BC-17.7.E: a state can hold them
 *   (format 4.3 size / aspectRatio groups), except where Free layout owns
 *   the geometry: a Free-layout child (its geometry places and sizes it) and
 *   a Free-layout container (its Default size keeps its children inside it,
 *   BC-13 containment). Canvas resize stays Default-only (OD-1 Option C).
 * - Free layout (BC-13 containment): a Free child's size limits, logical
 *   size and margins; a Free container's padding and border widths.
 */
export const STATE_GEOMETRY_REASONS = {
  size: "A Free-layout child's position and size are owned by its geometry, so its width, height and aspect ratio can't change per state.",
  // OD-1 Option C: canvas resize (and its proportion lock) is Default-only.
  canvasResize:
    "Canvas resize and its proportion lock work in Default only. Resize in Default, or set this state's size in the Inspector.",
  freeContainerSize:
    "A Free-layout container keeps its children inside it with its Default size, so its width, height and aspect ratio can't change per state.",
  sizeLimits:
    "A Free-layout child's position and size are owned by its geometry, so they can't change per state.",
  margin:
    "A Free-layout child is placed by its own geometry, so its margins can't change per state.",
  padding:
    "A Free-layout container keeps its children inside it with its Default padding, so padding can't change per state.",
  borderWidth:
    "A Free-layout container keeps its children inside it with its Default borders, so border widths can't change per state.",
} as const;

export type StateGeometryLimit = keyof typeof STATE_GEOMETRY_REASONS;

/** The geometry this element can't author in `condition` (nothing in Default). */
export function stateGeometryLimits(
  node: EditorElementNode,
  parent: EditorElementNode | undefined,
  condition: StyleCondition | null,
  targetId: StyleTargetId = "element",
): Partial<Record<StateGeometryLimit, string>> {
  // BC-17.6: a pseudo-element has no element geometry. BC-17.7.E: its own
  // size (Before/After boxes) is a registry capability, not a Free limit.
  if (targetId !== "element")
    return { canvasResize: STATE_GEOMETRY_REASONS.canvasResize };
  if (!condition || isDefaultCondition(condition)) return {};
  const limits: Partial<Record<StateGeometryLimit, string>> = {
    canvasResize: STATE_GEOMETRY_REASONS.canvasResize,
  };
  if (parent && parentLayoutOf(parent) === "free") {
    limits.size = STATE_GEOMETRY_REASONS.size;
    limits.sizeLimits = STATE_GEOMETRY_REASONS.sizeLimits;
    limits.margin = STATE_GEOMETRY_REASONS.margin;
  }
  if (getLayoutMode(node) === "free") {
    limits.freeContainerSize = STATE_GEOMETRY_REASONS.freeContainerSize;
    limits.padding = STATE_GEOMETRY_REASONS.padding;
    limits.borderWidth = STATE_GEOMETRY_REASONS.borderWidth;
  }
  return limits;
}

/** Free layout owns geometry (BC-13 containment): in a state, a Free child's placement/size and a Free container's padding and border widths stay Default-only. */
function freeLayoutGeometryChange(
  node: EditorElementNode,
  parent: EditorElementNode | undefined,
  before: StyleRuleGroups,
  after: StyleRuleGroups,
): string | undefined {
  const sizeChanged =
    !isStructurallyEqual(before.size, after.size) ||
    !isStructurallyEqual(before.aspectRatio, after.aspectRatio);
  if (parent && parentLayoutOf(parent) === "free") {
    if (sizeChanged) return STATE_GEOMETRY_REASONS.size;
    for (const key of ["position", "sizeConstraints", "logicalSize"] as const)
      if (!isStructurallyEqual(before[key], after[key]))
        return STATE_GEOMETRY_REASONS.sizeLimits;
    if (
      !isStructurallyEqual(before.spacing?.margin, after.spacing?.margin) ||
      !isStructurallyEqual(
        before.spacing?.marginLogical,
        after.spacing?.marginLogical,
      )
    )
      return STATE_GEOMETRY_REASONS.margin;
  }
  if (getLayoutMode(node) === "free") {
    if (sizeChanged) return STATE_GEOMETRY_REASONS.freeContainerSize;
    if (
      !isStructurallyEqual(before.spacing?.padding, after.spacing?.padding) ||
      !isStructurallyEqual(
        before.spacing?.paddingLogical,
        after.spacing?.paddingLogical,
      )
    )
      return STATE_GEOMETRY_REASONS.padding;
    const widths = (groups: StyleRuleGroups) =>
      JSON.stringify(
        (["top", "right", "bottom", "left"] as const).map(
          (side) => groups.border?.[side]?.width ?? null,
        ),
      );
    if (widths(before) !== widths(after))
      return STATE_GEOMETRY_REASONS.borderWidth;
  }
  return undefined;
}

function changedFields(
  before: StyleRuleGroups,
  after: StyleRuleGroups,
  group: StyleRuleGroupKey,
): string[] {
  const a: unknown = before[group];
  const b: unknown = after[group];
  const keys = new Set([
    ...(a && typeof a === "object" ? Object.keys(a) : []),
    ...(b && typeof b === "object" ? Object.keys(b) : []),
  ]);
  return [...keys].filter(
    (key) =>
      !isStructurallyEqual(
        a && typeof a === "object" ? Reflect.get(a, key) : undefined,
        b && typeof b === "object" ? Reflect.get(b, key) : undefined,
      ),
  );
}

function hasTouched(touched: LayoutTouched | undefined): boolean {
  return (
    touched !== undefined &&
    Object.values(touched).some((fields) => fields !== undefined && fields.length > 0)
  );
}

/** The layout groups an explicit write touched. */
function touchedLayoutGroups(touched: LayoutTouched | undefined): ("flowLayout" | "flexChild" | "gridChild")[] {
  if (!touched) return [];
  const out: ("flowLayout" | "flexChild" | "gridChild")[] = [];
  if ((touched.flex?.length ?? 0) > 0 || (touched.grid?.length ?? 0) > 0) out.push("flowLayout");
  if ((touched.flexChild?.length ?? 0) > 0) out.push("flexChild");
  if ((touched.gridChild?.length ?? 0) > 0) out.push("gridChild");
  return out;
}

type LayoutWriteBack =
  | { ok: true; groups: Pick<StyleRuleGroups, "flowLayout" | "flexChild" | "gridChild"> }
  | { ok: false; reason: string };

/** BC-17.7.E — the completed layout records a state write saw and produced, back as the rule's partial records. */
function layoutWriteBack(
  original: EditorElementNode,
  before: EditorElementNode,
  after: EditorElementNode,
  existing: StyleRuleGroups,
  touched: LayoutTouched | undefined,
): LayoutWriteBack {
  const flowLayout = ruleFlowLayoutFrom(original, before.flowLayout, after.flowLayout, existing.flowLayout, touched);
  if (!flowLayout.ok) return flowLayout;
  return {
    ok: true,
    groups: {
      flowLayout: flowLayout.value,
      flexChild: ruleFlexChildFrom(before.flexChild, after.flexChild, existing.flexChild, touched?.flexChild),
      gridChild: ruleGridChildFrom(before.gridChild, after.gridChild, existing.gridChild, touched?.gridChild),
    },
  };
}

export type ConditionWriteResult =
  | { status: "applied"; document: EditorElementNode }
  | { status: "unchanged" }
  | { status: "refused"; message: string };

/**
 * Runs a styling command for `ids` in `condition`. Default (or a write
 * that changes no styling group) behaves exactly as before. Otherwise the
 * command runs on projected nodes and only the resulting groups are kept,
 * as each element's own rule for the condition — per element, so a
 * multi-selection never copies one element's rule to another. All or
 * nothing: any refusal changes nothing.
 */
export function applyInCondition(
  document: EditorElementNode,
  ids: readonly string[],
  conditionOrNull: StyleCondition | null,
  mutate: (document: EditorElementNode) => EditorElementNode,
  targetId: StyleTargetId = "element",
  /** BC-17.7.E: the layout fields a control explicitly wrote (kept in the state even when the value is unchanged). */
  options?: { touched?: LayoutTouched },
): ConditionWriteResult {
  const condition: StyleCondition = conditionOrNull ?? {};
  if (isDefaultCondition(condition) && targetId === "element") {
    const direct = mutate(document);
    return direct === document
      ? { status: "unchanged" }
      : { status: "applied", document: direct };
  }
  const targets = [...new Set(ids)].filter(
    (id) => findNodeById(document, id) !== undefined,
  );
  // A command that changes no styling group (geometry, text…) applies to the
  // node as before. Decided on the PROJECTED nodes: a state reset can change
  // the state's rule while being a no-op on Default.
  let probe = document;
  for (const id of targets) {
    const original = findNodeById(document, id);
    if (original)
      probe = replaceNode(
        probe,
        projectNodeForCondition(original, condition, targetId),
      );
  }
  const probed = mutate(probe);
  if (
    !targets.some(
      (id) =>
        groupsChanged(findNodeById(probe, id), findNodeById(probed, id))
          .length > 0,
    ) &&
    !hasTouched(options?.touched)
  ) {
    const direct = mutate(document);
    // E-R1: an element property never lands on Default from a state.
    if (changesElementProperty(document, direct, targets))
      return { status: "refused", message: STATE_ELEMENT_PROPERTY_REFUSAL };
    return direct === document
      ? { status: "unchanged" }
      : { status: "applied", document: direct };
  }

  let projected = document;
  const originals = new Map<string, EditorElementNode>();
  for (const id of targets) {
    const node = findNodeById(document, id);
    if (!node) continue;
    const ancestors = findAncestorChain(document, id).reverse();
    const authorable = conditionAuthorability(
      node,
      ancestors,
      condition,
      targetId,
    );
    if (!authorable.ok)
      return { status: "refused", message: authorable.reason };
    originals.set(id, node);
    projected = replaceNode(
      projected,
      projectNodeForCondition(node, condition, targetId),
    );
  }
  const output = mutate(projected);
  let next = document;
  const taken = new Set<string>();
  for (const id of targets) {
    const original = originals.get(id);
    const before = original
      ? projectNodeForCondition(original, condition, targetId)
      : undefined;
    const after = findNodeById(output, id);
    if (!original || !before || !after) continue;
    if (!nonGroupFieldsEqual(before, after))
      return {
        status: "refused",
        message:
          "That setting can't be set per state; switch to Default to change it.",
      };
    // BC-17.7.E: the layout records back to the rule's partial records.
    const existing = findConditionRule(original, condition, targetId)?.groups ?? {};
    const beforeGroups: StyleRuleGroups = {
      ...definedGroups(before),
      ...(existing.flowLayout ? { flowLayout: existing.flowLayout } : {}),
      ...(existing.flexChild ? { flexChild: existing.flexChild } : {}),
      ...(existing.gridChild ? { gridChild: existing.gridChild } : {}),
    };
    const afterGroups = definedGroups(after);
    const layout = layoutWriteBack(original, before, after, existing, options?.touched);
    if (!layout.ok) return { status: "refused", message: layout.reason };
    const touchedGroups = touchedLayoutGroups(options?.touched);
    for (const key of ["flowLayout", "flexChild", "gridChild"] as const) {
      if (targetId !== "element") continue;
      const value = layout.groups[key];
      if (value !== undefined) Object.assign(afterGroups, { [key]: value });
    }
    const changedGroups = new Set([
      ...groupsChanged(before, after),
      ...touchedGroups.filter((group) => targetId === "element" && !isStructurallyEqual(existing[group], afterGroups[group])),
    ]);
    for (const group of changedGroups) {
      const allowed = groupAuthorability(original, condition, group, targetId);
      if (!allowed.ok) return { status: "refused", message: allowed.reason };
      // BC-17.6: a pseudo target takes only its allow-listed fields (Report 1 §10.3).
      const fields = targetFieldAllowList(original, targetId, group);
      if (fields) {
        const outside = changedFields(beforeGroups, afterGroups, group).filter(
          (field) => !fields.includes(field),
        );
        if (outside.length > 0)
          return {
            status: "refused",
            message: `${TARGET_LABELS[targetId] ?? targetId} doesn't support that setting.`,
          };
      }
      if (
        !isDefaultCondition(condition) &&
        group === "typography" &&
        changedFields(beforeGroups, afterGroups, "typography").some((field) =>
          DEFAULT_STATE_ONLY_TYPOGRAPHY_FIELDS.includes(field),
        )
      )
        return {
          status: "refused",
          message:
            "Direction and writing mode can only be set for the Default state.",
        };
    }
    const parent = findAncestorChain(document, id)[0];
    // Free-layout geometry belongs to the element; a pseudo-element has none.
    const geometry =
      targetId === "element"
        ? freeLayoutGeometryChange(original, parent, beforeGroups, afterGroups)
        : undefined;
    if (geometry) return { status: "refused", message: geometry };
    const updated = withConditionGroups(
      original,
      condition,
      afterGroups,
      taken,
      targetId,
    );
    // BC-17.7.E: the rule is validated with the saved-file contract before anything is written.
    const rule = findConditionRule(updated, condition, targetId);
    if (rule && !styleRuleGroupsSchema.safeParse(rule.groups).success)
      return {
        status: "refused",
        message:
          "That value can't be saved for this state (it isn't valid there). Nothing changed.",
      };
    if ((updated.styleRules?.length ?? 0) > MAX_STYLE_RULES_PER_NODE)
      return {
        status: "refused",
        message: "This element already has the maximum number of style rules.",
      };
    for (const rule of updated.styleRules ?? []) taken.add(rule.id);
    next = replaceNode(next, updated);
  }
  // Anything else the command changed (another element) can't be expressed as this state's styling.
  for (const id of targets) {
    const out = findNodeById(output, id);
    if (out) projected = replaceNode(projected, out);
  }
  if (!isStructurallyEqual(projected, output))
    return {
      status: "refused",
      message:
        "That setting can't be set per state; switch to Default to change it.",
    };
  return isStructurallyEqual(next, document)
    ? { status: "unchanged" }
    : { status: "applied", document: next };
}

// --- Generated content (BC-17.6; Report 1 §4.4, §10.2) -----------------------

/**
 * Sets (or, with `content` undefined, removes) the generated content of each
 * element's (target, condition) rule — per element, all or nothing. Only
 * content targets (before, after, marker) take content. Removing content
 * keeps the rule's styling; a rule left with neither is deleted. Content
 * is typed (text, allow-listed glyphs, counters), never raw CSS.
 */
export function applyPseudoContent(
  document: EditorElementNode,
  ids: readonly string[],
  targetId: StyleTargetId,
  conditionOrNull: StyleCondition | null,
  content: PseudoContent | undefined,
): ConditionWriteResult {
  if (!CONTENT_TARGETS.has(targetId))
    return {
      status: "refused",
      message: `${TARGET_LABELS[targetId] ?? targetId} can't have generated content.`,
    };
  const condition = canonicalCondition(conditionOrNull ?? {});
  let next = document;
  const taken = new Set<string>();
  for (const id of [...new Set(ids)]) {
    const node = findNodeById(next, id);
    if (!node) continue;
    const ancestors = findAncestorChain(document, id).reverse();
    const authorable = conditionAuthorability(
      node,
      ancestors,
      condition,
      targetId,
    );
    if (!authorable.ok)
      return { status: "refused", message: authorable.reason };
    const rules = node.styleRules ?? [];
    const key = canonicalConditionKey(condition);
    const index = rules.findIndex(
      (rule) =>
        rule.target === targetId &&
        canonicalConditionKey(rule.condition) === key,
    );
    let nextRules: StyleRule[];
    if (index >= 0) {
      const current = rules[index];
      if (isStructurallyEqual(current.content, content)) continue;
      const updated: StyleRule = { ...current };
      if (content === undefined) delete updated.content;
      else updated.content = content;
      const empty =
        Object.keys(updated.groups).length === 0 &&
        updated.content === undefined;
      nextRules = empty
        ? rules.filter((_rule, at) => at !== index)
        : rules.map((rule, at) => (at === index ? updated : rule));
    } else {
      if (content === undefined) continue;
      let ruleId = generateStyleRuleId();
      while (taken.has(ruleId) || rules.some((rule) => rule.id === ruleId))
        ruleId = generateStyleRuleId();
      taken.add(ruleId);
      nextRules = [
        ...rules,
        { id: ruleId, target: targetId, condition, groups: {}, content },
      ];
    }
    if (nextRules.length > MAX_STYLE_RULES_PER_NODE)
      return {
        status: "refused",
        message: "This element already has the maximum number of style rules.",
      };
    const updatedNode = { ...node };
    if (nextRules.length > 0) updatedNode.styleRules = nextRules;
    else delete updatedNode.styleRules;
    next = replaceNode(next, updatedNode);
  }
  return next === document
    ? { status: "unchanged" }
    : { status: "applied", document: next };
}

// --- CSS clipboard (BC-11 / O16) ---------------------------------------------

/** Clipboard groups that can be authored per state (the others are element properties or Default-only). */
export const STATE_CLIPBOARD_GROUPS = [
  "typography",
  "background",
  "border",
  "borderRadius",
  "outline",
  "shape",
  "boxShadow",
  "filters",
  "transform",
  "display",
  "position",
  "spacing",
  "size",
  "mediaFit",
  // BC-17.7.E (E-R2): conditional layout.
  "layout",
  "flexChild",
  "gridChild",
] as const satisfies readonly StyleGroupKey[];

/**
 * A state's snapshot: only per-state groups. BC-17.7.E: Size keeps Width,
 * Height and the aspect ratio — a px box travels as a Flow size (a state
 * never writes a Free child's box: Free geometry is the element's, and a
 * Free-layout source's box is its Default geometry, so it is dropped);
 * a Free layout (child resize policy) stays Default-only.
 */
export function stateSnapshotOf(
  snapshot: StyleSnapshot,
  options?: { freeChildSource?: boolean },
): StyleSnapshot {
  const result: StyleSnapshot = {};
  for (const key of STATE_CLIPBOARD_GROUPS) {
    const value = snapshot[key];
    if (value === undefined) continue;
    if (key === "size" && snapshot.size) {
      const { box, ...size } = snapshot.size;
      if (box && !options?.freeChildSource && size.flowSize === undefined)
        size.flowSize = {
          width: { value: box.width, unit: "px" },
          height: { value: box.height, unit: "px" },
        };
      if (Object.keys(size).length > 0) result.size = size;
      continue;
    }
    if (key === "layout" && snapshot.layout?.mode !== "flow") continue;
    Object.assign(result, { [key]: value });
  }
  return result;
}

/** BC-17.7.E.1 — a state's own partial layout records (what a state section copy of Layout / Flex item / Grid item carries). */
export type RuleLayoutGroups = Pick<StyleRuleGroups, "flowLayout" | "flexChild" | "gridChild">;

/** The clipboard groups that hold a state's partial layout records, and the rule group each one is. */
export const RULE_LAYOUT_CLIPBOARD_GROUPS = [
  ["layout", "flowLayout"],
  ["flexChild", "flexChild"],
  ["gridChild", "gridChild"],
] as const;

/**
 * BC-17.7.E.1 (E-QA-02, supersedes E-D6) — a state section copy keeps the
 * state's AUTHORED layout fields, not the record completed from Default: a
 * layout group the state doesn't author is absent from the copy, and the
 * state's own partial records travel alongside, so a paste stores exactly
 * those fields (even where equal to the destination's Default).
 */
export function withStateRuleLayout(
  snapshot: StyleSnapshot,
  ruleGroups: StyleRuleGroups | undefined,
): { groups: StyleSnapshot; ruleLayout?: RuleLayoutGroups } {
  const groups: StyleSnapshot = { ...snapshot };
  const ruleLayout: RuleLayoutGroups = {};
  for (const [clipboardKey, ruleKey] of RULE_LAYOUT_CLIPBOARD_GROUPS) {
    if (groups[clipboardKey] === undefined) continue;
    const record = ruleGroups?.[ruleKey];
    if (record === undefined) delete groups[clipboardKey];
    else Object.assign(ruleLayout, { [ruleKey]: structuredClone(record) });
  }
  return Object.keys(ruleLayout).length > 0 ? { groups, ruleLayout } : { groups };
}

/** A rule's groups as a clipboard snapshot (the same typed values; sizes live under size). */
export function snapshotOfRuleGroups(groups: StyleRuleGroups): StyleSnapshot {
  const snapshot: StyleSnapshot = {};
  for (const key of STATE_CLIPBOARD_GROUPS) {
    if (key === "size") {
      if (groups.sizeConstraints || groups.logicalSize || groups.size || groups.aspectRatio)
        snapshot.size = {
          // BC-17.7.E: a state's own width / height and aspect ratio.
          ...(groups.size ? { flowSize: structuredClone(groups.size) } : {}),
          ...(groups.sizeConstraints
            ? { constraints: groups.sizeConstraints }
            : {}),
          ...(groups.aspectRatio ? { aspectRatio: structuredClone(groups.aspectRatio) } : {}),
          ...(groups.logicalSize ? { logical: groups.logicalSize } : {}),
        };
      continue;
    }
    // BC-17.7.E: a rule's partial layout records aren't snapshot-shaped; a pasted rule lays them over the destination's own (withRuleLayoutGroups).
    if (key === "layout" || key === "flexChild" || key === "gridChild") continue;
    const value = groups[key];
    if (value !== undefined)
      Object.assign(snapshot, { [key]: structuredClone(value) });
  }
  return snapshot;
}

/** BC-17.7.E — the partial layout records a state can reset field by field. */
export type RuleLayoutKind = "flex" | "grid" | "flexChild" | "gridChild";

/** The fields of a state's own partial layout record ("field", or "template.columns" for an axis part). */
export function ruleLayoutFields(
  node: EditorElementNode,
  condition: StyleCondition,
  kind: RuleLayoutKind,
): string[] {
  const groups = findConditionRule(node, condition)?.groups;
  const record: object | undefined =
    kind === "flex"
      ? groups?.flowLayout?.flex
      : kind === "grid"
        ? groups?.flowLayout?.grid
        : kind === "flexChild"
          ? groups?.flexChild
          : groups?.gridChild;
  if (!record) return [];
  const out: string[] = [];
  for (const [key, value] of Object.entries(record)) {
    if (value === undefined) continue;
    out.push(key);
    if ((key === "template" || key === "subgrid") && typeof value === "object" && value !== null)
      for (const axis of Object.keys(value)) out.push(`${key}.${axis}`);
  }
  return out;
}

function withoutFields(record: object | undefined, fields: readonly string[]): Record<string, unknown> | undefined {
  if (!record) return undefined;
  const out: Record<string, unknown> = { ...record };
  for (const field of fields) {
    const [head, part] = field.split(".");
    if (part === undefined) {
      delete out[head];
      continue;
    }
    const nested = out[head];
    if (typeof nested !== "object" || nested === null) continue;
    const copy: Record<string, unknown> = { ...nested };
    delete copy[part];
    if (Object.keys(copy).length > 0) out[head] = copy;
    else delete out[head];
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

/**
 * BC-17.7.E — a field-level reset of a state's layout: the fields leave the
 * state's own partial record, so they follow Default again (never a copy of
 * the model default). Rules without the fields are unchanged; an emptied
 * rule is removed as for any group (withConditionGroups).
 */
export function resetRuleLayoutFields(
  document: EditorElementNode,
  ids: readonly string[],
  condition: StyleCondition,
  kind: RuleLayoutKind,
  fields: readonly string[],
): EditorElementNode {
  let next = document;
  for (const id of new Set(ids)) {
    const node = findNodeById(next, id);
    const rule = node ? findConditionRule(node, condition) : undefined;
    if (!node || !rule) continue;
    const groups: StyleRuleGroups = { ...rule.groups };
    if (kind === "flex" || kind === "grid") {
      const flowLayout: Record<string, unknown> = { ...groups.flowLayout };
      const record = withoutFields(groups.flowLayout?.[kind], fields);
      if (record) flowLayout[kind] = record;
      else delete flowLayout[kind];
      if (Object.keys(flowLayout).length > 0) Object.assign(groups, { flowLayout });
      else delete groups.flowLayout;
    } else {
      const record = withoutFields(groups[kind], fields);
      if (record) Object.assign(groups, { [kind]: record });
      else delete groups[kind];
    }
    if (isStructurallyEqual(groups, rule.groups)) continue;
    next = replaceNode(next, withConditionGroups(node, condition, groups));
  }
  return next;
}
