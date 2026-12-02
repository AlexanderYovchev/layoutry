import {
  stateGeometryLimits,
  TARGET_LABELS,
  type StateGeometryLimit,
} from "@/features/editor/commands/stateStylingCommands";
import {
  CONTENT_TARGETS,
  type StyleCondition,
  type StyleRuleGroupKey,
  type StyleTargetId,
} from "@/features/editor/types/styleRules";
import { getElementCapabilities } from "@/features/editor/rules/elementCapabilities";
import { canContainChildren } from "@/features/editor/rules/insertionRules";
import {
  evaluateContextCapability,
  type StylingApplicability,
} from "@/features/editor/rules/stylingContextPredicates";
import { getStylingCapabilities } from "@/features/editor/rules/stylingRegistry";
import { isTypographyBridgeContainer } from "@/features/editor/rules/typographyRules";
import type { EditorElementNode } from "@/features/editor/types/document";
import { getFlowLayoutSettings } from "@/features/editor/types/flowLayout";
import { getLayoutMode } from "@/features/editor/types/layout";
import { getElementDisplayName } from "@/features/editor/utils/elementDisplayName";
import {
  SUBSECTION_LABELS,
  type InspectorSubsectionId,
} from "@/features/inspector/types/inspectorCategories";
import type {
  FieldAvailability,
  InspectorFieldDescriptor,
} from "@/features/inspector/utils/inspectorFieldIndex";

/**
 * BC-17.4 — whether each styling subsection applies to an element, with
 * the reason when it doesn't (BC-17.1.3 Report 1 §5.6): INAPPLICABLE when
 * the CSS would have no effect there, LIMITATION when the CSS would work
 * but the editor doesn't offer it there. The same rules the Inspector has
 * always used to show its sections (elementCapabilities, the registry's
 * groups, Free-layout ownership, the parent's Flow display) — one place,
 * so what search explains and what the Inspector shows can't disagree.
 */

const APPLICABLE: StylingApplicability = { status: "applicable" };
const inapplicable = (reason: string): StylingApplicability => ({
  status: "inapplicable",
  reason,
});
const limitation = (reason: string): StylingApplicability => ({
  status: "limitation",
  reason,
});

const TEXTLESS_TAGS: ReadonlySet<string> = new Set([
  "img",
  "video",
  "audio",
  "iframe",
  "svg",
  "hr",
  "progress",
]);

export function subsectionApplicability(
  subsection: InspectorSubsectionId,
  node: EditorElementNode,
  parent: EditorElementNode | undefined,
): StylingApplicability {
  const capabilities = getElementCapabilities(node.tag);
  const name = getElementDisplayName({ id: "", tag: node.tag });
  const isFreeChild = parent !== undefined && getLayoutMode(parent) === "free";
  const parentDisplay = parent
    ? getFlowLayoutSettings(parent).display
    : "block";
  const offered = (flag: boolean) =>
    flag
      ? APPLICABLE
      : limitation(
          `Layoutry doesn't offer ${SUBSECTION_LABELS[subsection]} settings for ${name} elements.`,
        );
  switch (subsection) {
    case "display":
      return offered(capabilities.supportsDisplay);
    case "position":
      if (isFreeChild)
        return limitation(
          "Free layout positions this element itself (by its X/Y geometry), so CSS position isn't offered.",
        );
      if (getLayoutMode(node) === "free")
        return limitation(
          "A Free-layout container is the positioning context its children are placed in, so CSS position isn't offered.",
        );
      return offered(capabilities.supportsPosition);
    case "layout":
      if (!canContainChildren(node.tag))
        return inapplicable("Only containers lay out children.");
      return offered(capabilities.supportsChildLayout);
    case "flexChild":
      if (isFreeChild)
        return inapplicable(
          "Flex item settings don't apply to a Free-layout child (it is absolutely positioned).",
        );
      return parentDisplay === "flex"
        ? APPLICABLE
        : inapplicable(
            "Flex item settings apply only to children of a Flexbox container.",
          );
    case "gridChild":
      if (isFreeChild)
        return inapplicable(
          "Grid item settings don't apply to a Free-layout child (it is absolutely positioned).",
        );
      return parentDisplay === "grid"
        ? APPLICABLE
        : inapplicable(
            "Grid item settings apply only to children of a Grid container.",
          );
    case "size":
      return offered(capabilities.supportsAspectRatio);
    case "media":
      return capabilities.supportsMediaFit
        ? APPLICABLE
        : inapplicable(
            "Fit and object position apply only to images and video.",
          );
    case "spacing":
      return APPLICABLE;
    case "typography":
    case "text":
    case "textDecoration":
    case "fontFeatures":
    case "textShadow":
    case "direction":
      if (capabilities.supportsTypography) return APPLICABLE;
      // BC-17.7.B (OD-3): container, list and dialog typography reaches the text inside them.
      if (isTypographyBridgeContainer(node)) return APPLICABLE;
      return TEXTLESS_TAGS.has(node.tag)
        ? inapplicable(`${name} elements have no text of their own to style.`)
        : offered(false);
    case "background":
      return offered(capabilities.supportsBackground);
    case "border":
      return offered(capabilities.supportsBorder);
    case "borderRadius":
      return offered(capabilities.supportsBorderRadius);
    case "outline":
      return offered(capabilities.supportsBorder);
    case "boxShadow":
      return offered(capabilities.supportsBoxShadow);
    case "filters":
      return offered(capabilities.supportsFilters);
    case "shape":
      return offered(capabilities.supportsShape);
    case "transform":
      return offered(capabilities.supportsTransform);
    case "transition":
      return offered(capabilities.supportsTransition);
    case "counters":
      return getStylingCapabilities(node)
        ?.targets.get("element")
        ?.groups.has("counters")
        ? APPLICABLE
        : inapplicable(`${name} elements can't take counters.`);
    case "generatedContent":
      return inapplicable(
        "Generated content belongs to ::before, ::after or ::marker: choose one as the Target.",
      );
    case "dropCap":
      return inapplicable(
        "The drop cap belongs to ::first-letter: choose First Letter as the Target.",
      );
  }
}

/** BC-17.6 — the rule groups each subsection edits (a pseudo target offers a subsection when it takes one of them). */
const SUBSECTION_RULE_GROUPS: Readonly<
  Record<InspectorSubsectionId, readonly StyleRuleGroupKey[]>
> = {
  display: ["display"],
  position: ["position"],
  layout: [],
  flexChild: [],
  gridChild: [],
  size: ["sizeConstraints", "logicalSize"],
  media: ["mediaFit"],
  spacing: ["spacing"],
  typography: ["typography"],
  background: ["background"],
  border: ["border"],
  borderRadius: ["borderRadius"],
  outline: ["outline"],
  boxShadow: ["boxShadow"],
  filters: ["filters"],
  shape: ["shape"],
  transform: ["transform"],
  transition: ["transition"],
  counters: ["counters"],
  generatedContent: [],
  dropCap: [],
  text: ["typography"],
  textDecoration: ["typography"],
  fontFeatures: ["typography"],
  textShadow: ["typography"],
  direction: ["typography"],
};

/** BC-17.7.B — the typography fields each Stage B subsection edits (a pseudo target shows it only when it allows one of them). */
const SUBSECTION_TYPOGRAPHY_FIELDS: Partial<
  Record<InspectorSubsectionId, readonly string[]>
> = {
  text: [
    "textTransform",
    "wordSpacing",
    "textIndent",
    "whiteSpace",
    "textWrap",
    "textOverflow",
    "lineClamp",
    "hyphens",
    "wordBreak",
    "overflowWrap",
    "lineBreak",
    "verticalAlign",
  ],
  textDecoration: [
    "textDecorationStyle",
    "textDecorationColor",
    "textDecorationThickness",
    "textUnderlineOffset",
    "textUnderlinePosition",
    "textEmphasis",
  ],
  fontFeatures: [
    "fontVariantCaps",
    "fontVariantNumeric",
    "fontVariantLigatures",
    "fontKerning",
    "fontStretch",
    "fontOpticalSizing",
    "fontFeatureSettings",
    "fontVariationSettings",
  ],
  textShadow: ["textShadow"],
  direction: ["direction", "unicodeBidi", "writingMode", "textOrientation"],
};

/**
 * BC-17.6 — whether a subsection applies to the edited TARGET. Element:
 * the element's own applicability (subsectionApplicability). A
 * pseudo-element: decided by the target's registry groups (never by the
 * element's own capabilities — a button's ::before isn't limited by the
 * button), plus the two target-only subsections (generated content on
 * ::before/::after/::marker, the drop cap on ::first-letter). The same
 * source the store refuses writes with (registry + allow-lists).
 */
export function targetSubsectionApplicability(
  subsection: InspectorSubsectionId,
  node: EditorElementNode,
  parent: EditorElementNode | undefined,
  target: StyleTargetId,
): StylingApplicability {
  if (target === "element")
    return subsectionApplicability(subsection, node, parent);
  const label = TARGET_LABELS[target] ?? target;
  if (subsection === "generatedContent")
    return CONTENT_TARGETS.has(target)
      ? APPLICABLE
      : inapplicable(`${label} has no generated content.`);
  if (subsection === "dropCap")
    return target === "first-letter"
      ? APPLICABLE
      : inapplicable("The drop cap belongs to ::first-letter.");
  const capability = getStylingCapabilities(node)?.targets.get(target);
  if (!capability) return inapplicable(`This element has no ${label} target.`);
  const groups = SUBSECTION_RULE_GROUPS[subsection].filter((group) =>
    capability.groups.has(group),
  );
  if (groups.length === 0)
    return inapplicable(
      `${label} doesn't take ${SUBSECTION_LABELS[subsection]} settings.`,
    );
  // BC-17.7.B: a Stage B typography subsection needs one of its fields on the target's allow-list.
  const typographyFields = SUBSECTION_TYPOGRAPHY_FIELDS[subsection];
  const allowList = capability.fields?.typography;
  if (
    typographyFields &&
    allowList &&
    !typographyFields.some((field) => allowList.includes(field))
  )
    return inapplicable(
      `${label} doesn't take ${SUBSECTION_LABELS[subsection]} settings.`,
    );
  // ::first-letter's display group is only the drop-cap float: shown in Drop Cap.
  if (
    subsection === "display" &&
    (capability.fields?.display ?? []).every((field) => field === "float") &&
    capability.fields?.display !== undefined
  )
    return inapplicable("Use Drop Cap for the floated first letter.");
  return APPLICABLE;
}

/** BC-17.6 — the active target's field allow-lists (for the sections and search); undefined for Element. */
export function targetFieldAllowLists(
  node: EditorElementNode,
  target: StyleTargetId,
): Partial<Record<StyleRuleGroupKey, readonly string[]>> | undefined {
  if (target === "element") return undefined;
  return getStylingCapabilities(node)?.targets.get(target)?.fields;
}

export interface SelectionEntry {
  node: EditorElementNode;
  parent: EditorElementNode | undefined;
}

/** The subsection's availability for a whole selection: offered only when every element has it (O11, no silent skipping). */
export function selectionSubsectionAvailability(
  subsection: InspectorSubsectionId,
  entries: readonly SelectionEntry[],
): FieldAvailability {
  const results = entries.map(({ node, parent }) =>
    subsectionApplicability(subsection, node, parent),
  );
  const failing = results.find((result) => result.status !== "applicable");
  if (!failing) return APPLICABLE;
  if (
    entries.length > 1 &&
    results.some((result) => result.status === "applicable")
  )
    return {
      status: "selection",
      reason: `Not every selected element offers ${SUBSECTION_LABELS[subsection]} (${failing.reason})`,
    };
  return failing;
}

/** A field's availability: its subsection's, then its own context predicate (logical twins), for every element. */
export function fieldAvailability(
  field: InspectorFieldDescriptor,
  entries: readonly SelectionEntry[],
  shown: ReadonlySet<InspectorSubsectionId>,
  hiddenReason?: string,
): FieldAvailability {
  if (hiddenReason) return { status: "limitation", reason: hiddenReason };
  const section = selectionSubsectionAvailability(field.subsection, entries);
  if (section.status !== "applicable") return section;
  if (!shown.has(field.subsection))
    return {
      status: "selection",
      reason: `${SUBSECTION_LABELS[field.subsection]} can't be edited for this selection together.`,
    };
  if (field.context) {
    const capability = field.context;
    const failing = entries
      .map(({ node, parent }) =>
        evaluateContextCapability(capability, node, parent),
      )
      .find((result) => result.status !== "applicable");
    if (failing) return failing;
  }
  return APPLICABLE;
}

/**
 * BC-17.5 — what a NON-DEFAULT styling condition offers. Element
 * properties that aren't per-state CSS (content layout, Flex/Grid item
 * placement, Width/Height) and the Default-only groups (transition —
 * BC-17.11; counters — P-4) are not shown while a state is selected, so a
 * state edit can never write Default by accident; the store refuses them
 * too. Everything else follows the registry's groups for the element.
 */
const STATE_HIDDEN: Partial<Record<InspectorSubsectionId, string>> = {
  layout:
    "Content layout can’t be saved per state yet: the project format stores Flex/Grid container settings for Default only. Switch to Default to change it.",
  flexChild:
    "Flex item settings can’t be saved per state yet: the project format stores them for Default only. Switch to Default to change them.",
  gridChild:
    "Grid item placement can’t be saved per state yet: the project format stores it for Default only. Switch to Default to change it.",
  transition:
    "Transitions per state arrive with motion authoring (BC-17.11); set the transition in Default.",
  counters:
    "Counters can only be changed in the Default state: changing them on hover or focus would renumber unrelated elements.",
  // BC-17.7.B: approved Default-only (the store refuses them in a state too).
  direction:
    "Direction and writing mode can only be set for the Default state: a state-dependent direction would make the logical-side mapping unpredictable. Switch to Default to change them.",
};

export function stateSubsectionReason(
  subsection: InspectorSubsectionId,
  conditionIsDefault: boolean,
): string | undefined {
  return conditionIsDefault ? undefined : STATE_HIDDEN[subsection];
}

/**
 * BC-17.5.1 — the per-field geometry a state can't hold (Width/Height and
 * aspect ratio; Free-layout margins, padding, size limits and border
 * widths), for property search. The reasons come from the same table the
 * store boundary refuses with (stateGeometryLimits), so search, the
 * sections and the store agree.
 */
function fieldStateLimit(fieldId: string): StateGeometryLimit | undefined {
  if (["width", "height", "aspectRatio", "resizeProportions"].includes(fieldId))
    return "size";
  if (
    /^(min|max)(Width|Height)$/.test(fieldId) ||
    /^(min|max)?(inline|block|Inline|Block)Size$/.test(fieldId)
  )
    return "sizeLimits";
  if (fieldId === "margin" || fieldId.startsWith("margin-")) return "margin";
  if (fieldId === "padding" || fieldId.startsWith("padding-")) return "padding";
  if (fieldId === "borderWidth") return "borderWidth";
  return undefined;
}

export function stateFieldLimitReason(
  fieldId: string,
  entries: readonly SelectionEntry[],
  condition: StyleCondition | null,
  target: StyleTargetId = "element",
): string | undefined {
  const limit = fieldStateLimit(fieldId);
  if (!limit || (!condition && target === "element")) return undefined;
  for (const { node, parent } of entries) {
    const reason = stateGeometryLimits(node, parent, condition, target)[limit];
    if (reason) return reason;
  }
  return undefined;
}

/** The model field a search entry edits (most ids are the field name). */
const FIELD_MODEL_NAMES: Readonly<Record<string, string>> = {
  textDecoration: "textDecorationLine",
  backgroundColor: "color",
  backgroundSource: "sourceType",
  backgroundImage: "sourceType",
  backgroundSize: "sourceType",
  backgroundPosition: "sourceType",
  backgroundRepeat: "sourceType",
  backgroundAttachment: "sourceType",
  gradient: "sourceType",
};

/**
 * BC-17.6 — why a searched field isn't offered for the edited target
 * (its subsection doesn't apply, or the target's allow-list excludes the
 * field), or undefined. The same registry data as the sections and store.
 */
export function targetFieldReason(
  field: Pick<InspectorFieldDescriptor, "id" | "subsection">,
  node: EditorElementNode,
  parent: EditorElementNode | undefined,
  target: StyleTargetId,
): string | undefined {
  if (target === "element") return undefined;
  const section = targetSubsectionApplicability(
    field.subsection,
    node,
    parent,
    target,
  );
  if (section.status !== "applicable") return section.reason;
  const lists = targetFieldAllowLists(node, target);
  for (const group of SUBSECTION_RULE_GROUPS[field.subsection]) {
    const allowed = lists?.[group];
    if (allowed && !allowed.includes(FIELD_MODEL_NAMES[field.id] ?? field.id))
      return `${TARGET_LABELS[target] ?? target} doesn't support this setting.`;
  }
  return undefined;
}
