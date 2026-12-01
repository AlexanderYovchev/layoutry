import type { FixedLength, TextLength } from "@/features/editor/types/sizing";

/**
 * BC-17.7.A — typed typography extensions (format 4.3). Persisted and
 * validated now; rendered and authored from BC-17.7.B (the compiler does not
 * print them yet). Every value is an enum, a bounded number, a validated
 * colour string or a bounded list — no raw CSS.
 */

export const TEXT_TRANSFORM_VALUES = [
  "none",
  "capitalize",
  "uppercase",
  "lowercase",
  "full-width",
] as const;
export type TextTransformValue = (typeof TEXT_TRANSFORM_VALUES)[number];

export const WHITE_SPACE_VALUES = [
  "normal",
  "pre",
  "pre-wrap",
  "pre-line",
  "nowrap",
  "break-spaces",
] as const;
export type WhiteSpaceValue = (typeof WHITE_SPACE_VALUES)[number];

/** `text-wrap` (balance/pretty: O15 — balance in all engines, pretty Chromium + WebKit). */
export const TEXT_WRAP_VALUES = [
  "wrap",
  "nowrap",
  "balance",
  "pretty",
  "stable",
] as const;
export type TextWrapValue = (typeof TEXT_WRAP_VALUES)[number];

export const TEXT_OVERFLOW_VALUES = ["clip", "ellipsis"] as const;
export type TextOverflowValue = (typeof TEXT_OVERFLOW_VALUES)[number];

/** Line clamp: whole lines, 1–20 (prints -webkit-line-clamp + its -webkit-box display from BC-17.7.B). */
export const MAX_LINE_CLAMP = 20;

export const TEXT_DECORATION_STYLE_VALUES = [
  "solid",
  "double",
  "dotted",
  "dashed",
  "wavy",
] as const;
export type TextDecorationStyleValue =
  (typeof TEXT_DECORATION_STYLE_VALUES)[number];
/** `text-decoration-thickness`: auto | from-font | length. */
export type DecorationThickness =
  { keyword: "auto" | "from-font" } | TextLength;
/** `text-underline-offset`: auto | length. */
export type UnderlineOffset = { keyword: "auto" } | TextLength;
export const TEXT_UNDERLINE_POSITION_VALUES = [
  "auto",
  "under",
  "left",
  "right",
  "under left",
  "under right",
] as const;
export type TextUnderlinePositionValue =
  (typeof TEXT_UNDERLINE_POSITION_VALUES)[number];

export const FONT_VARIANT_CAPS_VALUES = [
  "normal",
  "small-caps",
  "all-small-caps",
  "petite-caps",
  "all-petite-caps",
  "unicase",
  "titling-caps",
] as const;
export type FontVariantCapsValue = (typeof FONT_VARIANT_CAPS_VALUES)[number];
/** `font-variant-numeric` as independent typed choices ("normal" = all unset). */
export interface FontVariantNumeric {
  figure?: "lining-nums" | "oldstyle-nums";
  spacing?: "proportional-nums" | "tabular-nums";
  fraction?: "diagonal-fractions" | "stacked-fractions";
  ordinal?: true;
  slashedZero?: true;
}
/** `font-variant-ligatures`: none | normal | typed toggles. */
export type FontVariantLigatures =
  | { keyword: "normal" | "none" }
  | {
      common?: boolean;
      discretionary?: boolean;
      historical?: boolean;
      contextual?: boolean;
    };
export const FONT_KERNING_VALUES = ["auto", "normal", "none"] as const;
export type FontKerningValue = (typeof FONT_KERNING_VALUES)[number];
export const FONT_STRETCH_KEYWORDS = [
  "ultra-condensed",
  "extra-condensed",
  "condensed",
  "semi-condensed",
  "normal",
  "semi-expanded",
  "expanded",
  "extra-expanded",
  "ultra-expanded",
] as const;
/** `font-stretch`: a keyword or a percentage 50–200. */
export type FontStretchValue =
  { keyword: (typeof FONT_STRETCH_KEYWORDS)[number] } | { percent: number };
export const FONT_OPTICAL_SIZING_VALUES = ["auto", "none"] as const;
export type FontOpticalSizingValue =
  (typeof FONT_OPTICAL_SIZING_VALUES)[number];

/**
 * `font-feature-settings` (QA-05: separate from variations). Tags come from a
 * fixed allow-list of registered OpenType feature tags; value 0 = off, 1 = on,
 * 2–99 = an alternate index (e.g. salt 2). Unique tags, ≤ 16 entries; order
 * as authored (comparison sorts by tag — CSS applies each tag once).
 */
export const FONT_FEATURE_TAGS = [
  "liga",
  "clig",
  "dlig",
  "hlig",
  "calt",
  "kern",
  "smcp",
  "c2sc",
  "pcap",
  "c2pc",
  "unic",
  "titl",
  "lnum",
  "onum",
  "pnum",
  "tnum",
  "frac",
  "afrc",
  "ordn",
  "zero",
  "sups",
  "subs",
  "sinf",
  "case",
  "cpsp",
  "swsh",
  "cswh",
  "salt",
  "hist",
  "ornm",
  "nalt",
  "ss01",
  "ss02",
  "ss03",
  "ss04",
  "ss05",
  "ss06",
  "ss07",
  "ss08",
  "ss09",
  "ss10",
  "ss11",
  "ss12",
  "ss13",
  "ss14",
  "ss15",
  "ss16",
  "ss17",
  "ss18",
  "ss19",
  "ss20",
  "cv01",
  "cv02",
  "cv03",
  "cv04",
  "cv05",
  "cv06",
  "cv07",
  "cv08",
  "cv09",
  "cv10",
] as const;
export type FontFeatureTag = (typeof FONT_FEATURE_TAGS)[number];
export interface FontFeatureSetting {
  tag: FontFeatureTag;
  value: number;
}
export const MAX_FONT_FEATURES = 16;
export const MAX_FONT_FEATURE_VALUE = 99;

/**
 * `font-variation-settings` (QA-05). Axis tags: the registered axes (wght,
 * wdth, ital, slnt, opsz) or a custom axis of exactly 4 upper-case ASCII
 * letters/digits (OpenType reserves upper-case for custom axes) — validated
 * by FONT_VARIATION_AXIS_PATTERN, so a tag can never carry CSS syntax.
 * Values are finite numbers within ±10000 (axis ranges are the font's; the
 * browser clamps). Unique axes, ≤ 16 entries; comparison sorts by axis.
 * Serialization (BC-17.7.B): `"wght" 650, "wdth" 87.5` in authored order.
 */
export const REGISTERED_VARIATION_AXES = [
  "wght",
  "wdth",
  "ital",
  "slnt",
  "opsz",
] as const;
export const FONT_VARIATION_AXIS_PATTERN =
  /^(wght|wdth|ital|slnt|opsz|[A-Z0-9]{4})$/;
export interface FontVariationSetting {
  axis: string;
  value: number;
}
export const MAX_FONT_VARIATIONS = 16;
export const MAX_FONT_VARIATION_MAGNITUDE = 10_000;

export const HYPHENS_VALUES = ["none", "manual", "auto"] as const;
export type HyphensValue = (typeof HYPHENS_VALUES)[number];
export const WORD_BREAK_VALUES = [
  "normal",
  "break-all",
  "keep-all",
  "auto-phrase",
] as const;
export type WordBreakValue = (typeof WORD_BREAK_VALUES)[number];
export const OVERFLOW_WRAP_VALUES = [
  "normal",
  "break-word",
  "anywhere",
] as const;
export type OverflowWrapValue = (typeof OVERFLOW_WRAP_VALUES)[number];
export const LINE_BREAK_VALUES = [
  "auto",
  "loose",
  "normal",
  "strict",
  "anywhere",
] as const;
export type LineBreakValue = (typeof LINE_BREAK_VALUES)[number];

export const VERTICAL_ALIGN_KEYWORDS = [
  "baseline",
  "sub",
  "super",
  "text-top",
  "text-bottom",
  "middle",
  "top",
  "bottom",
] as const;
export type VerticalAlignValue =
  { keyword: (typeof VERTICAL_ALIGN_KEYWORDS)[number] } | TextLength;

/** `word-spacing`: normal | length. */
export type WordSpacingValue = { keyword: "normal" } | TextLength;

/** `text-emphasis`: style (none, or fill + shape), colour, position. */
export const TEXT_EMPHASIS_SHAPES = [
  "dot",
  "circle",
  "double-circle",
  "triangle",
  "sesame",
] as const;
export interface TextEmphasis {
  style?:
    | { keyword: "none" }
    | { fill: "filled" | "open"; shape: (typeof TEXT_EMPHASIS_SHAPES)[number] };
  color?: string;
  position?: "over right" | "over left" | "under right" | "under left";
}

/**
 * `text-shadow` list (no spread, no inset — not text-shadow parameters).
 * Entries keep a stable id (list editing) and an enabled flag; order is CSS
 * order (first painted on top) and is preserved. ≤ 8 entries.
 */
export interface TextShadowEntry {
  id: string;
  enabled: boolean;
  offsetX: FixedLength;
  offsetY: FixedLength;
  blur?: FixedLength;
  color: string;
}
export type TextShadowList = TextShadowEntry[];
export const MAX_TEXT_SHADOWS = 8;

/** Bounds for typography lengths in this file (security, not UX). */
export const MAX_TYPOGRAPHY_MAGNITUDE = 10_000;
