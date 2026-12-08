import type { RadiusValue } from "@/features/editor/types/borderRadius";
import type {
  GridAreas,
  TrackListEntry,
  TrackSize,
} from "@/features/editor/types/gridTracks";
import type {
  FontFeatureSetting,
  FontVariationSetting,
  TextShadowList,
} from "@/features/editor/types/typographyExtensions";

/**
 * BC-17.7.A — QA-03: effective-value comparison of the new structured values
 * (the multi-selection Mixed contract compares what renders, not record
 * identity). Pure; Inspector integration belongs to each functional stage.
 *
 * Three answers:
 * - "equal": the two values render identically in every context;
 * - "different": they reliably render differently;
 * - "unknown": equality depends on layout context this function doesn't
 *   have (e.g. 1em vs 16px, 50% vs 200px, an auto-fill repeat's count) —
 *   callers show Unknown, never Equal and never a guessed Mixed.
 * Declared keywords and track functions compare as declared values
 * (min-content ≠ max-content, 1fr ≠ 200px), like the existing contract.
 *
 * Rules: internal ids never matter; order is kept where CSS depends on it
 * (shadow paint order, track order); order is ignored where it can't matter
 * (font features/variations: duplicates are refused by the schema, so the
 * order of distinct tags/axes has no effect); a disabled shadow is not
 * rendered, so it is left out; an omitted blur is 0; a zero length is zero
 * in every unit; repeat(n, …) with a fixed n equals its expansion; an
 * elliptical radius with x = y equals the circular radius.
 */
export type Comparison = "equal" | "different" | "unknown";

interface Length {
  value: number;
  unit: string;
}

function combine(results: Iterable<Comparison>): Comparison {
  let unknown = false;
  for (const result of results) {
    if (result === "different") return "different";
    if (result === "unknown") unknown = true;
  }
  return unknown ? "unknown" : "equal";
}

/** Two lengths: same unit compares by value; zero is zero in any unit; otherwise context decides. */
export function compareLengths(a: Length, b: Length): Comparison {
  if (a.value === 0 && b.value === 0) return "equal";
  if (a.unit === b.unit) return a.value === b.value ? "equal" : "different";
  return "unknown";
}

const ZERO_PX: Length = { value: 0, unit: "px" };

/** text-shadow lists: rendered entries only, in paint order, ids ignored. */
export function compareTextShadows(
  a: TextShadowList | undefined,
  b: TextShadowList | undefined,
): Comparison {
  const left = (a ?? []).filter((entry) => entry.enabled);
  const right = (b ?? []).filter((entry) => entry.enabled);
  if (left.length !== right.length) return "different";
  return combine(
    left.map((entry, index) => {
      const other = right[index];
      // Colours are compared as authored text: equal text renders equally;
      // different text may still be the same colour, so it's not "different".
      const color: Comparison =
        entry.color.trim().toLowerCase() === other.color.trim().toLowerCase()
          ? "equal"
          : "unknown";
      return combine([
        compareLengths(entry.offsetX, other.offsetX),
        compareLengths(entry.offsetY, other.offsetY),
        compareLengths(entry.blur ?? ZERO_PX, other.blur ?? ZERO_PX),
        color,
      ]);
    }),
  );
}

function compareTrackSizes(a: TrackSize, b: TrackSize): Comparison {
  // Different track functions (a length vs a keyword vs fr…) are different
  // declared values, as are different keywords: they compute differently
  // even where one layout happens to give them the same used size.
  if (a.kind !== b.kind) return "different";
  switch (a.kind) {
    case "length":
      return b.kind === "length"
        ? compareLengths(a.length, b.length)
        : "unknown";
    case "keyword":
      return b.kind === "keyword" && a.keyword === b.keyword
        ? "equal"
        : "different";
    case "fr":
      return b.kind === "fr"
        ? a.fr === b.fr
          ? "equal"
          : "different"
        : "unknown";
    case "fit-content":
      return b.kind === "fit-content"
        ? compareLengths(a.limit, b.limit)
        : "unknown";
    // BC-17.7.D: min(a, b) compares argument by argument (the same arguments render the same).
    case "min":
      return b.kind === "min"
        ? combine([compareLengths(a.lengths[0], b.lengths[0]), compareLengths(a.lengths[1], b.lengths[1])])
        : "unknown";
    case "minmax":
      if (b.kind !== "minmax") return "unknown";
      return combine([
        compareTrackSizes(a.min, b.min),
        compareTrackSizes(a.max, b.max),
      ]);
  }
}

type FlatTrack =
  | { kind: "size"; size: TrackSize }
  | {
      kind: "auto-repeat";
      count: "auto-fill" | "auto-fit";
      tracks: TrackSize[];
    };

/** Expands fixed-count repeats; an auto-repeat stays one opaque entry. */
function flattenTracks(list: readonly TrackListEntry[]): FlatTrack[] {
  const out: FlatTrack[] = [];
  for (const entry of list) {
    if (entry.kind === "track") out.push({ kind: "size", size: entry.size });
    else if (typeof entry.count === "number")
      for (let time = 0; time < entry.count; time++)
        for (const size of entry.tracks) out.push({ kind: "size", size });
    else
      out.push({
        kind: "auto-repeat",
        count: entry.count,
        tracks: entry.tracks,
      });
  }
  return out;
}

/** Grid track lists: order kept, ids ignored, fixed repeats equal their expansion. */
export function compareTrackLists(
  a: readonly TrackListEntry[] | undefined,
  b: readonly TrackListEntry[] | undefined,
): Comparison {
  const left = flattenTracks(a ?? []);
  const right = flattenTracks(b ?? []);
  if (left.length !== right.length) {
    // An auto-repeat's track count is decided by the container's size.
    return left.some((track) => track.kind === "auto-repeat") ||
      right.some((track) => track.kind === "auto-repeat")
      ? "unknown"
      : "different";
  }
  return combine(
    left.map((track, index) => {
      const other = right[index];
      if (track.kind === "size" && other.kind === "size")
        return compareTrackSizes(track.size, other.size);
      if (track.kind === "auto-repeat" && other.kind === "auto-repeat") {
        if (
          track.count !== other.count ||
          track.tracks.length !== other.tracks.length
        )
          return "unknown";
        return combine(
          track.tracks.map((size, at) =>
            compareTrackSizes(size, other.tracks[at]),
          ),
        );
      }
      return "unknown";
    }),
  );
}

/** Named grid areas: the same cell matrix (the schema already guarantees each shape is valid). */
export function compareGridAreas(
  a: GridAreas | undefined,
  b: GridAreas | undefined,
): Comparison {
  const left = a ?? [];
  const right = b ?? [];
  if (left.length !== right.length) return "different";
  return left.every(
    (row, at) =>
      row.length === right[at].length &&
      row.every((cell, column) => cell === right[at][column]),
  )
    ? "equal"
    : "different";
}

/** font-feature-settings: an unordered set of distinct tags. */
export function compareFontFeatures(
  a: readonly FontFeatureSetting[] | undefined,
  b: readonly FontFeatureSetting[] | undefined,
): Comparison {
  const key = (list: readonly FontFeatureSetting[] | undefined) =>
    [...(list ?? [])]
      .sort((x, y) => (x.tag < y.tag ? -1 : x.tag > y.tag ? 1 : 0))
      .map((entry) => `${entry.tag}=${entry.value}`)
      .join(",");
  return key(a) === key(b) ? "equal" : "different";
}

/** font-variation-settings: an unordered set of distinct axes. */
export function compareFontVariations(
  a: readonly FontVariationSetting[] | undefined,
  b: readonly FontVariationSetting[] | undefined,
): Comparison {
  const key = (list: readonly FontVariationSetting[] | undefined) =>
    [...(list ?? [])]
      .sort((x, y) => (x.axis < y.axis ? -1 : x.axis > y.axis ? 1 : 0))
      .map((entry) => `${entry.axis}=${entry.value}`)
      .join(",");
  return key(a) === key(b) ? "equal" : "different";
}

/** A corner radius: circular r equals elliptical r / r. */
export function compareRadii(
  a: RadiusValue | undefined,
  b: RadiusValue | undefined,
): Comparison {
  const axes = (value: RadiusValue | undefined): [Length, Length] => {
    if (value === undefined) return [ZERO_PX, ZERO_PX];
    return "x" in value ? [value.x, value.y] : [value, value];
  };
  const [ax, ay] = axes(a);
  const [bx, by] = axes(b);
  return combine([compareLengths(ax, bx), compareLengths(ay, by)]);
}
