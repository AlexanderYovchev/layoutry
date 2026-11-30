import { resolveAncestorScope } from "@/features/editor/rules/inactiveStyling";
import { canHaveAccessibilityField } from "@/features/editor/rules/accessibilityAttributes";
import {
  DEFAULT_STATE_ONLY_TYPOGRAPHY_FIELDS,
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
  MAX_STYLE_RULES_PER_NODE,
  STYLE_RULE_GROUP_KEYS,
  stateAtomRank,
  type StateAtom,
  type StyleCondition,
  type StyleRule,
  type StyleRuleGroupKey,
  type StyleRuleGroups,
} from "@/features/editor/types/styleRules";
import {
  findAncestorChain,
  findNodeById,
} from "@/features/editor/utils/findNodeById";
import { isStructurallyEqual } from "@/features/editor/utils/isStructurallyEqual";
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
): Applicability {
  const canonical = canonicalCondition(condition);
  if (isDefaultCondition(canonical)) return OK;
  const target = getStylingCapabilities(node)?.targets.get("element");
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
): Applicability {
  if (isDefaultCondition(condition)) return OK;
  if (DEFAULT_ONLY_GROUPS.has(group))
    return no(
      group === "counters"
        ? "Counters can only be changed in the Default state: changing them on hover or focus would renumber unrelated elements."
        : "Transitions per state arrive with motion authoring (BC-17.11); set the transition in Default.",
    );
  const target = getStylingCapabilities(node)?.targets.get("element");
  if (!target?.groups.has(group))
    return no(`This element can't take ${group} styling.`);
  return OK;
}

/** The authored groups of the node's Element rule for this condition (Default = the top-level groups). */
export function conditionGroups(
  node: EditorElementNode,
  condition: StyleCondition,
): StyleRuleGroups {
  if (isDefaultCondition(condition)) {
    const groups: StyleRuleGroups = {};
    for (const key of STYLE_RULE_GROUP_KEYS)
      if (node[key] !== undefined) Object.assign(groups, { [key]: node[key] });
    return groups;
  }
  return findConditionRule(node, condition)?.groups ?? {};
}

export function findConditionRule(
  node: EditorElementNode,
  condition: StyleCondition,
): StyleRule | undefined {
  const key = canonicalConditionKey(condition);
  return node.styleRules?.find(
    (rule) =>
      rule.target === "element" &&
      canonicalConditionKey(rule.condition) === key,
  );
}

/** The node as the condition's sections see it: its top-level groups are the rule's groups; everything else is the node. */
export function projectNodeForCondition(
  node: EditorElementNode,
  condition: StyleCondition,
): EditorElementNode {
  if (isDefaultCondition(condition)) return node;
  const projected: EditorElementNode = { ...node };
  for (const key of STYLE_RULE_GROUP_KEYS) delete projected[key];
  return Object.assign(
    projected,
    findConditionRule(node, condition)?.groups ?? {},
  );
}

function definedGroups(node: EditorElementNode): StyleRuleGroups {
  const groups: StyleRuleGroups = {};
  for (const key of STYLE_RULE_GROUP_KEYS) {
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
): EditorElementNode {
  const canonical = canonicalCondition(condition);
  const key = canonicalConditionKey(canonical);
  const rules = node.styleRules ?? [];
  const index = rules.findIndex(
    (rule) =>
      rule.target === "element" &&
      canonicalConditionKey(rule.condition) === key,
  );
  const empty = Object.keys(groups).length === 0;
  let nextRules: StyleRule[];
  if (index >= 0) {
    if (empty) nextRules = rules.filter((_rule, at) => at !== index);
    else {
      const current = rules[index];
      nextRules = rules.map((rule, at) =>
        at === index ? { ...current, groups } : rule,
      );
    }
  } else {
    if (empty) return node;
    let id = generateStyleRuleId();
    while (takenIds.has(id) || rules.some((rule) => rule.id === id))
      id = generateStyleRuleId();
    nextRules = [
      ...rules,
      { id, target: "element", condition: canonical, groups },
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
  return STYLE_RULE_GROUP_KEYS.filter(
    (key) => !isStructurallyEqual(before[key], after[key]),
  );
}

function nonGroupFieldsEqual(
  a: EditorElementNode,
  b: EditorElementNode,
): boolean {
  const strip = (node: EditorElementNode) => {
    const copy: Record<string, unknown> = { ...node };
    for (const key of STYLE_RULE_GROUP_KEYS) delete copy[key];
    return copy;
  };
  return isStructurallyEqual(strip(a), strip(b));
}

/**
 * BC-17.5.1 — the geometry a state rule can't hold, with the precise
 * reason. One table for the store boundary (freeLayoutGeometryChange
 * below), the Inspector sections and property search, so they agree.
 * - size: Width/Height and aspect ratio. Not a product rule: the persisted
 *   rule groups (StyleRuleGroups, project format 4) have no dimensions or
 *   aspect-ratio group, so a state can't store them. Enabling them needs a
 *   format revision and a resize policy (owner decision, BC-17.5.1 QA-02).
 * - Free layout (BC-13 containment): a Free child's size limits, logical
 *   size and margins; a Free container's padding and border widths.
 */
export const STATE_GEOMETRY_REASONS = {
  size: "Width, height and aspect ratio can't be saved per state yet: the project format stores them for Default only. Change them in Default; in a state you can change the size limits.",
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
): Partial<Record<StateGeometryLimit, string>> {
  if (!condition || isDefaultCondition(condition)) return {};
  const limits: Partial<Record<StateGeometryLimit, string>> = {
    size: STATE_GEOMETRY_REASONS.size,
  };
  if (parent && parentLayoutOf(parent) === "free") {
    limits.sizeLimits = STATE_GEOMETRY_REASONS.sizeLimits;
    limits.margin = STATE_GEOMETRY_REASONS.margin;
  }
  if (getLayoutMode(node) === "free") {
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
  if (parent && parentLayoutOf(parent) === "free") {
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
  condition: StyleCondition | null,
  mutate: (document: EditorElementNode) => EditorElementNode,
): ConditionWriteResult {
  if (!condition || isDefaultCondition(condition)) {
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
      probe = replaceNode(probe, projectNodeForCondition(original, condition));
  }
  const probed = mutate(probe);
  if (
    !targets.some(
      (id) =>
        groupsChanged(findNodeById(probe, id), findNodeById(probed, id))
          .length > 0,
    )
  ) {
    const direct = mutate(document);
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
    const authorable = conditionAuthorability(node, ancestors, condition);
    if (!authorable.ok)
      return { status: "refused", message: authorable.reason };
    originals.set(id, node);
    projected = replaceNode(
      projected,
      projectNodeForCondition(node, condition),
    );
  }
  const output = mutate(projected);
  let next = document;
  const taken = new Set<string>();
  for (const id of targets) {
    const original = originals.get(id);
    const before = original
      ? projectNodeForCondition(original, condition)
      : undefined;
    const after = findNodeById(output, id);
    if (!original || !before || !after) continue;
    if (!nonGroupFieldsEqual(before, after))
      return {
        status: "refused",
        message:
          "That setting can't be set per state; switch to Default to change it.",
      };
    const beforeGroups = definedGroups(before);
    const afterGroups = definedGroups(after);
    for (const group of groupsChanged(before, after)) {
      const allowed = groupAuthorability(original, condition, group);
      if (!allowed.ok) return { status: "refused", message: allowed.reason };
      if (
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
    const geometry = freeLayoutGeometryChange(
      original,
      parent,
      beforeGroups,
      afterGroups,
    );
    if (geometry) return { status: "refused", message: geometry };
    const updated = withConditionGroups(
      original,
      condition,
      afterGroups,
      taken,
    );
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
] as const satisfies readonly StyleGroupKey[];

/** A state's snapshot: only per-state groups, and Size without the element's own Width/Height or aspect ratio. */
export function stateSnapshotOf(snapshot: StyleSnapshot): StyleSnapshot {
  const result: StyleSnapshot = {};
  for (const key of STATE_CLIPBOARD_GROUPS) {
    const value = snapshot[key];
    if (value === undefined) continue;
    if (key === "size" && snapshot.size) {
      const size = { ...snapshot.size };
      delete size.box;
      delete size.aspectRatio;
      if (Object.keys(size).length > 0) result.size = size;
      continue;
    }
    Object.assign(result, { [key]: value });
  }
  return result;
}

/** A rule's groups as a clipboard snapshot (the same typed values; sizes live under size). */
export function snapshotOfRuleGroups(groups: StyleRuleGroups): StyleSnapshot {
  const snapshot: StyleSnapshot = {};
  for (const key of STATE_CLIPBOARD_GROUPS) {
    if (key === "size") {
      if (groups.sizeConstraints || groups.logicalSize)
        snapshot.size = {
          ...(groups.sizeConstraints
            ? { constraints: groups.sizeConstraints }
            : {}),
          ...(groups.logicalSize ? { logical: groups.logicalSize } : {}),
        };
      continue;
    }
    const value = groups[key];
    if (value !== undefined)
      Object.assign(snapshot, { [key]: structuredClone(value) });
  }
  return snapshot;
}
