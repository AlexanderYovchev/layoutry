import type {
  CssLengthValue,
  CssUnit,
} from "@/features/editor/types/typography";

/**
 * BC-17.7.A — a widened length field (legacy CssLengthValue | typed size)
 * read as the legacy length it was before format 4.3: a value object whose
 * unit is a legacy CssUnit; undefined for keywords and the size-only units.
 * Consumers that render or edit "as before" use this, so format ≤ 4.2 data
 * behaves identically and the new forms stay persisted-only until their stage.
 */
const LEGACY_UNITS: readonly CssUnit[] = [
  "px",
  "%",
  "rem",
  "em",
  "vw",
  "vh",
  "unitless",
  "deg",
];

function isLegacyUnit(unit: unknown): unit is CssUnit {
  return LEGACY_UNITS.some((candidate) => candidate === unit);
}

export function legacyLength(value: unknown): CssLengthValue | undefined {
  if (
    typeof value !== "object" ||
    value === null ||
    !("unit" in value) ||
    !("value" in value)
  )
    return undefined;
  const { unit, value: amount } = value;
  if (typeof amount !== "number" || !isLegacyUnit(unit)) return undefined;
  return { value: amount, unit };
}
