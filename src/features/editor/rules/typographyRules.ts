import type { StylingApplicability } from "@/features/editor/rules/stylingContextPredicates";
import type { EditorElementNode } from "@/features/editor/types/document";
import type { StyleTargetId } from "@/features/editor/types/styleRules";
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
 * vertical box orientation, the clamp, overflow hidden) — where it can ever
 * be compiled without overriding an AUTHORED display or another layout
 * model. Element-wide (the same answer for Default and every state):
 * - only block text elements (paragraphs, headings, captions, legends) —
 *   never a list item (it would lose its marker), inline text, buttons,
 *   form controls or containers (Layoutry containers are flex columns, F1):
 *   no silent layout switch;
 * - some source must be able to render block: Default's display is block
 *   or unset, or an Element rule authors display: block.
 * WHEN a clamp renders is decided by the effective winning cascade
 * (BC-17.7.B.1.1, B1-QA-01, canvas lineClampPlan): while the winning
 * display is block and some matching source authors a clamp. Inapplicable
 * settings are kept and reported inactive.
 */
export function lineClampApplicability(
  node: EditorElementNode,
  /**
   * BC-17.7.B.2 (B2-OD-1): the clamped box — the element, or its ::before /
   * ::after generated box. A generated box is inline unless a rule of that
   * pseudo-element (its Default or a state) sets Display: Block; it is
   * never switched to a box implicitly, and the originating element's
   * layout is untouched.
   */
  target: StyleTargetId = "element",
): StylingApplicability {
  if (target !== "element") {
    if (target !== "before" && target !== "after")
      return inapplicable("Line clamping applies to generated boxes and text.");
    const block = (node.styleRules ?? []).some(
      (rule) =>
        rule.target === target && rule.groups.display?.display === "block",
    );
    return block
      ? APPLICABLE
      : inapplicable(
          "Line clamping a generated box needs Display: Block on this pseudo-element (Default or a state); an inline generated box is never turned into a box, so the clamp isn't applied.",
        );
  }
  if (!LINE_CLAMP_TEXT_TAGS.has(node.tag))
    return inapplicable(
      node.tag === "li"
        ? "Line clamping would remove the list item's marker, so it isn't applied to list items."
        : isTypographyBridgeContainer(node)
          ? "Line clamping would replace this container's layout (Layoutry containers lay out their children as a column), so it applies to paragraphs and headings only."
          : "Line clamping applies to paragraphs and headings.",
    );
  const defaultDisplay = node.display?.display;
  const blockSomewhere =
    defaultDisplay === undefined ||
    defaultDisplay === "block" ||
    (node.styleRules ?? []).some(
      (rule) =>
        rule.target === "element" && rule.groups.display?.display === "block",
    );
  if (!blockSomewhere)
    return inapplicable(
      "Line clamping needs a Block display, and neither Default nor any state of this element renders one, so the clamp isn't applied (the authored display is kept).",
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
