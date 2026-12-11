import type { CSSProperties } from "react";
import type { ElementStyleContext } from "@/features/canvas/types/elementStyleRecipe";
import {
  changesGridItemAlignment,
  conditionalGeometryStyle,
  hasConditionalGeometry,
  layeredRecipe,
  layerGeometryStyle,
  logicalSizesAfterPhysical,
  type GeometryLayer,
  type GeometryStyle,
} from "@/features/canvas/styling/conditionalGeometryDeclarations";
import {
  layerFields,
  mergedLogicalSizes,
  resolveGeometryCascade,
  slotStyleOf,
  type ResolutionLayer,
} from "@/features/canvas/styling/geometryCascadeResolution";
import { STRETCH_DECLARATION_VALUES, STRETCH_SIZING_PROPERTIES } from "@/features/editor/types/sizing";
import { keyframeRefsOf } from "@/features/canvas/styling/keyframes";
import { escapeCssString } from "@/features/canvas/styling/cssEscape";
import { validateCssDeclarationValue } from "@/features/canvas/styling/cssValueSafety";
import {
  contentValue,
  foundationDeclarations,
  physicalGroupStyle,
  type GeneratedDeclaration,
  type GroupDeclarationContext,
} from "@/features/canvas/styling/groupDeclarations";
import {
  hasInnerMediaElement,
  resolveNodeStyleRecipe,
} from "@/features/canvas/styling/resolveNodeStyleRecipe";
import { serializeStyleObject } from "@/features/canvas/styling/serializeStyleObject";
import {
  bridgeDeclarations,
  lineClampDeclarations,
  typographyExtensionDeclarations,
} from "@/features/canvas/styling/typographyDeclarations";
import {
  lineClampPlan,
  type LineClampCombination,
} from "@/features/canvas/styling/lineClampCascade";
import { resolveTypographyStyle } from "@/features/canvas/utils/resolveTypographyStyle";
import {
  isTypographyBridgeContainer,
  lineClampApplicability,
} from "@/features/editor/rules/typographyRules";
import type { DisplaySettings } from "@/features/editor/types/display";
import {
  atomSelector,
  conditionBucket,
  orderedRules,
} from "@/features/canvas/styling/stateSelectors";
import {
  STYLE_BUCKET,
  type NodeStyleIR,
  type StyleDiagnostic,
  type StyleExclusion,
  type StyleIrRule,
  type StyleSelector,
  type StyleSurface,
} from "@/features/canvas/styling/styleIr";
import type { CssDeclaration } from "@/features/canvas/types/documentDefaultStyle";
import {
  DOCUMENT_DEFAULT_STYLE_IDS,
  getDocumentDefaultStyle,
  type DocumentDefaultStyleId,
} from "@/features/canvas/utils/documentDefaultStyles";
import { elementPositionStyle } from "@/features/canvas/utils/elementDimensionsStyle";
import { resolveMediaFitStyle } from "@/features/canvas/utils/resolveMediaFitStyle";
import {
  activeRuleGroups,
  computeInactiveStyling,
  resolveAncestorScope,
  type InactiveStyling,
} from "@/features/editor/rules/inactiveStyling";
import { evaluateContextCapability } from "@/features/editor/rules/stylingContextPredicates";
import { counterOperationRefs } from "@/features/editor/types/counters";
import type { EditorElementNode } from "@/features/editor/types/document";
import type { LogicalSizeSettings } from "@/features/editor/types/logicalProperties";
import {
  parentGridItemAlignmentOf,
  type FlowDisplayMode,
} from "@/features/editor/types/flowLayout";
import type { ContainerLayoutMode } from "@/features/editor/types/layout";
import {
  getPaginationParts,
  isPaginationNode,
} from "@/features/editor/types/pagination";
import { getProgressVariant } from "@/features/editor/types/progress";
import {
  canonicalConditionKey,
  isDefaultCondition,
  styleTargetKind,
  type StyleCondition,
  type StyleRule,
  type StyleTargetId,
} from "@/features/editor/types/styleRules";

/*
 * BC-17.3 — the shared, pure stylesheet compiler (BC-17.1.3 Report 1 §8).
 * One function turns one authored node into its NodeStyleIR for any
 * surface. It reuses the existing style recipes and resolvers unchanged
 * (the base styling, exactly as the Canvas and export always composed it)
 * and adds the BC-17.2 rules and foundation fields. No DOM, no React, no
 * store: equal input gives equal output.
 */

export interface CompileNodeStyleInput {
  node: EditorElementNode;
  /** The document root to the node's parent, root first. */
  ancestors: readonly EditorElementNode[];
  parentLayoutMode: ContainerLayoutMode;
  parentFlowDisplay: FlowDisplayMode;
  surface: StyleSurface;
  nodeClass: string;
  innerClass?: string;
  /** The generated class of another node (role-group members, ancestor scopes); undefined when it has none. */
  classFor: (nodeId: string) => string | undefined;
  /** Document counter definition id → printed identifier. */
  counterIdentifiers: ReadonlyMap<string, string>;
  /** Design/Preview print the default presentations into the node's own order-0 rule; the export prints shared rules instead. */
  includeDefaults: boolean;
  /** Export URL policy for background images (checks, packaging, diagnostics); others keep the URL as written. */
  resolveUrl?: (
    nodeId: string,
    property: string,
    url: string,
  ) => string | undefined;
  /** Receives every diagnostic as it happens (the export reports them in order); they are also collected in the IR. */
  onDiagnostic?: (diagnostic: StyleDiagnostic) => void;
  /** Compile only the base styling or only the rules (the export builds the base while walking, the rules once every class exists). */
  only?: "base" | "rules";
}

const CSS_URL_VALUE = /^url\(("(?:[^"\\]|\\[\s\S])*")\)$/;

/**
 * Converts a style object into validated declarations (the export's
 * EXPORT-1.2 rules, now shared): React's value serialization, the
 * structural injection check, colour and font-family validation, and
 * url() re-serialized with CSS string escaping. A value that fails is
 * dropped with a diagnostic — which is also what a browser does with an
 * inline value it can't parse.
 */
export function validatedDeclarations(
  nodeId: string,
  style: CSSProperties,
  report: (diagnostic: StyleDiagnostic) => void,
  resolveUrl?: CompileNodeStyleInput["resolveUrl"],
): GeneratedDeclaration[] {
  const declarations: GeneratedDeclaration[] = [];
  for (const [property, value] of serializeStyleObject(style)) {
    if (property === "background-image" && value.startsWith("url(")) {
      // resolveBackgroundStyle writes url(<JSON string>); re-check the URL
      // and re-serialize it with CSS (not JSON) string escaping.
      const match = CSS_URL_VALUE.exec(value);
      let raw: unknown;
      try {
        raw = match ? JSON.parse(match[1]) : undefined;
      } catch {
        raw = undefined;
      }
      if (typeof raw !== "string") {
        report({
          nodeId,
          severity: "warning",
          code: "invalid-css-value",
          message:
            "The background image value could not be read, so it was not exported.",
          property,
        });
        continue;
      }
      const url = resolveUrl ? resolveUrl(nodeId, property, raw) : raw;
      if (url !== undefined)
        declarations.push([property, `url(${escapeCssString(url)})`, true]);
      continue;
    }
    const check = validateCssDeclarationValue(property, value);
    if (check.ok) declarations.push([property, value]);
    else
      report({
        nodeId,
        severity: "warning",
        code: check.code,
        message: check.message,
        property,
      });
  }
  return declarations;
}

export function plain(
  declarations: readonly GeneratedDeclaration[],
): CssDeclaration[] {
  return declarations.map(([property, value]) => [property, value]);
}

export function validatedFoundation(
  nodeId: string,
  declarations: readonly GeneratedDeclaration[],
  report: (diagnostic: StyleDiagnostic) => void,
): GeneratedDeclaration[] {
  const out: GeneratedDeclaration[] = [];
  for (const declaration of declarations) {
    if (declaration.length === 3) {
      out.push(declaration);
      continue;
    }
    const check = validateCssDeclarationValue(declaration[0], declaration[1]);
    if (check.ok) out.push(declaration);
    else
      report({
        nodeId,
        severity: "warning",
        code: check.code,
        message: check.message,
        property: declaration[0],
      });
  }
  return out;
}

/**
 * BC-17.6 (Report 1 §5.6), corrected in BC-17.6.1 (QA-04): a block whose
 * ::first-letter floats contains it (display: flow-root), so a tall drop cap
 * never escapes a short paragraph. Containment follows the float's OWN
 * condition: a Default float contains in the base declarations; a float
 * authored only in a state (Hover, Parent hover…) contains only while that
 * state matches (a companion element rule with the same condition, emitted
 * by compileRules) — an inactive condition never changes the paragraph's
 * layout. Only when the element's own display is block (or the default) and
 * no element rule of the same condition authors a display (an authored
 * display is never overridden); ::first-letter applies only to block
 * containers, so its context check decides the rest. One compiler, so
 * Design, Preview and Export agree.
 */
function dropCapContainmentAllowed(
  node: EditorElementNode,
  condition: StyleCondition,
): boolean {
  const display = node.display?.display;
  if (display !== undefined && display !== "block") return false;
  if (isDefaultCondition(condition)) return true;
  const key = canonicalConditionKey(condition);
  return !(node.styleRules ?? []).some(
    (rule) =>
      rule.target === "element" &&
      rule.groups.display?.display !== undefined &&
      canonicalConditionKey(rule.condition) === key,
  );
}

/** The Default containment (base declarations): a Default ::first-letter rule with a float. */
function needsDropCapContainment(
  node: EditorElementNode,
  parent: EditorElementNode | undefined,
): boolean {
  if (!dropCapContainmentAllowed(node, {})) return false;
  if (
    !(node.styleRules ?? []).some(
      (rule) =>
        rule.target === "first-letter" &&
        isDefaultCondition(rule.condition) &&
        rule.groups.display?.float !== undefined,
    )
  )
    return false;
  return (
    evaluateContextCapability("firstLetter", node, parent).status ===
    "applicable"
  );
}

function hasAuthoredOverflow(display: DisplaySettings | undefined): boolean {
  return (
    display?.overflow !== undefined ||
    display?.overflowX !== undefined ||
    display?.overflowY !== undefined
  );
}

function hasFoundationData(node: EditorElementNode): boolean {
  return (
    node.styleRules !== undefined ||
    node.logicalSize !== undefined ||
    node.position?.insetLogical !== undefined ||
    node.outline !== undefined ||
    node.counters !== undefined ||
    node.spacing?.marginLogical !== undefined ||
    node.spacing?.paddingLogical !== undefined ||
    node.border?.borderLogical !== undefined ||
    node.borderRadius?.radiusLogical !== undefined ||
    node.typography?.direction !== undefined ||
    node.typography?.unicodeBidi !== undefined ||
    node.typography?.writingMode !== undefined ||
    node.typography?.textOrientation !== undefined
  );
}

/** The node's default presentations as one order-0 declaration list (table order: a later entry wins), plus @media and ::backdrop parts. */
function defaultRules(
  nodeClass: string,
  defaults: readonly DocumentDefaultStyleId[],
): StyleIrRule[] {
  if (defaults.length === 0) return [];
  const used = new Set(defaults);
  const ordered = DOCUMENT_DEFAULT_STYLE_IDS.filter((id) => used.has(id));
  const selector: StyleSelector = { subject: nodeClass, where: true };
  const rules: StyleIrRule[] = [
    {
      bucket: STYLE_BUCKET.defaults,
      tier: 1,
      selector,
      declarations: ordered.flatMap((id) => [
        ...getDocumentDefaultStyle(id).declarations,
      ]),
    },
  ];
  for (const id of ordered) {
    const entry = getDocumentDefaultStyle(id);
    if (entry.media)
      rules.push({
        bucket: STYLE_BUCKET.defaults,
        tier: 1,
        selector,
        media: entry.media.query,
        declarations: [...entry.media.declarations],
      });
    if (entry.backdrop)
      rules.push({
        bucket: STYLE_BUCKET.defaults,
        tier: 1,
        selector: { ...selector, pseudoElement: "::backdrop" },
        declarations: [...entry.backdrop],
      });
  }
  return rules;
}

const PSEUDO_ELEMENTS: Partial<Record<StyleTargetId, string>> = {
  before: "::before",
  after: "::after",
  placeholder: "::placeholder",
  marker: "::marker",
  selection: "::selection",
  backdrop: "::backdrop",
  "first-line": "::first-line",
  "first-letter": "::first-letter",
};

/** Native vendor parts: one rule per vendor selector (an unknown selector would invalidate a selector list). */
const VENDOR_PARTS: Partial<Record<StyleTargetId, readonly (string | null)[]>> =
  {
    // Gecko has no track pseudo-element: its track is the element box itself (null).
    "progress.track": [null, "::-webkit-progress-bar"],
    "progress.fill": ["::-webkit-progress-value", "::-moz-progress-bar"],
    scrollbar: ["::-webkit-scrollbar"],
    "scrollbar.thumb": ["::-webkit-scrollbar-thumb"],
    "scrollbar.track": ["::-webkit-scrollbar-track"],
    "search.cancel": ["::-webkit-search-cancel-button"],
    "number.spin": [
      "::-webkit-inner-spin-button",
      "::-webkit-outer-spin-button",
    ],
  };

const STRUCTURAL_CHAINS: Partial<Record<StyleTargetId, readonly string[]>> = {
  "list.first": [":first-child"],
  "list.last": [":last-child"],
  "group.first": [":first-child"],
  "group.last": [":last-child"],
  "table.headerRow": ["thead", "tr"],
  "table.bodyRow": ["tbody", "tr"],
  "table.altRow": ["tbody", "tr:nth-child(even)"],
  "table.cell": [":is(thead, tbody, tfoot)", "tr", "td"],
  "table.headerCell": [":is(thead, tbody, tfoot)", "tr", "th"],
  "table.caption": ["caption"],
};

interface TargetSelector {
  chain?: readonly string[];
  pseudoElement?: string;
  conditions?: readonly string[];
  /** Extra declarations a vendor part needs on the element itself (appearance: none). */
  tier: 0 | 1;
}

/** The selectors a rule's target compiles to, or a reason it can't render yet. */
function targetSelectors(
  target: StyleTargetId,
  node: EditorElementNode,
  input: CompileNodeStyleInput,
): TargetSelector[] | string {
  if (target === "element") return [{ tier: 1 }];
  const pseudo = PSEUDO_ELEMENTS[target];
  if (pseudo) return [{ pseudoElement: pseudo, tier: 1 }];
  const vendor = VENDOR_PARTS[target];
  if (vendor)
    return vendor.map((pseudoElement) =>
      pseudoElement === null ? { tier: 1 } : { pseudoElement, tier: 1 },
    );
  const chain = STRUCTURAL_CHAINS[target];
  // BC-17.3.1 QA-1: a structural rule is the owner styling its DESCENDANTS,
  // like a role group, so it takes the role-group tier: the target's own
  // rules of the same bucket always come later and win, on every surface.
  if (chain) return [{ chain, tier: 0 }];
  if (styleTargetKind(target) === "role-group") {
    if (!isPaginationNode(node))
      return "it needs its component, which is not available yet";
    const parts = getPaginationParts(node);
    const ids = (() => {
      switch (target) {
        case "pagination.page":
        case "pagination.current":
          return parts.pages.map((page) => page.id);
        case "pagination.prevNext":
        case "pagination.disabled":
          return [parts.controls.previous?.id, parts.controls.next?.id].filter(
            (id): id is string => id !== undefined,
          );
        case "pagination.ellipsis":
          return [...parts.roleById]
            .filter(([, role]) => role === "ellipsis")
            .map(([id]) => id);
        default:
          return [];
      }
    })();
    const members = ids
      .map((id) => input.classFor(id))
      .filter((name): name is string => name !== undefined);
    if (members.length === 0) return [];
    const conditions =
      target === "pagination.current"
        ? ['[aria-current="page"]']
        : target === "pagination.disabled"
          ? ['[aria-disabled="true"]']
          : [];
    return [
      {
        chain: [`:is(${members.map((name) => `.${name}`).join(", ")})`],
        conditions,
        tier: 0,
      },
    ];
  }
  return "its part is rendered from a later checkpoint (BC-17.12/17.13)";
}


/** B1-QA-01: the element's line-clamp plan (none for an element that can't clamp). */
function clampPlanOf(node: EditorElementNode): LineClampCombination[] {
  // BC-17.7.B.2 (B2-OD-1): the element and its ::before / ::after generated boxes.
  return (["element", "before", "after"] as const).flatMap((target) =>
    lineClampApplicability(node, target).status === "applicable"
      ? lineClampPlan(node, target)
      : [],
  );
}

/** One combination's clamp sequence (overflow left to its clamp source when that source authors one). */
function combinationDeclarations(
  node: EditorElementNode,
  combination: LineClampCombination,
  report: (diagnostic: StyleDiagnostic) => void,
): CssDeclaration[] {
  return plain(
    validatedFoundation(
      node.id,
      lineClampDeclarations(
        { lineClamp: combination.lineClamp },
        hasAuthoredOverflow(
          combination.source === null
            ? node.display
            : combination.source.groups.display,
        ),
      ),
      report,
    ),
  );
}

function compileRules(
  input: CompileNodeStyleInput,
  groupContext: GroupDeclarationContext,
  recipeContext: ElementStyleContext,
  inactive: InactiveStyling | undefined,
  report: (diagnostic: StyleDiagnostic) => void,
): StyleIrRule[] {
  const { node } = input;
  // BC-17.7.E: the Default recipe a conditional sizing/layout rule is compared with (once per node, only when needed).
  let defaultRecipeStyle: CSSProperties | undefined;
  const defaultStyle = () =>
    (defaultRecipeStyle ??= resolveNodeStyleRecipe(node, recipeContext).style);
  const rules: StyleIrRule[] = [];
  const inactiveRules = new Set(inactive?.rules.map((entry) => entry.ruleId));
  // BC-17.7.B (OD-3, QA-02): the Default container typography bridge. Emitted in
  // the rules phase so the export (which compiles rules separately) gets it too.
  if (isTypographyBridgeContainer(node)) {
    const bridge = bridgeDeclarations(node.typography);
    if (bridge.length > 0)
      rules.push({
        bucket: STYLE_BUCKET.bridge,
        tier: 1,
        selector: { subject: input.nodeClass, descendants: true },
        declarations: bridge,
      });
  }
  const element = {
    tag: node.tag,
    customProgress:
      node.tag === "progress" && getProgressVariant(node) === "custom",
  };
  // BC-17.7.B.1 (B-QA-02): a rule's state as an exclusion (null: not compiled, so nothing to exclude).
  const exclusionOf = (rule: StyleRule): StyleExclusion | null => {
    if (inactiveRules.has(rule.id)) return null;
    const conditions = (rule.condition.self ?? []).map((atom) =>
      atomSelector(atom, input.surface, element),
    );
    if (!rule.condition.ancestor) return { conditions };
    const resolved = resolveAncestorScope(
      rule.condition.ancestor.scope,
      input.ancestors,
    );
    const className = resolved ? input.classFor(resolved.id) : undefined;
    if (!resolved || !className) return null;
    return {
      conditions,
      ancestor: {
        className,
        condition: atomSelector(rule.condition.ancestor.atom, input.surface, {
          tag: resolved.tag,
          customProgress:
            resolved.tag === "progress" &&
            getProgressVariant(resolved) === "custom",
        }),
      },
    };
  };
  // BC-17.7.B.1.1 (B1-QA-01): the clamp follows the winning display (lineClampPlan).
  const clampPlan = clampPlanOf(node);
  const compiled = (rule: StyleRule | null) =>
    rule === null || exclusionOf(rule) !== null;
  const pushCombination = (combination: LineClampCombination) => {
    if (!compiled(combination.carrier) || !compiled(combination.source)) return;
    // A pseudo-element's generated box: its own selector; not rendered here → nothing.
    let pseudoElement: string | undefined;
    if (combination.target !== "element") {
      const targets = targetSelectors(combination.target, node, input);
      if (typeof targets === "string") return;
      pseudoElement = targets[0]?.pseudoElement;
      if (pseudoElement === undefined) return;
    }
    // A source that always matches (Default, a pseudo-element's Default rule) adds no gate.
    const states = [combination.carrier, combination.source].filter(
      (rule, index, all): rule is StyleRule =>
        rule !== null &&
        !isDefaultCondition(rule.condition) &&
        all.indexOf(rule) === index,
    );
    const requires = states
      .map(exclusionOf)
      .filter((state): state is StyleExclusion => state !== null);
    const exclusions = combination.guards
      .map(exclusionOf)
      .filter((state): state is StyleExclusion => state !== null);
    const declarations = combinationDeclarations(node, combination, report);
    if (declarations.length > 0)
      rules.push({
        bucket:
          combination.after === null
            ? STYLE_BUCKET.base
            : conditionBucket(combination.after.condition),
        tier: 1,
        selector: {
          subject: input.nodeClass,
          ...(requires.length > 0 ? { requires } : {}),
          ...(exclusions.length > 0 ? { exclusions } : {}),
          ...(pseudoElement ? { pseudoElement } : {}),
        },
        declarations,
      });
  };
  // Combinations printed after Default's own rule (a separate rule: Default's own clamp, with guards).
  for (const combination of clampPlan)
    if (combination.after === null && !combination.inline)
      pushCombination(combination);
  // BC-17.7.E.1.1 (E1-QA-01 / E1-QA-04): every rule (and parent Grid rule) whose fields a geometry property reads,
  // in cascade order — the parent Grid's item-alignment states first (they reach this element's fill), then its
  // own rules — resolved exactly once all are printed (geometryCascadeResolution).
  const resolutionLayers: ResolutionLayer[] = [];
  const parent = input.ancestors.at(-1);
  // E-QA-01 physical / logical: the Default logical sizes (where they apply), and their re-print after a physical size.
  const defaultLogical =
    evaluateContextCapability("logicalSize", node, parent).status === "applicable" ? node.logicalSize : undefined;
  const logicalDeclarations = (settings: LogicalSizeSettings | undefined, sink = report) =>
    settings
      ? validatedFoundation(
          node.id,
          foundationDeclarations({ logicalSize: settings }, groupContext, { logicalInsets: false, logicalSize: true, typedSizes: true }),
          sink,
        )
      : [];
  if (input.parentFlowDisplay === "grid" && parent && parent.layoutMode !== "free") {
    const parentElement = {
      tag: parent.tag,
      customProgress: parent.tag === "progress" && getProgressVariant(parent) === "custom",
    };
    const parentClass = input.classFor(parent.id);
    // BC-17.7.E.1.1 (E1-QA-04): only what the parent itself compiles reaches its items — a parent rule (or
    // field) inactive on the parent (e.g. Focus on a div) is kept there but never prints, so it can't align them.
    const parentInactive = hasFoundationData(parent) ? computeInactiveStyling(parent, input.ancestors.slice(0, -1)) : undefined;
    const inactiveParentRules = new Set(parentInactive?.rules.map((entry) => entry.ruleId));
    for (const authored of orderedRules(parent.styleRules ?? [])) {
      if (authored.target !== "element" || isDefaultCondition(authored.condition)) continue;
      if (inactiveParentRules.has(authored.id)) continue;
      const parentRule: StyleRule = { ...authored, groups: activeRuleGroups(authored, parentInactive) };
      if (!changesGridItemAlignment(parentRule.groups)) continue;
      const gates: StyleExclusion[] = [];
      const selfAtoms = parentRule.condition.self ?? [];
      if (selfAtoms.length > 0 && parentClass)
        gates.push({
          conditions: [],
          ancestor: {
            className: parentClass,
            condition: selfAtoms.map((atom) => atomSelector(atom, input.surface, parentElement)).join(""),
          },
        });
      if (parentRule.condition.ancestor) {
        const resolved = resolveAncestorScope(parentRule.condition.ancestor.scope, input.ancestors.slice(0, -1));
        const className = resolved ? input.classFor(resolved.id) : undefined;
        if (!resolved || !className) continue;
        gates.push({
          conditions: [],
          ancestor: {
            className,
            condition: atomSelector(parentRule.condition.ancestor.atom, input.surface, {
              tag: resolved.tag,
              customProgress: resolved.tag === "progress" && getProgressVariant(resolved) === "custom",
            }),
          },
        });
      }
      if (gates.length === 0) continue;
      const layer: GeometryLayer = { parentGroups: parentRule.groups };
      const printed = layerGeometryStyle(node, parent, layer, recipeContext, defaultStyle());
      const declarations = expandStretchFallbacks([
        ...validatedDeclarations(node.id, Object.assign<CSSProperties, GeometryStyle>({}, printed), report),
        ...logicalDeclarations(logicalSizesAfterPhysical(printed, [defaultLogical])),
      ]);
      // The parent's state reaches this element below anything the element authors itself (ancestor bucket).
      if (declarations.length > 0)
        rules.push({
          bucket: STYLE_BUCKET.ancestor,
          tier: 1,
          selector: { subject: input.nodeClass, requires: gates },
          declarations: plain(declarations),
        });
      resolutionLayers.push({ gates, parentGroups: parentRule.groups, printed: plain(declarations) });
    }
  }
  // BC-17.7.E.1.2 (E11-QA-02): the compiled element rules in emission order, with what they print for overflow.
  const overflowPrinters: { rule: StyleRule; gate: StyleExclusion; authoredX: boolean; authoredY: boolean; derived: boolean }[] = [];
  for (const rule of orderedRules(node.styleRules ?? [])) {
    if (inactiveRules.has(rule.id)) continue;
    const selectors = targetSelectors(rule.target, node, input);
    if (typeof selectors === "string") {
      report({
        nodeId: node.id,
        severity: "info",
        code: "style-target-not-rendered",
        message: `A "${rule.target}" rule is kept but not rendered: ${selectors}.`,
      });
      continue;
    }
    const conditions = (rule.condition.self ?? []).map((atom) =>
      atomSelector(atom, input.surface, element),
    );
    let ancestor: StyleSelector["ancestor"];
    if (rule.condition.ancestor) {
      const resolved = resolveAncestorScope(
        rule.condition.ancestor.scope,
        input.ancestors,
      );
      const className = resolved ? input.classFor(resolved.id) : undefined;
      if (!resolved || !className) continue;
      ancestor = {
        className,
        condition: atomSelector(rule.condition.ancestor.atom, input.surface, {
          tag: resolved.tag,
          customProgress:
            resolved.tag === "progress" &&
            getProgressVariant(resolved) === "custom",
        }),
      };
    }
    const groups = activeRuleGroups(rule, inactive);
    const { mediaFit, ...boxGroups } = groups;
    // B1-QA-01: this rule's clamp combinations (inline ones end its own declarations).
    const combinations = clampPlan.filter(
      (combination) => combination.after?.id === rule.id,
    );
    // BC-17.7.E: conditional sizing and layout go through the Default recipe (conditionalGeometryDeclarations);
    // the size limits then print there, so they aren't printed a second time by their own resolver.
    // BC-17.7.E.1.2 (E11-QA-01, E11-OD-1 Option B): an element rule holding only size limits or logical sizes
    // (pre-Stage-E data) goes through the same recipe — it renders the merged element, e.g. a state max-width
    // composes with Default's explicit width exactly as a Default max-width does (supersedes E-D4 / E11-D4).
    // E11-QA-02: an element rule authoring an overflow axis too (its overflow switches the text clip of Default's
    // explicit height off on the other axis as well).
    const geometry =
      hasConditionalGeometry(groups) ||
      (rule.target === "element" &&
        (groups.sizeConstraints !== undefined || groups.logicalSize !== undefined || hasAuthoredOverflow(groups.display)));
    // The element's own sizing/layout layer, computed once: printed by this rule and kept for the pair corrections
    // (a rule holding only logical sizes is a layer too: a later physical size must not beat it — E-QA-01).
    const ownLayer: { layer: GeometryLayer; printed: GeometryStyle } | undefined =
      (geometry || groups.logicalSize !== undefined) && rule.target === "element"
        ? { layer: { groups }, printed: layerGeometryStyle(node, undefined, { groups }, recipeContext, defaultStyle()) }
        : undefined;
    const { sizeConstraints, ...otherBoxGroups } = boxGroups;
    const declarations = expandStretchFallbacks([
      // BC-17.7.B: the format 4.3 typography.
      ...validatedFoundation(
        node.id,
        typographyExtensionDeclarations(groups.typography),
        report,
      ),
      ...validatedDeclarations(
        node.id,
        physicalGroupStyle(node, geometry ? otherBoxGroups : { ...otherBoxGroups, ...(sizeConstraints ? { sizeConstraints } : {}) }, groupContext),
        report,
        input.resolveUrl,
      ),
      ...(geometry
        ? validatedDeclarations(
            node.id,
            ownLayer
              ? Object.assign<CSSProperties, GeometryStyle>({}, ownLayer.printed)
              : conditionalGeometryStyle(node, groups, rule.target, recipeContext, {}),
            report,
          )
        : []),
      ...validatedFoundation(
        node.id,
        foundationDeclarations(boxGroups, groupContext, {
          logicalInsets: true,
          logicalSize: true,
          // BC-17.7.E: typed logical sizes are conditional sizing too (B2-OD-2: stored typed values now print).
          typedSizes: true,
        }),
        report,
      ),
      // BC-17.7.E.1 (E-QA-01): the Default logical sizes this rule's physical sizes would otherwise beat.
      ...logicalDeclarations(
        ownLayer ? logicalSizesAfterPhysical(ownLayer.printed, [defaultLogical], groups.logicalSize) : undefined,
      ),
    ]);
    // The clamp is printed last (after this rule's own block display).
    for (const combination of combinations)
      if (combination.inline)
        declarations.push(
          ...combinationDeclarations(node, combination, report),
        );
    if (rule.content) {
      const value = contentValue(rule.content, groupContext);
      if (value !== undefined) declarations.push(["content", value, true]);
    }
    const bucket = conditionBucket(rule.condition);
    // BC-17.7.B (OD-3): a container's Element rule bridges its typography to
    // its descendants while the rule's condition matches (bridge bucket: below
    // anything a descendant authors, above its built-in defaults).
    if (rule.target === "element" && isTypographyBridgeContainer(node)) {
      const bridge = bridgeDeclarations(groups.typography);
      if (bridge.length > 0)
        rules.push({
          bucket: STYLE_BUCKET.bridge,
          tier: 1,
          selector: {
            subject: input.nodeClass,
            conditions,
            ...(ancestor ? { ancestor } : {}),
            descendants: true,
          },
          declarations: bridge,
        });
    }
    // BC-17.6.1 QA-04: a floated ::first-letter in a state contains its
    // paragraph only in that state (the Default case is a base declaration).
    // The rule is active here (inactive rules were skipped above), and its
    // float survived the allow-list (activeGroups).
    if (
      rule.target === "first-letter" &&
      !isDefaultCondition(rule.condition) &&
      groups.display?.float !== undefined &&
      dropCapContainmentAllowed(node, rule.condition)
    )
      rules.push({
        bucket,
        tier: 1,
        selector: {
          subject: input.nodeClass,
          conditions,
          ...(ancestor ? { ancestor } : {}),
        },
        declarations: [["display", "flow-root"]],
      });
    const needsAppearance =
      rule.target === "progress.track" || rule.target === "progress.fill";
    for (const target of selectors) {
      const selector: StyleSelector = {
        subject: input.nodeClass,
        ...(target.chain ? { chain: target.chain } : {}),
        conditions: [...(target.conditions ?? []), ...conditions],
        ...(ancestor ? { ancestor } : {}),
        ...(target.pseudoElement
          ? { pseudoElement: target.pseudoElement }
          : {}),
      };
      const extra: CssDeclaration[] =
        needsAppearance && !target.pseudoElement
          ? [
              ["-webkit-appearance", "none"],
              ["appearance", "none"],
            ]
          : [];
      if (declarations.length > 0 || extra.length > 0)
        rules.push({
          bucket,
          tier: target.tier,
          selector,
          declarations: [...extra, ...plain(declarations)],
        });
    }
    for (const combination of combinations)
      if (!combination.inline) pushCombination(combination);
    // BC-17.7.E.1.1 (E1-QA-01): this rule as a cascade layer when it authors a field a geometry property reads.
    const gate = rule.target === "element" ? exclusionOf(rule) : null;
    if (gate && layerFields({ groups }).size > 0)
      resolutionLayers.push({ gates: [gate], groups, printed: plain(declarations) });
    if (gate) {
      const display = groups.display;
      overflowPrinters.push({
        rule,
        gate,
        authoredX: display?.overflow !== undefined || display?.overflowX !== undefined,
        authoredY: display?.overflow !== undefined || display?.overflowY !== undefined,
        derived: ["overflow", "overflowX", "overflowY"].some((property) => ownLayer?.printed[property] !== undefined),
      });
    }
    // Media fit styles the genuine inner media element, as in the base styling.
    if (mediaFit && input.innerClass) {
      const fitDeclarations = validatedDeclarations(
        node.id,
        resolveMediaFitStyle({ id: node.id, tag: node.tag, mediaFit }),
        report,
      );
      if (fitDeclarations.length > 0)
        rules.push({
          bucket,
          tier: 1,
          selector: {
            subject: input.innerClass,
            conditions,
            ...(ancestor ? { ancestor } : {}),
          },
          declarations: plain(fitDeclarations),
        });
    }
  }
  // BC-17.7.E.1.1 (E1-QA-01): the exact composition of every simultaneously active layer (corrections only where
  // the cascade would differ from the merged element), after every rule of the element.
  let overflowCorrected = false;
  if (resolutionLayers.length >= 2) {
    const silent = () => undefined;
    const slotDeclarations = (style: CSSProperties, logical: LogicalSizeSettings | undefined) =>
      plain(expandStretchFallbacks([...validatedDeclarations(node.id, slotStyleOf(style), silent), ...logicalDeclarations(logical, silent)]));
    for (const correction of resolveGeometryCascade({
      layers: resolutionLayers,
      base: slotDeclarations(defaultStyle(), defaultLogical),
      expected: (layers) =>
        slotDeclarations(
          layeredRecipe(node, parent, layers.map(({ groups, parentGroups }) => ({ groups, parentGroups })), recipeContext),
          mergedLogicalSizes(defaultLogical, layers),
        ),
      horizontal: isHorizontalWritingMode(node, input.ancestors),
      // E11-QA-02: overflow is resolved on clamped elements too; the clamp's hidden is printed again after (clampOverflowRules).
    })) {
      if (correction.declarations.some(([property]) => property.startsWith("overflow"))) overflowCorrected = true;
      const single = correction.excluded.filter((gate) => gate.length === 1).map((gate) => gate[0]);
      const groupsOf = correction.excluded.filter((gate) => gate.length > 1);
      rules.push({
        bucket: STYLE_BUCKET.resolution,
        tier: 1,
        selector: {
          subject: input.nodeClass,
          requires: correction.requires,
          ...(single.length > 0 ? { exclusions: single } : {}),
          ...(groupsOf.length > 0 ? { exclusionGroups: groupsOf } : {}),
        },
        declarations: correction.declarations,
      });
    }
  }
  rules.push(...clampOverflowRules(input.nodeClass, clampPlan, overflowPrinters, overflowCorrected, compiled, exclusionOf, node.display));
  return rules;
}

/**
 * BC-17.7.E.1.2 (E11-QA-02) — the line clamp's overflow (BC-17.7.B.1.1) over
 * the sizing cascade. A clamp combination prints overflow:hidden right after
 * the higher of its display carrier and clamp source (unless that source
 * authors an overflow): an authored overflow at that rank. So while it
 * matches, only an overflow AUTHORED by a higher rule beats it, on that
 * rule's axes. What a higher rule prints for overflow from its sizes (the
 * text clip of an explicit height, or "visible" where its size removes
 * Default's clip) and the sizing corrections (printed after every rule)
 * must not: the hidden is printed again after them, per axis, gated like
 * the combination and excluding each higher overflow author. Printed only
 * where something could beat it (nothing otherwise: B.1.1 output unchanged).
 */
function clampOverflowRules(
  subject: string,
  clampPlan: readonly LineClampCombination[],
  printers: readonly { rule: StyleRule; gate: StyleExclusion; authoredX: boolean; authoredY: boolean; derived: boolean }[],
  overflowCorrected: boolean,
  compiled: (rule: StyleRule | null) => boolean,
  exclusionOf: (rule: StyleRule) => StyleExclusion | null,
  defaultDisplay: DisplaySettings | undefined,
): StyleIrRule[] {
  const out: StyleIrRule[] = [];
  for (const combination of clampPlan) {
    if (combination.target !== "element" || !compiled(combination.carrier) || !compiled(combination.source)) continue;
    if (hasAuthoredOverflow(combination.source === null ? defaultDisplay : combination.source.groups.display)) continue;
    const after = combination.after;
    const position = after === null ? -1 : printers.findIndex((printer) => printer.rule === after);
    const higher = printers.slice(position + 1);
    const beaten = overflowCorrected || higher.some((printer) => printer.derived && !(printer.authoredX && printer.authoredY));
    if (!beaten) continue;
    const requires = [combination.carrier, combination.source]
      .filter((rule, index, all): rule is StyleRule => rule !== null && !isDefaultCondition(rule.condition) && all.indexOf(rule) === index)
      .map(exclusionOf)
      .filter((state): state is StyleExclusion => state !== null);
    const guards = combination.guards.map(exclusionOf).filter((state): state is StyleExclusion => state !== null);
    const axisRule = (declarations: CssDeclaration[], authors: readonly StyleExclusion[]): StyleIrRule => {
      const exclusions = [...guards, ...authors];
      return {
        bucket: STYLE_BUCKET.resolution,
        tier: 1,
        selector: {
          subject,
          ...(requires.length > 0 ? { requires } : {}),
          ...(exclusions.length > 0 ? { exclusions } : {}),
        },
        declarations,
      };
    };
    const authorsX = higher.filter((printer) => printer.authoredX).map((printer) => printer.gate);
    const authorsY = higher.filter((printer) => printer.authoredY).map((printer) => printer.gate);
    const sameAuthors = authorsX.length === authorsY.length && authorsX.every((gate, index) => gate === authorsY[index]);
    if (sameAuthors) out.push(axisRule([["overflow", "hidden"]], authorsX));
    else out.push(axisRule([["overflow-x", "hidden"]], authorsX), axisRule([["overflow-y", "hidden"]], authorsY));
  }
  return out;
}

/** Whether the element's writing mode is horizontal: its own, else its nearest ancestor's (Default-only, BC-17.7.E). */
function isHorizontalWritingMode(node: EditorElementNode, ancestors: readonly EditorElementNode[]): boolean {
  for (const current of [node, ...[...ancestors].reverse()]) {
    const mode = current.typography?.writingMode;
    if (mode !== undefined) return mode.startsWith("horizontal");
  }
  return true;
}

// BC-17.5.1: orderedRules moved to stateSelectors (pure, shared with the Inspector's effective-value resolver).
export { orderedRules };

/** Every document counter the node's styling references (its invalidation dependencies). */
export function counterRefsOf(node: EditorElementNode): string[] {
  const ids = new Set<string>();
  const add = (refs: ReturnType<typeof counterOperationRefs>) => {
    for (const ref of refs) if (ref.kind === "document") ids.add(ref.id);
  };
  add(counterOperationRefs(node.counters));
  for (const rule of node.styleRules ?? []) {
    add(counterOperationRefs(rule.groups.counters));
    if (rule.content?.kind === "parts")
      for (const part of rule.content.parts)
        if (part.kind === "counter" || part.kind === "counters")
          add([part.counter]);
  }
  return [...ids];
}

/**
 * The base rule's declarations: the recipe's authored style, validated,
 * then the BC-17.2 foundation fields (outline, logical twins after every
 * physical declaration, direction, counters). Shared by every surface.
 */
export function compileBaseDeclarations(
  node: EditorElementNode,
  parent: EditorElementNode | undefined,
  recipeStyle: CSSProperties,
  context: GroupDeclarationContext,
  report: (diagnostic: StyleDiagnostic) => void,
  resolveUrl?: CompileNodeStyleInput["resolveUrl"],
): CssDeclaration[] {
  const applicable = (
    capability:
      | "logicalInsets"
      | "logicalSize"
      | "logicalMargin"
      | "logicalPadding"
      | "logicalBorder",
  ) =>
    evaluateContextCapability(capability, node, parent).status === "applicable";
  // BC-17.7.B.1 (B-QA-02): a Default clamp no state's display can beat is printed last in the base
  // rule; one a state can beat is compiled as its own guarded rule (compileRules).
  const baseClamp = clampPlanOf(node).find(
    (combination) => combination.after === null && combination.inline,
  );
  return plain(expandStretchFallbacks([
    // BC-17.7.B: the format 4.3 typography.
    ...validatedFoundation(
      node.id,
      typographyExtensionDeclarations(node.typography),
      report,
    ),
    ...validatedDeclarations(node.id, recipeStyle, report, resolveUrl),
    // BC-17.7.B (OD-3): a container's own typography (container recipes carry none;
    // text elements already print theirs through their recipe).
    ...(isTypographyBridgeContainer(node) && node.typography
      ? validatedDeclarations(node.id, resolveTypographyStyle(node), report)
      : []),
    ...(needsDropCapContainment(node, parent)
      ? ([["display", "flow-root"]] as const)
      : []),
    ...(hasFoundationData(node)
      ? validatedFoundation(
          node.id,
          foundationDeclarations(node, context, {
            logicalInsets: applicable("logicalInsets"),
            logicalSize: applicable("logicalSize"),
            logicalMargin: applicable("logicalMargin"),
            logicalPadding: applicable("logicalPadding"),
            logicalBorder: applicable("logicalBorder"),
            typedSizes: true,
          }),
          report,
        )
      : []),
    ...(baseClamp ? combinationDeclarations(node, baseClamp, report) : []),
  ]));
}

/**
 * BC-17.7.D (QA-07): a sizing property authored as `stretch` prints its
 * fallback chain in place, one declaration per form, vendor forms first and
 * the standard form last (STRETCH_DECLARATION_VALUES). A browser keeps the
 * last form it understands; nothing else is reordered.
 */
export function expandStretchFallbacks(declarations: readonly GeneratedDeclaration[]): GeneratedDeclaration[] {
  return declarations.flatMap((declaration): GeneratedDeclaration[] =>
    declaration[1] === "stretch" && STRETCH_SIZING_PROPERTIES.has(declaration[0])
      ? STRETCH_DECLARATION_VALUES.map((value): GeneratedDeclaration => [declaration[0], value])
      : [declaration],
  );
}

/** Compiles one node. A failure in one stage never takes the rest of the node — or the document — with it. */
export function compileNodeStyle(input: CompileNodeStyleInput): NodeStyleIR {
  const { node } = input;
  const diagnostics: StyleDiagnostic[] = [];
  const report = (diagnostic: StyleDiagnostic) => {
    diagnostics.push(diagnostic);
    input.onDiagnostic?.(diagnostic);
  };
  const isPreview = input.surface !== "design";
  const parent = input.ancestors.at(-1);
  // BC-17.7.C: a grid item's fill follows its parent Grid's item alignment.
  const parentGridItems =
    input.parentFlowDisplay === "grid" && parent
      ? parentGridItemAlignmentOf(parent)
      : undefined;
  const context = {
    parentLayoutMode: input.parentLayoutMode,
    parentFlowDisplay: input.parentFlowDisplay,
    ...(parentGridItems ? { parentGridItems } : {}),
    isPreview,
  };
  const groupContext: GroupDeclarationContext = {
    parentLayoutMode: input.parentLayoutMode,
    isPreview,
    counterIdentifiers: input.counterIdentifiers,
  };
  const rules: StyleIrRule[] = [];
  const inactive = hasFoundationData(node)
    ? computeInactiveStyling(node, input.ancestors)
    : undefined;

  if (input.only !== "rules")
    try {
      const recipe = resolveNodeStyleRecipe(node, context);
      if (input.includeDefaults)
        rules.push(...defaultRules(input.nodeClass, recipe.defaults));
      const base = compileBaseDeclarations(
        node,
        parent,
        recipe.style,
        groupContext,
        report,
        input.resolveUrl,
      );

      if (base.length > 0)
        rules.push({
          bucket: STYLE_BUCKET.base,
          tier: 1,
          selector: { subject: input.nodeClass },
          declarations: base,
        });
      if (input.innerClass && recipe.innerStyle && hasInnerMediaElement(node)) {
        const inner = validatedDeclarations(node.id, recipe.innerStyle, report);
        if (inner.length > 0)
          rules.push({
            bucket: STYLE_BUCKET.base,
            tier: 1,
            selector: { subject: input.innerClass },
            declarations: plain(inner),
          });
      }
    } catch (error) {
      report({
        nodeId: node.id,
        severity: "error",
        code: "style-compile-failed",
        message: `This element's styling could not be compiled (${error instanceof Error ? error.message : String(error)}); its geometry was kept.`,
      });
      // Committed geometry is compiled on its own, so a failure elsewhere never moves the element.
      try {
        const geometry = validatedDeclarations(
          node.id,
          elementPositionStyle(node, input.parentLayoutMode) ?? {},
          report,
        );
        if (geometry.length > 0)
          rules.push({
            bucket: STYLE_BUCKET.base,
            tier: 1,
            selector: { subject: input.nodeClass },
            declarations: plain(geometry),
          });
      } catch {
        // Nothing more can be kept; the diagnostic above already says why.
      }
    }

  if (input.only !== "base")
    try {
      rules.push(...compileRules(input, groupContext, context, inactive, report));
    } catch (error) {
      report({
        nodeId: node.id,
        severity: "error",
        code: "style-compile-failed",
        message: `This element's state and part styling could not be compiled (${error instanceof Error ? error.message : String(error)}); its base styling was kept.`,
      });
    }

  return {
    nodeId: node.id,
    nodeClass: input.nodeClass,
    ...(input.innerClass ? { innerClass: input.innerClass } : {}),
    rules,
    keyframeRefs: keyframeRefsOf(node),
    counterRefs: counterRefsOf(node),
    svgDefs: [],
    diagnostics,
    hasTransition: rules.some((rule) =>
      rule.declarations.some(
        ([property]) => property === "transition-duration",
      ),
    ),
  };
}
