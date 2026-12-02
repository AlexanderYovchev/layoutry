import { describe, expect, it } from "vitest";
import { editorElementNodeSchema } from "@/features/editor/schemas/editorDocumentSchema";

/*
 * BC-17.7.A — the format 4.3 schema: property-specific sizing validation
 * (QA-07), field-specific Grid validation (QA-04), typography (QA-05),
 * scrollbar parts (QA-06), and the security bounds on untrusted files.
 * Everything goes through the real node schema, as a loaded file does.
 */

const px = (value: number) => ({ value, unit: "px" });
const div = (fields: Record<string, unknown>) => ({
  id: "n",
  tag: "div",
  children: [],
  ...fields,
});
const p = (typography: Record<string, unknown>) => ({
  id: "t",
  tag: "p",
  text: "x",
  typography,
});
const valid = (node: unknown) =>
  editorElementNodeSchema.safeParse(node).success;
const grid = (extra: Record<string, unknown>) =>
  div({
    flowLayout: {
      display: "grid",
      grid: { columns: 2, rows: "auto", rowGap: 0, columnGap: 0, ...extra },
    },
  });
const track = (id: string, size: unknown = { kind: "fr", fr: 1 }) => ({
  id,
  kind: "track",
  size,
});

describe("QA-07 property-specific sizing", () => {
  it("width/height: lengths ≥ 0 in the size units and the width keywords; never fr, none, negatives or a stray field", () => {
    expect(
      valid(
        div({ size: { width: px(320), height: { value: 40, unit: "dvh" } } }),
      ),
    ).toBe(true);
    for (const unit of [
      "svh",
      "lvh",
      "dvw",
      "svw",
      "lvw",
      "%",
      "rem",
      "em",
      "vw",
      "vh",
    ])
      expect(valid(div({ size: { width: { value: 10, unit } } }))).toBe(true);
    for (const keyword of [
      "auto",
      "min-content",
      "max-content",
      "fit-content",
      "stretch",
    ])
      expect(valid(div({ size: { height: { keyword } } }))).toBe(true);
    expect(valid(div({ size: { width: { value: 1, unit: "fr" } } }))).toBe(
      false,
    );
    expect(valid(div({ size: { width: { keyword: "none" } } }))).toBe(false);
    // A.1 (A-QA-01): an element's persisted px axis carries any finite number
    // (format ≤ 4.2's dimensions acceptance); every other unit keeps the range.
    expect(valid(div({ size: { width: px(-1) } }))).toBe(true);
    expect(valid(div({ size: { width: px(1_000_001) } }))).toBe(true);
    expect(valid(div({ size: { width: { value: -1, unit: "%" } } }))).toBe(
      false,
    );
    expect(
      valid(div({ size: { width: { value: 1_000_001, unit: "rem" } } })),
    ).toBe(false);
    expect(valid(div({ size: {} }))).toBe(false);
    expect(
      valid(div({ size: { width: { value: 1, unit: "px", extra: 1 } } })),
    ).toBe(false);
  });

  it("the Flow offset is finite and stored only when non-zero; the old dimensions record is gone", () => {
    expect(
      valid(
        div({
          size: { width: px(10), height: px(10) },
          flowOffset: { x: 4, y: -2 },
        }),
      ),
    ).toBe(true);
    expect(valid(div({ flowOffset: { x: 0, y: 0 } }))).toBe(false);
    // A.1 (A-QA-01): format ≤ 4.2 offsets were unbounded finite numbers.
    expect(valid(div({ flowOffset: { x: 2_000_000, y: 0 } }))).toBe(true);
    expect(
      valid(
        div({
          dimensions: {
            preferredWidth: 10,
            preferredHeight: 10,
            offsetX: 0,
            offsetY: 0,
          },
        }),
      ),
    ).toBe(false);
  });

  it("min/max: legacy px numbers stay valid; min has no none, max has no auto", () => {
    expect(
      valid(div({ sizeConstraints: { minWidth: 40, maxWidth: 600 } })),
    ).toBe(true);
    expect(
      valid(
        div({
          sizeConstraints: {
            minWidth: { keyword: "min-content" },
            maxHeight: { keyword: "none" },
          },
        }),
      ),
    ).toBe(true);
    expect(
      valid(div({ sizeConstraints: { minWidth: { keyword: "none" } } })),
    ).toBe(false);
    expect(
      valid(div({ sizeConstraints: { maxWidth: { keyword: "auto" } } })),
    ).toBe(false);
    expect(
      valid(div({ sizeConstraints: { maxWidth: { value: 90, unit: "vw" } } })),
    ).toBe(true);
    expect(
      valid(div({ sizeConstraints: { maxWidth: { value: -5, unit: "vw" } } })),
    ).toBe(false);
  });

  it("logical sizes keep the legacy CssUnit lengths and add the typed values", () => {
    expect(
      valid(div({ logicalSize: { inlineSize: { value: 50, unit: "%" } } })),
    ).toBe(true);
    expect(
      valid(
        div({
          logicalSize: {
            inlineSize: { value: 30, unit: "svw" },
            maxBlockSize: { keyword: "none" },
          },
        }),
      ),
    ).toBe(true);
    expect(
      valid(div({ logicalSize: { minInlineSize: { keyword: "none" } } })),
    ).toBe(false);
    expect(
      valid(div({ logicalSize: { maxInlineSize: { keyword: "auto" } } })),
    ).toBe(false);
  });

  it("flex-basis: legacy px and auto, lengths and the content keywords; never stretch or none", () => {
    const kid = (basis: unknown) => ({
      id: "k",
      tag: "div",
      children: [],
      flexChild: { grow: 0, shrink: 1, basis, alignSelf: "auto" },
    });
    expect(valid(kid(120))).toBe(true);
    expect(valid(kid("auto"))).toBe(true);
    expect(valid(kid({ value: 30, unit: "%" }))).toBe(true);
    expect(valid(kid({ keyword: "content" }))).toBe(true);
    expect(valid(kid({ keyword: "stretch" }))).toBe(false);
    expect(valid(kid({ keyword: "none" }))).toBe(false);
  });

  it("gaps: legacy numbers and lengths ≥ 0; no keywords, no fr", () => {
    expect(
      valid(grid({ rowGap: px(8), columnGap: { value: 2, unit: "vw" } })),
    ).toBe(true);
    expect(valid(grid({ rowGap: { value: 1, unit: "fr" } }))).toBe(false);
    expect(valid(grid({ rowGap: { keyword: "normal" } }))).toBe(false);
    expect(valid(grid({ rowGap: px(-1) }))).toBe(false);
  });

  it("the new units never leak into unrelated existing fields", () => {
    expect(valid(p({ fontSize: { value: 2, unit: "dvh" } }))).toBe(false);
    expect(valid(p({ lineHeight: { value: 2, unit: "svw" } }))).toBe(false);
    expect(
      valid(div({ borderRadius: { topLeft: { value: 2, unit: "lvh" } } })),
    ).toBe(false);
  });
});

describe("QA-04 field-specific Grid validation", () => {
  it("accepts tracks, repeats, minmax, fit-content and one auto-repeat of fixed sizes", () => {
    expect(
      valid(
        grid({
          template: {
            columns: [
              track("a", { kind: "length", length: px(200) }),
              {
                id: "b",
                kind: "repeat",
                count: 2,
                tracks: [
                  {
                    kind: "minmax",
                    min: { kind: "keyword", keyword: "min-content" },
                    max: { kind: "fr", fr: 1 },
                  },
                ],
              },
              track("c", {
                kind: "fit-content",
                limit: { value: 20, unit: "rem" },
              }),
            ],
            rows: [
              {
                id: "r",
                kind: "repeat",
                count: "auto-fill",
                tracks: [{ kind: "length", length: px(80) }],
              },
            ],
          },
        }),
      ),
    ).toBe(true);
  });

  it("refuses fr as a minmax minimum, fr inside an auto-repeat, two auto-repeats and duplicate ids", () => {
    expect(
      valid(
        grid({
          template: {
            columns: [
              track("a", {
                kind: "minmax",
                min: { kind: "fr", fr: 1 },
                max: { kind: "fr", fr: 1 },
              }),
            ],
          },
        }),
      ),
    ).toBe(false);
    expect(
      valid(
        grid({
          template: {
            columns: [
              {
                id: "r",
                kind: "repeat",
                count: "auto-fit",
                tracks: [{ kind: "fr", fr: 1 }],
              },
            ],
          },
        }),
      ),
    ).toBe(false);
    const autoRepeat = (id: string) => ({
      id,
      kind: "repeat",
      count: "auto-fill",
      tracks: [{ kind: "length", length: px(80) }],
    });
    expect(
      valid(
        grid({ template: { columns: [autoRepeat("a"), autoRepeat("b")] } }),
      ),
    ).toBe(false);
    expect(
      valid(grid({ template: { columns: [track("a"), track("a")] } })),
    ).toBe(false);
  });

  it("bounds: 24 entries, 12 tracks per repeat, repeat count 12, 96 expanded tracks, fr ≤ 1000", () => {
    const entries = (count: number) =>
      Array.from({ length: count }, (_, at) => track(`t${at}`));
    expect(valid(grid({ template: { columns: entries(24) } }))).toBe(true);
    expect(valid(grid({ template: { columns: entries(25) } }))).toBe(false);
    const repeat = (id: string, count: number, tracks: number) => ({
      id,
      kind: "repeat",
      count,
      tracks: Array.from({ length: tracks }, () => ({ kind: "fr", fr: 1 })),
    });
    expect(valid(grid({ template: { columns: [repeat("r", 12, 8)] } }))).toBe(
      true,
    );
    expect(valid(grid({ template: { columns: [repeat("r", 13, 1)] } }))).toBe(
      false,
    );
    expect(valid(grid({ template: { columns: [repeat("r", 2, 13)] } }))).toBe(
      false,
    );
    expect(
      valid(
        grid({
          template: { columns: [repeat("r", 12, 8), repeat("s", 1, 1)] },
        }),
      ),
    ).toBe(false);
    expect(
      valid(
        grid({ template: { columns: [track("a", { kind: "fr", fr: 1001 })] } }),
      ),
    ).toBe(false);
  });

  it("areas: rectangular, equal rows, ≤ 12 × 12, valid non-reserved names", () => {
    expect(
      valid(
        grid({
          areas: [
            ["head", "head"],
            ["side", "main"],
          ],
        }),
      ),
    ).toBe(true);
    expect(valid(grid({ areas: [["a", "b", "a"]] }))).toBe(false);
    expect(
      valid(
        grid({
          areas: [
            ["a", "a"],
            ["a", "b"],
          ],
        }),
      ),
    ).toBe(false);
    expect(valid(grid({ areas: [["a", "b"], ["c"]] }))).toBe(false);
    expect(valid(grid({ areas: [["auto"]] }))).toBe(false);
    expect(valid(grid({ areas: [["Bad Name"]] }))).toBe(false);
    expect(
      valid(grid({ areas: Array.from({ length: 13 }, () => ["a"]) })),
    ).toBe(false);
    expect(
      valid(grid({ areas: [Array.from({ length: 13 }, (_, at) => `c${at}`)] })),
    ).toBe(false);
  });

  it("subgrid and a template on the same axis conflict; an area needs auto placement; end lines need span 1", () => {
    expect(valid(grid({ subgrid: { columns: true } }))).toBe(true);
    expect(
      valid(
        grid({
          subgrid: { columns: true },
          template: { columns: [track("a")] },
        }),
      ),
    ).toBe(false);
    const child = (gridChild: Record<string, unknown>) => ({
      id: "c",
      tag: "div",
      children: [],
      gridChild: {
        columnStart: "auto",
        columnSpan: 1,
        rowStart: "auto",
        rowSpan: 1,
        ...gridChild,
      },
    });
    expect(valid(child({ area: "main" }))).toBe(true);
    expect(valid(child({ area: "main", columnStart: 2 }))).toBe(false);
    expect(valid(child({ columnStart: 2, columnEnd: 4 }))).toBe(true);
    expect(valid(child({ columnStart: 2, columnSpan: 2, columnEnd: 4 }))).toBe(
      false,
    );
    expect(valid(child({ columnEnd: 101 }))).toBe(false);
  });
});

describe("typography extensions (QA-05)", () => {
  it("keeps font features and font variations separate, bounded and unique", () => {
    expect(
      valid(
        p({
          fontFeatureSettings: [{ tag: "liga", value: 0 }],
          fontVariationSettings: [{ axis: "wght", value: 650 }],
        }),
      ),
    ).toBe(true);
    expect(valid(p({ fontFeatureSettings: [{ tag: "wght", value: 1 }] }))).toBe(
      false,
    );
    expect(
      valid(p({ fontVariationSettings: [{ axis: "liga", value: 1 }] })),
    ).toBe(false);
    expect(
      valid(
        p({
          fontFeatureSettings: [
            { tag: "liga", value: 0 },
            { tag: "liga", value: 1 },
          ],
        }),
      ),
    ).toBe(false);
    expect(
      valid(
        p({
          fontVariationSettings: [
            { axis: "wght", value: 1 },
            { axis: "wght", value: 2 },
          ],
        }),
      ),
    ).toBe(false);
    expect(
      valid(p({ fontVariationSettings: [{ axis: "wght", value: 10_001 }] })),
    ).toBe(false);
    expect(
      valid(p({ fontVariationSettings: [{ axis: "WGHT1", value: 1 }] })),
    ).toBe(false);
    expect(
      valid(p({ fontVariationSettings: [{ axis: "GRAD", value: -50 }] })),
    ).toBe(true);
  });

  it("text shadows: ≤ 8, unique ids, no spread, fixed lengths", () => {
    const entry = (id: string) => ({
      id,
      enabled: true,
      offsetX: px(1),
      offsetY: px(1),
      color: "#000",
    });
    expect(
      valid(
        p({
          textShadow: Array.from({ length: 8 }, (_, at) => entry(`s${at}`)),
        }),
      ),
    ).toBe(true);
    expect(
      valid(
        p({
          textShadow: Array.from({ length: 9 }, (_, at) => entry(`s${at}`)),
        }),
      ),
    ).toBe(false);
    expect(valid(p({ textShadow: [entry("a"), entry("a")] }))).toBe(false);
    expect(valid(p({ textShadow: [{ ...entry("a"), spread: px(1) }] }))).toBe(
      false,
    );
    expect(
      valid(
        p({
          textShadow: [{ ...entry("a"), offsetX: { value: 1, unit: "%" } }],
        }),
      ),
    ).toBe(false);
  });

  it("line clamp 1–20; logical text alignment is accepted", () => {
    expect(valid(p({ lineClamp: 20, textAlign: "start" }))).toBe(true);
    expect(valid(p({ lineClamp: 21 }))).toBe(false);
    expect(valid(p({ lineClamp: 0 }))).toBe(false);
  });
});

describe("box, scroll and cursor extensions — untrusted files", () => {
  it("elliptical radii (physical and logical) take non-negative px/rem/em/% axes", () => {
    expect(
      valid(
        div({
          borderRadius: {
            topLeft: { x: px(40), y: { value: 20, unit: "%" } },
            radiusLogical: { endEnd: { x: px(1), y: px(2) } },
          },
        }),
      ),
    ).toBe(true);
    expect(
      valid(div({ borderRadius: { topLeft: { x: px(-1), y: px(2) } } })),
    ).toBe(false);
    expect(
      valid(
        div({
          borderRadius: { topLeft: { x: { value: 1, unit: "vw" }, y: px(2) } },
        }),
      ),
    ).toBe(false);
  });

  // The same contract as background-image: the schema refuses the characters that could
  // break out of CSS url("…"); the scheme policy (http/https/data:image only) is applied
  // where the URL is printed (exportUrlPolicy "image" context) — rendering arrives in BC-17.7.G.
  it("image sources (border-image, cursor) use the background-image URL rule: no CSS break-out characters", () => {
    const cursor = (src: string) =>
      div({
        display: {
          cursor: { image: { kind: "image", src }, fallback: "pointer" },
        },
      });
    expect(valid(cursor("https://example.com/c.png"))).toBe(true);
    expect(
      valid(cursor('https://example.com/c.png") } body { color: red')),
    ).toBe(false);
    expect(valid(cursor("a b.png"))).toBe(false);
    expect(valid(cursor(""))).toBe(false);
    expect(
      valid(
        div({
          display: {
            cursor: {
              image: { kind: "image", src: "https://example.com/c.png" },
              hotspot: { x: 129, y: 0 },
              fallback: "pointer",
            },
          },
        }),
      ),
    ).toBe(false);
    expect(
      valid(
        div({
          borderImage: {
            source: { kind: "image", src: "x');background:url('y" },
          },
        }),
      ),
    ).toBe(false);
    expect(
      valid(
        div({
          borderImage: {
            source: { kind: "image", src: "https://example.com/b.png" },
          },
        }),
      ),
    ).toBe(true);
  });

  it("scrollbar: standard colour/width plus typed vendor parts; the vendor size is 2–32 px; no arbitrary selectors", () => {
    expect(
      valid(
        div({
          scroll: {
            scrollbar: {
              color: { thumb: "#000", track: "#fff" },
              width: "thin",
              webkit: { size: 10, thumb: { background: "#000" } },
            },
          },
        }),
      ),
    ).toBe(true);
    expect(
      valid(div({ scroll: { scrollbar: { webkit: { size: 40 } } } })),
    ).toBe(false);
    expect(
      valid(
        div({
          scroll: { scrollbar: { webkit: { corner: { background: "#000" } } } },
        }),
      ),
    ).toBe(false);
    expect(
      valid(
        div({
          scroll: {
            scrollbar: {
              webkit: { thumb: { background: "#000", selector: "body" } },
            },
          },
        }),
      ),
    ).toBe(false);
  });

  it("Normal Flow display mode, float none and clear are accepted; an unknown mode is not", () => {
    expect(
      valid(
        div({
          flowLayout: { display: "normal" },
          display: { float: "none", clear: "both" },
        }),
      ),
    ).toBe(true);
    expect(valid(div({ flowLayout: { display: "inline" } }))).toBe(false);
  });

  it("the new rule groups validate and refuse empty partials", () => {
    const rule = (groups: Record<string, unknown>) =>
      div({
        styleRules: [
          {
            id: "r",
            target: "element",
            condition: { self: ["hover"] },
            groups,
          },
        ],
      });
    expect(
      valid(
        rule({
          size: { width: { value: 60, unit: "%" } },
          columns: { count: 3 },
        }),
      ),
    ).toBe(true);
    expect(valid(rule({ flowLayout: { grid: { rowGap: px(12) } } }))).toBe(
      true,
    );
    expect(valid(rule({ flowLayout: {} }))).toBe(false);
    expect(valid(rule({ size: {} }))).toBe(false);
    // A rule's size has no history to carry: the authoring range applies.
    expect(valid(rule({ size: { width: px(-1) } }))).toBe(false);
    expect(valid(rule({ size: { width: px(1_000_001) } }))).toBe(false);
  });
});

describe("A-QA-06 (BC-17.7.A.1): signed vs non-negative scroll edges", () => {
  it("scroll-margin may be negative; scroll-padding may not (CSS Scroll Snap 1)", () => {
    const len = (value: number) => ({ value, unit: "px" });
    expect(valid(div({ scroll: { margin: { top: len(-8) } } }))).toBe(true);
    expect(
      valid(div({ scroll: { marginLogical: { blockStart: len(-8) } } })),
    ).toBe(true);
    expect(valid(div({ scroll: { padding: { top: len(8) } } }))).toBe(true);
    expect(valid(div({ scroll: { padding: { top: len(-8) } } }))).toBe(false);
    expect(
      valid(div({ scroll: { paddingLogical: { inlineEnd: len(-1) } } })),
    ).toBe(false);
  });
});
