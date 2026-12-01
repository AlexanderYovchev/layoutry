import { describe, expect, it } from "vitest";
import type { TrackListEntry } from "@/features/editor/types/gridTracks";
import type { TextShadowEntry } from "@/features/editor/types/typographyExtensions";
import {
  compareFontFeatures,
  compareFontVariations,
  compareGridAreas,
  compareLengths,
  compareRadii,
  compareTextShadows,
  compareTrackLists,
} from "@/features/editor/utils/structuredValueComparison";

const px = (value: number) => ({ value, unit: "px" as const });
const shadow = (
  id: string,
  over: Partial<TextShadowEntry> = {},
): TextShadowEntry => ({
  id,
  enabled: true,
  offsetX: px(1),
  offsetY: px(2),
  blur: px(3),
  color: "#000000",
  ...over,
});

describe("BC-17.7.A QA-03 structured effective-value comparison", () => {
  it("lengths: same unit by value, zero is zero in any unit, other units are Unknown", () => {
    expect(compareLengths(px(4), px(4))).toBe("equal");
    expect(compareLengths(px(4), px(5))).toBe("different");
    expect(compareLengths(px(0), { value: 0, unit: "em" })).toBe("equal");
    expect(compareLengths(px(16), { value: 1, unit: "em" })).toBe("unknown");
    expect(compareLengths(px(200), { value: 50, unit: "%" })).toBe("unknown");
  });

  it("text shadows: ids never matter, disabled entries aren't rendered, order is paint order", () => {
    expect(compareTextShadows([shadow("a")], [shadow("b")])).toBe("equal");
    expect(
      compareTextShadows(
        [shadow("a"), shadow("x", { enabled: false, color: "red" })],
        [shadow("b")],
      ),
    ).toBe("equal");
    expect(
      compareTextShadows(
        [shadow("a", { blur: undefined })],
        [shadow("b", { blur: px(0) })],
      ),
    ).toBe("equal");
    expect(
      compareTextShadows(
        [shadow("a"), shadow("b", { color: "#ff0000" })],
        [shadow("b", { color: "#ff0000" }), shadow("a")],
      ),
    ).not.toBe("equal");
    expect(compareTextShadows([shadow("a")], [])).toBe("different");
    expect(
      compareTextShadows([shadow("a", { offsetX: px(2) })], [shadow("a")]),
    ).toBe("different");
    expect(
      compareTextShadows(
        [shadow("a", { offsetX: { value: 0.1, unit: "em" } })],
        [shadow("a", { offsetX: px(2) })],
      ),
    ).toBe("unknown");
    // Different colour text may still be the same colour: not declared Different.
    expect(
      compareTextShadows(
        [shadow("a", { color: "#000" })],
        [shadow("a", { color: "#000000" })],
      ),
    ).toBe("unknown");
    expect(
      compareTextShadows(
        [shadow("a", { color: "#ABCDEF" })],
        [shadow("a", { color: "#abcdef" })],
      ),
    ).toBe("equal");
    expect(compareTextShadows(undefined, [])).toBe("equal");
  });

  it("track lists: ids ignored, order kept, a fixed repeat equals its expansion, auto-repeat counts are Unknown", () => {
    const fr: TrackListEntry = {
      id: "a",
      kind: "track",
      size: { kind: "fr", fr: 1 },
    };
    const len: TrackListEntry = {
      id: "b",
      kind: "track",
      size: { kind: "length", length: px(200) },
    };
    expect(
      compareTrackLists(
        [fr, len],
        [
          { ...fr, id: "z" },
          { ...len, id: "y" },
        ],
      ),
    ).toBe("equal");
    expect(compareTrackLists([fr, len], [len, fr])).toBe("different");
    expect(
      compareTrackLists(
        [
          {
            id: "r",
            kind: "repeat",
            count: 2,
            tracks: [{ kind: "fr", fr: 1 }],
          },
        ],
        [fr, { ...fr, id: "c" }],
      ),
    ).toBe("equal");
    expect(compareTrackLists([fr], [fr, len])).toBe("different");
    const autoFill: TrackListEntry = {
      id: "r",
      kind: "repeat",
      count: "auto-fill",
      tracks: [{ kind: "length", length: px(80) }],
    };
    expect(compareTrackLists([autoFill], [{ ...autoFill, id: "q" }])).toBe(
      "equal",
    );
    expect(compareTrackLists([autoFill], [len, len])).toBe("unknown");
    expect(
      compareTrackLists([{ ...autoFill, count: "auto-fit" }], [autoFill]),
    ).toBe("unknown");
    expect(
      compareTrackLists(
        [
          {
            id: "k",
            kind: "track",
            size: { kind: "keyword", keyword: "min-content" },
          },
        ],
        [
          {
            id: "k",
            kind: "track",
            size: { kind: "keyword", keyword: "max-content" },
          },
        ],
      ),
    ).toBe("different");
    expect(
      compareTrackLists(
        [
          {
            id: "m",
            kind: "track",
            size: {
              kind: "minmax",
              min: { kind: "length", length: px(0) },
              max: { kind: "fr", fr: 1 },
            },
          },
        ],
        [
          {
            id: "n",
            kind: "track",
            size: {
              kind: "minmax",
              min: { kind: "length", length: { value: 0, unit: "rem" } },
              max: { kind: "fr", fr: 1 },
            },
          },
        ],
      ),
    ).toBe("equal");
  });

  it("grid areas compare cell by cell", () => {
    const areas = [
      ["head", "head"],
      ["side", "main"],
    ];
    expect(
      compareGridAreas(
        areas,
        areas.map((row) => [...row]),
      ),
    ).toBe("equal");
    expect(
      compareGridAreas(areas, [
        ["head", "head"],
        ["main", "side"],
      ]),
    ).toBe("different");
    expect(compareGridAreas(areas, [["head", "head"]])).toBe("different");
  });

  it("font features and variations are unordered sets (distinct tags/axes), values matter", () => {
    expect(
      compareFontFeatures(
        [
          { tag: "liga", value: 0 },
          { tag: "smcp", value: 1 },
        ],
        [
          { tag: "smcp", value: 1 },
          { tag: "liga", value: 0 },
        ],
      ),
    ).toBe("equal");
    expect(
      compareFontFeatures(
        [{ tag: "liga", value: 0 }],
        [{ tag: "liga", value: 1 }],
      ),
    ).toBe("different");
    expect(compareFontFeatures(undefined, [])).toBe("equal");
    expect(
      compareFontVariations(
        [
          { axis: "wght", value: 650 },
          { axis: "GRAD", value: -50 },
        ],
        [
          { axis: "GRAD", value: -50 },
          { axis: "wght", value: 650 },
        ],
      ),
    ).toBe("equal");
    expect(
      compareFontVariations(
        [{ axis: "wght", value: 650 }],
        [{ axis: "wght", value: 600 }],
      ),
    ).toBe("different");
  });

  it("elliptical radii: x = y equals the circular radius; unset is 0", () => {
    expect(compareRadii(px(8), { x: px(8), y: px(8) })).toBe("equal");
    expect(compareRadii(px(8), { x: px(8), y: px(4) })).toBe("different");
    expect(compareRadii(undefined, px(0))).toBe("equal");
    expect(compareRadii(px(8), { x: { value: 50, unit: "%" }, y: px(8) })).toBe(
      "unknown",
    );
  });
});
