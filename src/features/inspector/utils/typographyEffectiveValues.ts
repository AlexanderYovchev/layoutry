import type { TypographySettings } from "@/features/editor/types/typography";
import {
  normalizeCssValue,
  UNMEASURABLE_ROW,
  type MeasuredStyles,
} from "@/features/inspector/utils/effectiveCss";

/**
 * BC-17.7.B.1 (B-QA-01) — the EFFECTIVE value of every Stage B typography
 * field for multi-selection Mixed/Unknown, on the existing effective-value
 * architecture (effectiveCss / useRenderedStyles, BC-10.3, BC-17.5.1 O11):
 * what each selected element's rendered Canvas element (or edited
 * pseudo-element) computes — which already includes its Default and every
 * rule that applies under the Design simulation (forced states, compound
 * and ancestor rules, D3 + Disabled order), tag defaults, native
 * inheritance, the OD-3 container bridge, relative units and direction —
 * read once per element, normalized per field, then compared.
 *
 * - Two different known values → Mixed (even when others are unknown).
 * - An element that can't be read (not rendered; a state is edited and it
 *   can't be measured; an unmeasurable pseudo-element such as ::selection)
 *   → Unknown. Never an authored guess: an authored value in a state is
 *   not demonstrably what renders.
 * - Structured values compare as the browser prints them: text shadows
 *   (ids and disabled shadows are never printed), the OpenType feature and
 *   variable-axis lists (order-insensitive, "1" = on), and the
 *   font-variant keyword sets (order-insensitive).
 * Display only: nothing measured is written, and the authored indicator,
 * reset and CSS clipboard keep using the authored values.
 */

export type TypographyField = keyof TypographySettings;

type Kind = "keyword" | "length" | "color" | "tokens" | "list" | "shadow";

interface ReadingSlot {
  /** Alternatives for one computed value (standard first, then a vendor form). */
  properties: readonly string[];
  kind: Kind;
}

interface FieldReading {
  /** One entry per computed value. */
  slots: readonly ReadingSlot[];
}

const one = (property: string, kind: Kind): FieldReading => ({
  slots: [{ properties: [property], kind }],
});

/** Every Stage B field → the computed CSS it renders as. */
export const TYPOGRAPHY_FIELD_READINGS: Readonly<
  Partial<Record<TypographyField, FieldReading>>
> = {
  textTransform: one("text-transform", "keyword"),
  wordSpacing: one("word-spacing", "length"),
  textIndent: one("text-indent", "length"),
  whiteSpace: one("white-space", "keyword"),
  textWrap: one("text-wrap", "keyword"),
  textOverflow: one("text-overflow", "keyword"),
  hyphens: {
    slots: [{ properties: ["hyphens", "-webkit-hyphens"], kind: "keyword" }],
  },
  wordBreak: one("word-break", "keyword"),
  overflowWrap: one("overflow-wrap", "keyword"),
  lineBreak: one("line-break", "keyword"),
  verticalAlign: one("vertical-align", "length"),
  lineClamp: one("-webkit-line-clamp", "keyword"),
  textDecorationStyle: one("text-decoration-style", "keyword"),
  textDecorationColor: one("text-decoration-color", "color"),
  textDecorationThickness: one("text-decoration-thickness", "length"),
  textUnderlineOffset: one("text-underline-offset", "length"),
  textUnderlinePosition: one("text-underline-position", "tokens"),
  textEmphasis: {
    slots: [
      {
        properties: ["text-emphasis-style", "-webkit-text-emphasis-style"],
        kind: "keyword",
      },
      {
        properties: ["text-emphasis-color", "-webkit-text-emphasis-color"],
        kind: "color",
      },
      {
        properties: [
          "text-emphasis-position",
          "-webkit-text-emphasis-position",
        ],
        kind: "tokens",
      },
    ],
  },
  textShadow: one("text-shadow", "shadow"),
  fontVariantCaps: one("font-variant-caps", "keyword"),
  fontVariantNumeric: one("font-variant-numeric", "tokens"),
  fontVariantLigatures: one("font-variant-ligatures", "tokens"),
  fontKerning: one("font-kerning", "keyword"),
  fontStretch: one("font-stretch", "keyword"),
  fontOpticalSizing: one("font-optical-sizing", "keyword"),
  fontFeatureSettings: one("font-feature-settings", "list"),
  fontVariationSettings: one("font-variation-settings", "list"),
  direction: one("direction", "keyword"),
  unicodeBidi: one("unicode-bidi", "keyword"),
  writingMode: one("writing-mode", "keyword"),
  textOrientation: one("text-orientation", "keyword"),
};

/** Every computed property any reading uses (one getComputedStyle per element reads them all). */
export const TYPOGRAPHY_MEASURED_PROPERTIES: readonly string[] = [
  ...new Set(
    Object.values(TYPOGRAPHY_FIELD_READINGS).flatMap((reading) =>
      reading ? reading.slots.flatMap((slot) => slot.properties) : [],
    ),
  ),
];

/** Splits a comma-separated list at top level (commas inside parentheses, e.g. rgb(), stay). */
export function splitTopLevel(text: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (char === "(") depth += 1;
    else if (char === ")") depth = Math.max(0, depth - 1);
    else if (char === "," && depth === 0) {
      parts.push(text.slice(start, index));
      start = index + 1;
    }
  }
  parts.push(text.slice(start));
  return parts.map((part) => part.trim()).filter((part) => part !== "");
}

const collapse = (text: string) => text.trim().replace(/\s+/g, " ");

/** One list entry ('"smcp" 1', "'wght' 700") in one form: double quotes, the "on" value of a feature dropped. */
function listEntry(entry: string): string {
  const match = /^["']([^"']*)["']\s*(.*)$/.exec(collapse(entry));
  if (!match) return collapse(entry).toLowerCase();
  const value = match[2] === "" || match[2] === "on" ? "1" : match[2];
  const number = Number(value);
  return `"${match[1]}" ${Number.isFinite(number) ? String(number) : value}`;
}

/** A computed value in one canonical text for its kind. */
export function normalizeTypographyComputed(value: string, kind: Kind): string {
  switch (kind) {
    case "keyword":
      return collapse(value).toLowerCase();
    case "length":
    case "color":
      return normalizeCssValue(value, kind);
    case "tokens":
      return collapse(value).toLowerCase().split(" ").sort().join(" ");
    case "list": {
      const text = collapse(value);
      if (text === "normal" || text === "") return "normal";
      return splitTopLevel(text).map(listEntry).sort().join(", ");
    }
    case "shadow":
      return splitTopLevel(collapse(value))
        .map((part) => collapse(part).toLowerCase())
        .join(", ");
  }
}

/**
 * One element's effective value of `field`, normalized; undefined when it
 * can't be read (Unknown). `measured` comes from useRenderedStyles with
 * TYPOGRAPHY_MEASURED_PROPERTIES.
 */
export function effectiveTypographyValue(
  nodeId: string,
  field: TypographyField,
  measured: MeasuredStyles | null,
): string | undefined {
  const reading = TYPOGRAPHY_FIELD_READINGS[field];
  const row = measured?.get(nodeId);
  if (!reading || !row || row === UNMEASURABLE_ROW) return undefined;
  const values: string[] = [];
  for (const slot of reading.slots) {
    const value = slot.properties
      .map((property) => row[property])
      .find((candidate) => candidate !== undefined && candidate.trim() !== "");
    if (value === undefined) return undefined;
    values.push(normalizeTypographyComputed(value, slot.kind));
  }
  return values.join(" | ");
}

/**
 * One entry of a normalized feature / axis list ('"liga" 0, "smcp" 1'):
 * the value of `key`, or "unset" when the list doesn't name it — for the
 * per-tag / per-axis rows.
 */
export function listEntryValue(normalized: string, key: string): string {
  for (const entry of splitTopLevel(normalized)) {
    const match = /^"([^"]*)" (.*)$/.exec(entry);
    if (match && match[1] === key) return match[2];
  }
  return "unset";
}

/** Which of `candidates` a normalized keyword set contains (one part of font-variant-numeric / -ligatures), or "unset". */
export function tokenPart(
  normalized: string,
  candidates: readonly string[],
): string {
  const tokens = normalized.split(" ");
  return (
    candidates.filter((token) => tokens.includes(token)).join(" ") || "unset"
  );
}
