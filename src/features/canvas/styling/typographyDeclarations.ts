import type { GeneratedDeclaration } from "@/features/canvas/styling/groupDeclarations";
import { isExportableColor } from "@/features/canvas/styling/cssValueSafety";
import type { CssDeclaration } from "@/features/canvas/types/documentDefaultStyle";
import {
  bridgeFieldsOf,
  type TypographyBridgeField,
} from "@/features/editor/rules/typographyRules";
import {
  FONT_VARIATION_AXIS_PATTERN,
  type FontVariantLigatures,
  type FontVariantNumeric,
  type TextEmphasis,
  type TextShadowList,
} from "@/features/editor/types/typographyExtensions";
import type { LengthIn } from "@/features/editor/types/sizing";
import type { TypographySettings } from "@/features/editor/types/typography";

/*
 * BC-17.7.B — CSS for the format 4.3 typography fields, shared by the base
 * styling and every rule of every surface (Design, Preview, Export: one
 * compiler). Values come from the strict schemas (typed keywords, bounded
 * numbers, unit allow-lists); free text is limited to colours (re-checked
 * with isExportableColor before they are printed) and to the font feature
 * tags / variation axes (re-checked against their own patterns and printed
 * as quoted strings). Nothing is concatenated from unvalidated input.
 * Internal ids (text shadows) are never printed; disabled shadows aren't.
 *
 * Vendor forms, standard last so engines that support it use it:
 * -webkit-hyphens (WebKit), -webkit-text-emphasis-* (WebKit), and the
 * -webkit-line-clamp sequence (no engine supports standard line-clamp).
 */

const length = (value: LengthIn<string>): string =>
  value.value === 0 ? "0" : `${value.value}${value.unit}`;

const FEATURE_TAG = /^[a-z0-9]{4}$/;

export function textShadowValue(list: TextShadowList): string | undefined {
  const parts: string[] = [];
  for (const entry of list) {
    if (!entry.enabled || !isExportableColor(entry.color)) continue;
    parts.push(
      `${length(entry.offsetX)} ${length(entry.offsetY)} ${entry.blur ? length(entry.blur) : "0"} ${entry.color.trim()}`,
    );
  }
  return parts.length > 0 ? parts.join(", ") : undefined;
}

function numericValue(numeric: FontVariantNumeric): string {
  const parts: string[] = [];
  if (numeric.figure) parts.push(numeric.figure);
  if (numeric.spacing) parts.push(numeric.spacing);
  if (numeric.fraction) parts.push(numeric.fraction);
  if (numeric.ordinal) parts.push("ordinal");
  if (numeric.slashedZero) parts.push("slashed-zero");
  return parts.join(" ");
}

function ligaturesValue(ligatures: FontVariantLigatures): string {
  if ("keyword" in ligatures) return ligatures.keyword;
  const parts: string[] = [];
  const flag = (on: boolean | undefined, name: string, off = `no-${name}`) => {
    if (on !== undefined) parts.push(on ? name : off);
  };
  flag(ligatures.common, "common-ligatures");
  flag(ligatures.discretionary, "discretionary-ligatures");
  flag(ligatures.historical, "historical-ligatures");
  flag(ligatures.contextual, "contextual");
  return parts.join(" ");
}

function emphasisStyle(style: NonNullable<TextEmphasis["style"]>): string {
  return "keyword" in style ? style.keyword : `${style.fill} ${style.shape}`;
}

/**
 * The line-clamp sequence (display -webkit-box, vertical orientation, the
 * clamp, and overflow hidden unless the same source authors an overflow).
 * BC-17.7.B.1: printed LAST in its rule — after the source's own
 * (block-only, typographyRules.lineClampApplicability) display, which
 * would otherwise replace -webkit-box and leave a clamp that never clamps.
 * An authored overflow is left to the author (no overflow declaration).
 */
export function lineClampDeclarations(
  typography: TypographySettings | undefined,
  authoredOverflow: boolean,
): GeneratedDeclaration[] {
  if (typography?.lineClamp === undefined) return [];
  const out: GeneratedDeclaration[] = [
    ["display", "-webkit-box"],
    ["-webkit-box-orient", "vertical"],
    ["-webkit-line-clamp", String(typography.lineClamp)],
  ];
  if (!authoredOverflow) out.push(["overflow", "hidden"]);
  return out;
}

/**
 * The format 4.3 typography declarations, in a fixed order (the line clamp
 * is printed separately, lineClampDeclarations).
 */
export function typographyExtensionDeclarations(
  typography: TypographySettings | undefined,
): GeneratedDeclaration[] {
  const out: GeneratedDeclaration[] = [];
  if (!typography) return out;
  const t = typography;
  if (t.textTransform) out.push(["text-transform", t.textTransform]);
  if (t.wordSpacing)
    out.push([
      "word-spacing",
      "keyword" in t.wordSpacing
        ? t.wordSpacing.keyword
        : length(t.wordSpacing),
    ]);
  if (t.textIndent) out.push(["text-indent", length(t.textIndent)]);
  if (t.whiteSpace) out.push(["white-space", t.whiteSpace]);
  if (t.textWrap) out.push(["text-wrap", t.textWrap]);
  if (t.textOverflow) out.push(["text-overflow", t.textOverflow]);
  if (t.hyphens) {
    out.push(["-webkit-hyphens", t.hyphens]);
    out.push(["hyphens", t.hyphens]);
  }
  if (t.wordBreak) out.push(["word-break", t.wordBreak]);
  if (t.overflowWrap) out.push(["overflow-wrap", t.overflowWrap]);
  if (t.lineBreak) out.push(["line-break", t.lineBreak]);
  if (t.verticalAlign)
    out.push([
      "vertical-align",
      "keyword" in t.verticalAlign
        ? t.verticalAlign.keyword
        : length(t.verticalAlign),
    ]);
  if (t.textDecorationStyle)
    out.push(["text-decoration-style", t.textDecorationStyle]);
  if (t.textDecorationColor && isExportableColor(t.textDecorationColor))
    out.push(["text-decoration-color", t.textDecorationColor.trim()]);
  if (t.textDecorationThickness)
    out.push([
      "text-decoration-thickness",
      "keyword" in t.textDecorationThickness
        ? t.textDecorationThickness.keyword
        : length(t.textDecorationThickness),
    ]);
  if (t.textUnderlineOffset)
    out.push([
      "text-underline-offset",
      "keyword" in t.textUnderlineOffset
        ? t.textUnderlineOffset.keyword
        : length(t.textUnderlineOffset),
    ]);
  if (t.textUnderlinePosition)
    out.push(["text-underline-position", t.textUnderlinePosition]);
  const emphasis = t.textEmphasis;
  if (emphasis?.style) {
    const value = emphasisStyle(emphasis.style);
    out.push(["-webkit-text-emphasis-style", value]);
    out.push(["text-emphasis-style", value]);
  }
  if (emphasis?.color && isExportableColor(emphasis.color)) {
    out.push(["-webkit-text-emphasis-color", emphasis.color.trim()]);
    out.push(["text-emphasis-color", emphasis.color.trim()]);
  }
  if (emphasis?.position) {
    out.push(["-webkit-text-emphasis-position", emphasis.position]);
    out.push(["text-emphasis-position", emphasis.position]);
  }
  if (t.textShadow) {
    const value = textShadowValue(t.textShadow);
    if (value) out.push(["text-shadow", value]);
  }
  if (t.fontVariantCaps) out.push(["font-variant-caps", t.fontVariantCaps]);
  if (t.fontVariantNumeric) {
    const value = numericValue(t.fontVariantNumeric);
    if (value) out.push(["font-variant-numeric", value]);
  }
  if (t.fontVariantLigatures) {
    const value = ligaturesValue(t.fontVariantLigatures);
    if (value) out.push(["font-variant-ligatures", value]);
  }
  if (t.fontKerning) out.push(["font-kerning", t.fontKerning]);
  if (t.fontStretch)
    out.push([
      "font-stretch",
      "keyword" in t.fontStretch
        ? t.fontStretch.keyword
        : `${t.fontStretch.percent}%`,
    ]);
  if (t.fontOpticalSizing)
    out.push(["font-optical-sizing", t.fontOpticalSizing]);
  if (t.fontFeatureSettings) {
    const parts = t.fontFeatureSettings
      .filter((entry) => FEATURE_TAG.test(entry.tag))
      .map((entry) => `"${entry.tag}" ${entry.value}`);
    if (parts.length > 0)
      out.push(["font-feature-settings", parts.join(", "), true]);
  }
  if (t.fontVariationSettings) {
    const parts = t.fontVariationSettings
      .filter(
        (entry) =>
          FONT_VARIATION_AXIS_PATTERN.test(entry.axis) &&
          Number.isFinite(entry.value),
      )
      .map((entry) => `"${entry.axis}" ${entry.value}`);
    if (parts.length > 0)
      out.push(["font-variation-settings", parts.join(", "), true]);
  }
  return out;
}

/** The CSS property each bridge field inherits. */
const BRIDGE_PROPERTY: Readonly<Record<TypographyBridgeField, string>> = {
  color: "color",
  fontFamily: "font-family",
  fontStyle: "font-style",
  letterSpacing: "letter-spacing",
  wordSpacing: "word-spacing",
  textTransform: "text-transform",
  textAlign: "text-align",
  lineHeight: "line-height",
};

/** OD-3 bridge declarations for a container's typography group: `inherit` for every bridge field it authors. */
export function bridgeDeclarations(
  typography: TypographySettings | undefined,
): CssDeclaration[] {
  return bridgeFieldsOf(typography).map((field) => [
    BRIDGE_PROPERTY[field],
    "inherit",
  ]);
}
