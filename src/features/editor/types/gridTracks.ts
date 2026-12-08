import type { SizeLength } from "@/features/editor/types/sizing";

/**
 * BC-17.7.A — typed Grid tracks and named areas (format 4.3; rendered and
 * authored from BC-17.7.C). Field-specific breadths (QA-04), following CSS
 * Grid Level 2:
 *   InflexibleBreadth = length ≥ 0 | min-content | max-content | auto
 *                     | min(length, length)          (format 4.5, BC-17.7.D)
 *   FlexBreadth       = { fr: number ≥ 0 }            (never a minimum)
 *   TrackSize         = InflexibleBreadth | FlexBreadth
 *                     | minmax(InflexibleBreadth, InflexibleBreadth | FlexBreadth)
 *                     | fit-content(length ≥ 0)
 *   FixedSize         = fixed length | minmax(fixed, any max)
 *                     | minmax(inflexible, fixed)       (auto-repeat only)
 *   TrackListEntry    = TrackSize | repeat(n 1–12, TrackSize[1–12])
 *                     | repeat(auto-fill|auto-fit, FixedSize[1–12])
 * Rules (validated in schemas/gridSchemas.ts): at most ONE auto-repeat in a
 * list, and with an auto-repeat every other entry must be a fixed size and
 * no intrinsic/flexible sizes may appear (CSS <auto-track-list>); no repeat
 * inside a repeat (no recursion); ≤ 24 entries; ≤ 12 tracks per repeat;
 * expanded track count ≤ 96 (bounded complexity). Each entry has a stable id
 * for list editing; ids never affect comparison (QA-03, normalize.ts).
 */

export const INTRINSIC_TRACK_KEYWORDS = [
  "min-content",
  "max-content",
  "auto",
] as const;
export type IntrinsicTrackKeyword = (typeof INTRINSIC_TRACK_KEYWORDS)[number];

/**
 * BC-17.7.D (OD-C1-1 Option B, format 4.5) — min(a, b) of two size lengths
 * (e.g. min(160px, 100%)): a <length-percentage>, so a FIXED breadth (it may
 * be the minimum of an auto-repeated minmax). Typed, never raw CSS; grid
 * track context only.
 */
export interface MinBreadth {
  kind: "min";
  lengths: [SizeLength, SizeLength];
}

export type InflexibleBreadth =
  | { kind: "length"; length: SizeLength }
  | { kind: "keyword"; keyword: IntrinsicTrackKeyword }
  | MinBreadth;
export interface FlexBreadth {
  kind: "fr";
  fr: number;
}
export type TrackSize =
  | InflexibleBreadth
  | FlexBreadth
  | {
      kind: "minmax";
      min: InflexibleBreadth;
      max: InflexibleBreadth | FlexBreadth;
    }
  | { kind: "fit-content"; limit: SizeLength };

export type TrackListEntry =
  | { id: string; kind: "track"; size: TrackSize }
  | {
      id: string;
      kind: "repeat";
      count: number | "auto-fill" | "auto-fit";
      tracks: TrackSize[];
    };
export type TrackList = TrackListEntry[];

export const MAX_TRACK_LIST_ENTRIES = 24;
export const MAX_REPEAT_TRACKS = 12;
export const MAX_REPEAT_COUNT = 12;
export const MAX_EXPANDED_TRACKS = 96;
export const MAX_FR = 1000;
/** grid-auto-rows / grid-auto-columns: 1–4 implicit track sizes (no repeat). */
export const MAX_AUTO_TRACKS = 4;

/**
 * Named areas: rows of cells; a cell is an area name or "." (empty).
 * Names: [a-z][a-z0-9-]{0,31}, not a CSS-wide/reserved keyword (so a name can
 * never inject syntax or collide with grid keywords). Rows have equal length,
 * ≤ 12 × 12, and each name covers exactly one filled rectangle.
 */
export type GridAreas = string[][];
export const MAX_AREA_ROWS = 12;
export const MAX_AREA_COLUMNS = 12;
export const GRID_AREA_NAME_PATTERN = /^[a-z][a-z0-9-]{0,31}$/;
export const RESERVED_AREA_NAMES: ReadonlySet<string> = new Set([
  "auto",
  "span",
  "none",
  "inherit",
  "initial",
  "unset",
  "revert",
  "revert-layer",
  "default",
  "subgrid",
  "dense",
  "row",
  "column",
]);
export const EMPTY_AREA_CELL = ".";

/** A grid line number: non-zero integer within ±100 (negative counts from the end). */
export const MAX_GRID_LINE = 100;
