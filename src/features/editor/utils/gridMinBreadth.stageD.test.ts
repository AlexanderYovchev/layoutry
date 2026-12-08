import { describe, expect, it } from "vitest";
import { trackListCss, trackSizeCss } from "@/features/canvas/utils/gridTrackCss";
import { isFixedTrackSize, trackListSchema } from "@/features/editor/schemas/extendedStylingSchemas";
import type { GridContainerSettings } from "@/features/editor/types/flowLayout";
import type { MinBreadth, TrackList, TrackSize } from "@/features/editor/types/gridTracks";
import { applyGridPreset } from "@/features/editor/utils/gridTemplateEditing";
import { compareTrackLists } from "@/features/editor/utils/structuredValueComparison";

/*
 * BC-17.7.D (OD-C1-1 Option B, format 4.5) — the typed min() grid breadth:
 * validated as exactly two size lengths, a FIXED breadth (so it may be the
 * minimum of an auto-repeated minmax), printed min(a, b), compared argument
 * by argument, and written by a newly applied Auto-fill cards preset. An
 * existing track is never converted.
 */

const min = (a: number, aUnit: "px" | "rem", b: number, bUnit: "%" | "vw"): MinBreadth => ({
  kind: "min",
  lengths: [{ value: a, unit: aUnit }, { value: b, unit: bUnit }],
});
const autoFill = (size: TrackSize): TrackList => [{ id: "r", kind: "repeat", count: "auto-fill", tracks: [size] }];
const cardsTrack = (breadth: MinBreadth): TrackSize => ({ kind: "minmax", min: breadth, max: { kind: "fr", fr: 1 } });

describe("schema", () => {
  it("accepts min() as a track, a minmax minimum and a minmax maximum", () => {
    for (const size of [min(160, "px", 100, "%"), cardsTrack(min(10, "rem", 50, "vw")), { kind: "minmax", min: { kind: "length", length: { value: 0, unit: "px" } }, max: min(160, "px", 100, "%") }]) {
      expect(trackListSchema.safeParse([{ id: "t", kind: "track", size }]).success).toBe(true);
    }
  });

  it("refuses one or three lengths, a non-size unit, a negative length and extra keys", () => {
    const bad = [
      { kind: "min", lengths: [{ value: 160, unit: "px" }] },
      { kind: "min", lengths: [{ value: 1, unit: "px" }, { value: 2, unit: "px" }, { value: 3, unit: "px" }] },
      { kind: "min", lengths: [{ value: 160, unit: "px" }, { value: 1, unit: "fr" }] },
      { kind: "min", lengths: [{ value: -1, unit: "px" }, { value: 100, unit: "%" }] },
      { ...min(160, "px", 100, "%"), raw: "min(1px, 2px)" },
    ];
    for (const size of bad) expect(trackListSchema.safeParse([{ id: "t", kind: "track", size }]).success, JSON.stringify(size)).toBe(false);
  });

  it("is a fixed breadth: minmax(min(160px, 100%), 1fr) is valid inside auto-fill, an intrinsic minimum is not", () => {
    expect(isFixedTrackSize(min(160, "px", 100, "%"))).toBe(true);
    expect(trackListSchema.safeParse(autoFill(cardsTrack(min(160, "px", 100, "%")))).success).toBe(true);
    expect(trackListSchema.safeParse(autoFill({ kind: "minmax", min: { kind: "keyword", keyword: "auto" }, max: { kind: "fr", fr: 1 } })).success).toBe(false);
  });
});

describe("CSS", () => {
  it("prints min(a, b) alone and inside minmax/repeat", () => {
    expect(trackSizeCss(min(160, "px", 100, "%"))).toBe("min(160px, 100%)");
    expect(trackListCss(autoFill(cardsTrack(min(160, "px", 100, "%"))))).toBe("repeat(auto-fill, minmax(min(160px, 100%), 1fr))");
  });
});

describe("comparison (multi-selection Shared/Mixed/Unknown)", () => {
  const list = (breadth: MinBreadth): TrackList => [{ id: Math.random().toString(36), kind: "track", size: cardsTrack(breadth) }];
  it("the same arguments are equal (ids ignored); different arguments differ; min() against a plain length is a different declared function (the module's policy)", () => {
    expect(compareTrackLists(list(min(160, "px", 100, "%")), list(min(160, "px", 100, "%")))).toBe("equal");
    expect(compareTrackLists(list(min(160, "px", 100, "%")), list(min(200, "px", 100, "%")))).toBe("different");
    expect(
      compareTrackLists(list(min(160, "px", 100, "%")), [{ id: "x", kind: "track", size: { kind: "minmax", min: { kind: "length", length: { value: 160, unit: "px" } }, max: { kind: "fr", fr: 1 } } }]),
    ).toBe("different");
  });
});

describe("Auto-fill cards preset", () => {
  const base: GridContainerSettings = { columns: 3, rows: "auto", rowGap: 16, columnGap: 16 };
  it("a newly applied preset writes repeat(auto-fill, minmax(min(160px, 100%), 1fr))", () => {
    const next = applyGridPreset(base, "auto-fill-cards");
    const columns = next.template?.columns;
    expect(columns && trackListCss(columns)).toBe("repeat(auto-fill, minmax(min(160px, 100%), 1fr))");
    expect(columns && trackListSchema.safeParse(columns).success).toBe(true);
  });
});
