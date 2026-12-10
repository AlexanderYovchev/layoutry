import { setAspectRatio } from "@/features/editor/commands/aspectRatioCommands";
import { setElementDimensions } from "@/features/editor/commands/documentCommands";
import { setMediaFitSettings } from "@/features/editor/commands/mediaFitCommands";
import { applySectionSettings } from "@/features/editor/commands/sectionSettingsCommands";
import { setElementShape } from "@/features/editor/commands/shapeCommands";
import { setSizeConstraints } from "@/features/editor/commands/sizeConstraintsCommands";
import {
  setSvgFill,
  setSvgStroke,
} from "@/features/editor/commands/svgCommands";
import type { EditorElementNode } from "@/features/editor/types/document";
import { getLayoutMode } from "@/features/editor/types/layout";
import type { StyleGroupKey } from "@/features/editor/types/styleClipboard";
import {
  findNodeById,
  findParentId,
} from "@/features/editor/utils/findNodeById";
import { isStructurallyEqual } from "@/features/editor/utils/isStructurallyEqual";
import {
  conditionGroups,
  withConditionGroups,
} from "@/features/editor/commands/stateStylingCommands";
import {
  canonicalConditionKey,
  isDefaultCondition,
  STYLE_RULE_GROUP_KEYS,
  type StyleCondition,
  type StyleRuleGroupKey,
  type StyleRuleGroups,
  type StyleTargetId,
} from "@/features/editor/types/styleRules";

/**
 * BC-17.4 — the shared reset levels (BC-17.1.3 Report 1 §4.7, §7.3e) for
 * the unified Inspector: a category (one or more CSS groups) and "all
 * styling". Field resets stay where they are (each control's own reset).
 * At BC-17.4 only the Element target and Default state are authorable, so
 * the "current state" and "current target" levels differ from a category
 * reset only by the rules they also remove; resetStyling takes the scope
 * so later checkpoints add their levels here without a new mechanism.
 *
 * Every group is cleared through the command its Inspector section writes
 * through, so per-element rules still apply (a Free container's padding
 * reset re-normalizes its children; a Free child's geometry is never
 * touched). What a reset never touches, by contract:
 * - content, accessibility, interactions, component semantics, HTML dir,
 *   protection (none of them is a CSS group);
 * - document assets (counter definitions stay, even when unreferenced);
 * - structural layout choices BC-05 made non-resettable: the layout mode
 *   (Flow/Free), the Flow display mode (block/Flex/Grid), Resize contents,
 *   and a Free child's own geometry;
 * - editor-only preferences (resize proportions lock).
 */

type Clearer = (
  root: EditorElementNode,
  id: string,
  node: EditorElementNode,
  isFreeChild: boolean,
) => EditorElementNode;

const section = applySectionSettings;

const CLEARERS: Record<StyleGroupKey, Clearer> = {
  typography: (root, id) => section(root, [id], "typography", undefined),
  background: (root, id) => section(root, [id], "background", undefined),
  border: (root, id) => section(root, [id], "border", undefined),
  borderRadius: (root, id) => section(root, [id], "borderRadius", undefined),
  shape: (root, id) => setElementShape(root, id, "none"),
  boxShadow: (root, id) => section(root, [id], "boxShadow", undefined),
  filters: (root, id) => section(root, [id], "filters", undefined),
  transition: (root, id) => section(root, [id], "transition", undefined),
  transform: (root, id) => section(root, [id], "transform", undefined),
  display: (root, id) => section(root, [id], "display", undefined),
  position: (root, id, _node, isFreeChild) =>
    isFreeChild ? root : section(root, [id], "position", undefined),
  spacing: (root, id) => {
    let next = section(root, [id], "margin", undefined);
    next = section(next, [id], "padding", undefined);
    next = section(next, [id], "marginLogical", undefined);
    return section(next, [id], "paddingLogical", undefined);
  },
  size: (root, id, _node, isFreeChild) => {
    let next = isFreeChild ? root : setElementDimensions(root, id, undefined);
    next = setSizeConstraints(next, id, undefined);
    next = setAspectRatio(next, id, undefined);
    return section(next, [id], "logicalSize", undefined);
  },
  mediaFit: (root, id) => setMediaFitSettings(root, id, undefined),
  svgPaint: (root, id) =>
    setSvgStroke(setSvgFill(root, id, undefined), id, undefined),
  // The Flow display mode and the layout mode are structural (BC-05): only
  // the Flex/Grid container settings return to their defaults.
  layout: (root, id, node) => {
    if (getLayoutMode(node) === "free" || !node.flowLayout) return root;
    if (
      node.flowLayout.flex === undefined &&
      node.flowLayout.grid === undefined
    )
      return root;
    return replaceOwn(root, id, (own) => ({
      ...own,
      flowLayout: { display: node.flowLayout?.display ?? "block" },
    }));
  },
  flexChild: (root, id) => section(root, [id], "flexChild", undefined),
  gridChild: (root, id) => section(root, [id], "gridChild", undefined),
  counters: (root, id) => section(root, [id], "counters", undefined),
  outline: (root, id) => section(root, [id], "outline", undefined),
};

function replaceOwn(
  root: EditorElementNode,
  id: string,
  update: (node: EditorElementNode) => EditorElementNode,
): EditorElementNode {
  if (root.id === id) return update(root);
  if (!root.children) return root;
  let changed = false;
  const children = root.children.map((child) => {
    const next = replaceOwn(child, id, update);
    if (next !== child) changed = true;
    return next;
  });
  return changed ? { ...root, children } : root;
}

function resetGroupsOnNode(
  root: EditorElementNode,
  id: string,
  groups: readonly StyleGroupKey[],
): EditorElementNode {
  let next = root;
  for (const group of groups) {
    const node = findNodeById(next, id);
    if (!node) return root;
    const parentId = findParentId(next, id);
    const parent = parentId ? findNodeById(next, parentId) : undefined;
    const isFreeChild =
      parent !== undefined && getLayoutMode(parent) === "free";
    next = CLEARERS[group](next, id, node, isFreeChild);
  }
  return next;
}

export type StylingResetScope =
  /** One Inspector category: its CSS groups for the Element target (or, BC-17.6, a pseudo target), in Default or (BC-17.5) in one state. */
  | {
      kind: "groups";
      groups: readonly StyleGroupKey[];
      condition?: StyleCondition | null;
      target?: StyleTargetId;
    }
  /** BC-17.5: everything authored for one state (its rule); Default and other states are kept. BC-17.6: of one target (its content too). */
  | { kind: "state"; condition: StyleCondition; target?: StyleTargetId }
  /** BC-17.5: the Element target — its Default styling and every Element rule; BC-17.6: or one pseudo target — every rule of it (other targets' rules are kept). */
  | { kind: "target"; target: StyleTargetId }
  /** BC-17.6: the generated content of one (target, condition) rule only; its styling stays. */
  | {
      kind: "content";
      target: StyleTargetId;
      condition?: StyleCondition | null;
    }
  /** Everything: every base group, the outline group, and every style rule (active and inactive). */
  | { kind: "all" };

/** The StyleRule groups each CSS-clipboard group holds (BC-17.7.E: Size, content layout and Flex/Grid item included; SVG paint has none). */
export const RULE_GROUPS_OF: Partial<
  Record<StyleGroupKey, readonly StyleRuleGroupKey[]>
> = {
  typography: ["typography"],
  background: ["background"],
  border: ["border"],
  borderRadius: ["borderRadius"],
  shape: ["shape"],
  boxShadow: ["boxShadow"],
  filters: ["filters"],
  transition: ["transition"],
  transform: ["transform"],
  display: ["display"],
  position: ["position"],
  spacing: ["spacing"],
  size: ["size", "aspectRatio", "sizeConstraints", "logicalSize"],
  layout: ["flowLayout"],
  flexChild: ["flexChild"],
  gridChild: ["gridChild"],
  mediaFit: ["mediaFit"],
  counters: ["counters"],
  outline: ["outline"],
};

/** Every CSS group the Inspector authors (the clipboard registry's keys). */
export const ALL_STYLE_GROUPS: readonly StyleGroupKey[] = [
  "size",
  "flexChild",
  "gridChild",
  "mediaFit",
  "svgPaint",
  "typography",
  "background",
  "border",
  "borderRadius",
  "shape",
  "boxShadow",
  "filters",
  "transition",
  "transform",
  "display",
  "position",
  "spacing",
  "layout",
  "counters",
  "outline",
];

/**
 * The reset applied to every element in `ids`; the same document when
 * nothing changes (so no empty Undo step). All elements are reset in one
 * write: the store records it as one history entry, guarded atomically.
 */
export function resetStyling(
  document: EditorElementNode,
  ids: readonly string[],
  scope: StylingResetScope,
): EditorElementNode {
  let next = document;
  // BC-17.6: one pseudo target, or its generated content only.
  if (scope.kind === "target" && scope.target !== "element") {
    const target = scope.target;
    for (const id of new Set(ids)) {
      if (id === document.id) continue;
      next = replaceOwn(next, id, (node) => {
        const rules = (node.styleRules ?? []).filter(
          (rule) => rule.target !== target,
        );
        if (rules.length === (node.styleRules ?? []).length) return node;
        const own = { ...node };
        if (rules.length > 0) own.styleRules = rules;
        else delete own.styleRules;
        return own;
      });
    }
    return isStructurallyEqual(next, document) ? document : next;
  }
  if (scope.kind === "content") {
    const key = canonicalConditionKey(scope.condition ?? {});
    for (const id of new Set(ids)) {
      if (id === document.id) continue;
      next = replaceOwn(next, id, (node) => {
        const rules = node.styleRules ?? [];
        const index = rules.findIndex(
          (rule) =>
            rule.target === scope.target &&
            canonicalConditionKey(rule.condition) === key &&
            rule.content !== undefined,
        );
        if (index < 0) return node;
        const { content: _removed, ...rest } = rules[index];
        void _removed;
        const kept =
          Object.keys(rest.groups).length > 0
            ? rules.map((rule, at) => (at === index ? rest : rule))
            : rules.filter((_rule, at) => at !== index);
        const own = { ...node };
        if (kept.length > 0) own.styleRules = kept;
        else delete own.styleRules;
        return own;
      });
    }
    return isStructurallyEqual(next, document) ? document : next;
  }
  // BC-17.5: a category or a whole state, inside one state's rule only (BC-17.6: of the scope's target).
  const condition =
    scope.kind === "state"
      ? scope.condition
      : scope.kind === "groups"
        ? scope.condition
        : null;
  const target: StyleTargetId =
    (scope.kind === "state" || scope.kind === "groups"
      ? scope.target
      : undefined) ?? "element";
  if ((condition && !isDefaultCondition(condition)) || target !== "element") {
    const ruleCondition = condition ?? {};
    for (const id of new Set(ids)) {
      if (id === document.id) continue;
      next = replaceOwn(next, id, (node) => {
        const current = conditionGroups(node, ruleCondition, target);
        if (scope.kind === "state") {
          // The whole (target, condition) rule goes, its generated content too.
          const key = canonicalConditionKey(ruleCondition);
          const rules = (node.styleRules ?? []).filter(
            (rule) =>
              !(
                rule.target === target &&
                canonicalConditionKey(rule.condition) === key
              ),
          );
          if (rules.length === (node.styleRules ?? []).length) return node;
          const own = { ...node };
          if (rules.length > 0) own.styleRules = rules;
          else delete own.styleRules;
          return own;
        }
        const remove = new Set(
          scope.kind === "groups"
            ? scope.groups.flatMap((group) => RULE_GROUPS_OF[group] ?? [])
            : [],
        );
        const kept: StyleRuleGroups = {};
        for (const key of STYLE_RULE_GROUP_KEYS)
          if (current[key] !== undefined && !remove.has(key))
            Object.assign(kept, { [key]: current[key] });
        return withConditionGroups(
          node,
          ruleCondition,
          kept,
          new Set(),
          target,
        );
      });
    }
    return isStructurallyEqual(next, document) ? document : next;
  }
  const groups = scope.kind === "groups" ? scope.groups : ALL_STYLE_GROUPS;
  for (const id of new Set(ids)) {
    if (id === document.id) continue;
    next = resetGroupsOnNode(next, id, groups);
    if (scope.kind === "target")
      next = replaceOwn(next, id, (node) => {
        const rules = (node.styleRules ?? []).filter(
          (rule) => rule.target !== "element",
        );
        if (
          rules.length === (node.styleRules ?? []).length &&
          node.outline === undefined
        )
          return node;
        const own = { ...node };
        if (rules.length > 0) own.styleRules = rules;
        else delete own.styleRules;
        delete own.outline;
        return own;
      });
    if (scope.kind === "all")
      next = replaceOwn(next, id, (node) => {
        if (node.styleRules === undefined && node.outline === undefined)
          return node;
        const own = { ...node };
        delete own.styleRules;
        delete own.outline;
        return own;
      });
  }
  // Several commands return a new object even for an identical value; a
  // Free container's padding reset can also move its children. Compare
  // the whole result so a no-op never becomes an empty Undo step.
  return isStructurallyEqual(next, document) ? document : next;
}
