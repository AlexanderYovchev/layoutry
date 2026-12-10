import {
  getFlowLayoutSettings,
} from "@/features/editor/types/flowLayout";
import { getLayoutMode } from "@/features/editor/types/layout";
import {
  COUNTER_STATE_LIMITATION,
  DEFAULT_STATE_ONLY_TYPOGRAPHY_FIELDS,
  DIRECTION_STATE_LIMITATION,
  evaluateContextCapability,
  parentLayoutOf,
  type StylingApplicability,
} from "@/features/editor/rules/stylingContextPredicates";
import {
  ANCESTOR_ATOMS,
  getStylingCapabilities,
  isCuratedCompound,
  profileAtoms,
  resolveStylingProfile,
  targetsAcrossVariants,
  type TargetCapability,
} from "@/features/editor/rules/stylingRegistry";
import type { EditorElementNode } from "@/features/editor/types/document";
import { lineClampApplicability } from "@/features/editor/rules/typographyRules";
import {
  isDefaultCondition,
  persistedOnlyStageOf,
  STYLE_RULE_GROUP_KEYS,
  type AncestorScope,
  type StyleRule,
  type StyleRuleGroupKey,
  type StyleRuleGroups,
  type StyleTargetId,
} from "@/features/editor/types/styleRules";

/**
 * BC-17.2 — inactive styling (BC-17.1.3 Report 1 §4.8, §5.6).
 *
 * A rule (or one of its groups or fields) is INACTIVE when it is valid,
 * stored data the registry does not apply in the node's CURRENT state: a
 * Progress part of the other variant, a state the profile doesn't have, an
 * uncurated compound, an ancestor scope that no longer resolves, a group a
 * pseudo-element can't take, or a context limitation (a Free child's
 * logical size). Inactivity is COMPUTED, never stored, so it can't go
 * stale, and computing it never changes the document: inactive data stays
 * stored, validated and restorable. Invalid data is a different thing —
 * the schema and integrity checks reject it before it ever gets here.
 */

export type InactiveReason =
  | "unknown-profile"
  | "target-other-variant"
  | "target-not-applicable"
  | "target-context"
  | "state-not-applicable"
  | "compound-not-curated"
  | "ancestor-unresolved"
  | "ancestor-state-not-applicable"
  | "group-not-applicable"
  /** BC-17.7.A.1 (A-QA-05): a valid format 4.3 group kept for its BC-17.7 stage (not compiled, not authorable yet). */
  | "awaiting-stage"
  | "field-not-applicable"
  | "context-inapplicable"
  | "context-limitation";

export interface InactiveRule {
  ruleId: string;
  reason: InactiveReason;
  message: string;
}

export type StylingSource = { kind: "base" } | { kind: "rule"; ruleId: string };

export interface InactiveField {
  source: StylingSource;
  group: StyleRuleGroupKey;
  /** Absent when the whole group is inactive. */
  field?: string;
  reason: InactiveReason;
  message: string;
}

export interface InactiveStyling {
  rules: InactiveRule[];
  fields: InactiveField[];
}

/**
 * The inactive rules and fields of `node`. `ancestors` is the path from
 * the document root to the node's parent (root first), as the tree
 * walkers already produce it.
 */
export function computeInactiveStyling(
  node: EditorElementNode,
  ancestors: readonly EditorElementNode[],
): InactiveStyling {
  const parent = ancestors.at(-1);
  const result: InactiveStyling = { rules: [], fields: [] };
  const capabilities = getStylingCapabilities(node);

  // Base styling: only the fields a context predicate governs (the BC-17.2
  // foundation fields). Base groups' general applicability stays what the
  // existing Inspector already decides from elementCapabilities.
  result.fields.push(
    ...contextFieldInactivity(
      { kind: "base" },
      nodeBaseGroups(node),
      node,
      parent,
    ),
    // BC-17.7.B: a line clamp that can't apply here (kept, explained).
    ...lineClampInactivity({ kind: "base" }, node.typography, node),
  );

  for (const rule of node.styleRules ?? []) {
    const inactive = ruleInactivity(
      rule,
      node,
      ancestors,
      capabilities?.targets.get(rule.target),
      capabilities === undefined,
    );
    if (inactive) {
      result.rules.push({ ruleId: rule.id, ...inactive });
      continue;
    }
    const target = capabilities?.targets.get(rule.target);
    if (!target) continue;
    result.fields.push(...groupFieldInactivity(rule, target));
    result.fields.push(
      ...contextFieldInactivity(
        { kind: "rule", ruleId: rule.id },
        rule.groups,
        node,
        parent,
      ),
    );
    if (!isDefaultCondition(rule.condition))
      result.fields.push(...defaultStateOnlyInactivity(rule));
    // BC-17.7.E: conditional sizing and layout that the element's current context doesn't use (kept, explained).
    if (rule.target === "element")
      result.fields.push(...conditionalLayoutInactivity(rule, node, parent));
    // BC-17.7.B.2: and the ::before / ::after generated boxes.
    if (
      rule.target === "element" ||
      rule.target === "before" ||
      rule.target === "after"
    )
      result.fields.push(
        ...lineClampInactivity(
          { kind: "rule", ruleId: rule.id },
          rule.groups.typography,
          node,
          rule.target,
        ),
      );
  }
  return result;
}

function nodeBaseGroups(node: EditorElementNode): StyleRuleGroups {
  return { position: node.position, logicalSize: node.logicalSize, spacing: node.spacing, border: node.border };
}

function ruleInactivity(
  rule: StyleRule,
  node: EditorElementNode,
  ancestors: readonly EditorElementNode[],
  target: TargetCapability | undefined,
  unknownProfile: boolean,
): { reason: InactiveReason; message: string } | null {
  if (unknownProfile)
    return {
      reason: "unknown-profile",
      message: `"${node.tag}" elements have no styling profile.`,
    };
  if (!target) {
    return targetsAcrossVariants(node).has(rule.target)
      ? {
          reason: "target-other-variant",
          message: `"${rule.target}" belongs to the other variant of this element; it is kept and applies again after switching back.`,
        }
      : {
          reason: "target-not-applicable",
          message: `This element has no "${rule.target}" target.`,
        };
  }
  if (
    rule.target === "first-line" ||
    rule.target === "first-letter" ||
    rule.target === "marker"
  ) {
    const context = evaluateContextCapability(
      rule.target === "first-line"
        ? "firstLine"
        : rule.target === "first-letter"
          ? "firstLetter"
          : "marker",
      node,
      ancestors.at(-1),
    );
    if (context.status !== "applicable")
      return { reason: "target-context", message: context.reason };
  }
  const self = rule.condition.self ?? [];
  for (const atom of self) {
    if (!target.atoms.includes(atom))
      return {
        reason: "state-not-applicable",
        message: `"${rule.target}" of this element has no "${atom}" state.`,
      };
  }
  const ancestor = rule.condition.ancestor;
  if (self.length >= 2 || (self.length >= 1 && ancestor)) {
    if (ancestor || !isCuratedCompound(target, self))
      return {
        reason: "compound-not-curated",
        message: "This combination of states is not offered for this element.",
      };
  }
  if (ancestor) {
    if (!ANCESTOR_ATOMS.includes(ancestor.atom))
      return {
        reason: "ancestor-state-not-applicable",
        message: `"${ancestor.atom}" can't be used as an ancestor state.`,
      };
    const resolved = resolveAncestorScope(ancestor.scope, ancestors);
    if (!resolved)
      return {
        reason: "ancestor-unresolved",
        message:
          ancestor.scope.kind === "component"
            ? "No component (such as a Card, Navbar or form) contains this element now. The styling is kept and applies again inside one."
            : "The ancestor this rule depends on no longer exists around this element.",
      };
    const resolvedProfile = resolveStylingProfile(resolved);
    if (
      !resolvedProfile ||
      !profileAtoms(resolvedProfile).includes(ancestor.atom)
    )
      return {
        reason: "ancestor-state-not-applicable",
        message: `The ancestor can't be in the "${ancestor.atom}" state.`,
      };
  }
  return null;
}

/**
 * Native interactive or grouping roots a "component" scope also resolves to
 * (BC-17.5): they are components by HTML semantics, not by insertion.
 */
const COMPONENT_ROOT_TAGS: ReadonlySet<string> = new Set([
  "form",
  "label",
  "fieldset",
  "dialog",
  "button",
  "a",
]);

/**
 * BC-17.5.2 (owner decision D2) — the one component-root contract: an
 * element is a component root when it carries persistent component
 * identity (types/accessibility.ts ComponentMarker, written at insertion
 * by createElementNode) or is a native interactive / grouping root. Never
 * inferred from names, classes, styling or structure.
 */
export function isComponentRoot(node: EditorElementNode): boolean {
  return node.tag !== "page" && (node.component !== undefined || COMPONENT_ROOT_TAGS.has(node.tag));
}

/**
 * The component roots around an element, NEAREST FIRST (`ancestors` is the
 * chain root first, as resolveAncestorScope takes it). The Component scope
 * resolves to the first; the Inspector says "(nearest)" when there are more.
 */
export function componentRootsAround(ancestors: readonly EditorElementNode[]): EditorElementNode[] {
  return ancestors.filter(isComponentRoot).reverse();
}

/** The ancestor a scope resolves to against the current tree, or undefined. */
export function resolveAncestorScope(
  scope: AncestorScope,
  ancestors: readonly EditorElementNode[],
): EditorElementNode | undefined {
  const candidates = ancestors.filter((ancestor) => ancestor.tag !== "page");
  switch (scope.kind) {
    case "parent":
      return candidates.at(-1);
    case "component":
      // The NEAREST component root: a Button in Inner Card inside Outer Card resolves to Inner Card.
      return candidates.findLast(isComponentRoot);
    case "profile":
      return candidates.findLast(
        (ancestor) => resolveStylingProfile(ancestor) === scope.profile,
      );
  }
}

function authoredGroups(groups: StyleRuleGroups): StyleRuleGroupKey[] {
  return STYLE_RULE_GROUP_KEYS.filter((key) => groups[key] !== undefined);
}

function authoredFields(
  groups: StyleRuleGroups,
  group: StyleRuleGroupKey,
): string[] {
  const value: unknown = groups[group];
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? Object.keys(value)
    : [];
}

function groupFieldInactivity(
  rule: StyleRule,
  target: TargetCapability,
): InactiveField[] {
  const source: StylingSource = { kind: "rule", ruleId: rule.id };
  const fields: InactiveField[] = [];
  for (const group of authoredGroups(rule.groups)) {
    const stage = persistedOnlyStageOf(group);
    if (stage) {
      fields.push({
        source,
        group,
        reason: "awaiting-stage",
        message: `Saved with the project; ${group} styling in rules takes effect with ${stage}.`,
      });
      continue;
    }
    if (!target.groups.has(group)) {
      fields.push({
        source,
        group,
        reason: "group-not-applicable",
        message: `"${rule.target}" can't take ${group} styling.`,
      });
      continue;
    }
    const allowed = target.fields?.[group];
    if (!allowed) continue;
    for (const field of authoredFields(rule.groups, group)) {
      if (!allowed.includes(field))
        fields.push({
          source,
          group,
          field,
          reason: "field-not-applicable",
          message: `"${rule.target}" can't take ${group}.${field}.`,
        });
    }
  }
  return fields;
}

function fromApplicability(
  source: StylingSource,
  group: StyleRuleGroupKey,
  field: string | undefined,
  applicability: StylingApplicability,
): InactiveField[] {
  if (applicability.status === "applicable") return [];
  return [
    {
      source,
      group,
      ...(field ? { field } : {}),
      reason:
        applicability.status === "inapplicable"
          ? "context-inapplicable"
          : "context-limitation",
      message: applicability.reason,
    },
  ];
}

/** Predicate-governed fields: logical insets and logical sizes (P-2). */
function contextFieldInactivity(
  source: StylingSource,
  groups: StyleRuleGroups,
  node: EditorElementNode,
  parent: EditorElementNode | undefined,
): InactiveField[] {
  const fields: InactiveField[] = [];
  if (groups.position?.insetLogical !== undefined)
    fields.push(
      ...fromApplicability(
        source,
        "position",
        "insetLogical",
        evaluateContextCapability("logicalInsets", node, parent),
      ),
    );
  // BC-17.4: Free layout is physical (logical margins on a Free child; logical padding and borders on a Free container).
  for (const [present, group, field, capability] of [
    [groups.spacing?.marginLogical !== undefined, "spacing", "marginLogical", "logicalMargin"],
    [groups.spacing?.paddingLogical !== undefined, "spacing", "paddingLogical", "logicalPadding"],
    [groups.border?.borderLogical !== undefined, "border", "borderLogical", "logicalBorder"],
  ] as const) {
    if (present) fields.push(...fromApplicability(source, group, field, evaluateContextCapability(capability, node, parent)));
  }
  if (groups.logicalSize !== undefined)
    fields.push(
      ...fromApplicability(
        source,
        "logicalSize",
        undefined,
        evaluateContextCapability("logicalSize", node, parent),
      ),
    );
  return fields;
}

/** BC-17.7.B: line clamping only where it can't override a layout (typographyRules.lineClampApplicability). */
function lineClampInactivity(
  source: StylingSource,
  typography: StyleRuleGroups["typography"],
  node: EditorElementNode,
  target: StyleTargetId = "element",
): InactiveField[] {
  if (typography?.lineClamp === undefined) return [];
  return fromApplicability(
    source,
    "typography",
    "lineClamp",
    lineClampApplicability(node, target),
  );
}

/** Direction / writing mode and counter operations are Default-state only (editor limitations). */
function defaultStateOnlyInactivity(rule: StyleRule): InactiveField[] {
  const source: StylingSource = { kind: "rule", ruleId: rule.id };
  const fields: InactiveField[] = [];
  for (const field of authoredFields(rule.groups, "typography")) {
    if (DEFAULT_STATE_ONLY_TYPOGRAPHY_FIELDS.includes(field))
      fields.push({
        source,
        group: "typography",
        field,
        reason: "context-limitation",
        message: DIRECTION_STATE_LIMITATION,
      });
  }
  if (rule.groups.counters !== undefined)
    fields.push({
      source,
      group: "counters",
      reason: "context-limitation",
      message: COUNTER_STATE_LIMITATION,
    });
  return fields;
}

/** BC-17.7.E — why kept conditional layout data doesn't apply in the element's current context. */
export const CONDITIONAL_LAYOUT_REASONS = {
  flexDisplay:
    "Flex container settings apply while this element's Display (set in Default) is Flex. They are kept and apply again when it is.",
  gridDisplay:
    "Grid container settings apply while this element's Display (set in Default) is Grid. They are kept and apply again when it is.",
  freeContainer:
    "A Free-layout container places its children by their own geometry, so Flex and Grid settings don't apply. They are kept and apply again in Flow layout.",
  flexItem:
    "Flex item settings apply while the parent is a Flex container. They are kept and apply again when it is.",
  gridItem:
    "Grid item settings apply while the parent is a Grid container. They are kept and apply again when it is.",
  freeChildSize:
    "A Free-layout child's position and size are owned by its geometry, so a state's width, height and aspect ratio don't apply. They are kept and apply again outside Free layout.",
  freeContainerSize:
    "A Free-layout container keeps its children inside it with its Default size, so a state's width, height and aspect ratio don't apply. They are kept and apply again in Flow layout.",
} as const;

function conditionalLayoutInactivity(
  rule: StyleRule,
  node: EditorElementNode,
  parent: EditorElementNode | undefined,
): InactiveField[] {
  const source: StylingSource = { kind: "rule", ruleId: rule.id };
  const fields: InactiveField[] = [];
  const push = (group: StyleRuleGroupKey, message: string, field?: string) =>
    fields.push({ source, group, ...(field ? { field } : {}), reason: "context-inapplicable", message });
  const groups = rule.groups;
  const freeContainer = getLayoutMode(node) === "free";
  const parentLayout = parentLayoutOf(parent);
  if (groups.flowLayout) {
    const display = getFlowLayoutSettings(node).display;
    if (freeContainer) push("flowLayout", CONDITIONAL_LAYOUT_REASONS.freeContainer);
    else {
      if (groups.flowLayout.flex && display !== "flex")
        push("flowLayout", CONDITIONAL_LAYOUT_REASONS.flexDisplay, "flex");
      if (groups.flowLayout.grid && display !== "grid")
        push("flowLayout", CONDITIONAL_LAYOUT_REASONS.gridDisplay, "grid");
    }
  }
  if (groups.flexChild && parentLayout !== "flex")
    push("flexChild", CONDITIONAL_LAYOUT_REASONS.flexItem);
  if (groups.gridChild && parentLayout !== "grid")
    push("gridChild", CONDITIONAL_LAYOUT_REASONS.gridItem);
  const sizeReason =
    parentLayout === "free"
      ? CONDITIONAL_LAYOUT_REASONS.freeChildSize
      : freeContainer
        ? CONDITIONAL_LAYOUT_REASONS.freeContainerSize
        : undefined;
  if (sizeReason) {
    if (groups.size) push("size", sizeReason);
    if (groups.aspectRatio) push("aspectRatio", sizeReason);
  }
  return fields;
}

/**
 * A copy of the rule's groups with the inactive groups and fields removed
 * (inactive data stays stored, it just doesn't print). Shared by the compiler
 * and the Inspector's effective values (BC-17.7.E.1.1), so both see the same
 * active fields.
 */
export function activeRuleGroups(
  rule: StyleRule,
  inactive: InactiveStyling | undefined,
): StyleRuleGroups {
  const fields =
    inactive?.fields.filter(
      (field) =>
        field.source.kind === "rule" && field.source.ruleId === rule.id,
    ) ?? [];
  if (fields.length === 0) return rule.groups;
  const groups: Record<string, unknown> = { ...rule.groups };
  for (const field of fields) {
    if (field.field === undefined) {
      delete groups[field.group];
      continue;
    }
    const value = groups[field.group];
    if (typeof value === "object" && value !== null && !Array.isArray(value)) {
      const copy: Record<string, unknown> = { ...value };
      delete copy[field.field];
      groups[field.group] = copy;
    }
  }
  const result: StyleRuleGroups = {};
  for (const key of STYLE_RULE_GROUP_KEYS)
    if (groups[key] !== undefined)
      Object.assign(result, { [key]: groups[key] });
  return result;
}
