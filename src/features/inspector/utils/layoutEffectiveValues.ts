import type { EditorElementNode } from "@/features/editor/types/document";
import type { GridContainerSettings } from "@/features/editor/types/flowLayout";
import type { InflexibleBreadth, TrackList, TrackSize } from "@/features/editor/types/gridTracks";
import { normalizeCssPx, resolveSharedEffective, UNMEASURABLE_ROW, type MeasuredStyles } from "@/features/inspector/utils/effectiveCss";
import type { SharedValue } from "@/features/inspector/types/sharedValue";
import { definiteInline } from "@/features/inspector/utils/sizingContext";

/*
 * BC-17.7.C.1 (C-QA-01) — the EFFECTIVE value of every Flexbox/Grid
 * container and item property for multi-selection Shared / Mixed /
 * Unknown, on the established effective-value architecture (effectiveCss +
 * useRenderedStyles, BC-10.3 / BC-17.5.1 O11 / BC-17.7.B.1): what each
 * selected element's rendered Canvas element computes, read once per
 * element (one getComputedStyle for every property below), normalized per
 * field, then compared.
 *
 * - Units and context are the browser's: 16px and 1rem both compute to
 *   16px (Shared); 1em under different font sizes computes to different px
 *   (Mixed). A percentage gap stays a percentage in the computed value, so
 *   it is resolved against the container's content box — the box CSS Box
 *   Alignment §8 resolves it against for layout.
 * - Defaults: "normal" is compared as the alignment it behaves as in that
 *   layout (Grid: stretch; Flex: flex-start for justify-content, stretch for
 *   the cross axis). flex-start / flex-end equal start / end ONLY while the
 *   axis isn't reversed (C.1.1, C1-QA-01; three-engine probe): a
 *   row-reverse / column-reverse direction flips justify-content, and
 *   wrap-reverse flips align-items / align-self / align-content, so there
 *   they stay distinct values. RTL and vertical writing modes don't break
 *   the equivalence (main-start = inline/block start). A self alignment of
 *   "auto" is its parent's items alignment (the parent is measured in the
 *   same pass).
 * - Grid placement is compared per AXIS (start and end together, C.1.1):
 *   "span 1" equals "auto" only where the browser places both the same —
 *   a start "span 1" before an end span N is NOT an automatic span N.
 * - A percentage flex basis (C.1.2, C11-QA-01; three-engine probe over
 *   four writing modes × four directions × seven container sizings): the
 *   main axis is the parent's INLINE axis for row / row-reverse and its
 *   BLOCK axis for column / column-reverse — physical width or height
 *   follows the parent's writing-mode (row in vertical-rl is the height).
 *   On the inline axis every engine resolved the percentage against the
 *   container's final size, so it is compared as that px size, but it is
 *   tagged as a percentage: a measured px size doesn't establish
 *   definiteness, and in shrink-to-fit containers the percentage and its
 *   px twin size the container differently (Chromium), so a percentage
 *   equals a px length only as Unknown (Mixed when the px differ). On the
 *   block axis the size may be indefinite (the percentage then behaves as
 *   content), which computed styles can't tell apart: comparable only by
 *   identity (the same percentage in the same parent), Unknown otherwise.
 *   A calc() mixing a percentage is identity-compared on either axis.
 * - Subgrid is active per axis exactly when the element's computed
 *   grid-template-columns / -rows is a subgrid line-name list
 *   ("subgrid [] …") — C.1.2, C11-QA-02, three-engine probe: that is the
 *   case in every active context and in none of the inactive ones
 *   (non-grid parent, absolute / fixed, layout / paint / strict / content
 *   containment, container-type size / inline-size, content-visibility
 *   auto / hidden), whatever the authored flags say. Read in the same pass.
 * - Grid tracks: the RESOLVED track geometry (the browser's used track
 *   sizes, px) is reported separately from the AUTHORED track structure
 *   (the sizing functions, entry ids ignored, a fixed repeat() expanded):
 *   two different structures can resolve to the same tracks and the same
 *   structure to different tracks (containers of different widths).
 * - Unknown only when an element can't be read (not rendered, an
 *   unmeasurable styling state or pseudo-element) or a value can't be
 *   resolved (a percentage against a box that can't be read). Never an
 *   authored value in place of a measurement.
 * Display only: nothing measured is written.
 */

export type LayoutField =
  | "display"
  | "flexDirection"
  | "flexWrap"
  | "justifyContent"
  | "alignItems"
  | "alignContent"
  | "justifyItems"
  | "rowGap"
  | "columnGap"
  | "columnTracks"
  | "rowTracks"
  | "areas"
  | "autoFlow"
  | "autoRows"
  | "autoColumns"
  | "columnStart"
  | "columnEnd"
  | "rowStart"
  | "rowEnd"
  | "justifySelf"
  | "alignSelf"
  | "order"
  | "flexGrow"
  | "flexShrink"
  | "flexBasis";

const FIELD_PROPERTY: Readonly<Record<LayoutField, string>> = {
  display: "display",
  flexDirection: "flex-direction",
  flexWrap: "flex-wrap",
  justifyContent: "justify-content",
  alignItems: "align-items",
  alignContent: "align-content",
  justifyItems: "justify-items",
  rowGap: "row-gap",
  columnGap: "column-gap",
  columnTracks: "grid-template-columns",
  rowTracks: "grid-template-rows",
  areas: "grid-template-areas",
  autoFlow: "grid-auto-flow",
  autoRows: "grid-auto-rows",
  autoColumns: "grid-auto-columns",
  columnStart: "grid-column-start",
  columnEnd: "grid-column-end",
  rowStart: "grid-row-start",
  rowEnd: "grid-row-end",
  justifySelf: "justify-self",
  alignSelf: "align-self",
  order: "order",
  flexGrow: "flex-grow",
  flexShrink: "flex-shrink",
  flexBasis: "flex-basis",
};

/** The box properties a percentage is resolved against (content box = border box − padding − border under border-box) and the writing mode that maps a flex container's inline / block axis to width / height. */
const BOX_PROPERTIES = [
  "writing-mode",
  "box-sizing",
  "width",
  "height",
  "padding-top",
  "padding-right",
  "padding-bottom",
  "padding-left",
  "border-top-width",
  "border-right-width",
  "border-bottom-width",
  "border-left-width",
] as const;

/** Every computed property a layout reading uses: one getComputedStyle per element reads them all. */
export const LAYOUT_MEASURED_PROPERTIES: readonly string[] = [...new Set([...Object.values(FIELD_PROPERTY), ...BOX_PROPERTIES])];

const collapse = (text: string) => text.trim().replace(/\s+/g, " ");

/** Every px number in a value at 2 decimals ("100.004px 200px" → "100px 200px"). */
function normalizePxTokens(text: string): string {
  return collapse(text).replace(/-?\d*\.?\d+px/g, (match) => normalizeCssPx(match) ?? match);
}

function px(value: string | undefined): number | undefined {
  if (value === undefined) return undefined;
  const match = /^(-?\d*\.?\d+)px$/.exec(value.trim());
  return match ? Number.parseFloat(match[1]) : undefined;
}

/** The content-box width or height of a measured element, px; undefined when its box can't be read. */
export function contentSize(row: Readonly<Record<string, string>>, axis: "width" | "height"): number | undefined {
  const size = px(row[axis]);
  if (size === undefined) return undefined;
  const sides = axis === "width" ? (["left", "right"] as const) : (["top", "bottom"] as const);
  if (row["box-sizing"]?.trim() !== "border-box") return size;
  let inner = size;
  for (const side of sides) {
    const padding = px(row[`padding-${side}`]);
    const border = px(row[`border-${side}-width`]);
    if (padding === undefined || border === undefined) return undefined;
    inner -= padding + border;
  }
  return Math.max(0, inner);
}

const round2 = (value: number) => `${Math.round(value * 100) / 100}px`;

/** A length that may be a percentage of `basis` (px), as px text; undefined when it can't be resolved. */
function resolvedLength(value: string, basis: number | undefined): string | undefined {
  const text = collapse(value);
  const percent = /^(-?\d*\.?\d+)%$/.exec(text);
  if (percent) return basis === undefined ? undefined : round2((Number.parseFloat(percent[1]) / 100) * basis);
  return normalizeCssPx(text) ?? text.toLowerCase();
}

type LayoutContext = "flex" | "grid" | "other";

export function layoutContextOf(row: Readonly<Record<string, string>> | undefined): LayoutContext {
  const display = row?.display?.trim();
  if (display === "flex" || display === "inline-flex") return "flex";
  if (display === "grid" || display === "inline-grid") return "grid";
  return "other";
}

/**
 * An alignment keyword as the alignment it behaves as in its layout (see
 * the file comment). `reversed`: the axis is reversed (justify-content in a
 * *-reverse direction; the cross axis under wrap-reverse) — flex-start /
 * flex-end then differ from start / end and are kept as they are.
 */
function alignmentOf(value: string, context: LayoutContext, property: "justifyContent" | "alignItems" | "alignContent" | "justifyItems", reversed = false): string {
  const text = collapse(value).toLowerCase();
  const normal = text === "normal" || text === "legacy" || text.startsWith("legacy ");
  if (context === "flex" && reversed) {
    if (normal) return property === "justifyContent" ? "flex-start" : "stretch";
    return text;
  }
  if (text === "flex-start") return "start";
  if (text === "flex-end") return "end";
  if (normal) {
    if (context === "flex" && property === "justifyContent") return "start";
    return "stretch";
  }
  return text;
}

const isSpan = (text: string) => text === "span" || text.startsWith("span ");

/**
 * One axis's placement (start, end) in a canonical form where only
 * placements the browser resolves the same way coincide (three-engine
 * probe, C.1.1): when both edges are spans the end span is ignored; an
 * auto start before an end span is that span auto-placed; "span 1" is one
 * automatic track only opposite a non-span edge (a start "span 1" before
 * an end "span 2" spans ONE track, not two).
 */
export function canonicalPlacement(startValue: string, endValue: string): [string, string] {
  let start = collapse(startValue).toLowerCase();
  let end = collapse(endValue).toLowerCase();
  if (isSpan(start) && isSpan(end)) end = "auto";
  if (start === "auto" && isSpan(end)) [start, end] = [end, "auto"];
  if (start === "span 1" && !isSpan(end)) start = "auto";
  if (end === "span 1") end = "auto";
  return [start, end];
}

const PLACEMENT_AXIS: Readonly<Record<"columnStart" | "columnEnd" | "rowStart" | "rowEnd", readonly [string, string, 0 | 1]>> = {
  columnStart: ["grid-column-start", "grid-column-end", 0],
  columnEnd: ["grid-column-start", "grid-column-end", 1],
  rowStart: ["grid-row-start", "grid-row-end", 0],
  rowEnd: ["grid-row-start", "grid-row-end", 1],
};

/** Marks a value comparable only by identity (a percentage of a possibly indefinite size): "25%@parent". */
export const IDENTITY_MARK = "@";

/** Marks a px size resolved from a percentage (C.1.2): equal only to another resolved percentage, never Shared with a px length. */
export const PERCENT_MARK = "~%";

/** The value as shown to the user (an identity-compared value without its parent mark; a resolved percentage as its px). */
export function layoutDisplayValue(value: string): string {
  const at = value.indexOf(IDENTITY_MARK);
  const shown = at === -1 ? value : value.slice(0, at);
  return shown.endsWith(PERCENT_MARK) ? shown.slice(0, -PERCENT_MARK.length) : shown;
}

/** The physical side ("width" / "height") of a flex container's main axis, from its writing mode and direction; undefined when unreadable. */
export function flexMainAxis(container: Readonly<Record<string, string>>): { axis: "width" | "height"; inline: boolean } | undefined {
  const mode = collapse(container["writing-mode"] ?? "").toLowerCase();
  const direction = collapse(container["flex-direction"] ?? "").toLowerCase();
  if (mode === "" || direction === "") return undefined;
  const inline = direction.startsWith("row");
  const horizontal = mode.startsWith("horizontal");
  return { axis: inline === horizontal ? "width" : "height", inline };
}

/** "dense" alone is "row dense". */
function autoFlowOf(value: string): string {
  const tokens = collapse(value).toLowerCase().split(" ");
  const direction = tokens.includes("column") ? "column" : "row";
  return tokens.includes("dense") ? `${direction} dense` : direction;
}

/** Named areas: each row string with single spaces between cells. */
function areasOf(value: string): string {
  const text = collapse(value);
  if (text === "none") return "none";
  const rows = text.match(/"[^"]*"/g);
  return rows ? rows.map((row) => `"${collapse(row.slice(1, -1))}"`).join(" ") : text;
}

/**
 * One element's effective value of `field`, normalized; undefined when it
 * can't be read (Unknown). `parentId` is the element's parent (needed for
 * "auto" self alignment and a percentage flex basis); `measured` comes
 * from useRenderedStyles with LAYOUT_MEASURED_PROPERTIES over the
 * elements and their parents.
 */
export function effectiveLayoutValue(nodeId: string, field: LayoutField, measured: MeasuredStyles | null, parentId?: string): string | undefined {
  const row = measured?.get(nodeId);
  if (!row || row === UNMEASURABLE_ROW) return undefined;
  const raw = row[FIELD_PROPERTY[field]];
  if (raw === undefined || raw.trim() === "") return undefined;
  const context = layoutContextOf(row);
  switch (field) {
    case "justifyContent":
      return alignmentOf(raw, context, field, collapse(row["flex-direction"] ?? "").endsWith("-reverse"));
    case "alignItems":
    case "alignContent":
      return alignmentOf(raw, context, field, collapse(row["flex-wrap"] ?? "") === "wrap-reverse");
    case "justifyItems":
      return alignmentOf(raw, context, field);
    case "rowGap":
    case "columnGap": {
      const text = collapse(raw).toLowerCase();
      if (text === "normal") return "0px";
      if (!text.includes("%")) return resolvedLength(text, undefined);
      // BC-17.7.D three-engine probe: a percentage column-gap resolves against the INLINE size (the height
      // in vertical modes), a row-gap against the BLOCK size — which may be indefinite (Flex then uses 0,
      // Grid sizes as 0 but paints against the final size), and computed styles can't tell: identity only.
      const mode = collapse(row["writing-mode"] ?? "").toLowerCase();
      if (mode === "") return undefined;
      if (field === "rowGap" || !/^-?\d*\.?\d+%$/.test(text)) return `${text}${IDENTITY_MARK}${nodeId}`;
      // BC-17.7.D.1 (D-QA-06; three-engine probe): in a shrink-to-fit container (fit-content, inline-flex /
      // inline-grid, ...) a percentage column gap is cyclic — it contributes nothing to the intrinsic size and
      // lays out differently from an equal px gap — and a measured px size doesn't establish definiteness.
      // So, like the C.1.2 percentage flex basis: compared as px but tagged as a percentage (equal to a px
      // gap only as Unknown; Mixed when the px differ; Shared with another percentage of equal px).
      // BC-17.7.D.1.1 (D1-QA-04; three-engine probe G1–G16): two percentage gaps of equal px are only
      // equivalent when each container's inline size is DEFINITE (sizingContext.ts) — in a shrink-to-fit,
      // item-sized, floated, absolute, keyword-sized or orthogonal container the percentage contributes
      // nothing to the container's own size and lays out differently from the same px. There it is
      // compared by identity with this container only (Unknown beside any other value).
      if (!definiteInline(row)) return `${text}${IDENTITY_MARK}${nodeId}`;
      const resolved = resolvedLength(text, contentSize(row, mode.startsWith("horizontal") ? "width" : "height"));
      return resolved === undefined ? undefined : `${resolved}${PERCENT_MARK}`;
    }
    case "columnTracks":
    case "rowTracks":
    case "autoRows":
    case "autoColumns":
      return normalizePxTokens(raw).toLowerCase();
    case "areas":
      return areasOf(raw);
    case "autoFlow":
      return autoFlowOf(raw);
    case "columnStart":
    case "columnEnd":
    case "rowStart":
    case "rowEnd": {
      const [startProperty, endProperty, index] = PLACEMENT_AXIS[field];
      const start = row[startProperty];
      const end = row[endProperty];
      if (start === undefined || end === undefined || start.trim() === "" || end.trim() === "") return undefined;
      return canonicalPlacement(start, end)[index];
    }
    case "justifySelf":
    case "alignSelf": {
      const text = collapse(raw).toLowerCase();
      const parentRow = parentId ? measured?.get(parentId) : undefined;
      const crossReversed = field === "alignSelf" && collapse(parentRow?.["flex-wrap"] ?? "") === "wrap-reverse";
      if (text !== "auto" && text !== "normal") return alignmentOf(text, layoutContextOf(parentRow), "alignItems", crossReversed);
      // auto: the parent's items alignment (normal on the item itself behaves as stretch).
      if (text === "normal") return "stretch";
      if (!parentId) return undefined;
      return effectiveLayoutValue(parentId, field === "justifySelf" ? "justifyItems" : "alignItems", measured);
    }
    case "order":
    case "flexGrow":
    case "flexShrink": {
      const number = Number(raw.trim());
      return Number.isFinite(number) ? String(number) : collapse(raw);
    }
    case "flexBasis": {
      const parent = parentId ? measured?.get(parentId) : undefined;
      if (!parent || parent === UNMEASURABLE_ROW) return undefined;
      const text = collapse(raw).toLowerCase();
      if (!text.includes("%")) return resolvedLength(text, undefined);
      const main = flexMainAxis(parent);
      if (!main) return undefined;
      // Block axis (possibly indefinite: then the percentage behaves as content) or a calc() mixing a percentage: identity only.
      if (!main.inline || !/^-?\d*\.?\d+%$/.test(text)) return `${text}${IDENTITY_MARK}${parentId ?? ""}`;
      const resolved = resolvedLength(text, contentSize(parent, main.axis));
      return resolved === undefined ? undefined : `${resolved}${PERCENT_MARK}`;
    }
    case "display":
    case "flexDirection":
    case "flexWrap":
      return collapse(raw).toLowerCase();
  }
}

/** Every element's effective value folded into Shared / Mixed / Unknown (BC-10.3 rule: any two known different values → Mixed). */
export function sharedLayoutValue(ids: readonly string[], field: LayoutField, measured: MeasuredStyles | null, parentIds?: readonly (string | undefined)[]): SharedValue<string> {
  return foldEffectiveValues(ids.map((id, index) => effectiveLayoutValue(id, field, measured, parentIds?.[index])));
}

/**
 * Effective values (undefined = unreadable; IDENTITY_MARK / PERCENT_MARK tagged) folded into Shared /
 * Mixed / Unknown with the reason. BC-17.7.D.1: shared by the Flexbox/Grid fields and the Size fields
 * (sizeEffectiveValues).
 */
export function foldEffectiveValues(values: readonly (string | undefined)[]): SharedValue<string> {
  // BC-17.7.D: Unknown says why — an element couldn't be read, or every value was read but can't be compared.
  const reason = values.some((value) => value === undefined) ? "unreadable" : "not-comparable";
  // An identity-compared value equals only itself; among different values it can't be compared (Unknown), never Shared.
  const allSame = values.every((value) => value !== undefined && value === values[0]);
  const comparable = allSame ? values : values.map((value) => (value?.includes(IDENTITY_MARK) ? undefined : value));
  // A resolved percentage beside a px length: different px → Mixed; equal px isn't established equivalence → Unknown.
  const known = comparable.filter((value): value is string => value !== undefined);
  const percent = known.filter((value) => value.endsWith(PERCENT_MARK));
  if (percent.length > 0 && percent.length < known.length) {
    const sizes = new Set(known.map(layoutDisplayValue));
    return sizes.size > 1 ? { kind: "mixed" } : { kind: "unresolved", reason };
  }
  const shared = resolveSharedEffective(comparable, (value) => value);
  if (shared.kind === "unresolved") return { kind: "unresolved", reason };
  return shared.kind === "same" ? { kind: "same", value: layoutDisplayValue(shared.value) } : shared;
}

/**
 * Whether one shared editor can stand for every element on `fields`: every field must be EFFECTIVELY
 * Shared. BC-17.7.D.1 (D-QA-02, supersedes Stage D decision D10): identical authored records don't
 * establish effective equivalence, so an element that can't be read ("unreadable") blocks the shared
 * editor exactly like values read on every element but not comparable ("not-comparable"); both go to
 * the field-level section, which shows Unknown with its reason. A known difference is Mixed there.
 */
export function noKnownDifference(ids: readonly string[], fields: readonly LayoutField[], measured: MeasuredStyles | null, parentIds?: readonly (string | undefined)[]): boolean {
  return fields.every((field) => sharedLayoutValue(ids, field, measured, parentIds).kind === "same");
}

// --- Authored track structure (ids ignored) ---------------------------------

function breadthToken(breadth: InflexibleBreadth | { kind: "fr"; fr: number }): string {
  if (breadth.kind === "keyword") return breadth.keyword;
  return breadth.kind;
}

/** A track's sizing function without its numbers: length / fr / auto / minmax(length, fr) / fit-content. */
function sizeToken(size: TrackSize): string {
  if (size.kind === "keyword") return size.keyword;
  if (size.kind === "minmax") return `minmax(${breadthToken(size.min)}, ${breadthToken(size.max)})`;
  return size.kind;
}

/**
 * The AUTHORED structure of one axis: one token per track (fixed repeat()
 * groups expanded, a preset count as the repeat(n, minmax(0, 1fr)) it
 * prints), an auto-fill/auto-fit group kept as a group (the browser decides
 * its count); entry ids and the numbers inside sizes are not part of the
 * structure (those are geometry, compared on the resolved tracks).
 */
export function trackStructure(grid: GridContainerSettings, axis: "columns" | "rows"): string {
  const list: TrackList | undefined = grid.template?.[axis];
  if (grid.subgrid?.[axis]) return "subgrid";
  if (!list) {
    const preset = grid[axis];
    return preset === "auto" ? "auto" : Array.from({ length: preset }, () => "minmax(length, fr)").join(" ");
  }
  const tokens: string[] = [];
  for (const entry of list) {
    if (entry.kind === "track") tokens.push(sizeToken(entry.size));
    else if (typeof entry.count === "number") for (let index = 0; index < entry.count; index++) tokens.push(...entry.tracks.map(sizeToken));
    else tokens.push(`repeat(${entry.count}, ${entry.tracks.map(sizeToken).join(" ")})`);
  }
  return tokens.join(" ");
}

/** An ACTIVE subgrid computes as its line-name list ("subgrid [] [] []"); an inactive one as tracks, "none" or a bare "subgrid" (WebKit). */
const ACTIVE_SUBGRID = /^subgrid\s*\[/i;

/**
 * The subgrid axes that are ACTIVE for `node` (C.1.2, C11-QA-02): per axis,
 * whether its computed grid-template-columns / -rows is a subgrid
 * line-name list — exactly the rendered activity in the three-engine probe
 * (see the file comment), so neither the authored flag nor a grid parent
 * alone makes an axis active, and every engine-specific blocker
 * (containment, container-type, content-visibility, out of flow, a
 * display:contents wrapper between the grids) is covered by the browser
 * itself. Authored flags are only displayed elsewhere, never rewritten.
 * undefined when the element can't be read.
 */
export function effectiveSubgrid(node: EditorElementNode, measured: MeasuredStyles | null): string | undefined {
  const row = measured?.get(node.id);
  if (!row || row === UNMEASURABLE_ROW) return undefined;
  const columns = row[FIELD_PROPERTY.columnTracks];
  const rows = row[FIELD_PROPERTY.rowTracks];
  if (columns === undefined || rows === undefined) return undefined;
  const active = [ACTIVE_SUBGRID.test(columns.trim()) ? "columns" : "", ACTIVE_SUBGRID.test(rows.trim()) ? "rows" : ""].filter(Boolean).join(" ");
  return active === "" ? "none" : active;
}

/** Folds plain (always readable) values: Shared when all equal, otherwise Mixed. */
export function sharedStructural(values: readonly string[]): SharedValue<string> {
  return resolveSharedEffective(values, (value) => value);
}
