import type { GapValue } from "@/features/editor/types/flowLayout";
import type { GridAreas, InflexibleBreadth, TrackList, TrackSize } from "@/features/editor/types/gridTracks";
import type { SizeLength } from "@/features/editor/types/sizing";

/*
 * BC-17.7.C — the CSS text of the typed Grid/Flex values (format 4.3,
 * validated by extendedStylingSchemas before they reach a document). One
 * serializer for Design, Preview and Export: every surface prints through
 * the same recipes, so there is no editor-only emulation. Every value is
 * built from closed enums, bounded numbers and pattern-checked area names,
 * so nothing here can carry stylesheet syntax (the shared structural check
 * still runs on the printed text).
 */

export function sizeLengthCss(length: SizeLength): string {
  return `${length.value}${length.unit}`;
}

/** A gap: a legacy px number stays a number (React prints `16px`, byte-identical to before); a typed length prints its unit. */
export function gapCss(gap: GapValue): number | string {
  if (typeof gap === "number") return gap;
  return gap.unit === "px" ? gap.value : sizeLengthCss(gap);
}

function inflexibleCss(breadth: InflexibleBreadth): string {
  if (breadth.kind === "length") return sizeLengthCss(breadth.length);
  // BC-17.7.D (format 4.5): min(a, b) — two validated lengths, never raw CSS.
  if (breadth.kind === "min") return `min(${sizeLengthCss(breadth.lengths[0])}, ${sizeLengthCss(breadth.lengths[1])})`;
  return breadth.keyword;
}

export function trackSizeCss(size: TrackSize): string {
  switch (size.kind) {
    case "length":
    case "keyword":
    case "min":
      return inflexibleCss(size);
    case "fr":
      return `${size.fr}fr`;
    case "minmax":
      return `minmax(${inflexibleCss(size.min)}, ${size.max.kind === "fr" ? `${size.max.fr}fr` : inflexibleCss(size.max)})`;
    case "fit-content":
      return `fit-content(${sizeLengthCss(size.limit)})`;
  }
}

/** grid-template-columns / -rows. Entry ids never print. */
export function trackListCss(list: TrackList): string {
  return list
    .map((entry) =>
      entry.kind === "track" ? trackSizeCss(entry.size) : `repeat(${entry.count}, ${entry.tracks.map(trackSizeCss).join(" ")})`,
    )
    .join(" ");
}

/** grid-auto-rows / grid-auto-columns (a plain size list, no repeat). */
export function autoTracksCss(sizes: readonly TrackSize[]): string {
  return sizes.map(trackSizeCss).join(" ");
}

/** grid-template-areas: one quoted string per row. */
export function gridAreasCss(areas: GridAreas): string {
  return areas.map((row) => `"${row.join(" ")}"`).join(" ");
}

/** The legacy column/row preset as a track list (`repeat(n, minmax(0, 1fr))`), as Checkpoint 3.5 always printed it. */
export function presetTrackCss(count: number): string {
  return `repeat(${count}, minmax(0, 1fr))`;
}
