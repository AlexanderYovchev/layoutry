import type { StylingApplicability } from "@/features/editor/rules/stylingContextPredicates";
import type { EditorElementNode } from "@/features/editor/types/document";
import {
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
 * compiled without overriding an AUTHORED display or another layout model:
 * - only block text elements (paragraphs, headings, captions, legends) —
 *   never a list item (it would lose its marker), inline text, buttons,
 *   form controls or containers (Layoutry containers are flex columns, F1):
 *   no silent layout switch;
 * - in Default: only while Default authors no display other than block
 *   (every state rule ranks higher, so a state's own display still wins
 *   while that state matches — plain CSS);
 * - in a state: only while NO rule and not Default authors a display other
 *   than block, because the clamp's generated display would otherwise beat
 *   an equal- or lower-ranked authored display. The setting is kept and
 *   reported inactive, and works again when the context allows it.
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
  const authoredDisplay = (display: string | undefined) =>
    display !== undefined && display !== "block";
  if (authoredDisplay(node.display?.display))
    return inapplicable(
      "Line clamping needs block display; this element's authored display is kept, so the clamp isn't applied.",
    );
  if (condition !== null && !isDefaultCondition(condition))
    if (
      (node.styleRules ?? []).some(
        (rule) =>
          rule.target === "element" &&
          authoredDisplay(rule.groups.display?.display),
      )
    )
      return inapplicable(
        "A state of this element authors a display, so a state line clamp isn't applied (it would override that display).",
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
