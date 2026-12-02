import type { StylingApplicability } from "@/features/editor/rules/stylingContextPredicates";
import type { EditorElementNode } from "@/features/editor/types/document";
import {
  canonicalConditionKey,
  isDefaultCondition,
  type StyleCondition,
} from "@/features/editor/types/styleRules";
import type { TypographySettings } from "@/features/editor/types/typography";

/*
 * BC-17.7.B — typography rules shared by the compiler, the inactive-styling
 * engine and the Inspector (one definition, so what renders, what is
 * reported inactive and what the Inspector explains can't disagree).
 */

/**
 * OD-3 (Option A without A1) and QA-02 — the container typography
 * inheritance bridge. For each of these fields a container authors (in its
 * Default styling or in an active Element rule), its descendants inherit
 * that property IN PLACE OF their built-in default presentation; anything a
 * descendant authors still wins. Font size and font weight are excluded
 * (headings and paragraphs keep their built-in sizes and weights). Every
 * other typography field keeps plain CSS behaviour (native inheritance or
 * none) — the bridge is never extended automatically.
 */
export const TYPOGRAPHY_BRIDGE_FIELDS = [
  "color",
  "fontFamily",
  "fontStyle",
  "letterSpacing",
  "wordSpacing",
  "textTransform",
  "textAlign",
  "lineHeight",
] as const satisfies readonly (keyof TypographySettings)[];
export type TypographyBridgeField = (typeof TYPOGRAPHY_BRIDGE_FIELDS)[number];

export function isTypographyBridgeField(
  field: string,
): field is TypographyBridgeField {
  return (TYPOGRAPHY_BRIDGE_FIELDS as readonly string[]).includes(field);
}

/** The elements whose typography reaches their descendants through the bridge: the container, list and dialog profiles. */
export const TYPOGRAPHY_BRIDGE_TAGS: ReadonlySet<string> = new Set([
  "div",
  "section",
  "ul",
  "ol",
  "header",
  "nav",
  "main",
  "article",
  "aside",
  "footer",
  "form",
  "label",
  "fieldset",
  "figure",
  "dialog",
]);

export function isTypographyBridgeContainer(
  node: Pick<EditorElementNode, "tag">,
): boolean {
  return TYPOGRAPHY_BRIDGE_TAGS.has(node.tag);
}

/** The bridge fields a typography group authors, in TYPOGRAPHY_BRIDGE_FIELDS order. */
export function bridgeFieldsOf(
  typography: TypographySettings | undefined,
): TypographyBridgeField[] {
  if (!typography) return [];
  return TYPOGRAPHY_BRIDGE_FIELDS.filter(
    (field) => typography[field] !== undefined,
  );
}

/** Block text elements line clamping can apply to without changing how they lay out (no list marker, not inline). */
const LINE_CLAMP_TEXT_TAGS: ReadonlySet<string> = new Set([
  "p",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "figcaption",
  "legend",
]);

const APPLICABLE: StylingApplicability = { status: "applicable" };
const inapplicable = (reason: string): StylingApplicability => ({
  status: "inapplicable",
  reason,
});

/**
 * Line clamping (the -webkit-line-clamp sequence: display -webkit-box,
 * vertical box orientation, the clamp, overflow hidden) — where it can be
 * compiled without overriding an AUTHORED display or another layout model.
 * BC-17.7.B.1 (B-QA-02): decided by the EFFECTIVE winning cascade, not by
 * whether any state anywhere authors a display:
 * - only block text elements (paragraphs, headings, captions, legends) —
 *   never a list item (it would lose its marker), inline text, buttons,
 *   form controls or containers (Layoutry containers are flex columns, F1):
 *   no silent layout switch;
 * - the clamp's own source must render block: the rule (or Default) that
 *   holds the clamp authors no display other than block, and — when that
 *   rule authors no display — Default authors none other than block either;
 * - every OTHER Element rule that authors a non-block display and can win
 *   while the clamp's rule matches (canvas lineClampGuards: a higher-ranked
 *   one, or a lower-ranked one when the clamp's rule authors no display) is
 *   excluded from the clamp's selector, so while that rule matches its
 *   display wins and NO clamp declaration remains (no residual overflow or
 *   box orientation); when it stops matching the clamp applies again.
 * Inapplicable settings are kept and reported inactive.
 */
export function lineClampApplicability(
  node: EditorElementNode,
  condition: StyleCondition | null,
): StylingApplicability {
  if (!LINE_CLAMP_TEXT_TAGS.has(node.tag))
    return inapplicable(
      node.tag === "li"
        ? "Line clamping would remove the list item's marker, so it isn't applied to list items."
        : isTypographyBridgeContainer(node)
          ? "Line clamping would replace this container's layout (Layoutry containers lay out their children as a column), so it applies to paragraphs and headings only."
          : "Line clamping applies to paragraphs and headings.",
    );
  const nonBlock = (display: string | undefined) =>
    display !== undefined && display !== "block";
  const inState = condition !== null && !isDefaultCondition(condition);
  const key = inState ? canonicalConditionKey(condition) : "";
  const ownDisplay = inState
    ? (node.styleRules ?? []).find(
        (rule) =>
          rule.target === "element" &&
          canonicalConditionKey(rule.condition) === key,
      )?.groups.display?.display
    : node.display?.display;
  if (nonBlock(ownDisplay))
    return inapplicable(
      inState
        ? "This state authors a display other than block, so its line clamp isn't applied (the authored display is kept)."
        : "Line clamping needs block display; this element's authored display is kept, so the clamp isn't applied.",
    );
  if (inState && ownDisplay === undefined && nonBlock(node.display?.display))
    return inapplicable(
      "This element's Default display isn't block, so a state line clamp isn't applied (the authored display is kept).",
    );
  return APPLICABLE;
}

/** Whether a container's DEFAULT typography bridges anything to its descendants. */
export function hasDefaultTypographyBridge(node: EditorElementNode): boolean {
  return (
    isTypographyBridgeContainer(node) &&
    bridgeFieldsOf(node.typography).length > 0
  );
}
