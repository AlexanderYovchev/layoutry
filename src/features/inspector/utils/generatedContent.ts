import type { PredefinedCounterStyle } from "@/features/editor/types/counters";
import type {
  GlyphId,
  PseudoContent,
} from "@/features/editor/types/styleRules";

/** BC-17.6 — the glyph picker's understandable names (the printed characters stay CONTENT_GLYPHS). */
export const GLYPH_LABELS: Readonly<Record<GlyphId, string>> = {
  "arrow-right": "Arrow right",
  "arrow-left": "Arrow left",
  "arrow-up": "Arrow up",
  "arrow-down": "Arrow down",
  "chevron-right": "Chevron right",
  "chevron-left": "Chevron left",
  "triangle-right": "Triangle right",
  "triangle-down": "Triangle down",
  check: "Check mark",
  cross: "Cross",
  plus: "Plus",
  minus: "Minus",
  bullet: "Bullet",
  "middle-dot": "Middle dot",
  star: "Star",
  heart: "Heart",
  "quote-open": "Opening quote",
  "quote-close": "Closing quote",
  ellipsis: "Ellipsis",
  slash: "Slash",
  pipe: "Vertical bar",
  section: "Section sign",
};

/** BC-17.6 — numbering style names with an example. */
export const COUNTER_STYLE_LABELS: Readonly<
  Record<PredefinedCounterStyle, string>
> = {
  decimal: "1, 2, 3",
  "decimal-leading-zero": "01, 02, 03",
  "lower-roman": "i, ii, iii",
  "upper-roman": "I, II, III",
  "lower-alpha": "a, b, c",
  "upper-alpha": "A, B, C",
  "lower-greek": "α, β, γ",
  disc: "• (disc)",
  circle: "◦ (circle)",
  square: "▪ (square)",
  none: "None (hidden number)",
};

/**
 * Owner decision D2 (BC-17.6.1): the extended predefined styles (armenian,
 * georgian, hebrew, cjk-decimal, hiragana, katakana) stay unavailable in this
 * version (they may be reconsidered later; browsers do support them). The
 * type and schema list only the offered styles; nothing is ever substituted.
 */
export const EXTENDED_COUNTER_STYLE_NOTE =
  "Additional numbering styles (such as Armenian, Hebrew or Japanese) aren't available in this version.";

/** The characters that count toward the 200-character limit: text parts, separators and the alternative text (the schema's rule). */
export function contentTextLength(content: PseudoContent): number {
  if (content.kind === "empty") return 0;
  return (
    content.parts.reduce(
      (total, part) =>
        total +
        (part.kind === "text"
          ? part.text.length
          : part.kind === "counters"
            ? part.separator.length
            : 0),
      0,
    ) + (content.altText?.length ?? 0)
  );
}
