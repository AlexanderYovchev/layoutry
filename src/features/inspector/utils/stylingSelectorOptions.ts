import {
  conditionAuthorability,
  DEFERRED_STATE_ATOMS,
  describeCondition,
  STATE_LABELS,
  AUTHORABLE_PSEUDO_TARGETS,
  TARGET_LABELS,
  targetAuthorability,
} from "@/features/editor/commands/stateStylingCommands";
import {
  componentRootsAround,
  resolveAncestorScope,
} from "@/features/editor/rules/inactiveStyling";
import { COMPONENT_MARKER_LABELS } from "@/features/editor/types/accessibility";
import {
  ANCESTOR_ATOMS,
  getStylingCapabilities,
  profileAtoms,
  resolveStylingProfile,
} from "@/features/editor/rules/stylingRegistry";
import type { EditorElementNode } from "@/features/editor/types/document";
import {
  canonicalConditionKey,
  type AncestorScope,
  type StateAtom,
  type StyleCondition,
  type StyleTargetId,
  type StylingProfileId,
} from "@/features/editor/types/styleRules";
import { getElementDisplayName } from "@/features/editor/utils/elementDisplayName";

/**
 * BC-17.4 / BC-17.5 — the styling target and state selector options (O3,
 * O6, O11, N6; BC-17.1.3 Report 1 §7.3a–b), from the capability registry.
 *
 * Targets: only Element is authorable until pseudo-elements and parts land
 * (BC-17.6+); the registry's other targets stay registered, not offered.
 *
 * States, in the approved order: Default; the element's own atoms; its
 * curated compounds (N6 — never every combination); then ancestor states
 * per scope (parent, component, and the profiles of its actual
 * ancestors), each resolved against the current tree with only the atoms
 * that ancestor can be in. Deferred runtime atoms (open, expanded,
 * selected — BC-17.14) are never offered. For a multi-selection an option
 * is offered only when it is authorable on EVERY element (each element
 * resolves its own ancestor).
 */

export interface StylingOption {
  id: StyleTargetId;
  label: string;
  authorable: boolean;
}

export interface StateOption {
  /** canonicalConditionKey of the condition ("" = Default). */
  key: string;
  condition: StyleCondition;
  label: string;
  group: "default" | "state" | "compound" | "ancestor";
  /** Ancestor options: who it resolves to (one element), for the Inspector line. */
  resolvedName?: string;
  /** BC-17.5.2: Component-scope options — the resolved component's name ("Card", "Card (nearest)"). */
  componentName?: string;
}

/**
 * BC-17.5.2 — the user-facing name of a component root: its composition
 * identity ("Card", "Navbar"), else its element name for native roots
 * (form, label, dialog…). Never a raw marker key.
 */
export function componentRootName(root: EditorElementNode): string {
  return root.component
    ? COMPONENT_MARKER_LABELS[root.component]
    : getElementDisplayName(root);
}

/**
 * BC-17.6 — the targets every selected element offers: Element and the
 * eight pseudo-elements where the registry offers them AND their context
 * applies (targetAuthorability: first-line/first-letter need a block
 * container). Other registered targets (parts, structural, role groups)
 * are listed but not authorable yet.
 */
export function stylingTargetOptions(
  entries: readonly {
    node: EditorElementNode;
    ancestorsRootFirst: readonly EditorElementNode[];
  }[],
): StylingOption[] {
  const sets = entries.map(({ node }) => getStylingCapabilities(node)?.targets);
  if (sets.length === 0 || sets.some((targets) => targets === undefined))
    return [];
  const [first, ...rest] = sets;
  const shared = [...(first?.keys() ?? [])].filter((target) =>
    rest.every((targets) => targets?.has(target)),
  );
  return shared.map((target) => ({
    id: target,
    label: TARGET_LABELS[target] ?? target,
    authorable:
      target === "element" ||
      (AUTHORABLE_PSEUDO_TARGETS.has(target) &&
        entries.every(
          ({ node, ancestorsRootFirst }) =>
            targetAuthorability(node, ancestorsRootFirst.at(-1), target).ok,
        )),
  }));
}

export const DEFAULT_STATE_OPTION: StateOption = {
  key: "",
  condition: {},
  label: "Default",
  group: "default",
};

const PROFILE_LABELS: Partial<Record<StylingProfileId, string>> = {
  container: "Container",
  text: "Text",
  button: "Button",
  link: "Link",
  list: "List",
  "list-item": "List item",
  table: "Table",
  "table-row": "Table row",
  "table-cell": "Table cell",
  "table-section": "Table section",
  dialog: "Dialog",
  field: "Input",
  textarea: "Text area",
  select: "Select",
  "toggle-checkbox": "Checkbox",
  "toggle-radio": "Radio button",
};

function ancestorScopes(
  ancestorsRootFirst: readonly EditorElementNode[],
): AncestorScope[] {
  const scopes: AncestorScope[] = [{ kind: "parent" }, { kind: "component" }];
  const seen = new Set<StylingProfileId>();
  for (const ancestor of [...ancestorsRootFirst].reverse()) {
    if (ancestor.tag === "page") continue;
    const profile = resolveStylingProfile(ancestor);
    if (!profile || profile === "body" || seen.has(profile)) continue;
    seen.add(profile);
    scopes.push({ kind: "profile", profile });
  }
  return scopes;
}

function ancestorLabel(scope: AncestorScope, atom: StateAtom): string {
  const who =
    scope.kind === "parent"
      ? "Parent"
      : scope.kind === "component"
        ? "Component"
        : `${PROFILE_LABELS[scope.profile] ?? scope.profile} ancestor`;
  return `${who} ${STATE_LABELS[atom].toLowerCase()}`;
}

/** The state options for one element. */
function elementStateOptions(
  node: EditorElementNode,
  ancestorsRootFirst: readonly EditorElementNode[],
): StateOption[] {
  const target = getStylingCapabilities(node)?.targets.get("element");
  if (!target) return [DEFAULT_STATE_OPTION];
  const options: StateOption[] = [DEFAULT_STATE_OPTION];
  for (const atom of target.atoms) {
    if (DEFERRED_STATE_ATOMS.has(atom)) continue;
    const condition = { self: [atom] };
    if (!conditionAuthorability(node, ancestorsRootFirst, condition).ok)
      continue;
    options.push({
      key: canonicalConditionKey(condition),
      condition,
      label: describeCondition(condition),
      group: "state",
    });
  }
  for (const compound of target.compounds) {
    if (compound.some((atom) => DEFERRED_STATE_ATOMS.has(atom))) continue;
    const condition = { self: [...compound] };
    if (!conditionAuthorability(node, ancestorsRootFirst, condition).ok)
      continue;
    options.push({
      key: canonicalConditionKey(condition),
      condition,
      label: describeCondition(condition),
      group: "compound",
    });
  }
  for (const scope of ancestorScopes(ancestorsRootFirst)) {
    const resolved = resolveAncestorScope(scope, ancestorsRootFirst);
    const profile = resolved ? resolveStylingProfile(resolved) : undefined;
    if (!resolved || !profile) continue;
    for (const atom of ANCESTOR_ATOMS) {
      if (
        DEFERRED_STATE_ATOMS.has(atom) ||
        !profileAtoms(profile).includes(atom)
      )
        continue;
      const condition: StyleCondition = { ancestor: { scope, atom } };
      if (!conditionAuthorability(node, ancestorsRootFirst, condition).ok)
        continue;
      options.push({
        key: canonicalConditionKey(condition),
        condition,
        label: ancestorLabel(scope, atom),
        group: "ancestor",
        resolvedName: getElementDisplayName(resolved),
        ...(scope.kind === "component"
          ? {
              componentName: `${componentRootName(resolved)}${componentRootsAround(ancestorsRootFirst).length > 1 ? " (nearest)" : ""}`,
            }
          : {}),
      });
    }
  }
  return options;
}

/**
 * The state options every selected element offers. `ancestorsOf` returns
 * an element's ancestors, root first. Ancestor options keep the first
 * element's resolved name only when every element resolves to the same
 * ancestor; otherwise they say each element uses its own.
 */
export function stylingStateOptions(
  entries: readonly {
    node: EditorElementNode;
    ancestorsRootFirst: readonly EditorElementNode[];
  }[],
): StateOption[] {
  if (entries.length === 0) return [DEFAULT_STATE_OPTION];
  const lists = entries.map((entry) =>
    elementStateOptions(entry.node, entry.ancestorsRootFirst),
  );
  const [first, ...rest] = lists;
  return first
    .filter((option) =>
      rest.every((list) => list.some((other) => other.key === option.key)),
    )
    .map((option) => {
      if (option.group !== "ancestor") return option;
      const others = rest.map((list) =>
        list.find((other) => other.key === option.key),
      );
      const names = new Set([
        option.resolvedName,
        ...others.map((other) => other?.resolvedName),
      ]);
      const resolved =
        names.size === 1
          ? option
          : { ...option, resolvedName: "each element's own" };
      if (option.componentName === undefined) return resolved;
      // BC-17.5.2: "Component hover — Card"; "— each element's own" when the selection resolves to different components.
      const components = new Set([
        option.componentName,
        ...others.map((other) => other?.componentName),
      ]);
      return {
        ...resolved,
        label: `${option.label} — ${components.size === 1 ? option.componentName : "each element's own"}`,
      };
    });
}
