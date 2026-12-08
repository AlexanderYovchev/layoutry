import { z } from "zod";
import {
  cssLengthSchema,
  finite,
} from "@/features/editor/schemas/cssValueSchemas";
import { BORDER_STYLE_VALUES } from "@/features/editor/types/border";
import type { RadiusValue } from "@/features/editor/types/borderRadius";
import type { GradientSettings } from "@/features/editor/types/gradient";
import { CURSOR_VALUES } from "@/features/editor/types/display";
import {
  EMPTY_AREA_CELL,
  GRID_AREA_NAME_PATTERN,
  INTRINSIC_TRACK_KEYWORDS,
  MAX_AREA_COLUMNS,
  MAX_AREA_ROWS,
  MAX_AUTO_TRACKS,
  MAX_EXPANDED_TRACKS,
  MAX_FR,
  MAX_GRID_LINE,
  MAX_REPEAT_COUNT,
  MAX_REPEAT_TRACKS,
  MAX_TRACK_LIST_ENTRIES,
  RESERVED_AREA_NAMES,
  type GridAreas,
  type TrackList,
  type TrackSize,
} from "@/features/editor/types/gridTracks";
import {
  BORDER_IMAGE_REPEAT_VALUES,
  MAX_COLUMN_COUNT,
  MAX_CURSOR_HOTSPOT,
  MAX_WEBKIT_SCROLLBAR_SIZE,
  MIN_WEBKIT_SCROLLBAR_SIZE,
  OVERSCROLL_VALUES,
  SCROLL_SNAP_ALIGN_VALUES,
  SCROLL_SNAP_AXIS_VALUES,
  type BorderImageSettings,
  type ImageCursor,
  type MultiColumnSettings,
  type ScrollSettings,
} from "@/features/editor/types/layoutAndBoxExtensions";
import {
  FLEX_BASIS_KEYWORDS,
  MAX_SIZE_KEYWORDS,
  MAX_SIZE_MAGNITUDE,
  MIN_SIZE_KEYWORDS,
  SIZE_UNITS,
  WIDTH_KEYWORDS,
  type ElementSize,
  type FlowOffset,
} from "@/features/editor/types/sizing";
import {
  FONT_FEATURE_TAGS,
  FONT_KERNING_VALUES,
  FONT_OPTICAL_SIZING_VALUES,
  FONT_STRETCH_KEYWORDS,
  FONT_VARIANT_CAPS_VALUES,
  FONT_VARIATION_AXIS_PATTERN,
  HYPHENS_VALUES,
  LINE_BREAK_VALUES,
  MAX_FONT_FEATURES,
  MAX_FONT_FEATURE_VALUE,
  MAX_FONT_VARIATIONS,
  MAX_FONT_VARIATION_MAGNITUDE,
  MAX_LINE_CLAMP,
  MAX_TEXT_SHADOWS,
  MAX_TYPOGRAPHY_MAGNITUDE,
  OVERFLOW_WRAP_VALUES,
  TEXT_DECORATION_STYLE_VALUES,
  TEXT_EMPHASIS_SHAPES,
  TEXT_OVERFLOW_VALUES,
  TEXT_TRANSFORM_VALUES,
  TEXT_UNDERLINE_POSITION_VALUES,
  TEXT_WRAP_VALUES,
  VERTICAL_ALIGN_KEYWORDS,
  WHITE_SPACE_VALUES,
  WORD_BREAK_VALUES,
  type FontFeatureSetting,
  type FontVariationSetting,
  type TextShadowEntry,
} from "@/features/editor/types/typographyExtensions";

/**
 * BC-17.7.A — strict schemas for the format 4.3 foundations. Every value is
 * typed and bounded: finite numbers within explicit ranges, unit sets per
 * consuming property (QA-07), bounded lists, validated identifiers (QA-04
 * area names, QA-05 font tags), image sources through the background-image
 * policy. No field accepts raw CSS, selectors, functions or free URLs.
 */

const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f-\u009f]/u;
const bounded = (min: number, max: number) => finite.min(min).max(max);
const id = z
  .string()
  .regex(/^[A-Za-z0-9_-]{1,128}$/, { message: "invalid id" });
/** A colour string: same acceptance as every existing colour field (z.string), plus no control characters and a length bound. */
const colorString = z
  .string()
  .max(128)
  .refine((text) => !CONTROL_CHARACTERS.test(text), {
    message: "must not contain control characters",
  });

// --- Sizing (QA-07 validation matrix) --------------------------------------

/** A non-negative size length in the size-only units (the dynamic, small and large viewport units are valid ONLY here). */
export const sizeLengthSchema = z.strictObject({
  value: bounded(0, MAX_SIZE_MAGNITUDE),
  unit: z.enum(SIZE_UNITS),
});
/** width / height / inline-size / block-size. */
export const sizeValueSchema = z.union([
  sizeLengthSchema,
  z.strictObject({ keyword: z.enum(WIDTH_KEYWORDS) }),
]);
/** min-width / min-height / min-*-size (no `none`). */
export const minSizeValueSchema = z.union([
  sizeLengthSchema,
  z.strictObject({ keyword: z.enum(MIN_SIZE_KEYWORDS) }),
]);
/** max-width / max-height / max-*-size (no `auto`; `none` = no limit). */
export const maxSizeValueSchema = z.union([
  sizeLengthSchema,
  z.strictObject({ keyword: z.enum(MAX_SIZE_KEYWORDS) }),
]);

/**
 * BC-17.7.A.1 (A-QA-01) — an element's persisted Flow axis. Persistence and
 * authoring are separate: a px length carries ANY finite number, exactly
 * what format ≤ 4.2 accepted for dimensions.preferredWidth/preferredHeight
 * (`finite`), so every historically valid file migrates with its numbers
 * unchanged and renders as before (a value the browser rejects, such as a
 * negative width, was printed and ignored then and is printed and ignored
 * now). Every other unit keeps the authoring range (0…1,000,000): no
 * format ≤ 4.2 file can hold one. Authoring commands keep their own limits
 * (resize clamps to the tag minimum; BC-17.7.D's typed editing validates
 * with sizeValueSchema).
 */
const flowAxisLengthSchema = z
  .strictObject({ value: finite, unit: z.enum(SIZE_UNITS) })
  .refine(
    (length) =>
      length.unit === "px" ||
      (length.value >= 0 && length.value <= MAX_SIZE_MAGNITUDE),
    { message: `a non-px size must be 0…${MAX_SIZE_MAGNITUDE}` },
  );
const flowAxisValueSchema = z.union([
  flowAxisLengthSchema,
  z.strictObject({ keyword: z.enum(WIDTH_KEYWORDS) }),
]);

/** The element's independent Flow width/height (format 4.3). An empty object must be omitted. */
export const elementSizeSchema = z
  .strictObject({
    width: flowAxisValueSchema.optional(),
    height: flowAxisValueSchema.optional(),
  })
  .refine((size) => size.width !== undefined || size.height !== undefined, {
    message: "an empty size must be omitted",
  });

/**
 * A style rule's partial size group (BC-17.7.E): authored values only, so
 * the property-specific authoring range applies (no history to carry —
 * format ≤ 4.2 rules could not hold a size).
 */
export const ruleSizeSchema = z
  .strictObject({
    width: sizeValueSchema.optional(),
    height: sizeValueSchema.optional(),
  })
  .refine((size) => size.width !== undefined || size.height !== undefined, {
    message: "an empty size must be omitted",
  });

/**
 * The west/north resize shift, only stored when non-zero. Any finite
 * number (A-QA-01): format ≤ 4.2 accepted any finite dimensions.offsetX/Y,
 * and the gesture accumulates them without a bound.
 */
export const flowOffsetSchema = z
  .strictObject({ x: finite, y: finite })
  .refine((offset) => offset.x !== 0 || offset.y !== 0, {
    message: "a zero offset must be omitted",
  });

/** Legacy px numbers stay valid exactly where they were (format ≤ 4.2), with the typed form added. */
export const minConstraintSchema = z.union([finite, minSizeValueSchema]);
export const maxConstraintSchema = z.union([finite, maxSizeValueSchema]);
/** logicalSize fields: the legacy CssUnit length (as accepted since format 4.0) or the typed property-specific value. */
export const logicalSizeValueSchema = z.union([
  cssLengthSchema,
  sizeValueSchema,
]);
export const logicalMinSizeValueSchema = z.union([
  cssLengthSchema,
  minSizeValueSchema,
]);
export const logicalMaxSizeValueSchema = z.union([
  cssLengthSchema,
  maxSizeValueSchema,
]);
/** Gaps: legacy px number or a non-negative size length. */
export const gapValueSchema = z.union([finite, sizeLengthSchema]);
/** flex-basis: legacy px number | "auto" | a length ≥ 0 | a basis keyword (never `stretch`, never `none`). */
export const flexBasisSchema = z.union([
  finite,
  z.literal("auto"),
  sizeLengthSchema,
  z.strictObject({ keyword: z.enum(FLEX_BASIS_KEYWORDS) }),
]);

// --- Grid tracks (QA-04) ----------------------------------------------------

/** BC-17.7.D (format 4.5): min(a, b) of two size lengths — a fixed breadth. */
const minBreadthSchema = z.strictObject({
  kind: z.literal("min"),
  lengths: z.tuple([sizeLengthSchema, sizeLengthSchema]),
});
const inflexibleBreadthSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("length"), length: sizeLengthSchema }),
  z.strictObject({
    kind: z.literal("keyword"),
    keyword: z.enum(INTRINSIC_TRACK_KEYWORDS),
  }),
  minBreadthSchema,
]);
const flexBreadthSchema = z.strictObject({
  kind: z.literal("fr"),
  fr: bounded(0, MAX_FR),
});
/** A track size; minmax's MINIMUM is inflexible only (fr is never a minimum); fit-content takes a length. */
export const trackSizeSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("length"), length: sizeLengthSchema }),
  z.strictObject({
    kind: z.literal("keyword"),
    keyword: z.enum(INTRINSIC_TRACK_KEYWORDS),
  }),
  flexBreadthSchema,
  minBreadthSchema,
  z.strictObject({
    kind: z.literal("minmax"),
    min: inflexibleBreadthSchema,
    max: z.union([inflexibleBreadthSchema, flexBreadthSchema]),
  }),
  z.strictObject({ kind: z.literal("fit-content"), limit: sizeLengthSchema }),
]);

/** A <fixed-size> track (CSS Grid §7.2): a fixed breadth, minmax(fixed, any), or minmax(inflexible, fixed). */
export function isFixedTrackSize(size: TrackSize): boolean {
  // BC-17.7.D: min(length, length) is a <length-percentage>, so fixed too.
  const isFixedBreadth = (breadth: { kind: string }) =>
    breadth.kind === "length" || breadth.kind === "min";
  if (size.kind === "length" || size.kind === "min") return true;
  if (size.kind === "minmax")
    return isFixedBreadth(size.min) || isFixedBreadth(size.max);
  return false;
}

const trackListEntrySchema = z.discriminatedUnion("kind", [
  z.strictObject({ id, kind: z.literal("track"), size: trackSizeSchema }),
  z.strictObject({
    id,
    kind: z.literal("repeat"),
    count: z.union([
      z.int().min(1).max(MAX_REPEAT_COUNT),
      z.enum(["auto-fill", "auto-fit"]),
    ]),
    // No repeat inside a repeat: the tracks are plain TrackSizes (no recursion).
    tracks: z
      .array(trackSizeSchema)
      .min(1, { message: "a repeat needs at least one track" })
      .max(MAX_REPEAT_TRACKS),
  }),
]);

/** Expanded track count of a list (an auto-repeat counts its tracks once — the browser decides the repetitions). */
export function expandedTrackCount(list: TrackList): number {
  return list.reduce(
    (total, entry) =>
      total +
      (entry.kind === "track"
        ? 1
        : entry.tracks.length *
          (typeof entry.count === "number" ? entry.count : 1)),
    0,
  );
}

export const trackListSchema = z
  .array(trackListEntrySchema)
  .min(1, { message: "an empty track list must be omitted" })
  .max(MAX_TRACK_LIST_ENTRIES)
  .superRefine((list, context) => {
    const ids = new Set<string>();
    list.forEach((entry, index) => {
      if (ids.has(entry.id))
        context.addIssue({
          code: "custom",
          path: [index, "id"],
          message: "track ids must be unique",
        });
      ids.add(entry.id);
    });
    if (expandedTrackCount(list) > MAX_EXPANDED_TRACKS)
      context.addIssue({
        code: "custom",
        message: `a track list may expand to at most ${MAX_EXPANDED_TRACKS} tracks`,
      });
    const autoRepeats = list.filter(
      (entry) => entry.kind === "repeat" && typeof entry.count !== "number",
    );
    if (autoRepeats.length > 1)
      context.addIssue({
        code: "custom",
        message: "a track list may contain only one auto-fill/auto-fit repeat",
      });
    if (autoRepeats.length === 1) {
      // <auto-track-list>: every track (inside the auto-repeat and outside it) must be a fixed size.
      list.forEach((entry, index) => {
        const sizes = entry.kind === "track" ? [entry.size] : entry.tracks;
        if (!sizes.every(isFixedTrackSize))
          context.addIssue({
            code: "custom",
            path: [index],
            message:
              "with auto-fill/auto-fit, every track must have a fixed size (a length, or minmax with a fixed side)",
          });
      });
    }
  });

export const gridAreasSchema = z
  .array(
    z
      .array(
        z
          .string()
          .refine(
            (cell) =>
              cell === EMPTY_AREA_CELL ||
              (GRID_AREA_NAME_PATTERN.test(cell) &&
                !RESERVED_AREA_NAMES.has(cell)),
            {
              message:
                'an area cell is "." or a name of a–z, 0–9 and "-" starting with a letter (not a CSS keyword)',
            },
          ),
      )
      .min(1)
      .max(MAX_AREA_COLUMNS),
  )
  .min(1)
  .max(MAX_AREA_ROWS)
  .superRefine((rows, context) => {
    const width = rows[0]?.length ?? 0;
    if (rows.some((row) => row.length !== width)) {
      context.addIssue({
        code: "custom",
        message: "every area row must have the same number of cells",
      });
      return;
    }
    const problem = findAreaShapeProblem(rows);
    if (problem) context.addIssue({ code: "custom", message: problem });
  });

/** Each named area must fill exactly one rectangle; null when the matrix is valid. */
export function findAreaShapeProblem(rows: GridAreas): string | null {
  const bounds = new Map<
    string,
    { top: number; left: number; bottom: number; right: number; cells: number }
  >();
  rows.forEach((row, r) =>
    row.forEach((cell, c) => {
      if (cell === EMPTY_AREA_CELL) return;
      const box = bounds.get(cell);
      if (!box)
        bounds.set(cell, { top: r, left: c, bottom: r, right: c, cells: 1 });
      else {
        box.top = Math.min(box.top, r);
        box.left = Math.min(box.left, c);
        box.bottom = Math.max(box.bottom, r);
        box.right = Math.max(box.right, c);
        box.cells += 1;
      }
    }),
  );
  for (const [name, box] of bounds) {
    if ((box.bottom - box.top + 1) * (box.right - box.left + 1) !== box.cells)
      return `area "${name}" must be one rectangle`;
    for (let r = box.top; r <= box.bottom; r += 1)
      for (let c = box.left; c <= box.right; c += 1)
        if (rows[r][c] !== name) return `area "${name}" must be one rectangle`;
  }
  return null;
}

const gridItemAlignmentSchema = z.enum(["start", "center", "end", "stretch"]);
const justifyContentSchema = z.enum([
  "start",
  "center",
  "end",
  "space-between",
  "space-around",
  "space-evenly",
]);
const alignContentSchema = z.enum([
  "start",
  "center",
  "end",
  "space-between",
  "space-around",
  "stretch",
]);
const autoTracksSchema = z.array(trackSizeSchema).min(1).max(MAX_AUTO_TRACKS);

/** The format 4.3 additions to GridContainerSettings (spread into the grid schema), with their cross-field rules. */
export const gridExtensionFields = {
  template: z
    .strictObject({
      columns: trackListSchema.optional(),
      rows: trackListSchema.optional(),
    })
    .refine(
      (template) =>
        template.columns !== undefined || template.rows !== undefined,
      { message: "an empty template must be omitted" },
    )
    .optional(),
  areas: gridAreasSchema.optional(),
  autoFlow: z
    .strictObject({
      direction: z.enum(["row", "column"]),
      dense: z.literal(true).optional(),
    })
    .optional(),
  autoRows: autoTracksSchema.optional(),
  autoColumns: autoTracksSchema.optional(),
  justifyItems: gridItemAlignmentSchema.optional(),
  alignItems: gridItemAlignmentSchema.optional(),
  justifyContent: justifyContentSchema.optional(),
  alignContent: alignContentSchema.optional(),
  subgrid: z
    .strictObject({
      columns: z.literal(true).optional(),
      rows: z.literal(true).optional(),
    })
    .refine(
      (subgrid) => subgrid.columns !== undefined || subgrid.rows !== undefined,
      { message: "an empty subgrid must be omitted" },
    )
    .optional(),
};

/** Grid cross-field rules: a subgrid axis takes its tracks from the parent, so it can't also have a template for that axis. */
export function findGridContainerProblem(grid: {
  template?: { columns?: unknown; rows?: unknown };
  subgrid?: { columns?: true; rows?: true };
  areas?: GridAreas;
}): string | null {
  if (grid.subgrid?.columns && grid.template?.columns !== undefined)
    return "subgrid columns can't also have a column template";
  if (grid.subgrid?.rows && grid.template?.rows !== undefined)
    return "subgrid rows can't also have a row template";
  return null;
}

const gridLineSchema = z
  .int()
  .min(-MAX_GRID_LINE)
  .max(MAX_GRID_LINE)
  .refine((line) => line !== 0, { message: "grid line 0 doesn't exist" });
export const gridAreaNameSchema = z
  .string()
  .refine(
    (name) =>
      GRID_AREA_NAME_PATTERN.test(name) && !RESERVED_AREA_NAMES.has(name),
    { message: "invalid grid area name" },
  );
/** The format 4.3 additions to GridChildSettings. */
export const gridChildExtensionFields = {
  columnEnd: gridLineSchema.optional(),
  rowEnd: gridLineSchema.optional(),
  area: gridAreaNameSchema.optional(),
  justifySelf: z.enum(["auto", "start", "center", "end", "stretch"]).optional(),
  alignSelf: z.enum(["auto", "start", "center", "end", "stretch"]).optional(),
  order: z.int().min(-1000).max(1000).optional(),
};
/**
 * One owner per grid edge WITHIN ONE GROUP (null = valid).
 *
 * BC-17.7.A.1 (A-QA-02) — the partial-rule / cascade contract. Each pair
 * this rejects is two authoring forms of the SAME CSS longhand:
 * columnSpan and columnEnd both set grid-column-end (span N vs a line);
 * rowSpan/rowEnd set grid-row-end; `area` sets all four placement
 * longhands to the area name. (findGridContainerProblem: subgrid and a
 * template both set grid-template-columns/-rows.) Inside one group — the
 * Default base group or one rule — two owners for one longhand are
 * contradictory, so the group is invalid. ACROSS groups there is no
 * conflict to resolve or store: a rule declares only the fields it holds,
 * and the existing per-property cascade (D3 rank table) picks, per CSS
 * longhand, the highest-ranked declaration that matches. A conditional
 * `columnEnd: 3` over a Default `columnSpan: 2` therefore yields
 * grid-column-end: 3 while the condition matches, span 2 otherwise; a
 * conditional `area` over Default start lines yields the area while it
 * matches; a conditional `subgrid` over a Default template yields subgrid.
 * Nothing becomes inactive, nothing is deleted, and no Default value is
 * copied into the rule. For the future compiler/effective-value resolver
 * (BC-17.7.C/E): within a group, an end line owns grid-*-end and a span of
 * 1 beside it adds nothing; in a RULE, a present field is a declaration
 * (an explicit `columnSpan: 1` overrides a Default end line), an absent
 * field is none.
 */
export function findGridChildProblem(child: {
  columnStart?: number | "auto";
  columnSpan?: number;
  rowStart?: number | "auto";
  rowSpan?: number;
  columnEnd?: number;
  rowEnd?: number;
  area?: string;
}): string | null {
  if (
    child.columnEnd !== undefined &&
    child.columnSpan !== undefined &&
    child.columnSpan !== 1
  )
    return "an explicit column end line needs span 1 (one owner for the end edge)";
  if (
    child.rowEnd !== undefined &&
    child.rowSpan !== undefined &&
    child.rowSpan !== 1
  )
    return "an explicit row end line needs span 1 (one owner for the end edge)";
  if (child.area !== undefined) {
    const placed =
      (child.columnStart !== undefined && child.columnStart !== "auto") ||
      (child.rowStart !== undefined && child.rowStart !== "auto") ||
      (child.columnSpan !== undefined && child.columnSpan !== 1) ||
      (child.rowSpan !== undefined && child.rowSpan !== 1) ||
      child.columnEnd !== undefined ||
      child.rowEnd !== undefined;
    if (placed)
      return "a named grid area places the item: start lines must be auto, spans 1 and no end lines";
  }
  return null;
}

// --- Typography extensions (QA-05) -------------------------------------------

const typographyLength = z.strictObject({
  value: bounded(-MAX_TYPOGRAPHY_MAGNITUDE, MAX_TYPOGRAPHY_MAGNITUDE),
  unit: z.enum(["px", "rem", "em", "%"]),
});
const nonNegativeTypographyLength = z.strictObject({
  value: bounded(0, MAX_TYPOGRAPHY_MAGNITUDE),
  unit: z.enum(["px", "rem", "em", "%"]),
});
const shadowLength = z.strictObject({
  value: bounded(-MAX_TYPOGRAPHY_MAGNITUDE, MAX_TYPOGRAPHY_MAGNITUDE),
  unit: z.enum(["px", "rem", "em"]),
});
const shadowBlur = z.strictObject({
  value: bounded(0, MAX_TYPOGRAPHY_MAGNITUDE),
  unit: z.enum(["px", "rem", "em"]),
});

export const textShadowListSchema = z
  .array(
    z.strictObject({
      id,
      enabled: z.boolean(),
      offsetX: shadowLength,
      offsetY: shadowLength,
      blur: shadowBlur.optional(),
      color: colorString,
    }),
  )
  .min(1, { message: "an empty shadow list must be omitted" })
  .max(MAX_TEXT_SHADOWS)
  .superRefine((list, context) => {
    const ids = new Set<string>();
    list.forEach((entry, index) => {
      if (ids.has(entry.id))
        context.addIssue({
          code: "custom",
          path: [index, "id"],
          message: "shadow ids must be unique",
        });
      ids.add(entry.id);
    });
  });

export const fontFeatureSettingsSchema = z
  .array(
    z.strictObject({
      tag: z.enum(FONT_FEATURE_TAGS),
      value: z.int().min(0).max(MAX_FONT_FEATURE_VALUE),
    }),
  )
  .min(1, { message: "an empty feature list must be omitted" })
  .max(MAX_FONT_FEATURES)
  .superRefine((list, context) => {
    const seen = new Set<string>();
    list.forEach((entry, index) => {
      if (seen.has(entry.tag))
        context.addIssue({
          code: "custom",
          path: [index, "tag"],
          message: "a feature tag may appear only once",
        });
      seen.add(entry.tag);
    });
  });

export const fontVariationSettingsSchema = z
  .array(
    z.strictObject({
      axis: z.string().regex(FONT_VARIATION_AXIS_PATTERN, {
        message:
          "an axis is wght/wdth/ital/slnt/opsz or 4 upper-case letters/digits",
      }),
      value: bounded(
        -MAX_FONT_VARIATION_MAGNITUDE,
        MAX_FONT_VARIATION_MAGNITUDE,
      ),
    }),
  )
  .min(1, { message: "an empty variation list must be omitted" })
  .max(MAX_FONT_VARIATIONS)
  .superRefine((list, context) => {
    const seen = new Set<string>();
    list.forEach((entry, index) => {
      if (seen.has(entry.axis))
        context.addIssue({
          code: "custom",
          path: [index, "axis"],
          message: "an axis may appear only once",
        });
      seen.add(entry.axis);
    });
  });

/** The format 4.3 typography fields (spread into the typography schema). */
export const typographyExtensionFields = {
  textTransform: z.enum(TEXT_TRANSFORM_VALUES).optional(),
  wordSpacing: z
    .union([z.strictObject({ keyword: z.literal("normal") }), typographyLength])
    .optional(),
  whiteSpace: z.enum(WHITE_SPACE_VALUES).optional(),
  textWrap: z.enum(TEXT_WRAP_VALUES).optional(),
  textOverflow: z.enum(TEXT_OVERFLOW_VALUES).optional(),
  lineClamp: z.int().min(1).max(MAX_LINE_CLAMP).optional(),
  textShadow: textShadowListSchema.optional(),
  textDecorationStyle: z.enum(TEXT_DECORATION_STYLE_VALUES).optional(),
  textDecorationColor: colorString.optional(),
  textDecorationThickness: z
    .union([
      z.strictObject({ keyword: z.enum(["auto", "from-font"]) }),
      nonNegativeTypographyLength,
    ])
    .optional(),
  textUnderlineOffset: z
    .union([z.strictObject({ keyword: z.literal("auto") }), typographyLength])
    .optional(),
  textUnderlinePosition: z.enum(TEXT_UNDERLINE_POSITION_VALUES).optional(),
  fontVariantCaps: z.enum(FONT_VARIANT_CAPS_VALUES).optional(),
  fontVariantNumeric: z
    .strictObject({
      figure: z.enum(["lining-nums", "oldstyle-nums"]).optional(),
      spacing: z.enum(["proportional-nums", "tabular-nums"]).optional(),
      fraction: z.enum(["diagonal-fractions", "stacked-fractions"]).optional(),
      ordinal: z.literal(true).optional(),
      slashedZero: z.literal(true).optional(),
    })
    .refine((value) => Object.keys(value).length > 0, {
      message: "an empty numeric variant must be omitted",
    })
    .optional(),
  fontVariantLigatures: z
    .union([
      z.strictObject({ keyword: z.enum(["normal", "none"]) }),
      z
        .strictObject({
          common: z.boolean().optional(),
          discretionary: z.boolean().optional(),
          historical: z.boolean().optional(),
          contextual: z.boolean().optional(),
        })
        .refine((value) => Object.keys(value).length > 0, {
          message: "an empty ligature setting must be omitted",
        }),
    ])
    .optional(),
  fontKerning: z.enum(FONT_KERNING_VALUES).optional(),
  fontStretch: z
    .union([
      z.strictObject({ keyword: z.enum(FONT_STRETCH_KEYWORDS) }),
      z.strictObject({ percent: bounded(50, 200) }),
    ])
    .optional(),
  fontOpticalSizing: z.enum(FONT_OPTICAL_SIZING_VALUES).optional(),
  fontFeatureSettings: fontFeatureSettingsSchema.optional(),
  fontVariationSettings: fontVariationSettingsSchema.optional(),
  textIndent: typographyLength.optional(),
  hyphens: z.enum(HYPHENS_VALUES).optional(),
  wordBreak: z.enum(WORD_BREAK_VALUES).optional(),
  overflowWrap: z.enum(OVERFLOW_WRAP_VALUES).optional(),
  lineBreak: z.enum(LINE_BREAK_VALUES).optional(),
  verticalAlign: z
    .union([
      z.strictObject({ keyword: z.enum(VERTICAL_ALIGN_KEYWORDS) }),
      typographyLength,
    ])
    .optional(),
  textEmphasis: z
    .strictObject({
      style: z
        .union([
          z.strictObject({ keyword: z.literal("none") }),
          z.strictObject({
            fill: z.enum(["filled", "open"]),
            shape: z.enum(TEXT_EMPHASIS_SHAPES),
          }),
        ])
        .optional(),
      color: colorString.optional(),
      position: z
        .enum(["over right", "over left", "under right", "under left"])
        .optional(),
    })
    .refine((value) => Object.keys(value).length > 0, {
      message: "an empty emphasis must be omitted",
    })
    .optional(),
};

// --- Radii --------------------------------------------------------------------

/** A corner: the existing scalar length (unchanged acceptance) or an elliptical x/y pair of non-negative px/rem/em/% lengths. */
const radiusComponentSchema = z.strictObject({
  value: bounded(0, MAX_SIZE_MAGNITUDE),
  unit: z.enum(["px", "rem", "em", "%"]),
});
export const radiusValueSchema = z.union([
  cssLengthSchema,
  z.strictObject({ x: radiusComponentSchema, y: radiusComponentSchema }),
]);

// --- Image sources ------------------------------------------------------------

/** Built by the caller from the background-image URL schema (same policy). */
export function imageSourceSchema(urlSchema: z.ZodType<string>) {
  return z.strictObject({
    kind: z.literal("image"),
    src: urlSchema.refine((src) => src.trim() !== "", {
      message: "an image source can't be empty",
    }),
  });
}

// --- Multi-column, border image, scroll, cursor ------------------------------

const columnRuleWidth = z.strictObject({
  value: bounded(0, 1000),
  unit: z.enum(["px", "rem", "em"]),
});
export const multiColumnSchema = z
  .strictObject({
    count: z
      .union([
        z.int().min(1).max(MAX_COLUMN_COUNT),
        z.strictObject({ keyword: z.literal("auto") }),
      ])
      .optional(),
    width: z
      .union([
        sizeLengthSchema.refine(
          (length) => length.value > 0 && length.unit !== "%",
          { message: "a column width is a positive length" },
        ),
        z.strictObject({ keyword: z.literal("auto") }),
      ])
      .optional(),
    gap: z
      .union([
        sizeLengthSchema,
        z.strictObject({ keyword: z.literal("normal") }),
      ])
      .optional(),
    rule: z
      .strictObject({
        width: columnRuleWidth.optional(),
        style: z.enum(BORDER_STYLE_VALUES).optional(),
        color: colorString.optional(),
      })
      .refine((rule) => Object.keys(rule).length > 0, {
        message: "an empty column rule must be omitted",
      })
      .optional(),
    fill: z.enum(["balance", "auto"]).optional(),
    span: z.enum(["none", "all"]).optional(),
  })
  .refine((value) => Object.keys(value).length > 0, {
    message: "empty column settings must be omitted",
  });

const fourSides = <T extends z.ZodType>(side: T) =>
  z.strictObject({ top: side, right: side, bottom: side, left: side });
const borderImageNumber = z.strictObject({ number: bounded(0, 10_000) });
export function borderImageSchema(
  urlSchema: z.ZodType<string>,
  gradientSchema: z.ZodType<GradientSettings>,
) {
  return z
    .strictObject({
      source: z
        .union([
          z.strictObject({
            kind: z.literal("gradient"),
            gradient: gradientSchema,
          }),
          imageSourceSchema(urlSchema),
        ])
        .optional(),
      slice: z
        .strictObject({
          sides: fourSides(
            z.union([
              borderImageNumber,
              z.strictObject({ percent: bounded(0, 100) }),
            ]),
          ),
          fill: z.literal(true).optional(),
        })
        .optional(),
      width: fourSides(
        z.union([
          nonNegativeTypographyLength,
          borderImageNumber,
          z.strictObject({ keyword: z.literal("auto") }),
        ]),
      ).optional(),
      outset: fourSides(
        z.union([
          z.strictObject({
            value: bounded(0, 10_000),
            unit: z.enum(["px", "rem", "em"]),
          }),
          borderImageNumber,
        ]),
      ).optional(),
      repeat: z
        .strictObject({
          x: z.enum(BORDER_IMAGE_REPEAT_VALUES),
          y: z.enum(BORDER_IMAGE_REPEAT_VALUES),
        })
        .optional(),
      boxDecorationBreak: z.enum(["slice", "clone"]).optional(),
    })
    .refine((value) => Object.keys(value).length > 0, {
      message: "empty border-image settings must be omitted",
    });
}

const scrollLength = z.strictObject({
  value: bounded(-MAX_SIZE_MAGNITUDE, MAX_SIZE_MAGNITUDE),
  unit: z.enum(["px", "rem", "em", "%"]),
});
/** A.1 (A-QA-06): scroll-padding takes no negative length (CSS Scroll Snap 1); scroll-margin may be negative. */
const scrollPaddingLength = z.strictObject({
  value: bounded(0, MAX_SIZE_MAGNITUDE),
  unit: z.enum(["px", "rem", "em", "%"]),
});
const edgesOf = <T extends z.ZodType>(length: T) =>
  z.strictObject({
    top: length.optional(),
    right: length.optional(),
    bottom: length.optional(),
    left: length.optional(),
  });
const logicalEdgesOf = <T extends z.ZodType>(length: T) =>
  z.strictObject({
    blockStart: length.optional(),
    blockEnd: length.optional(),
    inlineStart: length.optional(),
    inlineEnd: length.optional(),
  });
const radiusLength = z.strictObject({
  value: bounded(0, 1000),
  unit: z.enum(["px", "rem", "em", "%"]),
});
export const scrollSchema = z
  .strictObject({
    snapType: z
      .union([
        z.strictObject({
          axis: z.enum(SCROLL_SNAP_AXIS_VALUES),
          strictness: z.enum(["mandatory", "proximity"]),
        }),
        z.strictObject({ keyword: z.literal("none") }),
      ])
      .optional(),
    snapAlign: z
      .strictObject({
        block: z.enum(SCROLL_SNAP_ALIGN_VALUES),
        inline: z.enum(SCROLL_SNAP_ALIGN_VALUES),
      })
      .optional(),
    snapStop: z.enum(["normal", "always"]).optional(),
    padding: edgesOf(scrollPaddingLength).optional(),
    paddingLogical: logicalEdgesOf(scrollPaddingLength).optional(),
    margin: edgesOf(scrollLength).optional(),
    marginLogical: logicalEdgesOf(scrollLength).optional(),
    behavior: z.enum(["auto", "smooth"]).optional(),
    overscroll: z
      .strictObject({
        x: z.enum(OVERSCROLL_VALUES).optional(),
        y: z.enum(OVERSCROLL_VALUES).optional(),
      })
      .optional(),
    scrollbar: z
      .strictObject({
        color: z
          .strictObject({ thumb: colorString, track: colorString })
          .optional(),
        width: z.enum(["auto", "thin", "none"]).optional(),
        webkit: z
          .strictObject({
            size: z
              .int()
              .min(MIN_WEBKIT_SCROLLBAR_SIZE)
              .max(MAX_WEBKIT_SCROLLBAR_SIZE)
              .optional(),
            bar: z
              .strictObject({ background: colorString.optional() })
              .optional(),
            track: z
              .strictObject({
                background: colorString.optional(),
                radius: radiusLength.optional(),
              })
              .optional(),
            thumb: z
              .strictObject({
                background: colorString.optional(),
                radius: radiusLength.optional(),
              })
              .optional(),
            thumbHover: z
              .strictObject({ background: colorString.optional() })
              .optional(),
          })
          .optional(),
      })
      .optional(),
  })
  .refine((value) => Object.keys(value).length > 0, {
    message: "empty scroll settings must be omitted",
  });

export function cursorSchema(urlSchema: z.ZodType<string>) {
  return z.union([
    z.enum(CURSOR_VALUES),
    z.strictObject({
      image: imageSourceSchema(urlSchema),
      hotspot: z
        .strictObject({
          x: z.int().min(0).max(MAX_CURSOR_HOTSPOT),
          y: z.int().min(0).max(MAX_CURSOR_HOTSPOT),
        })
        .optional(),
      fallback: z.enum(CURSOR_VALUES),
    }),
  ]);
}

// --- Drift guards ---------------------------------------------------------
type Equal<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2
    ? true
    : false;
function assertSameType<Condition extends true>(): Condition | undefined {
  return undefined;
}
assertSameType<Equal<z.infer<typeof elementSizeSchema>, ElementSize>>();
assertSameType<Equal<z.infer<typeof ruleSizeSchema>, ElementSize>>();
assertSameType<Equal<z.infer<typeof flowOffsetSchema>, FlowOffset>>();
assertSameType<Equal<z.infer<typeof trackSizeSchema>, TrackSize>>();
assertSameType<Equal<z.infer<typeof trackListSchema>, TrackList>>();
assertSameType<
  Equal<z.infer<typeof textShadowListSchema>, TextShadowEntry[]>
>();
assertSameType<
  Equal<z.infer<typeof fontFeatureSettingsSchema>, FontFeatureSetting[]>
>();
assertSameType<
  Equal<z.infer<typeof fontVariationSettingsSchema>, FontVariationSetting[]>
>();
assertSameType<Equal<z.infer<typeof multiColumnSchema>, MultiColumnSettings>>();
assertSameType<Equal<z.infer<typeof scrollSchema>, ScrollSettings>>();
assertSameType<Equal<z.infer<typeof radiusValueSchema>, RadiusValue>>();
// Built with the caller's URL/gradient schemas: checked where they are composed (editorDocumentSchema).
export type { BorderImageSettings, ImageCursor };
