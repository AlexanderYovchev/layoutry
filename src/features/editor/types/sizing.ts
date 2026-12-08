/**
 * BC-17.7.A — the typed sizing foundation (project format 4.3).
 *
 * Sizes have their OWN unit set (SIZE_UNITS): the dynamic/small/large
 * viewport units are valid here and nowhere else, so adding them never makes
 * them valid in font sizes, borders or spacing (those keep CssUnit). Grid
 * fractions (fr) are a separate, track-only representation (gridTracks.ts).
 *
 * Every consuming property has its own value type and validator (the
 * QA-07 validation matrix, schemas/sizingSchemas.ts):
 *   width / height ............ length ≥ 0 | auto | min-content |
 *                               max-content | fit-content | stretch
 *   min-width / min-height .... legacy px number | length ≥ 0 | auto |
 *                               min-content | max-content | fit-content | stretch
 *   max-width / max-height .... legacy px number | length ≥ 0 | none |
 *                               min-content | max-content | fit-content | stretch
 *   inline-size / block-size .. as width/height (legacy CssLengthValue kept)
 *   min/max inline/block ...... as min/max (legacy CssLengthValue kept)
 *   flex-basis ................ legacy px number | "auto" | length ≥ 0 |
 *                               content | min-content | max-content | fit-content
 *   gaps ...................... legacy px number | length ≥ 0
 * Future compiler fallback order for `stretch` (BC-17.7.D): print
 * `-webkit-fill-available`, then `-moz-available`, then `stretch` (the
 * standard form last, so engines that support it use it; O15 probe: Chromium
 * and WebKit accept `stretch`, Firefox only `-moz-available`).
 *
 * Modeled vs rendered (Stage A): width/height in px are rendered exactly as
 * before; every other SizeValue (relative units, keywords) is persisted and
 * validated but NOT rendered or authorable until BC-17.7.D.
 */

/** Length units valid for box sizes (not for typography, borders or spacing). */
export const SIZE_UNITS = [
  "px",
  "%",
  "rem",
  "em",
  "vw",
  "vh",
  "dvh",
  "svh",
  "lvh",
  "dvw",
  "svw",
  "lvw",
] as const;
export type SizeUnit = (typeof SIZE_UNITS)[number];

/**
 * A non-negative size length, |value| ≤ 1e6 when authored. A.1 (A-QA-01):
 * an element's persisted node.size px axis carries any finite number (the
 * format ≤ 4.2 acceptance it migrates from; elementSizeSchema).
 */
export interface SizeLength {
  value: number;
  unit: SizeUnit;
}
export const MAX_SIZE_MAGNITUDE = 1_000_000;

export const WIDTH_KEYWORDS = [
  "auto",
  "min-content",
  "max-content",
  "fit-content",
  "stretch",
] as const;
export type WidthKeyword = (typeof WIDTH_KEYWORDS)[number];
export const MIN_SIZE_KEYWORDS = WIDTH_KEYWORDS;
export const MAX_SIZE_KEYWORDS = [
  "none",
  "min-content",
  "max-content",
  "fit-content",
  "stretch",
] as const;
export type MaxSizeKeyword = (typeof MAX_SIZE_KEYWORDS)[number];
export const FLEX_BASIS_KEYWORDS = [
  "content",
  "min-content",
  "max-content",
  "fit-content",
] as const;
export type FlexBasisKeyword = (typeof FLEX_BASIS_KEYWORDS)[number];

/** width / height / inline-size / block-size. */
export type SizeValue = SizeLength | { keyword: WidthKeyword };
/** min-width / min-height / min-inline-size / min-block-size (typed form). */
export type MinSizeValue = SizeLength | { keyword: WidthKeyword };
/** max-width / max-height / max-inline-size / max-block-size (typed form). */
export type MaxSizeValue = SizeLength | { keyword: MaxSizeKeyword };
/** Row/column gaps (typed form; legacy px numbers stay valid where they were). */
export type GapLength = SizeLength;

/**
 * BC-17.7.A — the element's authored Flow width and height, each axis
 * independent (replaces the coupled px pair ElementDimensions.preferredWidth/
 * preferredHeight of format ≤ 4.2). Unset axis = the CSS initial value
 * (auto); an explicit { keyword: "auto" } is stored and is distinct from
 * unset. Free-layout children never use this: their box is freeLayout.
 */
export interface ElementSize {
  width?: SizeValue;
  height?: SizeValue;
}

/**
 * The west/north resize shift of a Flow element (format ≤ 4.2:
 * dimensions.offsetX/offsetY), printed as margin-left/margin-top. Only stored
 * when non-zero (a zero offset prints nothing, so it is equivalent to none).
 */
export interface FlowOffset {
  x: number;
  y: number;
}

export function isSizeLength(value: unknown): value is SizeLength {
  return (
    typeof value === "object" &&
    value !== null &&
    "unit" in value &&
    "value" in value
  );
}

/** The px value of a size, or undefined for any other unit or keyword. */
export function pxOf(value: SizeValue | undefined): number | undefined {
  return value !== undefined && isSizeLength(value) && value.unit === "px"
    ? value.value
    : undefined;
}

export const px = (value: number): SizeLength => ({ value, unit: "px" });

/** A length restricted to a property-specific unit set (BC-17.7.A: every new structured length names its units exactly). */
export interface LengthIn<U extends string> {
  value: number;
  unit: U;
}
/** Text lengths (indent, word spacing, decoration, vertical-align, radii components, scroll edges). */
export type TextLength = LengthIn<"px" | "rem" | "em" | "%">;
/** Shadow offsets/blur, column rule width, border-image outset lengths. */
export type FixedLength = LengthIn<"px" | "rem" | "em">;

// --- BC-17.7.D: CSS text and field-specific forms -------------------------

/** Any typed size form (width/height, min, max, logical) — a length or a keyword. */
export type AnySizeValue = SizeLength | { keyword: WidthKeyword | MaxSizeKeyword };

/** Whether a typed size is a length (not a keyword). */
export function isLengthSize(value: AnySizeValue | undefined): value is SizeLength {
  return value !== undefined && isSizeLength(value);
}

/** The CSS text of a typed size ("50%", "24rem", "fit-content"); `stretch` prints its standard form (the compiler adds the vendor fallbacks). */
export function sizeValueCss(value: AnySizeValue): string {
  return isSizeLength(value) ? `${value.value}${value.unit}` : value.keyword;
}

/**
 * QA-07 — the fallback ORDER `stretch` compiles to, one declaration each:
 * the vendor forms first, the standard form last, so an engine that
 * understands `stretch` uses it and one that doesn't keeps the last vendor
 * form it accepts (O15 probe: Chromium and WebKit accept
 * -webkit-fill-available, Firefox -moz-available).
 */
export const STRETCH_DECLARATION_VALUES = ["-webkit-fill-available", "-moz-available", "stretch"] as const;

/** The properties whose `stretch` value expands into STRETCH_DECLARATION_VALUES. */
export const STRETCH_SIZING_PROPERTIES: ReadonlySet<string> = new Set([
  "width",
  "height",
  "min-width",
  "min-height",
  "max-width",
  "max-height",
  "inline-size",
  "block-size",
  "min-inline-size",
  "min-block-size",
  "max-inline-size",
  "max-block-size",
]);

/** Display labels for the sizing keywords (Inspector). */
export const SIZE_KEYWORD_LABELS: Readonly<Record<WidthKeyword | MaxSizeKeyword, string>> = {
  auto: "Auto",
  none: "None",
  "min-content": "Min content",
  "max-content": "Max content",
  "fit-content": "Fit content",
  stretch: "Stretch",
};

/** A short human description of a size value ("50%", "Fit content"). */
export function sizeValueLabel(value: AnySizeValue): string {
  return isSizeLength(value) ? `${value.value}${value.unit}` : SIZE_KEYWORD_LABELS[value.keyword];
}
